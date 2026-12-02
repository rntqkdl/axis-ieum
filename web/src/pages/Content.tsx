import { useEffect, useId, useRef, useState } from "react";
import { Link, useLocation, useSearchParams } from "react-router-dom";
import { Button, ToggleButton } from "@fluentui/react-components";
import { ArrowRight } from "lucide-react";
import { useAction, useApi, type Gap } from "../lib/api";
import { Badge, Empty, ErrorNote, Loading, PageHeader, Segmented, TableScroll, fmtDate, useToast } from "../components/ui";

interface Answer {
  id: string;
  question: string;
  topic: string;
  answer: string;
  reviewed: boolean;
  needs_sales: boolean;
  asked?: number;
  used?: number;
  articles: { no: number; title: string }[];
}

interface Article { article_no: number; published_on: string; title: string; topic: string; audience: string }
interface Data { answers: Answer[]; articles: Article[]; gap: Gap; as_of: string }
interface NewQuestion {
  text: string;
  question_id: string | null;
  needs_sales: boolean;
  reason: string | null;
  mode?: "llm" | "rule";
  confidence?: number;
  run_status?: string | null;
  created_at?: string;
}
type Decision = Pick<NewQuestion, "question_id" | "needs_sales">;
type AnalyzedQuestion = NewQuestion & { run_id?: number; reviewed: boolean; review_required?: boolean };
type Tab = "answers" | "questions" | "articles" | "planning";
type QuestionScope = "all" | "sales" | "unmatched";
const UNMATCHED = "unmatched";
const UNMATCHED_SALES = "unmatched-sales";
const TAB_DESCRIPTION: Record<Tab, string> = {
  answers: "감사 메일에 쓰이는 공통 답변을 읽고 확인 상태를 기록하세요.",
  questions: "참가자 질문의 분류를 바로잡고, 담당자 답변이 필요한 문의를 확인하세요.",
  articles: "행사 뒤 보낼 안내 메일에 참고할 발행 글을 찾으세요.",
  planning: "참가자가 많이 물은 주제와 이미 마련된 글을 비교하세요.",
};

export default function Content() {
  const { data, error, isLoading } = useApi<Data>("/api/content");
  const queue = useApi<NewQuestion[]>("/api/agents/question-triage", false);
  const [params, setParams] = useSearchParams();
  const value = params.get("tab");
  const tab: Tab = value === "questions" || value === "articles" || value === "planning" ? value : "answers";
  const answerView = params.get("answers") === "pending" ? "pending" : "all";
  const scopeValue = params.get("question_scope");
  const scope: QuestionScope = scopeValue === "sales" || scopeValue === "unmatched" ? scopeValue : "all";

  if (isLoading) return <Loading />;
  if (error || !data) return <ErrorNote error={error} />;
  const needsReview = data.answers.filter((answer) => !answer.needs_sales && !answer.reviewed).length;

  return (
    <div className="min-w-0 max-w-[70rem]">
      <PageHeader title="콘텐츠" description={TAB_DESCRIPTION[tab]} />
      <Segmented<Tab> className="mb-5 w-full border-b border-line pb-2 max-sm:!grid max-sm:grid-cols-2 sm:gap-2" label="콘텐츠 보기" value={tab}
        onChange={(next) => setParams(next === "answers" ? {} : { tab: next })} options={[
          { value: "answers", label: "공통 답변", count: needsReview },
          { value: "questions", label: "확인할 질문", count: queue.data?.length },
          { value: "articles", label: "발행 글" },
          { value: "planning", label: "콘텐츠 기획" },
        ]} />
      {tab === "answers" && <Answers answers={data.answers} view={answerView}
        onViewChange={(next) => setParams(next === "pending" ? { answers: next } : {})} />}
      {tab === "planning" && <ContentPlanning gap={data.gap} asOf={data.as_of} />}
      {tab === "questions" && <QuestionWorkspace answers={data.answers} queue={queue.data} queueError={queue.error}
        queueLoading={queue.isLoading} scope={scope}
        onScopeChange={(next) => setParams(next === "all" ? { tab } : { tab, question_scope: next })} />}
      {tab === "articles" && (
        <section aria-labelledby="published-articles-title" className="min-w-0 border-t border-line-strong pt-4">
          <header className="mb-3 flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
            <h2 id="published-articles-title" className="section-title !text-xl">발행 글 목록</h2>
            <p className="text-sm text-ink-2"><span className="num font-semibold text-ink">{data.articles.length}편</span> · 최신 발행순</p>
          </header>
          {!data.articles.length ? <Empty title="등록된 발행 글이 없습니다" /> : (
            <ul aria-label="발행 글 목록" className="divide-y divide-line border-y border-line">
              {data.articles.map((article) => (
                <li key={article.article_no} className="grid min-w-0 items-baseline gap-1 py-4 sm:grid-cols-[minmax(0,8rem)_minmax(0,1fr)] sm:gap-6">
                  <div className="min-w-0">
                    <h3 className="break-words text-base font-semibold leading-6 sm:text-lg">{article.title}</h3>
                    <p className="mt-1 break-words text-xs text-ink-2">{article.topic} · {article.audience}</p>
                  </div>
                  <time dateTime={article.published_on} className="num self-stretch text-xs leading-6 text-ink-2 sm:order-first sm:text-sm">{fmtDate(article.published_on, true)}</time>
                </li>
              ))}
            </ul>
          )}
        </section>
      )}
    </div>
  );
}

