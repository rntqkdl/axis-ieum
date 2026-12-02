/** 온톨로지 추론 표시: 근거 경로, 구매 단계, 제안 제품, 접근 방식, 구매 위원회. */
import clsx from "clsx";
import { ArrowRight, Network } from "lucide-react";
import type { AccountInsight, Insight, PathStep } from "../lib/api";
import { Badge, type Tone } from "./ui";

const TYPE_STYLE: Record<string, string> = {
  Contact: "bg-white border-line text-ink",
  Account: "bg-white border-line text-ink",
  Question: "bg-canvas border-line text-ink-2",
  Topic: "bg-brand-50 border-brand-100 text-info",
  BuyingStage: "bg-night border-night text-white",
  Product: "bg-info-bg border-brand-100 text-info",
  BuyingRole: "bg-subtle border-line text-ink-2",
  Industry: "bg-warn-bg border-line text-warn",
};
export const STAGE_TONE: Record<string, Tone> = { 결정: "dark", 검토: "info", 인지: "neutral" };

export function PathView({ path }: { path: PathStep[] }) {
  return (
    <div className="flex flex-wrap items-center gap-1 text-2xs">
      {path.map((s, i) => s.rel
        ? <span key={i} className="inline-flex items-center gap-0.5 text-ink-4"><ArrowRight size={10} />{s.label}<ArrowRight size={10} /></span>
        : <span key={i} className={clsx("h-5 max-w-[220px] truncate border px-1.5 leading-[18px]", TYPE_STYLE[s.type ?? ""] ?? "bg-white border-line")} title={s.node}>{s.node}</span>)}
    </div>
  );
}

export function CommitteeChips({ account }: { account: AccountInsight }) {
  const roles = ["후원자", "구매자", "추진자", "사용자", "검토자"];
  return (
    <div className="flex flex-wrap gap-1">
      {roles.map((r) => {
        const people = account.roles[r];
        const core = r === "후원자" || r === "구매자";
        if (!people && !core) return null;
        return people
          ? <span key={r} title={people.map((p) => p.name).join(", ")}><Badge>{r} {people.length}</Badge></span>
          : <span key={r} className="inline-flex h-5 items-center border border-dashed border-line-strong px-1.5 text-2xs font-medium text-ink-3">{r} 없음</span>;
      })}
    </div>
  );
}

export function InsightPanel({ insight, account, compact, showAction = true }: {
  insight: Insight; account?: AccountInsight; compact?: boolean; showAction?: boolean;
}) {
  return (
    <div className="space-y-4">
      <div className="flex items-center gap-1.5 text-xs font-semibold"><Network size={14} className="text-brand" />온톨로지 추론
        <span className="text-2xs font-normal text-ink-3 ml-1">근거 경로와 함께 · 리드 점수에는 반영하지 않음</span></div>

      <dl className="grid grid-cols-1 divide-y divide-line border-y border-line text-xs sm:grid-cols-3 sm:divide-x sm:divide-y-0">
        <Fact k="구매 역할" v={insight.buying_role ?? "-"} sub={insight.role_desc ?? undefined} />
        <Fact k="업종" v={insight.industry ? `${insight.industry}` : "-"} sub={insight.sector ?? undefined} />
        <Fact k="구매 단계" v={insight.stage ?? "판단 근거 없음"} sub={insight.stage_trend ? `상승 ${insight.stage_trend}` : undefined}
          tone={insight.stage ? STAGE_TONE[insight.stage] : undefined} />
      </dl>

      {insight.stage_paths.length > 0 && (
        <div className="space-y-1.5">
          <div className="text-2xs text-ink-3">구매 단계 근거</div>
          {insight.stage_paths.slice(0, compact ? 2 : 4).map((p, i) => <PathView key={i} path={p} />)}
        </div>
      )}

      {insight.products.length > 0 && (
        <div className="space-y-1.5">
          <div className="text-2xs text-ink-3">제안 제품</div>
          {insight.products.slice(0, 2).map((p) => (
            <div key={p.product} className="space-y-1">
              <div className="text-sm font-medium">{p.product}</div>
              {p.paths.slice(0, compact ? 1 : 2).map((path, i) => <PathView key={i} path={path} />)}
            </div>
          ))}
        </div>
      )}

      {(showAction || insight.case_articles.length > 0) && <div className="border-s-2 border-brand-100 ps-3">
        {showAction && <>
          <div className="text-2xs text-ink-3 mb-1">접근 방식</div>
          <div className="text-sm leading-6">{insight.next_action}</div>
        </>}
        {insight.case_articles.length > 0 && <div className="text-2xs text-ink-3 mt-2">같은 업종 사례 글: {insight.case_articles.map((a) => `「${a.title}」`).join(", ")}</div>}
      </div>}

      {account && (
        <div>
          <div className="flex items-center justify-between mb-1.5"><span className="text-2xs text-ink-3">{account.account} 구매 위원회</span>
            {account.committee_complete ? <Badge tone="good">핵심 역할 갖춤</Badge> : <Badge tone="warn">핵심 역할 부족</Badge>}</div>
          <CommitteeChips account={account} />
          {account.action && <div className="text-xs text-ink-2 mt-2 leading-5">{account.action}</div>}
        </div>
      )}
    </div>
  );
}

function Fact({ k, v, sub, tone }: { k: string; v: string; sub?: string; tone?: Tone }) {
  return (
    <div className="min-w-0 py-2.5 sm:px-3 sm:first:ps-0">
      <dt className="text-2xs text-ink-3">{k}</dt>
      <dd className="mt-0.5 break-words">
        {tone ? <Badge tone={tone}>{v}</Badge> : <span className="text-sm font-semibold">{v}</span>}
        {sub && <span className="mt-1 block text-2xs leading-4 text-ink-3">{sub}</span>}
      </dd>
    </div>
  );
}
