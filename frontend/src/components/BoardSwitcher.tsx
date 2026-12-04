"use client";

import { useCallback, useRef, useState, type FormEvent } from "react";
import clsx from "clsx";
import type { BoardSummary } from "@/lib/api";
import { BoardIcon, ChevronDownIcon, PlusIcon } from "@/components/icons";
import { styles, useDismiss } from "@/components/ui";

type BoardSwitcherProps = {
  boards: BoardSummary[];
  currentId: number | null;
  onSelect: (boardId: number) => void;
  onCreate: (name: string) => Promise<void>;
};

export const BoardSwitcher = ({ boards, currentId, onSelect, onCreate }: BoardSwitcherProps) => {
  const [open, setOpen] = useState(false);
  const [name, setName] = useState("");
  const [error, setError] = useState<string | null>(null);
  const ref = useRef<HTMLDivElement>(null);
  const close = useCallback(() => setOpen(false), []);
  useDismiss(ref, close, { active: open });

  const current = boards.find((board) => board.id === currentId);
  const groups = [
    { title: "내 보드", items: boards.filter((board) => board.is_owner) },
    { title: "공유받은 보드", items: boards.filter((board) => !board.is_owner) },
  ];

  const handleCreate = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!name.trim()) return;
    setError(null);
    try {
      await onCreate(name.trim());
      setName("");
      setOpen(false);
    } catch (err) {
      setError(err instanceof Error ? err.message : "보드를 만들 수 없습니다");
    }
  };

  return (
    <div ref={ref} className="relative min-w-0">
      <button
        type="button"
        onClick={() => setOpen((value) => !value)}
        aria-expanded={open}
        data-testid="board-switcher"
        className="flex min-w-0 max-w-[18rem] items-center gap-2 rounded-lg px-2.5 py-1.5 text-[var(--support)] transition hover:bg-[var(--tint)]"
      >
        <BoardIcon className="h-4 w-4 shrink-0 text-[var(--support)]" />
        <span className="truncate font-display text-base font-semibold">
          {current?.name ?? "보드 선택"}
        </span>
        <ChevronDownIcon className="h-4 w-4 shrink-0 text-[var(--muted)]" />
      </button>

      {open && (
        <div
          data-testid="board-menu"
          className="absolute left-0 top-full z-40 mt-1 w-72 rounded-xl border border-[var(--stroke)] bg-[var(--base)] p-2 shadow-[var(--shadow)]"
        >
          {groups.map(
            (group) =>
              group.items.length > 0 && (
                <div key={group.title} className="mb-1">
                  <p className="px-2 pb-1 pt-2 text-xs font-semibold text-[var(--muted)]">
                    {group.title}
                  </p>
                  {group.items.map((board) => (
                    <button
                      key={board.id}
                      type="button"
                      onClick={() => {
                        onSelect(board.id);
                        setOpen(false);
                      }}
                      aria-current={board.id === currentId ? "true" : undefined}
                      className={clsx(
                        "flex w-full items-center justify-between gap-2 rounded-lg px-2 py-1.5 text-left text-sm transition hover:bg-[var(--tint)]",
                        board.id === currentId
                          ? "bg-[var(--tint)] font-bold text-[var(--support)]"
                          : "text-[var(--support)]"
                      )}
                    >
                      <span className="truncate">{board.name}</span>
                      {!board.is_owner && (
                        <span className="shrink-0 text-xs text-[var(--muted)]">{board.owner}</span>
                      )}
                    </button>
                  ))}
                </div>
              )
          )}
          <form onSubmit={handleCreate} className="mt-1 border-t border-[var(--stroke)] pt-2">
            <div className="flex gap-2">
              <input
                value={name}
                onChange={(event) => setName(event.target.value)}
                placeholder="새 보드 이름"
                aria-label="새 보드 이름"
                maxLength={80}
                className={`${styles.input} py-1.5`}
              />
              <button
                type="submit"
                aria-label="보드 만들기"
                title="보드 만들기"
                className={`${styles.primary} flex shrink-0 items-center px-2.5`}
              >
                <PlusIcon />
              </button>
            </div>
            {error && <p className="mt-2 text-xs text-[var(--danger)]">{error}</p>}
          </form>
        </div>
      )}
    </div>
  );
};
