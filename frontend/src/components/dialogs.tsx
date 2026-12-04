"use client";

import { useState, type FormEvent } from "react";
import {
  addMember,
  changePassword,
  deleteBoard,
  removeMember,
  renameBoard,
  resetBoard,
  resetUserPassword,
  type BoardSummary,
  type Member,
  type User,
} from "@/lib/api";
import { TrashIcon } from "@/components/icons";
import { Avatar, ConfirmPanel, Modal, styles } from "@/components/ui";

/** Runs an async action with busy/error state, so each dialog shows API errors inline. */
const useAction = () => {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const run = async (action: () => Promise<void>) => {
    setBusy(true);
    setError(null);
    try {
      await action();
    } catch (err) {
      setError(err instanceof Error ? err.message : "문제가 발생했습니다");
    } finally {
      setBusy(false);
    }
  };
  return { busy, error, run };
};

const SectionTitle = ({ children }: { children: string }) => (
  <h3 className="mb-2 text-xs font-semibold text-[var(--muted)]">
    {children}
  </h3>
);

type BoardSettingsDialogProps = {
  board: BoardSummary;
  members: Member[];
  currentUser: User;
  onClose: () => void;
  onRenamed: (board: BoardSummary) => void;
  onMembersChanged: (members: Member[]) => void;
  onRemoved: () => void;
  onReset: () => void;
};

export const BoardSettingsDialog = ({
  board,
  members,
  currentUser,
  onClose,
  onRenamed,
  onMembersChanged,
  onRemoved,
  onReset,
}: BoardSettingsDialogProps) => {
  const [name, setName] = useState(board.name);
  const [newMember, setNewMember] = useState("");
  const { busy, error, run } = useAction();

  const handleRename = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!name.trim()) return;
    run(async () => onRenamed(await renameBoard(board.id, name.trim())));
  };

  const handleAddMember = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!newMember.trim()) return;
    run(async () => {
      onMembersChanged(await addMember(board.id, newMember.trim()));
      setNewMember("");
    });
  };

  const handleRemoveMember = (member: Member) =>
    run(async () => {
      await removeMember(board.id, member.id);
      onMembersChanged(members.filter((m) => m.id !== member.id));
    });

  const [pending, setPending] = useState<{ message: string; confirmLabel: string; action: () => Promise<void> } | null>(
    null
  );

  const askReset = () =>
    setPending({
      message: "이 보드의 모든 카드를 사용법 가이드 카드로 바꿀까요? 지금 있는 카드는 사라집니다.",
      confirmLabel: "네, 보드 초기화",
      action: async () => {
        await resetBoard(board.id);
        onReset();
        onClose();
      },
    });

  const askDelete = () =>
    setPending({
      message: `"${board.name}" 보드와 모든 카드를 삭제할까요? 되돌릴 수 없습니다.`,
      confirmLabel: "네, 보드 삭제",
      action: async () => {
        await deleteBoard(board.id);
        onRemoved();
      },
    });

  const askLeave = () =>
    setPending({
      message: `"${board.name}" 보드에서 나갈까요? 소유자가 다시 추가하기 전까지 접근할 수 없습니다.`,
      confirmLabel: "네, 보드 나가기",
      action: async () => {
        await removeMember(board.id, currentUser.id);
        onRemoved();
      },
    });

  return (
    <Modal title="보드 설정" onClose={onClose}>
      <div className="space-y-6">
        {error && (
          <p role="alert" className={styles.error}>
            {error}
          </p>
        )}

        <section>
          <SectionTitle>보드 이름</SectionTitle>
          {board.is_owner ? (
            <form onSubmit={handleRename} className="flex gap-2">
              <input
                value={name}
                onChange={(event) => setName(event.target.value)}
                aria-label="보드 이름"
                maxLength={80}
                className={styles.input}
              />
              <button type="submit" disabled={busy || name.trim() === board.name} className={styles.secondary}>
                이름 변경
              </button>
            </form>
          ) : (
            <p className="text-sm text-[var(--support)]">
              {board.name} <span className="text-[var(--muted)]">- 소유자: {board.owner}</span>
            </p>
          )}
        </section>

        <section>
          <SectionTitle>멤버</SectionTitle>
          <ul className="divide-y divide-[var(--stroke)] rounded-lg border border-[var(--stroke)]">
            {members.map((member) => (
              <li key={member.id} className="flex items-center gap-2 px-3 py-2 text-sm">
                <Avatar name={member.username} />
                <span className="font-semibold text-[var(--support)]">{member.username}</span>
                {member.id === currentUser.id && (
                  <span className="text-xs text-[var(--muted)]">(나)</span>
                )}
                {member.is_owner ? (
                  <span className="ml-auto rounded-full bg-[var(--support)] px-2 py-0.5 text-xs font-semibold text-[var(--base)]">
                    소유자
                  </span>
                ) : (
                  board.is_owner && (
                    <button
                      type="button"
                      onClick={() => handleRemoveMember(member)}
                      disabled={busy}
                      aria-label={`${member.username} 제거`}
                      title="보드에서 제거"
                      className={`${styles.icon} ml-auto h-7 w-7 hover:text-[var(--danger)]`}
                    >
                      <TrashIcon className="h-3.5 w-3.5" />
                    </button>
                  )
                )}
              </li>
            ))}
          </ul>
          {board.is_owner && (
            <form onSubmit={handleAddMember} className="mt-3 flex gap-2">
              <input
                value={newMember}
                onChange={(event) => setNewMember(event.target.value)}
                placeholder="아이디로 멤버 추가"
                aria-label="추가할 아이디"
                className={styles.input}
              />
              <button type="submit" disabled={busy || !newMember.trim()} className={styles.primary}>
                추가
              </button>
            </form>
          )}
        </section>

        <section>
          <SectionTitle>위험 구역</SectionTitle>
          {pending ? (
            <ConfirmPanel
              message={pending.message}
              confirmLabel={pending.confirmLabel}
              busy={busy}
              onConfirm={() => run(pending.action)}
              onCancel={() => setPending(null)}
            />
          ) : (
            <div className="flex flex-wrap gap-2">
              {board.is_owner ? (
                <>
                  <button type="button" onClick={askReset} disabled={busy} className={styles.secondary}>
                    샘플 데이터로 초기화
                  </button>
                  <button type="button" onClick={askDelete} disabled={busy} className={styles.danger}>
                    보드 삭제
                  </button>
                </>
              ) : (
                <button type="button" onClick={askLeave} disabled={busy} className={styles.danger}>
                  보드 나가기
                </button>
              )}
            </div>
          )}
        </section>
      </div>
    </Modal>
  );
};

