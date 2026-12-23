import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { emitRealtime } from "../../platform/realtime";
import type { LiveEntry } from "../editors/office/conversation";
import { createList, type LiveList } from "../editors/office/list";
import { FILE_ID, fakeOfficeServer } from "./officeServer";

const open: LiveList[] = [];
function tab(clientId: string, live: ReturnType<typeof fakeOfficeServer>) {
  const got: LiveEntry[] = [];
  const said = { over: [] as string[], saves: 0, reachable: [] as boolean[] };
  const list = createList({
    fileId: FILE_ID,
    clientId,
    api: live.apiFor(clientId),
    events: {
      onEntry: (entry) => void got.push(entry),
      onBase: () => {},
      onSave: () => {
        said.saves += 1;
      },
      onOver: (why) => void said.over.push(why),
      onReachable: (on) => void said.reachable.push(on),
    },
  });
  open.push(list);
  const words = () =>
    got.filter((e) => e.kind === "changes").map((e) => e.body);
  const type = (body: string) => list.send({ kind: "changes", seen: 0, body });
  return { list, got, words, said, type };
}

let live: ReturnType<typeof fakeOfficeServer>;
beforeEach(() => {
  vi.useFakeTimers();
  live = fakeOfficeServer();
});
afterEach(() => {
  for (const list of open.splice(0)) list.stop();
  vi.useRealTimers();
});
const wait = (ms: number) => vi.advanceTimersByTimeAsync(ms);

test("everybody gets everything once and in the same order", async () => {
  const ana = tab("ana", live);
  const ben = tab("ben", live);
  await ana.list.open();
  await ben.list.open();
  void ana.type("a");
  void ben.type("b");
  void ana.type("c");
  await wait(2_000);
  expect(ana.words()).toEqual(ben.words());
  expect(ana.words().toSorted()).toEqual(["a", "b", "c"]);
  expect(ana.list.isUnsent()).toBe(false);
});

test("something whose answer was lost is in the list once", async () => {
  const ana = tab("ana", live);
  await ana.list.open();
  live.server.lostAnswers = 1;
  void ana.type("once");
  await wait(5_000);
  expect(ana.words()).toEqual(["once"]);
  expect(ana.list.isUnsent()).toBe(false);
});

test("what is typed while the server is away waits and then arrives in order", async () => {
  const ana = tab("ana", live);
  await ana.list.open();
  live.server.isDown = true;
  void ana.type("one");
  void ana.type("two");
  await wait(4_000);
  expect(ana.said.reachable.at(-1)).toBe(false);
  expect(ana.list.isUnsent()).toBe(true);
  live.server.isDown = false;
  await wait(4_000);
  expect(ana.said.reachable.at(-1)).toBe(true);
  expect(ana.words()).toEqual(["one", "two"]);
  expect(ana.list.isUnsent()).toBe(false);
});

test("a gap is filled from the server before anything after it is handed on", async () => {
  const ana = tab("ana", live);
  await ana.list.open();
  live.server.deaf.add("ana");
  live.add({ kind: "changes", clientId: "ben", body: "missed" });
  live.server.deaf.clear();
  live.add({ kind: "changes", clientId: "ben", body: "heard" });
  await wait(100);
  expect(ana.words()).toEqual(["missed", "heard"]);
});

test("what came during a break is fetched when the connection is back", async () => {
  const ana = tab("ana", live);
  await ana.list.open();
  live.server.deaf.add("ana");
  live.add({ kind: "changes", clientId: "ben", body: "missed" });
  emitRealtime("connected", "{}");
  await wait(100);
  expect(ana.words()).toEqual(["missed"]);
});

test("a tab that the server took for gone joins again and goes on", async () => {
  const ana = tab("ana", live);
  await ana.list.open();
  live.add({ kind: "leave", clientId: "ana" });
  await wait(100);
  void ana.type("still here");
  await wait(2_000);
  expect(ana.words()).toEqual(["still here"]);
  expect(ana.said.over).toEqual([]);
});

test("it says why a list is over, once", async () => {
  const replaced = tab("ana", live);
  await replaced.list.open();
  live.tell({ over: true });
  live.tell({ over: true });
  expect(replaced.said.over).toEqual(["replaced"]);
  expect(replaced.list.isOver()).toBe(true);

  const behind = tab("ben", live);
  await behind.list.open();
  live.server.refusals.push(410);
  await expect(behind.type("late")).rejects.toThrow();
  expect(behind.said.over).toEqual(["behind"]);

  const away = tab("cleo", live);
  await away.list.open();
  live.server.session = "s2";
  emitRealtime("connected", "{}");
  await wait(100);
  expect(away.said.over).toEqual(["away"]);
});

test("a list that was stopped does not come back for its tab", async () => {
  const ana = tab("ana", live);
  await ana.list.open();
  ana.list.stop();
  const asked = live.server.asked.length;
  live.add({ kind: "leave", clientId: "ana" });
  emitRealtime("connected", "{}");
  await wait(5_000);
  expect(live.server.asked.length).toBe(asked);
});

