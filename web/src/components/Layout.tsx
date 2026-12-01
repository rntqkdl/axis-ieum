import { useEffect, useRef, useState, type ReactNode } from "react";
import { NavLink, Outlet, useNavigate } from "react-router-dom";
import clsx from "clsx";
import {
  BarChart3, BookOpenText, CalendarRange, Inbox, LayoutDashboard, Menu, Network, QrCode, Search, ShieldCheck, Target, Users, X,
} from "lucide-react";
import { useApi, useAsOf } from "../lib/api";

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
  const menuButton = useRef<HTMLButtonElement>(null);
  const sidebar = useRef<HTMLElement>(null);
  const mainContent = useRef<HTMLElement>(null);
  const nav = useNavigate();

  useEffect(() => {
    if (!menuOpen) return;
    const activeLink = sidebar.current?.querySelector<HTMLAnchorElement>("a[aria-current='page']");
    (activeLink ?? sidebar.current?.querySelector<HTMLAnchorElement>("a"))?.focus();
  }, [menuOpen]);

  function closeMenu() {
    setMenuOpen(false);
    menuButton.current?.focus();
  }

  return (
    <div className="min-h-screen flex">
      {menuOpen && <button type="button" tabIndex={-1} aria-label="메뉴 닫기" onClick={closeMenu}
        className="fixed inset-0 z-20 bg-black/35 lg:hidden" />}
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
        className={clsx("w-60 max-w-[85vw] shrink-0 bg-night text-[#C3CCC6] flex-col fixed inset-y-0 left-0 z-30 lg:flex",
          menuOpen ? "flex" : "hidden")}>
        <div className="h-16 px-5 flex items-center gap-3 border-b border-white/10 shrink-0">
          <div className="size-8 rounded-lg bg-brand flex items-center justify-center">
            <svg width="16" height="16" viewBox="0 0 32 32"><path d="M8 16h15M17 9l7 7-7 7" stroke="white" strokeWidth="3.2" fill="none" strokeLinecap="round" strokeLinejoin="round" /></svg>
          </div>
          <div className="leading-tight">
            <div className="text-white text-base font-semibold">이음러닝</div>
            <div className="text-xs text-white/60">Event Follow-up</div>
          </div>
          <button type="button" onClick={closeMenu} aria-label="메뉴 닫기"
            className="ml-auto grid size-11 place-items-center rounded-lg text-white hover:bg-white/10 focus-visible:outline-[#95CBA7] lg:hidden">
            <X size={17} aria-hidden="true" />
          </button>
        </div>
        <nav aria-label="주 메뉴" className="flex-1 overflow-y-auto px-3 py-5 space-y-6">
          {NAV.map((g) => (
            <div key={g.group}>
              <div className="px-3 mb-2 text-xs font-medium text-white/60">{g.group}</div>
              <div className="space-y-1">
                {g.items.map((it) => {
                  const count = it.badge ? meta?.badges[it.badge] : undefined;
                  return (
                    <NavLink key={it.to} to={it.to} end={it.to === "/"} onClick={() => {
                      if (!menuOpen) return;
                      setMenuOpen(false);
                      mainContent.current?.focus();
                    }}
                      className={({ isActive }) => clsx("flex h-11 items-center gap-3 rounded-lg border-l-2 px-3 text-base transition-colors focus-visible:outline-[#95CBA7] lg:h-9",
                        isActive ? "border-l-[#95CBA7] bg-white/10 font-medium text-white" : "border-l-transparent hover:bg-white/5 hover:text-white")}>
                      <span className="opacity-80" aria-hidden="true">{it.icon}</span>
                      <span className="flex-1">{it.label}</span>
                      {!!count && <span className="num text-2xs font-semibold px-1.5 h-[18px] leading-[18px] rounded bg-white/10 text-white/80">{count}</span>}
                    </NavLink>
                  );
                })}
              </div>
            </div>
          ))}
        </nav>
        <div className="px-5 py-4 border-t border-white/10 text-xs leading-5 text-white/60">
          2026년 3분기 · 행사 6건<br />가상 데이터 · 발송은 기록만 남김
        </div>
      </aside>

      <div className="flex-1 min-w-0 lg:ml-60">
        <header className="sticky top-0 z-10 border-b border-line bg-canvas">
          <div className="mx-auto flex h-16 max-w-[1440px] items-center gap-2 px-4 sm:gap-4 sm:px-6 lg:px-8">
            <button ref={menuButton} type="button" aria-label="메뉴 열기" aria-expanded={menuOpen} aria-controls="site-sidebar"
              onClick={() => setMenuOpen(true)} className="btn-secondary size-11 shrink-0 px-0 lg:hidden">
              <Menu size={18} aria-hidden="true" />
            </button>
            <form className="relative w-80 min-w-0 flex-1 sm:flex-initial" onSubmit={(e) => { e.preventDefault(); nav(`/contacts?q=${encodeURIComponent(q)}`); }}>
              <Search size={14} aria-hidden="true" className="absolute left-3 top-1/2 -translate-y-1/2 text-ink-3" />
              <input aria-label="연락처 검색" value={q} onChange={(e) => setQ(e.target.value)} placeholder="연락처 검색"
                className="input w-full pl-8" />
            </form>
            <div className="hidden flex-1 sm:block" />
            <label className="flex shrink-0 items-center gap-2 text-xs text-ink-3">
              <span className="sr-only sm:not-sr-only">기준일</span>
              <input type="date" value={asOf} onChange={(e) => setAsOf(e.target.value || (meta?.as_of_default ?? asOf))}
                className="input h-8 w-[124px] px-2 text-xs num sm:w-[132px] sm:px-3" />
            </label>
          </div>
        </header>
        <main ref={mainContent} tabIndex={-1} className="mx-auto max-w-[1440px] px-4 py-6 focus:outline-none sm:px-6 lg:px-8 lg:py-8">
          <Outlet />
        </main>
      </div>
    </div>
  );
}
