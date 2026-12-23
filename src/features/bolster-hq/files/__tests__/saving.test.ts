import { toast } from "sonner";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { HqServerError } from "../../platform/bridge";
import { emitRealtime } from "../../platform/realtime";
import { fileApi } from "../api";
import { showNothingToSave } from "../editors/saveState";
import { createSaver, type Saver } from "../editors/saving";
import { openFileActions, useOpenFile } from "../screen/useOpenFile";
import type { HqFile } from "../types";
import { useFiles } from "../useFiles";

const file = { id: "f1", title: "Plan", ext: "txt", kind: "text", rev: 3 };
const at = (rev: number, more = {}) => ({ ...file, rev, ...more }) as HqFile;

/* What is in each blob. The test browser can only read one with timers, which are
   not real here. */
const texts = new WeakMap<object, string>();
const blob = (text: string) => {
  const made = new Blob([text]);
  texts.set(made, text);
  return made;
};

vi.mock("../editors/sameBytes", () => ({
  sameBytes: async (a: Blob, b: Blob) => texts.get(a) === texts.get(b),
}));

/** A server that keeps one file, and refuses a save made from an older one. */
function fakeServer() {
  const server = { rev: 3, saved: [] as string[], copies: [] as string[] };
  vi.spyOn(fileApi, "save").mockImplementation(async (id, bytes, { rev }) => {
    const text = texts.get(bytes) ?? "";
    if (id !== "f1") {
      server.copies.push(text);
      return at(2, { id, title: "Plan (my version)" });
    }
    if (rev !== null && rev !== server.rev)
      throw new HqServerError("Someone else saved this file since", 409);
    server.saved.push(text);
    server.rev += 1;
    return at(server.rev);
  });
  vi.spyOn(fileApi, "get").mockImplementation(async () => at(server.rev));
  vi.spyOn(fileApi, "copy").mockImplementation(async () => at(1, { id: "f2" }));
  return server;
}

const opened: Saver[] = [];
function open(text = "one") {
  const screen = { text };
  const onConflict = vi.fn();
  const onNewer = vi.fn();
  const saver = createSaver({
    file: at(3),
    read: () => blob(screen.text),
    onConflict,
    onNewer,
    pauseMs: 100,
    longestMs: 1_000,
  });
  opened.push(saver);
  const type = (now: string) => {
    screen.text = now;
    saver.changed();
  };
  return { saver, type, onConflict, onNewer };
}

const wait = (ms: number) => vi.advanceTimersByTimeAsync(ms);

beforeEach(() => {
  vi.useFakeTimers();
  openFileActions.reset("f1");
  useFiles.setState({ files: {} });
});
afterEach(() => {
  // With nothing waiting, so that they do not go on into the next test.
  for (const saver of opened.splice(0)) {
    saver.loaded(99);
    void saver.close();
  }
  vi.useRealTimers();
});

test("saves once they pause, from the save it was made from", async () => {
  const server = fakeServer();
  const { type } = open();
  type("a");
  await wait(60);
  type("ab");
  await wait(60);
  expect(server.saved).toEqual([]);
  expect(useOpenFile.getState().save).toBe("saving");
  await wait(60);
  expect(server.saved).toEqual(["ab"]);
  expect(useOpenFile.getState().save).toBe("saved");
  type("abc");
  await wait(100);
  expect(server.saved).toEqual(["ab", "abc"]);
});

test("saves someone who never pauses", async () => {
  const server = fakeServer();
  const { type } = open();
  for (let i = 0; i < 25; i += 1) {
    type(`${i}`);
    await wait(50);
  }
  expect(server.saved.length).toBe(1);
});

