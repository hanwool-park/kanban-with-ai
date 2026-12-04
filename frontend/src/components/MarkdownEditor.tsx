"use client";

import { useEffect, useRef } from "react";
import { createRoot, type Root } from "react-dom/client";
import clsx from "clsx";
import { defaultKeymap, history, historyKeymap } from "@codemirror/commands";
import { markdown, markdownLanguage } from "@codemirror/lang-markdown";
import { syntaxTree } from "@codemirror/language";
import { EditorState, StateEffect, StateField, type Range } from "@codemirror/state";
import { Decoration, EditorView, keymap, placeholder, WidgetType, type DecorationSet } from "@codemirror/view";
import { INLINE, Markdown, toggleTask } from "@/components/Markdown";

/**
 * Obsidian-style "live preview": the text stays plain Markdown, but it is drawn formatted. The symbols come back
 * only around the cursor. Callouts and tables are drawn by <Markdown> until the cursor moves into them.
 */

type Links = {
  resolveCard?: (title: string) => string | undefined;
  onOpenCard?: (cardId: string) => void;
};
type LinksRef = { current: Links };

/** A widget that is a single DOM element; `key` says when it has to be redrawn. */
class ElementWidget extends WidgetType {
  constructor(
    readonly key: string,
    readonly create: (view: EditorView) => HTMLElement
  ) {
    super();
  }
  eq(other: ElementWidget) {
    return other.key === this.key;
  }
  toDOM(view: EditorView) {
    return this.create(view);
  }
  ignoreEvent() {
    return true;
  }
}

/** Clicking a control must not move the cursor there first, or it would turn back into symbols under the pointer. */
const keepCursor = (node: HTMLElement) => node.addEventListener("mousedown", (event) => event.preventDefault());

const make = <K extends keyof HTMLElementTagNameMap>(tag: K, className: string, content = "") => {
  const node = document.createElement(tag);
  node.className = className;
  node.textContent = content;
  return node;
};

class TaskWidget extends WidgetType {
  constructor(readonly checked: boolean) {
    super();
  }
  eq(other: TaskWidget) {
    return other.checked === this.checked;
  }
  toDOM(view: EditorView) {
    const box = make("input", "cm-task");
    box.type = "checkbox";
    box.checked = this.checked;
    box.setAttribute("aria-label", "할 일 완료");
    keepCursor(box);
    box.addEventListener("click", () => {
      const from = view.posAtDOM(box);
      const at = from + view.state.sliceDoc(from, view.state.doc.lineAt(from).to).indexOf("[") + 1;
      view.dispatch({ changes: { from: at, to: at + 1, insert: view.state.sliceDoc(at, at + 1) === " " ? "x" : " " } });
    });
    return box;
  }
  updateDOM(dom: HTMLElement) {
    (dom as HTMLInputElement).checked = this.checked;
    return true;
  }
  ignoreEvent() {
    return true;
  }
}

const roots = new WeakMap<HTMLElement, Root>();

class BlockWidget extends WidgetType {
  constructor(
    readonly source: string,
    readonly links: LinksRef
  ) {
    super();
  }
  eq(other: BlockWidget) {
    return other.source === this.source;
  }
  toDOM(view: EditorView) {
    const box = make("div", "cm-block");
    const root = createRoot(box);
    roots.set(box, root);
    root.render(
      <Markdown
        source={this.source}
        interactive
        resolveCard={this.links.current.resolveCard}
        onOpenCard={(cardId) => this.links.current.onOpenCard?.(cardId)}
        onToggleTask={(offset) =>
          view.dispatch({
            changes: { from: view.posAtDOM(box), to: view.posAtDOM(box) + this.source.length, insert: toggleTask(this.source, offset) },
          })
        }
      />
    );
    box.addEventListener("mousedown", (event) => {
      event.preventDefault();
      if ((event.target as HTMLElement).closest("a, button, input, summary")) return;
      view.dispatch({ selection: { anchor: view.posAtDOM(box) } });
      view.focus();
    });
    requestAnimationFrame(() => view.requestMeasure());
    return box;
  }
  destroy(dom: HTMLElement) {
    const root = roots.get(dom);
    queueMicrotask(() => root?.unmount());
  }
  ignoreEvent() {
    return true;
  }
}

