import { useEffect, useMemo, useRef, useState } from "react";
import { isComposing } from "./composing";
import { ErrorText } from "../workflows/fields";
import {
  EMOJI_GROUPS,
  type Emoji,
  loadEmoji,
  recentEmoji,
  rememberEmoji,
  searchEmoji,
} from "./emoji";

const COLUMNS = 8;

/** Search and pick an emoji. The one who shows it decides where it sits. */
export function EmojiPicker({
  onPick,
  onClose,
}: {
  onPick: (char: string) => void;
  /** `escaped` when closed from the keyboard, which then needs a new place. */
  onClose: (escaped?: boolean) => void;
}) {
  const [emoji, setEmoji] = useState<Emoji[]>([]);
  const [failed, setFailed] = useState(false);
  const [query, setQuery] = useState("");
  const [recent] = useState(recentEmoji);
  const root = useRef<HTMLDivElement>(null);
  const close = useRef(onClose);
  close.current = onClose;

  useEffect(() => {
    let current = true;
    loadEmoji()
      .then((list) => current && setEmoji(list))
      .catch(() => current && setFailed(true));
    const onPointer = (e: PointerEvent) => {
      const target = e.target as Element;
      // The button that opened it closes it itself, or it would open again.
      if (
        root.current?.contains(target) ||
        target.closest("[data-opens-emoji]")
      )
        return;
      close.current();
    };
    document.addEventListener("pointerdown", onPointer);
    return () => {
      current = false;
      document.removeEventListener("pointerdown", onPointer);
    };
  }, []);

  const sections = useMemo<[string, Pick<Emoji, "char" | "name">[]][]>(() => {
    if (query.trim())
      return [["Results", searchEmoji(emoji, query).slice(0, 80)]];
    const nameOf = new Map(emoji.map((e) => [e.char, e.name]));
    return [
      [
        "Recent",
        recent.map((char) => ({ char, name: nameOf.get(char) ?? char })),
      ],
      ...EMOJI_GROUPS.map(
        ([group, label]) =>
          [label, emoji.filter((e) => e.group === group)] as [string, Emoji[]],
      ),
    ];
  }, [emoji, query, recent]);

  const pick = (char: string) => {
    rememberEmoji(char);
    onPick(char);
  };

  /* Arrow keys move through the grid. Tab would take hundreds of presses, so only
     one emoji at a time can be reached with it. */
  const onKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === "Escape") {
      e.preventDefault();
      e.stopPropagation();
      onClose(true);
      return;
    }
    const step = {
      ArrowRight: 1,
      ArrowLeft: -1,
      ArrowDown: COLUMNS,
      ArrowUp: -COLUMNS,
    }[e.key];
    const buttons = [
      ...(root.current?.querySelectorAll<HTMLElement>("[data-emoji]") ?? []),
    ];
    const at = buttons.indexOf(document.activeElement as HTMLElement);
    // Left and right belong to the text while the search has focus.
    if (!step || (at < 0 && e.key !== "ArrowDown")) return;
    e.preventDefault();
    if (at < 0) buttons[0]?.focus();
    else if (at + step < 0)
      root.current?.querySelector<HTMLElement>("input")?.focus();
    else buttons[Math.min(at + step, buttons.length - 1)]?.focus();
  };

  let first = true;
  return (
    <div
      ref={root}
      role="dialog"
      aria-label="Emoji"
      onKeyDown={onKeyDown}
      className="b-card w-80 max-w-full p-2 text-left"
      style={{ boxShadow: "var(--b-shadow-md)" }}
    >
      <input
        // biome-ignore lint/a11y/noAutofocus: opened to search
        autoFocus
        type="search"
        value={query}
        onChange={(e) => setQuery(e.target.value)}
        onKeyDown={(e) => {
          const top = sections[0][1][0];
          if (e.key === "Enter" && !isComposing(e) && query.trim() && top) {
            e.preventDefault();
            pick(top.char);
          }
        }}
        placeholder="Search emoji"
        aria-label="Search emoji"
        className="b-input w-full px-2.5 py-1.5"
      />
      <div className="mt-2 h-64 overflow-y-auto b-scroll">
        {failed && <ErrorText>The emoji could not be loaded.</ErrorText>}
        {sections.map(([label, items]) =>
          items.length === 0 ? (
            label === "Results" && emoji.length > 0 ? (
              <p
                key={label}
                className="p-2 text-xs"
                style={{ color: "var(--b-pitch-500)" }}
              >
                No emoji match “{query.trim()}”.
              </p>
            ) : null
          ) : (
            <section key={label} className="b-emoji-group">
              <h3 className="b-eyebrow px-1 py-1">{label}</h3>
              <div className="grid grid-cols-8">
                {items.map((e) => {
                  const tabIndex = first ? 0 : -1;
                  first = false;
                  return (
                    <button
                      key={e.char}
                      type="button"
                      data-emoji
                      tabIndex={tabIndex}
                      title={`:${e.name}:`}
                      aria-label={e.name.replaceAll("_", " ")}
                      onClick={() => pick(e.char)}
                      className="h-9 text-xl leading-none rounded-(--b-radius) b-hover-btn"
                    >
                      {e.char}
                    </button>
                  );
                })}
              </div>
            </section>
          ),
        )}
      </div>
    </div>
  );
}
