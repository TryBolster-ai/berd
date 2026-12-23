import type { Editor } from "@tiptap/core";
import { useEffect, useMemo, useRef, useState } from "react";
import { cn } from "@/shared/lib/cn";
import { FaIcon } from "../../../../../../components/FaIcon";
import { keyName } from "../../../../../drive/keyNames";
import { FEATURES } from "../..";
import type { OpenPage } from "../../types";
import { BlockIcon } from "../looks/BlockIcon";
import { Popup } from "../Popup";
import { focusMenu } from "../ui";
import type { Unit } from "../model/units";
import { type MenuLine, menuLines, searchLines } from "./menuLines";

const LIST = "b-block-lines";
/** Room for the second list beside the first. Without it, it takes its place. */
const WIDE = 480;

interface RowProps {
  line: MenuLine;
  id: string;
  isActive: boolean;
  onPoint: () => void;
  onPick: () => void;
}

function Row({ line, id, isActive, onPoint, onPick }: RowProps) {
  return (
    <>
      {line.ruled && <div className="b-menu-rule" />}
      {/* biome-ignore lint/a11y/useKeyWithClickEvents: the search field has the keys */}
      {/* biome-ignore lint/a11y/useFocusableInteractive: the search field has the focus */}
      <div
        id={id}
        role="option"
        aria-selected={isActive}
        aria-disabled={line.disabled}
        aria-haspopup={line.items ? "listbox" : undefined}
        className={cn(
          "b-suggestion",
          line.danger && "is-danger",
          line.disabled && "opacity-45",
        )}
        onPointerMove={(e) => e.pointerType === "mouse" && onPoint()}
        onMouseDown={(e) => e.preventDefault()}
        onClick={() => !line.disabled && onPick()}
      >
        <BlockIcon name={line.key} icon={line.icon} tint={line.tint} />
        <span className="flex-1 truncate">{line.label}</span>
        {line.checked && <FaIcon name="check" className="w-3.5 h-3.5" />}
        {line.keys && <kbd>{keyName(line.keys)}</kbd>}
        {line.items && <FaIcon name="chevronRight" className="w-3 h-3" />}
      </div>
    </>
  );
}

interface BlockMenuProps {
  editor: Editor;
  page: OpenPage;
  units: Unit[];
  /** Where the handle is on the screen. */
  anchor: () => DOMRect | null;
  onClose: () => void;
}

/** The menu of a block's handle: everything that can be done with the selected blocks,
    found by typing or by looking. */
