import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { HqServerError } from "../../platform/bridge";
import { emitRealtime } from "../../platform/realtime";
import {
  createLiveList,
  type LiveList,
  ListOver,
} from "../editors/pdf/live/list";
import type { LiveApi } from "../editors/pdf/live/liveApi";
import { fakeLiveServer } from "./pdfLiveServer";

const open: LiveList[] = [];
function tab(clientId: string, api: LiveApi) {
  const got: unknown[] = [];
  const said = { over: 0, save: 0, reachable: [] as boolean[] };
  const list = createLiveList({
    fileId: "f1",
    clientId,
    api,
    onChange: (body) => void got.push(body),
    onBase: () => {},
    onSave: () => {
      said.save += 1;
    },
    onOver: () => {
      said.over += 1;
    },
    onReachable: (now) => void said.reachable.push(now),
  });
  open.push(list);
  return { list, got, said };
}

let live: ReturnType<typeof fakeLiveServer>;
beforeEach(() => {
  vi.useFakeTimers();
  live = fakeLiveServer();
});
afterEach(() => {
  for (const list of open.splice(0)) list.stop();
  vi.useRealTimers();
});
const wait = (ms: number) => vi.advanceTimersByTimeAsync(ms);

test("two who write at once both arrive, and nobody gets their own", async () => {
  const ana = tab("ana", live.apiFor("ana"));
  const ben = tab("ben", live.apiFor("ben"));
  await ana.list.join();
  await ben.list.join();
  const sent = Promise.all([ana.list.send("a"), ben.list.send("b")]);
  await wait(5_000);
  await sent;
  expect(ana.got).toEqual(["b"]);
  expect(ben.got).toEqual(["a"]);
});

test("someone who comes later gets everything so far, in order", async () => {
  const ana = tab("ana", live.apiFor("ana"));
  await ana.list.join();
  await ana.list.send(1);
  await ana.list.send(2);
  const ben = tab("ben", live.apiFor("ben"));
  await ben.list.join();
  await ben.list.settled();
  expect(ben.got).toEqual([1, 2]);
});

test("what was missed while the connection was gone comes afterwards", async () => {
  const ana = tab("ana", live.apiFor("ana"));
  const ben = tab("ben", live.apiFor("ben"));
  await ana.list.join();
  await ben.list.join();
  live.server.deaf.add("ben");
  await ana.list.send("missed");
  expect(ben.got).toEqual([]);
  live.server.deaf.clear();
  emitRealtime("connected", "{}");
  await wait(0);
  expect(ben.got).toEqual(["missed"]);
  // Also when only the gap shows that something is missing.
  live.server.deaf.add("ben");
  await ana.list.send("missed too");
  live.server.deaf.clear();
  await ana.list.send("last");
  await wait(0);
  expect(ben.got).toEqual(["missed", "missed too", "last"]);
});

test("a change whose answer was lost is sent again and counts once", async () => {
  const api = live.apiFor("ana");
  const { send } = api;
  let isFirst = true;
  api.send = async (...args) => {
    const answer = await send(...args);
    if (isFirst) {
      isFirst = false;
      throw new TypeError("Failed to fetch");
    }
    return answer;
  };
  const ana = tab("ana", api);
  await ana.list.join();
  const sent = ana.list.send("once");
  await wait(10_000);
  await sent;
  expect(ana.said.reachable).toContain(false);
  expect(ana.said.reachable.at(-1)).toBe(true);
  expect(
    live.server.entries.filter((e) => e.kind === "changes").map((e) => e.body),
  ).toEqual(["once"]);
});

test("a tab that opens the file again gets its earlier changes, and goes on counting", async () => {
  const before = tab("ana", live.apiFor("ana"));
  await before.list.join();
  await before.list.send("one");
  await before.list.send("two");
  before.list.stop();
  const ana = tab("ana", live.apiFor("ana"));
  await ana.list.join();
  await ana.list.settled();
  expect(ana.got).toEqual(["one", "two"]);
  await ana.list.send("three");
  expect(live.server.entries.at(-1)?.body).toBe("three");
  expect(ana.got).toEqual(["one", "two"]);
});

