import { useSyncExternalStore } from "react";

/* Dates and times in the panels beside a file. Always in the reader's own time zone
   and way of writing. */

const day = (at: Date) =>
  new Date(at.getFullYear(), at.getMonth(), at.getDate()).getTime();
const DAY_MS = 86_400_000;

/** How many midnights ago. Not a number of hours, so last night is yesterday. */
const daysAgo = (at: Date, now: Date) =>
  Math.round((day(now) - day(at)) / DAY_MS);

export const timeOf = (iso: string) =>
  new Date(iso).toLocaleTimeString(undefined, {
    hour: "numeric",
    minute: "2-digit",
  });

/** The heading above everything of one day. */
export function dayOf(iso: string, now = new Date()) {
  const at = new Date(iso);
  const ago = daysAgo(at, now);
  if (ago === 0) return "Today";
  if (ago === 1) return "Yesterday";
  return at.toLocaleDateString(undefined, {
    weekday: "long",
    day: "numeric",
    month: "long",
    year: at.getFullYear() === now.getFullYear() ? undefined : "numeric",
  });
}

const shortDate = (at: Date, now: Date) =>
  at.toLocaleDateString(undefined, {
    day: "numeric",
    month: "short",
    year: at.getFullYear() === now.getFullYear() ? undefined : "numeric",
  });

/** A moment inside a sentence, such as "3 Dec, 10:14". */
export function momentOf(iso: string, now = new Date()) {
  const at = new Date(iso);
  const ago = daysAgo(at, now);
  const date =
    ago === 0 ? "today" : ago === 1 ? "yesterday" : shortDate(at, now);
  return `${date}, ${timeOf(iso)}`;
}

/** The same with its date, for a name that is still read next week. */
export const stampOf = (iso: string, now = new Date()) =>
  `${shortDate(new Date(iso), now)}, ${timeOf(iso)}`;

/** How long ago, as short as it can be. */
export function agoOf(iso: string, now = new Date()) {
  const at = new Date(iso);
  const minutes = Math.floor((now.getTime() - at.getTime()) / 60_000);
  if (minutes < 1) return "Just now";
  if (minutes < 60) return `${minutes} min ago`;
  const ago = daysAgo(at, now);
  if (ago === 0) return timeOf(iso);
  if (ago === 1) return `Yesterday, ${timeOf(iso)}`;
  return shortDate(at, now);
}

/** For a tooltip on a short one. */
export const exactly = (iso: string) => new Date(iso).toLocaleString();

/* One clock for everything on screen, as a file can have hundreds of comments. */
let now = new Date();
const watching = new Set<() => void>();
let timer: ReturnType<typeof setInterval> | undefined;
const tick = () => {
  now = new Date();
  for (const tell of watching) tell();
};
function watch(tell: () => void) {
  watching.add(tell);
  if (!timer) {
    // It stood still while nobody watched.
    now = new Date();
    timer = setInterval(tick, 30_000);
  }
  return () => {
    watching.delete(tell);
    if (watching.size > 0) return;
    clearInterval(timer);
    timer = undefined;
  };
}

/** The current time, twice a minute, so that "5 min ago" does not stay that. */
export const useNow = () => useSyncExternalStore(watch, () => now);
