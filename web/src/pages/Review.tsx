import { useEffect, useMemo, useRef, useState, type KeyboardEvent } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";
import clsx from "clsx";
import { ArrowLeft, Check, ChevronRight, FileCheck2, PencilLine, Send, X } from "lucide-react";
import { useAction, useApi, type Level, type MessageDetail, type MessageRow } from "../lib/api";
import MailPreview from "../components/MailPreview";
import {
  Avatar, Badge, Callout, Empty, ErrorNote, LEVEL, LevelBadge, Loading, PageHeader, QueuePanel, ScoreBar, Segmented, fmtDate, useToast,
} from "../components/ui";

type Status = "pending" | "approved" | "sent";
type ReviewLevel = "all" | Level;
type MessageAction = "approve" | "skip" | "reopen";
type DraftText = { subject: string; body: string };
type DraftEdit = DraftText & { original: DraftText };

function hasChanges(draft: DraftEdit | undefined) {
  return Boolean(draft && (draft.subject !== draft.original.subject || draft.body !== draft.original.body));
}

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
  const [drafts, setDrafts] = useState(() => new Map<string, DraftEdit>());
  const detailPanel = useRef<HTMLDivElement>(null);
  const backButton = useRef<HTMLButtonElement>(null);
  const selectedRow = useRef<HTMLButtonElement>(null);
  const queueHeading = useRef<HTMLHeadingElement>(null);
  const focusDestination = useRef<"back" | "row" | "detail" | null>(null);
  const toast = useToast();
  const act = useAction();
  const save = useAction<DraftText>("PUT");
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
  const showMobileDetail = mobileDetail && Boolean(current);
  const detailPath = current ? `/api/messages/${current.id}` : null;
  const detail = useApi<MessageDetail>(detailPath, false);
  const draft = current && status === "pending" ? drafts.get(current.id) : undefined;
  const unsavedCount = [...drafts.values()].filter(hasChanges).length;
  const unsavedEligible = status === "pending" ? (rows ?? []).filter((row) => row.level === "auto" && hasChanges(drafts.get(row.id))).length : 0;
  const eventName = event ? meta?.events.find((item) => item.id === event)?.name ?? event : null;
  const hasBatchAction = (status === "pending" && counts.auto > 0) || (status === "approved" && counts.all > 0);

  useEffect(() => { setSelected(null); setMobileDetail(false); }, [status, level, event, finding]);
  useEffect(() => {
    const destination = focusDestination.current;
    focusDestination.current = null;
    const target = destination === "back" ? backButton.current : destination === "row" ? selectedRow.current ?? queueHeading.current
      : destination === "detail" ? detailPanel.current : null;
    if (target?.getClientRects().length) target.focus();
  }, [mobileDetail, current?.id]);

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
    if (!mobileDetail) focusDestination.current = "back";
    setMobileDetail(true);
  };

  const changeDraft = (id: string, next: DraftEdit | null) => {
    setDrafts((previous) => {
      const draftsForReview = new Map(previous);
      if (next) draftsForReview.set(id, next);
      else draftsForReview.delete(id);
      return draftsForReview;
    });
  };

  const beginEdit = () => {
    if (!current || !detail.data || status !== "pending" || act.isPending || draft) return;
    const { subject, body } = detail.data;
    changeDraft(current.id, { subject, body, original: { subject, body } });
  };

  const saveDraft = (id: string, text: DraftText) => {
    if (save.isPending || act.isPending) return;
    save.mutate({ path: `/api/messages/${id}`, body: { subject: text.subject, body: text.body } }, {
      onSuccess: (result) => {
        const { issues } = result as { issues: string[] };
        changeDraft(id, null);
        toast(issues.length ? `기준 위반 ${issues.length}건이 남아 있습니다` : "저장했습니다 · 기준 검사 통과", issues.length ? "bad" : "good");
      },
    });
  };

  const doAction = (id: string, action: MessageAction) => {
    if (act.isPending || save.isPending) return;
    const next = list[idx + 1] ?? list[idx - 1];
    const origin = document.activeElement;
    const fromDetail = detailPanel.current?.contains(origin);
    const fromRow = selectedRow.current === origin;
    act.mutate({ path: `/api/messages/${id}/${action}` }, {
      onSuccess: () => {
        toast({ approve: "승인했습니다", skip: "발송에서 제외했습니다", reopen: "검토 대기로 되돌렸습니다" }[action]);
        setSelected((previous) => previous && previous !== id ? previous : next?.id ?? null);
        if (fromDetail || fromRow) requestAnimationFrame(() => {
          if (document.activeElement !== origin && document.activeElement !== document.body) return;
          const target = fromDetail ? detailPanel.current : selectedRow.current ?? queueHeading.current;
          if (target?.getClientRects().length) target.focus({ preventScroll: true });
        });
      },
      onError: (e) => toast(e.message, "bad"),
    });
  };

  const handleReviewKeydown = (event: KeyboardEvent<HTMLDivElement>) => {
    const target = event.target;
    if (!current || event.defaultPrevented || event.repeat || event.nativeEvent.isComposing || event.nativeEvent.keyCode === 229 ||
      event.altKey || event.ctrlKey || event.metaKey ||
      (target instanceof Element && target.closest("input,textarea,select,[contenteditable],[role='textbox'],[role='combobox']"))) return;
    const focusedRow = target instanceof Element ? target.closest<HTMLButtonElement>("[data-review-message]") : null;
    const focusedId = focusedRow?.dataset.reviewMessage;
    const inDetail = target instanceof Node && detailPanel.current?.contains(target);
    const key = event.key.toLowerCase();
    if (key === "j" || key === "k") {
      const from = focusedId ? list.findIndex((row) => row.id === focusedId) : idx;
      const next = list[from + (key === "j" ? 1 : -1)];
      if (next) {
        event.preventDefault();
        if (next.id === current.id && !inDetail) selectedRow.current?.focus();
        else focusDestination.current = inDetail ? "detail" : "row";
        setSelected(next.id);
      }
      return;
    }
    if ((!inDetail && focusedId !== current.id) || status !== "pending" || !detail.data || draft || act.isPending || save.isPending) return;
    if (key === "e") {
      event.preventDefault();
      beginEdit();
    } else if (key === "s" || (key === "a" && detail.data.level !== "block")) {
      event.preventDefault();
      doAction(current.id, key === "a" ? "approve" : "skip");
    }
  };

  return (
    <>
      <div className={clsx(showMobileDetail && "hidden lg:block")}>
        <PageHeader title="검토함" description="데모에서는 승인한 메일의 발송 기록만 남깁니다." />
        {hasBatchAction && (
          <section aria-label="일괄 작업" className="mb-4 flex flex-wrap items-start justify-between gap-3 border-y border-line py-3" aria-busy={act.isPending}>
            <div id="review-batch-scope" className="min-w-0 space-y-1 text-sm text-ink-2">
              <p className="break-words"><span className="font-semibold text-ink">{eventName ?? "모든 행사"}</span>
                {status === "pending" ? " · 정책상 자동 승인 대상 전체" : " · 승인된 메일 전체"}</p>
              {(level !== "all" || finding) && <p className="text-xs">검토 단계와 사유 필터는 목록에 적용됩니다.</p>}
              {unsavedEligible > 0 && <p className="text-xs text-warn">자동 승인 대상 중 저장하지 않은 수정이 {unsavedEligible}통 있습니다. 저장하거나 수정 취소한 뒤 진행하세요.</p>}
            </div>
            {status === "pending" ? (
              <button type="button" aria-describedby="review-batch-scope" className="btn-secondary h-11 lg:h-8"
                disabled={act.isPending || save.isPending || unsavedEligible > 0} onClick={() => act.mutate({ path: `/api/review/approve-auto${eventQuery ? `?${eventQuery}` : ""}` }, {
                  onSuccess: (result) => toast(`${(result as { approved: number }).approved}통을 자동 승인했습니다`),
                  onError: (error) => toast(error.message, "bad"),
                })}><FileCheck2 size={15} aria-hidden="true" />{mutationPath?.startsWith("/api/review/approve-auto") ? "자동 승인 중…" : `${counts.auto}통 자동 승인`}</button>
            ) : (
              <button type="button" aria-describedby="review-batch-scope" className="btn-primary h-11 lg:h-8"
                disabled={act.isPending || save.isPending} onClick={() => act.mutate({ path: `/api/review/send${eventQuery ? `?${eventQuery}` : ""}` }, {
                  onSuccess: (result) => toast(`${(result as { sent: number }).sent}통의 발송 기록을 남겼습니다`),
                  onError: (error) => toast(error.message, "bad"),
                })}><Send size={15} aria-hidden="true" />{mutationPath?.startsWith("/api/review/send") ? "기록 남기는 중…" : <>발송 기록 남기기 · <span className="num">{counts.all}통</span></>}</button>
            )}
          </section>
        )}

        <section aria-label="검토함 필터" className="mb-4 min-w-0 border-b border-line pb-3">
          <div className="flex min-w-0 flex-wrap items-center gap-2.5">
            <Segmented<Status> label="메일 처리 상태" value={status} onChange={setStatus} options={[
              { value: "pending", label: "승인 대기" }, { value: "approved", label: "승인됨" }, { value: "sent", label: "발송 기록" }]} />
            <select aria-label="행사 필터" className="input h-11 max-w-full text-xs lg:h-10" value={event} onChange={(e) => updateFilters({ event: e.target.value || null })}>
              <option value="">모든 행사</option>
              {meta?.events.map((e) => <option key={e.id} value={e.id}>{e.id} · {e.name}</option>)}
            </select>
          </div>
          {status === "pending" && (
            <div className="mt-3 border-t border-line pt-2">
              <Segmented<ReviewLevel> label="검토 단계" className="[&_button]:px-2.5 [&_button]:text-xs sm:[&_button]:px-3" value={level} onChange={setLevel} options={[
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
          {unsavedCount > 0 && <p className="mt-2 text-xs text-warn" role="status">저장하지 않은 수정 {unsavedCount}통</p>}
        </section>
      </div>

      {isLoading ? <Loading /> : error ? <div className="[overflow-wrap:anywhere]"><ErrorNote error={error} /></div> : list.length === 0 ? (
        <div className="card"><Empty title={filtered ? "조건에 맞는 메일이 없습니다" : status === "pending" ? "검토할 초안이 없습니다" : "해당하는 메일이 없습니다"}>
          {filtered ? "다른 필터를 선택해 보세요." : status === "pending" ? "행사 여정에서 종료를 처리하면 초안이 이곳에 들어옵니다." : "다른 상태를 고르세요."}
        </Empty></div>
      ) : (
        <div onKeyDown={handleReviewKeydown} className="grid min-w-0 items-start gap-4 lg:grid-cols-[minmax(220px,0.7fr)_minmax(0,1fr)] xl:grid-cols-[minmax(240px,340px)_minmax(0,1fr)]">
          <QueuePanel title="검토 목록" count={`${list.length}통`} caption="위험도 · 발송 예정일 순" headingRef={queueHeading}
            className={clsx("min-w-0 overflow-hidden", showMobileDetail && "hidden lg:block")}>
            <div className="scroll-thin lg:max-h-[max(300px,calc(100vh-260px))] lg:overflow-y-auto">
              {list.map((r) => (
                <button key={r.id} type="button" data-review-message={r.id} ref={current?.id === r.id ? selectedRow : undefined} onClick={() => openMessage(r.id)}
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
                      {hasChanges(drafts.get(r.id)) && <Badge tone="warn">저장하지 않은 수정</Badge>}
                    </div>
                    {r.findings.length > 0 && (
                      <div className="mt-1 text-xs text-ink-3">{r.findings.slice(0, 2).map((f) => f.label).join(" · ")}</div>
                    )}
                  </div>
                </button>
              ))}
            </div>
          </QueuePanel>
          <div ref={detailPanel} tabIndex={-1} className={clsx("min-w-0", !showMobileDetail && "hidden lg:block")}>
            <div className="mb-3 flex flex-wrap items-center justify-between gap-3 border-b border-line pb-3 lg:hidden">
              <h1 className="sr-only">검토 상세</h1>
              <button ref={backButton} type="button" className="btn-secondary h-11" onClick={() => {
                focusDestination.current = "row";
                setMobileDetail(false);
              }}><ArrowLeft size={15} aria-hidden="true" />검토 목록으로</button>
              <span className="num text-sm text-ink-2" role="status">{list.length}통 중 {idx + 1}번째</span>
            </div>
            <p className="mb-3 hidden flex-wrap items-center gap-1.5 text-xs text-ink-2 xl:flex">
              <span className="mr-1">검토 작업 단축키</span><kbd className="kbd">J</kbd><kbd className="kbd">K</kbd> 이동
              {status === "pending" && <><kbd className="kbd ml-1.5">A</kbd> 승인 <kbd className="kbd ml-1.5">E</kbd> 수정 <kbd className="kbd ml-1.5">S</kbd> 제외</>}
            </p>
            {detail.error && !detail.data ? (
              <div className="card min-w-0 space-y-2 p-3 [overflow-wrap:anywhere]" role="alert">
                <ErrorNote error={detail.error} />
                <button type="button" className="btn-secondary h-11 lg:h-8" disabled={detail.isFetching}
                  onClick={() => void detail.refetch()}>{detail.isFetching ? "불러오는 중…" : "다시 불러오기"}</button>
              </div>
            ) : current && detail.data ? (
              <Detail key={current.id} message={detail.data} status={status} draft={draft}
                pending={act.isPending || save.isPending} mutationPath={mutationPath}
                saving={save.isPending && save.variables?.path === detailPath}
                saveError={save.variables?.path === detailPath ? save.error?.message : undefined}
                onAction={doAction} onEdit={beginEdit} onChangeDraft={(next) => {
                  if (save.error && save.variables?.path === detailPath) save.reset();
                  changeDraft(current.id, next);
                }}
                onSave={(text) => saveDraft(current.id, text)} />
            ) : <div className="card"><Loading /></div>}
          </div>
        </div>
      )}
    </>
  );
}

function Detail({ message: m, status, draft, pending, mutationPath, saving, saveError, onAction, onEdit, onChangeDraft, onSave }: {
  message: MessageDetail;
  status: Status;
  draft?: DraftEdit;
  pending: boolean;
  mutationPath?: string;
  saving: boolean;
  saveError?: string;
  onAction: (id: string, action: MessageAction) => void;
  onEdit: () => void;
  onChangeDraft: (next: DraftEdit | null) => void;
  onSave: (text: DraftText) => void;
}) {
  const nav = useNavigate();
  const subjectField = useRef<HTMLInputElement>(null);
  const editing = Boolean(draft);

  useEffect(() => {
    if (editing) subjectField.current?.focus({ preventScroll: true });
  }, [editing]);
  const { id, person: p } = m;

  return (
    <div className="min-w-0 space-y-3 [overflow-wrap:anywhere]" aria-busy={pending}>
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
          {draft ? (
            <div className="card space-y-3 p-4">
              {hasChanges(draft) && <p className="text-xs font-medium text-warn">저장하지 않은 수정</p>}
              <label className="block space-y-1 text-xs font-medium">
                <span>메일 제목</span>
                <input ref={subjectField} className="input h-11 w-full font-semibold lg:h-8" value={draft.subject} disabled={saving}
                  onChange={(event) => onChangeDraft({ ...draft, subject: event.target.value })} />
              </label>
              <label className="block space-y-1 text-xs font-medium">
                <span>메일 본문</span>
                <textarea className="input h-[360px] w-full resize-y py-3 font-sans leading-6 sm:h-[460px]" value={draft.body} disabled={saving}
                  onChange={(event) => onChangeDraft({ ...draft, body: event.target.value })} />
              </label>
              {saveError && <p role="alert" className="text-sm text-bad">{saveError}</p>}
              <div className="flex flex-wrap justify-end gap-2">
                <button type="button" className="btn-ghost h-11 lg:h-8" disabled={saving} onClick={() => onChangeDraft(null)}>취소</button>
                <button type="button" className="btn-primary h-11 lg:h-8" disabled={pending}
                  onClick={() => onSave(draft)}>{saving ? "저장하는 중…" : "저장하고 다시 검사"}</button>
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
                  disabled={pending} onClick={onEdit}><PencilLine size={14} aria-hidden="true" />수정</button>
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
