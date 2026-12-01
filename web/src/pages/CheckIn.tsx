import { useCallback, useEffect, useRef, useState } from "react";
import { Link, useParams } from "react-router-dom";
import clsx from "clsx";
import { ArrowLeft, Camera, CameraOff, CheckCircle2, Clock3, QrCode, RotateCcw, StickyNote } from "lucide-react";
import { useAction, useApi } from "../lib/api";
import { DetectedRequest, type DetectedRequestKind } from "../components/DetectedRequest";

interface Result {
  first_check_in: boolean;
  registration: { token: string; name: string; company: string; title: string | null; email: string; checked_in_at: string; question: string | null };
  role_label: string; prior_events: string[]; interests: string[];
  notes: { note: string; staff: string; follow_up: boolean; created_at: string }[];
}

type EventCounts = { id: string; name: string; registered: number; checked_in: number };
type SavedNote = { handed_off: boolean; detected?: DetectedRequestKind | null; evidence?: string | null };
type QRDetector = new (options: { formats: string[] }) => {
  detect: (video: HTMLVideoElement) => Promise<{ rawValue: string }[]>;
};

function checkInErrorMessage(error: unknown, source: "manual" | "camera") {
  if (error instanceof TypeError) return "연결을 확인한 뒤 다시 시도해 주세요.";
  if (error instanceof Error && error.message === "이 행사의 신청 정보를 찾지 못했습니다.") {
    return source === "manual" ? "이 행사의 입장 코드를 다시 확인해 주세요." : "이 행사의 입장권을 비추거나 입장 코드를 입력해 주세요.";
  }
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
  const { data: events } = useApi<EventCounts[]>("/api/onsite", false);
  const { mutateAsync: checkIn, isPending } = useAction<{ code: string }>();
  const counts = events?.find((event) => event.id === eventId);
  const videoRef = useRef<HTMLVideoElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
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
    requestAnimationFrame(() => inputRef.current?.focus());
  }

  return (
    <div className="min-h-screen bg-canvas text-ink">
      <header className="border-b border-line bg-white">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-3 px-4 py-3 sm:px-6 lg:px-8">
          <Link to={eventId ? `/onsite?${new URLSearchParams({ event: eventId })}` : "/onsite"}
            className="btn-ghost min-h-11 gap-2 whitespace-nowrap px-2 text-sm">
            <ArrowLeft size={16} aria-hidden="true" />현장 운영
          </Link>
          {counts && (
            <div className="flex items-baseline gap-2 rounded-lg border border-line px-3 py-2 text-sm text-ink-2">
              <span className="font-semibold">입장</span>
              <span className="font-semibold tabular-nums text-ink">{counts.checked_in}<span className="font-normal text-ink-2"> / {counts.registered}명</span></span>
            </div>
          )}
        </div>
      </header>

      <main className="mx-auto max-w-6xl px-4 py-6 sm:px-6 lg:px-8">
        <div className="mb-5">
          <h1 className="text-2xl font-semibold leading-tight text-ink sm:text-[28px]">입구 체크인</h1>
          {(counts?.name || eventId) && <p className="mt-1 text-sm text-ink-2">{counts?.name || eventId}</p>}
        </div>

        <div className="grid min-w-0 items-start gap-4 md:landscape:grid-cols-[minmax(0,1fr)_minmax(0,1.1fr)] lg:grid-cols-[minmax(0,1fr)_minmax(0,1.1fr)]">
          <section className="card min-w-0 p-4 sm:p-5" aria-labelledby="checkin-entry-heading">
            <h2 id="checkin-entry-heading" className="mb-4 text-base font-semibold">참가자 확인</h2>
            <form noValidate onSubmit={(event) => { event.preventDefault(); void submit(code, "manual"); }} aria-busy={isPending}>
              <label htmlFor="checkin-code" className="block text-sm font-semibold">입장 코드</label>
              <p id="checkin-code-hint" className="mt-1 text-sm text-ink-2">입장권에 적힌 6자리 코드를 입력하세요.</p>
              <div className="mt-2 flex items-start gap-2">
                <input id="checkin-code" ref={inputRef} value={code} onChange={(event) => { setCode(event.target.value.toUpperCase()); setInputError(""); }}
                  autoComplete="off" autoCapitalize="characters" spellCheck={false} placeholder="입장 코드 6자리" maxLength={40}
                  readOnly={isPending} disabled={Boolean(result)}
                  aria-invalid={Boolean(inputError)} aria-describedby={`checkin-code-hint${inputError ? " checkin-code-error" : ""}`}
                  className={clsx("input min-h-11 min-w-0 flex-1 px-3 text-[16px] tracking-[0.14em] tabular-nums placeholder:tracking-normal placeholder:text-ink-2", inputError && "border-bad")} />
                <button type="submit" disabled={isPending || Boolean(result)} className="btn-primary min-h-11 min-w-[68px] px-4 text-sm">{isPending ? "확인 중" : "확인"}</button>
              </div>
              {inputError && <p id="checkin-code-error" role="alert" className="mt-2 text-sm font-medium text-bad">{inputError}</p>}
            </form>

            <div className="mt-5 border-t border-line pt-4">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="min-w-0">
                  <h3 className="flex items-center gap-2 text-sm font-semibold"><QrCode size={16} aria-hidden="true" />QR 스캔</h3>
                  <p className="mt-1 text-sm text-ink-2">{cameraSupported ? "카메라에 입장권 QR을 비춰 주세요." : "이 브라우저에서는 위의 입장 코드를 사용하세요."}</p>
                </div>
                {cameraSupported && (
                  <button type="button" aria-expanded={camera} aria-controls="checkin-camera" className="btn-secondary min-h-11 gap-2 px-3 text-sm"
                    onClick={() => { setCameraError(""); setCamera((open) => !open); }}>
                    {camera ? <><CameraOff size={16} aria-hidden="true" />카메라 끄기</> : <><Camera size={16} aria-hidden="true" />카메라 켜기</>}
                  </button>
                )}
              </div>
              <div id="checkin-camera" hidden={!camera} className="relative mt-3 aspect-video max-h-72 overflow-hidden rounded-lg bg-night">
                {camera && <video ref={videoRef} aria-label="QR 스캔 카메라 미리보기" className="h-full w-full object-cover" muted playsInline />}
                <div aria-hidden="true" className="pointer-events-none absolute inset-0 grid place-items-center">
                  <span className="block aspect-square w-[38%] max-w-36 rounded-lg border-2 border-white/80" />
                </div>
              </div>
              {camera && result && <p role="status" className="mt-2 text-sm text-ink-2">다음 참가자를 선택하면 스캔을 계속합니다.</p>}
              {cameraError && <p role="alert" className="mt-2 text-sm font-medium text-bad">{cameraError}</p>}
            </div>
          </section>

          <section className="card min-w-0 p-4 sm:p-5" aria-labelledby="checkin-result-heading">
            <h2 id="checkin-result-heading" className="mb-4 text-base font-semibold">참가자 정보</h2>
            {result ? (
              <Attendee key={result.registration.token + result.notes.length} result={result} eventId={eventId} onReset={nextAttendee} />
            ) : (
              <div className="rounded-lg border border-dashed border-line-strong px-4 py-6 text-sm text-ink-2">
                QR을 스캔하거나 입장 코드를 확인하면 정보를 볼 수 있습니다.
              </div>
            )}
          </section>
        </div>
      </main>
    </div>
  );
}

