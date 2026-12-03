"""HTTP API. 화면(web/)은 이 API만 씁니다.

실행: make run  (= uvicorn ieum.api.app:app --port 8600, web/dist가 있으면 같은 포트에서 화면도 제공)
"""

import os
from calendar import monthrange
from collections import Counter, defaultdict
from datetime import date, timedelta
from hmac import compare_digest
from typing import Literal

from fastapi import FastAPI, Header, HTTPException, Query, Request
from fastapi.responses import FileResponse
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel, Field, ValidationError
from starlette.concurrency import run_in_threadpool

from ieum.agents import llm as agent_llm
from ieum.agents.note_triage import triage_note
from ieum.agents.question_triage import triage_question
from ieum.core import analytics, content, ontology, operations, pipeline, policy, sales, scoring, style
from ieum.connectors import registration_admin as integration
from ieum.storage import store
from ieum.settings import WEB_DIST, question_map, rules
from ieum.core.drafts import KIND_FOLLOWUP, KIND_INVITE, KIND_LABELS, survey_token
from ieum.core.records import Registry, build_registry

DEMO_AS_OF = date(2026, 9, 30)  # 3분기 행사 6건이 모두 끝난 다음 날
MAIL_GROUPS = {"invite": {KIND_INVITE}, "d1": analytics.CLOSE_KINDS, "followup": {KIND_FOLLOWUP}}

app = FastAPI(title="이음러닝 행사 후속 관리 API")


def _registry_state(conn, form: dict | None = None) -> tuple[Registry, pipeline.ScoreCache]:
    registry = build_registry(form=store.form_data(conn) if form is None else form)
    return registry, pipeline.ScoreCache(registry)


def _as_of(value: str | None) -> date:
    try:
        return date.fromisoformat(value) if value else DEMO_AS_OF
    except ValueError as exc:
        raise HTTPException(422, "기준일을 YYYY-MM-DD 형식으로 입력해 주세요.") from exc


def _person_brief(email: str, as_of: date, registry: Registry, cache: pipeline.ScoreCache) -> dict:
    p = registry.people[email]
    profile = p.profile_at(as_of)
    s = cache.scores(as_of).get(email)
    return {"email": p.email, "name": profile.name if profile else p.name,
            "company": profile.company if profile else p.company, "title": profile.title if profile else p.title,
            "audience": profile.audience if profile else None,
            "consent": p.consent, "attended": len(scoring._attended_by(p, registry, as_of)),
            "interests": p.interests_at(registry, as_of),
            "score": s.total if s else 0, "stage": s.stage_label if s else "-",
            "qualified": bool(s and s.qualified), "tier": s.tier if s else None, "tier_label": s.tier_label if s else None}


def _message_row(m: dict, registry: Registry) -> dict:
    p = registry.people[m["email"]]
    return {
        "id": m["draft_id"], "event_id": m["event_id"], "kind": m["kind"], "kind_label": KIND_LABELS[m["kind"]],
        "event_name": registry.event(m["event_id"])["event_name"], "created_at": m.get("created_at"),
        "recorded_on": m.get("recorded_on"),
        "name": p.name, "company": p.company, "title": p.title, "email": p.email, "consent": p.consent,
        "subject": m["subject"], "scheduled_on": m["scheduled_on"], "status": m["status"], "revision": m["revision"],
        "level": m.get("level"), "findings": [f.__dict__ for f in m.get("findings", [])],
        "tags": m["tags"], "relevance": analytics.relevance(m), "edited": bool(m["edited"]),
    }


# ── 개요 ───────────────────────────────────────────────────────────────

def _work_badges(levels: Counter[str], lead_count: int) -> dict[str, int]:
    return {"review": sum(levels.values()) - levels[policy.AUTO], "auto": levels[policy.AUTO], "leads": lead_count}


@app.get("/api/meta")
def meta(as_of: str | None = None):
    day = _as_of(as_of)
    with store.connect() as conn:
        registry, cache = _registry_state(conn)
        pending = pipeline.assess_all(conn, cache, store.drafts(conn, status="pending"))
        leads = _open_lead_work(conn, day)
    return {
        "as_of_default": DEMO_AS_OF.isoformat(),
        "events": [{"id": e["event_id"], "name": e["event_name"], "date": e["event_date"].isoformat()}
                   for e in registry.events.sort_values("event_date").to_dict("records")],
        "badges": _work_badges(Counter(message["level"] for message in pending), len(leads)),
    }


@app.get("/api/overview")
def overview(as_of: str | None = None, include_reporting: bool = True):
    d = _as_of(as_of)
    cutoff = d.isoformat()
    with store.connect() as conn:
        registry, cache = _registry_state(conn)
        pending = pipeline.assess_all(conn, cache, store.drafts(conn, status="pending"))
        approved = store.drafts(conn, status="approved")
        ready = Counter(draft["event_id"] for draft in pipeline.assess_all(conn, cache, approved)
                        if pipeline.ready_to_record(draft, d))
        events = analytics.event_rows(conn, registry, d)
        event_operations = store.event_operations(conn)
        closed_now = {event_id for event_id, details in event_operations.items() if details["closed_at"]}
        event_meta = {event["event_id"]: event for event in registry.events.to_dict("records")}
        next_event = min(
            (event for event_id, event in event_meta.items()
             if event["event_date"] > d and event_id not in closed_now),
            key=lambda event: (event["event_date"], event["event_id"]),
            default=None,
        )
        followups_due = []
        for event in events:
            due = event["followups_due_on"]
            checked = event["followups_checked_on"]
            if event["closed"] and due <= cutoff and (checked is None or checked < due):
                followups_due.append({"event_id": event["event_id"], "name": event["name"], "due_on": due})
        leads = _open_lead_work(conn, d)
        reviewed = store.reviewed_answers(conn)
        new_questions = len(_pending_questions(conn))
        pending_notes = Counter(note["event_id"] for note in store.notes(conn, status="pending")
                                if note["created_at"][:10] <= cutoff)
        local_jobs = operations.local_enabled()
        next_event_summary = None if not next_event else {
            "event_id": next_event["event_id"], "name": next_event["event_name"],
            "date": next_event["event_date"].isoformat(), "applied": next_event["applied"],
            **operations.schedule_times(event_operations.get(next_event["event_id"], {})),
        }
        result = {
            "as_of": d.isoformat(),
            "today": operations.local_today().isoformat(),
            "events": events,
            "next_event": next_event_summary,
            "week_schedule": operations.calendar_schedule(d, 7, d, registry, event_operations, events, leads),
            "recent_activity": operations.recent_activity(conn, set(event_meta), include_local=local_jobs),
            "triage_mode": agent_llm.describe()["mode"],
            "automation": operations.latest_run(conn, d) if local_jobs else None,
            "local_jobs": local_jobs,
        }
        if include_reporting:
            result.update(kpis=analytics.kpis(conn, registry, d), lifecycle=analytics.lifecycle(conn, registry, d),
                          health=analytics.data_health(registry))
    reasons = {}
    for m in pending:
        for f in m["findings"]:
            reasons.setdefault(f.code, {"code": f.code, "label": f.label, "level": f.level, "count": 0})["count"] += 1
    due_soon = [h for h in leads if 0 <= (date.fromisoformat(h["due_on"]) - d).days <= 2]
    overdue = [h for h in leads if date.fromisoformat(h["due_on"]) < d]
    pending_kinds = Counter(message["kind"] for message in pending)
    pending_levels = Counter(message["level"] for message in pending)
    result["badges"] = _work_badges(pending_levels, len(leads))
    result["attention"] = {
        "review": sorted(reasons.values(), key=lambda r: -r["count"]),
        "mail_to_fix": pending_levels[policy.BLOCK],
        "mail_to_review": pending_levels[policy.REVIEW],
        "auto_ready": pending_levels[policy.AUTO],
        "draft_groups": [{"kind": kind, "count": sum(pending_kinds[item] for item in kinds)}
                         for kind, kinds in MAIL_GROUPS.items()],
        "approved_due": [{"event_id": eid, "name": event_meta[eid]["event_name"], "count": count}
                         for eid, count in sorted(ready.items()) if eid in event_meta],
        "followups_due": followups_due,
        "today_events": [{"event_id": event["event_id"], "name": event["name"],
                          "onsite_enabled": bool(event_meta[event["event_id"]]["form"]),
                          **operations.schedule_times(event_operations.get(event["event_id"], {}))}
                         for event in events if event["date"] == cutoff and not event["closed"] and event["event_id"] not in closed_now],
        "leads_overdue": len(overdue), "leads_due_soon": len(due_soon),
        "answers_unreviewed": sum(not q.get("needs_sales") and q["id"] not in reviewed for q in question_map()),
        "questions_to_review": new_questions,
        "pending_notes": [{"event_id": eid, "name": event_meta[eid]["event_name"], "count": count}
                          for eid, count in sorted(pending_notes.items()) if eid in event_meta],
        "events_not_closed": [e["event_id"] for e in events
                              if not e["closed"] and e["date"] < cutoff and e["event_id"] not in closed_now],
    }
    return result


