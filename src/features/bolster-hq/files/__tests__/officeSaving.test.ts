import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { fileApi } from "../api";
import type { OfficeFrame, WhatToWrite } from "../editors/office/conversation";
import type { LiveList } from "../editors/office/list";
import { createOfficeSaver } from "../editors/office/saver";
import { openFileActions, useOpenFile } from "../screen/useOpenFile";
import type { HqFile } from "../types";

const file = {
  id: "f1",
  title: "Plan",
  ext: "docx",
  kind: "document",
  rev: 3,
} as HqFile;

function setUp() {
  const list = {
    unsent: false,
    unwritten: false,
    over: false,
    files: [] as number[],
    fails: false,
  };
  const asked: WhatToWrite[] = [];
  const saver = createOfficeSaver({
    file,
    list: {
      isUnsent: () => list.unsent,
      isUnwritten: () => list.unwritten,
      isOver: () => list.over,
      async putFile(seq: number) {
        if (list.fails) throw new Error("Refused");
        list.files.push(seq);
      },
    } as unknown as LiveList,
    frame: {
      ask: async (_say: string, what: WhatToWrite) => {
        asked.push(what);
        return { bytes: new Uint8Array([1]), ext: "docx", seq: 7 };
      },
    } as unknown as OfficeFrame,
  });
  return { list, asked, saver };
}
const shown = () => useOpenFile.getState().save;

beforeEach(() => openFileActions.reset("f1"));
afterEach(() => {
  openFileActions.reset(null);
  vi.restoreAllMocks();
});

test("it says saved only once the server has everything", () => {
  const { list, saver } = setUp();
  saver.show();
  expect(shown()).toBe("saved");
  saver.typing(true);
  expect(shown()).toBe("saving");
  list.unsent = true;
  saver.typing(false);
  expect(shown()).toBe("saving");
  saver.reachable(false);
  expect(shown()).toBe("failed");
  list.unsent = false;
  saver.reachable(true);
  expect(shown()).toBe("saved");
});

test("a file that could not be written is tried again and never called saved", async () => {
  const { list, saver } = setUp();
  list.fails = true;
  await expect(saver.write()).rejects.toThrow();
  expect(shown()).toBe("failed");
  list.fails = false;
  await saver.write();
  expect(shown()).toBe("saved");
});

test("before a download it takes what is being typed as well", async () => {
  const { list, asked, saver } = setUp();
  await saver.flush();
  expect(asked).toEqual([]);
  saver.typing(true);
  await saver.flush();
  expect(asked).toEqual(["typed"]);
  saver.typing(false);
  list.unwritten = true;
  await saver.flush();
  expect(list.files).toEqual([7, 7]);
});

test("being asked twice at once writes one file", async () => {
  const { asked, saver } = setUp();
  await Promise.all([saver.write(), saver.write()]);
  expect(asked).toEqual(["listed"]);
});

test("what came too late becomes a copy and leaves the file alone", async () => {
  const { asked, saver } = setUp();
  await saver.rescue();
  expect(asked).toEqual([]);

  const copy = { ...file, id: "f2", title: "Plan (my version)" };
  vi.spyOn(fileApi, "copy").mockResolvedValue(copy);
  const save = vi.spyOn(fileApi, "save").mockResolvedValue(copy);
  saver.typing(true);
  await saver.rescue();
  expect(asked).toEqual(["shown"]);
  expect(save.mock.calls.map(([id]) => id)).toEqual(["f2"]);
});
