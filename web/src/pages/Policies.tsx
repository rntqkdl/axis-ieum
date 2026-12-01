import { Button } from "@fluentui/react-components";
import { useApi, type Finding } from "../lib/api";
import { Badge, Card, ErrorNote, LevelBadge, Loading, PageHeader, TableScroll } from "../components/ui";

interface Data {
  approval: Finding[];
  frequency: { min_gap_days: number; capped_kinds: string[] };
  targets: { first_touch_days: number; north_star_pct: number; explicit_share_pct: number; survey_identified_pct: number };
  consent: { marketing_kinds: string[]; ops_only_for_non_consent: boolean };
  scoring: {
    fit: { audience: Record<string, number> };
    engagement: {
      attended_once: number; repeat_attendance: number; asked_question: number; survey_responded: number;
      adoption: Record<string, number>; account_peers: number;
    };
    triggers: Record<string, string>; tiers: Record<string, string>;
    stages: { key: string; label: string; min: number }[]; handoff_sla_days: number;
  };
  style: { banned_phrases: string[]; product_misuse: Record<string, string>; max_requests: number };
  integration: { fields: Record<string, string>; endpoint: string; returns: string };
  ontology: { version: number; reviewed: boolean; concepts: { name: string; schema: string; desc: string }[];
    relations: { name: string; from: string; to: string }[]; buying_roles: { audience: string; role: string; desc: string }[];
    topic_products: { topic: string; products: string[] }[]; question_stages: { id: string; question: string; stage: string | null }[];
    industries: { match: string[]; industry: string; sector: string }[] };
}

const sections = [
  { id: "approval-policy", label: "승인 정책" },
  { id: "scoring-policy", label: "리드 점수" },
  { id: "outreach-policy", label: "연락 정책" },
  { id: "integration-policy", label: "신청 연동" },
  { id: "ontology-policy", label: "온톨로지" },
];

const lowRiskRule: Finding = {
  code: "no-risk",
  label: "위험 요인 없음",
  level: "auto",
  detail: "기준 검사 통과, 검수된 답변, 본인 신호에 맞춘 개인화, 일반 리드",
};

