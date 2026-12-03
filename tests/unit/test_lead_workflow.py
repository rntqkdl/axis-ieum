from datetime import date

from fastapi.testclient import TestClient

from ieum.core import analytics, pipeline, sales
from ieum.core.drafts import survey_token
from ieum.settings import question_map
from ieum.storage import store


def test_local_lead_assignment_matches_exact_open_work(tmp_path, monkeypatch):
    from ieum.api import app as api

    monkeypatch.setattr(store, "default_path", lambda: tmp_path / "assignment.db")
    monkeypatch.setenv("IEUM_DATABASE_URL", "")
    monkeypatch.setenv("SUPABASE_URL", "")
    monkeypatch.delenv("VERCEL", raising=False)
    monkeypatch.setenv("IEUM_HOOK_SECRET", "")
    monkeypatch.setenv("AGENT_MODE", "rule")
    monkeypatch.setenv("IEUM_LOCAL_JOBS", "0")
    client = TestClient(api.app)
    email, event_id = "assignment@example.test", "E07"
    day = date(2026, 10, 22)
    params = {"as_of": day.isoformat()}
    question = next(item["text"] for item in question_map() if item.get("needs_sales"))
    registered = client.post(f"/api/integrations/registrations/{event_id}", json={"rows": [{
        "email": email, "name": "담당 지정 사례", "company": "테스트 회사", "question": question,
    }]}).json()
    client.post(f"/api/checkin/{event_id}", params=params, json={"code": registered["tickets"][0]["code"]})
    handoff = sales.Handoff(email, event_id, ["문의"], 5, {}, day, date(2026, 10, 29))
    with store.connect() as conn:
        assert store.save_handoff(conn, handoff)
        assert store.save_lead_follow_up(conn, handoff, "note", "251", "두 번째 요청")
        follow_up_id = store.lead_follow_ups(conn)[0]["follow_up_id"]

    def leads_by_id():
        return {row.get("follow_up_id"): row for row in client.get("/api/leads", params=params).json()
                if row["email"] == email}

    path = f"/api/leads/{event_id}/assign"
    primary = {"email": email, "assignee": "  홍영업  "}
    assert client.post(path, params=params, json=primary).status_code == 404
    assert not leads_by_id()[None]["assignment_available"]
    monkeypatch.setenv("IEUM_LOCAL_JOBS", "1")
    assert client.post(path, params={"as_of": "2026-10-21"}, json=primary).status_code == 409
    assert client.post(path, params=params, json=primary).json() == {"ok": True, "assignee": "홍영업", "changed": True}
    assert not client.post(path, params=params, json=primary).json()["changed"]

    follow_up = {"email": email, "follow_up_id": follow_up_id, "assignee": "김영업"}
    assert client.post(path, params=params, json=follow_up | {"email": "wrong@example.test"}).status_code == 404
    assert client.post("/api/leads/E06/assign", params=params, json=follow_up).status_code == 404
    assert client.post(path, params=params, json=follow_up).json()["changed"]
    with store.connect() as conn:
        registry, cache = api._registry_state(conn)
        pipeline.sweep_leads(conn, registry, cache, day)
    leads = leads_by_id()
    assert leads[None]["priority"] == 4 and leads[None]["due_on"] == "2026-10-29"
    assert leads[None]["assignment_available"] and leads[None]["assignee"] == "홍영업"
    assert leads[follow_up_id]["assignee"] == "김영업"

    assert client.post(path, params=params, json=primary | {"assignee": None}).json()["changed"]
    assert leads_by_id()[None]["assignee"] is None
    assert client.post(f"/api/leads/follow-ups/{follow_up_id}/contacted", params=params, json={}).status_code == 200
    assert client.post(path, params=params, json=follow_up | {"assignee": None}).status_code == 409
    assert leads_by_id()[follow_up_id]["assignee"] == "김영업"
    changes = [row["detail"] for row in client.get("/api/audit").json()["entries"] if row["action"] == "lead.assign"]
    assert [(row["previous_assignee"], row["assignee"]) for row in changes] == [
        ("홍영업", None), (None, "김영업"), (None, "홍영업"),
    ]


