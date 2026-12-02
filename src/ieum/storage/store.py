"""승인 상태, 답변 검수, 영업 전달 기록을 보관합니다.

저장소는 두 가지입니다 (ADR D34).
- 기본: SQLite 파일 (var/state). 로컬 개발, 테스트, Docker.
- IEUM_DATABASE_URL이 있으면 Postgres (Supabase). 서버리스(Vercel)처럼 파일이 남지 않는 곳.
SQL은 두 쪽에서 모두 도는 표준 문법만 씁니다 (UPSERT는 ON CONFLICT, 새 id는 RETURNING).

초안 상태: pending(승인 대기) → approved(승인) → sent(발송 기록), 또는 skipped(보내지 않음).
"""

import json
import os
import re
import sqlite3
from contextlib import contextmanager
from datetime import date, datetime
from pathlib import Path
from zoneinfo import ZoneInfo

from ieum.settings import STATE_DIR

SCHEMA = """
CREATE TABLE IF NOT EXISTS drafts (
    draft_id TEXT PRIMARY KEY,
    event_id TEXT NOT NULL,
    email TEXT NOT NULL,
    name TEXT NOT NULL,
    kind TEXT NOT NULL,
    subject TEXT NOT NULL,
    body TEXT NOT NULL,
    article_no INTEGER,
    question_id TEXT,
    tags TEXT NOT NULL,
    issues TEXT NOT NULL,
    scheduled_on TEXT NOT NULL,
    created_at TEXT,
    status TEXT NOT NULL DEFAULT 'pending',
    edited INTEGER NOT NULL DEFAULT 0,
    revision INTEGER NOT NULL DEFAULT 0,
    approved_at TEXT,
    sent_at TEXT,
    recorded_on TEXT
);
CREATE TABLE IF NOT EXISTS answer_reviews (
    question_id TEXT PRIMARY KEY,
    reviewed_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS registrations (
    token TEXT PRIMARY KEY,
    code TEXT NOT NULL,
    event_id TEXT NOT NULL,
    email TEXT NOT NULL,
    name TEXT NOT NULL,
    company TEXT NOT NULL,
    title TEXT,
    role TEXT,
    interests TEXT NOT NULL,
    question TEXT,
    consent_ops INTEGER NOT NULL,
    consent_marketing INTEGER NOT NULL,
    consent_sales INTEGER,
    created_at TEXT NOT NULL,
    updated_at TEXT,
    checked_in_at TEXT,
    UNIQUE (event_id, email)
);
CREATE TABLE IF NOT EXISTS integration_log (
    id {PK},
    event_id TEXT NOT NULL,
    source TEXT NOT NULL,
    received INTEGER NOT NULL,
    created INTEGER NOT NULL,
    updated INTEGER NOT NULL,
    received_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS staff_notes (
    id {PK},
    event_id TEXT NOT NULL,
    email TEXT NOT NULL,
    staff TEXT NOT NULL,
    note TEXT NOT NULL,
    follow_up INTEGER NOT NULL,
    created_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS agent_runs (
    id {PK},
    agent TEXT NOT NULL,
    mode TEXT NOT NULL,              -- llm | rule
    status TEXT NOT NULL,            -- ok | rejected | fallback | error
    subject TEXT,
    output TEXT,
    trace TEXT,
    note TEXT,
    started_at TEXT NOT NULL,
    ms INTEGER
);
CREATE TABLE IF NOT EXISTS question_triage (
    text TEXT PRIMARY KEY,           -- 질문 원문 (공백 정리)
    question_id TEXT,                -- question_map의 id, 맞는 게 없으면 NULL
    needs_sales INTEGER NOT NULL,
    confidence REAL NOT NULL,
    reason TEXT,
    mode TEXT NOT NULL,
    reviewed INTEGER NOT NULL DEFAULT 0,
    run_id INTEGER,
    created_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS audit_log (
    id {PK},
    at TEXT NOT NULL,
    actor TEXT NOT NULL,
    action TEXT NOT NULL,
    target TEXT,
    detail TEXT
);
CREATE TABLE IF NOT EXISTS idempotency (
    key TEXT PRIMARY KEY,
    response TEXT NOT NULL,
    created_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS event_operations (
    event_id TEXT PRIMARY KEY,
    closed_at TEXT,
    followups_at TEXT,
    followups_checked_at TEXT,
    start_time TEXT,
    end_time TEXT
);
CREATE TABLE IF NOT EXISTS survey_responses (
    event_id TEXT NOT NULL,
    email TEXT NOT NULL,
    response_id TEXT NOT NULL,
    responded_on TEXT NOT NULL,
    answers TEXT NOT NULL,
    PRIMARY KEY (event_id, email),
    UNIQUE (event_id, response_id)
);
CREATE TABLE IF NOT EXISTS handoffs (
    email TEXT NOT NULL,
    event_id TEXT NOT NULL,
    reasons TEXT NOT NULL,
    priority INTEGER NOT NULL,
    card TEXT NOT NULL,
    created_on TEXT NOT NULL,
    due_on TEXT NOT NULL,
    status TEXT NOT NULL DEFAULT 'open',
    contacted_on TEXT,
    note TEXT,
    outcome TEXT,
    assignee TEXT,
    PRIMARY KEY (email, event_id)
);
CREATE TABLE IF NOT EXISTS lead_follow_ups (
    id {PK},
    source TEXT NOT NULL,
    source_id TEXT NOT NULL,
    request_text TEXT NOT NULL,
    email TEXT NOT NULL,
    event_id TEXT NOT NULL,
    reasons TEXT NOT NULL,
    priority INTEGER NOT NULL,
    card TEXT NOT NULL,
    created_on TEXT NOT NULL,
    due_on TEXT NOT NULL,
    status TEXT NOT NULL DEFAULT 'open',
    contacted_on TEXT,
    note TEXT,
    outcome TEXT,
    assignee TEXT,
    UNIQUE (source, source_id)
);
CREATE TABLE IF NOT EXISTS handoff_requests (
    id {PK},
    email TEXT NOT NULL,
    handoff_event_id TEXT NOT NULL,
    request_event_id TEXT NOT NULL,
    requested_on TEXT NOT NULL,
    source TEXT NOT NULL,
    source_id TEXT NOT NULL,
    UNIQUE (source, source_id)
);
CREATE TABLE IF NOT EXISTS data_migrations (
    name TEXT PRIMARY KEY
);
"""


