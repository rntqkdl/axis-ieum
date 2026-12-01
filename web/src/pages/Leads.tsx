import { useEffect, useMemo, useRef, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import {
  Badge, Button, DrawerBody, DrawerHeader, DrawerHeaderTitle, OverlayDrawer, ToggleButton, useRestoreFocusSource, useRestoreFocusTarget,
} from "@fluentui/react-components";
import clsx from "clsx";
import { CheckCircle2, ChevronRight, X } from "lucide-react";
import { InsightPanel } from "../components/Insight";
import { Empty, ErrorNote, Loading, PageHeader, fmtDate, useToast } from "../components/ui";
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
}

const queueColumns = "md:grid-cols-[6rem_minmax(0,1fr)_minmax(0,1.3fr)_1rem] xl:grid-cols-[7rem_minmax(0,1fr)_minmax(0,1.3fr)_6.5rem_1rem]";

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
  const [notes, setNotes] = useState(() => new Map<string, string>());
  const queueHeading = useRef<HTMLHeadingElement>(null);
  const restoreFocusSource = useRestoreFocusSource();
  const restoreFocusTarget = useRestoreFocusTarget();
  const act = useAction<{ note: string }>();
  const toast = useToast();
  const { asOf } = useAsOf();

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
  const selection = selected?.view === view ? views.all.find((lead) => lead.email === selected.email) : undefined;

  if (isLoading) return <Loading />;
  if (error || !data) return <ErrorNote error={error} />;

  const realClosed = views.closed.filter((lead) => !lead.simulated);
  const simulatedCount = views.closed.length - realClosed.length;
  const onTimeRate = realClosed.length
    ? `${Math.round((realClosed.filter((lead) => lead.sla === "met").length / realClosed.length) * 100)}%`
    : "—";
  const priorityCounts = new Map<number, number>();
  for (const lead of data) priorityCounts.set(lead.priority, (priorityCounts.get(lead.priority) ?? 0) + 1);

  const selectView = (next: View) => {
    if (next === view) return;
    setSelected(null);
    setSearchParams(next === "open" ? {} : { view: next });
  };

  const openLead = (email: string) => {
    act.reset();
    setSelected({ email, view });
  };

  const closeLead = () => {
    if (!act.isPending) setSelected(null);
  };

  const updateNote = (email: string, text: string) => {
    setNotes((previous) => {
      const next = new Map(previous);
      if (text) next.set(email, text);
      else next.delete(email);
      return next;
    });
  };

  const recordContact = (lead: Lead) => {
    if (act.isPending || lead.status !== "open") return;
    act.mutate({ path: `/api/leads/${encodeURIComponent(lead.email)}/${encodeURIComponent(lead.event_id)}/contacted`, body: { note: notes.get(lead.email) ?? "" } }, {
      onSuccess: () => {
        toast(`${lead.name}님 연락 완료 (${fmtDate(asOf)})`);
        updateNote(lead.email, "");
        if (view === "all") return;
        setSelected(null);
        requestAnimationFrame(() => queueHeading.current?.focus({ preventScroll: true }));
      },
    });
  };

  return (
    <>
      <PageHeader title="리드" />

      <div className="mb-5 flex flex-wrap items-center justify-between gap-x-5 gap-y-3">
        <div role="group" aria-label="리드 상태" className="flex min-w-0 flex-wrap items-center gap-1">
          {VIEWS.map((option) => (
            <ToggleButton key={option.value} type="button" appearance={view === option.value ? "secondary" : "subtle"}
              checked={view === option.value} className="!min-h-11 !px-2.5 whitespace-nowrap sm:!px-3 lg:!min-h-9" onClick={() => selectView(option.value)}>
              {option.label}<span className={clsx("num ml-1.5", option.value === "overdue" && views.overdue.length > 0 ? "text-bad" : "text-ink-2")}>{views[option.value].length}</span>
            </ToggleButton>
          ))}
        </div>
        <dl className="flex flex-wrap items-baseline gap-x-1.5 text-xs text-ink-2">
          <dt>기한 준수율</dt>
          <dd className="num font-semibold text-ink">{onTimeRate}</dd>
          <dd>{realClosed.length ? `실제 연락 ${realClosed.length}명` : "실제 연락 기록 없음"}{simulatedCount > 0 && ` · 데모 ${simulatedCount}명 제외`}</dd>
        </dl>
      </div>

      <section aria-labelledby="lead-queue-heading" className="min-w-0 overflow-hidden rounded-md border border-line bg-white">
        <header className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1 border-b border-line px-4 py-3.5 sm:px-5">
          <h2 id="lead-queue-heading" ref={queueHeading} tabIndex={-1} className="text-base font-semibold">
            리드 목록 <span className="num text-xs font-normal text-ink-2">{list.length}명</span>
          </h2>
          <span className="text-xs text-ink-2">우선순위 · 같은 순위는 연락 기한 순</span>
        </header>
        <details className="border-b border-line px-4 sm:px-5">
          <summary className="min-h-11 cursor-pointer py-3 text-xs font-medium text-ink-2 hover:text-ink sm:min-h-0 sm:py-2.5">우선순위와 전달 기준</summary>
          <p className="mb-3 max-w-[65ch] break-keep text-xs text-ink-2 [overflow-wrap:anywhere]">연락 요청과 영업 질문은 바로 전달합니다. 나머지는 MQL 55점 이상일 때 전달합니다. 연락 기한은 처음 전달한 날부터 7일입니다.</p>
          <dl className="mb-3 grid max-w-sm grid-cols-[auto_minmax(0,1fr)_auto] gap-x-3 gap-y-1.5 text-xs">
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
          <>
            <div aria-hidden="true" className={clsx("hidden gap-4 border-b border-line bg-canvas px-5 py-2.5 text-xs font-medium text-ink-2 md:grid", queueColumns)}>
              <span>연락 기한</span><span>연락 대상</span><span>전달 사유</span><span className="hidden xl:inline">후속 상태</span><span />
            </div>
            <ul className="divide-y divide-line/80">
              {list.map((lead) => (
                <li key={lead.email}>
                  <button type="button" {...restoreFocusTarget} aria-haspopup="dialog" onClick={(event) => {
                    event.currentTarget.focus({ preventScroll: true });
                    openLead(lead.email);
                  }}
                    className={clsx("grid min-h-16 w-full grid-cols-[minmax(0,1fr)_auto_1rem] items-start gap-x-2.5 gap-y-1.5 px-4 py-3.5 text-left transition-colors hover:bg-canvas focus-visible:outline-offset-[-3px] sm:px-5 md:items-center md:gap-4", queueColumns)}>
                    <span className="col-start-2 row-start-1 grid min-w-0 justify-items-end gap-0.5 md:col-start-auto md:row-start-auto md:justify-items-start">
                      <DeadlineStatus lead={lead} />
                      <time dateTime={lead.due_on} className="num text-xs text-ink-2">{fmtDate(lead.due_on)}</time>
                    </span>
                    <span className="col-start-1 row-start-1 min-w-0 break-keep [overflow-wrap:anywhere] md:col-start-auto md:row-start-auto">
                      <span className="block text-base font-semibold">{lead.name}</span>
                      <span className="mt-0.5 block text-xs text-ink-2">{[lead.company, lead.title].filter(Boolean).join(" · ")}</span>
                    </span>
                    <span className="col-span-2 col-start-1 row-start-2 min-w-0 break-keep text-sm [overflow-wrap:anywhere] md:col-span-1 md:col-start-auto md:row-start-auto">
                      <span className="num mr-1.5 whitespace-nowrap text-xs font-medium text-ink-2">P{lead.priority}</span>
                      {lead.reasons[0] || "사유 미기록"}
                      {lead.reasons.length > 1 && <span className="num ml-1.5 whitespace-nowrap text-xs text-ink-2">외 {lead.reasons.length - 1}건</span>}
                      <span className="mt-0.5 block text-xs text-ink-2">{lead.event_id} · 점수 {lead.card.score}</span>
                    </span>
                    <span className="hidden xl:inline">
                      <Badge appearance="tint" color={lead.status === "open" || lead.simulated ? "informative" : "success"}>
                        {lead.status === "open" ? "미연락" : lead.simulated ? "데모 연락" : "연락 완료"}
                      </Badge>
                    </span>
                    <ChevronRight aria-hidden="true" size={16} className="col-start-3 row-start-1 mt-0.5 shrink-0 justify-self-end text-ink-3 md:col-start-auto md:row-start-auto" />
                  </button>
                </li>
              ))}
            </ul>
          </>
        )}
      </section>

      <OverlayDrawer {...restoreFocusSource} open={Boolean(selection)} position="end" size="medium" className="!w-full !max-w-[100vw] sm:!w-[34rem]"
        onOpenChange={(_, next) => { if (!next.open) closeLead(); }}>
        <DrawerHeader className="border-b border-line !px-4 !py-3 sm:!px-6">
          <DrawerHeaderTitle action={<Button type="button" appearance="subtle" aria-label="리드 목록으로" title="리드 목록으로"
            className="!min-h-11 !min-w-11" icon={<X size={20} aria-hidden="true" />} disabled={act.isPending} onClick={closeLead} />}>
            리드 연락
          </DrawerHeaderTitle>
        </DrawerHeader>
        <DrawerBody className="!px-0">
          {selection && (
            <LeadPanel key={selection.email} lead={selection} note={notes.get(selection.email) ?? ""} saving={act.isPending} saveError={act.error?.message}
              onNoteChange={(text) => updateNote(selection.email, text)} onContacted={() => recordContact(selection)} />
          )}
        </DrawerBody>
      </OverlayDrawer>
    </>
  );
}

