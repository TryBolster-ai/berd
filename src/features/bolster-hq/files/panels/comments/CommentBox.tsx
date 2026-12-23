import { useEffect, useId, useLayoutEffect, useRef, useState } from "react";
import { SuggestionMenu } from "../../../chat/SuggestionMenu";
import type { FileSelection } from "../../screen/useOpenFile";
import type { HqFile } from "../../types";
import { dropDraft, keepDraft, sendDraft, useDraft } from "./drafts";
import { nameBeing, suggestPeople } from "./naming";
import { ShutOut } from "./ShutOut";

/* Room the list of people needs above the box. With less, it opens below. */
const MENU_HEIGHT = 300;
const SEND_KEYS = /Mac|iPhone|iPad/.test(navigator.platform)
  ? "⌘ Enter"
  : "Ctrl Enter";

/**
 * Where people write a comment. Enter starts a new line, because comments are often
 * more than one, and ⌘ Enter sends. The words leave the box at once, and come back
 * with the reason when they did not arrive.
 *
 * Not the message box from chat: that one sends with Enter and keeps its files and
 * drafts with a conversation, which only the people in it can open.
 */
export function CommentBox({
  file,
  label,
  send,
  draftKey,
  on = null,
  initial = "",
  focusFor,
  onSend,
  onLeave,
  onCancel,
}: {
  file: HqFile;
  /** What is written here, said in the empty box and to screen readers. */
  label: string;
  /** The word on the button. */
  send: string;
  /** Under which it is kept until it is sent. */
  draftKey: string;
  /** The text in the file that it is about. */
  on?: FileSelection | null;
  initial?: string;
  /** Why it should take the focus now, and again when that changes. Empty leaves
      the focus where it is. */
  focusFor?: unknown;
  /** @param sentAs the same again for the same words, see drafts.ts */
  onSend: (text: string, sentAs: string) => Promise<unknown>;
  /** Escape. Never throws away what is written. */
  onLeave?: () => void;
  /** For a box that closes again. What is written is dropped. */
  onCancel?: () => void;
}) {
  const draft = useDraft(draftKey);
  const text = draft?.text ?? initial;
  const [naming, setNaming] = useState<ReturnType<typeof nameBeing>>(null);
  const [active, setActive] = useState(0);
  const [below, setBelow] = useState(false);
  const box = useRef<HTMLTextAreaElement>(null);
  const menuId = useId();
  const caret = useRef<number | null>(null);

  useEffect(() => {
    const el = box.current;
    if (!focusFor || !el) return;
    el.focus();
    el.setSelectionRange(el.value.length, el.value.length);
  }, [focusFor]);

  const people = naming ? suggestPeople(naming.query) : [];
  const open = people.length > 0;

  const write = (next: string) =>
    next === initial
      ? dropDraft(draftKey)
      : keepDraft(draftKey, { text: next, on, problem: null });
  const look = () => {
    const el = box.current;
    if (!el) return;
    const now = nameBeing(el.value, el.selectionStart);
    if (now?.query !== naming?.query) setActive(0);
    setNaming(now);
    setBelow(el.getBoundingClientRect().top < MENU_HEIGHT);
  };
  const pick = (key: string) => {
    if (!naming) return;
    const end = naming.from + 1 + naming.query.length;
    caret.current = naming.from + key.length + 1;
    write(`${text.slice(0, naming.from)}${key} ${text.slice(end)}`);
    setNaming(null);
  };
  // After the new text is there, or the caret would jump to its end.
  useLayoutEffect(() => {
    if (caret.current === null) return;
    box.current?.setSelectionRange(caret.current, caret.current);
    caret.current = null;
  });

  const submit = () => {
    const said = text.trim();
    if (!said) return;
    const { sentAs } = draft ?? {};
    void sendDraft(file, draftKey, { text: said, on, sentAs }, onSend);
  };

  const onKeyDown = (e: React.KeyboardEvent) => {
    const handled = () => {
      e.preventDefault();
      e.stopPropagation();
    };
    if (e.nativeEvent.isComposing) return;
    if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) {
      handled();
      submit();
    } else if (open && (e.key === "ArrowDown" || e.key === "ArrowUp")) {
      handled();
      const by = e.key === "ArrowDown" ? 1 : people.length - 1;
      setActive((active + by) % people.length);
    } else if (open && (e.key === "Enter" || e.key === "Tab")) {
      handled();
      pick(people[active].key);
    } else if (e.key === "Escape") {
      handled();
      if (open) setNaming(null);
      else if (onLeave) onLeave();
      else box.current?.blur();
    }
  };

  return (
    <div className="space-y-2">
      <div className="relative">
        {open && (
          <SuggestionMenu
            id={menuId}
            list={{
              title: "People",
              items: people,
              pick: (item) => pick(item.key),
            }}
            active={active}
            onHover={setActive}
            below={below}
          />
        )}
        <textarea
          ref={box}
          rows={2}
          value={text}
          maxLength={10_000}
          placeholder={label}
          aria-label={label}
          aria-autocomplete="list"
          aria-controls={open ? menuId : undefined}
          aria-activedescendant={open ? `${menuId}-${active}` : undefined}
          onChange={(e) => {
            write(e.target.value);
            look();
          }}
          onClick={look}
          onBlur={() => setNaming(null)}
          onKeyDown={onKeyDown}
          className="b-input b-scroll block w-full px-3 py-2 resize-none field-sizing-content min-h-15 max-h-60"
        />
      </div>
      {draft?.problem && (
        <p
          role="alert"
          className="text-xs"
          style={{ color: "var(--b-danger-ink)" }}
        >
          {draft.problem}. Your text is still here.
        </p>
      )}
      <ShutOut file={file} text={text} />
      {(onCancel || text.trim()) && (
        <div className="flex items-center justify-end gap-1.5">
          <span
            className="mr-auto text-xs pointer-coarse:hidden"
            style={{ color: "var(--b-pitch-500)" }}
          >
            {SEND_KEYS} to send
          </span>
          {onCancel && (
            <button
              type="button"
              className="b-btn b-btn-ghost"
              onClick={() => {
                dropDraft(draftKey);
                onCancel();
              }}
            >
              Cancel
            </button>
          )}
          <button
            type="button"
            className="b-btn b-btn-bolster disabled:opacity-45"
            disabled={!text.trim()}
            onClick={submit}
          >
            {send}
          </button>
        </div>
      )}
    </div>
  );
}
