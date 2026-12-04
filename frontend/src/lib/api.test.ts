import { vi } from "vitest";
import * as api from "@/lib/api";

const fetchMock = vi.fn();

const respond = (status: number, body?: unknown) =>
  fetchMock.mockResolvedValueOnce({
    ok: status >= 200 && status < 300,
    status,
    statusText: "Status text",
    json: async () => {
      if (body === undefined) throw new Error("no body");
      return body;
    },
  });

const lastCall = () => {
  const [url, init] = fetchMock.mock.calls.at(-1)!;
  return { url, ...init, body: init.body ? JSON.parse(init.body) : undefined };
};

describe("api client", () => {
  beforeEach(() => {
    fetchMock.mockReset();
    vi.stubGlobal("fetch", fetchMock);
    window.localStorage.clear();
    api.setUnauthorizedHandler(() => {});
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("stores the token on login and sends it afterwards", async () => {
    respond(200, { token: "tok", user: { id: 1, username: "user" } });
    const user = await api.login("user", "password");
    expect(user.username).toBe("user");
    expect(lastCall()).toMatchObject({
      url: "http://localhost:8000/api/auth/login",
      method: "POST",
      body: { username: "user", password: "password" },
    });
    expect(api.getToken()).toBe("tok");

    respond(200, []);
    await api.listBoards();
    expect(lastCall().headers).toEqual({ Authorization: "Bearer tok" });
  });

  it("stores the token on register", async () => {
    respond(201, { token: "new", user: { id: 2, username: "alice" } });
    await api.register("alice", "password123");
    expect(lastCall().url).toContain("/api/auth/register");
    expect(api.getToken()).toBe("new");
  });

  it("clears the token on logout even if the request fails", async () => {
    window.localStorage.setItem("kanvas_token", "tok");
    fetchMock.mockRejectedValueOnce(new Error("offline"));
    await expect(api.logout()).rejects.toThrow("offline");
    expect(api.getToken()).toBeNull();
  });

  it("returns undefined for 204 responses", async () => {
    respond(204);
    await expect(api.deleteBoard(3)).resolves.toBeUndefined();
    expect(lastCall()).toMatchObject({ url: "http://localhost:8000/api/boards/3", method: "DELETE" });
  });

  it("signs out on 401 when a token was used", async () => {
    const handler = vi.fn();
    api.setUnauthorizedHandler(handler);
    window.localStorage.setItem("kanvas_token", "expired");
    respond(401, { detail: "Session expired, please sign in again" });
    await expect(api.getMe()).rejects.toThrow("Session expired");
    expect(handler).toHaveBeenCalledTimes(1);
    expect(api.getToken()).toBeNull();
  });

  it("does not sign out on a failed login", async () => {
    const handler = vi.fn();
    api.setUnauthorizedHandler(handler);
    respond(401, { detail: "아이디 또는 비밀번호가 올바르지 않습니다" });
    await expect(api.login("user", "nope")).rejects.toMatchObject({
      status: 401,
      message: "아이디 또는 비밀번호가 올바르지 않습니다",
    });
    expect(handler).not.toHaveBeenCalled();
  });

  it("turns error details into readable messages", async () => {
    respond(409, { detail: { message: "Board changed", board: { id: 1 } } });
    const conflict = await api.saveBoardData(1, { columns: [], cards: {} }, 2).catch((err) => err);
    expect(conflict).toBeInstanceOf(api.ApiError);
    expect(conflict.message).toBe("Board changed");
    expect(conflict.detail.board).toEqual({ id: 1 });

    respond(422, { detail: [{ loc: ["body"], msg: "bad" }] });
    await expect(api.createBoard("")).rejects.toThrow("입력한 값을 확인해 주세요.");

    respond(500);
    await expect(api.listUsers()).rejects.toThrow("요청에 실패했습니다: Status text");
  });

  it.each([
    ["getMe", () => api.getMe(), "GET", "/api/auth/me", undefined],
    ["getAuthConfig", () => api.getAuthConfig(), "GET", "/api/auth/config", undefined],
    ["register", () => api.register("bob", "password123", "code"), "POST", "/api/auth/register", { username: "bob", password: "password123", invite_code: "code" }],
    ["changePassword", () => api.changePassword("old", "newpassword"), "POST", "/api/auth/password", { current_password: "old", new_password: "newpassword" }],
    ["createBoard", () => api.createBoard("Plan"), "POST", "/api/boards", { name: "Plan" }],
    ["getBoard", () => api.getBoard(4), "GET", "/api/boards/4", undefined],
    ["saveBoardData", () => api.saveBoardData(4, { columns: [], cards: {} }, 2), "PUT", "/api/boards/4/data", { data: { columns: [], cards: {} }, version: 2 }],
    ["renameBoard", () => api.renameBoard(4, "New"), "PATCH", "/api/boards/4", { name: "New" }],
    ["listMembers", () => api.listMembers(4), "GET", "/api/boards/4/members", undefined],
    ["addMember", () => api.addMember(4, "bob"), "POST", "/api/boards/4/members", { username: "bob" }],
    ["removeMember", () => api.removeMember(4, 9), "DELETE", "/api/boards/4/members/9", undefined],
    ["sendChatMessage", () => api.sendChatMessage(4, "hi", []), "POST", "/api/boards/4/ai/chat", { message: "hi", conversation_history: [] }],
    ["listUsers", () => api.listUsers(), "GET", "/api/users", undefined],
    ["updateUser", () => api.updateUser(5, { role: "admin" }), "PATCH", "/api/users/5", { role: "admin" }],
    ["resetUserPassword", () => api.resetUserPassword(5, "temporary1"), "POST", "/api/users/5/password", { new_password: "temporary1" }],
    ["deleteUser", () => api.deleteUser(5), "DELETE", "/api/users/5", undefined],
    ["getAISettings", () => api.getAISettings(), "GET", "/api/ai/settings", undefined],
    ["saveAISettings", () => api.saveAISettings({ provider: "openai", model: "gpt-4o-mini", api_key: "k" }), "PUT", "/api/ai/settings", { provider: "openai", model: "gpt-4o-mini", api_key: "k" }],
    ["resetAISettings", () => api.resetAISettings(), "DELETE", "/api/ai/settings", undefined],
    ["testAISettings", () => api.testAISettings(), "POST", "/api/ai/settings/test", undefined],
  ])("%s calls the right endpoint", async (_name, call, method, path, body) => {
    respond(200, {});
    await call();
    expect(lastCall()).toMatchObject({ url: `http://localhost:8000${path}`, method, body });
  });

  it("sends the browser's local date with a chat message", async () => {
    // Half past midnight local time: a UTC-based date would still be the day before east of Greenwich.
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date(2026, 11, 4, 0, 30));
    respond(200, {});
    await api.sendChatMessage(4, "마감 지난 카드 알려줘", []);
    vi.useRealTimers();
    expect(lastCall().body).toEqual({ message: "마감 지난 카드 알려줘", conversation_history: [], today: "2026-12-04" });
  });

  it("calls the API on the same origin when NEXT_PUBLIC_API_URL is empty", async () => {
    vi.stubEnv("NEXT_PUBLIC_API_URL", "");
    vi.resetModules();
    const sameOrigin = await import("@/lib/api");
    respond(200, []);
    await sameOrigin.listBoards();
    expect(lastCall().url).toBe("/api/boards");
    vi.unstubAllEnvs();
  });
});
