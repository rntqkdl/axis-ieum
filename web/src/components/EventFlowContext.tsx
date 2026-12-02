import { Link, useLocation } from "react-router-dom";
import { ArrowLeft } from "lucide-react";
import { useAsOf } from "../lib/api";
import { fmtDate } from "./ui";

export default function EventFlowContext({ eventId, eventName, eventDate, step, anchor }: {
  eventId: string;
  eventName?: string;
  eventDate?: string;
  step: string;
  anchor?: "onsite" | "first-touch" | "followup" | "leads" | "results" | "invites";
}) {
  const { asOf } = useAsOf();
  const { state } = useLocation();
  const path = "/programs/" + encodeURIComponent(eventId);
  const programsSearch = typeof state?.programsSearch === "string" ? state.programsSearch : undefined;

  return (
    <section aria-label="행사 진행 맥락" className="mb-4 grid min-w-0 grid-cols-[minmax(0,1fr)_auto] items-center gap-x-3 border-b border-line pb-2">
      <p className="break-keep text-base font-semibold leading-6 [overflow-wrap:anywhere]">{eventName ?? eventId}</p>
      <Link to={anchor ? path + "#" + anchor : path} state={programsSearch === undefined ? undefined : { programsSearch }}
        aria-label="이 행사 상세로 돌아가기"
        className="inline-flex min-h-11 shrink-0 items-center gap-1.5 whitespace-nowrap text-sm font-medium text-info hover:underline">
        <ArrowLeft size={16} strokeWidth={1.8} aria-hidden="true" />행사 상세
      </Link>
      <p className="num col-span-full flex min-w-0 flex-wrap gap-x-3 gap-y-1 text-xs leading-5 text-ink-2">
        {eventDate && <span>{eventDate === asOf ? "행사일·기준일" : "행사일"} <time dateTime={eventDate}>{fmtDate(eventDate, true)}</time></span>}
        {asOf && asOf !== eventDate && <span>기준일 <time dateTime={asOf}>{fmtDate(asOf, true)}</time></span>}
        <span>{step}</span>
      </p>
    </section>
  );
}
