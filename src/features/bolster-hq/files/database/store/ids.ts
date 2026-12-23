import type { Values } from "../model";

/* A new row is there before the server has given it an id, so that someone can type in
   it at once. Until then it has one made here. */

const real = new Map<string, string>();
const first = new Map<string, string>();
/** Rows the server did not take. */
const refused = new Set<string>();

export const makeId = () => `new-${crypto.randomUUID()}`;
export const isNew = (id: string) =>
  id.startsWith("new-") && !real.has(id) && !refused.has(id);

const waiting = new Map<string, ((id: string | null) => void)[]>();

/** Called when the server made the row, or with null when it did not take it. */
export function gotId(madeHere: string, id: string | null) {
  if (id === null) refused.add(madeHere);
  else {
    real.set(madeHere, id);
    first.set(id, madeHere);
  }
  for (const tell of waiting.get(madeHere) ?? []) tell(id);
  waiting.delete(madeHere);
}

/** The id the server knows, as far as there is one. */
export const realId = (id: string) => real.get(id) ?? id;

/** Its real id, as soon as it has one. Null when the server refused the row. */
export const whenReal = (id: string): Promise<string | null> =>
  isNew(id)
    ? new Promise((resolve) => {
        waiting.set(id, [...(waiting.get(id) ?? []), resolve]);
      })
    : Promise.resolve(refused.has(id) ? null : realId(id));

/** Stays the same when a row gets its real id, so that React keeps what is on screen
    and nobody loses the letters they are typing. */
export const lastingId = (id: string) => first.get(id) ?? id;

/** The same for rows that a cell links to. */
export const realValues = (values: Values): Values =>
  Object.fromEntries(
    Object.entries(values).map(([column, value]) => [
      column,
      Array.isArray(value) ? value.map(realId) : value,
    ]),
  );

/** Those values once every row they link to exists, which may be in another database
    and still on its way. */
export async function whenRealValues(values: Values): Promise<Values> {
  const out: Values = {};
  for (const [column, value] of Object.entries(values))
    out[column] = Array.isArray(value)
      ? (await Promise.all(value.map(whenReal))).filter((id) => id !== null)
      : value;
  return out;
}
