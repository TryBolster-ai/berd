import {
  type KeyboardEvent as ReactKeyboardEvent,
  type ReactNode,
  useEffect,
  useId,
  useRef,
} from "react";
import { FaIcon } from "./FaIcon";

interface HqDialogProps {
  title: string;
  onClose: () => void;
  children: ReactNode;
  footer?: ReactNode;
  wide?: boolean;
}

const CAN_HAVE_FOCUS =
  "a[href], button:not(:disabled), input:not(:disabled), select:not(:disabled), textarea:not(:disabled), [tabindex]:not([tabindex='-1']), [contenteditable='true']";

/** What is folded away cannot take the keyboard, though the page still lists it and even
    says how large it is. */
const isUnfolded = (el: HTMLElement) =>
  !el.closest("details:not([open]) > :not(summary)");

/** Puts the keyboard in the first field, unless the form names a better one to start in,
    and on the dialog itself when it has none. It used to take a field that was folded
    away: then the keyboard stayed on the page behind, and Enter opened the dialog again. */
function startIn(panel: HTMLElement) {
  const fields = [
    ...panel.querySelectorAll<HTMLElement>("[data-start-here]"),
    ...panel.querySelectorAll<HTMLElement>(
      "[data-dialog-body] :is(input, textarea, select, button):not(:disabled)",
    ),
  ];
  fields.find(isUnfolded)?.focus();
  if (!panel.contains(document.activeElement)) panel.focus();
}

/** Tab goes round inside the dialog, because what is behind it cannot be used. */
function keepFocusIn(panel: HTMLElement, e: ReactKeyboardEvent) {
  // A menu that was opened from the dialog looks after itself.
  if (e.key !== "Tab" || !panel.contains(document.activeElement)) return;
  const all = [...panel.querySelectorAll<HTMLElement>(CAN_HAVE_FOCUS)].filter(
    (el) => isUnfolded(el) && el.getClientRects().length > 0,
  );
  const [from, to] = e.shiftKey ? [all[0], all.at(-1)] : [all.at(-1), all[0]];
  const { activeElement } = document;
  if (activeElement !== from && !(e.shiftKey && activeElement === panel))
    return;
  e.preventDefault();
  to?.focus();
}

/** The dialogs that are open. The last one is on top. */
const stack: HTMLElement[] = [];

/* HQ's modal. It renders in place, not in a portal, because HQ's colours come
   from the app root and a portal would fall outside it. Clicking the backdrop
   does not close it, so a half-written form is not lost to a stray click.

   One can open over another, such as an app that a form needs. Escape closes only the
   one on top. It used to close all of them, and the form underneath was lost. The last
   one to open counts as the one on top, so a dialog that changes while another is open
   over it has to stay the same HqDialog and change only what is in it. */
export function HqDialog({
  title,
  onClose,
  children,
  footer,
  wide,
}: HqDialogProps) {
  const titleId = useId();
  const panel = useRef<HTMLDivElement>(null);
  const close = useRef(onClose);
  close.current = onClose;

  useEffect(() => {
    const me = panel.current;
    if (!me) return;
    const before = document.activeElement as HTMLElement | null;
    startIn(me);
    stack.push(me);
    const onKey = (e: KeyboardEvent) => {
      // One that closed a menu in the dialog is used up, and so is one that closed the
      // dialog over this one.
      if (e.key !== "Escape" || e.defaultPrevented || stack.at(-1) !== me)
        return;
      e.preventDefault();
      close.current();
    };
    window.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener("keydown", onKey);
      stack.splice(stack.indexOf(me), 1);
      before?.focus?.();
      // What opened it can be gone, such as the button for an app that is connected now.
      // The keyboard would be on the page behind the dialog underneath.
      const under = stack.at(-1);
      if (under && !under.contains(document.activeElement)) startIn(under);
    };
  }, []);

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4"
      style={{ background: "rgba(0,0,0,0.55)" }}
    >
      <div
        ref={panel}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        tabIndex={-1}
        onKeyDown={(e) => keepFocusIn(e.currentTarget, e)}
        className={`b-card w-full ${wide ? "max-w-3xl" : "max-w-lg"} max-h-[88vh] flex flex-col overflow-hidden outline-none`}
        style={{ boxShadow: "var(--b-shadow-md)" }}
      >
        <div className="flex items-center justify-between gap-3 px-5 pt-4 pb-3">
          <h2 id={titleId} className="b-h text-xl truncate">
            {title}
          </h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close"
            className="b-icon-btn b-hover-btn"
            style={{ color: "var(--b-pitch-600)" }}
          >
            <FaIcon name="x" className="w-4 h-4" />
          </button>
        </div>
        <div
          data-dialog-body
          className="flex-1 min-h-0 overflow-y-auto b-scroll px-5 pb-5"
        >
          {children}
        </div>
        {footer && (
          <div
            className="flex items-center justify-end gap-2 px-5 py-3"
            style={{ borderTop: "1px solid var(--b-line-card)" }}
          >
            {footer}
          </div>
        )}
      </div>
    </div>
  );
}
