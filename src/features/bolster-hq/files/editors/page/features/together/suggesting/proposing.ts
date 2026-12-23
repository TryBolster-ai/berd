import type { ChangedRange } from "@tiptap/core";
import type { Node } from "@tiptap/pm/model";
import { settledCopy } from "./copies";
import {
  type By,
  canBeProposed,
  type Piece,
  pieceOf,
  withPiece,
} from "./piece";
import type { Track } from "./track";
import { withdrawn } from "./withdrawn";

/** What everyone who works on one proposal needs to know. */
export interface Proposing {
  by: By;
  /** An editor who deletes what someone else proposed to add rejects it. Someone who
      may only comment leaves it alone. */
  mayReject: boolean;
  ranges: ChangedRange[];
  track: Track;
}

/** Goes on with a suggestion of the same person right beside it. */
export const beside = (
  { by }: Proposing,
  near: (Node | null | undefined)[],
): By => {
  for (const node of near) {
    const piece = node && pieceOf(node);
    if (piece?.user === by.user) return { id: piece.id, user: by.user };
  }
  return by;
};

/**
 * What is left of something the person deleted: nothing when they proposed it
 * themselves, or it struck out. `undefined` when it cannot be struck out by itself,
 * such as the title of a toggle.
 *
 * @param own it is in a block this person proposed, where everything is theirs
 */
export function strike(
  node: Node,
  by: By,
  { mayReject }: Proposing,
  own: boolean,
): Node | null | undefined {
  const piece = pieceOf(node);
  if (own) return null;
  if (piece?.kind === "deletion") return node;
  if (piece) return piece.user === by.user || mayReject ? null : node;
  return canBeProposed(node)
    ? // What they were adding in it goes at once.
      withPiece(withdrawn(node, by.user), { kind: "deletion", ...by })
    : undefined;
}

/** Something new, proposed. `undefined` when it cannot be proposed by itself.
    @param own it is part of a block that is proposed already */
export function propose(node: Node, by: By, own: boolean): Node | undefined {
  const clean = settledCopy(node);
  if (own) return clean;
  return canBeProposed(node)
    ? withPiece(clean, { kind: "insertion", ...by })
    : undefined;
}

export const isOwn = (piece: Piece | null, { by }: Proposing) =>
  piece?.kind === "insertion" && piece.user === by.user;

/** Whether two blocks are the same but for what is in them. Splitting a block copies
    its id, so that says nothing. */
export function looksSame(a: Node, b: Node) {
  if (a.type !== b.type) return false;
  return Object.keys(a.attrs).every(
    (key) =>
      key === "blockId" ||
      a.attrs[key] === b.attrs[key] ||
      JSON.stringify(a.attrs[key]) === JSON.stringify(b.attrs[key]),
  );
}
