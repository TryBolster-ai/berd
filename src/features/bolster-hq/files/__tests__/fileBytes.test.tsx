import { act, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { useBolsterHqStore } from "../../store/useBolsterHqStore";
import { fileApi } from "../api";
import { useFileBytes } from "../editors/useFileBytes";
import { useIsOpenFile } from "../editors/useIsOpenFile";
import type { HqFile } from "../types";

const at = (rev: number) =>
  ({ id: "f1", title: "Plan", ext: "txt", kind: "text", rev }) as HqFile;

beforeEach(() => void vi.useFakeTimers());
afterEach(() => void vi.useRealTimers());
const wait = (ms: number) =>
  act(async () => void (await vi.advanceTimersByTimeAsync(ms)));

/** An editor for which reading the bytes takes 100 ms. */
function open() {
  const shown: string[] = [];
  const hook = renderHook(
    ({ file }) =>
      useFileBytes<string>({
        file,
        version: null,
        readOnly: false,
        open: async () => {
          await new Promise((resolve) => setTimeout(resolve, 100));
          return `save ${file.rev}`;
        },
        show: (text) => void shown.push(text),
        read: () => new Blob(["mine"]),
      }),
    { initialProps: { file: at(1) } },
  );
  return { ...hook, shown };
}

test("what they type while a newer save is on its way is not replaced by it", async () => {
  vi.spyOn(fileApi, "bytes").mockResolvedValue(new Blob([""]));
  const save = vi.spyOn(fileApi, "save").mockResolvedValue(at(3));
  const { result, rerender, shown, unmount } = open();
  await wait(100);
  expect(shown).toEqual(["save 1"]);
  rerender({ file: at(2) });
  await wait(50);
  // The bytes are here, but not read yet.
  act(() => result.current.changed());
  await wait(100);
  expect(shown).toEqual(["save 1"]);
  // Now both have changed it, so they are asked before anything is saved.
  expect(result.current.conflict).not.toBeNull();
  await wait(20_000);
  expect(save).not.toHaveBeenCalled();
  await act(() => result.current.conflict?.putOnTop());
  unmount();
});

test("a file that could not be loaded comes by itself once it can", async () => {
  vi.spyOn(fileApi, "bytes")
    .mockRejectedValueOnce(new Error("The HQ server could not be reached"))
    .mockResolvedValue(new Blob([""]));
  const { result, shown, unmount } = open();
  await wait(0);
  expect(result.current.problem).toBe("The HQ server could not be reached");
  await wait(3_200);
  expect(result.current.problem).toBeNull();
  expect(shown).toEqual(["save 1"]);
  unmount();
});

test("only the file on the file screen counts as open, not a look at another", () => {
  useBolsterHqStore.setState({ view: "file", activeFileId: "page" });
  const isOpen = (id: string) =>
    renderHook(() => useIsOpenFile(id)).result.current;
  expect(isOpen("page")).toBe(true);
  expect(isOpen("picture in the page")).toBe(false);
  useBolsterHqStore.setState({ view: "file", activeFileId: null });
  expect(isOpen("page")).toBe(false);
});
