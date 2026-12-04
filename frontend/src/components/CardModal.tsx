"use client";

import { useEffect, useRef, useState, type FormEvent, type KeyboardEvent, type ReactNode } from "react";
import { parseLabels, type Card, type Priority } from "@/lib/kanban";
import type { Member } from "@/lib/api";
import { TrashIcon } from "@/components/icons";
import { MarkdownEditor } from "@/components/MarkdownEditor";
import { Modal, styles } from "@/components/ui";

type CardModalProps = {
  card: Card;
  /** Every card on the board, so [[card title]] links can open them. */
  cards: Record<string, Card>;
  members: Member[];
  onSave: (card: Card) => void;
  onDelete: () => void;
  onClose: () => void;
  onOpenCard: (cardId: string) => void;
  /** Extra title-bar buttons (back and forward). */
  actions?: ReactNode;
};

export const CardModal = ({ card, cards, members, onSave, onDelete, onClose, onOpenCard, actions }: CardModalProps) => {
  const [title, setTitle] = useState(card.title);
  const [details, setDetails] = useState(card.details);
  const [dueDate, setDueDate] = useState(card.dueDate ?? "");
  const [priority, setPriority] = useState<Priority | "">(card.priority ?? "");
  const [assignee, setAssignee] = useState(card.assignee ?? "");
  const [labels, setLabels] = useState((card.labels ?? []).join(", "));

  // Keep a former member selectable so opening the card does not silently unassign it.
  const assignees = members.map((member) => member.username);
  if (card.assignee && !assignees.includes(card.assignee)) assignees.push(card.assignee);

  const byTitle = new Map(Object.values(cards).map((other) => [other.title.trim().toLowerCase(), other.id]));
  const resolveCard = (target: string) => byTitle.get(target.trim().toLowerCase());

  const edited = (): Card => ({
    ...card,
    title: title.trim(),
    details: details.trim(),
    dueDate: dueDate || null,
    priority: priority || null,
    assignee: assignee || null,
    labels: parseLabels(labels),
  });

  // Leaving the card any way but its buttons - back, forward, a [[card link]] - keeps what was typed, the way
  // Obsidian keeps a note when you move on. Cancel, close and delete settle it first, so nothing is kept.
  const settled = useRef(false);
  const [initial] = useState(() => JSON.stringify(edited()));
  const latest = useRef({ edited, onSave });
  useEffect(() => {
    latest.current = { edited, onSave };
  });
  useEffect(() => {
    const leaving = latest;
    return () => {
      const current = leaving.current.edited();
      if (!settled.current && current.title && JSON.stringify(current) !== initial) leaving.current.onSave(current);
    };
  }, [initial]);

  const close = () => {
    settled.current = true;
    onClose();
  };

  const handleSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!title.trim()) return;
    settled.current = true;
    onSave(edited());
    onClose();
  };

  // Cmd/Ctrl+S puts the edits on the board without closing; the workspace then saves the board.
  const handleKeyDown = (event: KeyboardEvent<HTMLFormElement>) => {
    if (!(event.metaKey || event.ctrlKey) || event.key.toLowerCase() !== "s") return;
    event.preventDefault();
    if (title.trim()) onSave(edited());
  };

  return (
    <Modal title="카드 편집" onClose={close} dismissOnOutsideClick={false} actions={actions}>
      <form onSubmit={handleSubmit} onKeyDown={handleKeyDown} className="space-y-4">
        <div>
          <label htmlFor="card-title" className={styles.label}>
            제목
          </label>
          <input
            id="card-title"
            value={title}
            onChange={(event) => setTitle(event.target.value)}
            maxLength={200}
            required
            autoFocus
            className={styles.input}
          />
        </div>
        <div>
          <span id="card-details-label" className={styles.label}>
            설명
          </span>
          <MarkdownEditor
            labelledBy="card-details-label"
            value={card.details}
            onChange={setDetails}
            maxLength={5000}
            resolveCard={resolveCard}
            onOpenCard={onOpenCard}
          />
          <p className="mt-1 text-xs leading-5 text-[var(--muted)]">
            옵시디언 문법이 바로 적용돼요: <code>**굵게**</code> <code>*기울임*</code> <code>==형광펜==</code>{" "}
            <code>- [ ] 할 일</code> <code>[[카드 제목]]</code> <code>#태그</code> <code>&gt; [!tip] 콜아웃</code>
          </p>
        </div>
        <div className="grid gap-3 sm:grid-cols-2">
          <div>
            <label htmlFor="card-due" className={styles.label}>
              마감일
            </label>
            <input
              id="card-due"
              type="date"
              value={dueDate}
              onChange={(event) => setDueDate(event.target.value)}
              className={styles.input}
            />
          </div>
          <div>
            <label htmlFor="card-priority" className={styles.label}>
              우선순위
            </label>
            <select
              id="card-priority"
              value={priority}
              onChange={(event) => setPriority(event.target.value as Priority | "")}
              className={styles.input}
            >
              <option value="">없음</option>
              <option value="low">낮음</option>
              <option value="medium">보통</option>
              <option value="high">높음</option>
            </select>
          </div>
          <div>
            <label htmlFor="card-assignee" className={styles.label}>
              담당자
            </label>
            <select
              id="card-assignee"
              value={assignee}
              onChange={(event) => setAssignee(event.target.value)}
              className={styles.input}
            >
              <option value="">미지정</option>
              {assignees.map((username) => (
                <option key={username} value={username}>
                  {username}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label htmlFor="card-labels" className={styles.label}>
              라벨
            </label>
            <input
              id="card-labels"
              value={labels}
              onChange={(event) => setLabels(event.target.value)}
              placeholder="디자인, 긴급 (쉼표로 구분)"
              className={styles.input}
            />
          </div>
        </div>
        <div className="flex items-center justify-between gap-2 pt-2">
          <button
            type="button"
            onClick={() => {
              settled.current = true;
              onDelete();
              onClose();
            }}
            className={`${styles.danger} flex items-center gap-1.5`}
          >
            <TrashIcon />
            카드 삭제
          </button>
          <div className="flex gap-2">
            <button type="button" onClick={close} className={styles.secondary}>
              취소
            </button>
            <button type="submit" className={styles.primary}>
              저장
            </button>
          </div>
        </div>
      </form>
    </Modal>
  );
};
