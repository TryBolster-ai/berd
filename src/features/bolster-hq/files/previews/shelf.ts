import type { Preview } from "./types";

interface Kept {
  /** Undefined while it is on its way. */
  is?: Preview | null;
  ready: Promise<Preview | null>;
  users: number;
  stop: () => void;
}

/**
 * The previews this tab has, so that scrolling back shows them at once.
 *
 * One that nobody looks at any more is not waited for, and the oldest are let go: a
 * folder with thousands of photos would otherwise fill the memory of a phone.
 */
export function createShelf(most: number) {
  const kept = new Map<string, Kept>();

  const tidy = () => {
    for (const [name, item] of kept) {
      if (kept.size <= most) return;
      if (item.users === 0) kept.delete(name);
    }
  };

  const start = (
    name: string,
    load: (signal: AbortSignal) => Promise<Preview | null>,
  ) => {
    const stop = new AbortController();
    const item: Kept = {
      users: 0,
      stop: () => stop.abort(),
      ready: load(stop.signal).then(
        (preview) => {
          item.is = preview;
          return preview;
        },
        () => {
          // Asked for again the next time it is on the screen.
          if (kept.get(name) === item) kept.delete(name);
          return null;
        },
      ),
    };
    kept.set(name, item);
    return item;
  };

  return {
    /** What is there already, or undefined. */
    peek: (name: string) => kept.get(name)?.is,

    /** For as long as something shows it, until `leave`. */
    take(name: string, load: (signal: AbortSignal) => Promise<Preview | null>) {
      const item = kept.get(name) ?? start(name, load);
      item.users += 1;
      // At the end, so that the ones not seen for longest go first.
      kept.delete(name);
      kept.set(name, item);
      tidy();
      let left = false;
      return {
        ready: item.ready,
        leave() {
          if (left) return;
          left = true;
          item.users -= 1;
          if (item.users > 0 || item.is !== undefined) return;
          kept.delete(name);
          item.stop();
        },
      };
    },
  };
}
