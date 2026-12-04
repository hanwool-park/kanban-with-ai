import { StrictMode, createRef, useState, type Ref } from "react";
import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { EditorView } from "@codemirror/view";
import { vi } from "vitest";
import { KanbanBoard, boardAnnouncements, type BoardHandle } from "@/components/KanbanBoard";
import { ApiError, getAISettings, getBoard, saveBoardData, sendChatMessage, type Board } from "@/lib/api";
import type { BoardData } from "@/lib/kanban";

vi.mock("@/lib/api", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/api")>()),
  getBoard: vi.fn(),
  saveBoardData: vi.fn(),
  sendChatMessage: vi.fn(),
  getAISettings: vi.fn(),
}));

const columns = (backlog: string[]) => [
  { id: "col-backlog", title: "Backlog", cardIds: backlog },
  { id: "col-discovery", title: "Discovery", cardIds: [] },
  { id: "col-progress", title: "In Progress", cardIds: [] },
  { id: "col-review", title: "Review", cardIds: [] },
  { id: "col-done", title: "Done", cardIds: [] },
];

const boardData: BoardData = {
  columns: columns(["card-1"]),
  cards: { "card-1": { id: "card-1", title: "Test Card", details: "Test details" } },
};

const makeBoard = (data: BoardData, version = 3): Board => ({
  id: 7,
  name: "Roadmap",
  owner: "user",
  is_owner: true,
  updated_at: "",
  version,
  data,
});

const members = [
  { id: 1, username: "user", is_owner: true },
  { id: 2, username: "bob", is_owner: false },
];

const onLost = vi.fn();

/** Holds the open card the way Workspace does; "elsewhere" leaves it the way back and forward do. */
const Harness = ({ chatOpen, boardRef }: { chatOpen: boolean; boardRef?: Ref<BoardHandle> }) => {
  const [openCardId, setOpenCardId] = useState<string | null>(null);
  return (
    <>
      <button type="button" onClick={() => setOpenCardId(null)}>
        elsewhere
      </button>
      <KanbanBoard
        ref={boardRef}
        boardId={7}
        members={members}
        chatOpen={chatOpen}
        onCloseChat={vi.fn()}
        onLost={onLost}
        openCardId={openCardId}
        onOpenCard={setOpenCardId}
      />
    </>
  );
};

const renderBoard = (chatOpen = false, ref?: Ref<BoardHandle>) => render(<Harness chatOpen={chatOpen} boardRef={ref} />);

const loaded = async () => {
  await waitFor(() => expect(screen.getAllByTestId(/^column-/)).toHaveLength(5));
  return screen.getAllByTestId(/^column-/)[0];
};

const lastSaved = () => vi.mocked(saveBoardData).mock.calls.at(-1)!;

const pause = (ms: number) => act(() => new Promise((resolve) => setTimeout(resolve, ms)));

