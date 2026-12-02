import { useId, useState } from "react";
import { Link, useLocation, useParams } from "react-router-dom";
import { Select } from "@fluentui/react-components";
import { ArrowLeft, CalendarCheck2, ClipboardList, Mail, PhoneCall, StickyNote, Target } from "lucide-react";
import { useApi, type ContactDetail as Data, type TimelineItem } from "../lib/api";
import { graphHref } from "../lib/ontologyNavigation";
import { Avatar, Badge, Empty, ErrorNote, Loading, ScoreBar, fmtDate } from "../components/ui";
import { restoreScroll } from "../components/RouteScroll";
import { STAGE_TONE } from "./Contacts";
import { InsightPanel } from "../components/Insight";

const activity = {
  event: { label: "행사", Icon: CalendarCheck2 },
  message: { label: "메일", Icon: Mail },
  survey: { label: "설문", Icon: ClipboardList },
  contact: { label: "개별 연락", Icon: PhoneCall },
  lead: { label: "영업", Icon: Target },
  note: { label: "메모", Icon: StickyNote },
};

const filters = [
  { value: "all", label: "전체 활동", types: [] },
  { value: "event", label: "행사 · 설문", types: ["event", "survey"] },
  { value: "message", label: "메일 · 개별 연락", types: ["message", "contact"] },
  { value: "lead", label: "영업 · 메모", types: ["lead", "note"] },
];

export default function ContactDetail() {
  const { email = "" } = useParams();
  const { pathname, search, state } = useLocation();
  const { data, error, isLoading } = useApi<Data>(`/api/contacts/${encodeURIComponent(email)}`);
  const source = state?.directory;
  const directory = typeof source === "string" && (source === "/contacts" || source.startsWith("/contacts?")) ? source : "/contacts";

  return (
    <>
      <Link to={directory} state={restoreScroll}
        className="mb-2 inline-flex min-h-11 items-center gap-2 px-1 text-sm font-medium text-ink-2 underline-offset-4 hover:text-ink hover:underline">
        <ArrowLeft size={16} aria-hidden="true" />연락처 목록
      </Link>
      {isLoading ? <Loading /> : error || !data ? <ErrorNote error={error} /> : (
        <ContactRecord key={data.email} data={data} directory={directory} graphFrom={pathname + search} />
      )}
    </>
  );
}

