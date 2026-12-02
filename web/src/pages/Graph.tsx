/** 온톨로지 그래프: 인스턴스(ABox) — 연락처 · 계정과 이를 해석하는 통제 어휘, 스키마(TBox) — 개념과 관계. */
import { useEffect, useMemo, useRef, useState, type PointerEvent as RPointerEvent, type ReactNode } from "react";
import { Link, useLocation, useSearchParams } from "react-router-dom";
import clsx from "clsx";
import { forceCollide, forceLink, forceManyBody, forceRadial, forceSimulation, type SimulationNodeDatum } from "d3-force";
import { ArrowLeft, ArrowUpRight, Minus, Move, Network, Plus, RotateCcw } from "lucide-react";
import { useApi } from "../lib/api";
import { graphReturn } from "../lib/ontologyNavigation";
import { darkTheme as dark, lightTheme as light } from "../lib/theme";
import { Badge, ErrorNote, PageHeader, Segmented, fmtDate } from "../components/ui";
import { restoreScroll } from "../components/RouteScroll";

// ── 타입 ──────────────────────────────────────────────────────────────
interface GNode { id: string; cls: string; label: string; props: Record<string, any> }
interface GEdge { s: string; rel: string; t: string }
interface GraphData {
  nodes: GNode[]; edges: GEdge[];
  classes: { name: string; label: string; desc: string }[];
  relations: { name: string; from: string; to: string; label: string; derived?: string }[];
  edge_labels: Record<string, string>; class_labels: Record<string, string>;
  stats: { leads: number }; reviewed: boolean; as_of?: string; version?: string | number;
}
type Pos = { x: number; y: number };
type SimNode = GNode & SimulationNodeDatum;

// ── 시각 규칙 ──────────────────────────────────────────────────────────
const TIER: Record<number, string> = {
  1: dark.colorPaletteRedForeground1,
  2: dark.colorPaletteDarkOrangeForeground2,
  3: dark.colorPaletteMarigoldForeground1,
  4: dark.colorPaletteMarigoldForeground2,
  5: dark.colorNeutralForeground2,
};
const MUTED = dark.colorNeutralForegroundDisabled;
const CLS_COLOR: Record<string, string> = {
  Product: dark.colorPaletteCornflowerBorderActive, Topic: dark.colorPaletteTealBorderActive, BuyingStage: dark.colorNeutralForeground1,
  BuyingRole: dark.colorPalettePurpleBorderActive, Industry: dark.colorPaletteMarigoldForeground1,
  Account: dark.colorPaletteGreenForeground1, Contact: dark.colorNeutralForeground2,
  Event: dark.colorPaletteRoyalBlueForeground2, Question: dark.colorPaletteDarkOrangeForeground2, Article: dark.colorPaletteGrapeForeground2,
};
const EDGE_STYLE: Record<string, { color: string; opacity: number }> = {
  worksFor: { color: CLS_COLOR.Contact, opacity: 0.22 },
  hasRole: { color: CLS_COLOR.BuyingRole, opacity: 0.3 },
  inStage: { color: CLS_COLOR.BuyingStage, opacity: 0.3 },
  interestedIn: { color: CLS_COLOR.Topic, opacity: 0.3 },
  inIndustry: { color: CLS_COLOR.Industry, opacity: 0.28 },
  lacks: { color: TIER[1], opacity: 0.6 },
  addressedBy: { color: CLS_COLOR.Product, opacity: 0.65 },
};
const INVERSE: Record<string, string> = {
  worksFor: "소속 연락처", hasRole: "이 역할의 연락처", inStage: "이 단계의 연락처", interestedIn: "관심 있는 연락처",
  inIndustry: "이 업종군의 계정", lacks: "이 역할이 빠진 계정", addressedBy: "연결된 관심 주제",
};
const RING: Record<string, number> = { Product: 0.15, Topic: 0.32, BuyingStage: 0.5, BuyingRole: 0.5, Industry: 0.5, Account: 0.74, Contact: 1 };
const VOCAB = new Set(["Topic", "BuyingStage", "BuyingRole", "Industry"]);

const contactColor = (n: GNode) => (n.props.lead ? TIER[n.props.tier] ?? TIER[5] : MUTED);
const nodeR = (n: GNode) => n.cls === "Product" ? 13 : VOCAB.has(n.cls) ? 10 : n.cls === "Account" ? 6.5 : n.props.lead ? 5.5 : 3.5;

// ── 조회 (미리 정한 질의) ───────────────────────────────────────────────
interface Preset { key: string; label: string; desc: string; sparql: string; pick: (g: GraphData, idx: Index) => Set<string> }
interface Index { byId: Map<string, GNode>; members: Map<string, string[]>; accountOf: Map<string, string> }

const COMMITTEE = new Set(["gap", "multi"]);   // 구매 위원회를 보는 조회에서만 '빠진 역할'을 그립니다
const contacts = (g: GraphData) => g.nodes.filter((n) => n.cls === "Contact");
const PRESETS: Preset[] = [
  { key: "leads", label: "리드", desc: "리드 기준(우선순위 P1~P5)을 충족한 연락처와 그 계정",
    sparql: "SELECT ?c ?a WHERE {\n  ?c a :Contact ; :leadTier ?tier ;\n     :worksFor ?a .\n} ORDER BY ?tier",
    pick: (g) => new Set(contacts(g).filter((n) => n.props.lead).map((n) => n.id)) },
  { key: "decide", label: "결정 단계", desc: "기간 · 예산 · 효과 같은 결정 단계 질문을 남긴 연락처",
    sparql: "SELECT ?c WHERE {\n  ?c :asked ?q .\n  ?q :indicates :결정 .\n}",
    pick: (g) => new Set(contacts(g).filter((n) => n.props.stage === "결정").map((n) => n.id)) },
  { key: "sales", label: "영업 질문", desc: "영업 담당이 답해야 하는 사전 질문을 남긴 연락처",
    sparql: "SELECT ?c ?q WHERE {\n  ?c :asked ?q .\n  ?q :needsSales true .\n}",
    pick: (g) => new Set(contacts(g).filter((n) => n.props.sales_question).map((n) => n.id)) },
  { key: "gap", label: "위원회 공백", desc: "리드가 있는 계정 중 후원자 · 구매자 역할이 빠진 곳",
    sparql: "SELECT ?a ?role WHERE {\n  ?c :leadTier ?tier ; :worksFor ?a .\n  ?a :lacks ?role .\n}",
    pick: (g, idx) => {
      const out = new Set<string>();
      for (const n of contacts(g)) {
        const acc = idx.accountOf.get(n.id);
        if (n.props.lead && acc && idx.byId.get(acc)?.props.missing_core?.length) out.add(n.id);
      }
      return out;
    } },
  { key: "multi", label: "여러 명이 온 계정", desc: "두 명 이상 참석한 계정 — 구매 위원회 구성을 볼 수 있음",
    sparql: "SELECT ?a (COUNT(?c) AS ?n) WHERE {\n  ?c :worksFor ?a .\n} GROUP BY ?a HAVING (?n >= 2)",
    pick: (_g, idx) => new Set([...idx.members.values()].filter((m) => m.length >= 2).flat()) },
  { key: "all", label: "전체 참석자", desc: "기준일까지 한 번 이상 참석한 모든 연락처",
    sparql: "SELECT ?c WHERE {\n  ?c a :Contact ; :attended ?e .\n}",
    pick: (g) => new Set(contacts(g).map((n) => n.id)) },
];