describe("KanbanBoard", () => {
  beforeEach(() => {
    vi.mocked(getBoard).mockReset().mockResolvedValue(makeBoard(boardData));
    vi.mocked(saveBoardData).mockReset().mockResolvedValue({ version: 4 });
    vi.mocked(sendChatMessage).mockReset();
    vi.mocked(getAISettings).mockReset().mockResolvedValue({
      source: "file", provider: "openrouter", model: "m", can_edit: false, error: null,
    });
    onLost.mockReset();
  });

  it("loads the board by id and renders its columns", async () => {
    renderBoard();
    await loaded();
    expect(getBoard).toHaveBeenCalledWith(7);
    expect(screen.getByText("Test Card")).toBeInTheDocument();
  });

  it("shows an error when loading fails", async () => {
    vi.mocked(getBoard).mockRejectedValue(new Error("nope"));
    renderBoard();
    expect(await screen.findByText("오류: nope")).toBeInTheDocument();
  });

  it("does not save a board that was only loaded", async () => {
    renderBoard();
    await loaded();
    await pause(700);
    expect(saveBoardData).not.toHaveBeenCalled();
  });

  it("saves a renamed column against the loaded version", async () => {
    renderBoard();
    const column = await loaded();
    const input = within(column).getByLabelText("컬럼 이름");
    await userEvent.clear(input);
    await userEvent.type(input, "New Name");
    await waitFor(() => expect(saveBoardData).toHaveBeenCalled(), { timeout: 2000 });
    const [boardId, data, version] = lastSaved();
    expect(boardId).toBe(7);
    expect(data.columns[0].title).toBe("New Name");
    expect(version).toBe(3);
  });

  it("uses the version returned by the previous save", async () => {
    renderBoard();
    const column = await loaded();
    const input = within(column).getByLabelText("컬럼 이름");
    await userEvent.type(input, "!");
    await waitFor(() => expect(saveBoardData).toHaveBeenCalledTimes(1), { timeout: 2000 });
    await userEvent.type(input, "?");
    await waitFor(() => expect(saveBoardData).toHaveBeenCalledTimes(2), { timeout: 2000 });
    expect(lastSaved()[2]).toBe(4);
  });

  it("adds and removes a card", async () => {
    renderBoard();
    const column = await loaded();
    await userEvent.click(within(column).getByRole("button", { name: /새 카드 추가/ }));
    await userEvent.type(within(column).getByPlaceholderText(/카드 제목/), "New card");
    const details = EditorView.findFromDOM(within(column).getByRole("textbox", { name: "설명" }))!;
    act(() => details.dispatch({ changes: { from: 0, insert: "Notes" } }));
    await userEvent.click(within(column).getByRole("button", { name: "추가" }));
    expect(within(column).getByText("New card")).toBeInTheDocument();

    await userEvent.click(within(column).getByRole("button", { name: /New card 삭제/ }));
    expect(within(column).queryByText("New card")).not.toBeInTheDocument();
  });

  it("edits card details in the modal and saves them", async () => {
    renderBoard();
    await loaded();
    await userEvent.click(screen.getByTestId("card-card-1"));
    const dialog = screen.getByRole("dialog", { name: "카드 편집" });

    const title = within(dialog).getByLabelText("제목");
    await userEvent.clear(title);
    await userEvent.type(title, "Renamed card");
    await userEvent.selectOptions(within(dialog).getByLabelText("우선순위"), "high");
    await userEvent.selectOptions(within(dialog).getByLabelText("담당자"), "bob");
    fireEvent.change(within(dialog).getByLabelText("마감일"), { target: { value: "2030-01-15" } });
    await userEvent.type(within(dialog).getByLabelText("라벨"), "web, launch, web");
    await userEvent.click(within(dialog).getByRole("button", { name: "저장" }));

    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    const card = screen.getByTestId("card-card-1");
    expect(within(card).getByText("Renamed card")).toBeInTheDocument();
    expect(within(card).getByText("높음")).toBeInTheDocument();
    expect(within(card).getByText("1월 15일")).toBeInTheDocument();
    expect(within(card).getByText("담당자: bob")).toBeInTheDocument();
    expect(within(card).getAllByText(/^(web|launch)$/)).toHaveLength(2);

    await waitFor(() => expect(saveBoardData).toHaveBeenCalled(), { timeout: 2000 });
    expect(lastSaved()[1].cards["card-1"]).toEqual({
      id: "card-1",
      title: "Renamed card",
      details: "Test details",
      dueDate: "2030-01-15",
      priority: "high",
      assignee: "bob",
      labels: ["web", "launch"],
    });
  });

  describe("card details in Obsidian syntax", () => {
    const obsidianBoard: BoardData = {
      columns: columns(["card-1", "card-2"]),
      cards: {
        "card-1": { id: "card-1", title: "Plan", details: "==핵심== 계획\n\n- [ ] 초안\n- [x] 검토\n\n다음: [[Launch]]" },
        "card-2": { id: "card-2", title: "Launch", details: "" },
      },
    };

    beforeEach(() => vi.mocked(getBoard).mockResolvedValue(makeBoard(obsidianBoard)));

    it("shows formatted details on the board card", async () => {
      renderBoard();
      await loaded();
      const card = screen.getByTestId("card-card-1");
      expect(within(card).getByText("핵심").tagName).toBe("MARK");
      expect(within(card).getAllByRole("checkbox").every((box) => (box as HTMLInputElement).disabled)).toBe(true);
    });

    it("shows the details formatted in the one editor, with no preview tab", async () => {
      renderBoard();
      await loaded();
      await userEvent.click(screen.getByTestId("card-card-1"));
      const dialog = screen.getByRole("dialog", { name: "카드 편집" });
      expect(within(dialog).getByRole("textbox", { name: "설명" })).toHaveTextContent("핵심 계획");
      expect(within(dialog).queryByRole("button", { name: "미리보기" })).toBeNull();
    });

    it("ticks a task in the editor and saves the changed text", async () => {
      renderBoard();
      await loaded();
      await userEvent.click(screen.getByTestId("card-card-1"));
      const dialog = screen.getByRole("dialog", { name: "카드 편집" });
      const [first] = within(within(dialog).getByTestId("card-editor")).getAllByRole("checkbox");
      await userEvent.click(first);
      expect(within(dialog).getAllByRole("checkbox")[0]).toBeChecked();
      await userEvent.click(within(dialog).getByRole("button", { name: "저장" }));
      await waitFor(() => expect(saveBoardData).toHaveBeenCalled(), { timeout: 2000 });
      expect(lastSaved()[1].cards["card-1"].details).toBe("==핵심== 계획\n\n- [x] 초안\n- [x] 검토\n\n다음: [[Launch]]");
    });

    it("follows a card link to that card and keeps the edits made here", async () => {
      renderBoard();
      await loaded();
      await userEvent.click(screen.getByTestId("card-card-1"));
      const dialog = screen.getByRole("dialog", { name: "카드 편집" });
      await userEvent.selectOptions(within(dialog).getByLabelText("우선순위"), "high");
      await userEvent.click(within(dialog).getByRole("button", { name: "Launch" }));

      const next = screen.getByRole("dialog", { name: "카드 편집" });
      expect(within(next).getByLabelText("제목")).toHaveValue("Launch");
      expect(within(screen.getByTestId("card-card-1")).getByText("높음")).toBeInTheDocument();
    });
  });

  it("keeps what was typed when the card is left by going back or forward", async () => {
    renderBoard();
    await loaded();
    await userEvent.click(screen.getByTestId("card-card-1"));
    const title = within(screen.getByRole("dialog", { name: "카드 편집" })).getByLabelText("제목");
    await userEvent.clear(title);
    await userEvent.type(title, "Kept");
    await userEvent.click(screen.getByRole("button", { name: "elsewhere" }));
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(within(screen.getByTestId("card-card-1")).getByText("Kept")).toBeInTheDocument();
    await waitFor(() => expect(lastSaved()[1].cards["card-1"].title).toBe("Kept"), { timeout: 2000 });
  });

  it("does not bring back a card another member deleted while it was open", async () => {
    renderBoard();
    await loaded();
    await userEvent.click(screen.getByTestId("card-card-1"));
    await userEvent.type(within(screen.getByRole("dialog", { name: "카드 편집" })).getByLabelText("제목"), "!");
    vi.mocked(getBoard).mockResolvedValue(makeBoard({ columns: columns([]), cards: {} }, 5));
    fireEvent.focus(window); // the board refreshes and the card is gone
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    await pause(700);
    expect(saveBoardData).not.toHaveBeenCalled();
  });

  it("throws the typed text away on cancel", async () => {
    renderBoard();
    await loaded();
    await userEvent.click(screen.getByTestId("card-card-1"));
    const dialog = screen.getByRole("dialog", { name: "카드 편집" });
    await userEvent.type(within(dialog).getByLabelText("제목"), " changed");
    await userEvent.click(within(dialog).getByRole("button", { name: "취소" }));
    expect(within(screen.getByTestId("card-card-1")).getByText("Test Card")).toBeInTheDocument();
    await pause(700);
    expect(saveBoardData).not.toHaveBeenCalled();
  });

  it("Ctrl+S puts the edits on the board and keeps the editor open", async () => {
    renderBoard();
    await loaded();
    await userEvent.click(screen.getByTestId("card-card-1"));
    const dialog = screen.getByRole("dialog", { name: "카드 편집" });
    await userEvent.type(within(dialog).getByLabelText("제목"), "!");
    await userEvent.keyboard("{Control>}s{/Control}");
    expect(screen.getByRole("dialog", { name: "카드 편집" })).toBeInTheDocument();
    expect(within(screen.getByTestId("card-card-1")).getByText("Test Card!")).toBeInTheDocument();
  });

  it("deletes a card from the modal", async () => {
    renderBoard();
    await loaded();
    await userEvent.click(screen.getByTestId("card-card-1"));
    await userEvent.click(screen.getByRole("button", { name: /카드 삭제/ }));
    expect(screen.queryByTestId("card-card-1")).not.toBeInTheDocument();
  });

  it("opens a card with the keyboard", async () => {
    renderBoard();
    await loaded();
    fireEvent.keyDown(screen.getByTestId("card-card-1"), { key: "Enter" });
    expect(screen.getByRole("dialog", { name: "카드 편집" })).toBeInTheDocument();
  });

  it("shows the latest board after a save conflict", async () => {
    const theirs = makeBoard(
      {
        columns: columns(["card-9"]),
        cards: { "card-9": { id: "card-9", title: "Their card", details: "" } },
      },
      9
    );
    vi.mocked(saveBoardData).mockRejectedValueOnce(
      new ApiError(409, "changed", { message: "changed", board: theirs })
    );
    renderBoard();
    const column = await loaded();
    await userEvent.type(within(column).getByLabelText("컬럼 이름"), "!");

    expect(await screen.findByText(/다른 사람이 이 보드를 수정/, {}, { timeout: 2000 })).toBeInTheDocument();
    expect(screen.getByText("Their card")).toBeInTheDocument();

    await userEvent.type(within(screen.getAllByTestId(/^column-/)[0]).getByLabelText("컬럼 이름"), "?");
    await waitFor(() => expect(saveBoardData).toHaveBeenCalledTimes(2), { timeout: 2000 });
    expect(lastSaved()[2]).toBe(9);

    await userEvent.click(screen.getByRole("button", { name: "알림 닫기" }));
    expect(screen.queryByText(/다른 사람이 이 보드를 수정/)).not.toBeInTheDocument();
  });

  it("warns when saving fails and retries on the next edit", async () => {
    vi.mocked(saveBoardData).mockRejectedValueOnce(new ApiError(500, "boom", null));
    renderBoard();
    const column = await loaded();
    const input = within(column).getByLabelText("컬럼 이름");
    await userEvent.type(input, "!");
    expect(await screen.findByText(/저장하지 못했습니다/, {}, { timeout: 2000 })).toBeInTheDocument();

    await userEvent.type(input, "?");
    await waitFor(() => expect(saveBoardData).toHaveBeenCalledTimes(2), { timeout: 2000 });
    await waitFor(() => expect(screen.queryByText(/저장하지 못했습니다/)).not.toBeInTheDocument());
  });

  it("saves pending edits when the board is closed", async () => {
    const { unmount } = renderBoard();
    const column = await loaded();
    await userEvent.type(within(column).getByLabelText("컬럼 이름"), "!");
    unmount();
    await waitFor(() => expect(saveBoardData).toHaveBeenCalledTimes(1));
    expect(lastSaved()[1].columns[0].title).toBe("Backlog!");
  });

  it("applies AI board updates without saving them again", async () => {
    vi.mocked(sendChatMessage).mockResolvedValue({
      response: "Added it.",
      board_update: {
        columns: columns(["card-1", "card-ai"]),
        cards: {
          ...boardData.cards,
          "card-ai": { id: "card-ai", title: "From the AI", details: "" },
        },
      },
      version: 4,
    });
    renderBoard(true);
    await loaded();
    const chat = screen.getByTestId("ai-chat");
    await userEvent.type(within(chat).getByPlaceholderText(/어시스턴트에게 물어보세요/), "add a card");
    await userEvent.click(within(chat).getByRole("button", { name: /보내기/ }));

    expect(await screen.findByText("From the AI")).toBeInTheDocument();
    expect(sendChatMessage).toHaveBeenCalledWith(7, "add a card", []);
    await pause(700);
    expect(saveBoardData).not.toHaveBeenCalled();
  });

  it("makes cards from a [카드] answer sent in the AI chat, without asking the AI", async () => {
    renderBoard(true);
    await loaded();
    const chat = screen.getByTestId("ai-chat");
    fireEvent.change(within(chat).getByPlaceholderText(/어시스턴트에게 물어보세요/), {
      target: { value: "```\n[카드] 회의록 정리\n컬럼: Done\n\n[카드] 자료 공유\n```" },
    });
    await userEvent.click(within(chat).getByRole("button", { name: /보내기/ }));
    expect(await within(chat).findByTestId("ai-notice")).toHaveTextContent("카드 2장을 만들었어요: Backlog 1장, Done 1장.");
    expect(within(screen.getByTestId("column-col-done")).getByText("회의록 정리")).toBeInTheDocument();
    expect(sendChatMessage).not.toHaveBeenCalled();
    await waitFor(() => expect(saveBoardData).toHaveBeenCalled(), { timeout: 2000 });
    expect(Object.values(lastSaved()[1].cards).map((saved) => saved.title)).toEqual(
      expect.arrayContaining(["회의록 정리", "자료 공유"])
    );
  });

  it("makes each pasted card once, even where React runs state updates twice (development)", async () => {
    render(
      <StrictMode>
        <Harness chatOpen />
      </StrictMode>
    );
    await loaded();
    const chat = screen.getByTestId("ai-chat");
    fireEvent.change(within(chat).getByPlaceholderText(/어시스턴트에게 물어보세요/), { target: { value: "[카드] 한 번만\n컬럼: Done" } });
    await userEvent.click(within(chat).getByRole("button", { name: /보내기/ }));
    await within(chat).findByTestId("ai-notice");
    expect(within(screen.getByTestId("column-col-done")).getAllByText("한 번만")).toHaveLength(1);
  });

  it("refreshes when another member changed the board", async () => {
    renderBoard();
    await loaded();
    vi.mocked(getBoard).mockResolvedValue(
      makeBoard(
        { columns: columns(["card-2"]), cards: { "card-2": { id: "card-2", title: "Fresh", details: "" } } },
        5
      )
    );
    fireEvent.focus(window);
    expect(await screen.findByText("Fresh")).toBeInTheDocument();
  });

  it("refreshes when the app comes back on screen, as a home-screen app on a phone does", async () => {
    renderBoard();
    await loaded();
    vi.mocked(getBoard).mockResolvedValue(
      makeBoard(
        { columns: columns(["card-2"]), cards: { "card-2": { id: "card-2", title: "Fresh", details: "" } } },
        5
      )
    );
    fireEvent(document, new Event("visibilitychange")); // iOS sends this, not a window focus, when the app returns
    expect(await screen.findByText("Fresh")).toBeInTheDocument();
  });

  it("ignores a refresh that is not newer", async () => {
    renderBoard();
    await loaded();
    fireEvent.focus(window);
    await waitFor(() => expect(getBoard).toHaveBeenCalledTimes(2));
    expect(screen.getByText("Test Card")).toBeInTheDocument();
  });
  it("flush saves pending edits right away", async () => {
    const ref = createRef<BoardHandle>();
    renderBoard(false, ref);
    const column = await loaded();
    await userEvent.type(within(column).getByLabelText("컬럼 이름"), "!");
    expect(saveBoardData).not.toHaveBeenCalled();
    await act(() => ref.current!.flush());
    expect(saveBoardData).toHaveBeenCalledTimes(1);
    expect(lastSaved()[1].columns[0].title).toBe("Backlog!");
  });

  it("saves pending edits before asking the assistant", async () => {
    vi.mocked(sendChatMessage).mockResolvedValue({ response: "ok", board_update: null, version: 4 });
    renderBoard(true);
    const column = await loaded();
    await userEvent.type(within(column).getByLabelText("컬럼 이름"), "!");
    const chat = screen.getByTestId("ai-chat");
    await userEvent.type(within(chat).getByPlaceholderText(/어시스턴트에게 물어보세요/), "what changed?");
    await userEvent.click(within(chat).getByRole("button", { name: /보내기/ }));
    await waitFor(() => expect(sendChatMessage).toHaveBeenCalled());
    expect(vi.mocked(saveBoardData).mock.invocationCallOrder[0]).toBeLessThan(
      vi.mocked(sendChatMessage).mock.invocationCallOrder[0]
    );
  });

  it("reports a board that no longer exists when loading", async () => {
    vi.mocked(getBoard).mockRejectedValue(new ApiError(404, "Board not found", "Board not found"));
    renderBoard();
    await waitFor(() => expect(onLost).toHaveBeenCalledTimes(1));
    expect(screen.queryByText(/오류/)).not.toBeInTheDocument();
  });

  it("reports a board that no longer exists when saving", async () => {
    vi.mocked(saveBoardData).mockRejectedValue(new ApiError(404, "Board not found", "Board not found"));
    renderBoard();
    const column = await loaded();
    await userEvent.type(within(column).getByLabelText("컬럼 이름"), "!");
    await waitFor(() => expect(onLost).toHaveBeenCalledTimes(1), { timeout: 2000 });
    expect(screen.queryByText(/저장하지 못했습니다/)).not.toBeInTheDocument();
  });

  it("reports a board that disappeared while it was open", async () => {
    renderBoard();
    await loaded();
    vi.mocked(getBoard).mockRejectedValue(new ApiError(404, "Board not found", "Board not found"));
    fireEvent.focus(window);
    await waitFor(() => expect(onLost).toHaveBeenCalledTimes(1));
  });
});