test("only the tab that is asked writes the file, and it knows what is written", async () => {
  const ana = tab("ana", live);
  const ben = tab("ben", live);
  await ana.list.open();
  await ben.list.open();
  void ana.type("a");
  await wait(2_000);
  live.tell({ save: "ana" });
  expect([ana.said.saves, ben.said.saves]).toEqual([1, 0]);
  expect(ben.list.isUnwritten()).toBe(true);
  await ana.list.putFile(3, new TextEncoder().encode("file"));
  expect(ben.list.isUnwritten()).toBe(false);
  expect(ana.list.hasOtherEditors()).toBe(true);
  ben.list.stop();
  live.add({ kind: "leave", clientId: "ben" });
  expect(ana.list.hasOtherEditors()).toBe(false);
});

test("settled waits for the server and for what is on its way", async () => {
  const ana = tab("ana", live);
  await ana.list.open();
  live.server.isDown = true;
  void ana.type("one");
  let isSettled = false;
  void ana.list.settled().then(() => {
    isSettled = true;
  });
  await wait(4_000);
  expect(isSettled).toBe(false);
  live.server.isDown = false;
  await wait(4_000);
  expect(isSettled).toBe(true);
  expect(ana.words()).toEqual(["one"]);
});

test("what somebody adds while a tab is joining is not missed", async () => {
  const api = live.apiFor("ana");
  const { open: join } = api;
  // The server's answer is on its way when Ben adds something. Nobody adds anything
  // after that, so nothing else would tell Ana that she lacks it.
  api.open = async (known) => {
    const at = await join(known);
    if (!known.session)
      live.add({ kind: "changes", clientId: "ben", body: "b" });
    return at;
  };
  const got: unknown[] = [];
  const nothing = () => {};
  const list = createList({
    fileId: FILE_ID,
    clientId: "ana",
    api,
    events: {
      onEntry: (e) => void (e.kind === "changes" && got.push(e.body)),
      onBase: nothing,
      onSave: nothing,
      onOver: nothing,
      onReachable: nothing,
    },
  });
  open.push(list);
  await list.open();
  await wait(100);
  expect(got).toEqual(["b"]);
});

test("a tab that may no longer write does not wait for ever", async () => {
  const ana = tab("ana", live);
  await ana.list.open();
  live.server.refusals = [403];
  await expect(ana.type("a")).rejects.toThrow();
  expect(ana.said.over).toEqual(["refused"]);

  const ben = tab("ben", live);
  await ben.list.open();
  live.server.refusals = [403];
  expect(await ben.list.mayWrite(1)).toBe(false);
  expect(ben.said.over).toEqual(["refused"]);
});

test("a tab whose editor was replaced while it opened does not come back", async () => {
  const ana = tab("ana", live);
  const opening = ana.list.open();
  ana.list.stop();
  await expect(opening).rejects.toThrow();
  expect(ana.list.isOver()).toBe(true);
  expect(ana.said.over).toEqual([]);
});

const stillWriting = () =>
  live.server.asked.filter((what) => what === "still-writing").length;

test("a tab keeps its turn while a part is on its way, however slowly", async () => {
  const api = live.apiFor("ana");
  const { send } = api;
  api.send = async (...args) => {
    await new Promise((resolve) => setTimeout(resolve, 60_000));
    return send(...args);
  };
  const ana = tab("ana", { ...live, apiFor: () => api });
  await ana.list.open();
  expect(await ana.list.mayWrite(1)).toBe(true);
  const part = (done: boolean) =>
    ana.list.send({ kind: "changes", seen: 0, body: "part", done });
  void part(false);
  await wait(60_100);
  expect(stillWriting()).toBeGreaterThanOrEqual(29);
  void part(true);
  await wait(60_100);
  const said = stillWriting();
  expect(said).toBeGreaterThanOrEqual(58);
  await wait(10_000);
  expect(stillWriting()).toBe(said);
});

test("a tab keeps its turn while its editor gets ready, but not for good", async () => {
  const ana = tab("ana", live);
  await ana.list.open();
  await ana.list.mayWrite(1);
  await wait(20_000);
  expect(stillWriting()).toBe(10);
  await wait(60_000);
  expect(stillWriting()).toBe(15);

  await ana.list.mayWrite(1);
  ana.list.doneWriting();
  await wait(10_000);
  expect(stillWriting()).toBe(15);
});

test("a tab whose list is over says nothing any more", async () => {
  const ana = tab("ana", live);
  await ana.list.open();
  await ana.list.mayWrite(1);
  live.tell({ over: true });
  await wait(10_000);
  expect(stillWriting()).toBe(0);
});

test("a change that never arrives does not keep the turn for good", async () => {
  const api = live.apiFor("ana");
  // Something in between cuts it off, and lets everything else through.
  api.send = async () => {
    await new Promise((resolve) => setTimeout(resolve, 1_000));
    throw new TypeError("Failed to fetch");
  };
  const ana = tab("ana", { ...live, apiFor: () => api });
  await ana.list.open();
  await ana.list.mayWrite(1);
  void ana.type("too large").catch(() => {});
  await wait(40_000);
  const said = stillWriting();
  expect(said).toBeGreaterThan(5);
  await wait(60_000);
  expect(stillWriting()).toBe(said);
});
