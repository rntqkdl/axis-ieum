import { lightTheme as theme } from "../lib/theme";

type StackPart = { label: string; value: number; color: string };

export function Legend({ items }: { items: { label: string; color: string }[] }) {
  return (
    <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-ink-2">
      {items.map((i) => (
        <span key={i.label} className="inline-flex items-center gap-1.5">
          <span aria-hidden="true" className="size-2.5" style={{ background: i.color }} />{i.label}
        </span>
      ))}
    </div>
  );
}

export const MIX_COLORS = {
  explicit: theme.colorBrandBackground, inferred: theme.colorPaletteTealBorderActive, generic: theme.colorNeutralForeground3,
} as const;
export const MIX_LABELS = { explicit: "본인 신호", inferred: "직함 추정", generic: "일반 안내" } as const;
export const CONTENT_SHARE_COLORS = { attendees: theme.colorBrandBackground, articles: theme.colorPaletteTealBorderActive } as const;
const MIX_KEYS = Object.keys(MIX_COLORS) as (keyof typeof MIX_COLORS)[];

export function GoalComparison({ value, target }: { value: number; target: number }) {
  return (
    <div aria-hidden="true" className="pt-1">
      <div className="relative h-2 bg-subtle">
        <div className="h-full bg-brand" style={{ width: `${value}%` }} />
        <div className="absolute -top-0.5 h-3 w-0.5 bg-ink ring-1 ring-white"
          style={{ left: `clamp(0px, calc(${target}% - 1px), calc(100% - 2px))` }} />
      </div>
      <div className="num mt-1 flex justify-between text-xs leading-4 text-ink-2"><span>0%</span><span>100%</span></div>
    </div>
  );
}

/** 각 행사 기록에서 구분별 발송 비중. */
export function EventMix({ rows }: { rows: { id: string; label: string; sub: string; mix: Record<keyof typeof MIX_COLORS, number> }[] }) {
  return (
    <ul className="divide-y divide-line">
      {rows.map((row) => {
        const parts = MIX_KEYS.map((key) => ({ label: MIX_LABELS[key], value: row.mix[key], color: MIX_COLORS[key] }));
        const total = parts.reduce((sum, part) => sum + part.value, 0);
        return (
          <li key={row.id} className="py-3.5 first:pt-0 last:pb-0">
            <div className="flex flex-wrap items-start justify-between gap-x-3 gap-y-1">
              <div className="min-w-0 flex-1 basis-40">
                <p className="break-words text-sm font-semibold leading-5 sm:text-base">{row.label}</p>
                <p className="mt-0.5 text-xs leading-4 text-ink-2">{row.sub}</p>
              </div>
              <p className="text-sm leading-5 text-ink-2">{total > 0 ? <>전체 <span className="num font-semibold text-ink">{total}통</span></> : "발송 기록 없음"}</p>
            </div>
            {total > 0 && <div className="mt-2">
              <StackTrack parts={parts} />
              <p className="num mt-2 flex flex-wrap gap-x-3 gap-y-1 text-xs leading-4 text-ink-2">
                {parts.map((part) => (
                  <span key={part.label} className="inline-flex items-center gap-1.5">
                    <span aria-hidden="true" className="size-2" style={{ backgroundColor: part.color }} />
                    {part.label} {part.value}통{part.label === MIX_LABELS.explicit && ` (${Math.round((part.value / total) * 100)}%)`}
                  </span>
                ))}
              </p>
            </div>}
          </li>
        );
      })}
    </ul>
  );
}