test("what changes during a save goes with the next, never two at once", async () => {
  const server = fakeServer();
  const real = vi.mocked(fileApi.save).getMockImplementation();
  let now = 0;
  let most = 0;
  vi.mocked(fileApi.save).mockImplementation(async (...args) => {
    now += 1;
    most = Math.max(most, now);
    await new Promise((r) => setTimeout(r, 500));
    now -= 1;
    return real?.(...args) as Promise<HqFile>;
  });
  const { type } = open();
  type("a");
  await wait(150);
  type("ab");
  await wait(300);
  type("abc");
  await wait(2_000);
  expect(server.saved.at(-1)).toBe("abc");
  expect(most).toBe(1);
});

test("news of its own save is not someone else's", async () => {
  fakeServer();
  const { saver, type, onNewer, onConflict } = open();
  type("a");
  // The event can come before the answer to the save.
  const saving = saver.flush();
  saver.heard(4);
  await saving;
  saver.heard(4);
  expect(onNewer).not.toHaveBeenCalled();
  expect(onConflict).not.toHaveBeenCalled();
});

test("someone else's save is loaded when nothing is waiting", async () => {
  fakeServer();
  const { saver, onNewer, onConflict } = open();
  saver.heard(4);
  expect(onNewer).toHaveBeenCalledOnce();
  expect(onConflict).not.toHaveBeenCalled();
});

test("asks when both changed it, and keeps mine as a copy", async () => {
  const server = fakeServer();
  const { saver, type, onNewer, onConflict } = open();
  type("mine");
  server.rev = 5;
  await wait(100);
  expect(onConflict).toHaveBeenCalledOnce();
  expect(useOpenFile.getState().problem).toBe("Someone else changed this file");
  type("mine too");
  await expect(saver.flush()).rejects.toThrow("Someone else changed");
  // Asked again after the next change, when they closed the question.
  await wait(100);
  expect(onConflict).toHaveBeenCalledTimes(2);
  await saver.keepAsCopy();
  expect(server.copies).toEqual(["mine too"]);
  expect(server.saved).toEqual([]);
  expect(onNewer).toHaveBeenCalledOnce();
  saver.loaded(5);
  type("on theirs");
  await wait(100);
  expect(server.saved).toEqual(["on theirs"]);
});

test("mine on top goes in as an upload, so theirs keeps its own entry", async () => {
  const server = fakeServer();
  const { saver, type } = open();
  type("mine");
  server.rev = 5;
  await wait(100);
  await saver.putOnTop();
  expect(server.saved).toEqual(["mine"]);
  expect(vi.mocked(fileApi.save).mock.lastCall?.[2]).toEqual({
    rev: null,
    upload: true,
  });
  type("more");
  await wait(100);
  expect(server.saved).toEqual(["mine", "more"]);
});

test("a choice that fails leaves everything as it was", async () => {
  const server = fakeServer();
  const { saver, type } = open();
  type("mine");
  server.rev = 5;
  await wait(100);
  vi.mocked(fileApi.copy).mockRejectedValueOnce(new Error("offline"));
  await expect(saver.keepAsCopy()).rejects.toThrow("offline");
  expect(saver.isWaiting()).toBe(true);
  await saver.keepAsCopy();
  expect(server.copies).toEqual(["mine"]);
});

test("tries again when HQ cannot be reached, and at once when it is back", async () => {
  const server = fakeServer();
  vi.mocked(fileApi.save).mockRejectedValueOnce(
    new Error("The HQ server could not be reached"),
  );
  const { type } = open();
  type("a");
  await wait(100);
  expect(useOpenFile.getState()).toMatchObject({
    save: "failed",
    problem: "Not saved yet. The HQ server could not be reached",
  });
  emitRealtime("connected", "{}");
  await wait(0);
  expect(server.saved).toEqual(["a"]);
  expect(useOpenFile.getState().save).toBe("saved");
});

