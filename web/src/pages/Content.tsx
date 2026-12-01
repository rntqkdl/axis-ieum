import { useState } from "react";
import { CheckCircle2, Circle } from "lucide-react";
import { useAction, useApi, type Gap } from "../lib/api";
import { Legend, ShareCompare } from "../components/charts";
import { Callout, Card, ErrorNote, Loading, PageHeader, Segmented, fmtDate, useToast } from "../components/ui";

interface Answer { id: string; question: string; topic: string; answer: string; asked: number; used: number; reviewed: boolean;
  needs_sales: boolean; sales_reason: string | null;
  articles: { no: number; title: string; published_on: string }[] }
interface Article { article_no: number; published_on: string; channel: string; title: string; topic: string; audience: string; url: string }
interface Data { answers: Answer[]; gap: Gap; articles: Article[] }
type Tab = "answers" | "gap" | "articles";

export default function Content() {
  const { data, error, isLoading } = useApi<Data>("/api/content", false);
  const [tab, setTab] = useState<Tab>("answers");
  if (isLoading) return <Loading />;
  if (error || !data) return <ErrorNote error={error} />;
  const reviewed = data.answers.filter((a) => a.reviewed).length;

  return (
    <>
      <PageHeader title="콘텐츠" />
      <div className="mb-4 [&>div]:max-w-full [&>div]:flex-wrap"><Segmented<Tab> value={tab} onChange={setTab} options={[
        { value: "answers", label: "답변 라이브러리", count: data.answers.length },
        { value: "gap", label: "수요와 공급" }, { value: "articles", label: "발행 글", count: data.articles.length }]} /></div>
      {tab === "answers" && <Answers answers={data.answers} reviewed={reviewed} />}
      {tab === "gap" && <GapView gap={data.gap} />}
      {tab === "articles" && (
        <Card pad={false}>
          <div className="max-w-full overflow-x-auto" role="region" aria-label="발행 글 표" tabIndex={0}>
          <table className="w-full min-w-[39rem]">
            <thead><tr><th scope="col" className="th">발행일</th><th scope="col" className="th">제목</th><th scope="col" className="th">주제</th><th scope="col" className="th">대상 독자</th><th scope="col" className="th">채널</th></tr></thead>
            <tbody>{data.articles.map((a) => (
              <tr key={a.article_no}>
                <td className="td num text-sm text-ink-2">{fmtDate(a.published_on, true)}</td>
                <td className="td min-w-[13rem] whitespace-normal break-words py-2 font-medium">{a.title}</td>
                <td className="td text-sm text-ink-2">{a.topic}</td>
                <td className="td text-sm text-ink-2">{a.audience}</td>
                <td className="td text-sm text-ink-2">{a.channel}</td>
              </tr>))}</tbody>
          </table>
          </div>
        </Card>
      )}
    </>
  );
}

