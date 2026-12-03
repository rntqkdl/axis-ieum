"""지표 체계.

북극성 지표: 참석자 중 행사 후 48시간 안에 '자기 신호에 맞춘' 연락을 받은 비율.
선행 지표는 속도(첫 연락까지 걸린 날), 적합성(명시 신호 / 추정 / 일반), 도달(글 전달), 전환(리드, SLA)으로 나눕니다.
데이터 상태(신원 확인, 설문 식별)는 모든 지표의 전제이므로 따로 봅니다.
"""

from collections import Counter, defaultdict
from datetime import date, timedelta
from statistics import median

from ieum.core import scoring
from ieum.storage import store
from ieum.settings import question_map
from ieum.core.drafts import KIND_ABSENT, KIND_FOLLOWUP, KIND_THANKS, KIND_THANKS_OPS
from ieum.connectors.customer_files import load_rosters
from ieum.core.records import REQUEST_LABELS, Registry

THANKS_KINDS = {KIND_THANKS, KIND_THANKS_OPS}
CLOSE_KINDS = THANKS_KINDS | {KIND_ABSENT}
FOLLOWUP_OFFSET_DAYS = 14
EXPLICIT_TAGS = {"질문 답변", "영업 답변 예정", "재참석"}


SIMULATED_NOTE = "데모 시뮬레이션"
CONTACT_OUTCOME_LABELS = {
    "answered": "문의 답변",
    "materials_sent": "자료 전달",
    "meeting_scheduled": "미팅 일정 확정",
    "declined": "추가 연락 희망 없음",
}


def is_simulated(lead: dict) -> bool:
    """데모에서 '기한 안에 연락했다고 가정'한 리드. 실제 성과가 아니므로 SLA 집계에서 뺍니다."""
    return bool(lead.get("note") and lead["note"].startswith(SIMULATED_NOTE))


def relevance(message: dict) -> str:
    """메시지가 어떤 신호로 맞춰졌는지: explicit(본인 신호) / inferred(직함 추정) / generic."""
    tags = message["tags"]
    if any(t in EXPLICIT_TAGS or t.startswith("관심 주제") for t in tags):
        return "explicit"
    if "대상 독자 추정" in tags:
        return "inferred"
    return "generic"


def _attendees(registry: Registry, event_id: str, as_of: date):
    return [p for p in registry.participants(event_id) if p.attendance_for(event_id).attended_by(as_of)]


def targets() -> dict:
    from ieum.core.policy import policies
    return policies()["targets"]


def _first_touch_days(registry: Registry, event_id: str, thanks: list[dict]) -> int | None:
    planned = [m["scheduled_on"] for m in thanks if m["status"] != "skipped"]
    if not planned:
        return None
    first = date.fromisoformat(min(planned))
    return (first - registry.event(event_id)["event_date"]).days


def _record_day(message: dict) -> str:
    return message.get("recorded_on") or message["scheduled_on"]


def _sent_records(messages: list[dict], as_of: date | None = None) -> list[dict]:
    """예전 데모의 발송 기록은 기록일이 없으므로 예정일을 사용합니다."""
    cutoff = as_of.isoformat() if as_of else None
    return [m for m in messages if m["status"] == "sent" and (cutoff is None or _record_day(m) <= cutoff)]


def handoffs_as_of(conn, as_of: date) -> list[dict]:
    cutoff = as_of.isoformat()
    return [handoff for handoff in store.handoffs(conn) if handoff["created_on"] <= cutoff]


def lead_is_open(handoff: dict, as_of: date) -> bool:
    return handoff["status"] == "open" or not handoff["contacted_on"] or handoff["contacted_on"] > as_of.isoformat()


