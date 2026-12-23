import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { HqServerError } from "../../platform/bridge";
import { emitRealtime } from "../../platform/realtime";
import { fileApi } from "../api";
import type { HqFile } from "../types";
import { connectFiles, useFiles } from "../useFiles";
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

  it("catches up when the connection is back", async () => {
    onServer.set("b", fileWith({ id: "b", title: "New" }));
    window.dispatchEvent(new Event("online"));
    await settled();
    expect(titles()).toEqual(["First", "New"]);
  });
});
