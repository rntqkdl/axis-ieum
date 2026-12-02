import { ArrowRight, ChevronDown } from "lucide-react";
import { Link, useSearchParams } from "react-router-dom";
import clsx from "clsx";
import { overviewTaskCount, type OverviewTask } from "./OverviewTasks";

type Attendance = { entered: number; registered: number };

const ACTION: Record<string, string> = {
  arrivals: "현장 운영 열기",
  events: "행사 상세 열기",
  "late-contacts": "기한 지난 연락 보기",
  "upcoming-contacts": "연락 대상 보기",
  "close-events": "마감할 행사 보기",
  "onsite-requests": "현장 메모 열기",
  "fix-mail": "수정할 메일 보기",
  "record-mail": "검토함 열기",
};

export function OverviewFocus({ task, isToday, attendance, showTasks, onToggleTasks }: {
  task?: OverviewTask;
  isToday: boolean;
  attendance?: Attendance;
  showTasks: boolean;
  onToggleTasks: () => void;
}) {
  const [search] = useSearchParams();
  const header = (
    <header className="flex min-w-0 flex-wrap items-center justify-between gap-x-3 px-3 sm:px-5">
      <h2 id="overview-focus-heading" className="text-sm font-semibold">{isToday ? "지금 할 일" : "할 일"}</h2>
      <button id="overview-tasks-toggle" type="button" aria-expanded={showTasks} aria-controls="overview-tasks-panel"
        className={clsx("inline-flex min-h-11 items-center gap-1 text-sm font-medium underline-offset-4 hover:underline",
          task ? "focus-visible:!outline-white" : "text-info")} onClick={onToggleTasks}>
        전체 할 일 <ChevronDown size={15} aria-hidden="true" className={showTasks ? "rotate-180" : undefined} />
      </button>
    </header>
  );

  if (!task) return (
    <section aria-labelledby="overview-focus-heading" className="min-h-20 min-w-0 border border-line bg-white sm:min-h-32">
      {header}
      <p className="break-keep px-3 pb-3 text-xl font-semibold leading-tight [overflow-wrap:anywhere] sm:px-5">우선 처리할 일이 없습니다</p>
    </section>
  );

  const grouped = task.targets.length > 1;
  const target = task.targets[0];
  const quantity = overviewTaskCount(task);
  const action = grouped ? "행사별 할 일 보기" : ACTION[task.id] ?? "업무 열기";
  const groupSearch = new URLSearchParams(search);
  if (grouped) {
    groupSearch.delete("work");
    groupSearch.set("panel", "tasks");
    groupSearch.set("task", task.id);
  }
  const destination = grouped ? { pathname: "/", search: groupSearch.toString(), hash: `#overview-task-${task.id}` } : target.to;

  return (
    <section aria-labelledby="overview-focus-heading" className="min-w-0 border border-brand-600 bg-brand-600 text-white">
      {header}
      <Link to={destination} data-scroll-row="overview:focus-action" aria-labelledby="overview-focus-task overview-focus-action-label"
        aria-describedby={attendance || quantity ? "overview-focus-quantity" : undefined}
        className="overview-focus-link group flex min-h-11 min-w-0 flex-col justify-center gap-1.5 px-3 pb-3 pt-1 hover:bg-black/10 focus-visible:!outline-white focus-visible:outline-offset-[-4px] sm:min-h-24 sm:gap-2 sm:px-5 sm:pb-4">
        <div className={clsx("flex min-w-0 items-center justify-between gap-x-2 gap-y-1 sm:gap-x-4",
          !attendance && "flex-wrap")}>
          <h3 id="overview-focus-task" className="min-w-0 flex-[1_1_7rem] break-keep text-[clamp(1.375rem,1.1rem_+_1.4vw,2.125rem)] font-semibold leading-tight tracking-[-0.025em] [overflow-wrap:anywhere]">
            {task.title}
          </h3>
          <div className="flex shrink-0 items-center gap-2">
            {attendance ? <AttendanceSummary attendance={attendance} /> : quantity && (
              <p id="overview-focus-quantity" className="num flex items-baseline gap-1 whitespace-nowrap">
                <span className="text-[clamp(1.875rem,1.3rem_+_2.5vw,3.75rem)] font-semibold leading-none tracking-[-0.05em]">{quantity.value.toLocaleString("ko-KR")}</span>
                <span className="text-sm font-medium text-white/90">{quantity.unit}</span>
              </p>
            )}
            <ArrowRight size={17} aria-hidden="true" className="sm:hidden" />
          </div>
        </div>
        <span id="overview-focus-action-label"
          className="sr-only sm:not-sr-only sm:inline-flex sm:w-fit sm:items-center sm:gap-2 sm:text-sm sm:font-semibold sm:underline-offset-4 sm:group-hover:underline">
          {action}<ArrowRight size={16} aria-hidden="true" />
        </span>
      </Link>
    </section>
  );
}

function AttendanceSummary({ attendance: { entered, registered } }: { attendance: Attendance }) {
  const percent = registered ? Math.min(100, entered / registered * 100) : 0;
  return (
    <div id="overview-focus-quantity" role="group" className="min-w-[5.75rem] shrink-0 self-end">
      <p className="num whitespace-nowrap leading-none">
        <span className="overview-attendance-entered text-3xl font-semibold tracking-tight sm:text-4xl">{entered.toLocaleString("ko-KR")}</span>
        <span className="ms-1 whitespace-nowrap text-sm text-white/90">/ {registered.toLocaleString("ko-KR")}명</span>
        <span className="overview-attendance-compact ms-1 hidden text-xs text-white/90">입장</span>
      </p>
      <p className="overview-attendance-caption mt-0.5 text-xs text-white/90">입장 / 신청</p>
      {registered > 0 && <div aria-hidden="true" className="overview-attendance-progress mt-1.5 h-1 bg-white/25">
        <span className="block h-full bg-white" style={{ width: `${percent}%` }} />
      </div>}
    </div>
  );
}
