import { useState } from "react";
import { Button, Table, TableBody, TableCell, TableHeader, TableHeaderCell, TableRow, tokens } from "@fluentui/react-components";
import { ChevronRight } from "lucide-react";
import { Link, useLocation, useSearchParams } from "react-router-dom";
import { useApi, useAsOf, type Account, type EventRow, type Health, type Kpis, type Stage } from "../lib/api";
import { graphHref } from "../lib/ontologyNavigation";
import EventFlowContext from "../components/EventFlowContext";
import { AttendanceStages, EventMix, GoalComparison, StackBar } from "../components/charts";
import { Empty, ErrorNote, Loading, PageHeader, fmtDate, formatGoalPct, pct, TableScroll } from "../components/ui";

interface Data { kpis: Kpis; events: EventRow[]; lifecycle: Stage[]; health: Health | null; accounts: Account[]; lead_sla_days: number;
  as_of: string; selected_event: { event_id: string; name: string; date: string } | null;
  segments: { sectors: { sector: string; contacts: number; leads: number }[]; stages: { stage: string; contacts: number }[] } }

const stageColors: Record<string, string> = {
  결정: tokens.colorBrandBackground,
  검토: tokens.colorPaletteTealBorderActive,
  인지: tokens.colorNeutralForeground3,
};