@app.post("/api/operations/local-run")
def local_operations_run(as_of: str | None = None):
    if not operations.local_enabled():
        raise HTTPException(404)
    day = _as_of(as_of) if as_of else operations.local_today()
    with store.connect() as conn:
        return operations.run_due_work(conn, day)


@app.get("/api/operations/agenda")
def month_agenda(month: str = Query(pattern=r"^[0-9]{4}-[0-9]{2}$"), as_of: str | None = None):
    start = _as_of(f"{month}-01")
    days = monthrange(start.year, start.month)[1]
    day = _as_of(as_of)
    with store.connect() as conn:
        registry = build_registry(form=store.form_data(conn))
        return operations.calendar_schedule(start, days, day, registry, store.event_operations(conn),
                                            analytics.event_rows(conn, registry, day), _open_lead_work(conn, day))


def _open_lead_work(conn, day: date) -> list[dict]:
    cutoff = day.isoformat()
    return [h for h in store.handoffs(conn) + store.lead_follow_ups(conn)
            if h["created_on"] <= cutoff and analytics.lead_is_open(h, day)]


# ── 행사 여정 ───────────────────────────────────────────────────────────

def _add_event_actions(conn, registry: Registry, cache: pipeline.ScoreCache, rows: list[dict], day: date | None,
                       drafts: list[dict], event_operations: dict) -> set[str]:
    """목록과 상세에서 실제 업무 화면의 처리 조건을 같은 기준으로 집계합니다."""
    action_day = day or DEMO_AS_OF
    by_event = defaultdict(list)
    for draft in drafts:
        by_event[draft["event_id"]].append(draft)

    ready_ids = set()
    ready_counts = Counter()
    next_approved = {}
    approved = [draft for draft in drafts if draft["status"] == "approved"]
    for draft in pipeline.assess_all(conn, cache, approved):
        event_id = draft["event_id"]
        if pipeline.ready_to_record(draft, action_day):
            ready_ids.add(draft["draft_id"])
            ready_counts[event_id] += 1
        elif draft["level"] != policy.BLOCK:
            scheduled_on = draft["scheduled_on"]
            next_approved[event_id] = min(next_approved.get(event_id, scheduled_on), scheduled_on)

    lead_counts = Counter()
    open_counts = Counter()
    for lead in analytics.lead_work(conn, day):
        if lead["email"] not in registry.people:
            continue
        event_ids = lead["related_event_ids"]
        lead_counts.update(event_ids)
        is_open = analytics.lead_is_open(lead, day) if day is not None else lead["status"] == "open"
        if is_open:
            open_counts.update(event_ids)

    for row in rows:
        event_id = row["event_id"]
        event = registry.event(event_id)
        operation = event_operations.get(event_id, {})
        closed_now = analytics.event_is_closed(by_event[event_id], operation)
        row.update(mail_ready=ready_counts[event_id], next_approved_on=next_approved.get(event_id),
                   lead_tasks=lead_counts[event_id], lead_open_tasks=open_counts[event_id],
                   lead_closed_tasks=lead_counts[event_id] - open_counts[event_id],
                   onsite_enabled=bool(event.get("form")),
                   close_available=event["event_date"] <= action_day and not closed_now,
                   **operations.schedule_times(operation))
    return ready_ids


@app.get("/api/events")
def events(as_of: str | None = None):
    day = _as_of(as_of) if as_of is not None else None
    with store.connect() as conn:
        registry, cache = _registry_state(conn)
        rows = analytics.event_rows(conn, registry, day, include_upcoming=True)
        _add_event_actions(conn, registry, cache, rows, day, store.drafts(conn), store.event_operations(conn))
    return rows


@app.get("/api/events/{event_id}")
def event_detail(event_id: str, as_of: str | None = None):
    day = _as_of(as_of) if as_of is not None else None
    with store.connect() as conn:
        registry, cache = _registry_state(conn)
        event = _event_or_404(registry, event_id)
        row = next(r for r in analytics.event_rows(conn, registry, day, include_upcoming=True) if r["event_id"] == event_id)
        operations_by_event = store.event_operations(conn)
        event_drafts = store.drafts(conn, event_id)
        ready_ids = _add_event_actions(conn, registry, cache, [row], day, event_drafts, operations_by_event)
        msgs = analytics.event_messages_as_of(event_drafts, operations_by_event.get(event_id, {}), day)
        checked_emails = {r["email"] for r in store.registrations(conn, event_id)
                          if r["checked_in_at"] and (day is None or r["checked_in_at"][:10] <= day.isoformat())}
    people = registry.participants(event_id)
    attended = [p for p in people if p.email in checked_emails] if event["form"] else [
        p for p in people if p.attendance_for(event_id).attended and (day is None or event["event_date"] <= day)
    ]
    due_cutoff = (day or DEMO_AS_OF).isoformat()

    def step(group, message_kind, label, when, audience, *, default_date=None):
        mine = [m for m in msgs if m["kind"] == message_kind]
        scheduled = min((m["scheduled_on"] for m in mine if m["status"] != "skipped"), default=default_date)
        return {"kind": group, "draft_kind": message_kind, "label": label, "when": when, "audience": audience, "total": len(mine),
                "scheduled_on": scheduled,
                "pending": sum(m["status"] == "pending" for m in mine),
                "approved": sum(m["status"] == "approved" for m in mine),
                "approved_due": sum(m["draft_id"] in ready_ids for m in mine),
                "sent": sum(m["status"] == "sent"
                            and (day is None or (m["recorded_on"] or m["scheduled_on"]) <= due_cutoff) for m in mine),
                "skipped": sum(m["status"] == "skipped" for m in mine)}

    thanks_on = pipeline.thanks_date(registry, event_id)
    return {
        **row,
        "as_of": day.isoformat() if day else None,
        "schedule_editable": operations.local_enabled(),
        "demo": bool(event["demo"]),
        "segments": {
            "attended": len(attended), "absent": len(people) - len(attended),
            "consent": sum(p.consent for p in attended), "asked": sum(bool(p.attendance_for(event_id).question)
                                                                      for p in attended),
            "repeat": sum(len(p.attended_events) > 1 for p in attended),
        },
        "steps": [
            step("d1", "thanks", "감사 메일 · 맞춤", f"D+1 · {thanks_on}", "참석 · 수신 동의",
                 default_date=thanks_on.isoformat()),
            step("d1", "thanks_ops_only", "감사 메일 · 운영 안내", f"D+1 · {thanks_on}", "참석 · 수신 미동의",
                 default_date=thanks_on.isoformat()),
            step("d1", "absent_materials", "발표 자료 전달", f"D+1 · {thanks_on}", "불참 · 수신 동의",
                 default_date=thanks_on.isoformat()),
            step("followup", KIND_FOLLOWUP, "관심 주제 새 글", "D+14 (간격 정책 적용)", "참석 · 수신 동의 · 관심 신호 있음",
                 default_date=row["followups_due_on"]),
            step("invite", "colleague_invite", "동료 동반 초대", "행사 전", "수신 동의 · 구매 역할 공백"),
        ],
    }


