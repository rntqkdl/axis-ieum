const REQUEST_LABELS = {
  quote: "견적 요청",
  brochure: "소개·자료 요청",
  meeting: "미팅·상담 요청",
};

export type DetectedRequestKind = keyof typeof REQUEST_LABELS;

export function DetectedRequest({ kind, evidence, promised, source }: {
  kind?: DetectedRequestKind | null; evidence?: string | null; promised?: boolean; source?: string;
}) {
  const label = kind ? REQUEST_LABELS[kind] : promised ? "연락 약속" : undefined;
  if (!label) return null;
  return (
    <dl className="mt-2 grid gap-1 border-s-2 border-brand/55 bg-canvas/55 px-3 py-2 text-xs leading-5 text-ink-2">
      <div className="flex min-w-0 flex-wrap items-baseline gap-x-2">
        <dt>{source ?? "메모에서 감지한 요청"}</dt>
        <dd className="font-semibold text-ink">{label}{kind && promised && " · 연락 약속"}</dd>
      </div>
      {evidence && <div className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-2">
        <dt>근거 문구</dt><dd className="min-w-0 break-words">“{evidence}”</dd>
      </div>}
    </dl>
  );
}
