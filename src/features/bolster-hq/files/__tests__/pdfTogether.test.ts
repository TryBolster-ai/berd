import type { SyncChange } from "@embedpdf/engine-core";
import type { Viewer } from "@embedpdf/viewer-react";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { HqServerError } from "../../platform/bridge";
import { fileApi } from "../api";
import { createTogether, type Together } from "../editors/pdf/live/together";
import { tabId } from "../screen/presence";
import { openFileActions } from "../screen/useOpenFile";
import { fakeLiveServer } from "./pdfLiveServer";

/* The PDF engine is left out: a note is only its text here, and `mine` stands for
   someone drawing. */
const engine = vi.hoisted(() => ({
  mine: (_note: unknown) => {},
  shown: [] as string[],
  /** The pages were changed, so no notes go in. */
  isStuck: false,
}));
const live = vi.hoisted(() => ({ current: null as unknown }));
vi.mock("@embedpdf/engine-core", () => ({
  stringifySyncChange: (note: string) => note,
}));
vi.mock("../editors/pdf/live/notes", () => ({
  createNotes: ({ onMine }: { onMine: (note: unknown) => void }) => {
    engine.mine = (note) => {
      engine.shown.push(note as string);
      onMine(note);
    };
    return {
      connection: null,
      reopen: () => {
        engine.shown = [];
        engine.isStuck = false;
      },
      take: async (texts: string[]) => {
        if (engine.isStuck) return texts;
        engine.shown.push(...texts);
        return [];
      },
      all: async () => (engine.shown.length ? [engine.shown.join("+")] : []),
      carryOver: async (notes: string[]) => {
        engine.shown.push(...notes);
        return notes;
      },
    };
  },
}));
vi.mock("../editors/pdf/live/liveApi", () => ({
  liveApi: (_file: string, clientId: string) =>
    (live.current as ReturnType<typeof fakeLiveServer>).apiFor(clientId),
}));

const viewer = { tryGet: () => null } as unknown as Viewer;
let now: ReturnType<typeof fakeLiveServer>;
let me: Together;
const heard = { over: 0, started: 0, refused: 0 };
beforeEach(() => {
  now = fakeLiveServer();
  live.current = now;
  engine.shown = [];
  engine.isStuck = false;
  heard.over = 0;
  heard.started = 0;
  heard.refused = 0;
  me = createTogether({
    fileId: "f1",
    read: async () => new Blob(["mine"]),
    onWaiting: () => {},
    onOver: () => {
      heard.over += 1;
    },
    onStarted: () => {
      heard.started += 1;
    },
    onRefused: () => {
      heard.refused += 1;
    },
  });
});
afterEach(() => me.leave());

const draw = (note: string) => engine.mine(note as unknown as SyncChange);
const sent = () =>
  now.server.entries
    .filter((e) => e.kind === "changes" && e.clientId === tabId)
    .flatMap((e) => (e.body as { notes: string[] }).notes);
const fromBen = (note: string) =>
  now.server.add("ben", "changes", { notes: [note], values: {} });

test("who was there first keeps their screen, and the others get all of it", async () => {
  now.server.base = "make";
  draw("before anyone came");
  expect(await me.join(new Blob(["opened"]))).toBeNull();
  await vi.waitFor(() => expect(sent()).toEqual(["before anyone came"]));
  draw("after");
  await vi.waitFor(() => expect(sent()).toContain("after"));
});

test("who comes later opens the shared bytes with everything in them", async () => {
  fromBen("already there");
  const bytes = await me.join(null);
  expect(bytes).toBeInstanceOf(Blob);
  await me.opened(viewer);
  await vi.waitFor(() => expect(engine.shown).toEqual(["already there"]));
  expect(sent()).toEqual([]);
});

test("someone may only look until there is an editor, and is then told", async () => {
  now.server.base = "alone";
  expect(await me.join(null)).toBe("nobody");
  expect(heard.started).toBe(0);
  now.server.tell({ base: "ready" });
  expect(heard.started).toBe(1);
});

test("changed pages do not lose what others wrote on them in the meantime", async () => {
  await me.join(null);
  await me.opened(viewer);
  // This person turns a page. What Ben writes cannot be shown on it any more.
  engine.isStuck = true;
  fromBen("during");
  // The server tells everyone that the file was replaced, before the save answers.
  await me.replace(async () => now.server.replace());
  expect(heard.over).toBe(0);
  await me.join(null);
  await me.opened(viewer);
  await vi.waitFor(() => expect(sent()).toEqual(["during"]));
  expect(engine.shown).toEqual(["during"]);
});

test("what was not sent yet when someone else replaced the file is sent after", async () => {
  await me.join(null);
  await me.opened(viewer);
  // Ben is writing, so this has to wait.
  now.server.writer = "ben";
  draw("waiting");
  now.server.replace();
  expect(heard.over).toBe(1);
  expect(me.isWaiting()).toBe(true);
  await me.join(null);
  await me.opened(viewer);
  await vi.waitFor(() => expect(sent()).toEqual(["waiting"]));
  await vi.waitFor(() => expect(me.isWaiting()).toBe(false));
});

test("a change that is too large to send is still waiting, and says so", async () => {
  await me.join(null);
  await me.opened(viewer);
  now.refuse = new HqServerError("That is too large to send", 413);
  draw("photo");
  await vi.waitFor(() => expect(heard.refused).toBe(1));
  expect(me.isWaiting()).toBe(true);
});

test("closing the PDF sends what waits and then leaves, also when the file stays open", async () => {
  const said: object[] = [];
  vi.spyOn(fileApi, "presence").mockImplementation(async (_id, input) => {
    said.push(input);
    return { others: [] };
  });
  await me.join(null);
  await me.opened(viewer);
  draw("last words");
  // They look at an earlier version, so the others still see them there.
  openFileActions.reset("f1");
  await me.stop();
  expect(sent()).toEqual(["last words"]);
  expect(said).toEqual([
    { clientId: tabId, leaving: true },
    { clientId: tabId },
  ]);
  openFileActions.reset(null);
});

test("someone alone in the PDF has nothing to leave", async () => {
  const presence = vi.spyOn(fileApi, "presence");
  await me.stop();
  expect(presence).not.toHaveBeenCalled();
});
