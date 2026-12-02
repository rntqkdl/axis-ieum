import { Suspense, useEffect, useRef, useState, type MouseEvent } from "react";
import { Link, NavLink, Outlet, useLocation, useNavigate } from "react-router-dom";
import { Button, Input } from "@fluentui/react-components";
import clsx from "clsx";
import {
  BarChart3, BookOpenText, CalendarRange, ChevronRight, Inbox, LayoutDashboard, Menu, QrCode, Search, ShieldCheck, Target, Users, X, type LucideIcon,
} from "lucide-react";
import { useApi, useAsOf } from "../lib/api";
import { Loading } from "./ui";

interface Meta { as_of_default: string; badges: { review: number; auto: number; leads: number } }

type NavItem = { to: string; label: string; icon: LucideIcon; badge?: keyof Meta["badges"] };

const OPERATIONS: (NavItem & { mobileLabel: string })[] = [
  { to: "/", label: "개요", mobileLabel: "개요", icon: LayoutDashboard },
  { to: "/programs", label: "행사 여정", mobileLabel: "행사", icon: CalendarRange },
  { to: "/onsite", label: "현장 운영", mobileLabel: "현장", icon: QrCode },
  { to: "/review", label: "검토함", mobileLabel: "검토함", icon: Inbox, badge: "review" },
  { to: "/leads", label: "리드", mobileLabel: "리드", icon: Target, badge: "leads" },
];

const NAV: { group: string; items: NavItem[] }[] = [
  { group: "운영", items: OPERATIONS },
  { group: "참고", items: [
    { to: "/contacts", label: "연락처 · 계정", icon: Users },
    { to: "/content", label: "콘텐츠", icon: BookOpenText },
    { to: "/analytics", label: "분석", icon: BarChart3 },
    { to: "/policies", label: "정책", icon: ShieldCheck },
  ] },
];

