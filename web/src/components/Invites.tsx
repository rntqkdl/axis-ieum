/** 초대 추천: 구매 위원회에서 빠진 역할을, 그 역할에 맞는 예정 행사로 채우도록 이미 만난 분께 동반 참석을 요청합니다. */
import { useEffect, useMemo, useState } from "react";
import { useNavigate } from "react-router-dom";
import { Button, Checkbox } from "@fluentui/react-components";
import { Info, Send } from "lucide-react";
import { useAction, useApi, type PathStep } from "../lib/api";
import { PathView, STAGE_TONE } from "./Insight";
import { Badge, Callout, Card, Empty, Loading, TableScroll, useToast } from "./ui";

interface Item {
  account: string; key: string; missing_role: string; priority: "우선" | "검토";
  contact: { email: string; name: string; title: string; buying_role: string | null };
  stage: string | null; qualified: boolean; topic: string | null; last_event: string; paths: PathStep[][];
  draft_status: string | null;
}
interface Data { event: { id: string; name: string; type: string }; roles: string[]; items: Item[];
  pool: { role: string; accounts: number; event_types: string[] }[] }
const DRAFT: Record<string, string> = { pending: "검토 대기", approved: "승인됨", sent: "발송됨", skipped: "제외" };

export default function Invites({ eventId }: { eventId: string }) {
  const { data, isLoading } = useApi<Data>(`/api/onsite/${eventId}/invites`);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const act = useAction<{ emails: string[] }>();
  const toast = useToast();
  const nav = useNavigate();

  useEffect(() => {
    if (data) setSelected(new Set(data.items.filter((i) => i.priority === "우선" && !i.draft_status).map((i) => i.contact.email)));
  }, [data]);
  const open = useMemo(() => (data?.items ?? []).filter((i) => !i.draft_status), [data]);
  if (isLoading || !data) return <Loading />;
  const toggle = (email: string) => setSelected((s) => { const n = new Set(s); n.has(email) ? n.delete(email) : n.add(email); return n; });
  const reviewPath = `/review?event=${encodeURIComponent(eventId)}`;

  return (
    <div className="space-y-4">
      <Callout tone="info" title="어떻게 고르나요">
        같은 회사 참석자의 역할을 구매 위원회로 보고, {data.roles.join(" · ") || "이 행사에 맞는 역할"}이 빠진 계정 중 구매 의도가 보이는 곳
        (리드이거나 검토·결정 단계, 마케팅 수신 동의)을 고릅니다. 빠진 역할의 연락처는 없으므로 이미 만난 분께 동반 참석을 요청하고,
        한 회사에는 한 분께만 보냅니다. 메일에는 동료의 이름이나 참석 여부를 쓰지 않습니다.
      </Callout>

      <Card title={`동반 참석 요청 추천 ${data.items.length}곳`}
        description={`우선 ${data.items.filter((i) => i.priority === "우선").length}곳 · 리드이거나 결정 단계`}
        className="min-w-0 [container-type:inline-size]"
        actions={<Button appearance="primary" className="min-h-11" icon={<Send size={16} aria-hidden="true" />} disabled={!selected.size || act.isPending}
          onClick={() => act.mutateAsync({ path: `/api/onsite/${eventId}/invites`, body: { emails: [...selected] } })
            .then((r: any) => { toast(`요청 초안 ${r.saved}통을 검토함에 넣었습니다${r.skipped.length ? ` · 제외 ${r.skipped.length}` : ""}`); setSelected(new Set()); })}>
          선택한 {selected.size}곳 요청 초안 만들기</Button>} pad={false}>
        {data.items.length === 0 ? <Empty title="추천할 계정이 없습니다" /> : (
          <>
            <ul aria-label="동반 참석 요청 추천 계정" className="divide-y divide-line border-t border-line [@container_(min-width:55rem)]:hidden">
              {data.items.map((item) => (
                <li key={item.key} className="grid grid-cols-[auto_minmax(0,1fr)] gap-2 px-3 py-4 sm:px-5">
                  <Checkbox aria-label={`${item.account} 선택`} className="min-h-11"
                    checked={selected.has(item.contact.email)} disabled={Boolean(item.draft_status)}
                    onChange={() => toggle(item.contact.email)} />
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                      <h3 className="text-base font-semibold [overflow-wrap:anywhere]">{item.account}</h3>
                      {item.priority === "우선" && <Badge tone="dark">우선</Badge>}
                      {item.stage && <Badge tone={STAGE_TONE[item.stage]}>{item.stage}</Badge>}
                    </div>
                    <p className="mt-1 text-sm text-ink-2">{item.contact.name} <InviteContactDetail item={item} /></p>
                    <p className="mt-1 text-sm text-warn">{item.missing_role} 없음</p>
                    {item.paths.length > 0 && <div className="mt-2"><InvitePaths item={item} /></div>}
                    {item.draft_status && <Button size="small" appearance="subtle" className="min-h-11"
                      onClick={() => nav(reviewPath)}>{DRAFT[item.draft_status]}</Button>}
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
                    <tr key={item.key} className="row-hover" onClick={() => !item.draft_status && toggle(item.contact.email)}>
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
                        ? <button className="text-sm text-info hover:underline" onClick={(event) => { event.stopPropagation(); nav(reviewPath); }}>{DRAFT[item.draft_status]}</button>
                        : <span className="text-xs text-ink-2">추천</span>}</td>
                    </tr>
                  ))}</tbody>
                </table>
              </TableScroll>
            </div>
          </>
        )}
      </Card>

      {data.pool.map((p) => (
        <div key={p.role} className="flex items-center gap-2 text-xs text-ink-2 px-1">
          <Info size={13} className="text-ink-3" />
          {p.role}가 빠진 계정 {p.accounts}곳은 맞는 행사({p.event_types.join(" · ")})가 예정되면 같은 방식으로 추천합니다.
        </div>
      ))}
      {open.length === 0 && data.items.length > 0 && <div className="text-xs text-ink-3 px-1">모든 추천에 요청 초안을 만들었습니다. 검토함에서 승인하면 발송됩니다.</div>}
    </div>
  );
}

function InviteContactDetail({ item }: { item: Item }) {
  return [item.contact.title, item.contact.buying_role, item.qualified && "리드"].filter(Boolean).join(" · ");
}

function InvitePaths({ item }: { item: Item }) {
  return <div className="space-y-1">{item.paths.slice(0, 2).map((path, index) => <PathView key={index} path={path} />)}</div>;
}
