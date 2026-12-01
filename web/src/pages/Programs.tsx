import { Link, useSearchParams } from "react-router-dom";
import { Button, Divider, Input, Tab, TabList } from "@fluentui/react-components";
import { ChevronRight, Search } from "lucide-react";
import clsx from "clsx";
import { useApi, useAsOf, type EventRow } from "../lib/api";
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

const STAGE_FILTERS = [
  { value: "all", label: "전체" },
  { value: "not_started", label: "종료 처리 전" },
  { value: "review", label: "검토 중" },
  { value: "nurture", label: "후속 진행" },
  { value: "complete", label: "완료" },
  { value: "upcoming", label: "예정" },
] as const;

function statusFor(event: EventRow, asOf: string) {
  return event.stage === "not_started" && event.date > asOf ? "upcoming" : event.stage;
}

export default function Programs() {
  const { data, error, isLoading } = useApi<EventRow[]>("/api/events", false);
  const { asOf } = useAsOf();
  const [params, setParams] = useSearchParams();
  const stage = STAGE_FILTERS.find(({ value }) => value === params.get("stage"))?.value ?? "all";
  const query = params.get("q") ?? "";
  if (isLoading) return <Loading />;
  if (error || !data) return <ErrorNote error={error} />;

  const keyword = query.trim().toLowerCase();
  const returnSearch = params.toString();
  const matchesSearch = data.filter((event) =>
    !keyword || `${event.name} ${event.event_id} ${event.type} ${event.date}`.toLowerCase().includes(keyword));
  const events = matchesSearch.filter((event) => stage === "all" || statusFor(event, asOf) === stage);
  const filterCounts = new Map<string, number>([["all", matchesSearch.length]]);
  for (const event of matchesSearch) {
    const status = statusFor(event, asOf);
    filterCounts.set(status, (filterCounts.get(status) ?? 0) + 1);
  }

  const setFilter = (key: "stage" | "q", value: string | null, replace = false) => {
    setParams((previous) => {
      const next = new URLSearchParams(previous);
      if (value) next.set(key, value);
      else next.delete(key);
      return next;
    }, { replace });
  };

  return (
    <>
      <PageHeader title="행사 여정" description={`기준일 ${fmtDate(asOf, true)}`} />

      <div className="grid items-start gap-6 xl:grid-cols-[minmax(0,1fr)_minmax(16rem,18rem)] xl:gap-7">
        <section aria-labelledby="programs-list" className="card min-w-0 overflow-hidden">
          <div className="space-y-3 px-4 pt-4 sm:px-6 sm:pt-6">
            <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
              <h2 id="programs-list" className="text-xl font-semibold">행사별 진행</h2>
              <span className="num text-sm text-ink-2" role="status">{events.length}건</span>
            </div>
            <Input aria-label="행사 검색" placeholder="행사명, 번호, 유형으로 검색" value={query} size="large"
              className="min-h-11 w-full sm:max-w-sm" style={{ minWidth: 0 }} contentBefore={<Search size={18} aria-hidden="true" />}
              onChange={(_, change) => setFilter("q", change.value, true)} />
            <TabList aria-label="행사 진행 상태" className="flex-wrap" selectedValue={stage}
              onTabSelect={(_, selection) => {
                const next = STAGE_FILTERS.find(({ value }) => value === selection.value)?.value;
                if (next) setFilter("stage", next === "all" ? null : next);
              }}>
              {STAGE_FILTERS.map(({ value, label }) => (
                <Tab key={value} id={`program-stage-${value}`} aria-controls="programs-results" value={value}
                  className="min-h-11 whitespace-nowrap">
                  {label} <span className="num ml-1 text-ink-2">{filterCounts.get(value) ?? 0}</span>
                </Tab>
              ))}
            </TabList>
          </div>
          <Divider />
          <div id="programs-results" role="tabpanel" tabIndex={0} aria-labelledby={`program-stage-${stage}`} className="focus-visible:outline-offset-[-2px]">
            {events.length > 0 ? (
              <ul className="divide-y divide-line">
                {events.map((event) => (
                  <li key={event.event_id}>
                    <ProgramRow event={event} status={statusFor(event, asOf)} returnSearch={returnSearch} />
                  </li>
                ))}
              </ul>
            ) : data.length ? (
              <Empty title="조건에 맞는 행사가 없습니다">
                <Button appearance="subtle" onClick={() => setParams((previous) => {
                  const next = new URLSearchParams(previous);
                  next.delete("q");
                  next.delete("stage");
                  return next;
                })}>필터 초기화</Button>
              </Empty>
            ) : <Empty title="등록된 행사가 없습니다" />}
          </div>
        </section>
        <JourneyProtocol />
      </div>
    </>
  );
}

