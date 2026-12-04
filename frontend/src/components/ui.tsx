"use client";

import { useEffect, useRef, useState, type ReactNode, type RefObject } from "react";
import clsx from "clsx";
import { ArrowLeftIcon, ArrowRightIcon, CloseIcon } from "@/components/icons";

export const styles = {
  // Primary: the one accent-colored action in a context. Text stays the base color (contrast 10.8).
  primary:
    "whitespace-nowrap rounded-lg bg-[var(--accent)] px-3.5 py-2 text-sm font-semibold text-[var(--base)] transition hover:brightness-125 disabled:opacity-50",
  secondary:
    "whitespace-nowrap rounded-lg border border-[var(--stroke)] px-3.5 py-2 text-sm font-semibold text-[var(--support)] transition hover:bg-[var(--tint)] disabled:opacity-50",
  danger:
    "whitespace-nowrap rounded-lg border border-[var(--danger)]/30 px-3.5 py-2 text-sm font-semibold text-[var(--danger)] transition hover:bg-[var(--danger)]/10 disabled:opacity-50",
  icon: "flex h-9 w-9 shrink-0 items-center justify-center rounded-lg text-[var(--muted)] transition hover:bg-[var(--tint)] hover:text-[var(--support)] disabled:opacity-40",
  input:
    "w-full rounded-lg border border-[var(--stroke)] bg-[var(--base)] px-3 py-2 text-sm text-[var(--support)] outline-none transition focus:border-[var(--support)]",
  label: "mb-1 block text-xs font-semibold text-[var(--muted)]",
  error: "rounded-lg bg-[var(--danger)]/10 px-3 py-2 text-sm text-[var(--danger)]",
};

export const Avatar = ({ name, className }: { name: string; className?: string }) => (
  <span
    aria-hidden="true"
    className={clsx(
      "flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-[var(--support)]/10 text-xs font-bold uppercase text-[var(--support)]",
      className
    )}
  >
    {name.charAt(0)}
  </span>
);

/** Calls onDismiss on Escape and (unless disabled) on pointer-down outside `ref`. */
export const useDismiss = (
  ref: RefObject<HTMLElement | null>,
  onDismiss: () => void,
  { active = true, outsideClick = true } = {}
) => {
  useEffect(() => {
    if (!active) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") onDismiss();
    };
    const onPointer = (event: PointerEvent) => {
      if (ref.current && !ref.current.contains(event.target as Node)) onDismiss();
    };
    window.addEventListener("keydown", onKey);
    if (outsideClick) window.addEventListener("pointerdown", onPointer);
    return () => {
      window.removeEventListener("keydown", onKey);
      window.removeEventListener("pointerdown", onPointer);
    };
  }, [ref, onDismiss, active, outsideClick]);
};

type ModalProps = {
  title: string;
  onClose: () => void;
  children: ReactNode;
  /** Off for forms with typed input, so a stray click cannot throw edits away. */
  dismissOnOutsideClick?: boolean;
  /** Extra buttons in the title bar, before the close button. */
  actions?: ReactNode;
};

export const Modal = ({ title, onClose, children, dismissOnOutsideClick = true, actions }: ModalProps) => {
  const panelRef = useRef<HTMLDivElement>(null);
  // Captured during the first render, before any autoFocus inside the dialog moves focus.
  const [opener] = useState(() =>
    typeof document === "undefined" ? null : (document.activeElement as HTMLElement | null)
  );
  useDismiss(panelRef, onClose, { outsideClick: dismissOnOutsideClick });

  useEffect(() => {
    if (!panelRef.current?.contains(document.activeElement)) panelRef.current?.focus();
    return () => opener?.focus();
  }, [opener]);

  return (
    <div className="fixed inset-0 z-[60] flex items-start justify-center overflow-y-auto bg-[var(--support)]/40 p-4 pt-[8vh]">
      <div
        ref={panelRef}
        role="dialog"
        aria-modal="true"
        aria-label={title}
        tabIndex={-1}
        className="w-full max-w-lg rounded-2xl bg-[var(--base)] shadow-[var(--shadow)] outline-none"
      >
        <div className="flex items-center justify-between border-b border-[var(--stroke)] px-5 py-3">
          <h2 className="font-display text-base font-semibold text-[var(--support)]">{title}</h2>
          <div className="flex items-center gap-1">
            {actions}
            <button type="button" onClick={onClose} aria-label="닫기" title="닫기" className={styles.icon}>
              <CloseIcon />
            </button>
          </div>
        </div>
        <div className="p-5">{children}</div>
      </div>
    </div>
  );
};

type ConfirmPanelProps = {
  message: string;
  confirmLabel: string;
  onConfirm: () => void;
  onCancel: () => void;
  busy?: boolean;
};

/** In-app confirmation; native window.confirm can be blocked or auto-dismissed by the browser. */
export const ConfirmPanel = ({ message, confirmLabel, onConfirm, onCancel, busy }: ConfirmPanelProps) => (
  <div className="rounded-lg border border-[var(--danger)]/30 bg-[var(--danger)]/10 p-3">
    <p className="text-sm text-[var(--danger)]">{message}</p>
    <div className="mt-3 flex gap-2">
      <button
        type="button"
        onClick={onConfirm}
        disabled={busy}
        autoFocus
        className="whitespace-nowrap rounded-lg bg-[var(--danger)] px-3.5 py-2 text-sm font-semibold text-[var(--base)] transition hover:brightness-110 disabled:opacity-50"
      >
        {confirmLabel}
      </button>
      <button type="button" onClick={onCancel} disabled={busy} className={styles.secondary}>
        취소
      </button>
    </div>
  </div>
);

/** Back and forward through the app's places (lib/route). An app added to the home screen has no browser buttons. */
export const HistoryButtons = ({ canGoBack, canGoForward }: { canGoBack: boolean; canGoForward: boolean }) => (
  <div role="group" aria-label="이동" className="flex shrink-0 items-center">
    <button
      type="button"
      onClick={() => window.history.back()}
      disabled={!canGoBack}
      aria-label="뒤로"
      title="뒤로"
      className={styles.icon}
    >
      <ArrowLeftIcon />
    </button>
    <button
      type="button"
      onClick={() => window.history.forward()}
      disabled={!canGoForward}
      aria-label="앞으로"
      title="앞으로"
      className={styles.icon}
    >
      <ArrowRightIcon />
    </button>
  </div>
);