export default function Policies() {
  const { data, error, isLoading } = useApi<Data>("/api/policies", false);
  if (isLoading) return <Loading />;
  if (error || !data) return <ErrorNote error={error} />;
  const e = data.scoring.engagement;

  return (
    <div className="mx-auto w-full max-w-6xl">
      <PageHeader title="정책" description="config/의 YAML 변경은 다음 실행부터 적용됩니다." />
      <nav aria-label="정책 목차" className="mb-6 flex flex-wrap gap-x-2 gap-y-1 border-y border-line py-1.5">
        {sections.map(({ id, label }) => (
          <Button key={id} as="a" href={`#${id}`} appearance="subtle" className="min-h-11">{label}</Button>
        ))}
      </nav>
      <div className="grid min-w-0 grid-cols-1 items-start gap-6 min-[1420px]:grid-cols-[minmax(0,1.1fr)_minmax(0,1fr)]">
        <div id="approval-policy" tabIndex={-1} className="min-w-0 scroll-mt-24 min-[1420px]:col-span-2">
          <ApprovalRules rules={[...data.approval, lowRiskRule]} />
        </div>

        <div id="scoring-policy" tabIndex={-1} className="min-w-0 scroll-mt-24">
          <Card title="리드 점수 모델" description="고객 기준 우선순위(P1~P5)가 지켜지도록 정한 가중치입니다. 분기마다 실제 문의 결과로 보정합니다.">
            <div className="grid min-w-0 gap-6 md:grid-cols-2">
              <div>
                <h3 className="mb-2 text-sm font-semibold">적합도 · 직무</h3>
                {Object.entries(data.scoring.fit.audience).map(([k, v]) => <Row key={k} k={k} v={`+${v}`} />)}
              </div>
              <div>
                <h3 className="mb-2 text-sm font-semibold">관여도</h3>
                <Row k="행사 참석" v={`+${e.attended_once}`} />
                <Row k="2회 이상 참석 (P5)" v={`+${e.repeat_attendance}`} />
                <Row k="구체적 사전 질문 (P4)" v={`+${e.asked_question}`} />
                <Row k="설문 응답" v={`+${e.survey_responded}`} />
                {Object.entries(e.adoption).map(([k, v]) => <Row key={k} k={`도입 검토 ${k}`} v={`+${v}`} />)}
                <Row k="같은 회사 참석자" v={`+${e.account_peers}`} />
              </div>
            </div>
            <div className="mt-6 grid min-w-0 gap-6 border-t border-line pt-5 md:grid-cols-2">
              <div className="md:col-span-2">
                <h3 className="mb-2 text-sm font-semibold">우선순위 <span className="font-normal text-ink-2">· 고객 기준, 2026-11-29 통화</span></h3>
                <div className="flex flex-wrap gap-2">{Object.entries(data.scoring.tiers).map(([k, v]) => <Badge key={k} tone={k === "1" ? "dark" : "neutral"} className="h-auto min-h-5 max-w-full whitespace-normal py-0.5">P{k} {v}</Badge>)}</div>
              </div>
              <div>
                <h3 className="mb-2 text-sm font-semibold">단계</h3>
                {data.scoring.stages.map((s) => <Row key={s.key} k={s.label} v={`${s.min}점 이상`} />)}
              </div>
              <div>
                <h3 className="mb-2 text-sm font-semibold">즉시 영업 전달</h3>
                {Object.values(data.scoring.triggers).map((t) => <Row key={t} k={t} v="점수 무관" />)}
                <Row k="연락 기한 (SLA)" v={`${data.scoring.handoff_sla_days}일`} />
              </div>
            </div>
          </Card>
        </div>

        <div id="outreach-policy" tabIndex={-1} className="min-w-0 scroll-mt-24">
          <Card title="연락 정책">
            <h3 className="mb-1 text-sm font-semibold">운영 목표</h3>
            <Row k="48시간 안에 본인 신호에 맞춘 연락을 받은 참석 건" v={`${data.targets.north_star_pct}%`} />
            <Row k="행사 후 첫 연락" v={`D+${data.targets.first_touch_days}`} />
            <Row k="본인 신호에 맞춘 메일 비율" v={`${data.targets.explicit_share_pct}%`} />
            <Row k="설문 식별률" v={`${data.targets.survey_identified_pct}%`} />
            <Row k="영업 연락 기한" v={`${data.scoring.handoff_sla_days}일`} />
            <h3 className="mb-1 mt-4 border-t border-line pt-4 text-sm font-semibold">발송 빈도</h3>
            <Row k="마케팅 메일 최소 간격" v={`${data.frequency.min_gap_days}일`} />
            <Row k="적용 대상" v="관심 주제 새 글 (D+14)" />
            <Row k="기준점에 포함" v="감사 메일, 자료 전달, 신청한 다음 행사의 감사 메일 예정일" />
            <h3 className="mb-1 mt-4 border-t border-line pt-4 text-sm font-semibold">수신 동의</h3>
            <Row k="수신 동의" v="감사 · 질문 답변 · 관심 글 · D+14 글 · 뉴스레터" />
            <Row k="수신 미동의" v="감사 · 발표 자료 · 설문 · 본인 질문에 대한 답" />
            <Row k="불참 + 미동의" v="보내지 않음" />
            <h3 className="mb-2 mt-4 border-t border-line pt-4 text-sm font-semibold">글쓰기 기준</h3>
            <p className="mb-2 text-xs text-ink-2">06_글쓰기기준 · 발송 전 자동 검사</p>
            <div className="mb-3 flex flex-wrap gap-1.5">{data.style.banned_phrases.map((p) => <Badge key={p} tone="bad">{p}</Badge>)}</div>
            {Object.entries(data.style.product_misuse).map(([w, r]) => <Row key={w} k={`'${w}'`} v={`→ ${r}`} />)}
            <Row k="한 통의 요청 수" v={`최대 ${data.style.max_requests}개`} />
            <Row k="말투" v="합니다체 · 첫 문단에 연락 이유" />
          </Card>
        </div>
      </div>

      <div id="integration-policy" tabIndex={-1} className="mt-6 min-w-0 scroll-mt-24">
        <Card title="신청 시스템 연동"
          description="신청 어드민에서 명단을 받으면 참가자별 입장 코드와 QR 주소를 반환합니다.">
          <div className="grid min-w-0 gap-6 md:grid-cols-2">
            <div>
              <h3 className="mb-2 text-sm font-semibold">받는 항목</h3>
              {Object.entries(data.integration.fields).filter(([, v]) => !v.includes("권장")).map(([k, v]) => <Row key={k} k={v} v={k} />)}
              <p className="mt-3 max-w-[62ch] text-sm leading-relaxed text-ink-2 [overflow-wrap:anywhere]">연동 주소 <span className="num">{data.integration.endpoint}</span> · {data.integration.returns}</p>
            </div>
            <div>
              <h3 className="mb-2 text-sm font-semibold">신청 양식 권장 항목</h3>
              {Object.entries(data.integration.fields).filter(([, v]) => v.includes("권장")).map(([k, v]) => <Row key={k} k={v.replace(" (권장 추가 항목)", "")} v={k} />)}
              <p className="mt-3 max-w-[62ch] text-sm leading-relaxed text-ink-2">직무와 관심 주제는 맞춤 연락의 근거가 되고, 영업 연락 동의는 리드 전달의 근거가 됩니다. 세 항목 모두 선택입니다.</p>
            </div>
          </div>
        </Card>
      </div>

      <div id="ontology-policy" tabIndex={-1} className="mt-6 min-w-0 scroll-mt-24">
        <Card title="도메인 온톨로지"
          description="연락처·계정·질문·주제·제품·글의 관계로 리드의 근거와 다음 행동을 설명합니다. 점수는 별도 모델에서 계산합니다."
          actions={<Badge tone={data.ontology.reviewed ? "good" : "warn"}>{data.ontology.reviewed ? "검수 완료" : `v${data.ontology.version} · 검수 전`}</Badge>}>
          <div className="grid min-w-0 gap-6 md:grid-cols-2">
            <div>
              <h3 className="mb-2 text-sm font-semibold">개념</h3>
              <dl className="divide-y divide-line">
                {data.ontology.concepts.map((c) => (
                  <div key={c.name} className="py-2">
                    <dt className="flex flex-wrap items-baseline gap-x-2 text-sm font-medium">{c.name}<span className="break-words text-xs font-normal text-ink-2">schema.org/{c.schema}</span></dt>
                    <dd className="mt-1 max-w-[62ch] break-words text-sm leading-relaxed text-ink-2">{c.desc}</dd>
                  </div>
                ))}
              </dl>
              <h3 className="mb-2 mt-5 text-sm font-semibold">관계</h3>
              <ul className="divide-y divide-line">
                {data.ontology.relations.map((r) => <li key={r.name} className="break-words py-2 text-sm text-ink-2">{r.from} · {r.name} → {r.to}</li>)}
              </ul>
            </div>
            <div className="space-y-5">
              <div>
                <h3 className="mb-2 text-sm font-semibold">직무별 구매 역할</h3>
                {data.ontology.buying_roles.map((r) => <Row key={r.audience} k={r.audience} v={r.role} />)}
              </div>
              <div>
                <h3 className="mb-2 text-sm font-semibold">관심 주제별 제품</h3>
                {data.ontology.topic_products.map((t) => <Row key={t.topic} k={t.topic} v={t.products.join(", ") || "제품 없음 (콘텐츠로만)"} />)}
              </div>
            </div>
          </div>
          <div className="mt-6 grid min-w-0 gap-6 border-t border-line pt-5 lg:grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)]">
            <div>
              <h3 className="mb-2 text-sm font-semibold">사전 질문별 구매 단계</h3>
              <div className="grid grid-cols-1 gap-0">
                {data.ontology.question_stages.map((q) => <Row key={q.id} k={q.question} v={q.stage ?? "-"} />)}
              </div>
            </div>
            <div>
              <h3 className="mb-2 text-sm font-semibold">회사명별 업종과 업종군</h3>
              {data.ontology.industries.map((i) => <Row key={i.industry + i.match.join()} k={i.match.map((m) => `'${m}'`).join(", ")} v={`${i.industry} · ${i.sector}`} />)}
            </div>
          </div>
        </Card>
      </div>
    </div>
  );
}

