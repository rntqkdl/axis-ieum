import { useLayoutEffect, useRef, useState, type FormEvent, type ReactNode } from "react";
import { Link, useLocation, useParams } from "react-router-dom";
import {
  Button, Dialog, DialogActions, DialogBody, DialogContent, DialogSurface, DialogTitle, DialogTrigger,
} from "@fluentui/react-components";
import { ArrowLeft, ArrowRight, CalendarDays, Clock3 } from "lucide-react";
import clsx from "clsx";
import { useAction, useApi, useAsOf, type EventRow } from "../lib/api";
import { eventWork } from "../lib/programWork";
import { eventTimeRange, formatKoreanDate, type EventTimes } from "../lib/schedule";
import { Badge, ErrorNote, Loading, fmtDate, useToast } from "../components/ui";
import Invites from "../components/Invites";
import { restoreScroll } from "../components/RouteScroll";
import { STAGE } from "./Overview";

interface Step {
  kind?: "d1" | "followup" | "invite";
  draft_kind?: "thanks" | "thanks_ops_only" | "absent_materials" | "colleague_invite" | "content_followup";
  label: string;
  when: string;
  scheduled_on?: string | null;
  audience: string;
  total: number;
  pending: number;
  approved: number;
  approved_due?: number;
  sent: number;
  skipped: number;
}

interface Detail extends EventRow {
  onsite_enabled: boolean;
  schedule_editable?: boolean;
  lead_tasks: number;
  lead_open_tasks?: number;
  lead_closed_tasks?: number;
  segments?: { absent: number; consent: number; asked: number; repeat: number };
  steps: Step[];
}

type MailKind = NonNullable<Step["kind"]>;
type MailState = "pending" | "approved" | "sent" | "skipped";
type DraftResult = { scope: string; kind: "d1" | "followup"; text: string; saved: number };

const JOURNEY = [
  { id: "prepare", label: "행사 전" }, { id: "onsite", label: "현장·마감" },
  { id: "first-touch", label: "감사·자료 메일" }, { id: "leads", label: "설문·연락" },
  { id: "followup", label: "후속 글 메일" }, { id: "results", label: "성과" },
] as const;

type JourneyId = (typeof JOURNEY)[number]["id"];
type WorkKind = ReturnType<typeof eventWork>["kind"];

const activeStep: Record<Exclude<WorkKind, "mail-due" | "mail-pending" | "mail-approved">, JourneyId> = {
  prepare: "prepare",
  close: "onsite",
  followup: "followup",
  "followup-wait": "followup",
  leads: "leads",
  results: "results",
};

const workHeading: Record<WorkKind, string> = {
  prepare: "행사 준비",
  close: "마감 전 입장 확인",
  "mail-due": "발송 기록 가능",
  "mail-pending": "검토 대기 초안",
  followup: "후속 글 확인",
  "followup-wait": "후속 글 확인 예정",
  leads: "연락 대기",
  "mail-approved": "승인된 메일",
  results: "행사 성과",
};

