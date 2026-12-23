import { beforeEach, expect, test, vi } from "vitest";
import type { OfficeSession } from "../editors/office/session";
import type { FileVersion, HqFile } from "../types";

/** What happens to the editors of a file, in order. */
let deeds: string[] = [];
let count = 0;
vi.mock("../editors/office/session", () => ({
  createSession: ({
    version,
    after,
  }: {
    version: FileVersion | null;
    after?: Promise<void>;
  }): Partial<OfficeSession> => {
    const name = `${version ? "version" : "file"} ${++count}`;
    const does = (deed: string) => async () =>
      void deeds.push(`${name} ${deed}`);
    void after?.then(does("starts"));
    return {
      isLive: !version,
      readOnly: false,
      stage: {
        follow: () => {},
        hide: () => {},
      } as unknown as OfficeSession["stage"],
      showSaving: () => {},
      flush: does("is saved"),
      retire: does("leaves the list"),
      saveRest: does("keeps the rest"),
      finish: does("finishes"),
      leaveList: async () => {
        deeds.push(`${name} says goodbye`);
        return { others: [] };
      },
      end: () => void deeds.push(`${name} ends`),
    };
  },
}));
const { flushFile, showFile } = await import("../editors/office/openFiles");
const { useOpenFile } = await import("../screen/useOpenFile");

const file = { id: "file-1", kind: "document" } as HqFile;
const place = document.createElement("div");
const soon = () => new Promise((resolve) => setTimeout(resolve, 150));

beforeEach(async () => {
  useOpenFile.setState({ fileId: null });
  await soon();
  deeds = [];
  count = 0;
  useOpenFile.setState({ fileId: file.id });
});

test("when a right changes, the old editor hands over before the new one starts", async () => {
  const mine = showFile({ file, version: null, readOnly: false }, place);
  await soon();
  deeds = [];
  const theirs = showFile({ file, version: null, readOnly: true }, place);
  mine.hide();
  await soon();
  expect(deeds.slice(0, 2).sort()).toEqual([
    "file 1 keeps the rest",
    "file 1 leaves the list",
  ]);
  expect(deeds).toContain("file 2 starts");
  expect(deeds.indexOf("file 2 starts")).toBeGreaterThan(
    deeds.indexOf("file 1 leaves the list"),
  );
  expect(deeds).toContain("file 1 ends");
  expect(deeds).not.toContain("file 1 says goodbye");
  // The right comes back: that is a new editor again.
  const again = showFile({ file, version: null, readOnly: false }, place);
  expect(again.session).not.toBe(mine.session);
  theirs.hide();
  again.hide();
});

test("an earlier version leaves the file itself open behind it", async () => {
  const now = showFile({ file, version: null, readOnly: false }, place);
  const old = { id: "ver-1" } as FileVersion;
  now.hide();
  const then = showFile({ file, version: old, readOnly: false }, place);
  await soon();
  expect(deeds).not.toContain("file 1 finishes");
  // Restoring from here has to find the last words in the history.
  await flushFile(file.id);
  expect(deeds).toContain("file 1 is saved");
  then.hide();
  const back = showFile({ file, version: null, readOnly: false }, place);
  expect(back.session).toBe(now.session);
  await soon();
  expect(deeds).toContain("version 2 ends");
  back.hide();
});

test("somebody who goes elsewhere leaves when everything is saved", async () => {
  const shown = showFile({ file, version: null, readOnly: false }, place);
  shown.hide();
  useOpenFile.setState({ fileId: null });
  await soon();
  expect(deeds.filter((deed) => !deed.endsWith("starts"))).toEqual([
    "file 1 finishes",
    "file 1 ends",
    "file 1 says goodbye",
  ]);
});
