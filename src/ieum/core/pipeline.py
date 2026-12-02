"""여정 실행: 행사 종료 → 초안 → 정책 평가 → 승인 → 발송 기록 → 후속 글 → 리드 전달.

- 승인은 policy.assess가 위험 요인을 찾아 자동 / 검토 / 불가로 나눕니다.
- 후속 글(마케팅 메일)은 같은 사람의 다른 연락과 최소 간격을 지킵니다. 이미 신청한 다음 행사의
  감사 메일도 예정된 연락으로 봅니다(행사 일정은 미리 알 수 있으므로).
- 행사 종료와 새 연락 요청에서 리드를 평가합니다. 운영 일정에서도 별도로 다시 평가할 수 있습니다.
"""

from collections import defaultdict
from dataclasses import replace
from datetime import date, datetime, timedelta
from pathlib import Path
from tempfile import NamedTemporaryFile

from ieum.core import drafts as drafting
from ieum.core import analytics, policy, sales, scoring
from ieum.storage import store
from ieum.settings import OUTBOX_DIR, rules
from ieum.core.records import Registry, build_registry

def thanks_date(registry: Registry, event_id: str) -> date:
    return registry.event(event_id)["event_date"] + timedelta(days=rules()["trigger_offset_days"])


class ScoreCache:
    """날짜별 리드 점수 캐시. 같은 날짜의 초안을 평가할 때 점수를 다시 계산하지 않습니다."""

    def __init__(self, registry: Registry):
        self.registry, self._by_date = registry, {}

    def scores(self, as_of: date) -> dict[str, scoring.LeadScore]:
        if as_of not in self._by_date:
            self._by_date[as_of] = scoring.score_all(self.registry, as_of)
        return self._by_date[as_of]

    def qualified(self, as_of: date) -> set[str]:
        return {e for e, s in self.scores(as_of).items() if s.qualified}

    def review_sensitive(self, as_of: date) -> set[str]:
        """메일 내용이 영업 연락과 겹칠 수 있는 리드 (MQL 또는 영업 질문 외의 요청).
        영업 질문만 있는 사람은 메일이 '담당자가 연락드린다'고만 쓰므로 겹칠 위험이 없습니다."""
        sales_q = scoring.model()["triggers"]["sales_question"]
        return {e for e, s in self.scores(as_of).items()
                if s.stage == "mql" or any(t != sales_q for t in s.triggers)}


def assess_all(conn, cache: ScoreCache, messages: list[dict]) -> list[dict]:
    """메시지마다 정책 평가 결과(level, findings)를 붙입니다."""
    reviewed = store.reviewed_answers(conn)
    for m in messages:
        q = cache.review_sensitive(date.fromisoformat(m["scheduled_on"]))
        m["level"], m["findings"] = policy.assess(m, reviewed, q)
        if m["status"] in {"pending", "approved"} and not current_consent_allows(m, cache.registry):
            m["level"] = policy.BLOCK
            m["findings"].insert(0, policy.Finding(
                "consent_required", policy.BLOCK, "최신 수신 조건 불충족",
                "현재 동의와 참석 상태에 맞지 않는 초안입니다. 이 초안은 승인하거나 발송 기록을 남길 수 없습니다.",
            ))
    return messages


def current_consent_allows(message: dict, registry: Registry) -> bool:
    recipient = registry.people.get(message["email"])
    if recipient is None:
        return False
    attendance = recipient.attendance_for(message["event_id"])
    if message["kind"] in {drafting.KIND_THANKS, drafting.KIND_THANKS_OPS, drafting.KIND_ABSENT}:
        if not attendance or not attendance.consent_ops:
            return False
        expects_attendance = message["kind"] != drafting.KIND_ABSENT
        if attendance.attended != expects_attendance:
            return False
    if message["kind"] == drafting.KIND_THANKS_OPS:
        return bool(attendance and attendance.attended and not message["article_no"])
    return bool(recipient.consent)


def _articles_by_email(conn) -> dict[str, set[int]]:
    """사람별로 이미 보냈거나 보낼 예정인 글."""
    out = defaultdict(set)
    for d in store.drafts(conn):
        if d["article_no"] and d["status"] != "skipped":
            out[d["email"]].add(d["article_no"])
    return out


