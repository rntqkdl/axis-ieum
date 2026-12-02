import { useEffect, useMemo, useRef, useState, type KeyboardEvent } from "react";
import { Link, useSearchParams } from "react-router-dom";
import {
  Button, Dialog, DialogActions, DialogBody, DialogContent, DialogSurface, DialogTitle,
  Input, Textarea, Toolbar, ToolbarButton,
} from "@fluentui/react-components";
import clsx from "clsx";
import { ArrowLeft, ArrowRight, Check, ChevronDown, ChevronLeft, ChevronRight, FileCheck2, Link2, PencilLine, Send, X } from "lucide-react";
import { useAction, useApi, useAsOf, type Level, type MessageDetail, type MessageRow } from "../lib/api";
import { formatKoreanDate } from "../lib/schedule";
import EventFlowContext from "../components/EventFlowContext";
import MailPreview from "../components/MailPreview";
import {
  Badge, Empty, ErrorNote, LEVEL, LevelBadge, Loading, PageHeader, QueuePanel, Segmented, fmtDate, useToast,
} from "../components/ui";

type Status = "pending" | "approved" | "sent" | "skipped";
type ReviewLevel = "all" | Level;
type MessageAction = "approve" | "skip" | "reopen";
type DraftText = { subject: string; body: string };
type DraftEdit = DraftText & { original: DraftText; revision: number };
type ReviewRow = MessageRow & { revision: number };
type ReviewDetail = MessageDetail & { revision: number };
type BatchResult = { approved?: number; sent?: number; changed: number; failed?: number };
type BatchConfirmation = {
  action: "approve-auto" | "send";
  revisions: Record<string, number>;
  eventQuery: string;
  mailKind: string;
  mailType: string;
  listFilters: string;
  scope: string;
  asOf: string;
};

const REVIEW_STATUSES = [
  { value: "pending", label: "승인 대기" },
  { value: "approved", label: "승인됨" },
  { value: "sent", label: "발송 기록" },
  { value: "skipped", label: "제외됨" },
] as const;
const STATUS_GUIDE: Record<Status, { title: string; action: string }> = {
  pending: { title: "작성된 초안", action: "받는 사람과 내용을 확인한 뒤 승인하거나 수정하세요." },
  approved: { title: "승인된 메일", action: "발송 조건을 충족한 메일은 예정일부터 데모 발송 기록을 남길 수 있습니다." },
  sent: { title: "데모 발송 기록", action: "기록한 날짜와 당시 메일 내용을 확인할 수 있습니다." },
  skipped: { title: "발송에서 제외한 메일", action: "제외한 메일도 제목과 본문을 확인할 수 있습니다." },
};
const MAIL_KINDS = [
  { value: "invite", label: "동료 초대", anchor: "invites" },
  { value: "d1", label: "감사·자료 안내", anchor: "first-touch" },
  { value: "followup", label: "후속 글 안내", anchor: "followup" },
] as const;
const MAIL_TYPES = [
  { value: "colleague_invite", group: "invite", label: "동료 초대", origin: "행사 전 초대 준비" },
  { value: "thanks", group: "d1", label: "참석자 맞춤 감사", origin: "행사 마감 후 작성" },
  { value: "thanks_ops_only", group: "d1", label: "참석자 운영 안내", origin: "행사 마감 후 작성" },
  { value: "absent_materials", group: "d1", label: "불참자 자료 전달", origin: "행사 마감 후 작성" },
  { value: "content_followup", group: "followup", label: "관심 주제 글 안내", origin: "행사 후 새 글을 확인해 작성" },
] as const;
const ACTION_ICON = { size: 16, strokeWidth: 1.8, "aria-hidden": true } as const;
const RELEVANCE: Record<MessageDetail["relevance"], string> = {
  explicit: "참가자 신호 반영",
  inferred: "대상 독자 추정",
  generic: "기본 안내",
};

function hasChanges(draft: DraftEdit | undefined) {
  return Boolean(draft && (draft.subject !== draft.original.subject || draft.body !== draft.original.body));
}

function hasDraftContent(draft: DraftText) {
  return Boolean(draft.subject.trim() && draft.body.trim());
}

function mailTypeFor(kind: string) {
  return MAIL_TYPES.find((item) => item.value === kind);
}

function draftHref(message: ReviewRow, status: Status): string {
  const params = new URLSearchParams({ event: message.event_id, message: message.id });
  const type = mailTypeFor(message.kind);
  if (type) {
    params.set("kind", type.group);
    params.set("type", type.value);
  }
  if (status !== "pending") params.set("status", status);
  return "/review?" + params.toString();
}