const QUESTION_SCOPES: { value: QuestionScope; label: string; matches: (question: NewQuestion) => boolean }[] = [
  { value: "all", label: "전체", matches: () => true },
  { value: "sales", label: "영업 문의", matches: (question) => question.needs_sales },
  { value: "unmatched", label: "미분류", matches: (question) => question.question_id === null },
];

function QuestionWorkspace({ answers, queue, queueError, queueLoading, scope, onScopeChange }: {
  answers: Answer[];
  queue?: NewQuestion[];
  queueError: Error | null;
  queueLoading: boolean;
  scope: QuestionScope;
  onScopeChange: (value: QuestionScope) => void;
}) {
  const [result, setResult] = useState<AnalyzedQuestion | null>(null);
  const { search } = useLocation();
  const queueTitle = useRef<HTMLHeadingElement>(null);
  const questionList = useRef<HTMLUListElement>(null);
  const focusAfterReview = useRef<{ text: string; index: number } | null>(null);
  const questions = (queue ?? []).filter((question) => question.text !== result?.text);
  const scopeFilter = QUESTION_SCOPES.find(({ value }) => value === scope) ?? QUESTION_SCOPES[0];
  const visible = questions.filter(scopeFilter.matches);

  useEffect(() => {
    const pending = focusAfterReview.current;
    if (!pending || !queue || queue.some((question) => question.text === pending.text)) return;
    focusAfterReview.current = null;
    if (document.activeElement !== document.body) return;
    const controls = questionList.current?.querySelectorAll("select");
    const next = controls?.item(Math.min(pending.index, controls.length - 1)) ?? queueTitle.current;
    next?.focus();
  }, [queue]);

  return (
    <div className="grid min-w-0 items-start gap-4 sm:gap-6 min-[1100px]:grid-cols-[minmax(0,1fr)_minmax(17.5rem,0.4fr)]">
      <section aria-labelledby="question-review-title" className="min-w-0 border border-line bg-white [container-type:inline-size]">
        <header className="flex flex-wrap items-center justify-between gap-x-3 gap-y-0.5 border-b border-line px-4 py-2 sm:px-5">
          <div className="flex min-w-0 flex-wrap items-baseline gap-x-2 gap-y-1">
            <h2 id="question-review-title" ref={queueTitle} tabIndex={-1} className="section-title">확인이 필요한 질문</h2>
            {queue && <span className="num text-sm font-medium text-ink-2">{questions.length}건</span>}
          </div>
          <Link to={{ search, hash: "#question-composer-title" }}
            className="inline-flex min-h-11 items-center gap-1 text-sm font-medium text-info underline-offset-4 hover:underline">
            새 질문 분류<ArrowRight size={15} aria-hidden="true" />
          </Link>
        </header>
        {queueLoading ? <Loading /> : queueError || !queue ? <ErrorNote error={queueError} /> : (
          <>
            {!!questions.length && <div className="border-b border-line bg-canvas/60 px-3 py-2 sm:px-4">
              <Segmented<QuestionScope> label="질문 검수 범위" value={scope} onChange={onScopeChange}
                className="w-full max-sm:!grid max-sm:grid-cols-3 max-sm:[&_button]:text-xs [&_button]:px-1.5 sm:[&_button]:px-3"
                options={QUESTION_SCOPES.map(({ value, label, matches }) => ({
                  value, label, count: questions.filter(matches).length,
                }))} />
            </div>}
            {!visible.length ? <Empty title={scope === "all" ? "분류를 확인할 새 질문이 없습니다" : "이 범위에서 검수할 질문이 없습니다"} /> : (
              <ul ref={questionList} className="divide-y divide-line">
                {visible.map((question, index) => (
                  <QuestionRow key={question.text} question={question} answers={answers}
                    onReviewFocus={(pending) => {
                      if (pending) focusAfterReview.current = { text: question.text, index };
                      else if (focusAfterReview.current?.text === question.text) focusAfterReview.current = null;
                    }} />
                ))}
              </ul>
            )}
          </>
        )}
      </section>
      <QuestionComposer answers={answers} result={result} onResult={setResult} />
    </div>
  );
}