def close_event(conn, registry: Registry, event_id: str, *, not_before: date | None = None) -> dict:
    planned = thanks_date(registry, event_id)
    send_on = max(planned, not_before) if not_before else planned
    composed = drafting.compose_event(registry, event_id, send_on, _articles_by_email(conn), known_on=not_before)
    saved = store.save_drafts(conn, composed, send_on)
    return {"step": "close", "event_id": event_id, "scheduled_on": send_on, "saved": saved}


class EventCloseTooEarly(ValueError):
    pass


class EventNotClosed(ValueError):
    pass


def finalize_event(conn, event_id: str, day: date, *, actor: str) -> dict:
    """최신 명단으로 종료 처리하고 행사 초안과 리드 상태를 함께 저장합니다."""
    with store.atomic(conn):
        operation = store.lock_event(conn, event_id)
        registry = build_registry(form=store.form_data(conn))
        if registry.event(event_id)["event_date"] > day:
            raise EventCloseTooEarly("행사 날짜부터 종료 처리할 수 있습니다.")
        if analytics.event_is_closed(store.drafts(conn, event_id), operation):
            return {"saved": 0, "new_leads": 0, "already_closed": True, "closed_at": operation["closed_at"]}
        result = close_event(conn, registry, event_id, not_before=day)
        at = f"{day.isoformat()}T{datetime.now():%H:%M:%S}"
        store.record_event_close(conn, event_id, at)
        new_leads = sweep_leads(conn, registry, ScoreCache(registry), day, event_id=event_id)
        store.audit(conn, actor, "event.close", event_id, {"drafts": result["saved"], "new_leads": new_leads})
        return {**result, "new_leads": new_leads, "already_closed": False, "closed_at": at}


def approve_auto(conn, cache: ScoreCache, event_id: str | None = None, *, revisions: dict[str, int] | None = None) -> int:
    pending = assess_all(conn, cache, store.drafts(conn, event_id, "pending"))
    return sum(store.transition_draft(conn, m["draft_id"], "approved", revision=m["revision"])
               for m in pending if m["level"] == policy.AUTO
               and (revisions is None or revisions.get(m["draft_id"]) == m["revision"]))


def _record_draft(conn, d: dict, recorded_on: date) -> bool:
    with store.atomic(conn):
        if not store.transition_draft(conn, d["draft_id"], "sent", revision=d["revision"], sent_on=recorded_on):
            return False
        path = OUTBOX_DIR / d["event_id"] / f"{d['draft_id']}.txt"
        path.parent.mkdir(parents=True, exist_ok=True)
        temporary = None
        try:
            with NamedTemporaryFile(dir=path.parent, mode="w", encoding="utf-8", delete=False) as copy:
                temporary = Path(copy.name)
                copy.write(f"To: {d['email']}\nSubject: {d['subject']}\nDate: {d['scheduled_on']}\n\n{d['body']}\n")
            temporary.replace(path)
        finally:
            if temporary is not None:
                temporary.unlink(missing_ok=True)
    return True


def send_approved(conn, event_id: str | None = None) -> int:
    """기존 데모 재현에서 승인된 과거 초안을 각 예정일에 기록합니다."""
    approved = store.drafts(conn, event_id=event_id, status="approved")
    return sum(_record_draft(conn, d, date.fromisoformat(d["scheduled_on"])) for d in approved)


def ready_to_record(message: dict, day: date) -> bool:
    return (message["status"] == "approved" and message["level"] != policy.BLOCK
            and message["scheduled_on"] <= day.isoformat())


def record_approved(conn, cache: ScoreCache, event_id: str | None, as_of: date,
                    *, revisions: dict[str, int] | None = None) -> dict[str, int]:
    """운영 화면의 데모 기록은 현재 정책을 충족하고 예정일이 지난 승인분에만 남깁니다."""
    approved = assess_all(conn, cache, store.drafts(conn, event_id, "approved"))
    result = {"sent": 0, "deferred": 0, "blocked": 0, "changed": 0, "failed": 0}
    remaining = set(revisions or ())
    for d in approved:
        draft_id = d["draft_id"]
        if d["level"] == policy.BLOCK:
            remaining.discard(draft_id)
            result["blocked"] += 1
        elif date.fromisoformat(d["scheduled_on"]) > as_of:
            remaining.discard(draft_id)
            result["deferred"] += 1
        elif revisions is None or revisions.get(draft_id) == d["revision"]:
            remaining.discard(draft_id)
            try:
                key = "sent" if _record_draft(conn, d, as_of) else "changed"
            except OSError:
                key = "failed"
            result[key] += 1
    result["changed"] += len(remaining)
    return result