export default function Layout() {
  const { data: meta } = useApi<Meta>("/api/meta");
  const { asOf, setAsOf } = useAsOf();
  const [q, setQ] = useState("");
  const [menuOpen, setMenuOpen] = useState(false);
  const [searchOpen, setSearchOpen] = useState(false);
  const menuButton = useRef<HTMLButtonElement>(null);
  const searchButton = useRef<HTMLButtonElement>(null);
  const searchInput = useRef<HTMLInputElement>(null);
  const sidebar = useRef<HTMLElement>(null);
  const workspaceHeader = useRef<HTMLElement>(null);
  const mainContent = useRef<HTMLElement>(null);
  const nav = useNavigate();
  const { pathname } = useLocation();
  const sectionPath = `/${pathname.split("/")[1]}`;
  const currentGroup = NAV.find(({ items }) => items.some(({ to }) => to === sectionPath));
  const currentLabel = currentGroup?.items.find(({ to }) => to === sectionPath)?.label
    ?? (sectionPath === "/graph" ? "온톨로지 그래프" : undefined);

  useEffect(() => {
    if (!menuOpen) return;
    const activeLink = sidebar.current?.querySelector<HTMLAnchorElement>("nav a[aria-current='page']");
    (activeLink ?? sidebar.current?.querySelector<HTMLAnchorElement>("nav a"))?.focus();
  }, [menuOpen]);

  useEffect(() => {
    if (searchOpen) searchInput.current?.focus();
  }, [searchOpen]);

  useEffect(() => {
    const header = workspaceHeader.current;
    if (!header) return;
    const measure = () => document.documentElement.style.setProperty("--workspace-header-height", `${header.offsetHeight}px`);
    measure();
    const observer = typeof ResizeObserver === "undefined" ? undefined : new ResizeObserver(measure);
    observer?.observe(header);
    return () => {
      observer?.disconnect();
      document.documentElement.style.removeProperty("--workspace-header-height");
    };
  }, []);

  function closeMenu() {
    setMenuOpen(false);
    menuButton.current?.focus();
  }

  function focusWorkspace(event: MouseEvent<HTMLAnchorElement>) {
    if (event.button !== 0 || event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
    setMenuOpen(false);
    setSearchOpen(false);
    mainContent.current?.focus({ preventScroll: true });
  }

  return (
    <div className="isolate min-h-screen flex">
      {menuOpen && <button type="button" tabIndex={-1} aria-label="메뉴 닫기" onClick={closeMenu}
        className="fixed inset-0 z-20 bg-black/35 xl:hidden" />}
      <a href="#workspace-content" className="sr-only focus:not-sr-only focus:fixed focus:left-4 focus:top-3 focus:z-50 focus:bg-white focus:p-2">
        본문으로 이동
      </a>
      <aside id="site-sidebar" ref={sidebar}
        onKeyDown={(e) => {
          if (!menuOpen || !menuButton.current?.getClientRects().length) return;
          if (e.key === "Escape") { closeMenu(); return; }
          if (e.key !== "Tab") return;
          const controls = e.currentTarget.querySelectorAll<HTMLElement>("button, a[href]");
          const first = controls[0];
          const last = controls[controls.length - 1];
          if (e.shiftKey && e.target === first) { e.preventDefault(); last?.focus(); }
          if (!e.shiftKey && e.target === last) { e.preventDefault(); first?.focus(); }
        }}
        className={clsx("fixed inset-y-0 left-0 z-30 w-56 max-w-[85vw] shrink-0 flex-col border-r border-line bg-white xl:flex",
          menuOpen ? "flex" : "hidden")}>
        <div className="flex h-16 shrink-0 items-center gap-3 border-b border-line px-4">
          <Link to="/" aria-label="이음러닝 개요" onClick={menuOpen ? focusWorkspace : undefined}
            className="flex min-h-11 min-w-0 flex-1 items-center gap-3">
            <img src="/ieum-mark.svg" alt="" width={32} height={32} className="shrink-0" />
            <span className="min-w-0">
              <span className="block truncate text-base font-semibold leading-5">이음러닝</span>
              <span className="block truncate text-xs text-ink-3">행사 운영</span>
            </span>
          </Link>
          <div className="ml-auto xl:hidden"><Button type="button" appearance="subtle" onClick={closeMenu}
            aria-label="메뉴 닫기" icon={<X size={17} aria-hidden="true" />} /></div>
        </div>
        <nav aria-label="주 메뉴" className="scroll-thin flex-1 space-y-4 overflow-y-auto px-3 py-4">
          {NAV.map((g) => (
            <div key={g.group} className="border-t border-line pt-4 first:border-0 first:pt-0">
              <div className="mb-2 px-2.5 text-xs font-medium text-ink-3">{g.group}</div>
              <div className="space-y-0.5">
                {g.items.map((it) => {
                  const count = it.badge ? meta?.badges[it.badge] : undefined;
                  const Icon = it.icon;
                  return (
                    <NavLink key={it.to} to={it.to} end={it.to === "/"} onClick={menuOpen ? focusWorkspace : undefined}
                      aria-description={count ? `남은 작업 ${count.toLocaleString("ko-KR")}건` : undefined}
                      className={({ isActive }) => clsx("group flex min-h-11 items-center gap-3 border-l-2 px-2.5 text-sm transition-colors xl:min-h-10",
                        isActive ? "border-l-brand bg-brand-50 font-semibold text-info" : "border-l-transparent text-ink-2 hover:bg-canvas hover:text-ink")}>
                      <Icon size={16} strokeWidth={1.8} className="shrink-0" aria-hidden="true" />
                      <span className="min-w-0 flex-1">{it.label}</span>
                      {!!count && <span aria-hidden="true" className="num shrink-0 text-xs font-medium text-ink-3 group-aria-[current=page]:text-info">
                        {count.toLocaleString("ko-KR")}
                      </span>}
                    </NavLink>
                  );
                })}
              </div>
            </div>
          ))}
        </nav>
        <div className="border-t border-line px-4 py-3">
          <p className="text-xs font-medium text-ink-2">데모 작업 공간</p>
          <p className="text-xs text-ink-3">메일은 발송 기록만 저장</p>
        </div>
      </aside>

      <div className="min-w-0 flex-1 bg-canvas xl:ml-56">
        <header id="workspace-header" ref={workspaceHeader} className="sticky top-0 z-10 border-b border-line bg-white">
          <div className="workspace-width flex min-h-14 flex-wrap items-center sm:min-h-16 sm:gap-x-3">
            <Button ref={menuButton} type="button" appearance="subtle" aria-label="메뉴 열기" aria-expanded={menuOpen}
              aria-controls="site-sidebar" className="!min-h-11 !min-w-11 shrink-0 xl:!hidden" onClick={() => {
                setSearchOpen(false);
                setMenuOpen(true);
              }} icon={<Menu size={20} aria-hidden="true" />} />
            <Link to="/" aria-label="이음러닝 개요" onClick={focusWorkspace}
              className="flex min-h-11 min-w-0 flex-1 items-center gap-1 text-xs font-semibold min-[360px]:gap-1.5 min-[360px]:text-base sm:hidden">
              <img src="/ieum-mark.svg" alt="" width={20} height={20} className="size-5 shrink-0 min-[360px]:size-6" />
              <span className="min-w-0 truncate">이음러닝</span>
            </Link>
            {currentLabel && <div className="hidden min-w-0 items-center gap-2 pr-1 text-sm sm:flex sm:max-w-40 lg:max-w-52">
              {currentGroup && <span className="hidden shrink-0 items-center gap-2 text-xs text-ink-3 md:flex">
                {currentGroup.group}<ChevronRight size={14} aria-hidden="true" />
              </span>}
              <span className="truncate font-semibold">{currentLabel}</span>
            </div>}
            <Button ref={searchButton} type="button" appearance="subtle" aria-label={searchOpen ? "연락처 검색 닫기" : "연락처 검색 열기"}
              aria-expanded={searchOpen} aria-controls="workspace-search" onClick={() => setSearchOpen((open) => !open)}
              className="!min-h-11 !min-w-11 shrink-0 sm:!hidden" icon={searchOpen ? <X size={19} aria-hidden="true" /> : <Search size={19} aria-hidden="true" />} />
            <form id="workspace-search" role="search" aria-label="연락처 찾기"
              className={clsx("order-last min-w-0 basis-full items-center border-t border-line py-2 sm:order-none sm:ml-auto sm:flex sm:max-w-[22rem] sm:flex-1 sm:border-0 sm:py-0",
                searchOpen ? "flex" : "hidden")}
              onKeyDown={(e) => {
                if (e.key !== "Escape" || !searchOpen) return;
                setSearchOpen(false);
                searchButton.current?.focus();
              }} onSubmit={(e) => {
              e.preventDefault();
              const query = q.trim();
              nav(query ? `/contacts?${new URLSearchParams({ q: query })}` : "/contacts");
              if (searchOpen) {
                setSearchOpen(false);
                mainContent.current?.focus({ preventScroll: true });
              }
            }}>
              <Input ref={searchInput} aria-label="연락처 검색" value={q} onChange={(_, data) => setQ(data.value)} placeholder="이름 또는 회사"
                contentBefore={<Search size={16} aria-hidden="true" />}
                className="w-full !min-h-11 !min-w-0 !rounded-r-none !border-line-strong focus-within:z-[1] sm:!min-h-9"
                input={{ className: "!text-base sm:!text-sm" }} />
              <Button type="submit" appearance="secondary" className="-ml-px !min-h-11 !min-w-0 shrink-0 !rounded-l-none !border-line-strong !px-3 focus-visible:z-[1] sm:!min-h-9">검색</Button>
            </form>
            <div className="ml-auto flex h-14 shrink-0 flex-col justify-center text-xs text-ink-3 sm:ml-0 sm:h-9 sm:flex-row sm:items-center sm:gap-2 sm:border-l sm:border-line sm:pl-3">
              <label htmlFor="workspace-date" className="whitespace-nowrap font-medium leading-4">데모 기준일</label>
              <Input id="workspace-date" type="date" value={asOf} onChange={(_, data) => setAsOf(data.value || (meta?.as_of_default ?? asOf))}
                input={{ className: "!text-xs sm:!text-sm" }} className="num w-[7.5rem] !min-w-0 !border-line-strong sm:w-32 sm:!min-h-9" />
            </div>
          </div>
        </header>
        <main id="workspace-content" ref={mainContent} tabIndex={-1}
          className={clsx("workspace-width focus:outline-none sm:py-8 xl:py-10", sectionPath === "/"
            ? "overview-workspace max-sm:pt-3 max-sm:pb-[calc(var(--workspace-bottom-nav-height,3.75rem)_+_0.5rem)]"
            : "max-sm:pt-6 max-sm:pb-[calc(var(--workspace-bottom-nav-height,3.75rem)_+_1rem)]")}>
          <Suspense fallback={<Loading label="화면을 여는 중" />}><Outlet /></Suspense>
        </main>
        <nav id="mobile-operations-nav" aria-label="빠른 운영 메뉴" aria-hidden={menuOpen || undefined}
          className={clsx("fixed inset-x-0 bottom-0 z-10 h-[var(--workspace-bottom-nav-height,3.75rem)] border-t border-line bg-white pb-[env(safe-area-inset-bottom)] pl-[env(safe-area-inset-left)] pr-[env(safe-area-inset-right)] sm:hidden",
            menuOpen && "invisible")}>
          <div className="grid h-full grid-cols-5 gap-0.5 px-2 py-1">
            {OPERATIONS.map(({ to, label, mobileLabel, icon: Icon }) => (
              <NavLink key={to} to={to} end={to === "/"} aria-label={label} onClick={focusWorkspace}
                className={({ isActive }) => clsx("flex min-h-11 min-w-0 flex-col items-center justify-center border-t-2 pt-0.5 text-2xs",
                  isActive ? "border-brand bg-brand-50 font-semibold text-info" : "border-transparent font-medium text-ink-3")}>
                <span className="flex h-6 items-center justify-center">
                  <Icon size={19} strokeWidth={1.8} aria-hidden="true" />
                </span>
                {mobileLabel}
              </NavLink>
            ))}
          </div>
        </nav>
      </div>
    </div>
  );
}