const SAFE_URL = /^(https?:|mailto:)/i;
const TAGS: Record<string, string> = { StrongEmphasis: "strong", Emphasis: "em", Strikethrough: "del", InlineCode: "code" };
const MARKS = new Set(["EmphasisMark", "StrikethroughMark", "CodeMark"]);

const decorate = (state: EditorState, focused: boolean, links: LinksRef): DecorationSet => {
  const found: Range<Decoration>[] = [];
  const doc = state.doc;
  /** True when the cursor or selection reaches into from..to, so the symbols there must show. */
  const editing = (from: number, to: number) => focused && state.selection.ranges.some((r) => r.from <= to && r.to >= from);
  const editingLine = (pos: number) => editing(doc.lineAt(pos).from, doc.lineAt(pos).to);
  const hide = (from: number, to: number) => from < to && found.push(Decoration.replace({}).range(from, to));
  const widget = (from: number, to: number, value: WidgetType) => found.push(Decoration.replace({ widget: value }).range(from, to));
  const mark = (from: number, to: number, spec: Parameters<typeof Decoration.mark>[0]) =>
    from < to && found.push(Decoration.mark(spec).range(from, to));
  const line = (pos: number, className: string) => found.push(Decoration.line({ class: className }).range(doc.lineAt(pos).from));
  /** Ranges already drawn as one thing, or code: the Obsidian extras below leave them alone. */
  const taken: [number, number][] = [];

  syntaxTree(state).iterate({
    enter: (node) => {
      const { name, from, to } = node;
      const isCallout = name === "Blockquote" && /^>\s*\[![\w-]+\]/.test(doc.sliceString(from, to));
      if (isCallout || name === "Table") {
        const start = doc.lineAt(from).from;
        const end = doc.lineAt(to).to;
        if (editing(start, end)) return;
        found.push(Decoration.replace({ widget: new BlockWidget(doc.sliceString(start, end), links), block: true }).range(start, end));
        taken.push([start, end]);
        return false;
      }
      if (name === "FencedCode" || name === "CodeBlock") {
        for (let pos = from; pos <= to; pos = doc.lineAt(pos).to + 1) line(pos, "cm-codeblock");
        taken.push([from, to]);
        return false;
      }
      const heading = /^ATXHeading(\d)$/.exec(name);
      if (heading) line(from, `cm-h${heading[1]}`);
      else if (name === "HeaderMark" && node.node.parent?.name.startsWith("ATX")) {
        if (!editingLine(from)) hide(from, Math.min(to + 1, doc.lineAt(from).to));
      } else if (name === "QuoteMark") {
        line(from, "cm-quote");
        if (!editingLine(from)) hide(from, Math.min(to + 1, doc.lineAt(from).to));
      } else if (TAGS[name]) {
        mark(from, to, { tagName: TAGS[name] });
        if (name === "InlineCode") taken.push([from, to]);
      } else if (MARKS.has(name)) {
        const parent = node.node.parent!;
        if (TAGS[parent.name] && !editing(parent.from, parent.to)) hide(from, to);
      } else if (name === "ListMark") {
        const task = node.node.parent?.getChild("Task")?.getChild("TaskMarker");
        // "- [ ]" is one checkbox; its symbols show only while the cursor is between them.
        const end = task ? task.to : to;
        if (focused && state.selection.ranges.some((r) => r.from < end && r.to > from)) return;
        if (task) widget(from, end, new TaskWidget(doc.sliceString(task.from + 1, task.to - 1) !== " "));
        else if (/^[-*+]$/.test(doc.sliceString(from, to))) widget(from, to, new ElementWidget("•", () => make("span", "cm-bullet", "•")));
      } else if (name === "Link" || name === "Image") {
        const url = node.node.getChild("URL");
        const close = node.node.getChildren("LinkMark")[1];
        if (!url || !close || editing(from, to)) return;
        const href = doc.sliceString(url.from, url.to);
        const label = doc.sliceString(from + (name === "Image" ? 2 : 1), close.from) || (name === "Image" ? "이미지" : href);
        widget(
          from,
          to,
          new ElementWidget(`link ${label} ${href}`, () => {
            if (!SAFE_URL.test(href)) return make("span", "md-link", label);
            const anchor = make("a", "", label);
            anchor.href = href;
            anchor.target = "_blank";
            anchor.rel = "noopener noreferrer";
            keepCursor(anchor);
            return anchor;
          })
        );
        taken.push([from, to]);
        return false;
      }
    },
  });

  // ==highlight==, [[card links]], #tags and %%comments%% are not Markdown, so the parser above does not know them.
  for (const match of doc.toString().matchAll(INLINE)) {
    const [whole, highlight, bang, link, tag] = match;
    const from = match.index;
    const to = from + whole.length;
    if (taken.some(([a, b]) => from < b && to > a)) continue;
    if (highlight) {
      mark(from, to, { tagName: "mark" });
      if (!editing(from, to)) {
        hide(from, from + 2);
        hide(to - 2, to);
      }
    } else if (tag) mark(from, to, { class: "md-tag" });
    else if (!link) mark(from, to, { class: "cm-comment" });
    else if (!editing(from, to)) {
      const [target, alias] = link.split("|");
      const [page, heading] = target.split("#").map((part) => part.trim());
      const label = alias?.trim() || [page, heading].filter(Boolean).join(" > ");
      const cardId = bang ? undefined : links.current.resolveCard?.(page);
      widget(
        from,
        to,
        new ElementWidget(`wiki ${label} ${cardId}`, () => {
          // Without a board to look in (a card being added), a link is not "missing".
          if (!cardId) return make("span", links.current.resolveCard ? "md-wikilink md-unresolved" : "md-wikilink", label);
          const button = make("button", "md-wikilink", label);
          button.type = "button";
          button.title = `"${page}" 카드 열기`;
          keepCursor(button);
          button.addEventListener("click", () => links.current.onOpenCard?.(cardId));
          return button;
        })
      );
    }
  }
  return Decoration.set(found, true);
};

