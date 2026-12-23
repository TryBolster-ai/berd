/** Threads that begin on the same line, or so close that their faces would touch. */
export interface Row {
  top: number;
  ids: string[];
}
const APART = 24;

export function inRows(spots: { id: string; top: number }[]): Row[] {
  const rows: Row[] = [];
  for (const { id, top } of [...spots].sort((a, b) => a.top - b.top)) {
    const last = rows.at(-1);
    if (last && top - last.top < APART) last.ids.push(id);
    else rows.push({ top, ids: [id] });
  }
  return rows;
}
