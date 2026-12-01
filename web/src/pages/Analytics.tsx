import { Table, TableBody, TableCell, TableHeader, TableHeaderCell, TableRow, tokens } from "@fluentui/react-components";
import { ChevronRight } from "lucide-react";
import { useApi, type Account, type EventRow, type Gap, type Health, type Kpis, type Stage } from "../lib/api";
import { EventMix, Funnel, Legend, MIX_COLORS, MIX_LABELS } from "../components/charts";
import { Card, ErrorNote, Loading, MetricGroup, PageHeader, TargetMetric, pct, TableScroll } from "../components/ui";

interface Data { kpis: Kpis; events: EventRow[]; lifecycle: Stage[]; gap: Gap; health: Health; accounts: Account[];
  segments: { sectors: { sector: string; contacts: number; leads: number }[]; stages: { stage: string; contacts: number }[] } }

const stageColors: Record<string, string> = {
  결정: tokens.colorBrandBackground,
  검토: tokens.colorPaletteTealBorderActive,
  인지: tokens.colorNeutralForeground3,
};

export default function Analytics() {
  const { data, error, isLoading } = useApi<Data>("/api/analytics");
  if (isLoading) return <Loading />;
  if (error || !data) return <ErrorNote error={error} />;
  const { kpis, events } = data;
  const rel = kpis.relevance;
  const ns = kpis.north_star;
  const nsPct = pct(ns.value, ns.base), relPct = pct(rel.explicit, rel.total), speedPct = pct(kpis.speed.on_target, kpis.speed.events);
  const maxContacts = Math.max(1, ...data.segments.sectors.map((sector) => sector.contacts));
  const stageTotal = data.segments.stages.reduce((total, stage) => total + stage.contacts, 0) || 1;

  return (
    <>
      <PageHeader title="분석" />

      <section className="mb-8" aria-label="3분기 성과 요약">
        <MetricGroup title="운영 목표" scope="3분기 누적" cols={3}>
          <TargetMetric contained={false} label="48시간 내 맞춤 연락률" value={ns.base ? `${nsPct}%` : "—"} progress={nsPct} target={ns.target_pct} targetLabel={`${ns.target_pct}%`} hasData={ns.base > 0}
            definition="행사 후 48시간 안에 본인이 남긴 신호에 맞춘 연락을 받은 참석 건의 비율"
            detail={<span className="num">참석 {ns.base}건 중 {ns.value}건</span>}
            gapText={!ns.base ? "집계할 참석 건이 없습니다" : nsPct >= ns.target_pct ? "목표를 달성했습니다" : `목표까지 ${ns.target_pct - nsPct}%p 부족`} />
          <TargetMetric contained={false} label="첫 연락 일정 준수" value={kpis.speed.events ? `${kpis.speed.on_target}/${kpis.speed.events}` : "—"} progress={speedPct} target={100} hasData={kpis.speed.events > 0}
            targetLabel={`D+${kpis.speed.target_days} 이내`} definition="목표 기한 안에 첫 연락 일정을 잡은 행사의 수"
            detail={<span className="num">행사 기준 · 일정 중앙값 D+{kpis.speed.median_days ?? "-"}</span>}
            gapText={!kpis.speed.events ? "집계할 행사가 없습니다" : speedPct >= 100 ? "모든 행사의 첫 연락 일정이 기한 안에 있습니다" : `${kpis.speed.events - kpis.speed.on_target}개 행사의 첫 연락 일정이 기한을 넘겼습니다`} />
          <TargetMetric contained={false} label="맞춤 메일 비율" value={rel.total ? `${relPct}%` : "—"} progress={relPct} target={rel.target_pct} targetLabel={`${rel.target_pct}%`} hasData={rel.total > 0}
            definition="발송한 메일 중 본인 신호에 맞춘 메일의 비율"
            detail={<span className="num">발송 {rel.total}통 중 {rel.explicit}통</span>}
            gapText={!rel.total ? "집계할 발송 기록이 없습니다" : relPct >= rel.target_pct ? "목표를 달성했습니다" : `목표까지 ${rel.target_pct - relPct}%p 부족`} />
        </MetricGroup>
        <dl className="mt-4 grid gap-x-6 divide-y divide-line border-y border-line sm:grid-cols-2 sm:divide-y-0">
          <div className="flex min-w-0 flex-wrap items-baseline gap-x-3 gap-y-1 py-3">
            <dt className="text-sm text-ink-2">전달된 글</dt>
            <dd className="flex flex-wrap items-baseline gap-x-2 gap-y-1">
              <span className="num font-semibold">{kpis.reach.articles_delivered}건</span>
              <span className="num text-xs text-ink-2">{kpis.reach.contacts_reached}명에게 도달</span>
            </dd>
          </div>
          <div className="flex min-w-0 flex-wrap items-baseline gap-x-3 gap-y-1 py-3">
            <dt className="text-sm text-ink-2">영업 전달</dt>
            <dd className="flex flex-wrap items-baseline gap-x-2 gap-y-1">
              <span className="num font-semibold">{kpis.leads.total}명</span>
              <span className="num text-xs text-ink-2">요청 {kpis.leads.triggers} · MQL {kpis.leads.mql}</span>
            </dd>
          </div>
        </dl>
      </section>

      <div className="mb-6 grid min-w-0 grid-cols-1 items-start gap-6 min-[1100px]:grid-cols-[minmax(0,1.35fr)_minmax(19rem,1fr)]">
        <Card title="행사별 연락 구성" description="본인 신호 비율과 발송 수">
          <div className="mb-4 [&>div]:flex-wrap"><Legend items={(Object.keys(MIX_COLORS) as (keyof typeof MIX_COLORS)[]).map((k) => ({ label: MIX_LABELS[k], color: MIX_COLORS[k] }))} /></div>
          <EventMix rows={events.map((e) => ({ label: e.name, sub: `${e.event_id} · ${e.type}`, mix: e.mix }))} />
          <p className="mt-4 max-w-[62ch] border-t border-line pt-4 text-sm leading-relaxed text-ink-2">분기 초 E01·E02는 발송 시점에 나온 글이 적어 일반 안내 비율이 높았습니다. 행사 후기를 일찍 발행하면 질문이 없는 참석자에게도 관련 글을 보낼 수 있습니다.</p>
        </Card>
        <Card title="생애주기 전환" description="참석자 → 관여 → MQL → 영업 전달 → 연락 완료">
          <Funnel stages={data.lifecycle} />
          <p className="mt-4 max-w-[62ch] border-t border-line pt-4 text-sm leading-relaxed text-ink-2">연락 기록 25건에서 긍정 결과와 회신 없음의 평균 점수는 각각 37.1점과 34.5점이었습니다. 분기마다 실제 문의 결과로 가중치를 보정합니다.</p>
        </Card>
      </div>

      <EventPerformance events={events} />

      <div className="mb-6 grid min-w-0 grid-cols-1 items-start gap-6 min-[1100px]:grid-cols-2">
        <Card title="업종군별 참석자와 리드" description="온톨로지로 회사명에서 업종을 추론 · 참석자 기준" pad={false}>
          <TableScroll label="업종군별 참석자와 리드 표">
          <table className="w-full table-fixed [&_.td]:px-2 sm:[&_.td]:px-4 [&_.th]:px-2 sm:[&_.th]:px-4">
            <thead><tr><th scope="col" className="th w-[31%]">업종군</th><th scope="col" className="th w-[30%]">참석자</th><th scope="col" className="th w-[15%] text-right">리드</th><th scope="col" className="th text-right">리드 비율</th></tr></thead>
            <tbody>{data.segments.sectors.map((r) => (
                <tr key={r.sector}><th scope="row" className="td whitespace-normal break-words text-left font-medium">{r.sector}</th>
                  <td className="td"><div className="flex items-center gap-2"><div className="min-w-0 flex-1"><div aria-hidden="true" className="h-1.5 rounded-full bg-brand" style={{ width: `${(r.contacts / maxContacts) * 100}%` }} /></div><span className="num shrink-0 text-xs text-ink-2">{r.contacts}</span></div></td>
                  <td className="td text-right num">{r.leads}</td><td className="td text-right num">{pct(r.leads, r.contacts)}%</td></tr>
            ))}</tbody>
          </table>
          </TableScroll>
        </Card>
        <Card title="구매 단계 분포" description="사전 질문을 구매 단계(인지 · 검토 · 결정)로 해석 · 참석자 기준">
          <div className="space-y-3">
            {data.segments.stages.map((r) => (
                <div key={r.stage} className="grid grid-cols-[minmax(4rem,0.8fr)_minmax(0,1fr)_auto] items-center gap-2 sm:grid-cols-[minmax(5rem,0.65fr)_minmax(0,1fr)_auto] sm:gap-3">
                  <span className="break-words text-sm text-ink-2">{r.stage}</span>
                  <div className="h-3 overflow-hidden rounded-sm bg-line" aria-hidden="true"><div className="h-full rounded-sm"
                    style={{ width: `${(r.contacts / stageTotal) * 100}%`, background: stageColors[r.stage] ?? tokens.colorNeutralStroke1 }} /></div>
                  <span className="num text-right text-xs">{r.contacts}명 <span className="text-ink-2">{pct(r.contacts, stageTotal)}%</span></span>
                </div>
            ))}
          </div>
          <p className="mt-4 max-w-[62ch] text-sm leading-relaxed text-ink-2">‘판단 근거 없음’은 사전 질문을 남기지 않은 참석자입니다. 구매 단계는 질문을 바탕으로 추정한 값이며 리드 점수와 별도로 집계합니다.</p>
        </Card>
      </div>

      <div className="grid min-w-0 grid-cols-1 items-start gap-6 min-[1100px]:grid-cols-2">
        <Card title="리드가 있는 계정" description="같은 회사에서 2명 이상 참석한 계정 중 상위" pad={false}>
          <TableScroll label="리드가 있는 계정 표">
          <table className="w-full table-fixed [&_.td]:px-2 sm:[&_.td]:px-4 [&_.th]:px-2 sm:[&_.th]:px-4">
            <thead><tr><th scope="col" className="th">계정</th><th scope="col" className="th w-[17%] whitespace-normal text-right">연락처</th><th scope="col" className="th w-[15%] text-right">참석</th><th scope="col" className="th w-[21%] whitespace-normal text-right">최고 점수</th><th scope="col" className="th w-[15%] text-right">리드</th></tr></thead>
            <tbody>{data.accounts.slice(0, 8).map((a) => (
              <tr key={a.key}><th scope="row" className="td whitespace-normal break-words text-left font-medium">{a.account}</th><td className="td text-right num">{a.contacts}</td>
                <td className="td text-right num">{a.attendances}</td><td className="td text-right num">{a.max_score}</td><td className="td text-right num">{a.qualified}</td></tr>))}</tbody>
          </table>
          </TableScroll>
        </Card>
        <Card title="데이터 품질">
          <dl className="divide-y divide-line">
            {[
              ["명단 형식", `${data.health.schemas}종 자동 정규화`, "열 이름·값 표기 통일"],
              ["연락처", `${data.health.contacts}명`, `신청 ${data.health.registrations}건 · 중복 ${data.health.duplicates_merged}건 통합`],
              ["회사명 표기", `${data.health.company_variants_merged}건 통합`, `${data.health.companies}개 회사`],
              ["설문 식별률", `${pct(data.health.survey_identified, data.health.survey_total)}%`, `목표 ${data.health.survey_target_pct}% · 개인별 설문 링크 적용 응답부터`],
            ].map(([k, v, s]) => (
              <div key={k} className="grid gap-1 py-3 sm:grid-cols-[minmax(0,1fr)_minmax(0,2fr)] sm:gap-3">
                <dt className="text-sm text-ink-2">{k}</dt>
                <dd className="min-w-0 text-sm"><span className="num font-medium text-ink">{v}</span><p className="mt-0.5 text-xs text-ink-2">{s}</p></dd>
              </div>
            ))}
          </dl>
        </Card>
      </div>
    </>
  );
}

