"use client";

import { useCallback, useEffect, useImperativeHandle, useRef, useState, type ReactNode, type Ref } from "react";
import clsx from "clsx";
import {
  DndContext,
  DragOverlay,
  KeyboardSensor,
  MouseSensor,
  TouchSensor,
  useSensor,
  useSensors,
  rectIntersection,
  type Announcements,
  type DragEndEvent,
  type DragStartEvent,
  type UniqueIdentifier,
} from "@dnd-kit/core";
import { sortableKeyboardCoordinates } from "@dnd-kit/sortable";
import { KanbanColumn } from "@/components/KanbanColumn";
import { KanbanCardPreview } from "@/components/KanbanCardPreview";
import { CardModal } from "@/components/CardModal";
import { AIChat } from "@/components/AIChat";
import { createId, moveCard, type BoardData, type Card } from "@/lib/kanban";
import { importCards, type ImportedCard } from "@/lib/cardImport";
import { ApiError, getBoard, saveBoardData, type Board, type Member } from "@/lib/api";

const SAVE_DELAY_MS = 500;
const REFRESH_INTERVAL_MS = 15_000;

export type BoardHandle = {
  /** Saves pending edits now; resolves when every queued save has finished, to false if the last one failed. */
  flush: () => Promise<boolean>;
};

type KanbanBoardProps = {
  boardId: number;
  members: Member[];
  chatOpen: boolean;
  onCloseChat: () => void;
  /** The board was deleted or the user lost access to it. */
  onLost: () => void;
  /** The card open in the editor. It lives in the address, so back and forward open and close cards. */
  openCardId: string | null;
  onOpenCard: (cardId: string | null) => void;
  /** Back and forward buttons for the card editor, which covers the header. */
  navigation?: ReactNode;
  ref?: Ref<BoardHandle>;
};

const isNotFound = (err: unknown) => err instanceof ApiError && err.status === 404;

export const DRAG_INSTRUCTIONS =
  "스페이스 키로 카드를 집고, 방향키로 옮긴 뒤, 스페이스 키로 놓거나 Esc 키로 취소하세요. Enter 키를 누르면 카드를 편집할 수 있습니다.";

/** Screen reader messages that name cards and columns instead of internal ids. */
export const boardAnnouncements = (board: BoardData): Announcements => {
  const cardTitle = (id: UniqueIdentifier) => `"${board.cards[String(id)]?.title ?? "카드"}" 카드`;
  const columnOf = (id: UniqueIdentifier) =>
    board.columns.find((c) => c.id === id || c.cardIds.includes(String(id)));
  /** Where the card is, as a phrase that works before both "위에 있습니다" and "에 놓았습니다". */
  const place = (overId: UniqueIdentifier, activeId: UniqueIdentifier) => {
    const column = columnOf(overId);
    if (!column) return "보드";
    if (column.id === overId) return `"${column.title}" 컬럼`;
    if (overId === activeId) return `"${column.title}" 컬럼의 원래 위치`;
    return `"${column.title}" 컬럼의 ${cardTitle(overId)}`;
  };
  return {
    onDragStart: ({ active }) => `${cardTitle(active.id)}를 집었습니다.`,
    onDragOver: ({ active, over }) =>
      over
        ? `${cardTitle(active.id)}가 ${place(over.id, active.id)} 위에 있습니다.`
        : `${cardTitle(active.id)}가 컬럼 밖에 있습니다.`,
    onDragEnd: ({ active, over }) =>
      over
        ? `${cardTitle(active.id)}를 ${place(over.id, active.id)}에 놓았습니다.`
        : `${cardTitle(active.id)}를 놓았습니다.`,
    onDragCancel: ({ active }) => `${cardTitle(active.id)} 이동을 취소했습니다.`,
  };
};

