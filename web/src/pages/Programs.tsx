import { useRef } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { Button, Input, Tab, TabList } from "@fluentui/react-components";
import { ChevronRight, ListFilter, Search, X } from "lucide-react";
import clsx from "clsx";
import { useApi, useAsOf, type EventRow } from "../lib/api";
import { eventWork } from "../lib/programWork";
import { eventTimeRange } from "../lib/schedule";
import { Empty, ErrorNote, Loading, PageHeader, Segmented } from "../components/ui";
import ProgramCalendar from "../components/ProgramCalendar";
import { STAGE } from "./Overview";

const STAGE_FILTERS = [
  { value: "all", label: "전체" },
  { value: "not_started", label: "종료 처리 전" },
  { value: "review", label: "메일 처리 중" },
  { value: "nurture", label: "후속 진행" },
  { value: "complete", label: "메일 처리 완료" },
  { value: "upcoming", label: "예정" },
] as const;

type Stage = typeof STAGE_FILTERS[number]["value"];
type ProgramView = "list" | "calendar";
type PortfolioRow = { event: EventRow; status: Exclude<Stage, "all">; work: ReturnType<typeof eventWork> };

const WORK_GROUPS = [
  { id: "active", label: "처리할 행사", matches: (priority: number) => priority < 5 },
  { id: "upcoming", label: "예정 행사", matches: (priority: number) => priority === 5 },
  { id: "waiting", label: "발송·후속 일정", matches: (priority: number) => priority === 6 },
  { id: "history", label: "성과와 기록", matches: (priority: number) => priority >= 7 },
] as const;

const PORTFOLIO_COLUMNS = "[@container_(min-width:46rem)]:grid-cols-[3.5rem_minmax(0,1.35fr)_minmax(7rem,0.52fr)_minmax(11rem,0.85fr)_1rem] [@container_(min-width:46rem)]:gap-x-5";

function statusFor(event: EventRow, asOf: string) {
  return event.stage === "not_started" && event.date > asOf ? "upcoming" : event.stage;
}

function workDate(row: PortfolioRow) {
  return row.work.kind === "followup-wait" ? row.event.followups_due_on : row.event.next_approved_on ?? "9999-12-31";
}