def _event_or_404(registry: Registry, event_id: str) -> dict:
    try:
        return registry.event(event_id)
    except KeyError as exc:
        raise HTTPException(404, "행사를 찾을 수 없습니다.") from exc


_SCHEDULE_TIME = r"^(?:[01][0-9]|2[0-3]):[0-5][0-9]$"


class ScheduleInput(BaseModel):
    start_time: str | None = Field(pattern=_SCHEDULE_TIME)
    end_time: str | None = Field(pattern=_SCHEDULE_TIME)


@app.put("/api/events/{event_id}/schedule")
def event_schedule(event_id: str, body: ScheduleInput):
    if not operations.local_enabled():
        raise HTTPException(404)
    if body.end_time and (not body.start_time or body.end_time <= body.start_time):
        raise HTTPException(422, "종료 시각은 같은 날의 시작 시각보다 늦어야 합니다.")
    times = body.model_dump()
    with store.connect() as conn, store.atomic(conn):
        _event_or_404(build_registry(form=store.form_data(conn)), event_id)
        current = store.lock_event(conn, event_id)
        if any(current[key] != value for key, value in times.items()):
            store.update_event_schedule(conn, event_id, body.start_time, body.end_time)
            store.audit(conn, "행사 운영자", "event.schedule", event_id)
    return times


@app.post("/api/events/{event_id}/close")
def event_close(event_id: str, as_of: str | None = None):
    day = _as_of(as_of)
    with store.connect() as conn:
        try:
            return pipeline.finalize_event(conn, event_id, day, actor="행사 운영자")
        except pipeline.EventCloseTooEarly as exc:
            raise HTTPException(409, str(exc)) from exc
        except KeyError as exc:
            if exc.args != (event_id,):
                raise
            raise HTTPException(404, "행사를 찾을 수 없습니다.") from exc


@app.post("/api/events/{event_id}/followups")
def event_followups(event_id: str, as_of: str | None = None):
    day = _as_of(as_of)
    with store.connect() as conn:
        try:
            return pipeline.prepare_event_followups(conn, event_id, day, actor="행사 운영자")
        except pipeline.EventNotClosed as exc:
            raise HTTPException(409, str(exc)) from exc
        except KeyError as exc:
            if exc.args != (event_id,):
                raise
            raise HTTPException(404, "행사를 찾을 수 없습니다.") from exc


# ── 검토함 ─────────────────────────────────────────────────────────────

@app.get("/api/messages")
def messages(event: str | None = None, status: str = "pending", level: str | None = None,
             kind: Literal["invite", "d1", "followup"] | None = None, due: bool = False,
             draft_type: str | None = Query(default=None, alias="type"),
             as_of: str | None = None):
    day = _as_of(as_of) if due else None
    if draft_type and draft_type not in KIND_LABELS:
        raise HTTPException(422, "메일 종류를 확인해 주세요.")
    with store.connect() as conn:
        registry, cache = _registry_state(conn)
        _check_review_event(registry, event)
        drafts = store.drafts(conn, event, None if status == "all" else status)
        if kind:
            drafts = [draft for draft in drafts if draft["kind"] in MAIL_GROUPS[kind]]
        if draft_type:
            drafts = [draft for draft in drafts if draft["kind"] == draft_type]
        rows = pipeline.assess_all(conn, cache, drafts)
    rows = [r for r in rows if (not level or r["level"] == level) and (day is None or pipeline.ready_to_record(r, day))]
    order = {policy.BLOCK: 0, policy.REVIEW: 1, policy.AUTO: 2}
    rows.sort(key=lambda r: (order.get(r["level"], 3), r["scheduled_on"], r["event_id"]))
    return [_message_row(r, registry) for r in rows]


@app.get("/api/messages/{message_id}")
def message_detail(message_id: str):
    with store.connect() as conn:
        message = store.draft(conn, message_id)
        if not message:
            raise HTTPException(404)
        registry, cache = _registry_state(conn)
        m = pipeline.assess_all(conn, cache, [message])[0]
    d = date.fromisoformat(m["scheduled_on"])
    rationale = []
    if m["question_id"]:
        q = content.question(m["question_id"])
        rationale.append({"type": "question", "title": "사전 질문에 답함", "detail": q["text"]})
    if m["article_no"]:
        a = registry.article(m["article_no"])
        why = next((t for t in m["tags"] if t.startswith("관심 주제") or t in ("행사 후기 글", "대상 독자 추정")),
                   "질문과 같은 주제" if m["question_id"] else "")
        rationale.append({"type": "article", "title": f"글 추천 · {a['title']}",
                          "detail": f"{a['topic']} · {a['audience']} 대상 · {a['published_on']} 발행 · 근거: {why}"})
    if "재참석" in m["tags"]:
        rationale.append({"type": "repeat", "title": "재참석 인사", "detail": "이전 행사 참석 이력"})
    if not registry.people[m["email"]].consent:
        rationale.append({"type": "consent", "title": "수신 미동의",
                          "detail": "운영 안내와 본인 질문에 대한 답만 허용됩니다."})
    if m["kind"] == "colleague_invite":
        profile = registry.people[m["email"]].profile_at(d)
        acc = ontology.account_insight(profile.company_key if profile else "", registry, d)
        gap = next((t.split(": ")[1] for t in m["tags"] if t.startswith("구매 위원회 공백")), None)
        rationale.append({"type": "ontology", "title": f"구매 위원회 공백 · {gap} 없음",
                          "detail": f"{acc['account']}의 참석자 역할: {', '.join(acc['roles']) or '-'}. "
                                    f"{gap}에 맞는 행사라 동반 참석을 요청합니다. 동료의 이름이나 참석 여부는 밝히지 않습니다."})
    for t in m["tags"]:
        if t.startswith("발송 간격"):
            rationale.append({"type": "frequency", "title": "발송 간격 정책", "detail": t})
    return {**_message_row(m, registry), "body": m["body"], "rationale": rationale,
            "person": _person_brief(m["email"], d, registry, cache), "sent_at": m["sent_at"], "approved_at": m["approved_at"]}


class Edit(BaseModel):
    subject: str
    body: str
    revision: int | None = None


@app.put("/api/messages/{message_id}")
def message_edit(message_id: str, edit: Edit):
    if not edit.subject.strip() or not edit.body.strip():
        raise HTTPException(422, "메일 제목과 본문을 모두 입력해 주세요.")
    issues = [i.message for i in style.check(edit.subject, edit.body)]
    with store.connect() as conn:
        if not store.update_draft(conn, message_id, edit.subject, edit.body, issues, revision=edit.revision):
            _message_conflict(conn, message_id)
    return {"issues": issues}


class MessageVersion(BaseModel):
    revision: int


def _message_conflict(conn, message_id: str):
    if not store.draft(conn, message_id):
        raise HTTPException(404, "메일을 찾을 수 없습니다.")
    raise HTTPException(409, "다른 작업으로 메일의 내용이나 상태가 변경되었습니다. 최신 상태를 확인해 주세요.")


@app.post("/api/messages/{message_id}/{action}")
def message_action(message_id: str, action: str, version: MessageVersion | None = None):
    status = {"approve": "approved", "skip": "skipped", "reopen": "pending"}.get(action)
    if not status:
        raise HTTPException(400)
    with store.connect() as conn, store.atomic(conn):
        if action == "approve":
            store.lock_consent(conn)
        message = store.draft(conn, message_id)
        if not message:
            raise HTTPException(404, "메일을 찾을 수 없습니다.")
        revision = version.revision if version is not None else message["revision"]
        if action == "approve" and message["status"] == "pending" and revision == message["revision"]:
            _, cache = _registry_state(conn)
            assessed = pipeline.assess_all(conn, cache, [message])[0]
            if assessed["level"] == policy.BLOCK:
                detail = next(f.detail for f in assessed["findings"] if f.level == policy.BLOCK)
                raise HTTPException(409, detail)
        if not store.transition_draft(conn, message_id, status, revision=revision):
            _message_conflict(conn, message_id)
        store.audit(conn, "검토자", f"message.{action}", message_id)
    return {"ok": True, "status": status}


