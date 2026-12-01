import { Fragment, useMemo, useState } from "react";
import { Link, useNavigate, useSearchParams } from "react-router-dom";
import { Building2, ChevronRight } from "lucide-react";
import { useApi, type Account, type PersonBrief } from "../lib/api";
import { Avatar, Badge, Card, Empty, ErrorNote, Loading, PageHeader, ScoreBar, Segmented, TierBadge, type Tone } from "../components/ui";
import { CommitteeChips, STAGE_TONE as BUY_STAGE_TONE } from "../components/Insight";

export const STAGE_TONE: Record<string, Tone> = { MQL: "brand", 관여: "info", 참석자: "neutral" };
type Tab = "contacts" | "accounts";
type Seg = "all" | "qualified" | "repeat" | "no_consent";

export default function Contacts() {
  const [params, setParams] = useSearchParams();
  const [tab, setTab] = useState<Tab>("contacts");
  const [seg, setSeg] = useState<Seg>("all");
  const q = params.get("q") ?? "";
  const { data, error, isLoading } = useApi<PersonBrief[]>(`/api/contacts?q=${encodeURIComponent(q)}${seg !== "all" ? `&segment=${seg}` : ""}`);
  const { data: accounts } = useApi<Account[]>("/api/accounts");
  const nav = useNavigate();

  return (
    <>
      <PageHeader title="연락처 · 계정" />
      <div className="mb-4 flex min-w-0 flex-wrap items-center gap-2 sm:gap-3 [&>div]:max-w-full [&>div]:flex-wrap">
        <Segmented<Tab> value={tab} onChange={setTab} options={[
          { value: "contacts", label: "연락처", count: tab === "contacts" ? data?.length : undefined },
          { value: "accounts", label: "복수 참석 계정", count: accounts?.length }]} />
        {tab === "contacts" && <>
          <Segmented<Seg> value={seg} onChange={setSeg} options={[
            { value: "all", label: "전체" }, { value: "qualified", label: "리드 기준 충족" },
            { value: "repeat", label: "재참석" }, { value: "no_consent", label: "수신 미동의" }]} />
          <input aria-label="연락처 검색" className="input min-h-11 w-full min-w-0 sm:w-64" placeholder="이름, 회사, 이메일" value={q}
            onChange={(e) => setParams(e.target.value ? { q: e.target.value } : {})} />
        </>}
      </div>

      {tab === "contacts" ? (
        isLoading ? <Loading /> : error || !data ? <ErrorNote error={error} /> : data.length === 0 ? <div className="card"><Empty title="찾는 연락처가 없습니다" /></div> : (
          <Card pad={false}>
            <div className="max-w-full overflow-x-auto" role="region" aria-label="연락처 표" tabIndex={0}>
            <table className="w-full min-w-[47rem]">
              <thead><tr>
                <th scope="col" className="th">연락처</th><th scope="col" className="th">우선순위</th><th scope="col" className="th">단계</th><th scope="col" className="th">리드 점수</th>
                <th scope="col" className="th text-right">참석</th><th scope="col" className="th">수신</th><th scope="col" className="th">관심 주제</th><th scope="col" className="th w-8"><span className="sr-only">상세</span></th>
              </tr></thead>
              <tbody>
                {data.slice(0, 200).map((p) => (
                  <tr key={p.email} className="row-hover" onClick={() => nav(`/contacts/${encodeURIComponent(p.email)}`)}>
                    <td className="td whitespace-normal py-2"><div className="flex min-w-[9rem] max-w-[16rem] items-center gap-3"><Avatar name={p.name} size={28} />
                      <div className="min-w-0"><Link to={`/contacts/${encodeURIComponent(p.email)}`} onClick={(event) => event.stopPropagation()}
                        className="font-medium text-ink underline-offset-4 hover:text-brand hover:underline">{p.name}</Link><p className="break-words text-xs leading-5 text-ink-2">{[p.company, p.title].filter(Boolean).join(" · ")}</p></div></div></td>
                    <td className="td"><TierBadge tier={p.tier} label={p.tier_label} /></td>
                    <td className="td"><Badge tone={STAGE_TONE[p.stage] ?? "neutral"}>{p.stage}</Badge>{p.qualified && p.stage !== "MQL" && <Badge tone="dark" className="ml-1">요청</Badge>}</td>
                    <td className="td"><ScoreBar score={p.score} compact /></td>
                    <td className="td text-right num">{p.attended}</td>
                    <td className="td">{p.consent ? <span className="text-xs text-good">동의</span> : <span className="text-xs text-warn">미동의</span>}</td>
                    <td className="td max-w-[220px] truncate text-xs text-ink-2">{p.interests.join(", ") || <span className="text-ink-4">-</span>}</td>
                    <td className="td text-ink-3"><ChevronRight size={16} aria-hidden="true" /></td>
                  </tr>
                ))}
              </tbody>
            </table>
            </div>
            {data.length > 200 && <div className="px-4 py-3 text-2xs text-ink-3 border-t border-line">점수순 상위 200명을 표시합니다. 검색으로 좁히세요.</div>}
          </Card>
        )
      ) : <Accounts accounts={accounts ?? []} />}
    </>
  );
}

