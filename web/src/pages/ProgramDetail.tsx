import { Link, useLinkClickHandler, useLocation, useParams } from "react-router-dom";
import { Button, Divider } from "@fluentui/react-components";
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
  const location = useLocation();
  const toast = useToast();
  const { data, error, isLoading } = useApi<Detail>(`/api/events/${id}`, false);
  const act = useAction();
  const reviewPath = `/review?event=${encodeURIComponent(id ?? "")}`;
  const openReview = useLinkClickHandler<HTMLAnchorElement>(reviewPath);
  if (isLoading) return <Loading />;
  if (error || !data) return <ErrorNote error={error} />;

  const run = <Result,>(path: string, message: (result: Result) => string) => {
    if (act.isPending) return;
    act.mutate({ path }, { onSuccess: (result) => toast(message(result as Result)), onError: (error) => toast(error.message, "bad") });
  };

  const returnSearch = (location.state as { programsSearch?: unknown } | null)?.programsSearch;
  const returnTo = { pathname: "/programs", search: typeof returnSearch === "string" && returnSearch ? `?${returnSearch}` : "" };
  const pendingPath = act.isPending ? act.variables?.path : undefined;
  const closePath = `/api/events/${id}/close`;
  const approvePath = `/api/review/approve-auto?event=${id}`;
  const sendPath = `/api/review/send?event=${id}`;
  const followupsPath = `/api/events/${id}/followups`;
  const closed = data.messages > 0;
  const needsReview = closed && data.pending > 0;
  const canScheduleFollowups = closed && data.followups === 0;
  const approvedWaiting = data.steps.reduce((count, step) => count + step.approved, 0);
  const stage = STAGE[data.stage];

  const metrics = [
    {
      label: "첫 연락 일정",
      value: data.first_touch_days === null ? "—" : `D+${data.first_touch_days}`,
      hint: data.first_touch_days === null ? "목표 D+1 · 일정 없음"
        : data.first_touch_on_target ? "목표 D+1 충족" : "목표 D+1 초과",
      caution: data.first_touch_days !== null && !data.first_touch_on_target,
    },
    {
      label: "맞춤 비율",
      value: data.thanks_sent > 0 ? `${pct(data.explicit, data.thanks_sent)}%` : "—",
      hint: data.thanks_sent > 0 ? `${data.explicit} / ${data.thanks_sent}통` : "발송 기록 없음",
    },
    { label: "전달된 글", value: `${data.articles}건` },
    { label: "리드 전달", value: `${data.leads}명` },
  ];
  const participants = [
    { label: "참석", value: data.segments.attended, base: data.segments.attended + data.segments.absent },
    { label: "수신 동의 (참석자 중)", value: data.segments.consent, base: data.segments.attended },
    { label: "사전 질문 남김", value: data.segments.asked, base: data.segments.attended },
    { label: "재참석", value: data.segments.repeat, base: data.segments.attended },
  ];

  const stepsByTime = new Map<string, Step[]>();
  for (const step of data.steps) {
    const group = stepsByTime.get(step.when) ?? [];
    group.push(step);
    stepsByTime.set(step.when, group);
  }

  return (
    <>
      <Link to={returnTo} className="mb-2 inline-flex min-h-11 items-center gap-2 rounded-md text-sm font-medium text-ink-2 underline-offset-4 hover:text-brand hover:underline">
        <ArrowLeft size={16} aria-hidden="true" />행사 여정
      </Link>
      <PageHeader title={data.name}
        description={<span className="num flex flex-wrap gap-x-3 gap-y-0.5">
          <span>{data.event_id} · {data.type} · <time dateTime={data.date}>{fmtDate(data.date, true)}</time></span>
          <span>신청 {data.applied}명 · 참석 {data.attended}명 · 설문 응답 {data.survey_responses}건</span>
        </span>}
        actions={<Badge tone={stage.tone} dot>{stage.label}</Badge>} />

      <div className="grid items-start gap-6 xl:grid-cols-[minmax(0,1fr)_minmax(16rem,18rem)] xl:gap-7">
        <section aria-labelledby="event-journey" className="card min-w-0 overflow-hidden" aria-busy={act.isPending}>
          <header className="flex flex-wrap items-baseline justify-between gap-2 px-4 py-5 sm:px-6">
            <h2 id="event-journey" className="text-xl font-semibold">여정 단계</h2>
            <span className={clsx("num text-sm", data.pending ? "font-medium text-warn" : "text-ink-2")}>검토 대기 {data.pending}통</span>
          </header>
          <Divider />
          <ol className="divide-y divide-line">
            <li className="grid items-start sm:grid-cols-[7rem_minmax(0,1fr)]">
              <div className="border-b border-line bg-canvas px-4 py-3 sm:h-full sm:border-b-0 sm:border-r sm:py-5">
                <h3 className="flex flex-wrap items-baseline gap-x-2 sm:flex-col sm:gap-y-1">
                  <span className="num text-lg font-semibold">D0</span>
                  <time dateTime={data.date} className="num text-xs font-normal text-ink-2">{data.date}</time>
                </h3>
              </div>
              <div className="min-w-0 px-4 py-5 sm:px-6">
                <h4 className="text-base font-semibold">행사 종료 및 초안 만들기</h4>
                <p className="mt-1 text-sm text-ink-2">신청 {data.applied}명 · 참석 {data.attended}명</p>
                {!closed && (
                  <Button appearance="primary" className="mt-3 min-h-11 w-full sm:w-auto" disabled={act.isPending} icon={<FilePlus2 size={16} aria-hidden="true" />}
                    onClick={() => run<{ saved: number }>(closePath, (result) => `초안 ${result.saved}통을 만들었습니다`)}>
                    {pendingPath === closePath ? "종료 처리 중…" : "행사 종료 처리"}
                  </Button>
                )}
              </div>
            </li>
            {Array.from(stepsByTime, ([when, steps]) => {
              const [day, ...timingParts] = when.split(" ");
              const timing = timingParts.join(" ").replace(/^· /, "");
              return (
                <li key={when} className="grid items-start sm:grid-cols-[7rem_minmax(0,1fr)]">
                  <div className="border-b border-line bg-canvas px-4 py-3 sm:h-full sm:border-b-0 sm:border-r sm:py-5">
                    <h3 className="flex flex-wrap items-baseline gap-x-2 sm:flex-col sm:gap-y-1">
                      <span className="num text-lg font-semibold">{day}</span>
                      {timing && <span className="num text-xs font-normal text-ink-2">{timing}</span>}
                    </h3>
                  </div>
                  <div className="min-w-0 px-4 py-1 sm:px-6">
                    {day === "D+1" && (needsReview || approvedWaiting > 0) && (
                      <div className="border-b border-line py-4">
                        <h4 className="text-base font-semibold">행사 전체 메일 작업</h4>
                        <p id="program-record-notice" className="num mt-1 text-sm text-ink-2">
                          검토 대기 {data.pending}통 · 여정 승인분 {approvedWaiting}통
                        </p>
                        <div role="group" aria-label="행사 전체 메일 작업" className="mt-3 grid gap-2 sm:flex sm:flex-wrap">
                          {needsReview && (
                            <>
                              <Button as="a" appearance="primary" href={reviewPath} onClick={openReview} className="min-h-11">
                                검토함에서 보기
                              </Button>
                              <Button className="min-h-11" disabled={act.isPending} icon={<FileCheck2 size={16} aria-hidden="true" />}
                                onClick={() => run<{ approved: number }>(approvePath, (result) => `${result.approved}통 자동 승인`)}>
                                {pendingPath === approvePath ? "자동 승인 중…" : "자동 승인 실행"}
                              </Button>
                            </>
                          )}
                          {approvedWaiting > 0 && (
                            <Button appearance={needsReview || !closed ? "secondary" : "primary"} className="min-h-11"
                              disabled={act.isPending} icon={<Send size={16} aria-hidden="true" />} aria-describedby="program-record-notice"
                              onClick={() => run<{ sent: number }>(sendPath, (result) => `${result.sent}통 발송 기록`)}>
                              {pendingPath === sendPath ? "기록 남기는 중…" : "승인분 발송 기록"}
                            </Button>
                          )}
                        </div>
                      </div>
                    )}
                    {day === "D+14" && canScheduleFollowups && (
                      <div className="border-b border-line py-4">
                        <Button appearance={needsReview || approvedWaiting > 0 ? "secondary" : "primary"} className="min-h-11 w-full sm:w-auto"
                          disabled={act.isPending} icon={<CalendarPlus size={16} aria-hidden="true" />}
                          onClick={() => run<{ saved: number; deferred: number }>(followupsPath,
                            (result) => `후속 글 ${result.saved}통 예약 (간격 조정 ${result.deferred})`)}>
                          {pendingPath === followupsPath ? "예약 중…" : "D+14 후속 글 예약"}
                        </Button>
                      </div>
                    )}
                    <ul className="divide-y divide-line">
                      {steps.map((step) => <StepRow key={step.label} step={step} closed={closed} />)}
                    </ul>
                  </div>
                </li>
              );
            })}
          </ol>
        </section>

        <aside aria-label="행사 요약" className="card grid min-w-0 overflow-hidden md:grid-cols-2 xl:grid-cols-1">
          <section aria-labelledby="event-metrics" className="px-4 py-5 sm:px-6 md:border-r md:border-line xl:border-b xl:border-r-0">
            <h2 id="event-metrics" className="mb-4 text-lg font-semibold">행사 지표</h2>
            <dl className="grid grid-cols-2 gap-x-3 gap-y-4">
              {metrics.map(({ label, value, hint, caution }) => (
                <div key={label} className="min-w-0">
                  <dt className="text-sm text-ink-2">{label}</dt>
                  <dd className={clsx("num mt-0.5 text-lg font-semibold", caution && "text-warn")}>{value}</dd>
                  {hint && <dd className="text-xs leading-5 text-ink-2">{hint}</dd>}
                </div>
              ))}
            </dl>
          </section>
          <section aria-labelledby="event-participants" className="border-t border-line px-4 py-5 sm:px-6 md:border-t-0">
            <h2 id="event-participants" className="mb-4 text-lg font-semibold">참가자 구성</h2>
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
        </aside>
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
    <li className="grid min-w-0 gap-x-5 gap-y-2.5 py-4 md:grid-cols-[minmax(0,1fr)_minmax(0,1.18fr)]">
      <div className="min-w-0">
        <h4 className="text-base font-semibold">{step.label}</h4>
        <p className="mt-0.5 text-sm text-ink-2">{step.audience}</p>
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
