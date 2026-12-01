import { useMemo, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { Button, SearchBox } from "@fluentui/react-components";
import { CalendarClock, QrCode, RefreshCw } from "lucide-react";
import { useAction, useApi, useAsOf } from "../lib/api";
import { Avatar, Badge, Empty, ErrorNote, Loading, PageHeader, ScoreBar, Segmented, TableScroll, fmtDate, useToast } from "../components/ui";
import { DetectedRequest, type DetectedRequestKind } from "../components/DetectedRequest";
import Invites from "../components/Invites";

interface EventSummary {
  id: string; name: string; date: string; type: string; demo: boolean;
  registered: number; checked_in: number; notes: number; follow_ups: number;
  last_sync: { source: string; received: number; created: number; updated: number; received_at: string } | null;
}
interface Attendee {
  token: string; code: string; name: string; company: string; title: string | null; role_label: string;
  email: string; checked_in_at: string | null; notes: number; prior_events: string[]; score: number;
}
interface FieldNote {
  id: number; name: string; staff: string; note: string; follow_up: boolean; created_at: string;
  request?: DetectedRequestKind | null; evidence?: string | null;
}
type RosterFilter = "all" | "waiting" | "checked";
type View = "attendees" | "invites";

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
      {current
        ? <EventPanel key={current.id} event={current} others={events} onSelect={selectEvent} />
        : <Empty title="신청을 받는 행사가 없습니다" icon={<CalendarClock size={18} />} />}
    </>
  );
}

function EventPanel({ event, others, onSelect }: { event: EventSummary; others: EventSummary[]; onSelect: (id: string) => void }) {
  const { asOf, setAsOf } = useAsOf();
  const toast = useToast();
  const act = useAction();
  const [view, setView] = useState<View>("attendees");

  const stats = [
    { label: "등록", value: event.registered },
    { label: "입장", value: event.checked_in },
    { label: "입장 대기", value: event.registered - event.checked_in },
    { label: "후속 연락 약속", value: event.follow_ups },
  ];
  const sync = event.last_sync;

  return (
    <>
      <section aria-label="선택한 행사" className="mb-6 overflow-hidden rounded-xl border border-line bg-white">
        <div className="flex flex-wrap items-center justify-between gap-4 p-4 sm:p-6">
          <div className="min-w-0 flex-1">
            <div className="mb-1 flex flex-wrap items-center gap-2 text-xs text-ink-3">
              <span className="num">{event.id} · {fmtDate(event.date, true)}</span><span>{event.type}</span>
              {event.demo && <Badge>데모</Badge>}
            </div>
            <h2 className="break-words text-xl font-semibold">{event.name}</h2>
            {others.length > 1 && (
              <select aria-label="현장 행사 선택" className="input mt-2 max-w-full" value={event.id} onChange={(e) => onSelect(e.target.value)}>
                {others.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}
              </select>
            )}
          </div>
          <div className="flex w-full flex-wrap items-center gap-2 sm:w-auto">
            <Link className="btn-primary min-h-10" to={"/checkin/" + encodeURIComponent(event.id)}>
              <QrCode size={16} aria-hidden="true" />체크인 화면
            </Link>
            {asOf !== event.date && (
              <Button type="button" appearance="subtle" icon={<CalendarClock size={16} aria-hidden="true" />} onClick={() => {
                setAsOf(event.date);
                toast("기준일을 행사일(" + fmtDate(event.date) + ")로 맞췄습니다");
              }}>기준일을 행사일로</Button>
            )}
          </div>
        </div>
        <dl aria-label="입장 현황" className="grid grid-cols-2 gap-px border-t border-line bg-line md:grid-cols-4">
          {stats.map(({ label, value }) => (
            <div key={label} className="bg-canvas px-4 py-3 sm:px-6">
              <dt className="text-xs text-ink-3">{label}</dt>
              <dd className="num mt-1 text-lg font-semibold">{value}<span className="ml-1 text-xs font-normal text-ink-3">명</span></dd>
            </div>
          ))}
        </dl>
      </section>

      <Segmented<View> label="현장 운영 보기" className="mb-3" value={view} onChange={setView} options={[
        { value: "attendees", label: "참가자 · 현장 메모" }, { value: "invites", label: "초대 추천" },
      ]} />
      {view === "attendees" ? <Roster eventId={event.id} /> : <Invites eventId={event.id} />}

      <section aria-label="신청 시스템 연동" className="mt-6 flex flex-wrap items-center justify-between gap-3 border-t border-line pt-4">
        <div className="min-w-0">
          <h2 className="text-sm font-semibold">신청 시스템 연동</h2>
          <p className="num mt-0.5 break-words text-xs text-ink-3">
            {sync ? "마지막 수신 " + fmtDate(sync.received_at) + " " + sync.received_at.slice(11, 16)
              + " · " + sync.received + "명 (신규 " + sync.created + " · 갱신 " + sync.updated + ") · " + sync.source
              : "아직 받은 명단이 없습니다."}
          </p>
        </div>
        <Button type="button" appearance="secondary" disabled={act.isPending}
          icon={<RefreshCw size={15} aria-hidden="true" />}
          onClick={() => act.mutate({ path: "/api/integrations/demo/" + event.id }, {
            onSuccess: (result) => {
              const { received, created, updated } = result as { received: number; created: number; updated: number };
              toast("신청 명단 " + received + "명 수신 · 신규 " + created + " · 갱신 " + updated);
            },
            onError: () => toast("신청 명단을 받지 못했습니다. 다시 시도해 주세요.", "bad"),
          })}>{act.isPending ? "명단 받는 중" : "명단 다시 받기 (데모)"}</Button>
      </section>
    </>
  );
}