export function BlockMenu({
  editor,
  page,
  units,
  anchor,
  onClose,
}: BlockMenuProps) {
  const [query, setQuery] = useState("");
  const [active, setActive] = useState(-1);
  /** The line whose own list is open, and the active line in there. */
  const [open, setOpen] = useState<{ key: string; active: number } | null>(
    null,
  );
  const input = useRef<HTMLInputElement>(null);
  const root = useRef<HTMLDivElement>(null);
  const [isWide] = useState(() => window.innerWidth >= WIDE + 160);

  const all = useMemo(
    () => menuLines(editor, page, units, FEATURES),
    [editor, page, units],
  );
  const lines = query.trim() ? searchLines(all, query) : all;
  const inner = lines.find((l) => l.key === open?.key)?.items ?? null;
  const isInside = inner !== null && open !== null && open.active >= 0;

  useEffect(() => focusMenu(input.current, root.current), []);
  const activeId =
    isInside && open
      ? `${LIST}-in-${open.active}`
      : active >= 0
        ? `${LIST}-${active}`
        : undefined;
  useEffect(() => {
    if (!activeId) return;
    root.current
      ?.querySelector(`[id="${activeId}"]`)
      ?.scrollIntoView?.({ block: "nearest" });
  }, [activeId]);

  const pick = (line: MenuLine | undefined) => {
    if (!line || line.disabled) return;
    if (line.items) {
      setOpen({ key: line.key, active: 0 });
      return;
    }
    onClose();
    editor.view.focus();
    line.run?.();
  };
  const step = (by: number) => {
    if (isInside && inner && open) {
      const next = (open.active + by + inner.length) % inner.length;
      setOpen({ ...open, active: next });
      return;
    }
    setOpen(null);
    const from = active < 0 && by < 0 ? 0 : active;
    if (lines.length) setActive((from + by + lines.length) % lines.length);
  };
  const onKeyDown = (e: React.KeyboardEvent) => {
    const act = {
      ArrowDown: () => step(1),
      ArrowUp: () => step(-1),
      Enter: () =>
        pick(isInside && open ? inner?.[open.active] : lines[active]),
      ArrowRight: () => !query && lines[active]?.items && pick(lines[active]),
      ArrowLeft: () => isInside && setOpen(null),
      Tab: () => {},
    }[e.key];
    if (e.nativeEvent.isComposing || !act) return;
    const isMoving = e.key.startsWith("Arrow") && /Left|Right/.test(e.key);
    // Left and right also move the caret in the search field.
    if (isMoving && query) return;
    e.preventDefault();
    act();
  };

  const list = (
    shown: MenuLine[],
    prefix: string,
    at: number,
    point: (i: number) => void,
  ) =>
    shown.map((line, i) => (
      <Row
        key={line.key}
        line={line}
        id={`${prefix}-${i}`}
        isActive={i === at || (prefix === LIST && line.key === open?.key)}
        onPoint={() => i !== at && point(i)}
        onPick={() => pick(line)}
      />
    ));
  const innerList =
    inner &&
    list(inner, `${LIST}-in`, open?.active ?? -1, (i) =>
      setOpen((now) => now && { ...now, active: i }),
    );
  const isReplaced = !isWide && inner !== null;

  return (
    <Popup
      editor={editor}
      anchor={anchor}
      onClose={onClose}
      label="Block"
      room={380}
    >
      <div ref={root} tabIndex={-1} className="b-handle-menu b-focus-holder">
        <div className="b-card b-scroll b-handle-panel">
          <input
            ref={input}
            type="text"
            value={query}
            onChange={(e) => {
              setQuery(e.target.value);
              setOpen(null);
              setActive(e.target.value.trim() ? 0 : -1);
            }}
            onKeyDown={onKeyDown}
            placeholder="Search actions"
            aria-label="Search actions"
            role="combobox"
            aria-expanded="true"
            aria-controls={LIST}
            aria-activedescendant={activeId}
            className="b-handle-search"
          />
          {isReplaced && (
            <button
              type="button"
              className="b-suggestion w-full"
              onClick={() => setOpen(null)}
            >
              <FaIcon name="arrowLeft" className="w-3.5 h-3.5" />
              Back
            </button>
          )}
          <div id={LIST} role="listbox" aria-label="Actions">
            {isReplaced
              ? innerList
              : list(lines, LIST, active, (i) => {
                  setActive(i);
                  const { key, items } = lines[i];
                  setOpen(items && isWide ? { key, active: -1 } : null);
                })}
            {lines.length === 0 && (
              <p className="px-2 py-1.5 text-sm text-(--b-pitch-600)">
                Nothing found
              </p>
            )}
          </div>
        </div>
        {isWide && innerList && (
          <Flyout key={open?.key} label={open?.key ?? ""}>
            {innerList}
          </Flyout>
        )}
      </div>
    </Popup>
  );
}

/** The list of one line, on the side where there is room, next to that line. */
function Flyout({
  label,
  children,
}: {
  label: string;
  children: React.ReactNode;
}) {
  const el = useRef<HTMLDivElement>(null);
  const [at, setAt] = useState<React.CSSProperties>({ visibility: "hidden" });
  useEffect(() => {
    const panel = el.current;
    const parent = panel?.offsetParent?.getBoundingClientRect();
    const row = panel?.parentElement
      ?.querySelector('[aria-haspopup][aria-selected="true"]')
      ?.getBoundingClientRect();
    if (!panel || !parent || !row) return;
    const { width, height } = panel.getBoundingClientRect();
    const isRight = parent.right + width + 8 < window.innerWidth;
    const top = Math.max(
      8,
      Math.min(row.top - 6, window.innerHeight - height - 8),
    );
    setAt({
      top: top - parent.top,
      ...(isRight ? { left: "100%" } : { right: "100%" }),
    });
  }, []);
  return (
    <div
      ref={el}
      role="listbox"
      aria-label={label}
      className="b-card b-scroll b-handle-panel b-handle-flyout"
      style={at}
    >
      {children}
    </div>
  );
}
