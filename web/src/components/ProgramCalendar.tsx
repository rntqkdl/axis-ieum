import { useLayoutEffect, useRef, type KeyboardEvent } from "react";
import { Link } from "react-router-dom";
import { CalendarDays, ChevronLeft, ChevronRight, Clock3 } from "lucide-react";
import clsx from "clsx";
import { useApi, type EventRow, type WeekScheduleItem } from "../lib/api";
import { eventTimeRange, scheduleItemLabel, scheduleItemPath } from "../lib/schedule";

const WEEKDAYS = ["월", "화", "수", "목", "금", "토", "일"];
const DATE_LABEL = new Intl.DateTimeFormat("ko-KR", { year: "numeric", month: "long", day: "numeric", weekday: "long", timeZone: "UTC" });
const MONTH_LABEL = new Intl.DateTimeFormat("ko-KR", { year: "numeric", month: "long", timeZone: "UTC" });
const SEOUL_DATE = new Intl.DateTimeFormat("sv-SE", { dateStyle: "short", timeZone: "Asia/Seoul" });
const DATE_PATTERN = /^\d{4}-\d{2}-\d{2}$/;

interface CalendarProps {
  events: EventRow[];
  asOf: string;
  dateParam: string | null;
  monthParam: string | null;
  includeUnscopedTasks: boolean;
  onNavigate: (month: string, date: string | null, replace?: boolean) => void;
  returnSearch: string;
}

function utcDate(iso: string) {
  return new Date(`${iso}T00:00:00Z`);
}

function validDay(value: string | null) {
  if (!value || !DATE_PATTERN.test(value) || value.startsWith("0000-")) return null;
  const parsed = utcDate(value);
  return Number.isFinite(parsed.getTime()) && parsed.toISOString().slice(0, 10) === value ? value : null;
}

function toDay(date: Date) {
  return validDay(date.toISOString().split("T")[0]);
}

function shiftDay(day: string, amount: number) {
  const date = utcDate(day);
  date.setUTCDate(date.getUTCDate() + amount);
  return toDay(date);
}

function shiftMonth(month: string, amount: number) {
  const date = utcDate(`${month}-01`);
  date.setUTCMonth(date.getUTCMonth() + amount);
  return toDay(date)?.slice(0, 7) ?? null;
}

function weekColumn(day: string) {
  return (utcDate(day).getUTCDay() + 6) % 7;
}

function monthWeeks(month: string) {
  const firstDay = `${month}-01`;
  const nextMonth = shiftMonth(month, 1);
  const days = nextMonth ? Number(shiftDay(`${nextMonth}-01`, -1)?.slice(8)) : 31;
  const offset = weekColumn(firstDay);
  const weeks = Math.ceil((offset + days) / 7);
  return Array.from({ length: weeks }, (_, week) => Array.from({ length: 7 }, (_, column) => {
    const day = week * 7 + column - offset + 1;
    return day < 1 || day > days ? null : `${month}-${String(day).padStart(2, "0")}`;
  }));
}

function scheduledEvents(events: EventRow[], month: string) {
  const byDay = new Map<string, EventRow[]>();
  for (const event of events) {
    if (!event.date.startsWith(`${month}-`)) continue;
    const dayEvents = byDay.get(event.date);
    if (dayEvents) dayEvents.push(event);
    else byDay.set(event.date, [event]);
  }
  for (const dayEvents of byDay.values()) {
    dayEvents.sort((first, second) => (first.start_time ?? "99:99").localeCompare(second.start_time ?? "99:99")
      || first.name.localeCompare(second.name, "ko") || first.event_id.localeCompare(second.event_id));
  }
  return byDay;
}

function scheduledTasks(items: WeekScheduleItem[], eventIds: Set<string>, includeUnscoped: boolean) {
  const byDay = new Map<string, WeekScheduleItem[]>();
  for (const item of items) {
    if (item.kind === "event" || (item.kind === "lead" ? !includeUnscoped : !eventIds.has(item.event_id))) continue;
    const tasks = byDay.get(item.date);
    if (tasks) tasks.push(item);
    else byDay.set(item.date, [item]);
  }
  return byDay;
}

