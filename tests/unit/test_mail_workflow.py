from concurrent.futures import ThreadPoolExecutor
from datetime import date, datetime, timedelta

import pandas as pd
import pytest
from fastapi.testclient import TestClient

from ieum.api import app as api
from ieum.core import drafts, pipeline
from ieum.core.records import Attendance, Person, Registry
from ieum.storage import store


EVENT = "E01"
OTHER_EVENT = "E02"
EVENT_DAY = date(2026, 9, 1)
DUE = date(2026, 9, 2)
EMAIL = "review@example.test"
SUBJECT = "행사 후속 안내"
BODY = "발표 자료를 안내해 드립니다."


@pytest.fixture
def mail(monkeypatch, tmp_path):
    monkeypatch.setenv("IEUM_DATABASE_URL", "")
    monkeypatch.setattr(store, "default_path", lambda: tmp_path / "mail.db")
    monkeypatch.setattr(pipeline, "OUTBOX_DIR", tmp_path / "outbox")
    person = Person(EMAIL, "참가자", "합성 회사", "합성 회사", "", None, True,
                    attendances=[Attendance(EVENT, True, None, None), Attendance(OTHER_EVENT, True, None, None)],
                    declared_interests=["연락 업무"])
    registry = Registry(
        pd.DataFrame([
            {"event_id": EVENT, "event_date": EVENT_DAY, "event_name": "첫 행사"},
            {"event_id": OTHER_EVENT, "event_date": date(2026, 10, 1), "event_name": "둘째 행사"},
        ]),
        pd.DataFrame([
            {"article_no": 1, "published_on": date(2026, 9, 7), "topic": "연락 업무",
             "title": "첫 글", "url": "https://example.test/1"},
            {"article_no": 2, "published_on": date(2026, 9, 9), "topic": "연락 업무",
             "title": "둘째 글", "url": "https://example.test/2"},
        ]),
        {person.email: person}, pd.DataFrame(), pd.DataFrame(),
    )
    cache = pipeline.ScoreCache(registry)
    monkeypatch.setattr(cache, "review_sensitive", lambda _: set())
    monkeypatch.setattr(cache, "scores", lambda _: {})
    monkeypatch.setattr(api, "_registry_state", lambda _: (registry, cache))
    return TestClient(api.app), person, registry


def _prepare(draft_id, *, event=EVENT, kind=drafts.KIND_THANKS, due=DUE, approve=False):
    draft = drafts.Draft(draft_id, event, EMAIL, "참가자", kind, SUBJECT, BODY)
    with store.connect() as conn:
        assert store.save_drafts(conn, [draft], due) == 1
        if approve:
            assert store.transition_draft(conn, draft_id, "approved", revision=0)


def _get(draft_id):
    with store.connect() as conn:
        return store.draft(conn, draft_id)


def test_draft_creation_time_and_type_survive_rescheduling_and_legacy_rows(mail):
    client, _, _ = mail
    _prepare("tailored")
    _prepare("operations", kind=drafts.KIND_THANKS_OPS)
    _prepare("materials", kind=drafts.KIND_ABSENT)
    _prepare("other-event", event=OTHER_EVENT)
    with store.connect() as conn:
        created = store.draft(conn, "tailored")["created_at"]
        assert datetime.fromisoformat(created).utcoffset() == timedelta(hours=9)
        conn.execute("UPDATE drafts SET created_at = NULL WHERE draft_id = ?", ("operations",))
    new_due = date(2026, 9, 4)
    _prepare("tailored", due=new_due)
    _prepare("operations", kind=drafts.KIND_THANKS_OPS, due=new_due)

    scoped = client.get("/api/messages?event=E01&kind=d1&type=thanks").json()
    assert [(row["id"], row["event_name"], row["created_at"], row["scheduled_on"]) for row in scoped] == [
        ("tailored", "첫 행사", created, new_due.isoformat()),
    ]
    detail = client.get("/api/messages/operations").json()
    assert detail["created_at"] is None and detail["kind"] == drafts.KIND_THANKS_OPS
    assert detail["scheduled_on"] == new_due.isoformat()
    assert client.get("/api/messages?kind=invite&type=thanks").json() == []
    assert client.get("/api/messages?type=unknown").status_code == 422


