"""Regression checks for reporting and task handoffs after restoring the event journey."""

from datetime import date

import pandas as pd
from fastapi.testclient import TestClient

from ieum.api import app as api
from ieum.core import analytics, sales
from ieum.core.drafts import Draft, KIND_INVITE, KIND_THANKS
from ieum.core.records import Attendance, Person, Registry, SurveyAnswer, build_registry
from ieum.settings import question_map
from ieum.storage import store


def test_planning_dates_and_topics_without_any_articles():
    launched = date(2026, 7, 1)
    cutoff = date(2026, 7, 8)
    future = date(2026, 7, 10)
    question = next(item for item in question_map() if item["id"] == "q03")
    person = Person("planning@example.test", "테스트", "회사", "회사", "교육", "교육 담당자", False, [
        Attendance("early", True, "테스트 질문", question["id"]),
        Attendance("late", True, "테스트 질문", question["id"]),
    ])
    person.surveys = [
        SurveyAnswer("early", launched, 5, 5, 5, None, "아직 글이 없는 주제", None, False),
        SurveyAnswer("early", future, 5, 5, 5, None, "이후 설문", None, False),
    ]
    registry = Registry(
        pd.DataFrame([{"event_id": "early", "event_date": launched}, {"event_id": "late", "event_date": future}]),
        pd.DataFrame([
            {"article_no": 1, "topic": "이후 발행", "published_on": future, "audience": "경영진"},
            {"article_no": 2, "topic": "행사 후기", "published_on": launched, "audience": "교육 담당자"},
        ]),
        {person.email: person}, pd.DataFrame(), pd.DataFrame(),
    )
    gap = analytics.content_gap(registry, cutoff)
    topics = {row["topic"]: row for row in gap["topics"]}
    assert topics[question["topic"]]["questions"] == 1
    assert topics["아직 글이 없는 주제"]["interest"] == 1
    assert topics["아직 글이 없는 주제"]["articles"] == 0
    assert not {"이후 설문", "이후 발행", "행사 후기"} & topics.keys()
    assert gap["audiences"][0]["attendee_share"] == 100
    assert gap["audiences"][0]["article_share"] == 0


def test_overview_next_event_keeps_upcoming_separate_from_history(tmp_path, monkeypatch):
    monkeypatch.setenv("IEUM_DATABASE_URL", "")
    monkeypatch.setattr(store, "default_path", lambda: tmp_path / "next-event.db")
    with TestClient(api.app) as client:
        before = client.get("/api/overview?as_of=2026-09-30").json()
        assert before["next_event"] == {
            "event_id": "E07", "name": "CEO 인사이트 특강 (대구)", "date": "2026-10-22", "applied": 0,
        }
        assert [event["event_id"] for event in before["events"]] == [f"E{i:02}" for i in range(1, 7)]
        report = client.get("/api/analytics?as_of=2026-09-30").json()
        assert (before["events"], before["kpis"], before["lifecycle"]) == (report["events"], report["kpis"], report["lifecycle"])
        assert client.get("/api/overview?as_of=2026-10-22").json()["next_event"] is None
        with store.connect() as conn:
            store.record_event_close(conn, "E07", "2026-10-22T18:00:00")
        after = client.get("/api/overview?as_of=2026-09-30").json()
        assert after["next_event"] is None
        assert (after["events"], after["kpis"], after["lifecycle"]) == (before["events"], before["kpis"], before["lifecycle"])


