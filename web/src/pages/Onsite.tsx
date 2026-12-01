import { useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { CalendarClock, QrCode, RefreshCw, StickyNote } from "lucide-react";
import { useAction, useApi, useAsOf } from "../lib/api";
import { Avatar, Badge, Card, Empty, ErrorNote, Loading, Metric, PageHeader, ScoreBar, Segmented, TableScroll, fmtDate, useToast } from "../components/ui";
import { DetectedRequest, type DetectedRequestKind } from "../components/DetectedRequest";
import Invites from "../components/Invites";

interface EventSummary { id: string; name: string; date: string; type: string; demo: boolean; registered: number; checked_in: number; notes: number; follow_ups: number;
  last_sync: { source: string; received: number; created: number; updated: number; received_at: string } | null }
interface Detail {
  attendees: { token: string; code: string; name: string; company: string; title: string | null; role_label: string; email: string;
    checked_in_at: string | null; notes: number; prior_events: string[]; score: number }[];
  notes: { id: number; name: string; staff: string; note: string; follow_up: boolean; created_at: string;
    request?: DetectedRequestKind | null; evidence?: string | null }[];
}

export default function Onsite() {
  const { data: events, error, isLoading } = useApi<EventSummary[]>("/api/onsite", false);
  const [params, setParams] = useSearchParams();
  if (isLoading) return <Loading />;
  if (error || !events) return <ErrorNote error={error} />;
  const eventId = params.get("event");
  const current = events.find((event) => event.id === eventId) ?? events[0];

  function selectEvent(id: string) {
    setParams((previous) => {
      const next = new URLSearchParams(previous);
      next.set("event", id);
      return next;
    });
  }

  return (
    <>
      <PageHeader title="현장 운영" />
      {!current ? <div className="card"><Empty title="신청을 받는 행사가 없습니다" icon={<CalendarClock size={18} />} /></div>
        : <EventPanel key={current.id} event={current} others={events} onSelect={selectEvent} />}
    </>
  );
}

function EventPanel({ event, others, onSelect }: { event: EventSummary; others: EventSummary[]; onSelect: (id: string) => void }) {
  const { data, error } = useApi<Detail>(`/api/onsite/${event.id}`);
  const { asOf, setAsOf } = useAsOf();
  const toast = useToast();
  const act = useAction();
  const [tab, setTab] = useState<"attendees" | "invites">("attendees");

  return (
    <>
      <div className="card mb-4 flex flex-wrap items-end justify-between gap-4 p-4 sm:p-5">
        <div className="flex-1 min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <h2 className="text-base font-semibold">{event.name}</h2>
            {event.demo && <Badge>데모 행사</Badge>}
          </div>
          <div className="mt-1 text-xs text-ink-2 num">{event.id} · {fmtDate(event.date, true)} · {event.type}</div>
          {others.length > 1 && (
            <select aria-label="현장 행사 선택" className="input mt-3 min-h-11 max-w-full text-sm" value={event.id} onChange={(e) => onSelect(e.target.value)}>
              {others.map((o) => <option key={o.id} value={o.id}>{o.id} · {o.name}</option>)}
            </select>
          )}
        </div>
        <div className="flex w-full flex-wrap items-center gap-2 sm:w-auto">
          <Link className="btn-primary min-h-11 grow gap-2 px-4 sm:grow-0" to={`/checkin/${encodeURIComponent(event.id)}`}>
            <QrCode size={16} aria-hidden="true" />체크인 화면
          </Link>
          {asOf !== event.date && (
            <button className="btn-ghost min-h-11 grow gap-2 text-xs sm:grow-0" onClick={() => { setAsOf(event.date); toast(`기준일을 행사일(${fmtDate(event.date)})로 맞췄습니다`); }}>
              <CalendarClock size={16} aria-hidden="true" />기준일을 행사일로
            </button>
          )}
        </div>
      </div>

      <div className="mb-4 flex flex-wrap items-center gap-3 border-b border-line px-1 pb-4">
        <RefreshCw size={16} aria-hidden="true" className="shrink-0 self-start text-ink-3" />
        <div className="min-w-[12rem] flex-1 text-sm">
          <div className="font-medium">신청 시스템 연동</div>
          <div className="mt-1 break-words text-xs text-ink-2 num">
            {event.last_sync ? `마지막 수신 ${fmtDate(event.last_sync.received_at)} ${event.last_sync.received_at.slice(11, 16)} · ${event.last_sync.received}명 (신규 ${event.last_sync.created} · 갱신 ${event.last_sync.updated}) · ${event.last_sync.source}`
              : "아직 받은 명단이 없습니다."}
          </div>
        </div>
        <button className="btn-secondary min-h-11 w-full gap-2 sm:w-auto" disabled={act.isPending}
          onClick={() => act.mutate({ path: `/api/integrations/demo/${event.id}` }, {
            onSuccess: (result) => {
              const { received, created, updated } = result as { received: number; created: number; updated: number };
              toast(`신청 명단 ${received}명 수신 · 신규 ${created} · 갱신 ${updated}`);
            },
            onError: () => toast("신청 명단을 받지 못했습니다. 다시 시도해 주세요.", "bad"),
          })}><RefreshCw size={16} aria-hidden="true" />{act.isPending ? "명단 받는 중" : "명단 다시 받기 (데모)"}</button>
      </div>

      <div className="card mb-4 grid grid-cols-2 gap-px overflow-hidden bg-line lg:grid-cols-4">
        <Metric contained={false} label="신청" value={event.registered} unit="명" />
        <Metric contained={false} label="입장" value={event.checked_in} unit="명" hint={event.registered ? <span className="num">신청 대비 {Math.round((event.checked_in / event.registered) * 100)}%</span> : undefined} />
        <Metric contained={false} label="현장 메모" value={event.notes} unit="건" />
        <Metric contained={false} label="후속 연락 약속" value={event.follow_ups} unit="건" hint="영업 담당에게 바로 전달됨" />
      </div>

      <Segmented<"attendees" | "invites"> className="mb-4" label="현장 운영 보기" value={tab} onChange={setTab} options={[
        { value: "attendees", label: "참가자 · 현장 메모" }, { value: "invites", label: "초대 추천" }]} />

      {tab === "invites" ? <Invites eventId={event.id} /> : (
      <div className="grid min-w-0 items-start gap-4 xl:grid-cols-[minmax(0,1fr)_minmax(16rem,20rem)]">
        <Card title="참가자" description="신청 순" pad={false} className="overflow-hidden">
          {error ? <ErrorNote error={error} /> : !data ? <Loading /> : data.attendees.length === 0 ? <Empty title="아직 신청자가 없습니다">신청 링크를 행사 안내에 넣어 주세요.</Empty> : (
            <TableScroll label="행사 참가자 표">
            <table className="w-full">
              <thead><tr><th scope="col" className="th">참가자</th><th scope="col" className="th">직무</th><th scope="col" className="th">리드 점수</th><th scope="col" className="th">입장</th><th scope="col" className="th text-right">메모</th></tr></thead>
              <tbody>{data.attendees.map((a) => (
                <tr key={a.token} className="transition-colors hover:bg-canvas focus-within:bg-canvas">
                  <td className="td"><div className="flex items-center gap-2.5"><Avatar name={a.name} size={28} />
                    <div><div className="font-medium flex items-center gap-1.5">
                      <Link to={`/contacts/${encodeURIComponent(a.email)}`} className="underline-offset-4 hover:text-brand hover:underline focus-visible:underline">{a.name}</Link>
                      {a.prior_events.length > 0
                      ? <span title={`이전에 참석한 행사: ${a.prior_events.join(", ")}`}><Badge>이전 참석 {a.prior_events.length}회</Badge></span>
                      : <Badge>첫 참석</Badge>}</div>
                      <div className="text-2xs text-ink-3">{a.company}{a.title ? ` · ${a.title}` : ""}</div></div></div></td>
                  <td className="td text-xs text-ink-2">{a.role_label}</td>
                  <td className="td"><ScoreBar score={a.score} compact /></td>
                  <td className="td">{a.checked_in_at ? <span className="text-xs text-good num">{a.checked_in_at.slice(11, 16)} 입장</span>
                    : <a href={`/ticket/${a.token}`} target="_blank" rel="noreferrer" className="inline-flex min-h-11 items-center text-xs text-ink-2 num underline-offset-4 hover:text-brand hover:underline">코드 {a.code} · QR</a>}</td>
                  <td className="td text-right num text-xs">{a.notes || <span className="text-ink-4">-</span>}</td>
                </tr>))}</tbody>
            </table>
            </TableScroll>
          )}
        </Card>
        <Card title="현장 메모" description="최근 것부터">
          {error ? <ErrorNote error={error} /> : !data ? <Loading /> : data.notes.length === 0 ? <div className="py-6 text-center text-xs text-ink-2">체크인 화면에서 남긴 메모가 여기에 모입니다.</div> : (
            <ul className="space-y-3">
              {data.notes.map((n) => (
                <li key={n.id} className="text-sm">
                  <div className="flex flex-wrap items-center gap-x-2 gap-y-1"><StickyNote size={12} className="text-ink-2" aria-hidden="true" /><span className="font-medium">{n.name}</span>
                    {n.follow_up && <Badge tone="dark">후속 연락 약속</Badge>}<span className="ml-auto text-2xs text-ink-2 num">{n.staff} · {fmtDate(n.created_at)}</span></div>
                  <p className="mt-1 whitespace-pre-wrap break-words text-sm leading-5 text-ink-2">{n.note}</p>
                  <DetectedRequest kind={n.request} evidence={n.evidence?.trim() === n.note.trim() ? null : n.evidence} />
                </li>
              ))}
            </ul>
          )}
        </Card>
      </div>
      )}
    </>
  );
}
