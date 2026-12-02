"""참가자 통합 기록: 행사별 명단, 설문, 후속 연락 기록을 사람 단위로 합칩니다.

사람을 구분하는 키는 이메일입니다. 명단에 동명이인이 10쌍 넘게 있으므로 이름으로는 합치지 않습니다.
후속 연락 기록에는 이메일이 없어서 행사 당시 명단의 이름과 회사 키로 찾습니다.
"""

from dataclasses import dataclass, field
from datetime import date

import pandas as pd

from ieum.connectors import customer_files as ingest
from ieum.connectors.customer_files import company_key
from ieum.settings import DATA_DIR, question_map, rules


@dataclass
class Attendance:
    event_id: str
    attended: bool
    question: str | None
    question_id: str | None
    consent_ops: bool = True
    checked_in_on: date | None = None
    sales_question_reviewed_on: date | None = None

    def attended_by(self, as_of: date) -> bool:
        return self.attended and (self.checked_in_on is None or self.checked_in_on <= as_of)

    def unmatched_sales_by(self, as_of: date) -> bool:
        return bool(self.question and not self.question_id and self.sales_question_reviewed_on
                    and self.sales_question_reviewed_on <= as_of)


@dataclass
class SurveyAnswer:
    event_id: str
    responded_on: date | None
    satisfaction: int
    usefulness: int
    recommend: int
    helpful_part: str | None
    wanted_topic: str | None
    adoption: str | None
    wants_contact: bool


@dataclass
class Contact:
    event_id: str
    contacted_on: date | None
    method: str
    memo: str
    result: str


REQUEST_LABELS = {"quote": "견적 요청", "brochure": "소개서 요청", "meeting": "미팅 요청"}


@dataclass
class StaffNote:
    event_id: str
    created_on: date
    staff: str
    note: str
    follow_up: bool
    request: str | None = None      # 메모에서 찾은 명시적 요청: quote | brochure | meeting
    evidence: str | None = None     # 그 판단의 근거가 된 메모 속 문구
    confirmation_status: str | None = None
    reviewed_on: date | None = None

    def actionable_by(self, as_of: date) -> bool:
        if self.confirmation_status is None:
            return bool((self.follow_up or self.request) and self.created_on <= as_of)
        return self.confirmation_status == "confirmed" and (self.reviewed_on or self.created_on) <= as_of


@dataclass(frozen=True)
class EventProfile:
    event_id: str | None
    event_date: date | None
    name: str
    company: str
    company_key: str
    title: str
    audience: str | None
    declared_role: bool = False
    interests: tuple[str, ...] = ()
    role_event_id: str | None = None


@dataclass
class Person:
    email: str
    name: str
    company: str
    company_key: str
    title: str
    audience: str | None
    consent: bool
    attendances: list[Attendance] = field(default_factory=list)
    surveys: list[SurveyAnswer] = field(default_factory=list)
    contacts: list[Contact] = field(default_factory=list)
    declared_interests: list[str] = field(default_factory=list)  # 표준 신청 양식에서 직접 고른 관심 주제
    consent_sales: bool | None = None                            # 영업 담당 연락 동의 (기존 명단에는 없음)
    staff_notes: list[StaffNote] = field(default_factory=list)
    profiles: list[EventProfile] = field(default_factory=list)

    @property
    def attended_events(self) -> list[str]:
        return [a.event_id for a in self.attendances if a.attended]

    @property
    def question_ids(self) -> list[str]:
        return [a.question_id for a in self.attendances if a.question_id]

    @property
    def interests(self) -> list[str]:
        """관심 주제. 사전 질문의 주제, 신청 양식에서 고른 주제, 설문에서 듣고 싶다고 한 주제 순."""
        topics = {q["id"]: q["topic"] for q in question_map()}
        ordered = [topics[qid] for qid in self.question_ids]
        ordered += self.declared_interests
        ordered += [s.wanted_topic for s in self.surveys if s.wanted_topic]
        return list(dict.fromkeys(ordered))

    @property
    def wants_contact(self) -> bool:
        return any(s.wants_contact for s in self.surveys)

    def attendance_for(self, event_id: str) -> Attendance | None:
        return next((a for a in self.attendances if a.event_id == event_id), None)

    def profile_at(self, as_of: date) -> EventProfile | None:
        """기준일까지 열린 행사의 가장 최근 소속과 직무."""
        if not self.profiles:
            return EventProfile(None, None, self.name, self.company, self.company_key, self.title, self.audience)
        known = (p for p in reversed(self.profiles) if p.event_date is not None and p.event_date <= as_of)
        return max(known, key=lambda p: p.event_date or date.min, default=None)

    def declared_interests_at(self, as_of: date) -> list[str]:
        dated = {topic for p in self.profiles for topic in p.interests}
        known = [topic for p in self.profiles if p.event_date is not None and p.event_date <= as_of
                 for topic in p.interests]
        known += [topic for topic in self.declared_interests if topic not in dated]
        return list(dict.fromkeys(known))

    def interests_at(self, registry: "Registry", as_of: date) -> list[str]:
        topics = {q["id"]: q["topic"] for q in question_map()}
        known = [topics[a.question_id] for a in self.attendances
                 if a.question_id and registry.event(a.event_id)["event_date"] <= as_of]
        known += self.declared_interests_at(as_of)
        known += [s.wanted_topic for s in self.surveys if s.wanted_topic and s.responded_on and s.responded_on <= as_of]
        return list(dict.fromkeys(known))