def _touches_by_email(conn, registry: Registry) -> dict[str, list[date]]:
    """사람별 예정·발송된 연락 날짜. 신청한 행사의 감사 메일 예정일도 포함합니다."""
    touches = defaultdict(list)
    for d in store.drafts(conn):
        if d["status"] != "skipped":
            touches[d["email"]].append(date.fromisoformat(d.get("recorded_on") or d["scheduled_on"]))
    for p in registry.people.values():
        for a in p.attendances:
            touches[p.email].append(thanks_date(registry, a.event_id))
    return touches


def respect_gap(proposed: date, touches: list[date], gap: int) -> date:
    """proposed가 다른 연락과 gap일 안쪽이면, 겹치는 연락 gap일 뒤로 미룹니다."""
    when = proposed
    while True:
        clash = [t for t in touches if abs((when - t).days) < gap]
        if not clash:
            return when
        when = max(clash) + timedelta(days=gap)


def schedule_followups(conn, registry: Registry, event_id: str, *, not_before: date | None = None) -> dict:
    gap = policy.policies()["frequency"]["min_gap_days"]
    first = thanks_date(registry, event_id)
    planned = analytics.followups_due_date(registry, event_id)
    if not_before:
        planned = max(planned, not_before)
    touches = _touches_by_email(conn, registry)
    sent_articles = _articles_by_email(conn)
    existing = {m["email"] for m in store.drafts(conn, event_id) if m["kind"] == drafting.KIND_FOLLOWUP}
    saved, deferred = 0, 0
    for person in registry.participants(event_id):
        if person.email in existing:
            continue
        when = respect_gap(planned, touches[person.email], gap)
        draft = drafting.compose_followup(person, event_id, registry, first, when, sent_articles[person.email],
                                           known_on=not_before)
        if draft is None:
            continue
        if when != planned:
            draft.tags.append(f"발송 간격 조정 {planned:%m-%d}→{when:%m-%d}")
        inserted = store.save_drafts(conn, [draft], when, replace_pending=False)
        saved += inserted
        deferred += inserted if when != planned else 0
    return {"step": "followup", "event_id": event_id, "scheduled_on": planned,
            "saved": saved, "deferred": deferred}


def prepare_event_followups(conn, event_id: str, day: date, *, actor: str, registry: Registry | None = None) -> dict:
    """Use the same event state for manual and scheduled D+14 preparation."""
    with store.atomic(conn):
        operation = store.lock_event(conn, event_id)
        if registry is None:
            registry = build_registry(form=store.form_data(conn))
        due_on = analytics.followups_due_date(registry, event_id)
        drafts = store.drafts(conn, event_id)
        if not analytics.event_is_closed(drafts, operation, day):
            raise EventNotClosed("행사를 종료한 후 후속 글을 준비할 수 있습니다.")

        already_checked = analytics.followups_checked_on(operation, due_on, day) is not None
        had_drafts = any(draft["kind"] == drafting.KIND_FOLLOWUP for draft in drafts)
        result = schedule_followups(conn, registry, event_id, not_before=day)
        if day >= due_on:
            stamp = f"{day.isoformat()}T{datetime.now():%H:%M:%S}"
            store.record_followups(conn, event_id, stamp, due_on)
        store.audit(conn, actor, "event.followups", event_id, {"drafts": result["saved"]})
        return {
            **result, "due_on": due_on, "awaiting_window": day < due_on and not result["saved"],
            "already_planned": (already_checked or had_drafts) and not result["saved"],
        }


def eligible_handoffs(conn, registry: Registry, cache: ScoreCache, as_of: date,
                      email: str | None = None) -> list[sales.Handoff]:
    from ieum.core.scoring import model
    scores = cache.scores(as_of)
    if email is not None:
        scores = {email: scores[email]} if email in scores else {}
    sent = defaultdict(list)
    for d in store.drafts(conn, status="sent"):
        if d["email"] in scores and d["scheduled_on"] <= as_of.isoformat():
            sent[d["email"]].append(d)
    return sales.qualify(registry, as_of, model()["handoff_sla_days"], sent, scores)