def default_path() -> Path:
    return STATE_DIR / "ieum.db"


def database_url() -> str | None:
    return os.environ.get("IEUM_DATABASE_URL") or None


@contextmanager
def connect(path: Path | None = None):
    url = None if path else database_url()
    if url:
        conn = _PgConnection(url)
        try:
            yield conn
        finally:
            conn.close()
        return
    path = path or default_path()
    path.parent.mkdir(parents=True, exist_ok=True)
    # 자동 커밋: 화면에서 st.rerun()이 블록을 예외로 빠져나가도 쓴 내용이 남도록 합니다.
    conn = sqlite3.connect(path, isolation_level=None)
    conn.row_factory = sqlite3.Row
    conn.executescript(SCHEMA.replace("{PK}", "INTEGER PRIMARY KEY AUTOINCREMENT"))
    _migrate(conn, lambda table: {r[1] for r in conn.execute(f"PRAGMA table_info({table})")})
    try:
        yield conn
    finally:
        conn.close()


TABLES = ("drafts", "answer_reviews", "registrations", "integration_log", "staff_notes", "agent_runs",
          "question_triage", "audit_log", "idempotency", "handoffs", "lead_follow_ups",
          "event_operations", "survey_responses", "handoff_requests", "data_migrations")


def reset() -> None:
    """데모 상태를 처음부터. SQLite는 파일을 지우고, Postgres는 테이블을 지웁니다."""
    url = database_url()
    if not url:
        default_path().unlink(missing_ok=True)
        return
    conn = _PgConnection(url)
    try:
        for t in TABLES:
            conn.execute(f"DROP TABLE IF EXISTS {t}")
    finally:
        conn.close()
    _PgConnection._ready.discard(url)


class _PgConnection:
    """psycopg 연결을 sqlite3와 같은 모양(execute, ? 자리표시자, 이름으로 읽는 행)으로 씁니다.

    Supabase는 서버리스에서 연결 풀러(Supavisor, 6543 포트, transaction 모드)를 쓰므로 준비된 문장을 끕니다.
    스키마는 프로세스마다 한 번만 확인합니다.
    """

    _ready: set[str] = set()

    def __init__(self, url: str):
        import psycopg
        from psycopg.rows import dict_row
        self._conn = psycopg.connect(url, autocommit=True, row_factory=dict_row, prepare_threshold=None)
        if url not in _PgConnection._ready:
            for stmt in SCHEMA.replace("{PK}", "BIGSERIAL PRIMARY KEY").split(";"):
                if stmt.strip():
                    self._conn.execute(stmt)
            # Supabase는 public 스키마를 REST API로 엽니다. RLS를 켜 두면 정책이 없는 한 anon 키로 읽을 수 없고,
            # 이 앱은 테이블 소유자로 접속하므로 영향이 없습니다.
            for t in TABLES:
                self._conn.execute(f"ALTER TABLE {t} ENABLE ROW LEVEL SECURITY")
            _migrate(self, lambda table: {r["column_name"] for r in self.execute(
                "SELECT column_name FROM information_schema.columns WHERE table_schema = current_schema() AND table_name = ?",
                (table,))})
            _PgConnection._ready.add(url)

    def execute(self, sql: str, params=()):
        return self._conn.execute(_to_pg(sql), tuple(params))

    def close(self):
        self._conn.close()


def _to_pg(sql: str) -> str:
    """sqlite 자리표시자(?)를 psycopg 자리표시자(%s)로. 문자열 안의 %는 %%로 둡니다."""
    return re.sub(r"\?", "%s", sql.replace("%", "%%"))