function QuestionComposer({ answers, result, onResult }: {
  answers: Answer[];
  result: AnalyzedQuestion | null;
  onResult: (value: AnalyzedQuestion | null) => void;
}) {
  const [question, setQuestion] = useState("");
  const action = useAction<{ question: string }>();
  const input = useRef<HTMLTextAreaElement>(null);
  const resultTitle = useRef<HTMLHeadingElement>(null);
  const resultRun = result?.run_id;
  const resultText = result?.text;
  const reviewed = result?.reviewed;
  useEffect(() => {
    if (resultText) resultTitle.current?.focus();
  }, [resultText, resultRun, reviewed]);

  return (
    <section aria-labelledby="question-composer-title" className="min-w-0 border border-line bg-white">
      <header className="border-b border-line px-4 py-3 sm:px-5">
        <h2 id="question-composer-title" tabIndex={-1} className="section-title">새 질문 분류</h2>
      </header>
      {result ? (
        <div className="px-4 py-4 sm:px-5">
          <h3 ref={resultTitle} tabIndex={-1} className="mb-3 text-sm font-semibold">
            {result.reviewed ? "운영자 확정" : result.review_required === false ? "자동 적용 대상" : "분류 결과 검수"}
          </h3>
          <QuestionEvidence question={result} answers={answers} reviewed={result.reviewed} />
          {!result.reviewed && <div className="mt-4 border-t border-line pt-4">
            <QuestionDecisionForm key={result.run_id ?? result.text} question={result} answers={answers}
              onReviewed={(decision) => onResult({ ...result, ...decision, reviewed: true })} />
          </div>}
          <Button type="button" appearance="subtle" className="mt-2 min-h-11 !px-0 !text-info" onClick={() => {
            setQuestion("");
            action.reset();
            onResult(null);
            requestAnimationFrame(() => input.current?.focus());
          }}>다른 질문 분류</Button>
        </div>
      ) : (
        <form className="px-4 py-4 sm:px-5" aria-busy={action.isPending} onSubmit={(event) => {
          event.preventDefault();
          const text = question.trim();
          if (!text || action.isPending) return;
          action.mutate({ path: "/api/agents/question-triage", body: { question: text } }, {
            onSuccess: (data) => onResult({ ...(data as Omit<AnalyzedQuestion, "text">), text }),
          });
        }}>
          <label htmlFor="question-composer-input" className="block text-sm font-semibold">질문 원문</label>
          <textarea id="question-composer-input" ref={input} rows={3}
            className="mt-2 block min-h-24 w-full min-w-0 resize-y rounded-sm border border-line-strong bg-white px-3 py-2 text-base leading-6 placeholder:text-ink-4 sm:text-sm"
            placeholder="예: 임원 대상 맞춤 교육도 가능한가요?"
            aria-describedby="question-composer-hint" value={question} readOnly={action.isPending}
            onChange={(event) => setQuestion(event.target.value)} />
          <p id="question-composer-hint" className="mt-2 text-xs leading-5 text-ink-2">이름과 연락처는 빼고 질문만 입력하세요.</p>
          {action.error && <p role="alert" className="mt-2 break-words text-sm text-bad">{action.error.message}</p>}
          <Button type="submit" appearance="primary" className="mt-3 min-h-11 w-full" disabled={action.isPending || !question.trim()}>
            {action.isPending ? "분류 중" : "분류 실행"}
          </Button>
        </form>
      )}
    </section>
  );
}

