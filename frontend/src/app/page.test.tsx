import { act, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { vi } from "vitest";
import Home from "@/app/page";
import * as api from "@/lib/api";

vi.mock("@/lib/api", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/api")>()),
  getMe: vi.fn(),
  logout: vi.fn(),
  setUnauthorizedHandler: vi.fn(),
}));

vi.mock("@/components/Workspace", () => ({
  Workspace: ({ user, onLogout }: { user: api.User; onLogout: () => void }) => (
    <div>
      <p>Workspace for {user.username}</p>
      <button onClick={onLogout}>Sign out</button>
    </div>
  ),
}));

const user: api.User = { id: 1, username: "user", role: "admin", is_active: true, created_at: "" };

describe("Home", () => {
  beforeEach(() => {
    window.localStorage.clear();
    vi.mocked(api.getMe).mockReset();
    vi.mocked(api.logout).mockReset().mockResolvedValue(undefined);
  });

  it("shows the sign in screen without a stored session", async () => {
    render(<Home />);
    expect(await screen.findByLabelText(/아이디/)).toBeInTheDocument();
    expect(api.getMe).not.toHaveBeenCalled();
  });

  it("restores a stored session", async () => {
    window.localStorage.setItem("kanvas_token", "tok");
    vi.mocked(api.getMe).mockResolvedValue(user);
    render(<Home />);
    expect(await screen.findByText("Workspace for user")).toBeInTheDocument();
  });

  it("falls back to sign in when the stored session is invalid", async () => {
    window.localStorage.setItem("kanvas_token", "stale");
    vi.mocked(api.getMe).mockRejectedValue(new Error("Session expired"));
    render(<Home />);
    expect(await screen.findByLabelText(/아이디/)).toBeInTheDocument();
  });

  it("signs out, even if the server call fails", async () => {
    window.localStorage.setItem("kanvas_token", "tok");
    vi.mocked(api.getMe).mockResolvedValue(user);
    vi.mocked(api.logout).mockRejectedValue(new Error("offline"));
    render(<Home />);
    await userEvent.click(await screen.findByRole("button", { name: "Sign out" }));
    expect(await screen.findByLabelText(/아이디/)).toBeInTheDocument();
  });

  it("returns to sign in when any request reports an expired session", async () => {
    window.localStorage.setItem("kanvas_token", "tok");
    vi.mocked(api.getMe).mockResolvedValue(user);
    render(<Home />);
    await screen.findByText("Workspace for user");
    const handler = vi.mocked(api.setUnauthorizedHandler).mock.calls.at(-1)?.[0];
    act(() => handler?.());
    expect(await screen.findByLabelText(/아이디/)).toBeInTheDocument();
  });
});