def audience_for(title: str | None) -> str | None:
    if not title:
        return None
    for rule in rules()["audience_by_title"]:
        if any(word in title for word in rule["match"]):
            return rule["audience"]
    return None


def question_id_for(text: str | None, triage: dict[str, str] | None = None) -> str | None:
    """질문 원문 → 19종 id. 원문이 그대로 같으면 바로, 아니면 질문 분류 에이전트가 확정한 결과(triage)를 씁니다."""
    if not text:
        return None
    text = text.strip()
    exact = next((q["id"] for q in question_map() if q["text"] == text), None)
    return exact or (triage or {}).get(text)


@dataclass
class Registry:
    events: pd.DataFrame
    articles: pd.DataFrame
    people: dict[str, Person]
    unidentified_survey: pd.DataFrame
    unmatched_contacts: pd.DataFrame
    accounts: dict[str, list[Person]] = field(default_factory=dict)  # 회사 키 → 그 회사의 연락처
    _dated_accounts: dict[date, dict[str, list[Person]]] = field(default_factory=dict, init=False, repr=False)

    def __post_init__(self):
        self._events = {r["event_id"]: r for r in self.events.to_dict("records")}
        self._articles = {r["article_no"]: r for r in self.articles.to_dict("records")}
        if not self.accounts:
            for p in self.people.values():
                self.accounts.setdefault(p.company_key, []).append(p)

    def event(self, event_id: str) -> dict:
        return dict(self._events[event_id])

    def article(self, no: int) -> dict:
        return dict(self._articles[int(no)])

    def participants(self, event_id: str) -> list[Person]:
        return [p for p in self.people.values() if p.attendance_for(event_id)]

    def accounts_at(self, as_of: date) -> dict[str, list[Person]]:
        if as_of not in self._dated_accounts:
            grouped: dict[str, list[Person]] = {}
            for person in self.people.values():
                profile = person.profile_at(as_of)
                if profile is not None:
                    grouped.setdefault(profile.company_key, []).append(person)
            self._dated_accounts[as_of] = grouped
        return self._dated_accounts[as_of]


def upcoming_events() -> pd.DataFrame:
    """예정 행사 (config/upcoming_events.yaml). 표준 신청 양식과 QR 체크인으로 운영합니다."""
    import yaml
    from ieum.settings import CONFIG_DIR
    path = CONFIG_DIR / "upcoming_events.yaml"
    items = yaml.safe_load(path.read_text(encoding="utf-8"))["events"] if path.exists() else []
    return pd.DataFrame([{
        "event_id": e["event_id"], "event_name": e["event_name"], "event_date": pd.Timestamp(e["event_date"]).date(),
        "event_type": e["event_type"], "applied": 0, "attended": 0, "thanks_sent_on": None, "survey_count": 0,
        "note": None, "demo": bool(e.get("demo")), "form": True} for e in items])


