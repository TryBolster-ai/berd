import fs from "node:fs";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { HqFile } from "../types";
import { until } from "./storm/chance";
import { fillIn, newDeeds } from "./storm/databaseWriter";
import { newLedger, wordsIn, writeIn } from "./storm/pageWriter";
import {
  type Node,
  pageFrom,
  textOf,
  withoutTags,
  writersOf,
} from "./storm/reading";
import { PEOPLE, type Seat, type Stage, setStage } from "./storm/stage";

/* Three people change pages and databases at the same moment, over connections that
   break, on a server that is killed now and then. In the end everyone has to see the
   same, HQ has to have stored the same, and nobody may miss a word.

   What runs here is what runs in the browser and on the server. Only the screen, the
   network between the two and the browser's own storage are stand-ins.

   HQ_STORM_SECONDS=300 HQ_STORM_SEED=7 lets it go on for longer, and
   HQ_TEST_DATABASE_URL runs it on Postgres, see server/tests/helpers.mjs. */

const SECONDS = Number(process.env.HQ_STORM_SECONDS ?? 4);
const SEED = Number(process.env.HQ_STORM_SEED ?? Date.now() % 100_000);
/** Long enough for a browser that waits before it tries again. */
const CALM_MS = 40_000;
const LONGEST_MS = SECONDS * 1_000 + CALM_MS * 3;

let stage: Stage;
beforeAll(async () => {
  console.info(`storm: seed ${SEED}, ${SECONDS} seconds`);
  stage = await setStage();
  await stage.hq.db.exec(
    `INSERT INTO repositories (id, name, vcs_id, role, branch, access, agents, is_brain, is_private, member_ids_json)
     VALUES ('storm', 'co/weather', 'v', '', 'main', '', '', 1, 0, '[]') ON CONFLICT(id) DO NOTHING`,
  );
}, 60_000);
afterAll(() => stage?.hq.close());

/** A page in the company brain. */
async function makePage(title: string) {
  await stage.hq.db.exec(
    `INSERT INTO brain_docs (path, repo_id, title, folder, updated_label, acl, summary, git_commit)
     VALUES (?, 'storm', ?, '', '', '', 'start0', '')`,
    [`${title}.md`, title],
  );
  const { files } = await stage.ask<{ files: HqFile[] }>("");
  return files.find((f) => f.kind === "page" && f.title === title)?.id ?? "";
}

/** Everyone writes in one page until it is over and all of them see the same. */
async function writeTogether(page: string, seed: number, canGoBack = false) {
  const ledger = newLedger();
  let restores = 0;
  let writers: ReturnType<typeof writeIn>[] = [];
  let seats: Seat[] = [];
  const deaths = await stage.storm(seed, SECONDS, async (all, dice) => {
    seats = all;
    const open = (seat: Seat) => writeIn(seat.tab, page, ledger, dice);
    writers = seats.map(open);
    await Promise.all(writers.map((w) => w.ready));
    const goBack = async ({ tab: { fileApi } }: Seat) => {
      const { versions } = await fileApi.history(page);
      await fileApi.restore(page, dice.from(versions).id);
      restores += 1;
    };
    return {
      pause: 60,
      async work(person) {
        const seat = seats[person];
        writers[person].act();
        // Fails without a connection, like for anyone.
        if (canGoBack && dice.random() < 0.02)
          await goBack(seat).catch(() => {});
        // The browser closes in the middle of a word, and opens again.
        if (dice.random() > 0.01) return;
        seat.tab.wire.close();
        writers[person].close();
        await seat.reopen();
        writers[person] = open(seat);
        await writers[person].ready;
      },
    };
  });

  await until(async () => {
    for (const w of writers) expect(w.states.at(-1)).toEqual(["saved"]);
    for (const w of writers) expect(w.text()).toBe(writers[0].text());
    // What a tab that starts now is given.
    const { update } = await stage.ask<{ update: string }>(
      `/${page}/sync`,
      "ana",
      { clientId: "new" },
    );
    expect(pageFrom(update)).toBe(writers[0].text());
  }, CALM_MS);

  const words = wordsIn(withoutTags(writers[0].text()));
  for (const w of writers) w.close();
  for (const seat of seats) seat.close();
  const left = new Set(words);
  const missing = [...ledger.typed].filter(
    ([word, { block }]) =>
      !left.has(word) && !ledger.erased.has(word) && !ledger.dropped.has(block),
  );
  console.info(
    `storm: ${ledger.typed.size} words, ${left.size} left, went back ${restores} times, the server died ${deaths} times`,
  );
  return { ledger, words, missing: missing.map(([word]) => word) };
}

/** After HQ was stopped in good order, everything made from a page says the same. */
async function saysTheSameEverywhere(page: string, title: string) {
  const { hq, ask } = stage;
  await hq.stop();
  await hq.start();
  const { doc } = await ask<{ doc: Node }>(`/${page}/content`);
  const { markdown } = await ask<{ markdown: string }>(`/${page}/markdown`);
  const { body } = (await hq.db.queryOne<{ body: string }>(
    "SELECT body FROM hq_file_text WHERE file_id = ?",
    [page],
  )) ?? { body: "" };
  expect(wordsIn(body)).toEqual(wordsIn(markdown));
  const inGit = path.join(hq.brains, `storm/${title}.md`);
  expect(fs.readFileSync(inGit, "utf8")).toContain(markdown.trim());
  return wordsIn(textOf(doc));
}