def lead_work(conn, as_of: date | None = None, *, event_id: str | None = None) -> list[dict]:
    """작업을 중복 생성하지 않고 최초 전달 행사와 새 요청 행사를 함께 반환합니다."""
    requests: dict[tuple[str, str], list[dict]] = defaultdict(list)
    for request in store.handoff_requests(conn, as_of):
        requests[request["email"], request["handoff_event_id"]].append(request)
    cutoff = as_of.isoformat() if as_of else None
    rows = []
    for handoff in store.handoffs(conn) + store.lead_follow_ups(conn):
        if cutoff and handoff["created_on"] > cutoff:
            continue
        origin = handoff["event_id"]
        history = [] if "follow_up_id" in handoff else requests.get((handoff["email"], origin), [])
        related_events = list(dict.fromkeys([origin, *(r["request_event_id"] for r in history)]))
        if event_id is not None and event_id not in related_events:
            continue
        latest = history[-1] if history else {}
        if "follow_up_id" in handoff:
            latest = {"request_event_id": origin, "requested_on": handoff["created_on"],
                      "source": handoff["source"], "source_id": handoff["source_id"]}
        rows.append({
            **handoff, "related_event_ids": related_events,
            "latest_request_event_id": latest.get("request_event_id"),
            "latest_request_on": latest.get("requested_on"),
            "latest_request_source": latest.get("source"), "latest_request_source_id": latest.get("source_id"),
        })
    return rows


def event_is_closed(messages: list[dict], operation: dict, as_of: date | None = None) -> bool:
    closed_at = operation.get("closed_at")
    if closed_at:
        return as_of is None or closed_at[:10] <= as_of.isoformat()
    # 예전 데이터는 종료 상태를 저장하지 않아 여정 초안으로 판별합니다. 초대는 행사 종료 전에도 생깁니다.
    return any(message["kind"] in CLOSE_KINDS | {KIND_FOLLOWUP} for message in messages)


def followups_due_date(registry: Registry, event_id: str) -> date:
    return registry.event(event_id)["event_date"] + timedelta(days=FOLLOWUP_OFFSET_DAYS)


def followups_checked_on(operation: dict, due_on: date, as_of: date | None = None) -> str | None:
    first = operation.get("followups_at")
    last = operation.get("followups_checked_at")
    cutoff = as_of.isoformat() if as_of else None
    due = due_on.isoformat()
    dates = [stamp[:10] for stamp in (first, last)
             if stamp and stamp[:10] >= due and (cutoff is None or stamp[:10] <= cutoff)]
    return max(dates, default=None)


def event_messages_as_of(messages: list[dict], operation: dict, as_of: date | None) -> list[dict]:
    """저장된 종료 날짜보다 과거에는 종료 후 만들어진 작업을 표시하지 않습니다."""
    closed_at = operation.get("closed_at")
    if as_of and closed_at and closed_at[:10] > as_of.isoformat():
        return [m for m in messages if m["kind"] not in CLOSE_KINDS | {KIND_FOLLOWUP}]
    return messages


