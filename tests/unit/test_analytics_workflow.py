from datetime import date

import pandas as pd

from ieum.core import analytics, ontology
from ieum.core.drafts import Draft, KIND_INVITE, KIND_THANKS
from ieum.core.records import Attendance, Person, Registry
from ieum.core.sales import Handoff
from ieum.storage import store


def participant(key, *attendances, audience=None):
    return Person(f"{key}@example.test", key, "테스트 회사", "테스트회사", "", audience, False,
                  [Attendance(event, attended, None, None) for event, attended in attendances])


def event_registry(*people):
    events = pd.DataFrame([
        {"event_id": event_id, "event_date": date(2026, 7, day), "event_name": event_id,
         "event_type": "워크숍", "applied": 0, "attended": 0, "survey_count": 0}
        for event_id, day in (("first", 1), ("no-mail", 2), ("future", 8))
    ])
    return Registry(events, pd.DataFrame(), {p.email: p for p in people}, pd.DataFrame(), pd.DataFrame())


def record(conn, key, event_id, person, day, *, recorded_day=None, kind=KIND_THANKS):
    draft = Draft(key, event_id, person.email, person.name, kind, key, "테스트 본문", tags=["질문 답변"])
    store.save_drafts(conn, [draft], date(2026, 7, day))
    assert store.transition_draft(conn, key, "approved")
    assert store.transition_draft(conn, key, "sent", sent_on=date(2026, 7, recorded_day or day))
    if recorded_day is None:
        conn.execute("UPDATE drafts SET recorded_on = NULL WHERE draft_id = ?", (key,))


def test_north_star_uses_mature_attendees_and_effective_record_day(tmp_path):
    first = participant("first", ("first", True), ("no-mail", True))
    late = participant("late", ("first", True))
    absent = participant("absent", ("first", False), ("future", True))
    registry = event_registry(first, late, absent)

    with store.connect(tmp_path / "analytics.db") as conn:
        record(conn, "legacy", "first", first, 2)
        record(conn, "duplicate", "first", first, 3)
        record(conn, "late", "first", late, 2, recorded_day=5)
        record(conn, "absent", "first", absent, 2)
        record(conn, "future-invite", "future", absent, 3, kind=KIND_INVITE)

        on_day_two = analytics.kpis(conn, registry, date(2026, 7, 2))
        assert on_day_two["north_star"]["base"] == 0
        assert on_day_two["relevance"]["total"] == 2
        report = analytics.kpis(conn, registry, date(2026, 7, 4))
        assert (report["north_star"]["value"], report["north_star"]["base"]) == (1, 3)
        assert report["relevance"]["total"] == 3
        assert (report["speed"]["on_target"], report["speed"]["events"]) == (1, 2)
        assert analytics.kpis(conn, registry, date(2026, 7, 6))["north_star"]["value"] == 1


def test_handoffs_are_only_counted_through_selected_date(tmp_path):
    people = [participant(key, ("first", True)) for key in ("late", "future", "simulated", "timely")]
    late, future, simulated, timely = people
    registry = event_registry(*people)
    with store.connect(tmp_path / "analytics.db") as conn:
        for person in people:
            start = date(2026, 7, 8 if person is future else 1)
            assert store.save_handoff(conn, Handoff(person.email, "first", ["MQL"], 1, {}, start, date(2026, 7, 8)))
        assert store.close_handoff(conn, late.email, "first", date(2026, 7, 10), "연락 완료")
        assert store.close_handoff(conn, simulated.email, "first", date(2026, 7, 5), analytics.SIMULATED_NOTE)
        assert store.close_handoff(conn, timely.email, "first", date(2026, 7, 3), "연락 완료")

        before_cutoff = analytics.kpis(conn, registry, date(2026, 7, 7))["leads"]
        assert before_cutoff["total"] == 3
        assert before_cutoff["open"] == 1
        assert before_cutoff["simulated"] == 1
        assert before_cutoff["closed"] == before_cutoff["sla_met"] == 1
        after_cutoff = analytics.kpis(conn, registry, date(2026, 7, 10))["leads"]
        assert after_cutoff["total"] == 4
        assert after_cutoff["closed"] == 2
        assert after_cutoff["sla_met"] == 1


def test_multiple_attendees_and_committee_use_confirmed_attendance():
    attendee = participant("attendee", ("first", True), audience="개발팀장")
    absent_sponsor = participant("absent", ("first", False), audience="경영진")
    later_buyer = participant("buyer", ("future", True), audience="HR 담당자")
    registry = event_registry(attendee, absent_sponsor, later_buyer)

    before_future = date(2026, 7, 7)
    assert analytics.accounts(registry, before_future) == []
    assert "후원자" in ontology.account_insight(attendee.company_key, registry, before_future)["missing_core"]
    after_future = date(2026, 7, 8)
    [account] = analytics.accounts(registry, after_future)
    assert {m["email"] for m in account["members"]} == {attendee.email, later_buyer.email}
