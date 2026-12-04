"use client";

import { memo, type ComponentProps, type MouseEvent } from "react";
import ReactMarkdown, { type Components } from "react-markdown";
import remarkGfm from "remark-gfm";
import clsx from "clsx";

/**
 * Card details and AI answers: Markdown (GitHub flavor) plus the Obsidian extras people use most -
 * ==highlight==, [[card links]], #tags, > [!callouts] and %%comments%%. Raw HTML is shown as text and
 * unsafe link protocols are dropped (react-markdown defaults), so user text can never run script.
 */

/** The parts of a Markdown syntax tree node this file reads or writes. */
type MdNode = {
  type: string;
  value?: string;
  checked?: boolean | null;
  children?: MdNode[];
  position?: { start: { offset?: number } };
  data?: { hName?: string; hProperties?: Record<string, unknown> };
};

type ObsidianOptions = {
  interactive: boolean;
  /** Card id for a [[link]] target; links to a title that is not on the board look unresolved. */
  resolveCard?: (title: string) => string | undefined;
};

const text = (value: string): MdNode => ({ type: "text", value });

/** A node that becomes the given HTML element. */
const element = (hName: string, hProperties: Record<string, unknown>, children: MdNode[]): MdNode => ({
  type: "obsidian",
  data: { hName, hProperties },
  children,
});

// %%comment%%  |  ==highlight==  |  ![[embed]] / [[link]]  |  #tag (after a space; not only digits, like Obsidian)
export const INLINE =
  /%%[\s\S]*?%%|==(?!\s)([^=\n]+?)(?<!\s)==|(!?)\[\[([^[\]\n]+)\]\]|(?<![^\s(])#([\p{L}\p{N}_/-]*[\p{L}_/-][\p{L}\p{N}_/-]*)/gu;

const wikiLink = (embed: boolean, inner: string, options: ObsidianOptions): MdNode => {
  const [target, alias] = inner.split("|");
  const [page, heading] = target.split("#").map((part) => part.trim());
  const label = alias?.trim() || [page, heading].filter(Boolean).join(" > ");
  if (embed) {
    return element("span", { className: ["md-embed"], title: "Kanvas Studio는 파일 첨부를 지원하지 않습니다" }, [text(label)]);
  }
  const cardId = options.resolveCard?.(page);
  if (cardId && options.interactive) {
    return element("button", { type: "button", className: ["md-wikilink"], dataCard: cardId, title: `"${page}" 카드 열기` }, [
      text(label),
    ]);
  }
  const unresolved = options.resolveCard && !cardId;
  return element(
    "span",
    { className: ["md-wikilink", ...(unresolved ? ["md-unresolved"] : [])], title: unresolved ? "이 제목의 카드가 없습니다" : undefined },
    [text(label)]
  );
};

const splitText = (value: string, options: ObsidianOptions): MdNode[] => {
  const nodes: MdNode[] = [];
  let last = 0;
  for (const match of value.matchAll(INLINE)) {
    const [whole, highlight, bang, link, tag] = match;
    nodes.push(text(value.slice(last, match.index)));
    if (highlight) nodes.push(element("mark", {}, [text(highlight)]));
    else if (link) nodes.push(wikiLink(bang === "!", link, options));
    else if (tag) nodes.push(element("span", { className: ["md-tag"] }, [text(`#${tag}`)]));
    // a %%comment%% adds nothing
    last = match.index + whole.length;
  }
  nodes.push(text(value.slice(last)));
  return nodes.filter((node) => node.value !== "");
};

const CALLOUT = /^\[!([\w-]+)\]([+-]?)[ \t]*/;

/** > [!type] Title  ->  a callout box; "-" folds it closed, "+" folded open. */
const toCallout = (quote: MdNode) => {
  const first = quote.children?.[0];
  const lead = first?.type === "paragraph" ? first.children?.[0] : undefined;
  const match = lead?.type === "text" ? CALLOUT.exec(lead.value ?? "") : null;
  if (!first?.children || !lead || !match) return;
  const [marker, rawType, fold] = match;
  lead.value = lead.value!.slice(marker.length);

  // The rest of the first line is the title; the lines below it start the body.
  const inline = first.children;
  const at = inline.findIndex((node) => node.type === "text" && node.value!.includes("\n"));
  let title = inline;
  let body: MdNode[] = [];
  if (at >= 0) {
    const value = inline[at].value!;
    const cut = value.indexOf("\n");
    title = [...inline.slice(0, at), text(value.slice(0, cut))];
    body = [text(value.slice(cut + 1)), ...inline.slice(at + 1)];
  }
  const blank = (nodes: MdNode[]) => nodes.every((node) => node.type === "text" && !node.value!.trim());
  const type = rawType.toLowerCase();
  const folded = fold !== "";

  quote.data = {
    hName: folded ? "details" : "div",
    hProperties: { className: ["callout"], dataCallout: type, ...(fold === "+" ? { open: true } : {}) },
  };
  quote.children = [
    element(folded ? "summary" : "div", { className: ["callout-title"] }, blank(title) ? [text(type[0].toUpperCase() + type.slice(1))] : title),
    ...(blank(body) ? [] : [{ ...first, children: body }]),
    ...quote.children!.slice(1),
  ];
};

const remarkObsidian = (options: ObsidianOptions) => (tree: MdNode) => {
  const visit = (node: MdNode) => {
    if (node.type === "blockquote") toCallout(node);
    if (options.interactive && node.type === "listItem" && typeof node.checked === "boolean") {
      // Where "- [ ]" starts in the source, so a click can tick it there (see toggleTask).
      node.data = { ...node.data, hProperties: { ...node.data?.hProperties, dataTask: node.position?.start.offset } };
    }
    if (!node.children || node.type === "link" || node.type === "linkReference") return;
    node.children = node.children.flatMap((child) => {
      if (child.type === "text") return splitText(child.value ?? "", options);
      visit(child);
      return [child];
    });
  };
  visit(tree);
};

/** Flips the "- [ ]" / "- [x]" of the task list item that starts at `offset` in `source`. */
export const toggleTask = (source: string, offset: number) => {
  const match = /^[ \t]*(?:[-*+]|\d+[.)])[ \t]+\[([ xX])\]/.exec(source.slice(offset));
  if (!match) return source;
  const at = offset + match[0].length - 2;
  return source.slice(0, at) + (match[1] === " " ? "x" : " ") + source.slice(at + 1);
};