export default function ProgramCalendar({ events, asOf, dateParam, monthParam, includeUnscopedTasks, onNavigate, returnSearch }: CalendarProps) {
  const explicitDate = validDay(dateParam);
  const today = SEOUL_DATE.format(new Date());
  const month = validDay(`${monthParam ?? ""}-01`)?.slice(0, 7) ?? (explicitDate ?? asOf).slice(0, 7);
  const eventsByDay = scheduledEvents(events, month);
  const { data: agenda, error: taskError } = useApi<WeekScheduleItem[]>(`/api/operations/agenda?month=${month}`);
  const eventIds = new Set(events.map(({ event_id }) => event_id));
  const tasksByDay = scheduledTasks(agenda ?? [], eventIds, includeUnscopedTasks);
  const scheduleDates = [...new Set([...eventsByDay.keys(), ...tasksByDay.keys()])].sort();
  const selectedDay = explicitDate?.startsWith(`${month}-`) ? explicitDate
    : asOf.startsWith(`${month}-`) ? asOf : scheduleDates[0] ?? `${month}-01`;
  const monthItemCount = scheduleDates.reduce((count, day) =>
    count + (eventsByDay.get(day)?.length ?? 0) + taskCount(tasksByDay.get(day) ?? []), 0);
  const selectedEvents = eventsByDay.get(selectedDay) ?? [];
  const selectedTasks = tasksByDay.get(selectedDay) ?? [];
  const highlightedOnMobile = explicitDate === selectedDay;
  const agendaDays = scheduleDates.filter((day) => !highlightedOnMobile || day !== selectedDay);
  const previousMonth = shiftMonth(month, -1);
  const nextMonth = shiftMonth(month, 1);
  const grid = useRef<HTMLDivElement>(null);
  const focusDay = useRef<string | null>(null);

  useLayoutEffect(() => {
    if (focusDay.current !== selectedDay) return;
    grid.current?.querySelector<HTMLButtonElement>(`[data-calendar-day="${selectedDay}"]`)?.focus();
    focusDay.current = null;
  }, [selectedDay]);

  function selectDay(day: string, moveFocus = false) {
    if (day === selectedDay) return;
    if (moveFocus) focusDay.current = day;
    onNavigate(day.slice(0, 7), day, moveFocus);
  }

  function handleGridKey(event: KeyboardEvent<HTMLButtonElement>, day: string) {
    const column = weekColumn(day);
    const offsets: Record<string, number> = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -7, ArrowDown: 7, Home: -column, End: 6 - column };
    const offset = offsets[event.key];
    if (offset === undefined) return;
    event.preventDefault();
    const target = shiftDay(day, offset);
    if (target) selectDay(target, true);
  }

  return (
    <section aria-labelledby="calendar-month" className="min-w-0 border-t border-line">
      <header className="flex flex-wrap items-center justify-between gap-x-2 gap-y-1 border-b border-line px-3 py-2 sm:gap-x-3 sm:px-6 sm:py-3">
        <div className="flex min-w-0 items-center gap-0.5 sm:gap-1">
          <button type="button" aria-label="이전 달" disabled={!previousMonth}
            className="-ms-1 flex size-11 shrink-0 items-center justify-center text-ink-2 enabled:hover:bg-brand-50 enabled:hover:text-info disabled:opacity-40"
            onClick={() => { if (previousMonth) onNavigate(previousMonth, null); }}>
            <ChevronLeft size={18} aria-hidden="true" />
          </button>
          <h3 id="calendar-month" className="num min-w-0 whitespace-nowrap text-sm font-semibold sm:text-lg" aria-live="polite">
            {MONTH_LABEL.format(utcDate(`${month}-01`))}
          </h3>
          <button type="button" aria-label="다음 달" disabled={!nextMonth}
            className="flex size-11 shrink-0 items-center justify-center text-ink-2 enabled:hover:bg-brand-50 enabled:hover:text-info disabled:opacity-40"
            onClick={() => { if (nextMonth) onNavigate(nextMonth, null); }}>
            <ChevronRight size={18} aria-hidden="true" />
          </button>
        </div>
        <div className="flex items-center gap-3">
          <span className="num hidden whitespace-nowrap text-xs text-ink-2 sm:inline">이달 일정 {monthItemCount}건</span>
          <button type="button" className="btn-secondary min-h-11 shrink-0 max-sm:px-2 max-sm:text-xs"
            onClick={() => onNavigate(asOf.slice(0, 7), asOf)}>
            기준일로 이동
          </button>
        </div>
      </header>

      <div className="hidden [@container_(min-width:48rem)]:grid [@container_(min-width:48rem)]:grid-cols-[minmax(0,1fr)_minmax(14rem,29%)]">
        <div ref={grid} role="grid" aria-labelledby="calendar-month" className="min-w-0 border-e border-line">
          <div role="row" className="grid grid-cols-7 border-b border-line bg-canvas">
            {WEEKDAYS.map((label) => <div role="columnheader" key={label} className="px-2 py-2 text-center text-xs font-medium text-ink-2">{label}</div>)}
          </div>
          {monthWeeks(month).map((week, index) => (
            <div role="row" key={index} className="grid grid-cols-7 border-b border-line last:border-b-0">
              {week.map((day, column) => {
                const dayEvents = day ? eventsByDay.get(day) ?? [] : [];
                const dayTasks = day ? tasksByDay.get(day) ?? [] : [];
                const taskTotal = taskCount(dayTasks);
                const selected = day === selectedDay;
                return (
                  <div key={column} role="gridcell" aria-selected={day ? selected : undefined} aria-label={day ? undefined : "이달의 날짜 없음"}
                    className={clsx("min-w-0 border-e border-line last:border-e-0", !day && "bg-canvas/60")}>
                    {day && (
                      <button type="button" data-calendar-day={day} tabIndex={selected ? 0 : -1}
                        aria-current={day === today ? "date" : undefined}
                        aria-label={`${DATE_LABEL.format(utcDate(day))} · ${dayCountLabel(dayEvents, dayTasks)}${day === asOf ? " · 데모 기준일" : ""}`}
                        onClick={() => selectDay(day)} onKeyDown={(event) => handleGridKey(event, day)}
                        className={clsx("relative flex h-full min-h-20 w-full flex-col items-start gap-1 px-1.5 py-1.5 text-start hover:bg-canvas focus-visible:z-[1] focus-visible:outline-offset-[-2px] xl:min-h-[5.5rem] xl:px-2",
                          selected && "bg-brand-50 hover:bg-brand-50")}>
                        {selected && <span aria-hidden="true" className="pointer-events-none absolute inset-0 border-2 border-brand/70" />}
                        <span aria-hidden="true" className="flex w-full items-center justify-between gap-1">
                          <time dateTime={day} className={clsx("num font-semibold leading-5", selected || day === today ? "text-info" : "text-ink")}>{Number(day.slice(8))}</time>
                          {day === today && <span className="text-xs text-info">오늘</span>}
                          {day !== today && day === asOf && <span className="max-w-full truncate text-xs text-ink-2">기준일</span>}
                        </span>
                        {dayEvents.slice(0, 2).map((item) => (
                          <span key={item.event_id} aria-hidden="true"
                            className="w-full min-w-0 truncate border-s-2 border-brand/60 bg-white px-1 text-xs leading-4 text-ink-2">
                            {item.name}
                          </span>
                        ))}
                        {(dayEvents.length > 2 || taskTotal > 0) && (
                          <span aria-hidden="true" className="num text-xs leading-4 text-ink-2">
                            {dayEvents.length > 2 && `행사 +${dayEvents.length - 2}`}
                            {dayEvents.length > 2 && taskTotal > 0 && " · "}
                            {taskTotal > 0 && `후속 ${taskTotal}건`}
                          </span>
                        )}
                      </button>
                    )}
                  </div>
                );
              })}
            </div>
          ))}
        </div>
        <section aria-labelledby="calendar-selected-day" className="min-w-0">
          <header className="border-b border-line bg-canvas/70 px-4 py-3 lg:px-5">
            <h4 id="calendar-selected-day" className="num text-base font-semibold">
              <time dateTime={selectedDay}>{DATE_LABEL.format(utcDate(selectedDay))}</time>
            </h4>
            <p role="status" className="num mt-1 text-xs text-ink-2">{dayCountLabel(selectedEvents, selectedTasks)}{selectedDay === asOf && " · 데모 기준일"}</p>
          </header>
          <DaySchedule events={selectedEvents} tasks={selectedTasks} asOf={asOf} returnSearch={returnSearch} />
        </section>
      </div>

      <div className="min-w-0 [@container_(min-width:48rem)]:hidden">
        <div className="flex min-h-12 flex-wrap items-center justify-between gap-x-3 gap-y-2 border-b border-line bg-canvas/70 px-3 py-2 sm:px-6">
          <label htmlFor="calendar-agenda-date" className="text-sm font-semibold">날짜 선택</label>
          <input type="date" id="calendar-agenda-date" className="input num min-w-0 max-w-full px-2 text-sm"
            value={selectedDay} onChange={(event) => { const day = validDay(event.target.value); if (day) selectDay(day); }} />
        </div>
        {highlightedOnMobile && (
          <AgendaDay day={selectedDay} events={selectedEvents} tasks={selectedTasks} asOf={asOf} returnSearch={returnSearch} selected />
        )}
        {agendaDays.length > 0 ? (
          <div role="region" aria-label="이달의 일정" className={clsx("divide-y divide-line", highlightedOnMobile && "border-t border-line")}>
            {agendaDays.map((day) =>
              <AgendaDay key={day} day={day} events={eventsByDay.get(day) ?? []} tasks={tasksByDay.get(day) ?? []}
                asOf={asOf} returnSearch={returnSearch} />)}
          </div>
        ) : !highlightedOnMobile && <p className="px-3 py-5 text-sm text-ink-2 sm:px-6">이달에 표시할 일정이 없습니다.</p>}
      </div>
      {taskError && <p role="status" className="border-t border-line px-3 py-2 text-xs text-ink-2 sm:px-6">후속 업무 일정을 불러오지 못했습니다.</p>}
    </section>
  );
}

