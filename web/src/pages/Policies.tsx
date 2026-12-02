import { useLayoutEffect } from "react";
import { Link, useLocation } from "react-router-dom";
import { useApi, type Finding } from "../lib/api";
import { Badge, ErrorNote, LevelBadge, Loading, PageHeader } from "../components/ui";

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
  { id: "outreach-policy", label: "연락 정책" },
  { id: "scoring-policy", label: "리드 기준" },
  { id: "integration-policy", label: "신청 연동" },
  { id: "ontology-policy", label: "구매 역할·주제" },
];

const lowRiskRule: Finding = {
  code: "no-risk",
  label: "검토·차단 사유 없음",
  level: "auto",
  detail: "수신 조건을 충족하고 개별 검토 사유가 없는 초안은 검토함에서 일괄 승인할 수 있습니다.",
};

const consentRule: Finding = {
  code: "consent_required",
  label: "최신 수신 조건 불충족",
  level: "block",
  detail: "현재 동의와 참석 상태에 맞지 않는 초안은 승인하거나 발송 기록을 남길 수 없습니다.",
};

function openPolicyDetails(id: string) {
  const destination = document.getElementById(id);
  if (destination instanceof HTMLDetailsElement) destination.open = true;
}

export default function Policies() {
  const { hash } = useLocation();
  const { data, error, isLoading } = useApi<Data>("/api/policies", false);
  useLayoutEffect(() => {
    if (data && hash) openPolicyDetails(hash.slice(1));
  }, [data, hash]);
  if (isLoading) return <Loading />;
  if (error || !data) return <ErrorNote error={error} />;
  const e = data.scoring.engagement;
  const approval = data.approval.map((rule) => rule.code === "unreviewed_answer" ? {
    ...rule, detail: "답변을 검수하면 이 사유가 해소됩니다. 다른 검토·차단 사유가 있다면 해당 기준이 계속 적용됩니다.",
  } : rule);
  const approvalRules = [
    ...(approval.some((rule) => rule.code === consentRule.code) ? [] : [consentRule]),
    ...approval,
    lowRiskRule,
  ];

  return (
    <div className="mx-auto w-full min-w-0 max-w-6xl">
      <PageHeader title="정책" description="메일을 승인하거나 수정해야 하는 이유와 연락 가능 기준을 확인합니다."
        actions={<Link to="/review?level=block" className="btn-secondary">수정할 메일 보기</Link>} />
      <div className="grid min-w-0 items-start gap-5 min-[900px]:grid-cols-[11rem_minmax(0,1fr)] min-[900px]:gap-8">
        <nav aria-label="정책 목차" className="flex min-w-0 flex-wrap gap-x-2 border-y border-line min-[900px]:sticky min-[900px]:top-[calc(var(--workspace-header-height,4rem)+1rem)] min-[900px]:grid min-[900px]:border-b-0 min-[900px]:pt-2">
          <p className="hidden pb-1 pt-1 text-sm font-semibold text-ink min-[900px]:block">목차</p>
          {sections.map(({ id, label }) => (
            <a key={id} href={`#${id}`} aria-current={hash === `#${id}` ? "location" : undefined}
              className="flex min-h-11 items-center border-b-2 border-transparent px-2 text-sm font-medium text-ink-2 hover:text-info hover:underline aria-[current=location]:border-brand aria-[current=location]:text-info min-[900px]:border-b-0 min-[900px]:border-s-2 min-[900px]:ps-3"
              onClick={() => openPolicyDetails(id)}>{label}</a>
          ))}
        </nav>
        <div className="min-w-0 border-t border-line-strong pt-4">
          <section id="approval-policy" tabIndex={-1} aria-labelledby="approval-policy-title" className="mb-6 min-w-0">
            <h2 className="section-title !text-xl" id="approval-policy-title">승인 정책</h2>
            <p className="mb-2 mt-2 border-s-2 border-brand ps-3 text-sm leading-6 text-ink-2">사유가 여러 개면 가장 엄격한 처리 기준을 적용합니다.</p>
            <ApprovalRules rules={approvalRules} />
          </section>

          <section id="outreach-policy" tabIndex={-1} aria-labelledby="outreach-policy-title" className="mb-6 min-w-0 border-t border-line pt-5">
            <h2 className="section-title mb-3 !text-xl" id="outreach-policy-title">연락 정책</h2>
            <div className="grid min-w-0 gap-5 min-[1080px]:grid-cols-2 min-[1080px]:gap-7">
              <div>
                <h3 className="mb-1 text-sm font-semibold">수신 동의</h3>
                <Row k="수신 동의" v="감사 · 질문 답변 · 관심 글 · D+14 글 · 다음 행사 초대 · 뉴스레터" prose />
                <Row k="수신 미동의 참석자" v="감사 · 발표 자료 · 설문 · 본인 질문에 대한 답" prose />
                <Row k="불참 + 미동의" v="보내지 않음" />
              </div>
              <div>
                <h3 className="mb-1 text-sm font-semibold">발송 빈도</h3>
                <Row k="마케팅 메일 최소 간격" v={`${data.frequency.min_gap_days}일`} />
                <Row k="적용 대상" v="관심 주제 새 글(D+14), 다음 행사 초대" prose />
                <Row k="기준점" v="감사 메일, 자료 전달, 신청한 다음 행사의 감사 메일 예정일" prose />
              </div>
            </div>
            <details className="mt-4 border-t border-line">
              <summary className="w-fit min-h-11 cursor-pointer py-3 text-sm font-medium hover:text-info">운영 목표와 글쓰기 기준</summary>
              <div className="grid min-w-0 gap-5 pb-3 min-[1080px]:grid-cols-2 min-[1080px]:gap-7">
                <div>
                  <h3 className="mb-1 text-sm font-semibold">운영 목표</h3>
                  <Row k="행사 후 D+2 이내 맞춤 발송 기록률" v={`${data.targets.north_star_pct}%`} />
                  <Row k="행사 후 첫 연락 일정" v={`D+${data.targets.first_touch_days}`} />
                  <Row k="본인 신호에 맞춘 메일 비율" v={`${data.targets.explicit_share_pct}%`} />
                  <Row k="설문 식별률" v={`${data.targets.survey_identified_pct}%`} />
                </div>
                <div>
                  <h3 className="mb-1 text-sm font-semibold">글쓰기 기준</h3>
                  <p className="mb-2 text-xs text-ink-2">초안을 만들거나 수정할 때 검사합니다.</p>
                  <Row k="금지 표현" v={data.style.banned_phrases.join(" · ")} prose />
                  {Object.entries(data.style.product_misuse).map(([w, r]) => <Row key={w} k={`'${w}'`} v={r} />)}
                  <Row k="한 통의 요청 수" v={`최대 ${data.style.max_requests}개`} />
                  <Row k="말투" v="합니다체 · 첫 문단에 연락 이유" />
                </div>
              </div>
            </details>
          </section>

          <section id="scoring-policy" tabIndex={-1} aria-labelledby="scoring-policy-title" className="mb-6 min-w-0 border-t border-line pt-5">
            <h2 className="section-title mb-3 !text-xl" id="scoring-policy-title">리드 전달 기준</h2>
            <div className="grid min-w-0 gap-5 min-[1080px]:grid-cols-2 min-[1080px]:gap-7">
              <div>
                <h3 className="mb-1 text-sm font-semibold">점수와 관계없이 전달하는 신호</h3>
                <ul className="divide-y divide-line">
                  {Object.entries(data.scoring.triggers).map(([key, text]) => (
                    <li key={key} className="py-2.5 text-sm text-ink-2">{key === "staff_follow_up" ? "담당자가 확인한 현장 요청·연락 약속" : text}</li>
                  ))}
                </ul>
                <Row k="연락 기한 (SLA)" v={`${data.scoring.handoff_sla_days}일`} />
              </div>
              <div>
                <h3 className="mb-1 text-sm font-semibold">업무 우선순위</h3>
                {Object.entries(data.scoring.tiers).map(([k, v]) => <Row key={k} k={`P${k}`} v={v} />)}
              </div>
            </div>
            <details className="mt-4 border-t border-line">
              <summary className="w-fit min-h-11 cursor-pointer py-3 text-sm font-medium hover:text-info">점수 계산 기준</summary>
              <div className="grid min-w-0 gap-5 pb-3 min-[1080px]:grid-cols-2 min-[1280px]:grid-cols-3">
                <div>
                  <h3 className="mb-2 text-sm font-semibold">점수별 단계</h3>
                  {data.scoring.stages.map((s) => <Row key={s.key} k={s.label} v={`${s.min}점 이상`} />)}
                </div>
                <div>
                  <h3 className="mb-2 text-sm font-semibold">적합도 · 직무</h3>
                  {Object.entries(data.scoring.fit.audience).map(([k, v]) => <Row key={k} k={k} v={`+${v}`} />)}
                </div>
                <div>
                  <h3 className="mb-2 text-sm font-semibold">관여도</h3>
                  <Row k="행사 참석" v={`+${e.attended_once}`} />
                  <Row k="2회 이상 참석" v={`+${e.repeat_attendance}`} />
                  <Row k="구체적 사전 질문" v={`+${e.asked_question}`} />
                  <Row k="설문 응답" v={`+${e.survey_responded}`} />
                  {Object.entries(e.adoption).map(([k, v]) => <Row key={k} k={`도입 검토 ${k}`} v={`+${v}`} />)}
                  <Row k="같은 회사 참석자" v={`+${e.account_peers}`} />
                </div>
              </div>
            </details>
          </section>

          <details id="integration-policy" className="min-w-0 border-t border-line">
            <summary className="w-fit min-h-11 cursor-pointer py-4 font-semibold hover:text-info">신청 시스템 연동</summary>
            <div className="pb-5">
              <div className="grid min-w-0 gap-5 min-[1080px]:grid-cols-2">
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
            </div>
          </details>

          <details id="ontology-policy" className="min-w-0 border-t border-line">
            <summary className="w-fit min-h-11 cursor-pointer py-4 font-semibold hover:text-info">
              구매 역할·주제 분류 기준
              <Badge className="ml-2" tone={data.ontology.reviewed ? "good" : "warn"}>{data.ontology.reviewed ? "검수 완료" : `v${data.ontology.version} · 검수 전`}</Badge>
            </summary>
            <div className="pb-5">
              <p className="mb-3 text-sm text-ink-2">질문·주제·제품·글의 관계에서 리드의 근거와 다음 행동을 확인할 수 있습니다.</p>
              <div className="grid min-w-0 gap-5 min-[1080px]:grid-cols-2">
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
              <div className="mt-6 grid min-w-0 gap-5 border-t border-line pt-5 min-[1080px]:grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)]">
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
            </div>
          </details>
        </div>
      </div>
    </div>
  );
}