export default function ProgramDetail() {
  const { id = "" } = useParams();
  const location = useLocation();
  const { asOf } = useAsOf();
  const toast = useToast();
  const [confirmClose, setConfirmClose] = useState(false);
  const [showInvites, setShowInvites] = useState(false);
  const [lastDraftResult, setLastDraftResult] = useState<DraftResult | null>(null);
  const { data, error, isLoading } = useApi<Detail>(id ? `/api/events/${encodeURIComponent(id)}` : null);
  const act = useAction();

  if (isLoading) return <Loading />;
  if (error || !data) return <ErrorNote error={error} />;

  const eventId = encodeURIComponent(id);
  const draftScope = `${id}:${asOf}`;
  const draftResult = lastDraftResult?.scope === draftScope ? lastDraftResult : null;
  const returnSearch = programsSearch(location.state);
  const returnTo = { pathname: "/programs", search: returnSearch ? `?${returnSearch}` : "" };
  const planned = data.date > asOf;
  const preparing = planned && !data.closed;
  const stage = preparing ? { label: "예정", tone: "neutral" as const } : STAGE[data.stage];
  const d1 = data.steps.filter((step) => step.kind ? step.kind === "d1" : step.when.startsWith("D+1 "));
  const firstTouchDates = [...new Set(d1.map((step) => step.scheduled_on).filter(Boolean))];
  const sharedFirstTouchDate = firstTouchDates.length === 1 ? firstTouchDates[0] : null;
  const d14 = data.steps.filter((step) => step.kind ? step.kind === "followup" : step.when.startsWith("D+14"));
  const invites = data.steps.filter((step) => step.kind === "invite");
  const onsitePath = `/onsite?event=${eventId}`;
  const analyticsPath = `/analytics?event=${eventId}`;
  const leadsPath = `/leads?event=${eventId}`;
  const followupDue = !data.followups_due_on || data.followups_due_on <= asOf;
  const followupCheckedOn = data.followups_checked_on?.slice(0, 10);
  const followupChecked = Boolean(followupCheckedOn && (!data.followups_due_on || followupCheckedOn >= data.followups_due_on));
  const work = eventWork({ ...data, event_id: data.event_id ?? id, mail_ready: data.mail_ready ?? mailCounts(data.steps).due }, asOf);
  const mailGroups = [
    { id: "first-touch", kind: "d1", steps: d1 },
    { id: "followup", kind: "followup", steps: d14 },
    { id: "prepare", kind: "invite", steps: invites },
  ] as const;
  const current = currentStep(work.kind, mailGroups);
  const pendingGroup = work.kind === "mail-pending"
    ? mailGroups.find(({ id, steps }) => id === current && mailCounts(steps).pending > 0)
    : undefined;
  const workTo = pendingGroup ? reviewPath(id, pendingGroup.kind) : work.to;
  const actionRequired = work.kind !== "results" && work.kind !== "followup-wait" && work.kind !== "mail-approved";
  const returnState = workTo.startsWith("#") || workTo.startsWith(`${location.pathname}#`) ? location.state
    : returnSearch ? { programsSearch: returnSearch } : undefined;
  const followupStatus = mailStatus(d14) ?? (!data.closed ? "준비 전" : !followupDue ? "예정일 전"
    : followupChecked ? "대상 없음" : "대상 확인 대기");
  const workDetails: Partial<Record<WorkKind, string>> = {
    close: `신청 ${data.applied}명 · 참석 ${data.attended}명`,
    "mail-due": `${data.mail_ready ?? mailCounts(data.steps).due}통`,
    "mail-pending": `${pendingGroup ? mailCounts(pendingGroup.steps).pending : data.pending}통`,
    ...(data.followups_due_on && {
      followup: `확인 기한 ${formatKoreanDate(data.followups_due_on, true)}`,
      "followup-wait": `확인 예정일 ${formatKoreanDate(data.followups_due_on, true)}`,
    }),
  };
  const closePath = `/api/events/${eventId}/close`;
  const followupPath = `/api/events/${eventId}/followups`;

  const close = () => act.mutate({ path: closePath }, {
    onSuccess: (value) => {
      const result = value as { saved: number; new_leads: number; already_closed: boolean };
      setConfirmClose(false);
      const text = result.already_closed ? "이미 마감한 행사입니다."
        : `행사를 마감했습니다. ${result.saved ? `감사·자료 초안 ${result.saved}통을 저장했습니다.` : "새로 저장한 초안이 없습니다."}${result.new_leads ? ` 연락 업무 ${result.new_leads}건을 추가했습니다.` : ""}`;
      setLastDraftResult({ scope: draftScope, kind: "d1", text, saved: result.saved });
    },
    onError: (failure) => toast(failure.message, "bad"),
  });
  const prepareFollowup = () => act.mutate({ path: followupPath }, {
    onSuccess: (value) => {
      const result = value as { saved: number; deferred: number; awaiting_window?: boolean };
      const text = result.saved ? `후속 글 초안 ${result.saved}통을 저장했습니다.${result.deferred ? ` 발송 간격에 맞춰 ${result.deferred}통의 예정일을 조정했습니다.` : ""}`
        : result.awaiting_window ? "예정일에 새 글을 다시 확인해 주세요."
          : "추가로 준비할 후속 글이 없습니다.";
      setLastDraftResult({ scope: draftScope, kind: "followup", text, saved: result.saved });
    },
    onError: (failure) => toast(failure.message, "bad"),
  });

  return (
    <div className="max-w-[70rem]">
      <Link to={returnTo} state={restoreScroll} className="mb-1 inline-flex min-h-11 items-center gap-2 text-sm font-medium text-ink-2 hover:text-info hover:underline sm:mb-2">
        <ArrowLeft size={16} className="shrink-0" aria-hidden="true" />행사 여정
      </Link>
      <div className="mb-5 min-w-0 border-b border-line border-t-2 border-t-brand bg-white sm:mb-6">
        <header className="grid min-w-0 grid-cols-[minmax(0,1fr)_auto] items-center gap-x-3 gap-y-2 px-4 py-4 sm:px-6 sm:py-5">
          <h1 className="page-title col-span-2 sm:col-span-1">{data.name}</h1>
          <p className="num col-start-1 row-start-2 flex min-w-0 items-start gap-1.5 text-sm leading-5 text-ink-2">
            <CalendarDays size={16} className="mt-0.5 shrink-0" aria-hidden="true" />
            <span className="min-w-0 break-keep [overflow-wrap:anywhere]"><time dateTime={data.date}>{fmtDate(data.date, true)}</time> · {data.type}</span>
          </p>
          <Badge tone={stage.tone} dot className="col-start-2 row-start-2 justify-self-end sm:row-span-2 sm:row-start-1 sm:self-end">{stage.label}</Badge>
        </header>

        <section id="event-next-action" tabIndex={-1} aria-label="다음 작업" className={clsx(
          "flex min-w-0 flex-col gap-x-6 gap-y-3 border-t border-line px-4 py-4 sm:flex-row sm:flex-wrap sm:items-center sm:justify-between sm:px-6",
          actionRequired && "bg-brand-50/60",
        )}>
          <div className="min-w-0 max-w-[62ch]">
            <h2 className="break-keep text-base font-semibold leading-6 [overflow-wrap:anywhere]">{workHeading[work.kind]}</h2>
            <p className="num mt-1 break-words text-sm leading-5 text-ink-2 sm:leading-6">{workDetails[work.kind] ?? work.detail}</p>
          </div>
          {work.kind === "close" ? (
            <Dialog open={confirmClose} onOpenChange={(_, next) => { if (!act.isPending) setConfirmClose(next.open); }}>
              <DialogTrigger disableButtonEnhancement><Button appearance="primary" className="min-h-11 w-full sm:w-auto">행사 종료 처리</Button></DialogTrigger>
              <DialogSurface><DialogBody>
                <DialogTitle>행사를 마감할까요?</DialogTitle>
                <DialogContent>신청 {data.applied}명 중 참석 {data.attended}명입니다. 마감하면 신규 신청과 체크인이 종료되고, 현재 명단으로 감사·자료 초안을 만듭니다.</DialogContent>
                <DialogActions>
                  <DialogTrigger disableButtonEnhancement><Button disabled={act.isPending}>취소</Button></DialogTrigger>
                  <Button appearance="primary" disabled={act.isPending} onClick={close}>{act.isPending ? "종료 처리 중…" : "종료하고 초안 만들기"}</Button>
                </DialogActions>
              </DialogBody></DialogSurface>
            </Dialog>
          ) : (
            <Link to={workTo} state={returnState} className={clsx("min-h-11 max-w-full !whitespace-normal text-center sm:min-h-9",
              actionRequired ? "btn-primary w-full sm:w-auto" : "btn-ghost self-start !px-0 sm:self-auto")}>
              {work.kind === "mail-pending" ? "초안 검토하기" : work.label}
              <ArrowRight size={16} className="shrink-0" aria-hidden="true" />
            </Link>
          )}
        </section>
        {draftResult?.kind === "d1" && <DraftReceipt result={draftResult} id={id} className="px-4 sm:px-6" />}
        <ScheduleEditor key={id} eventId={id} editable={data.schedule_editable} start_time={data.start_time} end_time={data.end_time} />
      </div>

      <EventDraftShelf eventId={id} canInvite={data.onsite_enabled} invites={invites} firstTouch={d1} followups={d14} />

      <section aria-labelledby="program-steps" className="min-w-0 border-y border-line bg-white px-4 pb-2 pt-4 sm:px-6 sm:pt-5">
        <header className="mb-2 flex flex-wrap items-baseline justify-between gap-x-5 gap-y-1 sm:mb-3 sm:gap-y-2">
          <h2 id="program-steps" className="section-title">행사 진행과 후속 연락</h2>
          <nav aria-label="행사 단계로 이동" className="grid w-full grid-cols-3 gap-x-1 border-b border-line text-xs font-medium text-ink-2 min-[420px]:grid-cols-6 sm:flex sm:w-auto sm:flex-wrap sm:gap-x-3 sm:border-0">
            {JOURNEY.map(({ id, label }) => (
              <Link key={id} to={`#${id}`} state={location.state} aria-current={id === current ? "step" : undefined}
                className={clsx("inline-flex min-h-11 items-center justify-center px-1 text-center underline-offset-4 hover:underline sm:justify-start sm:px-0",
                  id === current && "font-semibold text-info underline")}>{label}</Link>
            ))}
          </nav>
        </header>
        <ol aria-label="행사 진행 단계" className="ms-1 border-s border-line">
          <JourneyStep id="prepare" timing="행사 전" title="참가 명단과 동료 초대" current={current}
            status={mailStatus(invites) ?? (preparing ? "준비 중" : data.onsite_enabled ? "만든 초대 없음" : "기존 명단")}>
            {data.onsite_enabled && <JourneyLink to={onsitePath}>참가자 명단 보기</JourneyLink>}
            {invites.some((step) => step.total > 0) && <>
              <ul className="mt-2 divide-y divide-line/70">{invites.map((step) => <StepRow key={step.label} eventId={id} kind="invite" step={step} ready />)}</ul>
            </>}
            {data.onsite_enabled && (
              <details id="invites" className="mt-1" onToggle={(event) => setShowInvites(event.currentTarget.open)}>
                <summary className="min-h-11 cursor-pointer py-3 text-sm font-semibold text-info hover:underline">초대할 사람 찾기</summary>
                {showInvites && <div className="pb-2"><Invites key={id} eventId={id} /></div>}
              </details>
            )}
          </JourneyStep>
          <JourneyStep id="onsite" timing="당일" title="입장 확인과 마감" current={current}
            status={data.closed ? "종료됨" : planned ? "예정" : data.close_available === false ? "입장 확인" : "마감 대기"}>
            <p className="num mt-1 flex flex-wrap gap-x-3 text-sm text-ink-2">
              <time dateTime={data.date}>{fmtDate(data.date, true)}</time>
              <span>신청 {data.applied}명{!planned && ` · 참석 ${data.attended}명`}</span>
              {data.closed_at && <span>마감 <time dateTime={data.closed_at.slice(0, 10)}>{fmtDate(data.closed_at.slice(0, 10), true)}</time></span>}
            </p>
            {data.onsite_enabled && <JourneyLink to={onsitePath}>{data.closed ? "현장 기록 보기" : "현장 운영 보기"}</JourneyLink>}
          </JourneyStep>
          <JourneyStep id="first-touch" timing="마감 후" title="감사·자료 메일" current={current}
            status={mailStatus(d1) ?? (data.closed ? "대상자 없음" : "행사 마감 후 준비")}>
            {sharedFirstTouchDate && <p className="num mt-1 text-xs leading-5 text-ink-2">
              발송 예정일 <time dateTime={sharedFirstTouchDate}>{formatKoreanDate(sharedFirstTouchDate, true)}</time>
            </p>}
            <ul className="mt-2 divide-y divide-line/70">
              {d1.map((step) => <StepRow key={step.label} eventId={id} kind="d1" step={step} ready={data.closed} showDate={!sharedFirstTouchDate} />)}
            </ul>
            {data.closed && data.segments && (
              <details className="border-t border-line">
                <summary className="w-fit min-h-11 cursor-pointer py-3 text-xs font-medium text-info hover:underline">참석자 집계</summary>
                <p className="num pb-2 text-xs text-ink-2">수신 동의 {data.segments.consent}명 · 사전 질문 {data.segments.asked}명 · 재참석 {data.segments.repeat}명</p>
              </details>
            )}
          </JourneyStep>
          <JourneyStep id="leads" timing="병행" title="설문과 영업 연락" current={current}
            status={(data.lead_open_tasks ?? 0) > 0 ? "연락 대기" : data.lead_closed_tasks ? "연락 기록 완료"
              : planned ? "수집 전" : data.lead_tasks > 0 ? "리드 작업 있음" : "리드 작업 없음"}>
            {!planned && <p className="num mt-1 text-sm leading-6 text-ink-2">설문 응답 {data.survey_responses}건</p>}
            <div className="flex flex-wrap gap-x-3">
              {data.lead_open_tasks !== undefined && data.lead_closed_tasks !== undefined && (data.lead_open_tasks + data.lead_closed_tasks > 0) ? (
                <>
                  <JourneyLink to={leadsPath}>미연락 {data.lead_open_tasks}건</JourneyLink>
                  <JourneyLink to={leadsPath + "&view=closed"}>연락 완료 {data.lead_closed_tasks}건</JourneyLink>
                </>
              ) : <JourneyLink to={leadsPath + "&view=all"}>리드 작업 {data.lead_tasks}건 보기</JourneyLink>}
            </div>
            <details className="border-t border-line">
              <summary className="w-fit min-h-11 cursor-pointer py-3 text-xs font-medium text-info hover:underline">설문·연락 기한</summary>
              <p className="pb-2 text-xs leading-5 text-ink-2">행사일부터 7일간 설문을 받습니다. 영업 전달일부터 7일 이내에 연락합니다.</p>
            </details>
          </JourneyStep>
          <JourneyStep id="followup" timing="행사 후" title="후속 글 안내" current={current} status={followupStatus}>
            <div className="num mt-1 flex flex-wrap gap-x-3 gap-y-1 text-sm text-ink-2">
              {data.followups_due_on && <span>새 글 확인일 <time dateTime={data.followups_due_on}>{formatKoreanDate(data.followups_due_on, true)}</time></span>}
              {followupCheckedOn && <span>최근 확인 <time dateTime={followupCheckedOn}>{fmtDate(followupCheckedOn, true)}</time></span>}
            </div>
            <ul className="mt-2 divide-y divide-line/70">
              {d14.map((step) => <StepRow key={step.label} eventId={id} kind="followup" step={step} ready={followupChecked} showDate={step.scheduled_on !== data.followups_due_on} />)}
            </ul>
            <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
              {data.closed && (
                <Button appearance="secondary" className="min-h-11" disabled={act.isPending} onClick={prepareFollowup}>
                  {followupCheckedOn || data.followups_planned ? "후속 글 다시 확인" : "새 글 확인하고 초안 만들기"}
                </Button>
              )}
            </div>
            {draftResult?.kind === "followup" && <DraftReceipt result={draftResult} id={id} className="mt-3 px-3" />}
          </JourneyStep>
          <JourneyStep id="results" timing="성과" title="이 행사의 결과와 다음 기획" current={current}
            status={planned ? "행사 후 집계" : undefined}>
            <JourneyLink to={analyticsPath}>이 행사 성과 분석</JourneyLink>
          </JourneyStep>
        </ol>
      </section>
    </div>
  );
}

