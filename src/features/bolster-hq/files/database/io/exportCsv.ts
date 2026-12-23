import { saveBlob } from "../../download";
import { writeCsv } from "../model";
import type { ViewHere } from "../ViewContext";

/** Excel only knows that a file is not in an old alphabet when this comes first. */
const MARK = "\uFEFF";

/** Saves what a view shows: its rows, its columns and their order. */
export function saveCsv({ rows, columns, world, database }: ViewHere) {
  const cells = [
    columns.map((c) => c.name),
    ...[...new Set(rows)].map((r) => columns.map((c) => world.text(r, c))),
  ];
  const text = MARK + writeCsv(cells, { safe: true });
  saveBlob(
    new Blob([text], { type: "text/csv" }),
    `${database.file.title || "Untitled"}.csv`,
  );
}