export default function Analytics() {
  const [params] = useSearchParams();
  const location = useLocation();
  const { asOf } = useAsOf();
  const event = params.get("event");
  const path = event ? `/api/analytics?event=${encodeURIComponent(event)}` : "/api/analytics";
  const { data, error, isLoading } = useApi<Data>(path);
  if (isLoading) return <Loading />;
  if (error || !data) return <>
    <PageHeader title="분석" actions={event && <Link to="/analytics" className="btn-secondary">전체 행사 분석</Link>} />
    <ErrorNote error={error} />
  </>;
  const { kpis, events, health, selected_event: selected } = data;
  const rel = kpis.relevance;
  const ns = kpis.north_star;
  const speed = kpis.speed;
  const nsPct = ns.base > 0 ? 100 * ns.value / ns.base : null;
  const relPct = rel.total > 0 ? 100 * rel.explicit / rel.total : null;
  const leads = kpis.leads;
  const work = kpis.lead_work;
  const leadAccounts = data.accounts.filter((account) => account.qualified > 0).slice(0, 8);
  const maxContacts = Math.max(1, ...data.segments.sectors.map((sector) => sector.contacts));
  const stageTotal = data.segments.stages.reduce((total, stage) => total + stage.contacts, 0);
  const openOverdue = work?.overdue_open ?? leads.overdue;
  const overdueHref = selected ? `/leads?event=${encodeURIComponent(selected.event_id)}&view=overdue` : "/leads?view=overdue";

  return (
    <>
      {selected && <EventFlowContext eventId={selected.event_id} eventName={selected.name} eventDate={selected.date} step="성과 분석" anchor="results" />}
      <PageHeader title={selected ? "행사 성과" : "분석"} description={!selected && <>집계 기준일 <time dateTime={data.as_of ?? asOf}>{fmtDate(data.as_of ?? asOf, true)}</time></>}
        actions={<>
          {openOverdue > 0 && <Link to={overdueHref} className="btn-secondary">
            기한이 지난 연락 <span className="num">{openOverdue}건</span>
          </Link>}
          <Link to={graphHref({ from: location.pathname + location.search })} className="btn-ghost">관계·온톨로지</Link>
          <Link to="/content?tab=planning" className="btn-ghost">콘텐츠 기획</Link>
          {selected && <Link to="/analytics" className="btn-secondary">전체 행사 분석</Link>}
        </>} />

      {selected && !events.length ? (
        <Empty title="기준일까지 열린 행사가 아닙니다">
          행사일 {fmtDate(selected.date, true)}부터 성과를 확인할 수 있습니다.
        </Empty>
      ) : <>

      <section className="mb-8 min-w-0 border-t border-line-strong pt-4" aria-labelledby="performance-summary-title">
        <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
          <h2 id="performance-summary-title" className="section-title">목표 대비 성과</h2>
          <p className="text-xs text-ink-2">메일 발송은 데모 기록</p>
        </div>
        <dl className="mb-3 mt-4 grid divide-y divide-line md:grid-cols-[minmax(0,1.2fr)_minmax(0,1fr)_minmax(0,1fr)] md:divide-x md:divide-y-0">
          <SummaryMetric label={ns.label} value={nsPct === null ? "—" : formatGoalPct(nsPct, ns.target_pct)}
            detail={ns.base ? `참석 ${ns.base}건 중 ${ns.value}건` : "집계할 참석 기록 없음"} target={`${ns.target_pct}%`}
            comparison={nsPct === null ? undefined : { value: nsPct, target: ns.target_pct }} emphasize />
          <SummaryMetric label="첫 연락 일정 준수" value={speed.events ? `${speed.on_target}/${speed.events}` : "—"}
            unit={speed.events ? "개 행사" : undefined}
            detail={speed.median_days == null ? "첫 연락 일정 기록 없음" : `일정 중앙값 D+${speed.median_days}`}
            target={`D+${speed.target_days} 이내`} />
          <SummaryMetric label="맞춤 메일 기록 비율" value={relPct === null ? "—" : formatGoalPct(relPct, rel.target_pct)}
            detail={rel.total ? `전체 ${rel.total}통 중 ${rel.explicit}통` : "집계할 발송 기록 없음"} target={`${rel.target_pct}%`}
            comparison={relPct === null ? undefined : { value: relPct, target: rel.target_pct }} />
        </dl>
        <dl className="grid gap-x-6 divide-y divide-line border-y border-line sm:grid-cols-2 sm:divide-y-0">
          <div className="flex min-w-0 flex-wrap items-baseline gap-x-3 gap-y-1 py-3">
            <dt className="text-sm text-ink-2">글 발송 기록</dt>
            <dd className="flex flex-wrap items-baseline gap-x-2 gap-y-1">
              <span className="num font-semibold">{kpis.reach.articles_delivered}건</span>
              <span className="num text-xs text-ink-2">기록 대상 {kpis.reach.contacts_reached}명</span>
            </dd>
          </div>
          <div className="flex min-w-0 flex-wrap items-baseline gap-x-3 gap-y-1 py-3">
            <dt className="text-sm text-ink-2">{selected ? "이 행사에서 최초 영업 전달" : "영업 전달"}</dt>
            <dd className="flex flex-wrap items-baseline gap-x-2 gap-y-1">
              <span className="num font-semibold">{kpis.leads.total}명</span>
              <span className="num text-xs text-ink-2">요청 {kpis.leads.triggers} · MQL {kpis.leads.mql}</span>
            </dd>
          </div>
        </dl>
        <div className="flex flex-wrap items-start justify-between gap-x-3">
          <details className="min-w-0 text-xs text-ink-2">
            <summary className="w-fit min-h-11 cursor-pointer py-3 font-medium text-info hover:underline">집계 기준 보기</summary>
            <ul className="max-w-[76ch] space-y-1.5 pb-2 leading-5">
              <li>맞춤 감사 메일은 행사 후 이틀 이상 지난 참석 건 중 D+2 이내에 발송 기록이 남은 건을 셉니다.</li>
              <li>첫 연락 일정은 일정이 정해졌거나 기한이 지난 행사를 셉니다.</li>
              <li>맞춤 메일 비율은 전체 발송 기록에서 본인 신호에 맞춘 메일의 비율입니다.</li>
            </ul>
          </details>
        </div>
      </section>

      <div className="mb-8 grid min-w-0 grid-cols-1 items-start gap-7 min-[1100px]:grid-cols-[minmax(0,1.4fr)_minmax(18rem,1fr)] min-[1100px]:gap-8">
        <MessageMix events={events} scoped={Boolean(selected)} />
        <LeadOutcomes kpis={kpis} slaDays={data.lead_sla_days} />
      </div>

      <EventPerformance events={events} scoped={Boolean(selected)} />

      <Lifecycle stages={data.lifecycle} scoped={Boolean(selected)} />

      {!selected && health && <details className="min-w-0 border-y border-line">
        <summary className="w-fit min-h-11 cursor-pointer py-3 text-base font-semibold hover:text-info">분포와 데이터 품질</summary>
        <div className="grid min-w-0 grid-cols-1 items-start gap-8 pb-3 pt-5 min-[1100px]:grid-cols-2">
          <section aria-labelledby="sector-summary-title">
            <h2 className="section-title" id="sector-summary-title">업종군별 참석자와 리드</h2>
            <p className="mb-3 mt-1 text-sm text-ink-2">참석자의 회사명으로 업종군을 추정합니다.</p>
            <TableScroll label="업종군별 참석자와 리드 표" className="border-t border-line">
            <table className="w-full table-fixed [&_.td]:px-2 sm:[&_.td]:px-4 [&_.th]:px-2 sm:[&_.th]:px-4">
              <thead><tr><th scope="col" className="th w-[31%]">업종군</th><th scope="col" className="th w-[30%]">참석자</th><th scope="col" className="th w-[15%] text-right">리드</th><th scope="col" className="th text-right">리드 비율</th></tr></thead>
              <tbody>{data.segments.sectors.map((r) => (
                  <tr key={r.sector}><th scope="row" className="td whitespace-normal break-words text-left font-medium">{r.sector}</th>
                    <td className="td"><div className="flex items-center gap-2"><div className="min-w-0 flex-1"><div aria-hidden="true" className="h-1.5 bg-brand" style={{ width: `${(r.contacts / maxContacts) * 100}%` }} /></div><span className="num shrink-0 text-xs text-ink-2">{r.contacts}</span></div></td>
                    <td className="td text-right num">{r.leads}</td><td className="td text-right num">{formatPercentage(r.leads, r.contacts)}</td></tr>
              ))}</tbody>
            </table>
            </TableScroll>
          </section>
          <section aria-labelledby="buying-stages-title">
            <h2 className="section-title" id="buying-stages-title">구매 단계 분포</h2>
            <p className="mb-3 mt-1 text-sm text-ink-2">참석자의 사전 질문으로 추정한 단계입니다.</p>
            <div className="space-y-3 border-t border-line pt-3">
              {data.segments.stages.map((r) => (
                  <div key={r.stage} className="grid grid-cols-[minmax(4rem,0.8fr)_minmax(0,1fr)_auto] items-center gap-2 sm:grid-cols-[minmax(5rem,0.65fr)_minmax(0,1fr)_auto] sm:gap-3">
                    <span className="break-words text-sm text-ink-2">{r.stage}</span>
                    <div className="h-3 overflow-hidden bg-line" aria-hidden="true"><div className="h-full"
                      style={{ width: `${stageTotal > 0 ? (r.contacts / stageTotal) * 100 : 0}%`, background: stageColors[r.stage] ?? tokens.colorNeutralStroke1 }} /></div>
                    <span className="num text-right text-xs">{r.contacts}명 <span className="text-ink-2">{formatPercentage(r.contacts, stageTotal)}</span></span>
                  </div>
              ))}
            </div>
            <p className="mt-4 max-w-[62ch] text-sm leading-relaxed text-ink-2">‘판단 근거 없음’에는 구매 단계로 분류된 질문이 없는 참석자가 포함됩니다. 구매 단계는 리드 점수와 별도로 집계합니다.</p>
          </section>

          <section aria-labelledby="qualified-accounts-title">
            <h2 className="section-title" id="qualified-accounts-title">리드 기준을 충족한 계정</h2>
            <p className="mb-3 mt-1 text-sm text-ink-2">같은 회사에서 2명 이상 참석한 계정 중 상위</p>
            {leadAccounts.length === 0 ? <Empty title="표시할 계정이 없습니다" /> : <TableScroll label="리드 기준을 충족한 계정 표" className="border-t border-line">
            <table className="w-full table-fixed [&_.td]:px-2 sm:[&_.td]:px-4 [&_.th]:px-2 sm:[&_.th]:px-4">
              <thead><tr><th scope="col" className="th">계정</th><th scope="col" className="th w-[17%] whitespace-normal text-right">참석자</th><th scope="col" className="th w-[15%] whitespace-normal text-right">참석 횟수</th><th scope="col" className="th w-[21%] whitespace-normal text-right">최고 점수</th><th scope="col" className="th w-[15%] text-right">리드</th></tr></thead>
              <tbody>{leadAccounts.map((a) => (
                <tr key={a.key}><th scope="row" className="td whitespace-normal break-words text-left font-medium">{a.account}</th><td className="td text-right num">{a.contacts}</td>
                  <td className="td text-right num">{a.attendances}</td><td className="td text-right num">{a.max_score}</td><td className="td text-right num">{a.qualified}</td></tr>))}</tbody>
            </table>
            </TableScroll>}
          </section>
          <section aria-labelledby="data-quality-title">
            <h2 className="section-title" id="data-quality-title">전체 데이터 품질</h2>
            <p className="mb-3 mt-1 text-sm text-ink-2">현재 불러온 원본 전체를 집계합니다.</p>
            <dl className="divide-y divide-line border-t border-line">
              {[
                ["명단 형식", `${health.schemas}종 자동 정규화`, ""],
                ["연락처", `${health.contacts}명`, `신청 ${health.registrations}건 · 중복 ${health.duplicates_merged}건 통합`],
                ["회사명 표기", `${health.company_variants_merged}건 통합`, `${health.companies}개 회사`],
                ["설문 식별률", health.survey_total ? `${pct(health.survey_identified, health.survey_total)}%` : "—", `목표 ${health.survey_target_pct}%`],
              ].map(([k, v, s]) => (
                <div key={k} className="grid gap-1 py-3 sm:grid-cols-[minmax(0,1fr)_minmax(0,2fr)] sm:gap-3">
                  <dt className="text-sm text-ink-2">{k}</dt>
                  <dd className="min-w-0 text-sm"><span className="num font-medium text-ink">{v}</span>{s && <p className="mt-0.5 text-xs text-ink-2">{s}</p>}</dd>
                </div>
              ))}
            </dl>
          </section>
        </div>
      </details>}
      </>}
    </>
  );
}