function Roster({ eventId }: { eventId: string }) {
  const { data, error, isLoading } = useApi<{ attendees: Attendee[]; notes: FieldNote[] }>("/api/onsite/" + eventId);
  const [filter, setFilter] = useState<RosterFilter>("all");
  const [search, setSearch] = useState("");
  const query = search.trim().toLocaleLowerCase();
  const lists = useMemo(() => {
    const all = data?.attendees ?? [];
    return {
      all,
      waiting: all.filter((attendee) => !attendee.checked_in_at),
      checked: all.filter((attendee) => attendee.checked_in_at),
    };
  }, [data]);
  const rows = lists[filter].filter((row) => !query
    || [row.name, row.company, row.title, row.code].some((item) => item?.toLocaleLowerCase().includes(query)));

  if (isLoading) return <Loading />;
  if (error || !data) return <ErrorNote error={error} />;
  return (
    <div className="grid min-w-0 items-start gap-5 xl:grid-cols-[minmax(0,1fr)_minmax(15rem,20rem)]">
      <section aria-labelledby="onsite-roster-heading" className="min-w-0 overflow-hidden rounded-xl border border-line bg-white">
        <header className="space-y-3 border-b border-line p-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <h2 id="onsite-roster-heading" className="text-base font-semibold">참가자 명단</h2>
            <SearchBox value={search} onChange={(_, value) => setSearch(value.value)} aria-label="참가자 검색"
              placeholder="이름, 회사, 입장 코드" className="w-full sm:w-auto" />
          </div>
          <div className="flex flex-wrap items-center justify-between gap-x-3">
            <Segmented<RosterFilter> label="입장 상태" value={filter} onChange={setFilter} options={[
              { value: "all", label: "전체", count: lists.all.length },
              { value: "waiting", label: "입장 대기", count: lists.waiting.length },
              { value: "checked", label: "입장 완료", count: lists.checked.length },
            ]} />
            {query && <p role="status" className="num text-xs text-ink-3">검색 결과 {rows.length}명</p>}
          </div>
        </header>
        {rows.length === 0 ? <Empty title={query ? "검색 결과가 없습니다" : "이 상태의 참가자가 없습니다"} /> : (
          <>
            <div className="hidden sm:block">
              <TableScroll label="행사 참가자 표">
                <table className="w-full">
                  <thead><tr>
                    <th scope="col" className="th">참가자</th><th scope="col" className="th">직무</th>
                    <th scope="col" className="th">리드 점수</th><th scope="col" className="th">입장</th>
                    <th scope="col" className="th text-right">메모</th>
                  </tr></thead>
                  <tbody>{rows.map((attendee) => (
                    <tr key={attendee.token} className="hover:bg-canvas focus-within:bg-canvas">
                      <td className="td"><AttendeeIdentity attendee={attendee} /></td>
                      <td className="td text-ink-3">{attendee.role_label}</td>
                      <td className="td"><ScoreBar score={attendee.score} compact /></td>
                      <td className="td"><AttendeeAccess attendee={attendee} /></td>
                      <td className="td num text-right">{attendee.notes || "—"}</td>
                    </tr>
                  ))}</tbody>
                </table>
              </TableScroll>
            </div>
            <ul className="divide-y divide-line sm:hidden">
              {rows.map((attendee) => (
                <li key={attendee.token} className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-3 p-4">
                  <AttendeeIdentity attendee={attendee} /><AttendeeAccess attendee={attendee} />
                </li>
              ))}
            </ul>
          </>
        )}
      </section>
      <aside aria-labelledby="onsite-notes-heading" className="min-w-0">
        <h2 id="onsite-notes-heading" className="mb-2 flex items-baseline gap-2 text-base font-semibold">
          현장 메모 <span className="num text-xs font-normal text-ink-3">{data.notes.length}건</span>
        </h2>
        {data.notes.length === 0
          ? <p className="border-t border-line py-4 text-sm text-ink-3">체크인에서 남긴 메모가 이곳에 모입니다.</p>
          : <ul className="divide-y divide-line border-y border-line">
            {data.notes.map((note) => (
              <li key={note.id} className="py-3">
                <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                  <span className="font-semibold">{note.name}</span>
                  {note.follow_up && <Badge tone="brand">후속 연락 약속</Badge>}
                  <span className="num text-xs text-ink-3">{note.staff} · {fmtDate(note.created_at)}</span>
                </div>
                <p className="mt-1 whitespace-pre-wrap break-words text-sm text-ink-2">{note.note}</p>
                <DetectedRequest kind={note.request} evidence={note.evidence?.trim() === note.note.trim() ? null : note.evidence} />
              </li>
            ))}
          </ul>}
      </aside>
    </div>
  );
}

