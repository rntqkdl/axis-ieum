import { useApi, type Account, type EventRow, type Gap, type Health, type Kpis, type Stage } from "../lib/api";
import { EventMix, Funnel, Legend, MIX_COLORS, MIX_LABELS } from "../components/charts";
import { Card, ErrorNote, Loading, Metric, MetricGroup, PageHeader, TargetMetric, pct } from "../components/ui";

interface Data { kpis: Kpis; events: EventRow[]; lifecycle: Stage[]; gap: Gap; health: Health; accounts: Account[];
  segments: { sectors: { sector: string; contacts: number; leads: number }[]; stages: { stage: string; contacts: number }[] } }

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

      <section className="mb-4" aria-labelledby="analytics-metrics">
        <h2 id="analytics-metrics" className="mb-3 text-lg font-semibold">지표 체계</h2>
        <div className="grid min-w-0 grid-cols-1 gap-4">
          <MetricGroup title="목표 대비" scope="3분기 누적" cols={3}>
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
          <MetricGroup title="활동" scope="3분기 누적" cols={2}>
            <Metric contained={false} label="도달 · 전달된 글" value={kpis.reach.articles_delivered} unit="건" hint={<span className="num">{kpis.reach.contacts_reached}명에게 도달</span>} />
            <Metric contained={false} label="전환 · 영업 전달" value={kpis.leads.total} unit="명" hint={<span className="num">요청 {kpis.leads.triggers} · MQL {kpis.leads.mql}</span>} />
          </MetricGroup>
        </div>
      </section>

      <div className="mb-4 grid min-w-0 grid-cols-1 gap-4 xl:grid-cols-2">
        <Card title="행사별 연락 구성" description="본인 신호 비율 · 발송 수">
          <div className="mb-4 [&>div]:flex-wrap"><Legend items={(Object.keys(MIX_COLORS) as (keyof typeof MIX_COLORS)[]).map((k) => ({ label: MIX_LABELS[k], color: MIX_COLORS[k] }))} /></div>
          <EventMix rows={events.map((e) => ({ label: e.name, sub: `${e.event_id} · ${e.type}`, mix: e.mix }))} />
          <p className="mt-4 text-sm leading-6 text-ink-2">분기 초 E01·E02는 발송 시점에 나온 글이 적어 일반 안내 비율이 높았습니다. 행사 후기를 일찍 발행하면 질문이 없는 참석자에게도 관련 글을 보낼 수 있습니다.</p>
        </Card>
        <Card title="생애주기 전환" description="참석자 → 관여 → MQL → 영업 전달 → 연락 완료">
          <Funnel stages={data.lifecycle} />
          <p className="mt-4 text-sm leading-6 text-ink-2">연락 기록 25건에서 긍정 결과와 회신 없음의 평균 점수는 각각 37.1점과 34.5점이었습니다. 분기마다 실제 문의 결과로 가중치를 보정합니다.</p>
        </Card>
      </div>

      <div className="mb-4 grid min-w-0 grid-cols-1 gap-4 xl:grid-cols-2">
        <Card title="업종군별 참석자와 리드" description="온톨로지로 회사명에서 업종을 추론 · 참석자 기준" pad={false}>
          <div className="max-w-full overflow-x-auto" role="region" aria-label="업종군별 참석자와 리드 표" tabIndex={0}>
          <table className="w-full min-w-[23rem]">
            <thead><tr><th scope="col" className="th">업종군</th><th scope="col" className="th w-[40%]">참석자</th><th scope="col" className="th text-right">리드</th><th scope="col" className="th text-right">리드 비율</th></tr></thead>
            <tbody>{data.segments.sectors.map((r) => (
                <tr key={r.sector}><td className="td">{r.sector}</td>
                  <td className="td"><div className="flex items-center gap-2"><div className="h-2 rounded-r-[3px] bg-brand" style={{ width: `${(r.contacts / maxContacts) * 100}%` }} /><span className="num text-xs text-ink-2">{r.contacts}</span></div></td>
                  <td className="td text-right num">{r.leads}</td><td className="td text-right num">{pct(r.leads, r.contacts)}%</td></tr>
            ))}</tbody>
          </table>
          </div>
        </Card>
        <Card title="구매 단계 분포" description="사전 질문을 구매 단계(인지 · 검토 · 결정)로 해석 · 참석자 기준">
          <div className="space-y-3">
            {data.segments.stages.map((r) => (
                <div key={r.stage} className="grid grid-cols-[minmax(4rem,0.8fr)_minmax(0,1fr)_auto] items-center gap-2 sm:grid-cols-[minmax(5rem,0.65fr)_minmax(0,1fr)_auto] sm:gap-3">
                  <span className="text-xs text-ink-2">{r.stage}</span>
                  <div className="h-6 rounded-md bg-[#F1F0EC] overflow-hidden"><div className="h-full rounded-md"
                    style={{ width: `${(r.contacts / stageTotal) * 100}%`, background: { 결정: "#0E1612", 검토: "#2457A6", 인지: "#8B9AA8" }[r.stage] ?? "#D9D8D2" }} /></div>
                  <span className="num text-right text-xs">{r.contacts}명 <span className="text-ink-2">{pct(r.contacts, stageTotal)}%</span></span>
                </div>
            ))}
          </div>
          <p className="mt-4 text-sm leading-6 text-ink-2">‘판단 근거 없음’은 사전 질문을 남기지 않은 참석자입니다. 구매 단계는 질문을 바탕으로 추정한 값이며 리드 점수와 별도로 집계합니다.</p>
        </Card>
      </div>

      <Card title="행사별 성과" description="어느 행사가 관여와 리드를 만들었는지" pad={false} className="mb-4">
        <div className="max-w-full overflow-x-auto" role="region" aria-label="행사별 성과 표" tabIndex={0}>
        <table className="w-full min-w-[52rem]">
          <thead><tr>
            <th scope="col" className="th">행사</th><th scope="col" className="th text-right">참석</th><th scope="col" className="th text-right">설문 응답</th>
            <th scope="col" className="th text-right">감사 메일</th><th scope="col" className="th text-right">맞춤 비율</th><th scope="col" className="th text-right">D+14 글</th>
            <th scope="col" className="th text-right">글 전달</th><th scope="col" className="th text-right">리드</th><th scope="col" className="th text-right">참석 대비 리드</th>
          </tr></thead>
          <tbody>{events.map((e) => (
            <tr key={e.event_id}>
              <td className="td"><span className="font-medium">{e.name}</span><span className="text-2xs text-ink-3 ml-2">{e.type}</span></td>
              <td className="td text-right num">{e.attended}</td>
              <td className="td text-right num">{e.survey_responses}</td>
              <td className="td text-right num">{e.thanks_sent}</td>
              <td className="td text-right num">{pct(e.explicit, e.thanks_sent)}%</td>
              <td className="td text-right num">{e.followups}</td>
              <td className="td text-right num">{e.articles}</td>
              <td className="td text-right num font-semibold">{e.leads}</td>
              <td className="td text-right num">{pct(e.leads, e.attended)}%</td>
            </tr>))}</tbody>
        </table>
        </div>
      </Card>

      <div className="grid min-w-0 grid-cols-1 gap-4 xl:grid-cols-2">
        <Card title="리드가 있는 계정" description="같은 회사에서 2명 이상 참석한 계정 중 상위" pad={false}>
          <div className="max-w-full overflow-x-auto" role="region" aria-label="리드가 있는 계정 표" tabIndex={0}>
          <table className="w-full min-w-[25rem]">
            <thead><tr><th scope="col" className="th">계정</th><th scope="col" className="th text-right">연락처</th><th scope="col" className="th text-right">참석</th><th scope="col" className="th text-right">최고 점수</th><th scope="col" className="th text-right">리드</th></tr></thead>
            <tbody>{data.accounts.slice(0, 8).map((a) => (
              <tr key={a.key}><td className="td font-medium">{a.account}</td><td className="td text-right num">{a.contacts}</td>
                <td className="td text-right num">{a.attendances}</td><td className="td text-right num">{a.max_score}</td><td className="td text-right num">{a.qualified}</td></tr>))}</tbody>
          </table>
          </div>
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
