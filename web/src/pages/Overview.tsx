import { useLayoutEffect, useRef } from "react";
import { Link, useLocation, useNavigate, useSearchParams } from "react-router-dom";
import { Button } from "@fluentui/react-components";
import { CalendarDays, ChevronDown, ChevronRight } from "lucide-react";
import clsx from "clsx";
import { useAction, useApi, useAsOf, type AutomationRun, type EventRow, type OperationsActivity, type Overview as OverviewData, type WeekScheduleItem } from "../lib/api";
import { eventTimeRange, formatKoreanDate as overviewDate, scheduleItemLabel, scheduleItemPath } from "../lib/schedule";
import { ErrorNote, Loading, useToast, type Tone } from "../components/ui";
import OverviewTasks, { buildOverviewTasks } from "../components/OverviewTasks";
import { OverviewFocus } from "../components/OverviewFocus";
import { OverviewChecks } from "../components/OverviewChecks";
import { OverviewSignals } from "../components/OverviewSignals";

export const STAGE: Record<EventRow["stage"], { label: string; tone: Tone }> = {
  not_started: { label: "종료 처리 전", tone: "neutral" },
  review: { label: "메일 처리 중", tone: "warn" },
  nurture: { label: "후속 진행", tone: "info" },
  complete: { label: "메일 처리 완료", tone: "good" },
};

const TWO_DAYS_MS = 2 * 86_400_000;
type OverviewPanel = "tasks" | "automation" | "activity";

