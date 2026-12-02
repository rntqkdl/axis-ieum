"""리드 전달: 점수 기준(MQL)이나 명시적 요청(트리거)을 처음 충족한 날 영업으로 넘깁니다.

SLA는 그 신호가 생긴 날부터 7일입니다. 문의로 이어진 사례는 모두 일주일 안에 관련 연락을 받았습니다.
카드에는 영업팀장이 요청한 네 가지(어느 행사, 무엇을 물었는지, 누가 어떤 답을 했는지, 설문 답변)와
점수 근거를 함께 담습니다.
"""

from dataclasses import dataclass
from datetime import date, timedelta

from ieum.core import content, scoring
from ieum.core.drafts import KIND_THANKS, KIND_THANKS_OPS, SALES_REFERRAL
from ieum.core.records import Person, Registry


@dataclass
class Handoff:
    email: str
    event_id: str
    reasons: list[str]
    priority: int
    card: dict
    created_on: date
    due_on: date


def _mail_evidence(message: dict, question: dict) -> dict:
    status = message["status"]
    body = " ".join(message["body"].split())
    expected = SALES_REFERRAL if question.get("needs_sales") else question.get("answer")
    contents = "referral" if question.get("needs_sales") else "answer"
    recorded = message.get("recorded_on") if status == "sent" else None
    return {"status": "recorded" if status == "sent" else status,
            "date": recorded or message["scheduled_on"], "date_kind": "recorded" if recorded else "scheduled",
            "subject": message["subject"], "draft_id": message.get("draft_id"), "kind": message["kind"],
            "contents": contents if expected and " ".join(expected.split()) in body else "unverified"}


def card_context(person: Person, registry: Registry, as_of: date, messages: list[dict]) -> dict:
    """기준일까지 확인한 질문과 설문, 연락 및 저장된 메일 내용만 표시합니다."""
    cutoff = as_of.isoformat()
    event_names = dict(zip(registry.events["event_id"], registry.events["event_name"]))
    mail = [m for m in messages if m["email"] == person.email
            and registry.event(m["event_id"])["event_date"] <= as_of
            and (m["status"] != "sent" or (m.get("recorded_on") or m["scheduled_on"]) <= cutoff)]
    message_by_question = {(m["event_id"], m["question_id"]): m for m in mail
                           if m["kind"] in {KIND_THANKS, KIND_THANKS_OPS} and m["question_id"]}
    questions = []
    for a in person.attendances:
        event = registry.event(a.event_id)
        if not a.question or event["event_date"] > as_of:
            continue
        entry = {"event_id": a.event_id, "event": event["event_name"],
                 "date": event["event_date"].isoformat(), "question": a.question}
        if a.question_id:
            q = content.question(a.question_id)
            if q.get("needs_sales"):
                entry |= {"needs_sales": True, "sales_reason": q.get("sales_reason"), "reference": q["answer"]}
            else:
                entry["answer"] = q["answer"]
            if message := message_by_question.get((a.event_id, a.question_id)):
                entry["message"] = _mail_evidence(message, q)
            entry["next_articles"] = [article["title"] for n in q["articles"][1:]
                                      if (article := registry.article(n))["published_on"] <= as_of]
        elif a.unmatched_sales_by(as_of):
            entry |= {"needs_sales": True, "sales_reason": "검토자가 담당자 답변이 필요하다고 확인했습니다.",
                      "reviewed_on": a.sales_question_reviewed_on.isoformat()}
        questions.append(entry)
    return {
        "questions": sorted(questions, key=lambda q: (q["date"], q["event_id"]), reverse=True),
        "surveys": [{"event_id": s.event_id, "event": registry.event(s.event_id)["event_name"],
                     "date": s.responded_on.isoformat(), "satisfaction": s.satisfaction,
                     "adoption": s.adoption, "wanted_topic": s.wanted_topic, "wants_contact": s.wants_contact}
                    for s in person.surveys if s.responded_on and s.responded_on <= as_of],
        "prior_contacts": [f"{c.contacted_on} {c.method} · {c.memo} → {c.result}"
                           for c in person.contacts if c.contacted_on and c.contacted_on <= as_of],
        "staff_notes": [{"event_id": n.event_id, "event": event_names.get(n.event_id, n.event_id),
                         "date": n.created_on.isoformat(), "staff": n.staff, "note": n.note, "follow_up": n.follow_up,
                         "request": n.request if n.actionable_by(as_of) else None,
                         "evidence": n.evidence if n.actionable_by(as_of) else None,
                         "actionable": n.actionable_by(as_of),
                         "reviewed_on": n.reviewed_on.isoformat() if n.reviewed_on and n.reviewed_on <= as_of else None}
                        for n in sorted(person.staff_notes, key=lambda n: n.created_on, reverse=True)
                        if n.created_on <= as_of],
        "consent_sales": person.consent_sales,
        "sent": [f"{m.get('recorded_on') or m['scheduled_on']} {m['subject']}" for m in mail if m["status"] == "sent"],
    }


