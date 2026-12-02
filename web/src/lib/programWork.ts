import type { EventRow } from "./api";
import { fmtDate } from "../components/ui";

export type EventWorkKind = "prepare" | "close" | "mail-due" | "mail-pending" | "followup" |
  "leads" | "mail-approved" | "followup-wait" | "results";

interface EventWork {
  kind: EventWorkKind;
  label: string;
  detail: string;
  to: string;
  priority: number;
}

export function eventWork(event: EventRow, asOf: string): EventWork {
  const eventId = encodeURIComponent(event.event_id);
  const program = `/programs/${eventId}`;
  const review = `/review?event=${eventId}`;

  if (event.date <= asOf && !event.closed && event.close_available !== false) {
    return {
      kind: "close", label: "행사 종료 처리", detail: `참석 ${event.attended}명 · 종료 후 감사 메일 초안 준비`,
      to: program + "#onsite", priority: 0,
    };
  }
  if (event.mail_ready) {
    return {
      kind: "mail-due", label: "발송 기록 남기기", detail: `발송 가능 승인분 ${event.mail_ready}통 · 데모`,
      to: review + "&status=approved&due=1", priority: 1,
    };
  }
  if (event.pending > 0) {
    return {
      kind: "mail-pending", label: "메일 검토", detail: `검토 대기 ${event.pending}통`,
      to: review, priority: 2,
    };
  }
  const followupDue = event.followups_due_on;
  const needsFollowup = event.closed && followupDue
    && (!event.followups_checked_on || event.followups_checked_on < followupDue);
  if (needsFollowup && followupDue <= asOf) {
    return {
      kind: "followup", label: "후속 글 확인", detail: `D+14 기준 ${fmtDate(followupDue)} · 관심 주제 새 글`,
      to: program + "#followup", priority: 3,
    };
  }
  if (event.lead_open_tasks) {
    return {
      kind: "leads", label: "미연락 리드 확인", detail: `연락할 리드 ${event.lead_open_tasks}건`,
      to: `/leads?event=${eventId}&view=open`, priority: 4,
    };
  }
  if (event.date > asOf) {
    return {
      kind: "prepare", label: "행사 준비", detail: `신청 ${event.applied}명`,
      to: event.onsite_enabled ? `/onsite?event=${eventId}` : program + "#prepare", priority: 5,
    };
  }
  if (event.approved > 0) {
    return {
      kind: "mail-approved", label: "승인 메일 확인",
      detail: event.next_approved_on ? `다음 발송 예정일 ${fmtDate(event.next_approved_on)}` : `승인 ${event.approved}통 · 예정일과 정책 확인`,
      to: review + "&status=approved", priority: 6,
    };
  }
  if (needsFollowup) {
    return {
      kind: "followup-wait", label: "후속 일정 보기", detail: `D+14 예정일 ${fmtDate(followupDue)}`,
      to: program + "#followup", priority: 6,
    };
  }
  return {
    kind: "results", label: "행사 성과 보기", detail: event.sent ? `발송 기록 ${event.sent}통` : "참석과 후속 연락 기록",
    to: `/analytics?event=${eventId}`, priority: 7,
  };
}