export default function Overview() {
  const { data, error, isLoading } = useApi<OverviewData>("/api/overview");
  const { setAsOf } = useAsOf();
  const [params] = useSearchParams();
  const { hash } = useLocation();
  const navigate = useNavigate();
  const heading = useRef<HTMLHeadingElement>(null);
  const focusToday = useRef(false);
  const isToday = Boolean(data?.today && data.as_of === data.today);

  useLayoutEffect(() => {
    if (!isToday || !focusToday.current) return;
    focusToday.current = false;
    heading.current?.focus();
  }, [isToday]);

  if (isLoading) return <Loading />;
  if (error || !data) return <ErrorNote error={error} />;

  const { attention, events, next_event: nextEvent, as_of: asOf } = data;
  const eventNames = new Map(events.map(({ event_id, name }) => [event_id, name]));
  if (nextEvent) eventNames.set(nextEvent.event_id, nextEvent.name);
  const tasks = buildOverviewTasks(attention, asOf, eventNames);
  const firstTask = tasks.first[0];
  const onsiteToday = firstTask?.id === "arrivals" && firstTask.targets.length === 1
    ? attention.today_events.find((event) => event.onsite_enabled) : undefined;
  const arrival = onsiteToday && events.find((event) => event.event_id === onsiteToday.event_id);
  const nextWork = data.week_schedule?.find((item) => item.kind === "followup"
    || (item.kind === "first_touch" && item.date > asOf)
    || (item.kind === "lead" && (!tasks.first.slice(0, 2).some((task) => task.id === "upcoming-contacts")
      || Date.parse(item.date) - Date.parse(asOf) > TWO_DAYS_MS)));
  const selectedPanel = params.get("panel");
  const taskAnchor = hash === "#operations-desk" || hash.startsWith("#overview-task-");
  const showTasks = selectedPanel === "tasks" || (!selectedPanel && (taskAnchor || params.has("task") || params.has("work")));
  const showAutomation = selectedPanel === "automation" || ((!selectedPanel || selectedPanel === "activity") && hash === "#local-operations-heading");
  const showActivity = !showAutomation && (selectedPanel === "activity" || (!selectedPanel && hash === "#recent-activity"));
  const hasActivity = Boolean(data.recent_activity?.length);
  const failures = data.local_jobs ? (data.automation?.failures.length ?? 0) : 0;

  function togglePanel(panel: OverviewPanel, expanded: boolean) {
    const next = new URLSearchParams(params);
    next.delete("task");
    next.delete("work");
    if (expanded) next.delete("panel");
    else next.set("panel", panel);
    const anchor = panel === "automation"
      ? expanded ? "#overview-automation-toggle" : "#overview-automation-heading"
      : "";
    navigate({ search: next.toString(), hash: anchor }, { replace: true });
  }

  return (
    <>
      <div className="mb-2 flex min-w-0 flex-wrap items-center justify-between gap-x-3 gap-y-1 sm:mb-6">
        <h1 ref={heading} tabIndex={-1} className="page-title">개요</h1>
        {data.today && !isToday && <Button appearance="outline" icon={<CalendarDays size={16} aria-hidden="true" />}
          className="!min-h-11 !px-3 !text-info" onClick={() => {
            if (!data.today) return;
            focusToday.current = true;
            setAsOf(data.today);
          }}>오늘 보기</Button>}
      </div>
      <div className="grid items-start gap-2 sm:grid-cols-[minmax(0,1fr)_minmax(16rem,35%)] sm:gap-5 xl:gap-6">
        <div className="grid min-w-0 gap-2 sm:gap-3">
          <OverviewFocus task={firstTask} asOf={asOf} isToday={isToday}
            attendance={arrival ? { entered: arrival.attended, registered: arrival.applied } : undefined} />
          <OverviewSignals remaining={tasks.first.slice(1)} questions={attention.questions_to_review} failures={failures} />
        </div>
        <div className="min-w-0 self-stretch"><OverviewChecks attention={attention} /></div>

        <div className="min-w-0 sm:col-span-2">
          <UpcomingSchedule asOf={asOf} nextEvent={nextEvent} nextWork={nextWork} />
        </div>
      </div>
      <div className="mt-2 flex min-w-0 flex-wrap items-center gap-x-3 gap-y-0.5 border-t border-line sm:mt-4 sm:gap-x-6">
        <button type="button" aria-expanded={showTasks} aria-controls="overview-tasks-panel"
          className="inline-flex min-h-11 items-center gap-1.5 text-sm font-medium text-info underline-offset-4 hover:underline"
          onClick={() => togglePanel("tasks", showTasks)}>
          전체 할 일 <ChevronDown size={15} aria-hidden="true" className={showTasks ? "rotate-180" : undefined} />
        </button>
        <button id="overview-automation-toggle" type="button" aria-expanded={showAutomation} aria-controls="overview-automation-panel"
          className="inline-flex min-h-11 items-center gap-1 text-sm font-medium text-info underline-offset-4 hover:underline"
          onClick={() => togglePanel("automation", showAutomation)}>
          AI·자동화 <ChevronDown size={15} aria-hidden="true" className={showAutomation ? "rotate-180" : undefined} />
        </button>
        {hasActivity && <button type="button" aria-expanded={showActivity} aria-controls="overview-activity-panel"
          className="inline-flex min-h-11 items-center gap-1.5 text-sm font-medium text-info underline-offset-4 hover:underline"
          onClick={() => togglePanel("activity", showActivity)}>
          운영 기록
          <ChevronDown size={15} aria-hidden="true" className={showActivity ? "rotate-180" : undefined} />
        </button>}
        <Link to="/analytics" className="hidden min-h-11 items-center gap-1.5 text-sm font-medium text-info underline-offset-4 hover:underline sm:inline-flex">
          성과 분석 <ChevronRight size={15} aria-hidden="true" />
        </Link>
      </div>
      <div id="overview-tasks-panel" hidden={!showTasks} className="mt-2">
        {showTasks && <OverviewTasks tasks={tasks} asOf={asOf} />}
      </div>
      <div id="overview-automation-panel" hidden={!showAutomation} className="mt-2">
        {showAutomation && <AutomationOverview mode={data.triage_mode} localJobs={data.local_jobs} run={data.automation}
          onClose={() => togglePanel("automation", true)} />}
      </div>
      <div id="overview-activity-panel" hidden={!showActivity} className="mt-2 border border-line bg-white">
        {showActivity && <OperationsHistory activity={data.recent_activity ?? []} eventNames={eventNames} />}
      </div>
    </>
  );
}

type ScheduledEvent = NonNullable<OverviewData["next_event"]>;

