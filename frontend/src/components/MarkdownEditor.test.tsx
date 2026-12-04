import { render, screen, waitFor, act } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { EditorView } from "@codemirror/view";
import { MarkdownEditor } from "@/components/MarkdownEditor";

// CodeMirror draws callout and table boxes in React roots of their own, outside any act(). The tests wait for what
// those boxes show with waitFor, so React is told not to expect act() in this file (Testing Library still sets it
// for its own calls).
const actEnvironment = globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean };
beforeAll(() => {
  actEnvironment.IS_REACT_ACT_ENVIRONMENT = false;
});
afterAll(() => {
  actEnvironment.IS_REACT_ACT_ENVIRONMENT = true;
});

const setup = (value: string, props: Partial<Parameters<typeof MarkdownEditor>[0]> = {}) => {
  const onChange = vi.fn();
  const view = render(<MarkdownEditor value={value} onChange={onChange} labelledBy="label" maxLength={5000} {...props} />);
  const root = screen.getByTestId("card-editor");
  const editor = EditorView.findFromDOM(root.querySelector(".cm-editor") as HTMLElement)!;
  const text = () => root.querySelector(".cm-content")!.textContent;
  /** Focus the editor and put the cursor at `anchor`, as a click there would. */
  const cursor = async (anchor: number) => {
    act(() => {
      editor.focus();
      editor.dispatch({ selection: { anchor } });
    });
    await waitFor(() => expect(root.querySelector(".cm-editor")).toHaveClass("cm-focused"));
    await act(() => new Promise((resolve) => setTimeout(resolve, 30)));
  };
  /** Type at the cursor. */
  const type = (insert: string) =>
    act(() => {
      editor.dispatch(editor.state.replaceSelection(insert));
    });
  return { ...view, root, editor, onChange, text, cursor, type };
};

describe("MarkdownEditor", () => {
  it("shows formatting without its symbols while the editor is not being edited", () => {
    const { root, text } = setup("## 제목\n**굵게** *기울임* ~~취소~~ ==형광== `코드` #태그");
    expect(root.querySelector("strong")).toHaveTextContent("굵게");
    expect(root.querySelector("em")).toHaveTextContent("기울임");
    expect(root.querySelector("del")).toHaveTextContent("취소");
    expect(root.querySelector("mark")).toHaveTextContent("형광");
    expect(root.querySelector("code")).toHaveTextContent("코드");
    expect(root.querySelector(".md-tag")).toHaveTextContent("#태그");
    expect(root.querySelector(".cm-h2")).toHaveTextContent(/^제목$/);
    expect(text()).not.toMatch(/[*~=`]|## /);
  });

  it("shows the symbols only where the cursor is", async () => {
    const { text, cursor } = setup("**하나** 그리고 **둘**");
    await cursor(3);
    expect(text()).toBe("**하나** 그리고 둘");
  });

  it("turns '- [ ] ' into a real checkbox as soon as it is typed", async () => {
    const { cursor, type, onChange } = setup("");
    await cursor(0);
    type("- [ ] ");
    expect(screen.getByRole("checkbox")).not.toBeChecked();
    type("우유 사기");
    await userEvent.click(screen.getByRole("checkbox"));
    expect(onChange).toHaveBeenLastCalledWith("- [x] 우유 사기");
    expect(screen.getByRole("checkbox")).toBeChecked();
    await userEvent.click(screen.getByRole("checkbox"));
    expect(onChange).toHaveBeenLastCalledWith("- [ ] 우유 사기");
  });

  it("draws list bullets", () => {
    const { text } = setup("- 하나");
    expect(text()).toBe("• 하나");
  });

  it("hides the quote mark", () => {
    const { root } = setup("> 인용");
    expect(root.querySelector(".cm-quote")).toHaveTextContent(/^인용$/);
  });

  it("opens a [[card link]] and marks a missing one", async () => {
    const onOpenCard = vi.fn();
    const { root } = setup("[[Launch|출시]] 그리고 [[없는 카드]]", {
      resolveCard: (title) => (title === "Launch" ? "card-2" : undefined),
      onOpenCard,
    });
    await userEvent.click(screen.getByRole("button", { name: "출시" }));
    expect(onOpenCard).toHaveBeenCalledWith("card-2");
    expect(root.querySelector(".md-unresolved")).toHaveTextContent("없는 카드");
  });

  it("makes web links clickable but never script links, and runs no HTML", () => {
    const { root, text } = setup('[문서](https://example.com) [나쁜](javascript:alert(1)) <img src=x onerror="alert(1)">');
    const link = screen.getByRole("link", { name: "문서" });
    expect(link).toHaveAttribute("href", "https://example.com");
    expect(link).toHaveAttribute("target", "_blank");
    expect(link).toHaveAttribute("rel", "noopener noreferrer");
    expect(screen.queryByRole("link", { name: "나쁜" })).toBeNull();
    expect(root.querySelector("img[src]")).toBeNull();
    expect(text()).toContain("<img src=x");
  });

  it("renders callouts and tables as boxes until the cursor goes into them", async () => {
    const source = "처음\n\n> [!tip] 참고\n> 내용\n\n| a | b |\n|---|---|\n| 1 | 2 |";
    const { root, cursor } = setup(source);
    await waitFor(() => expect(root.querySelector(".callout[data-callout='tip']")).not.toBeNull());
    await waitFor(() => expect(root.querySelector("table")).not.toBeNull());
    await cursor(source.indexOf("내용"));
    expect(root.querySelector(".callout")).toBeNull();
    expect(root.querySelector(".cm-content")).toHaveTextContent("[!tip] 참고");
    expect(root.querySelector("table")).not.toBeNull();
  });

  it("ticks a task inside a callout", async () => {
    const { onChange } = setup("> [!note] 할 일\n> - [ ] 하나");
    await userEvent.click(await screen.findByRole("checkbox"));
    expect(onChange).toHaveBeenLastCalledWith("> [!note] 할 일\n> - [x] 하나");
  });

  it("leaves symbols alone inside code", () => {
    const { root, text } = setup("```\n**그대로** ==글자==\n```");
    expect(root.querySelector("mark")).toBeNull();
    expect(text()).toContain("**그대로** ==글자==");
  });

  it("does not grow past the maximum length", async () => {
    const { cursor, type, editor } = setup("12345", { maxLength: 6 });
    await cursor(5);
    type("6");
    type("7");
    expect(editor.state.doc.toString()).toBe("123456");
  });

  it("names the text box for screen readers", () => {
    render(<span id="name">설명</span>);
    setup("", { labelledBy: "name" });
    expect(screen.getByRole("textbox", { name: "설명" })).toBeInTheDocument();
  });
});
