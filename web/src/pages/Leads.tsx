import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { Link, useLocation, useSearchParams } from "react-router-dom";
import {
  Button, DrawerBody, DrawerHeader, DrawerHeaderTitle, OverlayDrawer, ToggleButton,
} from "@fluentui/react-components";
import clsx from "clsx";
import { CheckCircle2, ChevronDown, ChevronRight, Network, X } from "lucide-react";
import EventFlowContext from "../components/EventFlowContext";
import { InsightPanel } from "../components/Insight";
import { Empty, ErrorNote, Loading, PageHeader, fmtDate, useToast } from "../components/ui";
import { useAction, useApi, useAsOf, type Lead, type LeadContactOutcome, type LeadQuestionMail } from "../lib/api";
import { graphHref } from "../lib/ontologyNavigation";

const SLA: Record<Lead["sla"], { label: (days: number) => string; color: string }> = {
  overdue: { label: (days) => `${-days}일 지남`, color: "text-bad" },
  due_soon: { label: (days) => days === 0 ? "기한 당일" : `${days}일 남음`, color: "text-warn" },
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

const OUTCOMES: Record<LeadContactOutcome, string> = {
  answered: "문의 답변",
  materials_sent: "자료 전달",
  meeting_scheduled: "미팅 일정 확정",
  declined: "추가 연락 희망 없음",
};
const ACTION_ICON = { size: 16, strokeWidth: 1.8, "aria-hidden": true } as const;

const REQUEST_SOURCE = { note: "현장 메모", survey: "설문 응답", question: "사전 질문", contact: "후속 연락 기록" };
const QUESTION_MAIL_STATUS: Record<LeadQuestionMail["status"], string> = {
  pending: "감사 메일 초안 · 승인 대기", approved: "감사 메일 승인 완료",
  recorded: "감사 메일 발송 기록 · 데모", skipped: "감사 메일 발송 제외",
};

type View = (typeof VIEWS)[number]["value"];

const QUEUE_HEADINGS: Record<View, string> = {
  open: "연락할 대상",
  overdue: "연락 기한이 지난 대상",
  "due-soon": "이틀 안에 연락할 대상",
  closed: "저장한 연락 기록",
  all: "전체 연락 업무",
};

type ContactDraft = { note: string; outcome: LeadContactOutcome | "" };
const EMPTY_CONTACT: ContactDraft = { note: "", outcome: "" };
const leadKey = (lead: Lead) => lead.follow_up_id === undefined ? `${lead.email}/${lead.event_id}` : `follow-up/${lead.follow_up_id}`;

function dueDateParam(value: string | null): string | null {
  if (!value || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return null;
  const date = new Date(`${value}T00:00:00Z`);
  return Number.isFinite(date.getTime()) && date.toISOString().startsWith(`${value}T`) ? value : null;
}

const queueColumns = "md:grid-cols-[minmax(0,1fr)_minmax(0,1.3fr)_6rem_1rem]";
const statusColumns = "xl:grid-cols-[minmax(0,1fr)_minmax(0,1.3fr)_6rem_5rem_1rem]";

function DeadlineStatus({ lead }: { lead: Lead }) {
  const { color, label } = SLA[lead.sla];
  return <span className={clsx("num whitespace-nowrap text-xs font-semibold", lead.simulated ? "text-ink-2" : color)}>
    {lead.simulated ? "데모 가정" : label(lead.days_left)}
  </span>;
}

export default function Leads() {
  const [searchParams, setSearchParams] = useSearchParams();
  const requestedView = searchParams.get("view");
  const eventId = searchParams.get("event") || null;
  const dueOn = dueDateParam(searchParams.get("due_on"));
  const { data, error, isLoading } = useApi<Lead[]>(eventId ? "/api/leads?event=" + encodeURIComponent(eventId) : "/api/leads");
  const { data: meta } = useApi<{ events: { id: string; name: string; date?: string }[] }>(eventId ? "/api/meta" : null, false);
  const eventInfo = meta?.events.find((item) => item.id === eventId);
  const view = VIEWS.find((option) => option.value === requestedView)?.value ?? "open";
  const selected = searchParams.get("lead");
  const [contactDrafts, setContactDrafts] = useState(() => new Map<string, ContactDraft>());
  const queueHeading = useRef<HTMLHeadingElement>(null);
  const dueDateInput = useRef<HTMLInputElement>(null);
  const drawerSurface = useRef<HTMLElement | null>(null);
  const drawerReturn = useRef<{ lead: string; focusHeading?: boolean } | null>(null);
  const setDrawerSurface = useCallback((surface: HTMLElement | null) => {
    const closingSurface = drawerSurface.current;
    drawerSurface.current = surface;
    const target = drawerReturn.current;
    if (surface || !closingSurface || !target) return;

    // The portal retains its focus trap through the exit animation.
    requestAnimationFrame(() => {
      const heading = queueHeading.current;
      if (drawerSurface.current || closingSurface.isConnected || drawerReturn.current !== target || !heading?.isConnected) return;
      drawerReturn.current = null;
      const rows = heading.closest("section")?.querySelectorAll<HTMLButtonElement>("[data-lead-row]");
      const row = target.focusHeading ? undefined : Array.from(rows ?? []).find((item) => item.dataset.leadRow === target.lead);
      (row ?? heading).focus({ preventScroll: true });
    });
  }, []);
  const act = useAction<{ note: string; outcome?: LeadContactOutcome }>();
  const toast = useToast();
  const { asOf } = useAsOf();

  const views = useMemo(() => {
    const all = (data ?? []).filter((lead) => (!dueOn || lead.due_on === dueOn) &&
      (!eventId || lead.event_id === eventId || lead.related_event_ids?.includes(eventId)));
    const open = all.filter((lead) => lead.status === "open");
    return {
      all,
      open,
      overdue: open.filter((lead) => lead.days_left < 0),
      "due-soon": open.filter((lead) => lead.days_left >= 0 && lead.days_left <= 2),
      closed: all.filter((lead) => lead.status !== "open"),
    };
  }, [data, dueOn, eventId]);
  const list = views[view];
  const selection = views.all.find((lead) => leadKey(lead) === selected);
  const showRowStatus = view === "all" || view === "closed";

  useLayoutEffect(() => {
    if (selected && drawerReturn.current?.lead !== selected) drawerReturn.current = { lead: selected };
  }, [selected]);

  if (isLoading) return <Loading />;
  if (error || !data) return <ErrorNote error={error} />;

  const closedLeads = views.closed.filter((lead) => lead.follow_up_id === undefined);
  const realClosed = closedLeads.filter((lead) => !lead.simulated);
  const simulatedCount = closedLeads.length - realClosed.length;
  const onTimeRate = realClosed.length
    ? `${Math.round((realClosed.filter((lead) => lead.sla === "met").length / realClosed.length) * 100)}%`
    : "—";
  const priorityCounts = new Map<number, number>();
  for (const lead of views.all) {
    if (lead.follow_up_id === undefined) priorityCounts.set(lead.priority, (priorityCounts.get(lead.priority) ?? 0) + 1);
  }

  const selectView = (next: View) => {
    if (next === view) return;
    setSearchParams((previous) => {
      const params = new URLSearchParams(previous);
      params.delete("lead");
      if (next === "open") params.delete("view");
      else params.set("view", next);
      return params;
    });
  };

  const clearEvent = () => {
    setSearchParams((previous) => {
      const params = new URLSearchParams(previous);
      params.delete("event");
      params.delete("lead");
      return params;
    });
  };

  const changeDueDate = (value: string) => {
    setSearchParams((previous) => {
      const params = new URLSearchParams(previous);
      params.delete("lead");
      if (value) params.set("due_on", value);
      else params.delete("due_on");
      return params;
    });
  };

  const setDrawerLead = (key?: string) => {
    setSearchParams((previous) => {
      const params = new URLSearchParams(previous);
      if (key) params.set("lead", key);
      else params.delete("lead");
      return params;
    }, { replace: true });
  };

  const openLead = (lead: Lead) => {
    act.reset();
    setDrawerLead(leadKey(lead));
  };

  const closeLead = () => {
    if (!act.isPending) setDrawerLead();
  };

  const updateContact = (key: string, change: Partial<ContactDraft>) => {
    setContactDrafts((previous) => {
      const next = new Map(previous);
      const draft = { ...(next.get(key) ?? EMPTY_CONTACT), ...change };
      if (draft.note || draft.outcome) next.set(key, draft);
      else next.delete(key);
      return next;
    });
  };

  const recordContact = (lead: Lead) => {
    if (act.isPending || lead.status !== "open") return;
    const key = leadKey(lead);
    const draft = contactDrafts.get(key) ?? EMPTY_CONTACT;
    const path = lead.follow_up_id === undefined
      ? `/api/leads/${encodeURIComponent(lead.email)}/${encodeURIComponent(lead.event_id)}/contacted`
      : `/api/leads/follow-ups/${lead.follow_up_id}/contacted`;
    act.mutate({ path, body: { note: draft.note, outcome: draft.outcome || undefined } }, {
      onSuccess: (result) => {
        const alreadyRecorded = (result as { already_recorded?: boolean }).already_recorded;
        toast(alreadyRecorded ? "이미 저장된 연락 기록이 있습니다." : `${lead.name}님 연락 완료 (${fmtDate(asOf)})`);
        updateContact(key, EMPTY_CONTACT);
        if (view === "all") return;
        drawerReturn.current = { lead: key, focusHeading: true };
        setDrawerLead();
      },
    });
  };

  return (
    <>
      <PageHeader title="리드" description="참가자의 요청과 연락 기한을 확인하고, 실제로 연락한 뒤 결과를 기록하세요." />

      {eventId && (
        <EventFlowContext eventId={eventId} eventName={eventInfo?.name} eventDate={eventInfo?.date} step="영업 연락" anchor="leads" />
      )}
      <section aria-labelledby="lead-queue-heading" className="min-w-0 border-y border-line bg-white">
        <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 border-b border-line bg-canvas px-2.5 py-2.5 sm:px-4 sm:py-3">
          <div role="group" aria-label="리드 상태" className="grid min-w-0 basis-full grid-cols-3 items-center gap-1 sm:flex sm:basis-auto sm:flex-wrap">
            {VIEWS.map((option) => (
              <ToggleButton key={option.value} type="button" appearance="subtle"
                aria-label={`${option.label} ${views[option.value].length}건`}
                checked={view === option.value}
                className={clsx("!min-h-11 !min-w-0 !rounded-none !px-1 !text-xs whitespace-nowrap sm:!px-3 sm:!text-sm lg:!min-h-9",
                  view === option.value && "!border-b-brand !bg-brand-50 !text-info")}
                onClick={() => selectView(option.value)}>
                {option.value === "due-soon" ? <><span className="sm:hidden">마감 임박</span><span className="hidden sm:inline">{option.label}</span></> : option.label}
                <span className={clsx("num ms-1 sm:ms-1.5", option.value === "overdue" && views.overdue.length > 0 ? "text-bad" : "text-ink-2")}>{views[option.value].length}</span>
              </ToggleButton>
            ))}
            {eventId && <Button type="button" appearance="subtle" className="!min-h-11 !min-w-0 !px-1 !text-xs sm:!px-3 sm:!text-sm"
              onClick={clearEvent} aria-label="행사 필터 해제" icon={<X {...ACTION_ICON} />}>
              <span className="sm:hidden">행사 해제</span><span className="hidden sm:inline">행사 필터 해제</span>
            </Button>}
          </div>
        </div>
        <header className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 px-4 pb-2 pt-4 sm:px-5">
          <div className="min-w-0">
            <h2 id="lead-queue-heading" ref={queueHeading} tabIndex={-1} className="section-title">{QUEUE_HEADINGS[view]}</h2>
            <p className="num mt-1 text-xs text-ink-2"><time dateTime={asOf}>{fmtDate(asOf, true)}</time> 기준 · {list.length}건</p>
          </div>
          <div role="group" aria-label="리드 기한 필터" className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1">
            <label htmlFor="lead-due-date" className="text-xs font-medium text-ink-2">연락 기한</label>
            <input id="lead-due-date" ref={dueDateInput} type="date" value={dueOn ?? ""} onChange={(event) => changeDueDate(event.target.value)}
              className={clsx("input num h-11 w-[8.25rem] min-w-0 max-w-full px-2 text-base sm:h-9 sm:text-sm",
                dueOn && "border-brand/40 bg-brand-50")} />
            {dueOn && <Button type="button" appearance="subtle" className="!min-h-11 !min-w-11 !px-2 sm:!min-h-9"
              onClick={() => {
                dueDateInput.current?.focus();
                changeDueDate("");
              }} aria-label="연락 기한 필터 해제" icon={<X {...ACTION_ICON} />} />}
          </div>
        </header>
        <details className="border-b border-line px-4 sm:px-5">
          <summary className="min-h-11 cursor-pointer py-3 text-xs font-medium text-ink-2 hover:text-ink sm:min-h-0 sm:py-2.5">연락 순서를 정하는 기준</summary>
          <p className="mb-3 max-w-[65ch] break-keep text-xs text-ink-2 [overflow-wrap:anywhere]">연락 요청과 영업 질문은 바로 전달합니다. 나머지는 리드 점수 55점 이상일 때 전달합니다. 우선순위가 같으면 연락 기한이 빠른 순으로 표시합니다.</p>
          <dl className="mb-3 flex flex-wrap items-baseline gap-x-1.5 text-xs text-ink-2">
            <dt>기한 준수율</dt>
            <dd className="num font-semibold text-ink">{onTimeRate}</dd>
            <dd>{realClosed.length ? `실제 연락 ${realClosed.length}명` : "실제 연락 기록 없음"}{simulatedCount > 0 && ` · 데모 ${simulatedCount}명 제외`}</dd>
          </dl>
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
        {list.length === 0 ? <Empty title={dueOn ? "선택한 기한에 해당하는 연락 업무가 없습니다" :
          view === "due-soon" ? "이틀 안에 연락할 대상이 없습니다" : view === "overdue" ? "기한이 지난 연락 업무가 없습니다" :
            view === "closed" ? "저장된 연락 기록이 없습니다" : "표시할 연락 업무가 없습니다"} /> : (
          <>
            <div aria-hidden="true" className={clsx("hidden gap-4 border-b border-line bg-canvas px-5 py-2.5 text-xs font-medium text-ink-2 md:grid", queueColumns, showRowStatus && statusColumns)}>
              <span>연락 대상 · 담당자</span><span>전달 사유</span><span className="text-right">연락 기한</span>
              {showRowStatus && <span className="hidden text-right xl:inline">연락 상태</span>}<span />
            </div>
            <ul className="divide-y divide-line/80">
              {list.map((lead) => (
                <li key={leadKey(lead)}>
                  <button type="button" data-lead-row={leadKey(lead)} aria-haspopup="dialog" onClick={() => openLead(lead)}
                    className={clsx("grid min-h-16 w-full grid-cols-[minmax(0,1fr)_auto_1rem] items-start gap-x-2.5 gap-y-1 px-3 py-3 text-left transition-colors hover:bg-canvas focus-visible:outline-offset-[-3px] sm:px-5 sm:py-3.5 md:items-center md:gap-4", queueColumns, showRowStatus && statusColumns)}>
                    <span className="col-start-1 row-start-1 min-w-0 break-keep [overflow-wrap:anywhere] md:col-start-auto md:row-start-auto">
                      <span className="block text-base font-semibold leading-5">{lead.name}</span>
                      {(lead.company || lead.title) && <span className="mt-0.5 block text-xs leading-5 text-ink-2">
                        {[lead.company, lead.title].filter(Boolean).join(" · ")}
                      </span>}
                      {(lead.assignee || lead.assignment_available) && <span className="block text-xs leading-5 text-ink-2">
                        담당 <span className={lead.assignee ? "font-medium text-ink" : undefined}>{lead.assignee || "미지정"}</span>
                      </span>}
                    </span>
                    <span className="col-span-2 col-start-1 row-start-2 min-w-0 break-keep text-sm [overflow-wrap:anywhere] md:col-span-1 md:col-start-auto md:row-start-auto">
                      <span className="num mr-1.5 whitespace-nowrap text-xs font-medium text-ink-2">P{lead.priority}</span>
                      {lead.reasons[0] || "사유 미기록"}
                      {lead.reasons.length > 1 && <span className="num ml-1.5 whitespace-nowrap text-xs text-ink-2">외 {lead.reasons.length - 1}건</span>}
                      {(lead.event_id !== eventId || lead.follow_up_id !== undefined) &&
                        <span className="mt-0.5 block text-xs text-ink-2">
                          {[
                            lead.event_id !== eventId ? lead.event_id : null,
                            lead.follow_up_id !== undefined ? "추가 요청" : null,
                          ].filter(Boolean).join(" · ")}
                        </span>}
                    </span>
                    <span className="col-start-2 row-start-1 grid min-w-0 justify-items-end gap-0.5 md:col-start-auto md:row-start-auto">
                      <DeadlineStatus lead={lead} />
                      <time dateTime={lead.due_on} className="num text-xs text-ink-2">{fmtDate(lead.due_on)}</time>
                    </span>
                    {showRowStatus && <span className="hidden text-right text-xs text-ink-2 xl:inline">
                      {lead.status === "open" ? "미연락" : lead.simulated ? "데모 연락" : "연락 완료"}
                    </span>}
                    <ChevronRight {...ACTION_ICON} className="col-start-3 row-start-1 mt-0.5 shrink-0 justify-self-end text-ink-3 md:col-start-auto md:row-start-auto" />
                  </button>
                </li>
              ))}
            </ul>
          </>
        )}
      </section>

      <OverlayDrawer ref={setDrawerSurface} open={Boolean(selection)} position="end" size="medium" className="!w-full !max-w-[100vw] !rounded-none !shadow-none sm:!w-[34rem] sm:!border-s sm:!border-line"
        onOpenChange={(_, next) => { if (!next.open) closeLead(); }}>
        <DrawerHeader className="border-b border-line !px-4 !py-2 sm:!px-6 sm:!py-3">
          <DrawerHeaderTitle heading={{ className: "!min-w-0" }} action={<Button type="button" appearance="subtle" aria-label="리드 목록으로" title="리드 목록으로"
            className="!min-h-11 !min-w-11" icon={<X {...ACTION_ICON} />} disabled={act.isPending} onClick={closeLead} />}>
            <span className="hidden sm:inline">리드 연락</span>
            <span className="block truncate text-base font-semibold sm:hidden" title={selection?.name}>{selection?.name || "리드 연락"}</span>
          </DrawerHeaderTitle>
        </DrawerHeader>
        <DrawerBody className="!px-0">
          {selection && (
            <LeadPanel key={leadKey(selection)} lead={selection} draft={contactDrafts.get(leadKey(selection)) ?? EMPTY_CONTACT}
              saving={act.isPending} saveError={act.error?.message}
              onDraftChange={(change) => updateContact(leadKey(selection), change)} onContacted={() => recordContact(selection)} />
          )}
        </DrawerBody>
      </OverlayDrawer>
    </>
  );
}

function LeadPanel({ lead, draft, saving, saveError, onDraftChange, onContacted }: {
  lead: Lead;
  draft: ContactDraft;
  saving: boolean;
  saveError?: string;
  onDraftChange: (change: Partial<ContactDraft>) => void;
  onContacted: () => void;
}) {
  const location = useLocation();
  const c = lead.card;
  const isOpen = lead.status === "open";
  const wasOpen = useRef(isOpen);
  const recordedStatus = useRef<HTMLDivElement>(null);
  const resultForm = useRef<HTMLFormElement>(null);

  useEffect(() => {
    if (wasOpen.current && !isOpen) recordedStatus.current?.focus({ preventScroll: true });
    wasOpen.current = isOpen;
  }, [isOpen]);

  const request = lead.latest_request;

  return (
    <section aria-label={`${lead.name} 연락 상세`} className="min-w-0 divide-y divide-line bg-white" aria-busy={saving}>
      <header className="bg-canvas px-4 py-4 sm:px-6 sm:py-5">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="min-w-0 flex-1 basis-36">
            <h2 className="hidden break-keep text-xl font-semibold tracking-tight [overflow-wrap:anywhere] sm:block">
              <Link to={`/contacts/${encodeURIComponent(lead.email)}`} className="underline-offset-4 hover:underline">{lead.name}</Link>
            </h2>
            <p className="break-keep text-sm text-ink-2 [overflow-wrap:anywhere] sm:mt-1">{[lead.company, lead.title].filter(Boolean).join(" · ")}</p>
            <Link to={`/contacts/${encodeURIComponent(lead.email)}`} aria-label={`${lead.name} 연락처 상세`}
              className="inline-flex min-h-11 items-center text-xs font-medium text-info underline-offset-4 hover:underline sm:hidden">연락처 상세</Link>
          </div>
          <span className="num text-xs font-medium text-ink-2">
            P{lead.priority}{c.tier_label && ` · ${c.tier_label}`}
          </span>
        </div>
        <dl className="mt-4 grid grid-cols-[auto_minmax(0,1fr)] items-baseline gap-x-3 gap-y-1.5 break-keep text-sm [overflow-wrap:anywhere]">
          <dt className="text-xs font-medium text-ink-2">연락 기한</dt>
          <dd className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5">
            <time dateTime={lead.due_on} className="num font-medium">{fmtDate(lead.due_on, true)}</time>
            <DeadlineStatus lead={lead} />
          </dd>
          <dt className="text-xs font-medium text-ink-2">전달 사유</dt>
          <dd className="break-words font-medium">{lead.reasons.join(" · ") || "사유 미기록"}</dd>
          <dt className="text-xs font-medium text-ink-2">최초 전달 행사</dt>
          <dd className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5">
            <Link to={`/programs/${encodeURIComponent(lead.event_id)}#leads`} className="min-w-0 text-info hover:underline">{lead.event}</Link>
            <span className="text-xs text-ink-2">전달일 <time dateTime={lead.created_on} className="num">{fmtDate(lead.created_on, true)}</time></span>
          </dd>
          {!request && lead.latest_request_event_id && (
            <>
              <dt className="text-xs font-medium text-ink-2">최근 요청 행사</dt>
              <dd className="break-words">
                <Link to={`/programs/${encodeURIComponent(lead.latest_request_event_id)}#leads`} className="text-info hover:underline">
                  {lead.latest_request_event ?? lead.latest_request_event_id}
                </Link>
              </dd>
            </>
          )}
        </dl>
        {c.consent_sales === true && <p className="mt-3 text-xs text-ink-2">영업 연락 동의</p>}
        {c.consent_sales === false && (
          <p className="mt-4 border-l-2 border-warn/40 pl-3 text-xs leading-5 text-warn">영업 연락 미동의 · 본인이 요청한 내용에 한해 답변합니다.</p>
        )}
        {isOpen && <Button type="button" appearance="subtle" icon={<ChevronDown {...ACTION_ICON} />} iconPosition="after"
          aria-controls="lead-contact-form" className="mt-1 !min-h-11 !px-0 !text-info sm:!hidden" onClick={() => {
            resultForm.current?.scrollIntoView?.({ block: "start" });
            resultForm.current?.focus({ preventScroll: true });
          }}>연락 결과로 이동</Button>}
      </header>

      <div className="px-4 py-5 sm:px-6">
        {request && (
          <div className="mb-4 border-l-2 border-brand pl-3 text-sm">
            <h3 className="text-sm font-semibold">{lead.follow_up_id === undefined ? "최근 연락 요청" : "추가 연락 요청"}</h3>
            <p className="mt-1 flex flex-wrap gap-x-2 text-xs text-ink-2">
              <span>{REQUEST_SOURCE[request.source]}</span>
              <Link to={`/programs/${encodeURIComponent(request.event_id)}#leads`} className="font-medium text-info hover:underline">{request.event}</Link>
              <time dateTime={request.date}>{fmtDate(request.date, true)}</time>
              {request.source_date && request.source_date !== request.date && <span>원본 {fmtDate(request.source_date, true)}</span>}
            </p>
            {request.text && <p className="mt-1 whitespace-pre-wrap break-words">{request.text}</p>}
            {request.evidence && request.evidence !== request.text && <p className="mt-1 break-words text-xs text-ink-2">
              {request.source === "survey" ? "설문 관심 주제" : "요청 문구"} · {request.evidence}
            </p>}
          </div>
        )}
        {isOpen && lead.insight.next_action && <div className="mb-4">
          <h3 className="text-xs font-medium text-ink-2">다음 연락 제안</h3>
          <p className="mt-1 break-words text-sm font-semibold leading-6">{lead.insight.next_action}</p>
          {lead.insight.action_basis && <p className="mt-1 break-words text-xs text-ink-2">근거 · {lead.insight.action_basis}</p>}
        </div>}
        {(lead.assignment_available || lead.assignee) && <LeadAssignment key={lead.assignee ?? ""} lead={lead} />}
        {isOpen ? (
          <form id="lead-contact-form" ref={resultForm} aria-label="연락 결과 기록" tabIndex={-1}
            className="scroll-mt-3 border-t border-line-strong pt-4" onSubmit={(event) => {
            event.preventDefault();
            onContacted();
          }}>
            <p className="mb-3 break-keep text-xs leading-5 text-ink-2 [overflow-wrap:anywhere]">
              직접 연락한 뒤 결과를 남기세요. 저장하면 이 업무가 연락 완료로 표시됩니다.
            </p>
            <div className="grid gap-3 sm:grid-cols-[minmax(0,0.75fr)_minmax(0,1.25fr)]">
              <label className="grid min-w-0 gap-1.5 text-xs font-medium">연락 결과
                <select className="input min-h-11 min-w-0 w-full !text-base sm:!text-sm" value={draft.outcome} disabled={saving}
                  onChange={(event) => onDraftChange({ outcome: event.target.value as ContactDraft["outcome"] })}>
                  <option value="">선택 안 함</option>
                  {Object.entries(OUTCOMES).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
                </select>
              </label>
              <label htmlFor="lead-contact-note" className="grid min-w-0 gap-1.5 text-xs font-medium">연락 메모 (선택)
                <input id="lead-contact-note" className="input h-11 min-w-0 w-full !text-base sm:!text-sm" autoComplete="off"
                  value={draft.note} disabled={saving} onChange={(event) => onDraftChange({ note: event.target.value })} />
              </label>
            </div>
            <div className="mt-3 grid sm:flex sm:justify-end">
              <Button type="submit" appearance="primary" className="!min-h-11 sm:self-start" disabled={saving}
                icon={<CheckCircle2 {...ACTION_ICON} />}>{saving ? "저장 중…" : "연락 완료 기록"}</Button>
            </div>
            {saveError && <p className="mt-2 text-sm text-bad" role="alert">{saveError}</p>}
          </form>
        ) : (
          <div ref={recordedStatus} tabIndex={-1} className="border-t border-line pt-3 text-xs leading-5 text-ink-2">
            <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
              <span className={clsx("font-semibold", !lead.simulated && "text-good")}>{lead.simulated ? "연락 기록" : "연락 완료"}</span>
              {lead.contacted_on && <time dateTime={lead.contacted_on} className="num">{fmtDate(lead.contacted_on)}</time>}
              <span className="text-ink">{lead.outcome ? OUTCOMES[lead.outcome] : "결과 미기록"}</span>
            </div>
            {lead.note && <p className="mt-1 break-words whitespace-pre-wrap">{lead.note}</p>}
          </div>
        )}
      </div>

      <section className="space-y-3 px-4 py-5 sm:px-6">
        <h3 className="text-base font-semibold">질문 · 설문 · 현장 기록</h3>
        {c.questions.length === 0 && <p className="text-xs text-ink-2">사전 질문이 없습니다.</p>}
        {c.questions.map((q, index) => (
          <div key={index} className="border-b border-line/70 pb-3 text-sm last:border-0 last:pb-0">
            <p className="text-xs text-ink-2">{q.event} 사전 질문{q.date && ` · ${fmtDate(q.date, true)}`}</p>
            <p className="mt-0.5 break-words font-medium">{q.question}</p>
            {q.needs_sales && <p className="mt-2 border-l-2 border-warn/40 pl-3 text-ink-2">
              <span className="font-medium text-warn">영업이 답해야 할 질문</span>{q.sales_reason && ` · ${q.sales_reason}`}
              {q.reference && <><br />참고 정보 · {q.reference}</>}
            </p>}
            {q.message ? <QuestionMailEvidence message={q.message} eventId={q.event_id} />
              : (q.answer || q.needs_sales) && <p className="mt-1 text-xs text-ink-2">연결된 감사 메일 기록 없음</p>}
            {q.answer && <p className="mt-1 break-words text-ink-2">
              <span className="font-medium">{q.message?.contents === "answer" ? "메일에 포함된 답변" : "답변 라이브러리 참고"}</span> · {q.answer}
            </p>}
            {!!q.next_articles?.length && <p className="mt-1 break-words text-ink-2"><span className="font-medium">함께 보낼 글</span> · {q.next_articles.map((title) => `「${title}」`).join(", ")}</p>}
          </div>
        ))}
        {c.surveys.map((s, index) => (
          <p key={`survey-${index}`} className="break-words text-sm text-ink-2">
            <span className="font-medium">설문 · {s.event}</span>{s.date && ` · ${fmtDate(s.date, true)}`} · 만족도 {s.satisfaction}/5 · 도입 검토 {s.adoption} · 관심 {s.wanted_topic ?? "—"}{s.wants_contact && " · 연락 희망"}
          </p>
        ))}
        {c.staff_notes?.map((n, index) => (
          <div key={`note-${index}`} className="border-t border-line pt-2 text-sm">
            <p className="text-xs text-ink-2"><span className="font-medium">현장 메모</span>{n.event && ` · ${n.event}`} · {n.staff} · {fmtDate(n.date, true)}{n.follow_up && " · 후속 연락 약속"}</p>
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
      <section className="px-4 sm:px-6" aria-label="구매 맥락과 제안">
        <div className="flex flex-wrap items-center justify-between gap-x-3">
          <h3 className="py-3 text-sm font-semibold">구매 맥락과 제안</h3>
          <Link to={graphHref({ person: lead.email, from: location.pathname + location.search })}
            className="inline-flex min-h-11 items-center gap-1.5 text-sm font-medium text-info hover:underline">
            <Network {...ACTION_ICON} />이 연락처 관계·온톨로지
          </Link>
        </div>
        <details>
          <summary className="min-h-11 cursor-pointer py-3 text-xs font-medium text-ink-2">추천 근거 보기</summary>
          <div className="pb-4">
            <InsightPanel insight={lead.insight} account={lead.account_insight} compact showAction={!isOpen} />
          </div>
        </details>
      </section>
    </section>
  );
}

function LeadAssignment({ lead }: { lead: Lead }) {
  const [name, setName] = useState(lead.assignee ?? "");
  const toast = useToast();
  const action = useAction<{ email: string; assignee: string | null; follow_up_id?: number }>();

  function save(assignee: string | null) {
    action.mutate({
      path: `/api/leads/${encodeURIComponent(lead.event_id)}/assign`,
      body: { email: lead.email, assignee, follow_up_id: lead.follow_up_id },
    }, {
      onSuccess: () => toast(assignee ? "담당자를 지정했습니다." : "담당자 지정을 해제했습니다."),
    });
  }

  return (
    <div className="mb-4 text-sm">
      {lead.status === "open" && lead.assignment_available ? (
        <details>
          <summary className="min-h-11 cursor-pointer py-3 font-medium sm:min-h-0 sm:py-1">담당자 <span className="ms-1 break-words font-normal text-ink-2">{lead.assignee || "미지정"}</span></summary>
          <form className="mt-2 flex flex-wrap items-end gap-2" onSubmit={(event) => { event.preventDefault(); if (name.trim()) save(name.trim()); }}>
            <label className="grid min-w-0 flex-1 basis-32 gap-1 text-xs font-medium">담당자 이름
              <input className="input min-h-11 w-full min-w-0 !text-base sm:!text-sm" value={name}
                autoComplete="off" maxLength={80} onChange={(event) => setName(event.target.value)} disabled={action.isPending} />
            </label>
            <Button type="submit" appearance="outline" className="!min-h-11"
              disabled={action.isPending || !name.trim() || name.trim() === lead.assignee}>저장</Button>
            {lead.assignee && <Button type="button" appearance="subtle" className="!min-h-11"
              disabled={action.isPending} onClick={() => save(null)}>해제</Button>}
            {action.error && <p role="alert" className="w-full break-words text-xs text-bad">{action.error.message}</p>}
          </form>
        </details>
      ) : <p className="font-medium">담당자 <span className="ms-1 break-words font-normal text-ink-2">{lead.assignee || "미지정"}</span></p>}
    </div>
  );
}

function QuestionMailEvidence({ message, eventId }: { message: LeadQuestionMail; eventId?: string }) {
  const dateLabel = message.date_kind === "recorded" ? "기록일" : "예정일";
  const contentLabel = message.contents === "answer" ? "답변 포함"
    : message.contents === "referral" ? "담당자 연락 안내 포함" : "답변 또는 연락 안내 내용 미확인";
  const recorded = message.status === "recorded";
  const skipped = message.status === "skipped";
  const params = eventId ? new URLSearchParams({ event: eventId, kind: "d1", status: recorded ? "sent" : message.status }) : null;
  if (params && message.kind) params.set("type", message.kind);
  if (params && message.draft_id) params.set("message", message.draft_id);
  const destination = params ? `/review?${params}` : null;
  const action = message.draft_id ? (recorded ? "이 메일 기록 열기" : skipped ? "제외된 초안 열기" : "이 초안 열기")
    : "이 행사 감사·자료 메일 보기";
  return <div className="mt-2 break-words text-xs leading-5 text-ink-2">
    <p><span className="font-medium text-ink">{QUESTION_MAIL_STATUS[message.status]}</span> · {dateLabel}{" "}
      <time dateTime={message.date}>{fmtDate(message.date, true)}</time> · {contentLabel}</p>
    <p>{message.subject}</p>
    {destination && <Link to={destination} className="inline-flex min-h-11 items-center gap-1 font-medium text-info underline-offset-4 hover:underline">
      {action}<ChevronRight {...ACTION_ICON} />
    </Link>}
  </div>;
}
