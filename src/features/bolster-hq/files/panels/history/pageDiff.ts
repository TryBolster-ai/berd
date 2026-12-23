import { pairBlocks } from "./blockPairs";
import { showMoved } from "./movedBlocks";
import {
  type Blame,
  type Block,
  type PageNode,
  readTree,
  type Token,
} from "./pageTree";
import { diffWords, mostOf, onlyOne, type Piece, wholeText } from "./wordDiff";

/** A block of the page and what happened to it. */
export interface ChangedBlock {
  /** "changed" means something in it did. */
  change: "same" | "changed" | "added" | "removed" | "moved";
  type: string;
  attrs: Record<string, unknown>;
  /** What it was, when it became another kind of block or looks different. */
  was: { type: string; attrs: Record<string, unknown> } | null;
  /** The text of a block that holds text. Null for one that holds blocks. */
  pieces: Piece[] | null;
  blocks: ChangedBlock[];
  /** Whose change it is, or null when several people could have made it. */
  author: string | null;
  /** The first block of one change, for going from one change to the next. */
  starts: boolean;
}

export interface PageDiff {
  blocks: ChangedBlock[];
  /** How many places changed. Blocks added one after another are one. */
  changes: number;
  /** Everyone a change is known to be from. */
  authors: string[];
}

/** A page as `fileApi.page` gives it. */
export interface PageContent {
  doc: unknown;
  blame: Blame | null;
}

/**
 * What changed between two versions of a page, and who changed it.
 *
 * What was added is known letter by letter. Yjs does not keep who deleted
 * something or made it bold, so that has an author only when one person worked on
 * the version.
 *
 * @param before null for the first version, in which nothing is a change
 * @param authors everyone who worked on `after`
 */
export function diffPages(
  before: PageContent | null,
  after: PageContent,
  authors: string[],
): PageDiff {
  const read = ({ doc, blame }: PageContent) =>
    readTree(doc as PageNode, blame);
  const now = read(after);
  const blocks = before
    ? diffBlocks(read(before), now, authors)
    : now.map((b) => whole(b, "same", authors));
  const changes = markStarts(blocks);
  return { blocks, changes, authors: [...authorsIn(blocks)] };
}

function diffBlocks(before: Block[], after: Block[], authors: string[]) {
  const sources: Sources = new Map();
  const blocks = compare(before, after, authors, sources);
  return showMoved(blocks, sources, (b, a) => ({
    ...pair(b, a, authors, new Map()),
    author: mostOf(writersOf(a), authors),
  }));
}

/** Which block of a page each result came from, to find what moved. */
export type Sources = Map<ChangedBlock, Block>;

function compare(
  before: Block[],
  after: Block[],
  authors: string[],
  sources: Sources,
): ChangedBlock[] {
  return pairBlocks(before, after).flatMap(([b, a]) => {
    if (b && a) return pair(b, a, authors, sources);
    // An empty line more or less is nothing to show.
    if (b) return isEmpty(b) ? [] : whole(b, "removed", authors, sources);
    if (!a) return [];
    return whole(a, isEmpty(a) ? "same" : "added", authors, sources);
  });
}

const isEmpty = (block: Block) => block.tokens?.length === 0;

/** A block that is all new, all gone or all the same. */
function whole(
  block: Block,
  change: "same" | "added" | "removed",
  authors: string[],
  sources?: Sources,
): ChangedBlock {
  const out: ChangedBlock = {
    change,
    type: block.type,
    attrs: block.attrs,
    was: null,
    pieces: block.tokens && wholeText(block.tokens, change, authors),
    blocks: block.children.map((c) => whole(c, change, authors, sources)),
    author:
      change === "same"
        ? null
        : change === "added"
          ? mostOf(writersOf(block), authors)
          : onlyOne(authors),
    starts: false,
  };
  sources?.set(out, block);
  return out;
}

const writersOf = (block: Block): Token["writers"] => [
  ...(block.tokens ?? []).flatMap((t) => t.writers),
  ...block.children.flatMap(writersOf),
];

/** The same block before and after. */
function pair(
  before: Block,
  after: Block,
  authors: string[],
  sources: Sources,
): ChangedBlock {
  if (before.print === after.print) return whole(after, "same", authors);
  const pieces =
    after.tokens && diffWords(before.tokens ?? [], after.tokens, authors);
  const blocks = compare(before.children, after.children, authors, sources);
  const restyled = before.look !== after.look;
  return {
    change:
      restyled ||
      pieces?.some((p) => p.change !== "same") ||
      blocks.some((b) => b.change !== "same")
        ? "changed"
        : "same",
    type: after.type,
    attrs: after.attrs,
    was: restyled ? { type: before.type, attrs: before.attrs } : null,
    pieces,
    blocks,
    author: restyled ? onlyOne(authors) : null,
    starts: false,
  };
}

/** Marks where each change begins and counts them. */
function markStarts(blocks: ChangedBlock[]): number {
  let count = 0;
  let last: ChangedBlock | null = null;
  for (const block of blocks) {
    if (block.change === "changed" && !block.was)
      count += markPieces(block.pieces ?? []) + markStarts(block.blocks);
    else if (block.change !== "same" && !(last && goesOn(last, block))) {
      block.starts = true;
      count++;
    }
    last = block;
  }
  return count;
}

/** Whether a block is part of the same change as the one above it. */
const goesOn = (above: ChangedBlock, block: ChangedBlock) =>
  !block.was &&
  // What took the place of something is one change with it.
  ((above.change === "removed" && block.change === "added") ||
    (above.change === block.change && above.author === block.author));

function markPieces(pieces: Piece[]) {
  let count = 0;
  let changing = false;
  for (const piece of pieces) {
    const change = piece.change !== "same";
    if (change && !changing) {
      piece.starts = true;
      count++;
    }
    changing = change;
  }
  return count;
}

function authorsIn(blocks: ChangedBlock[], found = new Set<string>()) {
  for (const { author, pieces, blocks: inside } of blocks) {
    if (author) found.add(author);
    for (const p of pieces ?? []) if (p.author) found.add(p.author);
    authorsIn(inside, found);
  }
  return found;
}
