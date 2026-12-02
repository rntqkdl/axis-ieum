import { Fragment, useId, useRef } from "react";
import { Link, useLocation, useSearchParams } from "react-router-dom";
import { Button, Input } from "@fluentui/react-components";
import { Building2, ChevronLeft, ChevronRight, Search } from "lucide-react";
import { useApi, type Account, type PersonBrief } from "../lib/api";
import { graphHref } from "../lib/ontologyNavigation";
import { Avatar, Badge, Empty, ErrorNote, Loading, PageHeader, ScoreBar, Segmented, TierBadge, type Tone, TableScroll } from "../components/ui";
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
const PAGE_SIZE = 25;

export default function Contacts() {
  const [params, setParams] = useSearchParams();
  const { pathname, search } = useLocation();
  const tab = params.get("view") === "accounts" ? "accounts" : "contacts";
  const seg = segments.find(({ value }) => value === params.get("segment"))?.value ?? "all";
  const q = params.get("q") ?? "";
  const { data, error, isLoading } = useApi<PersonBrief[]>(`/api/contacts?q=${encodeURIComponent(q)}${seg !== "all" ? `&segment=${seg}` : ""}`);
  const { data: accounts, error: accountError, isLoading: loadingAccounts } = useApi<Account[]>("/api/accounts");
  const directory = pathname + search;
  const results = useRef<HTMLDivElement>(null);
  const resultCount = tab === "contacts" ? data?.length ?? 0 : accounts?.length ?? 0;
  const pages = Math.max(1, Math.ceil(resultCount / PAGE_SIZE));
  const requestedPage = Number(params.get("page"));
  const page = Number.isInteger(requestedPage) ? Math.max(1, Math.min(pages, requestedPage)) : 1;
  const start = (page - 1) * PAGE_SIZE;

  function updateParam(name: string, value: string, replace = false) {
    setParams((current) => {
      const next = new URLSearchParams(current);
      if (value) next.set(name, value);
      else next.delete(name);
      if (name === "view" || name === "q" || name === "segment") next.delete("page");
      if (name === "page") next.delete("account");
      return next;
    }, { replace });
  }

  function changePage(next: number) {
    updateParam("page", next > 1 ? String(next) : "");
    requestAnimationFrame(() => {
      results.current?.scrollIntoView?.({ block: "start" });
      results.current?.focus({ preventScroll: true });
    });
  }

  const contactList = isLoading ? <Loading /> : error || !data ? <ErrorNote error={error} /> : (
    <ContactList contacts={data.slice(start, start + PAGE_SIZE)} directory={directory} />
  );

  return (
    <>
      <PageHeader title="연락처 · 계정"
        description={tab === "contacts" ? "참가자를 찾아 행사 이력과 수신 동의 정보를 확인하세요."
          : "같은 회사의 참가자와 구매 역할을 함께 확인하세요."}
        actions={<Link to="/leads?view=open" className="inline-flex min-h-11 items-center gap-1.5 text-sm font-medium text-info underline-offset-4 hover:underline">
          연락 업무 열기<ChevronRight size={16} aria-hidden="true" />
        </Link>} />
      <Segmented<Tab> className="mb-4 w-full border-b border-line [&_button]:!rounded-none [&_button[aria-pressed=true]]:!border-b-brand [&_button[aria-pressed=true]]:!bg-brand-50 [&_button[aria-pressed=true]]:!text-info"
        label="연락처와 계정 보기" value={tab}
        onChange={(value) => updateParam("view", value === "accounts" ? value : "")}
        options={[{ value: "contacts", label: "연락처" }, { value: "accounts", label: "복수 참석 계정" }]} />

      <div ref={results} tabIndex={-1} role="region" aria-label={tab === "contacts" ? "연락처 결과" : "계정 결과"}>
        {tab === "contacts" ? (
          <div className="min-w-0 border-y border-line bg-white">
            <div className="flex min-w-0 flex-wrap items-center justify-between gap-x-4 gap-y-2.5 border-b border-line bg-canvas px-3 py-3 sm:px-4">
              <div className="grid w-full min-w-0 items-center gap-x-3 gap-y-1.5 sm:flex sm:w-auto sm:flex-wrap">
                <Input className="min-h-11 w-full min-w-0 sm:w-64" aria-label="연락처 검색" contentBefore={<Search size={16} aria-hidden="true" />}
                  placeholder="이름, 회사, 이메일" value={q} onChange={(_, item) => updateParam("q", item.value, true)} />
                <p aria-live="polite" className="num text-xs text-ink-2">{data && !error ? `결과 ${data.length}명` : ""}</p>
              </div>
              <Segmented<Seg> className="w-full grid-cols-2 max-sm:!grid sm:w-auto" label="연락처 상태" value={seg}
                onChange={(value) => updateParam("segment", value === "all" ? "" : value)} options={segments} />
            </div>
            {contactList}
          </div>
        ) : loadingAccounts ? <Loading /> : accountError || !accounts ? <ErrorNote error={accountError} /> : (
          <Accounts accounts={accounts} visible={accounts.slice(start, start + PAGE_SIZE)} directory={directory} open={params.get("account")}
            onOpen={(key) => updateParam("account", key ?? "")} />
        )}
      </div>
      {pages > 1 && !(tab === "contacts" ? isLoading || error : loadingAccounts || accountError) && (
        <nav aria-label={tab === "contacts" ? "연락처 페이지" : "계정 페이지"}
          className="mt-4 flex flex-wrap items-center justify-between gap-2 border-t border-line pt-3">
          <p className="num text-xs text-ink-2" role="status">{resultCount}건 중 {start + 1}–{Math.min(start + PAGE_SIZE, resultCount)}건</p>
          <div className="flex items-center gap-1.5">
            <Button appearance="subtle" type="button" aria-label="이전 페이지" className="!min-h-11 !min-w-11"
              icon={<ChevronLeft size={18} aria-hidden="true" />} disabled={page === 1} onClick={() => changePage(page - 1)} />
            <span className="num text-sm font-medium" aria-label={`${pages}페이지 중 ${page}페이지`}>{page} / {pages}</span>
            <Button appearance="subtle" type="button" aria-label="다음 페이지" className="!min-h-11 !min-w-11"
              icon={<ChevronRight size={18} aria-hidden="true" />} disabled={page >= pages} onClick={() => changePage(page + 1)} />
          </div>
        </nav>
      )}
    </>
  );
}

