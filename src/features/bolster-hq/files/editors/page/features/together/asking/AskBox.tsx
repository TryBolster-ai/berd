import type { Editor } from "@tiptap/core";
import { useEffect, useRef, useState } from "react";
import { cn } from "@/shared/lib/cn";
import { PageNeeds } from "../../../../../../apps/AppNeeds";
import { isComposing } from "../../../../../../chat/composing";
import { FaIcon } from "../../../../../../components/FaIcon";
import { Floating, rectOfText } from "../../inline/common/Floating";
import type { OpenPage } from "../../types";
import { rangeOfAbout } from "./about";
import { Answer } from "./Answer";
import { AskList } from "./AskList";
import {
  type Asking,
  askFor,
  closeAsking,
  stopWriting,
  useAsking,
} from "./asking";
import { answerLines, orderLines } from "./boxLines";
import { type Order, ordersFor, type Wish } from "./orders";
import "./asking.css";

const LIST = "b-ask-lines";
/** Enough for a few lines of answer above the list. */
const ROOM = 360;

/**
 * Asking an agent right in the page. It writes in this box and not in the text, so
 * nobody else sees a half-finished answer, and nothing changes until it is accepted.
 */
export function AskBox({ editor, page }: { editor: Editor; page: OpenPage }) {
  const asking = useAsking(editor);
  // A new box for every place, so that nothing of the last one is left in it.
  return asking.about ? (
    <Box
      key={JSON.stringify(asking.about)}
      editor={editor}
      page={page}
      asking={asking}
    />
  ) : null;
}

