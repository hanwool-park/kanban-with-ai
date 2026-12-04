import { act, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { EditorView } from "@codemirror/view";
import { NewCardForm } from "@/components/NewCardForm";

describe("NewCardForm", () => {
  it("formats the details as they are typed and adds the card with that text", async () => {
    const onAdd = vi.fn();
    render(<NewCardForm onAdd={onAdd} />);
    await userEvent.click(screen.getByRole("button", { name: "새 카드 추가" }));
    await userEvent.type(screen.getByPlaceholderText("카드 제목"), "장보기");
    const box = screen.getByRole("textbox", { name: "설명" });
    const editor = EditorView.findFromDOM(box)!;
    act(() => editor.dispatch({ changes: { from: 0, insert: "- [ ] 메롱 [[어떤 카드]]" } }));

    await userEvent.click(screen.getByRole("checkbox"));
    expect(box.querySelector(".md-unresolved")).toBeNull(); // no board to look in here, so nothing is "missing"
    await userEvent.click(screen.getByRole("button", { name: "추가" }));
    expect(onAdd).toHaveBeenCalledWith("장보기", "- [x] 메롱 [[어떤 카드]]");
  });
});