function ScheduleEditor({ eventId, editable, start_time: startTime, end_time: endTime }: EventTimes & {
  eventId: string; editable?: boolean;
}) {
  const [editing, setEditing] = useState(false);
  const [start, setStart] = useState("");
  const [end, setEnd] = useState("");
  const [error, setError] = useState("");
  const toggle = useRef<HTMLButtonElement>(null);
  const returnFocus = useRef(false);
  const action = useAction<EventTimes>("PUT");
  const toast = useToast();
  const time = eventTimeRange(startTime, endTime);

  useLayoutEffect(() => {
    if (editing || action.isPending || !returnFocus.current) return;
    returnFocus.current = false;
    toggle.current?.focus();
  }, [editing, action.isPending]);

  function openEditor() {
    setStart(startTime ?? "");
    setEnd(endTime ?? "");
    setError("");
    setEditing(true);
  }

  function closeEditor() {
    returnFocus.current = true;
    setEditing(false);
  }

  function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (end && (!start || end <= start)) {
      setError("종료 시각은 같은 날의 시작 시각보다 늦어야 합니다.");
      return;
    }
    setError("");
    action.mutate({ path: `/api/events/${encodeURIComponent(eventId)}/schedule`, body: {
      start_time: start || null, end_time: end || null,
    } }, {
      onSuccess: () => {
        closeEditor();
        toast("행사 시간을 저장했습니다.");
      },
      onError: (failure) => setError(failure.message),
    });
  }

  return (
    <section id="schedule" tabIndex={-1} aria-labelledby="event-time-heading" className="min-w-0 border-t border-line px-4 sm:px-6">
      <div className="flex min-h-11 flex-wrap items-center justify-between gap-x-3 gap-y-1 py-1">
        <div className="flex min-w-0 flex-wrap items-baseline gap-x-3 gap-y-1">
          <h2 id="event-time-heading" className="flex items-center gap-2 text-sm font-semibold">
            <Clock3 size={16} className="shrink-0 text-ink-3" aria-hidden="true" />운영 시간
          </h2>
          <p className="num text-sm text-ink-2">{time ?? "시간 미등록"}
            {time && <span className="ms-1.5 text-xs">한국 시간</span>}
          </p>
        </div>
        {editable && <Button ref={toggle} type="button" appearance="subtle" aria-expanded={editing}
          aria-controls={editing ? "event-time-form" : undefined} disabled={action.isPending}
          className="!min-h-11 !px-2 !text-info sm:!min-h-9"
          onClick={editing ? closeEditor : openEditor}>{editing ? "접기" : "시간 수정"}</Button>}
      </div>
      {editing && <form id="event-time-form" onSubmit={save} className="border-t border-line pb-4 pt-3">
        <fieldset disabled={action.isPending} aria-describedby={error ? "event-time-error" : undefined}>
          <legend className="mb-2 text-xs font-medium text-ink-2">한국 시간 · 같은 날 기준</legend>
          <div className="grid max-w-[24rem] grid-cols-2 gap-3">
            <label className="flex min-w-0 flex-col gap-1 text-xs font-medium text-ink-2">시작 시각
              <input type="time" value={start} onChange={(event) => setStart(event.target.value)} className="input num w-full min-w-0" />
            </label>
            <label className="flex min-w-0 flex-col gap-1 text-xs font-medium text-ink-2">종료 시각
              <input type="time" value={end} onChange={(event) => setEnd(event.target.value)} className="input num w-full min-w-0" />
            </label>
          </div>
          {error && <p id="event-time-error" role="alert" className="mt-2 break-keep text-sm text-bad">{error}</p>}
          <div className="mt-3 flex flex-wrap items-center gap-2">
            <Button type="submit" appearance="primary" className="!min-h-11 sm:!min-h-9">{action.isPending ? "저장 중" : "시간 저장"}</Button>
            <Button type="button" appearance="subtle" className="!min-h-11 sm:!min-h-9" onClick={() => { setStart(""); setEnd(""); setError(""); }}>시간 지우기</Button>
          </div>
        </fieldset>
      </form>}
    </section>
  );
}

