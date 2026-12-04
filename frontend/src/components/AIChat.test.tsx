import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { vi } from "vitest";
import { AIChat } from "@/components/AIChat";
import { getAISettings, saveAISettings, sendChatMessage, type AISettings } from "@/lib/api";
import { buildCardPrompt } from "@/lib/cardImport";
import { todayIso } from "@/lib/kanban";

vi.mock("@/lib/api", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/api")>()),
  sendChatMessage: vi.fn(),
  getAISettings: vi.fn(),
  saveAISettings: vi.fn(),
  resetAISettings: vi.fn(),
  testAISettings: vi.fn(),
}));

const memberView: AISettings = {
  source: "file", provider: "openrouter", model: "openai/gpt-oss-120b", can_edit: false, error: null,
};

const mockOnBoardUpdate = vi.fn();
const mockOnClose = vi.fn();

const boardUpdate = {
  columns: [{ id: "c1", title: "Done", cardIds: ["a1"] }],
  cards: { a1: { id: "a1", title: "AI card", details: "" } },
};

describe("AIChat", () => {
  beforeEach(() => {
    vi.mocked(sendChatMessage).mockReset();
    vi.mocked(getAISettings).mockReset().mockResolvedValue(memberView);
    mockOnBoardUpdate.mockReset();
    mockOnClose.mockReset();
  });

  const renderChat = (open = true) =>
    render(
      <AIChat
        open={open}
        onClose={mockOnClose}
        boardId={7}
        onBoardUpdate={mockOnBoardUpdate}
      />
    );

  const openChat = async () => {
    renderChat();
    await act(async () => {}); // let the settings request that runs on open finish inside act
    return screen.getByTestId("ai-chat");
  };

  it("renders nothing when closed", () => {
    renderChat(false);
    expect(screen.queryByTestId("ai-chat")).not.toBeInTheDocument();
  });

  it("shows the hint when open", async () => {
    const chat = await openChat();
    expect(within(chat).getByText(/카드를 만들고/)).toBeInTheDocument();
  });

  it("sends a message and displays the assistant reply", async () => {
    vi.mocked(sendChatMessage).mockResolvedValue({
      response: "Sure, done.",
      board_update: null,
      version: 1,
    });
    const chat = await openChat();

    await userEvent.type(
      within(chat).getByPlaceholderText(/어시스턴트에게 물어보세요/),
      "hello"
    );
    await userEvent.click(within(chat).getByRole("button", { name: /보내기/ }));

    await waitFor(() => {
      expect(within(chat).getByText("Sure, done.")).toBeInTheDocument();
    });
    expect(within(chat).getByText("hello")).toBeInTheDocument();
    expect(sendChatMessage).toHaveBeenCalledWith(7, "hello", []);
    expect(mockOnBoardUpdate).not.toHaveBeenCalled();
  });

  it("applies board_update via onBoardUpdate", async () => {
    vi.mocked(sendChatMessage).mockResolvedValue({
      response: "Card moved.",
      board_update: boardUpdate,
      version: 2,
    });
    const chat = await openChat();

    await userEvent.type(
      within(chat).getByPlaceholderText(/어시스턴트에게 물어보세요/),
      "move it"
    );
    await userEvent.click(within(chat).getByRole("button", { name: /보내기/ }));

    await waitFor(() => {
      expect(mockOnBoardUpdate).toHaveBeenCalledWith(boardUpdate, 2);
    });
  });

  it("shows an error when the request fails", async () => {
    vi.mocked(sendChatMessage).mockRejectedValue(new Error("AI down"));
    const chat = await openChat();

    await userEvent.type(
      within(chat).getByPlaceholderText(/어시스턴트에게 물어보세요/),
      "hi"
    );
    await userEvent.click(within(chat).getByRole("button", { name: /보내기/ }));

    await waitFor(() => {
      expect(within(chat).getByText("AI down")).toBeInTheDocument();
    });
  });

  it("calls onClose from the close button", async () => {
    const chat = await openChat();
    await userEvent.click(
      within(chat).getByRole("button", { name: /AI 채팅 닫기/ })
    );
    expect(mockOnClose).toHaveBeenCalledTimes(1);
  });

  it("does not send while a Korean syllable is still being composed", async () => {
    vi.mocked(sendChatMessage).mockResolvedValue({ response: "네.", board_update: null, version: 1 });
    const chat = await openChat();
    const input = within(chat).getByPlaceholderText(/어시스턴트에게 물어보세요/);
    await userEvent.type(input, "안녕하세요");

    // The IME fires Enter (isComposing) to commit the last syllable: that must not submit the message.
    fireEvent.keyDown(input, { key: "Enter", isComposing: true });
    expect(sendChatMessage).not.toHaveBeenCalled();
    expect(input).toHaveValue("안녕하세요");

    fireEvent.keyDown(input, { key: "Enter" });
    await waitFor(() => expect(sendChatMessage).toHaveBeenCalledWith(7, "안녕하세요", []));
  });

  it("keeps Shift+Enter for new lines", async () => {
    const chat = await openChat();
    const input = within(chat).getByPlaceholderText(/어시스턴트에게 물어보세요/);
    await userEvent.type(input, "한 줄");
    fireEvent.keyDown(input, { key: "Enter", shiftKey: true });
    expect(sendChatMessage).not.toHaveBeenCalled();
  });

  describe("help and FAQ", () => {
    it("shows quick requests and the list of things the assistant cannot do before any message", async () => {
      const chat = await openChat();
      const help = within(chat).getByTestId("ai-help");
      expect(within(help).getByRole("button", { name: "진행 상황 요약" })).toBeInTheDocument();
      expect(within(help).getByText("카드 삭제·한꺼번에 지우기")).toBeInTheDocument();
      expect(within(help).getByText("보안 정보와 다른 보드")).toBeInTheDocument();
      expect(within(help).getByText("Kanvas Studio와 관계없는 요청")).toBeInTheDocument();
      expect(within(help).getByRole("button", { name: "옵시디언 문법 도움말" })).toBeInTheDocument();
      expect(within(help).getByText(/Done 컬럼으로 옮겨 드려요/)).toBeInTheDocument();
      expect(within(help).getByText(/계정 삭제·비밀번호 변경·사용자 관리/)).toBeInTheDocument();
    });

    it("a read-only quick request is sent right away", async () => {
      vi.mocked(sendChatMessage).mockResolvedValue({ response: "요약입니다.", board_update: null, version: 1, notices: [] });
      const chat = await openChat();
      await userEvent.click(within(chat).getByRole("button", { name: "진행 상황 요약" }));
      await waitFor(() => expect(within(chat).getByText("요약입니다.")).toBeInTheDocument());
      expect(sendChatMessage).toHaveBeenCalledWith(7, "지금 보드의 진행 상황을 요약해 줘", []);
      expect(within(chat).queryByTestId("ai-help")).not.toBeInTheDocument();
    });

    it("a request that changes the board only fills the box so the user can finish it", async () => {
      const chat = await openChat();
      await userEvent.click(within(chat).getByRole("button", { name: "카드 추가" }));
      const input = within(chat).getByPlaceholderText(/어시스턴트에게 물어보세요/);
      expect(input).toHaveValue("Backlog에 카드를 추가해 줘: ");
      expect(input).toHaveFocus();
      expect(sendChatMessage).not.toHaveBeenCalled();
    });

    it("the help button brings the FAQ back during a conversation", async () => {
      vi.mocked(sendChatMessage).mockResolvedValue({ response: "네.", board_update: null, version: 1, notices: [] });
      const chat = await openChat();
      await userEvent.type(within(chat).getByPlaceholderText(/어시스턴트에게 물어보세요/), "안녕");
      await userEvent.click(within(chat).getByRole("button", { name: /보내기/ }));
      await waitFor(() => expect(within(chat).getByText("네.")).toBeInTheDocument());
      expect(within(chat).queryByTestId("ai-help")).not.toBeInTheDocument();

      await userEvent.click(within(chat).getByRole("button", { name: "도움말" }));
      expect(within(chat).getByTestId("ai-help")).toBeInTheDocument();
      await userEvent.click(within(chat).getByRole("button", { name: "도움말" }));
      expect(within(chat).getByText("네.")).toBeInTheDocument();
    });
  });

  describe("requests the assistant cannot do", () => {
    const ask = async (text: string) => {
      const chat = await openChat();
      await userEvent.type(within(chat).getByPlaceholderText(/어시스턴트에게 물어보세요/), text);
      await userEvent.click(within(chat).getByRole("button", { name: /보내기/ }));
      return chat;
    };

    it("explains right away and never calls the AI", async () => {
      const chat = await ask("내 계정 삭제해 줘");
      expect(await within(chat).findByTestId("ai-notice")).toHaveTextContent(/계정 삭제와 사용자 관리는 AI 채팅으로 할 수 없습니다/);
      expect(within(chat).getByText("내 계정 삭제해 줘")).toBeInTheDocument();
      expect(sendChatMessage).not.toHaveBeenCalled();
    });

    it("keeps blocked requests and notices out of the history sent with later questions", async () => {
      vi.mocked(sendChatMessage).mockResolvedValue({ response: "네.", board_update: null, version: 1, notices: [] });
      const chat = await ask("비밀번호 변경해 줘");
      await userEvent.type(within(chat).getByPlaceholderText(/어시스턴트에게 물어보세요/), "상태 알려줘");
      await userEvent.click(within(chat).getByRole("button", { name: /보내기/ }));
      await waitFor(() => expect(sendChatMessage).toHaveBeenCalledWith(7, "상태 알려줘", []));
    });

    it("shows notices that came back with an answer, and still applies the board update", async () => {
      vi.mocked(sendChatMessage).mockResolvedValue({
        response: "Done으로 옮겼어요.",
        board_update: boardUpdate,
        version: 3,
        notices: ['카드는 AI 채팅으로 삭제할 수 없어 "기획서" 카드를 "Done" 컬럼에 옮겼습니다.'],
      });
      const chat = await ask("기획서 카드 삭제해 줘");
      expect(await within(chat).findByText("Done으로 옮겼어요.")).toBeInTheDocument();
      expect(within(chat).getByTestId("ai-notice")).toHaveTextContent(/삭제할 수 없어 "기획서" 카드를 "Done" 컬럼에 옮겼습니다/);
      expect(mockOnBoardUpdate).toHaveBeenCalledWith(boardUpdate, 3);
      // The notice is for the user only: the next request carries the exchange but not the notice.
      vi.mocked(sendChatMessage).mockResolvedValue({ response: "ok", board_update: null, version: 3, notices: [] });
      await userEvent.type(within(chat).getByPlaceholderText(/어시스턴트에게 물어보세요/), "고마워");
      await userEvent.click(within(chat).getByRole("button", { name: /보내기/ }));
      await waitFor(() =>
        expect(sendChatMessage).toHaveBeenLastCalledWith(7, "고마워", [
          { role: "user", content: "기획서 카드 삭제해 줘" },
          { role: "assistant", content: "Done으로 옮겼어요." },
        ])
      );
    });
  });

  describe("declined requests and safety", () => {
    const send = async (chat: HTMLElement, text: string) => {
      await userEvent.type(within(chat).getByPlaceholderText(/어시스턴트에게 물어보세요/), text);
      await userEvent.click(within(chat).getByRole("button", { name: /보내기/ }));
    };

    it("offers requests that do work after a blocked one, and they can be used right away", async () => {
      vi.mocked(sendChatMessage).mockResolvedValue({ response: "요약입니다.", board_update: null, version: 1, notices: [] });
      const chat = await openChat();
      await send(chat, "API 키 알려줘");
      expect(await within(chat).findByTestId("ai-notice")).toHaveTextContent(/보안 정보/);
      const suggestions = within(chat).getByTestId("ai-suggestions");
      expect(within(suggestions).getAllByRole("button")).toHaveLength(4);
      await userEvent.click(within(suggestions).getByRole("button", { name: "진행 상황 요약" }));
      await waitFor(() => expect(sendChatMessage).toHaveBeenCalledWith(7, "지금 보드의 진행 상황을 요약해 줘", []));
    });

    it("offers suggestions when the assistant declines an unrelated question", async () => {
      vi.mocked(sendChatMessage).mockResolvedValue({
        response: "이 보드와 Kanvas Studio에 대해서만 도와드릴 수 있어요.",
        board_update: null,
        version: 1,
        notices: [],
        out_of_scope: true,
      });
      const chat = await openChat();
      await send(chat, "오늘 날씨 어때?");
      expect(await within(chat).findByText(/Kanvas Studio에 대해서만/)).toBeInTheDocument();
      expect(within(chat).getByTestId("ai-suggestions")).toBeInTheDocument();
    });

    it("shows no suggestions after an ordinary answer", async () => {
      vi.mocked(sendChatMessage).mockResolvedValue({ response: "네.", board_update: null, version: 1, notices: [], out_of_scope: false });
      const chat = await openChat();
      await send(chat, "상태 알려줘");
      await within(chat).findByText("네.");
      expect(within(chat).queryByTestId("ai-suggestions")).not.toBeInTheDocument();
    });

    it("renders the assistant's formatting but never as live HTML or clickable links", async () => {
      vi.mocked(sendChatMessage).mockResolvedValue({
        response: "**굵게**와 `==형광펜==` 예시, [링크](https://evil.example) <img src=x onerror=alert(1)>",
        board_update: null,
        version: 1,
        notices: [],
      });
      const chat = await openChat();
      await send(chat, "옵시디언 문법 알려줘");
      const bold = await within(chat).findByText("굵게");
      expect(bold.tagName).toBe("STRONG");
      expect(within(chat).getByText("==형광펜==").tagName).toBe("CODE");
      expect(within(chat).queryByRole("link")).not.toBeInTheDocument();
      expect(chat.querySelector("img")).toBeNull();
      expect(within(chat).getByText(/<img src=x/)).toBeInTheDocument();
    });

    it("sends at most the last 20 messages as history", async () => {
      let turn = 0;
      vi.mocked(sendChatMessage).mockImplementation(async () => ({
        response: `답 ${++turn}`, board_update: null, version: 1, notices: [],
      }));
      const chat = await openChat();
      for (let i = 1; i <= 11; i++) {
        await send(chat, `질문 ${i}`);
        await within(chat).findByText(`답 ${i}`);
      }
      await send(chat, "마지막");
      await waitFor(() => expect(sendChatMessage).toHaveBeenCalledTimes(12));
      const history = vi.mocked(sendChatMessage).mock.calls[11][2];
      expect(history).toHaveLength(20);
      expect(history[0]).toEqual({ role: "user", content: "질문 2" });
      expect(history[19]).toEqual({ role: "assistant", content: "답 11" });
    });

    it("limits the length of a message", async () => {
      const chat = await openChat();
      expect(within(chat).getByPlaceholderText(/어시스턴트에게 물어보세요/)).toHaveAttribute("maxLength", "2000");
    });
  });

  describe("model and settings", () => {
    it("shows which model is answering", async () => {
      const chat = await openChat();
      expect(await within(chat).findByTestId("ai-model")).toHaveTextContent("모델: openai/gpt-oss-120b");
    });

    it("says so when no AI is configured", async () => {
      vi.mocked(getAISettings).mockResolvedValue({ ...memberView, source: "none" });
      const chat = await openChat();
      expect(await within(chat).findByTestId("ai-model")).toHaveTextContent("AI가 설정되지 않았습니다");
    });

    it("shows no model line when the settings cannot be loaded", async () => {
      vi.mocked(getAISettings).mockRejectedValue(new Error("offline"));
      const chat = await openChat();
      await waitFor(() => expect(getAISettings).toHaveBeenCalled());
      expect(within(chat).queryByTestId("ai-model")).not.toBeInTheDocument();
    });

    it("opens the settings dialog from the gear and updates the model line after a change", async () => {
      vi.mocked(getAISettings).mockResolvedValue({
        ...memberView, can_edit: true, base_url: "", has_key: true, key_hint: "…1234",
        providers: [{ id: "openrouter", label: "OpenRouter", needs_key: true, needs_url: false, default_model: "openai/gpt-oss-120b", base_url: "" }],
      });
      vi.mocked(saveAISettings).mockResolvedValue({
        ...memberView, model: "openai/gpt-4o-mini", can_edit: true, base_url: "", has_key: true, key_hint: "…1234",
        providers: [{ id: "openrouter", label: "OpenRouter", needs_key: true, needs_url: false, default_model: "openai/gpt-oss-120b", base_url: "" }],
      });
      const chat = await openChat();
      await userEvent.click(within(chat).getByRole("button", { name: "AI 설정" }));
      const dialog = await screen.findByRole("dialog", { name: "AI 설정" });
      const model = await within(dialog).findByLabelText("모델");
      await userEvent.clear(model);
      await userEvent.type(model, "openai/gpt-4o-mini");
      await userEvent.click(within(dialog).getByRole("button", { name: "저장" }));
      await waitFor(() => expect(within(chat).getByTestId("ai-model")).toHaveTextContent("모델: openai/gpt-4o-mini"));
      await userEvent.click(within(dialog).getByRole("button", { name: "닫기" }));
      expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    });
  });
});

