import { Link, useParams } from "react-router-dom";
import { ArrowLeft, CalendarPlus, FileCheck2, FilePlus2, Send } from "lucide-react";
import clsx from "clsx";
import { useAction, useApi, type EventRow } from "../lib/api";
import { Badge, ErrorNote, Loading, PageHeader, fmtDate, pct, useToast } from "../components/ui";
import { STAGE } from "./Overview";

interface Step {
  label: string;
  when: string;
  audience: string;
  total: number;
  pending: number;
  approved: number;
  sent: number;
  skipped: number;
}

interface Detail extends EventRow {
  segments: { attended: number; absent: number; consent: number; asked: number; repeat: number };
  steps: Step[];
}

export default function ProgramDetail() {
  const { id } = useParams();
  const toast = useToast();
  const { data, error, isLoading } = useApi<Detail>(`/api/events/${id}`, false);
  const act = useAction();
  if (isLoading) return <Loading />;
  if (error || !data) return <ErrorNote error={error} />;

  const run = <Result,>(path: string, message: (result: Result) => string) => {
    if (act.isPending) return;
    act.mutate({ path }, { onSuccess: (result) => toast(message(result as Result)), onError: (error) => toast(error.message, "bad") });
  };
  const pendingPath = act.isPending ? act.variables?.path : undefined;
  const closePath = `/api/events/${id}/close`;
  const approvePath = `/api/review/approve-auto?event=${id}`;
  const sendPath = `/api/review/send?event=${id}`;
  const followupsPath = `/api/events/${id}/followups`;
  const closed = data.messages > 0;
  const needsReview = closed && data.pending > 0;
  const canScheduleFollowups = closed && data.followups === 0;
  const approvedWaiting = data.steps.reduce((count, step) => count + step.approved, 0);
  const s = data.segments;
  const stage = STAGE[data.stage];

  const metrics = [
    {
      label: "첫 연락 일정",
      value: data.first_touch_days === null ? "—" : `D+${data.first_touch_days}`,
      hint: data.first_touch_days === null ? "목표 D+1 · 일정 없음"
        : data.first_touch_on_target ? "목표 D+1 충족" : "목표 D+1 초과",
      late: data.first_touch_days !== null && !data.first_touch_on_target,
    },
    {
      label: "맞춤 비율",
      value: data.thanks_sent > 0 ? `${pct(data.explicit, data.thanks_sent)}%` : "—",
      hint: data.thanks_sent > 0 ? `${data.explicit} / ${data.thanks_sent}통` : "발송 기록 없음",
    },
    { label: "전달된 글", value: `${data.articles}건` },
    { label: "리드 전달", value: `${data.leads}명` },
    { label: "검토 대기", value: `${data.pending}통`, late: data.pending > 0 },
  ];
  const participants = [
    { label: "참석", value: s.attended, base: s.attended + s.absent },
    { label: "수신 동의 (참석자 중)", value: s.consent, base: s.attended },
    { label: "사전 질문 남김", value: s.asked, base: s.attended },
    { label: "재참석", value: s.repeat, base: s.attended },
  ];

  const stepsByTime = new Map<string, Step[]>();
  for (const step of data.steps) {
    const group = stepsByTime.get(step.when) ?? [];
    group.push(step);
    stepsByTime.set(step.when, group);
  }

  return (
    <>
      <Link to="/programs" className="mb-2 inline-flex min-h-11 items-center gap-1.5 rounded-md text-sm font-medium text-ink-2 underline-offset-4 hover:text-brand hover:underline sm:min-h-8">
        <ArrowLeft size={16} aria-hidden="true" />행사 여정
      </Link>
      <PageHeader title={data.name}
        description={<span className="num">{data.event_id} · {data.type} · <time dateTime={data.date}>{fmtDate(data.date, true)}</time> · 신청 {data.applied}명 · 참석 {data.attended}명 · 설문 응답 {data.survey_responses}건</span>}
        actions={<Badge tone={stage.tone} dot>{stage.label}</Badge>} />

      {(!closed || needsReview || approvedWaiting > 0 || canScheduleFollowups) && (
        <div className="mb-5 space-y-2" aria-busy={act.isPending}>
          <div role="group" aria-label="행사 작업" className="flex flex-wrap items-center gap-2">
            {!closed && (
              <button type="button" className="btn-primary h-11 sm:h-9" disabled={act.isPending}
                onClick={() => run<{ saved: number }>(closePath, (result) => `초안 ${result.saved}통을 만들었습니다`)}>
                <FilePlus2 size={15} aria-hidden="true" />{pendingPath === closePath ? "종료 처리 중…" : "행사 종료 처리"}
              </button>
            )}
            {needsReview && (
              <>
                <Link to={`/review?event=${id}`} className="btn-primary h-11 sm:h-9">검토함에서 보기</Link>
                <button type="button" className="btn-secondary h-11 sm:h-9" disabled={act.isPending}
                  onClick={() => run<{ approved: number }>(approvePath, (result) => `${result.approved}통 자동 승인`)}>
                  <FileCheck2 size={15} aria-hidden="true" />{pendingPath === approvePath ? "자동 승인 중…" : "자동 승인 실행"}
                </button>
              </>
            )}
            {approvedWaiting > 0 && (
              <button type="button" aria-describedby="program-record-notice"
                className={clsx("h-11 sm:h-9", needsReview || !closed ? "btn-secondary" : "btn-primary")} disabled={act.isPending}
                onClick={() => run<{ sent: number }>(sendPath, (result) => `${result.sent}통 발송 기록`)}>
                <Send size={15} aria-hidden="true" />{pendingPath === sendPath ? "기록 남기는 중…" : "승인분 발송"}
              </button>
            )}
            {canScheduleFollowups && (
              <button type="button" className={clsx("h-11 sm:h-9", needsReview || approvedWaiting > 0 ? "btn-secondary" : "btn-primary")}
                disabled={act.isPending} onClick={() => run<{ saved: number; deferred: number }>(followupsPath,
                  (result) => `후속 글 ${result.saved}통 예약 (간격 조정 ${result.deferred})`)}>
                <CalendarPlus size={15} aria-hidden="true" />{pendingPath === followupsPath ? "예약 중…" : "D+14 후속 글 예약"}
              </button>
            )}
          </div>
          {approvedWaiting > 0 && <p id="program-record-notice" className="text-sm text-ink-2">승인된 메일 {approvedWaiting}통의 발송 기록을 남깁니다.</p>}
        </div>
      )}

      <dl aria-label="행사 지표" className="mb-6 grid grid-cols-2 gap-x-4 gap-y-4 border-y border-line py-4 sm:grid-cols-3 lg:grid-cols-5">
        {metrics.map(({ label, value, hint, late }) => (
          <div key={label} className="min-w-0">
            <dt className="text-sm text-ink-2">{label}</dt>
            <dd className={clsx("num mt-0.5 text-xl font-semibold leading-7", late && "text-warn")}>{value}</dd>
            {hint && <dd className="mt-0.5 text-xs leading-5 text-ink-2">{hint}</dd>}
          </div>
        ))}
      </dl>

      <div className="grid items-start gap-5 xl:grid-cols-[minmax(0,1fr)_minmax(16rem,19rem)]">
        <section aria-labelledby="event-journey" className="min-w-0 rounded-lg border border-line bg-white px-4 py-5 sm:px-5 lg:px-6">
          <h2 id="event-journey" className="mb-4 text-base font-semibold">여정 단계</h2>
          <ol className="ml-1.5 space-y-5 border-l border-line pl-5">
            {Array.from(stepsByTime, ([when, steps]) => {
              const [day, ...timingParts] = when.split(" ");
              const timing = timingParts.join(" ").replace(/^· /, "");
              return (
                <li key={when} className="relative min-w-0">
                  <span aria-hidden="true" className="absolute -left-[25px] top-2 size-2 rounded-full bg-ink-3 ring-4 ring-white" />
                  <h3 className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5">
                    <span className="num text-base font-semibold">{day}</span>
                    {timing && <span className="num text-sm font-normal text-ink-2">{timing}</span>}
                  </h3>
                  <ul className="mt-2 divide-y divide-line border-t border-line">
                    {steps.map((step) => <StepRow key={step.label} step={step} closed={closed} />)}
                  </ul>
                </li>
              );
            })}
          </ol>
        </section>

        <section aria-labelledby="event-participants" className="rounded-lg border border-line bg-white px-4 py-5 sm:px-5">
          <h2 id="event-participants" className="mb-3 text-base font-semibold">참가자 구성</h2>
          <dl className="divide-y divide-line">
            {participants.map(({ label, value, base }) => (
              <div key={label} className="grid grid-cols-[minmax(0,1fr)_auto] items-baseline gap-x-2 gap-y-2 py-3 first:pt-0 last:pb-0">
                <dt className="text-sm text-ink-2">{label}</dt>
                <dd className="num text-sm font-medium">{value}<span className="font-normal text-ink-2"> / {base}</span></dd>
                <dd aria-hidden="true" className="col-span-2 h-1 overflow-hidden rounded-full bg-line">
                  <div className="h-full bg-ink-3" style={{ width: `${pct(value, base)}%` }} />
                </dd>
              </div>
            ))}
          </dl>
        </section>
      </div>
    </>
  );
}