TRIAGE_AUTO_CONFIDENCE = 0.8   # 이 이상이면 검수 전에도 개인화에 씁니다. 낮으면 검수 후에만.
_NOTE_COLUMNS = {"request": "TEXT", "evidence": "TEXT", "ai_mode": "TEXT", "ai_run": "INTEGER",
                 "confirmation_status": "TEXT", "follow_up_promised": "INTEGER NOT NULL DEFAULT 0",
                 "reviewed_at": "TEXT", "lead_result": "TEXT"}


def _migrate(conn, columns_for) -> None:
    """이미 만든 DB에도 새 열을 더합니다 (CREATE TABLE IF NOT EXISTS는 열을 추가하지 않음)."""
    draft_columns = {"revision": "INTEGER NOT NULL DEFAULT 0", "recorded_on": "TEXT", "created_at": "TEXT"}
    lead_columns = {"outcome": "TEXT", "assignee": "TEXT"}
    for table, columns in (("staff_notes", _NOTE_COLUMNS), ("drafts", draft_columns), ("handoffs", lead_columns),
                           ("lead_follow_ups", {"assignee": "TEXT"}),
                           ("question_triage", {"reviewed_at": "TEXT"}),
                           ("registrations", {"updated_at": "TEXT"}),
                           ("event_operations", {"followups_checked_at": "TEXT", "start_time": "TEXT", "end_time": "TEXT"})):
        have = columns_for(table)
        for col, kind in columns.items():
            if col not in have:
                if isinstance(conn, _PgConnection):
                    conn.execute(f"ALTER TABLE {table} ADD COLUMN IF NOT EXISTS {col} {kind}")
                else:
                    try:
                        conn.execute(f"ALTER TABLE {table} ADD COLUMN {col} {kind}")
                    except sqlite3.OperationalError:
                        if col not in columns_for(table):
                            raise
    _restore_legacy_handoff_requests(conn)


@contextmanager
def atomic(conn):
    if isinstance(conn, _PgConnection):
        with conn._conn.transaction():
            yield
        return
    if conn.in_transaction:
        conn.execute("SAVEPOINT ieum_atomic")
        try:
            yield
        except BaseException:
            conn.execute("ROLLBACK TO SAVEPOINT ieum_atomic")
            raise
        finally:
            conn.execute("RELEASE SAVEPOINT ieum_atomic")
        return
    conn.execute("BEGIN IMMEDIATE")
    try:
        yield
    except BaseException:
        conn.rollback()
        raise
    else:
        conn.commit()


def lock_event(conn, event_id: str) -> dict:
    row = conn.execute(
        "INSERT INTO event_operations (event_id) VALUES (?) ON CONFLICT (event_id) DO UPDATE "
        "SET event_id=excluded.event_id RETURNING *", (event_id,)).fetchone()
    return dict(row)


def lock_consent(conn) -> None:
    """연동 수신과 메일 처리에서 여러 행사에 걸친 수신 동의 변경을 직렬화합니다."""
    if isinstance(conn, _PgConnection):
        conn.execute("SELECT pg_advisory_xact_lock(hashtext('ieum:consent'))")


def event_operations(conn) -> dict[str, dict]:
    return {row["event_id"]: dict(row) for row in conn.execute("SELECT * FROM event_operations")}


def update_event_schedule(conn, event_id: str, start_time: str | None, end_time: str | None) -> None:
    conn.execute("UPDATE event_operations SET start_time=?, end_time=? WHERE event_id=?",
                 (start_time, end_time, event_id))


def record_event_close(conn, event_id: str, at: str) -> None:
    conn.execute("INSERT INTO event_operations (event_id, closed_at) VALUES (?, ?) "
                 "ON CONFLICT (event_id) DO UPDATE SET closed_at=COALESCE(event_operations.closed_at, excluded.closed_at)",
                 (event_id, at))


def record_followups(conn, event_id: str, at: str, due_on: date) -> None:
    """예정일부터의 첫·최근 대상 확인을 기록합니다. 예전 조기 확인은 완료 근거에서 제외합니다."""
    conn.execute(
        "INSERT INTO event_operations (event_id, followups_at, followups_checked_at) VALUES (?,?,?) "
        "ON CONFLICT (event_id) DO UPDATE SET followups_at=CASE "
        "WHEN event_operations.followups_at IS NULL OR substr(event_operations.followups_at, 1, 10) < ? "
        "OR event_operations.followups_at > excluded.followups_at THEN excluded.followups_at "
        "ELSE event_operations.followups_at END, followups_checked_at=CASE "
        "WHEN event_operations.followups_checked_at > excluded.followups_checked_at "
        "THEN event_operations.followups_checked_at ELSE excluded.followups_checked_at END",
        (event_id, at, at, due_on.isoformat()),
    )


def save_survey(conn, event_id: str, email: str, response_id: str, responded_on: date, answers: dict) -> bool:
    row = conn.execute(
        "INSERT INTO survey_responses (event_id, email, response_id, responded_on, answers) VALUES (?,?,?,?,?) "
        "ON CONFLICT DO NOTHING RETURNING event_id",
        (event_id, email, response_id, responded_on.isoformat(), json.dumps(answers, ensure_ascii=False))).fetchone()
    return row is not None


