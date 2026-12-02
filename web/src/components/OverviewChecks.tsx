import { ChevronDown, ChevronRight } from "lucide-react";
import { Link, useSearchParams } from "react-router-dom";
import clsx from "clsx";
import type { Overview } from "../lib/api";
import { LEVEL } from "./ui";

const MAIL_CHECKS = [
  { field: "mail_to_fix", label: LEVEL.block.label, to: "/review?level=block", swatch: "bg-bad" },
  { field: "mail_to_review", label: LEVEL.review.label, to: "/review?level=review", swatch: "bg-brand" },
  { field: "auto_ready", label: LEVEL.auto.label, to: "/review?level=auto", swatch: "bg-brand-100" },
] as const;

const CHECK_LINK = "group grid min-h-11 grid-cols-[minmax(0,1fr)_auto_1rem] items-center gap-x-2 px-4 py-2 text-sm hover:bg-canvas focus-visible:outline-offset-[-2px] sm:px-5";
const formatCount = (count: number) => count.toLocaleString("ko-KR");
const DRAFT_GROUP_LABELS = {
  invite: "동료 초대",
  d1: "감사·자료 안내",
  followup: "후속 글 안내",
};

export function OverviewChecks({ attention }: { attention: Overview["attention"] }) {
  const [params, setParams] = useSearchParams();
  const mailChecks = MAIL_CHECKS.map((check) => ({ ...check, count: attention[check.field] ?? 0 }));
  const mailTotal = mailChecks.reduce((total, check) => total + check.count, 0);
  const activeMailChecks = mailChecks.filter(({ count }) => count > 0);
  const draftGroups = attention.draft_groups?.filter(({ count }) => count > 0) ?? [];
  const showDraftGroups = params.get("drafts") === "types";

  return (
    <section aria-labelledby="overview-checks-heading" className="flex h-full min-w-0 flex-col border border-line bg-white">
      <header className="flex min-h-11 flex-wrap items-center gap-x-2 border-b border-line px-3 sm:min-h-12 sm:justify-between sm:gap-x-3 sm:px-5">
        <h2 id="overview-checks-heading" tabIndex={-1} className="section-title">메일 검토</h2>
        <p className="ms-auto whitespace-nowrap text-xs font-medium text-ink-2 sm:hidden">
          승인 대기 <strong className="num ms-0.5 text-sm font-semibold text-ink">{formatCount(mailTotal)}통</strong>
        </p>
        {draftGroups.length > 0 ? (
          <button type="button" aria-label="메일 유형별 보기" aria-expanded={showDraftGroups} aria-controls="overview-draft-types"
            className="inline-flex min-h-11 items-center gap-1 text-sm font-medium text-info underline-offset-4 hover:underline"
            onClick={() => setParams((previous) => {
              const next = new URLSearchParams(previous);
              if (showDraftGroups) next.delete("drafts");
              else next.set("drafts", "types");
              return next;
            }, { replace: true })}>
            <span className="sm:hidden">유형별</span><span className="hidden sm:inline">메일 유형별 보기</span>
            <ChevronDown size={14} aria-hidden="true" className={showDraftGroups ? "rotate-180" : undefined} />
          </button>
        ) : <Link to="/review" className="inline-flex min-h-11 items-center gap-1 text-sm font-medium text-info underline-offset-4 hover:underline">
          검토함 열기<ChevronRight size={15} aria-hidden="true" />
        </Link>}
      </header>
      {draftGroups.length > 0 && (
        <ul id="overview-draft-types" aria-label="유형별 승인 대기 초안" hidden={!showDraftGroups}
          className="divide-y divide-line/70 border-b border-line bg-canvas/45">
          {draftGroups.map(({ kind, count }) => (
            <li key={kind}>
              <Link to={`/review?kind=${kind}`} className={CHECK_LINK} data-scroll-row={`overview:draft-group:${kind}`}>
                <span className="break-keep [overflow-wrap:anywhere]">{DRAFT_GROUP_LABELS[kind]}</span>
                <span className="num whitespace-nowrap text-right font-semibold">{formatCount(count)}통</span>
                <ChevronRight size={15} className="text-ink-3 group-hover:text-info" aria-hidden="true" />
              </Link>
            </li>
          ))}
        </ul>
      )}
      <div className="hidden flex-1 flex-col justify-center border-b border-line bg-canvas/50 px-5 py-3 sm:flex">
        <div className="flex min-w-0 flex-wrap items-baseline justify-between gap-x-2">
          <p className="text-sm font-medium text-ink-2">승인 대기</p>
          <p className="num text-3xl font-semibold leading-none tracking-tight text-ink">
            {formatCount(mailTotal)}<span className="ms-1 text-sm font-medium text-ink-2">통</span>
          </p>
        </div>
        {mailTotal > 0 && (
          <div className="mt-3 flex h-2.5 overflow-hidden bg-subtle" aria-hidden="true">
            {activeMailChecks.map(({ field, count, swatch }) => (
              <span key={field} className={clsx("min-w-0 basis-0", swatch)} style={{ flexGrow: count }} />
            ))}
          </div>
        )}
      </div>
      {mailTotal > 0 ? (
        <ul aria-label="승인 전에 할 일" className={clsx("divide-line/70 sm:divide-y",
          activeMailChecks.length === 2 && "max-sm:grid max-sm:grid-cols-2 max-sm:divide-x",
          activeMailChecks.length === 3 && "max-sm:grid max-sm:grid-cols-3 max-sm:divide-x")}>
          {activeMailChecks.map(({ field, label, count, to, swatch }) => (
            <li key={field}>
              <Link to={to} className={clsx(CHECK_LINK, "h-full", activeMailChecks.length > 1 &&
                "max-sm:flex max-sm:flex-wrap max-sm:justify-between max-sm:gap-y-0 max-sm:px-2.5 max-sm:py-1.5")}
                data-scroll-row={`overview:check:${field}`}>
                <span className="flex min-w-0 items-center gap-2 font-medium group-hover:text-info">
                  <span aria-hidden="true" className={clsx("size-2 shrink-0", swatch)} />
                  <span className="min-w-0 break-keep [overflow-wrap:anywhere]">{label}</span>
                </span>
                <span className="num whitespace-nowrap text-right font-semibold text-ink">{formatCount(count)}통</span>
                <ChevronRight size={15} className={clsx("text-ink-3 group-hover:text-info", activeMailChecks.length > 1 && "max-sm:hidden")} aria-hidden="true" />
              </Link>
            </li>
          ))}
        </ul>
      ) : <p className="hidden px-5 py-3 text-sm text-ink-2 sm:block">승인 전에 확인할 메일이 없습니다.</p>}
    </section>
  );
}
