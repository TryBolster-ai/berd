import { useBolsterHqStore } from "../../../store/useBolsterHqStore";
import type { HqFile } from "../../types";
import { useFiles } from "../../useFiles";
import {
  createWorld,
  type DatabaseProps,
  readProps,
  type World,
} from "../model";
import { locale, today } from "./clock";
import { realId } from "./ids";
import { type Pending, propsWith, rowsWith, usePending } from "./pending";

/* A database as it is now, put together from the list of files. Worked out once for
   everything on screen that shows it. */

export interface Database {
  file: HqFile;
  props: DatabaseProps;
  /** In the order people put them. */
  rows: HqFile[];
  /** Pages that new rows are made from. */
  templates: HqFile[];
  /** Some of it is not saved yet. */
  pending: boolean;
}

const isTemplate = (row: HqFile) => Boolean(row.props?.template);
const byPosition = (a: HqFile, b: HqFile) =>
  a.position - b.position || a.createdAt.localeCompare(b.createdAt);
const isSame = <T>(a: T[], b: T[]) =>
  a.length === b.length && a.every((x, i) => x === b[i]);

interface Known {
  files: Record<string, HqFile>;
  steps: Pending[];
  is: Database | null;
}
const known = new Map<string, Known>();

/** Null when it is gone, or not theirs to see. */
export function databaseNow(id: string): Database | null {
  const { files, inPage } = useFiles.getState();
  const { steps } = usePending.getState();
  const had = known.get(id);
  if (had && had.files === files && had.steps === steps) return had.is;
  const is = read(id, files[id] ?? inPage[id], files, steps, had?.is ?? null);
  known.set(id, { files, steps, is });
  return is;
}

/** One of its rows or templates as it is now. */
export function rowNow(databaseId: string, id: string): HqFile | undefined {
  const now = databaseNow(databaseId);
  const isIt = (r: HqFile) => r.id === realId(id);
  return now?.rows.find(isIt) ?? now?.templates.find(isIt);
}

function read(
  id: string,
  file: HqFile | undefined,
  files: Record<string, HqFile>,
  all: Pending[],
  before: Database | null,
): Database | null {
  if (file?.kind !== "database") return null;
  const steps = all.filter((s) => s.databaseId === id);
  const pages = rowsWith(
    Object.values(files).filter(
      (f) => f.parentId === id && f.kind === "page" && !f.trashedAt,
    ),
    steps,
  ).sort(byPosition);
  // The same lists as long as nothing in them changed, because sorting and filtering
  // thousands of rows again for someone's new file elsewhere would be felt.
  const keep = (now: HqFile[], then: HqFile[] | undefined) =>
    then && isSame(now, then) ? then : now;
  const rows = keep(
    pages.filter((p) => !isTemplate(p)),
    before?.rows,
  );
  const templates = keep(pages.filter(isTemplate), before?.templates);
  const pending = steps.length > 0;
  const isSettled = !pending && before?.file === file && !before.pending;
  if (isSettled && before.rows === rows && before.templates === templates)
    return before;
  const props = isSettled
    ? before.props
    : propsWith(
        readProps(file.props),
        steps.flatMap((s) => s.changes ?? []),
      );
  return { file, props, rows, templates, pending };
}

/** Everything the cells of a database depend on, see world.mjs. */
export function worldNow(id: string): World<HqFile> | null {
  const found = databaseNow(id);
  if (!found) return null;
  const databases = new Map<string, Database>();
  const visit = (at: string, hops: number) => {
    if (databases.has(at) || hops > MAX_HOPS) return;
    const database = databaseNow(at);
    if (!database) return;
    databases.set(at, database);
    for (const c of database.props.columns)
      if (c.type === "relation" && c.databaseId) visit(c.databaseId, hops + 1);
  };
  visit(id, 0);
  const { people } = useBolsterHqStore.getState();
  const parts = [...databases.values()].flatMap((d) => [
    d.props.columns,
    d.rows,
  ]);
  const had = worlds.get(id);
  if (had && isSame<unknown>(had.parts, [people, today(), ...parts]))
    return had.world;
  const nameOf = new Map(people.map((p) => [p.id, p.name]));
  // With the names that are not saved yet.
  const titleOfRow = new Map(
    [...databases.values()].flatMap((d) =>
      d.rows.map((r) => [r.id, r.title || "Untitled"] as const),
    ),
  );
  const world = createWorld<HqFile>({
    databases: new Map(
      [...databases].map(([k, d]) => [
        k,
        { columns: d.props.columns, rows: d.rows },
      ]),
    ),
    people: (person) => nameOf.get(person) ?? "Someone who left",
    files: (file) => titleOfRow.get(file) ?? fileName(file),
    locale: locale(),
  });
  worlds.set(id, { parts: [people, today(), ...parts], world });
  return world;
}

/** The same limit as on the server, see load.mjs. */
const MAX_HOPS = 3;
const worlds = new Map<string, { parts: unknown[]; world: World<HqFile> }>();

const fileName = (id: string) => {
  const { files, inPage } = useFiles.getState();
  const file = files[id] ?? inPage[id];
  if (!file) return "";
  const title = file.title || "Untitled";
  return file.ext ? `${title}.${file.ext}` : title;
};
