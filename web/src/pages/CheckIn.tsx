import { useCallback, useEffect, useRef, useState } from "react";
import { Link, useParams } from "react-router-dom";
import { Button, Checkbox, Dialog, DialogActions, DialogBody, DialogContent, DialogSurface, DialogTitle, Input, ProgressBar, Textarea } from "@fluentui/react-components";
import clsx from "clsx";
import { ArrowLeft, ArrowRight, Camera, CameraOff, CheckCircle2, Clock3 } from "lucide-react";
import { useAction, useApi } from "../lib/api";
import { eventTimeRange, type EventTimes } from "../lib/schedule";
import { DetectedRequest, type DetectedRequestKind } from "../components/DetectedRequest";

interface Result {
  first_check_in: boolean;
  registration: { token: string; name: string; company: string; title: string | null; email: string; checked_in_at: string; question: string | null };
  role_label: string; prior_events: string[]; interests: string[];
  notes: { note: string; staff: string; follow_up: boolean; created_at: string }[];
}

type EventCounts = EventTimes & { id: string; name: string; registered: number; checked_in: number };
type SavedNote = { handed_off: boolean; lead_result?: "new" | "updated" | "follow_up" | null;
  detected?: DetectedRequestKind | null; evidence?: string | null; follow_up_promised?: boolean;
  confirmation_status?: "pending" | "confirmed" | "dismissed" | "none" };
type QRDetector = new (options: { formats: string[] }) => {
  detect: (video: HTMLVideoElement) => Promise<{ rawValue: string }[]>;
};

function checkInErrorMessage(error: unknown, source: "manual" | "camera") {
  if (error instanceof TypeError) return "연결을 확인한 뒤 다시 시도해 주세요.";
  if (error instanceof Error && error.message === "이 행사의 신청 정보를 찾지 못했습니다.") {
    return source === "manual" ? "이 행사의 입장 코드를 다시 확인해 주세요." : "이 행사의 입장권을 비추거나 입장 코드를 입력해 주세요.";
  }
  if (error instanceof Error && error.message === "행사가 종료되어 새 입장을 기록할 수 없습니다.") return error.message;
  if (error instanceof Error && error.message === "행사 당일부터 새 입장을 기록할 수 있습니다.") return error.message;
  return "입장을 확인하지 못했습니다. 잠시 후 다시 시도해 주세요.";
}

/** 입구 담당자가 참가자를 확인하고 현장 메모를 남기는 화면. */
export default function CheckIn() {
  const { eventId = "" } = useParams();
  return <CheckInStation key={eventId} eventId={eventId} />;
}