function LeadPanel({ lead, note, saving, saveError, onNoteChange, onContacted }: {
  lead: Lead;
  note: string;
  saving: boolean;
  saveError?: string;
  onNoteChange: (text: string) => void;
  onContacted: () => void;
}) {
  const c = lead.card;
  const isOpen = lead.status === "open";
  const wasOpen = useRef(isOpen);
  const recordedStatus = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (wasOpen.current && !isOpen) recordedStatus.current?.focus({ preventScroll: true });
    wasOpen.current = isOpen;
  }, [isOpen]);

  const salesQuestion = c.questions.find((question) => question.event === lead.event && question.needs_sales);
  const followUp = !salesQuestion ? c.staff_notes?.find((entry) => entry.follow_up && entry.note.trim()) : undefined;
  const contactContext = salesQuestion ? { label: "영업이 답해야 할 질문", text: salesQuestion.question }
    : followUp && { label: `후속 연락 약속 · ${fmtDate(followUp.date)}`, text: followUp.note };

  return (
    <section aria-labelledby="lead-detail-heading" className="min-w-0 divide-y divide-line bg-white" aria-busy={saving}>
      <header className="px-4 py-5 sm:px-6 sm:py-6">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="min-w-0 flex-1 basis-36">
            <h2 id="lead-detail-heading" className="break-keep text-xl font-semibold tracking-tight [overflow-wrap:anywhere]">
              <Link to={`/contacts/${encodeURIComponent(lead.email)}`} className="underline-offset-4 hover:underline">{lead.name}</Link>
            </h2>
            <p className="mt-1 break-keep text-sm text-ink-2 [overflow-wrap:anywhere]">{[lead.company, lead.title].filter(Boolean).join(" · ")}</p>
          </div>
          <span className="num text-xs font-medium text-ink-2">
            P{lead.priority}{c.tier_label && ` · ${c.tier_label}`}
          </span>
        </div>
        <dl className="mt-5 grid grid-cols-[auto_minmax(0,1fr)] items-baseline gap-x-3 gap-y-2 break-keep text-sm [overflow-wrap:anywhere]">
          <dt className="text-xs font-medium text-ink-2">연락 기한</dt>
          <dd className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5">
            <time dateTime={lead.due_on} className="num font-medium">{fmtDate(lead.due_on, true)}</time>
            <DeadlineStatus lead={lead} />
          </dd>
          <dt className="text-xs font-medium text-ink-2">전달 사유</dt>
          <dd className="break-words font-medium">{lead.reasons.join(" · ") || "사유 미기록"}</dd>
          <dt className="text-xs font-medium text-ink-2">출처 행사</dt>
          <dd className="break-words">{lead.event}</dd>
          <dt className="text-xs font-medium text-ink-2">전달일</dt>
          <dd><time dateTime={lead.created_on} className="num">{fmtDate(lead.created_on, true)}</time></dd>
        </dl>
        {c.consent_sales === true && <Badge className="mt-3" appearance="tint" color="success">영업 연락 동의</Badge>}
        {c.consent_sales === false && (
          <p className="mt-4 border-l-2 border-warn/40 pl-3 text-xs leading-5 text-warn">영업 연락 미동의 · 본인이 요청한 내용에 한해 답변합니다.</p>
        )}
      </header>

      <div className="px-4 py-5 sm:px-6">
        {isOpen && contactContext && (
          <div className="mb-4 border-l-2 border-line-strong pl-3 text-sm">
            <p className="text-xs font-medium text-ink-2">{contactContext.label}</p>
            <p className="mt-0.5 whitespace-pre-wrap break-words">{contactContext.text}</p>
          </div>
        )}
        {isOpen ? (
          <form onSubmit={(event) => {
            event.preventDefault();
            onContacted();
          }}>
            <label htmlFor="lead-contact-note" className="mb-1.5 block text-xs font-medium">연락 결과 메모 <span className="font-normal text-ink-2">(선택)</span></label>
            <div className="flex flex-col gap-2 sm:flex-row">
              <input id="lead-contact-note" className="input h-11 min-w-0 flex-1 !text-base sm:!text-sm" autoComplete="off" value={note} disabled={saving}
                onChange={(event) => onNoteChange(event.target.value)} />
              <Button type="submit" appearance="primary" className="!min-h-11 sm:self-start" disabled={saving}
                icon={<CheckCircle2 size={15} aria-hidden="true" />}>{saving ? "저장 중…" : "연락 완료 기록"}</Button>
            </div>
            {saveError && <p className="mt-2 text-sm text-bad" role="alert">{saveError}</p>}
          </form>
        ) : (
          <div ref={recordedStatus} tabIndex={-1} className="text-xs leading-5 text-ink-2">
            <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
              <span className={clsx("font-semibold", !lead.simulated && "text-good")}>{lead.simulated ? "연락 기록" : "연락 완료"}</span>
              {lead.contacted_on && <time dateTime={lead.contacted_on} className="num">{fmtDate(lead.contacted_on)}</time>}
            </div>
            {lead.note && <p className="mt-1 break-words whitespace-pre-wrap">{lead.note}</p>}
          </div>
        )}
      </div>

      <section className="space-y-3 px-4 py-5 sm:px-6">
        <h3 className="text-base font-semibold">연락 전 확인</h3>
        {c.questions.length === 0 && <p className="text-xs text-ink-2">사전 질문이 없습니다.</p>}
        {c.questions.map((q, index) => (
          <div key={index} className="border-b border-line/70 pb-3 text-sm last:border-0 last:pb-0">
            <p className="text-xs text-ink-2">{q.event}에서 물은 것</p>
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
          <p key={`survey-${index}`} className="break-words text-sm text-ink-2">
            <span className="font-medium">설문 · {s.event}</span> · 만족도 {s.satisfaction}/5 · 도입 검토 {s.adoption} · 관심 {s.wanted_topic ?? "—"}{s.wants_contact && " · 연락 희망"}
          </p>
        ))}
        {c.staff_notes?.map((n, index) => (
          <div key={`note-${index}`} className="border-l-2 border-line-strong pl-3 text-sm">
            <p className="text-xs text-ink-2"><span className="font-medium">현장 메모</span> · {n.staff} · {fmtDate(n.date)}{n.follow_up && " · 후속 연락 약속"}</p>
            <p className="break-words whitespace-pre-wrap">{n.note}</p>
          </div>
        ))}
        {c.prior_contacts.map((contact, index) => (
          <p key={`contact-${index}`} className="break-words text-sm text-ink-2"><span className="font-medium">이전 연락</span> · {contact}</p>
        ))}
      </section>

      <details className="px-4 sm:px-6">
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
      <details className="px-4 sm:px-6">
        <summary className="min-h-11 cursor-pointer py-3 text-sm font-semibold">구매 맥락과 제안</summary>
        <div className="pb-4 [&_.rounded-lg]:rounded-none [&_.rounded-lg]:border-0 [&_.rounded-lg]:bg-transparent [&_.rounded-lg]:p-0 [&_.grid-cols-3]:grid-cols-1 sm:[&_.grid-cols-3]:grid-cols-3">
          <InsightPanel insight={lead.insight} account={lead.account_insight} compact />
        </div>
      </details>
    </section>
  );
}