function ContactList({ contacts, directory }: { contacts: PersonBrief[]; directory: string }) {
  if (contacts.length === 0) return <Empty title="찾는 연락처가 없습니다" />;
  return (
    <>
      <ul aria-label="연락처 목록" className="divide-y divide-line min-[1200px]:hidden">
        {contacts.map((person) => (
          <li key={person.email} className="px-4 pb-4 sm:px-5">
            <ContactLink person={person} directory={directory} />
            <div className="ml-11 space-y-1.5">
              <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                <ContactStage person={person} />
                {person.tier ? <TierBadge tier={person.tier} label={person.tier_label} /> : null}
              </div>
              <div className="flex flex-wrap items-baseline gap-x-3 gap-y-0.5 text-xs leading-5 text-ink-2">
                <span className="num">참석 {person.attended}회</span>
                <span className="num">리드 점수 {person.score}</span>
                <span className={person.consent ? undefined : "font-medium text-warn"}>{person.consent ? "수신 동의" : "수신 미동의"}</span>
              </div>
            </div>
          </li>
        ))}
      </ul>
      <div className="hidden min-[1200px]:block">
        <TableScroll label="연락처 표">
        <table className="w-full min-w-[40rem]">
          <thead><tr>
            <th scope="col" className="th">연락처</th><th scope="col" className="th">단계</th>
            <th scope="col" className="th">우선순위</th><th scope="col" className="th">리드 점수</th>
            <th scope="col" className="th text-right">참석</th><th scope="col" className="th">수신</th>
          </tr></thead>
          <tbody>
            {contacts.map((p) => (
              <tr key={p.email} className="hover:bg-canvas">
                <th scope="row" className="td min-w-[10rem] whitespace-normal py-0 text-left font-normal">
                  <ContactLink person={p} directory={directory} />
                </th>
                <td className="td"><ContactStage person={p} /></td>
                <td className="td"><TierBadge tier={p.tier} label={p.tier_label} /></td>
                <td className="td"><ScoreBar score={p.score} compact /></td>
                <td className="td text-right num">{p.attended}</td>
                <td className="td"><span className={p.consent ? "text-xs text-ink-2" : "text-xs font-medium text-warn"}>{p.consent ? "동의" : "미동의"}</span></td>
              </tr>
            ))}
          </tbody>
        </table>
        </TableScroll>
      </div>
    </>
  );
}