def survey_responses(conn) -> list[dict]:
    return [dict(row) | json.loads(row["answers"]) for row in conn.execute("SELECT * FROM survey_responses")]


def _now() -> str:
    return datetime.now().isoformat(timespec="seconds")


def save_drafts(conn, drafts, scheduled_on: date, *, replace_pending: bool = True) -> int:
    """새 초안을 저장하고 필요한 경우 사람이 편집하지 않은 승인 대기 초안만 갱신합니다."""
    on_conflict = (
        "DO UPDATE SET event_id=excluded.event_id, email=excluded.email, name=excluded.name, "
        "kind=excluded.kind, subject=excluded.subject, body=excluded.body, article_no=excluded.article_no, "
        "question_id=excluded.question_id, tags=excluded.tags, issues=excluded.issues, "
        "scheduled_on=excluded.scheduled_on, revision=drafts.revision + 1 "
        "WHERE drafts.status='pending' AND drafts.edited=0"
        if replace_pending else "DO NOTHING"
    )
    saved = 0
    created_at = datetime.now(ZoneInfo("Asia/Seoul")).isoformat(timespec="seconds")
    for d in drafts:
        result = conn.execute(
            "INSERT INTO drafts (draft_id, event_id, email, name, kind, subject, body, "
            "article_no, question_id, tags, issues, scheduled_on, created_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?) "
            "ON CONFLICT (draft_id) " + on_conflict,
            (d.draft_id, d.event_id, d.email, d.name, d.kind, d.subject, d.body, d.article_no,
             d.question_id, json.dumps(d.tags, ensure_ascii=False),
             json.dumps([i.message for i in d.issues], ensure_ascii=False), scheduled_on.isoformat(), created_at))
        saved += result.rowcount
    return saved


def _draft_row(row) -> dict:
    return dict(row) | {"tags": json.loads(row["tags"]), "issues": json.loads(row["issues"])}


def draft(conn, draft_id: str) -> dict | None:
    row = conn.execute("SELECT * FROM drafts WHERE draft_id = ?", (draft_id,)).fetchone()
    return _draft_row(row) if row else None


def drafts(conn, event_id: str | None = None, status: str | None = None) -> list[dict]:
    sql, args = "SELECT * FROM drafts WHERE 1=1", []
    if event_id:
        sql, args = sql + " AND event_id = ?", args + [event_id]
    if status:
        sql, args = sql + " AND status = ?", args + [status]
    rows = conn.execute(sql + " ORDER BY event_id, kind, name", args).fetchall()
    return [_draft_row(r) for r in rows]


def update_draft(conn, draft_id: str, subject: str, body: str, issues: list[str], *, revision: int | None = None) -> bool:
    sql = ("UPDATE drafts SET subject = ?, body = ?, issues = ?, edited = 1, revision = revision + 1 "
           "WHERE draft_id = ? AND status = 'pending'")
    params = (subject, body, json.dumps(issues, ensure_ascii=False), draft_id)
    if revision is not None:
        sql += " AND revision = ?"
        params += (revision,)
    return conn.execute(sql, params).rowcount == 1


def transition_draft(conn, draft_id: str, status: str, *, revision: int | None = None, sent_on: date | None = None) -> bool:
    source = {"approved": "pending", "skipped": "pending", "pending": "approved", "sent": "approved"}[status]
    sql = "UPDATE drafts SET status = ?, revision = revision + 1"
    params = (status,)
    if status == "approved":
        sql += ", approved_at = ?, sent_at = NULL, recorded_on = NULL"
        params += (_now(),)
    elif status == "sent":
        sql += ", sent_at = ?, recorded_on = ?"
        stamp = _now()
        params += (stamp, sent_on.isoformat() if sent_on else stamp[:10])
    else:
        sql += ", approved_at = NULL, sent_at = NULL, recorded_on = NULL"
    sql += " WHERE draft_id = ? AND status = ?"
    params += (draft_id, source)
    if revision is not None:
        sql += " AND revision = ?"
        params += (revision,)
    return conn.execute(sql, params).rowcount == 1


def set_status(conn, draft_ids: list[str], status: str) -> int:
    return sum(transition_draft(conn, draft_id, status) for draft_id in draft_ids)


def reviewed_answers(conn) -> set[str]:
    return {r["question_id"] for r in conn.execute("SELECT question_id FROM answer_reviews")}


def set_answer_reviewed(conn, question_id: str, reviewed: bool) -> None:
    if reviewed:
        conn.execute("INSERT INTO answer_reviews (question_id, reviewed_at) VALUES (?, ?) "
                     "ON CONFLICT (question_id) DO UPDATE SET reviewed_at=excluded.reviewed_at", (question_id, _now()))
    else:
        conn.execute("DELETE FROM answer_reviews WHERE question_id = ?", (question_id,))


