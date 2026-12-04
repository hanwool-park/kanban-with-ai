import { buildCardPrompt, importCards, parseCardBlocks, type ImportedCard } from "@/lib/cardImport";
import type { BoardData } from "@/lib/kanban";

const card = (overrides: Partial<ImportedCard>): ImportedCard => ({
  title: "",
  details: "",
  column: null,
  dueDate: null,
  priority: null,
  labels: [],
  assignee: null,
  ...overrides,
});

describe("parseCardBlocks", () => {
  it("reads the title, fields and details of each card", () => {
    const text = [
      "[카드] 리빙 블로그 ID 넣기",
      "컬럼: To-do",
      "마감: 2026-12-10",
      "우선순위: 높음",
      "라벨: 블로그, 설정",
      "담당: amy",
      "내용:",
      "- [ ] .env 파일 만들기",
      "- [ ] BLOG_ID 넣기",
      "",
      "[카드] 리빙 계정 로그인",
      "컬럼: Backlog",
      "내용:",
      "npm run login 을 실행합니다",
    ].join("\n");
    expect(parseCardBlocks(text)).toEqual([
      card({
        title: "리빙 블로그 ID 넣기",
        column: "To-do",
        dueDate: "2026-12-10",
        priority: "high",
        labels: ["블로그", "설정"],
        assignee: "amy",
        details: "- [ ] .env 파일 만들기\n- [ ] BLOG_ID 넣기",
      }),
      card({ title: "리빙 계정 로그인", column: "Backlog", details: "npm run login 을 실행합니다" }),
    ]);
  });

  it("reads only the code block when the AI wrote around it, whatever the marker looks like", () => {
    const text = [
      "정리한 카드입니다.",
      "```",
      "**[카드]** 회의록 정리",
      "컬럼： Done",
      "## [카드] 자료 공유",
      "[Card] Send the deck",
      "```",
      "더 필요한 게 있으면 말씀하세요.",
      "[카드] 코드 블록 밖이라 카드가 아님",
    ].join("\n");
    expect(parseCardBlocks(text).map((imported) => [imported.title, imported.column])).toEqual([
      ["회의록 정리", "Done"],
      ["자료 공유", null],
      ["Send the deck", null],
    ]);
  });

  it("writes dates as YYYY-MM-DD and leaves out ones that are not real dates", () => {
    const due = (value: string) => parseCardBlocks(`[카드] A\n마감: ${value}`)[0].dueDate;
    expect(due("2026.12.1")).toBe("2026-12-01");
    expect(due("2026년 12월 3일")).toBe("2026-12-03");
    expect(due("2026-02-30")).toBeNull();
    expect(due("없음")).toBeNull();
  });

  it("understands priority words in Korean and English", () => {
    const priority = (value: string) => parseCardBlocks(`[카드] A\n우선순위: ${value}`)[0].priority;
    expect(["높음", "보통", "낮음", "High", "급함"].map(priority)).toEqual(["high", "medium", "low", "high", null]);
  });

  it("keeps cards within what the board can save", () => {
    const labels = Array.from({ length: 11 }, (_, i) => `라벨${i}`).join(", ");
    const [imported] = parseCardBlocks(`[카드] ${"가".repeat(250)}\n라벨: ${labels}\n내용:\n${"나".repeat(6000)}`);
    expect(imported.title).toHaveLength(200);
    expect(imported.details).toHaveLength(5000);
    expect(imported.labels).toHaveLength(10);
  });

  it("finds nothing in an ordinary message", () => {
    expect(parseCardBlocks("이번 주 일정 [카드] 정리해 줘")).toEqual([]);
    expect(parseCardBlocks("Backlog에 카드를 추가해 줘")).toEqual([]);
  });

  it("takes the lines after the fields as details even without a 내용: line, and empty words as no value", () => {
    expect(parseCardBlocks("[카드] A\n컬럼: Done\n담당: 없음\n라벨: -\n- [x] 끝난 일\n메모")[0]).toEqual(
      card({ title: "A", column: "Done", details: "- [x] 끝난 일\n메모" })
    );
  });
});

describe("buildCardPrompt", () => {
  it("names this board's columns, today's date and the answer format, and warns about secrets", () => {
    const prompt = buildCardPrompt(["나중에", "이번 주", "하는 중", "끝"], "2026-12-04");
    for (const text of ["나중에", "이번 주", "하는 중", "끝", "2026-12-04", "[카드]", "코드 블록", "기밀"]) {
      expect(prompt).toContain(text);
    }
  });
});

describe("importCards", () => {
  const board = (): BoardData => ({
    columns: [
      { id: "col-backlog", title: "Backlog", cardIds: ["old"] },
      { id: "col-todo", title: "To-do", cardIds: [] },
      { id: "col-progress", title: "In progress", cardIds: [] },
      { id: "col-done", title: "Done", cardIds: [] },
    ],
    cards: { old: { id: "old", title: "Old", details: "" } },
  });
  let count = 0;
  const makeId = () => `new-${++count}`;
  beforeEach(() => {
    count = 0;
  });

  it("adds the cards at the end of the columns they name, matched without case", () => {
    const given = board();
    const { board: next, notice } = importCards(
      given,
      [card({ title: "A", column: "to-do", labels: ["x"] }), card({ title: "B", column: "DONE" }), card({ title: "C", column: "To-do" })],
      [],
      makeId
    );
    expect(next.columns.map((column) => column.cardIds)).toEqual([["old"], ["new-1", "new-3"], [], ["new-2"]]);
    expect(next.cards["new-1"]).toEqual({
      id: "new-1", title: "A", details: "", dueDate: null, priority: null, labels: ["x"], assignee: null,
    });
    expect(notice).toBe("카드 3장을 만들었어요: To-do 2장, Done 1장.");
    expect(given.columns[1].cardIds).toEqual([]); // the board it was given is left as it was
  });

  it("puts a card without a column in the first column, and says so when the name matched nothing", () => {
    const { board: next, notice } = importCards(board(), [card({ title: "A", column: "Later" }), card({ title: "B" })], [], makeId);
    expect(next.columns[0].cardIds).toEqual(["old", "new-1", "new-2"]);
    expect(notice).toBe("카드 2장을 만들었어요: Backlog 2장. 컬럼 이름이 맞지 않는 1장은 Backlog에 넣었어요.");
  });

  it("keeps an assignee who is a member, spelled as the member is, and leaves others empty", () => {
    const { board: next, notice } = importCards(
      board(),
      [card({ title: "A", assignee: "AMY" }), card({ title: "B", assignee: "kim" })],
      ["amy", "bob"],
      makeId
    );
    expect(next.cards["new-1"].assignee).toBe("amy");
    expect(next.cards["new-2"].assignee).toBeNull();
    expect(notice).toContain("보드 멤버가 아닌 담당자는 비워 두었어요: kim.");
  });

  it("makes at most 30 cards from one paste", () => {
    const many = Array.from({ length: 31 }, (_, i) => card({ title: `T${i}` }));
    const { board: next, notice } = importCards(board(), many, [], makeId);
    expect(Object.keys(next.cards)).toHaveLength(31); // the old card and 30 new ones
    expect(notice).toContain("한 번에 30장까지만 만들어요. 나머지 1장은 다시 붙여 넣어 주세요.");
  });
});