function CheckInStation({ eventId }: { eventId: string }) {
  const [code, setCode] = useState("");
  const [result, setResult] = useState<Result | null>(null);
  const [inputError, setInputError] = useState("");
  const [cameraError, setCameraError] = useState("");
  const [camera, setCamera] = useState(false);
  const { data: events } = useApi<EventCounts[]>("/api/onsite", false, 10_000);
  const { mutateAsync: checkIn, isPending } = useAction<{ code: string }>();
  const counts = events?.find((event) => event.id === eventId);
  const eventTime = eventTimeRange(counts?.start_time, counts?.end_time);
  const videoRef = useRef<HTMLVideoElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const cameraButtonRef = useRef<HTMLButtonElement>(null);
  const submitting = useRef(false);
  const hasResult = useRef(false);
  const detectorClass = (window as Window & { BarcodeDetector?: QRDetector }).BarcodeDetector;
  const cameraSupported = Boolean(detectorClass && navigator.mediaDevices?.getUserMedia);

  const submit = useCallback(async (value: string, source: "manual" | "camera") => {
    if (submitting.current || hasResult.current) return;
    const key = value.trim();
    if (!key) {
      setInputError("입장 코드를 입력해 주세요.");
      inputRef.current?.focus();
      return;
    }

    submitting.current = true;
    setInputError("");
    if (source === "camera") setCameraError("");
    try {
      const response = await checkIn({ path: `/api/checkin/${eventId}`, body: { code: key } }) as Result;
      hasResult.current = true;
      setResult(response);
      setCode("");
    } catch (error) {
      const message = checkInErrorMessage(error, source);
      if (source === "camera") setCameraError(message);
      else {
        setInputError(message);
        inputRef.current?.focus();
      }
    } finally {
      submitting.current = false;
    }
  }, [checkIn, eventId]);

  useEffect(() => {
    if (!camera || !detectorClass || !cameraSupported) return;
    let cancelled = false;
    let stream: MediaStream | undefined;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let previousCode: string | undefined;

    async function startCamera(Detector: QRDetector) {
      try {
        const detector = new Detector({ formats: ["qr_code"] });
        const media = await navigator.mediaDevices.getUserMedia({ video: { facingMode: "environment" } });
        const video = videoRef.current;
        if (cancelled || !video) {
          media.getTracks().forEach((track) => track.stop());
          return;
        }
        stream = media;
        video.srcObject = stream;
        await video.play();

        async function scan() {
          if (cancelled || !video) return;
          if (!hasResult.current && !submitting.current) {
            const codes = await detector.detect(video).catch(() => []);
            if (cancelled) return;
            const detectedCode = codes[0]?.rawValue;
            if (detectedCode && detectedCode !== previousCode) {
              previousCode = detectedCode;
              await submit(detectedCode, "camera");
            } else if (!detectedCode) {
              previousCode = undefined;
            }
          }
          if (!cancelled) timer = setTimeout(scan, 200);
        }

        void scan();
      } catch {
        if (!cancelled) {
          setCameraError("카메라를 열 수 없습니다. 카메라 권한을 확인하거나 입장 코드를 입력해 주세요.");
          setCamera(false);
        }
      }
    }

    void startCamera(detectorClass);
    return () => {
      cancelled = true;
      clearTimeout(timer);
      stream?.getTracks().forEach((track) => track.stop());
    };
  }, [camera, detectorClass, cameraSupported, submit]);

  function nextAttendee() {
    hasResult.current = false;
    setResult(null);
    setInputError("");
    setCameraError("");
    requestAnimationFrame(() => {
      if (camera) cameraButtonRef.current?.focus({ preventScroll: true });
      else inputRef.current?.focus();
    });
  }

  return (
    <div className="min-h-screen bg-canvas text-ink">
      <main className="mx-auto max-w-5xl px-4 pb-10 pt-2 sm:px-6 sm:pt-4 lg:px-8">
        <header className={clsx("mx-auto mb-4 sm:mb-5", !(result && camera) && "max-w-2xl")}>
          <Link to={eventId ? `/onsite?${new URLSearchParams({ event: eventId })}` : "/onsite"}
            className="btn-ghost -ms-2 min-h-11 gap-2 whitespace-nowrap px-2 text-sm">
            <ArrowLeft size={16} aria-hidden="true" />현장 운영
          </Link>
          <div className="mt-1 grid items-center gap-3 border-b border-line pb-4 sm:grid-cols-[minmax(0,1fr)_auto] sm:gap-6 sm:pb-5">
            <div className="min-w-0">
              <h1 className="page-title">입구 체크인</h1>
              {(counts?.name || eventId) && <p className="mt-1 flex flex-wrap items-baseline gap-x-3 break-keep text-sm text-ink-2 [overflow-wrap:anywhere]">
                <span>{counts?.name || eventId}</span>
                {eventTime && <span className="num">{eventTime}</span>}
              </p>}
              <p className="mt-2 break-keep text-xs leading-5 text-ink-2">입장을 기록한 뒤 다음 참가자를 확인하세요.</p>
            </div>
            {counts && (
              <div className="w-full sm:w-44">
                <div className="mb-1 flex items-baseline justify-between gap-2">
                  <span className="text-xs font-medium text-ink-2">입장 현황</span>
                  <span className="num text-base font-semibold text-ink">{counts.checked_in}<span className="text-xs font-normal text-ink-2"> / {counts.registered}명</span></span>
                </div>
                {counts.registered > 0 && <ProgressBar value={counts.checked_in} max={counts.registered}
                  aria-label="입장 현황" aria-valuetext={`신청 ${counts.registered}명 중 ${counts.checked_in}명 입장`} />}
              </div>
            )}
          </div>
        </header>

        <div className={clsx("grid min-w-0 items-start gap-5",
          result && camera ? "lg:grid-cols-[minmax(0,0.85fr)_minmax(0,1.15fr)]" : "mx-auto max-w-2xl")}>
          <section className={clsx("min-w-0 border-y border-line-strong bg-white", result && (camera ? "hidden lg:block" : "hidden"))}
            aria-labelledby="checkin-entry-heading">
            <h2 id="checkin-entry-heading" className="sr-only">참가자 확인</h2>
            {cameraSupported && <div className="border-b border-line p-4 sm:p-6">
              <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
                <Button ref={cameraButtonRef} type="button" aria-expanded={camera} aria-controls="checkin-camera"
                  appearance={camera || code.trim() ? "secondary" : "primary"} className="min-h-12 max-sm:w-full"
                  icon={camera ? <CameraOff size={18} strokeWidth={1.8} aria-hidden="true" /> : <Camera size={18} strokeWidth={1.8} aria-hidden="true" />}
                  onClick={() => { setCameraError(""); setCamera((open) => !open); }}>
                  {camera ? "카메라 끄기" : "QR 스캔 시작"}
                </Button>
                {camera && !result && <p className="text-sm text-ink-2">입장권의 QR을 네모 안에 맞춰 주세요.</p>}
              </div>
              <div id="checkin-camera" hidden={!camera} className="relative mt-3 aspect-video max-h-72 overflow-hidden bg-night">
                {camera && <video ref={videoRef} aria-label="QR 스캔 카메라 미리보기" className="h-full w-full object-cover" muted playsInline />}
                <div aria-hidden="true" className="pointer-events-none absolute inset-0 grid place-items-center">
                  <span className="block aspect-square w-[38%] max-w-36 border-2 border-white/80" />
                </div>
              </div>
              {camera && result && <p role="status" className="mt-2 text-sm text-ink-2">다음 참가자를 선택하면 스캔을 계속합니다.</p>}
              {cameraError && <p role="alert" className="mt-2 text-sm font-medium text-bad">{cameraError}</p>}
            </div>}

            <form className="p-4 sm:p-6"
              noValidate onSubmit={(event) => { event.preventDefault(); void submit(code, "manual"); }} aria-busy={isPending}>
              <label htmlFor="checkin-code" className="block text-base font-semibold">입장 코드</label>
              <p id="checkin-code-hint" className="mt-0.5 text-sm text-ink-2">참가자 입장권에서 확인할 수 있습니다.</p>
              <div className="mt-3 grid grid-cols-[minmax(0,1fr)_auto] items-start gap-2">
                <Input id="checkin-code" ref={inputRef} value={code} size="large"
                  onChange={(_, data) => { setCode(data.value.toUpperCase()); setInputError(""); }}
                  autoComplete="off" autoCapitalize="characters" spellCheck={false} placeholder="입장 코드 6자리" maxLength={40}
                  readOnly={isPending} disabled={Boolean(result)}
                  aria-invalid={Boolean(inputError)} aria-describedby={`checkin-code-hint${inputError ? " checkin-code-error" : ""}`}
                  style={{ minWidth: 0 }} className="h-12 w-full !bg-white"
                  input={{ className: "num !text-base font-semibold tracking-[0.12em] placeholder:font-normal placeholder:tracking-normal" }} />
                <Button type="submit" appearance={cameraSupported && !code.trim() ? "secondary" : "primary"} size="large"
                  disabled={isPending || Boolean(result)} className="min-h-12">
                  {isPending ? "확인 중" : "입장 확인"}
                </Button>
              </div>
              {inputError && <p id="checkin-code-error" role="alert" className="mt-2 text-sm font-medium text-bad">{inputError}</p>}
            </form>
          </section>

          {result && (
            <section className="min-w-0 border-y border-line-strong bg-white p-4 sm:p-6" aria-labelledby="checkin-result-heading">
              <h2 id="checkin-result-heading" className="sr-only">참가자 정보</h2>
              <Attendee key={result.registration.token} result={result} eventId={eventId} cameraActive={camera} onReset={nextAttendee} />
            </section>
          )}
        </div>
      </main>
    </div>
  );
}