function SummaryMetric({ label, value, unit, detail, target, comparison, emphasize = false }: {
  label: string; value: string; unit?: string; detail: string; target: string;
  comparison?: { value: number; target: number }; emphasize?: boolean;
}) {
  return (
    <div className={`min-w-0 py-3 ${emphasize ? "border-s-2 border-brand ps-3 pe-3 md:pe-5" : "md:px-4"}`}>
      <dt className="text-sm font-medium leading-5 text-ink-2">{label}</dt>
      <dd className="mt-2 space-y-1">
        <p className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5">
          <span className={`num font-semibold tracking-tight ${emphasize ? "text-[clamp(2.5rem,4vw,3.5rem)] leading-none text-brand" : "text-3xl leading-none text-ink"}`}>{value}</span>
          {unit && <span className="text-sm text-ink-2">{unit}</span>}
          <span className="num text-xs text-ink-2">목표 {target}</span>
        </p>
        <p className="num text-xs leading-5 text-ink-2">{detail}</p>
        {comparison && <GoalComparison {...comparison} />}
      </dd>
    </div>
  );
}

function MessageMix({ events, scoped }: { events: EventRow[]; scoped: boolean }) {
  const [expanded, setExpanded] = useState(false);
  const preview = 4;
  const hasMore = !scoped && events.length > preview;
  const newest = [...events].sort((a, b) => b.date.localeCompare(a.date));
  return (
    <section aria-labelledby="message-mix-title" className="min-w-0 border-t border-line-strong pt-3">
      <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
        <h2 id="message-mix-title" className="section-title">{scoped ? "발송 기록 구성" : "행사별 발송 기록 구성"}</h2>
        {hasMore && !expanded && <span className="text-xs text-ink-2">최근 {preview}개 행사</span>}
      </div>
      <p className="mt-1 border-b border-line pb-3 text-sm leading-5 text-ink-2">{scoped ? "이 행사의 전체 발송 기록 중 유형별 비중" : "각 행사의 전체 발송 기록 중 유형별 비중"}</p>
      <div id="message-mix-rows" className={hasMore && !expanded ? "mt-4 [&>ul>li:nth-child(n+5)]:hidden" : "mt-4"}>
        {newest.length ? <EventMix rows={newest.map((event) => ({ id: event.event_id, label: event.name, sub: `${fmtDate(event.date)} · ${event.type}`, mix: event.mix }))} /> : <Empty title="집계할 행사가 없습니다" />}
      </div>
      {hasMore && (
        <Button type="button" appearance="subtle" aria-expanded={expanded} aria-controls="message-mix-rows"
          className="mt-2 !min-h-11 !px-0 !text-info" onClick={() => setExpanded((open) => !open)}>
          {expanded ? `최근 ${preview}개 행사만 보기` : `전체 발송 구성 보기 · ${events.length}개 행사`}
        </Button>
      )}
    </section>
  );
}

