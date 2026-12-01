import { createContext, useCallback, useContext, useId, useState, type ReactNode, type Ref } from "react";
import clsx from "clsx";
import { ArrowRight, CheckCircle2, Info, Loader2, TriangleAlert, XCircle } from "lucide-react";
import type { Level } from "../lib/api";

export function PageHeader({ title, description, actions, eyebrow }: {
  title: string; description?: ReactNode; actions?: ReactNode; eyebrow?: string;
}) {
  return (
    <div className="mb-6 flex flex-col gap-3 sm:flex-row sm:flex-wrap sm:items-end sm:justify-between sm:gap-x-6">
      <div className="min-w-0 sm:flex-[1_1_24rem]">
        {eyebrow && <div className="mb-2 text-xs font-medium text-ink-3">{eyebrow}</div>}
        <h1 className="text-[26px] font-semibold leading-tight tracking-[-0.025em] sm:text-[30px]">{title}</h1>
        {description && <p className="mt-2 max-w-3xl text-base leading-6 text-ink-2">{description}</p>}
      </div>
      {actions && <div className="flex min-w-0 flex-wrap items-center gap-2">{actions}</div>}
    </div>
  );
}

export function Card({ title, description, actions, children, className, pad = true }: {
  title?: ReactNode; description?: ReactNode; actions?: ReactNode; children: ReactNode; className?: string; pad?: boolean;
}) {
  return (
    <section className={clsx("card", className)}>
      {(title || actions) && (
        <header className="flex flex-wrap items-start justify-between gap-x-4 gap-y-2 px-4 pb-3 pt-4 sm:px-5">
          <div className="min-w-0 flex-1 basis-32">
            {title && <h2 className="text-base font-semibold tracking-[-0.01em]">{title}</h2>}
            {description && <p className="mt-1 text-xs text-ink-3">{description}</p>}
          </div>
          {actions && <div className="flex min-w-0 flex-wrap items-center gap-2">{actions}</div>}
        </header>
      )}
      <div className={clsx(pad && "px-4 pb-4 sm:px-5 sm:pb-5", !title && !actions && pad && "pt-4 sm:pt-5")}>{children}</div>
    </section>
  );
}

/** 지표 타일. 비교 기준은 '도입 전'이 아니라 운영 목표입니다(target). met이 false면 목표 미달로 표시합니다. */
export function Metric({ label, value, unit, target, met, hint, emphasis, contained = true }: {
  label: string; value: ReactNode; unit?: string; target?: ReactNode; met?: boolean; hint?: ReactNode;
  emphasis?: boolean; contained?: boolean;
}) {
  return (
    <div className={clsx("min-w-0 bg-white px-4 py-4 sm:px-5", contained && "card", emphasis && "bg-night border-night text-white")}>
      <div className={clsx("text-xs font-medium", emphasis ? "text-white/60" : "text-ink-3")}>{label}</div>
      <div className="mt-1.5 flex flex-wrap items-baseline gap-x-1">
        <span className="num text-[28px] leading-8 font-semibold tracking-[-0.03em]">{value}</span>
        {unit && <span className={clsx("text-sm", emphasis ? "text-white/60" : "text-ink-3")}>{unit}</span>}
      </div>
      {(target !== undefined || hint) && (
        <div className={clsx("mt-1.5 flex flex-wrap items-center gap-1.5 text-xs", emphasis ? "text-white/70" : "text-ink-3")}>
          {target !== undefined && (
            <span className={clsx("inline-flex items-center gap-1 font-medium",
              met === undefined ? "" : met ? (emphasis ? "text-[#8FD3A8]" : "text-good") : (emphasis ? "text-[#F2B880]" : "text-warn"))}>
              {met !== undefined && (met ? <CheckCircle2 size={12} /> : <TriangleAlert size={12} />)}
              목표 <span className="num">{target}</span>
            </span>
          )}
          {target !== undefined && hint && <span className="mx-0.5">·</span>}
          {hint}
        </div>
      )}
    </div>
  );
}