function programsSearch(state: unknown): string {
  const search = (state as { programsSearch?: unknown } | null)?.programsSearch;
  return typeof search === "string" ? search : "";
}

function currentStep(kind: WorkKind, groups: readonly { id: JourneyId; steps: Step[] }[]): JourneyId {
  if (kind !== "mail-due" && kind !== "mail-pending" && kind !== "mail-approved") return activeStep[kind];
  const key = kind === "mail-due" ? "due" : kind === "mail-pending" ? "pending" : "approved";
  return groups.find(({ steps }) => mailCounts(steps)[key] > 0)?.id ?? "first-touch";
}

function JourneyStep({ id, timing, title, status, current, children }: {
  id: JourneyId; timing: string; title: string; status?: string; current: JourneyId; children: ReactNode;
}) {
  const active = current === id;
  return (
    <li id={id} tabIndex={-1} aria-current={active ? "step" : undefined}
      className="relative ms-4 border-b border-line py-3.5 focus-visible:outline-offset-[-2px] last:border-b-0 sm:ms-6 sm:py-5">
      <span aria-hidden="true" className={clsx(
        "absolute -start-4 top-[1.375rem] size-2 -translate-x-[4.5px] rounded-full border sm:-start-6 sm:top-[1.75rem]",
        active ? "border-brand bg-brand ring-4 ring-brand-50" : "border-line-strong bg-canvas",
      )} />
      <div className="grid min-w-0 grid-cols-[auto_minmax(0,1fr)] items-start gap-x-2 sm:grid-cols-[4.75rem_minmax(0,1fr)] sm:gap-x-4">
        <span className={clsx("num whitespace-nowrap text-xs font-medium leading-6", active ? "text-info" : "text-ink-2")}>{timing}</span>
        <div className="flex min-w-0 flex-wrap items-baseline gap-x-2 gap-y-0.5 sm:gap-x-3">
          <h3 className="min-w-0 break-keep text-base font-semibold leading-6 [overflow-wrap:anywhere]">{title}</h3>
          {status && <span className={clsx("text-xs leading-5", active ? "font-medium text-info" : "text-ink-2")}>{status}</span>}
        </div>
        <div className="col-span-2 min-w-0 sm:col-span-1 sm:col-start-2">{children}</div>
      </div>
    </li>
  );
}

