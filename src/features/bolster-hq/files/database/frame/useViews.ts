import { useEffect, useMemo } from "react";
import { followSpots } from "../../links";
import type { View } from "../model";
import { mineActions, useMine, viewKey, withDraft } from "../store/mine";
import type { Database } from "../store/snapshot";

/** The views of the database itself, or those of one block in a page. A block whose
    views are all gone shows those of the database. */
export function viewsAt(views: View[], place: string | null): View[] {
  const own = views.filter((v) => v.place === place);
  if (own.length) return own;
  const shared = views.filter((v) => v.place === null);
  return shared.length ? shared : views;
}

const LINKED = /^view:/;

/** Which view someone is in here, with what they try out in it. */
export function useViews(database: Database, place: string | null) {
  const { id } = database.file;
  const spot = place ?? id;
  const views = useMemo(
    () => viewsAt(database.props.views, place),
    [database.props.views, place],
  );
  const openId = useMine((s) => s.views[spot]);
  const saved =
    views.find((v) => v.id === openId) ??
    // Markdown written by an agent names a view of the database itself.
    views.find((v) => v.id === place) ??
    views[0];
  const draft = useMine((s) => s.drafts[viewKey(id, saved.id)]);
  const { view, differs } = useMemo(
    () => withDraft(saved, draft),
    [saved, draft],
  );

  // A link can lead to one view.
  useEffect(() => {
    if (place) return;
    return followSpots(id, (to) => {
      if (LINKED.test(to)) mineActions.open(id, to.replace(LINKED, ""));
    });
  }, [id, place]);

  return {
    views,
    view,
    differs,
    /** The block these views belong to. Null when it has none of its own. */
    place: saved.place,
    open: (viewId: string) => mineActions.open(spot, viewId),
  };
}