def event_rows(conn, registry: Registry, as_of: date | None = None, *, include_upcoming: bool = False) -> list[dict]:
    """행사별 운영 현황. as_of를 주면 그날까지 열린 행사만 (예정 행사는 성과에 넣지 않음)."""
    msgs = store.drafts(conn)
    leads = handoffs_as_of(conn, as_of) if as_of else store.handoffs(conn)
    operations = store.event_operations(conn)
    goal = targets()["first_touch_days"]
    checked_ins: Counter[str] = Counter()
    survey_counts: Counter[str] = Counter()
    if as_of:
        cutoff = as_of.isoformat()
        checked_ins.update(r["event_id"] for r in store.registrations(conn)
                           if r["checked_in_at"] and r["checked_in_at"][:10] <= cutoff)
        survey_counts.update(s.event_id for p in registry.people.values() for s in p.surveys
                             if s.responded_on and s.responded_on <= as_of)
        if not registry.unidentified_survey.empty:
            survey_counts.update(r.event_id for r in registry.unidentified_survey.itertuples()
                                 if r.responded_on and r.responded_on <= as_of)
    rows = []
    for e in registry.events.sort_values("event_date").to_dict("records"):
        upcoming = as_of is not None and e["event_date"] > as_of
        if upcoming and not include_upcoming:
            continue
        eid = e["event_id"]
        mine = [m for m in msgs if m["event_id"] == eid]
        operation = operations.get(eid, {})
        closed = not upcoming and event_is_closed(mine, operation, as_of)
        mine = event_messages_as_of(mine, operation, as_of)
        thanks = [m for m in mine if m["kind"] in THANKS_KINDS]
        sent = _sent_records(mine, as_of)
        sent_thanks = [m for m in sent if m["kind"] in THANKS_KINDS]
        touch = _first_touch_days(registry, eid, thanks) if closed else None
        followups_due_on = followups_due_date(registry, eid)
        checked_on = followups_checked_on(operation, followups_due_on, as_of)
        followups_planned = closed and (checked_on is not None or any(m["kind"] == KIND_FOLLOWUP for m in mine))
        outgoing = {"pending", "approved"}
        attended = e["attended"]
        if upcoming:
            attended = 0
        elif as_of and e.get("form"):
            attended = checked_ins[eid]
        rows.append({
            "event_id": eid, "name": e["event_name"], "date": e["event_date"].isoformat(), "type": e["event_type"],
            "applied": e["applied"], "attended": attended,
            "first_touch_days": touch, "first_touch_on_target": touch is not None and 0 <= touch <= goal,
            "messages": len(mine), "pending": sum(m["status"] == "pending" for m in mine),
            "approved": sum(m["status"] == "approved" for m in mine),
            "sent": len(sent), "thanks_sent": len(sent_thanks),
            "explicit": sum(relevance(m) == "explicit" for m in sent_thanks),
            "mix": {k: sum(relevance(m) == k for m in sent) for k in ("explicit", "inferred", "generic")},
            "followups": sum(m["kind"] == KIND_FOLLOWUP and m["status"] != "skipped" for m in mine),
            "articles": sum(bool(m["article_no"]) for m in sent),
            "leads": sum(h["event_id"] == eid for h in leads),
            "survey_responses": survey_counts[eid] if as_of else e["survey_count"],
            "closed": closed,
            "closed_at": operation.get("closed_at") if closed else None,
            "followups_planned": followups_planned,
            "followups_due_on": followups_due_on.isoformat(),
            "followups_checked_on": checked_on if closed else None,
            "stage": ("not_started" if not closed
                      else "review" if any(m["kind"] in CLOSE_KINDS and m["status"] in outgoing for m in mine)
                      else "nurture" if not followups_planned or any(
                          m["kind"] == KIND_FOLLOWUP and m["status"] in outgoing for m in mine)
                      else "complete"),
        })
    return rows


