import { useCallback, useMemo, useState } from "react";
import { useBolsterHqStore } from "../../../store/useBolsterHqStore";
import type { HqFile } from "../../types";
import { type Looking, shownColumns, type View, type World } from "../model";
import { databaseActions } from "../store/actions";
import { today, weekStart } from "../store/clock";
import { realId, whenReal } from "../store/ids";
import type { Database } from "../store/snapshot";
import {
  isByHand,
  placesBefore,
  rowsOf,
  valuesForNew,
} from "../store/viewRows";
import type { ViewHere } from "../ViewContext";
import { peekActions, usePeek } from "../peek/usePeek";

/** Everything a view needs, worked out from the database and what someone is doing. */
export function useHere({
  database,
  world,
  view,
  readOnly,
  inPage,
  scroller,
  search,
  frameId,
}: {
  database: Database;
  world: World<HqFile>;
  view: View;
  readOnly: boolean;
  inPage: boolean;
  scroller: HTMLElement | null;
  search: string;
  frameId: string;
}): ViewHere {
  const databaseId = database.file.id;
  const { rows: all, props } = database;
  const me = useBolsterHqStore((s) => s.currentUserId);
  const day = today();
  const about = useMemo<Looking>(
    () => ({ me, today: day, weekStart: weekStart() }),
    [me, day],
  );

  // Rows made here stay until someone looks at them another way.
  const look = JSON.stringify([view.id, view.filter]);
  const [made, setMade] = useState<{ look: string; ids: string[] }>({
    look,
    ids: [],
  });
  const [held, hold] = useState<string | null>(null);
  const stay = useMemo(
    () =>
      new Set([
        ...(made.look === look ? made.ids : []),
        ...(held ? [held] : []),
      ]),
    [made, look, held],
  );

  const columns = useMemo(
    () => shownColumns(props.columns, view),
    [props.columns, view],
  );
  const shown = useMemo(
    () => rowsOf(databaseId, all, view, world, about, { search, stay }),
    [databaseId, all, view, world, about, search, stay],
  );
  const openId = usePeek((s) => (s.frame === frameId ? s.id : null));

  const openRow = useCallback(
    (id: string) => {
      if (view.open === "page")
        void whenReal(id).then(
          (real) => real && useBolsterHqStore.getState().openFile(real),
        );
      else peekActions.open(frameId, id, view.open);
    },
    [view.open, frameId],
  );

  const addRow: ViewHere["addRow"] = ({
    group,
    before = null,
    title,
    values,
    template = view.template,
  } = {}) => {
    if (readOnly) return null;
    const fits = valuesForNew(view, props.columns, about, group);
    // At the end the server says where that is, because others add rows too.
    const spot = before && isByHand(view) ? placesBefore(all, before) : null;
    const { ids } = databaseActions.save(databaseId, {
      edits: spot?.moved,
      made: [
        {
          title: title ?? fits.title,
          values: { ...fits.values, ...values },
          position: spot?.places[0],
        },
      ],
      how: {
        template: database.templates.some((t) => t.id === template)
          ? template
          : null,
      },
    });
    const [id] = ids;
    if (!id) return null;
    setMade((m) => ({
      look,
      ids: [...(m.look === look ? m.ids : []), id],
    }));
    return id;
  };

  return {
    databaseId,
    database,
    world,
    about,
    view,
    readOnly,
    inPage,
    columns,
    ...shown,
    searching: search.trim() !== "",
    scroller,
    openId: openId && realId(openId),
    hold,
    openRow,
    addRow,
  };
}
