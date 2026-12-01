import { Link } from "react-router-dom";
import { AlertCircle, CheckCircle2, ChevronRight, Clock3, FileCheck2, Inbox, type LucideIcon } from "lucide-react";
import { useApi, type EventRow, type Overview as OverviewData } from "../lib/api";
import { Funnel, StackBar } from "../components/charts";
import { Badge, Card, ErrorNote, LEVEL, Loading, Metric, PageHeader, TargetMetric, fmtDate, pct, type Tone } from "../components/ui";

export const STAGE: Record<EventRow["stage"], { label: string; tone: Tone }> = {
  not_started: { label: "종료 처리 전", tone: "neutral" },
  review: { label: "검토 중", tone: "warn" },
  nurture: { label: "후속 진행", tone: "info" },
  complete: { label: "완료", tone: "good" },
};

const ATTENTION_TONES: Partial<Record<Tone, string>> = {
  bad: "bg-bad-bg text-bad",
  warn: "bg-warn-bg text-warn",
  good: "bg-good-bg text-good",
};

interface AttentionItem {
  id: string;
  Icon: LucideIcon;
  tone: Tone;
  title: string;
  detail: string;
  to: string;
}

export default function Overview() {
  const { data, error, isLoading } = useApi<OverviewData>("/api/overview");
  if (isLoading) return <Loading />;
  if (error || !data) return <ErrorNote error={error} />;
  const { kpis, attention, health } = data;
  const ns = kpis.north_star;
  const rel = kpis.relevance;
  const nsPct = pct(ns.value, ns.base);
  const relPct = pct(rel.explicit, rel.total);
  const speedPct = pct(kpis.speed.on_target, kpis.speed.events);

  const items: (AttentionItem | false)[] = [
    ...attention.review.map((reason) => ({
      id: `finding-${reason.level}-${reason.code}`, Icon: Inbox, tone: LEVEL[reason.level].tone,
      title: `${reason.label} ${reason.count}건`, detail: "검토함에서 사유별로 보기",
      to: `/review?${new URLSearchParams({ finding: reason.code })}`,
    })),
    attention.leads_overdue > 0 && {
      id: "leads-overdue", Icon: Clock3, tone: "bad", title: `연락 기한이 지난 리드 ${attention.leads_overdue}건`,
      detail: "전달 후 7일 경과", to: "/leads",
    },
    attention.leads_due_soon > 0 && {
      id: "leads-due-soon", Icon: Clock3, tone: "warn", title: `2일 안에 마감되는 리드 ${attention.leads_due_soon}건`,
      detail: "리드에서 확인", to: "/leads",
    },
    attention.answers_unreviewed > 0 && {
      id: "answers-unreviewed", Icon: FileCheck2, tone: "warn", title: `검수 전 답변 ${attention.answers_unreviewed}종`,
      detail: "검수하면 자동 승인 대상이 늘어납니다", to: "/content",
    },
    attention.auto_ready > 0 && {
      id: "auto-ready", Icon: CheckCircle2, tone: "good", title: `자동 승인 대기 ${attention.auto_ready}통`,
      detail: "정책 기준을 충족한 초안", to: "/review?level=auto",
    },
    ...attention.events_not_closed.map((eventId): AttentionItem => ({
      id: `event-${eventId}`, Icon: AlertCircle, tone: "bad", title: `${eventId} 종료 처리 전`,
      detail: "행사 여정에서 시작", to: `/programs/${eventId}`,
    })),
  ];
  const attentionItems = items.filter((item) => item !== false);

  return (
    <>
      <PageHeader eyebrow={`2026년 3분기 · 기준일 ${fmtDate(data.as_of, true)}`} title="개요"
        description="행사에서 만난 사람에게 48시간 안에, 그 사람이 남긴 신호에 맞춘 연락이 나가는지를 가장 먼저 봅니다." />

      <div className="mb-4 grid gap-4 lg:grid-cols-[minmax(0,3fr)_minmax(17rem,2fr)] lg:grid-rows-[auto_1fr]">
        <div className="min-w-0 lg:col-start-1 lg:row-start-1">
          <div className="mb-2 flex flex-wrap items-baseline gap-x-2 px-0.5">
            <h2 className="text-xs font-semibold text-ink-2">목표 대비</h2>
            <span className="text-2xs text-ink-3">3분기 누적 · {fmtDate(data.as_of)} 기준</span>
          </div>
          <div className="[&>.card]:border-brand-100 [&>.card]:bg-brand-50/40">
            <TargetMetric label="48시간 내 맞춤 연락률" value={`${nsPct}%`} progress={nsPct} target={ns.target_pct} targetLabel={`${ns.target_pct}%`}
              definition="행사 후 48시간 안에 본인이 남긴 신호(사전 질문, 재참석, 관심 주제, 행사 후기)에 맞춘 연락을 받은 참석 건의 비율"
              detail={<span className="num">참석 {ns.base}건 중 {ns.value}건</span>}
              gapText={nsPct >= ns.target_pct ? "목표를 달성했습니다" : `목표까지 ${ns.target_pct - nsPct}%p 부족`} />
          </div>
        </div>

        <Card title="지금 할 일" className="min-w-0 self-start lg:col-start-2 lg:row-span-2 lg:row-start-1">
          {attentionItems.length === 0 ? <p className="py-3 text-sm text-ink-2">확인할 항목이 없습니다.</p> : (
            <ul className="-mx-2">
              {attentionItems.map(({ id, Icon, tone, title, detail, to }) => (
                <li key={id}>
                  <Link to={to} className="group flex items-center gap-3 rounded-lg px-2 py-2.5 transition-colors hover:bg-brand-50 focus-visible:bg-brand-50">
                    <span className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-lg ${ATTENTION_TONES[tone] ?? "bg-canvas text-ink-2"}`}>
                      <Icon size={16} aria-hidden="true" />
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="block text-sm font-medium">{title}</span>
                      <span className="block text-2xs text-ink-2">{detail}</span>
                    </span>
                    <ChevronRight size={16} aria-hidden="true" className="shrink-0 text-ink-3 group-hover:text-brand group-focus-visible:text-brand" />
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </Card>

        <div className="min-w-0 space-y-4 lg:col-start-1 lg:row-start-2">
          <div className="grid gap-3 sm:grid-cols-2">
            <TargetMetric label="첫 연락 기한 준수" value={`${kpis.speed.on_target}/${kpis.speed.events}`} progress={speedPct} target={100}
              targetLabel={`D+${kpis.speed.target_days} 이내`}
              definition="종료 처리한 행사 중 첫 연락(감사 메일)이 목표 기한 안에 나간 행사의 수"
              detail={<span className="num">행사 기준 · 중앙값 D+{kpis.speed.median_days ?? "-"}</span>}
              gapText={speedPct >= 100 ? "모든 행사가 기한 안에 연락했습니다" : `${kpis.speed.events - kpis.speed.on_target}개 행사가 기한을 넘겼습니다`} />
            <TargetMetric label="맞춤 메일 비율" value={`${relPct}%`} progress={relPct} target={rel.target_pct} targetLabel={`${rel.target_pct}%`}
              definition="발송한 메일 중 본인 신호에 맞춘 메일의 비율 (나머지는 직함 추정 또는 일반 안내)"
              detail={<span className="num">발송 {rel.total}통 중 {rel.explicit}통</span>}
              gapText={relPct >= rel.target_pct ? "목표를 달성했습니다" : `목표까지 ${rel.target_pct - relPct}%p 부족`} />
          </div>
          <div>
            <div className="mb-2 flex flex-wrap items-baseline gap-x-2 px-0.5">
              <h2 className="text-xs font-semibold text-ink-2">활동</h2>
              <span className="text-2xs text-ink-3">3분기 누적</span>
            </div>
            <div className="grid gap-3 sm:grid-cols-2">
              <Metric label="전달된 글" value={kpis.reach.articles_delivered} unit="건"
                hint={<span className="num">{kpis.reach.contacts_reached}명에게 도달</span>} />
              <Metric label="영업 전달 리드" value={kpis.leads.total} unit="명"
                hint={<span className="num">미연락 {kpis.leads.open} · 기한 지남 {kpis.leads.overdue}</span>} />
            </div>
          </div>
        </div>
      </div>

      <Card title="행사별 진행" description="행사 다음 날 감사 메일이 나가고, D+14에 관심 주제 글이 이어집니다." pad={false}
        className="mb-4 min-w-0 overflow-hidden">
        <div className="overflow-x-auto scroll-thin focus-visible:outline-offset-[-2px]" role="region" aria-label="행사별 진행 표" tabIndex={0}>
          <table className="w-full">
            <thead><tr>
              <th scope="col" className="th">행사</th><th scope="col" className="th">상태</th><th scope="col" className="th text-right">첫 연락</th>
              <th scope="col" className="th text-right">맞춤 비율</th><th scope="col" className="th text-right">글 전달</th>
              <th scope="col" className="th text-right">리드</th><th scope="col" className="th text-right">검토 대기</th>
              <th scope="col" className="th w-8"><span className="sr-only">행사 상세</span></th>
            </tr></thead>
            <tbody>
              {data.events.map((e) => (
                <tr key={e.event_id} className="group relative transition-colors hover:bg-canvas focus-within:bg-brand-50">
                  <td className="td">
                    <Link to={`/programs/${e.event_id}`} className="font-medium underline-offset-4 after:absolute after:inset-0 group-hover:text-brand group-hover:underline focus-visible:text-brand">
                      {e.name}
                    </Link>
                    <div className="text-2xs text-ink-3 num">{e.event_id} · {fmtDate(e.date)} · 참석 {e.attended}</div>
                  </td>
                  <td className="td"><Badge tone={STAGE[e.stage].tone} dot>{STAGE[e.stage].label}</Badge></td>
                  <td className="td text-right num">
                    {e.first_touch_days === null ? <span className="text-ink-4">-</span> : (
                      <span className={e.first_touch_on_target ? "font-semibold" : "font-semibold text-warn"}>D+{e.first_touch_days}</span>
                    )}
                  </td>
                  <td className="td text-right num">{pct(e.explicit, e.thanks_sent)}%</td>
                  <td className="td text-right num">{e.articles}</td>
                  <td className="td text-right num">{e.leads}</td>
                  <td className="td text-right num">{e.pending ? <span className="font-semibold text-warn">{e.pending}</span> : <span className="text-ink-4">0</span>}</td>
                  <td className="td text-ink-3 group-hover:text-brand"><ChevronRight size={16} aria-hidden="true" /></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Card>

      <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
        <Card title="생애주기" description="리드 점수(적합도 + 관여도) 기준. 오른쪽 숫자는 참석자 대비 비율입니다.">
          <div className="[&>div>div]:grid-cols-[minmax(0,1.15fr)_minmax(0,1fr)_2.75rem] [&>div>div>div:first-child]:whitespace-normal">
            <Funnel stages={data.lifecycle} />
          </div>
        </Card>
        <Card title="연락의 적합성" description="발송된 메일이 무엇에 맞춰졌는지">
          <StackBar parts={[
            { label: "본인 신호", value: rel.explicit, color: "#0F7A4A" },
            { label: "직함 추정", value: rel.inferred, color: "#2A6FDB" },
            { label: "일반 안내", value: rel.generic, color: "#C2417A" },
          ]} />
          <p className="text-xs text-ink-3 mt-4 leading-5">
            본인 신호는 사전 질문, 재참석, 설문 관심 주제, 그 행사의 후기 글입니다. 일반 안내는 신호가 없어
            감사와 자료만 담은 메일이고, 직함 추정은 검토를 거친 뒤에만 나갑니다.
          </p>
        </Card>
        <Card title="데이터 상태" description="모든 지표의 전제" className="md:col-span-2 xl:col-span-1">
          <dl className="space-y-2.5 text-sm">
            {[
              ["연락처", `${health.contacts}명`, `신청 ${health.registrations}건 · 중복 ${health.duplicates_merged}건 통합`],
              ["회사명 표기 통합", `${health.company_variants_merged}건`, `${health.companies}개 회사`],
              ["설문 식별률", `${pct(health.survey_identified, health.survey_total)}%`, `${health.survey_identified}/${health.survey_total} · 목표 ${health.survey_target_pct}%`],
              ["식별 불가 연락 요청", `${health.unidentified_contact_requests}건`, "개인별 설문 링크로 해소"],
              ["사전 질문 유형", `${health.question_types}종`, `${health.questions_total}건`],
            ].map(([k, v, s]) => (
              <div key={k} className="flex items-baseline justify-between gap-3">
                <dt className="text-ink-2">{k}</dt>
                <dd className="text-right"><span className="num font-semibold">{v}</span><span className="block text-2xs text-ink-3">{s}</span></dd>
              </div>
            ))}
          </dl>
        </Card>
      </div>
    </>
  );
}
