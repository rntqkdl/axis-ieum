import { Link } from "react-router-dom";
import { ChevronRight } from "lucide-react";
import clsx from "clsx";
import { useApi, type EventRow } from "../lib/api";
import { Badge, Empty, ErrorNote, Loading, PageHeader, fmtDate, pct } from "../components/ui";
import { STAGE } from "./Overview";

interface Milestone {
  day: string;
  title: string;
  steps: { label?: string; detail: string }[];
}

const MILESTONES: Milestone[] = [
  {
    day: "D0",
    title: "행사",
    steps: [{ detail: "참석, 사전 질문, 수신 동의를 연락처에 기록합니다." }],
  },
  {
    day: "D+1",
    title: "첫 연락",
    steps: [
      { label: "감사 메일", detail: "질문 답변, 재참석 인사, 관심 글을 보냅니다. 미동의자에게는 운영 안내를 보냅니다." },
      { label: "자료 전달", detail: "불참한 수신 동의자에게 발표 자료를 보냅니다." },
    ],
  },
  {
    day: "D+14",
    title: "관심 주제 새 글",
    steps: [{ detail: "관심 신호가 있는 수신 동의자에게 보냅니다. 연락 간격은 최소 7일입니다." }],
  },
];

const ONGOING = [
  { day: "D+0~6", title: "설문 수집", detail: "개인별 링크로 응답자를 식별합니다." },
  { day: "매일", title: "리드 재평가", detail: "MQL이 되거나 연락을 요청하면 영업에 전달합니다. 연락 기한은 7일입니다." },
];

export default function Programs() {
  const { data, error, isLoading } = useApi<EventRow[]>("/api/events", false);
  if (isLoading) return <Loading />;
  if (error || !data) return <ErrorNote error={error} />;

  return (
    <>
      <PageHeader title="행사 여정" />

      <section aria-labelledby="journey-protocol" className="mb-6 rounded-lg border border-line bg-white px-4 py-5 sm:px-5 lg:px-6">
        <h2 id="journey-protocol" className="mb-5 text-base font-semibold">표준 후속 여정</h2>
        <ol className="ml-1.5 grid gap-5 border-l border-line pl-5 sm:ml-0 sm:grid-cols-3 sm:gap-6 sm:border-l-0 sm:border-t sm:pl-0">
          {MILESTONES.map(({ day, title, steps }) => (
            <li key={day} className="relative min-w-0 sm:pt-3">
              <span aria-hidden="true" className="absolute -left-[25px] top-1.5 size-2 rounded-full bg-ink-3 ring-4 ring-white sm:-top-[5px] sm:left-0" />
              <p className="num text-sm font-semibold text-ink-2">{day}</p>
              <h3 className="mt-1 text-base font-semibold">{title}</h3>
              <ul className="mt-1.5 space-y-1.5 text-sm leading-5 text-ink-2">
                {steps.map(({ label, detail }) => (
                  <li key={detail}>{label && <span className="mr-1.5 font-medium text-ink">{label}</span>}{detail}</li>
                ))}
              </ul>
            </li>
          ))}
        </ol>
        <h3 className="mt-5 border-t border-line pt-4 text-sm font-medium text-ink-3">병행 업무</h3>
        <dl className="mt-2 grid gap-x-6 gap-y-3 sm:grid-cols-2">
          {ONGOING.map(({ day, title, detail }) => (
            <div key={day} className="grid grid-cols-[3.75rem_minmax(0,1fr)] items-baseline gap-x-3 gap-y-0.5 text-sm leading-5">
              <dt className="col-start-2 row-start-1 font-medium">{title}</dt>
              <dd className="num col-start-1 row-start-1 font-medium text-ink-2">{day}</dd>
              <dd className="col-start-2 text-ink-2">{detail}</dd>
            </div>
          ))}
        </dl>
      </section>

      <section aria-labelledby="programs-list">
        <div className="mb-2.5 flex items-baseline justify-between gap-3">
          <h2 id="programs-list" className="text-base font-semibold">행사별 진행</h2>
          <span className="num text-sm text-ink-2">{data.length}건</span>
        </div>
        <div className="divide-y divide-line rounded-lg border border-line bg-white">
          {data.length > 0 ? data.map((event) => <ProgramRow event={event} key={event.event_id} />) : (
            <Empty title="등록된 행사가 없습니다" />
          )}
        </div>
      </section>
    </>
  );
}

function ProgramRow({ event }: { event: EventRow }) {
  const stage = STAGE[event.stage];
  const metrics = [
    { label: "첫 연락 일정", value: event.first_touch_days === null ? "—" : `D+${event.first_touch_days}`,
      attention: event.first_touch_days !== null && !event.first_touch_on_target },
    { label: "맞춤 비율", value: event.thanks_sent > 0 ? `${pct(event.explicit, event.thanks_sent)}%` : "—" },
    { label: "D+14 글", value: `${event.followups}통` },
    { label: "리드", value: `${event.leads}명` },
    { label: "검토 대기", value: `${event.pending}통`, attention: event.pending > 0 },
  ];

  return (
    <Link to={`/programs/${event.event_id}`}
      className="group grid grid-cols-[minmax(0,1fr)_1rem] items-center gap-x-3 gap-y-3 px-4 py-4 transition-colors first:rounded-t-lg last:rounded-b-lg hover:bg-canvas focus-visible:bg-canvas focus-visible:outline-offset-[-2px] sm:px-5 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.15fr)_1rem] lg:gap-x-5 lg:px-6">
      <div className="min-w-0">
        <div className="mb-1 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-ink-2">
          <span className="num">{event.event_id} · <time dateTime={event.date}>{fmtDate(event.date, true)}</time></span>
          <span>{event.type}</span>
        </div>
        <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
          <h3 className="min-w-0 break-words text-base font-semibold leading-6 group-hover:text-brand group-focus-visible:underline">{event.name}</h3>
          <Badge tone={stage.tone} dot>{stage.label}</Badge>
        </div>
        <p className="num mt-1 text-sm text-ink-2">신청 {event.applied}명 · 참석 {event.attended}명</p>
      </div>
      <dl className="col-start-1 row-start-2 grid grid-cols-3 gap-x-2 gap-y-2.5 sm:grid-cols-5 lg:col-start-2 lg:row-start-1">
        {metrics.map(({ label, value, attention }) => (
          <div key={label} className="min-w-0">
            <dt className="text-xs text-ink-2">{label}</dt>
            <dd className={clsx("num mt-0.5 text-sm font-medium", attention && "font-semibold text-warn")}>{value}</dd>
          </div>
        ))}
      </dl>
      <ChevronRight size={16} aria-hidden="true" className="col-start-2 row-start-1 text-ink-3 group-hover:text-brand group-focus-visible:text-brand lg:col-start-3" />
    </Link>
  );
}
