import { ChevronDown, ChevronRight } from "lucide-react";
import { Link, useSearchParams } from "react-router-dom";
import clsx from "clsx";
import type { Overview } from "../lib/api";
import { formatKoreanDate as dayLabel } from "../lib/schedule";

type Quantity = { value: number; unit: "건" | "통" | "종" | "개 행사" };
type TaskTarget = { to: string; name?: string; detail?: string; count?: Quantity };
export type OverviewTask = {
  id: string;
  title: string;
  targets: TaskTarget[];
  hint?: string;
  count?: Quantity;
  warning?: boolean;
};

export function buildOverviewTasks(attention: Overview["attention"], asOf: string, eventNames: Map<string, string>) {
  const first: OverviewTask[] = [];
  const later: OverviewTask[] = [];

  if (attention.today_events?.length) {
    const onsite = attention.today_events.filter((event) => event.onsite_enabled);
    const other = attention.today_events.filter((event) => !event.onsite_enabled);
    if (onsite.length) first.push({
      id: "arrivals", title: "행사 입장 확인", hint: `${dayLabel(asOf)} 행사`,
      targets: onsite.map((event) => ({ to: `/onsite?event=${encodeURIComponent(event.event_id)}`, name: event.name })),
    });
    if (other.length) first.push({
      id: "events", title: "행사 당일 할 일 보기", hint: `${dayLabel(asOf)} 행사`,
      targets: other.map((event) => ({ to: `/programs/${encodeURIComponent(event.event_id)}`, name: event.name })),
    });
  }
  if (attention.leads_overdue) first.push({
    id: "late-contacts", title: "기한이 지난 연락", count: { value: attention.leads_overdue, unit: "건" },
    hint: "연락 기록이 남지 않은 대상", warning: true,
    targets: [{ to: "/leads?view=overdue" }],
  });
  if (attention.events_not_closed.length) first.push({
    id: "close-events", title: "지난 행사 마감하기", warning: true,
    targets: attention.events_not_closed.map((id) => ({ to: `/programs/${encodeURIComponent(id)}`, name: eventNames.get(id) ?? id })),
  });
  if (attention.pending_notes?.length) first.push({
    id: "onsite-requests", title: "현장에서 받은 요청 확인",
    targets: attention.pending_notes.map((note) => ({
      to: `/onsite?event=${encodeURIComponent(note.event_id)}&tab=notes`, name: note.name, count: { value: note.count, unit: "건" },
    })),
  });
  if (attention.mail_to_fix) first.push({
    id: "fix-mail", title: "수정이 필요한 메일", count: { value: attention.mail_to_fix, unit: "통" },
    hint: "승인 전에 고칠 초안", warning: true, targets: [{ to: "/review?level=block" }],
  });
  if (attention.approved_due?.length) first.push({
    id: "record-mail", title: "메일 발송 기록 남기기",
    targets: attention.approved_due.map((mail) => ({
      to: `/review?event=${encodeURIComponent(mail.event_id)}&status=approved&due=1`,
      name: mail.name, count: { value: mail.count, unit: "통" },
    })),
  });
  if (attention.leads_due_soon) first.push({
    id: "upcoming-contacts", title: "이틀 안에 할 연락", count: { value: attention.leads_due_soon, unit: "건" },
    hint: "연락할 대상과 기한 확인", targets: [{ to: "/leads?view=due-soon" }],
  });
  if (attention.mail_to_review) later.push({
    id: "review-mail", title: "메일 개별 검토", count: { value: attention.mail_to_review, unit: "통" },
    targets: [{ to: "/review?level=review" }],
  });
  if (attention.auto_ready) later.push({
    id: "approve-mail", title: "일괄 승인 대상 메일", count: { value: attention.auto_ready, unit: "통" },
    targets: [{ to: "/review?level=auto" }],
  });
  if (attention.followups_due?.length) later.push({
    id: "followup-content", title: "후속 메일에 넣을 글 확인",
    hint: "참가자에게 안내할 새 글이 있는지 확인",
    targets: [...attention.followups_due].sort((a, b) => a.due_on.localeCompare(b.due_on)).map((item) => ({
      to: `/programs/${encodeURIComponent(item.event_id)}#followup`, name: item.name,
      detail: `확인 기한 ${dayLabel(item.due_on)}`,
    })),
  });
  if (attention.questions_to_review) later.push({
    id: "check-questions", title: "참가자 질문 분류 확인", count: { value: attention.questions_to_review, unit: "건" },
    hint: "자동으로 붙은 분류가 맞는지 확인", targets: [{ to: "/content?tab=questions#question-review-title" }],
  });
  if (attention.answers_unreviewed) later.push({
    id: "check-answers", title: "저장된 답변 확인", count: { value: attention.answers_unreviewed, unit: "종" },
    hint: "메일에 쓸 답변 검토", targets: [{ to: "/content?answers=pending" }],
  });

  return { first, later };
}