// ── 페이지 ─────────────────────────────────────────────────────────────
export default function Graph() {
  const { data, error } = useApi<GraphData>("/api/ontology/graph");
  const [params, setParams] = useSearchParams();
  const { state } = useLocation();
  const [mode, setMode] = useState<"abox" | "tbox">("abox");
  const [relation, setRelation] = useState<string | null>(null);
  const [schemaNode, setSchemaNode] = useState<string | null>(null);
  const [query, setQuery] = useState("");
  const [showChoices, setShowChoices] = useState(false);
  const inspector = useRef<HTMLElement>(null);
  const person = params.get("person")?.trim().toLowerCase();
  const account = params.get("account")?.trim();
  const targetId = person ? `contact:${person}` : account ? `account:${account}` : null;
  const preset = PRESETS.find((item) => item.key === params.get("preset")) ?? PRESETS[0];
  const origin = params.get("from");
  const back = graphReturn(origin);

  const idx = useMemo<Index | null>(() => {
    if (!data) return null;
    const byId = new Map(data.nodes.map((n) => [n.id, n]));
    const members = new Map<string, string[]>(), accountOf = new Map<string, string>();
    for (const e of data.edges) if (e.rel === "worksFor") {
      accountOf.set(e.s, e.t);
      members.set(e.t, [...(members.get(e.t) ?? []), e.s]);
    }
    return { byId, members, accountOf };
  }, [data]);

  const target = targetId ? idx?.byId.get(targetId) : undefined;
  const view = useMemo(() => {
    if (!data || !idx) return null;
    const accountId = target?.cls === "Account" ? target.id : target && idx.accountOf.get(target.id);
    const cs = target
      ? new Set(accountId ? idx.members.get(accountId) : [target.id])
      : preset.pick(data, idx);
    const keep = new Set<string>(cs);
    cs.forEach((c) => {
      const key = idx.accountOf.get(c);
      if (key) keep.add(key);
    });
    if (target) {
      keep.add(target.id);
      data.edges.forEach((edge) => {
        if (keep.has(edge.s) && edge.rel !== "addressedBy") keep.add(edge.t);
      });
      data.edges.forEach((edge) => {
        if (keep.has(edge.s) && edge.rel === "addressedBy") keep.add(edge.t);
      });
    } else {
      data.nodes.forEach((n) => { if (n.cls !== "Contact" && n.cls !== "Account") keep.add(n.id); });
    }
    const committee = Boolean(target) || COMMITTEE.has(preset.key);
    const nodes = data.nodes.filter((n) => keep.has(n.id));
    const edges = data.edges.filter((e) => keep.has(e.s) && keep.has(e.t) && (committee || e.rel !== "lacks"));
    return { nodes, edges, committee, contacts: cs.size, accounts: nodes.filter((n) => n.cls === "Account").length };
  }, [data, idx, preset, target]);

  const selected = view?.nodes.find((node) => node.id === relation) ?? target;
  const searchResults = useMemo(() => {
    const q = query.trim().toLowerCase();
    const pool = (q ? data?.nodes : view?.nodes) ?? [];
    const matches = pool.filter((node) => (node.cls === "Contact" || node.cls === "Account") &&
      (!q || [node.label, node.props.company, node.props.email].some((label) => typeof label === "string" && label.toLowerCase().includes(q))));
    return { count: matches.length, nodes: matches.slice(0, 8) };
  }, [data, query, view]);
  const showAllChoices = Boolean(query.trim()) || showChoices;
  const visibleChoices = showAllChoices ? searchResults.nodes : searchResults.nodes.slice(0, 3);

  function pickPreset(key: string) {
    setRelation(null);
    const next = new URLSearchParams(params);
    next.delete("person");
    next.delete("account");
    next.set("preset", key);
    setParams(next, { replace: true, state });
  }

  function selectNode(id: string | null) {
    const node = id ? idx?.byId.get(id) : undefined;
    if (!node || (node.cls !== "Contact" && node.cls !== "Account")) {
      setRelation(node?.id ?? null);
      return;
    }
    setRelation(null);
    const next = new URLSearchParams(params);
    next.delete("person");
    next.delete("account");
    next.set(node.cls === "Contact" ? "person" : "account", node.cls === "Contact" ? node.props.email : node.id.slice("account:".length));
    setParams(next, { replace: true, state });
  }

  function openInspector() {
    inspector.current?.scrollIntoView?.({ block: "start" });
    inspector.current?.focus({ preventScroll: true });
  }

  return (
    <div className="min-w-0">
      <Link to={back.to} state={origin === back.to ? { ...state?.returnState, ...restoreScroll } : undefined}
        className="mb-2 inline-flex min-h-11 items-center gap-2 px-1 text-sm font-medium text-ink-2 hover:text-info hover:underline">
        <ArrowLeft size={16} aria-hidden="true" />{back.label}
      </Link>
      <PageHeader title="온톨로지 그래프"
        description={mode === "abox" ? "연락처나 회사를 골라 참석과 질문이 추천에 어떻게 연결됐는지 확인합니다."
          : "행사, 질문, 연락처가 어떤 기준으로 연결되는지 확인합니다."}
        actions={<Segmented<"abox" | "tbox"> label="그래프 보기" value={mode} onChange={setMode}
          options={[{ value: "abox", label: "참석자 관계" }, { value: "tbox", label: "데이터 구조" }]} />} />

      {error && <ErrorNote error={error} />}
      {data && <p className="mb-4 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-ink-2">
        {data.as_of && <span className="num">기준일 {fmtDate(data.as_of, true)}</span>}
        <Link to="/policies#ontology-policy" className="font-medium text-info hover:underline">
          분류 기준 {data.version && `v${data.version}`} · {data.reviewed ? "검수 완료" : "검수 전"}
        </Link>
      </p>}
      {!error && data && mode === "abox" && <section className="mb-4 min-w-0 border-t border-line-strong pt-3" aria-labelledby="graph-search-label">
        <div className="flex min-w-0 flex-wrap items-center gap-x-4 gap-y-2">
          <label htmlFor="graph-search" id="graph-search-label" className="text-sm font-medium">연락처 · 계정 찾기</label>
          <input id="graph-search" type="search" className="input block w-full min-w-0 text-base sm:max-w-xs sm:text-sm"
            placeholder="이름, 회사 또는 이메일" value={query} onChange={(event) => setQuery(event.currentTarget.value)} />
          {selected && <button type="button" aria-controls="graph-inspector" aria-label={`${selected.label} 관계 상세 보기`} onClick={openInspector}
            className="inline-flex min-h-11 items-center gap-1 text-xs font-medium text-info hover:underline xl:hidden">
            선택 관계 보기 <ArrowUpRight size={13} aria-hidden="true" />
          </button>}
        </div>
        {targetId && !target && <p role="status" className="mt-2 text-sm text-ink-2">선택한 대상의 기준일까지 확인된 참석 관계가 없습니다.</p>}
        <ul id="graph-choices" aria-label="그래프 선택 목록" className="mt-2 flex min-w-0 flex-wrap gap-1">
          {visibleChoices.map((node) => <li key={node.id} className="min-w-0 max-w-full">
            <button type="button" aria-pressed={selected?.id === node.id} onClick={() => selectNode(node.id)}
              className={clsx("min-h-11 max-w-full break-words border-b px-2.5 text-left text-xs sm:min-h-9", selected?.id === node.id
                ? "border-brand font-medium text-info" : "border-transparent text-ink-2 hover:text-info hover:underline")}>
              {node.label} <span className="text-ink-3">· {data.class_labels[node.cls]}</span>
            </button>
          </li>)}
        </ul>
        {!query.trim() && searchResults.nodes.length > 3 && (
          <button type="button" aria-expanded={showChoices} aria-controls="graph-choices" onClick={() => setShowChoices((open) => !open)}
            className="inline-flex min-h-11 items-center text-xs font-medium text-info hover:underline">{showChoices ? "선택 목록 접기" : "선택 목록 더 보기"}</button>
        )}
        {query.trim() ? <p role="status" className="num mt-2 text-xs text-ink-2">{searchResults.count
          ? `검색 결과 ${searchResults.count}건${searchResults.count > 8 ? " · 상위 8건 표시" : ""}` : "검색 결과가 없습니다."}</p>
          : searchResults.count === 0 ? <p className="mt-2 text-xs text-ink-2">선택할 연락처와 계정이 없습니다.</p>
            : showAllChoices && searchResults.count > 8 && <p className="mt-2 text-xs text-ink-2">검색어로 범위를 좁혀 대상을 찾을 수 있습니다.</p>}
      </section>}

      {!error && <div className="grid min-w-0 items-start gap-5 xl:grid-cols-[minmax(0,1fr)_minmax(16rem,21rem)] xl:gap-6">
        <section aria-label="관계 그래프" className="min-w-0">
          {!data || !view || !idx ? <div className="flex h-[min(60vh,24rem)] items-center justify-center bg-night text-sm text-white/70 sm:h-[min(66vh,40rem)]">그래프를 불러오는 중…</div>
            : mode === "abox"
              ? <>
                  <QueryBar preset={preset} focus={target?.label} active={target ? "" : preset.key} onPick={pickPreset}
                    counts={`연락처 ${view.contacts}명 · 계정 ${view.accounts}곳 · 관계 ${view.edges.length}개`} />
                  <div className="min-w-0 overflow-hidden bg-night">
                    <InstanceGraph key={target?.id ?? preset.key} nodes={view.nodes} edges={view.edges} committee={view.committee}
                      labels={data.edge_labels} selected={selected?.id ?? null} onSelect={selectNode} />
                  </div>
                  {!target && <details className="border-b border-line text-xs text-ink-2">
                    <summary className="w-fit min-h-11 cursor-pointer py-3 font-medium text-info hover:underline">조회식</summary>
                    <pre className="mb-2 min-w-0 whitespace-pre-wrap border-s-2 border-line-strong bg-subtle p-3 font-mono text-2xs [overflow-wrap:anywhere]">{preset.sparql}</pre>
                  </details>}
                </>
              : <div className="min-w-0 overflow-hidden bg-night">
                <SchemaGraph data={data} selected={schemaNode} onSelect={setSchemaNode} />
              </div>}
        </section>

        {data && idx && <aside ref={inspector} id="graph-inspector" tabIndex={-1} aria-label="관계 상세"
          className="scroll-thin min-w-0 border-t border-line-strong pt-4 xl:sticky xl:top-[calc(var(--workspace-header-height,4rem)+0.5rem)] xl:max-h-[calc(100dvh-var(--workspace-header-height,4rem)-1.5rem)] xl:overflow-y-auto xl:border-s xl:border-t-0 xl:ps-5 xl:pt-0">
          {mode === "abox"
            ? selected
              ? <InstancePanel key={selected.id} node={selected} data={data} idx={idx} onSelect={selectNode} />
              : <Legend />
            : <SchemaPanel data={data} selected={schemaNode} onSelect={setSchemaNode} />}
        </aside>}
      </div>}
    </div>
  );
}

