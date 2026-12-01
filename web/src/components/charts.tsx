import { lightTheme as theme } from "../lib/theme";

export function Legend({ items }: { items: { label: string; color: string }[] }) {
  return (
    <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-ink-2">
      {items.map((i) => (
        <span key={i.label} className="inline-flex items-center gap-1.5">
          <span className="w-2.5 h-2.5 rounded-[3px]" style={{ background: i.color }} />{i.label}
        </span>
      ))}
    </div>
  );
}

export const MIX_COLORS = {
  explicit: theme.colorBrandBackground, inferred: theme.colorPalettePurpleBorderActive, generic: theme.colorNeutralForeground3,
} as const;
export const MIX_LABELS = { explicit: "본인 신호", inferred: "직함 추정", generic: "일반 안내" } as const;
export const CONTENT_SHARE_COLORS = { attendees: theme.colorBrandBackground, articles: theme.colorPaletteTealBorderActive } as const;
const MIX_KEYS = Object.keys(MIX_COLORS) as (keyof typeof MIX_COLORS)[];

/** 행사별 발송 메일 구성 (본인 신호 / 직함 추정 / 일반 안내). 막대 길이는 발송 수. */
export function EventMix({ rows }: { rows: { label: string; sub: string; mix: Record<keyof typeof MIX_COLORS, number> }[] }) {
  const max = Math.max(...rows.map((r) => r.mix.explicit + r.mix.inferred + r.mix.generic), 1);
  return (
    <ul className="divide-y divide-line">
      {rows.map((r) => {
        const total = r.mix.explicit + r.mix.inferred + r.mix.generic;
        return (
          <li key={r.label} className="grid grid-cols-[minmax(0,1fr)_auto] items-start gap-x-3 gap-y-2 py-4 first:pt-0 last:pb-0">
            <div className="min-w-0"><p className="break-words text-base font-semibold leading-6">{r.label}</p><p className="mt-0.5 text-xs text-ink-2">{r.sub}</p></div>
            <p className="num text-right text-sm">
              <span className="font-semibold">{total ? `${Math.round((r.mix.explicit / total) * 100)}%` : "—"}</span>
              <span className="ml-1.5 text-ink-3">{total}통</span>
            </p>
            <div aria-hidden="true" className="col-span-2 h-2 overflow-hidden rounded bg-subtle">
              <div className="flex h-full overflow-hidden rounded" style={{ width: `${(total / max) * 100}%` }}>
                {MIX_KEYS.filter((key) => r.mix[key] > 0).map((key) => (
                  <span key={key} style={{ flex: r.mix[key], background: MIX_COLORS[key] }} />
                ))}
              </div>
            </div>
            <p className="num col-span-2 flex flex-wrap gap-x-3 gap-y-1 text-xs text-ink-2">
              {MIX_KEYS.map((key) => <span key={key}>{MIX_LABELS[key]} {r.mix[key]}</span>)}
            </p>
          </li>
        );
      })}
    </ul>
  );
}

/** 생애주기: 첫 단계(참석자) 대비 너비와 비율.
 *  영업 전달에는 MQL이 아닌 명시적 요청자도 들어가므로, 앞 단계 대비 전환율은 쓰지 않습니다. */
export function Funnel({ stages }: { stages: { label: string; count: number }[] }) {
  const top = stages[0]?.count ?? 0;
  return (
    <div className="space-y-3">
      {stages.map((s, i) => {
        const ratio = top ? (s.count / top) * 100 : 0;
        return (
          <div key={s.label} className="grid grid-cols-[minmax(4rem,0.8fr)_minmax(0,1fr)_auto] items-center gap-2 sm:gap-3">
            <div className="break-words text-sm leading-5 text-ink-2">{s.label}</div>
            <div aria-hidden="true" className="h-2 overflow-hidden rounded bg-subtle">
              <div className={i === 0 ? "h-full rounded bg-brand-100" : "h-full rounded bg-brand"}
                style={{ width: `${Math.min(100, ratio)}%` }} />
            </div>
            <div className="num text-right text-xs">
              <span className="font-semibold">{s.count}명</span>
              <span className="ml-1 text-ink-3">{top ? (i > 0 ? `${ratio.toFixed(1)}%` : "기준") : "—"}</span>
            </div>
          </div>
        );
      })}
    </div>
  );
}

/** 한 줄 구성 막대 (명시 신호 / 추정 / 일반). */
export function StackBar({ parts }: { parts: { label: string; value: number; color: string }[] }) {
  const total = parts.reduce((s, p) => s + p.value, 0) || 1;
  return (
    <div>
      <div className="flex h-2.5 rounded-full overflow-hidden gap-[2px] bg-white">
        {parts.filter((p) => p.value > 0).map((p) => <div key={p.label} style={{ width: `${(p.value / total) * 100}%`, background: p.color }} />)}
      </div>
      <div className="mt-3 flex flex-wrap gap-x-5 gap-y-2">
        {parts.map((p) => (
          <div key={p.label} className="text-xs">
            <div className="flex items-center gap-1.5 text-ink-3"><span className="w-2 h-2 rounded-[2px]" style={{ background: p.color }} />{p.label}</div>
            <div className="num font-semibold text-ink mt-0.5">{p.value}<span className="text-ink-3 font-normal ml-1">{Math.round((p.value / total) * 100)}%</span></div>
          </div>
        ))}
      </div>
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
              <div aria-hidden="true" className="h-1.5 rounded-full bg-subtle"><div className="h-full rounded-full" style={{ width: `${(r.a / max) * 100}%`, background: CONTENT_SHARE_COLORS.attendees }} /></div>
              <p className="num whitespace-nowrap text-right text-xs text-ink-2"><span className="sr-only">참석자 </span>{r.a}% · {r.aRaw}명</p>
              <div aria-hidden="true" className="h-1.5 rounded-full bg-subtle"><div className="h-full rounded-full" style={{ width: `${(r.b / max) * 100}%`, background: CONTENT_SHARE_COLORS.articles }} /></div>
              <p className="num whitespace-nowrap text-right text-xs text-ink-2"><span className="sr-only">발행 글 </span>{r.b}% · {r.bRaw}편</p>
            </div>
          </div>
        );
      })}
    </div>
  );
}
