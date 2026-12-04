"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import clsx from "clsx";
import { KanbanBoard, type BoardHandle } from "@/components/KanbanBoard";
import { BoardSwitcher } from "@/components/BoardSwitcher";
import { AdminUsers } from "@/components/AdminUsers";
import { SettingsDialog } from "@/components/SettingsDialog";
import { BoardSettingsDialog, PasswordDialog } from "@/components/dialogs";
import { ChatIcon, CheckIcon, SaveIcon, SettingsIcon, ShieldIcon } from "@/components/icons";
import { Avatar, HistoryButtons, styles } from "@/components/ui";
import {
  createBoard,
  listBoards,
  listMembers,
  type BoardSummary,
  type Member,
  type User,
} from "@/lib/api";
import { useRoute } from "@/lib/route";

const LAST_BOARD_KEY = "kanvas_last_board";
const LOST_BOARD_NOTICE = "이 보드가 삭제되었거나 더 이상 접근할 수 없습니다.";
const SAVE_LABELS = { idle: "저장", saving: "저장 중", saved: "저장됨", failed: "저장 안 됨" } as const;

/** The board to show when the address names none you can open: the one used last, or the first. */
const fallbackBoard = (boards: BoardSummary[]) => {
  const stored = Number(window.localStorage.getItem(LAST_BOARD_KEY));
  return boards.some((board) => board.id === stored) ? stored : boards[0]?.id ?? null;
};

type WorkspaceProps = {
  user: User;
  onLogout: () => void;
};

