"""데모데이 시연 흐름을 실제 브라우저로 점검합니다.

사전 조건: `make demo` 후 `make run`으로 서버가 떠 있어야 합니다. 상태를 바꾸므로 끝나면 `make demo`로 되돌립니다.
실행: `make e2e`  (playwright와 Chrome 필요)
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
    return json.load(urllib.request.urlopen(f"{base}{path}"))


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

        # 1~4: 기준일 9/30 화면들이 오류 없이 열리는지
        page.goto(f"{base}/"); page.evaluate("localStorage.setItem('ieum.asOf','2026-09-30')")
        for path in ["/", "/programs", "/review", "/leads", "/contacts", "/content", "/analytics", "/policies", "/onsite"]:
            page.goto(f"{base}{path}"); page.wait_for_timeout(900)
        checks.append(("모든 화면 열림", not errors))

        # 2: 검토함에서 포커스가 있는 위치에만 승인 단축키 적용
        page.goto(f"{base}/review?level=review")
        group = page.get_by_role("group", name="검토 단계")
        expect(group.get_by_role("button", name=re.compile(r"^검토 필요"))).to_have_attribute("aria-pressed", "true")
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
        page.set_viewport_size({"width": 390, "height": 844})
        expect(page.get_by_role("region", name="검토함 필터")).to_be_hidden()
        page.get_by_role("button", name="검토 목록으로").click()
        expect(first).to_be_focused()
        checks.append(("390px 검토 상세와 선택한 초안으로 복귀", True))

        page.goto(f"{base}/leads?view=due-soon")
        view = page.get_by_role("group", name="리드 상태")
        expect(view.get_by_role("button", name=re.compile(r"^2일 이내 마감"))).to_have_attribute("aria-pressed", "true")
        queue_row = page.get_by_role("region", name=re.compile(r"^리드 목록")).get_by_role("list").get_by_role("button").first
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
        page.get_by_text("행사 전 초대 추천", exact=True).click()
        expect(page.get_by_role("link", name=re.compile(r"^초대 메일 검토함"))).to_have_attribute("href", "/review?event=E07&kind=invite")
        page.get_by_role("checkbox").first.check()
        page.get_by_role("button", name=re.compile(r"요청 초안 만들기$")).click()
        expect(page.get_by_text("초대 초안 1통을 검토함에 넣었습니다.")).to_be_visible()
        checks.append(("초대 요청 초안 생성", any(m["kind"] == "colleague_invite" for m in api(base, "/api/messages?event=E07"))))

        # 6: 기준일 이동 → 체크인 → 메모 → 리드 → 행사 복귀
        page.goto(f"{base}/onsite?event=E07")
        page.get_by_role("button", name="데모 기준일 맞추기").click()
        code = next(a["code"] for a in api(base, "/api/onsite/E07?as_of=2026-10-22")["attendees"] if not a["checked_in_at"])
        page.get_by_role("link", name="체크인 화면").click(); page.wait_for_timeout(1000)
        page.fill("input[placeholder='입장 코드 6자리']", code); page.get_by_role("button", name="확인").click(); page.wait_for_timeout(1200)
        checks.append(("입구 체크인", page.get_by_role("status").filter(has_text="입장 확인").count() == 1))
        page.fill("textarea", "e2e: 견적 요청"); page.get_by_text("후속 연락을 약속했습니다").click()
        page.get_by_role("button", name="메모 저장").click(); page.wait_for_timeout(1200)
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
        page.evaluate("localStorage.setItem('ieum.asOf', '2026-09-30')")
        page.goto(f"{base}/programs?stage=upcoming&q=E07")
        expect(page.get_by_role("heading", name="표준 후속 여정")).to_be_visible()
        expect(page.get_by_role("tab", name=re.compile(r"^예정"))).to_have_attribute("aria-selected", "true")
        page.locator('main a[href="/programs/E07"]').click()
        expect(page.get_by_role("heading", name="승인할 메일을 검토하세요")).to_be_visible()
        expect(page.locator("#prepare")).to_have_attribute("aria-current", "step")
        page.get_by_role("main").get_by_role("link", name="행사 여정", exact=True).click()
        expect(page).to_have_url(re.compile(r"/programs\?stage=upcoming&q=E07$"))
        checks.append(("행사 목록 검색과 상태 복원", True))

        # 8: 일정에 맞춰 종료하고 해당 행사 검토함으로 연결
        page.evaluate("localStorage.setItem('ieum.asOf', '2026-10-22')")
        page.goto(f"{base}/programs/E07")
        expect(page.locator("#onsite")).to_have_attribute("aria-current", "step")
        page.get_by_role("button", name="행사 종료 처리").click()
        page.get_by_role("button", name="종료하고 초안 만들기").click()
        review_link = page.get_by_role("link", name="검토함에서 처리")
        expect(review_link).to_have_attribute("href", "/review?event=E07")
        expect(page.locator("#first-touch")).to_have_attribute("aria-current", "step")
        d1_review = page.locator('#first-touch a[href="/review?event=E07&kind=d1"]')
        expect(d1_review).to_be_visible()
        d1_review.click()
        expect(page.get_by_label("메일 종류")).to_have_value("d1")
        page.get_by_role("link", name="이 행사 상세로 돌아가기").click()
        expect(page).to_have_url(re.compile(r"/programs/E07#first-touch$"))
        expect(page.get_by_role("link", name="이 행사 성과 분석")).to_have_attribute("href", "/analytics?event=E07")
        checks.append(("초대 후에도 종료와 행사 검토 정상", True))
        checks.append(("브라우저 오류 없음", not errors))
        browser.close()

    for name, ok in checks:
        print(f"{'PASS' if ok else 'FAIL'}  {name}")
    return 0 if all(ok for _, ok in checks) else 1


if __name__ == "__main__":
    sys.exit(main())
