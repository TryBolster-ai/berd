import type { Mark, Node } from "@tiptap/pm/model";

/* What someone proposes instead of changing it: words or whole blocks to add and to
   remove. Words have a mark. Everything else has the setting `suggestion`, because
   Yjs only keeps marks that are on text. See server/shared/page/inline.mjs. */

/** Whose idea it is. All pieces of one idea have the same id. */
export interface By {
  id: string;
  /** A person's id. With "agent:" before it, the agent they asked. */
  user: string;
}
export interface Piece extends By {
  kind: "insertion" | "deletion";
}

const isKind = (name: string): name is Piece["kind"] =>
  name === "insertion" || name === "deletion";

const read = (kind: string, { id, user }: Record<string, unknown>) =>
  isKind(kind)
    ? { kind, id: String(id ?? ""), user: String(user ?? "") }
    : null;

/** What is proposed for this node itself, not for what is in it. */
export function pieceOf(node: Node): Piece | null {
  if (!node.isText) {
    const { suggestion } = node.attrs;
    return suggestion ? read(suggestion.kind, suggestion) : null;
  }
  const mark = node.marks.find((m) => isKind(m.type.name));
  return mark ? read(mark.type.name, mark.attrs) : null;
}

export const canBeProposed = (node: Node) =>
  node.isText || node.attrs.suggestion !== undefined;

const plainMarks = (node: Node): readonly Mark[] =>
  node.marks.filter((m) => !isKind(m.type.name));

/** The same node with this proposed for it, or nothing any more. */
export function withPiece(node: Node, piece: Piece | null): Node {
  const marks = plainMarks(node);
  if (!node.isText) {
    const before = node.attrs.suggestion ?? null;
    if (before === piece && marks.length === node.marks.length) return node;
    return node.type.create(
      node.attrs.suggestion === undefined
        ? node.attrs
        : { ...node.attrs, suggestion: piece },
      node.content,
      marks,
    );
  }
  if (!piece)
    return marks.length === node.marks.length ? node : node.mark(marks);
  const { kind, ...by } = piece;
  return node.mark(node.type.schema.marks[kind].create(by).addToSet(marks));
}

/* The time is in the id, because a suggestion has nowhere else to keep it. */
export const newSuggestionId = () =>
  `${Date.now().toString(36)}-${crypto.randomUUID().slice(0, 8)}`;

export function suggestedAt(id: string): Date | null {
  const time = Number.parseInt(id.split("-")[0], 36);
  // Before HQ had suggestions, so not one of these ids.
  return time > 1.7e12 && time < 1e13 ? new Date(time) : null;
}

const AGENT = "agent:";
/** Who to show, for a suggestion a person made or asked an agent for. */
export const whoOf = (user: string) => ({
  personId: user.startsWith(AGENT) ? user.slice(AGENT.length) : user,
  isAgent: user.startsWith(AGENT),
});