test("waits while a new version of HQ starts, and gives up only when refused", async () => {
  const api = live.apiFor("ana");
  const { mayWrite } = api;
  const answers = [502, 503, 403];
  api.mayWrite = async (...args) => {
    const status = answers.shift();
    if (status) throw new HqServerError(`${status}`, status);
    return mayWrite(...args);
  };
  const ana = tab("ana", api);
  await ana.list.join();
  const sent = ana.list.send("a").catch((err: Error) => err.message);
  await wait(3_000);
  expect(ana.said.reachable).toEqual([false, false]);
  await wait(6_000);
  expect(await sent).toBe("403");
  await ana.list.send("b");
  expect(live.server.entries.at(-1)?.body).toBe("b");
});

test("a tab the server took for gone comes back, but asks only once", async () => {
  const api = live.apiFor("ana");
  const { mayWrite } = api;
  const open = vi.spyOn(api, "open");
  let times = 1;
  api.mayWrite = async (...args) => {
    if (times-- > 0) throw new HqServerError("Join again", 409);
    return mayWrite(...args);
  };
  const ana = tab("ana", api);
  await ana.list.join();
  await ana.list.send("a");
  expect(open).toHaveBeenCalledTimes(2);
  times = 5;
  await expect(ana.list.send("b")).rejects.toThrow("Join again");
});

test("after the file was replaced nothing goes to the old list", async () => {
  const ana = tab("ana", live.apiFor("ana"));
  await ana.list.join();
  live.server.replace();
  expect(ana.said.over).toBe(1);
  await expect(ana.list.send("late")).rejects.toThrow(ListOver);
  expect(live.server.entries).toEqual([]);
  // The new one starts empty.
  await ana.list.join();
  await ana.list.send("new");
  expect(live.server.entries.at(-1)?.body).toBe("new");
  expect(ana.said.over).toBe(1);
});

test("the last one who may edit has to write the file", async () => {
  const ana = tab("ana", live.apiFor("ana"));
  await ana.list.join();
  await tab("ben", live.apiFor("ben")).list.join();
  await ana.list.send("a");
  expect(ana.list.isLeftToUs()).toBe(false);
  live.server.add("ben", "leave");
  expect(ana.list.isLeftToUs()).toBe(true);
  await ana.list.write(async () => new Blob(["all"]));
  expect(live.server.files).toEqual([live.server.entries.length]);
  expect(ana.list.isLeftToUs()).toBe(false);
});

test("only the tab that is asked writes the file", async () => {
  const ana = tab("ana", live.apiFor("ana"));
  const ben = tab("ben", live.apiFor("ben"));
  await ana.list.join();
  await ben.list.join();
  live.server.tell({ save: "ben" });
  expect([ana.said.save, ben.said.save]).toEqual([0, 1]);
});

test("a large change keeps its turn while it is on its way", async () => {
  const api = live.apiFor("ana");
  const { send } = api;
  api.send = async (...args) => {
    await new Promise((resolve) => setTimeout(resolve, 20_000));
    return send(...args);
  };
  const ana = tab("ana", api);
  await ana.list.join();
  const sent = ana.list.send("photo");
  await wait(20_100);
  await sent;
  expect(live.server.stillWriting).toBeGreaterThanOrEqual(9);
  const said = live.server.stillWriting;
  await wait(10_000);
  expect(live.server.stillWriting).toBe(said);

  // One that is refused does not take that from the next one.
  live.refuse = new HqServerError("No", 403);
  const refused = ana.list.send("bad").catch((err: Error) => err.message);
  await wait(20_100);
  expect(await refused).toBe("No");
  live.refuse = null;
  const before = live.server.stillWriting;
  void ana.list.send("photo");
  await wait(20_100);
  expect(live.server.stillWriting).toBeGreaterThanOrEqual(before + 9);
});
