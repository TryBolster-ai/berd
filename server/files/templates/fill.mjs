import { dateText, fillIn, ME, TODAY } from "../database/shared/index.mjs";

/* What a template says of the day it is used and of whoever uses it. The words are the
   same in the text of a page as in the cells of a database: a mention of the day
   "today" and of the person "me". */

/** Who uses a template and when, for the text and the cells. */
export const userNow = async (db, userId, today) => ({
  me: userId,
  name: (await db.queryOne("SELECT name FROM users WHERE id = ?", [userId]))
    ?.name,
  today: /^\d{4}-\d{2}-\d{2}$/.test(today ?? "")
    ? today
    : new Date().toISOString().slice(0, 10),
});

/** A page with the real day and person in place of "today" and "me". */
export function fillPage(node, who) {
  const { kind, id } = node.type === "mention" ? node.attrs : {};
  if (kind === "date" && id === TODAY) {
    const label = dateText({ start: who.today });
    return { ...node, attrs: { ...node.attrs, id: who.today, label } };
  }
  if (kind === "person" && id === ME)
    return {
      ...node,
      attrs: { ...node.attrs, id: who.me, label: who.name ?? node.attrs.label },
    };
  return node.content
    ? { ...node, content: node.content.map((n) => fillPage(n, who)) }
    : node;
}

/**
 * The parts of a template (see copying.mjs) as they are for whoever uses it. What new
 * rows start from is left as it is, because it is filled in each time a row is made.
 */
export function fillParts(parts, who) {
  const byId = new Map(parts.map((p) => [p.id, p]));
  const startsRows = (part) =>
    Boolean(part?.parentId) &&
    (part.props?.template === true || startsRows(byId.get(part.parentId)));
  return parts.map((part) => {
    if (startsRows(part)) return part;
    const { values } = part.props ?? {};
    const columns = byId.get(part.parentId)?.props?.columns ?? [];
    return {
      ...part,
      props: values
        ? { ...part.props, values: fillIn(columns, values, who) }
        : part.props,
      read: async () => {
        const { doc, ...rest } = await part.read();
        return doc ? { doc: fillPage(doc, who) } : rest;
      },
    };
  });
}
