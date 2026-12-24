import * as Context from "@radix-ui/react-context-menu";
import * as Drop from "@radix-ui/react-dropdown-menu";
import * as Pop from "@radix-ui/react-popover";
import type { ReactNode, SyntheticEvent } from "react";
import { FaIcon, type FaIconName } from "../../components/FaIcon";
import { keepFocus } from "./keepFocus";

/* Menus and pop-ups for files. They open inside HQ's root element and not at the end
   of the page, because HQ's colours come from that element. */

export type MenuEntry =
  /** A line between groups. */
  | "line"
  | {
      label: string;
      icon?: FaIconName;
      /** The keys that do the same, such as "⌘D". */
      keys?: string;
      danger?: boolean;
      disabled?: boolean;
      checked?: boolean;
      items?: MenuEntry[];
      onSelect?: () => void;
    };

/** A menu that closes gives the keyboard back to its button a moment later. What
    opens from it waits for that, or it would lose the keyboard again. */
export const afterMenu = (work: () => void) => () => {
  setTimeout(work, 30);
};

const root = () =>
  document.querySelector<HTMLElement>(".bolster-hq-root") ?? document.body;

const PANEL =
  "b-card z-50 min-w-48 max-h-(--radix-popper-available-height) overflow-y-auto b-scroll p-1 text-sm outline-none";
const PANEL_STYLE = { boxShadow: "var(--b-shadow-md)" };
const ROW =
  "flex w-full items-center gap-2.5 px-2.5 py-1.5 rounded-(--b-radius-control) outline-none select-none cursor-default data-[highlighted]:bg-(--b-hover-wash) data-[state=open]:bg-(--b-hover-wash) data-[disabled]:opacity-45";

/** Both kinds of Radix menu have the same parts. */
function Entries({
  parts: P,
  entries,
}: {
  parts: typeof Drop | typeof Context;
  entries: MenuEntry[];
}) {
  return entries.map((entry, i) => {
    if (entry === "line")
      return (
        <P.Separator
          // biome-ignore lint/suspicious/noArrayIndexKey: lines have no name and never move
          key={`line-${i}`}
          className="my-1 h-px"
          style={{ background: "var(--b-line-card)" }}
        />
      );
    const row = (
      <>
        {entry.icon && <FaIcon name={entry.icon} className="w-4 h-4" />}
        <span className="flex-1 truncate">{entry.label}</span>
        {entry.checked && <FaIcon name="check" className="w-3.5 h-3.5" />}
        {entry.keys && (
          <span className="text-xs" style={{ color: "var(--b-pitch-500)" }}>
            {entry.keys}
          </span>
        )}
      </>
    );
    const style = {
      color: entry.danger ? "var(--b-danger-ink)" : "var(--b-pitch)",
    };
    if (entry.items)
      return (
        <P.Sub key={entry.label}>
          <P.SubTrigger className={ROW} style={style} disabled={entry.disabled}>
            {row}
            <FaIcon name="chevronRight" className="w-3 h-3" />
          </P.SubTrigger>
          <P.Portal container={root()}>
            <P.SubContent
              className={PANEL}
              style={PANEL_STYLE}
              collisionPadding={8}
            >
              <Entries parts={P} entries={entry.items} />
            </P.SubContent>
          </P.Portal>
        </P.Sub>
      );
    return (
      <P.Item
        key={entry.label}
        className={ROW}
        style={style}
        disabled={entry.disabled}
        onSelect={entry.onSelect}
      >
        {row}
      </P.Item>
    );
  });
}

/** React passes what happens in an open menu on to what its button is in, such as a
    line of a list, though the menu is not in there. A click on "Rename" would clear the
    selection, and pressing on an entry would drag the line. */
const stay = (e: SyntheticEvent) => {
  if (!e.currentTarget.contains(e.target as Node)) e.stopPropagation();
};

/** A menu that opens from a button. `children` is that button. */
export function DropMenu({
  entries,
  children,
  align = "end",
}: {
  entries: MenuEntry[];
  children: ReactNode;
  align?: "start" | "end";
}) {
  return (
    // biome-ignore lint/a11y/noStaticElementInteractions: it only keeps events in
    <span
      className="contents"
      onPointerDown={stay}
      onClick={stay}
      onDoubleClick={stay}
      onContextMenu={stay}
      onFocus={stay}
      onKeyDown={stay}
    >
      <Drop.Root modal={false}>
        <Drop.Trigger asChild>{children}</Drop.Trigger>
        <Drop.Portal container={root()}>
          <Drop.Content
            align={align}
            sideOffset={4}
            collisionPadding={8}
            className={PANEL}
            style={PANEL_STYLE}
          >
            <Entries parts={Drop} entries={entries} />
          </Drop.Content>
        </Drop.Portal>
      </Drop.Root>
    </span>
  );
}

/** A menu for a right click anywhere on `children`, one element. */
export function RightClickMenu({
  entries,
  children,
  onOpen,
}: {
  entries: MenuEntry[];
  children: ReactNode;
  onOpen?: () => void;
}) {
  return (
    <Context.Root modal={false} onOpenChange={(open) => open && onOpen?.()}>
      <Context.Trigger asChild>{children}</Context.Trigger>
      <Context.Portal container={root()}>
        <Context.Content
          collisionPadding={8}
          className={PANEL}
          style={PANEL_STYLE}
        >
          <Entries parts={Context} entries={entries} />
        </Context.Content>
      </Context.Portal>
    </Context.Root>
  );
}

/** Anything else that opens from a button. */
export function Popup({
  trigger,
  children,
  align = "start",
  open,
  onOpenChange,
}: {
  trigger: ReactNode;
  children: ReactNode;
  align?: "start" | "center" | "end";
  open?: boolean;
  onOpenChange?: (open: boolean) => void;
}) {
  return (
    <Pop.Root open={open} onOpenChange={onOpenChange}>
      <Pop.Trigger asChild>{trigger}</Pop.Trigger>
      <Pop.Portal container={root()}>
        <Pop.Content
          ref={keepFocus}
          align={align}
          sideOffset={4}
          collisionPadding={8}
          className={PANEL}
          style={PANEL_STYLE}
        >
          {children}
        </Pop.Content>
      </Pop.Portal>
    </Pop.Root>
  );
}
