import { useNavigate, useParams } from "react-router-dom";
import clsx from "clsx";
import { ArrowLeft, CalendarCheck2, ClipboardList, Mail, PhoneCall, StickyNote, Target } from "lucide-react";
import { useApi, type ContactDetail as Data } from "../lib/api";
import { Avatar, Badge, Card, ErrorNote, Loading, ScoreBar, fmtDate } from "../components/ui";
import { STAGE_TONE } from "./Contacts";
import { InsightPanel } from "../components/Insight";

const TL_ICON: Record<string, JSX.Element> = {
  event: <CalendarCheck2 size={13} />, message: <Mail size={13} />, survey: <ClipboardList size={13} />,
  contact: <PhoneCall size={13} />, lead: <Target size={13} />, note: <StickyNote size={13} />,
};
export default function ContactDetail() {
  const { email = "" } = useParams();
  const nav = useNavigate();
  const { data, error, isLoading } = useApi<Data>(`/api/contacts/${encodeURIComponent(email)}`);
  if (isLoading) return <Loading />;
  if (error || !data) return <ErrorNote error={error} />;
  const s = data.score_detail;

  return (
    <>
      <button type="button" onClick={() => nav(-1)} className="btn-ghost -ml-3 mb-3 min-h-11 gap-2 text-sm"><ArrowLeft size={16} aria-hidden="true" />뒤로</button>
      <header className="mb-6 flex min-w-0 items-start gap-3 sm:gap-4">
        <Avatar name={data.name} size={52} />
        <div className="min-w-0 flex-1">
          <h1 className="break-words text-2xl font-semibold leading-8 tracking-tight sm:text-[28px]">{data.name}</h1>
          <p className="mt-1 text-base leading-6 text-ink-2 [overflow-wrap:anywhere]">{[data.company, data.title, data.email].filter(Boolean).join(" · ")}</p>
          <div className="mt-2 flex flex-wrap items-baseline gap-x-3 gap-y-2">
            <Badge tone={STAGE_TONE[data.stage] ?? "neutral"}>{data.stage}</Badge>
            {s.triggers.map((t) => <Badge key={t} tone="neutral" className="h-auto min-h-5 max-w-full whitespace-normal py-0.5">{t}</Badge>)}
            <Badge tone={data.consent ? "good" : "warn"}>{data.consent ? "수신 동의" : "수신 미동의"}</Badge>
            <span className="text-xs text-ink-2">대상 독자 · {data.audience}</span>
          </div>
          {data.interests.length > 0 && <p className="mt-2 break-words text-sm leading-5 text-ink-2">관심 주제 · {data.interests.join(", ")}</p>}
        </div>
      </header>

      <div className="grid min-w-0 grid-cols-1 items-start gap-4 xl:grid-cols-[minmax(18rem,0.86fr)_minmax(0,1.14fr)]">
        <div className="min-w-0 space-y-4">
          <Card className="[&_div.grid-cols-3]:grid-cols-1 min-[440px]:[&_div.grid-cols-3]:grid-cols-3"><InsightPanel insight={data.insight} account={data.account_insight} /></Card>
          <Card title="리드 점수" description="기준일까지의 신호만 셉니다">
            <div className="flex items-end justify-between mb-4">
              <div><span className="num text-[34px] leading-none font-semibold tracking-[-0.03em]">{s.total}</span><span className="text-ink-3 text-sm ml-1">/ 100</span></div>
              <div className="num text-right text-xs leading-5 text-ink-2">적합도 {s.fit}<br />관여도 {s.engagement}</div>
            </div>
            <div className="relative h-2 rounded-full bg-[#EDECE8] mb-1">
              <div className="absolute inset-y-0 left-0 rounded-full bg-brand" style={{ width: `${s.total}%` }} />
              {[35, 55].map((t) => <div key={t} className="absolute -top-1 -bottom-1 w-px bg-ink-3" style={{ left: `${t}%` }} />)}
            </div>
            <div className="relative mb-3 h-4 text-xs text-ink-2">
              <span className="absolute -translate-x-1/2" style={{ left: "35%" }}>관여 35</span>
              <span className="absolute -translate-x-1/2" style={{ left: "55%" }}>MQL 55</span>
            </div>
            <ul className="divide-y divide-line/70">
              {s.signals.map((x, i) => (
                <li key={i} className="flex items-baseline justify-between gap-3 py-2 text-sm">
                  <span className="min-w-0 break-words">{x.label}</span>
                  <span className="num shrink-0 text-xs text-ink-2">{x.kind === "trigger" ? "즉시 전달" : `+${x.points}`}</span>
                </li>
              ))}
            </ul>
          </Card>

          <Card title="참가 이력" pad={false}>
            {data.attendances.map((a) => (
              <div key={a.event_id} className="px-5 py-3 border-t border-line first:border-t-0">
                <div className="flex items-baseline justify-between gap-3 text-sm"><span className="min-w-0 font-medium">{a.event}</span><span className={a.attended ? "shrink-0 text-xs font-medium text-good" : "shrink-0 text-xs text-ink-2"}>{a.attended ? "참석" : "불참"}</span></div>
                <p className="num text-xs text-ink-2">{fmtDate(a.date, true)}</p>
                {a.question && <p className="mt-2 break-words border-l border-line pl-3 text-sm leading-5 text-ink-2">{a.question}</p>}
              </div>
            ))}
          </Card>

          {data.peers.length > 0 && (
            <Card title={`같은 회사 ${data.peers.length}명`} description="계정 단위 관여 신호" pad={false}>
              {data.peers.map((p) => (
                <button key={p.email} onClick={() => nav(`/contacts/${encodeURIComponent(p.email)}`)} className="w-full px-5 py-2.5 border-t border-line first:border-t-0 flex items-center gap-2.5 hover:bg-[#FAFAF8] text-left">
                  <Avatar name={p.name} size={26} /><div className="min-w-0 flex-1"><div className="text-sm font-medium">{p.name}</div><div className="break-words text-xs text-ink-2">{p.title} · 참석 {p.attended}회</div></div>
                  <ScoreBar score={p.score} compact />
                </button>
              ))}
            </Card>
          )}
        </div>

        <Card title="활동 이력" description="최근 것부터">
          <ol className="relative ml-3 border-l border-line">
            {data.timeline.map((t, i) => (
              <li key={i} className="relative pl-6 pb-5 last:pb-0">
                <span aria-hidden="true" className={clsx("absolute -left-[11px] top-0 flex h-[22px] w-[22px] items-center justify-center rounded-full ring-4 ring-white", t.type === "lead" ? "bg-brand-50 text-brand" : "bg-canvas text-ink-2")}>{TL_ICON[t.type]}</span>
                <div className="flex flex-wrap items-baseline gap-x-2 gap-y-1">
                  <span className="min-w-0 break-words text-sm font-medium">{t.title}</span>
                  {t.status && t.status !== "sent" && <Badge tone={t.status === "pending" ? "warn" : "neutral"}>{t.status === "pending" ? "승인 대기" : "승인됨"}</Badge>}
                </div>
                <div className="num mt-0.5 text-xs text-ink-2">{fmtDate(t.date, true)}</div>
                {t.detail && <p className="mt-1 max-w-2xl break-words text-sm leading-6 text-ink-2">{t.detail}</p>}
              </li>
            ))}
          </ol>
        </Card>
      </div>
    </>
  );
}