def test_event_question_note_and_follow_up_keep_separate_contact_records(tmp_path, monkeypatch):
    from ieum.api import app as api

    monkeypatch.setattr(store, "default_path", lambda: tmp_path / "lead.db")
    monkeypatch.setenv("IEUM_DATABASE_URL", "")
    monkeypatch.setenv("IEUM_HOOK_SECRET", "")
    monkeypatch.setenv("AGENT_MODE", "rule")
    client = TestClient(api.app)
    email = "lead-workflow@example.test"
    event_id = "E07"
    question = next(item["text"] for item in question_map() if item.get("needs_sales"))
    registered = client.post(f"/api/integrations/registrations/{event_id}", json={"rows": [{
        "email": email, "name": "테스트 참가자", "company": "테스트 회사",
        "question": question, "consent_marketing": True, "consent_sales": False,
    }]})
    assert registered.status_code == 200
    code = registered.json()["tickets"][0]["code"]
    checked = client.post(f"/api/checkin/{event_id}?as_of=2026-10-22", json={"code": code})
    assert checked.json()["first_check_in"]

    close = client.post(f"/api/events/{event_id}/close?as_of=2026-10-23")
    assert close.status_code == 200 and close.json()["new_leads"] > 0

    def lead_rows(day: str):
        response = client.get(f"/api/leads?as_of={day}")
        assert response.status_code == 200
        return [row for row in response.json() if row["email"] == email]

    def lead_activity(day: str):
        response = client.get(f"/api/contacts/{email}", params={"as_of": day})
        assert response.status_code == 200
        return [item for item in response.json()["timeline"] if item["type"] == "lead"]

    before, = lead_rows("2026-10-23")
    assert before["priority"] == 4
    detected = client.post(f"/api/notes/{event_id}?as_of=2026-10-24", json={
        "email": email, "note": "견적 요청",
    }).json()
    assert detected["confirmation_status"] == "pending" and lead_rows("2026-10-24")[0]["priority"] == 4
    upgraded = client.post(f"/api/notes/{event_id}/{detected['note_id']}/review?as_of=2026-10-24",
                           json={"decision": "confirm"}).json()
    assert upgraded["lead_result"] == "updated"
    current, = lead_rows("2026-10-24")
    assert current["priority"] == 1 and current["due_on"] == before["due_on"]

    contact_path = f"/api/leads/{email}/{event_id}/contacted?as_of=2026-10-24"
    assert client.post(contact_path, json={"outcome": "invalid"}).status_code == 422
    assert client.post(contact_path, json={"note": "원래 연락 기록", "outcome": "answered"}).status_code == 200
    assert client.post(contact_path, json={"note": "중복 요청", "outcome": "declined"}).json()["already_recorded"]

    additional = client.post(f"/api/notes/{event_id}?as_of=2026-10-25", json={
        "email": email, "note": "미팅 요청", "follow_up": True,
    }).json()
    assert additional["lead_result"] == "follow_up" and not additional["handed_off"]
    new_task, history = lead_rows("2026-10-25")
    assert history["note"] == "원래 연락 기록" and history["outcome"] == "answered"
    assert new_task["priority"] == 1 and new_task["follow_up_note"] == "미팅 요청"
    assert [item["title"] for item in lead_activity("2026-10-25")] == ["영업 연락 완료", "영업 전달"]
    task_path = f"/api/leads/follow-ups/{new_task['follow_up_id']}/contacted?as_of=2026-10-25"
    assert client.post(task_path, json={"outcome": "meeting_scheduled", "note": "다음 주 일정 확정"}).status_code == 200
    assert client.post(task_path, json={"outcome": "declined", "note": "중복 요청"}).json()["already_recorded"]
    assert [item["title"] for item in lead_activity("2026-10-24")] == ["영업 연락 완료", "영업 전달"]
    extra, original, transfer = lead_activity("2026-10-25")
    assert extra == {"date": "2026-10-25", "type": "lead", "title": "추가 연락 완료",
                     "detail": "미팅 일정 확정 · 다음 주 일정 확정"}
    assert original["title"] == "영업 연락 완료" and original["detail"] == "원래 연락 기록"
    assert transfer["title"] == "영업 전달"

    survey = {
        "response_id": "test-survey", "token": survey_token(email, event_id), "responded_on": "2026-10-26",
        "satisfaction": 5, "usefulness": 4, "recommend": 5, "wants_contact": True,
    }
    assert client.post(f"/api/integrations/surveys/{event_id}", json=survey).status_code == 200
    assert client.post(f"/api/integrations/surveys/{event_id}", json=survey).json()["duplicate"]
    fresh, *history = lead_rows("2026-10-26")
    assert fresh["status"] == "open" and fresh["priority"] == 2
    assert [record["outcome"] for record in history] == ["answered", "meeting_scheduled"]
    assert [item["title"] for item in lead_activity("2026-10-26")] == ["추가 연락 완료", "영업 연락 완료", "영업 전달"]
    assert len(lead_rows("2026-10-24")) == 1
    event = client.get(f"/api/events/{event_id}").json()
    assert event["lead_tasks"] == event["leads"] + 2

    with store.connect() as conn:
        registry, cache = api._registry_state(conn)
        day = date(2026, 10, 26)
        assert pipeline.capture_contact_request(
            conn, registry, cache, day, email=email, event_id=event_id, source="survey",
            source_id=f"{event_id}:test-survey", request_text="설문에서 후속 연락을 요청했습니다.",
        ) is None
        assert len([row for row in store.lead_follow_ups(conn) if row["email"] == email]) == 2