function JourneyProtocol() {
  return (
    <aside aria-labelledby="journey-protocol" className="card min-w-0 px-4 py-5 sm:px-6">
      <h2 id="journey-protocol" className="mb-5 text-lg font-semibold">표준 후속 여정</h2>
      <ol className="ml-1 grid gap-y-5 border-l border-line pl-4">
        {MILESTONES.map(({ day, title, steps }) => (
          <li key={day} className="relative min-w-0">
            <span aria-hidden="true" className="absolute -left-[21px] top-1.5 size-2 rounded-full bg-ink-3 ring-4 ring-white" />
            <h3 className="text-base font-semibold"><span className="num mr-2 text-ink-2">{day}</span>{title}</h3>
            <ul className="mt-1 space-y-1 text-sm leading-relaxed text-ink-2">
              {steps.map(({ label, detail }) => (
                <li key={detail}>{label && <span className="mr-1 font-medium text-ink">{label}</span>}{detail}</li>
              ))}
            </ul>
          </li>
        ))}
      </ol>
      <Divider className="my-4" />
      <h3 className="text-base font-semibold">병행 업무</h3>
      <dl className="mt-3 grid gap-y-3">
        {ONGOING.map(({ day, title, detail }) => (
          <div key={day} className="grid grid-cols-[3.5rem_minmax(0,1fr)] gap-x-2 gap-y-0.5 text-sm leading-relaxed">
            <dt className="col-start-2 row-start-1 font-medium">{title}</dt>
            <dd className="num col-start-1 row-start-1 font-medium text-ink-2">{day}</dd>
            <dd className="col-start-2 text-ink-2">{detail}</dd>
          </div>
        ))}
      </dl>
    </aside>
  );
}

function ProgramRow({ event, status, returnSearch }: { event: EventRow; status: ReturnType<typeof statusFor>; returnSearch: string }) {
  const stage = status === "upcoming" ? { label: "예정", tone: "neutral" as const } : STAGE[status];
  const metrics = [
    { label: "첫 연락 일정", value: event.first_touch_days === null ? "—" : `D+${event.first_touch_days}`,
      attention: event.first_touch_days !== null && !event.first_touch_on_target },
    { label: "맞춤 비율", value: event.thanks_sent > 0 ? `${pct(event.explicit, event.thanks_sent)}%` : "—" },
    { label: "D+14 글", value: `${event.followups}통` },
    { label: "리드", value: `${event.leads}명` },
    { label: "검토 대기", value: `${event.pending}통`, attention: event.pending > 0 },
  ];

  return (
    <Link to={`/programs/${event.event_id}`} state={{ programsSearch: returnSearch }}
      className="group grid grid-cols-[minmax(0,1fr)_1rem] items-center gap-x-3 gap-y-4 px-4 py-4 transition-colors hover:bg-canvas focus-visible:bg-canvas focus-visible:outline-offset-[-2px] sm:px-6 sm:py-5 2xl:grid-cols-[minmax(0,1fr)_minmax(0,1.15fr)_1rem] 2xl:gap-x-5">
      <div className="min-w-0">
        <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
          <h3 className="min-w-0 break-keep text-lg font-semibold [overflow-wrap:anywhere] group-hover:text-brand group-focus-visible:underline">{event.name}</h3>
          <Badge tone={stage.tone} dot>{stage.label}</Badge>
        </div>
        <div className="num mt-1 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-sm text-ink-2">
          <span>{event.event_id} · <time dateTime={event.date}>{fmtDate(event.date, true)}</time></span>
          <span>{event.type}</span>
          <span>신청 {event.applied}명 · 참석 {event.attended}명</span>
        </div>
      </div>
      <dl className="col-span-2 row-start-2 grid grid-cols-3 gap-x-3 gap-y-3 sm:grid-cols-5 2xl:col-span-1 2xl:col-start-2 2xl:row-start-1">
        {metrics.map(({ label, value, attention }) => (
          <div key={label} className="min-w-0">
            <dt className="text-sm text-ink-2">{label}</dt>
            <dd className={clsx("num mt-0.5 text-base font-medium", attention && "font-semibold text-warn")}>{value}</dd>
          </div>
        ))}
      </dl>
      <ChevronRight size={16} aria-hidden="true" className="col-start-2 row-start-1 text-ink-3 group-hover:text-brand group-focus-visible:text-brand 2xl:col-start-3" />
    </Link>
  );
}