// ── 인스턴스 그래프 ─────────────────────────────────────────────────────
function useLayout(nodes: GNode[], edges: GEdge[]) {
  return useMemo(() => {
    const R = 150 + Math.sqrt(nodes.length) * 17;
    const sim: SimNode[] = nodes.map((n) => ({ ...n }));
    // 제품 · 어휘 노드는 고리 위 고정 위치에 둡니다 (연락처가 많아도 구조가 흐트러지지 않도록).
    const rings: [string[], number, number][] = [[["Product"], 0.15, -Math.PI / 2], [["Topic"], 0.32, -Math.PI / 2],
      [["BuyingStage", "BuyingRole", "Industry"], 0.5, -Math.PI / 2 + 0.2]];
    for (const [classes, f, start] of rings) {
      const ring = sim.filter((n) => classes.includes(n.cls))
        .sort((a, b) => classes.indexOf(a.cls) - classes.indexOf(b.cls) || a.label.localeCompare(b.label));
      ring.forEach((n, i) => { const a = start + (i / ring.length) * Math.PI * 2; n.fx = Math.cos(a) * f * R; n.fy = Math.sin(a) * f * R; });
    }
    const links = edges.map((e) => ({ source: e.s, target: e.t, rel: e.rel }));
    forceSimulation(sim)
      .force("link", forceLink<SimNode, any>(links).id((d) => d.id).distance(40)
        .strength((l: any) => l.rel === "worksFor" ? 0.5 : l.rel === "addressedBy" ? 0.3 : 0.015))
      .force("charge", forceManyBody().strength(-26))
      .force("radial", forceRadial<SimNode>((d) => (RING[d.cls] ?? 1) * R).strength(0.85))
      .force("collide", forceCollide<SimNode>((d) => nodeR(d) + (d.cls === "Contact" ? 3 : 10)))
      .stop().tick(320);
    const pos = new Map<string, Pos>(sim.map((n) => [n.id, { x: n.x ?? 0, y: n.y ?? 0 }]));
    return { pos, R };
  }, [nodes, edges]);
}