class ReviewBatch(BaseModel):
    revisions: dict[str, int]


def _check_review_event(registry: Registry, event: str | None) -> None:
    if event is not None and event not in set(registry.events["event_id"]):
        raise HTTPException(404, "행사를 찾을 수 없습니다.")


@app.post("/api/review/approve-auto")
def review_approve_auto(event: str | None = None, batch: ReviewBatch | None = None):
    with store.connect() as conn, store.atomic(conn):
        store.lock_consent(conn)
        registry, cache = _registry_state(conn)
        _check_review_event(registry, event)
        revisions = batch.revisions if batch is not None else None
        n = pipeline.approve_auto(conn, cache, event, revisions=revisions)
        result = {"approved": n, "changed": len(revisions) - n if revisions is not None else 0}
        store.audit(conn, "검토자", "review.approve_auto", event or "전체", result)
        return result


@app.post("/api/review/send")
def review_send(event: str | None = None, as_of: date | None = None, batch: ReviewBatch | None = None):
    with store.connect() as conn, store.atomic(conn):
        store.lock_consent(conn)
        registry, cache = _registry_state(conn)
        _check_review_event(registry, event)
        result = pipeline.record_approved(conn, cache, event, as_of or DEMO_AS_OF,
                                          revisions=batch.revisions if batch is not None else None)
        store.audit(conn, "검토자", "review.send", event or "전체", result)
        return result


# ── 연락처 · 계정 ───────────────────────────────────────────────────────

@app.get("/api/contacts")
def contacts(q: str = "", stage: str | None = None, segment: str | None = None, as_of: str | None = None):
    d = _as_of(as_of)
    with store.connect() as conn:
        registry, cache = _registry_state(conn)
    rows = [_person_brief(e, d, registry, cache) for e in registry.people]
    q = q.strip().casefold()
    if q:
        rows = [r for r in rows if any(q in (r[field] or "").casefold() for field in ("name", "company", "email"))]
    if stage:
        rows = [r for r in rows if r["stage"] == stage]
    if segment == "repeat":
        rows = [r for r in rows if r["attended"] > 1]
    elif segment == "no_consent":
        rows = [r for r in rows if not r["consent"]]
    elif segment == "qualified":
        rows = [r for r in rows if r["qualified"]]
    return sorted(rows, key=lambda r: (-r["score"], r["name"]))


@app.get("/api/contacts/{email}")
def contact_detail(email: str, as_of: str | None = None):
    d = _as_of(as_of)
    with store.connect() as conn:
        registry, cache = _registry_state(conn)
        p = registry.people.get(email)
        if p is None:
            raise HTTPException(404)
        tl = analytics.timeline(conn, registry, p, d)
    s = cache.scores(d).get(email)
    detail = ({"total": s.total, "fit": s.fit, "engagement": s.engagement, "stage": s.stage_label,
               "signals": [x.__dict__ for x in s.signals], "triggers": s.triggers}
              if s else {"total": 0, "fit": 0, "engagement": 0, "stage": "-", "signals": [], "triggers": []})
    profile = p.profile_at(d)
    company = profile.company_key if profile else p.company_key
    peers = [_person_brief(x.email, d, registry, cache) for x in registry.accounts_at(d).get(company, [])
             if x.email != email and any(registry.event(a.event_id)["event_date"] <= d for a in x.attendances)]
    return {**_person_brief(email, d, registry, cache),
            "score_detail": detail,
            "attendances": [{"event_id": a.event_id, "event": registry.event(a.event_id)["event_name"],
                             "date": registry.event(a.event_id)["event_date"].isoformat(),
                             "attended": a.attended, "question": a.question} for a in p.attendances
                            if registry.event(a.event_id)["event_date"] <= d],
            "timeline": tl, "peers": peers,
            "insight": ontology.person_insight(p, registry, d),
            "account_insight": ontology.account_insight(company, registry, d)}


@app.get("/api/accounts")
def accounts(as_of: str | None = None):
    d = _as_of(as_of)
    with store.connect() as conn:
        registry, _ = _registry_state(conn)
    return [a | {"insight": ontology.account_insight(a["key"], registry, d)} for a in analytics.accounts(registry, d)]


# ── 리드 ───────────────────────────────────────────────────────────────

@app.get("/api/leads")
def leads(as_of: str | None = None, event: str | None = None):
    d = _as_of(as_of)
    with store.connect() as conn:
        form = store.form_data(conn)
        registry, _ = _registry_state(conn, form)
        if event is not None:
            _event_or_404(registry, event)
        rows = analytics.lead_work(conn, d, event_id=event)
        event_operations = store.event_operations(conn)
        sources = {("note", str(n["id"])): n for n in form["notes"]} | {
            ("survey", f"{s['event_id']}:{s['response_id']}"): s for s in form["surveys"]}
        messages = {}
        for m in store.drafts(conn):
            if analytics.event_messages_as_of([m], event_operations.get(m["event_id"], {}), d):
                messages.setdefault(m["email"], []).append(m)
    events = dict(zip(registry.events["event_id"], registry.events["event_name"]))
    out = []
    assignment_available = operations.local_enabled()
    for h in rows:
        p = registry.people.get(h["email"])
        if p is None:
            continue
        can_assign = assignment_available and h["status"] == "open"
        if h["status"] != "open" and analytics.lead_is_open(h, d):
            h = h | {"status": "open", "contacted_on": None, "note": None, "outcome": None}
        days = (date.fromisoformat(h["due_on"]) - d).days
        on_time = h["contacted_on"] and h["contacted_on"] <= h["due_on"]
        profile = p.profile_at(d)
        company_key = profile.company_key if profile else p.company_key
        context = sales.card_context(p, registry, d, messages.get(p.email, []))
        score_card = h["card"]
        if score_card.get("scored_on", "") > d.isoformat():
            historical_score = scoring.score(p, registry, d)
            score_card = sales.score_context(historical_score, d)
            h = h | {"priority": historical_score.tier or 5,
                     "reasons": historical_score.triggers or [f"MQL · 점수 {historical_score.total}"]}
        out.append({**h, "card": score_card | context, "assignment_available": can_assign,
                    "latest_request": sales.latest_request(h, p, context, events, sources),
                    "insight": ontology.person_insight(p, registry, d),
                    "account_insight": ontology.account_insight(company_key, registry, d),
                    "simulated": analytics.is_simulated(h), "name": profile.name if profile else p.name,
                    "company": profile.company if profile else p.company, "title": profile.title if profile else p.title,
                    "latest_request_event": events.get(h["latest_request_event_id"]),
                    "event": events.get(h["event_id"], h["event_id"]), "days_left": days,
                    "sla": ("met" if h["status"] != "open" and on_time else
                            "late" if h["status"] != "open" else
                            "overdue" if days < 0 else "due_soon" if days <= 2 else "on_track")})
    return sorted(out, key=lambda r: (r["status"] != "open", r["priority"], r["days_left"]))


class LeadAssignment(BaseModel):
    email: str
    assignee: str | None = Field(max_length=80)
    follow_up_id: int | None = Field(default=None, gt=0)


