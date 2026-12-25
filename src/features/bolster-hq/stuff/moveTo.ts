import { moveFiles } from "../files/drive/moves";
import { shownIn } from "../files/drive/tree";
import type { HqFile } from "../files/types";
import {
  comesBack,
  fileOf,
  filesFolder,
  fileThingId,
  movesTo,
  type StuffTree,
} from "./tree";
import { setOpen, stuffActions } from "./useStuff";

/**
 * Puts things in a folder or at the top, however someone asked for that.
 *
 * To them it is one tree, so what has to happen is decided here: into a folder of Files,
 * and out of one to the top, a file really moves. Files then asks about who can open it.
 * Anything else only gets a place, which opens nothing for anyone.
 *
 * @param before see `movesTo`
 * @param ready waits for it before telling the server
 */
export function moveTo(
  tree: StuffTree,
  ids: string[],
  into: string | null,
  { before, ready }: { before?: string | null; ready?: Promise<unknown> } = {},
) {
  if (into) setOpen(into, true);
  const files = ids.flatMap((id) => fileOf(tree.files, id) ?? []);
  const folder = filesFolder(tree.files, into);
  if (folder && files.length) {
    const placed = files.map(fileThingId).filter((id) => tree.places.has(id));
    const leave = () => {
      const back = placed.map((id) => stuffActions.takeOut(id));
      return () => {
        for (const again of back) again();
      };
    };
    void moveFiles(
      files,
      folder.id,
      undefined,
      placed.length ? leave : undefined,
    );
    return;
  }
  const place = () => {
    if (into !== null || before !== undefined)
      return void stuffActions.put(movesTo(tree, ids, into, before), ready);
    // Loose it needs no place.
    for (const id of ids)
      if (!comesBack(tree, id))
        void stuffActions.put(movesTo(tree, [id], null), ready);
      else if (tree.places.has(id)) void stuffActions.remove(id);
  };
  const nested = into === null ? files.filter((f) => isNested(tree, f)) : [];
  if (!nested.length) return place();
  const were = nested.flatMap((f) => tree.places.get(fileThingId(f)) ?? []);
  void moveFiles(nested, null, undefined, () => {
    place();
    return () =>
      void stuffActions.put(were.map((p) => ({ ...p, makesRoom: false })));
  });
}

/** Whether Files has it in a folder that this person sees. */
export const isNested = (tree: StuffTree, file: HqFile) =>
  shownIn(tree.files, file.id) !== null;
