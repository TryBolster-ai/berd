import { toast } from "sonner";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { useBolsterHqStore } from "../../store/useBolsterHqStore";
import { fileEntries } from "../drive/fileEntries";
import { listenForKeys } from "../editors/office/keys";
import { tooLarge } from "../editors/office/limits";
import { followPhone } from "../editors/office/phone";
import type { OfficeSession } from "../editors/office/session";
import { hasPdf, printFile, savePdf } from "../pdfCopy";
import { useOpenFile } from "../screen/useOpenFile";
import type { FileVersion, HqFile } from "../types";

const file = {
  id: "file-1",
  title: "Costs",
  kind: "sheet",
  ext: "xlsx",
  size: 1_000,
} as HqFile;
const PDF = new Blob(["%PDF-1.7"], { type: "application/pdf" });

beforeEach(() => {
  URL.createObjectURL = vi.fn(() => "blob:pages");
  URL.revokeObjectURL = vi.fn();
});
afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  vi.useRealTimers();
  useOpenFile.setState({ fileId: null, editor: {} });
  document.body.replaceChildren();
});

const opened = (pdf?: () => Promise<Blob>) =>
  useOpenFile.setState({ fileId: file.id, editor: { pdf } });

test("only a file that is on screen can become a PDF", async () => {
  expect(hasPdf(file)).toBe(false);
  await expect(savePdf(file)).rejects.toThrow("Open the file first.");
  opened(async () => PDF);
  expect(hasPdf(file)).toBe(true);
  expect(hasPdf({ ...file, id: "file-2" })).toBe(false);
});

test("the menu of a file on screen makes a PDF of it and prints it, for readers too", () => {
  const labels = () =>
    fileEntries([{ ...file, role: "viewer" }]).flatMap((e) =>
      e === "line" ? [] : [e.label],
    );
  expect(labels()).not.toContain("Print");
  useBolsterHqStore.setState({ view: "file", activeFileId: file.id });
  opened(async () => PDF);
  expect(labels()).toEqual(
    expect.arrayContaining(["Download", "Download as PDF", "Print"]),
  );
  // In the list of files it is not on screen, whatever was open before.
  useBolsterHqStore.setState({ activeFileId: null });
  expect(labels()).not.toContain("Download as PDF");
});

test("a PDF has the name of the file", async () => {
  opened(async () => PDF);
  let name = "";
  vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(function (
    this: HTMLAnchorElement,
  ) {
    name = this.download;
  });
  await savePdf(file);
  expect(name).toBe("Costs.pdf");
});

test("printing opens the pages, and tidies up much later", async () => {
  vi.useFakeTimers();
  opened(async () => PDF);
  await printFile(file);
  const frame = document.querySelector("iframe");
  expect(frame?.src).toBe("blob:pages");
  vi.advanceTimersByTime(60_000);
  expect(document.querySelector("iframe")).not.toBeNull();
  vi.advanceTimersByTime(60 * 60_000);
  expect(document.querySelector("iframe")).toBeNull();
  expect(URL.revokeObjectURL).toHaveBeenCalledWith("blob:pages");
});

test("many pages take a while, and pressing the key again prints them once", async () => {
  vi.useFakeTimers();
  const said = vi.spyOn(toast, "loading");
  let isMade = (_: Blob) => {};
  opened(
    () =>
      new Promise((resolve) => {
        isMade = resolve;
      }),
  );
  const first = printFile(file);
  const second = printFile(file);
  vi.advanceTimersByTime(500);
  expect(said).not.toHaveBeenCalled();
  vi.advanceTimersByTime(500);
  expect(said).toHaveBeenCalledTimes(1);
  isMade(PDF);
  await Promise.all([first, second]);
  expect(document.querySelectorAll("iframe")).toHaveLength(1);
});

test("the keys for a comment and for printing work outside the editor", () => {
  const commentHere = vi.fn();
  const pdf = vi.fn(async () => PDF);
  opened(pdf);
  const stop = listenForKeys(file, { commentHere } as unknown as OfficeSession);
  const press = (init: KeyboardEventInit) => {
    const event = new KeyboardEvent("keydown", { cancelable: true, ...init });
    window.dispatchEvent(event);
    return event.defaultPrevented;
  };
  // What a Mac makes of Alt and M.
  expect(press({ key: "µ", code: "KeyM", metaKey: true, altKey: true })).toBe(
    true,
  );
  expect(commentHere).toHaveBeenCalledOnce();
  expect(press({ key: "p", code: "KeyP", ctrlKey: true })).toBe(true);
  expect(pdf).toHaveBeenCalledOnce();
  expect(press({ key: "p", code: "KeyP" })).toBe(false);
  expect(press({ key: "m", code: "KeyM", metaKey: true })).toBe(false);
  stop();
  expect(press({ key: "p", code: "KeyP", ctrlKey: true })).toBe(false);
});

test("a file that would bring down the tab is refused in words", () => {
  const sized = (size: number, kind = "sheet") => ({ ...file, kind, size });
  expect(tooLarge(sized(49_000_000) as HqFile, null)).toBeNull();
  expect(tooLarge(sized(100_000_000) as HqFile, null)).toContain("100 MB");
  expect(tooLarge(sized(60_000_000, "slides") as HqFile, null)).toBeNull();
  // An earlier version has a size of its own.
  const version = { size: 90_000_000 } as FileVersion;
  expect(tooLarge(file, version)).toContain("90 MB");
});

test("a phone is told now, and a window when it gets small", () => {
  const query = Object.assign(new EventTarget(), { matches: false });
  vi.stubGlobal("matchMedia", () => query);
  const heard: boolean[] = [];
  const stop = followPhone((on) => heard.push(on));
  query.matches = true;
  query.dispatchEvent(new Event("change"));
  stop();
  query.dispatchEvent(new Event("change"));
  expect(heard).toEqual([false, true]);
});
