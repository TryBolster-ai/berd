import { FileError } from "../errors.mjs";
import { onceId } from "../onceId.mjs";
import { fillPage, userNow } from "../templates/fill.mjs";
import { checkValues, MAX_AT_ONCE } from "./cells.mjs";
import { inChunks, rowOf } from "./load.mjs";
import { reserveNumbers } from "./numbers.mjs";
import { cleanTitle, fillIn } from "./shared/index.mjs";
import { store } from "./store.mjs";

const MAX_COPIES = 200;

/** Makes, copies and deletes rows. */
export function createRows({
  db,
  loader,
  lookup,
  steps,
  cells,
  quietPages,
  pages,
  copying,
  brain,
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

  /**
   * Gets ready to make rows, each of which takes a transaction of its own.
   *
   * @param numbered how many of them get a number
   * @returns the number of the `step` all of them are in, and the `first` one for the
   *   rows, or null when no column shows them
   */
  const begin = (userId, databaseId, numbered) =>
    db.transaction(async (tx) => {
      const held = await (await steps.begin(tx, userId)).hold(databaseId);
      return {
        step: await steps.open(tx, databaseId),
        first: numbered ? await reserveNumbers(tx, held, numbered) : null,
      };
    });

  /** Which of some files are there, also in the trash. */
  const already = async (ids) => {
    const there = new Set();
    for (const some of inChunks(ids.filter(Boolean)))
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
     * @param key see onceId.mjs. Rows that are there from the first time are not made
     *   twice. once.mjs forgets what it did when the server stops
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
      const who = await userNow(db, userId, today);
      // A template keeps "me" and "today" for whoever uses it.
      const doc = from.doc && (asTemplate ? from.doc : fillPage(from.doc, who));
      const valuesOf = (row) => {
        const values = {
          ...from.values,
          ...checkValues(props.columns, row?.values),
        };
        return asTemplate ? values : fillIn(props.columns, values, who);
      };
      // Checked before the first one is made.
      const ready = list.map((row, i) => ({
        ...row,
        id: onceId("file", key, i),
        values: valuesOf(row),
      }));
      const mirrors = props.columns.filter((c) => c.mirrorOf).map((c) => c.id);
      const there = await already(ready.map((row) => row.id));
      const { step, first } =
        ready.length > there.size
          ? await begin(userId, file.id, asTemplate ? 0 : ready.length)
          : {};
      const last = await lastPosition(file.id);

      const made = [];
      const linked = [];
      for (const [i, row] of ready.entries()) {
        const entries = Object.entries(row.values).filter(
          ([, v]) => v !== null,
        );
        const isOther = ([id]) => mirrors.includes(id);
        const id = there.has(row.id)
          ? row.id
          : await quietPages.create(userId, {
              newId: row.id,
              step,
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
              ...(doc && { doc }),
            });
        made.push(id);
        const others = Object.fromEntries(entries.filter(isOther));
        if (Object.keys(others).length > 0) linked.push({ id, values: others });
      }
      if (linked.length > 0) await cells.change(userId, file.id, linked);
      await cells.tell(file.id, new Set(made));
      return made;
    },

    /**
     * Copies of rows with everything in their pages, each below the first.
     *
     * @param key see onceId.mjs. A copy that the server died in the middle of is
     *   finished. It used to be made a second time
     */
    async duplicate(userId, databaseId, ids, key) {
      const { file } = await loader.open(userId, databaseId, "editor");
      const all = (await loader.rows(file.id)).map(rowOf);
      const ready = ids.slice(0, MAX_COPIES).flatMap((id) => {
        const at = all.findIndex((r) => r.id === id);
        if (at < 0) return [];
        const { title, position, props } = all[at];
        const next = all[at + 1]?.position ?? position + 1;
        return [{ id, title, props, position: (position + next) / 2 }];
      });
      const keyOf = (i) => key && `${key}\n${i}`;
      const there = await already(
        ready.map((_, i) => onceId("file", keyOf(i))),
      );
      const { step, first } =
        ready.length > there.size
          ? await begin(userId, file.id, ready.length)
          : {};
      const made = [];
      for (const [i, row] of ready.entries())
        made.push(
          await copying.copy(
            userId,
            row.id,
            {
              parentId: file.id,
              title: row.title,
              position: row.position,
              props: {
                ...row.props,
                ...(first !== null &&
                  !row.props?.template && { number: first + i }),
              },
            },
            { key: keyOf(i), step },
          ),
        );
      await announce(file.id, { tree: true });
      return made;
    },

    /** Into the trash, or back out of it. All of them or none. */
    async trash(userId, databaseId, ids, back = false) {
      const { file, parents } = await loader.open(userId, databaseId, "editor");
      const wanted = ids.slice(0, MAX_AT_ONCE).map(String);
      const found = await db.transaction(async (tx) => {
        const step = await steps.begin(tx, userId, [file.id]);
        const rows = (await loader.byIds(wanted, tx)).filter(
          (f) => f.parent_id === file.id,
        );
        const may = await loader.allowed(userId, rows, parents, "editor", tx);
        const seen = await loader.allowed(userId, rows, parents, "viewer", tx);
        if (seen.length > may.length)
          throw new FileError(
            "You can look at this file but not change it",
            403,
          );
        for (const row of may) await store.trash(step, row, !back);
        await step.end();
        return may;
      });
      await announce(file.id, { tree: true });
      // Pages of the company brain can be in them, which agents stop finding.
      const contents = [];
      for (const { id } of found)
        contents.push(...(await lookup.withContents(id)));
      await brain.settle(contents);
    },
  };
}
