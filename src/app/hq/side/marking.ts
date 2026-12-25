import { create } from "zustand";
import { beginMarkUp, dropMarkUp } from "../markUp/markUps";
import type { TabKey } from "./tabs";

/** What was marked up: the tab the picture was taken of, and how the message names it. */
export interface Marking {
  tab: TabKey;
  of: string;
}

/** The marking up that is under way in each change, by its id. The picture and the marks are
    kept in `markUps.ts`. This says where they belong, so that they lie only over the tab they
    are about and are still there when the person comes back to it. */
const useMarkings = create<Record<string, Marking>>(() => ({}));

export const useMarking = (changeId: string): Marking | undefined =>
  useMarkings((s) => s[changeId]);

export const markingOf = (changeId: string): Marking | undefined =>
  useMarkings.getState()[changeId];

export function beginMarking(
  changeId: string,
  marking: Marking,
  picture: Blob,
) {
  beginMarkUp(changeId, picture);
  useMarkings.setState({ [changeId]: marking });
}

export function endMarking(changeId: string) {
  dropMarkUp(changeId);
  useMarkings.setState(({ [changeId]: _done, ...others }) => others, true);
}