function UpcomingSchedule({ asOf, nextEvent, nextWork }: {
  asOf: string;
  nextEvent: ScheduledEvent | null;
  nextWork?: WeekScheduleItem;
}) {
  const eventFirst = Boolean(nextEvent && (!nextWork || nextEvent.date < nextWork.date));
  const dateForCalendar = (eventFirst ? nextEvent?.date : nextWork?.date) ?? asOf;
  const firstScheduleLabel = eventFirst ? nextEvent?.name
    : nextWork?.kind === "first_touch" ? "감사·자료 메일 준비" : nextWork && scheduleItemLabel(nextWork);
  const eventTime = eventTimeRange(nextEvent?.start_time, nextEvent?.end_time);
  const row = "group flex min-h-14 min-w-0 items-center justify-between gap-1.5 px-3 py-1.5 hover:bg-canvas focus-visible:outline-offset-[-2px] sm:min-h-16 sm:gap-3 sm:px-5 sm:py-2.5";
  const workRow = nextWork && <Link to={scheduleItemPath(nextWork)} className={row} data-scroll-row="overview:upcoming-work">
    <span className="min-w-0">
      <span className="num block text-xs font-medium text-ink-2"><time dateTime={nextWork.date}>{overviewDate(nextWork.date)}</time></span>
      <span className="block break-keep text-sm font-semibold [overflow-wrap:anywhere] group-hover:text-info">
        {scheduleItemLabel(nextWork)}
      </span>
    </span>
    <span className="flex min-w-0 items-center gap-2 text-right text-xs text-ink-2">
      {nextWork.kind === "lead" ? <span className="num shrink-0">{nextWork.count.toLocaleString("ko-KR")}건</span>
        : <span className="hidden min-w-0 break-keep [overflow-wrap:anywhere] sm:inline">{nextWork.name}</span>}
      <ChevronRight size={15} aria-hidden="true" className="shrink-0 text-ink-3 group-hover:text-info" />
    </span>
  </Link>;
  const eventRow = nextEvent && <Link to={`/programs/${encodeURIComponent(nextEvent.event_id)}#prepare`} className={row} data-scroll-row="overview:next-event">
    <span className="min-w-0">
      <span className="num block text-xs font-medium text-ink-2">
        <time dateTime={nextEvent.date}>{overviewDate(nextEvent.date)}</time>{eventTime && <span className="hidden sm:inline"> · {eventTime}</span>}
      </span>
      <span className="block break-keep text-sm font-semibold [overflow-wrap:anywhere] group-hover:text-info">{nextEvent.name}</span>
    </span>
    <ChevronRight size={15} aria-hidden="true" className="shrink-0 text-ink-3 group-hover:text-info" />
  </Link>;

  return (
    <section aria-labelledby="upcoming-schedule-title" className="min-w-0 divide-y divide-line border border-line bg-white">
      <header className="flex min-h-11 min-w-0 items-center justify-between gap-x-2.5 px-3 sm:min-h-12 sm:gap-x-3 sm:px-5">
        <div className="min-w-0 py-1">
          <h2 id="upcoming-schedule-title" className="section-title">다가오는 일정</h2>
          {firstScheduleLabel && <p className="overview-schedule-peek hidden break-keep text-xs leading-4 text-ink-2 [overflow-wrap:anywhere]">
            <time dateTime={dateForCalendar}>{overviewDate(dateForCalendar)}</time> · {firstScheduleLabel}
          </p>}
        </div>
        <Link to={`/programs?view=calendar&date=${dateForCalendar}`}
          className="inline-flex min-h-11 shrink-0 items-center gap-1 text-sm font-medium text-info underline-offset-4 hover:underline">
          달력 보기 <ChevronRight size={15} aria-hidden="true" />
        </Link>
      </header>
      {!nextEvent && !nextWork ? (
        <p className="px-3 py-2 text-sm text-ink-2 sm:px-5 sm:py-3">다가오는 일정이 없습니다</p>
      ) : (
        <div className={clsx("overview-schedule-rows", nextEvent && nextWork && "grid grid-cols-2 divide-x divide-line")}>
          {eventFirst ? <>{eventRow}{workRow}</> : <>{workRow}{eventRow}</>}
        </div>
      )}
    </section>
  );
}

const ACTIVITY = {
  event_closed: { label: "행사 마감", count: (value) => `감사·자료 초안 ${value}통` },
  invite_drafts_created: { label: "동반 초대 초안 작성", count: (value) => `초안 ${value}통` },
  followup_drafts_created: { label: "후속 글 메일 초안 작성", count: (value) => `초안 ${value}통` },
  event_schedule_updated: { label: "행사 시간 변경" },
  registration_sync: { label: "신청 명단 받음", count: (value) => `요청 ${value}줄` },
  survey_saved: { label: "설문 응답 저장" },
  mail_approved: { label: "메일 승인", count: (value) => `${value}통` },
  mail_recorded: { label: "메일 발송 기록 저장", count: (value) => `${value}통` },
  lead_contacted: { label: "연락 기록 저장" },
  question_reviewed: { label: "질문 분류 확인" },
  followup_check: { label: "행사 후 할 일 확인", count: (value) => `메일 초안 ${value}통 추가` },
} satisfies Record<OperationsActivity["kind"], { label: string; count?: (value: number) => string }>;