export default function Programs() {
  const { data, error, isLoading } = useApi<EventRow[]>("/api/events");
  const { asOf } = useAsOf();
  const [params, setParams] = useSearchParams();
  const searchField = useRef<HTMLInputElement>(null);
  const stage = STAGE_FILTERS.find(({ value }) => value === params.get("stage"))?.value ?? "all";
  const query = params.get("q") ?? "";
  const view: ProgramView = params.get("view") === "calendar" ? "calendar" : "list";
  if (isLoading) return <Loading />;
  if (error || !data) return <ErrorNote error={error} />;

  const keyword = query.trim().toLowerCase();
  const returnSearch = params.toString();
  const matchesSearch = data.filter((event) =>
    !keyword || `${event.name} ${event.event_id} ${event.type} ${event.date}`.toLowerCase().includes(keyword));
  const filterCounts = new Map<string, number>([["all", matchesSearch.length]]);
  const rows: PortfolioRow[] = [];
  for (const event of matchesSearch) {
    const status = statusFor(event, asOf);
    filterCounts.set(status, (filterCounts.get(status) ?? 0) + 1);
    if (stage === "all" || stage === status) rows.push({ event, status, work: eventWork(event, asOf) });
  }
  const filters = STAGE_FILTERS.map(({ value, label }) => ({ value, label, count: filterCounts.get(value) ?? 0 }));

  const setFilter = (key: "stage" | "q" | "view", value: string | null, replace = false) => {
    setParams((previous) => {
      const next = new URLSearchParams(previous);
      if (value) next.set(key, value);
      else next.delete(key);
      return next;
    }, { replace });
  };

  const selectStage = (next: Stage) => {
    if (next !== stage) setFilter("stage", next === "all" ? null : next);
  };
  const clearFilters = () => setParams((previous) => {
    const next = new URLSearchParams(previous);
    next.delete("q");
    next.delete("stage");
    return next;
  });

  const selectCalendarDate = (month: string, date: string | null, replace = false) => {
    setParams((previous) => {
      const next = new URLSearchParams(previous);
      next.set("month", month);
      if (date) next.set("date", date);
      else next.delete("date");
      return next;
    }, { replace });
  };

  return (
    <>
      <PageHeader title="행사 여정" actions={
        <Segmented<ProgramView> label="행사 보기 방식" value={view}
          options={[{ value: "list", label: "목록" }, { value: "calendar", label: "달력" }]}
          onChange={(next) => { if (next !== view) setFilter("view", next === "calendar" ? next : null); }}
          className="border border-line bg-white p-0.5 [&_button]:!min-w-14" />
      } />

      <div className="max-w-[70rem]">
        <section aria-labelledby="programs-list" className="min-w-0 border border-line bg-white [container-type:inline-size]">
          <div className="grid min-w-0 gap-2.5 p-3 sm:gap-3 sm:px-6 sm:pb-3 sm:pt-5 [@container_(min-width:36rem)]:grid-cols-[minmax(0,1fr)_minmax(12rem,22rem)] [@container_(min-width:36rem)]:items-center">
            <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
              <h2 id="programs-list" className="section-title">{view === "calendar" ? "행사 일정" : "행사별 진행"}</h2>
              <span className={clsx("num text-sm font-medium text-ink-2", view === "list" && "sr-only")} role="status">
                {view === "calendar" ? "전체 기간 " : "검색 결과 "}{rows.length}건
              </span>
            </div>
            <div className="relative min-w-0">
              <Input ref={searchField} aria-label="행사 검색" placeholder="행사명, 번호, 유형" value={query} size="large"
                className={clsx("min-h-11 w-full", query && "!pe-12")} style={{ minWidth: 0 }}
                contentBefore={<Search size={16} aria-hidden="true" />}
                onChange={(_, change) => setFilter("q", change.value, true)} />
              {query && (
                <Button type="button" appearance="subtle" aria-label="행사 검색어 지우기"
                  className="!absolute !inset-y-0 !end-0 !min-h-11 !min-w-11"
                  icon={<X size={16} aria-hidden="true" />} onClick={() => {
                    setFilter("q", null, true);
                    searchField.current?.focus({ preventScroll: true });
                  }} />
              )}
            </div>
            {view === "calendar" && (
              <div className="flex min-w-0 items-center justify-between gap-2 border-t border-line pt-2 sm:hidden">
                <label htmlFor="calendar-stage" className="text-xs font-medium text-ink-2">행사 진행 상태</label>
                <select id="calendar-stage" className="input min-w-0 max-w-[60%] px-2 text-xs" value={stage}
                  onChange={(event) => {
                    const selected = filters.find((filter) => filter.value === event.target.value);
                    if (selected) selectStage(selected.value);
                  }}>
                  {filters.map(({ value, label, count }) => <option key={value} value={value}>{label} {count}건</option>)}
                </select>
              </div>
            )}
            <div className={clsx("col-span-full min-w-0", view === "calendar" && "hidden sm:block")}>
              <p id="program-stage-label" className="mb-1 flex items-center gap-1.5 text-xs font-medium text-ink-2 sm:sr-only">
                <ListFilter size={16} aria-hidden="true" />행사 진행 상태
              </p>
              <TabList aria-labelledby="program-stage-label" className="min-w-0 !grid !grid-cols-3 border-t border-line sm:!flex sm:!flex-wrap" selectedValue={stage}
                onTabSelect={(_, { value }) => {
                  const selected = filters.find((filter) => filter.value === value);
                  if (selected) selectStage(selected.value);
                }}>
                {filters.map(({ value, label, count }) => (
                  <Tab key={value} id={`program-stage-${value}`} aria-controls="programs-results" value={value}
                    content={{ className: "max-sm:min-w-0 max-sm:!px-0 max-sm:!text-xs max-sm:!leading-4" }}
                    className="min-w-0 !min-h-11 !justify-start !rounded-none !px-1.5 !text-left aria-selected:!bg-brand-50/70 aria-selected:!text-info max-sm:!grid-cols-[minmax(0,1fr)] sm:!justify-center sm:whitespace-nowrap sm:!px-3">
                    <span className="flex min-w-0 items-baseline gap-1">
                      <span className="min-w-0 break-keep [overflow-wrap:anywhere]">{label}</span><span className="num shrink-0 text-ink-2">{count}</span>
                    </span>
                  </Tab>
                ))}
              </TabList>
            </div>
          </div>

          <div id="programs-results" role="tabpanel" tabIndex={0} aria-labelledby={`program-stage-${stage}`} className="focus-visible:outline-offset-[-2px]">
            {view === "calendar" ? (
              <ProgramCalendar events={rows.map(({ event }) => event)} asOf={asOf}
                dateParam={params.get("date")} monthParam={params.get("month")}
                includeUnscopedTasks={stage === "all" && !keyword} onNavigate={selectCalendarDate} returnSearch={returnSearch} />
            ) : (
              <ProgramList rows={rows} asOf={asOf} returnSearch={returnSearch} hasEvents={Boolean(data.length)} onClear={clearFilters} />
            )}
          </div>
        </section>
        {view === "list" && <JourneyReference />}
      </div>
    </>
  );
}