/** 지표 묶음 제목. 집계 범위를 항상 같이 적습니다 (예: 3분기 누적 · 기준일 9.30). */
export function MetricGroup({ title, scope, children, cols }: { title: string; scope?: string; children: ReactNode; cols: 2 | 3 }) {
  return (
    <section className="flex min-w-0 flex-col">
      <div className="mb-2 flex flex-wrap items-baseline gap-x-2 gap-y-1">
        <h2 className="text-sm font-semibold">{title}</h2>
        {scope && <span className="text-xs text-ink-3">{scope}</span>}
      </div>
      <div className={clsx("card grid flex-1 gap-px overflow-hidden bg-line sm:grid-cols-2",
        cols === 3 && "sm:[&>*:last-child]:col-span-2 lg:grid-cols-3 lg:[&>*:last-child]:col-span-1")}>{children}</div>
    </section>
  );
}

/** 목표가 있는 지표: 현재 실적, 목표 눈금, 결과를 한곳에 표시합니다. */
export function TargetMetric({ eyebrow, label, definition, value, progress, target, targetLabel, gapText, detail,
  emphasis = false, hasData = true, contained = true }: {
  eyebrow?: string; label: string; definition: string; value: string;
  progress: number; target: number; targetLabel: string; gapText: string; detail: ReactNode;
  emphasis?: boolean; hasData?: boolean; contained?: boolean;
}) {
  const met = progress >= target;
  const progressColor = met ? (emphasis ? "bg-brand" : "bg-ink-3") : "bg-warn";
  return (
    <div className={clsx("min-w-0 bg-white", contained && "card", emphasis ? "p-5 sm:p-6" : "px-4 py-4 sm:px-5")} title={definition}>
      {eyebrow && <div className="eyebrow mb-1">{eyebrow}</div>}
      <div className={clsx("flex min-w-0 items-center gap-1.5 font-medium text-ink-2", emphasis ? "text-base" : "text-xs")}>
        <span>{label}</span><Info size={14} aria-hidden="true" className="shrink-0 text-ink-3" />
      </div>
      <div className={emphasis ? "mt-3" : "mt-2"}>
        <span className={clsx("num font-semibold", emphasis ? "text-[44px] leading-[48px]" : "text-[28px] leading-8")}>{value}</span>
      </div>
      <div aria-hidden="true" className="relative mb-2 mt-3">
        <div className={clsx("overflow-hidden rounded-full bg-line", emphasis ? "h-2" : "h-1.5")}>
          {hasData && <div className={clsx("h-full rounded-full", progressColor)} style={{ width: `${Math.max(0, Math.min(100, progress))}%` }} />}
        </div>
        <div className="absolute -bottom-1 -top-1 w-0.5 rounded bg-ink" style={{ left: `clamp(0px, calc(${target}% - 1px), calc(100% - 2px))` }} />
      </div>
      <div className="flex flex-wrap items-baseline justify-between gap-x-2 gap-y-1 text-xs">
        <span className="min-w-0 text-ink-3">{detail}</span>
        <span className="text-ink-2 shrink-0">목표 <b className="num font-semibold">{targetLabel}</b></span>
      </div>
      {hasData && gapText && <div className={clsx("mt-2 text-xs font-medium", met ? "text-good" : "text-warn")}>{gapText}</div>}
    </div>
  );
}

const TONES = {
  neutral: "bg-canvas text-ink-2 ring-line",
  brand: "bg-brand-50 text-brand ring-brand-100",
  good: "bg-good-bg text-good ring-good/15",
  warn: "bg-warn-bg text-warn ring-warn/15",
  bad: "bg-bad-bg text-bad ring-bad/15",
  info: "bg-info-bg text-info ring-info/15",
  dark: "bg-night text-white ring-night",
} as const;
export type Tone = keyof typeof TONES;

export function Badge({ children, tone = "neutral", className, dot }: {
  children: ReactNode; tone?: Tone; className?: string; dot?: boolean;
}) {
  return (
    <span className={clsx("inline-flex h-[22px] items-center gap-1 whitespace-nowrap rounded px-1.5 text-xs font-medium ring-1 ring-inset",
      TONES[tone], className)}>
      {dot && <span className="w-1.5 h-1.5 rounded-full bg-current opacity-80" />}
      {children}
    </span>
  );
}