function activityLink(item: OperationsActivity): string | null {
  const id = item.event_id && encodeURIComponent(item.event_id);
  const program = id ? `/programs/${id}` : "/programs";
  const eventScope = id ? `&event=${id}` : "";
  switch (item.kind) {
    case "event_closed": return id ? program + "#first-touch" : program;
    case "invite_drafts_created": return id ? program + "#prepare" : "/review?kind=invite";
    case "followup_drafts_created": return id ? program + "#followup" : "/review?kind=followup";
    case "event_schedule_updated": return id ? program + "#schedule" : program;
    case "registration_sync": return id ? program + "#prepare" : program;
    case "survey_saved": return id ? program + "#leads" : program;
    case "mail_approved": return "/review?status=approved" + eventScope;
    case "mail_recorded": return "/review?status=sent" + eventScope;
    case "lead_contacted": return "/leads?view=closed";
    case "question_reviewed": return "/content?tab=questions";
    case "followup_check": return null;
  }
}

function OperationsHistory({ activity, eventNames }: { activity: OperationsActivity[]; eventNames: Map<string, string> }) {
  return (
    <section aria-labelledby="recent-activity" className="min-w-0">
      <div className="flex min-h-12 flex-wrap items-center justify-between gap-x-3 border-b border-line px-4 py-2 sm:px-5">
        <h2 id="recent-activity" className="section-title">최근 처리 기록</h2>
        <p className="text-xs text-ink-2">저장한 날짜와 시간</p>
      </div>
      {activity.length ? (
        <ul className="divide-y divide-line/70">
          {activity.map((item) => {
            const row = ACTIVITY[item.kind];
            const to = activityLink(item);
            const eventName = item.event_id && eventNames.get(item.event_id);
            const count = item.count !== undefined && "count" in row ? row.count(item.count) : null;
            const content = <>
              <span className="min-w-0">
                <span className="block break-keep text-sm font-medium [overflow-wrap:anywhere] group-hover:text-info">{row.label}</span>
                {(eventName || count || Boolean(item.failure_count)) && <span className="num block text-xs text-ink-2">
                  {[eventName, count].filter(Boolean).join(" · ")}
                  {Boolean(item.failure_count) && <span className="text-bad">{(eventName || count) && " · "}실패 {item.failure_count}건</span>}
                </span>}
              </span>
              <time dateTime={item.at} className="num flex flex-wrap justify-end gap-x-1.5 text-right text-xs text-ink-2">
                <span>{overviewDate(item.at)}</span><span>{item.at.slice(11, 19)}</span>
              </time>
              {to && <ChevronRight size={15} aria-hidden="true" className="text-ink-3 group-hover:text-info" />}
            </>;
            const rowClass = "grid min-h-12 grid-cols-[minmax(0,1fr)_auto_15px] items-center gap-x-2 px-4 py-2 sm:px-5";
            return <li key={item.id}>
              {to ? <Link to={to} className={`group ${rowClass} focus-visible:outline-offset-[-2px] hover:bg-canvas`}>{content}</Link>
                : <div className={rowClass}>{content}</div>}
            </li>;
          })}
        </ul>
      ) : <p className="px-4 py-4 text-sm text-ink-2 sm:px-5">아직 저장된 처리 기록이 없습니다.</p>}
    </section>
  );
}

const CLASSIFICATION_SOURCES = [
  { label: "현장 메모", detail: "메모를 저장하면 상담·자료 요청을 분류합니다. 운영자가 확인한 요청을 리드로 넘깁니다.",
    to: "/onsite?tab=notes", action: "현장 메모 보기" },
  { label: "사전 질문", detail: "신청 명단에 새 질문이 들어오거나 직접 입력하면 유형을 제안합니다.",
    to: "/content?tab=questions#question-review-title", action: "질문 검토" },
];

