"""별도 로컬 시연 데이터에서 행사 운영 흐름을 브라우저로 점검합니다.

새 SQLite 작업 폴더에서 `make demo`와 `IEUM_LOCAL_JOBS=1 make run` 실행 후 `make e2e`로 점검합니다.
Playwright와 Chrome이 필요합니다.
"""

import argparse
import json
import os
import re
import sys
import urllib.request
from pathlib import Path

from playwright.sync_api import expect, sync_playwright

CHROME = os.environ.get("CHROME_PATH", "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome")


def api(base: str, path: str):
    with urllib.request.urlopen(f"{base}{path}", timeout=15) as response:
        return json.load(response)


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("--base", default="http://localhost:8600")
    base = ap.parse_args().base
    checks: list[tuple[str, bool]] = []
    with sync_playwright() as p:
        browser = p.chromium.launch(executable_path=CHROME if Path(CHROME).exists() else None, headless=True)
        page = browser.new_page(viewport={"width": 1512, "height": 1000})
        errors: list[str] = []
        page.on("pageerror", lambda e: errors.append(str(e)))

        # 행사 준비일에 운영 화면과 보조 화면을 엽니다.
        page.goto(f"{base}/")
        page.locator("#workspace-date").fill("2026-09-30")
        for path, title in [
            ("/", "개요"), ("/programs", "행사 여정"), ("/review", "검토함"), ("/leads", "리드"),
            ("/contacts", "연락처 · 계정"), ("/content", "콘텐츠"), ("/analytics", "분석"),
            ("/policies", "정책"), ("/onsite", "현장 운영"),
        ]:
            page.goto(f"{base}{path}")
            expect(page.get_by_role("heading", name=title, exact=True)).to_be_visible()
        checks.append(("모든 화면 열림", not errors))

        # 2: 검토함에서 포커스가 있는 위치에만 승인 단축키 적용
        page.goto(f"{base}/review?level=review")
        group = page.get_by_role("group", name="검토 분류")
        expect(group.get_by_role("button", name=re.compile(r"^개별 검토"))).to_have_attribute("aria-pressed", "true")
        row = page.locator("[data-review-message]").first
        expect(row).to_be_visible()
        before = len(api(base, "/api/messages"))
        page.get_by_role("textbox", name="연락처 검색").press("a")
        checks.append(("검토 밖에서 승인 단축키 비활성", len(api(base, "/api/messages")) == before))
        page.get_by_role("button", name="승인", exact=True).wait_for()
        row.press("a")
        expect(page.get_by_text("승인했습니다", exact=True).first).to_be_visible()
        checks.append(("검토함 A 키 승인", len(api(base, "/api/messages")) == before - 1))

        # 3: 다른 초안을 열고 돌아와도 편집값이 남는지 확인
        page.goto(f"{base}/review?level=review")
        rows = page.locator("[data-review-message]")
        expect(rows.nth(1)).to_be_visible()
        first_id = rows.first.get_attribute("data-review-message")
        page.get_by_role("button", name="수정", exact=True).click()
        subject = page.get_by_role("textbox", name="메일 제목")
        subject.fill("브라우저 검증용 초안")
        first = page.locator(f'[data-review-message="{first_id}"]')
        page.get_by_role("button", name="다음 메일", exact=True).click()
        expect(first).to_have_attribute("aria-pressed", "false")
        page.get_by_role("button", name="이전 메일", exact=True).click()
        expect(subject).to_have_value("브라우저 검증용 초안")
        checks.append(("다른 초안으로 이동 후 편집 복구", True))

        # 4: 모바일 검토함과 리드 목록 복귀
        first.click()
        page.set_viewport_size({"width": 390, "height": 844})
        expect(page.get_by_role("region", name="검토함 필터")).to_be_hidden()
        page.get_by_role("button", name="검토 목록으로").click()
        expect(first).to_be_focused()
        checks.append(("390px 검토 상세와 선택한 초안으로 복귀", True))

        page.goto(f"{base}/leads?view=due-soon")
        view = page.get_by_role("group", name="리드 상태")
        expect(view.get_by_role("button", name=re.compile(r"^2일 이내 마감"))).to_have_attribute("aria-pressed", "true")
        queue_row = page.locator("[data-lead-row]").first
        queue_row.click()
        back = page.get_by_role("button", name="리드 목록으로")
        expect(back).to_be_focused()
        back.click()
        expect(queue_row).to_be_focused()
        expect(page).to_have_url(re.compile(r"/leads\?view=due-soon$"))
        checks.append(("390px 리드 필터와 목록 복귀", True))

        # 5: 초대 추천 → 요청 초안
        page.set_viewport_size({"width": 1512, "height": 1000})
        page.goto(f"{base}/programs/E07")
        prepare = page.locator("#prepare")
        expect(prepare.get_by_role("link", name="참가자 명단 보기")).to_have_attribute("href", "/onsite?event=E07")
        prepare.get_by_text("초대할 사람 찾기", exact=True).click()
        expect(prepare.get_by_role("link", name="검토할 초대 메일")).to_have_attribute("href", "/review?event=E07&kind=invite")
        prepare.get_by_role("checkbox").first.check()
        prepare.get_by_role("button", name="선택한 1명의 초안 만들기").click()
        expect(prepare.get_by_text("초대 초안 1통을 저장했습니다.")).to_be_visible()
        checks.append(("초대 요청 초안 생성", any(m["kind"] == "colleague_invite" for m in api(base, "/api/messages?event=E07"))))

        # 6: 행사일 보기 → 체크인 → 메모 → 리드 → 행사 복귀
        page.goto(f"{base}/onsite?event=E07")
        page.get_by_role("button", name="행사일로 보기").click()
        code = next(a["code"] for a in api(base, "/api/onsite/E07?as_of=2026-10-22")["attendees"] if not a["checked_in_at"])
        page.get_by_role("link", name="체크인 화면 열기").click()
        page.get_by_label("입장 코드", exact=True).fill(code)
        page.get_by_role("button", name="입장 확인", exact=True).click()
        expect(page.get_by_role("status").filter(has_text="입장 확인")).to_be_visible()
        checks.append(("입구 체크인", True))
        page.locator("#checkin-note").fill("e2e: 견적 요청")
        page.get_by_role("checkbox", name="후속 연락을 약속했습니다").check()
        page.get_by_role("button", name="메모 저장").click()
        expect(page.get_by_text("메모에서 감지한 요청", exact=False)).to_be_visible()
        leads = api(base, "/api/leads?as_of=2026-10-22")
        checks.append(("현장 약속 → P1 리드", any(l["priority"] == 1 and "현장에서 후속 연락 약속" in l["reasons"] for l in leads)))
        page.get_by_role("link", name="현장 운영", exact=True).click()
        expect(page).to_have_url(re.compile(r"/onsite\?event=E07$"))
        search = page.get_by_label("참가자 검색")
        search.fill("없는 참가자 검색 검증")
        expect(page.get_by_text("검색 결과가 없습니다", exact=True)).to_be_visible()
        page.get_by_role("link", name="이 행사 상세로 돌아가기").click()
        expect(page).to_have_url(re.compile(r"/programs/E07#onsite$"))
        checks.append(("체크인에서 선택한 행사로 복귀", True))

        # 7: 상태와 검색어가 행사 상세에서 돌아올 때 유지되는지 확인
        page.locator("#workspace-date").fill("2026-09-30")
        page.goto(f"{base}/programs?stage=upcoming&q=E07")
        expect(page.get_by_role("heading", name="행사별 진행")).to_be_visible()
        expect(page.get_by_role("tab", name=re.compile(r"^예정"))).to_have_attribute("aria-selected", "true")
        page.locator('main a[href^="/programs/E07"]').first.click()
        expect(page.get_by_role("heading", name="검토 대기 초안")).to_be_visible()
        expect(page.locator('nav [href$="#prepare"]')).to_have_attribute("aria-current", "step")
        page.get_by_role("main").get_by_role("link", name="행사 여정", exact=True).click()
        expect(page).to_have_url(re.compile(r"/programs\?stage=upcoming&q=E07$"))
        checks.append(("행사 목록 검색과 상태 복원", True))

        # 8: 일정에 맞춰 종료하고 해당 행사 검토함으로 연결
        page.locator("#workspace-date").fill("2026-10-22")
        page.goto(f"{base}/programs/E07")
        expect(page.locator('nav [href$="#onsite"]')).to_have_attribute("aria-current", "step")
        page.get_by_role("button", name="행사 종료 처리").click()
        page.get_by_role("button", name="종료하고 초안 만들기").click()
        review_link = page.get_by_role("link", name="저장한 초안 열기")
        expect(review_link).to_have_attribute("href", "/review?event=E07&kind=d1")
        expect(page.locator('nav [href$="#first-touch"]')).to_have_attribute("aria-current", "step")
        expect(page.locator("#event-next-action").get_by_role("link", name="초안 검토하기")).to_have_attribute(
            "href", "/review?event=E07&kind=d1",
        )
        review_link.click()
        expect(page.get_by_label("메일 유형")).to_have_value("d1")
        page.get_by_role("link", name="이 행사 상세로 돌아가기").click()
        expect(page).to_have_url(re.compile(r"/programs/E07#first-touch$"))
        expect(page.get_by_role("link", name="이 행사 성과 분석")).to_have_attribute("href", "/analytics?event=E07")
        checks.append(("초대 후에도 종료와 행사 검토 정상", True))
        page.goto(f"{base}/onsite?event=E07")
        expect(page.get_by_text("신규 신청 접수 종료", exact=True)).to_be_visible()
        expect(page.get_by_text("테스트 명단 도구", exact=True)).to_have_count(0)
        checks.append(("마감 후 현장 명단 도구 숨김과 접수 상태 표시", True))
        checks.append(("브라우저 오류 없음", not errors))
        browser.close()

    for name, ok in checks:
        print(f"{'PASS' if ok else 'FAIL'}  {name}")
    return 0 if all(ok for _, ok in checks) else 1


if __name__ == "__main__":
    sys.exit(main())