function Attendee({ result, eventId, cameraActive, onReset }: { result: Result; eventId: string; cameraActive: boolean; onReset: () => void }) {
  const r = result.registration;
  const [note, setNote] = useState("");
  const [followUp, setFollowUp] = useState(false);
  const [discardOpen, setDiscardOpen] = useState(false);
  const [saved, setSaved] = useState<SavedNote | null>(null);
  const [saveError, setSaveError] = useState("");
  const { mutateAsync: saveNote, isPending } = useAction<{ email: string; note: string; follow_up: boolean }>();
  const saving = useRef(false);
  const statusRef = useRef<HTMLDivElement>(null);
  const StatusIcon = result.first_check_in ? CheckCircle2 : Clock3;
  const hasUnsavedNote = Boolean(note.trim()) || followUp;

  useEffect(() => { statusRef.current?.focus(); }, [result]);

  async function save() {
    if (saving.current || !note.trim()) return;
    saving.current = true;
    setSaved(null);
    setSaveError("");
    try {
      const response = await saveNote({ path: `/api/notes/${eventId}`, body: { email: r.email, note, follow_up: followUp } }) as SavedNote;
      setSaved(response);
      setNote("");
      setFollowUp(false);
    } catch {
      setSaveError("메모를 저장하지 못했습니다. 연결을 확인한 뒤 다시 시도해 주세요.");
    } finally {
      saving.current = false;
    }
  }

  return (
    <div>
      <div ref={statusRef} role="status" tabIndex={-1} aria-describedby="checkin-attendee-name" className={clsx("flex min-h-11 items-center gap-2 border-s-2 py-2 ps-3 text-sm font-semibold",
        result.first_check_in ? "border-good text-good" : "border-warn text-warn")}>
        <StatusIcon size={18} aria-hidden="true" className="shrink-0" />
        <span>{result.first_check_in ? "입장 확인" : "이미 입장한 참가자입니다"}</span>
        {r.checked_in_at && <time dateTime={r.checked_in_at} className="num ml-auto shrink-0 font-medium">{r.checked_in_at.slice(11, 16)}</time>}
      </div>
      <div className="mt-3 grid items-start gap-3 sm:mt-4 sm:grid-cols-[minmax(0,1fr)_auto] sm:items-center">
        <div className="min-w-0">
          <h3 id="checkin-attendee-name" className="break-keep text-2xl font-semibold [overflow-wrap:anywhere]">{r.name}</h3>
          <p className="mt-1 break-keep text-sm text-ink-2 [overflow-wrap:anywhere]">{r.company}{r.title ? ` · ${r.title}` : ""} · {result.role_label}</p>
        </div>
        <Button type="button" appearance={hasUnsavedNote ? "secondary" : "primary"} size="large"
          className="min-h-11" disabled={isPending} icon={<ArrowRight size={16} aria-hidden="true" />} iconPosition="after"
          onClick={() => { if (hasUnsavedNote) setDiscardOpen(true); else onReset(); }}>
          다음 참가자
        </Button>
      </div>
      {cameraActive && <p className="mt-2 text-xs text-ink-2 lg:hidden">다음 참가자로 이동하면 스캔이 재개됩니다.</p>}
      <details className="mt-3 text-sm">
        <summary className="w-fit cursor-pointer py-3 font-medium text-ink-2 hover:text-info">참가 이력과 사전 질문</summary>
        <dl className="space-y-2 pb-2">
          <div className="grid grid-cols-[4.5rem_minmax(0,1fr)] gap-3"><dt className="text-ink-3">이전 참석</dt><dd className="break-words">{result.prior_events.length ? result.prior_events.join(", ") : "첫 참석"}</dd></div>
          {result.interests.length > 0 && <div className="grid grid-cols-[4.5rem_minmax(0,1fr)] gap-3"><dt className="text-ink-3">관심 주제</dt><dd className="break-words">{result.interests.join(", ")}</dd></div>}
          {r.question && <div className="grid grid-cols-[4.5rem_minmax(0,1fr)] gap-3"><dt className="text-ink-3">사전 질문</dt><dd className="break-words">{r.question}</dd></div>}
        </dl>
      </details>

      <form className="mt-2 border-t border-line pt-4" onSubmit={(event) => { event.preventDefault(); void save(); }} aria-busy={isPending}>
        <label htmlFor="checkin-note" className="mb-2 flex items-baseline gap-2 text-base font-semibold">현장 메모 <span className="text-xs font-normal text-ink-3">선택</span></label>
        <Textarea id="checkin-note" value={note} onChange={(_, data) => { setNote(data.value); setSaved(null); setSaveError(""); }}
          disabled={isPending} aria-describedby={saveError ? "checkin-note-error" : undefined} placeholder="대화 내용이나 후속 요청을 남겨 주세요."
          resize="vertical" className="w-full !bg-white" textarea={{ className: "min-h-24 text-base" }} />
        <Checkbox className="min-h-11" checked={followUp} disabled={isPending} onChange={(_, data) => setFollowUp(data.checked === true)}
          label="후속 연락을 약속했습니다" />
        {followUp && <p className="ml-9 text-xs text-ink-3">저장하면 확인한 연락 요청으로 영업에 전달합니다.</p>}
        {saveError && <p id="checkin-note-error" role="alert" className="mt-3 text-sm font-medium text-bad">{saveError}</p>}
        <div className="mt-3 grid sm:flex sm:justify-end">
          <Button type="submit" appearance={note.trim() ? "primary" : "secondary"} size="large" className="min-h-11" disabled={isPending || !note.trim()}>
            {isPending ? "저장 중" : "메모 저장"}
          </Button>
        </div>
        {saved && (
          <div className="mt-3">
            <p role="status" className="text-sm font-medium text-good">
              {saved.confirmation_status === "pending" ? "메모를 저장했습니다. 현장 메모에서 연락 요청을 확인해 주세요."
                : saved.lead_result === "follow_up" ? "메모를 저장하고 추가 연락 작업을 만들었습니다."
                  : saved.lead_result === "updated" ? "메모를 저장하고 기존 리드에 새 요청을 반영했습니다."
                    : saved.handed_off ? "메모를 저장하고 리드 목록에 추가했습니다." : "메모를 저장했습니다."}
            </p>
            <DetectedRequest kind={saved.detected} evidence={saved.evidence} promised={saved.follow_up_promised} />
            {saved.confirmation_status === "pending" && <Link to={`/onsite?event=${encodeURIComponent(eventId)}&tab=notes`}
              className="inline-flex min-h-11 items-center text-sm font-medium text-info hover:underline">확인할 현장 요청 보기</Link>}
          </div>
        )}
      </form>
      {result.notes.length > 0 && (
        <details className="mt-4 border-t border-line text-sm">
          <summary className="w-fit cursor-pointer py-3 font-medium text-ink-2">이전 현장 메모 {result.notes.length}건</summary>
          <ul aria-label="최근 현장 메모" className="divide-y divide-line">
            {result.notes.slice(0, 2).map((item, index) => <li key={index} className="break-words py-2 text-ink-2"><span className="font-medium">{item.staff} · {item.created_at.slice(5, 10).replace("-", ".")}</span> {item.note}</li>)}
          </ul>
        </details>
      )}
      <Dialog open={discardOpen} onOpenChange={(_, data) => setDiscardOpen(data.open)}>
        <DialogSurface>
          <DialogBody>
            <DialogTitle>작성 중인 메모가 있습니다</DialogTitle>
            <DialogContent>다음 참가자로 이동하면 현재 메모와 후속 연락 표시가 지워집니다.</DialogContent>
            <DialogActions>
              <Button type="button" appearance="primary" onClick={() => setDiscardOpen(false)}>계속 작성</Button>
              <Button type="button" appearance="secondary" onClick={onReset}>메모를 지우고 이동</Button>
            </DialogActions>
          </DialogBody>
        </DialogSurface>
      </Dialog>
    </div>
  );
}