const setFocused = StateEffect.define<boolean>();

const livePreview = (links: LinksRef) => {
  const field = StateField.define<{ focused: boolean; marks: DecorationSet }>({
    create: (state) => ({ focused: false, marks: decorate(state, false, links) }),
    update: (value, tr) => {
      let { focused } = value;
      for (const effect of tr.effects) if (effect.is(setFocused)) focused = effect.value;
      if (!tr.docChanged && !tr.selection && focused === value.focused) return value;
      // A card is at most a few thousand characters, so redrawing it whole on each change is cheap.
      return { focused, marks: decorate(tr.state, focused, links) };
    },
    provide: (self) => EditorView.decorations.from(self, (value) => value.marks),
  });
  return [field, EditorView.focusChangeEffect.of((_, focusing) => setFocused.of(focusing))];
};

type MarkdownEditorProps = Links & {
  /** The starting text; the editor keeps its own copy after that. */
  value: string;
  onChange: (value: string) => void;
  /** Id of the element that names the text box. */
  labelledBy: string;
  maxLength: number;
  placeholder?: string;
  className?: string;
};

export const MarkdownEditor = ({
  value,
  onChange,
  labelledBy,
  maxLength,
  placeholder: hint = "설명을 입력하세요",
  className,
  resolveCard,
  onOpenCard,
}: MarkdownEditorProps) => {
  const host = useRef<HTMLDivElement>(null);
  const links = useRef<Links>({});
  const changed = useRef(onChange);
  const initial = useRef(value);

  // Kept in refs so the editor is built once and still calls the newest functions.
  useEffect(() => {
    links.current = { resolveCard, onOpenCard };
    changed.current = onChange;
  });

  useEffect(() => {
    const view = new EditorView({
      parent: host.current!,
      state: EditorState.create({
        doc: initial.current,
        extensions: [
          history(),
          markdown({ base: markdownLanguage }),
          keymap.of([...defaultKeymap, ...historyKeymap]),
          EditorView.lineWrapping,
          placeholder(hint),
          EditorView.contentAttributes.of({ "aria-labelledby": labelledBy }),
          EditorState.transactionFilter.of((tr) =>
            tr.docChanged && tr.newDoc.length > maxLength && tr.newDoc.length > tr.startState.doc.length ? [] : tr
          ),
          livePreview(links),
          EditorView.updateListener.of((update) => {
            if (update.docChanged) changed.current(update.state.doc.toString());
          }),
        ],
      }),
    });
    return () => view.destroy();
  }, [labelledBy, maxLength, hint]);

  return <div ref={host} data-testid="card-editor" className={clsx("md md-editor", className)} />;
};
