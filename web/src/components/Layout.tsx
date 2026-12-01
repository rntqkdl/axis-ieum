import { Suspense, useEffect, useRef, useState, type ReactNode } from "react";
import { NavLink, Outlet, useNavigate } from "react-router-dom";
import { Button, CounterBadge, Input } from "@fluentui/react-components";
import clsx from "clsx";
import {
  BarChart3, BookOpenText, CalendarRange, Inbox, LayoutDashboard, Menu, Network, QrCode, Search, ShieldCheck, Target, Users, X,
} from "lucide-react";
import { useApi, useAsOf } from "../lib/api";
import { Loading } from "./ui";

interface Meta { as_of_default: string; badges: { review: number; auto: number; leads: number } }

const NAV: { group: string; items: { to: string; label: string; icon: ReactNode; badge?: keyof Meta["badges"] }[] }[] = [
  { group: "운영", items: [
    { to: "/", label: "개요", icon: <LayoutDashboard size={16} /> },
    { to: "/programs", label: "행사 여정", icon: <CalendarRange size={16} /> },
    { to: "/onsite", label: "현장 운영", icon: <QrCode size={16} /> },
    { to: "/review", label: "검토함", icon: <Inbox size={16} />, badge: "review" },
    { to: "/leads", label: "리드", icon: <Target size={16} />, badge: "leads" },
  ] },
  { group: "데이터", items: [
    { to: "/contacts", label: "연락처 · 계정", icon: <Users size={16} /> },
    { to: "/content", label: "콘텐츠", icon: <BookOpenText size={16} /> },
  ] },
  { group: "인사이트", items: [
    { to: "/analytics", label: "분석", icon: <BarChart3 size={16} /> },
    { to: "/graph", label: "온톨로지 그래프", icon: <Network size={16} /> },
  ] },
  { group: "설정", items: [{ to: "/policies", label: "정책", icon: <ShieldCheck size={16} /> }] },
];

