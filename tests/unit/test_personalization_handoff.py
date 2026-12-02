from datetime import date

import pandas as pd
from fastapi.testclient import TestClient

from ieum.api import app as api
from ieum.core import drafts, sales
from ieum.core.records import Attendance, EventProfile, Person, Registry
from ieum.settings import question_map
from ieum.storage import store


DAY = date(2026, 9, 30)
NEXT = date(2026, 10, 1)


def _example():
    person = Person("sample@example.test", "최근 이름", "회사", "org", "대표", "경영진", True)
    registry = Registry(
        events=pd.DataFrame([
            {"event_id": "E01", "event_name": "이전 행사", "event_date": DAY, "event_type": "대표 특강"},
            {"event_id": "Later", "event_name": "이후 행사", "event_date": NEXT, "event_type": "대표 특강"},
        ]),
        articles=pd.DataFrame([
            {"article_no": 3, "published_on": DAY, "title": "행사 후기", "topic": "행사 후기", "audience": "", "url": "https://example.test/3"},
            {"article_no": 100, "published_on": DAY, "title": "관심사 글", "topic": "관심사", "audience": "", "url": "https://example.test/100"},
        ]),
        people={person.email: person}, unidentified_survey=pd.DataFrame(), unmatched_contacts=pd.DataFrame(),
    )
    return person, registry


def test_d1_preparation_uses_known_event_profile_and_prefers_known_topics_to_recap():
    person, registry = _example()
    person.attendances = [Attendance("E01", True, None, None)]
    person.declared_interests = ["관심사"]
    person.profiles = [
        EventProfile("E01", DAY, "참석 당시 이름", "회사", "org", "교육 담당", "교육 담당자"),
        EventProfile("Later", NEXT, "최근 이름", "회사", "org", "대표", "경영진", interests=("관심사",)),
    ]

    prepared = drafts.compose(person, "E01", registry, NEXT, known_on=DAY)
    assert prepared.article_no == 3 and prepared.name == "참석 당시 이름"
    assert prepared.body.startswith("참석 당시 이름 교육 담당님")
    assert "최근 이름" not in prepared.body
    assert drafts.compose(person, "E01", registry, NEXT).article_no == 100

    person.attendances[0].checked_in_on = NEXT
    assert drafts.compose(person, "E01", registry, NEXT, known_on=DAY).kind == drafts.KIND_ABSENT


def test_d1_quotes_actual_words_and_lead_requires_affirmative_mail_evidence(monkeypatch):
    person, registry = _example()
    question = {"id": "sample", "text": "분류 대표 문구", "answer": "확인된 답변", "articles": [], "topic": "사전 질문 주제"}
    words = "제가 실제로 남긴 질문 문구입니다."
    person.attendances = [Attendance("E01", True, words, question["id"]),
                          Attendance("Later", True, "다음 행사 질문", question["id"])]
    monkeypatch.setattr(drafts.content, "question", lambda question_id: question)
    draft = drafts.compose(person, "E01", registry, NEXT, known_on=DAY)
    assert words in draft.body and question["text"] not in draft.body

    unrelated = {"event_id": "Later", "email": person.email, "question_id": question["id"],
                 "kind": drafts.KIND_THANKS, "status": "sent", "recorded_on": NEXT.isoformat(),
                 "scheduled_on": NEXT.isoformat(), "subject": "다음 행사 메일", "body": draft.body}
    current = unrelated | {"event_id": "E01", "status": "approved", "subject": draft.subject}

    one, = sales.card_context(person, registry, DAY, [unrelated])["questions"]
    assert one["question"] == words and "message" not in one
    approved, = sales.card_context(person, registry, DAY, [current])["questions"]
    assert approved["message"]["status"] == "approved" and approved["message"]["date_kind"] == "scheduled"
    future_record = current | {"status": "sent"}
    before, = sales.card_context(person, registry, DAY, [future_record])["questions"]
    assert "message" not in before
    delivered = next(q for q in sales.card_context(person, registry, NEXT, [future_record])["questions"] if q["event_id"] == "E01")
    assert delivered["message"]["status"] == "recorded" and delivered["message"]["contents"] == "answer"
    changed = future_record | {"recorded_on": DAY.isoformat(), "body": "검토 후 편집된 메일"}
    edited, = sales.card_context(person, registry, DAY, [changed])["questions"]
    assert edited["message"]["contents"] == "unverified"


def test_lead_surfaces_latest_original_request_and_keeps_historical_priority(tmp_path, monkeypatch):
    monkeypatch.setattr(store, "default_path", lambda: tmp_path / "leads.db")
    monkeypatch.setenv("IEUM_DATABASE_URL", "")
    monkeypatch.setenv("IEUM_HOOK_SECRET", "")
    monkeypatch.setenv("AGENT_MODE", "rule")
    client = TestClient(api.app)
    email = "latest-request@example.test"
    event_id = "E07"
    question = next(q["text"] for q in question_map() if q.get("needs_sales"))
    registered = client.post(f"/api/integrations/registrations/{event_id}", json={"rows": [{
        "email": email, "name": "샘플 참석자", "company": "테스트 회사", "question": question,
    }]}).json()
    assert client.post(f"/api/checkin/{event_id}?as_of=2026-10-22",
                       json={"code": registered["tickets"][0]["code"]}).status_code == 200
    assert client.post(f"/api/events/{event_id}/close?as_of=2026-10-22").status_code == 200

    def lead_on(day):
        rows = client.get(f"/api/leads?event={event_id}&as_of={day}").json()
        return next(row for row in rows if row["email"] == email)

    assert lead_on("2026-10-22")["latest_request"]["text"] == question
    text = "견적서와 함께 올해 예산 도입 방안을 정리해 주세요."
    note = client.post(f"/api/notes/{event_id}?as_of=2026-10-23", json={"email": email, "note": text, "follow_up": True})
    assert note.status_code == 200
    later = lead_on("2026-10-23")
    assert later["latest_request"]["source"] == "note" and later["latest_request"]["text"] == text
    assert later["latest_request"]["event_id"] == event_id and later["latest_request"]["date"] == "2026-10-23"
    assert later["priority"] == 1
    earlier = lead_on("2026-10-22")
    assert earlier["priority"] == 4 and earlier["latest_request"]["text"] == question
    assert earlier["card"]["staff_notes"] == []

    survey = client.post(f"/api/integrations/surveys/{event_id}", json={
        "response_id": "survey-request", "token": drafts.survey_token(email, event_id), "responded_on": "2026-10-24",
        "satisfaction": 5, "usefulness": 5, "recommend": 5, "wants_contact": True, "wanted_topic": "보안 교육",
    })
    assert survey.status_code == 200
    latest = lead_on("2026-10-24")["latest_request"]
    assert latest["source"] == "survey" and latest["date"] == "2026-10-24" and latest["evidence"] == "보안 교육"