interface DayScheduleProps {
  events: EventRow[];
  tasks: WeekScheduleItem[];
  asOf: string;
  returnSearch: string;
}

function dayCountLabel(events: EventRow[], tasks: WeekScheduleItem[]) {
  const count = taskCount(tasks);
  return `행사 ${events.length}건${count ? ` · 후속 업무 ${count}건` : ""}`;
}

function taskCount(tasks: WeekScheduleItem[]) {
  return tasks.reduce((count, item) => count + (item.kind === "lead" ? item.count : 1), 0);
}

function AgendaDay({ day, events, tasks, asOf, returnSearch, selected = false }: DayScheduleProps & {
  day: string; selected?: boolean;
}) {
  const label = DATE_LABEL.format(utcDate(day));
  return (
    <section aria-label={label}>
      <header className={clsx("flex min-h-10 items-center justify-between gap-2 border-s-2 border-b border-line px-3 sm:px-6",
        selected ? "border-s-brand bg-brand-50 text-info" : "border-s-transparent bg-canvas/70")}>
        <h4 className="num text-sm font-semibold"><time dateTime={day}>{label}</time></h4>
        <span className="num shrink-0 text-xs text-ink-2">{dayCountLabel(events, tasks)}</span>
      </header>
      <DaySchedule events={events} tasks={tasks} asOf={asOf} returnSearch={returnSearch} />
    </section>
  );
}

