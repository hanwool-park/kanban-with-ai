import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { vi } from "vitest";
import { Workspace } from "@/components/Workspace";
import * as api from "@/lib/api";

vi.mock("@/lib/api", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/api")>();
  const mocked = Object.fromEntries(
    Object.entries(actual).map(([key, value]) =>
      typeof value === "function" && key !== "ApiError" ? [key, vi.fn()] : [key, value]
    )
  );
  return mocked;
});

const admin: api.User = { id: 1, username: "user", role: "admin", is_active: true, created_at: "" };
const member: api.User = { ...admin, id: 2, username: "bob", role: "member" };

const summary = (id: number, name: string, isOwner = true): api.BoardSummary => ({
  id,
  name,
  owner: isOwner ? "user" : "carol",
  is_owner: isOwner,
  updated_at: "",
});

const board = (id: number, name: string): api.Board => ({
  ...summary(id, name),
  version: 1,
  data: {
    columns: [{ id: "c1", title: `${name} column`, cardIds: [] }],
    cards: {},
  },
});

const renderWorkspace = (user = admin) => {
  const onLogout = vi.fn();
  render(<Workspace user={user} onLogout={onLogout} />);
  return onLogout;
};

/** The account and app settings, behind the avatar button. */
const openAppSettings = async () => {
  await userEvent.click(screen.getByRole("button", { name: "설정" }));
  return screen.getByRole("dialog", { name: "설정" });
};

const openSettings = async () => {
  await userEvent.click(await screen.findByRole("button", { name: "보드 설정" }));
  return screen.getByRole("dialog", { name: "보드 설정" });
};