def test_overview_recent_activity_keeps_real_audit_order_and_safe_fields(tmp_path, monkeypatch):
    monkeypatch.setenv("IEUM_DATABASE_URL", "")
    monkeypatch.setenv("IEUM_LOCAL_JOBS", "1")
    monkeypatch.delenv("VERCEL", raising=False)
    monkeypatch.delenv("SUPABASE_URL", raising=False)
    monkeypatch.setattr(store, "default_path", lambda: tmp_path / "recent-activity.db")
    with TestClient(api.app) as client:
        assert client.get("/api/overview").json()["recent_activity"] == []
        with store.connect() as conn:
            store.save_registration(conn, "E07", {
                "email": "private@example.test", "name": "비공개 이름", "company": "회사",
            })
            store.audit(conn, "비공개 작성자", "lead.contacted", "E07/private@example.test", {"note": "비공개 메모"})
            store.audit(conn, "운영자", "integration.registrations", "E07", {"rows": 1, "triaged": 0})
            store.audit(conn, "운영자", "event.followups", "E07", {"drafts": 3})
            store.audit(conn, "운영자", "operations.local_run", "2026-12-02",
                        {"drafts_created": 3, "failures": [{"reason": "비공개 상세"}]})
            store.audit(conn, "운영자", "review.send", "E07", {"sent": 0, "blocked": 1})
        result = client.get("/api/overview?as_of=2026-09-30").json()
        assert result["next_event"]["applied"] == 1
        recent = result["recent_activity"]
        assert [item["kind"] for item in recent] == ["followup_check", "registration_sync", "lead_contacted"]
        assert recent[0] == {"id": recent[0]["id"], "at": recent[0]["at"], "kind": "followup_check",
                             "count": 3, "failure_count": 1}
        assert recent[1] == {"id": recent[1]["id"], "at": recent[1]["at"], "kind": "registration_sync",
                             "event_id": "E07", "count": 1}
        assert set(recent[2]) == {"id", "at", "kind"}


def test_local_schedule_times_validate_and_follow_the_event_on_all_surfaces(tmp_path, monkeypatch):
    monkeypatch.setenv("IEUM_DATABASE_URL", "")
    monkeypatch.setenv("IEUM_LOCAL_JOBS", "1")
    monkeypatch.delenv("VERCEL", raising=False)
    monkeypatch.delenv("SUPABASE_URL", raising=False)
    monkeypatch.setattr(store, "default_path", lambda: tmp_path / "event-schedule.db")
    path = "/api/events/E07/schedule"
    times = {"start_time": "13:30", "end_time": "16:10"}
    person = build_registry().participants("E01")[0]
    with store.connect() as conn:
        registration = store.save_registration(conn, "E07", {
            "email": "ticket-schedule@example.test", "name": "예시 참가자", "company": "예시 회사",
        })
        store.save_handoff(conn, sales.Handoff(person.email, "E01", ["자료 문의"], 4, {},
                                              date(2026, 9, 29), date(2026, 10, 5)))
    with TestClient(api.app) as client:
        assert client.get("/api/events/E07").json()["schedule_editable"]
        for invalid in ({"start_time": "24:00"}, {"end_time": "13:00"}, {"end_time": None, "start_time": "9:00"}):
            assert client.put(path, json=times | invalid).status_code == 422
        assert client.put("/api/events/missing/schedule", json=times).status_code == 404
        assert client.put(path + "?as_of=2026-09-30", json=times).json() == times
        assert client.put(path, json=times).json() == times
        detail = client.get("/api/events/E07?as_of=2026-09-30").json()
        onsite = client.get("/api/onsite").json()[0]
        ticket = client.get(f"/api/registrations/{registration['token']}").json()["event"]
        dashboard = client.get("/api/overview?as_of=2026-09-30").json()
        assert dashboard["badges"]["leads"] == 1
        assert dashboard["attention"]["leads_due_soon"] == 0
        august = client.get("/api/operations/agenda?month=2026-08&as_of=2026-09-30").json()
        october = client.get("/api/operations/agenda?month=2026-10&as_of=2026-09-30").json()
        assert "E07" not in [item.get("event_id") for item in august]
        event = next(item for item in october if item["kind"] == "event")
        assert event["date"] == "2026-10-22"
        assert {"kind": "first_touch", "date": "2026-10-23", "event_id": "E07", "name": event["name"]} in october
        assert dashboard["week_schedule"] == [{"kind": "lead", "date": "2026-10-05", "count": 1}]
        assert dashboard["recent_activity"][0]["kind"] == "event_schedule_updated"
        for row in (detail, onsite, ticket, dashboard["next_event"], event):
            assert {key: row[key] for key in times} == times
        with store.connect() as conn:
            store.record_event_close(conn, "E07", "2026-10-22T18:00:00")
        assert client.put(path, json={"start_time": None, "end_time": None}).status_code == 200
        updated = client.get("/api/events/E07?as_of=2026-10-23").json()
        assert updated["closed"] and "start_time" not in updated and "end_time" not in updated
        monkeypatch.setenv("IEUM_LOCAL_JOBS", "0")
        assert client.put(path, json=times).status_code == 404