def kpis(conn, registry: Registry, as_of: date, *, event_id: str | None = None) -> dict:
    """운영 지표와 목표. 화면은 목표 대비로만 보여 줍니다."""
    t = targets()
    rows = event_rows(conn, registry, as_of)
    if event_id is not None:
        rows = [row for row in rows if row["event_id"] == event_id]
    event_dates = {r["event_id"]: date.fromisoformat(r["date"]) for r in rows}
    sent = [m for m in _sent_records(store.drafts(conn), as_of) if m["event_id"] in event_dates]
    scheduled_events = [r for r in rows if r["first_touch_days"] is not None]
    touch_events = [r for r in rows if r["first_touch_days"] is not None
                    or event_dates[r["event_id"]] + timedelta(days=t["first_touch_days"]) <= as_of]
    deadlines = {event_id: day + timedelta(days=2) for event_id, day in event_dates.items()
                 if day + timedelta(days=2) <= as_of}
    attendees = {(event_id, p.email) for event_id in deadlines for p in _attendees(registry, event_id, as_of)}
    timely = set()
    for m in sent:
        event_id = m["event_id"]
        key = (event_id, m["email"])
        if key not in attendees or m["kind"] not in THANKS_KINDS or relevance(m) != "explicit":
            continue
        if event_dates[event_id] <= date.fromisoformat(_record_day(m)) <= deadlines[event_id]:
            timely.add(key)
    mix = Counter(relevance(m) for m in sent)
    leads = handoffs_as_of(conn, as_of)
    if event_id is not None:
        leads = [handoff for handoff in leads if handoff["event_id"] in event_dates]
    open_leads = [h for h in leads if lead_is_open(h, as_of)]
    closed = [h for h in leads if not lead_is_open(h, as_of) and not is_simulated(h)]
    on_time = [h for h in closed if h["contacted_on"] <= h["due_on"]]
    overdue = [h for h in open_leads if date.fromisoformat(h["due_on"]) < as_of]
    reached = {m["email"] for m in sent if m["article_no"]}
    work = lead_work(conn, as_of, event_id=event_id) if event_id is None or event_id in event_dates else []
    lead_work_metrics = lead_work_outcomes(work, as_of)
    return {
        "north_star": {"value": len(timely), "base": len(attendees), "target_pct": t["north_star_pct"],
                       "label": "행사 후 D+2 이내 맞춤 발송 기록률"},
        "speed": {"median_days": median([r["first_touch_days"] for r in scheduled_events]) if scheduled_events else None,
                  "on_target": sum(r["first_touch_on_target"] for r in touch_events),
                  "events": len(touch_events), "target_days": t["first_touch_days"]},
        "relevance": {"explicit": mix["explicit"], "inferred": mix["inferred"], "generic": mix["generic"],
                      "total": len(sent), "target_pct": t["explicit_share_pct"]},
        "reach": {"articles_delivered": sum(1 for m in sent if m["article_no"]), "contacts_reached": len(reached)},
        "leads": {"total": len(leads), "triggers": sum(not h["reasons"][0].startswith("MQL") for h in leads),
                  "mql": sum(h["reasons"][0].startswith("MQL") for h in leads), "open": len(open_leads),
                  "overdue": len(overdue), "sla_met": len(on_time), "closed": len(closed),
                  "simulated": sum(is_simulated(h) and not lead_is_open(h, as_of) for h in leads)},
        "lead_work": lead_work_metrics,
    }


def lead_work_outcomes(work: list[dict], day: date) -> dict:
    known = [lead for lead in work if not is_simulated(lead)]
    cutoff = day.isoformat()
    elapsed = [lead for lead in known if lead["due_on"] < cutoff]
    contacted = [lead for lead in known if not lead_is_open(lead, day)]
    return {
        "elapsed": len(elapsed),
        "on_time": sum(not lead_is_open(lead, day) and lead["contacted_on"] <= lead["due_on"] for lead in elapsed),
        "overdue_open": sum(lead_is_open(lead, day) for lead in elapsed),
        "upcoming_open": sum(lead_is_open(lead, day) and lead["due_on"] >= cutoff for lead in known),
        "contacted_late": sum(lead["contacted_on"] > lead["due_on"] for lead in contacted),
        "meetings_scheduled": sum(lead["outcome"] == "meeting_scheduled" for lead in contacted),
        "contacted": len(contacted),
        "simulated": len(work) - len(known),
    }


def data_health(registry: Registry) -> dict:
    rosters = load_rosters()
    variants = defaultdict(set)
    for name, key in zip(rosters["company"], rosters["company_key"]):
        variants[key].add(name)
    survey_total = sum(len(p.surveys) for p in registry.people.values()) + len(registry.unidentified_survey)
    return {
        "registrations": len(rosters), "contacts": len(registry.people),
        "duplicates_merged": len(rosters) - len(registry.people),
        "companies": len(registry.accounts),
        "company_variants_merged": sum(len(v) - 1 for v in variants.values() if len(v) > 1),
        "survey_total": survey_total, "survey_identified": survey_total - len(registry.unidentified_survey),
        "unidentified_contact_requests": int(registry.unidentified_survey["wants_contact"].sum()),
        "questions_total": int(rosters["question"].notna().sum()), "question_types": len(question_map()),
        "schemas": 3, "survey_target_pct": targets()["survey_identified_pct"],
    }