function ContactLink({ person, directory }: { person: PersonBrief; directory: string }) {
  const affiliation = [person.company, person.title].filter(Boolean).join(" · ");
  return (
    <Link to={`/contacts/${encodeURIComponent(person.email)}`} state={{ directory }} data-scroll-row={`contact:${person.email}`}
      className="group flex min-h-12 items-center gap-3 py-3 hover:text-brand focus-visible:text-brand">
      <Avatar name={person.name} size={32} />
      <div className="min-w-0 flex-1">
        <p className="break-words text-base font-semibold leading-6 underline-offset-4 group-hover:underline">{person.name}</p>
        {affiliation && <p className="mt-0.5 break-words text-sm leading-5 text-ink-2">{affiliation}</p>}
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
  if (!account.insight) return "구매 역할 정보 없음";
  if (account.insight.committee_complete) return "핵심 역할 갖춤";
  return account.insight.missing_core.map((role) => role === "구매자" ? "구매자(HR·교육) 초대" : "후원자(경영진) 초대").join(" · ");
}

function Accounts({ accounts, visible, directory, open, onOpen }: {
  accounts: Account[]; visible: Account[]; directory: string; open: string | null; onOpen: (key: string | null) => void;
}) {
  const id = useId();
  const contacts = accounts.reduce((total, account) => total + account.contacts, 0);
  const withLead = accounts.filter((account) => account.qualified > 0).length;

  if (accounts.length === 0) return <div className="border-y border-line bg-white"><Empty title="복수 참석 계정이 없습니다" /></div>;

  return (
    <div className="min-w-0 border-y border-line bg-white">
      <dl className="grid grid-cols-3 divide-x divide-line border-b border-line bg-canvas px-1 py-3 sm:px-2 sm:py-4">
        {[
          { label: "계정", value: `${accounts.length}곳` },
          { label: "참석자", value: `${contacts}명` },
          { label: "리드 기준 충족 계정", value: `${withLead}곳` },
        ].map(({ label, value }) => (
          <div key={label} className="grid min-w-0 content-start gap-0.5 px-2 sm:px-4">
            <dt className="min-h-10 break-words text-xs leading-5 text-ink-2 sm:min-h-0">{label}</dt>
            <dd className="num text-base font-semibold">{value}</dd>
          </div>
        ))}
      </dl>
      <ul aria-label="복수 참석 계정 목록" className="divide-y divide-line min-[1200px]:hidden">
        {visible.map((account, index) => {
          const expanded = open === account.key;
          const rowId = `${id}-compact-${index}`;
          return (
            <li key={account.key} className={expanded ? "bg-brand-50/50 px-4 pb-4 sm:px-5" : "px-4 pb-4 sm:px-5"}>
              <Button type="button" appearance="subtle" aria-expanded={expanded} aria-controls={rowId}
                onClick={() => onOpen(expanded ? null : account.key)}
                icon={<Building2 size={17} aria-hidden="true" />}
                className="min-h-12 w-full justify-start gap-1.5 text-left">
                <span className="min-w-0 flex-1 break-words text-base font-semibold leading-6">{account.account}</span>
                <ChevronRight size={16} className={expanded ? "shrink-0 rotate-90" : "shrink-0"} aria-hidden="true" />
              </Button>
              <div className="ml-1 flex flex-wrap items-baseline gap-x-2">
                <p className="min-w-0 flex-[1_1_10rem] break-words text-sm font-medium leading-6" title={account.insight?.action ?? undefined}>{nextAccountAction(account)}</p>
                <AccountGraphLink account={account} directory={directory} />
              </div>
              <div className="ml-1 flex flex-wrap items-center gap-x-3 gap-y-1.5">
                {account.insight?.stage && <Badge tone={BUY_STAGE_TONE[account.insight.stage]}>{account.insight.stage}</Badge>}
                <span className="num text-xs text-ink-2">최고 점수 {account.max_score}</span>
                <span className="num text-xs text-ink-2">리드 {account.qualified}명</span>
              </div>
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
              {visible.map((a, index) => {
                const expanded = open === a.key;
                const rowId = `${id}-${index}`;
                return (
                  <Fragment key={a.key}>
                    <tr className={expanded ? "bg-brand-50/70" : "hover:bg-canvas"}>
                      <th scope="row" className="td whitespace-normal py-0 text-left font-normal">
                        <Button type="button" appearance="subtle" aria-expanded={expanded} aria-controls={rowId}
                          onClick={() => onOpen(expanded ? null : a.key)} icon={<Building2 size={16} aria-hidden="true" />}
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
                      <td className="td whitespace-normal text-xs text-ink-2" title={a.insight?.action ?? undefined}>
                        <p className="text-sm font-medium text-ink">{nextAccountAction(a)}</p>
                        <AccountGraphLink account={a} directory={directory} />
                      </td>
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
    </div>
  );
}

function AccountGraphLink({ account, directory }: { account: Account; directory: string }) {
  const [path, search] = directory.split("?", 2);
  const params = new URLSearchParams(search);
  params.set("account", account.key);
  return <Link to={graphHref({ account: account.key, from: `${path}?${params}` })}
    data-scroll-row={`account:${account.key}`}
    aria-label={`${account.account} 관계 그래프 보기`} className="inline-flex min-h-11 items-center px-1 text-xs font-medium text-info hover:underline">
    관계 그래프 보기
  </Link>;
}

function AccountMembers({ account, directory }: { account: Account; directory: string }) {
  return (
    <ul aria-label={`${account.account}의 연락처`} className="grid gap-x-4 divide-y divide-line sm:grid-cols-2 sm:divide-y-0 min-[1440px]:grid-cols-3">
      {account.members.map((member) => (
        <li key={member.email} className="min-w-0">
          <Link to={`/contacts/${encodeURIComponent(member.email)}`} state={{ directory }} data-scroll-row={`account:${account.key}:contact:${member.email}`}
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
