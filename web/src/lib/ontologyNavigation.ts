export interface GraphContext {
  person?: string;
  account?: string;
  preset?: "leads" | "decide" | "sales" | "gap" | "multi" | "all";
  from?: string;
}

export function graphHref({ person, account, preset, from }: GraphContext = {}) {
  const params = new URLSearchParams();
  if (person) params.set("person", person);
  else if (account) params.set("account", account);
  if (preset) params.set("preset", preset);
  if (from) params.set("from", from);
  return params.size ? `/graph?${params}` : "/graph";
}

export function graphReturn(value: string | null) {
  const fallback = { to: "/analytics", label: "분석으로 돌아가기" };
  if (!value?.startsWith("/") || /[\\\u0000-\u001f]/.test(value)) return fallback;
  const path = value.split(/[?#]/, 1)[0];
  if (path === "/leads") return { to: value, label: "리드로 돌아가기" };
  if (path === "/contacts" || /^\/contacts\/[^/]+$/.test(path)) return { to: value, label: "연락처 · 계정으로 돌아가기" };
  if (path === "/programs" || /^\/programs\/[^/]+$/.test(path)) return { to: value, label: "행사 여정으로 돌아가기" };
  if (path === "/analytics") return { to: value, label: fallback.label };
  return fallback;
}