export function AttendanceStages({ stages }: { stages: { label: string; count: number }[] }) {
  const base = stages[0]?.count ?? 0;
  return (
    <dl className="space-y-3">
      {stages.map((stage, index) => {
        const ratio = base ? (stage.count / base) * 100 : 0;
        return (
          <div key={stage.label} className={`relative grid min-w-0 grid-cols-[minmax(0,1fr)_auto] items-baseline gap-x-2 ${base > 0 ? "pb-3.5" : ""}`}>
            <dt className="break-words text-sm leading-5 text-ink-2">{stage.label}</dt>
            <dd className="num text-right text-sm font-semibold">{stage.count}명
              {base > 0 && index > 0 && <span className="ml-1.5 text-xs font-normal text-ink-2">{ratio.toFixed(1)}%</span>}
              {base > 0 && <div aria-hidden="true" className="absolute inset-x-0 bottom-0 h-2 overflow-hidden bg-subtle">
                <div className={`h-full ${index === 0 ? "bg-brand-100" : "bg-brand"}`} style={{ width: `${ratio}%` }} />
              </div>}
            </dd>
          </div>
        );
      })}
    </dl>
  );
}

function StackTrack({ parts }: { parts: StackPart[] }) {
  return (
    <div aria-hidden="true" className="flex h-3 overflow-hidden bg-subtle">
      {parts.filter((part) => part.value > 0).map((part) => (
        <span key={part.label} className="min-w-0 basis-0" style={{ flexGrow: part.value, backgroundColor: part.color }} />
      ))}
    </div>
  );
}

export function StackBar({ parts, unit }: { parts: StackPart[]; unit: string }) {
  return (
    <div>
      <StackTrack parts={parts} />
      <dl className="mt-2.5 grid min-w-0 gap-x-4 gap-y-1 text-xs leading-4 min-[380px]:grid-cols-[repeat(3,minmax(0,1fr))]">
        {parts.map((part) => (
          <div key={part.label} className="flex flex-wrap items-baseline gap-x-1.5 gap-y-0.5">
            <dt className="inline-flex items-center gap-1.5 text-ink-2">
              <span aria-hidden="true" className="size-2 shrink-0" style={{ backgroundColor: part.color }} />{part.label}
            </dt>
            <dd className="num shrink-0 font-semibold">{part.value}{unit}</dd>
          </div>
        ))}
      </dl>
    </div>
  );
}

/** 두 비율 비교 막대 (청중 비중 vs 글 비중). */
export function ShareCompare({ rows }: { rows: { label: string; a: number; b: number; aRaw: number; bRaw: number }[] }) {
  const max = Math.max(...rows.flatMap((r) => [r.a, r.b]), 1);
  return (
    <div className="divide-y divide-line">
      {rows.map((r) => {
        const gap = r.a - r.b;
        return (
          <div key={r.label} className="py-3 first:pt-0 last:pb-0">
            <div className="mb-2 flex items-baseline justify-between gap-3">
              <p className="min-w-0 break-words text-sm font-semibold">{r.label}</p>
              <p className={`num shrink-0 text-xs font-semibold ${gap > 10 ? "text-bad" : gap < -5 ? "text-info" : "text-ink-2"}`}>
                <span className="sr-only">비중 차이 </span>{gap > 0 ? "+" : ""}{gap.toFixed(1)}%p
              </p>
            </div>
            <div className="grid grid-cols-[minmax(0,1fr)_max-content] items-center gap-x-3 gap-y-1">
              <div aria-hidden="true" className="h-1.5 bg-subtle"><div className="h-full" style={{ width: `${(r.a / max) * 100}%`, background: CONTENT_SHARE_COLORS.attendees }} /></div>
              <p className="num whitespace-nowrap text-right text-xs text-ink-2"><span className="sr-only">참석자 </span>{r.a}% · {r.aRaw}명</p>
              <div aria-hidden="true" className="h-1.5 bg-subtle"><div className="h-full" style={{ width: `${(r.b / max) * 100}%`, background: CONTENT_SHARE_COLORS.articles }} /></div>
              <p className="num whitespace-nowrap text-right text-xs text-ink-2"><span className="sr-only">발행 글 </span>{r.b}% · {r.bRaw}편</p>
            </div>
          </div>
        );
      })}
    </div>
  );
}