describe("making cards with a free AI", () => {
  const columns = ["Backlog", "To-do", "In progress", "Done"];
  const prompt = () => buildCardPrompt(columns, todayIso());

  beforeEach(() => {
    vi.mocked(getAISettings).mockReset();
  });
  afterEach(() => {
    delete (navigator as { clipboard?: unknown }).clipboard;
    delete (document as { execCommand?: unknown }).execCommand;
  });

  const renderGuide = async (source: AISettings["source"] = "none") => {
    vi.mocked(getAISettings).mockResolvedValue({ ...memberView, source });
    render(<AIChat open onClose={mockOnClose} boardId={7} onBoardUpdate={mockOnBoardUpdate} columnTitles={columns} />);
    await act(async () => {});
    return screen.getByTestId("prompt-cards");
  };
  const copyButton = (guide: HTMLElement) => within(guide).getByRole("button", { name: "프롬프트 복사" });

  it("is open when no AI is set up and holds the prompt for this board", async () => {
    const guide = await renderGuide("none");
    expect(guide).toHaveAttribute("open");
    expect(within(guide).getByText("API 키 없이 무료 AI로 카드 만들기")).toBeInTheDocument();
    expect(within(guide).getByRole("textbox", { name: "무료 AI에 붙여 넣을 프롬프트" })).toHaveValue(prompt());
    expect(guide).toHaveTextContent("회사 기밀과 개인정보는 빼고");
  });

  it("is closed when an AI is set up", async () => {
    expect(await renderGuide("file")).not.toHaveAttribute("open");
  });

  it("copies the prompt", async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, "clipboard", { value: { writeText }, configurable: true });
    const guide = await renderGuide();
    fireEvent.click(copyButton(guide));
    expect(await within(guide).findByText("복사했어요")).toBeInTheDocument();
    expect(writeText).toHaveBeenCalledWith(prompt());
  });

  it("falls back to the older copy command where the clipboard is blocked, as on an http address", async () => {
    const execCommand = vi.fn(() => true);
    Object.defineProperty(document, "execCommand", { value: execCommand, configurable: true });
    const guide = await renderGuide();
    fireEvent.click(copyButton(guide));
    expect(await within(guide).findByText("복사했어요")).toBeInTheDocument();
    expect(execCommand).toHaveBeenCalledWith("copy");
  });

  it("asks to copy by hand when the browser blocks copying", async () => {
    const writeText = vi.fn().mockRejectedValue(new Error("denied"));
    Object.defineProperty(navigator, "clipboard", { value: { writeText }, configurable: true });
    Object.defineProperty(document, "execCommand", { value: vi.fn(() => false), configurable: true });
    const guide = await renderGuide();
    fireEvent.click(copyButton(guide));
    expect(await within(guide).findByText(/직접 복사해 주세요/)).toBeInTheDocument();
  });
});
