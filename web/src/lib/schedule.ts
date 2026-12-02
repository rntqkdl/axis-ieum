export interface EventTimes {
  start_time?: string | null;
  end_time?: string | null;
}

export type WeekScheduleItem =
  | { kind: "lead"; date: string; count: number }
  | (EventTimes & { kind: "event" | "followup" | "first_touch"; date: string; event_id: string; name: string });

const SEOUL_DATE = new Intl.DateTimeFormat("en-CA", {
  timeZone: "Asia/Seoul", year: "numeric", month: "2-digit", day: "2-digit",
});

export function todayInSeoul(): string {
  const parts = SEOUL_DATE.formatToParts(new Date());
  const year = parts.find(({ type }) => type === "year")?.value;
  const month = parts.find(({ type }) => type === "month")?.value;
  const day = parts.find(({ type }) => type === "day")?.value;
  return `${year}-${month}-${day}`;
}

export function eventTimeRange(start?: string | null, end?: string | null): string | null {
  return start ? (end ? `${start}–${end}` : `${start} 시작`) : null;
}

export function formatKoreanDate(iso: string, withYear = false): string {
  const [year, month, day] = iso.slice(0, 10).split("-").map(Number);
  return `${withYear ? `${year}년 ` : ""}${month}월 ${day}일`;
}

const SCHEDULE_WORK = {
  event: { label: "행사 일정", anchor: "" },
  followup: { label: "후속 글 확인", anchor: "#followup" },
  first_touch: { label: "감사·자료 메일 준비 예정", anchor: "#first-touch" },
} as const;

export function scheduleItemLabel(item: WeekScheduleItem): string {
  return item.kind === "lead" ? "연락 기한" : SCHEDULE_WORK[item.kind].label;
}

export function scheduleItemPath(item: WeekScheduleItem): string {
  return item.kind === "lead" ? `/leads?view=open&due_on=${item.date}` :
    `/programs/${encodeURIComponent(item.event_id)}${SCHEDULE_WORK[item.kind].anchor}`;
}