def save_handoff(conn, handoff) -> bool:
    """미연락 리드를 갱신하고, 첫 전달일과 기한 및 완료 기록을 보존합니다."""
    reasons = json.dumps(handoff.reasons, ensure_ascii=False)
    card = json.dumps(handoff.card, ensure_ascii=False, default=str)
    with atomic(conn):
        if isinstance(conn, _PgConnection):
            conn.execute("SELECT pg_advisory_xact_lock(hashtext('ieum.lead'), hashtext(?))", (handoff.email,))
        row = primary_handoff(conn, handoff.email)
        if row:
            conn.execute("UPDATE handoffs SET reasons = ?, priority = ?, card = ? "
                         "WHERE email = ? AND event_id = ? AND status = 'open' AND priority >= ? AND created_on <= ?",
                         (reasons, handoff.priority, card, handoff.email, row["event_id"],
                          handoff.priority, handoff.created_on.isoformat()))
            return False
        conn.execute("INSERT INTO handoffs (email, event_id, reasons, priority, card, created_on, due_on) "
                     "VALUES (?,?,?,?,?,?,?)",
                     (handoff.email, handoff.event_id, reasons, handoff.priority, card,
                      handoff.created_on.isoformat(), handoff.due_on.isoformat()))
        return True


def primary_handoff(conn, email: str) -> dict | None:
    row = conn.execute("SELECT event_id, status, created_on, contacted_on FROM handoffs WHERE email = ? "
                       "ORDER BY CASE WHEN status = 'open' THEN 0 ELSE 1 END, created_on, event_id LIMIT 1",
                       (email,)).fetchone()
    return dict(row) if row else None


def handoff_request_recorded(conn, source: str, source_id: str | int) -> bool:
    return conn.execute("SELECT 1 FROM handoff_requests WHERE source = ? AND source_id = ?",
                        (source, str(source_id))).fetchone() is not None


def record_handoff_request(conn, email: str, handoff_event_id: str, request_event_id: str,
                           requested_on: date, source: str, source_id: str | int) -> None:
    conn.execute("INSERT INTO handoff_requests "
                 "(email, handoff_event_id, request_event_id, requested_on, source, source_id) VALUES (?,?,?,?,?,?) "
                 "ON CONFLICT (source, source_id) DO NOTHING",
                 (email, handoff_event_id, request_event_id, requested_on.isoformat(), source, str(source_id)))


def handoff_requests(conn, as_of: date | None = None) -> list[dict]:
    sql = "SELECT email, handoff_event_id, request_event_id, requested_on, source, source_id FROM handoff_requests"
    params = (as_of.isoformat(),) if as_of else ()
    if as_of:
        sql += " WHERE requested_on <= ?"
    return [dict(row) for row in conn.execute(sql + " ORDER BY requested_on, id", params)]


def _restore_legacy_handoff_requests(conn) -> None:
    """과거 메모·설문에서 당시 진행 중이던 최초 전달과의 연결을 복원합니다."""
    migration = "legacy_handoff_requests"
    if conn.execute("SELECT 1 FROM data_migrations WHERE name = ?", (migration,)).fetchone():
        return
    with atomic(conn):
        claimed = conn.execute("INSERT INTO data_migrations (name) VALUES (?) "
                               "ON CONFLICT DO NOTHING RETURNING name", (migration,)).fetchone()
        if not claimed:
            return
        transfers: dict[str, list[dict]] = {}
        for handoff in conn.execute("SELECT email, event_id, created_on, contacted_on FROM handoffs "
                                    "ORDER BY created_on, event_id"):
            transfers.setdefault(handoff["email"], []).append(dict(handoff))
        separate = {(r["source"], r["source_id"])
                    for r in conn.execute("SELECT source, source_id FROM lead_follow_ups")}
        sources = [
            (r["email"], r["event_id"], r["actionable_at"][:10], "note", str(r["id"]))
            for r in conn.execute("SELECT email, event_id, COALESCE(reviewed_at, created_at) AS actionable_at, id "
                                  "FROM staff_notes WHERE confirmation_status = 'confirmed' OR "
                                  "(confirmation_status IS NULL AND (follow_up = 1 OR request IS NOT NULL))")
        ]
        sources.extend((r["email"], r["event_id"], r["responded_on"], "survey", f"{r['event_id']}:{r['response_id']}")
                       for r in survey_responses(conn) if r.get("wants_contact"))
        for email, event, day, source, source_id in sources:
            if (source, source_id) in separate:
                continue
            primary = next((h for h in transfers.get(email, [])
                            if h["created_on"] <= day and (not h["contacted_on"] or h["contacted_on"] >= day)), None)
            if primary is not None:
                record_handoff_request(conn, email, primary["event_id"], event, date.fromisoformat(day), source, source_id)