function AttendeeIdentity({ attendee }: { attendee: Attendee }) {
  return (
    <div className="flex min-w-0 items-center gap-2.5">
      <Avatar name={attendee.name} size={28} />
      <div className="min-w-0">
        <Link to={"/contacts/" + encodeURIComponent(attendee.email)} className="block truncate font-semibold text-info underline-offset-4 hover:underline">
          {attendee.name}
        </Link>
        <p className="truncate text-xs text-ink-3">{[attendee.company, attendee.title, attendee.prior_events.length > 0
          ? "이전 참석 " + attendee.prior_events.length + "회" : null].filter(Boolean).join(" · ")}</p>
      </div>
    </div>
  );
}

function AttendeeAccess({ attendee }: { attendee: Attendee }) {
  return attendee.checked_in_at
    ? <Badge tone="good">{attendee.checked_in_at.slice(11, 16)} 입장</Badge>
    : <a href={"/ticket/" + attendee.token} target="_blank" rel="noreferrer"
      aria-label={"입장권 QR 열기 · " + attendee.code}
      className="num inline-flex min-h-10 items-center gap-1.5 whitespace-nowrap text-xs text-info underline-offset-4 hover:underline">
      <QrCode size={14} aria-hidden="true" />{attendee.code}
    </a>;
}