const initialView = { k: 1, x: 0, y: 0 };
const ZOOM_MIN = 0.5;
const ZOOM_MAX = 4;

function usePanZoom(initial: number) {
  const [t, setT] = useState(initialView);
  const [touchPan, setTouchPan] = useState(false);
  const drag = useRef<{ x: number; y: number; moved: boolean } | null>(null);
  useEffect(() => setT(initialView), [initial]);

  function zoom(factor: number) {
    setT((previous) => {
      const k = Math.min(ZOOM_MAX, Math.max(ZOOM_MIN, previous.k * factor));
      const scale = k / previous.k;
      return { k, x: previous.x * scale, y: previous.y * scale };
    });
  }

  return {
    t, touchPan, zoom, reset: () => setT(initialView), toggleTouchPan: () => setTouchPan((enabled) => !enabled),
    moved: () => drag.current?.moved ?? false,
    handlers: {
      onPointerDown: (e: RPointerEvent<SVGSVGElement>) => {
        if (e.button !== 0 || (e.pointerType === "touch" && !touchPan)) return;
        drag.current = { x: e.clientX, y: e.clientY, moved: false };
      },
      onPointerMove: (e: RPointerEvent<SVGSVGElement>) => {
        const currentDrag = drag.current;
        if (!currentDrag || (e.pointerType !== "touch" && e.buttons !== 1)) return;
        const svg = e.currentTarget;
        const rect = svg.getBoundingClientRect();
        const viewBox = svg.viewBox.baseVal;
        const scale = Math.max(viewBox.width / rect.width, viewBox.height / rect.height);
        const dx = (e.clientX - currentDrag.x) * scale;
        const dy = (e.clientY - currentDrag.y) * scale;
        if (!currentDrag.moved) {
          if (Math.hypot(e.clientX - currentDrag.x, e.clientY - currentDrag.y) < 4) return;
          currentDrag.moved = true;
          svg.setPointerCapture?.(e.pointerId);
        }
        currentDrag.x = e.clientX;
        currentDrag.y = e.clientY;
        setT((previous) => ({ ...previous, x: previous.x + dx, y: previous.y + dy }));
      },
      onPointerUp: () => { setTimeout(() => { drag.current = null; }, 0); },
      onPointerCancel: () => { drag.current = null; },
    },
  };
}

function Hex({ r, ...rest }: { r: number } & React.SVGProps<SVGPolygonElement>) {
  const pts = Array.from({ length: 6 }, (_, i) => { const a = Math.PI / 6 + (i * Math.PI) / 3; return `${(r * Math.cos(a)).toFixed(1)},${(r * Math.sin(a)).toFixed(1)}`; }).join(" ");
  return <polygon points={pts} {...rest} />;
}

