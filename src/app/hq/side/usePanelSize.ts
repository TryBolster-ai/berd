import { type RefObject, useLayoutEffect, useMemo } from "react";
import { useWidth } from "@/features/bolster-hq/products/health/useWidth";
import { type PanelSize, panelSize } from "./panelSize";
import { keepWidth, useSideChoices } from "./sideChoices";

/** There is one coding page at a time, and so one panel. */
let isOver = false;

/** Whether an open panel lies over the conversation just now. For a press, which has to make
    room for the message box first. */
export const liesOver = () => isOver;

export interface PanelRoom extends PanelSize {
  /** The person dragged the edge there. null is half of the room again. */
  wish: (width: number | null) => void;
}

/** How wide the panel is, or would be when it is opened.
    @param ref holds the conversation and the panel */
export function usePanelSize(ref: RefObject<HTMLElement | null>): PanelRoom {
  const room = useWidth(ref, 0);
  const wished = useSideChoices((s) => s.width);
  const size = useMemo(
    () => ({
      ...panelSize(room, wished),
      // What was dragged beyond where it stops is not kept. It would show on a larger screen.
      wish: (width: number | null) =>
        keepWidth(width && panelSize(room, width).width),
    }),
    [room, wished],
  );
  useLayoutEffect(() => {
    isOver = size.isOver;
    return () => {
      isOver = false;
    };
  }, [size.isOver]);
  return size;
}
