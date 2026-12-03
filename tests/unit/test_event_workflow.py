"""Regression coverage for the event, intake and question workflows."""
from datetime import date

import pandas as pd
import pytest
from fastapi.testclient import TestClient

from ieum.api import app as api
from ieum.connectors.registration_admin import sign
from ieum.core import drafts, records, sales
from ieum.storage import store

DAY = "2026-10-22"
EVENT = "E07"
EMAIL = "workflow-fixture@example.test"


@pytest.fixture
def client(tmp_path, monkeypatch):
    monkeypatch.setenv("IEUM_DATABASE_URL", "")
    monkeypatch.setenv("AGENT_MODE", "rule")
    monkeypatch.delenv("IEUM_HOOK_SECRET", raising=False)
    monkeypatch.setattr(store, "default_path", lambda: tmp_path / "workflow.db")
    with TestClient(api.app) as client:
        yield client


def registration(**overrides):
    return {"name": "흐름 검증", "company": "테스트 회사", "email": EMAIL, "consent_marketing": True, **overrides}


def test_invite_draft_does_not_close_event_and_late_close_uses_actual_demo_day(client):
    with store.connect() as conn:
        store.save_drafts(conn, [
            drafts.Draft("invite-first", EVENT, EMAIL, "흐름 검증", drafts.KIND_INVITE, "초대", "초대 본문")
        ], date.fromisoformat(DAY))
        attendee = store.save_registration(conn, EVENT, registration())

    ticket = client.get(f"/api/registrations/{attendee['token']}")
    assert ticket.status_code == 200
    assert "email" not in ticket.json()
    assert client.get(f"/api/registrations/{attendee['code']}").status_code == 404
    assert client.post(f"/api/events/{EVENT}/close?as_of=2026-10-21").status_code == 409
    assert client.get(f"/api/events/{EVENT}").json()["closed"] is False
    assert client.get(f"/api/onsite/{EVENT}").json()["attendees"][0]["code"] == attendee["code"]

    with store.connect() as conn:
        assert store.check_in(conn, attendee["token"], f"{DAY}T13:00:00")
        waiting = store.save_registration(conn, EVENT, registration(email="waiting@example.test"))
    response = client.post(f"/api/events/{EVENT}/close?as_of=2026-10-25")
    assert response.status_code == 200
    assert response.json()["scheduled_on"] == "2026-10-25"
    with store.connect() as conn:
        by_email = {m["email"]: m for m in store.drafts(conn, EVENT) if m["kind"] != drafts.KIND_INVITE}
    assert by_email[EMAIL]["kind"] == drafts.KIND_THANKS
    assert by_email[waiting["email"]]["kind"] == drafts.KIND_ABSENT
    assert client.post(f"/api/checkin/{EVENT}?as_of=2026-10-25", json={"code": waiting["code"]}).status_code == 409
    assert client.post(f"/api/events/{EVENT}/close?as_of=2026-10-25").json()["already_closed"]


def test_checkin_rejects_pre_event_date_but_replays_first_timestamp(client):
    with store.connect() as conn:
        attendee = store.save_registration(conn, EVENT, registration())
    path = f"/api/checkin/{EVENT}"
    code = {"code": attendee["code"]}
    early = client.post(path, json=code)
    assert early.status_code == 409
    assert early.json()["detail"] == "행사 당일부터 새 입장을 기록할 수 있습니다."
    with store.connect() as conn:
        assert store.registration(conn, attendee["token"])["checked_in_at"] is None
    first = client.post(f"{path}?as_of={DAY}", json=code).json()
    assert first["first_check_in"]
    assert first["registration"]["checked_in_at"].startswith(DAY)
    client.post(f"/api/events/{EVENT}/close?as_of={DAY}")
    replay = client.post(path, json=code)
    assert replay.status_code == 200 and not replay.json()["first_check_in"]
    assert replay.json()["registration"]["checked_in_at"] == first["registration"]["checked_in_at"]
    before = client.get(f"/api/events/{EVENT}?as_of=2026-10-21").json()
    assert (before["closed"], before["attended"], before["pending"]) == (False, 0, 0)
    assert "E07" in [row["event_id"] for row in client.get("/api/events?as_of=2026-10-21").json()]