describe("Workspace", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.restoreAllMocks();
    window.localStorage.clear();
    window.sessionStorage.clear();
    window.history.replaceState(null, "", "/");
    vi.mocked(api.getAuthConfig).mockResolvedValue({ invite_required: false, public_url: null });
    vi.mocked(api.listBoards).mockResolvedValue([summary(1, "Alpha"), summary(2, "Beta"), summary(3, "Shared", false)]);
    vi.mocked(api.listMembers).mockResolvedValue([
      { id: 1, username: "user", is_owner: true },
      { id: 2, username: "bob", is_owner: false },
    ]);
    vi.mocked(api.getBoard).mockImplementation(async (id) =>
      board(id, ({ 1: "Alpha", 2: "Beta", 3: "Shared", 4: "Launch" } as Record<number, string>)[id])
    );
    vi.mocked(api.saveBoardData).mockResolvedValue({ version: 2 });
    vi.mocked(api.getAISettings).mockResolvedValue({
      source: "file", provider: "openrouter", model: "m", can_edit: false, error: null,
    });
  });

  it("opens the first board and groups boards in the switcher", async () => {
    renderWorkspace();
    expect(await screen.findByDisplayValue("Alpha column")).toBeInTheDocument();
    expect(screen.getByTestId("board-switcher")).toHaveTextContent("Alpha");

    await userEvent.click(screen.getByTestId("board-switcher"));
    const menu = screen.getByTestId("board-menu");
    expect(within(menu).getByText("내 보드")).toBeInTheDocument();
    expect(within(menu).getByText("공유받은 보드")).toBeInTheDocument();
    expect(within(menu).getByText("carol")).toBeInTheDocument();
  });

  it("reopens the last used board", async () => {
    window.localStorage.setItem("kanvas_last_board", "2");
    renderWorkspace();
    expect(await screen.findByDisplayValue("Beta column")).toBeInTheDocument();
  });

  it("switches boards from the menu and remembers the choice", async () => {
    renderWorkspace();
    await screen.findByDisplayValue("Alpha column");
    await userEvent.click(screen.getByTestId("board-switcher"));
    await userEvent.click(within(screen.getByTestId("board-menu")).getByRole("button", { name: /beta/i }));
    expect(await screen.findByDisplayValue("Beta column")).toBeInTheDocument();
    expect(screen.queryByTestId("board-menu")).not.toBeInTheDocument();
    expect(window.localStorage.getItem("kanvas_last_board")).toBe("2");
  });

  it("closes the board menu on Escape", async () => {
    renderWorkspace();
    await screen.findByDisplayValue("Alpha column");
    await userEvent.click(screen.getByTestId("board-switcher"));
    await userEvent.keyboard("{Escape}");
    expect(screen.queryByTestId("board-menu")).not.toBeInTheDocument();
  });

  it("creates a board and opens it", async () => {
    vi.mocked(api.createBoard).mockResolvedValue(board(4, "Launch"));
    renderWorkspace();
    await screen.findByDisplayValue("Alpha column");
    await userEvent.click(screen.getByTestId("board-switcher"));
    await userEvent.type(screen.getByLabelText("새 보드 이름"), "  Launch ");
    await userEvent.click(screen.getByRole("button", { name: "보드 만들기" }));
    expect(api.createBoard).toHaveBeenCalledWith("Launch");
    expect(await screen.findByDisplayValue("Launch column")).toBeInTheDocument();
  });

  it("shows create errors inside the menu", async () => {
    vi.mocked(api.createBoard).mockRejectedValue(new Error("입력한 값을 확인해 주세요."));
    renderWorkspace();
    await screen.findByDisplayValue("Alpha column");
    await userEvent.click(screen.getByTestId("board-switcher"));
    await userEvent.type(screen.getByLabelText("새 보드 이름"), "x");
    await userEvent.click(screen.getByRole("button", { name: "보드 만들기" }));
    expect(await screen.findByText(/입력한 값을 확인/)).toBeInTheDocument();
  });

  it("shows an empty state when there are no boards", async () => {
    vi.mocked(api.listBoards).mockResolvedValue([]);
    renderWorkspace();
    expect(await screen.findByText("보드가 없습니다")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "보드 설정" })).not.toBeInTheDocument();
  });

  it("shows an error when boards fail to load", async () => {
    vi.mocked(api.listBoards).mockRejectedValue(new Error("offline"));
    renderWorkspace();
    expect(await screen.findByText("오류: offline")).toBeInTheDocument();
  });

  it("toggles the docked AI chat", async () => {
    renderWorkspace();
    await screen.findByDisplayValue("Alpha column");
    await userEvent.click(screen.getByRole("button", { name: /AI 채팅 열기/ }));
    const chat = screen.getByTestId("ai-chat");
    await userEvent.click(within(chat).getByRole("button", { name: /AI 채팅 닫기/ }));
    expect(screen.queryByTestId("ai-chat")).not.toBeInTheDocument();
  });

  it("lets admins open user management", async () => {
    vi.mocked(api.listUsers).mockResolvedValue([{ ...admin, board_count: 2 }]);
    renderWorkspace();
    await screen.findByDisplayValue("Alpha column");
    await userEvent.click(screen.getByRole("button", { name: /사용자 관리/ }));
    expect(await screen.findByTestId("admin-users")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /AI 채팅 열기/ })).not.toBeInTheDocument();

    await userEvent.click(screen.getByRole("button", { name: /사용자 관리/ }));
    expect(await screen.findByDisplayValue("Alpha column")).toBeInTheDocument();
  });

  it("hides user management from members", async () => {
    renderWorkspace(member);
    await screen.findByDisplayValue("Alpha column");
    expect(screen.queryByRole("button", { name: /사용자 관리/ })).not.toBeInTheDocument();
    expect(within(await openAppSettings()).queryByRole("button", { name: "사용자 관리" })).not.toBeInTheDocument();
  });

  it("opens user management from settings too, for phones where the header has no room for it", async () => {
    vi.mocked(api.listUsers).mockResolvedValue([{ ...admin, board_count: 2 }]);
    renderWorkspace();
    await screen.findByDisplayValue("Alpha column");
    await userEvent.click(within(await openAppSettings()).getByRole("button", { name: "사용자 관리" }));
    expect(await screen.findByTestId("admin-users")).toBeInTheDocument();
    expect(window.location.hash).toBe("#users&board=1");
  });

  it("goes back and forward between the places visited", async () => {
    vi.mocked(api.listUsers).mockResolvedValue([{ ...admin, board_count: 2 }]);
    renderWorkspace();
    await screen.findByDisplayValue("Alpha column");
    expect(screen.getByRole("button", { name: "뒤로" })).toBeDisabled();
    await userEvent.click(screen.getByTestId("board-switcher"));
    await userEvent.click(within(screen.getByTestId("board-menu")).getByRole("button", { name: /beta/i }));
    await screen.findByDisplayValue("Beta column");
    await userEvent.click(screen.getByRole("button", { name: /사용자 관리/ }));
    await screen.findByTestId("admin-users");

    await userEvent.click(screen.getByRole("button", { name: "뒤로" }));
    expect(await screen.findByDisplayValue("Beta column")).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "뒤로" }));
    expect(await screen.findByDisplayValue("Alpha column")).toBeInTheDocument();
    await waitFor(() => expect(screen.getByRole("button", { name: "뒤로" })).toBeDisabled());

    await userEvent.click(screen.getByRole("button", { name: "앞으로" }));
    expect(await screen.findByDisplayValue("Beta column")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "앞으로" })).toBeEnabled();
  });

  it("opens the board and the card named in the address, and goes back from a linked card", async () => {
    vi.mocked(api.getBoard).mockImplementation(async (id) => ({
      ...board(id, "Beta"),
      data: {
        columns: [{ id: "c1", title: "Beta column", cardIds: ["k1", "k2"] }],
        cards: {
          k1: { id: "k1", title: "Plan", details: "다음: [[Launch]]" },
          k2: { id: "k2", title: "Launch", details: "" },
        },
      },
    }));
    window.history.replaceState(null, "", "#board=2&card=k1");
    renderWorkspace();
    let dialog = await screen.findByRole("dialog", { name: "카드 편집" });
    expect(within(dialog).getByLabelText("제목")).toHaveValue("Plan");
    expect(screen.getByTestId("board-switcher")).toHaveTextContent("Beta");

    await userEvent.click(await within(dialog).findByRole("button", { name: "Launch" }));
    dialog = screen.getByRole("dialog", { name: "카드 편집" });
    expect(within(dialog).getByLabelText("제목")).toHaveValue("Launch");
    expect(window.location.hash).toBe("#board=2&card=k2");

    await userEvent.click(within(dialog).getByRole("button", { name: "뒤로" }));
    await waitFor(() =>
      expect(within(screen.getByRole("dialog", { name: "카드 편집" })).getByLabelText("제목")).toHaveValue("Plan")
    );
  });

  it("falls back to a board you can open when the address names another one", async () => {
    window.history.replaceState(null, "", "#board=99");
    renderWorkspace();
    expect(await screen.findByDisplayValue("Alpha column")).toBeInTheDocument();
    expect(window.location.hash).toBe("#board=1");
  });

  it("saves the board at once with the save button and with Ctrl+S", async () => {
    renderWorkspace();
    const title = await screen.findByDisplayValue("Alpha column");
    await userEvent.type(title, "!");
    await userEvent.click(screen.getByRole("button", { name: "저장" }));
    // Sooner than the automatic save, which waits half a second after the last edit.
    await waitFor(() => expect(api.saveBoardData).toHaveBeenCalledTimes(1), { timeout: 300 });
    expect(await screen.findByText("저장했습니다")).toBeInTheDocument();

    await userEvent.type(title, "?");
    expect(fireEvent.keyDown(window, { key: "s", ctrlKey: true })).toBe(false); // the browser's "Save page" is stopped
    await waitFor(() => expect(api.saveBoardData).toHaveBeenCalledTimes(2), { timeout: 300 });
  });

  it("says when saving failed", async () => {
    vi.mocked(api.saveBoardData).mockRejectedValue(new api.ApiError(500, "boom", "boom"));
    renderWorkspace();
    const title = await screen.findByDisplayValue("Alpha column");
    await userEvent.type(title, "!");
    await userEvent.click(screen.getByRole("button", { name: "저장" }));
    expect(await screen.findByText("저장하지 못했습니다")).toBeInTheDocument();
  });

  it("signs out from settings", async () => {
    const onLogout = renderWorkspace();
    await screen.findByDisplayValue("Alpha column");
    expect(screen.queryByRole("button", { name: /로그아웃/ })).not.toBeInTheDocument();
    await userEvent.click(within(await openAppSettings()).getByRole("button", { name: "로그아웃" }));
    expect(onLogout).toHaveBeenCalledTimes(1);
  });

  it("renames a board from settings", async () => {
    vi.mocked(api.renameBoard).mockResolvedValue(summary(1, "Alpha 2"));
    renderWorkspace();
    await screen.findByDisplayValue("Alpha column");
    const dialog = await openSettings();
    const input = within(dialog).getByLabelText("보드 이름");
    await userEvent.clear(input);
    await userEvent.type(input, "Alpha 2");
    await userEvent.click(within(dialog).getByRole("button", { name: "이름 변경" }));
    expect(api.renameBoard).toHaveBeenCalledWith(1, "Alpha 2");
    await waitFor(() => expect(screen.getByTestId("board-switcher")).toHaveTextContent("Alpha 2"));
  });

  it("adds and removes members from settings", async () => {
    vi.mocked(api.addMember).mockResolvedValue([
      { id: 1, username: "user", is_owner: true },
      { id: 2, username: "bob", is_owner: false },
      { id: 5, username: "dana", is_owner: false },
    ]);
    vi.mocked(api.removeMember).mockResolvedValue(undefined);
    renderWorkspace();
    await screen.findByDisplayValue("Alpha column");
    const dialog = await openSettings();
    expect(await within(dialog).findByText("bob")).toBeInTheDocument();

    await userEvent.type(within(dialog).getByLabelText("추가할 아이디"), "dana");
    await userEvent.click(within(dialog).getByRole("button", { name: "추가" }));
    expect(api.addMember).toHaveBeenCalledWith(1, "dana");
    expect(await within(dialog).findByText("dana")).toBeInTheDocument();

    await userEvent.click(within(dialog).getByRole("button", { name: "bob 제거" }));
    expect(api.removeMember).toHaveBeenCalledWith(1, 2);
    await waitFor(() => expect(within(dialog).queryByText("bob")).not.toBeInTheDocument());
  });

  it("shows API errors inside the settings dialog", async () => {
    vi.mocked(api.addMember).mockRejectedValue(new Error("해당 아이디의 활성 사용자가 없습니다"));
    renderWorkspace();
    await screen.findByDisplayValue("Alpha column");
    const dialog = await openSettings();
    await userEvent.type(within(dialog).getByLabelText("추가할 아이디"), "ghost");
    await userEvent.click(within(dialog).getByRole("button", { name: "추가" }));
    expect(await within(dialog).findByRole("alert")).toHaveTextContent(/활성 사용자가 없습니다/);
  });

  it("deletes a board after confirmation and opens the next one", async () => {
    vi.mocked(api.deleteBoard).mockResolvedValue(undefined);
    renderWorkspace();
    await screen.findByDisplayValue("Alpha column");
    const dialog = await openSettings();
    await userEvent.click(within(dialog).getByRole("button", { name: "보드 삭제" }));
    expect(api.deleteBoard).not.toHaveBeenCalled();
    await userEvent.click(within(dialog).getByRole("button", { name: "네, 보드 삭제" }));
    expect(api.deleteBoard).toHaveBeenCalledWith(1);
    expect(await screen.findByDisplayValue("Beta column")).toBeInTheDocument();
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });

  it("does nothing when deletion is cancelled", async () => {
    renderWorkspace();
    await screen.findByDisplayValue("Alpha column");
    const dialog = await openSettings();
    await userEvent.click(within(dialog).getByRole("button", { name: "보드 삭제" }));
    await userEvent.click(within(dialog).getByRole("button", { name: "취소" }));
    expect(api.deleteBoard).not.toHaveBeenCalled();
    expect(within(dialog).getByRole("button", { name: "보드 삭제" })).toBeInTheDocument();
  });

  it("resets a board to sample data and reloads it", async () => {
    renderWorkspace();
    await screen.findByDisplayValue("Alpha column");
    const dialog = await openSettings();
    const guide = {
      columns: [{ id: "col-backlog", title: "Backlog", cardIds: ["card-guide-start"] }],
      cards: { "card-guide-start": { id: "card-guide-start", title: "Kanvas Studio 시작하기", details: "" } },
    };
    vi.mocked(api.resetBoard).mockResolvedValue({ ...board(1, "Alpha"), data: guide, version: 2 });
    vi.mocked(api.getBoard).mockResolvedValue({ ...board(1, "Alpha"), data: guide, version: 2 });
    await userEvent.click(within(dialog).getByRole("button", { name: "샘플 데이터로 초기화" }));
    await userEvent.click(within(dialog).getByRole("button", { name: "네, 보드 초기화" }));
    expect(api.resetBoard).toHaveBeenCalledWith(1);
    expect(api.saveBoardData).not.toHaveBeenCalled();
    expect(await screen.findByText("Kanvas Studio 시작하기")).toBeInTheDocument();
  });

  it("lets a member leave a shared board", async () => {
    vi.mocked(api.removeMember).mockResolvedValue(undefined);
    window.localStorage.setItem("kanvas_last_board", "3");
    renderWorkspace(member);
    await screen.findByDisplayValue("Shared column");
    const dialog = await openSettings();
    expect(within(dialog).getByText(/소유자: carol/)).toBeInTheDocument();
    expect(within(dialog).queryByRole("button", { name: "보드 삭제" })).not.toBeInTheDocument();
    await userEvent.click(within(dialog).getByRole("button", { name: "보드 나가기" }));
    await userEvent.click(within(dialog).getByRole("button", { name: "네, 보드 나가기" }));
    expect(api.removeMember).toHaveBeenCalledWith(3, member.id);
    expect(await screen.findByDisplayValue("Alpha column")).toBeInTheDocument();
  });

  it("changes the password from settings", async () => {
    vi.mocked(api.changePassword).mockResolvedValue(undefined);
    renderWorkspace();
    await screen.findByDisplayValue("Alpha column");
    expect(screen.getByRole("button", { name: "설정" })).toHaveAttribute("title", "user님으로 로그인됨 - 설정");
    await userEvent.click(within(await openAppSettings()).getByRole("button", { name: "비밀번호 변경" }));
    expect(screen.queryByRole("dialog", { name: "설정" })).not.toBeInTheDocument();
    const dialog = screen.getByRole("dialog", { name: "비밀번호 변경" });

    await userEvent.type(within(dialog).getByLabelText("현재 비밀번호"), "password");
    await userEvent.type(within(dialog).getByLabelText("새 비밀번호"), "newpassword1");
    await userEvent.type(within(dialog).getByLabelText("새 비밀번호 확인"), "different1");
    await userEvent.click(within(dialog).getByRole("button", { name: "비밀번호 변경" }));
    expect(within(dialog).getByRole("alert")).toHaveTextContent(/일치하지 않습니다/);
    expect(api.changePassword).not.toHaveBeenCalled();

    await userEvent.clear(within(dialog).getByLabelText("새 비밀번호 확인"));
    await userEvent.type(within(dialog).getByLabelText("새 비밀번호 확인"), "newpassword1");
    await userEvent.click(within(dialog).getByRole("button", { name: "비밀번호 변경" }));
    expect(api.changePassword).toHaveBeenCalledWith("password", "newpassword1");
    expect(await within(dialog).findByRole("status")).toHaveTextContent(/변경되었습니다/);
    await userEvent.click(within(dialog).getByRole("button", { name: "확인" }));
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });
  it("saves pending board edits before signing out", async () => {
    const onLogout = renderWorkspace();
    const title = await screen.findByDisplayValue("Alpha column");
    await userEvent.type(title, "!");
    await userEvent.click(within(await openAppSettings()).getByRole("button", { name: "로그아웃" }));
    await waitFor(() => expect(onLogout).toHaveBeenCalledTimes(1));
    expect(api.saveBoardData).toHaveBeenCalledTimes(1);
    expect(vi.mocked(api.saveBoardData).mock.invocationCallOrder[0]).toBeLessThan(
      onLogout.mock.invocationCallOrder[0]
    );
  });

  it("moves on with a notice when the open board is gone", async () => {
    vi.mocked(api.getBoard).mockImplementation(async (id) => {
      if (id === 1) throw new api.ApiError(404, "Board not found", "Board not found");
      return board(id, "Beta");
    });
    renderWorkspace();
    expect(await screen.findByDisplayValue("Beta column")).toBeInTheDocument();
    expect(screen.getByText(/삭제되었거나 더 이상 접근할 수 없습니다/)).toBeInTheDocument();

    await userEvent.click(screen.getByTestId("board-switcher"));
    expect(within(screen.getByTestId("board-menu")).queryByRole("button", { name: /alpha/i })).not.toBeInTheDocument();
    await userEvent.keyboard("{Escape}");
    await userEvent.click(screen.getByRole("button", { name: "알림 닫기" }));
    expect(screen.queryByText(/더 이상 접근할 수 없습니다/)).not.toBeInTheDocument();
  });

  it("refreshes the board list when the window regains focus", async () => {
    renderWorkspace();
    await screen.findByDisplayValue("Alpha column");
    vi.mocked(api.listBoards).mockResolvedValue([summary(1, "Alpha"), summary(9, "Fresh share", false)]);
    fireEvent.focus(window);
    await waitFor(() => expect(api.listBoards).toHaveBeenCalledTimes(2));
    await userEvent.click(screen.getByTestId("board-switcher"));
    expect(await within(screen.getByTestId("board-menu")).findByText("Fresh share")).toBeInTheDocument();
  });

  it("refreshes the board list when the app comes back on screen", async () => {
    renderWorkspace();
    await screen.findByDisplayValue("Alpha column");
    vi.mocked(api.listBoards).mockResolvedValue([summary(1, "Alpha"), summary(9, "Fresh share", false)]);
    fireEvent(document, new Event("visibilitychange"));
    await userEvent.click(screen.getByTestId("board-switcher"));
    expect(await within(screen.getByTestId("board-menu")).findByText("Fresh share")).toBeInTheDocument();
  });

  it("leaves a board that disappeared from the refreshed list", async () => {
    renderWorkspace();
    await screen.findByDisplayValue("Alpha column");
    vi.mocked(api.listBoards).mockResolvedValue([summary(2, "Beta")]);
    fireEvent.focus(window);
    expect(await screen.findByDisplayValue("Beta column")).toBeInTheDocument();
    expect(screen.getByText(/더 이상 접근할 수 없습니다/)).toBeInTheDocument();
  });

  it("shows only the selected board's members", async () => {
    vi.mocked(api.listMembers).mockImplementation(async (id) =>
      id === 2
        ? [{ id: 7, username: "dana", is_owner: true }]
        : [{ id: 1, username: "user", is_owner: true }, { id: 2, username: "bob", is_owner: false }]
    );
    window.localStorage.setItem("kanvas_last_board", "2");
    renderWorkspace();
    await screen.findByDisplayValue("Beta column");
    const dialog = await openSettings();
    expect(await within(dialog).findByText("dana")).toBeInTheDocument();
    expect(within(dialog).queryByText("bob")).not.toBeInTheDocument();
  });

  it("ignores a slow member list for a board that is no longer open", async () => {
    let releaseAlpha: (members: api.Member[]) => void = () => {};
    vi.mocked(api.listMembers).mockImplementation((id) =>
      id === 1
        ? new Promise((resolve) => (releaseAlpha = resolve))
        : Promise.resolve([{ id: 7, username: "dana", is_owner: true }])
    );
    renderWorkspace();
    await screen.findByDisplayValue("Alpha column");
    await userEvent.click(screen.getByTestId("board-switcher"));
    await userEvent.click(within(screen.getByTestId("board-menu")).getByRole("button", { name: /beta/i }));
    await screen.findByDisplayValue("Beta column");

    releaseAlpha([{ id: 2, username: "bob", is_owner: false }]);
    const dialog = await openSettings();
    expect(await within(dialog).findByText("dana")).toBeInTheDocument();
    expect(within(dialog).queryByText("bob")).not.toBeInTheDocument();
  });

  it("shows Kanvas in the accent color in the header", async () => {
    renderWorkspace();
    await screen.findByDisplayValue("Alpha column");
    const home = screen.getByTestId("home-link");
    expect(within(home).getByText("Kanvas")).toHaveClass("text-[var(--accent)]");
    expect(home).toHaveTextContent("Kanvas Studio");
  });

  it("the logo returns from the Users screen to the board", async () => {
    vi.mocked(api.listUsers).mockResolvedValue([{ ...admin, board_count: 2 }]);
    renderWorkspace();
    await screen.findByDisplayValue("Alpha column");
    await userEvent.click(screen.getByRole("button", { name: /사용자 관리/ }));
    expect(await screen.findByTestId("admin-users")).toBeInTheDocument();

    await userEvent.click(screen.getByRole("button", { name: /메인 화면으로/ }));
    expect(await screen.findByDisplayValue("Alpha column")).toBeInTheDocument();
    expect(screen.queryByTestId("admin-users")).not.toBeInTheDocument();
  });

  it("the logo keeps the open board and dismisses the notice", async () => {
    window.localStorage.setItem("kanvas_last_board", "2");
    vi.mocked(api.getBoard).mockImplementation(async (id) => {
      if (id === 2) throw new api.ApiError(404, "Board not found", "Board not found");
      return board(id, "Alpha");
    });
    renderWorkspace();
    expect(await screen.findByText(/더 이상 접근할 수 없습니다/)).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: /메인 화면으로/ }));
    expect(screen.queryByText(/더 이상 접근할 수 없습니다/)).not.toBeInTheDocument();
    expect(await screen.findByDisplayValue("Alpha column")).toBeInTheDocument();
  });
});