export const LEVEL: Record<Level, { label: string; tone: Tone }> = {
  auto: { label: "자동 승인", tone: "good" },
  review: { label: "검토 필요", tone: "warn" },
  block: { label: "수정 필요", tone: "bad" },
};
export function LevelBadge({ level }: { level: Level }) {
  return <Badge tone={LEVEL[level].tone} dot>{LEVEL[level].label}</Badge>;
}

export function Segmented<T extends string>({ value, onChange, options, label, className }: {
  value: T; onChange: (v: T) => void; options: { value: T; label: string; count?: number }[];
  label?: string; className?: string;
}) {
  return (
    <div role={label ? "group" : undefined} aria-label={label}
      className={clsx("inline-flex max-w-full flex-wrap gap-0.5 border-b border-line", className)}>
      {options.map((o) => (
        <button key={o.value} type="button" aria-pressed={value === o.value} onClick={() => onChange(o.value)}
          className={clsx("inline-flex min-h-11 items-center gap-1.5 whitespace-nowrap border-b-2 px-3 text-sm font-medium transition-colors lg:min-h-10",
            value === o.value ? "border-brand text-brand" : "border-transparent text-ink-3 hover:bg-white hover:text-ink")}>
          {o.label}
          {o.count !== undefined && <span className={clsx("num", value === o.value ? "text-ink-3" : "text-ink-4")}>{o.count}</span>}
        </button>
      ))}
    </div>
  );
}

export function QueuePanel({ title, count, caption, className, headingRef, children }: {
  title: string; count?: string; caption?: string; className?: string;
  headingRef?: Ref<HTMLHeadingElement>; children: ReactNode;
}) {
  const headingId = useId();
  return (
    <section aria-labelledby={headingId} className={clsx("card min-w-0 overflow-hidden", className)}>
      <header className="flex min-h-11 flex-wrap items-baseline justify-between gap-x-3 gap-y-1 border-b border-line px-4 py-3">
        <h2 id={headingId} ref={headingRef} tabIndex={headingRef ? -1 : undefined} className="text-sm font-semibold">
          {title}{count && <span className="num ml-1.5 text-xs font-normal text-ink-2">{count}</span>}
        </h2>
        {caption && <span className="text-xs text-ink-2">{caption}</span>}
      </header>
      {children}
    </section>
  );
}

export function TableScroll({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div role="region" aria-label={label} tabIndex={0}
      className="max-w-full overflow-x-auto scroll-thin focus-visible:outline-offset-[-2px]">
      {children}
    </div>
  );
}

export function Empty({ title, children, icon }: { title: string; children?: ReactNode; icon?: ReactNode }) {
  return (
    <div className="flex flex-col items-center justify-center text-center py-14 px-6">
      <div className="w-10 h-10 rounded-full bg-canvas border border-line flex items-center justify-center text-ink-3 mb-3">
        {icon ?? <CheckCircle2 size={18} />}
      </div>
      <div className="font-semibold text-sm">{title}</div>
      {children && <div className="text-xs text-ink-3 mt-1 max-w-sm">{children}</div>}
    </div>
  );
}

export function Loading({ label = "불러오는 중" }: { label?: string }) {
  return <div className="flex items-center gap-2 text-ink-3 text-sm py-16 justify-center"><Loader2 size={16} className="animate-spin" />{label}</div>;
}

export function ErrorNote({ error }: { error: unknown }) {
  return <div className="card px-5 py-4 text-bad text-sm flex items-center gap-2"><XCircle size={16} />{String((error as Error)?.message ?? error)}</div>;
}

export function Callout({ tone = "info", title, children }: { tone?: "info" | "warn" | "bad" | "good"; title?: ReactNode; children: ReactNode }) {
  const Icon = tone === "good" ? CheckCircle2 : tone === "info" ? Info : TriangleAlert;
  return (
    <div className={clsx("rounded-lg px-3.5 py-3 text-xs leading-5 flex gap-2.5",
      { info: "bg-info-bg text-info", warn: "bg-warn-bg text-warn", bad: "bg-bad-bg text-bad", good: "bg-good-bg text-good" }[tone])}>
      <Icon size={15} className="shrink-0 mt-[1px]" />
      <div className="min-w-0">{title && <div className="font-semibold mb-0.5">{title}</div>}<div className="opacity-90">{children}</div></div>
    </div>
  );
}