def test_empty_close_and_due_followup_check_are_persisted(client):
    closed = client.post(f"/api/events/{EVENT}/close?as_of={DAY}").json()
    assert closed["saved"] == 0
    assert client.get(f"/api/events/{EVENT}").json()["closed"]
    followups = f"/api/events/{EVENT}/followups"
    early = client.post(f"{followups}?as_of={DAY}").json()
    assert early["saved"] == 0 and early["awaiting_window"]
    assert not client.get(f"/api/events/{EVENT}").json()["followups_planned"]
    first = client.post(f"{followups}?as_of=2026-11-05").json()
    assert first["saved"] == 0 and not first["awaiting_window"] and not first["already_planned"]
    phase = client.get(f"/api/events/{EVENT}?as_of=2026-11-05").json()
    assert phase["followups_planned"] and phase["followups_checked_on"] == "2026-11-05"
    assert client.post(f"{followups}?as_of=2026-11-05").json()["already_planned"]


def test_event_actions_count_open_related_work_and_protect_persisted_close(client):
    origin = "E06"
    primary_start = date(2026, 10, 22)
    request_on = date(2026, 10, 23)
    followup_on = date(2026, 10, 24)
    contacted_on = date(2026, 10, 25)
    due_on = date(2026, 10, 30)
    with store.connect() as conn:
        store.save_registration(conn, EVENT, registration())
        assert store.save_handoff(conn, sales.Handoff(EMAIL, origin, ["최초 전달"], 4, {}, primary_start, due_on))
        store.record_handoff_request(conn, EMAIL, origin, EVENT, request_on, "note", "new-related-event")
        followup = sales.Handoff(EMAIL, EVENT, ["추가 요청"], 2, {}, followup_on, due_on)
        assert store.save_lead_follow_up(conn, followup, "survey", "new-event-followup", "추가 연락")
        assert store.close_handoff(conn, EMAIL, origin, contacted_on, "연락 완료")

    before = client.get(f"/api/events/{EVENT}?as_of=2026-10-21").json()
    started = client.get(f"/api/events/{EVENT}?as_of={DAY}").json()
    assert not before["close_available"] and started["close_available"]
    with store.connect() as conn:
        store.record_event_close(conn, EVENT, "2026-10-28T17:00:00")

    for day, count in (("2026-10-22", 0), ("2026-10-23", 1), ("2026-10-24", 2), ("2026-10-25", 1)):
        params = {"as_of": day}
        events = client.get("/api/events", params=params).json()
        listing = next(row for row in events if row["event_id"] == EVENT)
        assert not next(row for row in events if row["event_id"] == origin)["onsite_enabled"]
        detail = client.get(f"/api/events/{EVENT}", params=params).json()
        leads = client.get(f"/api/leads?event={EVENT}", params=params).json()
        assert listing["lead_open_tasks"] == detail["lead_open_tasks"] == count
        assert detail["lead_open_tasks"] == sum(lead["status"] == "open" for lead in leads)
        assert listing["lead_tasks"] == detail["lead_tasks"] == len(leads)
        assert not detail["closed"] and not listing["closed"]
        assert not detail["close_available"] and not listing["close_available"]


