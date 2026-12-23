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

/** The part of the window where the page can be seen, without a phone's keyboard. */
export function visiblePart(el: Element) {
  const scroller = el.closest(".b-page-scroll")?.getBoundingClientRect();
  const screen = window.visualViewport;
  const top = screen?.offsetTop ?? 0;
  const bottom = top + (screen?.height ?? window.innerHeight);
  return {
    top: Math.max(top, scroller?.top ?? 0),
    bottom: Math.min(bottom, scroller?.bottom ?? bottom),
    left: Math.max(0, scroller?.left ?? 0),
    right: Math.min(window.innerWidth, scroller?.right ?? window.innerWidth),
  };
}

interface FloatingProps {
  editor: Editor;
  /** Where the thing it belongs to is now. Asked again whenever the page changes. */
  anchor: () => DOMRect | null;
  onClose: () => void;
  children: ReactNode;
  /** Given to a small form, which is then a dialog for screen readers. A list for what
      is typed in the text says what it is itself. */
  label?: string;
  className?: string;
  /** The height it needs once it is filled, to choose a side only once. */
  room?: number;
}

/**
 * A menu or a small form next to something in the page. It is inside the page and not
 * at the end of HQ, so it moves along when the page scrolls.
 *
 * It opens below, or above when there is no room, and then stays on that side: a
 * list that gets shorter while someone types must not jump over the line.
 */
export function Floating({
  editor,
  anchor,
  onClose,
  children,
  label,
  className,
  room = 260,
}: FloatingProps) {
  const root = useRef<HTMLDivElement>(null);
  const above = useRef<boolean | null>(null);
  const latest = useRef({ anchor, onClose });
  latest.current = { anchor, onClose };

  /** @param el what is in the same box as this will be, or is this itself */
  const spotOf = useCallback(
    (el: HTMLElement, width: number): React.CSSProperties | null => {
      const box = el.offsetParent?.getBoundingClientRect();
      const rect = latest.current.anchor();
      if (!box || !rect) return null;
      const seen = visiblePart(el);
      const over = rect.top - seen.top - GAP;
      const under = seen.bottom - rect.bottom - GAP;
      above.current ??= under < room && over > under;
      const left = Math.max(
        seen.left + EDGE,
        Math.min(rect.left, seen.right - width - EDGE),
      );
      return {
        left: Math.round(left - box.left),
        maxHeight: Math.max(160, (above.current ? over : under) - EDGE),
        ...(above.current
          ? { bottom: Math.round(box.bottom - rect.top + GAP) }
          : { top: Math.round(rect.bottom - box.top + GAP) }),
      };
    },
    [room],
  );
  // Near its place from the start, though nobody sees it yet: a field in it takes the
  // focus at once, and would scroll the page to wherever it is then. Not hidden with
  // `visibility`, because then it could not take the focus.
  const [at, setAt] = useState<React.CSSProperties>(() => ({
    ...spotOf(editor.view.dom, 0),
    opacity: 0,
  }));
  const place = useCallback(() => {
    const el = root.current;
    const next = el && spotOf(el, el.offsetWidth);
    if (next)
      setAt((now) =>
        JSON.stringify(now) === JSON.stringify(next) ? now : next,
      );
  }, [spotOf]);

  // After every change of what is in it, before anyone sees it.
  useLayoutEffect(place);

  useEffect(() => {
    const el = root.current;
    const watch = new ResizeObserver(place);
    if (el) watch.observe(el);
    if (el?.offsetParent) watch.observe(el.offsetParent);
    editor.on("transaction", place);
    window.addEventListener("resize", place);
    window.visualViewport?.addEventListener("resize", place);
    const onPointer = (e: PointerEvent) => {
      const target = e.target as Element;
      if (
        el?.contains(target) ||
        target.closest("[data-radix-popper-content-wrapper]")
      )
        return;
      latest.current.onClose();
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape" || e.defaultPrevented) return;
      e.preventDefault();
      e.stopPropagation();
      latest.current.onClose();
      editor.view.focus();
    };
    document.addEventListener("pointerdown", onPointer, true);
    el?.addEventListener("keydown", onKey);
    return () => {
      watch.disconnect();
      editor.off("transaction", place);
      window.removeEventListener("resize", place);
      window.visualViewport?.removeEventListener("resize", place);
      document.removeEventListener("pointerdown", onPointer, true);
      el?.removeEventListener("keydown", onKey);
    };
  }, [editor, place]);

  return (
    <div
      ref={root}
      {...(label && { role: "dialog", "aria-label": label })}
      className={cn("b-card b-floating b-scroll", className)}
      style={at}
    >
      {children}
    </div>
  );
}

/** Where a stretch of text is on the screen: its first line, or its last. */
export function rectOfText(
  editor: Editor,
  from: number,
  to = from,
): DOMRect | null {
  try {
    const start = editor.view.coordsAtPos(from);
    const end = to === from ? start : editor.view.coordsAtPos(to, -1);
    const oneLine = Math.abs(start.top - end.top) < 4;
    const left = oneLine ? start.left : Math.min(start.left, end.left);
    return new DOMRect(
      left,
      start.top,
      oneLine ? Math.max(0, end.right - left) : 0,
      end.bottom - start.top,
    );
  } catch {
    // The text is gone or not drawn yet.
    return null;
  }
}
