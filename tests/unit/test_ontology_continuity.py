from datetime import date

from fastapi.testclient import TestClient

from ieum.api import app as api
from ieum.core import ontology, scoring
from ieum.core.records import build_registry
from ieum.storage import store


EARLY = date(2026, 9, 30)
EVENT_DAY = date(2026, 10, 22)
NEW_TOPIC = "격리 테스트용 신규 관심 주제"


def _contact_graph(registry, email, day):
    result = ontology.graph(registry, day, scoring.score_all(registry, day))
    contact_id = f"contact:{email}"
    person = next(node for node in result["nodes"] if node["id"] == contact_id)
    relations = {(edge["rel"], edge["t"]) for edge in result["edges"] if edge["s"] == contact_id}
    return person, relations


def test_future_registration_does_not_relabel_historical_graph_or_contact(tmp_path, monkeypatch):
    baseline = build_registry()
    participant = next(person for person in baseline.people.values()
                       if person.attended_events and ontology.buying_role(person.audience) == "구매자")
    old_node, old_edges = _contact_graph(baseline, participant.email, EARLY)

    monkeypatch.setenv("IEUM_DATABASE_URL", "")
    monkeypatch.setattr(store, "default_path", lambda: tmp_path / "ontology.db")
    with store.connect() as conn:
        store.save_registration(conn, "E07", {
            "email": participant.email, "name": participant.name, "company": participant.company,
            "title": "대표", "role": "경영진", "interests": [NEW_TOPIC], "consent_marketing": participant.consent,
        })
        updated = build_registry(form=store.form_data(conn))

    unchanged, early_edges = _contact_graph(updated, participant.email, EARLY)
    assert unchanged["props"]["title"] == old_node["props"]["title"]
    assert unchanged["props"]["audience"] == old_node["props"]["audience"]
    assert unchanged["props"]["score"] == old_node["props"]["score"]
    assert unchanged["props"]["action_basis"] == old_node["props"]["action_basis"]
    assert early_edges == old_edges
    assert ("hasRole", "role:구매자") in early_edges
    assert ("interestedIn", f"topic:{NEW_TOPIC}") not in early_edges

    known, late_edges = _contact_graph(updated, participant.email, EVENT_DAY)
    assert known["props"]["role_basis"]["event_date"] == EVENT_DAY
    assert known["props"]["role_basis"]["source"] == "registration"
    assert ("hasRole", "role:후원자") in late_edges
    assert ("interestedIn", f"topic:{NEW_TOPIC}") in late_edges

    with TestClient(api.app) as client:
        early = client.get(f"/api/contacts/{participant.email}?as_of={EARLY.isoformat()}").json()
        late = client.get(f"/api/contacts/{participant.email}?as_of={EVENT_DAY.isoformat()}").json()
    assert early["insight"]["buying_role"] == "구매자" and NEW_TOPIC not in early["interests"]
    assert late["insight"]["buying_role"] == "후원자" and NEW_TOPIC in late["interests"]


def test_future_company_does_not_move_earlier_committee_member():
    baseline = build_registry()
    old_key, member = next((key, person) for key, people in baseline.accounts_at(EARLY).items()
                           if sum(bool(p.attended_events) for p in people) > 1
                           for person in people if person.attended_events and person.contacts and ontology.buying_role(person.audience))
    old = ontology.account_insight(old_key, baseline, EARLY)
    changed = build_registry(form={"registrations": [{
        "event_id": "E07", "email": member.email, "name": member.name, "company": "테스트 전직 계정",
        "title": "대표", "role": "경영진", "question": None, "interests": [], "consent_sales": None,
        "consent_marketing": member.consent, "checked_in_at": None,
    }], "notes": []})

    moving = changed.people[member.email]
    assert moving.profile_at(EARLY).company_key == old_key != moving.company_key
    assert ontology.account_insight(old_key, changed, EARLY)["roles"] == old["roles"]
    assert moving.contacts == member.contacts
    assert all(person.email != member.email for person in changed.accounts_at(EVENT_DAY)[old_key])


def test_role_basis_keeps_original_event_when_registration_omits_role_and_title():
    baseline = build_registry()
    participant = next(person for person in baseline.people.values()
                       if person.attended_events and ontology.buying_role(person.audience))
    old_basis = ontology.person_insight(participant, baseline, EARLY)["role_basis"]
    updated = build_registry(form={"registrations": [{
        "event_id": "E07", "email": participant.email, "name": participant.name, "company": participant.company,
        "title": None, "role": None, "question": None, "interests": [], "consent_sales": None,
        "consent_marketing": participant.consent, "checked_in_at": None,
    }], "notes": []})

    person = updated.people[participant.email]
    assert person.profile_at(EVENT_DAY).event_id == "E07"
    assert ontology.person_insight(person, updated, EVENT_DAY)["role_basis"] == old_basis