function LeadOutcomes({ kpis, slaDays }: { kpis: Kpis; slaDays: number }) {
  const { lead_work: work, leads } = kpis;
  const base = work?.elapsed ?? leads.closed;
  const onTime = work?.on_time ?? leads.sla_met;
  const late = work?.contacted_late ?? leads.closed - leads.sla_met;
  const overdue = work?.overdue_open ?? leads.overdue;
  const simulated = work?.simulated ?? leads.simulated;
  const measurable = work && base > 0 && onTime + late + overdue === base;
  return (
    <section aria-labelledby="lead-sla-title" className="min-w-0 border-t border-line-strong pt-3">
      <h2 id="lead-sla-title" className="section-title">영업 연락 기한 준수</h2>
      <p className="mt-1 text-sm leading-5 text-ink-2">{work ? `업무 전달 후 ${slaDays}일 이내 · 기한이 지난 업무 기준` :
        `최초 전달 후 ${slaDays}일 이내 · 연락 완료 기록 기준`}</p>
      <p className="num mb-4 mt-4 flex flex-wrap items-baseline gap-x-3 gap-y-1 text-3xl font-semibold leading-none tracking-tight text-ink">
        {formatPercentage(onTime, base)}
        <span className="text-sm font-normal text-ink-2">
          {base > 0 ? `${base}건 중 ${onTime}건` : work ? "기한이 지난 업무 없음" : "아직 연락 완료 기록 없음"}
        </span>
      </p>
      {measurable && <div className="mb-3">
        <StackBar unit="건" parts={[
          { label: "기한 내 연락", value: onTime, color: tokens.colorBrandBackground },
          { label: "기한 넘겨 연락", value: late, color: tokens.colorNeutralForeground3 },
          { label: "기한 초과 미연락", value: overdue, color: tokens.colorPaletteRedBorderActive },
        ]} />
      </div>}
      <dl className="divide-y divide-line border-t border-line">
        {!measurable && <>
          <div className="flex items-baseline justify-between gap-2 py-2 text-sm"><dt className="text-ink-2">기한을 넘겨 연락</dt><dd className="num shrink-0 font-medium">{late}건</dd></div>
          <div className="flex items-baseline justify-between gap-2 py-2 text-sm"><dt className="text-ink-2">미연락 · 기한 초과</dt><dd className="num shrink-0 font-medium">{overdue}건</dd></div>
        </>}
        <div className="flex items-baseline justify-between gap-2 py-2 text-sm"><dt className="text-ink-2">미연락 · 기준일 또는 이후 마감</dt><dd className="num shrink-0 font-medium">{work?.upcoming_open ?? leads.open - leads.overdue}건</dd></div>
        {work && <div className="flex items-baseline justify-between gap-2 py-2 text-sm"><dt className="text-ink-2">미팅 일정 확정 기록</dt><dd className="num shrink-0 font-medium">{work.meetings_scheduled}건</dd></div>}
        {simulated > 0 && <div className="flex items-baseline justify-between gap-2 py-2 text-xs text-ink-2"><dt>데모 가정 · 집계 제외</dt><dd className="num shrink-0">{simulated}건</dd></div>}
      </dl>
    </section>
  );
}

