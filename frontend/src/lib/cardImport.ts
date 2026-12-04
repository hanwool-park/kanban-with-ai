import { parseLabels, type BoardData, type Priority } from "@/lib/kanban";

/**
 * Cards written by a free AI (ChatGPT, Claude, Gemini) from the prompt below, pasted back into the AI chat.
 * Reading them needs no AI and no API key. Each card is "[카드] title", optional "key: value" lines, then
 * "내용:" and Markdown details.
 */
export type ImportedCard = {
  title: string;
  details: string;
  column: string | null;
  dueDate: string | null;
  priority: Priority | null;
  labels: string[];
  assignee: string | null;
};

// The server refuses longer titles and details, so a paste is cut to fit instead of breaking the board's save.
const TITLE_MAX = 200;
const DETAILS_MAX = 5000;

// "[카드] title" at the start of a line; an AI may put #, >, -, * or bold around the marker.
const CARD = /^[\s>#*-]*\[(?:카드|card)\]\s*\**\s*(.*)$/i;
const FIELD =
  /^[\s*-]*\**(컬럼|마감|마감일|우선순위|라벨|담당|담당자|내용|column|due|priority|labels?|assignee|details?)\**\s*[:：]\s*(.*)$/i;
const FENCE = /^\s*```/;
const EMPTY = /^(없음|-|none|n\/a)?$/i;

const KEYS: Record<string, keyof Fields | "details"> = {
  컬럼: "column", column: "column",
  마감: "dueDate", 마감일: "dueDate", due: "dueDate",
  우선순위: "priority", priority: "priority",
  라벨: "labels", label: "labels", labels: "labels",
  담당: "assignee", 담당자: "assignee", assignee: "assignee",
  내용: "details", detail: "details", details: "details",
};
const PRIORITIES: Record<string, Priority> = {
  높음: "high", high: "high", 보통: "medium", 중간: "medium", medium: "medium", 낮음: "low", low: "low",
};

type Fields = { column?: string; dueDate?: string; priority?: string; labels?: string; assignee?: string };
type Draft = { title: string; fields: Fields; details: string[]; inDetails: boolean };

/** "2026.12.1", "2026년 12월 1일" -> "2026-12-01"; anything that is not a real date -> null. */
const toDate = (value: string) => {
  const match = /(\d{4})\s*[-./년]\s*(\d{1,2})\s*[-./월]\s*(\d{1,2})/.exec(value);
  if (!match) return null;
  const iso = `${match[1]}-${match[2].padStart(2, "0")}-${match[3].padStart(2, "0")}`;
  const parsed = new Date(`${iso}T00:00:00Z`);
  return !Number.isNaN(parsed.getTime()) && parsed.toISOString().slice(0, 10) === iso ? iso : null;
};

/** The lines inside ``` fences. */
const fencedLines = (lines: string[]) => {
  let inside = false;
  return lines.filter((line) => {
    if (FENCE.test(line)) {
      inside = !inside;
      return false;
    }
    return inside;
  });
};

const value = (text: string | undefined) => (text === undefined || EMPTY.test(text.trim()) ? null : text.trim());

export const parseCardBlocks = (text: string): ImportedCard[] => {
  const lines = text.replace(/\r\n?/g, "\n").split("\n");
  // When the cards are in a code block, only the code block counts: the AI's words around it are not cards.
  const fenced = fencedLines(lines);
  const source = fenced.some((line) => CARD.test(line)) ? fenced : lines.filter((line) => !FENCE.test(line));

  const drafts: Draft[] = [];
  for (const line of source) {
    const start = CARD.exec(line);
    if (start) {
      drafts.push({ title: start[1], fields: {}, details: [], inDetails: false });
      continue;
    }
    const draft = drafts.at(-1);
    if (!draft) continue; // words before the first card
    const field = draft.inDetails ? null : FIELD.exec(line);
    if (field) {
      const key = KEYS[field[1].toLowerCase()];
      if (key === "details") {
        draft.inDetails = true;
        if (field[2].trim()) draft.details.push(field[2]);
      } else {
        draft.fields[key] = field[2];
      }
      continue;
    }
    if (!draft.inDetails && !line.trim()) continue; // a blank line between the fields
    draft.inDetails = true; // details without a "내용:" line
    draft.details.push(line);
  }

  return drafts
    .map(({ title, fields, details }) => ({
      title: title.replace(/\*+$/, "").trim().slice(0, TITLE_MAX),
      details: details.join("\n").trim().slice(0, DETAILS_MAX),
      column: value(fields.column),
      dueDate: toDate(value(fields.dueDate) ?? ""),
      priority: PRIORITIES[(value(fields.priority) ?? "").toLowerCase()] ?? null,
      labels: parseLabels((value(fields.labels) ?? "").replace(/#/g, "")),
      assignee: value(fields.assignee),
    }))
    .filter((imported) => imported.title);
};

/** One paste makes at most this many cards, so a wrong paste cannot flood the board. */
export const MAX_IMPORT = 30;

/**
 * Adds the cards to the end of the columns they name (matched without case; no name or an unknown one means the
 * first column). An assignee must be a board member; others are left empty. Returns a new board and a notice.
 */
export const importCards = (board: BoardData, cards: ImportedCard[], members: string[], makeId: () => string) => {
  const [first] = board.columns;
  const columnOf = (name: string | null) =>
    board.columns.find((column) => column.title.trim().toLowerCase() === name?.trim().toLowerCase());
  const memberOf = (name: string | null) => members.find((member) => member.toLowerCase() === name?.toLowerCase());

  const added: Record<string, string[]> = {};
  const nextCards = { ...board.cards };
  let unknownColumns = 0;
  const dropped: string[] = [];
  for (const imported of cards.slice(0, MAX_IMPORT)) {
    const column = columnOf(imported.column) ?? first;
    if (imported.column && !columnOf(imported.column)) unknownColumns += 1;
    const assignee = memberOf(imported.assignee) ?? null;
    if (imported.assignee && !assignee) dropped.push(imported.assignee);
    const id = makeId();
    nextCards[id] = {
      id,
      title: imported.title,
      details: imported.details,
      dueDate: imported.dueDate,
      priority: imported.priority,
      labels: imported.labels,
      assignee,
    };
    added[column.id] = [...(added[column.id] ?? []), id];
  }

  const counts = board.columns.filter((column) => added[column.id]).map((column) => `${column.title} ${added[column.id].length}장`);
  const made = Math.min(cards.length, MAX_IMPORT);
  let notice = `카드 ${made}장을 만들었어요: ${counts.join(", ")}.`;
  if (unknownColumns) notice += ` 컬럼 이름이 맞지 않는 ${unknownColumns}장은 ${first.title}에 넣었어요.`;
  if (dropped.length) notice += ` 보드 멤버가 아닌 담당자는 비워 두었어요: ${[...new Set(dropped)].join(", ")}.`;
  if (cards.length > MAX_IMPORT) {
    notice += ` 한 번에 ${MAX_IMPORT}장까지만 만들어요. 나머지 ${cards.length - MAX_IMPORT}장은 다시 붙여 넣어 주세요.`;
  }
  return {
    board: {
      columns: board.columns.map((column) => ({ ...column, cardIds: [...column.cardIds, ...(added[column.id] ?? [])] })),
      cards: nextCards,
    },
    notice,
  };
};

/** The prompt to paste into a free AI: it names this board's four columns, in order, and today's date. */
export const buildCardPrompt = (columns: string[], today: string) => {
  const [later, next, doing, done] = columns;
  return `너는 업무 정리 도우미야. 맨 아래 [내용]을 읽고 해야 할 일과 기억할 내용을 칸반 카드로 정리해 줘.

규칙
- 답은 코드 블록 하나에만 쓰고, 코드 블록 밖에는 아무것도 쓰지 마.
- 카드마다 아래 [형식]을 그대로 지키고, 카드 사이에는 빈 줄을 하나 둬.
- 컬럼은 ${columns.join(", ")} 중 하나야. 끝난 일은 ${done}, 지금 하는 일은 ${doing}, 곧 할 일은 ${next}, 나중에 할 일은 ${later}.
- 오늘은 ${today}야. 마감은 [내용]에 날짜가 나올 때만 YYYY-MM-DD로 쓰고, 없으면 그 줄을 빼.
- 우선순위는 높음, 보통, 낮음 중 하나야.
- 라벨은 쉼표로 구분해 두 개까지 써.
- 내용에는 할 일을 체크리스트(- [ ])로 쓰고, 중요한 말은 ==형광펜==으로 표시해.
- [내용]에 없는 사실은 지어내지 마.

[형식]
[카드] 카드 제목
컬럼: ${next}
마감: YYYY-MM-DD
우선순위: 보통
라벨: 회의, 보고
내용:
- [ ] 할 일

[내용]
(여기에 대화 내용이나 주요 내용을 붙여 넣으세요. 회사 기밀과 개인정보는 빼 주세요.)
`;
};
