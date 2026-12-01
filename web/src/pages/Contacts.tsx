import { Fragment, useId, useState } from "react";
import { Link, useLocation, useSearchParams } from "react-router-dom";
import { Button, Input } from "@fluentui/react-components";
import { Building2, ChevronRight, Search } from "lucide-react";
import { useApi, type Account, type PersonBrief } from "../lib/api";
import { Avatar, Badge, Card, Empty, ErrorNote, Loading, PageHeader, ScoreBar, Segmented, TierBadge, type Tone, TableScroll } from "../components/ui";
import { CommitteeChips, STAGE_TONE as BUY_STAGE_TONE } from "../components/Insight";

export const STAGE_TONE: Record<string, Tone> = { MQL: "brand", 관여: "info", 참석자: "neutral" };
type Tab = "contacts" | "accounts";
type Seg = "all" | "qualified" | "repeat" | "no_consent";

const segments: { value: Seg; label: string }[] = [
  { value: "all", label: "전체" },
  { value: "qualified", label: "리드 기준 충족" },
  { value: "repeat", label: "재참석" },
  { value: "no_consent", label: "수신 미동의" },
];

export default function Contacts() {
  const [params, setParams] = useSearchParams();
  const { pathname, search } = useLocation();
  const tab = params.get("view") === "accounts" ? "accounts" : "contacts";
  const seg = segments.find(({ value }) => value === params.get("segment"))?.value ?? "all";
  const q = params.get("q") ?? "";
  const { data, error, isLoading } = useApi<PersonBrief[]>(`/api/contacts?q=${encodeURIComponent(q)}${seg !== "all" ? `&segment=${seg}` : ""}`);
  const { data: accounts, error: accountError, isLoading: loadingAccounts } = useApi<Account[]>("/api/accounts");
  const directory = pathname + search;

  function updateParam(name: string, value: string, replace = false) {
    setParams((current) => {
      const next = new URLSearchParams(current);
      if (value) next.set(name, value);
      else next.delete(name);
      return next;
    }, { replace });
  }

  const contactList = isLoading ? <Loading /> : error || !data ? <ErrorNote error={error} /> : (
    <ContactList contacts={data} directory={directory} />
  );

  return (
    <>
      <PageHeader title="연락처 · 계정" />
      <Segmented<Tab> className="mb-4" label="연락처와 계정 보기" value={tab}
        onChange={(value) => updateParam("view", value === "accounts" ? value : "")}
        options={[{ value: "contacts", label: "연락처" }, { value: "accounts", label: "복수 참석 계정", count: accounts?.length }]} />

      {tab === "contacts" ? (
        <Card pad={false}>
          <div className="flex min-w-0 flex-col gap-3 border-b border-line px-4 pt-4 sm:px-5">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <h2 className="text-base font-semibold">
                {q.trim() ? "검색 결과" : "연락처"}
                <span aria-live="polite" className="num ml-2 text-sm font-normal text-ink-2">{data && !error ? `${data.length}명` : ""}</span>
              </h2>
              <Input className="w-full min-w-0 sm:w-64" aria-label="연락처 검색" contentBefore={<Search size={16} aria-hidden="true" />}
                placeholder="이름, 회사, 이메일" value={q} onChange={(_, item) => updateParam("q", item.value, true)} />
            </div>
            <Segmented<Seg> label="연락처 상태" value={seg}
              onChange={(value) => updateParam("segment", value === "all" ? "" : value)} options={segments} />
          </div>
          {contactList}
        </Card>
      ) : loadingAccounts ? <Loading /> : accountError || !accounts ? <ErrorNote error={accountError} /> : (
        <Accounts accounts={accounts} directory={directory} />
      )}
    </>
  );
}

