import { useEffect, useState } from "react";
import { useParams } from "react-router-dom";
import { Loader2 } from "lucide-react";
import { eventTimeRange, type EventTimes } from "../lib/schedule";

interface Reg { name: string; company: string; code: string; qr_svg: string; event: EventTimes & { id: string; name: string; date: string } }

/** 입장 QR. 기존 신청 시스템이 참가 확정 메일에 이 페이지(또는 QR 이미지)를 넣습니다. */
export default function Ticket() {
  const { token = "" } = useParams();
  return <TicketContent key={token} token={token} />;
}

function TicketContent({ token }: { token: string }) {
  const [reg, setReg] = useState<Reg | null>(null);
  const [error, setError] = useState("");
  useEffect(() => {
    const controller = new AbortController();
    async function loadTicket() {
      try {
        const response = await fetch(`/api/registrations/${encodeURIComponent(token)}`, { signal: controller.signal });
        if (response.status === 404) { setError("참가 확정 메일에서 입장권 링크를 다시 확인해 주세요."); return; }
        if (!response.ok) throw new Error();
        setReg(await response.json());
      } catch {
        if (!controller.signal.aborted) setError("잠시 후 다시 열거나 행사 담당자에게 문의해 주세요.");
      }
    }
    void loadTicket();
    return () => controller.abort();
  }, [token]);
  const eventTime = eventTimeRange(reg?.event.start_time, reg?.event.end_time);

  return (
    <div className="min-h-screen bg-canvas">
      <header className="border-b border-line bg-white px-4 sm:px-6">
        <div className="mx-auto flex min-h-14 max-w-[32rem] items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <img src="/ieum-mark.svg" alt="" width={28} height={28} className="shrink-0" />
            <span className="text-sm font-semibold">이음러닝</span>
          </div>
          <span className="text-sm text-ink-2">입장권</span>
        </div>
      </header>
      <main className="mx-auto max-w-[32rem] px-4 py-6 sm:px-6 sm:py-10">
        {error ? <section className="border-y border-line p-5 sm:p-8" role="alert">
          <h1 className="section-title">입장권을 열 수 없습니다</h1>
          <p className="mt-2 text-sm text-ink-2">{error}</p>
        </section> : !reg ? <div role="status" className="flex items-center justify-center gap-2 py-20 text-sm text-ink-3">
          <Loader2 aria-hidden="true" className="animate-spin" size={18} />입장권을 불러오는 중
        </div> : (
          <article className="border border-line-strong border-t-2 border-t-brand bg-white" aria-labelledby="ticket-event-heading">
            <div className="border-b border-line px-4 py-4 sm:px-8 sm:py-5">
              <h1 id="ticket-event-heading" className="section-title break-keep [overflow-wrap:anywhere]">{reg.event.name}</h1>
              <p className="num mt-1 flex flex-wrap items-baseline gap-x-3 text-sm text-ink-2">
                <time dateTime={reg.event.date}>{reg.event.date.replace(/-/g, ".")}</time>
                {eventTime && <span>{eventTime} <span className="text-xs">한국 시간</span></span>}
              </p>
              <p className="mt-3 break-keep text-base font-semibold [overflow-wrap:anywhere]">{reg.name}</p>
              {reg.company && <p className="break-keep text-sm text-ink-2 [overflow-wrap:anywhere]">{reg.company}</p>}
            </div>
            <figure className="px-4 pb-4 pt-3 text-center sm:px-8 sm:pb-5">
              <div className="mx-auto flex w-fit max-w-full justify-center bg-white p-3">
                <img alt="입장 QR 코드" className="h-auto max-w-full" src={`data:image/svg+xml,${encodeURIComponent(reg.qr_svg)}`} />
              </div>
              <figcaption className="text-sm text-ink-2">입구에서 이 QR을 보여 주세요.</figcaption>
            </figure>
            <div className="border-t border-dashed border-line-strong px-4 py-4 sm:px-8 sm:py-5">
              <dl className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
                <dt className="text-sm font-medium text-ink-2">입장 코드</dt>
                <dd className="num min-w-0 break-all text-2xl font-semibold tracking-[0.2em]">{reg.code}</dd>
              </dl>
              <p className="mt-2 break-keep text-sm text-ink-2">스캔이 되지 않으면 이 코드를 알려 주세요.</p>
            </div>
          </article>
        )}
      </main>
    </div>
  );
}