function JourneyLink({ to, children, ariaLabel, className }: { to: string; children: ReactNode; ariaLabel?: string; className?: string }) {
  const returnSearch = programsSearch(useLocation().state);
  return <Link to={to} aria-label={ariaLabel} state={returnSearch ? { programsSearch: returnSearch } : undefined}
    data-scroll-row={`program:${to}:${ariaLabel ?? ""}`}
    className={clsx("inline-flex min-h-11 max-w-full items-center gap-1 break-keep text-sm font-medium text-info [overflow-wrap:anywhere] hover:underline", className)}>
    {children}<ArrowRight size={16} className="shrink-0" aria-hidden="true" />
  </Link>;
}

function mailCounts(steps: Step[]) {
  return steps.reduce((counts, step) => ({
    pending: counts.pending + step.pending,
    approved: counts.approved + step.approved,
    due: counts.due + (step.approved_due ?? 0),
    sent: counts.sent + step.sent,
    skipped: counts.skipped + step.skipped,
  }), { pending: 0, approved: 0, due: 0, sent: 0, skipped: 0 });
}

function mailStatus(steps: Step[]) {
  const { due, pending, approved, sent, skipped } = mailCounts(steps);
  if (due) return "발송 기록 가능";
  if (pending) return "검토 대기";
  if (approved) return "승인 완료";
  if (sent) return "발송 기록 완료";
  if (skipped) return "발송 대상 제외";
}