def sweep_leads(conn, registry: Registry, cache: ScoreCache, as_of: date, *, event_id: str | None = None) -> int:
    """새 연락처를 전달하고 미연락 리드의 강한 신호를 반영합니다."""
    handoffs = eligible_handoffs(conn, registry, cache, as_of)
    if event_id is not None:
        handoffs = [item for item in handoffs if item.event_id == event_id]
    # 서버가 동시에 재평가해도 연락처 잠금 순서는 같아야 합니다.
    return sum(store.save_handoff(conn, handoff) for handoff in sorted(handoffs, key=lambda item: item.email))


def capture_contact_request(conn, registry: Registry, cache: ScoreCache, as_of: date, *,
                            email: str, event_id: str, source: str, source_id: str | int,
                            request_text: str) -> str | None:
    """새 요청은 활성 리드를 보강하고, 완료 뒤 생긴 요청은 별도 작업으로 보관합니다."""
    handoffs = eligible_handoffs(conn, registry, cache, as_of, email)
    if not handoffs:
        return None
    handoff = handoffs[0]
    with store.atomic(conn):
        if store.handoff_request_recorded(conn, source, source_id):
            return None
        created = store.save_handoff(conn, handoff)
        existing = store.primary_handoff(conn, email)
        stamp = as_of.isoformat()
        if existing["status"] == "open":
            if existing["created_on"] > stamp:
                return None
            store.record_handoff_request(conn, email, existing["event_id"], event_id, as_of, source, source_id)
            return "new" if created else "updated"
        if existing["contacted_on"] and existing["contacted_on"] > stamp:
            return None
        priority, trigger = (2, "contact_request") if source == "survey" else (1, "staff_follow_up")
        model = scoring.model()
        follow_up = replace(handoff, event_id=event_id, priority=priority, reasons=[model["triggers"][trigger]],
                            card=handoff.card | {"tier": priority, "tier_label": model["tiers"].get(priority)})
        if store.save_lead_follow_up(conn, follow_up, source, source_id, request_text):
            return "follow_up"
    return None


def run_demo(conn, registry: Registry, auto_approve: bool = True) -> list[dict]:
    """3분기 행사 6건을 처음부터 돌립니다. auto_approve는 정책상 자동 승인 대상만 승인합니다."""
    cache, log = ScoreCache(registry), []
    past = registry.events[~registry.events["form"].astype(bool)]  # 예정 행사(표준 신청 양식)는 제외
    for event_id in past.sort_values("event_date")["event_id"]:
        event_day = registry.event(event_id)["event_date"]
        for step in (close_event, schedule_followups):
            result = step(conn, registry, event_id)
            if auto_approve:
                result["approved"] = approve_auto(conn, cache, event_id)
                result["sent"] = send_approved(conn, event_id)
            log.append(result)
        store.record_event_close(conn, event_id, event_day.isoformat())
        due = analytics.followups_due_date(registry, event_id)
        store.record_followups(conn, event_id, due.isoformat(), due)
    start = past["event_date"].min()
    end = max(past["event_date"].max() + timedelta(days=analytics.FOLLOWUP_OFFSET_DAYS), date(2026, 9, 30))
    day, handed = start, 0
    while day <= end:
        handed += sweep_leads(conn, registry, cache, day)
        day += timedelta(days=1)
    log.append({"step": "leads", "through": end, "handoffs": handed})
    return log


def create_invites(conn, registry: Registry, event: dict, recommendations: list[dict], as_of: date) -> dict:
    """선택한 초대 추천을 검토함 초안으로 만듭니다. 발송 간격 정책을 지키고, 행사에 너무 임박하면 만들지 않습니다."""
    from ieum.core.ontology import ontology
    gap = policy.policies()["frequency"]["min_gap_days"]
    deadline = date.fromisoformat(event["date"]) - timedelta(days=ontology()["invite"]["min_days_before_event"])
    touches = _touches_by_email(conn, registry)
    saved, skipped = 0, []
    for rec in recommendations:
        email = rec["contact"]["email"]
        when = respect_gap(as_of, [t for t in touches[email] if t != date.fromisoformat(event["date"]) + timedelta(days=1)], gap)
        if when > deadline:
            skipped.append({"email": email, "reason": f"발송 간격 때문에 {when:%m-%d}로 밀려 행사에 너무 임박함"})
            continue
        draft = drafting.compose_invite(registry.people[email], rec, event, when)
        if when != as_of:
            draft.tags.append(f"발송 간격 조정 {as_of:%m-%d}→{when:%m-%d}")
        saved += store.save_drafts(conn, [draft], when)
        touches[email].append(when)
    return {"saved": saved, "skipped": skipped}