function InstanceGraph({ nodes, edges, committee, labels, selected, onSelect }: {
  nodes: GNode[]; committee: boolean; edges: GEdge[]; labels: Record<string, string>; selected: string | null; onSelect: (id: string | null) => void;
}) {
  const { pos, R } = useLayout(nodes, edges);
  const [hover, setHover] = useState<string | null>(null);
  const pz = usePanZoom(nodes.length);
  const focus = hover ?? selected;
  const near = useMemo(() => {
    if (!focus) return null;
    const s = new Set([focus]);
    edges.forEach((e) => { if (e.s === focus) s.add(e.t); if (e.t === focus) s.add(e.s); });
    return s;
  }, [focus, edges]);
  const dense = nodes.length > 200;
  const half = R + 90;
  const order = ["Contact", "Account", "Industry", "BuyingRole", "BuyingStage", "Topic", "Product"];
  const sorted = [...nodes].sort((a, b) => order.indexOf(a.cls) - order.indexOf(b.cls));

  return (
    <div>
      <div className="flex flex-wrap items-center justify-between gap-x-2 border-b border-white/15 px-3 py-1">
        <div role="group" aria-label="그래프 확대와 이동" className="flex flex-wrap gap-0.5 [&_button]:inline-flex [&_button]:min-h-11 [&_button]:min-w-11 [&_button]:items-center [&_button]:justify-center [&_button]:text-white [&_button]:hover:bg-white/15 [&_button]:enabled:cursor-pointer [&_button]:disabled:text-white/35">
          <button type="button" aria-label="그래프 축소" disabled={pz.t.k <= ZOOM_MIN} onClick={() => pz.zoom(0.8)}><Minus size={17} aria-hidden="true" /></button>
          <button type="button" aria-label="그래프 확대" disabled={pz.t.k >= ZOOM_MAX} onClick={() => pz.zoom(1.25)}><Plus size={17} aria-hidden="true" /></button>
          <button type="button" aria-label="그래프 위치와 배율 초기화" disabled={pz.t === initialView} onClick={pz.reset}><RotateCcw size={16} aria-hidden="true" /></button>
          <button type="button" aria-pressed={pz.touchPan} onClick={pz.toggleTouchPan}
            className={clsx("gap-1 px-2 text-xs [@media(pointer:fine)]:!hidden", pz.touchPan && "bg-white/20")}>
            <Move size={16} aria-hidden="true" />터치로 이동
          </button>
        </div>
        <span className="hidden text-xs text-white/60 [@media(pointer:fine)]:block">드래그로 이동</span>
      </div>
      <div className="flex flex-wrap items-center gap-x-4 gap-y-1 px-3 pb-1 pt-2 text-2xs text-white/75 sm:px-4">
        <LegendRow color={CLS_COLOR.Product} label="제품" shape="ring" />
        <LegendRow color={CLS_COLOR.Topic} label="관심 주제 · " extra={<><span style={{ color: CLS_COLOR.BuyingStage }}>구매 단계</span> · <span style={{ color: CLS_COLOR.BuyingRole }}>구매 역할</span> · <span style={{ color: CLS_COLOR.Industry }}>업종군</span></>} shape="hex" />
        <LegendRow color={CLS_COLOR.Account} label={committee ? "계정 (점선: 핵심 역할 부족 · 빨간 점선이 빠진 역할)" : "계정"} shape="ring" />
        <div className="flex flex-wrap items-center gap-1.5">연락처 ·{[1, 2, 3, 4, 5].map((t) => <span key={t} className="inline-flex items-center gap-1"><i className="w-2 h-2 rounded-full inline-block" style={{ background: TIER[t] }} />P{t}</span>)}
          <span className="inline-flex items-center gap-1"><i className="w-2 h-2 rounded-full inline-block" style={{ background: MUTED }} />리드 아님</span></div>
      </div>
      <svg viewBox={`${-half} ${-half * 0.78} ${half * 2} ${half * 1.56}`}
        className={clsx("block h-[min(50svh,23rem)] w-full cursor-grab select-none active:cursor-grabbing sm:h-[min(58svh,36rem)]",
          pz.touchPan ? "touch-none" : "[touch-action:pan-y_pinch-zoom]")}
        {...pz.handlers} onClick={() => { if (!pz.moved()) onSelect(null); }}>
        <g transform={`translate(${pz.t.x} ${pz.t.y}) scale(${pz.t.k})`}>
          {[0.32, 0.5, 0.74, 1].map((f) => <circle key={f} r={f * R} fill="none" stroke="rgba(255,255,255,0.045)" strokeDasharray="2 5" />)}
          <g>
            {edges.map((e, i) => {
              const a = pos.get(e.s), b = pos.get(e.t); if (!a || !b) return null;
              const on = near ? e.s === focus || e.t === focus : false;
              const dim = near && !on;
              const edge = EDGE_STYLE[e.rel];
              return <line key={i} x1={a.x} y1={a.y} x2={b.x} y2={b.y}
                stroke={edge?.color ?? dark.colorNeutralForeground2} strokeOpacity={on ? 0.95 : edge?.opacity ?? 0.15}
                strokeWidth={on ? 1.4 : e.rel === "addressedBy" || e.rel === "lacks" ? 1.3 : 0.8} strokeDasharray={e.rel === "lacks" ? "3 3" : undefined}
                opacity={dim ? 0.12 : 1} />;
            })}
          </g>
          {focus && near && edges.filter((e) => e.s === focus || e.t === focus).slice(0, 24).map((e, i) => {
            const a = pos.get(e.s)!, b = pos.get(e.t)!;
            return <text key={i} x={(a.x + b.x) / 2} y={(a.y + b.y) / 2 - 3} textAnchor="middle" fontSize={8.5} fill="rgba(255,255,255,0.7)"
              style={{ paintOrder: "stroke", stroke: dark.colorNeutralBackground2, strokeWidth: 3 }}>{labels[e.rel] ?? e.rel}</text>;
          })}
          {sorted.map((n) => {
            const p = pos.get(n.id)!; const r = nodeR(n);
            const dim = near && !near.has(n.id);
            const isSel = n.id === selected;
            const showLabel = isSel || n.id === hover || n.cls === "Product" || VOCAB.has(n.cls)
              || (n.cls === "Account" && (!dense || pz.t.k > 1.6)) || (n.cls === "Contact" && n.props.lead && (!dense || pz.t.k > 1.6))
              || (near?.has(n.id) && !dense);
            const color = n.cls === "Contact" ? contactColor(n) : CLS_COLOR[n.cls];
            return (
              <g key={n.id} transform={`translate(${p.x} ${p.y})`} opacity={dim ? 0.18 : 1} className="cursor-pointer"
                onPointerEnter={() => setHover(n.id)} onPointerLeave={() => setHover(null)}
                onClick={(e) => { e.stopPropagation(); if (!pz.moved()) onSelect(n.id); }}>
                {isSel && <circle r={r + 6} fill="none" stroke="white" strokeOpacity={0.7} strokeDasharray="3 3" />}
                {n.cls === "Product" ? <>
                  <circle r={r + 7} fill={color} opacity={0.12} />
                  <circle r={r} fill={dark.colorNeutralBackground2} stroke={color} strokeWidth={3} />
                  <circle r={4} fill={color} />
                </> : VOCAB.has(n.cls) ? <Hex r={r} fill={dark.colorNeutralBackground2} stroke={color} strokeWidth={1.4} />
                  : n.cls === "Account" ? <circle r={r} fill={dark.colorNeutralBackground2} stroke={color} strokeWidth={1.8} strokeDasharray={committee && n.props.missing_core?.length ? "2.5 2" : undefined} />
                  : <circle r={r} fill={color} stroke={n.props.lead ? "rgba(0,0,0,0.35)" : "none"} />}
                {showLabel && <text x={n.cls === "Product" ? 0 : r + 4} y={n.cls === "Product" ? r + 15 : 3.5}
                  textAnchor={n.cls === "Product" ? "middle" : "start"}
                  fontSize={n.cls === "Product" ? 12 : VOCAB.has(n.cls) ? 10.5 : n.cls === "Account" ? 10 : 9.5}
                  fontWeight={n.cls === "Product" || n.cls === "Account" ? 600 : 500}
                  fill={n.cls === "Contact" ? "rgba(255,255,255,0.72)" : n.cls === "Account" ? "rgba(255,255,255,0.88)" : color}
                  style={{ paintOrder: "stroke", stroke: dark.colorNeutralBackground2, strokeWidth: 3 }}>{n.label}</text>}
              </g>
            );
          })}
        </g>
      </svg>
    </div>
  );
}