function Lifecycle({ stages, scoped }: { stages: Stage[]; scoped: boolean }) {
  const people = stages.filter((stage) => ["attendee", "engaged", "mql"].includes(stage.key));
  const handoffs = stages.filter((stage) => ["handoff", "contacted"].includes(stage.key));
  return (
    <section className="mb-8 min-w-0 border-t border-line-strong pt-3" aria-labelledby="event-lifecycle-title">
      <h2 id="event-lifecycle-title" className="section-title">참석자 활동</h2>
      <div className="mt-3 grid min-w-0 gap-4 md:grid-cols-[minmax(0,1.25fr)_minmax(0,1fr)] md:gap-6">
        <div className="min-w-0">
          <h3 className="mb-2 text-sm font-semibold">{scoped ? "이 행사 참석자 대비" : "전체 참석자 대비"}</h3>
          <AttendanceStages stages={people} />
        </div>
        <div className="min-w-0 border-t border-line pt-3 md:border-l md:border-t-0 md:pl-6 md:pt-0">
          <h3 className="text-sm font-semibold">{scoped ? "이 행사에서 최초 영업 전달" : "영업 전달 후속"}</h3>
          <dl className="mt-1 divide-y divide-line">
            {handoffs.map((stage) => (
              <div key={stage.key} className="flex items-baseline justify-between gap-2 py-2.5 text-sm">
                <dt className="min-w-0 break-words text-ink-2">{stage.label}</dt>
                <dd className="num shrink-0 font-semibold">{stage.count}명</dd>
              </div>
            ))}
          </dl>
        </div>
      </div>
    </section>
  );
}

