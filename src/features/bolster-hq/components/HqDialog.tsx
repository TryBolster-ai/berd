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

/** Tab goes round inside the dialog, because what is behind it cannot be used. */
function keepFocusIn(panel: HTMLElement, e: ReactKeyboardEvent) {
  // A menu that was opened from the dialog looks after itself.
  if (e.key !== "Tab" || !panel.contains(document.activeElement)) return;
  const all = [...panel.querySelectorAll<HTMLElement>(CAN_HAVE_FOCUS)].filter(
    (el) => el.getClientRects().length > 0,
  );
  const [from, to] = e.shiftKey ? [all[0], all.at(-1)] : [all.at(-1), all[0]];
  const { activeElement } = document;
  if (activeElement !== from && !(e.shiftKey && activeElement === panel))
    return;
  e.preventDefault();
  to?.focus();
}

/** The dialogs that are open. The last one is on top. */
const stack: symbol[] = [];

/* HQ's modal. It renders in place, not in a portal, because HQ's colours come
   from the app root and a portal would fall outside it. Clicking the backdrop
   does not close it, so a half-written form is not lost to a stray click.

   One can open over another, such as an app that a form needs. Escape closes only the
   one on top. It used to close all of them, and the form underneath was lost. */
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
    const before = document.activeElement as HTMLElement | null;
    // The first field, unless the form names a better one to start in.
    const first =
      panel.current?.querySelector<HTMLElement>("[data-start-here]") ??
      panel.current?.querySelector<HTMLElement>(
        "[data-dialog-body] :is(input, textarea, select, button):not(:disabled)",
      );
    (first ?? panel.current)?.focus();
    const me = Symbol("dialog");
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
