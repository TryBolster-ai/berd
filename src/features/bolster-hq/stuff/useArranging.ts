import { useEffect, useRef } from "react";
import { useMyChannels } from "../components/sidebar/SidebarChannels";
import { alsoDropOn } from "../files/drive/drag";
import { pointerDrag } from "../lib/pointerDrag";
import { placesAfterMove } from "../lib/sidebarLayout";
import { useBolsterHqStore } from "../store/useBolsterHqStore";
import {
  AT_REST,
  isInOwnOrder,
  spotAt,
  type StuffSpot,
  useStuffDrag,
} from "./drag";
import {
  CHANNELS,
  fileThingId,
  isHome,
  movesTo,
  nextTo,
  type StuffRow,
  type StuffTree,
} from "./tree";
import { setOpen, stuffActions } from "./useStuff";
import type { ShownThing } from "./useThings";

/** Something is held over a closed folder this long before it opens. */
const OPENS_AFTER_MS = 600;

/** Moving things: with the mouse, and channels in their own order by keyboard too. */
export function useArranging(tree: StuffTree<ShownThing>, mayArrange: boolean) {
  const channels = useMyChannels();
  const placeChannels = useBolsterHqStore((s) => s.placeChannels);
  const latest = useRef({ tree, channels, mayArrange });
  latest.current = { tree, channels, mayArrange };

  /** In the company's own order of channels, which has also those that are elsewhere in
      Stuff. */
  const orderChannel = (
    moved: string,
    side: "before" | "after",
    id: string,
  ) => {
    const { channels } = latest.current;
    const others = channels.filter((c) => `channel:${c.id}` !== moved);
    const at = others.findIndex((c) => `channel:${c.id}` === id);
    placeChannels(
      placesAfterMove(
        channels,
        moved.slice("channel:".length),
        side === "before" ? at : at + 1,
      ),
    );
  };

  const land = (ids: string[], { kind, id }: StuffSpot) => {
    const { tree } = latest.current;
    if (kind === "into") {
      const back = ids.filter((i) => isHome(tree, i, id));
      const away = ids.filter((i) => !back.includes(i));
      setOpen(id, true);
      for (const i of back) void stuffActions.remove(i);
      if (away.length) void stuffActions.put(movesTo(tree, away, id));
      return;
    }
    if (isInOwnOrder(ids, id) && !tree.places.has(id)) {
      const [moved] = ids;
      orderChannel(moved, kind, id);
      if (tree.places.has(moved)) void stuffActions.remove(moved);
      return;
    }
    const before = kind === "before" ? id : nextTo(tree, id, ids);
    const around = tree.parentOf.get(id) ?? null;
    void stuffActions.put(movesTo(tree, ids, around, before));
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
    reorderChannel(id: string, by: 1 | -1) {
      // Past the one that is next to it on the screen.
      const list = (tree.inside.get(CHANNELS) ?? []).filter(
        (e) => e.position === null,
      );
      const next = list[list.findIndex((e) => e.id === id) + by];
      if (next) orderChannel(id, by < 0 ? "before" : "after", next.id);
    },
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