describe("three people, bad connections and a server that dies", () => {
  it(
    "nobody loses a word of a page",
    async () => {
      const page = await makePage("storm");
      const { ledger, words, missing } = await writeTogether(page, SEED);
      expect(missing).toEqual([]);
      expect(await saysTheSameEverywhere(page, "storm")).toEqual(words);

      // Every letter belongs to whoever typed it, or brought it back.
      const { current } = await stage.ask<{ current: string }>(
        `/${page}/history`,
      );
      const { blame, doc } = await stage.ask<{
        doc: Node;
        blame: [number, string | null][][];
      }>(`/${page}/content?version=${current}`);
      const wrong = writersOf(doc, blame).filter(([word, by]) => {
        const typed = ledger.typed.get(word);
        const isBack =
          ledger.broughtBack.has(word) ||
          ledger.dropped.has(typed?.block ?? "");
        return typed && !isBack && by.some((b) => b !== typed.by);
      });
      expect(wrong).toEqual([]);
    },
    LONGEST_MS,
  );

  it(
    "going back to an earlier version loses nothing that came after it",
    async () => {
      const page = await makePage("back");
      const { ledger, words, missing } = await writeTogether(
        page,
        SEED + 1,
        true,
      );
      expect(await saysTheSameEverywhere(page, "back")).toEqual(words);

      const versions = await stage.hq.db.queryAll<{ doc_json: string }>(
        "SELECT doc_json FROM hq_file_versions WHERE file_id = ? ORDER BY seq",
        [page],
      );
      const kept = new Set(
        versions.flatMap((v) => wordsIn(textOf(JSON.parse(v.doc_json)))),
      );
      // A few words that got to a paragraph just after it went, see rescue.ts.
      const wentWithIt = (word: string) => {
        const id = `"${ledger.typed.get(word)?.block}"`;
        const has = versions.map((v) => v.doc_json.includes(id));
        return (
          has.indexOf(true) >= 0 && has.lastIndexOf(false) > has.indexOf(true)
        );
      };
      expect(missing.filter((w) => !kept.has(w) && !wentWithIt(w))).toEqual([]);
    },
    LONGEST_MS,
  );

  it(
    "nobody loses a cell of a database",
    async () => {
      const { hq, ask } = stage;
      const { file } = await ask<{ file: HqFile }>("", "ana", {
        kind: "database",
        title: "Jobs",
      });
      const text = (id: string) => ({ id, name: id, type: "text" });
      const links = { type: "relation", databaseId: file.id };
      await ask(`/${file.id}/database`, "ana", {
        changes: [
          ...["shared", ...PEOPLE].map(text),
          { id: "links", name: "links", ...links },
        ].map((column) => ({ do: "column.add", column })),
      });
      const deeds = newDeeds();
      let writers: ReturnType<typeof fillIn>[] = [];
      let seats: Seat[] = [];
      const deaths = await stage.storm(SEED + 2, SECONDS, async (all, dice) => {
        seats = all;
        writers = seats.map((s) => fillIn(s.tab, file.id, deeds, dice));
        await until(async () => {
          for (const w of writers)
            expect(w.seen()?.columns?.at(-1)?.id).toBe("links");
        }, CALM_MS);
        return { pause: 120, work: (person) => writers[person].act() };
      });
      await until(async () => {
        for (const w of writers) expect(w.unsaved()).toEqual([]);
      }, CALM_MS);
      await until(async () => {
        for (const w of writers) expect(w.seen()).toEqual(writers[0].seen());
      }, 5_000);
      const seen = writers[0].seen();
      for (const seat of seats) seat.close();

      // What HQ has, for someone who opens it now.
      const { files } = await ask<{ files: HqFile[] }>("");
      const rows = files.filter((f) => f.parentId === file.id && !f.trashed);
      const cells = new Map(
        rows.map((r) => [r.title, r.props?.values as Record<string, unknown>]),
      );
      expect(new Map(seen?.rows.map((r) => [r.title, r.values]))).toEqual(
        cells,
      );
      const names = (all: Iterable<string>) => [...all].toSorted();
      expect(names(rows.map((r) => r.title))).toEqual(
        names(deeds.rows).filter((r) => !deeds.thrownAway.has(r)),
      );
      const added = seen?.columns?.map((c) => c.name) ?? [];
      expect(names(added.filter((n) => n.startsWith("column ")))).toEqual(
        names(deeds.columns),
      );
      // Nobody else writes in one's own column, so the last thing one wrote is there.
      const wrong = [...deeds.own].filter(([cell, value]) => {
        const [row, person] = cell.split("/");
        return cells.has(row) && cells.get(row)?.[person] !== value;
      });
      expect(wrong).toEqual([]);

      // Search finds the database by what its rows say.
      await hq.stop();
      await hq.start();
      const { body } = (await hq.db.queryOne<{ body: string }>(
        "SELECT body FROM hq_file_text WHERE file_id = ?",
        [file.id],
      )) ?? { body: "" };
      for (const row of rows) expect(body).toContain(row.title);
      console.info(
        `storm: ${deeds.rows.size} rows, ${rows.length} left, ${deeds.own.size} cells, the server died ${deaths} times`,
      );
    },
    LONGEST_MS,
  );
});