function QuestionEvidence({ question, answers, labelledBy, reviewed }: {
  question: NewQuestion; answers: Answer[]; labelledBy?: string; reviewed?: boolean;
}) {
  const suggestedAnswer = answers.find((answer) => answer.id === question.question_id);
  const method = question.mode === "rule" ? "규칙 기반" : question.mode === "llm" && question.run_status ?
    question.run_status === "ok" ? "AI 모델" : "규칙 기반으로 대체" : null;
  const score = !reviewed && typeof question.confidence === "number" ? Math.round(question.confidence * 100) : null;
  const methodLabel = reviewed ? null : method;
  return (
    <div className="min-w-0">
      <h3 id={labelledBy} className="max-w-[65ch] break-keep text-base font-semibold leading-6 [overflow-wrap:anywhere]">{question.text}</h3>
      {(methodLabel || score !== null || question.created_at) && (
        <p className="mt-1 flex flex-wrap items-baseline gap-x-2.5 text-xs text-ink-2">
          {methodLabel && <span className="font-medium text-ink">{methodLabel}</span>}
          {score !== null && <span className="num">분류 점수 {score}%</span>}
          {question.created_at && <time className="num" dateTime={question.created_at}>{fmtDate(question.created_at)} {question.created_at.slice(11, 16)}</time>}
        </p>
      )}
      <p className="mt-2 break-words text-sm text-ink-2">
        <span className="font-medium text-ink">{reviewed ? "확정 유형" : "제안 유형"}</span> · {suggestedAnswer?.question ?? "해당 유형 없음"}
        {question.needs_sales && <span className="font-medium text-info"> · 영업 문의</span>}
      </p>
      {!reviewed && question.reason && <details className="mt-1 max-w-[65ch] text-sm text-ink-2">
        <summary className="w-fit min-h-11 cursor-pointer py-2.5 font-medium text-info hover:underline sm:min-h-0 sm:py-1">추천 근거</summary>
        <p className="break-words pb-2 leading-6">{question.reason}</p>
      </details>}
    </div>
  );
}

function QuestionRow({ question, answers, onReviewFocus }: {
  question: NewQuestion; answers: Answer[]; onReviewFocus: (pending: boolean) => void;
}) {
  const id = useId();
  return (
    <li className="grid min-w-0 gap-4 px-4 py-4 sm:px-5 [@container_(min-width:42rem)]:grid-cols-[minmax(0,1fr)_minmax(0,0.85fr)] [@container_(min-width:42rem)]:gap-6">
      <QuestionEvidence question={question} answers={answers} labelledBy={id} />
      <div className="min-w-0 border-t border-line/70 pt-3 [@container_(min-width:42rem)]:border-s [@container_(min-width:42rem)]:border-t-0 [@container_(min-width:42rem)]:ps-5 [@container_(min-width:42rem)]:pt-0">
        <QuestionDecisionForm question={question} answers={answers} labelledBy={id} onReviewFocus={onReviewFocus} />
      </div>
    </li>
  );
}