function ContactRecord({ data, directory, graphFrom }: { data: Data; directory: string; graphFrom: string }) {
  const s = data.score_detail;
  const affiliation = [data.company, data.title].filter(Boolean).join(" · ");

  return (
    <>
      <div className="mb-8 grid min-w-0 border-y border-line bg-white min-[980px]:grid-cols-[minmax(0,1fr)_minmax(0,0.9fr)]">
        <header className="flex min-w-0 items-start gap-3 px-4 py-5 sm:gap-4 sm:px-6 sm:py-7">
          <Avatar name={data.name} size={52} />
          <div className="min-w-0 flex-1">
            <h1 className="page-title">{data.name}</h1>
            {affiliation && <p className="mt-1 break-words text-sm font-medium leading-6 text-ink">{affiliation}</p>}
            <p className="break-words text-sm leading-6 text-ink-2 [overflow-wrap:anywhere]">{data.email}</p>
            <div className="mt-3 flex flex-wrap items-center gap-x-3 gap-y-2">
              <Badge tone={STAGE_TONE[data.stage] ?? "neutral"}>{data.stage}</Badge>
              <span className="num text-xs text-ink-2">참석 {data.attended}회</span>
              <span className={data.consent ? "text-xs text-ink-2" : "text-xs font-medium text-warn"}>{data.consent ? "수신 동의" : "수신 미동의"}</span>
              {data.audience && <span className="text-xs text-ink-2">대상 독자 · {data.audience}</span>}
            </div>
            {data.interests.length > 0 && <p className="mt-2 max-w-[62ch] break-words text-sm leading-6 text-ink-2">관심 주제 · {data.interests.join(", ")}</p>}
          </div>
        </header>

        <section aria-labelledby="next-contact-heading" className="min-w-0 border-t border-line bg-canvas px-4 pb-3 pt-5 sm:px-6 sm:pt-7 min-[980px]:border-s min-[980px]:border-t-0">
          <h2 id="next-contact-heading" className="text-sm font-semibold text-info">다음 연락</h2>
          <p className="mt-2 max-w-[58ch] break-words text-base font-semibold leading-7">{data.insight.next_action}</p>
          {data.insight.action_basis && <p className="mt-1 max-w-[68ch] break-words text-sm leading-6 text-ink-2">근거 · {data.insight.action_basis}</p>}
          {data.attended > 0 && <Link className="inline-flex min-h-11 items-center text-sm font-medium text-info underline-offset-4 hover:underline"
            to={graphHref({ person: data.email, from: graphFrom })} state={{ returnState: { directory } }}>이 연락처의 관계 그래프 보기</Link>}
          <details className="mt-1 border-t border-line">
            <summary className="w-fit min-h-11 cursor-pointer py-3 text-sm font-medium">구매 역할과 추천 근거</summary>
            <div className="pb-2">
              <InsightPanel insight={data.insight} account={data.account_insight} compact showAction={false} />
            </div>
          </details>
        </section>
      </div>

      <div className="grid min-w-0 grid-cols-1 items-start gap-6 md:gap-8 min-[1130px]:grid-cols-[minmax(0,1.35fr)_minmax(20rem,0.75fr)]">
        <div className="min-w-0 space-y-7">
          <ActivityTimeline timeline={data.timeline} />
          <section aria-labelledby="contact-attendance-heading" className="border-t border-line pt-4">
            <h2 id="contact-attendance-heading" className="section-title mb-2">참가 이력</h2>
            {data.attendances.length ? (
              <ul className="divide-y divide-line">
                {data.attendances.map((a) => (
                  <li key={a.event_id} className="py-3">
                    <p className="break-words text-base font-semibold leading-6">{a.event}</p>
                    <div className="mt-0.5 flex flex-wrap items-baseline gap-x-2 text-xs leading-5 text-ink-2">
                      <time className="num" dateTime={a.date}>{fmtDate(a.date, true)}</time>
                      <span className={a.attended ? "font-medium text-good" : undefined}>{a.attended ? "참석" : "불참"}</span>
                    </div>
                    {a.question && <p className="mt-2 max-w-[62ch] break-words border-l border-line pl-3 text-sm leading-relaxed text-ink-2">
                      <span className="font-medium">사전 질문</span> · {a.question}
                    </p>}
                  </li>
                ))}
              </ul>
            ) : <Empty title="참가 이력이 없습니다" />}
          </section>
        </div>

        <aside aria-label="연락처 점수와 같은 회사" className="min-w-0 space-y-6 border-t border-line pt-4 min-[1130px]:border-s min-[1130px]:border-t-0 min-[1130px]:ps-5 min-[1130px]:pt-0">
          <section aria-labelledby="contact-score-heading">
            <h2 id="contact-score-heading" className="section-title">리드 점수</h2>
            <p className="mb-4 mt-1 text-xs text-ink-2">기준일까지 확인한 신호</p>
            <div className="mb-4 flex items-end justify-between">
              <div><span className="num text-3xl font-semibold leading-none tracking-tight">{s.total}</span><span className="ml-1 text-sm text-ink-2">/ 100</span></div>
              <div className="num text-right text-xs leading-5 text-ink-2">적합도 {s.fit}<br />관여도 {s.engagement}</div>
            </div>
            <div className="relative mb-1 h-1.5 bg-line" role="meter" aria-label="리드 점수" aria-valuemin={0} aria-valuemax={100} aria-valuenow={s.total}>
              <div className="absolute inset-y-0 left-0 bg-brand" style={{ width: `${s.total}%` }} />
              {[35, 55].map((t) => <div key={t} className="absolute -bottom-1 -top-1 w-px bg-ink-3" style={{ left: `${t}%` }} />)}
            </div>
            <div className="relative mb-3 h-4 text-xs text-ink-2">
              <span className="absolute -translate-x-full pr-1.5" style={{ left: "35%" }}>관여 35</span>
              <span className="absolute pl-1.5" style={{ left: "55%" }}>MQL 55</span>
            </div>
            {s.triggers.length > 0 && (
              <ul aria-label="즉시 전달 근거" className="mb-1 flex flex-wrap gap-2">
                {s.triggers.map((t) => <li key={t}><Badge tone="neutral" className="h-auto min-h-5 whitespace-normal py-0.5">{t}</Badge></li>)}
              </ul>
            )}
            <ul className="divide-y divide-line">
              {s.signals.map((x, i) => (
                <li key={i} className="flex items-baseline justify-between gap-3 py-2 text-sm">
                  <span className="min-w-0 break-words">{x.label}</span>
                  <span className="num shrink-0 text-xs text-ink-2">{x.kind === "trigger" ? "즉시 전달" : `+${x.points}`}</span>
                </li>
              ))}
            </ul>
          </section>
          {data.peers.length > 0 && (
            <section aria-labelledby="contact-peers-heading" className="border-t border-line pt-4">
              <h2 id="contact-peers-heading" className="section-title mb-2">같은 회사 <span className="num text-sm font-normal text-ink-2">{data.peers.length}명</span></h2>
              <ul className="divide-y divide-line">
                {data.peers.map((p) => (
                  <li key={p.email}>
                    <Link to={`/contacts/${encodeURIComponent(p.email)}`} state={{ directory }}
                      className="flex min-h-12 items-center gap-2.5 py-2 hover:text-brand">
                      <Avatar name={p.name} size={26} />
                      <div className="min-w-0 flex-1">
                        <div className="text-sm font-medium">{p.name}</div>
                        <div className="break-words text-xs text-ink-2">{[p.title, `참석 ${p.attended}회`].filter(Boolean).join(" · ")}</div>
                      </div>
                      <ScoreBar score={p.score} compact />
                    </Link>
                  </li>
                ))}
              </ul>
            </section>
          )}
        </aside>
      </div>
    </>
  );
}

