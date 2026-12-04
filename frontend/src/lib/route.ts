"use client";

import { useCallback, useEffect, useState } from "react";

/**
 * Where the user is, kept in the address (#board=3&card=c-1, #users&board=3) so the browser's own back and
 * forward, and the app's buttons for them, move between boards, open cards and the Users screen. An app added
 * to the home screen has no browser toolbar, so the app has to offer these itself.
 */
export type Route = { board: number | null; card: string | null; users: boolean };

export const parseRoute = (hash: string): Route => {
  const params = new URLSearchParams(hash.replace(/^#/, ""));
  const board = Number(params.get("board"));
  return {
    board: Number.isSafeInteger(board) && board > 0 ? board : null,
    card: params.get("card") || null,
    users: params.has("users"),
  };
};

export const routeHash = ({ board, card, users }: Route) => {
  const parts = [
    ...(users ? ["users"] : []),
    ...(board !== null ? [`board=${board}`] : []),
    ...(card && !users ? [`card=${encodeURIComponent(card)}`] : []),
  ];
  return `#${parts.join("&")}`;
};

// history.state.kanvas numbers the app's entries in this tab; END_KEY holds the newest one, so "forward" knows
// where it stops (the browser does not say). Both outlive a reload, as the tab's history does.
const END_KEY = "kanvas_history_end";
const indexNow = () => (typeof window.history.state?.kanvas === "number" ? window.history.state.kanvas : 0);
const readEnd = () => Number(window.sessionStorage.getItem(END_KEY)) || 0;

export const useRoute = () => {
  const [place, setPlace] = useState(() => ({ route: parseRoute(window.location.hash), index: indexNow() }));
  const [end, setEnd] = useState(readEnd);

  useEffect(() => {
    if (typeof window.history.state?.kanvas !== "number") {
      window.history.replaceState({ ...window.history.state, kanvas: 0 }, "");
    }
    const onPop = () => setPlace({ route: parseRoute(window.location.hash), index: indexNow() });
    window.addEventListener("popstate", onPop);
    return () => window.removeEventListener("popstate", onPop);
  }, []);

  const navigate = useCallback((route: Route, { replace = false } = {}) => {
    const hash = routeHash(route);
    if (hash === routeHash(parseRoute(window.location.hash))) return;
    const index = indexNow() + (replace ? 0 : 1);
    if (replace) {
      window.history.replaceState({ ...window.history.state, kanvas: index }, "", hash);
    } else {
      window.history.pushState({ kanvas: index }, "", hash);
      window.sessionStorage.setItem(END_KEY, String(index));
      setEnd(index);
    }
    setPlace({ route: parseRoute(hash), index });
  }, []);

  return { route: place.route, navigate, canGoBack: place.index > 0, canGoForward: place.index < end };
};