function Accounts({ accounts }: { accounts: Account[] }) {
  const [open, setOpen] = useState<string | null>(null);
  const summary = useMemo(() => ({
    contacts: accounts.reduce((s, a) => s + a.contacts, 0),
    withLead: accounts.filter((a) => a.qualified > 0).length,
  }), [accounts]);
  return (
    <Card title={`복수 참석 계정 ${accounts.length}곳`} description={`연락처 ${summary.contacts}명 · 리드가 있는 계정 ${summary.withLead}곳`} pad={false}>
      <div className="max-w-full overflow-x-auto" role="region" aria-label="복수 참석 계정 표" tabIndex={0}>
      <table className="w-full min-w-[50rem]">
        <thead><tr>
          <th scope="col" className="th">계정</th><th scope="col" className="th">업종</th><th scope="col" className="th">구매 위원회</th><th scope="col" className="th">구매 단계</th>
          <th scope="col" className="th">최고 점수</th><th scope="col" className="th">리드</th><th scope="col" className="th">다음 행동</th>
        </tr></thead>
        <tbody>
          {accounts.map((a) => (
            <Fragment key={a.key}>
              <tr className="row-hover" onClick={() => setOpen(open === a.key ? null : a.key)}>
                <td className="td whitespace-normal py-2"><button type="button" aria-expanded={open === a.key}
                  onClick={(event) => { event.stopPropagation(); setOpen(open === a.key ? null : a.key); }}
                  className="flex min-h-11 min-w-[8rem] items-center gap-2 text-left font-medium hover:text-brand">
                  <Building2 size={16} className="shrink-0 text-ink-3" aria-hidden="true" /><span className="break-words">{a.account}</span>
                  <ChevronRight size={16} className={open === a.key ? "shrink-0 rotate-90 text-brand" : "shrink-0 text-ink-3"} aria-hidden="true" />
                </button></td>
                <td className="td text-xs text-ink-2">{a.insight?.industry}{a.insight?.sector && a.insight.sector !== a.insight.industry && <span> · {a.insight.sector}</span>}</td>
                <td className="td">{a.insight && <CommitteeChips account={a.insight} />}</td>
                <td className="td">{a.insight?.stage ? <Badge tone={BUY_STAGE_TONE[a.insight.stage]}>{a.insight.stage}</Badge> : <span className="text-ink-4 text-xs">-</span>}</td>
                <td className="td"><ScoreBar score={a.max_score} compact /></td>
                <td className="td">{a.qualified ? <Badge tone="brand">{a.qualified}명</Badge> : <span className="text-ink-4 text-xs">-</span>}</td>
                <td className="td text-xs" title={a.insight?.action ?? ""}>
                  {!a.insight || a.insight.committee_complete ? <span className="text-good">핵심 역할 갖춤</span>
                    : <span className="text-ink-2">{a.insight.missing_core.map((r) => r === "구매자" ? "구매자(HR·교육) 초대" : "후원자(경영진) 초대").join(" · ")}</span>}
                </td>
              </tr>
              {open === a.key && (
                <tr><td colSpan={7} className="border-b border-line bg-canvas px-4 py-2">
                  <div className="grid w-[min(100%,calc(100vw_-_4rem))] grid-cols-1 divide-y divide-line sm:w-full sm:grid-cols-2 sm:divide-y-0 xl:grid-cols-3">
                    {a.members.map((m) => (
                      <Link key={m.email} to={`/contacts/${encodeURIComponent(m.email)}`} className="flex min-h-11 items-center gap-3 px-2 py-2 text-left hover:text-brand">
                        <Avatar name={m.name} size={26} /><div className="min-w-0 flex-1"><div className="text-sm font-medium">{m.name}</div><div className="truncate text-xs text-ink-2">{m.title}</div></div>
                        <ScoreBar score={m.score} compact />
                      </Link>
                    ))}
                  </div>
                </td></tr>
              )}
            </Fragment>
          ))}
        </tbody>
      </table>
      </div>
    </Card>
  );
}
