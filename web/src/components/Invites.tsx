/** 초대 추천: 구매 위원회에서 빠진 역할을, 그 역할에 맞는 예정 행사로 채우도록 이미 만난 분께 동반 참석을 요청합니다. */
import { useState } from "react";
import { Link } from "react-router-dom";
import { Button, Checkbox } from "@fluentui/react-components";
import { ArrowRight, FilePlus2 } from "lucide-react";
import { useAction, useApi, useAsOf, type PathStep } from "../lib/api";
import { formatKoreanDate } from "../lib/schedule";
import { PathView, STAGE_TONE } from "./Insight";
import { Badge, ErrorNote, Loading, TableScroll, useToast } from "./ui";

type DraftStatus = "pending" | "approved" | "sent" | "skipped";

interface Item {
  account: string; key: string; missing_role: string; priority: "우선" | "검토";
  contact: { email: string; name: string; title: string; buying_role: string | null };
  stage: string | null; qualified: boolean; topic: string | null; last_event: string; paths: PathStep[][];
  draft_status: DraftStatus | null;
  draft_id?: string | null;
}
interface Data {
  available: boolean; deadline: string; items: Item[];
  pool?: { role: string; accounts: number; event_types: string[] }[];
}
interface InviteResult { saved: number; skipped: { email: string; reason: string }[] }
const DRAFT: Record<DraftStatus, string> = { pending: "초안 열기", approved: "승인한 메일 열기", sent: "데모 발송 기록 열기", skipped: "제외한 메일 열기" };

