import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { HqServerError } from "../../platform/bridge";
import { emitRealtime } from "../../platform/realtime";
import { fileApi } from "../api";
import { dated } from "../freshness";
import type { HqFile } from "../types";
import { connectFiles, fileActions, useFiles } from "../useFiles";
import { fileWith } from "./driveFiles";

vi.mock("../api", async (original) => ({
  ...(await original<typeof import("../api")>()),
  hasFileServer: () => true,
}));

let onServer: Map<string, HqFile>;
let stop: () => void;
const settled = () => vi.advanceTimersByTimeAsync(1_000);
const changed = (fileId: string, tree = false) =>
  emitRealtime("file_changed", JSON.stringify({ fileId, tree }));

beforeEach(async () => {
  vi.useFakeTimers();
  onServer = new Map([["a", fileWith({ id: "a", title: "First" })]]);
  vi.spyOn(fileApi, "notices").mockResolvedValue([]);
  vi.spyOn(fileApi, "list").mockImplementation(async () => [
    ...onServer.values(),
  ]);
  vi.spyOn(fileApi, "get").mockImplementation(async (id) => {
    const file = onServer.get(id);
    if (!file) throw new HqServerError("Not found", 404);
    return file;
  });
  stop = connectFiles();
  await settled();
  vi.mocked(fileApi.list).mockClear();
});
afterEach(() => {
  stop();
  vi.useRealTimers();
  vi.restoreAllMocks();
});
const titles = () =>
  Object.values(useFiles.getState().files).map((f) => f.title);

describe("what others change", () => {
  it("fetches a file that changed, once for changes that follow each other", async () => {
    onServer.set("a", fileWith({ id: "a", title: "Second" }));
    changed("a");
    changed("a");
    await settled();
    expect(titles()).toEqual(["Second"]);
    expect(fileApi.get).toHaveBeenCalledTimes(1);
    expect(fileApi.list).not.toHaveBeenCalled();
  });

  it("fetches the whole list instead of thousands of files one by one", async () => {
    for (let i = 0; i < 2_000; i++) {
      onServer.set(`f${i}`, fileWith({ id: `f${i}` }));
      changed(`f${i}`);
    }
    await settled();
    expect(titles()).toHaveLength(2_001);
    expect(fileApi.get).not.toHaveBeenCalled();
    expect(fileApi.list).toHaveBeenCalledTimes(1);
  });

  it("drops a file that is gone or no longer theirs", async () => {
    onServer.clear();
    changed("a");
    await settled();
    expect(titles()).toEqual([]);
  });

  it("does not miss a file that could not be fetched", async () => {
    onServer.set("b", fileWith({ id: "b", title: "New" }));
    vi.mocked(fileApi.get).mockRejectedValueOnce(new Error("Refused"));
    changed("b");
    await settled();
    expect(titles()).toEqual(["First", "New"]);
  });

  it("asks for the list again when it did not arrive", async () => {
    vi.mocked(fileApi.list)
      .mockRejectedValueOnce(new Error("Refused"))
      .mockRejectedValueOnce(new Error("Refused"));
    onServer.set("b", fileWith({ id: "b", title: "New" }));
    changed("b", true);
    await vi.advanceTimersByTimeAsync(5_000);
    expect(titles()).toEqual(["First", "New"]);
    expect(fileApi.list).toHaveBeenCalledTimes(3);
  });

  it("catches up when the connection is back", async () => {
    onServer.set("b", fileWith({ id: "b", title: "New" }));
    window.dispatchEvent(new Event("online"));
    await settled();
    expect(titles()).toEqual(["First", "New"]);
  });

  /** An answer with the files as they are now, which takes a while to get here. */
  const slowly = <T extends HqFile[] | HqFile>(files: T) =>
    dated(
      new Promise<T>((resolve) => {
        setTimeout(resolve, 500, files);
      }),
    );

  it("does not go back to an older answer that comes last", async () => {
    const mine = fileWith({ id: "a", title: "Mine" });
    onServer.set("a", mine);
    const answer = slowly(mine).then((file) => fileActions.put(file));
    // Someone else changes it right after, and that gets here first.
    onServer.set("a", fileWith({ id: "a", title: "Theirs" }));
    changed("a");
    await vi.advanceTimersByTimeAsync(300);
    expect(titles()).toEqual(["Theirs"]);
    await settled();
    await answer;
    await settled();
    expect(titles()).toEqual(["Theirs"]);
  });

  it("does not take away what was made while the list was on its way", async () => {
    vi.mocked(fileApi.list).mockReturnValueOnce(slowly([...onServer.values()]));
    const refreshed = useFiles.getState().refresh();
    const made = fileWith({ id: "b", title: "Made" });
    onServer.set("b", made);
    fileActions.put(made);
    await vi.advanceTimersByTimeAsync(600);
    await refreshed;
    expect(titles()).toEqual(["First", "Made"]);
  });
});