def save_lead_follow_up(conn, handoff, source: str, source_id: str | int, request_text: str) -> bool:
    """연락 완료 후 생긴 명시적 요청을 원래 리드와 별도 작업으로 기록합니다."""
    cur = conn.execute("INSERT INTO lead_follow_ups "
                       "(source, source_id, request_text, email, event_id, reasons, priority, card, created_on, due_on) "
                       "VALUES (?,?,?,?,?,?,?,?,?,?) ON CONFLICT (source, source_id) DO NOTHING",
                       (source, str(source_id), request_text, handoff.email, handoff.event_id,
                        json.dumps(handoff.reasons, ensure_ascii=False), handoff.priority,
                        json.dumps(handoff.card, ensure_ascii=False, default=str),
                        handoff.created_on.isoformat(), handoff.due_on.isoformat()))
    return cur.rowcount == 1


def handoffs(conn, status: str | None = None) -> list[dict]:
    sql = "SELECT * FROM handoffs" + (" WHERE status = ?" if status else "")
    rows = conn.execute(sql + " ORDER BY priority, due_on", (status,) if status else ()).fetchall()
    return [dict(r) | {"reasons": json.loads(r["reasons"]), "card": json.loads(r["card"])} for r in rows]


def lead_follow_ups(conn) -> list[dict]:
    rows = conn.execute("SELECT id AS follow_up_id, email, event_id, reasons, priority, card, source, source_id, "
                        "created_on, due_on, status, contacted_on, note, outcome, assignee, request_text AS follow_up_note "
                        "FROM lead_follow_ups ORDER BY id")
    return [dict(r) | {"reasons": json.loads(r["reasons"]), "card": json.loads(r["card"])} for r in rows]


def assign_lead(conn, event_id: str, email: str, day: date, assignee: str | None,
                follow_up_id: int | None = None) -> tuple[str, str | None]:
    """열린 작업 하나에 담당자를 지정하고 이전 담당자를 돌려줍니다."""
    table = "handoffs"
    identity = "event_id = ? AND email = ?"
    params: tuple = (event_id, email)
    if follow_up_id is not None:
        table = "lead_follow_ups"
        identity += " AND id = ?"
        params += (follow_up_id,)
    with atomic(conn):
        row = conn.execute(f"SELECT assignee, status, created_on FROM {table} WHERE {identity}", params).fetchone()
        if row is None:
            return "missing", None
        previous = row["assignee"]
        if row["status"] != "open" or row["created_on"] > day.isoformat():
            return "unavailable", previous
        if previous == assignee:
            return "unchanged", previous
        conn.execute(f"UPDATE {table} SET assignee = ? WHERE {identity}", (assignee, *params))
        return "changed", previous


def close_handoff(conn, email: str, event_id: str, contacted_on: date, note: str, outcome: str | None = None) -> bool | None:
    cur = conn.execute("UPDATE handoffs SET status = 'contacted', contacted_on = ?, note = ?, outcome = ? "
                       "WHERE email = ? AND event_id = ? AND status = 'open'",
                       (contacted_on.isoformat(), note, outcome, email, event_id))
    if cur.rowcount == 1:
        return True
    row = conn.execute("SELECT 1 FROM handoffs WHERE email = ? AND event_id = ?", (email, event_id)).fetchone()
    return False if row else None


def close_lead_follow_up(conn, follow_up_id: int, contacted_on: date, note: str, outcome: str | None = None) -> bool | None:
    cur = conn.execute("UPDATE lead_follow_ups SET status = 'contacted', contacted_on = ?, note = ?, outcome = ? "
                       "WHERE id = ? AND status = 'open'", (contacted_on.isoformat(), note, outcome, follow_up_id))
    if cur.rowcount == 1:
        return True
    row = conn.execute("SELECT 1 FROM lead_follow_ups WHERE id = ?", (follow_up_id,)).fetchone()
    return False if row else None


# ── 신청 · 체크인 · 직원 메모 ────────────────────────────────────────────

def _code(token: str) -> str:
    """입구에서 QR이 안 읽힐 때 직원이 직접 입력하는 6자리 코드."""
    alphabet = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"  # 헷갈리는 0/O, 1/I 제외
    n = int(token, 16)
    return "".join(alphabet[(n >> (5 * i)) & 31] for i in range(6))


def save_registration(conn, event_id: str, form: dict) -> dict:
    """같은 행사에 같은 이메일로 다시 신청하면 내용을 갱신하고 QR은 그대로 둡니다."""
    import secrets
    email = form["email"].strip().lower()
    row = conn.execute("SELECT token FROM registrations WHERE event_id = ? AND email = ?", (event_id, email)).fetchone()
    token = row["token"] if row else secrets.token_hex(12)
    received_at = datetime.now().isoformat(timespec="microseconds")
    values = (event_id, email, form["name"].strip(), form["company"].strip(), (form.get("title") or "").strip() or None,
              form.get("role"), json.dumps(form.get("interests") or [], ensure_ascii=False),
              (form.get("question") or "").strip() or None, int(form.get("consent_ops", True)),
              int(form.get("consent_marketing", False)),
              None if form.get("consent_sales") is None else int(form["consent_sales"]))
    if row:
        conn.execute("UPDATE registrations SET event_id=?, email=?, name=?, company=?, title=?, role=?, interests=?, "
                     "question=?, consent_ops=?, consent_marketing=?, consent_sales=?, updated_at=? WHERE token=?",
                     values + (received_at, token))
    else:
        conn.execute("INSERT INTO registrations (event_id, email, name, company, title, role, interests, question, "
                     "consent_ops, consent_marketing, consent_sales, token, code, created_at, updated_at) "
                     "VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)", values + (token, _code(token), received_at, received_at))
    return registration(conn, token)


