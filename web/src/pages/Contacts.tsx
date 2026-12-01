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
      <Segmented<Tab> className="mb-5" label="연락처와 계정 보기" value={tab}
        onChange={(value) => updateParam("view", value === "accounts" ? value : "")}
        options={[{ value: "contacts", label: "연락처" }, { value: "accounts", label: "복수 참석 계정", count: accounts?.length }]} />

      {tab === "contacts" ? (
        <Card pad={false}>
          <div className="flex min-w-0 flex-col gap-3 border-b border-line px-4 pb-3 pt-4 sm:px-5">
            <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
              <h2 className="text-base font-semibold tracking-tight">
                {q.trim() ? "검색 결과" : "연락처"}
                <span aria-live="polite" className="num ml-2 text-sm font-normal text-ink-2">{data && !error ? `${data.length}명` : ""}</span>
              </h2>
              <Input className="min-h-11 w-full min-w-0 sm:w-72" aria-label="연락처 검색" contentBefore={<Search size={16} aria-hidden="true" />}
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
  const visible = contacts.slice(0, 200);

  return (
    <>
      <ul aria-label="연락처 목록" className="divide-y divide-line min-[1200px]:hidden">
        {visible.map((person) => (
          <li key={person.email} className="px-4 pb-4 sm:px-5">
            <ContactLink person={person} directory={directory} />
            <div className="ml-11 flex flex-wrap items-center gap-x-3 gap-y-2">
              {person.tier ? <TierBadge tier={person.tier} label={person.tier_label} /> : null}
              <ContactStage person={person} />
              <span className="num text-xs text-ink-2">리드 점수 {person.score}</span>
            </div>
            <p className="ml-11 mt-1.5 flex flex-wrap gap-x-3 gap-y-1 text-xs leading-5 text-ink-2">
              <span className="num">참석 {person.attended}회</span>
              <span>{person.consent ? "수신 동의" : "수신 미동의"}</span>
            </p>
            {person.interests.length > 0 && (
              <p className="ml-11 mt-1 break-words text-xs leading-5 text-ink-2">
                <span className="sr-only">관심 주제 </span>{person.interests.join(", ")}
              </p>
            )}
          </li>
        ))}
      </ul>
      <div className="hidden min-[1200px]:block">
        <TableScroll label="연락처 표">
        <table className="w-full min-w-[46rem]">
          <thead><tr>
            <th scope="col" className="th">연락처</th><th scope="col" className="th">우선순위</th>
            <th scope="col" className="th">단계</th><th scope="col" className="th">리드 점수</th>
            <th scope="col" className="th text-right">참석</th><th scope="col" className="th">수신</th>
            <th scope="col" className="th">관심 주제</th>
          </tr></thead>
          <tbody>
            {visible.map((p) => (
              <tr key={p.email} className="hover:bg-canvas">
                <th scope="row" className="td min-w-[10rem] whitespace-normal py-0 text-left font-normal">
                  <ContactLink person={p} directory={directory} />
                </th>
                <td className="td"><TierBadge tier={p.tier} label={p.tier_label} /></td>
                <td className="td"><ContactStage person={p} /></td>
                <td className="td"><ScoreBar score={p.score} compact /></td>
                <td className="td text-right num">{p.attended}</td>
                <td className="td"><span className="text-xs text-ink-2">{p.consent ? "동의" : "미동의"}</span></td>
                <td className="td max-w-[14rem] whitespace-normal break-words text-xs leading-5 text-ink-2">{p.interests.join(", ") || "—"}</td>
              </tr>
            ))}
          </tbody>
        </table>
        </TableScroll>
      </div>
      {contacts.length > 200 && <p className="border-t border-line px-4 py-3 text-sm text-ink-2 sm:px-5">점수순 상위 200명을 표시합니다. 검색으로 범위를 좁힐 수 있습니다.</p>}
    </>
  );
}

function ContactLink({ person, directory }: { person: PersonBrief; directory: string }) {
  const affiliation = [person.company, person.title].filter(Boolean).join(" · ");
  return (
    <Link to={`/contacts/${encodeURIComponent(person.email)}`} state={{ directory }}
      className="group flex min-h-12 items-center gap-3 py-3 hover:text-brand focus-visible:text-brand">
      <Avatar name={person.name} size={32} />
      <div className="min-w-0 flex-1">
        <p className="break-words text-base font-semibold leading-6 underline-offset-4 group-hover:underline min-[1200px]:text-sm">{person.name}</p>
        {affiliation && <p className="mt-0.5 break-words text-sm leading-5 text-ink-2 min-[1200px]:text-xs">{affiliation}</p>}
      </div>
      <ChevronRight size={16} className="shrink-0 text-ink-3" aria-hidden="true" />
    </Link>
  );
}

function ContactStage({ person }: { person: PersonBrief }) {
  return (
    <span className="inline-flex flex-wrap items-center gap-1">
      <Badge tone={STAGE_TONE[person.stage] ?? "neutral"}>{person.stage}</Badge>
      {person.qualified && person.stage !== "MQL" && <Badge tone="dark">요청</Badge>}
    </span>
  );
}

function nextAccountAction(account: Account) {
  if (!account.insight || account.insight.committee_complete) return "핵심 역할 갖춤";
  return account.insight.missing_core.map((role) => role === "구매자" ? "구매자(HR·교육) 초대" : "후원자(경영진) 초대").join(" · ");
}

function Accounts({ accounts, directory }: { accounts: Account[]; directory: string }) {
  const [open, setOpen] = useState<string | null>(null);
  const id = useId();
  const contacts = accounts.reduce((total, account) => total + account.contacts, 0);
  const withLead = accounts.filter((account) => account.qualified > 0).length;

  if (accounts.length === 0) return <Card pad={false}><Empty title="복수 참석 계정이 없습니다" /></Card>;

  return (
    <Card title={`복수 참석 계정 ${accounts.length}곳`} description={`연락처 ${contacts}명 · 리드가 있는 계정 ${withLead}곳`} pad={false}>
      <ul aria-label="복수 참석 계정 목록" className="divide-y divide-line border-t border-line min-[1200px]:hidden">
        {accounts.map((account, index) => {
          const expanded = open === account.key;
          const rowId = `${id}-compact-${index}`;
          return (
            <li key={account.key} className="px-4 pb-4 sm:px-5">
              <Button type="button" appearance="subtle" aria-expanded={expanded} aria-controls={rowId}
                onClick={() => setOpen(expanded ? null : account.key)}
                icon={<Building2 size={17} aria-hidden="true" />}
                className="min-h-12 w-full justify-start gap-1.5 text-left">
                <span className="min-w-0 flex-1 break-words text-base font-semibold leading-6">{account.account}</span>
                <ChevronRight size={16} className={expanded ? "shrink-0 rotate-90" : "shrink-0"} aria-hidden="true" />
              </Button>
              <div className="ml-1 flex flex-wrap items-center gap-x-3 gap-y-2">
                {account.insight?.stage && <Badge tone={BUY_STAGE_TONE[account.insight.stage]}>{account.insight.stage}</Badge>}
                <span className="num text-xs text-ink-2">최고 점수 {account.max_score}</span>
                <span className="num text-xs text-ink-2">리드 {account.qualified}명</span>
              </div>
              <p className="ml-1 mt-2 break-words text-sm leading-6 text-ink-2" title={account.insight?.action ?? undefined}>{nextAccountAction(account)}</p>
              <div id={rowId} hidden={!expanded}>
                {expanded && (
                  <div className="mt-3 space-y-3 border-t border-line pt-3">
                    {account.insight && (
                      <div className="space-y-2">
                        <p className="break-words text-sm text-ink-2">{[account.insight.industry, account.insight.sector !== account.insight.industry && account.insight.sector].filter(Boolean).join(" · ")}</p>
                        <CommitteeChips account={account.insight} />
                      </div>
                    )}
                    <AccountMembers account={account} directory={directory} />
                  </div>
                )}
              </div>
            </li>
          );
        })}
      </ul>
      <div className="hidden min-[1200px]:block">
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
                    <td className="td whitespace-normal text-xs text-ink-2" title={a.insight?.action ?? undefined}>{nextAccountAction(a)}</td>
                  </tr>
                  <tr id={rowId} hidden={!expanded}>
                    <td colSpan={7} className="border-b border-line bg-canvas px-4 py-2">
                      {expanded && <AccountMembers account={a} directory={directory} />}
                    </td>
                  </tr>
                </Fragment>
              );
            })}
          </tbody>
        </table>
      </TableScroll>
      </div>
    </Card>
  );
}

function AccountMembers({ account, directory }: { account: Account; directory: string }) {
  return (
    <ul aria-label={`${account.account}의 연락처`} className="grid gap-x-4 divide-y divide-line sm:grid-cols-2 sm:divide-y-0 min-[1440px]:grid-cols-3">
      {account.members.map((member) => (
        <li key={member.email} className="min-w-0">
          <Link to={`/contacts/${encodeURIComponent(member.email)}`} state={{ directory }}
            className="flex min-h-12 items-center gap-3 py-2 hover:text-brand">
            <Avatar name={member.name} size={28} />
            <div className="min-w-0 flex-1">
              <span className="break-words text-sm font-medium">{member.name}</span>
              {member.title && <p className="break-words text-xs leading-5 text-ink-2">{member.title}</p>}
            </div>
            <span className="num shrink-0 text-sm text-ink-2" aria-label={`리드 점수 ${member.score}`}>{member.score}</span>
          </Link>
        </li>
      ))}
    </ul>
  );
}