function ContactList({ contacts, directory }: { contacts: PersonBrief[]; directory: string }) {
  if (contacts.length === 0) return <Empty title="찾는 연락처가 없습니다" />;

  return (
    <>
      <TableScroll label="연락처 표">
        <table className="w-full min-w-[44rem]">
          <thead><tr>
            <th scope="col" className="th">연락처</th><th scope="col" className="th">우선순위</th>
            <th scope="col" className="th">단계</th><th scope="col" className="th">리드 점수</th>
            <th scope="col" className="th text-right">참석</th><th scope="col" className="th">수신</th>
            <th scope="col" className="th">관심 주제</th>
          </tr></thead>
          <tbody>
            {contacts.slice(0, 200).map((p) => (
              <tr key={p.email} className="hover:bg-canvas">
                <th scope="row" className="td whitespace-normal py-0 text-left font-normal">
                  <Link to={`/contacts/${encodeURIComponent(p.email)}`} state={{ directory }}
                    className="flex min-h-12 min-w-[9rem] max-w-[19rem] items-center gap-3 py-2 hover:text-brand focus-visible:text-brand">
                    <Avatar name={p.name} size={28} />
                    <div className="min-w-0 flex-1">
                      <span className="break-words font-semibold underline-offset-4 hover:underline">{p.name}</span>
                      <p className="break-words text-xs leading-5 text-ink-2">{[p.company, p.title].filter(Boolean).join(" · ")}</p>
                    </div>
                    <ChevronRight size={14} className="shrink-0 text-ink-3" aria-hidden="true" />
                  </Link>
                </th>
                <td className="td"><TierBadge tier={p.tier} label={p.tier_label} /></td>
                <td className="td"><Badge tone={STAGE_TONE[p.stage] ?? "neutral"}>{p.stage}</Badge>{p.qualified && p.stage !== "MQL" && <Badge tone="dark" className="ml-1">요청</Badge>}</td>
                <td className="td"><ScoreBar score={p.score} compact /></td>
                <td className="td text-right num">{p.attended}</td>
                <td className="td"><span className="text-xs text-ink-2">{p.consent ? "동의" : "미동의"}</span></td>
                <td className="td max-w-[14rem] whitespace-normal break-words text-xs leading-5 text-ink-2">{p.interests.join(", ") || "—"}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </TableScroll>
      {contacts.length > 200 && <p className="px-4 py-3 text-xs text-ink-2 sm:px-5">점수순 상위 200명을 표시합니다. 검색으로 범위를 좁힐 수 있습니다.</p>}
    </>
  );
}

function Accounts({ accounts, directory }: { accounts: Account[]; directory: string }) {
  const [open, setOpen] = useState<string | null>(null);
  const id = useId();
  const contacts = accounts.reduce((total, account) => total + account.contacts, 0);
  const withLead = accounts.filter((account) => account.qualified > 0).length;

  if (accounts.length === 0) return <Card pad={false}><Empty title="복수 참석 계정이 없습니다" /></Card>;

  return (
    <Card title={`복수 참석 계정 ${accounts.length}곳`} description={`연락처 ${contacts}명 · 리드가 있는 계정 ${withLead}곳`} pad={false}>
      <TableScroll label="복수 참석 계정 표">
        <table className="w-full min-w-[50rem]">
          <thead><tr>
            <th scope="col" className="th">계정</th><th scope="col" className="th">업종</th>
            <th scope="col" className="th">구매 위원회</th><th scope="col" className="th">구매 단계</th>
            <th scope="col" className="th">최고 점수</th><th scope="col" className="th">리드</th><th scope="col" className="th">다음 행동</th>
          </tr></thead>
          <tbody>
            {accounts.map((a, index) => {
              const expanded = open === a.key;
              const rowId = `${id}-${index}`;
              return (
                <Fragment key={a.key}>
                  <tr className="hover:bg-canvas">
                    <th scope="row" className="td whitespace-normal py-0 text-left font-normal">
                      <Button type="button" appearance="subtle" aria-expanded={expanded} aria-controls={rowId}
                        onClick={() => setOpen(expanded ? null : a.key)} icon={<Building2 size={16} aria-hidden="true" />}
                        className="min-h-11 gap-2 pr-2 text-left">
                        {a.account}
                        <ChevronRight size={14} className={expanded ? "ml-1 rotate-90" : "ml-1"} aria-hidden="true" />
                      </Button>
                    </th>
                    <td className="td text-xs text-ink-2">{a.insight?.industry}{a.insight?.sector && a.insight.sector !== a.insight.industry && <span> · {a.insight.sector}</span>}</td>
                    <td className="td">{a.insight && <CommitteeChips account={a.insight} />}</td>
                    <td className="td">{a.insight?.stage ? <Badge tone={BUY_STAGE_TONE[a.insight.stage]}>{a.insight.stage}</Badge> : <span className="text-xs text-ink-3">—</span>}</td>
                    <td className="td"><ScoreBar score={a.max_score} compact /></td>
                    <td className="td">{a.qualified ? <Badge tone="brand">{a.qualified}명</Badge> : <span className="text-xs text-ink-3">—</span>}</td>
                    <td className="td text-xs" title={a.insight?.action ?? ""}>
                      {!a.insight || a.insight.committee_complete ? <span className="text-ink-2">핵심 역할 갖춤</span>
                        : <span className="text-ink-2">{a.insight.missing_core.map((r) => r === "구매자" ? "구매자(HR·교육) 초대" : "후원자(경영진) 초대").join(" · ")}</span>}
                    </td>
                  </tr>
                  <tr id={rowId} hidden={!expanded}>
                    <td colSpan={7} className="border-b border-line bg-canvas px-4 py-2">
                      {expanded && <ul className="grid w-[min(100%,calc(100vw_-_4rem))] grid-cols-1 divide-y divide-line sm:w-full sm:grid-cols-2 sm:divide-y-0 xl:grid-cols-3">
                        {a.members.map((m) => (
                          <li key={m.email}>
                            <Link to={`/contacts/${encodeURIComponent(m.email)}`} state={{ directory }}
                              className="flex min-h-11 items-center gap-3 px-2 py-2 hover:text-brand">
                              <Avatar name={m.name} size={26} />
                              <div className="min-w-0 flex-1"><div className="text-sm font-medium">{m.name}</div><div className="truncate text-xs text-ink-2">{m.title}</div></div>
                              <ScoreBar score={m.score} compact />
                            </Link>
                          </li>
                        ))}
                      </ul>}
                    </td>
                  </tr>
                </Fragment>
              );
            })}
          </tbody>
        </table>
      </TableScroll>
    </Card>
  );
}
