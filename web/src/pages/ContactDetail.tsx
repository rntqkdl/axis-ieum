import { useId, useState } from "react";
import { Link, useLocation, useParams } from "react-router-dom";
import { Select } from "@fluentui/react-components";
import { ArrowLeft, CalendarCheck2, ClipboardList, Mail, PhoneCall, StickyNote, Target } from "lucide-react";
import { useApi, type ContactDetail as Data, type TimelineItem } from "../lib/api";
import { Avatar, Badge, Card, Empty, ErrorNote, Loading, ScoreBar, fmtDate } from "../components/ui";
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
  const { state } = useLocation();
  const { data, error, isLoading } = useApi<Data>(`/api/contacts/${encodeURIComponent(email)}`);
  const source = state?.directory;
  const directory = typeof source === "string" && (source === "/contacts" || source.startsWith("/contacts?")) ? source : "/contacts";

  return (
    <>
      <Link to={directory}
        className="mb-2 inline-flex min-h-11 items-center gap-2 rounded-md px-1 text-sm font-medium text-ink-2 underline-offset-4 hover:text-ink hover:underline">
        <ArrowLeft size={16} aria-hidden="true" />연락처 목록
      </Link>
      {isLoading ? <Loading /> : error || !data ? <ErrorNote error={error} /> : (
        <ContactRecord key={data.email} data={data} directory={directory} />
      )}
    </>
  );
}