function reviewPath(eventId: string, kind: MailKind, status: MailState = "pending", type?: Step["draft_kind"], due = false) {
  const params = new URLSearchParams({ event: eventId, kind });
  if (status !== "pending") params.set("status", status);
  if (type) params.set("type", type);
  if (due) params.set("due", "1");
  return `/review?${params}`;
}

function DraftReceipt({ result, id, className }: { result: DraftResult; id: string; className?: string }) {
  return (
    <div className={clsx("flex min-w-0 flex-wrap items-baseline justify-between gap-x-3 border-t border-line bg-canvas/60 py-2", className)}>
      <p role="status" className="break-keep text-sm font-medium text-ink [overflow-wrap:anywhere]">{result.text}</p>
      {result.saved > 0 && <JourneyLink to={reviewPath(id, result.kind)}>저장한 초안 열기</JourneyLink>}
    </div>
  );
}

function EventDraftShelf({ eventId, canInvite, invites, firstTouch, followups }: {
  eventId: string; canInvite: boolean; invites: Step[]; firstTouch: Step[]; followups: Step[];
}) {
  const stages = [
    { kind: "invite", label: "동료 초대", anchor: canInvite ? "#invites" : "#prepare", steps: invites },
    { kind: "d1", label: "감사·자료 안내", anchor: "#first-touch", steps: firstTouch },
    { kind: "followup", label: "후속 글 안내", anchor: "#followup", steps: followups },
  ] as const;
  const shown = stages.filter((stage) => stage.kind !== "invite" || canInvite || stage.steps.some((step) => step.total));

  return (
    <section aria-labelledby="draft-shelf-heading" className="mb-5 min-w-0 border-y border-line bg-white px-4 py-4 sm:mb-6 sm:px-6 sm:py-5">
      <h2 id="draft-shelf-heading" className="section-title mb-2">메일 진행 상태</h2>
      <ul className={clsx("grid min-w-0 divide-y divide-line border-y border-line lg:divide-x lg:divide-y-0",
        shown.length === 3 ? "lg:grid-cols-3" : "lg:grid-cols-2")}>
        {shown.map((stage) => {
          const counts = mailCounts(stage.steps);
          const next = counts.pending ? { status: "pending", count: counts.pending, label: "검토할 초안" } as const
            : counts.approved ? { status: "approved", count: counts.approved, label: "승인한 메일" } as const
              : counts.sent ? { status: "sent", count: counts.sent, label: "발송 기록" } as const
                : counts.skipped ? { status: "skipped", count: counts.skipped, label: "제외한 메일" } as const : null;
          return (
            <li key={stage.kind} className="min-w-0">
              <JourneyLink to={next ? reviewPath(eventId, stage.kind, next.status) : stage.anchor}
                ariaLabel={next ? `${stage.label} ${next.label} ${next.count}통` : `${stage.label} 준비 단계 보기`}
                className="w-full gap-x-2 px-2 py-1 hover:bg-canvas sm:px-3 lg:py-2">
                <span className="min-w-0 flex-1 font-semibold text-ink">{stage.label}</span>
                <span className="num text-right text-xs">{next ? `${next.label} ${next.count}통` : "작성된 초안 없음"}</span>
              </JourneyLink>
            </li>
          );
        })}
      </ul>
    </section>
  );
}

