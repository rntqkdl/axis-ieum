import { useState } from "react";
import { ToggleButton } from "@fluentui/react-components";
import { CheckCircle2 } from "lucide-react";
import { useAction, useApi, type Gap } from "../lib/api";
import { CONTENT_SHARE_COLORS, Legend, ShareCompare } from "../components/charts";
import { Callout, Card, ErrorNote, Loading, PageHeader, Segmented, fmtDate, useToast, TableScroll } from "../components/ui";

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
      <Segmented<Tab> className="mb-5" label="콘텐츠 보기" value={tab} onChange={setTab} options={[
        { value: "answers", label: "답변 라이브러리", count: data.answers.length },
        { value: "gap", label: "수요와 공급" }, { value: "articles", label: "발행 글", count: data.articles.length }]} />
      {tab === "answers" && <Answers answers={data.answers} reviewed={reviewed} />}
      {tab === "gap" && <GapView gap={data.gap} />}
      {tab === "articles" && (
        <Card title="발행 글" pad={false}>
          <ul aria-label="발행 글 목록" className="divide-y divide-line border-t border-line min-[880px]:hidden">
            {data.articles.map((article) => (
              <li key={article.article_no} className="px-4 py-4 sm:px-5">
                <h3 className="break-words text-base font-semibold leading-6">{article.title}</h3>
                <p className="mt-1 flex flex-wrap gap-x-3 gap-y-1 text-sm leading-6 text-ink-2">
                  <span>{article.topic}</span><span>{article.audience}</span>
                </p>
                <p className="mt-1 flex flex-wrap gap-x-3 gap-y-1 text-xs text-ink-2">
                  <time dateTime={article.published_on} className="num">{fmtDate(article.published_on, true)}</time><span>{article.channel}</span>
                </p>
              </li>
            ))}
          </ul>
          <div className="hidden min-[880px]:block">
          <TableScroll label="발행 글 표">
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
          </TableScroll>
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
    <Card title="답변 라이브러리" description={`검수 완료 ${reviewed} / ${answers.length}종 · 검수한 답변은 후속 메일에 재사용됩니다.`} pad={false}>
      <div className="divide-y divide-line border-t border-line">
        {answers.map((a) => (
          <article key={a.id} className="grid min-w-0 grid-cols-1 items-start gap-5 px-4 py-5 sm:px-6 sm:py-6 min-[1050px]:grid-cols-[minmax(0,1fr)_minmax(15rem,0.42fr)] min-[1050px]:gap-8">
            <div className="min-w-0">
              <h3 className="max-w-[62ch] break-words text-base font-semibold leading-6 sm:text-lg sm:leading-7">{a.question}</h3>
              <div className="mt-2 flex flex-wrap items-baseline gap-x-3 gap-y-1 text-xs text-ink-2"><span>{a.topic}</span>
                <span className="num">질문 {a.asked} · 사용 {a.used}</span>
                {a.needs_sales && <span className="font-medium text-warn">영업 답변{a.sales_reason ? ` · ${a.sales_reason}` : ""}</span>}</div>
              {a.needs_sales
                ? <p className="mt-3 max-w-[62ch] break-words text-sm leading-relaxed text-ink-2"><span className="font-medium">메일에서는 담당자 연락을 안내합니다.</span> 영업 담당 참고 정보 {a.answer}</p>
                : <p className="mt-3 max-w-[62ch] break-words text-sm leading-relaxed text-ink-2">{a.answer}</p>}
            </div>
            <div className="grid min-w-0 items-end gap-3 border-t border-line pt-4 sm:grid-cols-[minmax(0,1fr)_auto] min-[1050px]:grid-cols-1 min-[1050px]:justify-items-start min-[1050px]:border-l min-[1050px]:border-t-0 min-[1050px]:pl-5 min-[1050px]:pt-0">
              <div className="min-w-0 text-sm">
                <h4 className="mb-1 text-sm font-medium">연결 글</h4>
                {a.articles.length === 0 ? <p className="text-xs text-ink-2">연결된 글 없음</p> : (
                  <ul className="space-y-1">
                    {a.articles.map((x) => (
                      <li key={x.no} className="break-words leading-5 text-ink-2">
                        <time dateTime={x.published_on} className="num mr-2 text-xs">{fmtDate(x.published_on)}</time>{x.title}
                      </li>
                    ))}
                  </ul>
                )}
              </div>
              {!a.needs_sales && (
                <ToggleButton type="button" checked={a.reviewed} disabled={act.isPending} className="min-h-11 justify-self-start"
                  aria-label={`${a.question} 검수 상태`}
                  icon={a.reviewed ? <CheckCircle2 size={16} aria-hidden="true" /> : undefined}
                  onClick={() => act.mutate({ path: `/api/content/answers/${a.id}/review`, body: { reviewed: !a.reviewed } }, {
                    onSuccess: () => toast(a.reviewed ? "검수를 취소했습니다" : "검수 완료 · 이 답변을 쓴 초안이 자동 승인 대상이 됩니다"),
                    onError: () => toast("검수 상태를 저장하지 못했습니다", "bad"),
                  })}>
                  {a.reviewed ? "검수 완료" : "검수하기"}
                </ToggleButton>
              )}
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
    <div className="grid min-w-0 grid-cols-1 items-start gap-6 min-[1100px]:grid-cols-[minmax(0,1.15fr)_minmax(0,1fr)]">
      <Card title="청중 구성 대비 글 공급" description="행사 후기 제외 · 비중 차이(%p)">
        <div className="mb-4"><Legend items={[{ label: "참석자 비중", color: CONTENT_SHARE_COLORS.attendees }, { label: "글 비중", color: CONTENT_SHARE_COLORS.articles }]} /></div>
        <ShareCompare rows={gap.audiences.map((a) => ({ label: a.audience, a: a.attendee_share, b: a.article_share, aRaw: a.attendees, bRaw: a.articles }))} />
        {gap.audiences[0] && <div className="mt-5"><Callout tone="warn" title="경영진 대상 글이 부족합니다">
          경영진의 참석 비중은 {gap.audiences[0].attendee_share}%, 대상 글 비중은 {gap.audiences[0].article_share}%입니다. 다음 분기에는 경영진 대상 글을 늘려 직함 추정에 따른 검토를 줄일 수 있습니다.
        </Callout></div>}
      </Card>
      <Card title="주제별 수요" description="사전 질문 + 설문 관심 주제 응답 수, 그리고 발행 글 수" pad={false}>
        <TableScroll label="주제별 수요 표">
        <table className="w-full table-fixed [&_.td]:px-2.5 sm:[&_.td]:px-4 [&_.th]:px-2.5 sm:[&_.th]:px-4">
          <thead><tr><th scope="col" className="th">주제</th><th scope="col" className="th w-[44%]">수요</th><th scope="col" className="th w-[16%] text-right">글</th></tr></thead>
          <tbody>{gap.topics.map((t) => (
            <tr key={t.topic}>
              <th scope="row" className="td whitespace-normal break-words text-left font-medium">{t.topic}</th>
              <td className="td">
                <div className="flex min-w-0 flex-col gap-1 min-[520px]:flex-row min-[520px]:items-center min-[520px]:gap-2">
                  <div aria-hidden="true" className="flex h-2 min-h-2 min-w-0 overflow-hidden rounded-full bg-line min-[520px]:flex-1">
                    <div className="bg-brand" style={{ width: `${(t.questions / maxDemand) * 100}%` }} />
                    <div className="bg-brand-100" style={{ width: `${(t.interest / maxDemand) * 100}%` }} />
                  </div>
                  <span className="num shrink-0 text-xs text-ink-2 min-[520px]:w-14 min-[520px]:text-right">{t.questions} + {t.interest}</span>
                </div>
              </td>
              <td className="td text-right num">{t.articles}</td>
            </tr>))}</tbody>
        </table>
        </TableScroll>
        <div className="border-t border-line px-4 py-3 text-sm leading-6 text-ink-2 sm:px-5">진한 막대는 사전 질문, 연한 막대는 설문 관심 주제입니다. 공급 격차는 대상 독자별 비교에서 더 뚜렷합니다.</div>
      </Card>
    </div>
  );
}
