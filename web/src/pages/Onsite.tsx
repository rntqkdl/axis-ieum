import { useEffect, useMemo, useRef, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { Button, ProgressBar, SearchBox, Textarea } from "@fluentui/react-components";
import { ArrowRight, CalendarClock, ChevronDown, QrCode, RefreshCw, ScanLine } from "lucide-react";
import { useAction, useApi, useAsOf } from "../lib/api";
import { eventTimeRange, type EventTimes } from "../lib/schedule";
import { Avatar, Empty, ErrorNote, Loading, PageHeader, Segmented, TableScroll, fmtDate, useToast } from "../components/ui";
import { DetectedRequest, type DetectedRequestKind } from "../components/DetectedRequest";
import EventFlowContext from "../components/EventFlowContext";

interface EventSummary extends EventTimes {
  id: string; name: string; date: string; type: string; demo: boolean;
  registered: number; checked_in: number; notes: number; follow_ups: number;
  closed: boolean;
  last_sync: { source: string; received: number; created: number; updated: number; received_at: string } | null;
}
interface Attendee {
  token: string; code: string; name: string; company: string; title: string | null; role_label: string;
  email: string; checked_in_at: string | null; notes: number;
}
interface FieldNote {
  id: number; name: string; staff: string; note: string; follow_up: boolean; created_at: string;
  request?: DetectedRequestKind | null; evidence?: string | null;
  confirmation_status?: RequestStatus; follow_up_promised?: boolean; ai_mode?: string | null;
}
type RosterFilter = "all" | "waiting" | "checked";
type WorkspaceView = "roster" | "notes";
type RequestStatus = "pending" | "confirmed" | "dismissed" | "none";
interface PendingNote {
  note_id: number; name: string; staff: string; note: string; created_at: string;
  detected: DetectedRequestKind | null; evidence: string | null; follow_up_promised: boolean;
}
interface ClassifiedNote {
  note_id: number; confirmation_status: RequestStatus; detected?: DetectedRequestKind | null;
  evidence?: string | null; follow_up_promised?: boolean; mode?: string;
}
const ROSTER_PAGE_SIZE = 20;

export default function Onsite() {
  const { data: events, error, isLoading } = useApi<EventSummary[]>("/api/onsite", false, 10_000);
  const [params, setParams] = useSearchParams();
  if (isLoading) return <Loading />;
  if (error || !events) return <ErrorNote error={error} />;
  const eventId = params.get("event");
  const current = eventId ? events.find((event) => event.id === eventId) : events[0];

  function selectEvent(id: string) {
    setParams((previous) => {
      const next = new URLSearchParams(previous);
      next.set("event", id);
      return next;
    });
  }

  return (
    <>
      <PageHeader title="현장 운영" actions={(events.length > 1 || (!current && events.length > 0)) && (
        <label className="flex max-w-full items-center gap-2">
          <span className="shrink-0 text-sm font-medium text-ink-2">행사 선택</span>
          <select aria-label="현장 행사 선택" className="input min-h-11 w-full min-w-0 max-w-[16rem] truncate pr-6 text-base lg:min-h-9 lg:text-sm"
            value={current?.id ?? ""} onChange={(change) => selectEvent(change.currentTarget.value)}>
            {!current && <option disabled value="">행사를 선택하세요</option>}
            {events.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}
          </select>
        </label>
      )} />
      {current
        ? <EventPanel key={current.id} event={current} />
        : <Empty title={eventId ? "이 행사의 현장 운영 화면을 열 수 없습니다" : "신청을 받는 행사가 없습니다"} icon={<CalendarClock size={18} />}>
          {eventId && <Link to={`/programs/${encodeURIComponent(eventId)}#onsite`} className="inline-flex min-h-11 items-center text-info hover:underline">행사 상세 보기</Link>}
        </Empty>}
    </>
  );
}

function EventPanel({ event }: { event: EventSummary }) {
  const { asOf, setAsOf } = useAsOf();
  const toast = useToast();
  const act = useAction();

  const stats = [
    { label: "입장 완료", value: event.checked_in },
    { label: "입장 대기", value: event.registered - event.checked_in },
    { label: "전체 등록", value: event.registered },
  ];
  const sync = event.last_sync;
  const opensLater = asOf < event.date;
  const entryStatus = event.closed ? "입장 종료" : opensLater ? "입장 시작 전" : "입장 가능";
  const attendanceRate = event.registered > 0 ? Math.round(100 * event.checked_in / event.registered) : null;
  const eventId = encodeURIComponent(event.id);
  const schedule = eventTimeRange(event.start_time, event.end_time);

  return (
    <>
      <EventFlowContext eventId={event.id} eventName={event.name} eventDate={event.date}
        step={schedule ? `${event.type} · ${schedule}` : event.type} anchor="onsite" />
      <div className="mb-6 grid min-w-0 border-y border-line-strong bg-white md:grid-cols-[minmax(0,1fr)_minmax(0,1.05fr)]">
        <section aria-labelledby="onsite-entry-heading" className="flex min-w-0 flex-col border-b border-line px-4 py-4 sm:px-6 md:border-b-0 md:border-e md:py-5">
          <div className="mb-3 flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
            <div className="flex flex-wrap items-baseline gap-x-2">
              <h2 id="onsite-entry-heading" className="section-title">입구 체크인</h2>
              {event.demo && <span className="text-xs text-ink-2">데모</span>}
            </div>
            <span className={`inline-flex items-center gap-1.5 text-xs font-semibold ${event.closed || opensLater ? "text-ink-2" : "text-good"}`}>
              <span className="size-1.5 rounded-full bg-current" aria-hidden="true" />{entryStatus}
            </span>
          </div>
          <p className="mb-3 break-keep text-sm leading-5 text-ink-2 [overflow-wrap:anywhere]">
            {event.closed ? "마감한 입장 기록은 아래 참가자 명단에서 확인할 수 있습니다."
              : opensLater ? "행사일부터 입장을 기록할 수 있습니다."
                : "QR 또는 입장 코드로 참가자의 입장을 기록하세요."}
          </p>
          <div className="flex min-w-0 flex-wrap items-center gap-2">
            {!event.closed && !opensLater && (
              <Link className="btn-primary min-h-11 max-sm:w-full" to={`/checkin/${eventId}`}>
                <ScanLine size={19} strokeWidth={1.8} aria-hidden="true" />체크인 화면 열기
              </Link>
            )}
            {event.demo && !event.closed && asOf !== event.date && (
              <Button type="button" appearance="subtle" className="min-h-11" icon={<CalendarClock size={16} aria-hidden="true" />} onClick={() => {
                setAsOf(event.date);
                toast("기준일을 행사일(" + fmtDate(event.date) + ")로 맞췄습니다");
              }}>데모 기준일 맞추기</Button>
            )}
          </div>
        </section>
        <section aria-labelledby="onsite-progress-heading" className="flex min-w-0 flex-col justify-center px-4 py-4 sm:px-6 md:py-5">
          <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
            <h2 id="onsite-progress-heading" className="section-title">입장 현황</h2>
            {attendanceRate !== null && <p className="num text-xs text-ink-2">입장률 <span className="font-semibold text-brand">{attendanceRate}%</span></p>}
          </div>
          <dl className="my-3 grid grid-cols-3 divide-x divide-line">
            {stats.map(({ label, value }) => (
              <div key={label} className="min-w-0 ps-2.5 first:ps-0 sm:ps-4">
                <dt className="break-keep text-xs font-medium text-ink-2 sm:text-sm">{label}</dt>
                <dd className="num mt-0.5 break-words text-2xl font-semibold leading-8 sm:text-3xl">{value}<span className="ms-0.5 text-xs font-normal text-ink-2">명</span></dd>
              </div>
            ))}
          </dl>
          {event.registered > 0 && <ProgressBar value={event.checked_in} max={event.registered}
            aria-label="등록 대비 입장" aria-valuetext={`등록 ${event.registered}명 중 ${event.checked_in}명 입장`} />}
        </section>
        <div className="flex flex-wrap items-center justify-between gap-x-5 gap-y-1 border-t border-line px-4 py-3 sm:px-6 md:col-span-2">
          <div className="min-w-0 max-w-[56ch]">
            <h2 className="text-sm font-semibold">행사 마감과 메일 초안</h2>
            <p className="mt-1 break-keep text-xs leading-5 text-ink-2 [overflow-wrap:anywhere]">
              {event.closed ? "행사 상세에서 감사·자료 안내 메일의 작성 여부와 검토 상태를 확인하세요."
                : "입장 기록이 끝나면 행사를 마감하세요. 마감할 때 대상에 맞는 감사·자료 안내 초안이 준비됩니다."}
            </p>
          </div>
          <Link to={`/programs/${eventId}#${event.closed ? "first-touch" : opensLater ? "onsite" : "event-next-action"}`}
            className="inline-flex min-h-11 min-w-0 items-center gap-1.5 text-sm font-medium text-info underline-offset-4 hover:underline">
            {event.closed ? "감사·자료 메일 상태 보기" : "행사 마감 단계 보기"}<ArrowRight size={16} className="shrink-0" aria-hidden="true" />
          </Link>
        </div>
      </div>

      <OnsiteWorkspace eventId={event.id} notesCount={event.notes} />

      <section aria-labelledby="onsite-sync-heading" className="mt-5 flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1 border-t border-line pt-3 sm:mt-6">
        <div className="min-w-0">
          <h2 id="onsite-sync-heading" className="text-sm font-semibold">신청 시스템 연동</h2>
          <p className="num mt-1 break-words text-xs leading-5 text-ink-2">
            {sync ? "마지막 수신 " + fmtDate(sync.received_at) + " " + sync.received_at.slice(11, 16)
              + " · " + sync.received + "명 (신규 " + sync.created + " · 갱신 " + sync.updated + ") · " + sync.source
              : "아직 받은 명단이 없습니다."}
          </p>
        </div>
        {event.demo && <details className="text-sm">
          <summary className="min-h-11 cursor-pointer py-3 text-xs font-medium text-ink-2 hover:text-info">데모 명단 도구</summary>
          <Button type="button" appearance="secondary" className="min-h-11" disabled={act.isPending}
            icon={<RefreshCw size={15} aria-hidden="true" />}
            onClick={() => act.mutate({ path: "/api/integrations/demo/" + event.id }, {
              onSuccess: (result) => {
                const { received, created, updated } = result as { received: number; created: number; updated: number };
                toast("신청 명단 " + received + "명 수신 · 신규 " + created + " · 갱신 " + updated);
              },
              onError: () => toast("신청 명단을 받지 못했습니다. 다시 시도해 주세요.", "bad"),
            })}>{act.isPending ? "명단 받는 중" : "명단 다시 받기 (데모)"}</Button>
        </details>}
      </section>
    </>
  );
}

function OnsiteWorkspace({ eventId, notesCount }: { eventId: string; notesCount: number }) {
  const [params, setParams] = useSearchParams();
  const { asOf } = useAsOf();
  const { data, error, isLoading } = useApi<{ attendees: Attendee[]; notes: FieldNote[] }>(
    `/api/onsite/${encodeURIComponent(eventId)}`, false, 10_000,
  );
  const pending = useApi<{ items: PendingNote[] }>(`/api/notes/${encodeURIComponent(eventId)}/pending`, false, 10_000);
  const view: WorkspaceView = params.get("tab") === "notes" ? "notes" : "roster";

  function selectView(value: WorkspaceView) {
    setParams((previous) => {
      const next = new URLSearchParams(previous);
      if (value === "notes") next.set("tab", value);
      else next.delete("tab");
      return next;
    });
  }

  if (isLoading) return <Loading />;
  if (error || !data) return <ErrorNote error={error} />;
  const pendingCount = pending.data?.items.filter((item) => item.created_at.slice(0, 10) <= asOf).length ?? 0;
  return (
    <section aria-label="현장 작업">
      <div className="mb-3 flex flex-wrap items-center justify-between gap-x-3 gap-y-1">
        <Segmented<WorkspaceView> label="현장 작업 보기" value={view} onChange={selectView} options={[
          { value: "roster", label: "참가자 명단" },
          { value: "notes", label: pendingCount ? "현장 요청 확인" : "현장 메모", count: pendingCount || notesCount },
        ]} />
        <Link to={`/leads?event=${encodeURIComponent(eventId)}&view=all`}
          className="inline-flex min-h-11 items-center gap-1.5 text-sm font-medium text-info hover:underline">이 행사 연락 업무<ArrowRight size={15} strokeWidth={1.8} aria-hidden="true" /></Link>
      </div>
      <div hidden={view !== "roster"}><Roster attendees={data.attendees} /></div>
      {view === "notes" && (
        <>
          <NoteComposer eventId={eventId} attendees={data.attendees} asOf={asOf} pendingItems={pending.data?.items} />
          {pending.isLoading ? <Loading label="확인 대기 요청을 불러오는 중" /> : pending.error ? (
            <div className="mb-4">
              <ErrorNote error={pending.error} />
              <Button type="button" appearance="outline" onClick={() => void pending.refetch()}>다시 불러오기</Button>
            </div>
          ) : <NoteQueue eventId={eventId} items={pending.data?.items ?? []} asOf={asOf}
            sourceModes={new Map(data.notes.map((note) => [note.id, note.ai_mode]))} />}
          <NoteHistory notes={data.notes.filter((note) => note.confirmation_status !== "pending")} />
        </>
      )}
    </section>
  );
}

function NoteComposer({ eventId, attendees, asOf, pendingItems }: {
  eventId: string; attendees: Attendee[]; asOf: string; pendingItems?: PendingNote[];
}) {
  const [email, setEmail] = useState("");
  const [note, setNote] = useState("");
  const [saved, setSaved] = useState<{ attendee: string; result: ClassifiedNote } | null>(null);
  const [error, setError] = useState("");
  const saving = useRef(false);
  const { mutateAsync, isPending } = useAction<{ email: string; note: string }>();
  const selected = attendees.find((attendee) => attendee.email === email);
  const pendingRequest = saved?.result.confirmation_status === "pending";
  const pendingRow = pendingItems?.some(({ note_id }) => note_id === saved?.result.note_id);

  async function save() {
    if (!selected || !note.trim() || saving.current) return;
    saving.current = true;
    setError("");
    setSaved(null);
    try {
      const result = await mutateAsync({
        path: `/api/notes/${encodeURIComponent(eventId)}`,
        body: { email: selected.email, note: note.trim() },
      }) as ClassifiedNote;
      setSaved({ attendee: selected.name, result });
      setNote("");
    } catch {
      setError("메모를 저장하지 못했습니다. 내용을 확인한 뒤 다시 시도해 주세요.");
    } finally {
      saving.current = false;
    }
  }

  return (
    <details className="group mb-4 min-w-0 border-y border-line-strong bg-white">
      <summary className="flex min-h-12 cursor-pointer list-none flex-wrap items-baseline gap-x-2 px-4 py-3 [&::-webkit-details-marker]:hidden sm:px-6">
        <ChevronDown size={16} strokeWidth={1.8} aria-hidden="true" className="self-center text-ink-2 group-open:rotate-180" />
        <span className="font-semibold">현장 메모 작성</span>
        <span className="text-xs text-ink-2">견적·자료·미팅 요청 분류</span>
      </summary>
      {!attendees.length ? <p className="border-t border-line px-4 py-3 text-sm text-ink-2 sm:px-6">참가자 명단을 받은 뒤 메모를 남길 수 있습니다.</p>
        : <form className="grid min-w-0 gap-3 border-t border-line px-4 py-4 sm:px-6" aria-busy={isPending}
          onSubmit={(event) => { event.preventDefault(); void save(); }}>
          <div className="flex flex-wrap items-end justify-between gap-x-4 gap-y-2">
            <div className="grid w-full min-w-0 gap-1 text-sm font-medium sm:max-w-[22rem]">
              <label htmlFor="onsite-note-participant">참가자</label>
              <select id="onsite-note-participant" required disabled={isPending} value={selected?.email ?? ""} onChange={(event) => setEmail(event.currentTarget.value)}
                className="input min-w-0 max-w-full truncate pr-6 text-base sm:text-sm">
                <option value="" disabled>메모를 남길 참가자 선택</option>
                {attendees.map((attendee) => <option key={attendee.token} value={attendee.email}>
                  {[attendee.name, attendee.company].filter(Boolean).join(" · ")}
                </option>)}
              </select>
            </div>
            <p className="text-xs text-ink-2">기록 날짜 <time className="num font-medium" dateTime={asOf}>{fmtDate(asOf, true)}</time></p>
          </div>
          <div className="grid min-w-0 gap-1 text-sm font-medium">
            <label htmlFor="onsite-note-content">메모 내용</label>
            <Textarea id="onsite-note-content" required disabled={isPending} value={note} onChange={(_, data) => setNote(data.value)} resize="vertical"
              aria-describedby="onsite-classification-help"
              placeholder="참가자가 요청한 내용과 연락 약속을 적어 주세요."
              textarea={{ className: "min-h-20 !text-base" }} />
          </div>
          <p id="onsite-classification-help" className="text-xs leading-5 text-ink-2">메모는 현장 기록에 저장됩니다. 요청이 감지되면 아래에서 확인하고 연락 업무로 전달할 수 있습니다.</p>
          {error && <p className="text-sm text-bad" role="alert">{error}</p>}
          <Button type="submit" appearance="primary" className="!min-h-11 justify-self-start" disabled={isPending || !selected || !note.trim()}>
            {isPending ? "저장하고 분류하는 중" : "저장하고 요청 분류"}
          </Button>
          {saved && <div className="min-w-0 border-t border-line pt-3">
            <p role="status" className="break-words text-sm font-medium text-good">{saved.attendee} 메모 저장 완료
              {pendingRequest ? pendingRow === false ? " · 검토 처리됨" : " · 요청 확인 대기" : " · 감지된 요청 없음"}</p>
            <DetectedRequest kind={saved.result.detected} evidence={saved.result.evidence} promised={saved.result.follow_up_promised}
              source={classificationSource(saved.result.mode)} />
            {pendingRow &&
              <Button type="button" appearance="subtle" className="mt-1 !min-h-11 !px-0 !text-info"
                icon={<ArrowRight size={16} aria-hidden="true" />} iconPosition="after"
                onClick={() => {
                  const row = document.getElementById(`pending-note-${saved.result.note_id}`);
                  row?.scrollIntoView({ block: "center" });
                  row?.focus({ preventScroll: true });
                }}>이 요청 검토</Button>}
          </div>}
        </form>}
    </details>
  );
}

function Roster({ attendees }: { attendees: Attendee[] }) {
  const [filter, setFilter] = useState<RosterFilter>("all");
  const [search, setSearch] = useState("");
  const [page, setPage] = useState(1);
  const query = search.trim().toLocaleLowerCase();
  const lists = useMemo(() => {
    const matches = query ? attendees.filter((row) =>
      [row.name, row.company, row.title, row.code].some((item) => item?.toLocaleLowerCase().includes(query))
    ) : attendees;
    return {
      all: matches,
      waiting: matches.filter((attendee) => !attendee.checked_in_at),
      checked: matches.filter((attendee) => attendee.checked_in_at),
    };
  }, [attendees, query]);
  const rows = lists[filter];
  const pages = Math.max(1, Math.ceil(rows.length / ROSTER_PAGE_SIZE));
  const currentPage = Math.min(page, pages);
  const start = (currentPage - 1) * ROSTER_PAGE_SIZE;
  const visible = rows.slice(start, start + ROSTER_PAGE_SIZE);

  return (
      <section aria-labelledby="onsite-roster-heading" className="min-w-0 overflow-hidden border-y border-line-strong bg-white [container-type:inline-size]">
        <header className="border-b border-line px-4 py-3 sm:px-6 sm:py-4">
          <h2 id="onsite-roster-heading" className="sr-only">참가자 명단</h2>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <SearchBox value={search} onChange={(_, value) => { setSearch(value.value); setPage(1); }} aria-label="참가자 검색" size="large"
              input={{ className: "max-sm:!text-base" }} placeholder="이름, 회사, 입장 코드" className="min-h-11 w-full sm:max-w-sm" style={{ minWidth: 0 }} />
            <Segmented<RosterFilter> label="입장 상태" value={filter} onChange={(value) => { setFilter(value); setPage(1); }}
              className="max-sm:[&_button]:!px-2 max-sm:[&_button]:text-xs" options={[
              { value: "all", label: "전체", count: lists.all.length },
              { value: "waiting", label: "입장 대기", count: lists.waiting.length },
              { value: "checked", label: "입장 완료", count: lists.checked.length },
            ]} />
          </div>
          {query && pages === 1 && <p role="status" className="num mt-1 text-xs text-ink-2">검색 결과 {rows.length}명</p>}
        </header>
        {rows.length === 0 ? <Empty title={query ? "검색 결과가 없습니다" : "이 상태의 참가자가 없습니다"} /> : (
          <>
            <div className="hidden [@container_(min-width:46rem)]:block">
              <TableScroll label="행사 참가자 표">
                <table className="w-full">
                  <thead><tr>
                    <th scope="col" className="th">참가자</th><th scope="col" className="th">직무</th>
                    <th scope="col" className="th">입장</th>
                    <th scope="col" className="th text-right">메모</th>
                  </tr></thead>
                  <tbody>{visible.map((attendee) => (
                    <tr key={attendee.token} className="hover:bg-canvas focus-within:bg-canvas">
                      <td className="td"><AttendeeIdentity attendee={attendee} /></td>
                      <td className="td text-ink-3">{attendee.role_label}</td>
                      <td className="td"><AttendeeAccess attendee={attendee} /></td>
                      <td className="td num text-right">{attendee.notes || "—"}</td>
                    </tr>
                  ))}</tbody>
                </table>
              </TableScroll>
            </div>
            <ul className="divide-y divide-line [@container_(min-width:46rem)]:hidden">
              {visible.map((attendee) => (
                <li key={attendee.token} className="grid grid-cols-[minmax(0,1fr)_auto] items-start gap-x-3 gap-y-2 px-4 py-4 sm:px-6">
                  <AttendeeIdentity attendee={attendee} />
                  <AttendeeAccess attendee={attendee} />
                  <div className="col-span-2 flex flex-wrap gap-x-3 gap-y-1 pl-10 text-xs text-ink-2">
                    <span>{attendee.role_label}</span>
                    {attendee.notes > 0 && <span className="num">메모 {attendee.notes}건</span>}
                  </div>
                </li>
              ))}
            </ul>
            {pages > 1 && (
              <nav aria-label="참가자 명단 페이지" className="flex flex-wrap items-center justify-between gap-2 border-t border-line px-4 py-3 sm:px-6">
                <p role="status" className="num text-sm text-ink-2">{rows.length}명 중 {start + 1}–{start + visible.length}명</p>
                <div className="flex gap-2">
                  <Button type="button" appearance="outline" className="min-h-11" disabled={currentPage === 1} onClick={() => setPage(currentPage - 1)}>이전</Button>
                  <Button type="button" appearance="outline" className="min-h-11" disabled={currentPage === pages} onClick={() => setPage(currentPage + 1)}>다음</Button>
                </div>
              </nav>
            )}
          </>
        )}
      </section>
  );
}

function NoteQueue({ eventId, items, asOf, sourceModes }: {
  eventId: string; items: PendingNote[]; asOf: string; sourceModes: Map<number, string | null | undefined>;
}) {
  const act = useAction<{ decision: "confirm" | "dismiss" }>();
  const toast = useToast();
  const heading = useRef<HTMLHeadingElement>(null);
  const reviewing = useRef<number | null>(null);
  const readyCount = items.filter((item) => item.created_at.slice(0, 10) <= asOf).length;
  useEffect(() => {
    if (reviewing.current === null || items.some(({ note_id }) => note_id === reviewing.current)) return;
    reviewing.current = null;
    if (document.activeElement === document.body) heading.current?.focus();
  }, [items]);

  return (
    <section aria-labelledby="pending-note-heading" className="mb-4 border-y border-line-strong bg-white">
      <div className="px-4 py-4 sm:px-6">
        <h2 id="pending-note-heading" ref={heading} tabIndex={-1} className="text-lg font-semibold">지금 확인할 현장 요청 <span className="num text-sm font-normal text-ink-2">{readyCount}건</span></h2>
        {!items.length && <p className="mt-1 text-sm text-ink-2">확인할 새 요청이 없습니다.</p>}
        {items.length > readyCount && <p className="mt-1 text-xs text-ink-2">기준일 이후에 작성된 요청 {items.length - readyCount}건은 작성일이 되면 확인할 수 있습니다.</p>}
      </div>
      {!!items.length && (
        <ul className="divide-y divide-line border-t border-line">
          {items.map((item) => {
            const ready = item.created_at.slice(0, 10) <= asOf;
            return (
              <li key={item.note_id} id={`pending-note-${item.note_id}`} tabIndex={-1}
                className="grid items-start gap-x-5 gap-y-3 px-4 py-4 focus:outline focus:outline-2 focus:-outline-offset-2 focus:outline-brand sm:grid-cols-[minmax(0,1fr)_auto] sm:px-6">
                <div className="min-w-0">
                  <p className="flex flex-wrap items-baseline gap-x-2 gap-y-1 break-words text-sm font-semibold">{item.name}
                    <span className="text-xs font-normal text-ink-2">{item.staff}</span><NoteTime at={item.created_at} /></p>
                  <p className="mt-2 whitespace-pre-wrap break-words text-sm leading-5">{item.note}</p>
                  <DetectedRequest kind={item.detected} promised={item.follow_up_promised}
                    evidence={item.evidence} source={classificationSource(sourceModes.get(item.note_id))} />
                </div>
                <div className="grid gap-2">
                  <div className="flex flex-wrap gap-2">
                    <Button type="button" appearance="primary" className="min-h-11" disabled={!ready || act.isPending}
                      aria-label={`${item.name} 요청 확인하고 영업에 전달`}
                      onClick={() => review(item.note_id, "confirm")}>확인하고 전달</Button>
                    <Button type="button" appearance="outline" className="min-h-11" disabled={!ready || act.isPending}
                      aria-label={`${item.name} 요청 제외`}
                      onClick={() => review(item.note_id, "dismiss")}>제외</Button>
                  </div>
                  {!ready && <p className="text-xs text-ink-2">{fmtDate(item.created_at)} 기준일부터 검토 가능</p>}
                </div>
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );

  function review(noteId: number, decision: "confirm" | "dismiss") {
    reviewing.current = noteId;
    act.mutate({ path: `/api/notes/${encodeURIComponent(eventId)}/${noteId}/review`, body: { decision } }, {
      onSuccess: (result) => {
        const { lead_result: lead } = result as { lead_result?: string | null };
        toast(decision === "dismiss" ? "요청을 제외하고 메모를 보존했습니다." :
          lead ? "확인한 요청을 리드에 반영했습니다." : "요청 확인을 기록했습니다.");
      },
      onError: (failure) => {
        reviewing.current = null;
        toast(failure.message, "bad");
      },
    });
  }
}

function NoteHistory({ notes }: { notes: FieldNote[] }) {
  return (
    <details className="border-t border-line">
      <summary className="min-h-11 cursor-pointer py-3 text-sm font-medium hover:text-info">저장된 현장 메모 <span className="num text-xs font-normal text-ink-2">{notes.length}건</span></summary>
      {!notes.length
          ? <p className="border-t border-line py-3 text-sm text-ink-2">체크인에서 남긴 메모가 이곳에 모입니다.</p>
          : <ul className="divide-y divide-line border-t border-line">
            {notes.map((note) => (
              <li key={note.id} className="py-3">
                <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                  <span className="font-semibold">{note.name}</span>
                  {note.follow_up && <span className="text-xs font-medium text-info">후속 연락 약속</span>}
                  {note.confirmation_status === "confirmed" && !note.follow_up && <span className="text-xs font-medium text-good">요청 확인됨</span>}
                  {note.confirmation_status === "dismissed" && <span className="text-xs font-medium text-ink-2">요청 제외</span>}
                  <span className="text-xs text-ink-2">{note.staff}</span><NoteTime at={note.created_at} />
                </div>
                <p className="mt-1 whitespace-pre-wrap break-words text-sm text-ink-2">{note.note}</p>
                <DetectedRequest kind={note.request} evidence={note.evidence} promised={note.follow_up_promised}
                  source={classificationSource(note.ai_mode)} />
              </li>
            ))}
          </ul>}
    </details>
  );
}

function classificationSource(mode?: string | null) {
  return mode === "rule" ? "규칙 분류" : "자동 분류";
}

function NoteTime({ at }: { at: string }) {
  return <time dateTime={at} className="num text-xs font-normal text-ink-2">{fmtDate(at)} {at.slice(11, 16)}</time>;
}

function AttendeeIdentity({ attendee }: { attendee: Attendee }) {
  return (
    <Link to={"/contacts/" + encodeURIComponent(attendee.email)} aria-label={`${attendee.name} 연락처`}
      className="group flex min-h-11 min-w-0 items-center gap-2.5 rounded-sm">
      <Avatar name={attendee.name} size={30} />
      <div className="min-w-0">
        <span className="block break-keep text-base font-semibold text-info underline-offset-4 [overflow-wrap:anywhere] group-hover:underline">
          {attendee.name}
        </span>
        <p className="break-keep text-xs text-ink-2 [overflow-wrap:anywhere]">{[attendee.company, attendee.title].filter(Boolean).join(" · ")}</p>
      </div>
    </Link>
  );
}

function AttendeeAccess({ attendee }: { attendee: Attendee }) {
  return attendee.checked_in_at
    ? <time dateTime={attendee.checked_in_at} className="num whitespace-nowrap text-xs font-medium text-good">{attendee.checked_in_at.slice(11, 16)} 입장</time>
    : <a href={"/ticket/" + attendee.token} target="_blank" rel="noreferrer"
      aria-label={"입장권 QR 열기 · " + attendee.code}
      className="num inline-flex min-h-11 items-center gap-1.5 whitespace-nowrap text-sm text-info underline-offset-4 hover:underline">
      <QrCode size={16} strokeWidth={1.8} aria-hidden="true" />{attendee.code}
    </a>;
}
