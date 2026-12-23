import assert from "node:assert/strict";
import { test } from "node:test";
import { createJobs } from "../mods/backend/jobs.mjs";
import { runInSandbox } from "../mods/backend/sandbox.mjs";
import { createTurns } from "../mods/backend/turns.mjs";
import { JsonText } from "../jsonText.mjs";

const soon = () => new Promise((r) => setTimeout(r, 1));

test("places are shared out, and drafts never take the last one", async () => {
  const take = createTurns({
    atOnce: 4,
    perLane: 2,
    mayWait: 3,
    draftsMayWait: 1,
  });
  const inside = [];
  const enter = async (name, lane, isDraft) => {
    const leave = await take(lane, { isDraft });
    inside.push(name);
    return () => {
      inside.splice(inside.indexOf(name), 1);
      leave();
      leave();
    };
  };
  const ana = await Promise.all([1, 2].map((n) => enter(`a${n}`, "a", true)));
  const third = enter("a3", "a", true);
  const ben = await enter("b1", "b", true);
  const other = enter("c1", "c", true);
  await soon();
  // Two for each person, and three drafts in all.
  assert.deepEqual(inside, ["a1", "a2", "b1"]);
  const live = await enter("live", "mod");
  const more = enter("live2", "mod");
  await soon();
  assert.deepEqual(inside, ["a1", "a2", "b1", "live"]);

  // A free place goes to whoever may have one: "a" has its two already, and the
  // one a draft leaves goes to a draft only while a place is left for mods.
  ben();
  await soon();
  assert.deepEqual(inside, ["a1", "a2", "live", "c1"]);
  live();
  await soon();
  assert.deepEqual(inside, ["a1", "a2", "c1", "live2"]);
  ana[0]();
  await soon();
  assert.deepEqual(inside, ["a2", "c1", "live2", "a3"]);
  for (const leave of [ana[1], await other, await more, await third]) leave();
  assert.deepEqual(inside, []);

  // Everything is free again, and one lane that asks for too much is told so.
  const mine = [take("x"), take("x"), take("x"), take("x"), take("x")];
  await assert.rejects(take("x"), { statusCode: 503 });
  await take("y");
  const draft = { isDraft: true };
  const drafts = [take("d", draft), take("d", draft)];
  await assert.rejects(take("d", draft), { statusCode: 503 });
  for (const place of mine) (await place)();
  for (const place of drafts) (await place)();
});

test("jobs of one mod run in order, one at a time, and too many are refused", async () => {
  const jobs = createJobs({ mayWait: 2 });
  const seen = [];
  const job = (name) => async () => {
    seen.push(`${name} starts`);
    await soon();
    seen.push(`${name} ends`);
    if (name === "a") throw new Error("does not stop the rest");
  };
  assert.deepEqual(
    ["a", "b", "c", "d"].map((name) => jobs.add("m", job(name))),
    [true, true, true, false],
  );
  assert.equal(jobs.add("other", job("o")), true);
  await jobs.idle();
  assert.deepEqual(
    seen.filter((s) => !s.startsWith("o")),
    ["a starts", "a ends", "b starts", "b ends", "c starts", "c ends"],
  );
});

test("what waits for one mod holds a limited amount", async () => {
  const jobs = createJobs({ maySize: 10 });
  const job = async () => soon();
  assert.deepEqual(
    [4, 4, 4, 2].map((size) => jobs.add("m", job, size)),
    [true, true, false, true],
  );
  assert.equal(jobs.add("other", job, 9), true);
  await jobs.idle();
  assert.equal(jobs.add("m", job, 9), true);
  await jobs.idle();
});

const run = (code, host = async () => null, runMs = undefined) =>
  runInSandbox({
    runMs,
    code: `server.fn("f", async () => { ${code} });`,
    fn: "f",
    input: null,
    context: {},
    host,
  }).then(
    ({ value, log }) => ({ value, log }),
    (err) => ({ error: err.message, status: err.statusCode }),
  );

