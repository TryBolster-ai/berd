import type { Editor } from "@tiptap/core";
import {
  type ReactNode,
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import { cn } from "@/shared/lib/cn";

const GAP = 6;
const EDGE = 8;
/** Smaller than this it would be no use, so it rather goes over the edge. */
const LOWEST = 160;

interface Sides {
  left: number;
  top: number;
  right: number;
  bottom: number;
}

/** The part of the page that can be seen, without a phone's keyboard. */
function seenPart(area: Element | null): Sides {
  const rect = area?.getBoundingClientRect();
  const screen = window.visualViewport;
  const top = screen?.offsetTop ?? 0;
  const bottom = top + (screen?.height ?? window.innerHeight);
  return {
    left: Math.max(rect?.left ?? 0, 0),
    top: Math.max(rect?.top ?? 0, top),
    right: Math.min(rect?.right ?? window.innerWidth, window.innerWidth),
    bottom: Math.min(rect?.bottom ?? bottom, bottom),
  };
}

interface PopupProps {
  editor: Editor;
  /** Where the thing it belongs to is on the screen. Asked again whenever that can
      have moved. */
  anchor: () => DOMRect | null;
  onClose: () => void;
  /** The height it would like, to choose a side before it is filled. */
  room: number;
  /** For something that takes the focus. A list below what is typed names itself, and
      a press between its lines leaves the focus in the text. */
  label?: string;
  className?: string;
  children: ReactNode;
}

/**
 * Something that opens at a block or at the caret, and moves along with the page.
 *
 * It opens below, or above when there is no room, and then stays on that side: a list
 * that gets shorter while someone types must not jump over the line. Its height is in
 * `--room`, for what scrolls in it.
 */
export function Popup({
  editor,
  anchor,
  onClose,
  room,
  label,
  className,
  children,
}: PopupProps) {
  const root = useRef<HTMLDivElement>(null);
  const isAbove = useRef<boolean | null>(null);
  // Not with `visibility`, because something in it may ask for the focus already.
  const [style, setStyle] = useState<Record<string, string>>({ opacity: "0" });
  const latest = useRef({ anchor, onClose });
  latest.current = { anchor, onClose };

  const place = useCallback(() => {
    const el = root.current;
    const box = el?.offsetParent?.getBoundingClientRect();
    const rect = latest.current.anchor();
    if (!el || !box || !rect) return;
    const seen = seenPart(el.closest(".b-page-scroll"));
    const over = rect.top - seen.top - GAP - EDGE;
    const under = seen.bottom - rect.bottom - GAP - EDGE;
    isAbove.current ??= under < room && over > under;
    const most = seen.right - el.offsetWidth - EDGE;
    const left = Math.max(seen.left + EDGE, Math.min(rect.left, most));
    const next: Record<string, string> = {
      left: `${Math.round(left - box.left)}px`,
      "--room": `${Math.round(Math.max(LOWEST, isAbove.current ? over : under))}px`,
      ...(isAbove.current
        ? { bottom: `${Math.round(box.bottom - rect.top + GAP)}px` }
        : { top: `${Math.round(rect.bottom - box.top + GAP)}px` }),
    };
    setStyle((now) =>
      JSON.stringify(now) === JSON.stringify(next) ? now : next,
    );
  }, [room]);

  // Before anyone sees it.
  useLayoutEffect(place, [place]);
  useEffect(() => {
    const el = root.current;
    const watch = new ResizeObserver(place);
    if (el) watch.observe(el);
    if (el?.offsetParent) watch.observe(el.offsetParent);
    const onPress = (e: PointerEvent) => {
      if (!el?.contains(e.target as Node)) latest.current.onClose();
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      e.preventDefault();
      e.stopPropagation();
      latest.current.onClose();
      editor.view.focus();
    };
    el?.addEventListener("keydown", onKey);
    editor.on("transaction", place);
    window.addEventListener("resize", place);
    window.visualViewport?.addEventListener("resize", place);
    document.addEventListener("pointerdown", onPress, true);
    return () => {
      watch.disconnect();
      el?.removeEventListener("keydown", onKey);
      editor.off("transaction", place);
      window.removeEventListener("resize", place);
      window.visualViewport?.removeEventListener("resize", place);
      document.removeEventListener("pointerdown", onPress, true);
    };
  }, [editor, place]);

  return (
    <div
      ref={root}
      className={cn("b-popup", className)}
      style={style}
      {...(label
        ? { role: "dialog", "aria-label": label }
        : { onMouseDown: (e: React.MouseEvent) => e.preventDefault() })}
    >
      {children}
    </div>
  );
}

/** Where a place in the text is on the screen, or null when it is not drawn. */
export function rectOfPlace(editor: Editor, pos: number): DOMRect | null {
  try {
    const { left, top, bottom } = editor.view.coordsAtPos(pos);
    return new DOMRect(left, top, 0, bottom - top);
  } catch {
    return null;
  }
}