def _reg_row(r) -> dict:
    return dict(r) | {"interests": json.loads(r["interests"]), "consent_ops": bool(r["consent_ops"]),
                      "consent_marketing": bool(r["consent_marketing"]),
                      "consent_sales": None if r["consent_sales"] is None else bool(r["consent_sales"])}


def registration(conn, token_or_code: str, *, event_id: str | None = None) -> dict | None:
    key = token_or_code.strip()
    sql = "SELECT * FROM registrations WHERE (token = ? OR code = ?)"
    args = (key.lower(), key.upper())
    if event_id is not None:
        sql, args = sql + " AND event_id = ?", (*args, event_id)
    r = conn.execute(sql, args).fetchone()
    return _reg_row(r) if r else None


def registrations(conn, event_id: str | None = None) -> list[dict]:
    sql = "SELECT * FROM registrations" + (" WHERE event_id = ?" if event_id else "") + " ORDER BY created_at"
    return [_reg_row(r) for r in conn.execute(sql, (event_id,) if event_id else ())]


def check_in(conn, token: str, at: str | None = None) -> bool:
    """체크인. 이미 체크인했으면 False (두 번 기록하지 않음). at: 기록 시각 (데모에서는 기준일)."""
    cur = conn.execute("UPDATE registrations SET checked_in_at = ? WHERE token = ? AND checked_in_at IS NULL",
                       (at or _now(), token))
    return cur.rowcount == 1


def add_note(conn, event_id: str, email: str, staff: str, note: str, follow_up: bool, at: str | None = None,
             request: str | None = None, evidence: str | None = None, ai_mode: str | None = None,
             ai_run: int | None = None, *, confirmation_status: str | None = None,
             follow_up_promised: bool = False) -> int:
    """request: 메모에서 찾은 명시적 요청(quote, brochure, meeting). evidence는 메모 안의 근거 문구."""
    cur = conn.execute("INSERT INTO staff_notes (event_id, email, staff, note, follow_up, created_at, request, evidence, "
                       "ai_mode, ai_run, confirmation_status, follow_up_promised) "
                       "VALUES (?,?,?,?,?,?,?,?,?,?,?,?) RETURNING id",
                       (event_id, email, staff, note, int(follow_up), at or _now(), request, evidence, ai_mode, ai_run,
                        confirmation_status, int(follow_up_promised)))
    return cur.fetchone()["id"]


# ── 에이전트, 감사 기록 ─────────────────────────────────────────────────

def save_agent_run(conn, agent: str, mode: str, status: str, subject: str | None, output, trace, note: str | None,
                   started_at: str, ms: int) -> int:
    cur = conn.execute("INSERT INTO agent_runs (agent, mode, status, subject, output, trace, note, started_at, ms) "
                       "VALUES (?,?,?,?,?,?,?,?,?) RETURNING id",
                       (agent, mode, status, subject, json.dumps(output, ensure_ascii=False, default=str),
                        json.dumps(trace, ensure_ascii=False, default=str), note, started_at, ms))
    return cur.fetchone()["id"]


def agent_runs(conn, agent: str | None = None, limit: int = 50) -> list[dict]:
    sql, args = "SELECT * FROM agent_runs", []
    if agent:
        sql, args = sql + " WHERE agent = ?", [agent]
    rows = conn.execute(sql + " ORDER BY id DESC LIMIT ?", args + [limit]).fetchall()
    return [dict(r) | {"output": json.loads(r["output"] or "null"), "trace": json.loads(r["trace"] or "[]")} for r in rows]


def save_question_triage(conn, text: str, question_id: str | None, needs_sales: bool, confidence: float,
                         reason: str, mode: str, run_id: int | None) -> None:
    conn.execute("INSERT INTO question_triage (text, question_id, needs_sales, confidence, reason, mode, run_id, created_at) "
                 "VALUES (?,?,?,?,?,?,?,?) ON CONFLICT(text) DO UPDATE SET question_id=excluded.question_id, "
                 "needs_sales=excluded.needs_sales, confidence=excluded.confidence, reason=excluded.reason, "
                 "mode=excluded.mode, run_id=excluded.run_id WHERE question_triage.reviewed=0",
                 (text, question_id, int(needs_sales), confidence, reason, mode, run_id, _now()))