def test_new_event_request_links_to_original_open_lead_without_moving_deadline(tmp_path, monkeypatch):
    from ieum.api import app as api

    monkeypatch.setattr(store, "default_path", lambda: tmp_path / "lead-events.db")
    monkeypatch.setenv("IEUM_DATABASE_URL", "")
    monkeypatch.setenv("IEUM_HOOK_SECRET", "")
    monkeypatch.setenv("AGENT_MODE", "rule")
    client = TestClient(api.app)
    email, origin, request_event = "cross-event@example.test", "E06", "E07"

    first_day, deadline = date(2026, 10, 20), date(2026, 10, 27)
    with store.connect() as conn:
        assert store.save_handoff(conn, sales.Handoff(email, origin, ["최초 문의"], 4, {}, first_day, deadline))

    registered = client.post(f"/api/integrations/registrations/{request_event}", json={"rows": [{
        "email": email, "name": "여러 행사 참가자", "company": "테스트 회사", "consent_marketing": True,
    }]}).json()
    assert client.post(f"/api/checkin/{request_event}?as_of=2026-10-22",
                       json={"code": registered["tickets"][0]["code"]}).status_code == 200
    detected = client.post(f"/api/notes/{request_event}?as_of=2026-10-22", json={
        "email": email, "note": "견적 요청",
    }).json()
    assert detected["confirmation_status"] == "pending"
    assert not client.get("/api/leads", params={"event": request_event, "as_of": "2026-10-22"}).json()
    newer = client.post(f"/api/notes/{request_event}/{detected['note_id']}/review?as_of=2026-10-22",
                        json={"decision": "confirm"}).json()
    assert newer["lead_result"] == "updated"

    for event in (origin, request_event):
        rows = client.get("/api/leads", params={"event": event, "as_of": "2026-10-22"}).json()
        lead, = [item for item in rows if item["email"] == email]
        assert (lead["event_id"], lead["due_on"], lead["priority"]) == (origin, deadline.isoformat(), 1)
        assert lead["related_event_ids"] == [origin, request_event]
        assert lead["latest_request_event_id"] == request_event
        state = client.get(f"/api/events/{event}?as_of=2026-10-22").json()
        assert (state["lead_open_tasks"], state["lead_closed_tasks"], state["lead_tasks"]) == (1, 0, 1)

    assert not client.get("/api/leads", params={"event": request_event, "as_of": "2026-10-21"}).json()
    contacted = client.post(f"/api/leads/{email}/{origin}/contacted?as_of=2026-10-23", json={"outcome": "answered"})
    assert contacted.status_code == 200
    state = client.get(f"/api/events/{request_event}?as_of=2026-10-23").json()
    assert (state["lead_open_tasks"], state["lead_closed_tasks"]) == (0, 1)


def test_legacy_requests_are_recovered_without_duplicating_separate_followups(tmp_path):
    path = tmp_path / "legacy.db"
    email = "legacy-event@example.test"
    with store.connect(path) as conn:
        store.save_handoff(conn, sales.Handoff(email, "E05", ["원래 문의"], 4, {},
                                               date(2026, 9, 12), date(2026, 9, 19)))
        request = store.add_note(conn, "E06", email, "검증", "견적 요청", True, "2026-09-24T13:00:00")
        store.close_handoff(conn, email, "E05", date(2026, 9, 25), "처리")
        separate = store.add_note(conn, "E07", email, "검증", "더 최근 요청", True, "2026-10-22T14:00:00")
        store.save_lead_follow_up(conn, sales.Handoff(email, "E07", ["다시 문의"], 1, {},
                                                      date(2026, 10, 22), date(2026, 10, 29)),
                                  "note", separate, "더 최근 요청")
        # 새 연결 컬럼이 없던 저장소의 상태를 재현합니다.
        conn.execute("DELETE FROM data_migrations WHERE name = 'legacy_handoff_requests'")

    with store.connect(path) as conn:
        assert store.handoff_request_recorded(conn, "note", request)
        assert not store.handoff_request_recorded(conn, "note", separate)
        row, = analytics.lead_work(conn, date(2026, 9, 24), event_id="E06")
        assert row["related_event_ids"] == ["E05", "E06"]
        assert row["latest_request_event_id"] == "E06"
        separate_row, = analytics.lead_work(conn, date(2026, 10, 22), event_id="E07")
        assert separate_row["related_event_ids"] == ["E07"]
    with store.connect(path) as conn:
        assert len(store.handoff_requests(conn)) == 1