function QuestionDecisionForm({ question, answers, labelledBy, onReviewFocus, onReviewed }: {
  question: NewQuestion;
  answers: Answer[];
  labelledBy?: string;
  onReviewFocus?: (pending: boolean) => void;
  onReviewed?: (decision: Decision) => void;
}) {
  const id = useId();
  const [selected, setSelected] = useState(question.question_id ?? "");
  const [error, setError] = useState("");
  const act = useAction<{ text: string; question_id: string | null; needs_sales: boolean }>();
  const toast = useToast();
  const candidate = answers.find((answer) => answer.id === selected);
  const uncategorizedSales = selected === UNMATCHED_SALES;
  const noCategory = selected === UNMATCHED || uncategorizedSales;
  return (
      <form aria-labelledby={labelledBy} aria-label={labelledBy ? undefined : "분류 결과 확정"} aria-busy={act.isPending}
        className="min-w-0" onSubmit={(event) => {
        event.preventDefault();
        if ((!candidate && !noCategory) || act.isPending) return;
        if (event.currentTarget.contains(document.activeElement)) onReviewFocus?.(true);
        setError("");
        const decision = { question_id: candidate?.id ?? null, needs_sales: candidate?.needs_sales ?? uncategorizedSales };
        act.mutate({ path: "/api/agents/question-triage/review", body: { text: question.text, ...decision } }, {
          onSuccess: () => {
            onReviewed?.(decision);
            toast(decision.needs_sales ? "영업 문의로 확정했습니다. 전달 조건에 맞으면 연락 업무에 반영됩니다." :
              noCategory ? "해당 유형 없음으로 확정했습니다." : "질문 분류를 확정했습니다.");
          },
          onError: (failure) => { onReviewFocus?.(false); setError(failure.message); },
        });
      }}>
        <label htmlFor={id} className="block text-sm font-semibold">확정할 질문 유형</label>
        <select id={id} className="input mt-2 block min-h-11 w-full min-w-0 max-w-full truncate text-base sm:text-sm"
          value={selected} aria-describedby={candidate || noCategory ? `${id}-effect` : undefined}
          onChange={(event) => { setSelected(event.currentTarget.value); setError(""); }}>
          <option value="">질문 유형 선택</option>
          {answers.map((answer) => <option key={answer.id} value={answer.id}>{answer.question}{answer.needs_sales ? " · 영업 문의" : ""}</option>)}
          <option value={UNMATCHED}>해당 유형 없음</option>
          <option value={UNMATCHED_SALES}>해당 유형 없음 · 영업 문의</option>
        </select>
        {candidate && (
          <div id={`${id}-effect`} className="mt-2 text-xs leading-5 text-ink-3">
            {candidate.needs_sales ? <p>확정한 뒤 전달 조건에 맞으면 연락 업무에 반영됩니다.</p>
              : candidate.reviewed ? (
                <details>
                  <summary className="w-fit min-h-11 cursor-pointer py-2.5 font-medium text-info hover:underline sm:min-h-0 sm:py-2">검수된 답변 보기</summary>
                  <p className="break-words border-s-2 border-line ps-3 text-sm text-ink-2">{candidate.answer}</p>
                </details>
              ) : <p>아직 검수하지 않은 답변입니다. 이 답변이 들어간 초안은 검토함에서 다시 확인할 수 있습니다.</p>}
          </div>
        )}
        {noCategory && <p id={`${id}-effect`} className="mt-2 text-xs text-ink-3">{uncategorizedSales ?
          "기존 답변을 연결하지 않고 질문 원문을 영업 전달에 반영합니다." : "답변을 연결하지 않고 검수 목록에서 완료합니다."}</p>}
        {error && <p role="alert" className="mt-2 break-words text-sm text-bad">{error}</p>}
        <div className="mt-3 flex">
          <Button type="submit" appearance="primary" className="min-h-11 w-full sm:w-auto" disabled={(!candidate && !noCategory) || act.isPending}>
            {act.isPending ? "확정 중" : "분류 확정"}
          </Button>
        </div>
      </form>
  );
}

