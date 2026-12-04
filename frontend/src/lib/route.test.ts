import { act, renderHook, waitFor } from "@testing-library/react";
import { parseRoute, routeHash, useRoute, type Route } from "@/lib/route";

const board = (id: number, card: string | null = null): Route => ({ board: id, card, users: false });

describe("parseRoute / routeHash", () => {
  it("reads the board, the open card and the Users screen from the address", () => {
    expect(parseRoute("#board=3&card=c-1")).toEqual(board(3, "c-1"));
    expect(parseRoute("#users&board=2")).toEqual({ board: 2, card: null, users: true });
    expect(parseRoute("")).toEqual({ board: null, card: null, users: false });
  });

  it("ignores a board number that is not one", () => {
    expect(parseRoute("#board=abc").board).toBeNull();
    expect(parseRoute("#board=-4").board).toBeNull();
    expect(parseRoute("#board=1.5").board).toBeNull();
  });

  it("writes an address that reads back the same", () => {
    const route = board(3, "card 1&x");
    expect(parseRoute(routeHash(route))).toEqual(route);
    expect(routeHash({ board: 2, card: null, users: true })).toBe("#users&board=2");
  });
});

describe("useRoute", () => {
  beforeEach(() => {
    window.history.replaceState(null, "", "/");
    window.sessionStorage.clear();
  });

  it("starts with nothing to go back or forward to", () => {
    const { result } = renderHook(() => useRoute());
    expect(result.current.route).toEqual({ board: null, card: null, users: false });
    expect(result.current.canGoBack).toBe(false);
    expect(result.current.canGoForward).toBe(false);
  });

  it("goes back and forward through the places it visited", async () => {
    const { result } = renderHook(() => useRoute());
    act(() => result.current.navigate(board(1)));
    act(() => result.current.navigate(board(1, "c-1")));
    expect(window.location.hash).toBe("#board=1&card=c-1");
    expect(result.current.canGoBack).toBe(true);

    act(() => window.history.back());
    await waitFor(() => expect(result.current.route).toEqual(board(1)));
    expect(result.current.canGoForward).toBe(true);

    act(() => window.history.forward());
    await waitFor(() => expect(result.current.route).toEqual(board(1, "c-1")));
    expect(result.current.canGoForward).toBe(false);
  });

  it("drops the forward places once it goes somewhere new", async () => {
    const { result } = renderHook(() => useRoute());
    act(() => result.current.navigate(board(1)));
    act(() => result.current.navigate(board(2)));
    act(() => window.history.back());
    await waitFor(() => expect(result.current.route).toEqual(board(1)));
    act(() => result.current.navigate(board(3)));
    expect(result.current.canGoForward).toBe(false);
  });

  it("replaces the place without adding one, and ignores going where it already is", () => {
    const { result } = renderHook(() => useRoute());
    act(() => result.current.navigate(board(1), { replace: true }));
    expect(result.current.route).toEqual(board(1));
    expect(result.current.canGoBack).toBe(false);
    const length = window.history.length;
    act(() => result.current.navigate(board(1)));
    expect(window.history.length).toBe(length);
  });

  it("remembers how far forward it can go after the page reloads", () => {
    const first = renderHook(() => useRoute());
    act(() => first.result.current.navigate(board(1)));
    act(() => first.result.current.navigate(board(2)));
    first.unmount();
    window.history.replaceState({ ...window.history.state, kanvas: 1 }, "", "#board=1"); // as if it had gone back
    const { result } = renderHook(() => useRoute());
    expect(result.current.route).toEqual(board(1));
    expect(result.current.canGoBack).toBe(true);
    expect(result.current.canGoForward).toBe(true);
  });
});