export function overviewTaskCount(task: OverviewTask): Quantity | undefined {
  return task.count ?? (task.targets.length > 1 ? { value: task.targets.length, unit: "개 행사" } : task.targets[0].count);
}

const ROW = "group grid min-h-14 w-full min-w-0 grid-cols-[minmax(0,1fr)_auto_1rem] items-center gap-x-2 px-4 py-2 text-start hover:bg-canvas focus-visible:outline-offset-[-2px] sm:gap-x-3 sm:px-5";

function TaskText({ title, detail, count, warning }: { title: string; detail?: string; count?: Quantity; warning?: boolean }) {
  return (
    <>
      <span className="min-w-0">
        <span className="block break-keep text-base font-semibold leading-6 [overflow-wrap:anywhere] group-hover:text-info">{title}</span>
        {detail && <span className="mt-0.5 block break-keep text-[0.8125rem] leading-5 text-ink-2 [overflow-wrap:anywhere]">{detail}</span>}
      </span>
      <span className={clsx("num pe-0.5 text-right text-sm font-semibold", warning ? "text-bad" : "text-ink-2")}>
        {count && `${count.value.toLocaleString("ko-KR")}${count.unit}`}
      </span>
    </>
  );
}

function TaskRow({ task, open, onToggle }: { task: OverviewTask; open: boolean; onToggle: () => void }) {
  const { id, title, targets, hint, warning } = task;
  const [target] = targets;
  const grouped = targets.length > 1;
  const count = overviewTaskCount(task);
  const detail = grouped ? hint : [target.name, target.detail, hint].filter(Boolean).join(" · ");

  if (!grouped) return (
    <li>
      <Link id={`overview-task-${id}`} to={target.to} data-scroll-row={`overview:${id}:${target.to}`} className={ROW}>
        <TaskText title={title} detail={detail} count={count} warning={warning} />
        <ChevronRight size={16} className="text-ink-3 group-hover:text-info" aria-hidden="true" />
      </Link>
    </li>
  );

  return (
    <li>
      <button type="button" id={`overview-task-${id}`} aria-expanded={open} aria-controls={`task-links-${id}`} onClick={onToggle}
        className={clsx(ROW, open && "bg-canvas")}>
        <TaskText title={title} detail={detail} count={count} warning={warning} />
        <ChevronDown size={16} className={clsx("text-ink-3 group-hover:text-info", open && "rotate-180")} aria-hidden="true" />
      </button>
      <ul id={`task-links-${id}`} hidden={!open}
        className="divide-y divide-line/70 border-t border-line bg-canvas/65">
        {targets.map((item) => (
          <li key={item.to}>
            <Link to={item.to} data-scroll-row={`overview:${id}:${item.to}`} className={clsx(ROW, "border-s-2 border-brand/45 !ps-6 sm:!ps-8")}>
              <TaskText title={item.name ?? title} detail={item.detail} count={item.count} />
              <ChevronRight size={16} className="text-ink-3 group-hover:text-info" aria-hidden="true" />
            </Link>
          </li>
        ))}
      </ul>
    </li>
  );
}