function StepRow({ step, closed }: { step: Step; closed: boolean }) {
  const statuses = [
    { label: "발송 기록", count: step.sent, color: "bg-brand" },
    { label: "승인", count: step.approved, color: "bg-brand-100" },
    { label: "검토", count: step.pending, color: "bg-warn" },
    { label: "제외", count: step.skipped, color: "bg-ink-3" },
  ];
  return (
    <li className="grid min-w-0 gap-x-4 gap-y-2 py-3 sm:grid-cols-[minmax(0,1fr)_minmax(0,1.2fr)]">
      <div className="min-w-0">
        <h4 className="text-sm font-semibold">{step.label}</h4>
        <p className="mt-0.5 text-xs leading-5 text-ink-2">{step.audience}</p>
      </div>
      <div className="min-w-0">
        <p className="num text-sm font-medium">초안 {step.total}통</p>
        {step.total === 0 ? (
          <p className="mt-0.5 text-xs text-ink-2">{closed ? "대상 없음" : "종료 처리 전"}</p>
        ) : (
          <>
            <div aria-hidden="true" className="my-1.5 flex h-1 gap-px overflow-hidden rounded-full bg-line">
              {statuses.filter(({ count }) => count > 0).map(({ label, count, color }) => (
                <span key={label} className={clsx("basis-0", color)} style={{ flexGrow: count }} />
              ))}
            </div>
            <dl className="num flex flex-wrap gap-x-3 gap-y-0.5 text-xs text-ink-2">
              {statuses.filter(({ label, count }) => label !== "제외" || count > 0).map(({ label, count }) => (
                <div key={label} className="flex items-baseline gap-1">
                  <dt>{label}</dt><dd className="font-medium text-ink">{count}</dd>
                </div>
              ))}
            </dl>
          </>
        )}
      </div>
    </li>
  );
}
