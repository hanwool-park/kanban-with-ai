import { todayIso, type BoardData } from "@/lib/kanban";

// Empty string = same origin (the Docker image serves UI and API from one FastAPI app).
const API_BASE_URL = process.env.NEXT_PUBLIC_API_URL ?? "http://localhost:8000";
const TOKEN_KEY = "kanvas_token";

export type { BoardData };

export type User = {
  id: number;
  username: string;
  role: "admin" | "member";
  is_active: boolean;
  created_at: string;
};

export type AdminUser = User & { board_count: number };

export type BoardSummary = {
  id: number;
  name: string;
  owner: string;
  is_owner: boolean;
  updated_at: string;
};

export type Board = BoardSummary & { version: number; data: BoardData };

export type Member = { id: number; username: string; is_owner: boolean };

export type ChatMessage = {
  role: "user" | "assistant";
  content: string;
};

export type ChatResponse = {
  response: string;
  board_update: BoardData | null;
  version: number;
  /** Things the app did on its own, e.g. "cards cannot be deleted, so it moved the card to Done". */
  notices: string[];
  /** The assistant declined a request that has nothing to do with this board or Kanvas Studio. */
  out_of_scope?: boolean;
};

export type AIProvider = "openrouter" | "openai" | "ollama" | "custom";

export type AIProviderInfo = {
  id: AIProvider;
  label: string;
  needs_key: boolean;
  needs_url: boolean;
  default_model: string;
  base_url: string;
};

/** The API key is never part of this: only whether one exists and its last characters. */
export type AISettings = {
  source: "file" | "default" | "none";
  provider: AIProvider;
  model: string;
  can_edit: boolean;
  error: string | null;
  // admins only
  base_url?: string;
  has_key?: boolean;
  key_hint?: string;
  providers?: AIProviderInfo[];
};

export type AISettingsInput = {
  provider: AIProvider;
  model: string;
  base_url?: string;
  /** Omit to keep the saved key; an empty string clears it. */
  api_key?: string;
};

export class ApiError extends Error {
  constructor(
    public status: number,
    message: string,
    public detail: unknown
  ) {
    super(message);
  }
}

export const getToken = () =>
  typeof window === "undefined" ? null : window.localStorage.getItem(TOKEN_KEY);

const setToken = (token: string | null) => {
  if (token) window.localStorage.setItem(TOKEN_KEY, token);
  else window.localStorage.removeItem(TOKEN_KEY);
};

let onUnauthorized = () => {};

/** Called when a signed-in request comes back 401 (expired session, disabled account). */
export const setUnauthorizedHandler = (handler: () => void) => {
  onUnauthorized = handler;
};

const errorMessage = (detail: unknown, fallback: string) => {
  if (typeof detail === "string") return detail;
  if (Array.isArray(detail)) return "입력한 값을 확인해 주세요.";
  if (detail && typeof detail === "object" && "message" in detail) return String(detail.message);
  return fallback;
};

async function request<T>(path: string, method = "GET", body?: unknown): Promise<T> {
  const token = getToken();
  const headers: Record<string, string> = {};
  if (token) headers.Authorization = `Bearer ${token}`;
  if (body !== undefined) headers["Content-Type"] = "application/json";

  const response = await fetch(`${API_BASE_URL}${path}`, {
    method,
    headers,
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  if (response.status === 204) return undefined as T;

  const payload = await response.json().catch(() => ({}));
  if (!response.ok) {
    if (response.status === 401 && token) {
      setToken(null);
      onUnauthorized();
    }
    throw new ApiError(
      response.status,
      errorMessage(payload.detail, `요청에 실패했습니다: ${response.statusText}`),
      payload.detail
    );
  }
  return payload as T;
}

// Auth

const authenticate = async (path: string, body: { username: string; password: string; invite_code?: string }) => {
  const result = await request<{ token: string; user: User }>(path, "POST", body);
  setToken(result.token);
  return result.user;
};

export const login = (username: string, password: string) =>
  authenticate("/api/auth/login", { username, password });

export const register = (username: string, password: string, inviteCode = "") =>
  authenticate("/api/auth/register", { username, password, invite_code: inviteCode });

/** Whether sign-up needs the team's invite code. */
/** Public: whether sign-up needs the invite code, and the server's address on the office network (for phones). */
export const getAuthConfig = () =>
  request<{ invite_required: boolean; public_url: string | null }>("/api/auth/config");

export const logout = async () => {
  try {
    await request<void>("/api/auth/logout", "POST");
  } finally {
    setToken(null);
  }
};

export const getMe = () => request<User>("/api/auth/me");

export const changePassword = (currentPassword: string, newPassword: string) =>
  request<void>("/api/auth/password", "POST", {
    current_password: currentPassword,
    new_password: newPassword,
  });

// Boards

export const listBoards = () => request<BoardSummary[]>("/api/boards");

export const createBoard = (name: string) => request<Board>("/api/boards", "POST", { name });

export const getBoard = (boardId: number) => request<Board>(`/api/boards/${boardId}`);

export const saveBoardData = (boardId: number, data: BoardData, version: number) =>
  request<{ version: number }>(`/api/boards/${boardId}/data`, "PUT", { data, version });

export const renameBoard = (boardId: number, name: string) =>
  request<BoardSummary>(`/api/boards/${boardId}`, "PATCH", { name });

export const deleteBoard = (boardId: number) =>
  request<void>(`/api/boards/${boardId}`, "DELETE");

/** Owner only: replaces every card with the guide cards a new account starts with. */
export const resetBoard = (boardId: number) => request<Board>(`/api/boards/${boardId}/reset`, "POST");

export const listMembers = (boardId: number) =>
  request<Member[]>(`/api/boards/${boardId}/members`);

export const addMember = (boardId: number, username: string) =>
  request<Member[]>(`/api/boards/${boardId}/members`, "POST", { username });

export const removeMember = (boardId: number, userId: number) =>
  request<void>(`/api/boards/${boardId}/members/${userId}`, "DELETE");

export const sendChatMessage = (
  boardId: number,
  message: string,
  conversationHistory: ChatMessage[]
) =>
  request<ChatResponse>(`/api/boards/${boardId}/ai/chat`, "POST", {
    message,
    conversation_history: conversationHistory,
    // The board marks cards overdue by the browser's date; the assistant must use the same day.
    today: todayIso(),
  });

// User management (admin)

export const listUsers = () => request<AdminUser[]>("/api/users");

export const updateUser = (
  userId: number,
  changes: { role?: User["role"]; is_active?: boolean }
) => request<User>(`/api/users/${userId}`, "PATCH", changes);

export const resetUserPassword = (userId: number, newPassword: string) =>
  request<void>(`/api/users/${userId}/password`, "POST", { new_password: newPassword });

export const deleteUser = (userId: number) => request<void>(`/api/users/${userId}`, "DELETE");

// AI settings

export const getAISettings = () => request<AISettings>("/api/ai/settings");

export const saveAISettings = (input: AISettingsInput) =>
  request<AISettings>("/api/ai/settings", "PUT", input);

export const resetAISettings = () => request<void>("/api/ai/settings", "DELETE");

export const testAISettings = () =>
  request<{ ok: boolean; model: string; reply: string }>("/api/ai/settings/test", "POST");
