import assert from "node:assert/strict";
import { after, before, beforeEach, test } from "node:test";
import { propsOf } from "../files/database/load.mjs";
import { clearFiles, startServer } from "./helpers.mjs";

/* Two people do whatever comes to mind to a database, and now and then one of them puts
   all of it back. Then it has to be what it was at that moment, whatever that was. */

/** Each is another run. A run that fails says which one it was. */
const SEEDS = [1, 2, 3, 4, 5, 6, 7, 8];
const DEEDS = 90;

let hq;
before(async () => {
  hq = await startServer();
});
after(() => hq.close());
beforeEach(() => clearFiles(hq.db));

/** The same numbers for the same seed. */
const dice = (seed) => {
  let at = seed * 7919;
  const next = () => {
    at = (at + 0x6d2b79f5) | 0;
    let t = Math.imul(at ^ (at >>> 15), 1 | at);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  const upTo = (n) => Math.floor(next() * n);
  return {
    upTo,
    one: (list) => list[upTo(list.length)],
    maybe: (p) => next() < p,
  };
};

const asked = async (method, path, as, body) => {
  const res = await hq.call(method, `/files${path}`, { as, body });
  assert.equal(res.status, 200, `${method} ${path}: ${JSON.stringify(res)}`);
  return res.body;
};
const byId = (id) =>
  hq.db.queryOne("SELECT * FROM hq_files WHERE id = ?", [id]);
const readProps = async (id) => propsOf(await byId(id));

/**
 * All that people can see and set in a database, from what is stored: a mistake in how
 * it is read would otherwise be in both pictures. Numbers of rows are left out, which are
 * never given twice, and so is what is kept of columns that are deleted.
 */
const picture = async (id) => {
  const { columns, views } = await readProps(id);
  const rows = await hq.db.queryAll(
    "SELECT * FROM hq_files WHERE parent_id = ? AND kind = 'page' AND trashed_at IS NULL ORDER BY id",
    [id],
  );
  return {
    columns,
    views,
    rows: rows.map(({ id: rowId, title, icon, position, props_json }) => {
      const { values = {}, template = false } = JSON.parse(props_json ?? "{}");
      const shown = columns
        .filter((c) => values[c.id] !== undefined)
        .map((c) => [c.id, values[c.id]]);
      return {
        rowId,
        title,
        icon,
        position,
        template,
        values: Object.fromEntries(shown),
      };
    }),
  };
};

/** The database, one that it is linked with, and a folder that rows are moved to. */
const setUp = async (view) => {
  const make = async (kind, title) =>
    (await asked("POST", "", "ana", { kind, title, view })).file.id;
  const [id, other, folder] = [
    await make("database", "Jobs"),
    await make("database", "Clients"),
    await make("folder", "Old"),
  ];
  const clients = await asked("POST", `/${other}/database/rows`, "ana", {
    rows: ["Ada", "Bo", "Cy"].map((title) => ({ title })),
  });
  return { id, other, folder, clients: clients.files.map((f) => f.id) };
};

/** Everything people do to a database. Each returns nothing when there is nothing to do
    it to. */
const deedsWith = ({ id, other, folder, clients }, { upTo, one, maybe }) => {
  let made = 0;
  const name = (what) => {
    made += 1;
    return `${what} ${made}`;
  };
  const rowsIn = async (where, trashed = false) =>
    (
      await hq.db.queryAll(
        `SELECT id FROM hq_files WHERE parent_id = ? AND kind = 'page' AND trashed_at IS ${trashed ? "NOT" : ""} NULL ORDER BY id`,
        [where],
      )
    ).map((r) => r.id);
  const some = (list) => list.filter(() => maybe(0.4)).slice(0, 4);
  const columns = async (test = () => true) =>
    (await readProps(id)).columns.filter((c) => c.type !== "title" && test(c));
  const hasChoice = (c) => ["select", "multi", "status"].includes(c.type);
  const change = (as, ...changes) =>
    asked("POST", `/${id}/database`, as, { changes });

  const valueFor = (c) => {
    if (maybe(0.15)) return null;
    const option = () => one(c.options)?.id ?? null;
    const make = {
      text: () => name("words"),
      number: () => upTo(1000),
      checkbox: () => maybe(0.5),
      date: () => ({ start: `2026-0${1 + upTo(9)}-1${upTo(10)}` }),
      select: option,
      status: option,
      multi: () => some(c.options.map((o) => o.id)),
      relation: () => some(c.databaseId === other ? clients : []),
      person: () => [one(["ana", "ben"])],
    }[c.type];
    return make ? make() : undefined;
  };
  const valuesFor = async () => {
    const out = {};
    for (const c of await columns(() => maybe(0.5))) {
      const value = valueFor(c);
      if (value !== undefined) out[c.id] = value;
    }
    return out;
  };

  return {
    async add(as) {
      const rows = [];
      for (let i = 0; i <= upTo(3); i += 1)
        rows.push({ title: name("Job"), values: await valuesFor() });
      await asked("POST", `/${id}/database/rows`, as, {
        rows,
        asTemplate: maybe(0.1),
      });
    },
    async edit(as) {
      const rows = [];
      for (const rowId of some(await rowsIn(id)))
        rows.push({
          id: rowId,
          values: await valuesFor(),
          ...(maybe(0.3) && { title: name("Job") }),
          ...(maybe(0.2) && { icon: one(["A", "B", null]) }),
          ...(maybe(0.3) && { position: upTo(50) / 4 }),
        });
      if (rows.length === 0) return;
      await asked("PATCH", `/${id}/database/rows`, as, { rows });
    },
    async editPage(as) {
      const rowId = one(await rowsIn(id));
      if (!rowId) return;
      await asked("PATCH", `/${rowId}`, as, {
        title: name("Page"),
        icon: one(["C", "D", null]),
      });
    },
    async editOther(as) {
      const { columns: there } = await readProps(other);
      const back = there.find((c) => c.mirrorOf);
      if (!back) return;
      const values = { [back.id]: some(await rowsIn(id)) };
      await asked("PATCH", `/${other}/database/rows`, as, {
        rows: [{ id: one(clients), values }],
      });
    },
    async trash(as) {
      const ids = some(await rowsIn(id));
      await asked("POST", `/${id}/database/trash`, as, { ids });
    },
    async untrash(as) {
      const ids = some(await rowsIn(id, true));
      await asked("POST", `/${id}/database/trash`, as, { ids, back: true });
    },
    async trashPage(as) {
      const rowId = one(await rowsIn(id));
      if (rowId) await asked("POST", `/${rowId}/trash`, as);
    },
    async duplicate(as) {
      const ids = some(await rowsIn(id)).slice(0, 2);
      await asked("POST", `/${id}/database/duplicate`, as, { ids });
    },
    async moveOut(as) {
      const rowId = one(await rowsIn(id));
      if (rowId)
        await asked("PATCH", `/${rowId}`, as, {
          parentId: one([folder, other]),
        });
    },
    async moveIn(as) {
      const rowId = one(await rowsIn(folder));
      if (rowId) await asked("PATCH", `/${rowId}`, as, { parentId: id });
    },
    async addColumn(as) {
      if ((await columns()).length > 12) return;
      const type = one(["text", "number", "select", "date", "counter"]);
      const options = [name("option"), name("option")].map((n, i) => ({
        id: `o${i}`,
        name: n,
      }));
      await change(as, {
        do: "column.add",
        column: {
          name: name("Column"),
          type,
          ...(type === "select" && { options }),
        },
        before: one(await columns())?.id,
      });
    },
    async addRelation(as) {
      if ((await columns((c) => c.type === "relation")).length > 2) return;
      await change(as, {
        do: "column.add",
        column: { name: name("For"), type: "relation", databaseId: other },
        ...(maybe(0.8) && { both: name("Jobs") }),
      });
    },
    async nameColumn(as) {
      const column = one(await columns());
      if (column)
        await change(as, {
          do: "column.change",
          id: column.id,
          set: { name: name("Named") },
        });
    },
    async moveColumn(as) {
      const [column, target] = [one(await columns()), one(await columns())];
      if (column)
        await change(as, {
          do: "column.move",
          id: column.id,
          before: target.id,
          ...(maybe(0.5) && { view: one((await readProps(id)).views).id }),
        });
    },
    async convert(as) {
      const column = one(await columns((c) => c.type !== "counter"));
      const type = one(["text", "select", "multi", "number", "checkbox"]);
      if (column && column.type !== type)
        await change(as, { do: "column.type", id: column.id, to: { type } });
    },
    async removeColumn(as) {
      const column = one(await columns());
      if (column) await change(as, { do: "column.remove", id: column.id });
    },
    async removeOtherSide(as) {
      const { columns: there } = await readProps(other);
      const back = there.find((c) => c.mirrorOf);
      if (back)
        await asked("POST", `/${other}/database`, as, {
          changes: [{ do: "column.remove", id: back.id }],
        });
    },
    async restoreColumn(as) {
      const column = one((await readProps(id)).removed);
      if (column) await change(as, { do: "column.restore", id: column.id });
    },
    async option(as) {
      const column = one(await columns(hasChoice));
      if (!column) return;
      const option = one(column.options);
      const { id: at } = column;
      const deed = one(["add", "change", "move", "remove"]);
      if (deed === "add" || column.options.length < 2)
        await change(as, {
          do: "option.add",
          column: at,
          option: { name: name("option") },
        });
      else
        await change(as, {
          do: `option.${deed}`,
          column: at,
          id: option.id,
          ...(deed === "change" && { set: { name: name("option") } }),
        });
    },
    async view(as) {
      const { views } = await readProps(id);
      const view = one(views);
      const column = one(await columns());
      const deed = one(["add", "change", "column", "move", "remove"]);
      if (deed === "add" || views.length < 2)
        return change(as, {
          do: "view.add",
          view: { id: name("v"), name: name("View"), type: "board" },
        });
      if (deed === "column" && !column) return;
      await change(as, {
        do: `view.${deed}`,
        id: view.id,
        ...(deed === "change" && { set: { name: name("View") } }),
        ...(deed === "column" && {
          column: column.id,
          set: { width: 100 + upTo(200) },
        }),
        ...(deed === "move" && { before: views[0].id }),
      });
    },
  };
};

for (const seed of SEEDS)
  test(`everything is as it was after going back, run ${seed}`, async () => {
    const roll = dice(seed);
    const place = await setUp(roll.one(["table", "board"]));
    const { id } = place;
    const deeds = deedsWith(place, roll);
    /** What it was like before an entry, for each entry that there is by now. */
    const moments = [];
    const known = new Set();
    const said = [];

    const entries = async () =>
      (await asked("GET", `/${id}/history`, "ana")).events
        .filter((e) => e.canGoBack && !known.has(e.id))
        .map((e) => e.id);
    /** Does something, and keeps what it was like before. */
    const during = async (work) => {
      const was = await picture(id);
      await work();
      const [entry, ...more] = await entries();
      if (entry) moments.push({ eventId: entry, was });
      for (const e of [entry, ...more]) known.add(e);
    };
    const goBack = async (as, { eventId, was }) => {
      const now = await picture(id);
      const look = await asked("POST", `/${id}/database/before`, as, {
        eventId,
      });
      assert.deepEqual(await picture(id), now, "looking changes nothing");
      const { stays } = look;
      assert.deepEqual(
        [stays.readOnly, stays.moved, stays.lost, stays.columns, stays.alone],
        [0, 0, 0, [], []],
      );
      if (look.isEmpty) return assert.deepEqual(now, was);
      const done = await asked("POST", `/${id}/database/back`, as, {
        eventId,
        state: look.state,
      });
      assert.deepEqual(await picture(id), was);
      return done;
    };

    for (const entry of await entries()) known.add(entry);
    try {
      for (let i = 0; i < DEEDS; i += 1) {
        const as = roll.one(["ana", "ben"]);
        const deed = roll.one(Object.keys(deeds));
        said.push(`${as} ${deed}`);
        await during(() => deeds[deed](as));
        if (moments.length === 0 || !roll.maybe(0.12)) continue;
        const moment = roll.one(moments);
        const before = await picture(id);
        let done;
        said.push(`${as} back`);
        await during(async () => {
          done = await goBack(as, moment);
        });
        // The way back is a moment like any other.
        if (done && roll.maybe(0.5)) {
          said.push(`${as} undo`);
          await during(() =>
            goBack(as, { eventId: done.eventId, was: before }),
          );
        }
      }
      for (const moment of [moments[0], moments.at(-1), roll.one(moments)])
        await during(() => goBack("ana", moment));
    } catch (err) {
      err.message = `run ${seed}, after ${said.slice(-6).join(", ")}: ${err.message}`;
      throw err;
    }
  });