const safeSrc = (src: ComponentProps<"img">["src"]) => (typeof src === "string" ? src : undefined);

// Images are not loaded: a picture from any address would tell that site who opened the card.
const STATIC: Components = {
  a: ({ href, children }) => (
    <span className="md-link" title={href}>
      {children}
    </span>
  ),
  img: ({ src, alt }) => (
    <span className="md-link" title={safeSrc(src)}>
      {alt || "이미지"}
    </span>
  ),
  input: ({ type, checked }) => <input type={type} checked={!!checked} disabled readOnly />,
};

const INTERACTIVE: Components = {
  a: ({ href, id, children }) => (
    <a href={href} id={id} {...(href?.startsWith("#") ? {} : { target: "_blank", rel: "noopener noreferrer" })}>
      {children}
    </a>
  ),
  img: ({ src, alt }) => (
    <a href={safeSrc(src)} target="_blank" rel="noopener noreferrer" title="외부 이미지는 링크로만 엽니다">
      {alt || "이미지"}
    </a>
  ),
  input: ({ type, checked }) => <input type={type} checked={!!checked} readOnly aria-label="할 일 완료" />,
};

type MarkdownProps = {
  source: string;
  className?: string;
  /** Links open, task boxes can be ticked and [[card links]] open cards. Off where the text sits inside something clickable. */
  interactive?: boolean;
  /** The source offset of the task list item whose box was clicked (pass it to toggleTask). */
  onToggleTask?: (offset: number) => void;
  resolveCard?: (title: string) => string | undefined;
  onOpenCard?: (cardId: string) => void;
};

export const Markdown = memo(function Markdown({
  source,
  className,
  interactive = false,
  onToggleTask,
  resolveCard,
  onOpenCard,
}: MarkdownProps) {
  // One listener for the whole text: checkboxes and card links are generated from the source, not React parts.
  const handleClick = (event: MouseEvent<HTMLDivElement>) => {
    const target = event.target as HTMLElement;
    const task = target.closest<HTMLElement>("[data-task]");
    if (target instanceof HTMLInputElement && task) onToggleTask?.(Number(task.dataset.task));
    const card = target.closest<HTMLElement>("[data-card]");
    if (card?.dataset.card) onOpenCard?.(card.dataset.card);
  };

  return (
    <div className={clsx("md", className)} onClick={interactive ? handleClick : undefined}>
      <ReactMarkdown
        remarkPlugins={[remarkGfm, [remarkObsidian, { interactive, resolveCard }]]}
        remarkRehypeOptions={{ footnoteLabel: "각주", footnoteBackLabel: "본문으로" }}
        components={interactive ? INTERACTIVE : STATIC}
      >
        {source}
      </ReactMarkdown>
    </div>
  );
});