function LegendRow({ color, label, shape, extra }: { color: string; label: string; shape: "ring" | "hex"; extra?: ReactNode }) {
  return (
    <div className="flex min-w-0 flex-wrap items-center gap-1.5">
      <svg aria-hidden="true" className="shrink-0" width="12" height="12" viewBox="-6 -6 12 12">{shape === "ring" ? <circle r={4.2} fill="none" stroke={color} strokeWidth={1.6} /> : <Hex r={5} fill="none" stroke={color} strokeWidth={1.2} />}</svg>
      <span style={{ color }}>{label}</span>{extra}
    </div>
  );
}

function QueryBar({ preset, active, onPick, counts, focus }: {
  preset: Preset; active: string; onPick: (k: string) => void; counts: string; focus?: string;
}) {
  return (
    <div className="min-w-0 border-t border-line pb-3">
      <div role="group" aria-label="그래프 조회" className="flex min-w-0 flex-wrap gap-x-1">
        {PRESETS.map((p) => (
          <button key={p.key} type="button" aria-pressed={active === p.key} onClick={() => onPick(p.key)}
            className={clsx("min-h-11 max-w-full border-b-2 px-2 text-xs transition-colors sm:min-h-9 sm:px-3",
              active === p.key ? "border-brand font-semibold text-info" : "border-transparent text-ink-2 hover:text-info hover:underline")}>
            {p.label}
          </button>
        ))}
      </div>
      <div className="mt-2 flex min-w-0 flex-wrap items-baseline gap-x-3 text-xs leading-5 text-ink-2">
        <p className="num font-semibold text-ink">{counts}</p>
        <p className="min-w-0 break-words">{focus ? `${focus}의 소속과 관련 관계` : preset.desc}</p>
      </div>
    </div>
  );
}

// ── 오른쪽 패널 ─────────────────────────────────────────────────────────
function Legend() {
  return (
    <div className="text-sm leading-6 text-ink-2">
      <h2 className="mb-1 text-base font-semibold text-ink">관계 상세</h2>
      <p>검색 목록 또는 그래프에서 대상을 선택하세요.</p>
      <details className="mt-2 border-t border-line">
        <summary className="min-h-11 cursor-pointer py-3 font-medium"><Network size={15} className="mx-1.5 inline-block" aria-hidden="true" />그래프 읽는 법</summary>
        <div className="space-y-2 pb-3 text-xs leading-5">
          <p>중심에서 바깥으로 제품, 관심 주제, 분류, 계정, 연락처가 이어집니다.</p>
          <p>구매 단계는 질문에서, 구매 역할은 신청 직무나 직함에서, 업종군은 회사명에서 분류합니다.</p>
          <p>빨간 점선은 후원자·구매자 중 확인되지 않은 역할입니다. 그래프의 리드는 점수와 요청 기준을 충족한 연락처입니다.</p>
        </div>
      </details>
    </div>
  );
}

const local = (n: GNode) => `:${n.label.replace(/[\s()·]/g, "")}`;
const lit = (v: unknown) => typeof v === "boolean" || typeof v === "number" ? String(v) : `"${String(v).replace(/"/g, '\\"')}"`;

function turtle(node: GNode, out: GEdge[], idx: Index): string {
  const lines = [`${local(node)} a :${node.cls}`, `:label ${lit(node.label)}`];
  const p = node.props;
  const fields: [string, unknown][] = node.cls === "Contact"
    ? [["email", p.email], ["title", p.title], ["audience", p.audience], ["consent", p.consent], ["leadTier", p.tier ? `P${p.tier}` : null], ["score", p.score]]
    : node.cls === "Account" ? [["industry", p.industry]] : [];
  fields.forEach(([k, v]) => { if (v !== null && v !== undefined && v !== "") lines.push(`:${k} ${lit(v)}`); });
  const byRel = new Map<string, string[]>();
  out.forEach((e) => byRel.set(e.rel, [...(byRel.get(e.rel) ?? []), local(idx.byId.get(e.t)!)]));
  byRel.forEach((ts, rel) => lines.push(`:${rel} ${ts.join(", ")}`));
  if (node.cls === "Contact") (p.events as string[]).forEach((ev) => lines.push(`:attended ${lit(ev)}`));
  return lines.map((l, i) => (i ? "    " : "") + l + (i === lines.length - 1 ? " ." : " ;")).join("\n");
}

