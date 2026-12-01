import { useEffect, useMemo, useRef, useState, type RefObject } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";
import clsx from "clsx";
import { ArrowLeft, Check, ChevronRight, FileCheck2, PencilLine, Send, X } from "lucide-react";
import { useAction, useApi, type Level, type MessageDetail, type MessageRow } from "../lib/api";
import MailPreview from "../components/MailPreview";
import {
  Avatar, Badge, Callout, Empty, ErrorNote, LEVEL, LevelBadge, Loading, PageHeader, ScoreBar, fmtDate, useToast,
} from "../components/ui";

type Status = "pending" | "approved" | "sent";
type ReviewLevel = "all" | Level;
type MessageAction = "approve" | "skip" | "reopen";

export default function Review() {
  const [params, setParams] = useSearchParams();
  const event = params.get("event") ?? "";
  const finding = params.get("finding");
  const requestedLevel = params.get("level");
  const level: ReviewLevel = requestedLevel === "block" || requestedLevel === "review" || requestedLevel === "auto" ? requestedLevel : "all";
  const requestedStatus = params.get("status");
  const status: Status = !finding && level === "all" && (requestedStatus === "approved" || requestedStatus === "sent")
    ? requestedStatus : "pending";
  const eventQuery = event ? `event=${encodeURIComponent(event)}` : "";
  const { data: meta } = useApi<{ events: { id: string; name: string }[] }>("/api/meta", false);
  const { data: rows, error, isLoading } = useApi<MessageRow[]>(`/api/messages?status=${status}${eventQuery ? `&${eventQuery}` : ""}`, false);
  const [selected, setSelected] = useState<string | null>(null);
  const [mobileDetail, setMobileDetail] = useState(false);
  const detailPanel = useRef<HTMLDivElement>(null);
  const backButton = useRef<HTMLButtonElement>(null);
  const selectedRow = useRef<HTMLButtonElement>(null);
  const focusAfterViewChange = useRef(false);
  const toast = useToast();
  const act = useAction();
  const mutationPath = act.isPending ? act.variables?.path : undefined;

  const counts = useMemo(() => {
    const c = { all: rows?.length ?? 0, review: 0, block: 0, auto: 0 };
    rows?.forEach((r) => { c[r.level] += 1; });
    return c;
  }, [rows]);
  const list = useMemo(() => (rows ?? []).filter((row) =>
    (level === "all" || row.level === level) && (!finding || row.findings.some((item) => item.code === finding))), [rows, level, finding]);
  const findingLabel = finding && rows?.flatMap((row) => row.findings).find((item) => item.code === finding)?.label;
  const current = list.find((r) => r.id === selected) ?? list[0];
  const idx = current ? list.indexOf(current) : -1;
  const filtered = Boolean(event || level !== "all" || finding);

  useEffect(() => { setSelected(null); setMobileDetail(false); }, [status, level, event, finding]);
  useEffect(() => {
    if (!focusAfterViewChange.current) return;
    focusAfterViewChange.current = false;
    const target = mobileDetail ? backButton.current : selectedRow.current;
    if (target?.getClientRects().length) target.focus();
  }, [mobileDetail]);

  const updateFilters = (filters: Record<string, string | null>) => {
    setParams((previous) => {
      const next = new URLSearchParams(previous);
      for (const [key, value] of Object.entries(filters)) {
        if (value) next.set(key, value);
        else next.delete(key);
      }
      return next;
    });
  };

  const setStatus = (next: Status) => {
    if (next === status) return;
    updateFilters({ status: next === "pending" ? null : next, level: null, finding: null });
  };

  const setLevel = (next: ReviewLevel) => {
    if (next === level) return;
    const findingMatches = next === "all" || rows?.some((row) =>
      row.level === next && row.findings.some((item) => item.code === finding));
    updateFilters({ status: null, level: next === "all" ? null : next, finding: findingMatches ? finding : null });
  };

  const openMessage = (id: string) => {
    setSelected(id);
    if (!mobileDetail) focusAfterViewChange.current = true;
    setMobileDetail(true);
  };

  const go = (d: number) => { const n = list[idx + d]; if (n) setSelected(n.id); };
  const doAction = (id: string, action: MessageAction) => {
    if (act.isPending) return;
    const next = list[idx + 1] ?? list[idx - 1];
    act.mutate({ path: `/api/messages/${id}/${action}` }, {
      onSuccess: () => { toast({ approve: "승인했습니다", skip: "발송에서 제외했습니다", reopen: "검토 대기로 되돌렸습니다" }[action]); setSelected(next?.id ?? null); },
      onError: (e) => toast(e.message, "bad"),
    });
  };

  return (
    <>
      <PageHeader title="검토함"
        description="데모에서는 승인한 메일의 발송 기록만 남깁니다."
        actions={<>
          {status === "pending" && counts.auto > 0 && (
            <button className="btn-secondary h-11 lg:h-8" disabled={act.isPending} onClick={() => act.mutate({ path: `/api/review/approve-auto${eventQuery ? `?${eventQuery}` : ""}` }, {
              onSuccess: (result) => toast(`${(result as { approved: number }).approved}통을 자동 승인했습니다`),
              onError: (error) => toast(error.message, "bad"),
            })}><FileCheck2 size={15} aria-hidden="true" />{mutationPath?.startsWith("/api/review/approve-auto") ? "자동 승인 중…" : `${counts.auto}통 자동 승인`}</button>
          )}
          {status === "approved" && counts.all > 0 && (
            <button className="btn-primary h-11 lg:h-8" disabled={act.isPending} onClick={() => act.mutate({ path: `/api/review/send${eventQuery ? `?${eventQuery}` : ""}` }, {
              onSuccess: (result) => toast(`${(result as { sent: number }).sent}통의 발송 기록을 남겼습니다`),
              onError: (error) => toast(error.message, "bad"),
            })}><Send size={15} aria-hidden="true" />{mutationPath?.startsWith("/api/review/send") ? "기록 남기는 중…" : <>발송 기록 남기기 · <span className="num">{counts.all}통</span></>}</button>
          )}
        </>} />

      <section aria-label="검토함 필터" className="mb-4 min-w-0 border-b border-line pb-3">
        <div className="flex min-w-0 flex-wrap items-center gap-2.5">
          <FilterButtons<Status> label="메일 처리 상태" value={status} onChange={setStatus} options={[
            { value: "pending", label: "승인 대기" }, { value: "approved", label: "승인됨" }, { value: "sent", label: "발송 기록" }]} />
          <select aria-label="행사 필터" className="input h-11 max-w-full text-xs lg:h-8" value={event} onChange={(e) => updateFilters({ event: e.target.value || null })}>
            <option value="">모든 행사</option>
            {meta?.events.map((e) => <option key={e.id} value={e.id}>{e.id} · {e.name}</option>)}
          </select>
          <div className="ml-auto hidden items-center gap-1.5 text-2xs text-ink-2 xl:flex">
            <span className="kbd">J</span><span className="kbd">K</span> 이동
            {status === "pending" && <><span className="kbd ml-1.5">A</span> 승인 <span className="kbd ml-1.5">E</span> 수정 <span className="kbd ml-1.5">S</span> 제외</>}
          </div>
        </div>
        {status === "pending" && (
          <div className="mt-3 border-t border-line pt-2">
            <FilterButtons<ReviewLevel> label="검토 단계" value={level} onChange={setLevel} options={[
              { value: "all", label: "전체", count: counts.all }, { value: "block", label: "수정 필요", count: counts.block },
              { value: "review", label: "검토 필요", count: counts.review }, { value: "auto", label: "자동 승인", count: counts.auto }]} />
          </div>
        )}
        {filtered && (
          <div className="mt-2 flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1 text-xs text-ink-2">
            {finding && (
              <button type="button" aria-label="검토 사유 필터 해제" onClick={() => updateFilters({ status: null, finding: null })}
                className="inline-flex min-h-11 min-w-0 max-w-full items-center gap-1.5 rounded-lg border border-line bg-canvas px-2.5 text-left hover:border-brand/40 lg:min-h-8">
                <span className="min-w-0 break-words">{findingLabel || "선택한 사유"}</span><X size={13} aria-hidden="true" className="shrink-0" />
              </button>
            )}
            <button type="button" className="btn-ghost h-11 text-xs underline-offset-4 hover:underline lg:h-8"
              onClick={() => updateFilters({ status: status === "pending" ? null : status, event: null, level: null, finding: null })}>필터 초기화</button>
          </div>
        )}
      </section>

      {isLoading ? <Loading /> : error ? <div className="[overflow-wrap:anywhere]"><ErrorNote error={error} /></div> : list.length === 0 ? (
        <div className="card"><Empty title={filtered ? "조건에 맞는 메일이 없습니다" : status === "pending" ? "검토할 초안이 없습니다" : "해당하는 메일이 없습니다"}>
          {filtered ? "다른 필터를 선택해 보세요." : status === "pending" ? "행사 여정에서 종료를 처리하면 초안이 이곳에 들어옵니다." : "다른 상태를 고르세요."}
        </Empty></div>
      ) : (
        <div className="grid min-w-0 items-start gap-4 lg:grid-cols-[minmax(220px,0.7fr)_minmax(0,1fr)] xl:grid-cols-[minmax(240px,340px)_minmax(0,1fr)]">
          <section aria-label="검토 목록" className={clsx("card min-w-0 overflow-hidden", mobileDetail && "hidden lg:block")}>
            <header className="flex min-h-11 flex-wrap items-center justify-between gap-x-2 border-b border-line bg-canvas/60 px-4 py-2">
              <h2 className="text-xs font-semibold">검토 목록 <span className="num ml-1 font-normal text-ink-2">{list.length}통</span></h2>
              <span className="text-2xs text-ink-2">위험도 · 발송 예정일 순</span>
            </header>
            <div className="scroll-thin lg:max-h-[max(300px,calc(100vh-260px))] lg:overflow-y-auto">
              {list.map((r) => (
                <button key={r.id} ref={current?.id === r.id ? selectedRow : undefined} onClick={() => openMessage(r.id)}
                  aria-pressed={current?.id === r.id}
                  className={clsx("group flex min-h-11 w-full items-start gap-3 border-b border-l-[3px] border-b-line/70 py-3 pl-3 pr-4 text-left transition-colors last:border-b-0 focus-visible:outline-offset-[-3px]",
                    current?.id === r.id ? "border-l-brand bg-brand-50/80" : "border-l-transparent hover:bg-canvas")}>
                  <Avatar name={r.name} size={30} />
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center justify-between gap-2">
                      <span className="truncate text-sm font-semibold">{r.name}<span className="ml-1.5 text-xs font-normal text-ink-2">{r.company}</span></span>
                      <ChevronRight size={15} aria-hidden="true" className="shrink-0 text-ink-3 group-aria-pressed:text-brand" />
                    </div>
                    <div className="mt-0.5 truncate text-xs text-ink-2">{r.subject}</div>
                    <div className="mt-1.5 flex flex-wrap items-center gap-1">
                      <span className="num mr-0.5 text-2xs text-ink-2">{r.event_id} · {r.kind_label}</span>
                      {status === "pending" && <LevelBadge level={r.level} />}
                    </div>
                    {r.findings.length > 0 && (
                      <div className="mt-1 text-xs text-ink-3">{r.findings.slice(0, 2).map((f) => f.label).join(" · ")}</div>
                    )}
                  </div>
                </button>
              ))}
            </div>
          </section>
          <div ref={detailPanel} className={clsx("min-w-0", !mobileDetail && "hidden lg:block")}>
            <button ref={backButton} type="button" className="btn-secondary mb-3 h-11 lg:hidden" onClick={() => {
              focusAfterViewChange.current = true;
              setMobileDetail(false);
            }}><ArrowLeft size={15} />검토 목록으로</button>
            {current && <Detail key={current.id} id={current.id} status={status} pending={act.isPending}
              mutationPath={mutationPath} onAction={doAction} onMove={go} panel={detailPanel} />}
          </div>
        </div>
      )}
    </>
  );
}

