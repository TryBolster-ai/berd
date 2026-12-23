import crypto from "node:crypto";
import { FileError } from "../errors.mjs";
import { checkValues, MAX_AT_ONCE } from "./cells.mjs";
import { inChunks, rowOf } from "./load.mjs";
import { cleanTitle, fillIn } from "./shared/index.mjs";

const MAX_COPIES = 200;
const isToday = (text) => /^\d{4}-\d{2}-\d{2}$/.test(text ?? "");

/** The id of a row for the same request each time it is made, or none for a new one. */
const idFor = (key, i) =>
  key &&
  `file-${crypto.createHash("sha256").update(`${key}\n${i}`).digest("hex").slice(0, 36)}`;

/** Makes, copies and deletes rows. */
export function createRows({
  db,
  loader,
  store,
  cells,
  quiet,
  pages,
  content,
  announce,
}) {
  /** What a new row starts with. Nothing when the template is gone, or not for this
      person to see. */
  const readTemplate = async (userId, { file, parents }, id) => {
    const page =
      id &&
      (await db.queryOne(
        "SELECT * FROM hq_files WHERE id = ? AND parent_id = ? AND trashed_at IS NULL",
        [id, file.id],
      ));
    const [seen] = page
      ? await loader.allowed(userId, [page], parents, "viewer")
      : [];
    const row = seen && rowOf(seen);
    if (!row?.props?.template) return { icon: null, values: {}, doc: null };
    return {
      icon: row.icon,
      values: row.props.values ?? {},
      doc: await pages.json(row.id),
    };
  };

  /** Numbers nobody else gets, or null when no column shows them. */
  const reserve = (databaseId, count) =>
    db.transaction(async (tx) => {
      const file = await store.hold(tx, databaseId);
      const props = file.props_json && JSON.parse(file.props_json);
      if (!props?.columns?.some((c) => c.type === "counter")) return null;
      const first = props.next ?? 1;
      await tx.exec("UPDATE hq_files SET props_json = ? WHERE id = ?", [
        JSON.stringify({ ...props, next: first + count }),
        databaseId,
      ]);
      return first;
    });

  /** Which of some files are there, also in the trash. */
  const already = async (ids) => {
    const there = new Set();
    for (const some of inChunks(ids))
      for (const { id } of await db.queryAll(
        `SELECT id FROM hq_files WHERE id IN (${some.map(() => "?").join(",")})`,
        some,
      ))
        there.add(id);
    return there;
  };

  const lastPosition = async (databaseId) =>
    Number(
      (
        await db.queryOne(
          "SELECT MAX(position) AS top FROM hq_files WHERE parent_id = ?",
          [databaseId],
        )
      )?.top ?? 0,
    );

  return {
    /**
     * Makes rows, each a page of its own.
     *
     * @param list `{ title, icon, position, values }`. Without a position they go to
     *   the end
     * @param template the page they start from: its text, its icon and what it says in
     *   the columns, unless a row says otherwise itself
     * @param asTemplate to make templates instead of rows
     * @param today the day it is for the person, which the server cannot know
     * @param key the same when a browser asks again, because it got no answer. Rows that
     *   are there from the first time are not made twice, also when the server died in
     *   the middle of them. once.mjs forgets what it did by then
     */
    async add(
      userId,
      databaseId,
      { list, template, asTemplate = false, today, key },
    ) {
      if (!Array.isArray(list) || list.length > MAX_AT_ONCE)
        throw new FileError(`Add at most ${MAX_AT_ONCE} rows at once`);
      const opened = await loader.open(userId, databaseId, "editor");
      const { file, props } = opened;
      const from = await readTemplate(userId, opened, template);
      const who = {
        me: userId,
        today: isToday(today) ? today : new Date().toISOString().slice(0, 10),
      };
      const valuesOf = (row) => {
        const values = {
          ...from.values,
          ...checkValues(props.columns, row?.values),
        };
        // A template keeps "me" and "today" for whoever uses it.
        return asTemplate ? values : fillIn(props.columns, values, who);
      };
      // Checked before the first one is made.
      const ready = list.map((row) => ({ ...row, values: valuesOf(row) }));
      const mirrors = props.columns.filter((c) => c.mirrorOf).map((c) => c.id);
      const first = asTemplate ? null : await reserve(file.id, ready.length);
      const last = await lastPosition(file.id);
      const there = key
        ? await already(ready.map((_, i) => idFor(key, i)))
        : new Set();

      const made = [];
      const linked = [];
      for (const [i, row] of ready.entries()) {
        const entries = Object.entries(row.values).filter(
          ([, v]) => v !== null,
        );
        const isOther = ([id]) => mirrors.includes(id);
        const newId = idFor(key, i);
        const id = there.has(newId)
          ? newId
          : await quiet.pages.create(userId, {
              newId,
              title: cleanTitle(row.title),
              icon: row.icon ?? from.icon,
              parentId: file.id,
              position: Number.isFinite(row.position)
                ? row.position
                : last + i + 1,
              props: {
                ...(asTemplate && { template: true }),
                ...(first !== null && { number: first + i }),
                values: Object.fromEntries(entries.filter((e) => !isOther(e))),
              },
              ...(from.doc && { doc: from.doc }),
            });
        made.push(id);
        const others = Object.fromEntries(entries.filter(isOther));
        if (Object.keys(others).length > 0) linked.push({ id, values: others });
      }
      if (linked.length > 0) await cells.change(userId, file.id, linked);
      await cells.tell(file.id, new Set(made));
      return made;
    },

    /** Copies of rows with everything in their pages, each below the first. */
    async duplicate(userId, databaseId, ids) {
      const { file } = await loader.open(userId, databaseId, "editor");
      const all = (await loader.rows(file.id)).map(rowOf);
      const made = [];
      for (const id of ids.slice(0, MAX_COPIES)) {
        const at = all.findIndex((r) => r.id === id);
        if (at < 0) continue;
        const { title, position, props } = all[at];
        const next = all[at + 1]?.position ?? position + 1;
        const copy = await content.copy(userId, id, { title });
        const number = props?.template ? null : await reserve(file.id, 1);
        await db.transaction(async (tx) => {
          const row = await store.hold(tx, copy);
          await store.saveRow(tx, userId, row, {
            position: (position + next) / 2,
          });
          if (number !== null) await store.saveNumber(tx, row, number);
        });
        made.push(copy);
      }
      await announce(file.id, { tree: true });
      return made;
    },

    /** Into the trash, or back out of it. */
    async trash(userId, databaseId, ids, back = false) {
      const { file } = await loader.open(userId, databaseId, "editor");
      for (const id of ids.slice(0, MAX_AT_ONCE)) {
        const row = await db.queryOne(
          "SELECT id FROM hq_files WHERE id = ? AND parent_id = ?",
          [String(id), file.id],
        );
        if (row && back) await quiet.tree.restore(userId, row.id);
        else if (row) await quiet.tree.trash(userId, row.id);
      }
      await announce(file.id, { tree: true });
    },
  };
}