def test_overview_review_kinds_and_event_scoped_results(tmp_path, monkeypatch):
    monkeypatch.setenv("IEUM_DATABASE_URL", "")
    monkeypatch.setenv("AGENT_MODE", "rule")
    monkeypatch.setattr(store, "default_path", lambda: tmp_path / "journey-reporting.db")
    email = "journey-reporting@example.test"
    unsubscribed = "journey-unsubscribed@example.test"
    with store.connect() as conn:
        participant = store.save_registration(conn, "E07", {
            "email": email, "name": "테스트", "company": "회사", "consent_marketing": True,
        })
        assert store.check_in(conn, participant["token"], "2026-10-28T18:00:00")
        store.save_registration(conn, "E07", {
            "email": unsubscribed, "name": "미동의 테스트", "company": "회사", "consent_marketing": False,
        })
        store.record_event_close(conn, "E07", "2026-10-29T18:00:00")
        for key, kind, scheduled in (
            ("due-invite", KIND_INVITE, date(2026, 10, 20)),
            ("blocked-invite", KIND_INVITE, date(2026, 10, 20)),
            ("blocked-future-invite", KIND_INVITE, date(2026, 10, 26)),
            ("no-consent-invite", KIND_INVITE, date(2026, 10, 19)),
            ("future-invite", KIND_INVITE, date(2026, 10, 28)),
            ("approved-d1", KIND_THANKS, date(2026, 10, 29)),
            ("pending-d1", KIND_THANKS, date(2026, 10, 23)),
        ):
            recipient = unsubscribed if key == "no-consent-invite" else email
            draft = Draft(key, "E07", recipient, "테스트", kind, key, "테스트 본문")
            if key == "pending-d1":
                draft.question_id = "q01"
                draft.tags.append("대상 독자 추정")
            store.save_drafts(conn, [draft], scheduled)
            if key.startswith("blocked-"):
                assert store.update_draft(conn, key, key, "정책 수정 테스트", ["예시 정책 오류"])
            if key != "pending-d1":
                assert store.transition_draft(conn, key, "approved")
    with TestClient(api.app) as client:
        params = {"as_of": "2026-10-23"}
        dashboard = client.get("/api/overview", params=params).json()
        work_only = client.get("/api/overview", params=params | {"include_reporting": "false"}).json()
        report_fields = {"kpis", "lifecycle", "health"}
        assert report_fields <= dashboard.keys()
        assert work_only == {key: value for key, value in dashboard.items() if key not in report_fields}
        assert work_only["badges"] == client.get("/api/meta", params=params).json()["badges"]
        assert work_only["badges"] == {"review": 1, "auto": 0, "leads": 0}
        overview = dashboard["attention"]
        assert [(row["event_id"], row["count"]) for row in overview["approved_due"]] == [("E07", 1)]
        assert "E07" not in overview["events_not_closed"]
        assert "E07" not in {row["event_id"] for row in client.get("/api/overview?as_of=2026-10-22").json()["attention"]["today_events"]}
        ready = client.get("/api/messages?event=E07&status=approved&due=1&as_of=2026-10-23").json()
        assert [row["id"] for row in ready] == ["due-invite"]
        all_approved = client.get("/api/messages?event=E07&status=approved").json()
        assert {row["id"] for row in all_approved} == {
            "due-invite", "future-invite", "blocked-invite", "blocked-future-invite", "no-consent-invite", "approved-d1",
        }
        assert next(row["level"] for row in all_approved if row["id"] == "no-consent-invite") == "block"
        for day, next_ready in (("2026-10-23", "2026-10-28"), ("2026-10-29", None)):
            params = {"as_of": day}
            rows = client.get("/api/events", params=params).json()
            listing = next(row for row in rows if row["event_id"] == "E07")
            detail = client.get("/api/events/E07", params=params).json()
            eligible = client.get("/api/messages?event=E07&status=approved&due=1", params=params).json()
            assert listing["mail_ready"] == detail["mail_ready"] == len(eligible)
            assert listing["next_approved_on"] == detail["next_approved_on"] == next_ready
            assert not listing["close_available"] and not detail["close_available"]
            assert listing["onsite_enabled"] and detail["onsite_enabled"]
            invite = next(step for step in detail["steps"] if step["kind"] == "invite")
            assert invite["approved"] == 5 and invite["approved_due"] == (1 if next_ready else 2)
            assert sum(step["approved_due"] for step in detail["steps"]) == len(eligible)
            assert sum(step["pending"] for step in detail["steps"]) == (0 if next_ready else 1)
        by_level = {level: len(client.get(f"/api/messages?status=pending&level={level}").json())
                    for level in ("block", "review", "auto")}
        assert by_level == {"block": overview["mail_to_fix"], "review": overview["mail_to_review"], "auto": overview["auto_ready"]}
        assert overview["mail_to_review"] == 1
        assert {reason["code"] for reason in overview["review"]} >= {"unreviewed_answer", "inferred_interest"}
        overdue = client.get("/api/overview?as_of=2026-11-06").json()["attention"]
        assert [(row["event_id"], row["due_on"]) for row in overdue["followups_due"]] == [("E07", "2026-11-05")]
        assert [draft["id"] for draft in client.get("/api/messages?event=E07&kind=d1").json()] == ["pending-d1"]
        assert client.get("/api/messages?event=E07&kind=followup").json() == []
        earlier = client.get("/api/analytics?event=E07&as_of=2026-10-21").json()
        assert earlier["selected_event"]["event_id"] == "E07"
        assert earlier["events"] == []
        assert earlier["kpis"]["leads"]["total"] == 0
        assert earlier["lifecycle"][0]["count"] == 0
        report = client.get("/api/analytics?event=E07&as_of=2026-10-23").json()
        assert [event["event_id"] for event in report["events"]] == ["E07"]
        assert report["health"] is None
        assert report["kpis"]["relevance"]["total"] == 0
        assert client.get("/api/analytics?event=E07&as_of=2026-10-24").json()["kpis"]["north_star"]["base"] == 0
        current = client.get("/api/analytics?event=E07&as_of=2026-10-30").json()
        assert current["kpis"]["north_star"]["base"] == current["lifecycle"][0]["count"] == 1
        assert len(client.get("/api/analytics?as_of=2026-10-23").json()["events"]) > 1


def test_confirmed_unmatched_question_survives_new_automatic_classification(tmp_path, monkeypatch):
    monkeypatch.setenv("IEUM_DATABASE_URL", "")
    monkeypatch.setenv("AGENT_MODE", "rule")
    monkeypatch.setattr(store, "default_path", lambda: tmp_path / "question-review.db")
    text = "외부 시설 대관 규정도 답변 자료에 있나요?"
    route = "/api/agents/question-triage"
    with TestClient(api.app) as client:
        assert client.post(route, json={"question": text}).status_code == 200
        request = {"text": text, "question_id": None, "needs_sales": False}
        assert client.post(route + "/review", json=request).json() == {"ok": True}
        with store.connect() as conn:
            store.save_question_triage(conn, text, "q15", True, 0.99, "늦게 도착한 자동 결과", "rule", None)
        again = client.post(route, json={"question": text}).json()
        assert again["question_id"] is None and not again["needs_sales"] and again["reviewed"]
        assert text not in {row["text"] for row in client.get(route).json()}
