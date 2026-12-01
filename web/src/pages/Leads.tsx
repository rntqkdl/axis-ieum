import { useEffect, useMemo, useRef, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import clsx from "clsx";
import { ArrowLeft, CheckCircle2, ChevronRight } from "lucide-react";
import { InsightPanel } from "../components/Insight";
import { Empty, ErrorNote, Loading, PageHeader, QueuePanel, Segmented, fmtDate, useToast } from "../components/ui";
import { useAction, useApi, useAsOf, type Lead } from "../lib/api";

const SLA: Record<Lead["sla"], { label: (days: number) => string; color: string }> = {
  overdue: { label: (days) => `${-days}일 지남`, color: "text-bad" },
  due_soon: { label: (days) => days === 0 ? "오늘 마감" : `${days}일 남음`, color: "text-warn" },
  on_track: { label: (days) => `${days}일 남음`, color: "text-ink-2" },
  met: { label: () => "기한 내 연락", color: "text-good" },
  late: { label: () => "기한 후 연락", color: "text-ink-2" },
};

const VIEWS = [
  { value: "open", label: "미연락" },
  { value: "overdue", label: "기한 지남" },
  { value: "due-soon", label: "2일 이내 마감" },
  { value: "closed", label: "연락 완료" },
  { value: "all", label: "전체" },
] as const;

const PRIORITIES = [
  "현장·메일 요청", "설문 연락 희망", "도입 긍정", "구체적 질문", "재참석·의사결정자",
];

type View = (typeof VIEWS)[number]["value"];

interface LeadSelection {
  email: string;
  view: View;
  detail: boolean;
}

function DeadlineStatus({ lead }: { lead: Lead }) {
  const { color, label } = SLA[lead.sla];
  return <span className={clsx("num whitespace-nowrap text-xs font-semibold", lead.simulated ? "text-ink-2" : color)}>
    {lead.simulated ? "데모 가정" : label(lead.days_left)}
  </span>;
}

export default function Leads() {
  const { data, error, isLoading } = useApi<Lead[]>("/api/leads");
  const [searchParams, setSearchParams] = useSearchParams();
  const requestedView = searchParams.get("view");
  const view = VIEWS.find((option) => option.value === requestedView)?.value ?? "open";
  const [selected, setSelected] = useState<LeadSelection | null>(null);
  const backButton = useRef<HTMLButtonElement>(null);
  const selectedRow = useRef<HTMLButtonElement>(null);
  const queueHeading = useRef<HTMLHeadingElement>(null);
  const focusDestination = useRef<"detail" | "row" | "queue" | null>(null);

  const views = useMemo(() => {
    const all = data ?? [];
    const open = all.filter((lead) => lead.status === "open");
    return {
      all,
      open,
      overdue: open.filter((lead) => lead.days_left < 0),
      "due-soon": open.filter((lead) => lead.days_left >= 0 && lead.days_left <= 2),
      closed: all.filter((lead) => lead.status !== "open"),
    };
  }, [data]);
  const list = views[view];
  const selection = selected?.view === view ? list.find((lead) => lead.email === selected.email) : undefined;
  const current = selection ?? list[0];
  const showMobileDetail = Boolean(selected?.detail && selection);

  useEffect(() => {
    const destination = focusDestination.current;
    focusDestination.current = null;
    const target = destination === "detail" ? backButton.current
      : destination === "row" ? selectedRow.current
        : destination === "queue" ? queueHeading.current : null;
    if (target?.getClientRects().length) target.focus();
  }, [selected, current?.email]);

  if (isLoading) return <Loading />;
  if (error || !data) return <ErrorNote error={error} />;

  const realClosed = views.closed.filter((lead) => !lead.simulated);
  const simulatedCount = views.closed.length - realClosed.length;
  const onTimeRate = realClosed.length
    ? `${Math.round((realClosed.filter((lead) => lead.sla === "met").length / realClosed.length) * 100)}%`
    : "—";
  const metrics = [
    { label: "기한 지남", value: views.overdue.length, unit: "명", color: views.overdue.length > 0 ? "text-bad" : "" },
    { label: "미연락", value: views.open.length, unit: "명" },
    { label: "영업 전달", value: data.length, unit: "명" },
    {
      label: "기한 준수율", value: onTimeRate,
      hint: `${realClosed.length ? `실제 연락 ${realClosed.length}명 기준` : "실제 연락 기록 없음"}${simulatedCount ? ` · 데모 ${simulatedCount}명 제외` : ""}`,
    },
  ];
  const priorityCounts = new Map<number, number>();
  for (const lead of data) priorityCounts.set(lead.priority, (priorityCounts.get(lead.priority) ?? 0) + 1);

  const selectView = (next: View) => {
    if (next === view) return;
    setSelected(null);
    setSearchParams(next === "open" ? {} : { view: next });
  };

  const openLead = (email: string) => {
    if (!showMobileDetail) focusDestination.current = "detail";
    setSelected({ email, view, detail: true });
  };

  const returnToQueue = () => {
    focusDestination.current = "row";
    setSelected((item) => item && { ...item, detail: false });
  };

  const onContacted = () => {
    if (view === "all" || view === "closed") return;
    if (!selected?.detail) {
      queueHeading.current?.focus({ preventScroll: true });
      return;
    }
    focusDestination.current = "queue";
    setSelected(null);
  };

  return (
    <>
      <PageHeader title="리드" />

      <div className={clsx(showMobileDetail && "hidden xl:block")}>
        <dl aria-label="리드 현황" className="mb-5 grid grid-cols-2 gap-px overflow-hidden rounded-md border border-line bg-line lg:grid-cols-4">
          {metrics.map(({ label, value, unit, hint, color }) => (
            <div key={label} className="min-w-0 bg-white px-3.5 py-3 sm:px-4">
              <dt className="text-xs font-medium text-ink-2">{label}</dt>
              <dd className="mt-1 flex items-baseline gap-1">
                <span className={clsx("num text-[26px] font-semibold leading-8 tracking-tight", color)}>{value}</span>
                {unit && <span className="text-xs text-ink-2">{unit}</span>}
              </dd>
              {hint && <dd className="mt-1 text-xs text-ink-2">{hint}</dd>}
            </div>
          ))}
        </dl>
        <div className="mb-4">
          <Segmented<View> label="리드 상태" className="w-full" value={view} onChange={selectView}
            options={VIEWS.map((option) => ({ ...option, count: views[option.value].length }))} />
        </div>
      </div>

      <div className={clsx("grid items-start gap-4", current && "xl:grid-cols-[minmax(0,1.06fr)_minmax(0,1fr)]")}>
        <QueuePanel title="리드 목록" count={`${list.length}명`} caption="우선순위 · 연락 기한 순"
          headingRef={queueHeading} className={clsx(showMobileDetail && "hidden xl:block")}>
          <details className="border-b border-line px-4">
            <summary className="min-h-11 cursor-pointer py-3 text-xs font-medium text-ink-2 hover:text-ink xl:min-h-0 xl:py-2.5">우선순위와 전달 기준</summary>
            <p className="mb-3 text-xs leading-5 text-ink-2">연락 요청과 영업 질문은 바로 전달합니다. 나머지는 MQL 55점 이상일 때 전달합니다. 연락 기한은 처음 전달한 날부터 7일입니다.</p>
            <dl className="mb-3 grid grid-cols-[auto_minmax(0,1fr)_auto] gap-x-3 gap-y-1.5 text-xs">
              {PRIORITIES.map((label, index) => {
                const priority = index + 1;
                return (
                  <div key={label} className="contents">
                    <dt className="num font-medium">P{priority}</dt>
                    <dd className="text-ink-2">{label}</dd>
                    <dd className="num text-right text-ink-2">{priorityCounts.get(priority) ?? 0}명</dd>
                  </div>
                );
              })}
            </dl>
          </details>
          {list.length === 0 ? <Empty title={view === "due-soon" ? "2일 이내 마감되는 리드가 없습니다" : "해당하는 리드가 없습니다"} /> : (
            <ul className="divide-y divide-line/80 scroll-thin xl:max-h-[max(26rem,calc(100dvh-19rem))] xl:overflow-y-auto">
              {list.map((lead) => {
                const active = current?.email === lead.email;
                return (
                  <li key={lead.email}>
                    <button type="button" aria-pressed={active} ref={active ? selectedRow : undefined} onClick={() => openLead(lead.email)}
                      className={clsx("group grid min-h-12 w-full grid-cols-[minmax(0,1fr)_auto] gap-3 border-l-2 px-3.5 py-3 text-left transition-colors focus-visible:outline-offset-[-3px] sm:px-4",
                        active ? "border-l-brand bg-brand-50/65" : "border-l-transparent hover:bg-canvas/70")}>
                      <span className="min-w-0">
                        <span className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5">
                          <span className="text-sm font-semibold">{lead.name}</span>
                          <span className="num text-xs font-medium text-ink-2">P{lead.priority}</span>
                        </span>
                        <span className="mt-0.5 block break-words text-sm">
                          {lead.reasons[0] || "사유 미기록"}
                          {lead.reasons.length > 1 && <span className="num ml-1.5 text-xs text-ink-2">외 {lead.reasons.length - 1}건</span>}
                        </span>
                        <span className="mt-1 block break-words text-xs text-ink-2">
                          {[lead.company, lead.title, lead.event_id, `점수 ${lead.card.score}`].filter(Boolean).join(" · ")}
                        </span>
                      </span>
                      <span className="flex items-start gap-2 whitespace-nowrap">
                        <span className="grid justify-items-end gap-0.5">
                          <DeadlineStatus lead={lead} />
                          <time dateTime={lead.due_on} className="num text-xs text-ink-2">{fmtDate(lead.due_on)}</time>
                        </span>
                        <ChevronRight aria-hidden="true" size={15} className="mt-0.5 hidden shrink-0 text-ink-3 group-aria-pressed:text-brand sm:block" />
                      </span>
                    </button>
                  </li>
                );
              })}
            </ul>
          )}
        </QueuePanel>
        {current && (
          <div className={clsx("min-w-0", !showMobileDetail && "hidden xl:block")}>
            <button type="button" ref={backButton} onClick={returnToQueue}
              className="mb-3 inline-flex min-h-11 items-center gap-2 px-1 text-sm font-medium text-ink-2 hover:text-ink xl:hidden">
              <ArrowLeft size={16} aria-hidden="true" />리드 목록으로
            </button>
            <LeadPanel key={current.email} lead={current} onContacted={onContacted} />
          </div>
        )}
      </div>
    </>
  );
}

function LeadPanel({ lead, onContacted }: { lead: Lead; onContacted: () => void }) {
  const [note, setNote] = useState("");
  const act = useAction<{ note: string }>();
  const toast = useToast();
  const { asOf } = useAsOf();
  const c = lead.card;
  const salesQuestion = c.questions.find((question) => question.event === lead.event && question.needs_sales);
  const followUp = !salesQuestion ? c.staff_notes?.find((entry) => entry.follow_up && entry.note.trim()) : undefined;
  const contactContext = salesQuestion ? { label: "영업이 답해야 할 질문", text: salesQuestion.question }
    : followUp && { label: `후속 연락 약속 · ${fmtDate(followUp.date)}`, text: followUp.note };

  return (
    <section aria-labelledby="lead-detail-heading" className="min-w-0 divide-y divide-line rounded-md border border-line bg-white">
      <header className="px-4 py-4 sm:px-5">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="min-w-0">
            <h2 id="lead-detail-heading" className="break-words text-lg font-semibold leading-6 tracking-tight">
              <Link to={`/contacts/${encodeURIComponent(lead.email)}`} className="underline-offset-4 hover:underline">{lead.name}</Link>
            </h2>
            <p className="mt-1 break-words text-xs text-ink-2">{[lead.company, lead.title].filter(Boolean).join(" · ")}</p>
          </div>
          <span className="num text-xs font-medium text-ink-2">
            P{lead.priority}{c.tier_label && ` · ${c.tier_label}`}
          </span>
        </div>
        <dl className="mt-4 grid grid-cols-[auto_minmax(0,1fr)] items-baseline gap-x-3 gap-y-2 text-xs">
          <dt className="font-medium text-ink-2">연락 기한</dt>
          <dd className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5">
            <time dateTime={lead.due_on} className="num font-medium">{fmtDate(lead.due_on, true)}</time>
            <DeadlineStatus lead={lead} />
          </dd>
          <dt className="font-medium text-ink-2">전달 사유</dt>
          <dd className="break-words font-medium">{lead.reasons.join(" · ") || "사유 미기록"}</dd>
          <dt className="font-medium text-ink-2">출처 행사</dt>
          <dd className="break-words">{lead.event}</dd>
          <dt className="font-medium text-ink-2">전달일</dt>
          <dd><time dateTime={lead.created_on} className="num">{fmtDate(lead.created_on, true)}</time></dd>
        </dl>
        {c.consent_sales === true && <p className="mt-3 text-xs text-ink-2">영업 연락 동의</p>}
        {c.consent_sales === false && (
          <p className="mt-4 border-l-2 border-warn/40 pl-3 text-xs leading-5 text-warn">영업 연락 미동의 · 본인이 요청한 내용에 한해 답변합니다.</p>
        )}
      </header>

      <div className="px-4 py-4 sm:px-5">
        {lead.status === "open" && contactContext && (
          <div className="mb-3 border-l-2 border-line-strong pl-3 text-sm leading-5">
            <p className="text-xs font-medium text-ink-2">{contactContext.label}</p>
            <p className="mt-0.5 whitespace-pre-wrap break-words">{contactContext.text}</p>
          </div>
        )}
        {lead.status === "open" ? (
          <form onSubmit={(event) => {
            event.preventDefault();
            if (act.isPending) return;
            act.mutateAsync({ path: `/api/leads/${encodeURIComponent(lead.email)}/${lead.event_id}/contacted`, body: { note } }).then(
              () => { toast(`${lead.name}님 연락 완료 (${fmtDate(asOf)})`); onContacted(); },
              (error) => toast(String(error.message), "bad"),
            );
          }}>
            <label htmlFor="lead-contact-note" className="mb-1.5 block text-xs font-medium">연락 결과 메모 <span className="font-normal text-ink-2">(선택)</span></label>
            <div className="flex flex-col gap-2 sm:flex-row">
              <input id="lead-contact-note" className="input h-11 min-w-0 flex-1 xl:h-9" value={note} onChange={(event) => setNote(event.target.value)} />
              <button type="submit" className="btn-primary h-11 sm:self-start xl:h-9" disabled={act.isPending}>
                <CheckCircle2 size={15} aria-hidden="true" />{act.isPending ? "저장 중" : "연락 완료"}
              </button>
            </div>
          </form>
        ) : (
          <div className="text-xs leading-5 text-ink-2">
            <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
              <span className={clsx("font-semibold", !lead.simulated && "text-good")}>{lead.simulated ? "연락 기록" : "연락 완료"}</span>
              {lead.contacted_on && <time dateTime={lead.contacted_on} className="num">{fmtDate(lead.contacted_on)}</time>}
            </div>
            {lead.note && <p className="mt-1 break-words whitespace-pre-wrap">{lead.note}</p>}
          </div>
        )}
      </div>

      <section className="space-y-3 px-4 py-4 sm:px-5">
        <h3 className="text-sm font-semibold">연락 전 확인</h3>
        {c.questions.length === 0 && <p className="text-xs text-ink-2">사전 질문이 없습니다.</p>}
        {c.questions.map((q, index) => (
          <div key={index} className="border-b border-line/70 pb-3 text-xs leading-5 last:border-0 last:pb-0">
            <p className="text-ink-2">{q.event}에서 물은 것</p>
            <p className="mt-0.5 break-words font-medium">{q.question}</p>
            {q.needs_sales && <p className="mt-2 border-l-2 border-warn/40 pl-3 text-ink-2">
              <span className="font-medium text-warn">영업이 답해야 할 질문</span> · {q.sales_reason}<br />
              감사 메일에서 담당자 연락을 안내했습니다. {q.reference && `참고 정보 · ${q.reference}`}
            </p>}
            {q.answer && <p className="mt-1 break-words text-ink-2"><span className="font-medium">이미 보낸 답변</span> · {q.answer}</p>}
            {!!q.next_articles?.length && <p className="mt-1 break-words text-ink-2"><span className="font-medium">함께 보낼 글</span> · {q.next_articles.map((title) => `「${title}」`).join(", ")}</p>}
          </div>
        ))}
        {c.surveys.map((s, index) => (
          <p key={`survey-${index}`} className="break-words text-xs leading-5 text-ink-2">
            <span className="font-medium">설문 · {s.event}</span> · 만족도 {s.satisfaction}/5 · 도입 검토 {s.adoption} · 관심 {s.wanted_topic ?? "—"}{s.wants_contact && " · 연락 희망"}
          </p>
        ))}
        {c.staff_notes?.map((n, index) => (
          <div key={`note-${index}`} className="border-l-2 border-line-strong pl-3 text-xs leading-5">
            <p className="text-ink-2"><span className="font-medium">현장 메모</span> · {n.staff} · {fmtDate(n.date)}{n.follow_up && " · 후속 연락 약속"}</p>
            <p className="break-words whitespace-pre-wrap">{n.note}</p>
          </div>
        ))}
        {c.prior_contacts.map((contact, index) => (
          <p key={`contact-${index}`} className="break-words text-xs leading-5 text-ink-2"><span className="font-medium">이전 연락</span> · {contact}</p>
        ))}
      </section>

      <details className="px-4 sm:px-5">
        <summary className="min-h-11 cursor-pointer py-3 text-sm font-semibold">리드 점수 근거
          <span className="num ml-1.5 text-xs font-normal text-ink-2">적합도 {c.fit} + 관여도 {c.engagement} = {c.score}</span>
        </summary>
        <ul className="mb-4 space-y-1.5 text-xs">
          {c.signals.map((signal, index) => (
            <li key={index} className="flex justify-between gap-3">
              <span>{signal.label}</span>
              <span className="num shrink-0 text-ink-2">{signal.kind === "trigger" ? "즉시 전달" : `+${signal.points}`}</span>
            </li>
          ))}
        </ul>
      </details>
      <details className="px-4 sm:px-5">
        <summary className="min-h-11 cursor-pointer py-3 text-sm font-semibold">구매 맥락과 제안</summary>
        <div className="pb-4 [&_.rounded-lg]:rounded-none [&_.rounded-lg]:border-0 [&_.rounded-lg]:bg-transparent [&_.rounded-lg]:p-0 [&_.grid-cols-3]:grid-cols-1 sm:[&_.grid-cols-3]:grid-cols-3">
          <InsightPanel insight={lead.insight} account={lead.account_insight} compact />
        </div>
      </details>
    </section>
  );
}
