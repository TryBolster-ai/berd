import type { Mappable } from "@tiptap/pm/transform";

interface Stretch {
  from: number;
  size: number;
  to: number;
}

/**
 * Remembers where each part of the page someone wanted ended up in the page that
 * proposes it, so that their cursor goes there too.
 */
export class Track {
  private stretches: Stretch[] = [];

  /** `size` positions from `from` on are at `to`. */
  add(from: number, size: number, to: number) {
    this.stretches.push({ from, size, to });
  }

  /** Tries something, and forgets what it remembered when it came to nothing. */
  try<T>(work: () => T | null): T | null {
    const before = this.stretches.length;
    const out = work();
    if (out === null) this.stretches = this.stretches.slice(0, before);
    return out;
  }

  /**
   * @param side which one to take where two parts meet, with something struck out
   *   between them
   */
  mapping(side: -1 | 1): Mappable {
    const map = (pos: number) => {
      let best: { away: number; at: number } | null = null;
      for (const { from, size, to } of this.stretches) {
        const inside = Math.max(from, Math.min(pos, from + size));
        const away = Math.abs(pos - inside);
        if (!best || away < best.away || (away === best.away && side === 1))
          best = { away, at: to + inside - from };
      }
      return best?.at ?? 0;
    };
    return {
      map,
      mapResult: (pos) => ({
        pos: map(pos),
        deleted: false,
        deletedBefore: false,
        deletedAfter: false,
        deletedAcross: false,
      }),
    };
  }
}
