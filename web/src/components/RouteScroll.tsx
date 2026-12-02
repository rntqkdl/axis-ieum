import { useLayoutEffect, useRef } from "react";
import { useLocation, useNavigationType } from "react-router-dom";

type Position = { y: number; row?: string; offset?: number };

export const restoreScroll = { restoreScroll: true } as const;

function screenKey(pathname: string, search: string) {
  const query = new URLSearchParams(search);
  if (pathname === "/contacts") query.delete("account");
  query.sort();
  return pathname + "?" + query.toString();
}

function anchorFor(hash: string) {
  try {
    return document.getElementById(decodeURIComponent(hash.slice(1)));
  } catch {
    return null;
  }
}

export default function RouteScroll() {
  const location = useLocation();
  const navigation = useNavigationType();
  const active = useRef<typeof location>();
  const entries = useRef(new Map<string, Position>());
  const screens = useRef(new Map<string, Position>());
  const pending = useRef(false);

  useLayoutEffect(() => {
    const initial = window.history.scrollRestoration;
    window.history.scrollRestoration = "manual";

    function remember(row?: HTMLElement) {
      const current = active.current;
      if (!current || pending.current) return;
      const previous = entries.current.get(current.key);
      const position: Position = { ...previous, y: window.scrollY };
      if (row?.dataset.scrollRow) {
        position.row = row.dataset.scrollRow;
        position.offset = row.getBoundingClientRect().top;
      }
      entries.current.set(current.key, position);
      screens.current.set(screenKey(current.pathname, current.search), position);
    }
    const onScroll = () => remember();
    const onLink = (event: MouseEvent) => {
      if (event.button !== 0 || event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
      const link = event.target instanceof Element ? event.target.closest<HTMLAnchorElement>("a[href]") : null;
      if (!link || link.target === "_blank" || link.origin !== window.location.origin) return;
      remember(link);
    };
    window.addEventListener("scroll", onScroll, { passive: true });
    document.addEventListener("click", onLink, true);
    return () => {
      window.history.scrollRestoration = initial;
      window.removeEventListener("scroll", onScroll);
      document.removeEventListener("click", onLink, true);
    };
  }, []);

  useLayoutEffect(() => {
    const previous = active.current;
    active.current = location;
    const samePath = previous?.pathname === location.pathname;
    const explicitReturn = location.state?.restoreScroll === true;
    const hashChanged = Boolean(location.hash) && (!samePath || previous?.hash !== location.hash || previous?.key === location.key);
    const sameScreenInteraction = samePath && !hashChanged && !explicitReturn
      && (navigation !== "POP" || location.pathname === "/leads" || location.pathname === "/graph");
    if (sameScreenInteraction) {
      if (!entries.current.has(location.key)) entries.current.set(location.key, { y: window.scrollY });
      return;
    }

    const saved = navigation === "POP" ? entries.current.get(location.key)
      : explicitReturn ? screens.current.get(screenKey(location.pathname, location.search)) : undefined;
    const hash = hashChanged ? location.hash : "";
    if (!hash && !saved) {
      if (previous && !samePath) window.scrollTo(0, 0);
      entries.current.set(location.key, { y: window.scrollY });
      return;
    }

    function restore(final = false) {
      if (hash) {
        const anchor = anchorFor(hash);
        if (anchor) {
          if (anchor instanceof HTMLDetailsElement) anchor.open = true;
          anchor.scrollIntoView?.({ block: "start" });
          if (anchor.tabIndex === -1 && !anchor.hasAttribute("tabindex")) anchor.tabIndex = -1;
          anchor.focus({ preventScroll: true });
          return true;
        }
        if (!final) return false;
      }
      const row = saved?.row && Array.from(document.querySelectorAll<HTMLElement>("[data-scroll-row]"))
        .find((candidate) => candidate.dataset.scrollRow === saved.row && candidate.getClientRects().length);
      if (row && saved) {
        const header = document.getElementById("workspace-header")?.offsetHeight ?? 0;
        const offset = Math.max(header + 8, Math.min(saved.offset ?? header + 8, window.innerHeight - 48));
        window.scrollTo(0, Math.max(0, window.scrollY + row.getBoundingClientRect().top - offset));
        row.focus({ preventScroll: true });
        return true;
      }
      const maxY = document.documentElement.scrollHeight - window.innerHeight;
      if (saved && !final && (saved.row || maxY < saved.y)) return false;
      window.scrollTo(0, saved?.y ?? 0);
      return true;
    }

    if (restore()) return;
    if (!samePath) window.scrollTo(0, 0);
    pending.current = true;
    const observer = new MutationObserver(() => { if (restore()) stop(); });
    const timer = window.setTimeout(() => { restore(true); stop(); }, 2000);
    observer.observe(document.getElementById("root") ?? document.body, { childList: true, subtree: true });
    window.addEventListener("wheel", stop, { passive: true, once: true });
    window.addEventListener("touchstart", stop, { passive: true, once: true });
    function stop() {
      pending.current = false;
      observer.disconnect();
      window.clearTimeout(timer);
      window.removeEventListener("wheel", stop);
      window.removeEventListener("touchstart", stop);
    }
    return stop;
    // The location key changes for both push and replace, including URL-only changes.
  }, [location, navigation]);

  return null;
}