function InstancePanel({ node, data, idx, onSelect }: { node: GNode; data: GraphData; idx: Index; onSelect: (id: string) => void }) {
  const out = data.edges.filter((e) => e.s === node.id);
  const inc = data.edges.filter((e) => e.t === node.id);
  const p = node.props;
  const events = p.event_refs as { id: string; name: string }[] | undefined;
  const roleBasis = p.role_basis as { audience: string; source: string; event_date: string | null; event_name: string | null } | null;
  const color = node.cls === "Contact" ? contactColor(node) : CLS_COLOR[node.cls];
  const group = (es: GEdge[], key: "s" | "t") => {
    const m = new Map<string, GNode[]>();
    es.forEach((e) => m.set(e.rel, [...(m.get(e.rel) ?? []), idx.byId.get(e[key])!]));
    return [...m.entries()];
  };
  const triples = turtle(node, out, idx);
  return (
    <div className="space-y-4">
      <div>
        <div className="flex items-center gap-1.5 text-xs text-ink-2">
          <i className="inline-block size-2 rounded-full" style={{ background: color === CLS_COLOR.BuyingStage ? light.colorNeutralForeground1 : color }} />
          <span>{data.class_labels[node.cls]}</span>
        </div>
        <h2 className="section-title mt-1 break-words">{node.label}</h2>
        {node.cls === "Contact" && <div className="text-xs text-ink-3">{p.company} · {p.title}</div>}
      </div>

      {node.cls === "Contact" && (
        <div className="border-y border-line py-3">
          {p.next_action && <>
            <h3 className="mb-1 text-sm font-semibold">접근 방식</h3>
            <p className="break-words text-sm leading-6 text-ink-2">{p.next_action}</p>
            {p.action_basis && <p className="mt-1 break-words text-xs leading-5 text-ink-2">근거 · {p.action_basis}</p>}
          </>}
          <Link to={`/contacts/${encodeURIComponent(p.email)}`} className="inline-flex min-h-11 items-center gap-1.5 text-sm font-medium text-info hover:underline">
            연락처 상세<ArrowUpRight size={16} aria-hidden="true" />
          </Link>
        </div>
      )}

      {node.cls === "Contact" && (
        <dl className="grid grid-cols-[4.5rem_minmax(0,1fr)] gap-x-3 gap-y-2 text-xs [overflow-wrap:anywhere]">
          <dt className="text-ink-3">리드 기준</dt>
          <dd>{p.lead ? <Badge tone={p.tier <= 2 ? "bad" : "warn"}>{p.tier_label}</Badge> : <span className="text-ink-3">기준 미충족 · 점수 {p.score}</span>}</dd>
          {p.buying_role && roleBasis && <>
            <dt className="text-ink-3">역할 근거</dt>
            <dd className="leading-5">
              <div>{roleBasis.audience} → {p.buying_role} · {roleBasis.source === "registration" ? "신청서에 기입한 직무" : "직함에서 분류"}</div>
              {roleBasis.event_name && <div className="text-ink-3">{roleBasis.event_name}{roleBasis.event_date && ` · ${fmtDate(roleBasis.event_date, true)}`}</div>}
            </dd>
          </>}
          <dt className="text-ink-3">참석</dt>
          <dd className="leading-5">
            {events?.length ? events.map((event) => <Link key={event.id} to={`/programs/${encodeURIComponent(event.id)}`}
              className="block min-h-8 py-1 text-info hover:underline">{event.name}</Link>) : (p.events as string[]).join(", ")}
          </dd>
          {(p.questions as string[]).length > 0 && <><dt className="text-ink-3">질문</dt>
            <dd className="leading-5 space-y-1">{(p.questions as string[]).map((q, i) => <div key={i}>“{q}”</div>)}</dd></>}
        </dl>
      )}
      {node.cls === "Account" && (p.missing_core?.length > 0) && (
        <p className="border-s-2 border-warn/50 ps-3 text-sm leading-6 text-warn">{p.action}</p>
      )}

      <div className="space-y-2.5">
        {group(out, "t").map(([rel, ns]) => <RelRow key={rel} label={data.edge_labels[rel] ?? rel} nodes={ns} onSelect={onSelect} />)}
        {group(inc, "s").map(([rel, ns]) => <RelRow key={`in-${rel}`} label={INVERSE[rel] ?? rel} nodes={ns} onSelect={onSelect} />)}
      </div>

      <details>
        <summary className="mb-1.5 w-fit cursor-pointer py-2 text-xs font-medium text-ink-2">관계 데이터 · {triples.split("\n").length} 트리플</summary>
        <pre className="whitespace-pre-wrap break-all border-s-2 border-line-strong bg-subtle px-3 py-3 font-mono text-xs text-ink-2">{triples}</pre>
      </details>
    </div>
  );
}

function RelRow({ label, nodes, onSelect }: { label: string; nodes: GNode[]; onSelect: (id: string) => void }) {
  const [all, setAll] = useState(false);
  const shown = all ? nodes : nodes.slice(0, 10);
  return (
    <div className="grid grid-cols-[minmax(4rem,6rem)_minmax(0,1fr)] gap-3 text-xs">
      <div className="text-ink-3 pt-0.5">{label}</div>
      <div className="flex flex-wrap gap-1">
        {shown.map((n) => (
          <button key={n.id} onClick={() => onSelect(n.id)}
            className="min-h-11 max-w-full break-words px-1 text-left text-xs font-medium hover:text-info hover:underline sm:min-h-8"
            title={n.label}>{n.label}</button>
        ))}
        {nodes.length > 10 && !all && <button onClick={() => setAll(true)} className="min-h-8 px-1.5 text-xs text-ink-3 hover:text-ink">+{nodes.length - 10}</button>}
      </div>
    </div>
  );
}

// ── 스키마 그래프 ───────────────────────────────────────────────────────
const SCHEMA_POS: Record<string, Pos> = {
  Contact: { x: -150, y: 0 }, Account: { x: 150, y: -40 }, Industry: { x: 420, y: -60 },
  BuyingRole: { x: 0, y: -200 }, Event: { x: -400, y: -150 }, Question: { x: -330, y: 160 },
  BuyingStage: { x: -150, y: 260 }, Topic: { x: 60, y: 170 }, Product: { x: 340, y: 200 }, Article: { x: 130, y: 330 },
};

