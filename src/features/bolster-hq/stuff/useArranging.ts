import { useEffect, useRef } from "react";
import { alsoDropOn } from "../files/drive/drag";
import { pointerDrag } from "../lib/pointerDrag";
import { AT_REST, spotAt, type StuffSpot, useStuffDrag } from "./drag";
import { moveTo } from "./moveTo";
import { fileThingId, nextTo, type StuffRow, type StuffTree } from "./tree";
import { setOpen } from "./useStuff";
import type { ShownThing } from "./useThings";

/** Something is held over a closed folder this long before it opens. */
const OPENS_AFTER_MS = 600;

/** Moving things with the mouse. */
export function useArranging(tree: StuffTree<ShownThing>, mayArrange: boolean) {
  const latest = useRef({ tree, mayArrange });
  latest.current = { tree, mayArrange };

  const land = (ids: string[], { kind, id }: StuffSpot) => {
    const { tree } = latest.current;
    if (kind === "into") return moveTo(tree, ids, id);
    const before = kind === "before" ? id : nextTo(tree, id, ids);
    moveTo(tree, ids, tree.parentOf.get(id) ?? null, { before });
  };
  const landLatest = useRef(land);
  landLatest.current = land;

  // Files are dragged by Files, from the Drive too, and can be let go here.
  useEffect(
    () =>
      alsoDropOn({
        at(files, point) {
          const { tree, mayArrange } = latest.current;
          const ids = files.map(fileThingId);
          const spot = mayArrange ? spotAt(tree, ids, files, point) : null;
          useStuffDrag.setState({ over: spot });
          return spot && (() => landLatest.current(ids, spot));
        },
        end: () => useStuffDrag.setState(AT_REST),
      }),
    [],
  );
  useOpenOnHold();

  return {
    land,
    drag(
      down: React.PointerEvent,
      row: StuffRow<ShownThing>,
      land: (ids: string[], spot: StuffSpot) => void,
    ) {
      const { id, title } = row;
      pointerDrag(down, {
        start(point) {
          useStuffDrag.setState({ thing: row.thing ?? { id, title }, point });
          return true;
        },
        move: (point) =>
          useStuffDrag.setState({
            point,
            over: spotAt(latest.current.tree, [id], null, point),
          }),
        drop() {
          const { over } = useStuffDrag.getState();
          if (over) land([id], over);
        },
        end: () => useStuffDrag.setState(AT_REST),
      });
    },
  };
}

function useOpenOnHold() {
  const over = useStuffDrag((s) =>
    s.over?.kind === "into" ? s.over.id : null,
  );
  useEffect(() => {
    if (!over) return;
    const timer = setTimeout(() => setOpen(over, true), OPENS_AFTER_MS);
    return () => clearTimeout(timer);
  }, [over]);
}
