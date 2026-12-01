import { useState } from "react";
import { Link } from "react-router-dom";
import { Divider, Tab, TabList, tokens } from "@fluentui/react-components";
import { AlertCircle, CheckCircle2, ChevronRight, Clock3, FileCheck2, Inbox, type LucideIcon } from "lucide-react";
import { useApi, type EventRow, type Overview as OverviewData } from "../lib/api";
import { Funnel, StackBar } from "../components/charts";
import { Badge, Card, ErrorNote, LEVEL, Loading, Metric, MetricGroup, PageHeader, TargetMetric, fmtDate, pct, type Tone, TableScroll } from "../components/ui";

export const STAGE: Record<EventRow["stage"], { label: string; tone: Tone }> = {
  not_started: { label: "종료 처리 전", tone: "neutral" },
  review: { label: "검토 중", tone: "warn" },
  nurture: { label: "후속 진행", tone: "info" },
  complete: { label: "완료", tone: "good" },
};

const ATTENTION_TONES: Partial<Record<Tone, string>> = {
  bad: "text-bad",
  warn: "text-warn",
};

interface AttentionItem {
  id: string;
  Icon: LucideIcon;
  tone: Tone;
  title: string;
  detail?: string;
  quantity?: string;
  to: string;
}

type DeskView = "all" | "urgent" | "routine";

