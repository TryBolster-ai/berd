import { create } from "zustand";
import type { Mark } from "@/features/bolster-hq/markup/marks";

/* The picture a person is marking up and what they drew on it, one for each change. Kept
   outside the panel, so that looking at another tab or another change loses none of it.
   Only in memory: a picture can show private data, and nothing of it is written to disk. */

export interface OpenMarkUp {
  picture: Blob;
  marks: Mark[];
}

const useMarkUps = create<Record<string, OpenMarkUp>>(() => ({}));

/** Starts with a fresh picture. One that was there is gone, with its marks. */
export const beginMarkUp = (changeId: string, picture: Blob) =>
  useMarkUps.setState({ [changeId]: { picture, marks: [] } });

export const useMarkUp = (changeId: string): OpenMarkUp | undefined =>
  useMarkUps((s) => s[changeId]);

/** Nothing happens to one that is gone, so a late answer cannot bring it back. */
export const editMarks = (changeId: string, next: (marks: Mark[]) => Mark[]) =>
  useMarkUps.setState((s) => {
    const now = s[changeId];
    return now ? { [changeId]: { ...now, marks: next(now.marks) } } : s;
  });

export const dropMarkUp = (changeId: string) =>
  useMarkUps.setState(({ [changeId]: _, ...others }) => others, true);