@app.post("/api/leads/{event_id}/assign")
def lead_assign(event_id: str, body: LeadAssignment, as_of: str | None = None,
                follow_up_id: int | None = Query(default=None, gt=0)):
    if not operations.local_enabled():
        raise HTTPException(404)
    if follow_up_id is not None and body.follow_up_id is not None and follow_up_id != body.follow_up_id:
        raise HTTPException(422, "추가 연락 요청을 하나만 선택해 주세요.")
    follow_up_id = body.follow_up_id or follow_up_id
    email = body.email.strip().lower()
    assignee = body.assignee.strip() if body.assignee is not None else None
    if not email or assignee == "":
        raise HTTPException(422, "연락처와 담당자 이름을 확인해 주세요.")
    day = _as_of(as_of)
    with store.connect() as conn, store.atomic(conn):
        outcome, previous = store.assign_lead(conn, event_id, email, day, assignee, follow_up_id)
        if outcome == "missing":
            raise HTTPException(404, "담당자를 지정할 영업 업무를 찾을 수 없습니다.")
        if outcome == "unavailable":
            raise HTTPException(409, "기준일까지 생성된 미연락 업무에만 담당자를 지정할 수 있습니다.")
        if outcome == "changed":
            target = f"{event_id}/{email}" if follow_up_id is None else f"{event_id}/{email}/{follow_up_id}"
            store.audit(conn, "영업 담당", "lead.assign", target,
                        {"previous_assignee": previous, "assignee": assignee, "as_of": day.isoformat()})
    return {"ok": True, "assignee": assignee, "changed": outcome == "changed"}


class Contacted(BaseModel):
    note: str = ""
    contacted_on: date | None = None
    outcome: Literal["answered", "materials_sent", "meeting_scheduled", "declined"] | None = None


@app.post("/api/leads/follow-ups/{follow_up_id}/contacted")
def lead_follow_up_contacted(follow_up_id: int, body: Contacted, as_of: str | None = None):
    contacted_on = body.contacted_on or _as_of(as_of)
    with store.connect() as conn, store.atomic(conn):
        recorded = store.close_lead_follow_up(conn, follow_up_id, contacted_on, body.note, body.outcome)
        if recorded is None:
            raise HTTPException(404, "추가 연락 요청을 찾을 수 없습니다.")
        if recorded:
            store.audit(conn, "영업 담당", "lead.follow_up_contacted", str(follow_up_id), {"outcome": body.outcome})
    return {"ok": True, "already_recorded": not recorded}


@app.post("/api/leads/{email}/{event_id}/contacted")
def lead_contacted(email: str, event_id: str, body: Contacted, as_of: str | None = None):
    contacted_on = body.contacted_on or _as_of(as_of)
    email = email.strip().lower()
    with store.connect() as conn, store.atomic(conn):
        recorded = store.close_handoff(conn, email, event_id, contacted_on, body.note, body.outcome)
        if recorded is None:
            raise HTTPException(404, "연락을 기록할 리드를 찾을 수 없습니다.")
        if recorded:
            store.audit(conn, "영업 담당", "lead.contacted", f"{event_id}/{email}", {"outcome": body.outcome})
    return {"ok": True, "already_recorded": not recorded}


# ── 콘텐츠 ─────────────────────────────────────────────────────────────

@app.get("/api/content")
def content_library(as_of: str | None = None):
    d = _as_of(as_of)
    asked = {}
    with store.connect() as conn:
        registry, _ = _registry_state(conn)
        reviewed = store.reviewed_answers(conn)
        used = {}
        for m in store.drafts(conn):
            if m["question_id"]:
                used[m["question_id"]] = used.get(m["question_id"], 0) + 1
    for p in registry.people.values():
        for a in p.attendances:
            if a.question_id:
                asked[a.question_id] = asked.get(a.question_id, 0) + 1
    answers = [{"id": q["id"], "question": q["text"], "topic": q["topic"], "answer": q["answer"],
                "needs_sales": bool(q.get("needs_sales")), "sales_reason": q.get("sales_reason"),
                "asked": asked.get(q["id"], 0), "used": used.get(q["id"], 0), "reviewed": q["id"] in reviewed,
                "articles": [{"no": n, "title": registry.article(n)["title"],
                              "published_on": registry.article(n)["published_on"].isoformat()} for n in q["articles"]]}
               for q in question_map()]
    answers.sort(key=lambda a: -a["asked"])
    arts = registry.articles.sort_values("published_on", ascending=False).to_dict("records")
    for a in arts:
        a["published_on"] = a["published_on"].isoformat()
    return {"answers": answers, "gap": analytics.content_gap(registry, d), "articles": arts, "as_of": d.isoformat()}


class Review(BaseModel):
    reviewed: bool


@app.post("/api/content/answers/{question_id}/review")
def answer_review(question_id: str, body: Review):
    question = next((item for item in question_map() if item["id"] == question_id), None)
    if not question or question.get("needs_sales"):
        raise HTTPException(404, "검수할 수 있는 답변을 찾을 수 없습니다.")
    with store.connect() as conn:
        store.set_answer_reviewed(conn, question_id, body.reviewed)
    return {"ok": True}


# ── 분석 · 정책 ─────────────────────────────────────────────────────────

@app.get("/api/analytics")
def analytics_view(as_of: str | None = None, event: str | None = None):
    d = _as_of(as_of)
    with store.connect() as conn:
        registry, _ = _registry_state(conn)
        rows = analytics.event_rows(conn, registry, d)
        selected = None
        if event is not None:
            details = _event_or_404(registry, event)
            selected = {"event_id": event, "name": details["event_name"], "date": details["event_date"].isoformat()}
            rows = [row for row in rows if row["event_id"] == event]
        if selected:
            health, accounts, segments = None, [], {"sectors": [], "stages": []}
        else:
            lead_emails = {h["email"] for h in analytics.handoffs_as_of(conn, d)}
            health = analytics.data_health(registry)
            accounts = analytics.accounts(registry, d)[:12]
            segments = ontology.segments(registry, d, lead_emails)
        return {"as_of": d.isoformat(), "selected_event": selected,
                "kpis": analytics.kpis(conn, registry, d, event_id=event), "events": rows,
                "lifecycle": analytics.lifecycle(conn, registry, d, event_id=event), "gap": analytics.content_gap(registry, d),
                "health": health, "accounts": accounts, "segments": segments,
                "lead_sla_days": scoring.model()["handoff_sla_days"]}


@app.get("/api/ontology/graph")
def ontology_graph(as_of: str | None = None):
    d = _as_of(as_of)
    with store.connect() as conn:
        registry, cache = _registry_state(conn)
    return ontology.graph(registry, d, cache.scores(d))


@app.get("/api/policies")
def policies():
    return {"approval": policy.policies()["approval"]["rules"], "frequency": policy.policies()["frequency"],
            "targets": policy.policies()["targets"], "ontology": ontology.schema(), "integration": integration_schema(),
            "consent": policy.policies()["consent"], "scoring": scoring.model(),
            "style": rules()["style"], "sender": rules()["sender"]}


# ── 신청 · 체크인 · 직원 메모 ─────────────────────────────────────────────

ROLE_LABELS = {  # 신청 양식의 직무 선택지 → 대상 독자(구매 역할 판단에 씀)
    "경영진": "대표 · 임원", "HR 담당자": "HR · 인사", "교육 담당자": "교육 담당", "DX 담당자": "DX · 혁신",
    "IT 담당자": "IT · 정보보안", "개발팀장": "개발 · 데이터", "현업 팀장": "현업 부서",
}


def _stamp(as_of: str | None) -> str:
    """현장 기록 시각. 데모에서는 화면의 기준일을 '오늘'로 씁니다."""
    from datetime import datetime
    return f"{_as_of(as_of).isoformat()}T{datetime.now():%H:%M:%S}"


def _form_events(registry: Registry) -> list[dict]:
    df = registry.events[registry.events["form"].astype(bool)].sort_values("event_date")
    return [{"id": e["event_id"], "name": e["event_name"], "date": e["event_date"].isoformat(),
             "type": e["event_type"], "demo": bool(e["demo"])} for e in df.to_dict("records")]


class RegistrationRow(BaseModel):
    name: str | None = None
    email: str | None = None
    company: str | None = None
    title: str | None = None
    question: str | None = None
    role: str | None = None
    interests: list[str] | None = None
    consent_ops: bool = True
    consent_marketing: bool = False
    consent_sales: bool | None = None


