import type { ReactNode } from "react";

const URL_RE = /^https?:\/\/\S+$/;

/** 메일 본문을 받는 사람이 보는 모양으로 그리고, 사람마다 달라지는 부분에 표시를 붙입니다. */
export default function MailPreview({ subject, body, to, date, name, title, annotate = true }: {
  subject: string; body: string; to: string; date: string; name?: string; title?: string; annotate?: boolean;
}) {
  const blocks: ReactNode[] = [];
  body.split("\n\n").forEach((para, i) => {
    const lines = para.split("\n");
    const article = (t: string, u: string, lead?: string) => (
      <div key={i}>
        {lead && <p className="mb-2">{lead}</p>}
        <div className="min-w-0 border-l-2 border-line-strong bg-canvas px-3 py-3 sm:px-4">
          {annotate && <Tag>글 추천</Tag>}
          <div className="font-semibold">{t.replace(/^· /, "")}</div>
          <div className="mt-1 break-all text-xs text-info">{u.trim()}</div>
        </div>
      </div>
    );
    if (lines[0].startsWith("· ") && lines[1] && URL_RE.test(lines[1].trim())) { blocks.push(article(lines[0], lines[1])); return; }
    if (lines.length === 3 && lines[1].startsWith("· ") && URL_RE.test(lines[2].trim())) { blocks.push(article(lines[1], lines[2], lines[0])); return; }
    if (para.startsWith("행사 전에 남겨 주신")) {
      blocks.push(
        <div key={i} className="rounded-r-md border-l-[3px] border-brand bg-brand-50 px-3 py-3 sm:px-4">
          {annotate && <Tag>{para.includes("담당자가 내용을 확인한 뒤") ? "영업 답변 예정" : "질문 답변"}</Tag>}
          <p>{para}</p>
        </div>);
      return;
    }
    const nodes: ReactNode[] = [];
    let rest = para;
    const salute = name && title ? `${name} ${title}님` : null;
    if (annotate && salute && rest.startsWith(salute)) {
      nodes.push(<mark key="n" className="rounded bg-info-bg px-0.5 text-ink">{salute}</mark>);
      rest = rest.slice(salute.length);
    }
    const repeat = annotate ? rest.match(/지난 [^.]+?에 이어 다시 찾아 주셔서 더욱 감사합니다\./) : null;
    if (repeat) {
      const [a, b] = rest.split(repeat[0]);
      nodes.push(a, <mark key="r" className="rounded bg-warn-bg px-0.5 text-ink">{repeat[0]}</mark>, b);
    } else if (annotate && rest.includes("survey.ieumlearning")) {
      const [before, url, after] = rest.split(/(https:\/\/survey\.\S+)/);
      nodes.push(before, <mark key="s" className="break-all rounded bg-subtle px-0.5 text-ink">{url}</mark>, after);
    } else {
      nodes.push(rest);
    }
    blocks.push(<p key={i} className="whitespace-pre-line">{nodes}</p>);
  });

  return (
    <section aria-label="메일 미리보기" className="bg-white">
      <header className="border-b border-line bg-canvas px-4 py-5 sm:px-6 sm:py-6">
        <h2 className="max-w-[55ch] break-keep text-lg font-semibold tracking-tight [overflow-wrap:anywhere] sm:text-xl">{subject}</h2>
        <dl className="mt-3 grid grid-cols-[auto_minmax(0,1fr)] gap-x-3 gap-y-1 break-keep text-xs [overflow-wrap:anywhere]">
          <dt className="text-ink-3">받는 사람</dt><dd className="text-ink-2">{to}</dd>
          <dt className="text-ink-3">보내는 사람</dt><dd className="text-ink-2">이음러닝 마케팅본부 한서윤</dd>
          <dt className="text-ink-3">발송 예정</dt><dd className="num text-ink-2">{date}</dd>
        </dl>
      </header>
      <div className="px-4 py-5 sm:px-6 sm:py-7">
        <div className="max-w-[65ch] space-y-4 break-keep text-base leading-7 [overflow-wrap:anywhere]">{blocks}</div>
      </div>
    </section>
  );
}

function Tag({ children }: { children: ReactNode }) {
  return <span className="mb-1 block text-xs font-medium text-ink-3">{children}</span>;
}