def lifecycle(conn, registry: Registry, as_of: date, *, event_id: str | None = None) -> list[dict]:
    scores = scoring.score_all(registry, as_of)
    attended = {}
    for email, score in scores.items():
        events = scoring._attended_by(registry.people[email], registry, as_of)
        if events and (event_id is None or event_id in events):
            attended[email] = score
    leads = [h for h in handoffs_as_of(conn, as_of) if h["email"] in attended
             and (event_id is None or h["event_id"] == event_id)]
    stage = Counter(s.stage for s in attended.values())
    return [
        {"key": "attendee", "label": "참석자", "count": len(attended)},
        {"key": "engaged", "label": "관여 (35점 이상)", "count": stage["engaged"] + stage["mql"]},
        {"key": "mql", "label": "MQL (55점 이상)", "count": stage["mql"]},
        {"key": "handoff", "label": "영업 전달 (MQL + 명시적 요청)", "count": len(leads)},
        {"key": "contacted", "label": "영업 연락 완료",
         "count": sum(not lead_is_open(h, as_of) and not is_simulated(h) for h in leads)},
    ]


def content_gap(registry: Registry, as_of: date | None = None) -> dict:
    """같은 기준일까지 확인한 질문·설문과 발행 글을 비교합니다."""
    event_dates = {event["event_id"]: event["event_date"] for event in registry.events.to_dict("records")}
    eligible_events = {event_id for event_id, day in event_dates.items() if as_of is None or day <= as_of}
    topic_of = {q["id"]: q["topic"] for q in question_map()}
    questions = Counter(topic_of[a.question_id] for p in registry.people.values() for a in p.attendances
                        if a.event_id in eligible_events and a.question_id in topic_of)
    surveys = [response for person in registry.people.values() for response in person.surveys]
    surveys.extend(registry.unidentified_survey.itertuples(index=False))
    interest = Counter(response.wanted_topic for response in surveys if response.wanted_topic
                       and response.event_id in eligible_events
                       and (as_of is None or (response.responded_on or event_dates[response.event_id]) <= as_of))
    articles = [article for article in registry.articles.itertuples(index=False)
                if article.topic != "행사 후기" and (as_of is None or article.published_on <= as_of)]
    supply = Counter(article.topic for article in articles)
    topics = [{"topic": t, "questions": questions[t], "interest": int(interest[t]), "articles": supply[t]}
              for t in questions.keys() | interest.keys() | supply.keys() if t != "행사 후기"]
    topics.sort(key=lambda row: (-(row["questions"] + row["interest"]), row["articles"], row["topic"]))
    aud = Counter()
    for person in registry.people.values():
        attended = scoring._attended_by(person, registry, as_of) if as_of is not None else person.attended_events
        if eligible_events.isdisjoint(attended):
            continue
        profile = person.profile_at(as_of) if as_of is not None else None
        audience = person.audience if as_of is None else profile.audience if profile else None
        aud[audience or "미분류"] += 1
    art = Counter(article.audience or "미분류" for article in articles)
    total_aud, total_art = sum(aud.values()), sum(art.values())
    audiences = [{"audience": a, "attendees": aud[a], "articles": art[a],
                  "attendee_share": round(aud[a] / total_aud * 100, 1) if total_aud else 0,
                  "article_share": round(art[a] / total_art * 100, 1) if total_art else 0}
                 for a in aud.keys() | art.keys()]
    audiences.sort(key=lambda row: (-row["attendees"], -row["articles"], row["audience"]))
    return {"topics": topics, "audiences": audiences}


def accounts(registry: Registry, as_of: date) -> list[dict]:
    scores = scoring.score_all(registry, as_of)
    out = []
    for key, members in registry.accounts_at(as_of).items():
        attendance = {m.email: len(scoring._attended_by(m, registry, as_of)) for m in members}
        attendees = [(m, profile) for m in members if attendance[m.email] and (profile := m.profile_at(as_of))]
        if len(attendees) < 2:
            continue
        ms = [scores[m.email] for m, _ in attendees if m.email in scores]
        out.append({
            "account": attendees[0][1].company, "key": key, "contacts": len(attendees),
            "attendances": sum(attendance.values()),
            "max_score": max((s.total for s in ms), default=0),
            "qualified": sum(s.qualified for s in ms),
            "members": [{"email": m.email, "name": profile.name, "title": profile.title,
                         "score": scores[m.email].total if m.email in scores else 0} for m, profile in attendees],
        })
    return sorted(out, key=lambda a: (-a["qualified"], -a["max_score"], -a["attendances"]))