export default function Overview() {
  const [deskView, setDeskView] = useState<DeskView>("all");
  const { data, error, isLoading } = useApi<OverviewData>("/api/overview");
  if (isLoading) return <Loading />;
  if (error || !data) return <ErrorNote error={error} />;
  const { kpis, attention, health } = data;
  const { north_star: ns, relevance: rel, speed } = kpis;
  const nsPct = pct(ns.value, ns.base);
  const relPct = pct(rel.explicit, rel.total);
  const speedPct = pct(speed.on_target, speed.events);
  const hasAttendees = (data.lifecycle[0]?.count ?? 0) > 0;

  const findings = attention.review.map<AttentionItem>((reason) => ({
    id: `finding-${reason.code}`, Icon: Inbox, tone: LEVEL[reason.level].tone,
    title: reason.label, quantity: `${reason.count}건`,
    to: `/review?${new URLSearchParams({ finding: reason.code })}`,
  }));
  const urgent: (AttentionItem | false)[] = [
    ...findings.filter((item) => item.tone === "bad"),
    attention.leads_overdue > 0 && {
      id: "leads-overdue", Icon: Clock3, tone: "bad", title: "연락 기한이 지난 리드",
      quantity: `${attention.leads_overdue}건`, to: "/leads?view=overdue",
    },
    ...attention.events_not_closed.map((eventId): AttentionItem => ({
      id: `event-${eventId}`, Icon: AlertCircle, tone: "bad", title: data.events.find((event) => event.event_id === eventId)?.name ?? eventId,
      detail: "행사 종료 처리", to: `/programs/${eventId}`,
    })),
  ];
  const followUp: (AttentionItem | false)[] = [
    attention.leads_due_soon > 0 && {
      id: "leads-due-soon", Icon: Clock3, tone: "warn", title: "2일 안에 마감되는 리드",
      quantity: `${attention.leads_due_soon}건`, to: "/leads?view=due-soon",
    },
    ...findings.filter((item) => item.tone !== "bad"),
    attention.answers_unreviewed > 0 && {
      id: "answers-unreviewed", Icon: FileCheck2, tone: "warn", title: "답변 라이브러리 검수",
      quantity: `${attention.answers_unreviewed}종`, to: "/content",
    },
    attention.auto_ready > 0 && {
      id: "auto-ready", Icon: CheckCircle2, tone: "neutral", title: "자동 승인 대기",
      quantity: `${attention.auto_ready}통`, detail: "정책 기준을 충족한 초안", to: "/review?level=auto",
    },
  ];
  const attentionGroups = [
    { id: "urgent", label: "우선 처리", items: urgent.filter((item) => item !== false) },
    { id: "routine", label: "일반 작업", items: followUp.filter((item) => item !== false) },
  ].filter((group) => group.items.length > 0 && (deskView === "all" || group.id === deskView));

  return (
    <>
      <PageHeader title="개요" />

      <div className="mb-8 grid items-start gap-5 min-[740px]:grid-cols-[minmax(0,1.5fr)_minmax(16rem,1fr)] lg:grid-cols-[minmax(0,1.65fr)_minmax(18rem,1fr)] lg:gap-6">
        <section aria-labelledby="operations-desk" className="card min-w-0 overflow-hidden">
          <div className="px-4 pt-5 sm:px-6 sm:pt-6">
            <h2 id="operations-desk" className="text-lg font-semibold tracking-tight">지금 할 일</h2>
            <TabList aria-label="업무 우선순위" className="mt-3 flex-wrap" selectedValue={deskView}
              onTabSelect={(_, selection) => setDeskView(selection.value as DeskView)}>
              <Tab id="desk-tab-all" aria-controls="desk-work" value="all" className="!min-h-11">전체</Tab>
              <Tab id="desk-tab-urgent" aria-controls="desk-work" value="urgent" className="!min-h-11">우선 처리</Tab>
              <Tab id="desk-tab-routine" aria-controls="desk-work" value="routine" className="!min-h-11">일반 작업</Tab>
            </TabList>
          </div>
          <Divider />
          <div id="desk-work" role="tabpanel" aria-labelledby={`desk-tab-${deskView}`} tabIndex={0}
            className="min-w-0 focus-visible:outline-offset-[-2px]">
            {attentionGroups.length === 0 ? <p className="px-5 py-5 text-sm text-ink-2">{deskView === "all" ? "지금 처리할 일이 없습니다." : "이 우선순위에서 처리할 일이 없습니다."}</p> : (
              <div className="divide-y divide-line">
                {attentionGroups.map(({ id, label, items }) => (
                  <section key={id} className="py-2">
                    {deskView === "all" && <h3 className="px-4 py-1 text-xs font-medium text-ink-3 sm:px-6">{label}</h3>}
                    <ul className="divide-y divide-line/60">
                      {items.map(({ id, Icon, tone, title, detail, quantity, to }) => (
                        <li key={id}>
                          <Link to={to} className="group flex min-h-14 items-center gap-3 px-4 py-3 transition-colors hover:bg-canvas focus-visible:bg-canvas focus-visible:outline-offset-[-2px] sm:px-6">
                            <Icon size={18} aria-hidden="true" className={`shrink-0 ${ATTENTION_TONES[tone] ?? "text-ink-3"}`} />
                            <span className="min-w-0 flex-1">
                              <span className="block text-base font-medium [overflow-wrap:anywhere] [word-break:keep-all]">{title}</span>
                              {detail && <span className="block text-xs text-ink-3">{detail}</span>}
                            </span>
                            {quantity && <span className={`num shrink-0 whitespace-nowrap text-sm font-semibold ${ATTENTION_TONES[tone] ?? "text-ink"}`}>{quantity}</span>}
                            <ChevronRight size={16} aria-hidden="true" className="shrink-0 text-ink-3 group-hover:text-brand group-focus-visible:text-brand" />
                          </Link>
                        </li>
                      ))}
                    </ul>
                  </section>
                ))}
              </div>
            )}
          </div>
        </section>

        <aside aria-labelledby="operations-brief" className="card min-w-0 overflow-hidden">
          <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1 px-5 pt-5 sm:px-6 sm:pt-6">
            <h2 id="operations-brief" className="section-title">운영 요약</h2>
            <span className="text-xs text-ink-3">2026년 3분기 누적</span>
          </div>
          <TargetMetric contained={false} emphasis hasData={ns.base > 0} label="48시간 내 맞춤 연락률" value={ns.base ? `${nsPct}%` : "—"}
            progress={nsPct} target={ns.target_pct} targetLabel={`${ns.target_pct}%`}
            definition="행사 후 48시간 안에 본인이 남긴 신호에 맞춘 연락을 받은 참석 건의 비율"
            detail={ns.base ? <span className="num">참석 {ns.base}건 중 {ns.value}건</span> : "집계할 참석 기록이 없습니다"}
            gapText={nsPct >= ns.target_pct ? "목표 달성" : `목표까지 ${ns.target_pct - nsPct}%p`} />
          <Divider />
          <div className="grid grid-cols-2 divide-x divide-line">
            <Metric contained={false} label="전달된 글" value={kpis.reach.articles_delivered} unit="건"
              hint={<span className="num">{kpis.reach.contacts_reached}명에게 도달</span>} />
            <Metric contained={false} label="영업 전달 리드" value={kpis.leads.total} unit="명"
              hint={<span className="num">미연락 {kpis.leads.open} · 기한 지남 {kpis.leads.overdue}</span>} />
          </div>
        </aside>
      </div>

      <Card title="행사별 진행" pad={false}
        className="mb-8 min-w-0 overflow-hidden">
        {data.events.length === 0 ? <p className="px-5 pb-5 text-sm text-ink-2">기준일까지 열린 행사가 없습니다.</p> : <>
          <ul className="divide-y divide-line border-t border-line lg:hidden">
            {data.events.map((event) => <EventProgressRow key={event.event_id} event={event} />)}
          </ul>
          <TableScroll label="행사별 진행 표" className="hidden lg:block">
            <table className="w-full">
              <thead><tr>
                <th scope="col" className="th">행사</th><th scope="col" className="th">상태</th><th scope="col" className="th text-right">첫 연락 일정</th>
                <th scope="col" className="th text-right">맞춤 비율</th><th scope="col" className="th text-right">글 전달</th>
                <th scope="col" className="th text-right">리드</th><th scope="col" className="th text-right">검토 대기</th>
                <th scope="col" className="th w-8"><span className="sr-only">행사 상세</span></th>
              </tr></thead>
              <tbody>
                {data.events.map((e) => (
                  <tr key={e.event_id} className="group relative transition-colors hover:bg-canvas focus-within:bg-brand-50">
                    <td className="td">
                      <Link to={`/programs/${e.event_id}`} className="font-medium underline-offset-4 after:absolute after:inset-0 group-hover:text-info group-hover:underline focus-visible:text-info">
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
                    <td className="td text-right num">{e.thanks_sent ? `${pct(e.explicit, e.thanks_sent)}%` : <span className="text-ink-3">—</span>}</td>
                    <td className="td text-right num">{e.articles}</td>
                    <td className="td text-right num">{e.leads}</td>
                    <td className="td text-right num">{e.pending ? <span className="font-semibold text-warn">{e.pending}</span> : <span className="text-ink-4">0</span>}</td>
                    <td className="td text-ink-3 group-hover:text-brand"><ChevronRight size={16} aria-hidden="true" /></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </TableScroll>
        </>}
      </Card>

      <div className="mb-8">
        <MetricGroup title="목표 대비" cols={2}>
          <TargetMetric contained={false} hasData={speed.events > 0} label="첫 연락 일정 준수"
            value={speed.events ? `${speed.on_target}/${speed.events}` : "—"} progress={speedPct} target={100}
            targetLabel={`D+${speed.target_days} 이내`}
            definition="첫 연락 일정이 있는 행사 중 목표 기한 안에 연락을 잡은 행사의 수"
            detail={speed.median_days === null ? "집계할 행사 기록이 없습니다" : <span className="num">중앙값 D+{speed.median_days}</span>}
            gapText={speedPct >= 100 ? "모든 일정 목표 기한 내" : `${speed.events - speed.on_target}개 행사 일정이 목표 기한을 넘겼습니다`} />
          <TargetMetric contained={false} hasData={rel.total > 0} label="맞춤 메일 비율" value={rel.total ? `${relPct}%` : "—"}
            progress={relPct} target={rel.target_pct} targetLabel={`${rel.target_pct}%`}
            definition="발송한 메일 중 본인 신호에 맞춘 메일의 비율"
            detail={rel.total ? <span className="num">발송 {rel.total}통 중 {rel.explicit}통</span> : "아직 발송 기록이 없습니다"}
            gapText={relPct >= rel.target_pct ? "목표 달성" : `목표까지 ${rel.target_pct - relPct}%p`} />
        </MetricGroup>
      </div>

      <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
        <Card title="생애주기" description="리드 점수 기준 · 참석자 대비 비율">
          {hasAttendees ? (
            <div className="[&>div>div]:grid-cols-[minmax(0,1.15fr)_minmax(0,1fr)_2.75rem] [&>div>div>div:first-child]:whitespace-normal">
              <Funnel stages={data.lifecycle} />
            </div>
          ) : (
            <>
              <p className="mb-3 text-xs text-ink-2">집계된 참석자가 없어 비율을 계산할 수 없습니다.</p>
              <dl className="space-y-2 text-xs">
                {data.lifecycle.map((stage) => (
                  <div key={stage.key} className="flex justify-between gap-3">
                    <dt className="text-ink-2">{stage.label}</dt>
                    <dd className="num font-semibold">{stage.count}명</dd>
                  </div>
                ))}
              </dl>
            </>
          )}
        </Card>
        <Card title="연락의 적합성" description="발송 메일의 맞춤 근거">
          {rel.total ? (
            <>
              <StackBar parts={[
                { label: "본인 신호", value: rel.explicit, color: tokens.colorBrandForeground1 },
                { label: "직함 추정", value: rel.inferred, color: tokens.colorPaletteDarkOrangeForeground1 },
                { label: "일반 안내", value: rel.generic, color: tokens.colorNeutralForeground3 },
              ]} />
              <p className="mt-4 text-xs leading-5 text-ink-2">
                본인 신호에는 사전 질문, 재참석, 설문 관심 주제와 행사 후기 글이 포함됩니다. 일반 안내는 감사와 자료만 담고,
                직함을 바탕으로 추천한 메일은 검토 후 발송합니다.
              </p>
            </>
          ) : <p className="text-sm text-ink-2">아직 발송 기록이 없습니다.</p>}
        </Card>
        <Card title="데이터 상태" className="md:col-span-2 xl:col-span-1">
          <dl className="space-y-2.5 text-sm">
            {[
              ["연락처", `${health.contacts}명`, `신청 ${health.registrations}건 · 중복 ${health.duplicates_merged}건 통합`],
              ["회사명 표기 통합", `${health.company_variants_merged}건`, `${health.companies}개 회사`],
              ["설문 식별률", health.survey_total ? `${pct(health.survey_identified, health.survey_total)}%` : "—",
                `${health.survey_total ? `${health.survey_identified}/${health.survey_total}` : "응답 없음"} · 목표 ${health.survey_target_pct}%`],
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

function EventProgressRow({ event }: { event: EventRow }) {
  const stage = STAGE[event.stage];
  return (
    <li>
      <Link to={`/programs/${event.event_id}`} className="group block px-4 py-4 hover:bg-canvas focus-visible:outline-offset-[-2px] sm:px-6">
        <div className="flex items-start gap-3">
          <div className="min-w-0 flex-1">
            <h3 className="text-base font-semibold [overflow-wrap:anywhere] [word-break:keep-all] group-hover:text-info">{event.name}</h3>
            <p className="num mt-0.5 text-xs text-ink-3">
              {fmtDate(event.date)} · 참석 {event.attended}명 · 글 {event.articles}건 · 리드 {event.leads}명
            </p>
          </div>
          <Badge tone={stage.tone} dot>{stage.label}</Badge>
          <ChevronRight size={16} aria-hidden="true" className="mt-0.5 shrink-0 text-ink-3" />
        </div>
        <dl className="mt-3 flex flex-wrap gap-x-4 gap-y-1.5 text-xs">
          <div className="flex gap-1.5">
            <dt className="text-ink-3">첫 연락</dt>
            <dd className={event.first_touch_on_target || event.first_touch_days === null ? "num font-medium" : "num font-semibold text-warn"}>
              {event.first_touch_days === null ? "—" : `D+${event.first_touch_days}`}
            </dd>
          </div>
          <div className="flex gap-1.5">
            <dt className="text-ink-3">맞춤 비율</dt>
            <dd className="num font-medium">{event.thanks_sent ? `${pct(event.explicit, event.thanks_sent)}%` : "—"}</dd>
          </div>
          <div className="flex gap-1.5">
            <dt className="text-ink-3">검토 대기</dt>
            <dd className={event.pending ? "num font-semibold text-warn" : "num"}>{event.pending}</dd>
          </div>
        </dl>
      </Link>
    </li>
  );
}