type PasswordDialogProps = {
  onClose: () => void;
  /** Set when an admin resets someone else's password; no current password is needed then. */
  target?: { id: number; username: string };
};

export const PasswordDialog = ({ onClose, target }: PasswordDialogProps) => {
  const [current, setCurrent] = useState("");
  const [next, setNext] = useState("");
  const [confirm, setConfirm] = useState("");
  const [done, setDone] = useState(false);
  const [mismatch, setMismatch] = useState(false);
  const { busy, error, run } = useAction();

  const handleSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setMismatch(next !== confirm);
    if (next !== confirm) return;
    run(async () => {
      if (target) await resetUserPassword(target.id, next);
      else await changePassword(current, next);
      setDone(true);
    });
  };

  const fields = [
    ...(target
      ? []
      : [{ id: "current-password", label: "현재 비밀번호", value: current, set: setCurrent, auto: "current-password" }]),
    { id: "new-password", label: "새 비밀번호", value: next, set: setNext, auto: "new-password" },
    { id: "confirm-password", label: "새 비밀번호 확인", value: confirm, set: setConfirm, auto: "new-password" },
  ];

  return (
    <Modal
      title={target ? `${target.username} 비밀번호 초기화` : "비밀번호 변경"}
      onClose={onClose}
      dismissOnOutsideClick={false}
    >
      {done ? (
        <div className="space-y-4">
          <p role="status" className="text-sm text-[var(--support)]">
            {target
              ? `${target.username}님은 새 비밀번호로 로그인할 수 있으며, 다른 모든 기기에서 로그아웃되었습니다.`
              : "비밀번호가 변경되었습니다. 다른 기기에서는 로그아웃되었습니다."}
          </p>
          <button type="button" onClick={onClose} className={styles.primary}>
            확인
          </button>
        </div>
      ) : (
        <form onSubmit={handleSubmit} className="space-y-4">
          {(error || mismatch) && (
            <p role="alert" className={styles.error}>
              {mismatch ? "새 비밀번호가 일치하지 않습니다." : error}
            </p>
          )}
          {fields.map((field, index) => (
            <div key={field.id}>
              <label htmlFor={field.id} className={styles.label}>
                {field.label}
              </label>
              <input
                id={field.id}
                type="password"
                value={field.value}
                onChange={(event) => field.set(event.target.value)}
                autoComplete={field.auto}
                autoFocus={index === 0}
                minLength={field.id === "current-password" ? undefined : 8}
                required
                className={styles.input}
              />
            </div>
          ))}
          <div className="flex justify-end gap-2">
            <button type="button" onClick={onClose} className={styles.secondary}>
              취소
            </button>
            <button type="submit" disabled={busy} className={styles.primary}>
              {target ? "비밀번호 초기화" : "비밀번호 변경"}
            </button>
          </div>
        </form>
      )}
    </Modal>
  );
};