function ContactRecord({ data, directory }: { data: Data; directory: string }) {
  const s = data.score_detail;
  const affiliation = [data.company, data.title].filter(Boolean).join(" · ");

  return (
    <>
      <header className="mb-6 flex min-w-0 items-start gap-3 border-b border-line pb-6 sm:gap-4">
        <Avatar name={data.name} size={52} />
        <div className="min-w-0 flex-1">
          <h1 className="break-words text-[clamp(1.625rem,4vw,2.125rem)] font-semibold leading-[1.22] tracking-tight">{data.name}</h1>
          <p className="mt-1.5 flex flex-wrap gap-x-3 gap-y-0.5 break-words text-sm leading-6 text-ink-2 [overflow-wrap:anywhere]">
            {affiliation && <span>{affiliation}</span>}<span>{data.email}</span>
          </p>
          <div className="mt-3 flex flex-wrap items-center gap-x-3 gap-y-2">
            <Badge tone={STAGE_TONE[data.stage] ?? "neutral"}>{data.stage}</Badge>
            <span className="num text-xs text-ink-2">참석 {data.attended}회</span>
            <span className="text-xs text-ink-2">{data.consent ? "수신 동의" : "수신 미동의"}</span>
            {data.audience && <span className="text-xs text-ink-2">대상 독자 · {data.audience}</span>}
          </div>
          {data.interests.length > 0 && <p className="mt-2 max-w-[62ch] break-words text-sm leading-6 text-ink-2">관심 주제 · {data.interests.join(", ")}</p>}
        </div>
      </header>

      <div className="grid min-w-0 grid-cols-1 items-start gap-6 md:gap-8 min-[1130px]:grid-cols-[minmax(0,1.35fr)_minmax(20rem,0.75fr)]">
        <div className="min-w-0 space-y-6">
          <ActivityTimeline timeline={data.timeline} />
          <Card title="참가 이력" pad={false}>
            {data.attendances.length ? (
              <ul className="divide-y divide-line border-t border-line">
                {data.attendances.map((a) => (
                  <li key={a.event_id} className="px-4 py-4 sm:px-5">
                    <div className="flex items-baseline justify-between gap-3">
                      <span className="min-w-0 break-words text-base font-semibold leading-6">{a.event}</span>
                      <span className={a.attended ? "shrink-0 text-xs font-medium text-good" : "shrink-0 text-xs text-ink-2"}>{a.attended ? "참석" : "불참"}</span>
                    </div>
                    <time className="num text-xs text-ink-2" dateTime={a.date}>{fmtDate(a.date, true)}</time>
                    {a.question && <p className="mt-2 max-w-[62ch] break-words border-l border-line pl-3 text-sm leading-relaxed text-ink-2">{a.question}</p>}
                  </li>
                ))}
              </ul>
            ) : <Empty title="참가 이력이 없습니다" />}
          </Card>
        </div>

        <div className="min-w-0 space-y-6">
          <Card title="리드 점수" description="기준일까지 확인한 신호">
            <div className="mb-4 flex items-end justify-between">
              <div><span className="num text-3xl font-semibold leading-none tracking-tight">{s.total}</span><span className="ml-1 text-sm text-ink-2">/ 100</span></div>
              <div className="num text-right text-xs leading-5 text-ink-2">적합도 {s.fit}<br />관여도 {s.engagement}</div>
            </div>
            <div className="relative mb-1 h-2 rounded-full bg-line" role="meter" aria-label="리드 점수" aria-valuemin={0} aria-valuemax={100} aria-valuenow={s.total}>
              <div className="absolute inset-y-0 left-0 rounded-full bg-brand" style={{ width: `${s.total}%` }} />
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
          </Card>
          <Card className="[&_div.grid-cols-3]:grid-cols-1 sm:[&_div.grid-cols-3]:grid-cols-3 min-[1130px]:[&_div.grid-cols-3]:grid-cols-1 min-[1500px]:[&_div.grid-cols-3]:grid-cols-3">
            <InsightPanel insight={data.insight} account={data.account_insight} />
          </Card>

          {data.peers.length > 0 && (
            <Card title={`같은 회사 ${data.peers.length}명`} pad={false}>
              <ul className="divide-y divide-line border-t border-line">
                {data.peers.map((p) => (
                  <li key={p.email}>
                    <Link to={`/contacts/${encodeURIComponent(p.email)}`} state={{ directory }}
                      className="flex min-h-12 items-center gap-2.5 px-4 py-2 hover:bg-canvas hover:text-brand sm:px-5">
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
            </Card>
          )}
        </div>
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
    <Card title="활동 이력" description="최신순" actions={
      <div className="flex min-w-0 flex-wrap items-center gap-2">
        <label htmlFor={filterId} className="text-xs text-ink-2">활동 종류</label>
        <Select id={filterId} size="medium" className="min-h-11 max-w-full" value={filter} onChange={(_, item) => setFilter(item.value)}>
          {filters.map((option) => <option key={option.value} value={option.value}>{option.label}</option>)}
        </Select>
      </div>
    }>
      <p className="sr-only" aria-live="polite">활동 {entries.length}건</p>
      {entries.length ? (
        <ol className="relative ml-3 border-l border-line">
          {entries.map((t, i) => {
            const entry = activity[t.type as keyof typeof activity];
            const Icon = entry?.Icon ?? StickyNote;
            return (
              <li key={`${t.date}-${t.type}-${i}`} className="relative pb-6 pl-6 last:pb-0 sm:pl-7">
                <span aria-hidden="true" className="absolute -left-[11px] top-0 flex h-[22px] w-[22px] items-center justify-center rounded-full bg-canvas text-ink-2 ring-4 ring-[var(--colorNeutralBackground1)]">
                  <Icon size={13} />
                </span>
                <div className="mb-1 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs leading-5 text-ink-2">
                  <span>{entry?.label ?? "활동"}</span>
                  {t.date && <time className="num" dateTime={t.date}>{fmtDate(t.date, true)}</time>}
                  {t.status && t.status !== "sent" && <Badge tone={t.status === "pending" ? "warn" : "neutral"}>{t.status === "pending" ? "승인 대기" : "승인됨"}</Badge>}
                </div>
                <p className="break-words text-base font-semibold leading-6">{t.title}</p>
                {t.detail && <p className="mt-1 max-w-[62ch] break-words text-sm leading-relaxed text-ink-2">{t.detail}</p>}
              </li>
            );
          })}
        </ol>
      ) : <Empty title={filter === "all" ? "활동 이력이 없습니다" : "이 종류의 활동이 없습니다"} />}
    </Card>
  );
}