def timeline(conn, registry: Registry, person, as_of: date | None = None) -> list[dict]:
    """연락처 한 명의 활동 이력: 신청·참석, 메일, 설문, 개별 연락, 영업 전달."""
    from ieum.core import content
    cutoff = as_of.isoformat() if as_of else None
    items = []
    for a in person.attendances:
        ev = registry.event(a.event_id)
        items.append({"date": ev["event_date"].isoformat(), "type": "event",
                      "title": f"{ev['event_name']} {'참석' if a.attended else '신청 · 불참'}",
                      "detail": f"사전 질문 · {a.question}" if a.question else None})
    for m in store.drafts(conn):
        if m["email"] != person.email or m["status"] == "skipped":
            continue
        detail = []
        if m["question_id"]:
            detail.append(f"답변 · {content.question(m['question_id'])['answer']}")
        if m["article_no"]:
            detail.append(f"글 · {registry.article(m['article_no'])['title']}")
        day = _record_day(m) if m["status"] == "sent" else m["scheduled_on"]
        items.append({"date": day, "type": "message", "status": m["status"],
                      "title": m["subject"], "detail": " / ".join(detail) or None, "message_id": m["draft_id"], "event_id": m["event_id"]})
    for s in person.surveys:
        items.append({"date": s.responded_on.isoformat() if s.responded_on else "", "type": "survey",
                      "title": "만족도 설문 응답",
                      "detail": f"만족도 {s.satisfaction}/5 · 도입 검토 {s.adoption} · 관심 주제 {s.wanted_topic or '-'}"
                                f"{' · 연락 희망' if s.wants_contact else ''}"})
    for c in person.contacts:
        items.append({"date": c.contacted_on.isoformat() if c.contacted_on else "", "type": "contact",
                      "title": f"개별 연락 · {c.method}", "detail": f"{c.memo} → {c.result}"})
    for n in person.staff_notes:
        confirmed_request = n.request if n.actionable_by(as_of or date.max) else None
        items.append({"date": n.created_on.isoformat(), "type": "note",
                      "title": f"현장 메모, {n.staff}" + (", 후속 연락 약속" if n.follow_up else "")
                      + (f", 메모에서 {REQUEST_LABELS.get(confirmed_request, confirmed_request)} 확인"
                         if confirmed_request else ""), "detail": n.note})
    for h in store.handoffs(conn):
        if h["email"] == person.email:
            items.append({"date": h["created_on"], "type": "lead", "title": "영업 전달",
                          "detail": f"{', '.join(h['reasons'])} · 기한 {h['due_on']}"})
            if h["contacted_on"]:
                simulated = is_simulated(h)
                items.append({"date": h["contacted_on"], "type": "lead",
                              "title": "예시 연락 기록" if simulated else "영업 연락 완료",
                              "detail": None if simulated else h["note"]})
    for follow_up in store.lead_follow_ups(conn):
        if (follow_up["email"] != person.email or not follow_up["contacted_on"]
                or (cutoff and follow_up["created_on"] > cutoff)):
            continue
        simulated = is_simulated(follow_up)
        outcome = CONTACT_OUTCOME_LABELS.get(follow_up["outcome"])
        detail = " · ".join(filter(None, (outcome, follow_up["note"])))
        items.append({"date": follow_up["contacted_on"], "type": "lead",
                      "title": "예시 연락 기록" if simulated else "추가 연락 완료",
                      "detail": None if simulated else detail or None})
    if cutoff:
        items = [item for item in items if not item["date"] or item["date"][:10] <= cutoff]
    return sorted(items, key=lambda i: i["date"], reverse=True)