export const KanbanBoard = ({
  boardId,
  members,
  chatOpen,
  onCloseChat,
  onLost,
  openCardId,
  onOpenCard,
  navigation,
  ref,
}: KanbanBoardProps) => {
  const [board, setBoard] = useState<BoardData | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [saveFailed, setSaveFailed] = useState(false);
  const [activeCardId, setActiveCardId] = useState<string | null>(null);

  // Saves run one at a time against the latest known version; refs avoid stale closures.
  const boardRef = useRef<BoardData | null>(null);
  const versionRef = useRef(0);
  const dirtyRef = useRef(false);
  const queueRef = useRef<Promise<boolean>>(Promise.resolve(true));
  const onLostRef = useRef(onLost);
  useEffect(() => {
    onLostRef.current = onLost;
  });

  const sensors = useSensors(
    useSensor(MouseSensor, {
      activationConstraint: { distance: 6 },
    }),
    // On a touch screen a finger rests on a card for a moment to pick it up, so a swipe still scrolls the board.
    useSensor(TouchSensor, {
      activationConstraint: { delay: 250, tolerance: 8 },
    }),
    // Space picks up and drops; Enter stays free for opening the card editor.
    useSensor(KeyboardSensor, {
      coordinateGetter: sortableKeyboardCoordinates,
      keyboardCodes: { start: ["Space"], cancel: ["Escape"], end: ["Space"] },
    })
  );

  /** Board state that came from the server (load, conflict, AI): shown without being saved back. */
  const applyServerBoard = useCallback((data: BoardData, version: number) => {
    versionRef.current = version;
    dirtyRef.current = false;
    boardRef.current = data;
    setBoard(data);
  }, []);

  /** A user edit: the debounced save picks it up. The ref is updated at once, so a save started now includes it. */
  const updateBoard = (update: (prev: BoardData) => BoardData) => {
    if (!boardRef.current) return;
    dirtyRef.current = true;
    boardRef.current = update(boardRef.current);
    setBoard(boardRef.current);
  };

  const flushSave = useCallback(() => {
    queueRef.current = queueRef.current.then(async () => {
      const data = boardRef.current;
      if (!dirtyRef.current || !data) return true;
      dirtyRef.current = false;
      try {
        const { version } = await saveBoardData(boardId, data, versionRef.current);
        versionRef.current = version;
        setSaveFailed(false);
        return true;
      } catch (err) {
        if (err instanceof ApiError && err.status === 409) {
          const latest = (err.detail as { board: Board }).board;
          applyServerBoard(latest.data, latest.version);
          setNotice("다른 사람이 이 보드를 수정해서 최신 버전을 보여드립니다.");
        } else if (isNotFound(err)) {
          onLostRef.current();
        } else {
          dirtyRef.current = true; // retried with the next edit
          setSaveFailed(true);
        }
        return false;
      }
    });
    return queueRef.current;
  }, [boardId, applyServerBoard]);

  useImperativeHandle(ref, () => ({ flush: flushSave }), [flushSave]);

  useEffect(() => {
    let cancelled = false;
    getBoard(boardId)
      .then((loaded) => {
        if (!cancelled) applyServerBoard(loaded.data, loaded.version);
      })
      .catch((err) => {
        if (cancelled) return;
        if (isNotFound(err)) onLostRef.current();
        else setError(err instanceof Error ? err.message : "보드를 불러오지 못했습니다");
      });
    return () => {
      cancelled = true;
    };
  }, [boardId, applyServerBoard]);

  useEffect(() => {
    boardRef.current = board;
    if (!dirtyRef.current) return;
    const timeoutId = setTimeout(flushSave, SAVE_DELAY_MS);
    return () => clearTimeout(timeoutId);
  }, [board, flushSave]);

  // Save pending edits when switching boards or signing out.
  useEffect(
    () => () => {
      flushSave();
    },
    [flushSave]
  );

  // Pick up changes made by other members while this board sits idle.
  useEffect(() => {
    const refresh = () => {
      if (dirtyRef.current || document.hidden) return;
      getBoard(boardId)
        .then((latest) => {
          if (latest.version > versionRef.current && !dirtyRef.current) {
            applyServerBoard(latest.data, latest.version);
          }
        })
        .catch((err) => {
          if (isNotFound(err)) onLostRef.current();
        });
    };
    // A phone sends visibilitychange, not focus, when a home-screen app comes back on screen.
    window.addEventListener("focus", refresh);
    document.addEventListener("visibilitychange", refresh);
    const intervalId = setInterval(refresh, REFRESH_INTERVAL_MS);
    return () => {
      window.removeEventListener("focus", refresh);
      document.removeEventListener("visibilitychange", refresh);
      clearInterval(intervalId);
    };
  }, [boardId, applyServerBoard]);

  const handleDragStart = (event: DragStartEvent) => {
    setActiveCardId(event.active.id as string);
  };

  const handleDragEnd = (event: DragEndEvent) => {
    const { active, over } = event;
    setActiveCardId(null);

    if (!over || active.id === over.id) {
      return;
    }

    updateBoard((prev) => ({
      ...prev,
      columns: moveCard(prev.columns, active.id as string, over.id as string),
    }));
  };

  const handleRenameColumn = (columnId: string, title: string) => {
    updateBoard((prev) => ({
      ...prev,
      columns: prev.columns.map((column) =>
        column.id === columnId ? { ...column, title } : column
      ),
    }));
  };

  const handleAddCard = (columnId: string, title: string, details: string) => {
    const id = createId("card");
    updateBoard((prev) => ({
      ...prev,
      cards: { ...prev.cards, [id]: { id, title, details } },
      columns: prev.columns.map((column) =>
        column.id === columnId ? { ...column, cardIds: [...column.cardIds, id] } : column
      ),
    }));
  };

  const handleUpdateCard = (card: Card) => {
    if (!boardRef.current?.cards[card.id]) return; // deleted meanwhile (another member, or the AI): do not bring it back
    updateBoard((prev) => ({ ...prev, cards: { ...prev.cards, [card.id]: card } }));
  };

  const handleImportCards = (cards: ImportedCard[]) => {
    let notice = "";
    updateBoard((prev) => {
      const result = importCards(prev, cards, members.map((member) => member.username), () => createId("card"));
      notice = result.notice;
      return result.board;
    });
    return notice;
  };

  const handleDeleteCard = (cardId: string) => {
    updateBoard((prev) => ({
      cards: Object.fromEntries(Object.entries(prev.cards).filter(([id]) => id !== cardId)),
      columns: prev.columns.map((column) => ({
        ...column,
        cardIds: column.cardIds.filter((id) => id !== cardId),
      })),
    }));
  };

  if (error) {
    return (
      <div className="flex flex-1 items-center justify-center text-sm text-[var(--danger)]">
        오류: {error}
      </div>
    );
  }

  if (!board) {
    return (
      <div className="flex flex-1 items-center justify-center text-sm text-[var(--muted)]">
        보드를 불러오는 중...
      </div>
    );
  }

  const activeCard = activeCardId ? board.cards[activeCardId] : null;
  const editingCard = openCardId ? board.cards[openCardId] : null;

  return (
    <>
      <main className="flex min-w-0 flex-1 flex-col">
        {(notice || saveFailed) && (
          <div
            role="status"
            className="mx-3 mt-3 flex items-center justify-between gap-3 sm:mx-6 sm:mt-4 rounded-lg border border-[var(--stroke)] bg-[var(--tint)] px-3 py-2 text-sm text-[var(--support)]"
          >
            <span>
              {saveFailed
                ? "마지막 변경 사항을 저장하지 못했습니다. 다음 수정 때 다시 시도합니다."
                : notice}
            </span>
            {notice && !saveFailed && (
              <button
                type="button"
                onClick={() => setNotice(null)}
                className="font-semibold text-[var(--support)] underline underline-offset-2"
              >
                알림 닫기
              </button>
            )}
          </div>
        )}
        {/* On a phone one column fills the screen and a swipe snaps to the next; not while a card is dragged. */}
        <div
          className={clsx("min-h-0 flex-1 overflow-x-auto overflow-y-hidden", !activeCardId && "snap-x snap-mandatory sm:snap-none")}
          data-testid="board-scroll"
        >
          <DndContext
            sensors={sensors}
            collisionDetection={rectIntersection}
            accessibility={{
              announcements: boardAnnouncements(board),
              screenReaderInstructions: { draggable: DRAG_INSTRUCTIONS },
            }}
            onDragStart={handleDragStart}
            onDragEnd={handleDragEnd}
          >
            <div className="grid h-full min-w-min auto-cols-[85vw] grid-flow-col grid-rows-1 gap-3 p-3 sm:auto-cols-[minmax(14rem,1fr)] sm:gap-4 sm:p-6">
              {board.columns.map((column) => (
                <KanbanColumn
                  key={column.id}
                  column={column}
                  cards={column.cardIds.map((cardId) => board.cards[cardId])}
                  onRename={handleRenameColumn}
                  onAddCard={handleAddCard}
                  onDeleteCard={handleDeleteCard}
                  onOpenCard={onOpenCard}
                />
              ))}
            </div>
            <DragOverlay>
              {activeCard ? <KanbanCardPreview card={activeCard} /> : null}
            </DragOverlay>
          </DndContext>
        </div>
      </main>
      <AIChat
        open={chatOpen}
        onClose={onCloseChat}
        boardId={boardId}
        onBoardUpdate={applyServerBoard}
        onImportCards={handleImportCards}
        columnTitles={board.columns.map((column) => column.title)}
        beforeSend={flushSave}
      />
      {editingCard && (
        <CardModal
          key={editingCard.id}
          card={editingCard}
          cards={board.cards}
          members={members}
          onSave={handleUpdateCard}
          onDelete={() => handleDeleteCard(editingCard.id)}
          onClose={() => onOpenCard(null)}
          onOpenCard={onOpenCard}
          actions={navigation}
        />
      )}
    </>
  );
};