export default function Layout() {
  const { data: meta } = useApi<Meta>("/api/meta", false);
  const { asOf, setAsOf } = useAsOf();
  const [q, setQ] = useState("");
  const [menuOpen, setMenuOpen] = useState(false);
  const [searchOpen, setSearchOpen] = useState(false);
  const menuButton = useRef<HTMLButtonElement>(null);
  const searchButton = useRef<HTMLButtonElement>(null);
  const searchInput = useRef<HTMLInputElement>(null);
  const sidebar = useRef<HTMLElement>(null);
  const mainContent = useRef<HTMLElement>(null);
  const nav = useNavigate();

  useEffect(() => {
    if (!menuOpen) return;
    const activeLink = sidebar.current?.querySelector<HTMLAnchorElement>("a[aria-current='page']");
    (activeLink ?? sidebar.current?.querySelector<HTMLAnchorElement>("a"))?.focus();
  }, [menuOpen]);

  useEffect(() => {
    if (searchOpen) searchInput.current?.focus();
  }, [searchOpen]);

  function closeMenu() {
    setMenuOpen(false);
    menuButton.current?.focus();
  }

  return (
    <div className="min-h-screen flex">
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
        className={clsx("fixed inset-y-0 left-0 z-30 w-56 max-w-[85vw] shrink-0 flex-col border-r border-line bg-canvas xl:flex",
          menuOpen ? "flex" : "hidden")}>
        <div className="flex h-16 shrink-0 items-center gap-3 border-b border-line px-4">
          <div className="flex size-8 shrink-0 items-center justify-center rounded-lg bg-brand" aria-hidden="true">
            <svg width="16" height="16" viewBox="0 0 32 32"><path d="M8 16h15M17 9l7 7-7 7" stroke="white" strokeWidth="3.2" fill="none" strokeLinecap="round" strokeLinejoin="round" /></svg>
          </div>
          <div className="leading-tight">
            <div className="text-base font-semibold">이음러닝</div>
            <div className="text-xs text-ink-3">행사 운영</div>
          </div>
          <div className="ml-auto xl:hidden"><Button type="button" appearance="subtle" onClick={closeMenu}
            aria-label="메뉴 닫기" icon={<X size={17} aria-hidden="true" />} /></div>
        </div>
        <nav aria-label="주 메뉴" className="scroll-thin flex-1 space-y-5 overflow-y-auto px-2.5 py-4">
          {NAV.map((g) => (
            <div key={g.group}>
              <div className="mb-1 px-3 text-xs font-semibold text-ink-3">{g.group}</div>
              <div className="space-y-0.5">
                {g.items.map((it) => {
                  const count = it.badge ? meta?.badges[it.badge] : undefined;
                  return (
                    <NavLink key={it.to} to={it.to} end={it.to === "/"} onClick={() => {
                      if (!menuOpen) return;
                      setMenuOpen(false);
                      mainContent.current?.focus();
                    }}
                      className={({ isActive }) => clsx("flex min-h-11 items-center gap-2.5 rounded-md border-l-2 px-2.5 text-sm transition-colors xl:min-h-10",
                        isActive ? "border-l-brand bg-brand-50 font-semibold text-info" : "border-l-transparent text-ink-2 hover:bg-subtle hover:text-ink")}>
                      <span className="shrink-0" aria-hidden="true">{it.icon}</span>
                      <span className="min-w-0 flex-1">{it.label}</span>
                      {!!count && <CounterBadge count={count} size="small" color="brand" appearance="ghost" />}
                    </NavLink>
                  );
                })}
              </div>
            </div>
          ))}
        </nav>
        <div className="border-t border-line px-4 py-3 text-xs text-ink-3">데모 · 발송 기록만 저장</div>
      </aside>

      <div className="min-w-0 flex-1 xl:ml-56">
        <header className="sticky top-0 z-10 border-b border-line bg-white">
          <div className="workspace-width flex min-h-14 flex-wrap items-center sm:min-h-16 sm:gap-x-3">
            <Button ref={menuButton} type="button" appearance="subtle" aria-label="메뉴 열기" aria-expanded={menuOpen}
              aria-controls="site-sidebar" className="!min-h-11 !min-w-11 shrink-0 xl:!hidden" onClick={() => {
                setSearchOpen(false);
                setMenuOpen(true);
              }} icon={<Menu size={20} aria-hidden="true" />} />
            <NavLink to="/" end aria-label="이음러닝 개요" onClick={() => setSearchOpen(false)}
              className="min-w-0 flex-1 truncate text-base font-semibold tracking-[-0.025em] sm:hidden">이음러닝</NavLink>
            <Button ref={searchButton} type="button" appearance="subtle" aria-label={searchOpen ? "연락처 검색 닫기" : "연락처 검색 열기"}
              aria-expanded={searchOpen} aria-controls="workspace-search" onClick={() => setSearchOpen((open) => !open)}
              className="!min-h-11 !min-w-11 shrink-0 sm:!hidden" icon={searchOpen ? <X size={19} aria-hidden="true" /> : <Search size={19} aria-hidden="true" />} />
            <form id="workspace-search" role="search" aria-label="연락처 찾기"
              className={clsx("order-last min-w-0 basis-full items-center gap-2 border-t border-line py-2 sm:order-none sm:flex sm:max-w-md sm:flex-1 sm:border-0 sm:py-0",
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
                mainContent.current?.focus();
              }
            }}>
              <Input ref={searchInput} aria-label="연락처 검색" value={q} onChange={(_, data) => setQ(data.value)} placeholder="이름이나 회사"
                contentBefore={<Search size={16} aria-hidden="true" />} className="w-full" style={{ minWidth: 0 }} />
              <Button type="submit" appearance="subtle" className="shrink-0">검색</Button>
            </form>
            <div className="ml-auto flex h-14 shrink-0 items-center gap-2 text-xs text-ink-3 sm:h-16">
              <label htmlFor="workspace-date" className="sr-only sm:not-sr-only">기준일</label>
              <Input id="workspace-date" type="date" value={asOf} onChange={(_, data) => setAsOf(data.value || (meta?.as_of_default ?? asOf))}
                input={{ className: "!text-xs sm:!text-sm" }} className="num w-[7.5rem] sm:w-32" style={{ minWidth: 0 }} />
            </div>
          </div>
        </header>
        <main id="workspace-content" ref={mainContent} tabIndex={-1} className="workspace-width py-6 focus:outline-none sm:py-8 xl:py-10">
          <Suspense fallback={<Loading label="화면을 여는 중" />}><Outlet /></Suspense>
        </main>
      </div>
    </div>
  );
}
