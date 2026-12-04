import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { vi } from "vitest";
import { Login } from "@/components/Login";
import { ApiError, getAuthConfig, login, register } from "@/lib/api";

vi.mock("@/lib/api", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/api")>()),
  login: vi.fn(),
  register: vi.fn(),
  getAuthConfig: vi.fn(),
}));

const user = { id: 1, username: "user", role: "admin" as const, is_active: true, created_at: "" };

describe("Login", () => {
  const onAuthenticated = vi.fn();

  beforeEach(() => {
    onAuthenticated.mockReset();
    vi.mocked(login).mockReset();
    vi.mocked(register).mockReset();
    vi.mocked(getAuthConfig).mockReset().mockResolvedValue({ invite_required: false, public_url: null });
  });

  const fill = async (username: string, password: string) => {
    await userEvent.type(screen.getByLabelText(/아이디/), username);
    await userEvent.type(screen.getByLabelText(/비밀번호/), password);
  };

  it("renders the sign in form with demo credentials", async () => {
    render(<Login onAuthenticated={onAuthenticated} />);
    expect(screen.getByLabelText(/아이디/)).toBeInTheDocument();
    expect(screen.getByLabelText(/비밀번호/)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /^로그인$/ })).toBeInTheDocument();
    expect(await screen.findByText(/데모 계정: user \/ password/)).toBeInTheDocument();
  });

  it("shows the brand with Kanvas in the accent color", async () => {
    render(<Login onAuthenticated={onAuthenticated} />);
    expect(screen.getByRole("heading", { name: "Kanvas Studio" })).toBeInTheDocument();
    expect(screen.getByText("Kanvas")).toHaveClass("text-[var(--accent)]");
    await screen.findByText(/데모 계정/); // the sign-up settings have arrived
  });

  it("signs in through the API", async () => {
    vi.mocked(login).mockResolvedValue(user);
    render(<Login onAuthenticated={onAuthenticated} />);
    await fill(" user ", "password");
    await userEvent.click(screen.getByRole("button", { name: /^로그인$/ }));
    expect(login).toHaveBeenCalledWith("user", "password");
    expect(onAuthenticated).toHaveBeenCalledWith(user);
  });

  it("shows the API error and lets the user retry", async () => {
    vi.mocked(login).mockRejectedValue(new ApiError(401, "아이디 또는 비밀번호가 올바르지 않습니다", null));
    render(<Login onAuthenticated={onAuthenticated} />);
    await fill("wrong", "wrong");
    await userEvent.click(screen.getByRole("button", { name: /^로그인$/ }));
    expect(await screen.findByRole("alert")).toHaveTextContent(/올바르지 않습니다/);
    expect(onAuthenticated).not.toHaveBeenCalled();
    expect(screen.getByRole("button", { name: /^로그인$/ })).toBeEnabled();
  });

  it("does not submit empty credentials", async () => {
    render(<Login onAuthenticated={onAuthenticated} />);
    await userEvent.click(screen.getByRole("button", { name: /^로그인$/ }));
    expect(login).not.toHaveBeenCalled();
  });

  it("creates an account in register mode", async () => {
    vi.mocked(register).mockResolvedValue({ ...user, username: "alice", role: "member" });
    render(<Login onAuthenticated={onAuthenticated} />);
    await userEvent.click(screen.getByRole("button", { name: /계정 만들기/ }));
    expect(screen.getByText(/계정을 만들어 시작하세요/)).toBeInTheDocument();
    expect(screen.queryByText(/데모 계정/)).not.toBeInTheDocument();

    await fill("alice", "password123");
    await userEvent.click(screen.getByRole("button", { name: /계정 만들기/ }));
    expect(register).toHaveBeenCalledWith("alice", "password123", "");
    expect(onAuthenticated).toHaveBeenCalledWith(expect.objectContaining({ username: "alice" }));
  });

  it("asks a team install for the invite code and hides the demo account", async () => {
    vi.mocked(getAuthConfig).mockResolvedValue({ invite_required: true, public_url: null });
    vi.mocked(register).mockResolvedValue({ ...user, username: "alice", role: "member" });
    render(<Login onAuthenticated={onAuthenticated} />);
    await userEvent.click(screen.getByRole("button", { name: /계정 만들기/ }));
    await userEvent.type(await screen.findByLabelText("초대 코드"), " abc123 ");
    await fill("alice", "password123");
    await userEvent.click(screen.getByRole("button", { name: /계정 만들기/ }));
    expect(register).toHaveBeenCalledWith("alice", "password123", "abc123");

    await userEvent.click(screen.getByRole("button", { name: /^로그인$/ }));
    expect(screen.queryByLabelText("초대 코드")).not.toBeInTheDocument();
    expect(screen.queryByText(/데모 계정/)).not.toBeInTheDocument();
  });

  it("switches back to sign in and clears errors", async () => {
    vi.mocked(register).mockRejectedValue(new Error("이미 사용 중인 아이디입니다"));
    render(<Login onAuthenticated={onAuthenticated} />);
    await userEvent.click(screen.getByRole("button", { name: /계정 만들기/ }));
    await fill("alice", "password123");
    await userEvent.click(screen.getByRole("button", { name: /계정 만들기/ }));
    expect(await screen.findByRole("alert")).toHaveTextContent(/이미 사용 중/);

    await userEvent.click(screen.getByRole("button", { name: /^로그인$/ }));
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
    expect(screen.getByText(/로그인하고 시작하세요/)).toBeInTheDocument();
  });
});