def question_triage(conn, text: str | None = None) -> list[dict]:
    query = ("SELECT q.*, a.status AS run_status FROM question_triage q "
             "LEFT JOIN agent_runs a ON a.id = q.run_id")
    if text is not None:
        rows = conn.execute(query + " WHERE q.text = ?", (text,)).fetchall()
    else:
        rows = conn.execute(query + " ORDER BY q.reviewed, q.confidence, q.created_at DESC").fetchall()
    return [dict(r) | {"needs_sales": bool(r["needs_sales"]), "reviewed": bool(r["reviewed"])} for r in rows]


def review_question_triage(conn, text: str, question_id: str | None, needs_sales: bool, at: str | None = None) -> None:
    """사람이 분류를 확정하거나 고칩니다."""
    conn.execute("UPDATE question_triage SET question_id=?, needs_sales=?, reviewed=1, reviewed_at=? WHERE text=?",
                 (question_id, int(needs_sales), at or _now(), text))


def audit(conn, actor: str, action: str, target: str | None = None, detail: dict | None = None) -> None:
    conn.execute("INSERT INTO audit_log (at, actor, action, target, detail) VALUES (?,?,?,?,?)",
                 (_now(), actor, action, target, json.dumps(detail or {}, ensure_ascii=False, default=str)))


def audit_log(conn, limit: int = 100, *, actions: tuple[str, ...] = ()) -> list[dict]:
    sql = "SELECT * FROM audit_log"
    if actions:
        sql += " WHERE action IN (" + ", ".join("?" for _ in actions) + ")"
    rows = conn.execute(sql + " ORDER BY id DESC LIMIT ?", (*actions, limit)).fetchall()
    return [dict(r) | {"detail": json.loads(r["detail"] or "{}")} for r in rows]


def latest_audit(conn, action: str, target_through: str) -> dict | None:
    row = conn.execute("SELECT * FROM audit_log WHERE action=? AND target<=? ORDER BY id DESC LIMIT 1",
                       (action, target_through)).fetchone()
    return dict(row) | {"detail": json.loads(row["detail"] or "{}")} if row else None


def idempotent_response(conn, key: str) -> dict | None:
    r = conn.execute("SELECT response FROM idempotency WHERE key = ?", (key,)).fetchone()
    return json.loads(r["response"]) if r else None


def remember_response(conn, key: str, response: dict) -> None:
    conn.execute("INSERT INTO idempotency (key, response, created_at) VALUES (?,?,?) ON CONFLICT (key) DO NOTHING",
                 (key, json.dumps(response, ensure_ascii=False, default=str), _now()))


def form_data(conn) -> dict:
    """통합 기록에 합칠 표준 신청 양식 데이터."""
    rows = question_triage(conn)
    triage = {r["text"]: r["question_id"] for r in rows
              if r["question_id"] and (r["reviewed"] or r["confidence"] >= TRIAGE_AUTO_CONFIDENCE)}
    unmatched_sales = {r["text"]: date.fromisoformat(r["reviewed_at"][:10]) for r in rows
                       if r["reviewed"] and not r["question_id"] and r["needs_sales"] and r["reviewed_at"]}
    return {"registrations": registrations(conn), "notes": notes(conn), "triage": triage,
            "unmatched_sales": unmatched_sales, "surveys": survey_responses(conn)}


def notes(conn, event_id: str | None = None, email: str | None = None, *, status: str | None = None) -> list[dict]:
    sql, args = "SELECT * FROM staff_notes WHERE 1=1", []
    if event_id:
        sql, args = sql + " AND event_id = ?", args + [event_id]
    if email:
        sql, args = sql + " AND email = ?", args + [email]
    if status:
        sql, args = sql + " AND confirmation_status = ?", args + [status]
    rows = conn.execute(sql + " ORDER BY created_at DESC, id DESC", args)
    return [dict(r) | {"follow_up": bool(r["follow_up"]), "follow_up_promised": bool(r["follow_up_promised"])}
            for r in rows]


def staff_note(conn, event_id: str, note_id: int) -> dict | None:
    row = conn.execute("SELECT * FROM staff_notes WHERE event_id = ? AND id = ?", (event_id, note_id)).fetchone()
    return dict(row) if row else None


def review_staff_note(conn, event_id: str, note_id: int, status: str, at: str) -> bool:
    row = conn.execute("UPDATE staff_notes SET confirmation_status = ?, reviewed_at = ? "
                       "WHERE event_id = ? AND id = ? AND confirmation_status = 'pending' RETURNING id",
                       (status, at, event_id, note_id)).fetchone()
    return row is not None


def record_note_lead_result(conn, note_id: int, result: str | None) -> None:
    conn.execute("UPDATE staff_notes SET lead_result = ? WHERE id = ?", (result, note_id))


def log_integration(conn, event_id: str, source: str, received: int, created: int, updated: int, at: str) -> None:
    conn.execute("INSERT INTO integration_log (event_id, source, received, created, updated, received_at) VALUES (?,?,?,?,?,?)",
                 (event_id, source, received, created, updated, at))


def last_integration(conn, event_id: str) -> dict | None:
    r = conn.execute("SELECT * FROM integration_log WHERE event_id = ? ORDER BY id DESC LIMIT 1", (event_id,)).fetchone()
    return dict(r) if r else None