export default function Review() {
  const [params, setParams] = useSearchParams();
  const { asOf } = useAsOf();
  const event = params.get("event") ?? "";
  const finding = params.get("finding");
  const requestedLevel = params.get("level");
  const level: ReviewLevel = requestedLevel === "block" || requestedLevel === "review" || requestedLevel === "auto" ? requestedLevel : "all";
  const statusFromLink = REVIEW_STATUSES.find(({ value }) => value === params.get("status"));
  const mailType = mailTypeFor(params.get("type") ?? "");
  const mailKind = MAIL_KINDS.find(({ value }) => value === (params.get("kind") || mailType?.group));
  const requestedMessage = params.get("message");
  const search = params.get("q") ?? "";
  const searchTerm = search.trim().toLocaleLowerCase("ko-KR");
  const status = !finding && level === "all" ? statusFromLink?.value ?? "pending" : "pending";
  const guide = STATUS_GUIDE[status];
  const readyOnly = status === "approved" && params.get("due") === "1";
  const listFilters = JSON.stringify([level, finding, searchTerm, readyOnly]);
  const eventQuery = event ? `event=${encodeURIComponent(event)}` : "";
  const messageFilters = [eventQuery, mailKind && `kind=${mailKind.value}`, mailType && `type=${mailType.value}`].filter(Boolean).join("&");
  const messagesPath = "/api/messages?status=";
  const scopeQuery = messageFilters ? `&${messageFilters}` : "";
  const { data: meta } = useApi<{ events: { id: string; name: string; date?: string }[] }>("/api/meta", false);
  const { data: rawRows, error, isLoading, refetch: refetchRows } = useApi<ReviewRow[]>(
    messagesPath + status + scopeQuery + (readyOnly ? "&due=1" : ""), readyOnly,
  );
  const rows = useMemo(() => mailType ? rawRows?.filter((row) => row.kind === mailType.value) : rawRows, [rawRows, mailType]);
  const searchedRows = useMemo(() => searchTerm ? rows?.filter((row) =>
    [row.subject, row.name, row.company, row.email].some((part) => part?.toLocaleLowerCase("ko-KR").includes(searchTerm))) : rows,
  [rows, searchTerm]);
  const nextStatus = status === "pending" ? "approved" : status === "approved" ? "sent" : null;
  const { data: nextStatusRows } = useApi<ReviewRow[]>(nextStatus && !isLoading && !error && rows?.length === 0
    ? messagesPath + nextStatus + scopeQuery : null, false);
  const nextCount = (mailType ? nextStatusRows?.filter((row) => row.kind === mailType.value) : nextStatusRows)?.length ?? 0;
  const [selected, setSelected] = useState<string | null>(null);
  const [mobileDetail, setMobileDetail] = useState(false);
  const [drafts, setDrafts] = useState(() => new Map<string, DraftEdit>());
  const [confirmation, setConfirmation] = useState<BatchConfirmation | null>(null);
  const detailPanel = useRef<HTMLDivElement>(null);
  const backButton = useRef<HTMLButtonElement>(null);
  const selectedRow = useRef<HTMLButtonElement>(null);
  const queueHeading = useRef<HTMLHeadingElement>(null);
  const focusDestination = useRef<"back" | "row" | "detail" | null>(null);
  const toast = useToast();
  const act = useAction<{ revision: number } | { revisions: Record<string, number> }>();
  const save = useAction<DraftText & { revision: number }>("PUT");
  const mutationPath = act.isPending ? act.variables?.path : undefined;

  const counts = useMemo(() => {
    const c = { all: searchedRows?.length ?? 0, review: 0, block: 0, auto: 0 };
    searchedRows?.forEach((r) => { c[r.level] += 1; });
    return c;
  }, [searchedRows]);
  const list = useMemo(() => (searchedRows ?? []).filter((row) =>
    (level === "all" || row.level === level) && (!finding || row.findings.some((item) => item.code === finding))), [searchedRows, level, finding]);
  const findingLabel = finding && rows?.flatMap((row) => row.findings).find((item) => item.code === finding)?.label;
  const linkedRow = requestedMessage ? list.find((row) => row.id === requestedMessage) : undefined;
  const missingMessage = Boolean(requestedMessage && !linkedRow && !isLoading && !error);
  const current = linkedRow ?? (requestedMessage ? undefined : list.find((row) => row.id === selected) ?? list[0]);
  const idx = current ? list.indexOf(current) : -1;
  const filtered = Boolean(event || mailKind || mailType || level !== "all" || finding || readyOnly || searchTerm);
  const showMobileDetail = Boolean(linkedRow || (mobileDetail && current));
  const detailPath = current ? `/api/messages/${encodeURIComponent(current.id)}` : null;
  const detail = useApi<ReviewDetail>(detailPath, false);
  const draft = current && status === "pending" ? drafts.get(current.id) : undefined;
  const unsavedCount = [...drafts.values()].filter(hasChanges).length;
  const eventInfoById = useMemo(() => new Map(meta?.events.map((item) => [item.id, item])), [meta]);
  const eventInfo = event ? eventInfoById.get(event) : null;
  const eventName = event ? eventInfo?.name ?? event : null;
  const batchTargets = list.filter((r) => status === "pending"
    ? r.level === "auto" : r.level !== "block" && r.scheduled_on <= asOf);
  const hasBatchAction = (status === "pending" && batchTargets.length > 0) || (status === "approved" && list.length > 0);
  const unsavedEligible = status === "pending" ? batchTargets.filter((row) => hasChanges(drafts.get(row.id))).length : 0;
  const blockedCount = status === "approved" ? list.filter((r) => r.level === "block").length : 0;
  const deferredCount = status === "approved" ? list.length - blockedCount - batchTargets.length : 0;

  useEffect(() => { setSelected(null); setMobileDetail(false); }, [status, event, mailKind, mailType, listFilters]);
  useEffect(() => { setConfirmation(null); }, [status, event, asOf, mailKind, mailType, listFilters]);
  useEffect(() => {
    const destination = focusDestination.current;
    focusDestination.current = null;
    const target = destination === "back" ? backButton.current : destination === "row" ? selectedRow.current ?? queueHeading.current
      : destination === "detail" ? detailPanel.current : null;
    if (!target?.getClientRects().length) return;
    if (destination === "detail") {
      target.scrollIntoView?.({ block: "start" });
      target.focus({ preventScroll: true });
    } else if (destination === "back") {
      detailPanel.current?.scrollIntoView?.({ block: "start" });
      target.focus({ preventScroll: true });
    } else target.focus();
  }, [showMobileDetail, current?.id]);

  const updateFilters = (filters: Record<string, string | null>, replace = false) => {
    setParams((previous) => {
      const next = new URLSearchParams(previous);
      next.delete("message");
      for (const [key, value] of Object.entries(filters)) {
        if (value) next.set(key, value);
        else next.delete(key);
      }
      return next;
    }, { replace });
  };

  const clearMessageLink = () => {
    if (!requestedMessage) return;
    setParams((previous) => {
      if (previous.get("message") !== requestedMessage) return previous;
      const next = new URLSearchParams(previous);
      next.delete("message");
      return next;
    }, { replace: true });
  };

  const setStatus = (next: Status) => {
    if (next === status) return;
    updateFilters({ status: next === "pending" ? null : next, level: null, finding: null, due: null });
  };

  const setLevel = (next: ReviewLevel) => {
    if (next === level) return;
    const findingMatches = next === "all" || rows?.some((row) =>
      row.level === next && row.findings.some((item) => item.code === finding));
    updateFilters({ status: null, level: next === "all" ? null : next, finding: findingMatches ? finding : null });
  };

  const openMessage = (id: string) => {
    setSelected(id);
    clearMessageLink();
    if (!showMobileDetail) focusDestination.current = "back";
    setMobileDetail(true);
  };

  const stepMessage = (direction: -1 | 1) => {
    const next = list[idx + direction];
    if (!next || act.isPending || save.isPending) return;
    focusDestination.current = "detail";
    setSelected(next.id);
    clearMessageLink();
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
    const { subject, body, revision } = detail.data;
    changeDraft(current.id, { subject, body, revision, original: { subject, body } });
    setMobileDetail(true);
  };

  const saveDraft = (id: string, text: DraftText) => {
    const editing = drafts.get(id);
    if (save.isPending || act.isPending || !editing || !hasChanges(editing) || !hasDraftContent(text)) return;
    save.mutate({ path: `/api/messages/${id}`, body: { subject: text.subject, body: text.body, revision: editing.revision } }, {
      onSuccess: (result) => {
        const { issues } = result as { issues: string[] };
        changeDraft(id, null);
        toast(issues.length ? `기준 위반 ${issues.length}건이 남아 있습니다` : "저장했습니다 · 기준 검사 통과", issues.length ? "bad" : "good");
      },
    });
  };

  const doAction = (id: string, action: MessageAction) => {
    if (act.isPending || save.isPending || drafts.has(id) || detail.data?.id !== id) return;
    const next = list[idx + 1] ?? list[idx - 1];
    const origin = document.activeElement;
    const fromDetail = detailPanel.current?.contains(origin);
    const fromRow = selectedRow.current === origin;
    act.mutate({ path: `/api/messages/${id}/${action}`, body: { revision: detail.data.revision } }, {
      onSuccess: () => {
        toast({ approve: "승인했습니다", skip: "발송에서 제외했습니다", reopen: "검토 대기로 되돌렸습니다" }[action]);
        setSelected((previous) => previous && previous !== id ? previous : next?.id ?? null);
        clearMessageLink();
        if (fromDetail || fromRow) requestAnimationFrame(() => {
          if (document.activeElement !== origin && document.activeElement !== document.body) return;
          const target = fromDetail ? detailPanel.current : selectedRow.current ?? queueHeading.current;
          if (!target?.getClientRects().length) return;
          if (fromDetail) target.scrollIntoView?.({ block: "start" });
          target.focus({ preventScroll: true });
        });
      },
      onError: (e) => {
        toast(e.message, "bad");
        void refetchRows();
        void detail.refetch();
      },
    });
  };

  const openBatch = (action: BatchConfirmation["action"]) => {
    if (!batchTargets.length || act.isPending || save.isPending) return;
    setConfirmation({
      action, eventQuery, asOf, mailKind: mailKind?.value ?? "", mailType: mailType?.value ?? "", listFilters,
      scope: [eventName ?? "모든 행사", mailType?.label ?? mailKind?.label].filter(Boolean).join(" · "),
      revisions: Object.fromEntries(batchTargets.map((r) => [r.id, r.revision])),
    });
  };

  const runBatch = () => {
    if (!confirmation || act.isPending || save.isPending) return;
    const { action, revisions } = confirmation;
    setConfirmation(null);
    if (confirmation.eventQuery !== eventQuery || confirmation.mailKind !== (mailKind?.value ?? "") || confirmation.mailType !== (mailType?.value ?? "")
      || confirmation.listFilters !== listFilters || confirmation.asOf !== asOf || (action === "send") !== (status === "approved")) return;
    act.mutate({ path: `/api/review/${action}${eventQuery ? `?${eventQuery}` : ""}`, body: { revisions } }, {
      onSuccess: (data) => {
        const result = data as BatchResult;
        const recorded = action === "send" ? `데모 발송 기록 ${result.sent}통` : `${result.approved}통을 승인했습니다`;
        const recheck = action === "send"
          ? Object.keys(revisions).length - (result.sent ?? 0) - (result.failed ?? 0) - result.changed : 0;
        const notices = [
          recheck > 0 ? `조건 다시 확인 ${recheck}통` : "",
          result.changed ? `상태 변경 ${result.changed}통` : "",
          result.failed ? `기록 실패 ${result.failed}통` : "",
        ].filter(Boolean);
        toast([recorded, ...notices].join(" · "), result.failed ? "bad" : "good");
      },
      onError: (e) => {
        toast(e.message, "bad");
        void refetchRows();
      },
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
        clearMessageLink();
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

  const reviewLevels: { value: ReviewLevel; label: string; count: number }[] = [
    { value: "all", label: "전체", count: counts.all }, { value: "block", label: "수정 필요", count: counts.block },
    { value: "review", label: LEVEL.review.label, count: counts.review }, { value: "auto", label: LEVEL.auto.label, count: counts.auto },
  ];
  const dueViews = [{ value: "all", label: "승인된 메일 전체" }, { value: "due", label: "발송 기록 가능" }] as const;
  const setDueView = (value: "all" | "due") => updateFilters({ due: value === "due" ? "1" : null });

  return (
    <>
      {event && <EventFlowContext eventId={event} eventName={eventInfo?.name} eventDate={eventInfo?.date}
        step={mailType?.label ?? mailKind?.label ?? "메일 검토"} anchor={mailKind?.anchor ?? "first-touch"} />}
      <div className={clsx(showMobileDetail && "hidden lg:block")}>
        <PageHeader title="검토함" />
        <section aria-label="검토함 필터" className="mb-4 min-w-0 border-y border-line-strong bg-white sm:mb-5">
          <div role="group" aria-label="메일 처리 상태" className="flex min-w-0 flex-wrap items-end gap-x-1 border-b border-line px-2 sm:gap-x-4 sm:px-4">
            {REVIEW_STATUSES.map((option) => (
              <button key={option.value} type="button" aria-pressed={status === option.value} onClick={() => setStatus(option.value)}
                className="inline-flex min-h-11 min-w-0 items-center border-b-2 border-transparent px-2 pt-0.5 text-sm font-medium text-ink-2 transition-colors hover:text-ink aria-pressed:border-brand aria-pressed:font-semibold aria-pressed:text-info focus-visible:outline-offset-[-2px] sm:px-3">
                {option.label}
              </button>
            ))}
          </div>
          <p className="break-keep border-b border-line bg-canvas/45 px-3 py-2 text-sm leading-5 text-ink-2 [overflow-wrap:anywhere] sm:px-5">
            {guide.action}
          </p>
          <div className="grid min-w-0 items-center gap-x-3 gap-y-2 px-3 py-3 sm:flex sm:flex-wrap sm:px-5">
            <div className="grid min-w-0 grid-cols-2 gap-2 sm:flex">
              <label className="flex min-w-0 flex-col gap-1 sm:max-w-[15rem] sm:flex-row sm:items-center sm:gap-2">
                <span className="shrink-0 text-xs font-medium text-ink-2">대상 행사</span>
                <select aria-label="대상 행사" className="input h-11 w-full min-w-0 truncate pr-6 text-base sm:h-9 sm:w-auto sm:text-sm"
                  value={event} onChange={(e) => updateFilters({ event: e.target.value || null })}>
                  <option value="">모든 행사</option>
                  {meta?.events.map((e) => <option key={e.id} value={e.id}>{e.name}</option>)}
                </select>
              </label>
              <label className="flex min-w-0 flex-col gap-1 sm:max-w-[16rem] sm:flex-row sm:items-center sm:gap-2">
                <span className="shrink-0 text-xs font-medium text-ink-2">메일 유형</span>
                <select className="input h-11 w-full min-w-0 truncate pr-6 text-base sm:h-9 sm:w-auto sm:text-sm"
                  value={mailKind?.value ?? ""} onChange={(e) => updateFilters({ kind: e.target.value || null, type: null })}>
                  <option value="">모든 유형</option>
                  {MAIL_KINDS.map((kind) => <option key={kind.value} value={kind.value}>{kind.label}</option>)}
                </select>
              </label>
              {mailKind?.value === "d1" && (
                <label className="col-span-full flex min-w-0 flex-col gap-1 sm:max-w-[16rem] sm:flex-row sm:items-center sm:gap-2">
                  <span className="shrink-0 text-xs font-medium text-ink-2">안내 대상</span>
                  <select className="input h-11 w-full min-w-0 truncate pr-6 text-base sm:h-9 sm:w-auto sm:text-sm"
                    value={mailType?.value ?? ""} onChange={(change) => updateFilters({ kind: "d1", type: change.target.value || null })}>
                    <option value="">모든 대상</option>
                    {MAIL_TYPES.filter(({ group }) => group === "d1").map((type) => <option key={type.value} value={type.value}>{type.label}</option>)}
                  </select>
                </label>
              )}
            </div>
            <Input type="search" aria-label="메일 제목 또는 받는 사람 검색" placeholder="제목, 이름, 회사 또는 이메일"
              className="min-h-11 min-w-0 sm:min-h-9" input={{ className: "max-sm:!text-base" }} value={search}
              onChange={(_, data) => updateFilters({ q: data.value || null }, true)} />
            {status === "pending" && (
              <div className="min-w-0">
                <label className="flex min-w-0 items-center gap-2 sm:hidden">
                  <span className="shrink-0 text-xs font-medium text-ink-2">검토 분류</span>
                  <select className="input h-11 w-full min-w-0 text-base" value={level}
                    onChange={(change) => setLevel(change.currentTarget.value as ReviewLevel)}>
                    {reviewLevels.map((option) => <option key={option.value} value={option.value}>{option.label} {option.count}통</option>)}
                  </select>
                </label>
                <Segmented<ReviewLevel> label="검토 분류" className="max-sm:hidden [&_button]:!px-2.5 lg:[&_button]:!px-3"
                  value={level} onChange={setLevel} options={reviewLevels} />
              </div>
            )}
            {status === "approved" && <div className="min-w-0">
              <label className="flex min-w-0 items-center gap-2 sm:hidden">
                <span className="shrink-0 text-xs font-medium text-ink-2">승인된 메일</span>
                <select className="input h-11 w-full min-w-0 text-base" value={readyOnly ? "due" : "all"}
                  onChange={(change) => setDueView(change.currentTarget.value === "due" ? "due" : "all")}>
                  {dueViews.map((option) => <option key={option.value} value={option.value}>{option.label}</option>)}
                </select>
              </label>
              <Segmented<"all" | "due"> label="승인된 메일" className="max-sm:hidden" value={readyOnly ? "due" : "all"}
                onChange={setDueView} options={[...dueViews]} />
            </div>}
            {filtered && (
              <div className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1 text-xs text-ink-2">
                {finding && (
                  <button type="button" aria-label="검토 사유 필터 해제" onClick={() => updateFilters({ status: null, finding: null })}
                    className="inline-flex min-h-11 min-w-0 max-w-full items-center gap-1.5 border-b border-line px-1 text-left hover:border-brand/50 lg:min-h-8">
                    <span className="min-w-0 break-words">{findingLabel || "선택한 사유"}</span><X {...ACTION_ICON} className="shrink-0" />
                  </button>
                )}
                <Button type="button" appearance="subtle" size="small" className="!min-h-11 lg:!min-h-8"
                  onClick={() => updateFilters({ status: status === "pending" ? null : status, event: null, kind: null, type: null, level: null, finding: null, due: null, q: null })}>필터 초기화</Button>
              </div>
            )}
          </div>
          {missingMessage && <div role="status" className="flex flex-wrap items-center gap-x-3 border-t border-line bg-canvas/45 px-3 py-2 text-sm text-ink-2 sm:px-5">
            <p className="min-w-0 break-keep [overflow-wrap:anywhere]">연결된 메일이 이 목록에 없습니다. 메일의 상태나 필터를 확인하세요.</p>
            <Button appearance="subtle" type="button" className="!min-h-11 lg:!min-h-9" onClick={clearMessageLink}>메일 선택 해제</Button>
          </div>}
          {unsavedCount > 0 && <p className="px-3 pb-2 text-xs text-warn sm:px-5" role="status">저장하지 않은 수정 {unsavedCount}통</p>}
          {hasBatchAction && (
            <section aria-label="일괄 작업" className="grid min-w-0 items-start gap-2 border-t border-line bg-canvas/50 px-3 py-2.5 sm:grid-cols-[minmax(0,1fr)_auto] sm:items-center sm:px-5" aria-busy={act.isPending}>
              <div id="review-batch-scope" className="min-w-0 space-y-1 text-sm text-ink-2">
                <p className="break-words"><span className="font-semibold text-ink">{status === "pending" ? "일괄 승인 대상" : "데모 기록 대상"}</span>
                  <span className="ms-2">{eventName ?? "모든 행사"}{(mailType || mailKind) && ` · ${mailType?.label ?? mailKind?.label}`}</span>
                  <span className="ms-2 num">이 목록에서 {batchTargets.length}통</span></p>
                {unsavedEligible > 0 && <p className="text-xs text-warn">일괄 승인 대상 중 저장하지 않은 수정이 {unsavedEligible}통 있습니다. 저장하거나 수정 취소한 뒤 진행하세요.</p>}
                {status === "approved" && (blockedCount > 0 || deferredCount > 0) && (
                  <p className="text-xs text-ink-2">정책 제한 {blockedCount}통 · 예정일 전 {deferredCount}통</p>
                )}
              </div>
              {status === "pending" ? (
                <Button type="button" aria-describedby="review-batch-scope" appearance="outline" className="!min-h-11 justify-self-start lg:!min-h-9"
                  icon={<FileCheck2 {...ACTION_ICON} />}
                  disabled={act.isPending || save.isPending || unsavedEligible > 0} onClick={() => openBatch("approve-auto")}>
                  {mutationPath?.startsWith("/api/review/approve-auto") ? "승인 중…" : `${batchTargets.length}통 일괄 승인`}
                </Button>
              ) : (
                <Button type="button" aria-describedby="review-batch-scope" appearance="primary" className="!min-h-11 justify-self-start lg:!min-h-9"
                  icon={<Send {...ACTION_ICON} />}
                  disabled={act.isPending || save.isPending || !batchTargets.length} onClick={() => openBatch("send")}>
                  {mutationPath?.startsWith("/api/review/send") ? "기록 남기는 중…" : `발송 기록 남기기 · ${batchTargets.length}통`}
                </Button>
              )}
            </section>
          )}
        </section>
      </div>

      {isLoading ? <Loading /> : error ? <div className="[overflow-wrap:anywhere]"><ErrorNote error={error} /></div> : list.length === 0 ? (
        <div className="border-y border-line bg-white"><Empty title={nextCount > 0 && status === "pending" ? "검토할 초안이 없습니다"
          : filtered ? "조건에 맞는 메일이 없습니다" : status === "pending" ? "검토할 초안이 없습니다" : "해당하는 메일이 없습니다"}>
          {nextStatus && nextCount > 0 ? (
            <Button appearance="outline" className="min-h-11" onClick={() => setStatus(nextStatus)}>
              {nextStatus === "approved" ? "승인된 메일" : "발송 기록"} {nextCount}통 보기
            </Button>
          ) : readyOnly ? "승인된 메일 전체에서 예정일과 발송 조건을 확인할 수 있습니다." :
            filtered ? "다른 필터를 선택해 보세요." : status === "pending" ? "행사 상세에서 초대 준비, 행사 마감, 후속 글 확인 결과를 볼 수 있습니다." : "다른 상태를 고르세요."}
        </Empty></div>
      ) : (
        <div onKeyDown={handleReviewKeydown} className="grid min-w-0 items-start border-y border-line bg-white lg:grid-cols-[minmax(14rem,28%)_minmax(0,1fr)]">
          <QueuePanel title={guide.title} count={`${list.length}통`} caption="검토 우선순위 · 예정일 순" headingRef={queueHeading}
            className={clsx("min-w-0 overflow-hidden rounded-none border-0 shadow-none [&>header]:bg-canvas lg:sticky lg:top-[var(--workspace-header-height,4rem)]", showMobileDetail && "hidden lg:block")}>
            <div className="scroll-thin lg:max-h-[max(8rem,calc(100dvh-var(--workspace-header-height,4rem)-5.5rem))] lg:overflow-y-auto">
              {list.map((r) => (
                <button key={r.id} type="button" data-review-message={r.id} ref={current?.id === r.id ? selectedRow : undefined} onClick={() => openMessage(r.id)}
                  aria-pressed={current?.id === r.id}
                  className={clsx("group flex min-h-[4.5rem] w-full items-start gap-2 border-b border-l-[3px] border-b-line/70 px-3 py-3 text-left transition-colors last:border-b-0 focus-visible:outline-offset-[-3px] sm:px-4 sm:py-3.5",
                    current?.id === r.id ? "border-l-brand bg-brand-50/65" : "border-l-transparent hover:bg-canvas")}>
                  <span className="min-w-0 flex-1">
                    <span className="line-clamp-2 break-keep text-sm font-semibold [overflow-wrap:anywhere]">{r.subject}</span>
                    <span className="mt-1 block truncate text-sm text-ink-2" title={[r.name, r.company].filter(Boolean).join(" · ")}>
                      {r.name}{r.company && ` · ${r.company}`}
                    </span>
                    {(!event || !mailType) && <span className="mt-1 block break-keep text-xs text-ink-2 [overflow-wrap:anywhere]">
                      {!event && (r.event_name || eventInfoById.get(r.event_id)?.name || r.event_id)}
                      {!event && !mailType && " · "}
                      {!mailType && (mailTypeFor(r.kind)?.label ?? r.kind_label)}
                    </span>}
                    <span className="mt-1.5 flex flex-wrap items-center gap-x-2 gap-y-1">
                      {(status === "pending" || (status === "approved" && r.level === "block")) && <LevelBadge level={r.level} />}
                      {hasChanges(drafts.get(r.id)) && <Badge tone="warn">저장하지 않은 수정</Badge>}
                      {status === "sent" ? (
                        <span className="whitespace-nowrap text-xs text-ink-2">
                          {r.recorded_on ? <>기록 <time className="num" dateTime={r.recorded_on}>{fmtDate(r.recorded_on)}</time></> : "기록일 정보 없음"}
                        </span>
                      ) : status !== "skipped" && <span className="whitespace-nowrap text-xs text-ink-2">
                        예정 <time className="num" dateTime={r.scheduled_on}>{fmtDate(r.scheduled_on)}</time>
                      </span>}
                    </span>
                  </span>
                  <ChevronRight {...ACTION_ICON} className="mt-0.5 shrink-0 text-ink-3 group-aria-pressed:text-brand" />
                </button>
              ))}
            </div>
          </QueuePanel>
          <div ref={detailPanel} tabIndex={-1} aria-label="메일 검토 상세" className={clsx("min-w-0 lg:self-stretch lg:border-s lg:border-line", !showMobileDetail && "hidden lg:block")}>
            <div className="sticky top-[var(--workspace-header-height,3.5rem)] z-[1] flex min-w-0 items-center justify-between gap-x-1 border-b border-line bg-canvas px-1 py-1 sm:gap-x-2 sm:px-3 sm:py-1.5 lg:flex-wrap lg:px-5">
              <Button ref={backButton} type="button" appearance="subtle" aria-label="검토 목록으로" title="검토 목록으로"
                className="!min-h-11 !min-w-11 !shrink-0 max-sm:!p-0 lg:!hidden"
                icon={<ArrowLeft {...ACTION_ICON} />} onClick={() => {
                focusDestination.current = "row";
                if (current) setSelected(current.id);
                setMobileDetail(false);
                clearMessageLink();
              }}><span className="max-sm:sr-only">검토 목록으로</span></Button>
              <h1 className="min-w-0 flex-1 truncate text-sm font-medium lg:hidden" title={current?.subject}>
                {current?.subject ?? "검토 상세"}
              </h1>
              <p className="hidden flex-wrap items-center gap-1.5 text-xs text-ink-2 xl:flex">
                <kbd className="kbd">J</kbd><kbd className="kbd">K</kbd> 이동
                {status === "pending" && <><kbd className="kbd ml-1.5">A</kbd> 승인 <kbd className="kbd ml-1.5">E</kbd> 수정 <kbd className="kbd ml-1.5">S</kbd> 제외</>}
              </p>
              <div className="ml-auto flex shrink-0 items-center gap-0.5 sm:gap-1.5">
                <span className="num whitespace-nowrap text-xs text-ink-2" role="status" aria-label={`${list.length}통 중 ${idx + 1}번째`}>{idx + 1} / {list.length}</span>
                <Toolbar aria-label="검토 목록 이동" size="small" className="!p-0">
                  <ToolbarButton appearance="subtle" aria-label="이전 메일" title="이전 메일" className="!min-h-11 !min-w-11 lg:!min-h-9 lg:!min-w-9"
                    icon={<ChevronLeft {...ACTION_ICON} />} disabled={idx <= 0 || act.isPending || save.isPending} onClick={() => stepMessage(-1)} />
                  <ToolbarButton appearance="subtle" aria-label="다음 메일" title="다음 메일" className="!min-h-11 !min-w-11 max-sm:!p-0 lg:!min-h-9 lg:!min-w-9"
                    icon={<ChevronRight {...ACTION_ICON} />} disabled={idx + 1 >= list.length || act.isPending || save.isPending} onClick={() => stepMessage(1)}>
                    <span className="max-sm:sr-only">다음</span>
                  </ToolbarButton>
                </Toolbar>
              </div>
            </div>
            {detail.error && !detail.data ? (
              <div className="min-w-0 space-y-2 p-3 [overflow-wrap:anywhere]" role="alert">
                <ErrorNote error={detail.error} />
                <Button type="button" appearance="outline" disabled={detail.isFetching}
                  onClick={() => void detail.refetch()}>{detail.isFetching ? "불러오는 중…" : "다시 불러오기"}</Button>
              </div>
            ) : current && detail.data ? (
              <Detail key={current.id} message={detail.data} status={status} draft={draft}
                eventName={detail.data.event_name ?? current.event_name ?? eventInfoById.get(current.event_id)?.name}
                pending={act.isPending || save.isPending} mutationPath={mutationPath}
                saving={save.isPending && save.variables?.path === detailPath}
                saveError={save.variables?.path === detailPath ? save.error?.message : undefined}
                onAction={doAction} onEdit={beginEdit} onChangeDraft={(next) => {
                  if (save.error && save.variables?.path === detailPath) save.reset();
                  changeDraft(current.id, next);
                }}
                onSave={(text) => saveDraft(current.id, text)} />
            ) : missingMessage ? <Empty title="목록에서 볼 메일을 선택하세요" /> : <Loading />}
          </div>
        </div>
      )}
      {confirmation && (
        <Dialog open onOpenChange={(_, data) => { if (!data.open) setConfirmation(null); }}>
          <DialogSurface>
            <DialogBody>
              <DialogTitle>{confirmation.action === "send" ? "데모 발송 기록을 남길까요?" : "이 메일들을 일괄 승인할까요?"}</DialogTitle>
              <DialogContent>
                <strong>{confirmation.scope} · {Object.keys(confirmation.revisions).length}통</strong>
                {confirmation.action === "send" && <p className="mt-2">{formatKoreanDate(confirmation.asOf, true)} 기준으로 이 메일들의 데모 발송 기록을 남깁니다.</p>}
              </DialogContent>
              <DialogActions>
                <Button type="button" appearance="secondary" onClick={() => setConfirmation(null)}>취소</Button>
                <Button type="button" appearance="primary" onClick={runBatch}>
                  {confirmation.action === "send" ? "발송 기록 남기기" : "일괄 승인"}
                </Button>
              </DialogActions>
            </DialogBody>
          </DialogSurface>
        </Dialog>
      )}
    </>
  );
}

function Detail({ message: m, eventName, status, draft, pending, mutationPath, saving, saveError, onAction, onEdit, onChangeDraft, onSave }: {
  message: ReviewDetail;
  eventName?: string;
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
  const [params] = useSearchParams();
  const [showLink, setShowLink] = useState(false);
  const toast = useToast();
  const subjectField = useRef<HTMLInputElement>(null);
  const editButton = useRef<HTMLButtonElement>(null);
  const wasEditing = useRef(false);
  const editing = Boolean(draft);

  useEffect(() => {
    if (editing) subjectField.current?.focus();
    else if (wasEditing.current) editButton.current?.focus({ preventScroll: true });
    wasEditing.current = editing;
  }, [editing]);
  const { id, person: p } = m;
  const shareLink = new URL(draftHref(m, status), window.location.origin).href;
  const type = mailTypeFor(m.kind);
  const originAnchor = MAIL_KINDS.find(({ value }) => value === type?.group)?.anchor;
  const originHref = `/programs/${encodeURIComponent(m.event_id)}${originAnchor ? "#" + originAnchor : ""}`;
  const canSave = draft && hasChanges(draft) && hasDraftContent(draft);
  const primaryFinding = status === "pending" || (status === "approved" && m.level === "block")
    ? m.findings.find((finding) => finding.level === m.level) ?? m.findings[0] : undefined;
  const otherFindings = primaryFinding ? m.findings.filter((finding) => finding !== primaryFinding) : [];
  const statusLabel = status === "pending" ? "승인 대기" : status === "approved" ? "승인 완료" : status === "sent" ? "데모 발송 기록 완료" : "발송에서 제외";
  const copyLink = async () => {
    try {
      await navigator.clipboard.writeText(shareLink);
      toast("메일 링크를 복사했습니다");
    } catch {
      setShowLink(true);
    }
  };

  return (
    <div className="min-w-0 [overflow-wrap:anywhere]" aria-busy={pending}>
      <article aria-label="메일 초안" className="min-w-0">
        <header className="px-4 py-3 sm:px-6 sm:py-4">
          <div className="flex min-w-0 flex-wrap items-baseline justify-between gap-x-3 gap-y-1.5">
            <h2 className="break-keep text-lg font-semibold text-ink [overflow-wrap:anywhere]">{editing ? "초안 수정" : type?.label ?? m.kind_label}</h2>
            <div className="flex min-w-0 flex-wrap items-center gap-1.5 text-xs">
              <Badge tone={status === "approved" || status === "sent" ? "good" : "neutral"}>{statusLabel}</Badge>
              {(status === "pending" || (status === "approved" && m.level === "block")) && <LevelBadge level={m.level} />}
            </div>
          </div>
          <dl className="mt-2 grid grid-cols-[auto_minmax(0,1fr)] items-baseline gap-x-3 gap-y-1 text-xs leading-5 text-ink-2">
            <dt className="font-medium">받는 사람</dt>
            <dd className="flex min-w-0 flex-wrap items-baseline gap-x-2 gap-y-0.5">
              <Link to={`/contacts/${encodeURIComponent(p.email)}`} className="break-words font-semibold text-ink underline-offset-4 hover:underline">{p.name}</Link>
              {p.company && <span className="break-keep [overflow-wrap:anywhere]">{p.company}</span>}
              <span className={p.consent ? undefined : "font-medium text-warn"}>{p.consent ? "수신 동의" : "수신 미동의"}</span>
            </dd>
            <dt className="font-medium">관련 행사</dt>
            <dd className="break-keep [overflow-wrap:anywhere]">
              <Link to={originHref} className="font-semibold text-info underline-offset-4 hover:underline">
                {eventName ?? m.event_id}
              </Link>
            </dd>
          </dl>
          {primaryFinding && (
            <section aria-label="검토 사유" className={clsx("mt-3 border-s-2 bg-canvas/55 px-3 py-2 text-xs leading-5",
              primaryFinding.level === "block" ? "border-bad" : primaryFinding.level === "review" ? "border-warn" : "border-line-strong")}>
              <p className={clsx("text-sm font-semibold", primaryFinding.level === "block" ? "text-bad" : primaryFinding.level === "review" ? "text-warn" : "text-ink")}>{primaryFinding.label}</p>
              <p className="mt-0.5 text-ink-2">{primaryFinding.detail}</p>
              {otherFindings.length > 0 && (
                <details className="mt-1">
                  <summary className="w-fit cursor-pointer py-2 font-medium text-ink-2 hover:text-info">다른 검토 사유 {otherFindings.length}건</summary>
                  <ul className="space-y-2 pb-1">
                    {otherFindings.map((finding) => (
                      <li key={finding.code}>
                        <p className={clsx("font-semibold", finding.level === "block" ? "text-bad" : finding.level === "review" ? "text-warn" : "text-ink")}>{finding.label}</p>
                        <p className="text-ink-2">{finding.detail}</p>
                      </li>
                    ))}
                  </ul>
                </details>
              )}
            </section>
          )}
          {status === "pending" && (
            <div role="group" aria-label={editing ? "수정 작업" : "초안 작업"}
              className={clsx("mt-3 gap-2", editing ? "flex flex-wrap" : "grid grid-cols-3 sm:flex sm:flex-wrap")}>
              {editing ? (
                <>
                  <Button type="submit" form="review-editor" appearance="primary" className="!min-h-11 lg:!min-h-9" disabled={pending || !canSave}
                    icon={<Check {...ACTION_ICON} />}>{saving ? "저장하는 중…" : "저장하고 다시 검사"}</Button>
                  <Button type="button" appearance="subtle" className="!min-h-11 lg:!min-h-9" disabled={saving}
                    onClick={() => onChangeDraft(null)}>수정 취소</Button>
                </>
              ) : (
                <>
                  <Button type="button" appearance={m.level === "block" ? "outline" : "primary"} className="!min-h-11 !min-w-0 !whitespace-normal !px-1 !text-xs sm:!px-3 sm:!text-sm lg:!min-h-9"
                    disabled={pending || m.level === "block"} icon={<Check {...ACTION_ICON} />} onClick={() => onAction(id, "approve")}>
                    {mutationPath === `/api/messages/${id}/approve` ? "승인 중…" : "승인"}
                  </Button>
                  <Button ref={editButton} type="button" appearance={m.level === "block" ? "primary" : "outline"} className="!min-h-11 !min-w-0 !px-1 !text-xs sm:!px-3 sm:!text-sm lg:!min-h-9"
                    disabled={pending} onClick={onEdit} icon={<PencilLine {...ACTION_ICON} />}>수정</Button>
                  <Button type="button" appearance="subtle" className="!min-h-11 !min-w-0 !whitespace-normal !px-1 !text-xs sm:!px-3 sm:!text-sm lg:!min-h-9" disabled={pending} onClick={() => onAction(id, "skip")}
                    icon={<X {...ACTION_ICON} />}>{mutationPath === `/api/messages/${id}/skip` ? "제외 중…" : "제외"}</Button>
                </>
              )}
            </div>
          )}
          {status === "approved" && <Button type="button" appearance="outline" className="mt-3 !min-h-11 lg:!min-h-9" disabled={pending}
            onClick={() => onAction(id, "reopen")}>{mutationPath === `/api/messages/${id}/reopen` ? "되돌리는 중…" : "검토 대기로 되돌리기"}</Button>}
        </header>

        <div className="flex min-w-0 flex-wrap items-start gap-x-4 border-y border-line px-4 sm:px-6">
          {!editing && <Link to={{ search: params.toString(), hash: "#review-draft-preview" }}
            className="inline-flex min-h-11 items-center gap-1.5 text-xs font-semibold text-info underline-offset-4 hover:underline">
            본문 바로 보기<ArrowRight {...ACTION_ICON} />
          </Link>}
          <details className="group min-w-0 open:basis-full">
            <summary className="flex min-h-11 w-fit cursor-pointer list-none items-center gap-1.5 text-xs font-medium text-ink-2 hover:text-info [&::-webkit-details-marker]:hidden">
              <ChevronDown {...ACTION_ICON} className="group-open:rotate-180" />작성 정보와 근거
            </summary>
            <div className="grid gap-4 border-t border-line py-3 xl:grid-cols-2">
              <section aria-label="작성 기록">
                <dl className="grid grid-cols-[auto_minmax(0,1fr)] items-baseline gap-x-3 gap-y-1 text-xs leading-5 text-ink-2">
                  {type && <><dt className="font-medium">작성 경로</dt><dd>{type.origin}</dd></>}
                  <dt className="font-medium">작성 시각</dt>
                  <dd>{m.created_at ? (
                    <time className="num" dateTime={m.created_at}>{formatKoreanDate(m.created_at, true)} {m.created_at.slice(11, 16)}</time>
                  ) : "기록 없음"}</dd>
                  <dt className="font-medium">발송 예정일</dt>
                  <dd><time className="num" dateTime={m.scheduled_on}>{formatKoreanDate(m.scheduled_on, true)}</time></dd>
                  {status === "sent" && <>
                    <dt className="font-medium">데모 기록일</dt>
                    <dd>{m.recorded_on ? <time className="num" dateTime={m.recorded_on}>{formatKoreanDate(m.recorded_on, true)}</time> : "기록 없음"}</dd>
                  </>}
                </dl>
                {!editing && <button type="button" onClick={() => void copyLink()}
                  className="inline-flex min-h-11 items-center gap-1.5 text-xs font-medium text-info underline-offset-4 hover:underline">
                  <Link2 {...ACTION_ICON} />이 메일 링크 복사
                </button>}
                <section className="mt-2">
                  <h2 className="text-sm font-semibold">참가 정보</h2>
                  <p className="mt-1 text-xs text-ink-2">{[p.title, `참석 ${p.attended}회`, `리드 점수 ${p.score}`, p.stage].filter(Boolean).join(" · ")}</p>
                  {p.interests.length > 0 && <p className="mt-1 text-xs leading-5 text-ink-2">관심 주제 · {p.interests.join(", ")}</p>}
                </section>
              </section>
              <DraftEvidence message={m} />
            </div>
          </details>
        </div>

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
                <Input ref={subjectField} size="large" className="w-full" input={{ className: "max-sm:!text-base" }} required value={draft.subject} disabled={saving}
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
            <div id="review-draft-preview" tabIndex={-1} aria-label="메일 본문">
              <MailPreview subject={m.subject} body={m.body} to={`${p.name} <${p.email}>`} date={fmtDate(m.scheduled_on, true)} name={p.name} title={p.title} />
            </div>
          )}
        </div>
      </article>

      {showLink && (
        <Dialog open onOpenChange={(_, data) => { if (!data.open) setShowLink(false); }}>
          <DialogSurface>
            <DialogBody>
              <DialogTitle>이 메일 링크</DialogTitle>
              <DialogContent>
                <Input aria-label="복사할 메일 링크" className="w-full" readOnly value={shareLink}
                  onFocus={(event) => event.currentTarget.select()} />
              </DialogContent>
              <DialogActions><Button type="button" onClick={() => setShowLink(false)}>닫기</Button></DialogActions>
            </DialogBody>
          </DialogSurface>
        </Dialog>
      )}
    </div>
  );
}

function DraftEvidence({ message }: { message: MessageDetail }) {
  return (
    <section className="min-w-0" aria-label="맞춤 근거">
      <div className="flex min-w-0 flex-wrap items-baseline justify-between gap-x-2 gap-y-0.5">
        <h2 className="text-sm font-semibold">맞춤 근거 <span className="num font-medium text-ink-2">{message.rationale.length}건</span></h2>
        <p className={clsx("text-xs", message.relevance === "inferred" ? "font-medium text-warn" : "text-ink-2")}>
          {RELEVANCE[message.relevance]}
        </p>
      </div>
      {message.rationale.length === 0
        ? <p className="mt-1 text-xs text-ink-2">저장된 맞춤 근거가 없습니다.</p>
        : <ul className="mt-1 divide-y divide-line">
          {message.rationale.map(({ type, title, detail }, index) => (
            <li key={`${type}:${index}`} className="py-2 text-xs leading-5">
              <p className="font-semibold text-ink">{title}</p>
              <p className="text-ink-2">{detail}</p>
            </li>
          ))}
        </ul>}
    </section>
  );
}
