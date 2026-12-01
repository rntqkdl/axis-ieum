const REQUEST_LABELS = {
  quote: "견적 요청",
  brochure: "소개·자료 요청",
  meeting: "미팅·상담 요청",
};

export type DetectedRequestKind = keyof typeof REQUEST_LABELS;

export function DetectedRequest({ kind, evidence }: { kind?: DetectedRequestKind | null; evidence?: string | null }) {
  const label = kind ? REQUEST_LABELS[kind] : undefined;
  if (!label) return null;
  return (
    <div className="mt-2 border-l-2 border-line-strong pl-3 text-xs leading-5 text-ink-2">
      <p>메모에서 감지한 요청 <span className="ml-1 font-medium text-ink">{label}</span></p>
      {evidence && <p className="mt-0.5 break-words">“{evidence}”</p>}
    </div>
  );
}
