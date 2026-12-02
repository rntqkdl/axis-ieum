"""Run the local follow-up preparation and lead deadline checks."""

import logging
import os
from collections import Counter
from datetime import date, datetime
from zoneinfo import ZoneInfo

from ieum.core import analytics, pipeline
from ieum.core.records import Registry, build_registry
from ieum.storage import store


RUN_ACTION = "operations.local_run"
SEOUL = ZoneInfo("Asia/Seoul")
logger = logging.getLogger(__name__)
ACTIVITY_ACTIONS = {
    "event.close": ("event_closed", "drafts"),
    "event.invites": ("invite_drafts_created", "drafts"),
    "event.followups": ("followup_drafts_created", "drafts"),
    "event.schedule": ("event_schedule_updated", None),
    "integration.registrations": ("registration_sync", "rows"),
    "integration.survey": ("survey_saved", None),
    "message.approve": ("mail_approved", None),
    "review.approve_auto": ("mail_approved", "approved"),
    "review.send": ("mail_recorded", "sent"),
    "lead.contacted": ("lead_contacted", None),
    "lead.follow_up_contacted": ("lead_contacted", None),
    "triage.review": ("question_reviewed", None),
    RUN_ACTION: ("followup_check", "drafts_created"),
}
EVENT_ACTIVITY_ACTIONS = {"event.close", "event.invites", "event.followups", "event.schedule", "integration.registrations",
                          "integration.survey", "review.approve_auto", "review.send"}


def local_enabled() -> bool:
    return bool(os.environ.get("IEUM_LOCAL_JOBS") == "1" and not (
        os.environ.get("VERCEL") or store.database_url() or os.environ.get("SUPABASE_URL")
    ))


def local_today() -> date:
    return datetime.now(SEOUL).date()


def latest_run(conn, day: date) -> dict | None:
    record = store.latest_audit(conn, RUN_ACTION, day.isoformat())
    return record["detail"] if record else None


def schedule_times(operation: dict) -> dict:
    return {key: operation[key] for key in ("start_time", "end_time") if operation.get(key)}


def calendar_schedule(start: date, days: int, as_of: date, registry: Registry, event_operations: dict,
                      event_rows: list[dict], leads: list[dict]) -> list[dict]:
    def in_range(value: date) -> bool:
        return 0 <= (value - start).days < days

    agenda = []
    for event in registry.events.to_dict("records"):
        event_id = event["event_id"]
        scheduled_on = event["event_date"]
        operation = event_operations.get(event_id, {})
        if in_range(scheduled_on):
            agenda.append({"kind": "event", "date": scheduled_on.isoformat(), "event_id": event_id,
                           "name": event["event_name"], **schedule_times(operation)})
        if scheduled_on >= as_of and not operation.get("closed_at"):
            first_touch = pipeline.thanks_date(registry, event_id)
            if in_range(first_touch):
                agenda.append({"kind": "first_touch", "date": first_touch.isoformat(), "event_id": event_id,
                               "name": event["event_name"]})
    for event in event_rows:
        due = event["followups_due_on"]
        checked = event["followups_checked_on"]
        if event["closed"] and in_range(date.fromisoformat(due)) and (checked is None or checked < due):
            agenda.append({"kind": "followup", "date": due, "event_id": event["event_id"], "name": event["name"]})
    lead_by_due = Counter(lead["due_on"] for lead in leads
                          if lead["email"] in registry.people and in_range(date.fromisoformat(lead["due_on"])))
    agenda.extend({"kind": "lead", "date": due, "count": count} for due, count in lead_by_due.items())
    return sorted(agenda, key=lambda item: (item["date"], item.get("start_time", ""), item["kind"], item.get("event_id", "")))


def recent_activity(conn, event_ids: set[str], *, include_local: bool) -> list[dict]:
    actions = tuple(action for action in ACTIVITY_ACTIONS if include_local or action != RUN_ACTION)
    activity = []
    for record in store.audit_log(conn, 30, actions=actions):
        action = record["action"]
        kind, count_key = ACTIVITY_ACTIONS[action]
        count = record["detail"].get(count_key) if count_key else None
        if action in {"review.approve_auto", "review.send"} and not count:
            continue
        if action == "event.followups" and (record["actor"] != "행사 운영자" or not count):
            continue
        entry = {"id": record["id"], "at": record["at"], "kind": kind}
        if action in EVENT_ACTIVITY_ACTIONS and record["target"] in event_ids:
            entry["event_id"] = record["target"]
        if count is not None:
            entry["count"] = count
        if kind == "followup_check":
            entry["failure_count"] = len(record["detail"].get("failures", []))
        activity.append(entry)
        if len(activity) == 3:
            break
    return activity


def run_due_work(conn, day: date) -> dict:
    if not local_enabled():
        raise RuntimeError("로컬 자동화 실행이 꺼져 있습니다.")

    started = datetime.now(SEOUL)
    result = {
        "as_of": day.isoformat(),
        "started_at": started.isoformat(timespec="seconds"),
        "followups_checked": 0,
        "drafts_created": 0,
        "leads_created": 0,
        "leads_overdue": 0,
        "leads_due_soon": 0,
        "failures": [],
    }

    def failed(task: str, exception: Exception, event_id: str | None = None) -> None:
        logger.warning("Local operations task %s failed (%s)", task, type(exception).__name__)
        reason = {
            "followups": "후속 글을 준비하는 데 실패했습니다.",
            "leads": "리드 기한을 계산하는 데 실패했습니다.",
            "data": "행사 데이터를 불러오는 데 실패했습니다.",
        }[task]
        result["failures"].append({"task": task, "event_id": event_id, "reason": reason})

    with store.atomic(conn):
        try:
            registry = build_registry(form=store.form_data(conn))
            events = analytics.event_rows(conn, registry, day)
        except Exception as exc:
            failed("data", exc)
        else:
            for event in events:
                if not event["closed"] or event["followups_due_on"] > result["as_of"]:
                    continue
                try:
                    prepared = pipeline.prepare_event_followups(
                        conn, event["event_id"], day, actor="로컬 자동화", registry=registry,
                    )
                except Exception as exc:
                    failed("followups", exc, event["event_id"])
                else:
                    result["followups_checked"] += 1
                    result["drafts_created"] += prepared["saved"]

            try:
                with store.atomic(conn):
                    created = pipeline.sweep_leads(conn, registry, pipeline.ScoreCache(registry), day)
                    open_work = [item for item in analytics.lead_work(conn, day) if analytics.lead_is_open(item, day)]
                    days_left = [(date.fromisoformat(item["due_on"]) - day).days for item in open_work]
                result["leads_created"] = created
                result["leads_overdue"] = sum(days < 0 for days in days_left)
                result["leads_due_soon"] = sum(0 <= days <= 2 for days in days_left)
            except Exception as exc:
                failed("leads", exc)

        result["finished_at"] = datetime.now(SEOUL).isoformat(timespec="seconds")
        store.audit(conn, "로컬 자동화", RUN_ACTION, result["as_of"], result)
    return result
