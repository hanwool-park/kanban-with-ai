"use client";

import { useEffect, useRef, useState } from "react";
import {
  getAISettings,
  sendChatMessage,
  type AISettings,
  type BoardData,
  type ChatMessage,
} from "@/lib/api";
import { FAQ_ITEMS, LIMITS, SUGGESTION_COUNT, detectUnsupported, type FaqItem } from "@/lib/aiHelp";
import { buildCardPrompt, parseCardBlocks, type ImportedCard } from "@/lib/cardImport";
import { todayIso } from "@/lib/kanban";
import { Markdown } from "@/components/Markdown";
import { AISettingsDialog } from "@/components/AISettingsDialog";
import { CloseIcon, GearIcon, HelpIcon, InfoIcon, SendIcon } from "@/components/icons";
import { styles } from "@/components/ui";

/** What the chat shows. Notices and blocked requests are for the user only and are never sent back as history. */
type DisplayMessage =
  | (ChatMessage & { local?: boolean })
  | { role: "notice"; content: string }
  /** Quick requests offered after a declined one, so the user sees what does work. */
  | { role: "suggest" };

/** The server takes at most this many earlier messages (each up to 10,000 characters). */
const MAX_HISTORY = 20;

type AIChatProps = {
  open: boolean;
  onClose: () => void;
  boardId: number;
  onBoardUpdate: (board: BoardData, version: number) => void;
  /** Puts cards pasted from a free AI on the board and returns what to tell the user (lib/cardImport). */
  onImportCards?: (cards: ImportedCard[]) => string;
  /** The board's columns, named in the prompt for a free AI. */
  columnTitles?: string[];
  /** Runs before each request, e.g. to save pending edits so the assistant sees them. */
  beforeSend?: () => Promise<unknown>;
};

const headerButton =
  "flex h-9 w-9 items-center justify-center rounded-lg text-[var(--muted)] transition hover:bg-[var(--tint)] hover:text-[var(--support)]";

const Notice = ({ children }: { children: string }) => (
  <div
    data-testid="ai-notice"
    className="flex gap-2 self-stretch rounded-xl border border-[var(--stroke)] bg-[var(--base)] px-3 py-2.5 text-sm leading-6 text-[var(--support)]"
  >
    <InfoIcon className="mt-1 h-4 w-4 shrink-0 text-[var(--muted)]" />
    <span>{children}</span>
  </div>
);

const FaqChip = ({ item, onPick }: { item: FaqItem; onPick: (item: FaqItem) => void }) => (
  <button
    type="button"
    onClick={() => onPick(item)}
    className="rounded-full border border-[var(--stroke)] px-3 py-1.5 text-sm font-medium text-[var(--support)] transition hover:border-[var(--support)] hover:bg-[var(--tint)]"
  >
    {item.label}
  </button>
);

const Suggestions = ({ onPick }: { onPick: (item: FaqItem) => void }) => (
  <div data-testid="ai-suggestions" className="self-stretch">
    <p className="mb-1.5 text-xs font-semibold text-[var(--muted)]">대신 이런 요청을 할 수 있어요</p>
    <div className="flex flex-wrap gap-1.5">
      {FAQ_ITEMS.slice(0, SUGGESTION_COUNT).map((item) => (
        <FaqChip key={item.label} item={item} onPick={onPick} />
      ))}
    </div>
  </div>
);

/** The clipboard API first; a plain-http page (the office network) has none, so then the older copy command. */
const copyText = async (text: string) => {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    const box = document.createElement("textarea");
    box.value = text;
    box.readOnly = true;
    box.style.position = "fixed";
    box.style.opacity = "0";
    document.body.appendChild(box);
    box.select();
    box.setSelectionRange(0, text.length); // iOS selects only this way
    try {
      return document.execCommand("copy");
    } catch {
      return false;
    } finally {
      box.remove();
    }
  }
};

/** Without an API key a free AI writes the cards from this prompt, and its answer is pasted back here (lib/cardImport). */
const PromptCardsGuide = ({ open, columnTitles }: { open: boolean; columnTitles: string[] }) => {
  const prompt = buildCardPrompt(columnTitles, todayIso());
  const [copied, setCopied] = useState<boolean | null>(null);
  return (
    <details open={open} data-testid="prompt-cards" className="rounded-xl border border-[var(--stroke)] p-3">
      <summary className="cursor-pointer text-sm font-semibold text-[var(--support)]">API 키 없이 무료 AI로 카드 만들기</summary>
      <ol className="mt-2 list-decimal space-y-1 pl-5 text-sm leading-6 text-[var(--muted)]">
        <li>아래 프롬프트를 복사합니다.</li>
        <li>ChatGPT, Claude, Gemini 무료 버전에 붙여 넣고, 맨 아래에 대화 내용이나 주요 내용을 넣어 보냅니다.</li>
        <li>AI가 준 답(코드 블록)을 복사해 이 채팅창에 붙여 넣고 보내면 카드가 만들어져요.</li>
      </ol>
      <textarea
        readOnly
        value={prompt}
        rows={6}
        aria-label="무료 AI에 붙여 넣을 프롬프트"
        onFocus={(event) => event.currentTarget.select()}
        className="mt-2 w-full resize-y rounded-lg border border-[var(--stroke)] bg-[var(--tint)] px-2.5 py-2 font-mono text-xs leading-5 text-[var(--support)] outline-none"
      />
      <div className="mt-2 flex items-center gap-2">
        <button type="button" onClick={async () => setCopied(await copyText(prompt))} className={styles.secondary}>
          프롬프트 복사
        </button>
        <span role="status" className="text-xs leading-5 text-[var(--muted)]">
          {copied === true && "복사했어요"}
          {copied === false && "브라우저가 복사를 막았어요. 위 글을 길게 누르거나 끌어서 직접 복사해 주세요."}
        </span>
      </div>
      <p className="mt-2 text-xs leading-5 text-[var(--muted)]">
        무료 AI에 넣은 내용은 그 회사로 전송돼요. 회사 기밀과 개인정보는 빼고 넣으세요.
      </p>
    </details>
  );
};

