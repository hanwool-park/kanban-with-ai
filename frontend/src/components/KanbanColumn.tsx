import clsx from "clsx";
import { useDroppable } from "@dnd-kit/core";
import { SortableContext, verticalListSortingStrategy } from "@dnd-kit/sortable";
import type { Card, Column } from "@/lib/kanban";
import { KanbanCard } from "@/components/KanbanCard";
import { NewCardForm } from "@/components/NewCardForm";

type KanbanColumnProps = {
  column: Column;
  cards: Card[];
  onRename: (columnId: string, title: string) => void;
  onAddCard: (columnId: string, title: string, details: string) => void;
  onDeleteCard: (cardId: string) => void;
  onOpenCard: (cardId: string) => void;
};

export const KanbanColumn = ({
  column,
  cards,
  onRename,
  onAddCard,
  onDeleteCard,
  onOpenCard,
}: KanbanColumnProps) => {
  const { setNodeRef, isOver } = useDroppable({ id: column.id });

  return (
    <section
      ref={setNodeRef}
      className={clsx(
        "flex min-h-0 snap-center flex-col rounded-2xl border border-[var(--stroke)] bg-[var(--tint)] shadow-[var(--shadow-accent)] transition",
        isOver && "border-[var(--support)] ring-2 ring-[var(--support)]"
      )}
      data-testid={`column-${column.id}`}
    >
      <header className="flex items-center gap-2 px-3 pb-2 pt-3">
        <span className="h-2 w-2 shrink-0 rounded-full bg-[var(--support)]" />
        <input
          value={column.title}
          onChange={(event) => onRename(column.id, event.target.value)}
          maxLength={100}
          className="min-w-0 flex-1 text-ellipsis rounded-md bg-transparent px-1.5 py-0.5 font-display text-[15px] font-semibold text-[var(--support)] outline-none transition hover:bg-[var(--base)]/70 focus:bg-[var(--base)] focus:ring-2 focus:ring-[var(--support)]/40"
          aria-label="컬럼 이름"
        />
        <span className="shrink-0 rounded-full bg-[var(--base)] px-2 py-0.5 text-xs font-semibold tabular-nums text-[var(--muted)]">
          {cards.length}
          <span className="sr-only">개의 카드</span>
        </span>
      </header>
      <div className="flex min-h-0 flex-1 flex-col gap-2 overflow-y-auto px-3 pb-3 pt-1">
        <SortableContext items={column.cardIds} strategy={verticalListSortingStrategy}>
          {cards.map((card) => (
            <KanbanCard
              key={card.id}
              card={card}
              onDelete={onDeleteCard}
              onOpen={onOpenCard}
            />
          ))}
        </SortableContext>
        {cards.length === 0 && (
          <div className="rounded-xl border border-dashed border-[var(--support)]/20 px-3 py-6 text-center text-xs font-medium text-[var(--muted)]">
            여기에 카드를 놓으세요
          </div>
        )}
        <NewCardForm
          onAdd={(title, details) => onAddCard(column.id, title, details)}
        />
      </div>
    </section>
  );
};