function formatPercentage(value: number, base: number) {
  return base > 0 ? `${pct(value, base)}%` : "—";
}

const performanceGroups: { label: string; metrics: { label: string; unit: string; value: (event: EventRow) => number | string }[] }[] = [
  { label: "참석·설문", metrics: [
    { label: "참석", unit: "명", value: (event) => event.attended },
    { label: "설문 응답", unit: "건", value: (event) => event.survey_responses },
  ] },
  { label: "후속 메일", metrics: [
    { label: "감사 메일 기록", unit: "통", value: (event) => event.thanks_sent },
    { label: "맞춤 감사 비율", unit: "%", value: (event) => formatPercentage(event.explicit, event.thanks_sent) },
    { label: "후속 글 일정", unit: "통", value: (event) => event.followups },
    { label: "글 발송 기록", unit: "건", value: (event) => event.articles },
  ] },
  { label: "영업 리드", metrics: [
    { label: "첫 전달", unit: "명", value: (event) => event.leads },
    { label: "참석 대비", unit: "%", value: (event) => formatPercentage(event.leads, event.attended) },
  ] },
];
const performanceMetrics = performanceGroups.flatMap((group) => group.metrics);

function EventPerformance({ events, scoped }: { events: EventRow[]; scoped: boolean }) {
  const eventHref = (id: string) => scoped
    ? `/programs/${encodeURIComponent(id)}#results`
    : `/analytics?event=${encodeURIComponent(id)}`;
  return (
    <section aria-labelledby="event-performance-title" className="mb-8 min-w-0 border-t border-line-strong pt-3">
      <h2 id="event-performance-title" className="section-title mb-3">{scoped ? "행사 결과" : "행사별 성과"}</h2>
      {!events.length && <Empty title="집계할 행사가 없습니다" />}
      <ul aria-label="행사별 참석과 리드 성과" className="divide-y divide-line border-t border-line min-[1100px]:hidden">
        {events.map((event) => (
          <li key={event.event_id}>
            <details className="group" open={scoped || undefined}>
              <summary className="grid min-w-0 cursor-pointer list-none grid-cols-[minmax(0,1fr)_auto] items-start gap-x-4 gap-y-2 py-4 marker:hidden hover:bg-canvas [&::-webkit-details-marker]:hidden">
                <span className="block min-w-0">
                  <span className="block break-words text-base font-semibold leading-6">{event.name}</span>
                  <span className="num mt-0.5 block text-xs leading-5 text-ink-2"><time dateTime={event.date}>{fmtDate(event.date, true)}</time> · {event.type}</span>
                </span>
                <ChevronRight size={18} className="mt-1 text-ink-3 group-open:rotate-90" aria-hidden="true" />
                <span className="col-span-2 flex flex-wrap gap-x-3 gap-y-1 text-xs text-ink-2">
                  <span>참석 <b className="num font-semibold text-ink">{event.attended}명</b></span>
                  <span>맞춤 감사 <b className="num font-semibold text-ink">{formatPercentage(event.explicit, event.thanks_sent)}</b></span>
                  <span>리드 <b className="num font-semibold text-ink">{event.leads}명</b></span>
                </span>
              </summary>
              <div className="grid min-w-0 divide-y divide-line border-t border-line sm:grid-cols-[minmax(0,1fr)_minmax(0,2fr)_minmax(0,1fr)] sm:divide-x sm:divide-y-0">
                {performanceGroups.map(({ label, metrics }) => (
                  <section key={label} className="min-w-0 py-3 sm:px-3">
                    <h3 className="mb-2 text-xs font-semibold">{label}</h3>
                    <dl className="grid grid-cols-2 gap-2">
                      {metrics.map((metric) => (
                        <div key={metric.label} className="min-w-0">
                          <dt className="break-words text-xs text-ink-2">{metric.label}</dt>
                          <dd className="num text-sm font-semibold">{metric.value(event)}{metric.unit !== "%" && metric.unit}</dd>
                        </div>
                      ))}
                    </dl>
                  </section>
                ))}
              </div>
              <Link to={eventHref(event.event_id)} className="flex min-h-11 items-center border-t border-line text-sm font-medium text-info hover:underline">
                {scoped ? "행사 상세로 돌아가기" : "이 행사 성과 보기"}
              </Link>
            </details>
          </li>
        ))}
      </ul>
      <div className="hidden min-[1100px]:block">
      <TableScroll label="행사별 성과 표" className="border-t border-line">
        <Table aria-label="행사별 참석과 리드 성과" className="min-w-[52rem]">
          <colgroup><col className="w-[23%]" /></colgroup>
          {performanceGroups.map(({ label, metrics }) => <colgroup key={label} span={metrics.length} />)}
          <TableHeader>
            <TableRow>
              <TableHeaderCell rowSpan={2} scope="col" className="whitespace-nowrap">행사</TableHeaderCell>
              {performanceGroups.map(({ label, metrics }) => (
                <TableHeaderCell key={label} scope="colgroup" colSpan={metrics.length} className="border-s border-line bg-canvas">
                  <span className="block text-center text-xs font-semibold">{label}</span>
                </TableHeaderCell>
              ))}
            </TableRow>
            <TableRow>
              {performanceMetrics.map(({ label, unit }) => (
                <TableHeaderCell key={label} scope="col" className="whitespace-nowrap">
                  <span className="block text-right text-xs">{label} ({unit})</span>
                </TableHeaderCell>
              ))}
            </TableRow>
          </TableHeader>
          <TableBody>
            {events.map((e) => (
              <TableRow key={e.event_id}>
                <TableHeaderCell scope="row">
                  <div className="min-w-0 py-1">
                    <Link to={eventHref(e.event_id)} className="block break-words font-medium text-info hover:underline">{e.name}</Link>
                    <p className="num mt-0.5 text-xs text-ink-2"><time dateTime={e.date}>{fmtDate(e.date, true)}</time> · {e.type}</p>
                  </div>
                </TableHeaderCell>
                {performanceMetrics.map(({ label, value }) => (
                  <TableCell key={label} className={`text-right num ${label === "첫 전달" ? "font-semibold" : ""}`}>{value(e)}</TableCell>
                ))}
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </TableScroll>
      </div>
    </section>
  );
}
