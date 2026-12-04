import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { vi } from "vitest";
import { Markdown, toggleTask } from "@/components/Markdown";

const renderMd = (source: string, props: Partial<Parameters<typeof Markdown>[0]> = {}) =>
  render(<Markdown source={source} {...props} />).container;

describe("Markdown with Obsidian syntax", () => {
  it("renders GitHub-flavored basics", () => {
    const root = renderMd("## 제목\n\n**굵게** *기울임* ~~취소~~ `코드`\n\n- 하나\n- 둘\n\n| a | b |\n| - | - |\n| 1 | 2 |");
    expect(screen.getByRole("heading", { name: "제목" })).toBeInTheDocument();
    expect(screen.getByText("굵게").tagName).toBe("STRONG");
    expect(screen.getByText("기울임").tagName).toBe("EM");
    expect(screen.getByText("취소").tagName).toBe("DEL");
    expect(screen.getByText("코드").tagName).toBe("CODE");
    expect(screen.getAllByRole("listitem")).toHaveLength(2);
    expect(root.querySelector("table")).not.toBeNull();
  });

  it("highlights, tags and hides comments", () => {
    const root = renderMd("==중요== 내용 #가이드 #하위/태그 C#언어 #2024 %%숨김%% 끝");
    expect(screen.getByText("중요").tagName).toBe("MARK");
    expect([...root.querySelectorAll(".md-tag")].map((el) => el.textContent)).toEqual(["#가이드", "#하위/태그"]);
    expect(root.textContent).not.toMatch(/숨김|%%/);
    expect(root.textContent).toMatch(/C#언어 #2024/);
  });

  it("leaves == with spaces and code spans alone", () => {
    const root = renderMd("a == b == c `==코드==` `#태그`");
    expect(root.querySelector("mark")).toBeNull();
    expect(root.querySelector(".md-tag")).toBeNull();
  });

  it("turns callouts into titled boxes, with default and folded variants", () => {
    const root = renderMd(
      "> [!tip] 키보드 **팁**\n> 본문 ==강조==\n\n> [!warning]\n> 조심\n\n> [!faq]- 접힌 질문\n> 답\n\n> 평범한 인용"
    );
    const callouts = root.querySelectorAll(".callout");
    expect(callouts).toHaveLength(3);
    expect(callouts[0].getAttribute("data-callout")).toBe("tip");
    expect(callouts[0].querySelector(".callout-title")?.textContent).toBe("키보드 팁");
    expect(callouts[0].querySelector("mark")?.textContent).toBe("강조");
    expect(callouts[1].querySelector(".callout-title")?.textContent).toBe("Warning");
    expect(callouts[1].textContent).toMatch(/조심/);
    expect(callouts[2].tagName).toBe("DETAILS");
    expect(callouts[2].hasAttribute("open")).toBe(false);
    expect(callouts[2].querySelector("summary")?.textContent).toBe("접힌 질문");
    expect(root.querySelector("blockquote")?.textContent).toMatch(/평범한 인용/);
  });

  it("shows card links and embeds as text when the card is not interactive", () => {
    const root = renderMd("[[카드 A]] [[카드 B|별칭]] [[노트#섹션]] ![[그림.png]]");
    expect([...root.querySelectorAll(".md-wikilink")].map((el) => el.textContent)).toEqual(["카드 A", "별칭", "노트 > 섹션"]);
    expect(root.querySelector(".md-embed")?.textContent).toBe("그림.png");
    expect(root.querySelector("button")).toBeNull();
  });

  it("opens linked cards by title and marks links to missing cards", async () => {
    const onOpenCard = vi.fn();
    const titles: Record<string, string> = { "카드 a": "card-a" };
    const root = renderMd("[[카드 A|가기]] [[없는 카드]]", {
      interactive: true,
      resolveCard: (title) => titles[title.toLowerCase()],
      onOpenCard,
    });
    await userEvent.click(screen.getByRole("button", { name: "가기" }));
    expect(onOpenCard).toHaveBeenCalledWith("card-a");
    expect(root.querySelector(".md-unresolved")?.textContent).toBe("없는 카드");
  });

  it("ticks task boxes by their place in the source", async () => {
    const source = "목록\n\n- [ ] 첫째\n- [x] 둘째\n  - [ ] 안쪽";
    const onToggleTask = vi.fn();
    renderMd(source, { interactive: true, onToggleTask });
    const boxes = screen.getAllByRole("checkbox");
    expect(boxes.map((box) => (box as HTMLInputElement).checked)).toEqual([false, true, false]);
    await userEvent.click(boxes[2]);
    expect(onToggleTask).toHaveBeenCalledTimes(1);
    expect(toggleTask(source, onToggleTask.mock.calls[0][0])).toBe("목록\n\n- [ ] 첫째\n- [x] 둘째\n  - [x] 안쪽");
    await userEvent.click(boxes[1]);
    expect(toggleTask(source, onToggleTask.mock.calls[1][0])).toBe("목록\n\n- [ ] 첫째\n- [ ] 둘째\n  - [ ] 안쪽");
  });

  it("keeps task boxes read-only outside the editor", () => {
    renderMd("- [ ] 할 일");
    expect(screen.getByRole("checkbox")).toBeDisabled();
  });

  it("toggleTask ignores offsets that do not point at a task", () => {
    expect(toggleTask("- 그냥 항목", 0)).toBe("- 그냥 항목");
    expect(toggleTask("1. [X] 번호 목록", 0)).toBe("1. [ ] 번호 목록");
  });

  it("never renders raw HTML or script links", () => {
    const root = renderMd('<script>alert(1)</script><b onclick="x">굵게?</b>\n\n[나쁜](javascript:alert(1))', { interactive: true });
    expect(root.querySelector("script, b")).toBeNull();
    expect(root.textContent).toMatch(/<script>alert\(1\)<\/script>/);
    expect(screen.getByText("나쁜").closest("a")?.getAttribute("href") ?? "").not.toMatch(/javascript/);
  });

  it("opens web links in a new tab only where links are allowed", () => {
    const { unmount } = render(<Markdown source="[문서](https://example.com)" interactive />);
    const link = screen.getByRole("link", { name: "문서" });
    expect(link).toHaveAttribute("target", "_blank");
    expect(link).toHaveAttribute("rel", "noopener noreferrer");
    unmount();
    renderMd("[문서](https://example.com)");
    expect(screen.queryByRole("link")).not.toBeInTheDocument();
    expect(screen.getByText("문서")).toHaveAttribute("title", "https://example.com");
  });

  it("does not load images from other sites", () => {
    const root = renderMd("![로고](https://tracker.example/pixel.png)", { interactive: true });
    expect(root.querySelector("img")).toBeNull();
    expect(screen.getByRole("link", { name: "로고" })).toHaveAttribute("href", "https://tracker.example/pixel.png");
  });
});