function Answers({ answers, view, onViewChange }: {
  answers: Answer[]; view: "all" | "pending"; onViewChange: (value: "all" | "pending") => void;
}) {
  const act = useAction<{ reviewed: boolean }>();
  const toast = useToast();
  const reviewed = answers.filter((answer) => !answer.needs_sales && answer.reviewed).length;
  const eligible = answers.filter((answer) => !answer.needs_sales).length;
  const ordered = [...answers].sort((a, b) => Number(a.needs_sales || a.reviewed) - Number(b.needs_sales || b.reviewed));
  const visible = view === "all" ? ordered : ordered.filter((answer) => !answer.needs_sales && !answer.reviewed);
  return (
    <section aria-labelledby="answer-review-title" className="min-w-0 border-t border-line-strong pt-4">
      <header className="mb-3 flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
        <div>
          <h2 id="answer-review-title" className="section-title !text-xl">답변 검수</h2>
          <p className="num mt-0.5 text-sm text-ink-2"><span className="font-medium text-info">검수 필요 {eligible - reviewed}종</span> · 완료 {reviewed}종</p>
        </div>
        <Segmented<"all" | "pending"> label="답변 검수 상태" value={view} onChange={onViewChange} options={[
          { value: "all", label: "전체" }, { value: "pending", label: "검수 필요" },
        ]} />
      </header>
      <div className="divide-y divide-line border-y border-line">
        {!visible.length && <Empty title="검수할 답변이 없습니다" />}
        {visible.map((answer) => (
          <article key={answer.id} className={`grid min-w-0 items-start gap-3 border-s-2 py-4 ps-3 sm:grid-cols-[minmax(0,1fr)_auto] sm:gap-5 sm:py-5 sm:ps-4 ${answer.reviewed || answer.needs_sales ? "border-s-transparent" : "border-s-brand"}`}>
            <div className="min-w-0">
              <h3 className="max-w-[65ch] break-words text-base font-semibold">{answer.question}</h3>
              {typeof answer.asked === "number" && <p className="num mt-1 text-xs text-ink-2">
                신청 질문 {answer.asked}건 · 연결된 메일 {answer.used ?? 0}통
              </p>}
              {answer.reviewed && !answer.needs_sales ? (
                <details className="mt-1 max-w-[65ch] text-sm text-ink-2">
                  <summary className="w-fit min-h-11 cursor-pointer py-2.5 text-xs font-medium text-info hover:underline sm:min-h-0 sm:py-1">검수된 답변 보기</summary>
                  <p className="break-words leading-6">{answer.answer}</p>
                </details>
              ) : <p className="mt-1 max-w-[65ch] break-words text-sm text-ink-2">{answer.needs_sales ? "후속 메일에서 담당자 연락을 안내합니다." : answer.answer}</p>}
              {answer.articles.length > 0 && <details className="mt-2 max-w-[65ch] text-xs text-ink-2">
                <summary className="w-fit min-h-11 cursor-pointer py-2.5 sm:min-h-0 sm:py-1">연결 글 {answer.articles.length}편</summary>
                <ul className="mt-1 space-y-1">{answer.articles.map((article) => <li key={article.no}>{article.title}</li>)}</ul>
              </details>}
            </div>
            {answer.needs_sales ? <Badge tone="warn">영업 문의</Badge> : (
              <ToggleButton checked={answer.reviewed} aria-label={`${answer.question} 검수 상태`} disabled={act.isPending}
                appearance={answer.reviewed ? "subtle" : "outline"}
                className="min-h-11 justify-self-start" onClick={() => act.mutate({
                  path: `/api/content/answers/${answer.id}/review`, body: { reviewed: !answer.reviewed },
                }, {
                  onSuccess: () => toast(answer.reviewed ? "검수를 취소했습니다." : "답변을 검수했습니다."),
                  onError: (failure) => toast(failure.message, "bad"),
                })}>{answer.reviewed ? "검수 취소" : "답변 확인 완료"}</ToggleButton>
            )}
          </article>
        ))}
      </div>
    </section>
  );
}

