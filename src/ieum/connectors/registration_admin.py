"""기존 신청 시스템과의 연동.

신청과 명단 관리는 이음러닝의 기존 어드민이 맡습니다(2026-11-29 고객 통화). 이 시스템은 신청 명단을 트리거로 받아
연락처에 합치고, 참가자마다 입장 코드와 QR 주소를 돌려줍니다. 기존 시스템은 이 QR을 참가 확정 메일에 넣습니다.

받는 항목은 지금 명단 엑셀에 있는 열과 같습니다(이름, 회사, 직함, 이메일, 사전 질문, 마케팅 수신 동의).
직무 · 관심 주제 · 영업 연락 동의는 기존 신청 양식에 추가를 권하는 선택 항목이며, 없으면 직함에서 직무를 추정합니다.
"""

import os

from ieum.settings import rules
from ieum.core.records import Registry
from ieum.storage import store

FIELDS = {
    "name": "이름", "email": "이메일", "company": "회사", "title": "직함", "question": "사전 질문",
    "consent_ops": "행사 운영 안내 수신 동의", "consent_marketing": "마케팅 수신 동의",
    "role": "직무 (권장 추가 항목)", "interests": "관심 주제 (권장 추가 항목)",
    "consent_sales": "영업 연락 동의 (권장 추가 항목)",
}


def sign(body: bytes, secret: str) -> str:
    """기존 신청 시스템이 요청에 붙일 서명. X-Signature: sha256=<hex>"""
    import hashlib
    import hmac
    return "sha256=" + hmac.new(secret.encode(), body, hashlib.sha256).hexdigest()


def verify_signature(body: bytes, signature: str | None, secret: str | None) -> bool:
    """비밀값이 없으면(개발, 데모) 통과. 있으면 서명이 정확히 맞아야 합니다."""
    import hmac
    if not secret:
        return True
    return bool(signature) and hmac.compare_digest(sign(body, secret), signature)


def registration_rows(rows: list[dict]) -> list[dict]:
    """필수 항목이 있는 마지막 신청만 이메일마다 한 건씩 사용합니다."""
    unique = {}
    for row in rows:
        if not all(isinstance(row.get(field), str) and row[field].strip() for field in ("email", "name", "company")):
            continue
        unique[row["email"].strip().lower()] = row
    return list(unique.values())


def receive(conn, event_id: str, rows: list[dict], source: str, at: str) -> dict:
    """신청 명단을 받아 저장하고, 참가자별 입장 코드와 QR 주소를 돌려줍니다. 같은 사람이 다시 오면 갱신합니다."""
    before = {r["email"] for r in store.registrations(conn, event_id)}
    tickets = []
    base = os.environ.get("IEUM_TICKET_BASE_URL", "").rstrip("/")
    for row in registration_rows(rows):
        reg = store.save_registration(conn, event_id, row)
        ticket_url = f"{base}/ticket/{reg['token']}" if base else rules()["sender"]["ticket_url"].format(token=reg["token"])
        tickets.append({"email": reg["email"], "code": reg["code"],
                        "ticket_url": ticket_url})
    created = sum(t["email"] not in before for t in tickets)
    store.log_integration(conn, event_id, source, len(rows), created, len(tickets) - created, at)
    return {"received": len(rows), "created": created, "updated": len(tickets) - created,
            "ignored": len(rows) - len(tickets), "tickets": tickets}


def demo_rows(registry: Registry, per_event: int = 14) -> list[dict]:
    """데모용 신청 명단: 이전 참석자와 처음 오는 사람(예전에 신청만 했던 사람)을 반씩, 직무가 고루 섞이게."""
    def spread(people, k):
        by_role = {}
        for p in sorted(people, key=lambda p: p.email):
            by_role.setdefault(p.audience, []).append(p)
        out = []
        while len(out) < k and any(by_role.values()):
            for role in list(by_role):
                if by_role[role] and len(out) < k:
                    out.append(by_role[role].pop(0))
        return out
    people = [p for p in registry.people.values() if p.audience]
    returning = spread([p for p in people if p.attended_events], per_event // 2)
    first_time = spread([p for p in people if not p.attended_events], per_event - len(returning))
    picked = [x for pair in zip(returning, first_time) for x in pair] + returning[len(first_time):] + first_time[len(returning):]
    # 기존 신청 시스템이 보내는 형태: 명단 엑셀과 같은 열 (직무 · 관심 주제 · 영업 동의는 아직 없음)
    return [{"name": p.name, "email": p.email, "company": p.company, "title": p.title, "question": None,
             "consent_marketing": p.consent} for p in picked]