test("keeps trying while a new version of HQ starts, less and less often", async () => {
  const server = fakeServer();
  const starting = new HqServerError("The HQ server could not do that", 502);
  const save = vi.mocked(fileApi.save);
  for (let i = 0; i < 3; i += 1) save.mockRejectedValueOnce(starting);
  const { type, onConflict } = open();
  type("a");
  await wait(100);
  expect(useOpenFile.getState().problem).toBe(
    "Not saved yet. The HQ server could not do that",
  );
  await wait(3_000);
  expect(save).toHaveBeenCalledTimes(2);
  await wait(4_400);
  expect(save).toHaveBeenCalledTimes(2);
  await wait(100 + 6_750);
  expect(server.saved).toEqual(["a"]);
  expect(useOpenFile.getState().save).toBe("saved");
  expect(onConflict).not.toHaveBeenCalled();
});

test("an editor that cannot save clears what the one before it said", async () => {
  fakeServer();
  const { type } = open();
  type("a");
  expect(useOpenFile.getState().save).toBe("saving");
  showNothingToSave("another file");
  expect(useOpenFile.getState().save).toBe("saving");
  showNothingToSave("f1");
  expect(useOpenFile.getState().save).toBe("saved");
});

test("a file in the trash is refused, not a conflict", async () => {
  fakeServer();
  vi.mocked(fileApi.save).mockRejectedValue(
    new HqServerError("It is in the trash", 409),
  );
  const { type, onConflict } = open();
  type("a");
  await wait(20_000);
  expect(onConflict).not.toHaveBeenCalled();
  expect(fileApi.save).toHaveBeenCalledOnce();
  expect(useOpenFile.getState().problem).toBe("Not saved. It is in the trash");
});

test("closing the file saves what is on screen then, and goes on when offline", async () => {
  const server = fakeServer();
  vi.mocked(fileApi.save).mockRejectedValueOnce(new Error("offline"));
  const { saver, type } = open();
  type("last words");
  const closing = saver.close();
  // Nothing can be read any more.
  type("");
  await wait(10_000);
  await closing;
  expect(server.saved).toEqual(["last words"]);
});

test("closing during a conflict keeps mine as a copy without asking", async () => {
  const server = fakeServer();
  const { saver, type, onConflict } = open();
  type("mine");
  server.rev = 9;
  await saver.close();
  expect(server.copies).toEqual(["mine"]);
  expect(server.saved).toEqual([]);
  expect(onConflict).not.toHaveBeenCalled();
});

test("the browser asks before it closes the tab only when something is waiting", async () => {
  fakeServer();
  const { saver, type } = open();
  const leave = () => {
    const e = new Event("beforeunload", { cancelable: true });
    window.dispatchEvent(e);
    return e.defaultPrevented;
  };
  expect(leave()).toBe(false);
  type("a");
  expect(leave()).toBe(true);
  await wait(0);
  expect(leave()).toBe(false);
  await saver.close();
});

test("when the last bytes cannot be read, the person is told instead of waiting", async () => {
  fakeServer();
  const said = vi.spyOn(toast, "error").mockReturnValue("");
  let isGone = false;
  const saver = createSaver({
    file: at(3),
    read: () => {
      if (isGone) throw new Error("It is not open any more");
      return blob("a");
    },
    onConflict: () => {},
  });
  saver.changed();
  isGone = true;
  await saver.close();
  expect(said).toHaveBeenCalledExactlyOnceWith(
    "Plan could not be saved",
    expect.objectContaining({ description: "It is not open any more" }),
  );
  expect(fileApi.save).not.toHaveBeenCalled();
});

test("a save whose answer got lost is not somebody else's", async () => {
  const server = fakeServer();
  const real = vi.mocked(fileApi.save).getMockImplementation();
  vi.mocked(fileApi.save).mockImplementationOnce(async (...args) => {
    await real?.(...args);
    throw new Error("Failed to fetch");
  });
  vi.spyOn(fileApi, "bytes").mockImplementation(async () =>
    blob(server.saved.at(-1) ?? ""),
  );
  const { type, onConflict } = open();
  type("a");
  await wait(150);
  type("ab");
  await wait(20_000);
  expect(onConflict).not.toHaveBeenCalled();
  expect(server.saved).toEqual(["a", "ab"]);
  expect(useOpenFile.getState().save).toBe("saved");
});