function SchemaGraph({ data, selected, onSelect }: { data: GraphData; selected: string | null; onSelect: (id: string | null) => void }) {
  const near = selected ? new Set([selected, ...data.relations.flatMap((r) => r.from === selected ? [r.to] : r.to === selected ? [r.from] : [])]) : null;
  const counts = new Map<string, number>();
  data.nodes.forEach((n) => counts.set(n.cls, (counts.get(n.cls) ?? 0) + 1));
  return (
    <svg viewBox="-530 -300 1060 660" className="block h-[min(65vh,26rem)] w-full sm:h-[min(72vh,44rem)]" onClick={() => onSelect(null)}>
      <defs>
        <marker id="arr" viewBox="0 0 8 8" refX="7" refY="4" markerWidth="7" markerHeight="7" orient="auto-start-reverse">
          <path d="M0,0 L8,4 L0,8 z" fill="rgba(255,255,255,0.45)" />
        </marker>
      </defs>
      {data.relations.map((r, i) => {
        const a = SCHEMA_POS[r.from], b = SCHEMA_POS[r.to]; if (!a || !b) return null;
        const mx = (a.x + b.x) / 2, my = (a.y + b.y) / 2, dx = b.x - a.x, dy = b.y - a.y, len = Math.hypot(dx, dy);
        const bend = r.name === "lacks" ? -50 : r.name === "inStage" ? 40 : 18;
        const cx = mx - (dy / len) * bend, cy = my + (dx / len) * bend;
        const pad = 44, ex = b.x - (b.x - cx) / Math.hypot(b.x - cx, b.y - cy) * pad, ey = b.y - (b.y - cy) / Math.hypot(b.x - cx, b.y - cy) * pad;
        const sx = a.x + (cx - a.x) / Math.hypot(cx - a.x, cy - a.y) * pad, sy = a.y + (cy - a.y) / Math.hypot(cx - a.x, cy - a.y) * pad;
        const on = selected && (r.from === selected || r.to === selected);
        return (
          <g key={i} opacity={selected && !on ? 0.15 : 1}>
            <path d={`M${sx},${sy} Q${cx},${cy} ${ex},${ey}`} fill="none" stroke={on ? dark.colorBrandForegroundLink : dark.colorNeutralForeground2}
              strokeOpacity={on ? 0.9 : 0.3}
              strokeWidth={1.2} strokeDasharray={r.derived ? "4 4" : undefined} markerEnd="url(#arr)" />
            <text x={(sx + 2 * cx + ex) / 4} y={(sy + 2 * cy + ey) / 4 - 4} textAnchor="middle" fontSize={11}
              fill={on ? dark.colorBrandForegroundLink : dark.colorNeutralForeground2}
              fontFamily={dark.fontFamilyMonospace} style={{ paintOrder: "stroke", stroke: dark.colorNeutralBackground2, strokeWidth: 4 }}>:{r.name}</text>
          </g>
        );
      })}
      {data.classes.map((c) => {
        const p = SCHEMA_POS[c.name]; if (!p) return null;
        const color = CLS_COLOR[c.name] ?? dark.colorNeutralForeground2;
        const n = counts.get(c.name);
        return (
          <g key={c.name} transform={`translate(${p.x} ${p.y})`} className="cursor-pointer" opacity={near && !near.has(c.name) ? 0.25 : 1}
            onClick={(e) => { e.stopPropagation(); onSelect(c.name); }}>
            <circle r={40} fill={dark.colorNeutralBackground1} stroke={color} strokeWidth={selected === c.name ? 3 : 1.6} />
            <text y={-1} textAnchor="middle" fontSize={10.5} fontWeight={600} fill={color} fontFamily="ui-monospace, SFMono-Regular, Menlo, monospace">:{c.name}</text>
            <text y={14} textAnchor="middle" fontSize={10} fill="rgba(255,255,255,0.55)">{c.label}{n ? ` ${n}` : ""}</text>
          </g>
        );
      })}
    </svg>
  );
}

function SchemaPanel({ data, selected, onSelect }: { data: GraphData; selected: string | null; onSelect: (id: string) => void }) {
  const c = data.classes.find((x) => x.name === selected);
  if (!c) return (
    <div className="space-y-3 text-xs leading-5 text-ink-2">
      <div className="flex items-center gap-1.5 text-sm font-semibold text-ink"><Network size={15} className="text-brand" />스키마 (TBox)</div>
      <p>개념 {data.classes.length}개와 관계 {data.relations.length}개입니다. 각 개념은 schema.org에 대응시켜 두어 규모가 커지면 그래프 저장소로 옮기기 쉽습니다.</p>
      <p>점선 화살표 <code className="font-mono">:inStage</code>는 저장하지 않고 <code className="font-mono">:asked ∘ :indicates</code>로 추론하는 관계입니다.</p>
      <div className="space-y-1">{data.classes.map((x) => (
        <button key={x.name} onClick={() => onSelect(x.name)} className="flex min-h-11 w-full items-center gap-2 text-left hover:text-brand sm:min-h-9">
          <span className="w-[92px] shrink-0 font-mono text-2xs">:{x.name}</span><span className="min-w-0 break-words text-ink-3">{x.desc}</span>
        </button>))}</div>
    </div>
  );
  const rels = data.relations.filter((r) => r.from === c.name || r.to === c.name);
  return (
    <div className="space-y-4">
      <div>
        <div className="text-2xs font-mono text-ink-3">owl:Class · {c.label}</div>
        <div className="mt-1 text-[19px] font-semibold font-mono tracking-[-0.02em]">:{c.name}</div>
        <div className="text-xs text-ink-2 mt-1 leading-5">{c.desc}</div>
      </div>
      <div className="space-y-1.5">
        {rels.map((r) => (
          <div key={r.name + r.from} className="text-xs flex items-center gap-1.5 flex-wrap">
            <button onClick={() => onSelect(r.from)} className={clsx("font-mono text-2xs", r.from === c.name ? "text-ink" : "text-brand hover:underline")}>:{r.from}</button>
            <span className="font-mono text-2xs text-ink-3">—:{r.name}→</span>
            <button onClick={() => onSelect(r.to)} className={clsx("font-mono text-2xs", r.to === c.name ? "text-ink" : "text-brand hover:underline")}>:{r.to}</button>
            <span className="text-ink-3">{r.label}{r.derived ? ` · 추론: ${r.derived}` : ""}</span>
          </div>
        ))}
      </div>
    </div>
  );
}