function DaySchedule({ events, tasks, asOf, returnSearch }: DayScheduleProps) {
  if (!events.length && !tasks.length) return <p className="px-3 py-4 text-sm text-ink-2 sm:px-5">선택한 날짜에 일정이 없습니다.</p>;

  return (
    <>
      {events.length > 0 && <DayEvents events={events} asOf={asOf} returnSearch={returnSearch} />}
      {tasks.length > 0 && (
        <ul aria-label="후속 업무" className={clsx("divide-y divide-line", events.length > 0 && "border-t border-line")}>
          {tasks.map((item) => (
            <li key={item.kind === "lead" ? item.kind : `${item.kind}:${item.event_id}`} className="min-w-0">
              <Link to={scheduleItemPath(item)} state={{ programsSearch: returnSearch }}
                className="group flex min-h-11 items-center justify-between gap-2 px-3 py-2 hover:bg-canvas focus-visible:outline-offset-[-2px] sm:px-5">
                <span className="min-w-0">
                  <span className="block break-keep text-sm font-semibold [overflow-wrap:anywhere] group-hover:text-info">{scheduleItemLabel(item)}</span>
                  <span className="num block break-keep text-xs text-ink-2 [overflow-wrap:anywhere]">
                    {item.kind === "lead" ? `${item.count}건` : item.name}
                    {item.kind !== "first_touch" && item.date < asOf && <span className="ms-2 font-medium text-bad">기한 초과</span>}
                  </span>
                </span>
                <ChevronRight size={15} className="shrink-0 text-ink-3" aria-hidden="true" />
              </Link>
            </li>
          ))}
        </ul>
      )}
    </>
  );
}

