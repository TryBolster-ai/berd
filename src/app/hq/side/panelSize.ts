/** Below this neither the conversation nor what stands beside it can be used. */
const LEAST = 360;

export interface PanelSize {
  width: number;
  /** There is no room for both, so the panel lies over the conversation. */
  isOver: boolean;
}

/** How wide the panel is where so much room is for the conversation and the panel together.
    Half of it, unless the person dragged the edge. Both keep 360 px whatever they wished, so
    a panel that was made wide on a large screen does not press the conversation flat on a
    small one. What they wished is not changed by that: it is there again with more room.
    @param wished null as long as nobody dragged the edge */
export function panelSize(room: number, wished: number | null): PanelSize {
  if (room < LEAST * 2) return { width: room, isOver: true };
  const width = Math.min(Math.max(wished ?? room / 2, LEAST), room - LEAST);
  return { width: Math.round(width), isOver: false };
}