function Attendee({ result, eventId, onReset }: { result: Result; eventId: string; onReset: () => void }) {
  const r = result.registration;
  const [note, setNote] = useState("");
  const [followUp, setFollowUp] = useState(false);
  const [saved, setSaved] = useState<SavedNote | null>(null);
  const [saveError, setSaveError] = useState("");
  const { mutateAsync: saveNote, isPending } = useAction<{ email: string; note: string; follow_up: boolean }>();
  const saving = useRef(false);
  const statusRef = useRef<HTMLDivElement>(null);
  const StatusIcon = result.first_check_in ? CheckCircle2 : Clock3;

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
      <div ref={statusRef} role="status" tabIndex={-1} className={clsx("flex items-center gap-2 rounded-lg px-3 py-3 text-sm font-semibold",
        result.first_check_in ? "bg-good-bg text-good" : "bg-warn-bg text-warn")}>
        <StatusIcon size={16} aria-hidden="true" className="shrink-0" />
        <span>{result.first_check_in ? "입장 확인" : "이미 입장한 참가자입니다"}</span>
        <span className="ml-auto shrink-0 font-normal tabular-nums">{r.checked_in_at?.slice(11, 16)}</span>
      </div>
      <div className="mt-4">
        <h3 className="break-words text-[24px] font-semibold leading-tight">{r.name}</h3>
        <p className="mt-1 break-words text-sm text-ink-2">{r.company}{r.title ? ` · ${r.title}` : ""} · {result.role_label}</p>
      </div>
      <dl className="mt-4 space-y-2 text-sm">
        <div className="grid grid-cols-[64px_minmax(0,1fr)] gap-3"><dt className="text-ink-2">이전 참석</dt><dd>{result.prior_events.length ? result.prior_events.join(", ") : "처음 오셨습니다"}</dd></div>
        {result.interests.length > 0 && <div className="grid grid-cols-[64px_minmax(0,1fr)] gap-3"><dt className="text-ink-2">관심 주제</dt><dd>{result.interests.join(", ")}</dd></div>}
        {r.question && <div className="grid grid-cols-[64px_minmax(0,1fr)] gap-3"><dt className="text-ink-2">사전 질문</dt><dd className="break-words">{r.question}</dd></div>}
      </dl>

      <form className="mt-5 border-t border-line pt-4" onSubmit={(event) => { event.preventDefault(); void save(); }} aria-busy={isPending}>
        <label htmlFor="checkin-note" className="mb-2 flex items-center gap-2 text-sm font-semibold"><StickyNote size={16} aria-hidden="true" />메모 (선택)</label>
        <textarea id="checkin-note" value={note} onChange={(event) => { setNote(event.target.value); setSaved(null); setSaveError(""); }}
          disabled={isPending} aria-describedby={saveError ? "checkin-note-error" : undefined} placeholder="대화 내용이나 후속 요청을 남겨 주세요."
          className="input min-h-24 w-full resize-y px-3 py-2.5 text-[16px]" />
        <label className="mt-1 flex min-h-11 cursor-pointer select-none items-center gap-2 text-sm">
          <input type="checkbox" checked={followUp} disabled={isPending} onChange={(event) => setFollowUp(event.target.checked)} className="h-4 w-4 shrink-0 accent-brand" />
          <span>후속 연락을 약속했습니다<span className="block text-xs text-ink-2 sm:ml-2 sm:inline">영업 담당에게 전달합니다.</span></span>
        </label>
        {result.notes.length > 0 && (
          <ul className="mt-3 space-y-2">
            {result.notes.slice(0, 2).map((item, index) => <li key={index} className="break-words rounded-md bg-canvas px-3 py-2 text-sm text-ink-2"><span className="font-medium">{item.staff} · {item.created_at.slice(5, 10).replace("-", ".")}</span> {item.note}</li>)}
          </ul>
        )}
        {saved && (
          <div role="status" className="mt-3">
            <p className="text-sm font-medium text-good">{saved.handed_off ? "메모를 저장하고 리드 목록에 추가했습니다." : "메모를 저장했습니다."}</p>
            <DetectedRequest kind={saved.detected} evidence={saved.evidence} />
          </div>
        )}
        {saveError && <p id="checkin-note-error" role="alert" className="mt-3 text-sm font-medium text-bad">{saveError}</p>}
        <div className="mt-4 grid grid-cols-2 gap-2">
          <button type="button" onClick={() => {
            if ((!note.trim() && !followUp) || window.confirm("저장하지 않은 메모를 지우고 다음 참가자로 이동할까요?")) onReset();
          }} disabled={isPending} className="btn-secondary min-h-11 gap-2 px-2"><RotateCcw size={16} aria-hidden="true" />다음 참가자</button>
          <button type="submit" disabled={isPending || !note.trim()} className="btn-primary min-h-11 px-2">{isPending ? "저장 중" : "메모 저장"}</button>
        </div>
      </form>
    </div>
  );
}
