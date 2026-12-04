import { useCallback } from "react";
import { useSortable } from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";
import clsx from "clsx";
import { formatDueDate, isOverdue, type Card, type Priority } from "@/lib/kanban";
import { CalendarIcon, TrashIcon } from "@/components/icons";
import { Markdown } from "@/components/Markdown";
import { Avatar } from "@/components/ui";

export const PRIORITY_LABELS: Record<Priority, string> = { high: "높음", medium: "보통", low: "낮음" };

// Priority reads from visual weight, not hue: solid black, outlined, then quiet gray.
const PRIORITY_STYLES: Record<Priority, string> = {
  high: "bg-[var(--support)] text-[var(--base)]",
  medium: "border border-[var(--support)] text-[var(--support)]",
  low: "bg-[var(--tint)] text-[var(--muted)]",
};

export const CardMeta = ({ card }: { card: Card }) => {
  const labels = card.labels ?? [];
  if (!card.priority && !card.dueDate && labels.length === 0 && !card.assignee) {
    return null;
  }
  const overdue = isOverdue(card.dueDate);

  return (
    <div className="mt-2 flex flex-wrap items-center gap-1.5">
      {card.priority && (
        <span
          className={clsx(
            "rounded-full px-2 py-0.5 text-xs font-semibold",
            PRIORITY_STYLES[card.priority]
          )}
        >
          {PRIORITY_LABELS[card.priority]}
        </span>
      )}
      {card.dueDate && (
        <span
          title={overdue ? "기한 지남" : "마감일"}
          className={clsx(
            "inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-xs font-semibold",
            overdue ? "bg-[var(--danger)]/10 text-[var(--danger)]" : "bg-[var(--tint)] text-[var(--muted)]"
          )}
        >
          <CalendarIcon className="h-3 w-3" />
          {formatDueDate(card.dueDate)}
          {overdue && <span className="sr-only"> (기한 지남)</span>}
        </span>
      )}
      {labels.map((label) => (
        <span
          key={label}
          className="rounded-full border border-[var(--stroke)] px-2 py-0.5 text-xs font-semibold text-[var(--support)]"
        >
          {label}
        </span>
      ))}
      {card.assignee && (
        <span className="ml-auto" title={`담당자: ${card.assignee}`}>
          <Avatar name={card.assignee} className="h-6 w-6 text-[10px]" />
          <span className="sr-only">담당자: {card.assignee}</span>
        </span>
      )}
    </div>
  );
};

type KanbanCardProps = {
  card: Card;
  onDelete: (cardId: string) => void;
  onOpen: (cardId: string) => void;
};

export const KanbanCard = ({ card, onDelete, onOpen }: KanbanCardProps) => {
  const { attributes, listeners, setNodeRef, setActivatorNodeRef, transform, transition, isDragging } =
    useSortable({ id: card.id });
  // Only the card itself starts a keyboard drag, not Space on the delete button inside it.
  const setRefs = useCallback(
    (node: HTMLElement | null) => {
      setNodeRef(node);
      setActivatorNodeRef(node);
    },
    [setNodeRef, setActivatorNodeRef]
  );

  const style = {
    transform: CSS.Transform.toString(transform),
    transition,
  };

  return (
    <article
      ref={setRefs}
      style={style}
      className={clsx(
        "group cursor-grab touch-manipulation select-none rounded-xl border [-webkit-touch-callout:none] border-[var(--stroke)] bg-[var(--base)] p-3 shadow-[0_1px_2px_rgba(0,0,0,0.06)] outline-none",
        "transition-[border-color,box-shadow] hover:border-[var(--accent)]/40 hover:shadow-[0_6px_16px_rgba(47,50,129,0.16)]",
        "focus-visible:ring-2 focus-visible:ring-[var(--support)]",
        isDragging && "opacity-40"
      )}
      {...attributes}
      {...listeners}
      onClick={() => onOpen(card.id)}
      onKeyDown={(event) => {
        if (event.key === "Enter" && !isDragging && event.target === event.currentTarget) {
          onOpen(card.id);
          return;
        }
        listeners?.onKeyDown?.(event);
      }}
      aria-label={`카드 열기: ${card.title}`}
      data-testid={`card-${card.id}`}
    >
      <div className="flex items-start gap-2">
        <h4 className="min-w-0 flex-1 break-words font-display text-[15px] font-semibold leading-5 text-[var(--support)]">
          {card.title}
        </h4>
        <button
          type="button"
          onClick={(event) => {
            event.stopPropagation();
            onDelete(card.id);
          }}
          aria-label={`${card.title} 삭제`}
          title="카드 삭제"
          className="-m-1 flex h-7 w-7 shrink-0 items-center justify-center rounded-lg text-[var(--muted)] transition hover:bg-[var(--danger)]/10 hover:text-[var(--danger)] group-hover:opacity-100 group-focus-within:opacity-100 pointer-fine:opacity-0"
        >
          <TrashIcon className="h-3.5 w-3.5" />
        </button>
      </div>
      {card.details && <CardDetails details={card.details} />}
      <CardMeta card={card} />
    </article>
  );
};

/** The first lines of a card's details, formatted but not clickable (the whole card opens the editor). */
export const CardDetails = ({ details }: { details: string }) => (
  <Markdown source={details} className="md-compact mt-1 text-sm leading-5 text-[var(--muted)]" />
);