type ChatHelpProps = { onPick: (item: FaqItem) => void; noAi: boolean; columnTitles: string[] };

const ChatHelp = ({ onPick, noAi, columnTitles }: ChatHelpProps) => (
  <div className="space-y-5" data-testid="ai-help">
    <PromptCardsGuide open={noAi} columnTitles={columnTitles} />
    <p className="text-sm leading-6 text-[var(--muted)]">
      카드를 만들고, 옮기고, 수정해 달라고 요청해 보세요. 아래 자주 쓰는 요청을 눌러 시작할 수 있습니다.
    </p>
    <section>
      <h3 className="mb-2 text-xs font-semibold text-[var(--muted)]">자주 쓰는 요청</h3>
      <div className="flex flex-wrap gap-2">
        {FAQ_ITEMS.map((item) => (
          <FaqChip key={item.label} item={item} onPick={onPick} />
        ))}
      </div>
    </section>
    <section>
      <h3 className="mb-2 text-xs font-semibold text-[var(--muted)]">AI로 할 수 없는 일</h3>
      <ul className="space-y-2.5">
        {LIMITS.map((limit) => (
          <li key={limit.title} className="text-sm leading-6">
            <span className="font-semibold text-[var(--support)]">{limit.title}</span>
            <span className="text-[var(--muted)]"> - {limit.guidance}</span>
          </li>
        ))}
      </ul>
    </section>
  </div>
);