class IntegrationPayload(BaseModel):
    source: str = "이음러닝 신청 어드민"
    rows: list[RegistrationRow]


def _verify(raw: bytes, signature: str | None) -> None:
    """IEUM_HOOK_SECRET이 있으면 서명을 요구합니다. 없으면 개발, 데모 모드로 통과시킵니다."""
    if not integration.verify_signature(raw, signature, os.environ.get("IEUM_HOOK_SECRET")):
        raise HTTPException(401, "서명이 맞지 않습니다. X-Signature: sha256=<HMAC-SHA256(본문, IEUM_HOOK_SECRET)>")


def _triage_new_questions(conn, rows: list[dict]) -> list[dict]:
    """19종과 글자가 다른 사전 질문을 분류해 둡니다. 확신도가 낮으면 검수 대기로 남습니다."""
    from ieum.core.records import question_id_for
    done = []
    for text in dict.fromkeys(r["question"].strip() for r in rows if isinstance(r.get("question"), str)):
        if not text or question_id_for(text) or store.question_triage(conn, text):
            continue
        out, mode, run_id = triage_question(text, conn=conn)
        store.save_question_triage(conn, text, out["question_id"], out["needs_sales"], float(out["confidence"]),
                                   out.get("reason", ""), mode, run_id)
        done.append({"question": text, **out, "mode": mode,
                     "applied": bool(out["question_id"]) and out["confidence"] >= store.TRIAGE_AUTO_CONFIDENCE})
    return done


@app.post("/api/integrations/registrations/{event_id}")
async def receive_registrations(event_id: str, request: Request, as_of: str | None = None,
                                x_signature: str | None = Header(None),
                                idempotency_key: str | None = Header(None)):
    """기존 신청 시스템의 트리거. 신청 명단을 받아 연락처에 합치고 입장 코드, QR 주소를 돌려줍니다.

    - X-Signature: IEUM_HOOK_SECRET이 설정되어 있으면 필수 (HMAC-SHA256)
    - Idempotency-Key: 같은 키로 다시 보내면 처음 응답을 그대로 돌려줍니다 (재시도 안전)
    """
    raw = await request.body()
    _verify(raw, x_signature)
    try:
        body = IntegrationPayload.model_validate_json(raw)
    except ValidationError as exc:
        raise HTTPException(422, "신청 명단 형식을 확인해 주세요.") from exc
    return await run_in_threadpool(_receive, event_id, body, as_of, idempotency_key)


def _receive(event_id: str, body: IntegrationPayload, as_of: str | None, idempotency_key: str | None = None,
             *, rehearsal: bool = False) -> dict:
    key = f"{event_id}:{idempotency_key}" if idempotency_key else None
    with store.connect() as conn, store.atomic(conn):
        store.lock_consent(conn)
        operation = store.lock_event(conn, event_id)
        registry, _ = _registry_state(conn)
        event = next((item for item in _form_events(registry) if item["id"] == event_id), None)
        if not event or (rehearsal and not event["demo"]):
            raise HTTPException(404, "연동된 행사를 찾을 수 없습니다.")
        if key and (prev := store.idempotent_response(conn, key)):
            return prev | {"replayed": True}
        rows = [row.model_dump() for row in body.rows]
        accepted = integration.registration_rows(rows)
        if analytics.event_is_closed(store.drafts(conn, event_id), operation):
            if rehearsal:
                raise HTTPException(409, "마감된 행사에는 테스트 명단을 추가할 수 없습니다.")
            registered = {row["email"] for row in store.registrations(conn, event_id)}
            if any(row["email"].strip().lower() not in registered for row in accepted):
                raise HTTPException(409, "마감된 행사에는 새 신청을 추가할 수 없습니다. 기존 신청 수정만 다시 보내 주세요.")
        result = integration.receive(conn, event_id, rows, body.source, _stamp(as_of))
        result["triaged_questions"] = _triage_new_questions(conn, accepted)
        store.audit(conn, body.source, "integration.registrations", event_id,
                    {"rows": len(body.rows), "triaged": len(result["triaged_questions"])})
        if key:
            store.remember_response(conn, key, result)
    return result


@app.post("/api/integrations/demo/{event_id}")
def simulate_registrations(event_id: str, as_of: str | None = None):
    """데모: 기존 신청 시스템이 명단을 보낸 것처럼 시뮬레이션합니다."""
    if not operations.local_enabled():
        raise HTTPException(404, "테스트 명단 도구를 사용할 수 없습니다.")
    with store.connect() as conn:
        registry, _ = _registry_state(conn)
    return _receive(event_id, IntegrationPayload(source="이음러닝 신청 어드민 (데모 시뮬레이션)",
                                                 rows=integration.demo_rows(registry)), as_of, rehearsal=True)


@app.get("/api/integrations/schema")
def integration_schema():
    return {"fields": integration.FIELDS, "endpoint": "/api/integrations/registrations/{event_id}",
            "returns": "참가자별 입장 코드(code)와 QR 주소(ticket_url) — 기존 시스템의 참가 확정 메일에 넣습니다."}


class SurveyResponse(BaseModel):
    response_id: str = Field(min_length=1, max_length=120)
    token: str = Field(min_length=1, max_length=120)
    responded_on: date
    satisfaction: int = Field(ge=1, le=5)
    usefulness: int = Field(ge=1, le=5)
    recommend: int = Field(ge=1, le=5)
    helpful_part: str | None = Field(default=None, max_length=1000)
    wanted_topic: str | None = Field(default=None, max_length=160)
    adoption: Literal["예", "검토 중", "아니오", "아니요"] | None = None
    wants_contact: bool = False


@app.post("/api/integrations/surveys/{event_id}")
async def receive_survey(event_id: str, request: Request, x_signature: str | None = Header(None)):
    raw = await request.body()
    _verify(raw, x_signature)
    try:
        body = SurveyResponse.model_validate_json(raw)
    except ValidationError as exc:
        raise HTTPException(422, "설문 응답 형식을 확인해 주세요.") from exc
    return await run_in_threadpool(_receive_survey, event_id, body)


def _receive_survey(event_id: str, body: SurveyResponse) -> dict:
    response_id = body.response_id.strip()
    if not response_id:
        raise HTTPException(422, "설문 응답 번호를 입력해 주세요.")
    with store.connect() as conn, store.atomic(conn):
        store.lock_event(conn, event_id)
        registry, _ = _registry_state(conn)
        event = _event_or_404(registry, event_id)
        person = next((p for p in registry.participants(event_id)
                       if compare_digest(survey_token(p.email, event_id).encode(), body.token.strip().encode())), None)
        if not person:
            raise HTTPException(404, "행사와 연결된 설문 응답을 확인할 수 없습니다.")
        if body.responded_on < event["event_date"]:
            raise HTTPException(422, "설문 응답일은 행사일부터 사용할 수 있습니다.")
        answers = body.model_dump(exclude={"token", "response_id", "responded_on"})
        saved = store.save_survey(conn, event_id, person.email, response_id, body.responded_on, answers)
        if not saved:
            return {"saved": False, "duplicate": True, "new_leads": 0}
        registry, cache = _registry_state(conn)
        handoffs = pipeline.eligible_handoffs(conn, registry, cache, body.responded_on, person.email)
        new_leads = sum(store.save_handoff(conn, item) for item in handoffs)
        if body.wants_contact:
            pipeline.capture_contact_request(
                conn, registry, cache, body.responded_on, email=person.email, event_id=event_id,
                source="survey", source_id=f"{event_id}:{response_id}", request_text="설문에서 후속 연락을 요청했습니다.",
            )
        store.audit(conn, "설문 연동", "integration.survey", event_id,
                    {"response_id": response_id, "new_leads": new_leads})
    return {"saved": True, "duplicate": False, "new_leads": new_leads}