test("whatever a mod sends, only its own run fails", async () => {
  const lie = (message) =>
    `JSON.stringify = () => ${JSON.stringify(JSON.stringify(message))}; await hq.ai("x");`;
  // Few characters, and a lot of memory for whoever takes it apart.
  const list = "const list = Array.from({ length: 300000 }, () => ({}));";
  const results = await Promise.all(
    [
      lie({ a: 1 }),
      lie(null),
      `JSON.stringify = () => "{"; await hq.ai("x");`,
      `JSON.stringify = () => undefined; await hq.ai("x");`,
      `JSON.stringify = () => ({ length: 1 }); await hq.ai("x");`,
      `await hq.ai("x".repeat(2e6));`,
      "throw null;",
      "throw { message: { a: 1 } };",
      "throw { get message() { throw 1; } };",
      `String = () => ({}); throw new Error("x");`,
      `${list} throw { message: list };`,
      `${list} await Promise.all(Array.from({ length: 100 }, () => hq.ai(list)));`,
    ].map((code) => run(code)),
  );
  for (const [i, result] of results.entries()) {
    assert.ok(result.error, `${i}: ${JSON.stringify(result)}`);
    assert.equal(result.status, 400);
  }
});

test("a large answer from HQ does no harm outside the run", async () => {
  const large = Array.from({ length: 1_600_000 }, () => ({}));
  const results = await Promise.all(
    [1, 2].map(() =>
      run(
        "return (await Promise.all([1, 2, 3, 4].map(() => hq.storage.all()))).length;",
        async () => large,
      ),
    ),
  );
  for (const { error } of results) assert.match(error, /memory/);

  // Four megabytes that the mod does not even look at, asked for again and again.
  const text = new JsonText(`"${"x".repeat(4_000_000)}"`);
  let asked = 0;
  const greedy = await run(
    "JSON.parse = () => ({ id: 0 }); for (let i = 0; i < 200; i += 1) hq.storage.all(); await new Promise(() => {});",
    async () => {
      asked += 1;
      return text;
    },
  );
  assert.match(greedy.error, /asks HQ for too much/);
  assert.ok(asked < 20, String(asked));
});

test("what a function does not wait for still happens", async () => {
  const saved = [];
  const host = async (_op, [key]) => {
    await soon();
    saved.push(key);
  };
  const save = "for (let i = 0; i < 10; i += 1) hq.storage.set(i, i);";
  assert.equal((await run(`${save} return "ok";`, host)).value, "ok");
  assert.equal(saved.length, 10);
  assert.equal((await run(`${save} throw new Error("no");`, host)).error, "no");
  assert.equal(saved.length, 20);
  // An answer stays one when what goes on after it goes wrong.
  const endless = "(async () => { for (;;) await hq.ai('x'); })(); return 1;";
  assert.equal((await run(endless)).value, 1);
  // So it does when that is still not done after the longest a run may take.
  const never = () => new Promise(() => {});
  assert.equal((await run("hq.ai('x'); return 1;", never, 500)).value, 1);
  assert.match((await run("await hq.ai('x');", never, 500)).error, /a minute/);
});

test("a run that can never end is ended at once", async () => {
  const started = Date.now();
  const [stuck, late] = await Promise.all([
    run("await new Promise(() => {});"),
    run("await hq.ai('x'); await new Promise(() => {});"),
  ]);
  assert.match(stuck.error, /never finished/);
  assert.match(late.error, /never finished/);
  // Not after the minute that a run may take.
  assert.ok(Date.now() - started < 40_000);
});

test("a run asks a few things at a time and not without end", async () => {
  let now = 0;
  let most = 0;
  const host = async () => {
    now += 1;
    most = Math.max(most, now);
    await soon();
    now -= 1;
    return 1;
  };
  const all = "await Promise.all(Array.from({ length: N }, () => hq.ai('x')))";
  const fine = await run(`return (${all.replace("N", "40")}).length;`, host);
  assert.equal(fine.value, 40);
  assert.equal(most, 4);
  const greedy = await run(`${all.replace("N", "400")};`, host);
  assert.match(greedy.error, /too much/);
  const chatty = await run(
    "for (let i = 0; i < 9999; i += 1) console.log('0123456789');",
  );
  assert.equal(chatty.log.length, 4_000);
});