def build_registry(data_dir=DATA_DIR, form: dict | None = None) -> Registry:
    """form: 표준 신청 양식 데이터 {"registrations": [...], "notes": [...]} (store에서 읽어 넘김)."""
    rosters = ingest.load_rosters(data_dir)
    events = ingest.load_events(data_dir).assign(demo=False, form=False)
    upcoming = upcoming_events()
    form = form or {"registrations": [], "notes": []}
    unmatched_sales = form.get("unmatched_sales", {})
    if len(upcoming):
        for col, fn in (("applied", lambda e: True), ("attended", lambda r: r["checked_in_at"])):
            upcoming[col] = [sum(1 for r in form["registrations"] if r["event_id"] == eid and fn(r))
                             for eid in upcoming["event_id"]]
        events = pd.concat([events, upcoming], ignore_index=True)
    rosters = rosters.merge(events[["event_id", "event_date"]], on="event_id")
    people: dict[str, Person] = {}
    # 가장 최근 명단의 소속과 직함을 대표값으로 씁니다.
    for row in rosters.sort_values("event_date").itertuples():
        person = people.get(row.email)
        if person is None:
            person = people[row.email] = Person(
                email=row.email, name=row.name, company=row.company, company_key=row.company_key,
                title=row.title, audience=None, consent=row.consent)
        person.company, person.title = row.company, row.title
        person.consent = row.consent  # 자료설명서: 같은 사람의 동의 값은 모든 명단에서 같음
        person.attendances.append(Attendance(
            row.event_id, row.attended, row.question, question_id_for(row.question),
            sales_question_reviewed_on=unmatched_sales.get((row.question or "").strip())))
        person.profiles.append(EventProfile(row.event_id, row.event_date, row.name, row.company, row.company_key,
                                            row.title, audience_for(row.title)))
    for person in people.values():
        person.audience = audience_for(person.title)

    # 표준 신청 양식: 직접 고른 값(직무, 관심 주제, 동의)이 명단에서 추정한 값보다 우선합니다.
    event_dates = dict(zip(events["event_id"], events["event_date"]))
    marketing_at: dict[str, str] = {}
    sales_at: dict[str, str] = {}
    for r in sorted(form["registrations"], key=lambda r: event_dates.get(r["event_id"])):
        person = people.get(r["email"])
        if person is None:
            person = people[r["email"]] = Person(
                email=r["email"], name=r["name"], company=r["company"], company_key=company_key(r["company"]),
                title=r["title"] or "", audience=None, consent=r["consent_marketing"])
        person.name, person.company, person.company_key = r["name"], r["company"], company_key(r["company"])
        if r["title"]:
            person.title = r["title"]
        # 신청 시스템이 직무를 보내 주면 그 값을, 없으면 직함에서 추정합니다.
        person.audience = r["role"] or audience_for(person.title) or person.audience
        consent_date = r.get("updated_at") or r.get("created_at") or event_dates[r["event_id"]].isoformat()
        if consent_date >= marketing_at.get(person.email, ""):
            person.consent = r["consent_marketing"]
            marketing_at[person.email] = consent_date
        if r["consent_sales"] is not None and consent_date >= sales_at.get(person.email, ""):
            person.consent_sales = r["consent_sales"]
            sales_at[person.email] = consent_date
        person.declared_interests = list(dict.fromkeys(person.declared_interests + r["interests"]))
        event_date = event_dates[r["event_id"]]
        previous_profile = person.profile_at(event_date)
        title = r["title"] or (previous_profile.title if previous_profile else "")
        submitted_audience = r["role"] or audience_for(r["title"])
        audience = submitted_audience or (previous_profile.audience if previous_profile else None)
        declared_role = bool(r["role"])
        role_event_id = r["event_id"]
        if not submitted_audience and previous_profile and previous_profile.audience:
            declared_role = previous_profile.declared_role
            role_event_id = previous_profile.role_event_id or previous_profile.event_id
        person.profiles.append(EventProfile(r["event_id"], event_date, r["name"], person.company, person.company_key,
                                            title, audience, declared_role, tuple(r["interests"]), role_event_id))
        person.attendances = [a for a in person.attendances if a.event_id != r["event_id"]]
        checked_in = r["checked_in_at"]
        person.attendances.append(Attendance(
            r["event_id"], bool(checked_in), r["question"], question_id_for(r["question"], form.get("triage")),
            r.get("consent_ops", True), date.fromisoformat(checked_in[:10]) if checked_in else None,
            sales_question_reviewed_on=unmatched_sales.get((r["question"] or "").strip()),
        ))
    for n in form["notes"]:
        if n["email"] in people:
            reviewed_at = n.get("reviewed_at")
            people[n["email"]].staff_notes.append(StaffNote(
                n["event_id"], date.fromisoformat(n["created_at"][:10]), n["staff"], n["note"], n["follow_up"],
                n.get("request"), n.get("evidence"), n.get("confirmation_status"),
                date.fromisoformat(reviewed_at[:10]) if reviewed_at else None))

    survey = ingest.load_survey(data_dir)
    identified = survey["email"].isin(people.keys())
    for row in survey[identified].itertuples():
        people[row.email].surveys.append(SurveyAnswer(
            row.event_id, row.responded_on, row.satisfaction, row.usefulness, row.recommend,
            row.helpful_part, row.wanted_topic, row.adoption, row.wants_contact))

    survey_counts: dict[str, int] = {}
    for response in form.get("surveys", []):
        person = people.get(response["email"])
        event_id = response["event_id"]
        if not person or event_id not in event_dates or not person.attendance_for(event_id):
            continue
        if not any(answer.event_id == event_id for answer in person.surveys):
            survey_counts[event_id] = survey_counts.get(event_id, 0) + 1
        person.surveys = [answer for answer in person.surveys if answer.event_id != event_id]
        person.surveys.append(SurveyAnswer(
            event_id, date.fromisoformat(response["responded_on"]), response["satisfaction"],
            response["usefulness"], response["recommend"], response.get("helpful_part"),
            response.get("wanted_topic"), response.get("adoption"), response["wants_contact"],
        ))
    if survey_counts:
        events["survey_count"] += events["event_id"].map(survey_counts).fillna(0).astype(int)

    contacts = ingest.load_contacts(data_dir)
    by_event_identity = {(p.event_id, p.name, p.company_key): person
                         for person in people.values() for p in person.profiles}
    by_name_company = {(p.name, p.company_key): p for p in people.values()}
    matched = []
    for row in contacts.itertuples():
        identity = row.name, row.company_key
        person = by_event_identity.get((row.event_id, *identity)) or by_name_company.get(identity)
        matched.append(person is not None)
        if person:
            person.contacts.append(Contact(row.event_id, row.contacted_on, row.method, row.memo, row.result))

    return Registry(
        events=events,
        articles=ingest.load_articles(data_dir),
        people=people,
        unidentified_survey=survey[~identified].reset_index(drop=True),
        unmatched_contacts=contacts[[not m for m in matched]].reset_index(drop=True),
    )


def to_frame(registry: Registry) -> pd.DataFrame:
    """통합 기록을 한 사람 한 줄의 표로 펼칩니다 (산출물 2: 통합 참가자 기록)."""
    rows = []
    for p in sorted(registry.people.values(), key=lambda p: (p.company_key, p.name)):
        rows.append({
            "이메일": p.email, "이름": p.name, "회사": p.company, "직함": p.title,
            "대상 독자": p.audience or "", "수신 동의": "동의" if p.consent else "미동의",
            "신청 행사": ", ".join(a.event_id for a in p.attendances),
            "참석 행사": ", ".join(p.attended_events),
            "참석 횟수": len(p.attended_events),
            "사전 질문": " / ".join(dict.fromkeys(a.question for a in p.attendances if a.question)),
            "관심 주제": ", ".join(p.interests),
            "설문 응답": len(p.surveys),
            "도입 검토": ", ".join(s.adoption for s in p.surveys if s.adoption),
            "연락 희망": "예" if p.wants_contact else "",
            "후속 연락": " / ".join(f"{c.contacted_on} {c.method}: {c.result}" for c in p.contacts),
        })
    return pd.DataFrame(rows)
