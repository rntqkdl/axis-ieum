from datetime import date

import pandas as pd
import pytest
from fastapi.testclient import TestClient

from ieum.api.app import app
from ieum.core import analytics, drafts, operations, pipeline, records
from ieum.storage import store


@pytest.fixture
def client(tmp_path, monkeypatch):
    for key in ("IEUM_DATABASE_URL", "SUPABASE_URL", "VERCEL"):
        monkeypatch.setenv(key, "")
    monkeypatch.setenv("IEUM_LOCAL_JOBS", "1")
    monkeypatch.setattr(store, "default_path", lambda: tmp_path / "local-operations.db")
    with TestClient(app) as test_client:
        yield test_client


def test_due_job_retries_without_duplicate_or_changed_approval(client, monkeypatch):
    email = "local-job@example.test"
    with store.connect() as conn:
        person = store.save_registration(conn, "E07", {
            "email": email, "name": "로컬 테스트", "company": "테스트 회사",
            "consent_marketing": True, "interests": ["교육 효과 측정"],
        })
        store.check_in(conn, person["token"], "2026-10-22T09:00:00")
    assert client.post("/api/events/E07/close?as_of=2026-10-22").status_code == 200

    articles = records.ingest.load_articles()
    article = articles.iloc[0].to_dict() | {
        "article_no": int(articles["article_no"].max()) + 1,
        "published_on": date(2026, 11, 1), "topic": "교육 효과 측정",
        "title": "가상 후속 글", "url": "https://example.test/follow-up",
    }
    monkeypatch.setattr(records.ingest, "load_articles",
                        lambda _data_dir: pd.concat([articles, pd.DataFrame([article])], ignore_index=True))
    path = "/api/operations/local-run"
    early = client.post(f"{path}?as_of=2026-11-04").json()
    assert early["followups_checked"] == early["drafts_created"] == 0

    def fail(*_args, **_kwargs):
        raise OSError("synthetic write failure")

    with monkeypatch.context() as failed:
        failed.setattr(pipeline, "schedule_followups", fail)
        report = client.post(f"{path}?as_of=2026-11-05").json()
        assert report["failures"][0]["event_id"] == "E07"
        assert client.get("/api/overview?as_of=2026-11-05").json()["automation"] == report
        assert client.get("/api/events/E07?as_of=2026-11-05").json()["followups_checked_on"] is None

    worked = client.post(f"{path}?as_of=2026-11-05").json()
    assert (worked["followups_checked"], worked["drafts_created"], worked["failures"]) == (1, 1, [])
    with store.connect() as conn:
        created, = [message for message in store.drafts(conn, "E07") if message["kind"] == drafts.KIND_FOLLOWUP]
        assert store.update_draft(conn, created["draft_id"], "담당자가 수정한 제목", created["body"], [])
        edited = store.draft(conn, created["draft_id"])
        assert store.transition_draft(conn, edited["draft_id"], "approved", revision=edited["revision"])
        approved = store.draft(conn, edited["draft_id"])

    repeat = client.post(f"{path}?as_of=2026-11-06").json()
    assert repeat["drafts_created"] == repeat["leads_created"] == 0
    with store.connect() as conn:
        assert store.draft(conn, approved["draft_id"]) == approved
        assert store.drafts(conn, status="sent") == []
        assert operations.latest_run(conn, date(2026, 11, 5)) == worked
    assert client.get("/api/overview?as_of=2026-11-06").json()["automation"] == repeat


def test_local_run_unavailable_when_remote_configured(client, monkeypatch):
    monkeypatch.setenv("VERCEL", "1")
    assert client.post("/api/operations/local-run").status_code == 404
    assert not client.get("/api/overview").json()["local_jobs"]


def test_elapsed_lead_rate_includes_open_and_separates_meeting_record():
    open_work = {"status": "open", "due_on": "2026-10-29", "contacted_on": None, "outcome": None, "note": None}
    on_time = open_work | {"status": "contacted", "contacted_on": "2026-10-28", "outcome": "meeting_scheduled"}
    later = open_work | {"status": "contacted", "contacted_on": "2026-11-01", "outcome": "meeting_scheduled"}
    simulated = on_time | {"note": "데모 시뮬레이션: 기한 안에 연락했다고 가정 (결과 미기록)"}
    due_today = open_work | {"due_on": "2026-10-31"}
    assert analytics.lead_work_outcomes([open_work, on_time, later, simulated, due_today], date(2026, 10, 31)) == {
        "elapsed": 3, "on_time": 1, "overdue_open": 2, "upcoming_open": 1, "contacted_late": 0,
        "meetings_scheduled": 1, "contacted": 1, "simulated": 1,
    }


def test_generic_event_recap_does_not_count_as_personal_signal():
    assert analytics.relevance({"tags": ["행사 후기 글", "글 추천"]}) == "generic"
    assert analytics.relevance({"tags": ["행사 후기 글", "재참석"]}) == "explicit"