function Answers({ answers, reviewed }: { answers: Answer[]; reviewed: number }) {
  const act = useAction<{ reviewed: boolean }>();
  const toast = useToast();
  return (
    <Card title="답변 라이브러리" description={`검수 완료 ${reviewed} / ${answers.length}종 · 질문 수가 많은 순`} pad={false}>
      <p className="px-4 pb-4 text-sm leading-6 text-ink-2 sm:px-5">검수한 답변은 후속 메일에 재사용됩니다.</p>
      <div className="divide-y divide-line border-t border-line">
        {answers.map((a) => (
          <article key={a.id} className="grid min-w-0 grid-cols-1 items-start gap-3 px-4 py-4 sm:px-5 xl:grid-cols-[minmax(0,1fr)_minmax(8rem,0.38fr)_auto] xl:gap-5">
            <div className="min-w-0">
              <h3 className="break-words text-base font-semibold">{a.question}</h3>
              <div className="mt-1 flex flex-wrap items-baseline gap-2 text-xs text-ink-2"><span>{a.topic}</span>
                {a.needs_sales && <span className="font-medium text-warn">영업 답변{a.sales_reason ? ` · ${a.sales_reason}` : ""}</span>}</div>
              {a.needs_sales
                ? <p className="mt-2 break-words text-sm leading-6 text-ink-2"><span className="font-medium">메일에서는 담당자 연락을 안내합니다.</span> 영업 담당 참고 정보 {a.answer}</p>
                : <p className="text-sm text-ink-2 mt-1.5 leading-6">{a.answer}</p>}
            </div>
            <div className="min-w-0 text-sm">
              <h4 className="mb-1 text-xs font-medium text-ink-2">연결 글</h4>
              {a.articles.map((x) => <div key={x.no} className="break-words leading-5 text-ink-2"><span className="num mr-2 text-xs">{fmtDate(x.published_on)}</span>{x.title}</div>)}
              {a.articles.length === 0 && <p className="text-xs text-ink-2">연결된 글 없음</p>}
            </div>
            <div className="flex flex-wrap items-center justify-between gap-2 xl:flex-col xl:items-end">
              <div className="num text-xs text-ink-2">질문 {a.asked} · 사용 {a.used}</div>
              {!a.needs_sales && <button type="button" aria-pressed={a.reviewed} onClick={() => act.mutate({ path: `/api/content/answers/${a.id}/review`, body: { reviewed: !a.reviewed } },
                { onSuccess: () => toast(a.reviewed ? "검수를 취소했습니다" : "검수 완료 · 이 답변을 쓴 초안이 자동 승인 대상이 됩니다") })}
                className={a.reviewed ? "btn-secondary min-h-11 text-sm text-good" : "btn-primary min-h-11 text-sm"}>
                {a.reviewed ? <><CheckCircle2 size={16} aria-hidden="true" />검수 완료</> : <><Circle size={16} aria-hidden="true" />검수하기</>}
              </button>}
            </div>
          </article>
        ))}
      </div>
    </Card>
  );
}

function GapView({ gap }: { gap: Gap }) {
  const maxDemand = Math.max(1, ...gap.topics.map((t) => t.questions + t.interest));
  return (
    <div className="grid min-w-0 grid-cols-1 gap-4 xl:grid-cols-2">
      <Card title="청중 구성 대비 글 공급" description="행사 후기 제외 · 비중 차이(%p)">
        <div className="mb-4 [&>div]:flex-wrap"><Legend items={[{ label: "참석자 비중", color: "#2A6FDB" }, { label: "글 비중", color: "#C2417A" }]} /></div>
        <ShareCompare rows={gap.audiences.map((a) => ({ label: a.audience, a: a.attendee_share, b: a.article_share, aRaw: a.attendees, bRaw: a.articles }))} />
        {gap.audiences[0] && <div className="mt-5"><Callout tone="warn" title="경영진 대상 글이 부족합니다">
          경영진의 참석 비중은 {gap.audiences[0].attendee_share}%, 대상 글 비중은 {gap.audiences[0].article_share}%입니다. 다음 분기에는 경영진 대상 글을 늘려 직함 추정에 따른 검토를 줄일 수 있습니다.
        </Callout></div>}
      </Card>
      <Card title="주제별 수요" description="사전 질문 + 설문 관심 주제 응답 수, 그리고 발행 글 수" pad={false}>
        <div className="max-w-full overflow-x-auto" role="region" aria-label="주제별 수요 표" tabIndex={0}>
        <table className="w-full min-w-[23rem]">
          <thead><tr><th scope="col" className="th">주제</th><th scope="col" className="th w-[45%]">수요</th><th scope="col" className="th text-right">글</th></tr></thead>
          <tbody>{gap.topics.map((t) => (
            <tr key={t.topic}>
              <td className="td">{t.topic}</td>
              <td className="td">
                <div className="flex items-center gap-2">
                  <div className="flex h-2 rounded-full overflow-hidden flex-1 bg-[#F1F0EC]">
                    <div className="bg-brand" style={{ width: `${(t.questions / maxDemand) * 100}%` }} />
                    <div className="bg-[#8DB49B]" style={{ width: `${(t.interest / maxDemand) * 100}%` }} />
                  </div>
                  <span className="num text-2xs text-ink-3 w-16 text-right">{t.questions} + {t.interest}</span>
                </div>
              </td>
              <td className="td text-right num">{t.articles}</td>
            </tr>))}</tbody>
        </table>
        </div>
        <div className="border-t border-line px-4 py-3 text-sm leading-6 text-ink-2 sm:px-5">진한 막대는 사전 질문, 연한 막대는 설문 관심 주제입니다. 공급 격차는 대상 독자별 비교에서 더 뚜렷합니다.</div>
      </Card>
    </div>
  );
}
