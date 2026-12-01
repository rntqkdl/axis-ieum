import { createContext, useCallback, useContext, useId, type ReactNode, type Ref } from "react";
import {
  Badge as FluentBadge, MessageBar, MessageBarBody, MessageBarTitle, Spinner,
  Toast, Toaster, ToastTitle, ToggleButton, useToastController, type BadgeProps,
} from "@fluentui/react-components";
import clsx from "clsx";
import { ArrowRight, CheckCircle2, Info, TriangleAlert } from "lucide-react";
import type { Level } from "../lib/api";

export function PageHeader({ title, description, actions }: {
  title: string; description?: ReactNode; actions?: ReactNode;
}) {
  return (
    <div className="mb-6 flex flex-wrap items-end justify-between gap-x-6 gap-y-3 lg:mb-8">
      <div className="min-w-0 flex-[1_1_21rem]">
        <h1 className="page-title">{title}</h1>
        {description && <p className="mt-2 max-w-[50ch] text-sm text-ink-2 [overflow-wrap:anywhere] [word-break:keep-all]">{description}</p>}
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
        <header className="flex flex-wrap items-start justify-between gap-x-4 gap-y-2 px-4 pb-3 pt-5 sm:px-6 sm:pt-6">
          <div className="min-w-0 flex-1 basis-32">
            {title && <h2 className="section-title">{title}</h2>}
            {description && <p className="mt-1 text-xs text-ink-3 [overflow-wrap:anywhere] [word-break:keep-all]">{description}</p>}
          </div>
          {actions && <div className="flex min-w-0 flex-wrap items-center gap-2">{actions}</div>}
        </header>
      )}
      <div className={clsx(pad && "px-4 pb-5 sm:px-6 sm:pb-6", !title && !actions && pad && "pt-5 sm:pt-6")}>{children}</div>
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
              met === undefined ? "" : met ? (emphasis ? "text-good-bg" : "text-good") : (emphasis ? "text-warn-bg" : "text-warn"))}>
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
  neutral: "subtle", brand: "brand", good: "success", warn: "warning",
  bad: "danger", info: "informative", dark: "important",
} satisfies Record<string, BadgeProps["color"]>;
export type Tone = keyof typeof TONES;

export function Badge({ children, tone = "neutral", className, dot }: {
  children: ReactNode; tone?: Tone; className?: string; dot?: boolean;
}) {
  return (
    <FluentBadge shape="rounded" color={TONES[tone]} appearance={tone === "dark" ? "filled" : "tint"}
      className={clsx("whitespace-nowrap", className)}
      icon={dot ? <span aria-hidden="true" className="size-1.5 rounded-full bg-current" /> : undefined}>
      {children}
    </FluentBadge>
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
      className={clsx("inline-flex max-w-full flex-wrap items-center gap-1", className)}>
      {options.map((o) => (
        <ToggleButton key={o.value} type="button" checked={value === o.value} onClick={() => onChange(o.value)}
          appearance="subtle" isAccessible className="!min-h-11 !min-w-0 max-w-full !whitespace-normal !text-left [word-break:keep-all] sm:!min-h-9">
          {o.label}
          {o.count !== undefined && <span className="num ml-1.5">{o.count}</span>}
        </ToggleButton>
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

export function TableScroll({ label, children, className }: { label: string; children: ReactNode; className?: string }) {
  return (
    <div role="region" aria-label={label} tabIndex={0}
      className={clsx("max-w-full overflow-x-auto scroll-thin focus-visible:outline-offset-[-2px]", className)}>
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
  return <div className="flex justify-center py-16"><Spinner label={label} size="small" /></div>;
}

export function ErrorNote({ error }: { error: unknown }) {
  return <Callout tone="bad">{String((error as Error)?.message ?? error ?? "정보를 불러오지 못했습니다.")}</Callout>;
}

const MESSAGE_INTENT = { info: "info", warn: "warning", bad: "error", good: "success" } as const;

export function Callout({ tone = "info", title, children }: { tone?: "info" | "warn" | "bad" | "good"; title?: ReactNode; children: ReactNode }) {
  return (
    <MessageBar intent={MESSAGE_INTENT[tone]} layout="multiline">
      <MessageBarBody>
        {title && <MessageBarTitle>{title}</MessageBarTitle>}
        {children}
      </MessageBarBody>
    </MessageBar>
  );
}

export function ScoreBar({ score, compact }: { score: number; compact?: boolean }) {
  const tone = score >= 55 ? "bg-brand" : score >= 35 ? "bg-brand-100" : "bg-ink-4";
  return (
    <div className="flex items-center gap-2">
      <span className={clsx("num font-semibold", compact ? "text-xs w-6" : "text-sm w-7")}>{score}</span>
      <div className={clsx("rounded-full bg-subtle overflow-hidden", compact ? "w-14 h-1" : "w-20 h-1.5")}>
        <div className={clsx("h-full rounded-full", tone)} style={{ width: `${Math.min(100, score)}%` }} />
      </div>
    </div>
  );
}

/** 고객 우선순위 P1~P5 (현장·메일 요청 > 설문 연락 희망 > 도입 긍정 > 구체적 질문 > 재참석·의사결정자). */
export function TierBadge({ tier, label }: { tier: number | null | undefined; label?: string | null }) {
  if (!tier) return <span className="text-2xs text-ink-4">-</span>;
  const tone = tier === 1 ? "brand" : "neutral";
  return <Badge tone={tone}>P{tier}{label && <span className="ml-1">{label}</span>}</Badge>;
}

export function Avatar({ name, size = 32 }: { name: string; size?: number }) {
  return (
    <div className="rounded-full bg-brand-50 text-info font-semibold flex items-center justify-center shrink-0 ring-1 ring-brand-100"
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
  const toasterId = useId();
  const { dispatchToast } = useToastController(toasterId);
  const push = useCallback((msg: string, tone: "good" | "bad" = "good") => {
    dispatchToast(<Toast><ToastTitle>{msg}</ToastTitle></Toast>, {
      intent: tone === "good" ? "success" : "error",
    });
  }, [dispatchToast]);
  return (
    <ToastCtx.Provider value={push}>
      {children}
      <Toaster toasterId={toasterId} position="bottom-end" limit={3} />
    </ToastCtx.Provider>
  );
}

export function fmtDate(iso: string | null | undefined, withYear = false) {
  if (!iso) return "-";
  const [y, m, d] = iso.slice(0, 10).split("-");
  return withYear ? `${y}.${m}.${d}` : `${m}.${d}`;
}
export const pct = (a: number, b: number) => (b ? Math.round((a / b) * 100) : 0);
