import { ChevronRight } from "lucide-react";
import { Link } from "react-router-dom";
import clsx from "clsx";
import { overviewTaskCount, type OverviewTask } from "./OverviewTasks";

export function OverviewSignals({ remaining, questions, failures }: { remaining: OverviewTask[]; questions: number; failures: number }) {
  const task = remaining[0];
  const entries = [];
  if (failures > 0) {
    entries.push({ id: "automation-failure", label: "후속 점검 실패", count: `${failures.toLocaleString("ko-KR")}건`,
      warning: true, to: "/?panel=automation#local-operations-heading" });
  }
  if (task) {
    const count = overviewTaskCount(task);
    entries.push({
      id: task.id, label: task.title, count: count && `${count.value.toLocaleString("ko-KR")}${count.unit}`,
      warning: Boolean(task.warning),
      to: task.targets.length === 1 ? task.targets[0].to : `/?panel=tasks&task=${task.id}#overview-task-${task.id}`,
    });
  }
  if (questions > 0 && entries.length < 2) {
    entries.push({ id: "questions", label: "질문 검토", count: `${questions.toLocaleString("ko-KR")}건`, warning: false,
      to: "/content?tab=questions#question-review-title" });
  }
  if (!entries.length) return null;
  const twoEntries = entries.length === 2;

  return (
    <section aria-label="추가로 확인할 일" className="min-w-0 border border-line bg-white">
      <ul className={clsx(twoEntries && "grid grid-cols-2 divide-x divide-line")}>
        {entries.map(({ id, label, count, to, warning }) => (
          <li key={id} className="min-w-0 flex-1">
            <Link
              to={to}
              data-scroll-row={`overview:signal:${id}`}
              className="group relative flex h-full min-h-11 min-w-0 items-center gap-2 px-3 py-1.5 text-start hover:bg-canvas focus-visible:z-10 focus-visible:outline-offset-[-2px] sm:px-4 sm:py-2"
            >
              <span className="min-w-0 flex-1 break-keep text-sm font-medium leading-5 [overflow-wrap:anywhere] group-hover:text-info">
                {label}
              </span>
              {count && <span className={clsx("num shrink-0 text-sm font-semibold", warning ? "text-bad" : "text-ink-2")}>{count}</span>}
              <ChevronRight aria-hidden="true" size={15} className={clsx("shrink-0 text-ink-3 group-hover:text-info", twoEntries && "max-sm:hidden")} />
            </Link>
          </li>
        ))}
      </ul>
    </section>
  );
}
