import { type ReactNode, useEffect, useId, useRef, useState } from "react";
import { cn } from "@/shared/lib/cn";
import { FaIcon } from "../../../components/FaIcon";
import { isComposing } from "../../../chat/composing";

export interface PickItem {
  id: string;
  /** What is searched, and read out. */
  text: string;
  look?: ReactNode;
  /** A heading above the first item that has it. */
  section?: string;
}

/** More than this is not looked through but searched. */
const MOST_SHOWN = 100;

/** Those that start with what was typed come first. */
export function findItems(items: PickItem[], query: string): PickItem[] {
  const word = query.trim().toLowerCase();
  if (!word) return items;
  const rank = (i: PickItem) => {
    const text = i.text.toLowerCase();
    if (text === word) return 0;
    if (text.startsWith(word)) return 1;
    return text.includes(word) ? 2 : 3;
  };
  return items.filter((i) => rank(i) < 3).sort((a, b) => rank(a) - rank(b));
}

/**
 * Chooses from a list by typing: options, people, rows, columns. The field keeps the
 * focus, and the arrow keys move through the list.
 */
export function ListPicker({
  items,
  chosen = [],
  onPick,
  label,
  placeholder = "Search",
  start = "",
  create,
  extra,
  onEmptyBackspace,
  onTab,
  empty = "Nothing by that name",
  children,
}: {
  items: PickItem[];
  chosen?: string[];
  onPick: (id: string) => void;
  label: string;
  placeholder?: string;
  /** What is in the field already, such as the letter that opened this. */
  start?: string;
  /** Offers to make what was typed. */
  create?: { look: (text: string) => ReactNode; run: (text: string) => void };
  /** A button at the end of a line, such as a menu to change an option. */
  extra?: (id: string) => ReactNode;
  onEmptyBackspace?: () => void;
  onTab?: (back: boolean) => void;
  empty?: string;
  /** Above the list, such as what is chosen. */
  children?: ReactNode;
}) {
  const [query, setQuery] = useState(start);
  const [active, setActive] = useState(0);
  const listId = useId();
  const input = useRef<HTMLInputElement>(null);
  const found = findItems(items, query);
  const shown = found.slice(0, MOST_SHOWN);
  const typed = query.trim();
  const isThere = items.some(
    (i) => i.text.toLowerCase() === typed.toLowerCase(),
  );
  const canCreate = Boolean(create && typed && !isThere);
  const count = shown.length + (canCreate ? 1 : 0);

  // biome-ignore lint/correctness/useExhaustiveDependencies: scrolls when another one is chosen
  useEffect(() => {
    document
      .getElementById(`${listId}-${active}`)
      ?.scrollIntoView?.({ block: "nearest" });
  }, [active]);

  const pick = (at: number) => {
    const item = shown[at];
    if (!item && !canCreate) return;
    // Ready for the next one first. A choice can close this list and give the keyboard
    // back to the table, and taking it again after that left the table without keys.
    setQuery("");
    setActive(0);
    input.current?.focus();
    if (item) onPick(item.id);
    else create?.run(typed);
  };

  const onKeyDown = (e: React.KeyboardEvent) => {
    if (isComposing(e)) return;
    if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      e.preventDefault();
      const by = e.key === "ArrowDown" ? 1 : count - 1;
      setActive((active + by) % Math.max(1, count));
    } else if (e.key === "Enter") {
      e.preventDefault();
      pick(active);
    } else if (e.key === "Backspace" && !query) onEmptyBackspace?.();
    else if (e.key === "Tab" && onTab) {
      e.preventDefault();
      // Typed and then on to the next cell, as in a spreadsheet. What was typed used to
      // be lost without Enter first.
      if (typed) pick(active);
      onTab(e.shiftKey);
    }
  };

  return (
    <div className="flex min-h-0 flex-col">
      <div className="flex flex-wrap items-center gap-1 p-1.5">
        {children}
        <input
          ref={input}
          // biome-ignore lint/a11y/noAutofocus: opened to choose something
          autoFocus
          role="combobox"
          aria-expanded="true"
          aria-controls={listId}
          aria-autocomplete="list"
          aria-activedescendant={count ? `${listId}-${active}` : undefined}
          aria-label={label}
          placeholder={placeholder}
          autoComplete="off"
          value={query}
          onChange={(e) => {
            setQuery(e.target.value);
            setActive(0);
          }}
          onKeyDown={onKeyDown}
          className="b-db-find"
        />
      </div>
      <div
        id={listId}
        role="listbox"
        aria-label={label}
        className="max-h-72 overflow-y-auto b-scroll p-1 pt-0"
      >
        {shown.map((item, i) => (
          <Line
            key={item.id}
            id={`${listId}-${i}`}
            heading={
              item.section && item.section !== shown[i - 1]?.section
                ? item.section
                : undefined
            }
            isActive={i === active}
            isChosen={chosen.includes(item.id)}
            onHover={() => setActive(i)}
            onPick={() => pick(i)}
            extra={extra?.(item.id)}
          >
            {item.look ?? <span className="truncate">{item.text}</span>}
          </Line>
        ))}
        {canCreate && create && (
          <Line
            id={`${listId}-${shown.length}`}
            isActive={active === shown.length}
            onHover={() => setActive(shown.length)}
            onPick={() => pick(shown.length)}
          >
            <span className="shrink-0" style={{ color: "var(--b-pitch-600)" }}>
              Create
            </span>
            {create.look(typed)}
          </Line>
        )}
        {count === 0 && <p className="b-db-quiet px-2.5 py-1.5">{empty}</p>}
        {found.length > MOST_SHOWN && (
          <p className="b-db-quiet px-2.5 py-1.5">
            Type to find one of {found.length}
          </p>
        )}
      </div>
    </div>
  );
}

function Line({
  id,
  heading,
  isActive,
  isChosen = false,
  onHover,
  onPick,
  extra,
  children,
}: {
  id: string;
  heading?: string;
  isActive: boolean;
  isChosen?: boolean;
  onHover: () => void;
  onPick: () => void;
  extra?: ReactNode;
  children: ReactNode;
}) {
  return (
    <>
      {heading && (
        <p className="b-db-quiet px-2.5 pt-2 pb-1 text-xs">{heading}</p>
      )}
      {/* biome-ignore lint/a11y/useKeyWithClickEvents: the field has the keys */}
      {/* biome-ignore lint/a11y/useFocusableInteractive: the field has the focus */}
      <div
        id={id}
        role="option"
        aria-selected={isChosen}
        onMouseMove={onHover}
        // Before the click, or the field would lose the focus.
        onMouseDown={(e) => e.preventDefault()}
        onClick={onPick}
        className={cn("b-db-line", isActive && "is-active")}
      >
        <span className="flex min-w-0 flex-1 items-center gap-2">
          {children}
        </span>
        {isChosen && <FaIcon name="check" className="h-3.5 w-3.5 shrink-0" />}
        {extra && (
          // Its own button, not a choice of the line it is on.
          // biome-ignore lint/a11y/noStaticElementInteractions: only keeps the click
          // biome-ignore lint/a11y/useKeyWithClickEvents: only keeps the click
          <span className="shrink-0" onClick={(e) => e.stopPropagation()}>
            {extra}
          </span>
        )}
      </div>
    </>
  );
}