def test_stale_edit_and_exclusion_cannot_change_approved_or_sent_mail(mail):
    client, _, _ = mail
    _prepare("message")
    uri = "/api/messages/message"
    assert client.post(f"{uri}/approve", json={"revision": 0}).status_code == 200
    assert client.put(uri, json={"subject": "수정 내용", "body": BODY, "revision": 0}).status_code == 409
    assert _get("message")["subject"] == SUBJECT
    assert client.post("/api/review/send", params={"event": EVENT, "as_of": DUE.isoformat()}).json()["sent"] == 1
    assert client.post(f"{uri}/skip", json={"revision": 0}).status_code == 409
    assert client.post(f"{uri}/reopen").status_code == 409
    assert client.put("/api/messages/missing", json={"subject": SUBJECT, "body": BODY}).status_code == 404
    assert _get("message")["status"] == "sent"


def test_record_only_due_confirmed_drafts_in_named_event(mail):
    client, _, _ = mail
    _prepare("due", approve=True)
    _prepare("not-previewed", approve=True)
    _prepare("later", due=date(2026, 9, 15), approve=True)
    _prepare("other", event=OTHER_EVENT, approve=True)
    selection = {"revisions": {"due": 1, "later": 1}}
    assert client.post("/api/review/send?event=", json=selection).status_code == 404
    r = client.post("/api/review/send", params={"event": EVENT, "as_of": DUE.isoformat()}, json=selection)
    assert r.status_code == 200
    assert r.json() == {"sent": 1, "deferred": 1, "blocked": 0, "changed": 0, "failed": 0}
    assert _get("due")["recorded_on"] == DUE.isoformat()
    assert all(_get(m)["status"] == "approved" for m in ("not-previewed", "later", "other"))


def test_approval_and_record_use_current_consent_without_blocking_operations(mail):
    client, person, _ = mail
    _prepare("approved-marketing", kind=drafts.KIND_ABSENT, approve=True)
    _prepare("pending-marketing", kind=drafts.KIND_FOLLOWUP)
    _prepare("operations", kind=drafts.KIND_THANKS_OPS)
    person.consent = False
    rejected = client.post("/api/messages/pending-marketing/approve", json={"revision": 0})
    assert rejected.status_code == 409
    assert client.post("/api/review/approve-auto", params={"event": EVENT}).json()["approved"] == 1
    sent = client.post("/api/review/send", params={"event": EVENT, "as_of": DUE.isoformat()}).json()
    assert sent["sent"] == 1 and sent["blocked"] == 1
    assert _get("approved-marketing")["status"] == "approved"
    assert _get("operations")["status"] == "sent"


def test_duplicate_record_and_write_errors_do_not_corrupt_state(mail, tmp_path, monkeypatch):
    client, _, _ = mail
    _prepare("once", approve=True)
    params = {"event": EVENT, "as_of": DUE.isoformat()}
    body = {"revisions": {"once": 1}}
    with ThreadPoolExecutor(2) as pool:
        responses = list(pool.map(lambda _: client.post("/api/review/send", params=params, json=body).json(), range(2)))
    assert sorted(r["sent"] for r in responses) == [0, 1]
    assert sorted(r["changed"] for r in responses) == [0, 1]
    assert (pipeline.OUTBOX_DIR / EVENT / "once.txt").is_file()
    _prepare("failed", approve=True)
    not_a_directory = tmp_path / "file"
    not_a_directory.touch()
    monkeypatch.setattr(pipeline, "OUTBOX_DIR", not_a_directory)
    assert client.post("/api/review/send", params=params).json()["failed"] == 1
    assert _get("failed")["status"] == "approved" and _get("failed")["recorded_on"] is None


def test_scheduling_followup_again_preserves_existing_draft(mail):
    _, _, registry = mail
    with store.connect() as conn:
        assert pipeline.schedule_followups(conn, registry, EVENT)["saved"] == 1
        first = store.drafts(conn, EVENT)[0]
        assert store.update_draft(conn, first["draft_id"], "수정한 후속 글", first["body"], [], revision=0)
        edited = store.draft(conn, first["draft_id"])
        assert pipeline.schedule_followups(conn, registry, EVENT)["saved"] == 0
        assert store.draft(conn, first["draft_id"]) == edited
