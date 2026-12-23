import { MENTION } from "../../../chat/mentionPattern";
import type { HqPerson } from "../../../types";
import type { FileSelection } from "../../screen/useOpenFile";
import type { FileComment } from "../../types";

/** A comment and the answers to it. */
export interface Thread {
  id: string;
  first: FileComment;
  replies: FileComment[];
  resolved: boolean;
  /** The text it is about, as it was then. Null for one about the whole file. */
  quote: string | null;
}

const UNSENT = "new-";
export const unsentId = () => `${UNSENT}${crypto.randomUUID()}`;
/** Whether the server has it, so that it can be answered and changed. */
export const isSent = ({ id }: Pick<FileComment, "id">) =>
  !id.startsWith(UNSENT);

export type ThreadFilter = "open" | "mine" | "resolved";

/** Oldest first, as they were written. */
export function threadsOf(comments: FileComment[]): Thread[] {
  const threads = new Map<string, Thread>();
  for (const c of comments)
    if (c.id === c.threadId)
      threads.set(c.id, {
        id: c.id,
        first: c,
        replies: [],
        resolved: Boolean(c.resolvedAt),
        quote: quoteOf(c.anchor),
      });
  for (const c of comments)
    if (c.id !== c.threadId) threads.get(c.threadId)?.replies.push(c);
  return [...threads.values()];
}

/**
 * "Mine" is what someone still has to look at: open, and they wrote in it or were
 * named in it.
 *
 * @param answering they began an answer. Someone else resolving the thread does not
 *   take it from under their hands, and sending the answer opens it again.
 */
export function showsIn(
  thread: Thread,
  filter: ThreadFilter,
  me: { id: string; handle: string },
  answering = false,
) {
  if (filter === "resolved") return thread.resolved;
  if (thread.resolved && !(answering && thread.first.resolvedBy !== me.id))
    return false;
  return (
    filter === "open" ||
    [thread.first, ...thread.replies].some(
      (c) => c.authorId === me.id || handlesIn(c.body).has(me.handle),
    )
  );
}

const handlesIn = (text: string) =>
  new Set([...text.matchAll(MENTION)].map((m) => m[2].toLowerCase()));

/** The people a text names, as ids. */
export function namedIn(text: string, people: HqPerson[]): string[] {
  const handles = handlesIn(text);
  return people
    .filter((p) => handles.has(p.handle.toLowerCase()))
    .map((p) => p.id);
}

/* The server takes 5,000 letters for a place and its text together. */
const MAX_QUOTE = 1_000;

/** Where a comment is and what it said there. `at` is the editor's own. */
interface Anchor {
  quote: string;
  at: unknown;
  /** The quote was added here. Pages keep one in the place itself. */
  added?: true;
}
const isAnchor = (value: unknown): value is Anchor =>
  typeof value === "object" &&
  value !== null &&
  typeof (value as Anchor).quote === "string" &&
  "at" in value;

const short = (quote: string) =>
  quote.length > MAX_QUOTE ? `${quote.slice(0, MAX_QUOTE - 1)}…` : quote;

/** What is kept with a comment on some text. The text is kept too, so that the
    comment still makes sense after it was deleted. */
export const anchorFor = ({ text, anchor }: FileSelection): Anchor =>
  isAnchor(anchor)
    ? { ...anchor, quote: short(anchor.quote) }
    : { quote: short(text), at: anchor, added: true };

/** The place as the editor gave it, which is what it can go to. */
export const placeIn = (anchor: unknown) =>
  isAnchor(anchor) && anchor.added ? anchor.at : anchor;

const quoteOf = (anchor: unknown) =>
  isAnchor(anchor) && anchor.quote.trim() ? anchor.quote : null;
