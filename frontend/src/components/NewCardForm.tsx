import { useId, useState, type FormEvent } from "react";
import { PlusIcon } from "@/components/icons";
import { MarkdownEditor } from "@/components/MarkdownEditor";

const initialFormState = { title: "", details: "" };

type NewCardFormProps = {
  onAdd: (title: string, details: string) => void;
};

export const NewCardForm = ({ onAdd }: NewCardFormProps) => {
  const [isOpen, setIsOpen] = useState(false);
  const [formState, setFormState] = useState(initialFormState);
  const detailsId = useId();

  const handleSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!formState.title.trim()) {
      return;
    }
    onAdd(formState.title.trim(), formState.details.trim());
    setFormState(initialFormState);
    setIsOpen(false);
  };

  if (!isOpen) {
    return (
      <button
        type="button"
        onClick={() => setIsOpen(true)}
        className="flex w-full items-center gap-1.5 rounded-lg px-2 py-1.5 text-sm font-semibold text-[var(--muted)] transition hover:bg-[var(--base)] hover:text-[var(--support)]"
      >
        <PlusIcon />
        새 카드 추가
      </button>
    );
  }

  return (
    <form
      onSubmit={handleSubmit}
      className="space-y-2 rounded-xl border border-[var(--stroke)] bg-[var(--base)] p-2 shadow-[0_1px_2px_rgba(0,0,0,0.06)]"
    >
      <input
        value={formState.title}
        onChange={(event) =>
          setFormState((prev) => ({ ...prev, title: event.target.value }))
        }
        placeholder="카드 제목"
        className="w-full rounded-lg border border-[var(--stroke)] bg-[var(--base)] px-2.5 py-1.5 text-sm font-medium text-[var(--support)] outline-none transition focus:border-[var(--support)]"
        autoFocus
        required
      />
      <span id={detailsId} className="sr-only">
        설명
      </span>
      <MarkdownEditor
        labelledBy={detailsId}
        placeholder="설명"
        className="md-editor-compact text-sm"
        value=""
        onChange={(details) => setFormState((prev) => ({ ...prev, details }))}
        maxLength={5000}
      />
      <div className="flex items-center gap-2">
        <button
          type="submit"
          className="rounded-lg bg-[var(--accent)] px-3 py-1.5 text-sm font-semibold text-[var(--base)] transition hover:brightness-125"
        >
          추가
        </button>
        <button
          type="button"
          onClick={() => {
            setIsOpen(false);
            setFormState(initialFormState);
          }}
          className="rounded-lg px-3 py-1.5 text-sm font-semibold text-[var(--muted)] transition hover:bg-[var(--tint)] hover:text-[var(--support)]"
        >
          취소
        </button>
      </div>
    </form>
  );
};