function ActivityTimeline({ timeline }: { timeline: TimelineItem[] }) {
  const [filter, setFilter] = useState("all");
  const filterId = useId();
  const types = filters.find((option) => option.value === filter)?.types ?? [];
  const entries = filter === "all" ? timeline : timeline.filter((item) => types.includes(item.type));

  return (
    <section aria-labelledby="contact-activity-heading">
      <header className="mb-4 flex min-w-0 flex-wrap items-center justify-between gap-x-4 gap-y-2">
        <h2 id="contact-activity-heading" className="section-title">활동 이력 <span className="text-xs font-normal text-ink-2">최신순</span></h2>
        <div className="flex min-w-0 flex-wrap items-center gap-2">
          <label htmlFor={filterId} className="text-xs text-ink-2">활동 종류</label>
          <Select id={filterId} size="medium" className="min-h-11 max-w-full" value={filter} onChange={(_, item) => setFilter(item.value)}>
            {filters.map((option) => <option key={option.value} value={option.value}>{option.label}</option>)}
          </Select>
        </div>
      </header>
      <p className="sr-only" aria-live="polite">활동 {entries.length}건</p>
      {entries.length ? (
        <ol className="relative ml-3 border-l border-line">
          {entries.map((t, i) => {
            const entry = activity[t.type as keyof typeof activity];
            const Icon = entry?.Icon ?? StickyNote;
            const reviewParams = t.message_id ? new URLSearchParams({ message: t.message_id }) : null;
            if (reviewParams && t.event_id) reviewParams.set("event", t.event_id);
            if (reviewParams && (t.status === "approved" || t.status === "sent")) reviewParams.set("status", t.status);
            return (
              <li key={`${t.date}-${t.type}-${i}`} className="relative pb-6 pl-6 last:pb-0 sm:pl-7">
                <span aria-hidden="true" className="absolute -left-[10px] top-0 flex size-5 items-center justify-center bg-canvas text-info">
                  <Icon size={13} />
                </span>
                <div className="flex flex-wrap items-baseline gap-x-2 gap-y-1">
                  <p className="min-w-0 break-words text-base font-semibold leading-6">{t.title}</p>
                  {t.status && <Badge tone={t.status === "pending" ? "warn" : "neutral"}>
                    {t.status === "pending" ? "승인 대기" : t.status === "sent" ? "발송 기록" : "승인됨"}
                  </Badge>}
                </div>
                <p className="mt-0.5 text-xs leading-5 text-ink-2">
                  {t.type === "message" ? (t.status === "sent" ? "데모 발송 기록일" : "발송 예정일") : entry?.label ?? "활동"}
                  {" · "}{t.date ? <time className="num" dateTime={t.date}>{fmtDate(t.date, true)}</time> : "날짜 미상"}
                </p>
                {t.detail && <p className="mt-1 max-w-[62ch] break-words text-sm leading-relaxed text-ink-2">{t.detail}</p>}
                {reviewParams && <Link to={`/review?${reviewParams}`} data-scroll-row={`contact:mail:${t.message_id}`}
                  aria-label={`메일 내용 보기, ${t.title}`}
                  className="inline-flex min-h-11 items-center text-sm font-medium text-info underline-offset-4 hover:underline">
                  메일 내용 보기
                </Link>}
              </li>
            );
          })}
        </ol>
      ) : <Empty title={filter === "all" ? "활동 이력이 없습니다" : "이 종류의 활동이 없습니다"} />}
    </section>
  );
}