def latest_request(handoff: dict, person: Person, context: dict, event_names: dict[str, str],
                   sources: dict[tuple[str, str], dict]) -> dict | None:
    event_id = handoff["latest_request_event_id"] or handoff["event_id"]
    source = handoff["latest_request_source"]
    observed = handoff["latest_request_on"]

    def result(kind, day, text, *, evidence=None, source_date=None):
        return {"source": kind, "event_id": event_id, "event": event_names.get(event_id, event_id),
                "date": day, "text": text, "evidence": evidence, "source_date": source_date}

    if source:
        record = sources.get((source, handoff["latest_request_source_id"]), {})
        if source == "note":
            return result(source, observed, record.get("note") or handoff.get("follow_up_note"),
                          evidence=record.get("evidence"), source_date=record.get("created_at", "")[:10] or None)
        if source == "survey":
            return result(source, observed, "설문에서 ‘연락 희망’에 응답",
                          evidence=record.get("wanted_topic"), source_date=record.get("responded_on"))

    # 이전 자료에는 요청 ID가 없어 그 리드의 최초 전달 행사와 날짜에 맞는 원본만 사용합니다.
    through = handoff["created_on"]
    candidates = []
    for note in context["staff_notes"]:
        day = note["reviewed_on"] or note["date"]
        if note["event_id"] == event_id and note["actionable"] and day <= through:
            candidates.append(result("note", day, note["note"], evidence=note["evidence"], source_date=note["date"]))
    for survey in context["surveys"]:
        if survey["event_id"] == event_id and survey["wants_contact"] and survey["date"] <= through:
            candidates.append(result("survey", survey["date"], "설문에서 ‘연락 희망’에 응답", evidence=survey["wanted_topic"]))
    for question in context["questions"]:
        day = question.get("reviewed_on") or question["date"]
        if question["event_id"] == event_id and question.get("needs_sales") and day <= through:
            candidates.append(result("question", day, question["question"], source_date=question["date"]))
    for contact in person.contacts:
        if (contact.event_id == event_id and contact.contacted_on and contact.contacted_on.isoformat() <= through
                and any(word in contact.memo for word in ("견적", "소개서"))):
            candidates.append(result("contact", contact.contacted_on.isoformat(), contact.memo))
    return max(candidates, key=lambda item: item["date"], default=None)


def score_context(lead: scoring.LeadScore, as_of: date) -> dict:
    return {"score": lead.total, "fit": lead.fit, "engagement": lead.engagement, "stage": lead.stage_label,
            "tier": lead.tier, "tier_label": lead.tier_label, "scored_on": as_of.isoformat(),
            "signals": [{"label": s.label, "points": s.points, "kind": s.kind} for s in lead.signals]}


def qualify(registry: Registry, as_of: date, sla_days: int, sent_by_email: dict[str, list[dict]],
            scores: dict[str, scoring.LeadScore] | None = None) -> list[Handoff]:
    if scores is None:
        scores = scoring.score_all(registry, as_of)
    out = []
    for email, lead in scores.items():
        if not lead.qualified or lead.source_event is None:
            continue
        person = registry.people[email]
        if not lead.triggers and person.consent_sales is False:
            continue  # 영업 연락에 동의하지 않은 사람은 본인이 요청한 경우에만 넘깁니다
        reasons = list(lead.triggers) or [f"MQL · 점수 {lead.total}"]
        out.append(Handoff(
            email=email, event_id=lead.source_event, reasons=reasons, priority=lead.tier or 5,
            card=score_context(lead, as_of) | card_context(person, registry, as_of, sent_by_email.get(email, [])),
            created_on=as_of, due_on=as_of + timedelta(days=sla_days)))
    return sorted(out, key=lambda h: (h.priority, -h.card["score"]))