export function ScoreBar({ score, compact }: { score: number; compact?: boolean }) {
  const tone = score >= 55 ? "bg-brand" : score >= 35 ? "bg-[#6C9A7E]" : "bg-ink-4";
  return (
    <div className="flex items-center gap-2">
      <span className={clsx("num font-semibold", compact ? "text-xs w-6" : "text-sm w-7")}>{score}</span>
      <div className={clsx("rounded-full bg-[#EDECE8] overflow-hidden", compact ? "w-14 h-1" : "w-20 h-1.5")}>
        <div className={clsx("h-full rounded-full", tone)} style={{ width: `${Math.min(100, score)}%` }} />
      </div>
    </div>
  );
}

/** 고객 우선순위 P1~P5 (현장·메일 요청 > 설문 연락 희망 > 도입 긍정 > 구체적 질문 > 재참석·의사결정자). */
export function TierBadge({ tier, label }: { tier: number | null | undefined; label?: string | null }) {
  if (!tier) return <span className="text-2xs text-ink-4">-</span>;
  const tone = tier === 1 ? "bg-night text-white ring-night" : tier === 2 ? "bg-[#2B3A33] text-white ring-[#2B3A33]"
    : tier === 3 ? "bg-brand-50 text-brand ring-brand-100" : "bg-canvas text-ink-2 ring-line";
  return <span className={clsx("inline-flex items-center gap-1 h-5 px-1.5 rounded-md text-2xs font-semibold ring-1 ring-inset whitespace-nowrap", tone)}>
    P{tier}{label && <span className="font-medium opacity-80">{label}</span>}</span>;
}

export function Avatar({ name, size = 32 }: { name: string; size?: number }) {
  return (
    <div className="rounded-full bg-brand-50 text-brand font-semibold flex items-center justify-center shrink-0 ring-1 ring-brand-100"
      style={{ width: size, height: size, fontSize: size * 0.38 }}>{name.slice(0, 1)}</div>
  );
}

export function LinkArrow({ children, onClick }: { children: ReactNode; onClick?: () => void }) {
  return (
    <button onClick={onClick} className="inline-flex items-center gap-1 text-xs font-medium text-brand hover:text-brand-600">
      {children}<ArrowRight size={13} />
    </button>
  );
}

// ── 토스트 ────────────────────────────────────────────────────────────
const ToastCtx = createContext<(msg: string, tone?: "good" | "bad") => void>(() => {});
export const useToast = () => useContext(ToastCtx);
export function ToastProvider({ children }: { children: ReactNode }) {
  const [items, setItems] = useState<{ id: number; msg: string; tone: "good" | "bad" }[]>([]);
  const push = useCallback((msg: string, tone: "good" | "bad" = "good") => {
    const id = Date.now() + Math.random();
    setItems((xs) => [...xs, { id, msg, tone }]);
    setTimeout(() => setItems((xs) => xs.filter((x) => x.id !== id)), 3200);
  }, []);
  return (
    <ToastCtx.Provider value={push}>
      {children}
      <div role="status" className="fixed bottom-5 right-5 z-50 flex max-w-[calc(100%-2.5rem)] flex-col gap-2">
        {items.map((t) => (
          <div key={t.id} className="flex min-w-[min(16rem,100%)] items-center gap-2 rounded-lg bg-night px-4 py-2.5 text-sm text-white shadow-pop">
            {t.tone === "good" ? <CheckCircle2 size={15} className="text-[#7FCB9B]" /> : <XCircle size={15} className="text-[#F29C93]" />}
            {t.msg}
          </div>
        ))}
      </div>
    </ToastCtx.Provider>
  );
}

export function fmtDate(iso: string | null | undefined, withYear = false) {
  if (!iso) return "-";
  const [y, m, d] = iso.slice(0, 10).split("-");
  return withYear ? `${y}.${m}.${d}` : `${m}.${d}`;
}
export const pct = (a: number, b: number) => (b ? Math.round((a / b) * 100) : 0);
