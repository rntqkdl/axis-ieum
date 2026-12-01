import { useEffect, useMemo, useRef, useState, type KeyboardEvent } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { Badge as FluentBadge, Button, Divider, Input, Textarea, Toolbar, ToolbarButton } from "@fluentui/react-components";
import clsx from "clsx";
import { ArrowLeft, Check, ChevronLeft, ChevronRight, FileCheck2, PencilLine, Send, X } from "lucide-react";
import { useAction, useApi, type Level, type MessageDetail, type MessageRow } from "../lib/api";
import MailPreview from "../components/MailPreview";
import {
  Badge, Empty, ErrorNote, LEVEL, LevelBadge, Loading, PageHeader, QueuePanel, ScoreBar, Segmented, fmtDate, useToast,
} from "../components/ui";

type Status = "pending" | "approved" | "sent";
type ReviewLevel = "all" | Level;
type MessageAction = "approve" | "skip" | "reopen";
type DraftText = { subject: string; body: string };
type DraftEdit = DraftText & { original: DraftText };

function hasChanges(draft: DraftEdit | undefined) {
  return Boolean(draft && (draft.subject !== draft.original.subject || draft.body !== draft.original.body));
}

function hasDraftContent(draft: DraftText) {
  return Boolean(draft.subject.trim() && draft.body.trim());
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

  const stepMessage = (direction: -1 | 1) => {
    const next = list[idx + direction];
    if (!next || act.isPending || save.isPending) return;
    focusDestination.current = "detail";
    setSelected(next.id);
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
    setMobileDetail(true);
  };

  const saveDraft = (id: string, text: DraftText) => {
    if (save.isPending || act.isPending || !hasChanges(drafts.get(id)) || !hasDraftContent(text)) return;
    save.mutate({ path: `/api/messages/${id}`, body: { subject: text.subject, body: text.body } }, {
      onSuccess: (result) => {
        const { issues } = result as { issues: string[] };
        changeDraft(id, null);
        toast(issues.length ? `기준 위반 ${issues.length}건이 남아 있습니다` : "저장했습니다 · 기준 검사 통과", issues.length ? "bad" : "good");
      },
    });
  };

  const doAction = (id: string, action: MessageAction) => {
    if (act.isPending || save.isPending || drafts.has(id)) return;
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
    if ((key === "j" || key === "k") && !act.isPending && !save.isPending) {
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
          <section aria-label="일괄 작업" className="mb-5 grid min-w-0 items-start gap-3 border-y border-line py-3.5 sm:grid-cols-[minmax(0,1fr)_auto] sm:items-center" aria-busy={act.isPending}>
            <div id="review-batch-scope" className="min-w-0 space-y-1 text-sm text-ink-2">
              <p className="break-words"><span className="font-semibold text-ink">{eventName ?? "모든 행사"}</span>
                {status === "pending" ? " · 정책상 자동 승인 대상 전체" : " · 승인된 메일 전체"}</p>
              {(level !== "all" || finding) && <p className="text-xs">검토 단계와 사유 필터는 목록에 적용됩니다.</p>}
              {unsavedEligible > 0 && <p className="text-xs text-warn">자동 승인 대상 중 저장하지 않은 수정이 {unsavedEligible}통 있습니다. 저장하거나 수정 취소한 뒤 진행하세요.</p>}
            </div>
            {status === "pending" ? (
              <Button type="button" aria-describedby="review-batch-scope" appearance="outline" className="!min-h-11 justify-self-start lg:!min-h-9"
                icon={<FileCheck2 size={15} aria-hidden="true" />}
                disabled={act.isPending || save.isPending || unsavedEligible > 0} onClick={() => act.mutate({ path: `/api/review/approve-auto${eventQuery ? `?${eventQuery}` : ""}` }, {
                  onSuccess: (result) => toast(`${(result as { approved: number }).approved}통을 자동 승인했습니다`),
                  onError: (error) => toast(error.message, "bad"),
                })}>{mutationPath?.startsWith("/api/review/approve-auto") ? "자동 승인 중…" : `${counts.auto}통 자동 승인`}</Button>
            ) : (
              <Button type="button" aria-describedby="review-batch-scope" appearance="primary" className="!min-h-11 justify-self-start lg:!min-h-9"
                icon={<Send size={15} aria-hidden="true" />}
                disabled={act.isPending || save.isPending} onClick={() => act.mutate({ path: `/api/review/send${eventQuery ? `?${eventQuery}` : ""}` }, {
                  onSuccess: (result) => toast(`${(result as { sent: number }).sent}통의 발송 기록을 남겼습니다`),
                  onError: (error) => toast(error.message, "bad"),
                })}>{mutationPath?.startsWith("/api/review/send") ? "기록 남기는 중…" : `발송 기록 남기기 · ${counts.all}통`}</Button>
            )}
          </section>
        )}

        <section aria-label="검토함 필터" className="mb-5 min-w-0 border-b border-line pb-4">
          <div className="grid min-w-0 items-center gap-x-4 gap-y-2 sm:grid-cols-[max-content_minmax(0,16rem)]">
            <Segmented<Status> label="메일 처리 상태" className="[&_button]:!min-h-11 lg:[&_button]:!min-h-9" value={status} onChange={setStatus} options={[
              { value: "pending", label: "승인 대기" }, { value: "approved", label: "승인됨" }, { value: "sent", label: "발송 기록" }]} />
            <select aria-label="행사 필터" className="input h-11 w-full min-w-0 text-sm lg:h-9" value={event} onChange={(e) => updateFilters({ event: e.target.value || null })}>
              <option value="">모든 행사</option>
              {meta?.events.map((e) => <option key={e.id} value={e.id}>{e.id} · {e.name}</option>)}
            </select>
          </div>
          {status === "pending" && (
            <div className="mt-3 border-t border-line pt-2.5">
              <Segmented<ReviewLevel> label="검토 단계" className="[&_button]:!min-h-11 [&_button]:!px-2.5 lg:[&_button]:!min-h-9 lg:[&_button]:!px-3" value={level} onChange={setLevel} options={[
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
              <Button type="button" appearance="subtle" size="small" className="!min-h-11 lg:!min-h-8"
                onClick={() => updateFilters({ status: status === "pending" ? null : status, event: null, level: null, finding: null })}>필터 초기화</Button>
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
        <div onKeyDown={handleReviewKeydown} className="grid min-w-0 items-start gap-5 lg:grid-cols-[minmax(13rem,26%)_minmax(0,1fr)] lg:gap-6">
          <QueuePanel title="검토 목록" count={`${list.length}통`} caption="위험도 · 발송 예정일 순" headingRef={queueHeading}
            className={clsx("min-w-0 overflow-hidden lg:sticky lg:top-20", showMobileDetail && "hidden lg:block")}>
            <div className="scroll-thin lg:max-h-[max(16rem,calc(100dvh-11rem))] lg:overflow-y-auto">
              {list.map((r) => (
                <button key={r.id} type="button" data-review-message={r.id} ref={current?.id === r.id ? selectedRow : undefined} onClick={() => openMessage(r.id)}
                  aria-pressed={current?.id === r.id}
                  className={clsx("group flex min-h-[4.5rem] w-full items-start gap-2 border-b border-l-[3px] border-b-line/70 py-3.5 pl-3 pr-3 text-left transition-colors last:border-b-0 focus-visible:outline-offset-[-3px] sm:px-4",
                    current?.id === r.id ? "border-l-brand bg-brand-50/80" : "border-l-transparent hover:bg-canvas")}>
                  <span className="min-w-0 flex-1">
                    <span className="line-clamp-2 break-keep text-sm font-semibold [overflow-wrap:anywhere]">{r.subject}</span>
                    <span className="mt-1 block truncate text-xs text-ink-2">{r.name}{r.company && ` · ${r.company}`}</span>
                    <span className="mt-2 flex flex-wrap items-center gap-x-2 gap-y-1">
                      {status === "pending" && <LevelBadge level={r.level} />}
                      <span className="num text-xs text-ink-2">{fmtDate(r.scheduled_on)}</span>
                      {hasChanges(drafts.get(r.id)) && <Badge tone="warn">저장하지 않은 수정</Badge>}
                    </span>
                  </span>
                  <ChevronRight size={15} aria-hidden="true" className="mt-0.5 shrink-0 text-ink-3 group-aria-pressed:text-brand" />
                </button>
              ))}
            </div>
          </QueuePanel>
          <div ref={detailPanel} tabIndex={-1} aria-label="메일 검토 상세" className={clsx("min-w-0", !showMobileDetail && "hidden lg:block")}>
            <div className="mb-3 flex min-w-0 flex-wrap items-center justify-between gap-x-2 gap-y-1 border-b border-line pb-2">
              <h1 className="sr-only lg:hidden">검토 상세</h1>
              <Button ref={backButton} type="button" appearance="subtle" className="!min-h-11 lg:!hidden"
                icon={<ArrowLeft size={16} aria-hidden="true" />} onClick={() => {
                focusDestination.current = "row";
                setMobileDetail(false);
              }}>검토 목록으로</Button>
              <p className="hidden flex-wrap items-center gap-1.5 text-xs text-ink-2 xl:flex">
                <kbd className="kbd">J</kbd><kbd className="kbd">K</kbd> 이동
                {status === "pending" && <><kbd className="kbd ml-1.5">A</kbd> 승인 <kbd className="kbd ml-1.5">E</kbd> 수정 <kbd className="kbd ml-1.5">S</kbd> 제외</>}
              </p>
              <div className="ml-auto flex min-w-0 items-center gap-1.5">
                <span className="num whitespace-nowrap text-xs text-ink-2" role="status" aria-label={`${list.length}통 중 ${idx + 1}번째`}>{idx + 1} / {list.length}</span>
                <Toolbar aria-label="검토 목록 이동" size="small" className="!p-0">
                  <ToolbarButton appearance="subtle" aria-label="이전 메일" title="이전 메일" className="!min-h-11 !min-w-11 lg:!min-h-9 lg:!min-w-9"
                    icon={<ChevronLeft size={18} aria-hidden="true" />} disabled={idx <= 0 || act.isPending || save.isPending} onClick={() => stepMessage(-1)} />
                  <ToolbarButton appearance="subtle" aria-label="다음 메일" title="다음 메일" className="!min-h-11 !min-w-11 lg:!min-h-9 lg:!min-w-9"
                    icon={<ChevronRight size={18} aria-hidden="true" />} disabled={idx + 1 >= list.length || act.isPending || save.isPending} onClick={() => stepMessage(1)} />
                </Toolbar>
              </div>
            </div>
            {detail.error && !detail.data ? (
              <div className="card min-w-0 space-y-2 p-3 [overflow-wrap:anywhere]" role="alert">
                <ErrorNote error={detail.error} />
                <Button type="button" appearance="outline" disabled={detail.isFetching}
                  onClick={() => void detail.refetch()}>{detail.isFetching ? "불러오는 중…" : "다시 불러오기"}</Button>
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
  const subjectField = useRef<HTMLInputElement>(null);
  const editButton = useRef<HTMLButtonElement>(null);
  const findingsPanel = useRef<HTMLElement>(null);
  const wasEditing = useRef(false);
  const editing = Boolean(draft);

  useEffect(() => {
    if (editing) subjectField.current?.focus();
    else if (wasEditing.current) editButton.current?.focus({ preventScroll: true });
    wasEditing.current = editing;
  }, [editing]);
  const { id, person: p } = m;
  const canSave = draft && hasChanges(draft) && hasDraftContent(draft);

  return (
    <div className="grid min-w-0 items-start gap-x-6 gap-y-5 [overflow-wrap:anywhere] min-[1440px]:grid-cols-[minmax(0,1fr)_minmax(11rem,23%)]" aria-busy={pending}>
      <article aria-label="메일 초안" className="min-w-0 overflow-hidden rounded-md border border-line bg-white">
        <header className="border-b border-line px-4 py-4 sm:px-6 sm:py-5">
          <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1.5">
            <div className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1 text-xs text-ink-2">
              <span className="font-medium text-ink">{editing ? "초안 수정" : m.kind_label}</span>
              <span className="num">{m.event_id}</span>
              {status === "pending" && <LevelBadge level={m.level} />}
            </div>
            {status === "sent" && (
              <span className="text-xs text-ink-2">발송 기록 <span className="num">{m.sent_at?.replace("T", " ") ?? fmtDate(m.scheduled_on, true)}</span></span>
            )}
          </div>
          {status === "pending" && (
            <div role="group" aria-label={editing ? "수정 작업" : "초안 작업"}
              className={clsx("mt-3 gap-2", editing ? "flex flex-wrap" : "grid grid-cols-[repeat(auto-fit,minmax(5.5rem,1fr))] sm:flex sm:flex-wrap")}>
              {editing ? (
                <>
                  <Button type="submit" form="review-editor" appearance="primary" className="!min-h-11 lg:!min-h-9" disabled={pending || !canSave}
                    icon={<Check size={15} aria-hidden="true" />}>{saving ? "저장하는 중…" : "저장하고 다시 검사"}</Button>
                  <Button type="button" appearance="subtle" className="!min-h-11 lg:!min-h-9" disabled={saving}
                    onClick={() => onChangeDraft(null)}>수정 취소</Button>
                </>
              ) : (
                <>
                  <Button type="button" appearance={m.level === "block" ? "outline" : "primary"} className="!min-h-11 !min-w-0 !px-1 whitespace-nowrap sm:!px-3 lg:!min-h-9"
                    disabled={pending || m.level === "block"} icon={<Check size={15} aria-hidden="true" />} onClick={() => onAction(id, "approve")}>
                    {mutationPath === `/api/messages/${id}/approve` ? "승인 중…" : "승인"}
                  </Button>
                  <Button ref={editButton} type="button" appearance={m.level === "block" ? "primary" : "outline"} className="!min-h-11 !min-w-0 !px-1 whitespace-nowrap sm:!px-3 lg:!min-h-9"
                    disabled={pending} onClick={onEdit} icon={<PencilLine size={15} aria-hidden="true" />}>수정</Button>
                  <Button type="button" appearance="subtle" className="!min-h-11 !min-w-0 !px-1 whitespace-nowrap sm:!px-3 lg:!min-h-9" disabled={pending} onClick={() => onAction(id, "skip")}
                    icon={<X size={15} aria-hidden="true" />}>{mutationPath === `/api/messages/${id}/skip` ? "제외 중…" : "제외"}</Button>
                </>
              )}
            </div>
          )}
          {status === "pending" && m.findings.length > 0 && (
            <Button type="button" appearance="transparent" size="small" aria-controls="review-policy-findings"
              className={clsx("mt-1 !min-h-10 !px-0 text-xs underline underline-offset-4", m.level === "block" ? "!text-bad" : "!text-ink-2")}
              onClick={() => {
                findingsPanel.current?.scrollIntoView({ block: "nearest" });
                findingsPanel.current?.focus({ preventScroll: true });
              }}>
              {m.level === "block" ? "승인 전 수정이 필요합니다" : "검토 기준 확인"} · {m.findings.length}건
            </Button>
          )}
          {status === "approved" && <Button type="button" appearance="outline" className="mt-3 !min-h-11 lg:!min-h-9" disabled={pending}
            onClick={() => onAction(id, "reopen")}>{mutationPath === `/api/messages/${id}/reopen` ? "되돌리는 중…" : "검토 대기로 되돌리기"}</Button>}
        </header>

        <div className="min-w-0">
          {draft ? (
            <form id="review-editor" className="space-y-4 p-4 sm:p-6" onSubmit={(event) => {
              event.preventDefault();
              if (canSave) onSave(draft);
            }}>
              {hasChanges(draft) && <p className="text-xs font-medium text-warn" role="status">
                {hasDraftContent(draft) ? "저장하지 않은 수정" : "메일 제목과 본문을 모두 입력하세요."}
              </p>}
              <label className="block space-y-1.5 text-sm font-medium">
                <span>메일 제목</span>
                <Input ref={subjectField} size="large" className="w-full" required value={draft.subject} disabled={saving}
                  onChange={(_, data) => onChangeDraft({ ...draft, subject: data.value })} />
              </label>
              <label className="block space-y-1.5 text-sm font-medium">
                <span>메일 본문</span>
                <Textarea className="w-full" textarea={{ className: "h-[min(25rem,55dvh)] !text-base !leading-7" }}
                  resize="vertical" required value={draft.body} disabled={saving}
                  onChange={(_, data) => onChangeDraft({ ...draft, body: data.value })} />
              </label>
              {saveError && <p role="alert" className="text-sm text-bad">{saveError}</p>}
            </form>
          ) : (
            <MailPreview subject={m.subject} body={m.body} to={`${p.name} <${p.email}>`} date={fmtDate(m.scheduled_on, true)} name={p.name} title={p.title} />
          )}
        </div>
      </article>

      <aside aria-label="검토 자료" className="min-w-0 space-y-4 border-t border-line px-1 py-4 sm:space-y-5 sm:px-2 min-[1440px]:border-0 min-[1440px]:px-0 min-[1440px]:py-1">
        {status === "pending" && m.findings.length > 0 && (
          <>
            <section id="review-policy-findings" ref={findingsPanel} className="scroll-mt-24" tabIndex={-1} aria-labelledby="review-policy-heading">
              <h2 id="review-policy-heading" className="mb-2.5 text-sm font-semibold">검토 기준</h2>
              <ul className="space-y-3">
                {m.findings.map((f) => (
                  <li key={f.code} className={clsx("border-l-2 pl-3 text-xs", f.level === "block" ? "border-bad/60" : "border-warn/60")}>
                    <p className={clsx("font-semibold", LEVEL[f.level].tone === "bad" ? "text-bad" : "text-warn")}>{f.label}</p>
                    <p className="mt-0.5 text-ink-2">{f.detail}</p>
                  </li>
                ))}
              </ul>
            </section>
            <Divider />
          </>
        )}
        <section>
          <h2 className="text-sm font-semibold">받는 사람</h2>
          <Link to={`/contacts/${encodeURIComponent(p.email)}`} className="mt-2 inline-block text-sm font-medium underline-offset-2 hover:underline">{p.name}</Link>
          <p className="mt-1 text-xs text-ink-2">{[p.company, p.title, `참석 ${p.attended}회`].filter(Boolean).join(" · ")}</p>
          <FluentBadge className="mt-2" appearance="tint" color={p.consent ? "success" : "warning"}>{p.consent ? "수신 동의" : "수신 미동의"}</FluentBadge>
          <div className="mt-3 max-w-48">
            <p className="mb-1 text-xs text-ink-2">리드 점수 · {p.stage}</p>
            <ScoreBar score={p.score} />
          </div>
        </section>
        <Divider />
        <section>
          <h2 className="mb-2 text-sm font-semibold">맞춤 근거</h2>
          {m.rationale.length === 0 ? <p className="text-xs text-ink-2">개인화 신호가 없어 감사와 자료 안내만 담았습니다.</p> : (
            <ul className="space-y-2.5">
              {m.rationale.map((r, i) => (
                <li key={i} className="text-xs">
                  <p className="font-medium">{r.title}</p>
                  <p className="text-ink-2">{r.detail}</p>
                </li>
              ))}
            </ul>
          )}
          {p.interests.length > 0 && <div className="mt-3 flex flex-wrap gap-1">
            {p.interests.map((t) => <FluentBadge key={t} appearance="outline" color="informative">{t}</FluentBadge>)}
          </div>}
        </section>
      </aside>
    </div>
  );
}