function FilterButtons<T extends string>({ label, value, onChange, options }: {
  label: string; value: T; onChange: (value: T) => void; options: { value: T; label: string; count?: number }[];
}) {
  return (
    <div role="group" aria-label={label} className="inline-flex max-w-full flex-wrap gap-0.5">
      {options.map((option) => (
        <button key={option.value} type="button" aria-pressed={option.value === value} onClick={() => onChange(option.value)}
          className={clsx("flex h-11 items-center gap-1.5 whitespace-nowrap border-b-2 px-2.5 text-xs font-medium transition-colors lg:h-9 lg:px-3",
            option.value === value ? "border-brand text-brand" : "border-transparent text-ink-2 hover:bg-white hover:text-ink")}>
          {option.label}{option.count !== undefined && <span className="num text-ink-2">{option.count}</span>}
        </button>
      ))}
    </div>
  );
}

function Detail({ id, status, pending, mutationPath, onAction, onMove, panel }: {
  id: string; status: Status; pending: boolean; mutationPath?: string; onAction: (id: string, action: MessageAction) => void;
  onMove: (direction: number) => void; panel: RefObject<HTMLDivElement>;
}) {
  const { data: m, error, isLoading, refetch } = useApi<MessageDetail>(`/api/messages/${id}`, false);
  const [editing, setEditing] = useState(false);
  const [subject, setSubject] = useState("");
  const [body, setBody] = useState("");
  const save = useAction<{ subject: string; body: string }>("PUT");
  const toast = useToast();
  const nav = useNavigate();

  useEffect(() => { if (m) { setSubject(m.subject); setBody(m.body); } }, [m]);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (!panel.current?.getClientRects().length || editing || pending || e.repeat || e.isComposing || e.metaKey || e.ctrlKey || e.altKey) return;
      if (e.target instanceof HTMLElement && e.target.closest("input,textarea,select,[contenteditable]")) return;
      if (e.key === "j") onMove(1);
      if (e.key === "k") onMove(-1);
      if (status === "pending" && m) {
        if (e.key === "a" && m.level !== "block") onAction(id, "approve");
        if (e.key === "s") onAction(id, "skip");
        if (e.key === "e") setEditing(true);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [panel, editing, pending, m, id, status, onAction, onMove]);

  if (error) return (
    <div className="card min-w-0 space-y-2 p-3 [overflow-wrap:anywhere]" role="alert">
      <ErrorNote error={error} />
      <button type="button" className="btn-secondary h-11 lg:h-8" onClick={() => void refetch()}>다시 불러오기</button>
    </div>
  );
  if (isLoading || !m) return <div className="card"><Loading /></div>;
  const p = m.person;

  return (
    <div className="min-w-0 space-y-3 [overflow-wrap:anywhere]" aria-busy={pending || save.isPending}>
      <div className="flex flex-wrap items-center gap-3 border-b border-line px-1 pb-4">
        <Avatar name={p.name} size={40} />
        <div className="min-w-[min(140px,100%)] flex-1">
          <button onClick={() => nav(`/contacts/${encodeURIComponent(p.email)}`)} className="min-h-11 text-left text-[15px] font-semibold underline-offset-2 hover:underline lg:min-h-0">{p.name}</button>
          <div className="mt-0.5 text-xs text-ink-2">{p.company} · {p.title} · 참석 {p.attended}회</div>
        </div>
        <div className="flex max-w-full flex-wrap items-center gap-x-5 gap-y-2">
          <div><div className="mb-1 text-2xs text-ink-2">리드 점수 · {p.stage}</div><ScoreBar score={p.score} /></div>
          <Badge tone={p.consent ? "good" : "warn"}>{p.consent ? "수신 동의" : "수신 미동의"}</Badge>
        </div>
      </div>

      {status === "pending" && m.findings.length > 0 && (
        <div className="space-y-2">
          {m.findings.map((f) => <Callout key={f.code} tone={LEVEL[f.level].tone === "bad" ? "bad" : "warn"} title={f.label}>{f.detail}</Callout>)}
        </div>
      )}

      <div className="grid min-w-0 items-start gap-3 xl:grid-cols-[minmax(0,1fr)_minmax(172px,210px)] 2xl:grid-cols-[minmax(0,1fr)_minmax(180px,230px)]">
        <div className="min-w-0 space-y-3">
          {editing ? (
            <div className="card p-4 space-y-3">
              <input aria-label="메일 제목" className="input h-11 w-full font-semibold lg:h-8" value={subject} onChange={(e) => setSubject(e.target.value)} />
              <textarea aria-label="메일 본문" className="input h-[360px] w-full resize-y py-3 font-sans leading-6 sm:h-[460px]" value={body} onChange={(e) => setBody(e.target.value)} />
              <div className="flex flex-wrap justify-end gap-2">
                <button className="btn-ghost h-11 lg:h-8" disabled={save.isPending} onClick={() => { setEditing(false); setSubject(m.subject); setBody(m.body); }}>취소</button>
                <button className="btn-primary h-11 lg:h-8" disabled={save.isPending} onClick={() => save.mutate({ path: `/api/messages/${id}`, body: { subject, body } }, {
                  onSuccess: (result) => {
                    const { issues } = result as { issues: string[] };
                    setEditing(false);
                    toast(issues.length ? `기준 위반 ${issues.length}건이 남아 있습니다` : "저장했습니다 · 기준 검사 통과", issues.length ? "bad" : "good");
                  },
                  onError: (error) => toast(error.message, "bad"),
                })}>{save.isPending ? "저장하는 중…" : "저장하고 다시 검사"}</button>
              </div>
            </div>
          ) : (
            <MailPreview subject={m.subject} body={m.body} to={`${p.name} <${p.email}>`} date={fmtDate(m.scheduled_on, true)} name={p.name} title={p.title} />
          )}
          {status === "pending" && !editing && (
            <div role="group" aria-label="초안 작업">
              <div className="flex flex-wrap gap-2">
                <button className={clsx("h-11 min-w-[5.5rem] flex-1 lg:h-9", m.level === "block" ? "btn-secondary" : "btn-primary")}
                  disabled={pending || m.level === "block"} onClick={() => onAction(id, "approve")}>
                  <Check size={15} aria-hidden="true" />{mutationPath === `/api/messages/${id}/approve` ? "승인 중…" : "승인"}
                </button>
                <button className={clsx("h-11 min-w-[5.5rem] flex-1 lg:h-9", m.level === "block" ? "btn-primary" : "btn-secondary")}
                  disabled={pending} onClick={() => setEditing(true)}><PencilLine size={14} aria-hidden="true" />수정</button>
                <button className="btn-secondary h-11 min-w-[5.5rem] flex-1 lg:h-9" disabled={pending} onClick={() => onAction(id, "skip")}>
                  <X size={14} aria-hidden="true" />{mutationPath === `/api/messages/${id}/skip` ? "제외 중…" : "제외"}
                </button>
              </div>
              {m.level === "block" && <p className="mt-2 text-xs text-bad">기준 위반을 수정해야 승인할 수 있습니다.</p>}
            </div>
          )}
          {status === "approved" && <button className="btn-secondary h-11 lg:h-9" disabled={pending} onClick={() => onAction(id, "reopen")}>
            {mutationPath === `/api/messages/${id}/reopen` ? "되돌리는 중…" : "검토 대기로 되돌리기"}
          </button>}
          {status === "sent" && <div className="px-1 text-xs text-ink-2">발송 기록 {m.sent_at?.replace("T", " ") ?? fmtDate(m.scheduled_on, true)}</div>}
        </div>

        <div className="card min-w-0 divide-y divide-line">
          <section className="p-4">
            <h2 className="mb-3 text-sm font-semibold">맞춤 근거</h2>
            {m.rationale.length === 0 ? <div className="text-xs text-ink-2">개인화 신호가 없어 감사와 자료 안내만 담았습니다.</div> : (
              <ul className="space-y-3">
                {m.rationale.map((r, i) => (
                  <li key={i} className="text-xs">
                    <div className="font-medium text-ink">{r.title}</div>
                    <div className="mt-0.5 leading-4 text-ink-2">{r.detail}</div>
                  </li>
                ))}
              </ul>
            )}
          </section>
          {p.interests.length > 0 && (
            <section className="p-4">
              <h2 className="mb-2 text-sm font-semibold">관심 주제</h2>
              <div className="flex flex-wrap gap-1">{p.interests.map((t) => <Badge key={t}>{t}</Badge>)}</div>
            </section>
          )}
        </div>
      </div>
    </div>
  );
}