function DayEvents({ events, asOf, returnSearch }: Omit<DayScheduleProps, "tasks">) {
  return (
    <ul className="divide-y divide-line">
      {events.map((event) => {
        const id = encodeURIComponent(event.event_id);
        const detail = `/programs/${id}`;
        const upcoming = event.date > asOf;
        const onsite = event.date === asOf && event.onsite_enabled && !event.closed && event.close_available !== false;
        const time = eventTimeRange(event.start_time, event.end_time);
        return (
          <li key={event.event_id} className="min-w-0 px-3 py-3 sm:px-5">
            <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 text-xs text-ink-2">
              <span className="num inline-flex items-center gap-1">
                <Clock3 size={14} aria-hidden="true" />{time ?? "시간 미등록"}
              </span>
              {upcoming && <span className="font-medium text-info">예정</span>}
              {!upcoming && event.closed && <span className="font-medium">종료 처리 완료</span>}
              {onsite && <span className="font-medium text-info">현장 운영 가능</span>}
            </div>
            <Link to={detail} state={{ programsSearch: returnSearch }} data-scroll-row={`calendar:${event.event_id}`}
              className="mt-0.5 flex min-h-11 min-w-0 items-center gap-2 break-keep text-sm font-semibold [overflow-wrap:anywhere] hover:text-info hover:underline">
              {event.name}<ChevronRight className="shrink-0 text-ink-3" size={15} aria-hidden="true" />
            </Link>
            <p className="num text-xs text-ink-2">신청 {event.applied}명{!upcoming && ` · 참석 ${event.attended}명`}</p>
            {(upcoming || onsite) && (
              <Link to={upcoming ? detail + "#prepare" : `/onsite?event=${id}`} state={{ programsSearch: returnSearch }}
                className="mt-1 inline-flex min-h-11 items-center gap-1 text-sm font-medium text-info hover:underline">
                <CalendarDays size={15} className="shrink-0" aria-hidden="true" />{upcoming ? "행사 준비 보기" : "현장 운영 열기"}
              </Link>
            )}
          </li>
        );
      })}
    </ul>
  );
}