const performanceMetrics = [
  { label: "참석", value: (event: EventRow) => event.attended },
  { label: "설문 응답", value: (event: EventRow) => event.survey_responses },
  { label: "감사 메일", value: (event: EventRow) => event.thanks_sent },
  { label: "맞춤 비율", value: (event: EventRow) => `${pct(event.explicit, event.thanks_sent)}%` },
  { label: "D+14 글", value: (event: EventRow) => event.followups },
  { label: "글 전달", value: (event: EventRow) => event.articles },
  { label: "리드", value: (event: EventRow) => event.leads },
  { label: "참석 대비 리드", value: (event: EventRow) => `${pct(event.leads, event.attended)}%` },
];

function EventPerformance({ events }: { events: EventRow[] }) {
  return (
    <Card title="행사별 성과" pad={false} className="mb-6">
      <ul aria-label="행사별 참석과 리드 성과" className="divide-y divide-line border-t border-line min-[1100px]:hidden">
        {events.map((event) => (
          <li key={event.event_id}>
            <details className="group">
              <summary className="grid min-w-0 cursor-pointer list-none grid-cols-[minmax(0,1fr)_auto] items-start gap-x-4 gap-y-2 px-4 py-4 marker:hidden hover:bg-canvas [&::-webkit-details-marker]:hidden sm:px-5">
                <span className="block min-w-0">
                  <span className="block break-words text-base font-semibold leading-6">{event.name}</span>
                  <span className="mt-0.5 block text-xs leading-5 text-ink-2">{event.type}</span>
                </span>
                <ChevronRight size={18} className="mt-1 text-ink-3 group-open:rotate-90" aria-hidden="true" />
                <span className="col-span-2 flex flex-wrap gap-x-3 gap-y-1 text-xs text-ink-2">
                  <span>참석 <b className="num font-semibold text-ink">{event.attended}명</b></span>
                  <span>맞춤 <b className="num font-semibold text-ink">{pct(event.explicit, event.thanks_sent)}%</b></span>
                  <span>리드 <b className="num font-semibold text-ink">{event.leads}명</b></span>
                </span>
              </summary>
              <dl className="grid grid-cols-2 gap-3 border-t border-line bg-canvas px-4 py-4 sm:grid-cols-4 sm:px-5">
                {performanceMetrics.map(({ label, value }) => (
                  <div key={label} className="min-w-0">
                    <dt className="break-words text-xs text-ink-2">{label}</dt>
                    <dd className="num text-sm font-semibold">{value(event)}</dd>
                  </div>
                ))}
              </dl>
            </details>
          </li>
        ))}
      </ul>
      <div className="hidden min-[1100px]:block">
      <TableScroll label="행사별 성과 표">
        <Table aria-label="행사별 참석과 리드 성과" className="min-w-[52rem]">
          <TableHeader>
            <TableRow>
              <TableHeaderCell scope="col" className="w-[23%] whitespace-nowrap">행사</TableHeaderCell>
              {performanceMetrics.map(({ label }) => (
                <TableHeaderCell key={label} scope="col" className="whitespace-nowrap">
                  <span className="block text-right">{label}</span>
                </TableHeaderCell>
              ))}
            </TableRow>
          </TableHeader>
          <TableBody>
            {events.map((e) => (
              <TableRow key={e.event_id}>
                <TableHeaderCell scope="row">
                  <span className="block font-medium">{e.name}</span>
                  <span className="block text-xs text-ink-2">{e.type}</span>
                </TableHeaderCell>
                {performanceMetrics.map(({ label, value }) => (
                  <TableCell key={label} className={`text-right num ${label === "리드" ? "font-semibold" : ""}`}>{value(e)}</TableCell>
                ))}
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </TableScroll>
      </div>
    </Card>
  );
}