def _registration_view(reg: dict, registry: Registry, times: dict) -> dict:
    import segno
    ev = registry.event(reg["event_id"])
    return {**{key: reg[key] for key in ("name", "company", "code")},
            "event": {"id": reg["event_id"], "name": ev["event_name"], "date": ev["event_date"].isoformat(), **times},
            "qr_svg": segno.make(f"IEUM:{reg['token']}", error="m").svg_inline(scale=6, dark="#0E1612", border=2)}


@app.get("/api/registrations/{token}")
def registration_detail(token: str):
    with store.connect() as conn:
        reg = store.registration(conn, token)
        if not reg or reg["token"] != token:
            raise HTTPException(404, "입장권을 찾을 수 없습니다.")
        registry, _ = _registry_state(conn)
        times = operations.schedule_times(store.event_operations(conn).get(reg["event_id"], {}))
    return _registration_view(reg, registry, times)


@app.get("/api/onsite")
def onsite():
    out = []
    rehearsal_tools = operations.local_enabled()
    with store.connect() as conn:
        registry, _ = _registry_state(conn)
        event_operations = store.event_operations(conn)
        for e in _form_events(registry):
            regs = store.registrations(conn, e["id"])
            ns = store.notes(conn, e["id"])
            operation = event_operations.get(e["id"], {})
            closed = analytics.event_is_closed(store.drafts(conn, e["id"]), operation)
            out.append({**e, **operations.schedule_times(operation),
                        "registered": len(regs), "checked_in": sum(bool(r["checked_in_at"]) for r in regs),
                        "notes": len(ns), "follow_ups": sum(n["follow_up"] for n in ns),
                        "last_sync": store.last_integration(conn, e["id"]),
                        "closed": closed, "rehearsal_tools": rehearsal_tools and e["demo"] and not closed})
    return out


@app.get("/api/onsite/{event_id}")
def onsite_detail(event_id: str, as_of: str | None = None):
    d = _as_of(as_of)
    with store.connect() as conn:
        form = store.form_data(conn)
        registry, cache = _registry_state(conn, form)
        times = operations.schedule_times(store.event_operations(conn).get(event_id, {}))
    event = next((e for e in _form_events(registry) if e["id"] == event_id), None)
    if not event:
        raise HTTPException(404, "현장 운영 행사를 찾을 수 없습니다.")
    regs = [r for r in form["registrations"] if r["event_id"] == event_id]
    ns = [n for n in form["notes"] if n["event_id"] == event_id]
    scores = cache.scores(d)
    note_count = {}
    for n in ns:
        note_count[n["email"]] = note_count.get(n["email"], 0) + 1
    return {
        "event": event | times,
        "attendees": [{"token": r["token"], "code": r["code"], "name": r["name"], "company": r["company"],
                       "title": r["title"], "role_label": ROLE_LABELS.get(registry.people[r["email"]].audience or "", "-"),
                       "email": r["email"],
                       "checked_in_at": r["checked_in_at"], "notes": note_count.get(r["email"], 0),
                       "prior_events": [registry.event(a.event_id)["event_name"]
                                        for a in registry.people[r["email"]].attendances
                                        if a.attended and a.event_id != event_id and registry.event(a.event_id)["event_date"] <= d],
                       "score": scores[r["email"]].total if r["email"] in scores else 0}
                      for r in regs],
        "notes": [{**n, "name": registry.people[n["email"]].name if n["email"] in registry.people else n["email"]}
                  for n in ns],
    }


def _invites(conn, registry: Registry, cache: pipeline.ScoreCache, event_id: str, d: date) -> dict:
    event = next((e for e in _form_events(registry) if e["id"] == event_id), None)
    if not event:
        raise HTTPException(404)
    registered = {r["email"] for r in store.registrations(conn, event_id)}
    leads = {h["email"] for h in analytics.handoffs_as_of(conn, d)} | set(cache.qualified(d))
    drafted = {m["email"]: m for m in store.drafts(conn, event_id) if m["kind"] == KIND_INVITE}
    rec = ontology.invite_recommendations(registry, d, event, leads, registered)
    for item in rec["items"]:
        draft = drafted.get(item["contact"]["email"])
        item["draft_status"] = draft["status"] if draft else None
        item["draft_id"] = draft["draft_id"] if draft else None
    deadline = date.fromisoformat(event["date"]) - timedelta(days=ontology.ontology()["invite"]["min_days_before_event"])
    return {**rec, "available": d <= deadline, "deadline": deadline.isoformat()}


@app.get("/api/onsite/{event_id}/invites")
def invite_recommendations(event_id: str, as_of: str | None = None):
    with store.connect() as conn:
        registry, cache = _registry_state(conn)
        return _invites(conn, registry, cache, event_id, _as_of(as_of))


class InviteRequest(BaseModel):
    emails: list[str]


@app.post("/api/onsite/{event_id}/invites")
def create_invites(event_id: str, body: InviteRequest, as_of: str | None = None):
    d = _as_of(as_of)
    emails = set(body.emails)
    with store.connect() as conn, store.atomic(conn):
        store.lock_consent(conn)
        store.lock_event(conn, event_id)
        registry, cache = _registry_state(conn)
        rec = _invites(conn, registry, cache, event_id, d)
        if not rec["available"]:
            raise HTTPException(409, "이 행사의 초대 준비 기한이 지났습니다.")
        chosen = [i for i in rec["items"] if i["contact"]["email"] in emails and not i["draft_status"]]
        result = pipeline.create_invites(conn, registry, rec["event"], chosen, d)
        if result["saved"]:
            store.audit(conn, "행사 운영자", "event.invites", event_id, {"drafts": result["saved"]})
        return result


class CheckIn(BaseModel):
    code: str  # QR 내용(IEUM:토큰) 또는 6자리 코드


@app.post("/api/checkin/{event_id}")
def checkin(event_id: str, body: CheckIn, as_of: str | None = None):
    key = body.code.strip().removeprefix("IEUM:")
    day = _as_of(as_of)
    with store.connect() as conn, store.atomic(conn):
        operation = store.lock_event(conn, event_id)
        reg = store.registration(conn, key, event_id=event_id)
        if not reg or reg["event_id"] != event_id:
            raise HTTPException(404, "이 행사의 신청 정보를 찾지 못했습니다.")
        if not reg["checked_in_at"]:
            if analytics.event_is_closed(store.drafts(conn, event_id), operation):
                raise HTTPException(409, "행사가 종료되어 새 입장을 기록할 수 없습니다.")
            registry, _ = _registry_state(conn)
            if day < _event_or_404(registry, event_id)["event_date"]:
                raise HTTPException(409, "행사 당일부터 새 입장을 기록할 수 있습니다.")
        first = store.check_in(conn, reg["token"], _stamp(as_of))
        reg = store.registration(conn, reg["token"])
        registry, _ = _registry_state(conn)
        prev_notes = store.notes(conn, email=reg["email"])
    p = registry.people[reg["email"]]
    prior = [registry.event(a.event_id)["event_name"] for a in p.attendances if a.attended and a.event_id != event_id]
    return {"first_check_in": first, "registration": {k: reg[k] for k in ("token", "name", "company", "title", "email",
                                                                           "checked_in_at", "question")},
            "role_label": ROLE_LABELS.get(reg["role"] or p.audience or "", "-"), "prior_events": prior,
            "interests": p.interests, "notes": prev_notes}


class Note(BaseModel):
    email: str
    note: str
    follow_up: bool = False
    staff: str = "한서윤"


class NoteReview(BaseModel):
    decision: Literal["confirm", "dismiss"]


