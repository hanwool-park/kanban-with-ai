import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { vi } from "vitest";
import { AdminUsers } from "@/components/AdminUsers";
import { deleteUser, listUsers, resetUserPassword, updateUser, type AdminUser } from "@/lib/api";

vi.mock("@/lib/api", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/api")>()),
  listUsers: vi.fn(),
  updateUser: vi.fn(),
  deleteUser: vi.fn(),
  resetUserPassword: vi.fn(),
}));

const users: AdminUser[] = [
  { id: 1, username: "user", role: "admin", is_active: true, created_at: "2026-11-30 10:00:00", board_count: 2 },
  { id: 2, username: "alice", role: "member", is_active: true, created_at: "2026-12-01 09:30:00", board_count: 1 },
];

const me = users[0];
const row = (username: string) => screen.getByTestId(`user-row-${username}`);

describe("AdminUsers", () => {
  beforeEach(() => {
    vi.mocked(listUsers).mockReset().mockResolvedValue(users);
    vi.mocked(updateUser).mockReset();
    vi.mocked(deleteUser).mockReset();
  });

  it("lists users with their boards and join date", async () => {
    render(<AdminUsers currentUser={me} />);
    expect(await screen.findByText("2개 계정")).toBeInTheDocument();
    expect(within(row("alice")).getByText("1")).toBeInTheDocument();
    expect(within(row("alice")).getByText("2026년 12월 1일")).toBeInTheDocument();
    expect(within(row("user")).getByText("(나)")).toBeInTheDocument();
  });

  it("protects the signed-in admin's own row", async () => {
    render(<AdminUsers currentUser={me} />);
    await screen.findByText("2개 계정");
    expect(within(row("user")).getByLabelText("user의 역할")).toBeDisabled();
    expect(within(row("user")).queryByRole("button")).not.toBeInTheDocument();
  });

  it("changes a user's role", async () => {
    vi.mocked(updateUser).mockResolvedValue({ ...users[1], role: "admin" });
    render(<AdminUsers currentUser={me} />);
    await screen.findByText("2개 계정");
    await userEvent.selectOptions(screen.getByLabelText("alice의 역할"), "admin");
    expect(updateUser).toHaveBeenCalledWith(2, { role: "admin" });
    await waitFor(() => expect(screen.getByLabelText("alice의 역할")).toHaveValue("admin"));
  });

  it("disables and re-enables a user", async () => {
    vi.mocked(updateUser).mockResolvedValueOnce({ ...users[1], is_active: false });
    render(<AdminUsers currentUser={me} />);
    await screen.findByText("2개 계정");
    await userEvent.click(within(row("alice")).getByRole("button", { name: "alice 비활성화" }));
    expect(updateUser).toHaveBeenCalledWith(2, { is_active: false });
    expect(await within(row("alice")).findByText("비활성")).toBeInTheDocument();

    vi.mocked(updateUser).mockResolvedValueOnce({ ...users[1], is_active: true });
    await userEvent.click(within(row("alice")).getByRole("button", { name: "alice 활성화" }));
    expect(await within(row("alice")).findByText("활성")).toBeInTheDocument();
  });

  it("deletes a user after confirmation", async () => {
    vi.mocked(deleteUser).mockResolvedValue(undefined);
    render(<AdminUsers currentUser={me} />);
    await screen.findByText("2개 계정");

    await userEvent.click(screen.getByRole("button", { name: "alice 사용자 삭제" }));
    await userEvent.click(screen.getByRole("button", { name: "취소" }));
    expect(deleteUser).not.toHaveBeenCalled();

    await userEvent.click(screen.getByRole("button", { name: "alice 사용자 삭제" }));
    await userEvent.click(screen.getByRole("button", { name: "네, 사용자 삭제" }));
    expect(deleteUser).toHaveBeenCalledWith(2);
    await waitFor(() => expect(screen.queryByTestId("user-row-alice")).not.toBeInTheDocument());
    expect(screen.getByText("1개 계정")).toBeInTheDocument();
  });

  it("shows errors from failed actions", async () => {
    vi.mocked(updateUser).mockRejectedValue(new Error("자신의 계정은 강등하거나 비활성화할 수 없습니다"));
    vi.mocked(deleteUser).mockRejectedValue(new Error("사용자를 찾을 수 없습니다"));
    render(<AdminUsers currentUser={me} />);
    await screen.findByText("2개 계정");

    await userEvent.click(within(row("alice")).getByRole("button", { name: "alice 비활성화" }));
    expect(await screen.findByRole("alert")).toHaveTextContent(/강등/);
    await userEvent.click(screen.getByRole("button", { name: "alice 사용자 삭제" }));
    await userEvent.click(screen.getByRole("button", { name: "네, 사용자 삭제" }));
    expect(await screen.findByRole("alert")).toHaveTextContent(/찾을 수 없습니다/);
  });

  it("shows an error when users cannot be loaded", async () => {
    vi.mocked(listUsers).mockRejectedValue(new Error("관리자 권한이 필요합니다"));
    render(<AdminUsers currentUser={me} />);
    expect(await screen.findByRole("alert")).toHaveTextContent("관리자 권한이 필요합니다");
    expect(screen.queryByText(/불러오는 중/)).not.toBeInTheDocument();
  });

  it("resets another user's password", async () => {
    vi.mocked(resetUserPassword).mockResolvedValue(undefined);
    render(<AdminUsers currentUser={me} />);
    await screen.findByText("2개 계정");
    await userEvent.click(screen.getByRole("button", { name: "alice 비밀번호 초기화" }));
    const dialog = screen.getByRole("dialog", { name: "alice 비밀번호 초기화" });
    expect(within(dialog).queryByLabelText("현재 비밀번호")).not.toBeInTheDocument();
    expect(within(dialog).getByLabelText("새 비밀번호")).toHaveFocus();

    await userEvent.type(within(dialog).getByLabelText("새 비밀번호"), "temporary1");
    await userEvent.type(within(dialog).getByLabelText("새 비밀번호 확인"), "temporary1");
    await userEvent.click(within(dialog).getByRole("button", { name: "비밀번호 초기화" }));
    expect(resetUserPassword).toHaveBeenCalledWith(2, "temporary1");
    expect(await within(dialog).findByText(/다른 모든 기기에서 로그아웃/)).toBeInTheDocument();
    await userEvent.click(within(dialog).getByRole("button", { name: "확인" }));
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });

  it("shows reset errors in the dialog", async () => {
    vi.mocked(resetUserPassword).mockRejectedValue(new Error("비밀번호는 8자 이상 128자 이하여야 합니다"));
    render(<AdminUsers currentUser={me} />);
    await screen.findByText("2개 계정");
    await userEvent.click(screen.getByRole("button", { name: "alice 비밀번호 초기화" }));
    const dialog = screen.getByRole("dialog", { name: "alice 비밀번호 초기화" });
    await userEvent.type(within(dialog).getByLabelText("새 비밀번호"), "12345678");
    await userEvent.type(within(dialog).getByLabelText("새 비밀번호 확인"), "12345678");
    await userEvent.click(within(dialog).getByRole("button", { name: "비밀번호 초기화" }));
    expect(await within(dialog).findByRole("alert")).toHaveTextContent(/8자 이상/);
  });
});