def test_followup_recheck_adds_later_articles_without_touching_existing_drafts(client, monkeypatch):
    topics = {"교육 효과 측정": EMAIL, "사내 정책": "second-followup@example.test"}
    for topic, email in topics.items():
        with store.connect() as conn:
            person = store.save_registration(conn, EVENT, registration(email=email, interests=[topic]))
        assert client.post(f"/api/checkin/{EVENT}?as_of={DAY}", json={"code": person["code"]}).status_code == 200
    assert client.post(f"/api/events/{EVENT}/close?as_of={DAY}").status_code == 200
    followups = f"/api/events/{EVENT}/followups"
    early = client.post(f"{followups}?as_of={DAY}").json()
    assert early["saved"] == 0 and early["awaiting_window"]

    source = records.ingest.load_articles()
    additions = []
    monkeypatch.setattr(records.ingest, "load_articles",
                        lambda _data_dir: pd.concat([source, pd.DataFrame(additions)], ignore_index=True))
    first_no = int(source["article_no"].max()) + 1
    additions.append({**source.iloc[0].to_dict(), "article_no": first_no, "published_on": date(2026, 11, 1),
                      "topic": "교육 효과 측정", "title": "후속 글 첫째", "url": "https://example.test/first"})
    first = client.post(f"{followups}?as_of=2026-11-05").json()
    assert first["saved"] == 1 and not first["already_planned"]
    with store.connect() as conn:
        original, = [m for m in store.drafts(conn, EVENT) if m["kind"] == drafts.KIND_FOLLOWUP]
        assert original["article_no"] == first_no
        assert store.update_draft(conn, original["draft_id"], "검토자 제목", original["body"], [])
        edited = store.draft(conn, original["draft_id"])
        assert store.transition_draft(conn, original["draft_id"], "approved", revision=edited["revision"])
        approved = store.draft(conn, original["draft_id"])

    additions.append({**source.iloc[0].to_dict(), "article_no": first_no + 1, "published_on": date(2026, 11, 6),
                      "topic": "사내 정책", "title": "후속 글 둘째", "url": "https://example.test/second"})
    assert client.post(f"{followups}?as_of=2026-11-05").json()["saved"] == 0
    latest = client.post(f"{followups}?as_of=2026-11-06").json()
    assert latest["saved"] == 1 and not latest["already_planned"]
    with store.connect() as conn:
        assert store.draft(conn, original["draft_id"]) == approved
        assert {m["article_no"] for m in store.drafts(conn, EVENT)
                if m["kind"] == drafts.KIND_FOLLOWUP} == {first_no, first_no + 1}


def test_survey_is_authenticated_when_configured_and_recorded_once(client, monkeypatch):
    r = client.post(f"/api/integrations/registrations/{EVENT}?as_of={DAY}",
                    json={"rows": [registration(), registration(email=EMAIL.upper())]}).json()
    assert (r["created"], r["ignored"], len(r["tickets"])) == (1, 1, 1)
    assert client.post(f"/api/checkin/{EVENT}?as_of={DAY}", json={"code": r["tickets"][0]["code"]}).status_code == 200
    survey = api.SurveyResponse(response_id="fixture-survey-1", token=drafts.survey_token(EMAIL, EVENT),
                                responded_on=DAY, satisfaction=5, usefulness=4, recommend=5, wants_contact=True)
    raw = survey.model_dump_json().encode()
    monkeypatch.setenv("IEUM_HOOK_SECRET", "local-test-only")
    path = f"/api/integrations/surveys/{EVENT}"
    assert client.post(path, content=raw).status_code == 401
    headers = {"X-Signature": sign(raw, "local-test-only")}
    assert client.post(path, content=raw, headers=headers).json()["saved"]
    assert client.post(path, content=raw, headers=headers).json()["duplicate"]
    assert client.get(f"/api/events/{EVENT}").json()["survey_responses"] == 1
    lead = next(row for row in client.get(f"/api/leads?as_of={DAY}").json() if row["email"] == EMAIL)
    assert lead["priority"] == 2
    client.post(f"/api/events/{EVENT}/close?as_of={DAY}")
    with store.connect() as conn:
        draft = next(m for m in store.drafts(conn, EVENT) if m["email"] == EMAIL)
    assert "survey.ieumlearning.example" not in draft["body"]


def test_registration_validation_and_question_queue_use_the_accepted_row(client):
    path = f"/api/integrations/registrations/{EVENT}?as_of={DAY}"
    assert client.post(path, json={"rows": [registration(), registration(title=10)]}).status_code == 422
    result = client.post(path, json={"rows": [
        registration(question="덮어쓴 신청의 질문입니다."),
        registration(email=EMAIL.upper(), question="실제 신청에 남은 새 질문입니다."),
        registration(email="", question="등록되지 않은 신청의 질문입니다."),
    ]}).json()
    assert (result["received"], result["created"], result["ignored"]) == (3, 1, 2)
    assert [row["question"] for row in result["triaged_questions"]] == ["실제 신청에 남은 새 질문입니다."]