@app.post("/api/notes/{event_id}")
def add_note(event_id: str, body: Note, as_of: str | None = None):
    if not body.note.strip():
        raise HTTPException(422, "메모 내용을 입력해 주세요.")
    note = body.note.strip()
    email = body.email.strip().lower()
    stamp = _stamp(as_of)
    d = date.fromisoformat(stamp[:10])
    lead_result = None
    with store.connect() as conn:
        registry, _ = _registry_state(conn)
        _event_or_404(registry, event_id)
        out, mode, run_id = triage_note(note, conn=conn, subject=f"{event_id}/{email}")
        request_kind = out["request"] if out["request"] != "none" else None
        promised = out.get("follow_up_promised", False)
        evidence = out.get("evidence") or None
        status = "confirmed" if body.follow_up else "pending" if request_kind or promised else "none"
        with store.atomic(conn):
            note_id = store.add_note(conn, event_id, email, body.staff, note, body.follow_up, stamp,
                                     request_kind, evidence, mode, run_id, confirmation_status=status,
                                     follow_up_promised=promised)
            if body.follow_up:
                registry, cache = _registry_state(conn)
                lead_result = pipeline.capture_contact_request(conn, registry, cache, d, email=email, event_id=event_id,
                                                               source="note", source_id=note_id, request_text=note)
                store.record_note_lead_result(conn, note_id, lead_result)
            store.audit(conn, body.staff, "note.add", f"{event_id}/{email}",
                        {"note_id": note_id, "follow_up": body.follow_up, "request": request_kind, "mode": mode,
                         "confirmation_status": status, "lead_result": lead_result})
    return {"ok": True, "note_id": note_id, "confirmation_status": status, "handed_off": lead_result == "new",
            "lead_result": lead_result, "detected": request_kind, "evidence": evidence,
            "follow_up_promised": promised, "mode": mode, "run_id": run_id}


@app.get("/api/notes/{event_id}/pending")
def pending_staff_notes(event_id: str, email: str | None = None):
    with store.connect() as conn:
        registry, _ = _registry_state(conn)
        _event_or_404(registry, event_id)
        rows = store.notes(conn, event_id, email.strip().lower() if email else None, status="pending")
    return {"items": [{"note_id": row["id"], "event_id": event_id, "email": row["email"],
                       "name": registry.people[row["email"]].name if row["email"] in registry.people else row["email"],
                       "staff": row["staff"], "note": row["note"], "detected": row["request"],
                       "evidence": row["evidence"], "follow_up_promised": row["follow_up_promised"],
                       "created_at": row["created_at"], "confirmation_status": row["confirmation_status"]}
                      for row in rows]}


@app.post("/api/notes/{event_id}/{note_id}/review")
def review_staff_note(event_id: str, note_id: int, body: NoteReview, as_of: str | None = None):
    stamp = _stamp(as_of)
    day = date.fromisoformat(stamp[:10])
    status = "confirmed" if body.decision == "confirm" else "dismissed"
    with store.connect() as conn, store.atomic(conn):
        note = store.staff_note(conn, event_id, note_id)
        if not note:
            raise HTTPException(404, "현장 메모를 찾을 수 없습니다.")
        if note["confirmation_status"] == "pending" and note["created_at"][:10] > day.isoformat():
            raise HTTPException(409, "메모를 남긴 날짜부터 확인할 수 있습니다.")
        if not store.review_staff_note(conn, event_id, note_id, status, stamp):
            previous = store.staff_note(conn, event_id, note_id)
            if previous["confirmation_status"] != status:
                raise HTTPException(409, "검토 대기 중인 메모만 처리할 수 있습니다.")
            return {"ok": True, "note_id": note_id, "confirmation_status": status,
                    "lead_result": previous["lead_result"], "replayed": True}
        lead_result = None
        if status == "confirmed":
            registry, cache = _registry_state(conn)
            lead_result = pipeline.capture_contact_request(
                conn, registry, cache, day, email=note["email"], event_id=event_id,
                source="note", source_id=note_id, request_text=note["note"])
            store.record_note_lead_result(conn, note_id, lead_result)
        store.audit(conn, "현장 운영자", f"note.{status}", f"{event_id}/{note['email']}",
                    {"note_id": note_id, "lead_result": lead_result})
    return {"ok": True, "note_id": note_id, "confirmation_status": status,
            "lead_result": lead_result, "replayed": False}


# ── 에이전트, 감사 기록 ────────────────────────────────────────────────

class QuestionIn(BaseModel):
    question: str


class TriageReview(BaseModel):
    text: str
    question_id: str | None = None
    needs_sales: bool


def _question_requires_review(row: dict) -> bool:
    return not row["reviewed"] and not (row["question_id"] and row["confidence"] >= store.TRIAGE_AUTO_CONFIDENCE)


def _pending_questions(conn) -> list[dict]:
    return [row for row in store.question_triage(conn) if _question_requires_review(row)]


@app.get("/api/agents")
def agents_status():
    with store.connect() as conn:
        return {"llm": agent_llm.describe(), "runs": store.agent_runs(conn, limit=30),
                "question_triage": store.question_triage(conn), "auto_confidence": store.TRIAGE_AUTO_CONFIDENCE}


@app.post("/api/agents/question-triage")
def agents_question_triage(body: QuestionIn):
    """새 사전 질문 하나를 분류해 검수 대기 목록에 넣습니다."""
    text = body.question.strip()
    if not text:
        raise HTTPException(422, "질문을 입력해 주세요.")
    with store.connect() as conn:
        stored = store.question_triage(conn, text)
        if not stored or not stored[0]["reviewed"]:
            out, mode, run_id = triage_question(text, conn=conn)
            store.save_question_triage(conn, text, out["question_id"], out["needs_sales"], float(out["confidence"]),
                                       out.get("reason", ""), mode, run_id)
            stored = store.question_triage(conn, text)
    row = stored[0]
    return {key: row[key] for key in ("question_id", "needs_sales", "confidence", "reason",
                                     "mode", "run_id", "run_status", "reviewed")} | {
        "review_required": _question_requires_review(row),
    }


@app.get("/api/agents/question-triage")
def pending_questions():
    with store.connect() as conn:
        rows = _pending_questions(conn)
    fields = ("text", "question_id", "needs_sales", "reason", "confidence", "mode", "run_status", "created_at")
    return [{key: row[key] for key in fields} for row in rows]


@app.post("/api/agents/question-triage/review")
def agents_question_review(body: TriageReview, as_of: str | None = None):
    """사람이 분류를 확정합니다. 확정한 결과는 확신도와 관계없이 개인화에 씁니다."""
    selected = next((q for q in question_map() if q["id"] == body.question_id), None)
    if body.question_id is not None and not selected:
        raise HTTPException(422, "없는 질문 종류입니다.")
    stamp = _stamp(as_of)
    day = date.fromisoformat(stamp[:10])
    text = body.text.strip()
    needs_sales = bool(selected.get("needs_sales")) if selected else body.needs_sales
    with store.connect() as conn, store.atomic(conn):
        store.lock_consent(conn)
        rows = store.question_triage(conn, text)
        if not rows:
            raise HTTPException(404, "분류 기록이 없는 질문입니다.")
        row = rows[0]
        if (not row["reviewed"] or row["question_id"] != body.question_id or row["needs_sales"] != needs_sales
                or not row["reviewed_at"]):
            store.review_question_triage(conn, text, body.question_id, needs_sales, stamp)
            store.audit(conn, "검토자", "triage.review", text[:80],
                        {"question_id": body.question_id, "needs_sales": needs_sales})
        if needs_sales:
            registry, cache = _registry_state(conn)
            pipeline.sweep_leads(conn, registry, cache, day)
    return {"ok": True}


@app.get("/api/audit")
def audit(limit: int = 100):
    with store.connect() as conn:
        return {"entries": store.audit_log(conn, limit)}


# ── 화면 ───────────────────────────────────────────────────────────────

DIST = WEB_DIST
if DIST.exists():
    app.mount("/assets", StaticFiles(directory=DIST / "assets"), name="assets")

    @app.get("/{path:path}")
    def spa(path: str):
        index = DIST / "index.html"
        target = DIST / path
        if target != index and path and target.is_file():
            return FileResponse(target)
        return FileResponse(index, headers={"Cache-Control": "no-cache"})