export default function Invites({ eventId }: { eventId: string }) {
  const { asOf } = useAsOf();
  const { data, isLoading, error } = useApi<Data>(`/api/onsite/${encodeURIComponent(eventId)}/invites`);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [completed, setCompleted] = useState<{ asOf: string; response: InviteResult; soleEmail?: string } | null>(null);
  const act = useAction<{ emails: string[] }>();
  const toast = useToast();

  if (isLoading) return <Loading />;
  if (error || !data) return <ErrorNote error={error} />;
  const toggle = (email: string) => setSelected((s) => { const n = new Set(s); n.has(email) ? n.delete(email) : n.add(email); return n; });
  const reviewPath = `/review?event=${encodeURIComponent(eventId)}&kind=invite`;
  const reviewFor = ({ draft_status: status, draft_id: draftId }: Item) => {
    const extra = new URLSearchParams();
    if (status && status !== "pending") extra.set("status", status);
    if (draftId) extra.set("message", draftId);
    return extra.size ? `${reviewPath}&${extra}` : reviewPath;
  };
  const latest = completed?.asOf === asOf ? completed : null;
  const savedItem = latest?.soleEmail ? data.items.find((item) => item.contact.email === latest.soleEmail && item.draft_id) : undefined;
  const eligibleEmails = new Set(data.items.filter((item) => !item.draft_status).map((item) => item.contact.email));
  const selectedEmails = [...selected].filter((email) => eligibleEmails.has(email));
  const recommendedAccounts = new Set(data.items.map((item) => item.key)).size;

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-x-3 text-sm text-ink-2">
        <span className="num">초안 준비 기한 <time dateTime={data.deadline}>{formatKoreanDate(data.deadline, true)}</time></span>
        <Link to={reviewPath} className="inline-flex min-h-11 items-center gap-1 font-medium text-info hover:underline">
          검토할 초대 메일<ArrowRight size={16} className="shrink-0" aria-hidden="true" />
        </Link>
      </div>
      {latest && (
        <div className="min-w-0 border-y border-line bg-canvas/60 px-3 py-2.5">
          <div className="flex flex-wrap items-baseline justify-between gap-x-3">
            <p role="status" className="text-sm font-medium">{latest.response.saved ? `초대 초안 ${latest.response.saved}통을 저장했습니다.` : "이번에 저장한 초안이 없습니다."}</p>
            {latest.response.saved > 0 && <Link to={savedItem ? reviewFor(savedItem) : reviewPath}
              className="inline-flex min-h-11 items-center gap-1 text-sm font-medium text-info hover:underline">
              저장한 초안 열기<ArrowRight size={16} className="shrink-0" aria-hidden="true" />
            </Link>}
          </div>
          {latest.response.skipped.length > 0 && <ul aria-label="초안 생성에서 제외된 사유" className="mt-1 space-y-1 text-sm text-warn">
            {latest.response.skipped.map((row) => <li key={row.email}>{data.items.find((item) => item.contact.email === row.email)?.contact.name ?? "선택한 참가자"} · {row.reason}</li>)}
          </ul>}
        </div>
      )}
      {data.available ? (
        <section aria-labelledby="invite-accounts-heading" className="min-w-0 [container-type:inline-size]">
          <header className="mb-3 flex flex-wrap items-start justify-between gap-x-4 gap-y-2">
            <div className="min-w-0 flex-1 basis-60">
              <h4 id="invite-accounts-heading" className="text-sm font-semibold">동반 참석 요청 추천 <span className="num">{recommendedAccounts}곳</span></h4>
              <p className="mt-1 text-xs leading-5 text-ink-2">메일 수신에 동의한 기존 참석자입니다. 요청할 사람을 고르면 초안을 만들고 검토함에 저장합니다.</p>
            </div>
            <Button appearance="primary" className="min-h-11" icon={<FilePlus2 size={16} aria-hidden="true" />} disabled={!selectedEmails.length || act.isPending}
              onClick={() => act.mutate({ path: `/api/onsite/${encodeURIComponent(eventId)}/invites`, body: { emails: selectedEmails } }, {
                onSuccess: (result) => {
                  const response = result as InviteResult;
                  setCompleted({ asOf, response, soleEmail: selectedEmails.length === 1 ? selectedEmails[0] : undefined });
                  setSelected(new Set());
                },
                onError: (failure) => toast(failure.message, "bad"),
              })}>
              {act.isPending ? "초안 만드는 중…" : selectedEmails.length ? `선택한 ${selectedEmails.length}명의 초안 만들기` : "초안 만들기"}
            </Button>
          </header>
          {data.items.length === 0 ? <p className="border-t border-line py-3 text-sm text-ink-2">추천할 계정이 없습니다</p> : (
            <>
              <ul aria-label="동반 참석 요청 추천 계정" className="divide-y divide-line border-t border-line [@container_(min-width:55rem)]:hidden">
                {data.items.map((item) => (
                  <li key={`${item.key}:${item.missing_role}`} className="grid grid-cols-[auto_minmax(0,1fr)] gap-2 py-3">
                    <Checkbox aria-label={`${item.account} 선택`} className="min-h-11"
                      checked={selected.has(item.contact.email)} disabled={Boolean(item.draft_status)}
                      onChange={() => toggle(item.contact.email)} />
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                        <h5 className="text-base font-semibold [overflow-wrap:anywhere]">{item.account}</h5>
                        {item.priority === "우선" && <Badge tone="dark">우선</Badge>}
                        {item.stage && <Badge tone={STAGE_TONE[item.stage]}>{item.stage}</Badge>}
                      </div>
                      <p className="mt-1 text-sm text-ink-2">{item.contact.name} <InviteContactDetail item={item} /></p>
                      <p className="mt-1 text-sm text-warn">{item.missing_role} 없음</p>
                      {item.paths.length > 0 && <div className="mt-2"><InvitePaths item={item} /></div>}
                      {item.draft_status && <InviteStatus status={item.draft_status} name={item.contact.name} to={reviewFor(item)} />}
                    </div>
                  </li>
                ))}
              </ul>
              <div className="hidden [@container_(min-width:55rem)]:block">
                <TableScroll label="동반 참석 요청 추천 표">
                  <table className="w-full">
                    <thead><tr>
                      <th scope="col" className="th w-12"><span className="sr-only">선택</span></th>
                      <th scope="col" className="th">계정 · 빠진 역할</th><th scope="col" className="th">요청할 분</th>
                      <th scope="col" className="th">구매 단계</th><th scope="col" className="th">근거</th><th scope="col" className="th text-right">상태</th>
                    </tr></thead>
                    <tbody>{data.items.map((item) => (
                      <tr key={`${item.key}:${item.missing_role}`} className="row-hover" onClick={() => !item.draft_status && toggle(item.contact.email)}>
                        <td className="td">
                          <Checkbox aria-label={`${item.account} 선택`} checked={selected.has(item.contact.email)} disabled={Boolean(item.draft_status)}
                            onClick={(event) => event.stopPropagation()} onChange={() => toggle(item.contact.email)} />
                        </td>
                        <td className="td">
                          <div className="flex flex-wrap items-center gap-1.5 font-semibold">{item.account}{item.priority === "우선" && <Badge tone="dark">우선</Badge>}</div>
                          <div className="mt-0.5 text-xs text-warn">{item.missing_role} 없음</div>
                        </td>
                        <td className="td">
                          <div className="font-medium">{item.contact.name}</div>
                          <p className="text-xs text-ink-2"><InviteContactDetail item={item} /></p>
                        </td>
                        <td className="td">{item.stage ? <Badge tone={STAGE_TONE[item.stage]}>{item.stage}</Badge> : <span className="text-xs text-ink-2">—</span>}</td>
                        <td className="td min-w-[16rem] whitespace-normal py-3"><InvitePaths item={item} /></td>
                        <td className="td text-right">{item.draft_status
                          ? <InviteStatus status={item.draft_status} name={item.contact.name} to={reviewFor(item)} />
                          : <span className="text-xs text-ink-2">추천</span>}</td>
                      </tr>
                    ))}</tbody>
                  </table>
                </TableScroll>
              </div>
            </>
          )}
        </section>
      ) : (
        <p className="text-sm text-ink-2">초대 준비 기한이 지났습니다. 만들어 둔 초안과 발송 기록은 검토함에서 확인할 수 있습니다.</p>
      )}

      {!!data.pool?.length && (
        <section className="border-t border-line pt-3" aria-label="다음 행사 기획 후보">
          <h4 className="text-sm font-semibold">다음 행사 기획 후보</h4>
          <p className="mb-2 mt-1 text-xs text-ink-2">다음 역할의 참여가 필요하지만, 초대할 예정 행사가 아직 없습니다.</p>
          <ul className="divide-y divide-line text-sm">
            {data.pool.map((item) => (
              <li key={item.role} className="grid gap-x-3 gap-y-1 py-2 sm:grid-cols-[minmax(0,1fr)_minmax(0,1.25fr)]">
                <span className="font-medium">{item.role} 공백 <span className="num text-warn">{item.accounts}곳</span></span>
                <span className="text-xs text-ink-2">기획 후보 · {item.event_types.join(", ")}</span>
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}

function InviteStatus({ status, name, to }: { status: DraftStatus; name: string; to: string }) {
  return <Link to={to} aria-label={`${name} ${DRAFT[status]}`}
    className="inline-flex min-h-11 items-center text-sm text-info hover:underline" onClick={(event) => event.stopPropagation()}>
    {DRAFT[status]}
  </Link>;
}

function InviteContactDetail({ item }: { item: Item }) {
  return [item.contact.title, item.contact.buying_role, item.qualified && "리드"].filter(Boolean).join(" · ");
}

function InvitePaths({ item }: { item: Item }) {
  return <div className="space-y-1">{item.paths.slice(0, 2).map((path, index) => <PathView key={index} path={path} />)}</div>;
}
