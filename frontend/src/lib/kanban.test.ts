import { createId, formatDueDate, isOverdue, moveCard, parseLabels, todayIso, type Column } from "./kanban";

describe("moveCard", () => {
  const baseColumns: Column[] = [
    { id: "col-a", title: "A", cardIds: ["card-1", "card-2"] },
    { id: "col-b", title: "B", cardIds: ["card-3"] },
    { id: "col-c", title: "C", cardIds: [] },
  ];

  it("reorders cards in the same column", () => {
    const result = moveCard(baseColumns, "card-2", "card-1");
    expect(result[0].cardIds).toEqual(["card-2", "card-1"]);
  });

  it("moves cards to another column", () => {
    const result = moveCard(baseColumns, "card-2", "card-3");
    expect(result[0].cardIds).toEqual(["card-1"]);
    expect(result[1].cardIds).toEqual(["card-2", "card-3"]);
  });

  it("drops cards to the end of a column", () => {
    const result = moveCard(baseColumns, "card-1", "col-b");
    expect(result[0].cardIds).toEqual(["card-2"]);
    expect(result[1].cardIds).toEqual(["card-3", "card-1"]);
  });

  it("moves card to empty column", () => {
    const result = moveCard(baseColumns, "card-1", "col-c");
    expect(result[0].cardIds).toEqual(["card-2"]);
    expect(result[2].cardIds).toEqual(["card-1"]);
  });

  it("moves card to specific position in another column", () => {
    const result = moveCard(baseColumns, "card-1", "card-3");
    expect(result[0].cardIds).toEqual(["card-2"]);
    expect(result[1].cardIds).toEqual(["card-1", "card-3"]);
  });

  it("handles moving card to same position", () => {
    const result = moveCard(baseColumns, "card-1", "card-1");
    expect(result).toEqual(baseColumns);
  });

  it("handles invalid card IDs", () => {
    const result = moveCard(baseColumns, "invalid-card", "card-1");
    expect(result).toEqual(baseColumns);
  });

  it("handles invalid column IDs", () => {
    const result = moveCard(baseColumns, "card-1", "invalid-column");
    expect(result).toEqual(baseColumns);
  });
});

describe("card helpers", () => {
  const now = new Date(2026, 11, 2, 9, 30); // Dec 2, 2026 local time

  it("formats today as a local ISO date", () => {
    expect(todayIso(now)).toBe("2026-12-02");
    expect(todayIso(new Date(2026, 0, 5))).toBe("2026-01-05");
  });

  it("treats only past due dates as overdue", () => {
    expect(isOverdue("2026-12-01", now)).toBe(true);
    expect(isOverdue("2026-12-02", now)).toBe(false);
    expect(isOverdue("2027-01-01", now)).toBe(false);
    expect(isOverdue(null, now)).toBe(false);
    expect(isOverdue(undefined, now)).toBe(false);
  });

  it("formats due dates for card badges", () => {
    expect(formatDueDate("2026-12-31")).toBe("12월 31일");
  });

  it("parses comma separated labels", () => {
    expect(parseLabels(" design, urgent ,, design ")).toEqual(["design", "urgent"]);
    expect(parseLabels("")).toEqual([]);
    expect(parseLabels("x".repeat(40))).toEqual(["x".repeat(30)]);
    expect(parseLabels(Array.from({ length: 12 }, (_, i) => `l${i}`).join(","))).toHaveLength(10);
  });

  it("creates unique prefixed ids", () => {
    const id = createId("card");
    expect(id).toMatch(/^card-/);
    expect(createId("card")).not.toBe(id);
  });
});