function ProgramList({ rows, asOf, returnSearch, hasEvents, onClear }: {
  rows: PortfolioRow[]; asOf: string; returnSearch: string; hasEvents: boolean; onClear: () => void;
}) {
  if (!rows.length) return (
    <div className="border-t border-line">
      {hasEvents ? (
        <Empty title="조건에 맞는 행사가 없습니다">
          <Button appearance="subtle" onClick={onClear}>필터 초기화</Button>
        </Empty>
      ) : <Empty title="등록된 행사가 없습니다" />}
    </div>
  );

  return (
    <>
      <div aria-hidden="true" className={clsx("hidden border-t border-line px-6 py-2 text-xs font-medium text-ink-2 [@container_(min-width:46rem)]:grid", PORTFOLIO_COLUMNS)}>
        <span>행사일</span><span>행사</span><span>진행 상태</span><span>다음에 할 일</span>
      </div>
      {WORK_GROUPS.map(({ id, label, matches }) => {
        const group = rows.filter(({ work }) => matches(work.priority)).sort((a, b) => {
          const eventOrder = a.event.date.localeCompare(b.event.date);
          if (id === "waiting") return workDate(a).localeCompare(workDate(b)) || -eventOrder;
          return a.work.priority - b.work.priority || (id === "history" ? -eventOrder : eventOrder);
        });
        if (!group.length) return null;
        return (
          <section key={id} aria-labelledby={`programs-${id}`} className="border-t border-line">
            <h3 id={`programs-${id}`} className="flex min-h-10 items-center gap-2 border-b border-line bg-canvas px-4 text-sm font-semibold sm:px-6">
              {label}<span className="num text-xs font-normal text-ink-2">{group.length}건</span>
            </h3>
            <ul className="divide-y divide-line">
              {group.map((row) => (
                <li key={row.event.event_id}><ProgramRow {...row} asOf={asOf} returnSearch={returnSearch} /></li>
              ))}
            </ul>
          </section>
        );
      })}
    </>
  );
}

