import * as Pop from "@radix-ui/react-popover";
import { type ReactNode, useRef } from "react";
import { cn } from "@/shared/lib/cn";
import { keepFocus } from "../../ui/keepFocus";

const root = () =>
  document.querySelector<HTMLElement>(".bolster-hq-root") ?? document.body;

/**
 * A small window beside something on screen, such as the editor of a cell. Like the
 * Popup of files/ui/Menu.tsx, but it opens because someone did something else than
 * press a button.
 */
export function Anchored({
  at,
  onClose,
  onEscape,
  children,
  label,
  cover = false,
  align = "start",
  side = "bottom",
  className,
}: {
  at: Element | null;
  onClose: () => void;
  /** Before it closes because of that key. */
  onEscape?: () => void;
  children: ReactNode;
  label: string;
  /** Lies over the thing it belongs to instead of under it. */
  cover?: boolean;
  align?: "start" | "center" | "end";
  side?: "bottom" | "right";
  className?: string;
}) {
  // What it belongs to can leave the screen while a long table scrolls. It then stays
  // where it was last.
  const last = useRef<DOMRect | null>(null);
  const place = useRef({
    getBoundingClientRect: () => {
      if (at?.isConnected || !last.current)
        last.current = at?.getBoundingClientRect() ?? new DOMRect();
      return last.current;
    },
  });
  if (!at) return null;
  return (
    <Pop.Root open onOpenChange={(open) => !open && onClose()}>
      <Pop.Anchor virtualRef={place} />
      <Pop.Portal container={root()}>
        <Pop.Content
          ref={keepFocus}
          aria-label={label}
          align={align}
          side={side}
          sideOffset={cover ? -at.getBoundingClientRect().height : 4}
          collisionPadding={8}
          onEscapeKeyDown={onEscape}
          // Whoever opened it decides where the focus goes next.
          onCloseAutoFocus={(e) => e.preventDefault()}
          onKeyDown={(e) => {
            // The view behind it has the same keys.
            e.stopPropagation();
          }}
          className={cn(
            "b-card z-50 max-h-(--radix-popper-available-height) overflow-y-auto b-scroll text-sm outline-none",
            className,
          )}
          style={{ boxShadow: "var(--b-shadow-md)" }}
        >
          {children}
        </Pop.Content>
      </Pop.Portal>
    </Pop.Root>
  );
}
