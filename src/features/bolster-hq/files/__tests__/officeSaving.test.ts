import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { fileApi } from "../api";
import type { OfficeFrame } from "../editors/office/conversation";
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
    typed: false,
    ownUnwritten: false,
    over: false,
    files: [] as number[],
    fails: false,
    away: false,
  };
  const asked: string[] = [];
  const told: string[] = [];
  const saver = createOfficeSaver({
    file,
    list: {
      isUnsent: () => list.unsent,
      isUnwritten: () => list.unwritten,
      isOwnUnwritten: () => list.ownUnwritten,
      isOver: () => list.over,
      async putFile(seq: number) {
        if (list.fails) throw new Error("Refused");
        list.files.push(seq);
      },
    } as unknown as LiveList,
    frame: {
      async ask(say: string, isAll?: boolean) {
        asked.push(isAll ? `${say} all` : say);
        const bytes = new Uint8Array([1]);
        if (say === "handOver") {
          if (list.away) throw new Error("The editor is busy");
          // What the frame had not even said yet.
          if (list.typed) list.unwritten = true;
          list.typed = false;
          return;
        }
        if (say === "exportFile") return { bytes, ext: "docx", seq: 7 };
        return isAll || list.unsent ? bytes : null;
      },
      tell: (say: string, what: unknown) => told.push(`${say} ${what}`),
    } as unknown as OfficeFrame,
  });
  return { list, asked, told, saver };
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
  expect(asked).toEqual(["handOver"]);
  list.typed = true;
  await saver.flush();
  expect(asked).toEqual(["handOver", "handOver", "exportFile"]);
  expect(list.files).toEqual([7]);
});

test("being asked twice at once writes one file", async () => {
  const { asked, saver } = setUp();
  await Promise.all([saver.write(), saver.write()]);
  expect(asked).toEqual(["exportFile"]);
});

test("what came too late becomes a copy and leaves the file alone", async () => {
  const { list, asked, told, saver } = setUp();
  const copy = { ...file, id: "f2", title: "Plan (my version)" };
  vi.spyOn(fileApi, "copy").mockResolvedValue(copy);
  const save = vi.spyOn(fileApi, "save").mockResolvedValue(copy);
  await saver.rescue();
  expect(save).not.toHaveBeenCalled();
  // From here on typing would be for nothing.
  expect(told).toEqual(["setReadOnly true"]);

  list.unsent = true;
  await saver.rescue();
  expect(asked).toEqual(["rescue", "rescue"]);
  expect(save.mock.calls.map(([id]) => id)).toEqual(["f2"]);
});

test("whoever loses their right to edit gets one copy, not one for each who noticed", async () => {
  const { list, saver } = setUp();
  const copy = { ...file, id: "f2", title: "Plan (my version)" };
  const copied = vi.spyOn(fileApi, "copy").mockResolvedValue(copy);
  vi.spyOn(fileApi, "save").mockResolvedValue(copy);
  list.unsent = true;
  await Promise.all([saver.rescue(), saver.rescue()]);
  await saver.rescue();
  expect(copied).toHaveBeenCalledTimes(1);
});

test("what the list had and the file did not is kept when both are replaced", async () => {
  const { list, asked, saver } = setUp();
  const copy = { ...file, id: "f2", title: "Plan (my version)" };
  vi.spyOn(fileApi, "copy").mockResolvedValue(copy);
  const save = vi.spyOn(fileApi, "save").mockResolvedValue(copy);
  await saver.rescue(true);
  expect(save).not.toHaveBeenCalled();
  list.ownUnwritten = true;
  // The list goes on, and the next one who opens the file gets it from there.
  await saver.rescue(false);
  expect(save).not.toHaveBeenCalled();
  await saver.rescue(true);
  expect(asked.at(-1)).toBe("rescue all");
  expect(save.mock.calls.map(([id]) => id)).toEqual(["f2"]);
});

test("an agent hears that something is done when HQ has it, not before", async () => {
  const { list, asked, saver } = setUp();
  list.typed = true;
  expect(await saver.confirmed(["Added a slide"])).toEqual(["Added a slide"]);
  expect(asked).toEqual(["handOver"]);
  expect(list.unwritten).toBe(true);

  list.away = true;
  const said = await saver.confirmed(["Added a slide"]);
  expect(said[0]).toBe("Added a slide");
  expect(said[1]).toMatch(/Do not do it again/);
});