export const Workspace = ({ user, onLogout }: WorkspaceProps) => {
  const { route, navigate, canGoBack, canGoForward } = useRoute();
  const [boards, setBoards] = useState<BoardSummary[] | null>(null);
  // Members are tagged with their board so a switch never shows the previous board's list.
  const [membersState, setMembersState] = useState<{ boardId: number | null; list: Member[] }>({
    boardId: null,
    list: [],
  });
  const [chatOpen, setChatOpen] = useState(false);
  const [boardSettingsOpen, setBoardSettingsOpen] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [passwordOpen, setPasswordOpen] = useState(false);
  const [saveState, setSaveState] = useState<keyof typeof SAVE_LABELS>("idle");
  const [reloadKey, setReloadKey] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const boardHandle = useRef<BoardHandle>(null);

  const isAdmin = user.role === "admin";
  const view = route.users && isAdmin ? "users" : "board";
  const boardId = route.board;
  const currentBoard = boards?.find((board) => board.id === boardId) ?? null;
  const members = membersState.boardId === boardId ? membersState.list : [];
  const setMembers = (list: Member[]) => setMembersState({ boardId, list });

  const selectBoard = (id: number | null) => {
    setNotice(null);
    navigate({ board: id, card: null, users: false });
  };

  useEffect(() => {
    listBoards()
      .then(setBoards)
      .catch((err) => setError(err instanceof Error ? err.message : "보드 목록을 불러오지 못했습니다"));
  }, []);

  // An address without a board you can open (first visit, a deleted board, someone else's link): show a fallback.
  useEffect(() => {
    if (!boards || view === "users" || currentBoard) return;
    navigate({ board: fallbackBoard(boards), card: null, users: false }, { replace: true });
  }, [boards, view, currentBoard, navigate]);

  useEffect(() => {
    if (currentBoard) window.localStorage.setItem(LAST_BOARD_KEY, String(currentBoard.id));
  }, [currentBoard]);

  useEffect(() => {
    if (boardId === null) return;
    let stale = false; // a slow answer for a board we already left must not win
    listMembers(boardId)
      .then((list) => !stale && setMembersState({ boardId, list }))
      .catch(() => !stale && setMembersState({ boardId, list: [] }));
    return () => {
      stale = true;
    };
  }, [boardId]);

  // Keep the board list current: boards shared with you appear, removed ones disappear.
  useEffect(() => {
    const refresh = () => {
      if (document.hidden) return;
      listBoards()
        .then((list) => {
          setBoards(list);
          if (boardId !== null && !list.some((board) => board.id === boardId)) setNotice(LOST_BOARD_NOTICE);
        })
        .catch(() => {});
    };
    window.addEventListener("focus", refresh);
    document.addEventListener("visibilitychange", refresh); // a home-screen app coming back on screen
    return () => {
      window.removeEventListener("focus", refresh);
      document.removeEventListener("visibilitychange", refresh);
    };
  }, [boardId]);

  const handleCreateBoard = async (name: string) => {
    const created = await createBoard(name);
    setBoards((list) => [...(list ?? []), created]);
    selectBoard(created.id);
  };

  const dropCurrentBoard = (message: string | null) => {
    const remaining = (boards ?? []).filter((board) => board.id !== boardId);
    setBoards(remaining);
    setBoardSettingsOpen(false);
    navigate({ board: remaining[0]?.id ?? null, card: null, users: false }, { replace: true });
    setNotice(message);
  };

  /** The logo returns to the board screen, for example from the admin Users screen. */
  const goHome = () => {
    setNotice(null);
    navigate({ board: boardId, card: null, users: false });
  };

  const handleSave = useCallback(async () => {
    if (!boardHandle.current) return;
    setSaveState("saving");
    setSaveState((await boardHandle.current.flush()) ? "saved" : "failed");
  }, []);

  useEffect(() => {
    if (saveState === "idle" || saveState === "saving") return;
    const timeoutId = setTimeout(() => setSaveState("idle"), 2000);
    return () => clearTimeout(timeoutId);
  }, [saveState]);

  // Cmd/Ctrl+S saves the board instead of opening the browser's "Save page" dialog.
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (!(event.metaKey || event.ctrlKey) || event.key.toLowerCase() !== "s") return;
      event.preventDefault();
      handleSave();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [handleSave]);

  const handleSignOut = async () => {
    await boardHandle.current?.flush(); // pending edits need the session that is about to end
    onLogout();
  };

  const showBoardTools = view === "board" && currentBoard !== null;

  return (
    <div className="relative flex h-dvh flex-col overflow-hidden">
      <header className="relative z-20 flex items-center gap-1 border-b border-[var(--stroke)] bg-[var(--base)] px-2 py-2 sm:gap-2 sm:px-6 sm:py-2.5">
        <h1 className="shrink-0">
          <button
            type="button"
            onClick={goHome}
            title="메인 화면으로"
            aria-label="Kanvas Studio 메인 화면으로"
            data-testid="home-link"
            className="flex items-center gap-2 rounded-lg px-1 py-1 transition hover:bg-[var(--tint)]"
          >
            <span className="h-8 w-1.5 shrink-0 rounded-full bg-[var(--support)]" />
            <span className="mr-1 hidden font-display text-lg font-bold text-[var(--support)] lg:inline">
              <span className="text-[var(--accent)]">Kanvas</span> Studio
            </span>
          </button>
        </h1>

        <HistoryButtons canGoBack={canGoBack} canGoForward={canGoForward} />

        {boards && (
          <BoardSwitcher
            boards={boards}
            currentId={view === "board" ? boardId : null}
            onSelect={selectBoard}
            onCreate={handleCreateBoard}
          />
        )}

        {showBoardTools && (
          <>
            <div className="hidden items-center -space-x-1.5 sm:flex" title={members.map((m) => m.username).join(", ")}>
              {members.slice(0, 4).map((member) => (
                <Avatar key={member.id} name={member.username} className="ring-2 ring-[var(--base)]" />
              ))}
              {members.length > 4 && (
                <span className="flex h-7 w-7 items-center justify-center rounded-full bg-[var(--tint)] text-[11px] font-semibold text-[var(--muted)] ring-2 ring-[var(--base)]">
                  +{members.length - 4}
                </span>
              )}
            </div>
            <button
              type="button"
              onClick={() => setBoardSettingsOpen(true)}
              aria-label="보드 설정"
              title="보드 설정 및 멤버"
              className={styles.icon}
            >
              <SettingsIcon />
            </button>
          </>
        )}

        <div className="ml-auto flex shrink-0 items-center gap-1">
          {showBoardTools && (
            <button
              type="button"
              onClick={handleSave}
              disabled={saveState === "saving"}
              aria-label="저장"
              title="지금 저장 (Ctrl+S, ⌘S)"
              className="flex h-9 items-center gap-1.5 rounded-lg px-2 text-sm font-semibold text-[var(--muted)] transition hover:bg-[var(--tint)] hover:text-[var(--support)]"
            >
              {saveState === "saved" ? <CheckIcon /> : <SaveIcon />}
              <span className="hidden sm:inline">{SAVE_LABELS[saveState]}</span>
              <span role="status" className="sr-only">
                {saveState === "saved" ? "저장했습니다" : saveState === "failed" ? "저장하지 못했습니다" : ""}
              </span>
            </button>
          )}
          {showBoardTools && (
            <button
              type="button"
              onClick={() => setChatOpen((open) => !open)}
              aria-label={chatOpen ? "AI 채팅 닫기" : "AI 채팅 열기"}
              aria-expanded={chatOpen}
              data-testid="ai-chat-toggle"
              className={clsx(
                "flex items-center gap-2 rounded-lg px-3 py-2 text-sm font-semibold transition sm:mr-1",
                chatOpen
                  ? "bg-[var(--tint)] text-[var(--support)]"
                  : "bg-[var(--accent)] text-[var(--base)] hover:brightness-125"
              )}
            >
              <ChatIcon />
              <span className="hidden sm:inline">AI 채팅</span>
            </button>
          )}
          {isAdmin && (
            <button
              type="button"
              onClick={() => navigate({ board: boardId, card: null, users: view !== "users" })}
              aria-pressed={view === "users"}
              aria-label="사용자 관리"
              className={clsx(
                "hidden items-center gap-1.5 rounded-lg px-2.5 py-2 text-sm font-semibold transition md:flex",
                view === "users"
                  ? "bg-[var(--support)] text-[var(--base)]"
                  : "text-[var(--muted)] hover:bg-[var(--tint)] hover:text-[var(--support)]"
              )}
            >
              <ShieldIcon />
              <span>사용자</span>
            </button>
          )}
          <button
            type="button"
            onClick={() => setSettingsOpen(true)}
            title={`${user.username}님으로 로그인됨 - 설정`}
            aria-label="설정"
            className="flex items-center gap-2 rounded-lg px-1.5 py-1 text-sm transition hover:bg-[var(--tint)] sm:px-2"
          >
            <Avatar name={user.username} />
            <span className="hidden font-semibold text-[var(--support)] md:inline">{user.username}</span>
          </button>
        </div>
      </header>

      {notice && (
        <div
          role="status"
          className="relative z-10 flex items-center justify-between gap-3 border-b border-[var(--stroke)] bg-[var(--tint)] px-4 py-2 text-sm text-[var(--support)] sm:px-6"
        >
          <span>{notice}</span>
          <button
            type="button"
            onClick={() => setNotice(null)}
            className="shrink-0 font-semibold text-[var(--support)] underline underline-offset-2"
          >
            알림 닫기
          </button>
        </div>
      )}

      <div className="relative flex min-h-0 flex-1">
        {error ? (
          <div className="flex flex-1 items-center justify-center text-sm text-[var(--danger)]">오류: {error}</div>
        ) : view === "users" ? (
          <AdminUsers currentUser={user} />
        ) : !boards ? (
          <div className="flex flex-1 items-center justify-center text-sm text-[var(--muted)]">
            보드 목록을 불러오는 중...
          </div>
        ) : currentBoard ? (
          <KanbanBoard
            key={`${currentBoard.id}-${reloadKey}`}
            ref={boardHandle}
            onLost={() => dropCurrentBoard(LOST_BOARD_NOTICE)}
            boardId={currentBoard.id}
            members={members}
            chatOpen={chatOpen}
            onCloseChat={() => setChatOpen(false)}
            openCardId={route.card}
            onOpenCard={(card) => navigate({ board: currentBoard.id, card, users: false })}
            navigation={<HistoryButtons canGoBack={canGoBack} canGoForward={canGoForward} />}
          />
        ) : boards.length === 0 ? (
          <div className="flex flex-1 flex-col items-center justify-center gap-2 text-center">
            <p className="font-display text-lg font-semibold text-[var(--support)]">보드가 없습니다</p>
            <p className="text-sm text-[var(--muted)]">
              왼쪽 위 보드 메뉴에서 새 보드를 만드세요.
            </p>
          </div>
        ) : null}
      </div>

      {boardSettingsOpen && currentBoard && (
        <BoardSettingsDialog
          board={currentBoard}
          members={members}
          currentUser={user}
          onClose={() => setBoardSettingsOpen(false)}
          onRenamed={(renamed) =>
            setBoards((list) => list && list.map((b) => (b.id === renamed.id ? { ...b, ...renamed } : b)))
          }
          onMembersChanged={setMembers}
          onRemoved={() => dropCurrentBoard(null)}
          onReset={() => setReloadKey((key) => key + 1)}
        />
      )}
      {settingsOpen && (
        <SettingsDialog
          user={user}
          onClose={() => setSettingsOpen(false)}
          onChangePassword={() => {
            setSettingsOpen(false);
            setPasswordOpen(true);
          }}
          onManageUsers={() => {
            setSettingsOpen(false);
            navigate({ board: boardId, card: null, users: true });
          }}
          onSignOut={handleSignOut}
        />
      )}
      {passwordOpen && <PasswordDialog onClose={() => setPasswordOpen(false)} />}
    </div>
  );
};