function Box({
  editor,
  page,
  asking,
}: {
  editor: Editor;
  page: OpenPage;
  asking: Asking;
}) {
  const { about, writing, answer, problem, asked } = asking;
  const [typed, setTyped] = useState("");
  const [list, setList] = useState<Order | null>(null);
  const [active, setActive] = useState(0);
  const root = useRef<HTMLDivElement>(null);
  const input = useRef<HTMLTextAreaElement>(null);
  const hasAnswer = answer.trim() !== "";
  const isLine = about?.is === "line";
  const [orders] = useState(() =>
    ordersFor(
      isLine ? "line" : "text",
      editor.state.doc.textContent.trim() !== "",
    ),
  );

  const start = (text: string) => {
    setTyped(text);
    setList(null);
    setActive(0);
    input.current?.focus({ preventScroll: true });
  };
  const request = (wish: Wish) => {
    start("");
    void askFor(editor, page, wish);
  };
  const linesNow = () => {
    if (writing) return [];
    // What they write next is about the answer, and no longer picks from the list.
    if (hasAnswer || problem)
      return typed.trim() ? [] : answerLines(editor, page, asking);
    return orderLines(orders, typed, list, {
      onAsk: request,
      onList: (order) => {
        setList(order);
        setTyped("");
        setActive(0);
      },
      onStart: start,
    });
  };
  const lines = linesNow();
  // With words in the box, Enter sends those words and not the first line below.
  const chosen = typed.trim() && !list ? active - 1 : active;

  const close = () => {
    closeAsking(editor);
    editor.view.focus();
  };
  const send = () => {
    if (typed.trim()) request({ text: typed.trim() });
  };

  useEffect(() => input.current?.focus({ preventScroll: true }), []);
  // biome-ignore lint/correctness/useExhaustiveDependencies: the lines are other ones now
  useEffect(() => setActive(0), [writing, hasAnswer]);
  // Wherever the focus is in the box. A click on a button may have taken it.
  useEffect(() => {
    const el = root.current;
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape" || isComposingNative(e)) return;
      e.preventDefault();
      e.stopPropagation();
      if (writing) stopWriting(editor);
      else if (list) start("");
      else close();
    };
    el?.addEventListener("keydown", onKey);
    return () => el?.removeEventListener("keydown", onKey);
  });

  const onKeyDown = (e: React.KeyboardEvent) => {
    if (isComposing(e)) return;
    const { key } = e;
    const line = lines[chosen];
    if (key === "ArrowDown" || key === "ArrowUp") {
      const count = lines.length + (typed.trim() && !list ? 1 : 0);
      if (count === 0) return;
      e.preventDefault();
      setActive((active + (key === "ArrowDown" ? 1 : count - 1)) % count);
    } else if (key === "Enter" && !e.shiftKey) {
      e.preventDefault();
      if (writing) return;
      if (line) line.run();
      else send();
    } else if (key === "ArrowRight" && line?.more && !typed) {
      e.preventDefault();
      line.run();
    } else if (typed === "" && list && /^(ArrowLeft|Backspace)$/.test(key)) {
      e.preventDefault();
      start("");
    } else if (key === "Backspace" && typed === "" && !answer && !writing) {
      // Back to writing by oneself, after a space that was meant as a space.
      e.preventDefault();
      close();
    }
  };

  return (
    <Floating
      editor={editor}
      anchor={() => anchorOf(editor, asking)}
      // A click beside it must not throw away an answer or what was typed. Nor what was
      // asked when that failed: "Try again" has to be there after connecting an account.
      onClose={() => {
        if (!writing && !answer && !problem && !typed.trim())
          closeAsking(editor);
      }}
      label="Ask an agent"
      className="b-ask"
      room={ROOM}
    >
      <div ref={root}>
        {(writing || hasAnswer) && (
          <Answer editor={editor} page={page} asking={asking} />
        )}
        {problem && (
          <p role="alert" className="b-ask-problem">
            <FaIcon name="warning" className="w-3.5 h-3.5 mt-[3px]" />
            {problem}
          </p>
        )}
        {/* Not before somebody asks, as a page works without an AI account. With an
            answer there, the problem is another one. */}
        {problem && !hasAnswer && (
          <div className="px-2 pt-2 empty:hidden">
            <PageNeeds page="writing" />
          </div>
        )}
        <div className="b-ask-row">
          <FaIcon
            name={writing ? "refresh" : "sparkles"}
            spin={writing}
            className="w-3.5 h-3.5 mt-[3px] shrink-0"
          />
          <textarea
            ref={input}
            rows={1}
            value={typed}
            readOnly={writing}
            maxLength={8_000}
            role="combobox"
            aria-expanded={lines.length > 0}
            aria-controls={LIST}
            aria-activedescendant={
              lines[chosen] ? `${LIST}-${chosen}` : undefined
            }
            aria-label="What the agent should do"
            placeholder={placeholder({ writing, hasAnswer, list, isLine })}
            onChange={(e) => {
              setTyped(e.target.value);
              setActive(0);
            }}
            onKeyDown={onKeyDown}
          />
          {writing ? (
            <button
              type="button"
              className="b-btn b-btn-ghost px-2"
              onClick={() => stopWriting(editor)}
            >
              Stop
            </button>
          ) : (
            <button
              type="button"
              className={cn("b-send", typed.trim() && "b-btn-bolster")}
              aria-label="Send"
              title="Send"
              disabled={!typed.trim()}
              onClick={send}
            >
              <FaIcon name="arrowUp" className="w-3 h-3" />
            </button>
          )}
        </div>
        <AskList
          id={LIST}
          lines={lines}
          active={chosen}
          onHover={(i) => setActive(typed.trim() && !list ? i + 1 : i)}
          label={asked ? "What to do with the answer" : "What to ask"}
        />
      </div>
    </Floating>
  );
}

/** The one of chat/composing.ts takes React's events. */
const isComposingNative = (e: KeyboardEvent) =>
  e.isComposing || e.keyCode === 229;

function placeholder(now: {
  writing: boolean;
  hasAnswer: boolean;
  list: Order | null;
  isLine: boolean;
}) {
  if (now.writing) return "Writing";
  if (now.hasAnswer) return "Say what should be different";
  if (now.list)
    return now.list.key === "translate" ? "Any language" : now.list.label;
  return now.isLine
    ? "Ask for anything to be written"
    : "Say what to do with this text";
}

/** Below what it is about, and as wide as the page. */
function anchorOf(editor: Editor, { about }: Asking): DOMRect | null {
  const range = about && rangeOfAbout(editor.state, about);
  const page = editor.view.dom.getBoundingClientRect();
  // The text is gone, and the answer can still be copied.
  if (!range) return new DOMRect(page.left, page.top, 0, 0);
  const text = rectOfText(editor, range.from, range.to);
  return text && new DOMRect(page.left, text.top, page.width, text.height);
}