// Stays mounted while closed so the conversation survives closing the panel.
export const AIChat = ({
  open,
  onClose,
  boardId,
  onBoardUpdate,
  beforeSend,
  onImportCards,
  columnTitles = ["Backlog", "To-do", "In progress", "Done"],
}: AIChatProps) => {
  const [messages, setMessages] = useState<DisplayMessage[]>([]);
  const [input, setInput] = useState("");
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [showHelp, setShowHelp] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [aiInfo, setAiInfo] = useState<AISettings | null>(null);
  const bottomRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLTextAreaElement>(null);

  useEffect(() => {
    if (!open) return;
    getAISettings()
      .then(setAiInfo)
      .catch(() => setAiInfo(null));
  }, [open]);

  const scrollToBottom = () => {
    bottomRef.current?.scrollIntoView?.({ behavior: "smooth" });
  };

  const send = async (text: string) => {
    if (!text || sending) return;
    setError(null);
    setShowHelp(false);

    // Cards a free AI wrote from the prompt in the help are made here: no AI request, no API key needed.
    const imported = onImportCards ? parseCardBlocks(text) : [];
    if (onImportCards && imported.length) {
      const notice = onImportCards(imported); // not inside the updater below: React may run that twice
      setMessages((prev) => [...prev, { role: "user", content: text, local: true }, { role: "notice", content: notice }]);
      setInput("");
      return;
    }

    // Things the assistant cannot do get an explanation straight away, without spending an AI request.
    const unsupported = detectUnsupported(text);
    if (unsupported) {
      setMessages((prev) => [
        ...prev,
        { role: "user", content: text, local: true },
        { role: "notice", content: unsupported },
        { role: "suggest" },
      ]);
      setInput("");
      return;
    }

    const history = messages
      .filter((message): message is ChatMessage & { local?: boolean } =>
        (message.role === "user" || message.role === "assistant") && !message.local
      )
      .slice(-MAX_HISTORY)
      .map(({ role, content }) => ({ role, content: content.slice(0, 10000) }));
    setMessages((prev) => [...prev, { role: "user", content: text }]);
    setInput("");
    setSending(true);

    try {
      await beforeSend?.();
      const result = await sendChatMessage(boardId, text, history);
      setMessages((prev) => [
        ...prev,
        { role: "assistant", content: result.response },
        ...(result.notices ?? []).map((notice) => ({ role: "notice" as const, content: notice })),
        ...(result.out_of_scope ? [{ role: "suggest" as const }] : []),
      ]);
      if (result.board_update) {
        onBoardUpdate(result.board_update, result.version);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "AI 응답을 받지 못했습니다");
    } finally {
      setSending(false);
      scrollToBottom();
    }
  };

  const pickFaq = (item: FaqItem) => {
    if (item.mode === "send") {
      send(item.prompt);
      return;
    }
    setInput(item.prompt);
    setShowHelp(false);
    inputRef.current?.focus();
  };

  if (!open) return null;

  const helpVisible = showHelp || messages.length === 0;
  const modelLabel =
    aiInfo === null
      ? null
      : aiInfo.source === "none"
        ? "AI가 설정되지 않았습니다"
        : `모델: ${aiInfo.model}`;

  return (
    <aside
      data-testid="ai-chat"
      aria-label="AI 채팅"
      className="fixed inset-0 z-50 flex flex-col bg-[var(--base)] md:static md:z-auto md:w-[22rem] md:shrink-0 md:border-l md:border-[var(--stroke)]"
    >
      <div className="flex items-center justify-between gap-2 border-b border-[var(--stroke)] px-5 py-3">
        <div className="min-w-0">
          <p className="text-xs font-semibold text-[var(--muted)]">어시스턴트</p>
          <h2 className="font-display text-base font-semibold text-[var(--support)]">AI 채팅</h2>
          {modelLabel && (
            <p className="truncate text-xs text-[var(--muted)]" data-testid="ai-model" title={modelLabel}>
              {modelLabel}
            </p>
          )}
        </div>
        <div className="flex shrink-0 items-center">
          <button
            type="button"
            onClick={() => setShowHelp((value) => !value)}
            aria-label="도움말"
            aria-pressed={helpVisible}
            title="자주 쓰는 요청과 할 수 없는 일"
            className={headerButton}
          >
            <HelpIcon />
          </button>
          <button
            type="button"
            onClick={() => setSettingsOpen(true)}
            aria-label="AI 설정"
            title="AI 모델과 API 키 설정"
            className={headerButton}
          >
            <GearIcon />
          </button>
          <button type="button" onClick={onClose} aria-label="AI 채팅 닫기" title="닫기" className={headerButton}>
            <CloseIcon />
          </button>
        </div>
      </div>

      <div className="min-h-0 flex-1 overflow-y-auto px-5 py-4">
        {helpVisible ? (
          <ChatHelp onPick={pickFaq} noAi={aiInfo?.source === "none"} columnTitles={columnTitles} />
        ) : (
          <div className="flex flex-col gap-3">
            {messages.map((message, index) =>
              message.role === "suggest" ? (
                <Suggestions key={index} onPick={pickFaq} />
              ) : message.role === "notice" ? (
                <Notice key={index}>{message.content}</Notice>
              ) : (
                <div
                  key={index}
                  className={`max-w-[85%] rounded-2xl px-4 py-3 text-sm leading-6 ${
                    message.role === "user"
                      ? "self-end bg-[var(--support)] text-[var(--base)]"
                      : "self-start border border-[var(--stroke)] bg-[var(--tint)] text-[var(--support)]"
                  }`}
                >
                  {message.role === "assistant" ? (
                    <Markdown source={message.content} />
                  ) : (
                    <span className="whitespace-pre-wrap break-words">{message.content}</span>
                  )}
                </div>
              )
            )}
            {sending && (
              <div className="self-start rounded-2xl border border-[var(--stroke)] bg-[var(--tint)] px-4 py-3 text-sm text-[var(--muted)]">
                생각 중...
              </div>
            )}
            {error && (
              <div className="self-start rounded-2xl border border-[var(--danger)]/30 bg-[var(--danger)]/10 px-4 py-3 text-sm text-[var(--danger)]">
                {error}
              </div>
            )}
            <div ref={bottomRef} />
          </div>
        )}
        {helpVisible && messages.length === 0 && error && (
          <div className="mt-4 rounded-2xl border border-[var(--danger)]/30 bg-[var(--danger)]/10 px-4 py-3 text-sm text-[var(--danger)]">
            {error}
          </div>
        )}
      </div>

      <div className="border-t border-[var(--stroke)] p-3">
        <div className="flex items-end gap-2 rounded-2xl border border-[var(--stroke)] bg-[var(--tint)] p-2 transition focus-within:border-[var(--support)]">
          <textarea
            ref={inputRef}
            value={input}
            onChange={(e) => setInput(e.target.value)}
            onKeyDown={(e) => {
              // Korean (and other IME) input commits a syllable on Enter; sending then would cut the sentence short.
              if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
                e.preventDefault();
                send(input.trim());
              }
            }}
            maxLength={2000}
            placeholder="어시스턴트에게 물어보세요..."
            rows={2}
            className="flex-1 resize-none bg-transparent px-2 py-1 text-sm text-[var(--support)] outline-none placeholder:text-[var(--muted)]"
          />
          <button
            type="button"
            onClick={() => send(input.trim())}
            disabled={sending || !input.trim()}
            aria-label="보내기"
            title="보내기"
            className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-[var(--accent)] text-[var(--base)] transition hover:brightness-125 disabled:opacity-40"
          >
            <SendIcon />
          </button>
        </div>
      </div>

      {settingsOpen && (
        <AISettingsDialog onClose={() => setSettingsOpen(false)} onChanged={setAiInfo} />
      )}
    </aside>
  );
};