function ApprovalRules({ rules }: { rules: Finding[] }) {
  return (
    <ul aria-label="승인 규칙" className="divide-y divide-line">
      {rules.map((rule) => (
        <li key={rule.code} className="grid items-baseline gap-2 py-3.5 min-[1080px]:grid-cols-[minmax(11rem,0.8fr)_minmax(0,1.2fr)] min-[1080px]:gap-5">
          <div className="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-1">
            <span className="break-words text-sm font-semibold">{rule.label}</span>
            {rule.level === "auto" ? <Badge tone="neutral">일괄 승인 가능</Badge> : <LevelBadge level={rule.level} />}
          </div>
          <p className="break-words text-sm leading-6 text-ink-2">{rule.detail}</p>
        </li>
      ))}
    </ul>
  );
}

function Row({ k, v, prose = false }: { k: string; v: string; prose?: boolean }) {
  return prose ? (
    <div className="grid gap-0.5 border-b border-line py-2.5 text-sm leading-relaxed last:border-0 sm:grid-cols-[minmax(0,0.85fr)_minmax(0,1.15fr)] sm:gap-3">
      <span className="font-medium [overflow-wrap:anywhere]">{k}</span>
      <span className="text-ink-2 [overflow-wrap:anywhere]">{v}</span>
    </div>
  ) : (
    <div className="grid grid-cols-[minmax(0,1.2fr)_minmax(0,1fr)] items-baseline gap-3 border-b border-line py-2.5 text-sm leading-relaxed last:border-0">
      <span className="text-ink-2 [overflow-wrap:anywhere]">{k}</span>
      <span className="num text-right font-medium [overflow-wrap:anywhere]">{v}</span>
    </div>
  );
}
