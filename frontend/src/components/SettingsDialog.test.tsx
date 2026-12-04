import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { vi } from "vitest";
import { SettingsDialog, SUPPORT_LINK, phoneAddress } from "@/components/SettingsDialog";
import { getAuthConfig, type User } from "@/lib/api";

vi.mock("@/lib/api", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/api")>()),
  getAuthConfig: vi.fn(),
}));

const admin: User = { id: 1, username: "user", role: "admin", is_active: true, created_at: "" };

const renderDialog = (user = admin) => {
  const handlers = { onClose: vi.fn(), onChangePassword: vi.fn(), onManageUsers: vi.fn(), onSignOut: vi.fn() };
  render(<SettingsDialog user={user} {...handlers} />);
  return { dialog: screen.getByRole("dialog", { name: "설정" }), ...handlers };
};

describe("SettingsDialog", () => {
  beforeEach(() => {
    vi.mocked(getAuthConfig).mockResolvedValue({ invite_required: true, public_url: "http://192.168.0.10:8000" });
  });

  it("offers the account actions, user management only to admins", async () => {
    const { dialog, onChangePassword, onManageUsers, onSignOut } = renderDialog();
    expect(dialog).toHaveTextContent("user님으로 로그인했어요 (관리자)");
    await userEvent.click(within(dialog).getByRole("button", { name: "비밀번호 변경" }));
    await userEvent.click(within(dialog).getByRole("button", { name: "사용자 관리" }));
    await userEvent.click(within(dialog).getByRole("button", { name: "로그아웃" }));
    expect([onChangePassword, onManageUsers, onSignOut].every((fn) => fn.mock.calls.length === 1)).toBe(true);
  });

  it("hides user management from members", async () => {
    const { dialog } = renderDialog({ ...admin, role: "member", username: "bob" });
    expect(within(dialog).queryByRole("button", { name: "사용자 관리" })).not.toBeInTheDocument();
    await within(dialog).findByText("http://192.168.0.10:8000");
  });

  it("explains adding the app to a home screen and shows the office-network address as a QR code", async () => {
    const { dialog } = renderDialog();
    expect(dialog).toHaveTextContent("Safari의 공유 버튼 → 홈 화면에 추가");
    expect(dialog).toHaveTextContent("처음 열 때 한 번 더 로그인해요");
    expect(await within(dialog).findByText("http://192.168.0.10:8000")).toBeInTheDocument();
    expect(within(dialog).getByTitle("이 앱 주소 QR 코드")).toBeInTheDocument();
  });

  it("says why there is no QR code when the page was opened as localhost and the server gave no address", async () => {
    vi.mocked(getAuthConfig).mockResolvedValue({ invite_required: true, public_url: null });
    const { dialog } = renderDialog();
    expect(await within(dialog).findByText(/휴대폰에서는 열 수 없어요/)).toBeInTheDocument();
    expect(within(dialog).queryByTitle("이 앱 주소 QR 코드")).not.toBeInTheDocument();
  });

  it("asks for a coffee with a KakaoPay link and its QR code, and names the developer", async () => {
    const { dialog } = renderDialog();
    await within(dialog).findByText("http://192.168.0.10:8000");
    expect(within(dialog).getByText("개발자에게 커피 한 잔")).toBeInTheDocument();
    const link = within(dialog).getByRole("link", { name: "커피 한 잔 보내기" });
    expect(link).toHaveAttribute("href", SUPPORT_LINK);
    expect(link).toHaveAttribute("target", "_blank");
    expect(link).toHaveAttribute("rel", "noopener noreferrer");
    expect(within(dialog).getByTitle("카카오페이 송금 QR 코드")).toBeInTheDocument();
    expect(within(dialog).getByRole("link", { name: "박한울" })).toHaveAttribute("href", "https://github.com/hanwool-park");
  });

  it("uses the page's own address when it was not opened as localhost", () => {
    const location = window.location;
    vi.stubGlobal("location", { ...location, hostname: "192.168.0.7", origin: "http://192.168.0.7:8000" });
    try {
      expect(phoneAddress(null)).toBe("http://192.168.0.7:8000");
    } finally {
      vi.unstubAllGlobals();
    }
    expect(phoneAddress("http://10.0.0.2:8000")).toBe("http://10.0.0.2:8000");
  });
});