function ProgramRow({ event, status, work, asOf, returnSearch }: PortfolioRow & { asOf: string; returnSearch: string }) {
  const stage = status === "upcoming" ? "예정" : STAGE[status].label;
  const [year, month, day] = event.date.split("-");
  const time = eventTimeRange(event.start_time, event.end_time);

  return (
    <Link to={`/programs/${encodeURIComponent(event.event_id)}`} state={{ programsSearch: returnSearch }} data-scroll-row={`program:${event.event_id}`}
      className={clsx("group grid grid-cols-[3rem_minmax(0,1fr)_1rem] items-start gap-x-2 gap-y-1.5 px-3 py-3.5 transition-colors hover:bg-canvas focus-visible:bg-canvas focus-visible:outline-offset-[-2px] sm:gap-x-3 sm:gap-y-2 sm:px-6 sm:py-4 [@container_(min-width:46rem)]:items-center", PORTFOLIO_COLUMNS)}>
      <time dateTime={event.date} aria-label={`${year}년 ${Number(month)}월 ${Number(day)}일`}
        className="num col-start-1 row-start-1 row-span-2 grid justify-items-start border-e border-line leading-none [@container_(min-width:46rem)]:row-span-1">
        <span aria-hidden="true" className="block text-2xs leading-4 text-ink-2">{year}.{month}</span>
        <span aria-hidden="true" className="block text-2xl font-semibold leading-7 text-info">{day}</span>
      </time>
      <div className="col-start-2 row-start-1 min-w-0">
        <h4 className="break-keep text-base font-semibold leading-6 [overflow-wrap:anywhere] group-hover:text-info group-focus-visible:underline">{event.name}</h4>
        <p className="num mt-0.5 flex flex-wrap gap-x-2 gap-y-0.5 break-keep text-xs leading-5 text-ink-2 [overflow-wrap:anywhere] sm:mt-1">
          <span>{event.event_id} · {event.type}{time ? ` · ${time}` : ""}</span>
          {work.kind !== "prepare" && <span>신청 {event.applied}명{event.date <= asOf && work.kind !== "close" && ` · 참석 ${event.attended}명`}</span>}
        </p>
      </div>
      <span className="hidden min-w-0 break-keep text-sm font-medium text-ink-2 [overflow-wrap:anywhere] [@container_(min-width:46rem)]:col-start-3 [@container_(min-width:46rem)]:row-start-1 [@container_(min-width:46rem)]:block">{stage}</span>
      <div className="col-start-2 row-start-2 min-w-0 break-keep pb-0.5 [overflow-wrap:anywhere] [@container_(min-width:46rem)]:col-start-4 [@container_(min-width:46rem)]:row-start-1">
        <p className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5 text-sm leading-5">
          <span className={clsx("font-semibold", work.priority < 5 ? "text-info" : "text-ink")}>{work.label}</span>
          <span className="text-xs text-ink-2 [@container_(min-width:46rem)]:hidden">{stage}</span>
        </p>
        <p className="num mt-1 text-xs leading-5 text-ink-2">{work.detail}</p>
      </div>
      <ChevronRight size={16} aria-hidden="true" className="col-start-3 row-start-1 mt-1 self-start text-ink-3 group-hover:text-info group-focus-visible:text-info [@container_(min-width:46rem)]:col-start-5 [@container_(min-width:46rem)]:mt-0 [@container_(min-width:46rem)]:self-center" />
    </Link>
  );
}

function JourneyReference() {
  return (
    <section aria-labelledby="standard-event-flow" className="mt-5 border-t border-line px-4 py-3 sm:mt-6 sm:px-6">
      <h2 id="standard-event-flow" className="text-sm font-semibold">행사 운영 순서</h2>
      <ol className="mt-2 grid grid-cols-2 gap-x-4 gap-y-1.5 text-xs leading-5 text-ink-2 sm:grid-cols-4 sm:text-sm">
        {[
          ["행사 전", "명단 확인·초대 초안"], ["행사일", "입장 확인·마감"],
          ["마감 후", "감사·자료 초안"], ["행사 뒤", "관심 글 초안·성과"],
        ].map(([day, label]) => (
          <li key={day} className="break-keep [overflow-wrap:anywhere]">
            <span className="num me-1.5 font-semibold text-ink">{day}</span>{label}
          </li>
        ))}
      </ol>
      <p className="mt-2 text-xs leading-5 text-ink-2">행사일을 포함해 7일간 설문을 받습니다. 전달받은 연락은 7일 안에 처리합니다.</p>
    </section>
  );
}
