"use client";

import { useEffect, useState } from "react";
import clsx from "clsx";
import { deleteUser, listUsers, updateUser, type AdminUser, type User } from "@/lib/api";
import { KeyIcon, TrashIcon } from "@/components/icons";
import { PasswordDialog } from "@/components/dialogs";
import { Avatar, ConfirmPanel, Modal, styles } from "@/components/ui";

const formatJoined = (timestamp: string) =>
  // SQLite CURRENT_TIMESTAMP is UTC without a zone marker.
  new Date(`${timestamp.replace(" ", "T")}Z`).toLocaleDateString("ko-KR", {
    year: "numeric",
    month: "long",
    day: "numeric",
  });

export const AdminUsers = ({ currentUser }: { currentUser: User }) => {
  const [users, setUsers] = useState<AdminUser[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [resetting, setResetting] = useState<AdminUser | null>(null);
  const [deleting, setDeleting] = useState<AdminUser | null>(null);

  useEffect(() => {
    listUsers()
      .then(setUsers)
      .catch((err) => setError(err instanceof Error ? err.message : "사용자를 불러오지 못했습니다"));
  }, []);

  const handleUpdate = async (user: AdminUser, changes: { role?: User["role"]; is_active?: boolean }) => {
    setError(null);
    try {
      const updated = await updateUser(user.id, changes);
      setUsers((list) => list && list.map((u) => (u.id === user.id ? { ...u, ...updated } : u)));
    } catch (err) {
      setError(err instanceof Error ? err.message : "변경하지 못했습니다");
    }
  };

  const handleDelete = async (user: AdminUser) => {
    setDeleting(null);
    setError(null);
    try {
      await deleteUser(user.id);
      setUsers((list) => list && list.filter((u) => u.id !== user.id));
    } catch (err) {
      setError(err instanceof Error ? err.message : "삭제하지 못했습니다");
    }
  };


  return (
    <main className="min-w-0 flex-1 overflow-y-auto p-3 sm:p-6" data-testid="admin-users">
      <div className="mx-auto max-w-5xl">
        <div className="mb-4 flex items-end justify-between gap-4">
          <div>
            <h2 className="font-display text-xl font-semibold text-[var(--support)]">사용자</h2>
            <p className="text-sm text-[var(--muted)]">
              역할과 접근 권한을 관리합니다. 비활성화된 사용자는 로그아웃되며 다시 로그인할 수 없습니다.
            </p>
          </div>
          {users && (
            <span className="text-sm text-[var(--muted)]">
              {users.length}개 계정
            </span>
          )}
        </div>

        {error && (
          <p role="alert" className={`${styles.error} mb-4`}>
            {error}
          </p>
        )}

        {!users ? (
          !error && <p className="text-sm text-[var(--muted)]">사용자를 불러오는 중...</p>
        ) : (
          <div className="overflow-x-auto rounded-2xl border border-[var(--stroke)] bg-[var(--base)]">
            <table className="w-full min-w-[640px] text-left text-sm">
              <thead className="border-b border-[var(--stroke)] text-xs text-[var(--muted)]">
                <tr>
                  <th className="px-4 py-3 font-semibold">사용자</th>
                  <th className="px-4 py-3 font-semibold">역할</th>
                  <th className="px-4 py-3 font-semibold">상태</th>
                  <th className="px-4 py-3 font-semibold">보드</th>
                  <th className="px-4 py-3 font-semibold">가입일</th>
                  <th className="px-4 py-3">
                    <span className="sr-only">작업</span>
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--stroke)]">
                {users.map((user) => {
                  const isSelf = user.id === currentUser.id;
                  return (
                    <tr key={user.id} data-testid={`user-row-${user.username}`}>
                      <td className="px-4 py-3">
                        <div className="flex items-center gap-2">
                          <Avatar name={user.username} />
                          <span className="font-semibold text-[var(--support)]">{user.username}</span>
                          {isSelf && <span className="text-xs text-[var(--muted)]">(나)</span>}
                        </div>
                      </td>
                      <td className="px-4 py-3">
                        <select
                          value={user.role}
                          onChange={(event) =>
                            handleUpdate(user, { role: event.target.value as User["role"] })
                          }
                          disabled={isSelf}
                          aria-label={`${user.username}의 역할`}
                          className="rounded-lg border border-[var(--stroke)] bg-[var(--base)] px-2 py-1 text-sm disabled:opacity-60"
                        >
                          <option value="member">멤버</option>
                          <option value="admin">관리자</option>
                        </select>
                      </td>
                      <td className="px-4 py-3">
                        <div className="flex items-center gap-2">
                          <span
                            className={clsx(
                              "rounded-full px-2 py-0.5 text-xs font-semibold",
                              user.is_active ? "border border-[var(--support)] text-[var(--support)]" : "bg-[var(--tint)] text-[var(--muted)]"
                            )}
                          >
                            {user.is_active ? "활성" : "비활성"}
                          </span>
                          {!isSelf && (
                            <button
                              type="button"
                              onClick={() => handleUpdate(user, { is_active: !user.is_active })}
                              aria-label={`${user.username} ${user.is_active ? "비활성화" : "활성화"}`}
                              className="text-xs font-semibold text-[var(--support)] underline underline-offset-2"
                            >
                              {user.is_active ? "비활성화" : "활성화"}
                            </button>
                          )}
                        </div>
                      </td>
                      <td className="px-4 py-3 tabular-nums text-[var(--support)]">{user.board_count}</td>
                      <td className="px-4 py-3 text-[var(--muted)]">{formatJoined(user.created_at)}</td>
                      <td className="px-4 py-3">
                        {!isSelf && (
                          <div className="flex justify-end gap-1">
                            <button
                              type="button"
                              onClick={() => setResetting(user)}
                              aria-label={`${user.username} 비밀번호 초기화`}
                              title="비밀번호 초기화"
                              className={styles.icon}
                            >
                              <KeyIcon />
                            </button>
                            <button
                              type="button"
                              onClick={() => setDeleting(user)}
                              aria-label={`${user.username} 사용자 삭제`}
                              title="사용자 삭제"
                              className={`${styles.icon} hover:text-[var(--danger)]`}
                            >
                              <TrashIcon />
                            </button>
                          </div>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>
      {resetting && <PasswordDialog target={resetting} onClose={() => setResetting(null)} />}
      {deleting && (
        <Modal title={`${deleting.username} 삭제`} onClose={() => setDeleting(null)}>
          <ConfirmPanel
            message={`${deleting.username} 사용자와 그가 소유한 모든 보드를 삭제할까요? 되돌릴 수 없습니다.`}
            confirmLabel="네, 사용자 삭제"
            onConfirm={() => handleDelete(deleting)}
            onCancel={() => setDeleting(null)}
          />
        </Modal>
      )}
    </main>
  );
};