describe("boardAnnouncements", () => {
  const announce = boardAnnouncements({
    columns: [
      { id: "col-a", title: "할 일", cardIds: ["c1", "c2"] },
      { id: "col-b", title: "완료", cardIds: [] },
    ],
    cards: {
      c1: { id: "c1", title: "기획서 작성", details: "" },
      c2: { id: "c2", title: "기획서 검토", details: "" },
    },
  });
  const active = { id: "c1" } as never;

  it("names cards and columns instead of ids", () => {
    expect(announce.onDragStart({ active })).toBe('"기획서 작성" 카드를 집었습니다.');
    expect(announce.onDragOver({ active, over: { id: "col-b" } } as never)).toBe(
      '"기획서 작성" 카드가 "완료" 컬럼 위에 있습니다.'
    );
    expect(announce.onDragOver({ active, over: { id: "c2" } } as never)).toBe(
      '"기획서 작성" 카드가 "할 일" 컬럼의 "기획서 검토" 카드 위에 있습니다.'
    );
    expect(announce.onDragOver({ active, over: { id: "c1" } } as never)).toBe(
      '"기획서 작성" 카드가 "할 일" 컬럼의 원래 위치 위에 있습니다.'
    );
    expect(announce.onDragEnd({ active, over: { id: "col-b" } } as never)).toBe(
      '"기획서 작성" 카드를 "완료" 컬럼에 놓았습니다.'
    );
    expect(announce.onDragCancel({ active, over: null } as never)).toBe(
      '"기획서 작성" 카드 이동을 취소했습니다.'
    );
  });

  it("handles drops outside any column", () => {
    expect(announce.onDragOver({ active, over: null } as never)).toBe('"기획서 작성" 카드가 컬럼 밖에 있습니다.');
    expect(announce.onDragEnd({ active, over: null } as never)).toBe('"기획서 작성" 카드를 놓았습니다.');
    expect(announce.onDragOver({ active, over: { id: "elsewhere" } } as never)).toBe(
      '"기획서 작성" 카드가 보드 위에 있습니다.'
    );
  });
});
