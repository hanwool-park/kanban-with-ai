import type { Card } from "@/lib/kanban";
import { CardDetails, CardMeta } from "@/components/KanbanCard";

type KanbanCardPreviewProps = {
  card: Card;
};

export const KanbanCardPreview = ({ card }: KanbanCardPreviewProps) => (
  <article className="h-full rotate-[1.5deg] cursor-grabbing rounded-xl border border-[var(--support)]/50 bg-[var(--base)] p-3 shadow-[0_18px_32px_rgba(0,0,0,0.18)]">
    <h4 className="break-words font-display text-[15px] font-semibold leading-5 text-[var(--support)]">
      {card.title}
    </h4>
    {card.details && <CardDetails details={card.details} />}
    <CardMeta card={card} />
  </article>
);