function ApprovalRules({ rules }: { rules: Finding[] }) {
  return (
    <Card title="승인 정책" description="초안에 여러 위험 요인이 있으면 가장 높은 수준을 적용합니다." pad={false}>
      <ul aria-label="승인 규칙" className="divide-y divide-line border-t border-line sm:hidden">
        {rules.map((rule) => (
          <li key={rule.code} className="px-4 py-4">
            <div className="mb-1 flex flex-wrap items-center justify-between gap-2">
              <p className="break-words text-base font-semibold leading-6">{rule.label}</p>
              <LevelBadge level={rule.level} />
            </div>
            <p className="break-words text-sm leading-relaxed text-ink-2">{rule.detail}</p>
          </li>
        ))}
      </ul>
      <div className="hidden sm:block">
        <TableScroll label="승인 정책 표">
          <table className="w-full">
            <thead><tr><th scope="col" className="th">위험 요인</th><th scope="col" className="th">처리</th><th scope="col" className="th">설명</th></tr></thead>
            <tbody>
              {rules.map((rule) => (
                <tr key={rule.code}>
                  <th scope="row" className="td whitespace-normal break-words text-left font-medium">{rule.label}</th>
                  <td className="td"><LevelBadge level={rule.level} /></td>
                  <td className="td whitespace-normal py-3 text-sm leading-relaxed text-ink-2">{rule.detail}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </TableScroll>
      </div>
    </Card>
  );
}

function Row({ k, v }: { k: string; v: string }) {
  return (
    <div className="grid grid-cols-[minmax(0,1.2fr)_minmax(0,1fr)] items-baseline gap-3 border-b border-line py-2.5 text-sm leading-relaxed last:border-0">
      <span className="text-ink-2 [overflow-wrap:anywhere]">{k}</span>
      <span className="num text-right font-medium [overflow-wrap:anywhere]">{v}</span>
    </div>
  );
}
