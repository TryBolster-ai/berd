import { type RefObject, useRef } from "react";
import { useBolsterHqStore } from "../../store/useBolsterHqStore";
import type { HqFile } from "../types";
import { startDrag } from "./drag";
import type { Layout } from "./layout";
import { click, NOTHING, only } from "./selection";
import { useHeldMenu } from "./touch";
import { useBoxSelect } from "./useBoxSelect";
import { driveActions, useDrive } from "./useDrive";

const isControl = (target: EventTarget) =>
  Boolean((target as Element).closest("button, input"));
const isTouch = (e: React.MouseEvent) =>
  (e.nativeEvent as PointerEvent).pointerType === "touch";

/**
 * What the mouse and fingers do with the files of a list: select, open, drag, draw
 * a box and ask for the menu.
 *
 * A finger has no double click, so a tap opens. Holding it down gives the menu, and
 * while something is selected a tap selects more.
 *
 * @param hasEmptyMenu whether a right click beside the files has a menu too
 */
export function useFilePointer(
  content: RefObject<HTMLElement | null>,
  layout: Layout,
  files: HqFile[],
  order: string[],
  hasEmptyMenu: boolean,
) {
  const openFile = useBolsterHqStore((s) => s.openFile);
  const box = useBoxSelect(content, layout, order);
  /** What the menu will be for. Undefined on empty space. */
  const under = useRef<HqFile | undefined>(undefined);
  const byKeyboard = useRef(false);
  const held = useHeldMenu();

  const fileAt = (target: EventTarget) => {
    const id = (target as Element).closest<HTMLElement>("[data-file-id]")
      ?.dataset.fileId;
    return files.find((f) => f.id === id);
  };
  /** Where nothing can be made there is no menu for the space beside the files. */
  const hasMenu = () => Boolean(under.current) || hasEmptyMenu;
  const isSelected = (file: HqFile) =>
    useDrive.getState().selection.ids.has(file.id);

  return {
    box: box.box,

    /** Before the menu opens. One of several selected files stands for them all. */
    beforeMenu() {
      held.onOpen();
      const file = under.current;
      if (byKeyboard.current) return;
      if (!file) driveActions.select(NOTHING);
      else if (!isSelected(file)) driveActions.select(only(file.id));
    },

    handlers: {
      ...held.handlers,

      onPointerDown(e: React.PointerEvent) {
        under.current = fileAt(e.target);
        byKeyboard.current = false;
        // An iPhone says nothing more before the menu opens.
        if (isTouch(e) && !hasMenu()) e.preventDefault();
        if (isControl(e.target)) return;
        const file = under.current;
        const adds = e.shiftKey || e.metaKey || e.ctrlKey;
        const onName = (e.target as Element).closest("[data-grab]");
        if (!file || adds || !(onName || isSelected(file))) return box.start(e);
        startDrag(e, () => {
          if (!isSelected(file)) driveActions.select(only(file.id));
          return files.filter(isSelected);
        });
      },

      onContextMenu(e: React.MouseEvent) {
        // The menu key gives no button, and is for what is selected.
        byKeyboard.current = e.button !== 2 && !e.ctrlKey && !isTouch(e);
        if (byKeyboard.current) return;
        under.current = fileAt(e.target);
        if (!hasMenu()) e.preventDefault();
      },

      onClick(e: React.MouseEvent) {
        if (isControl(e.target)) return;
        const file = fileAt(e.target);
        if (!file) return driveActions.select(NOTHING);
        const { selection } = useDrive.getState();
        const touch = isTouch(e);
        if (touch && selection.ids.size === 0) return openFile(file.id);
        driveActions.select(
          click(selection, order, file.id, {
            shift: e.shiftKey,
            toggle: e.metaKey || e.ctrlKey || touch,
          }),
        );
      },

      onDoubleClick(e: React.MouseEvent) {
        const file = isControl(e.target) ? undefined : fileAt(e.target);
        if (file) openFile(file.id);
      },
    },
  };
}