function AutomationOverview({ mode, localJobs, run, onClose }: {
  mode?: OverviewData["triage_mode"];
  localJobs?: boolean;
  run?: AutomationRun | null;
  onClose: () => void;
}) {
  return (
    <section aria-labelledby="overview-automation-heading" className="min-w-0 divide-y divide-line border border-line bg-white">
      <header className="flex min-h-12 flex-wrap items-center gap-x-3 px-4 sm:px-5">
        <h2 id="overview-automation-heading" tabIndex={-1} className="section-title">AI·자동화</h2>
        {mode && <span className="text-xs font-medium text-ink-2">{mode === "rule" ? "현재 규칙 기반 분류" : "AI 모델 사용 설정"}</span>}
        <button type="button" onClick={onClose}
          className="ms-auto min-h-11 px-1 text-sm font-medium text-info underline-offset-4 hover:underline">닫기</button>
      </header>
      <div className="px-4 py-3 sm:px-5">
        <ul aria-label="자동 분류가 실행되는 위치" className="grid gap-x-6 gap-y-3 sm:grid-cols-2">
          {CLASSIFICATION_SOURCES.map(({ label, detail, to, action }) => (
            <li key={label} className="min-w-0">
              <h3 className="text-sm font-semibold">{label}</h3>
              <p className="mt-1 break-keep text-sm leading-5 text-ink-2 [overflow-wrap:anywhere]">{detail}</p>
              <Link to={to} className="inline-flex min-h-11 items-center gap-1 text-sm font-medium text-info underline-offset-4 hover:underline">
                {action}<ChevronRight size={15} aria-hidden="true" />
              </Link>
            </li>
          ))}
        </ul>
        {mode === "llm" && <p className="text-xs text-ink-2">모델 호출이나 결과 검증에 실패하면 규칙으로 분류합니다.</p>}
      </div>
      {localJobs ? <AutomationPanel run={run} /> : (
        <div className="px-4 py-3 sm:px-5">
          <h3 className="text-sm font-semibold">후속 작업</h3>
          <p className="mt-1 break-keep text-sm leading-5 text-ink-2">행사 상세에서 후속 메일을 준비하고 리드에서 연락 기한을 확인합니다.</p>
          <Link to="/review?kind=followup" className="inline-flex min-h-11 items-center gap-1 text-sm font-medium text-info underline-offset-4 hover:underline">
            후속 메일 검토<ChevronRight size={15} aria-hidden="true" />
          </Link>
        </div>
      )}
    </section>
  );
}

function AutomationPanel({ run }: { run?: AutomationRun | null }) {
  const act = useAction();
  const toast = useToast();

  function checkWork() {
    act.mutate({ path: "/api/operations/local-run" }, {
      onSuccess: (data) => {
        const result = data as AutomationRun;
        toast(result.failures.length ? `${result.failures.length}개 작업을 다시 확인해 주세요.` :
          "후속 메일과 연락 기한을 점검했습니다.", result.failures.length ? "bad" : "good");
      },
      onError: (failure) => toast(failure.message, "bad"),
    });
  }

  return (
    <section aria-labelledby="local-operations-heading" className="min-w-0 bg-canvas/70 px-4 pb-3 pt-2 sm:px-5">
      <div className="flex flex-wrap items-center justify-between gap-x-3">
        <h3 id="local-operations-heading" tabIndex={-1} className="text-sm font-semibold">후속 작업 점검</h3>
        <Button type="button" appearance="outline" className="!min-h-11" onClick={checkWork} disabled={act.isPending}>
          {act.isPending ? "점검 중" : run?.failures.length ? "다시 점검" : "점검 실행"}
        </Button>
      </div>
      <p className="mt-1 break-keep text-sm leading-5 text-ink-2">점검을 실행하면 규칙에 따라 후속 메일 초안을 준비하고 연락 기한을 확인합니다.</p>
      <Link to="/review?kind=followup" className="inline-flex min-h-11 items-center gap-1 text-sm font-medium text-info underline-offset-4 hover:underline">
        후속 메일 검토<ChevronRight size={15} aria-hidden="true" />
      </Link>
      {run && (
        <details className="mt-1 text-sm" open={run.failures.length > 0}>
          <summary className="min-h-11 cursor-pointer py-2.5 text-xs leading-5 text-ink-2">
            <span className="num">마지막 확인 {overviewDate(run.finished_at, true)} {run.finished_at.slice(11, 16)} · 기준일 {overviewDate(run.as_of)}</span>
            {!!run.failures.length && <span className="ms-2 font-medium text-bad">실패 {run.failures.length}건</span>}
          </summary>
          <p className="num mt-1 text-ink-2">행사 {run.followups_checked}개 확인 · 메일 초안 {run.drafts_created}통 추가</p>
          <p className="num text-ink-2">새 연락 대상 {run.leads_created}건 · 확인 당시 연락 기한이 지난 건 {run.leads_overdue}건</p>
          {!!run.failures.length && <ul aria-label="실패한 작업" className="mt-2 space-y-1 text-bad">
            {run.failures.map(({ task, event_id: eventId, reason }) => (
              <li key={`${task}-${eventId ?? "all"}`}>{eventId ?
                <Link className="underline underline-offset-2" to={`/programs/${encodeURIComponent(eventId)}#followup`}>{eventId} · {reason}</Link>
                : reason}</li>
            ))}
          </ul>}
        </details>
      )}
    </section>
  );
}