const DRAFT_AUDIENCE: Partial<Record<NonNullable<Step["draft_kind"]>, string>> = {
  thanks: "메일 수신에 동의한 참석자",
  thanks_ops_only: "메일 수신에 동의하지 않은 참석자에게 운영 안내만",
  absent_materials: "메일 수신에 동의한 불참자",
  colleague_invite: "동료와 함께 참석하도록 요청할 사람",
  content_followup: "메일 수신에 동의한 참석자 중 관심 있는 새 글이 있는 사람",
};

function StepRow({ eventId, kind, step, ready, showDate = true }: {
  eventId: string; kind: MailKind; step: Step; ready: boolean; showDate?: boolean;
}) {
  const scheduled = showDate ? step.scheduled_on : null;
  const { pending, approved, approved_due: due = 0, sent, skipped } = step;
  const hasState = pending || approved || sent || skipped;
  const status = step.total ? "선택한 날짜까지 발송 기록 없음" : ready ? "발송 대상 없음" : "작성된 초안 없음";
  const type = kind === "d1" ? step.draft_kind : undefined;
  return (
    <li className="min-w-0 py-2.5 text-sm">
      <div className="flex min-w-0 flex-wrap items-baseline justify-between gap-x-4 gap-y-0.5">
        <span className="break-keep font-medium">{step.label}</span>
        {scheduled && <span className="num text-xs text-ink-2">첫 발송 예정일 <time dateTime={scheduled}>{formatKoreanDate(scheduled, true)}</time></span>}
      </div>
      <p className="mt-0.5 break-keep text-xs leading-5 text-ink-2">{step.draft_kind ? DRAFT_AUDIENCE[step.draft_kind] ?? step.audience : step.audience}</p>
      {hasState ? (
        <div className="num flex flex-wrap items-baseline gap-x-4">
          {pending > 0 && <JourneyLink to={reviewPath(eventId, kind, "pending", type)} ariaLabel={`${step.label} 검토할 초안 ${pending}통`}>검토할 초안 {pending}통</JourneyLink>}
          {due > 0 && <JourneyLink to={reviewPath(eventId, kind, "approved", type, true)} ariaLabel={`${step.label} 발송 기록 가능 ${due}통`}>발송 기록 가능 {due}통</JourneyLink>}
          {approved > due && <JourneyLink to={reviewPath(eventId, kind, "approved", type)} ariaLabel={`${step.label} 승인한 메일 ${approved}통`}>승인 {approved}통</JourneyLink>}
          {sent > 0 && <JourneyLink to={reviewPath(eventId, kind, "sent", type)} ariaLabel={`${step.label} 발송 기록 ${sent}통`}>발송 기록 {sent}통</JourneyLink>}
          {skipped > 0 && <JourneyLink to={reviewPath(eventId, kind, "skipped", type)} ariaLabel={`${step.label} 제외한 메일 ${skipped}통`}>대상 제외 {skipped}통</JourneyLink>}
        </div>
      ) : <p className="mt-1 text-xs text-ink-2">{status}</p>}
    </li>
  );
}