function ContentPlanning({ gap, asOf }: { gap: Gap; asOf: string }) {
  const hasAttendees = gap.audiences.some((row) => row.attendees > 0);
  const hasArticles = gap.audiences.some((row) => row.articles > 0);
  const uncoveredTopics = gap.topics.filter((row) => row.articles === 0 && (row.questions > 0 || row.interest > 0)).length;
  return (
    <div>
      <div className="mb-3 flex flex-wrap items-center justify-between gap-x-3 gap-y-1">
        <p className="text-sm text-ink-2"><time className="num" dateTime={asOf}>{fmtDate(asOf, true)}</time>까지 · 전체 행사 · 행사 후기 제외</p>
        <Link className="inline-flex min-h-11 items-center gap-1.5 text-sm font-medium text-info hover:underline" to="/analytics">
          행사 성과 보기 <ArrowRight size={16} aria-hidden="true" />
        </Link>
      </div>
      <div className="grid min-w-0 items-start gap-7 min-[1150px]:grid-cols-[minmax(0,1.3fr)_minmax(0,1fr)] min-[1150px]:gap-8">
        <section aria-labelledby="topic-plan-title" className="min-w-0 border-t border-line-strong pt-3">
          <header className="mb-3">
            <h2 id="topic-plan-title" className="section-title !text-xl">주제별 수요와 발행</h2>
            {uncoveredTopics > 0 && <p className="mt-2 border-s-2 border-brand ps-3 text-sm leading-5 text-ink-2">관심 신호가 있는 <strong className="num font-semibold text-info">{uncoveredTopics}개 주제</strong>에 발행 글이 없습니다.</p>}
          </header>
          {gap.topics.length ? (
            <TableScroll label="주제별 콘텐츠 기획 표" className="border-t border-line">
              <table className="w-full table-fixed [&_.td]:px-2.5 [&_.th]:whitespace-normal [&_.th]:px-2.5 sm:[&_.td]:px-4 sm:[&_.th]:px-4">
                <thead><tr>
                  <th scope="col" className="th w-[36%]">주제</th><th scope="col" className="th text-right">질문 (건)</th>
                  <th scope="col" className="th text-right">설문 (건)</th><th scope="col" className="th text-right">발행 (편)</th>
                </tr></thead>
                <tbody>{gap.topics.map((row) => (
                  <tr key={row.topic}>
                    <th scope="row" className="td whitespace-normal break-words text-left font-medium">{row.topic}</th>
                    <td className="td num text-right">{row.questions}</td><td className="td num text-right">{row.interest}</td>
                    <td className="td num text-right">{row.articles === 0 && (row.questions > 0 || row.interest > 0)
                      ? <span className="font-semibold text-info">0</span> : row.articles}</td>
                  </tr>
                ))}</tbody>
              </table>
            </TableScroll>
          ) : <Empty title="기준일까지 비교할 주제가 없습니다" />}
        </section>
        <section aria-labelledby="audience-plan-title" className="min-w-0 border-t border-line-strong pt-3">
          <header className="mb-3">
            <h2 id="audience-plan-title" className="section-title mb-1 !text-xl">대상별 참석자와 발행 글</h2>
            <p className="text-sm text-ink-2">참석자는 중복을 제외합니다. 괄호는 전체에서 차지하는 비율입니다.</p>
          </header>
          {gap.audiences.length ? (
            <TableScroll label="대상별 참석자와 발행 글 표" className="border-t border-line">
              <table className="w-full table-fixed [&_.td]:px-2.5 [&_.th]:whitespace-normal [&_.th]:px-2.5 sm:[&_.td]:px-4 sm:[&_.th]:px-4">
                <thead><tr>
                  <th scope="col" className="th">대상</th><th scope="col" className="th text-right">참석자</th>
                  <th scope="col" className="th text-right">발행 글</th>
                </tr></thead>
                <tbody>{gap.audiences.map((row) => (
                  <tr key={row.audience}>
                    <th scope="row" className="td whitespace-normal break-words text-left font-medium">{row.audience}</th>
                    <td className="td num whitespace-normal text-right">{row.attendees}명 <span className="text-xs text-ink-3">({hasAttendees ? `${row.attendee_share}%` : "—"})</span></td>
                    <td className="td num whitespace-normal text-right">{row.articles}편 <span className="text-xs text-ink-2">({hasArticles ? `${row.article_share}%` : "—"})</span></td>
                  </tr>
                ))}</tbody>
              </table>
            </TableScroll>
          ) : <Empty title="기준일까지 대상별 집계가 없습니다" />}
        </section>
      </div>
    </div>
  );
}