def test_closed_event_rejects_new_registration_and_keeps_replay_and_existing_corrections(client):
    path = f"/api/integrations/registrations/{EVENT}"
    original = {"rows": [registration()]}
    original_key = {"Idempotency-Key": "original"}
    response = client.post(path, params={"as_of": DAY}, json=original, headers=original_key)
    assert response.status_code == 200
    first = response.json()
    assert client.post(f"/api/checkin/{EVENT}", params={"as_of": DAY},
                       json={"code": first["tickets"][0]["code"]}).status_code == 200
    assert client.post(f"/api/events/{EVENT}/close", params={"as_of": DAY}).status_code == 200
    before = client.get(f"/api/events/{EVENT}", params={"as_of": DAY}).json()

    replay = client.post(path, json=original, headers=original_key)
    assert replay.status_code == 200
    assert replay.json() == first | {"replayed": True}

    correction = registration(email=EMAIL.upper(), company="수정된 회사", consent_marketing=False)
    rejected = client.post(path, params={"as_of": "2026-10-21"}, headers={"Idempotency-Key": "correction"},
                           json={"rows": [correction, registration(email="late@example.test", question="늦게 들어온 질문")]})
    assert rejected.status_code == 409
    assert "마감된 행사에는 새 신청" in rejected.json()["detail"]
    with store.connect() as conn:
        existing, = store.registrations(conn, EVENT)
        assert existing["company"] == original["rows"][0]["company"]
        assert not store.question_triage(conn)

    revised = client.post(path, params={"as_of": DAY}, headers={"Idempotency-Key": "correction"},
                          json={"rows": [correction]})
    assert revised.status_code == 200
    assert revised.json()["created"] == 0
    assert revised.json()["updated"] == 1
    assert revised.json()["tickets"] == first["tickets"]
    with store.connect() as conn:
        existing, = store.registrations(conn, EVENT)
        assert existing["checked_in_at"] and existing["company"] == correction["company"]
        assert not existing["consent_marketing"]
    after = client.get(f"/api/events/{EVENT}", params={"as_of": DAY}).json()
    assert (after["applied"], after["attended"], after["pending"]) == (
        before["applied"], before["attended"], before["pending"],
    )


def test_registration_recognizes_legacy_event_closure(client):
    with store.connect() as conn:
        store.save_drafts(conn, [
            drafts.Draft("legacy-closed", EVENT, EMAIL, "흐름 검증", drafts.KIND_THANKS, "감사", "감사 본문")
        ], date.fromisoformat(DAY))
    response = client.post(f"/api/integrations/registrations/{EVENT}", json={"rows": [registration()]})
    assert response.status_code == 409
    with store.connect() as conn:
        assert not store.registrations(conn, EVENT)


def test_rehearsal_registration_available_only_for_an_open_local_demo_event(client, monkeypatch):
    monkeypatch.setenv("IEUM_LOCAL_JOBS", "1")
    monkeypatch.setenv("SUPABASE_URL", "")
    monkeypatch.setenv("VERCEL", "1")
    path = f"/api/integrations/demo/{EVENT}"
    params = {"as_of": DAY}

    def rehearsal_available():
        return next(e["rehearsal_tools"] for e in client.get("/api/onsite").json() if e["id"] == EVENT)

    assert rehearsal_available() is False
    assert client.post(path, params=params).status_code == 404
    intake = client.post(f"/api/integrations/registrations/{EVENT}", params=params,
                         json={"rows": [registration()]})
    assert intake.status_code == 200

    monkeypatch.delenv("VERCEL")
    form_events = api._form_events
    monkeypatch.setattr(api, "_form_events", lambda registry: [e | {"demo": False} for e in form_events(registry)])
    assert rehearsal_available() is False
    assert client.post(path, params=params).status_code == 404
    monkeypatch.setattr(api, "_form_events", form_events)

    monkeypatch.setattr(api.integration, "demo_rows", lambda _registry: [registration(email="sample@example.test")])
    assert rehearsal_available() is True
    assert client.post(path, params=params).json()["created"] == 1
    assert client.post(f"/api/events/{EVENT}/close", params=params).status_code == 200
    assert rehearsal_available() is False
    assert client.post(path, params=params).status_code == 409


def test_question_queue_applies_and_counts_the_selected_sales_category(client):
    question = "임원 대상으로 반나절 과정도 가능한가요?"
    triage = "/api/agents/question-triage"
    assert client.post(triage, json={"question": question}).status_code == 200
    assert [row["text"] for row in client.get(triage).json()] == [question]
    assert client.get("/api/overview").json()["attention"]["questions_to_review"] == 1
    assert client.post(f"{triage}/review", json={"text": question, "question_id": "q15", "needs_sales": False}).status_code == 200
    assert client.get(triage).json() == []
    with store.connect() as conn:
        assert store.question_triage(conn, question)[0]["needs_sales"]