export default function OverviewTasks({ tasks, asOf }: { tasks: ReturnType<typeof buildOverviewTasks>; asOf: string }) {
  const [params, setParams] = useSearchParams();
  const filterParam = params.get("work");
  const filter = filterParam === "urgent" || filterParam === "routine" ? filterParam : null;
  const openTask = params.get("task");
  const { first, later } = tasks;
  const showFirst = filter !== "routine";
  const showLater = filter !== "urgent";
  const empty = (!showFirst || !first.length) && (!showLater || !later.length);
  const allViews = new URLSearchParams(params);
  allViews.delete("work");
  allViews.set("panel", "tasks");

  function toggleTask(id: string) {
    setParams((previous) => {
      const next = new URLSearchParams(previous);
      if (next.get("task") === id) next.delete("task");
      else next.set("task", id);
      return next;
    }, { replace: true });
  }

  return (
    <section aria-labelledby="operations-desk" className="min-w-0 border border-line bg-white">
      <header className="flex min-h-14 flex-wrap items-center justify-between gap-x-3 border-b border-line px-4 py-2 sm:px-5">
        <h2 id="operations-desk" tabIndex={-1} className="section-title">지금 할 일</h2>
        {filter && <Link to={{ search: allViews.toString() }} className="btn-ghost !px-1 !text-info hover:underline">
          모든 할 일 보기<ChevronRight size={15} aria-hidden="true" />
        </Link>}
      </header>
      {empty ? <p className="px-4 py-5 text-sm text-ink-2 sm:px-5">
        {filter === "urgent" ? "먼저 처리할 일이 없습니다." : filter === "routine" ? "검토하고 준비할 일이 없습니다." : "지금 처리할 일이 없습니다."}
      </p> : <>
        {showFirst && (
          <section aria-labelledby="desk-first">
            <h3 id="desk-first" className="border-b border-line bg-brand-50/60 px-4 py-2 text-sm font-semibold text-info sm:px-5">
              먼저 할 일
            </h3>
            {first.length ? <ul className="divide-y divide-line/70">
              {first.map((task) => <TaskRow key={task.id} task={task} open={openTask === task.id} onToggle={() => toggleTask(task.id)} />)}
            </ul> : <p className="px-4 py-3 text-sm text-ink-2 sm:px-5">먼저 처리할 일이 없습니다.</p>}
          </section>
        )}
        {showLater && later.length > 0 && (
          <section aria-labelledby="desk-later">
            <h3 id="desk-later" className={clsx("border-b border-line bg-canvas/70 px-4 py-2 text-sm font-semibold sm:px-5", showFirst && "border-t")}>
              검토하고 준비할 일
            </h3>
            <ul className="divide-y divide-line/70">
              {later.map((task) => <TaskRow key={task.id} task={task} open={openTask === task.id} onToggle={() => toggleTask(task.id)} />)}
            </ul>
          </section>
        )}
      </>}
      {!empty && <details className="group border-t border-line">
        <summary className="flex min-h-11 cursor-pointer list-none items-center gap-1.5 px-4 py-2 text-xs text-ink-2 hover:text-info sm:px-5 [&::-webkit-details-marker]:hidden">
          <ChevronDown size={14} className="shrink-0 group-open:rotate-180" aria-hidden="true" />할 일 표시 기준
        </summary>
        <p className="break-keep px-4 pb-3 text-xs leading-5 text-ink-2 [overflow-wrap:anywhere] sm:px-5">
          행사와 연락 기한은 <time dateTime={asOf} className="num">{dayLabel(asOf)}</time> 기준으로, 승인 대기와 질문 검토 건수는 현재 상태로 표시합니다.
        </p>
      </details>}
    </section>
  );
}
