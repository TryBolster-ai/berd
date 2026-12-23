import { act, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { fileApi } from "../api";
import { usePlayAddress } from "../editors/media/usePlayAddress";
import { fileWith } from "./driveFiles";

const film = fileWith({ id: "film", kind: "video", rev: 1 });
let given: number;
beforeEach(() => {
  vi.useFakeTimers();
  given = 0;
  vi.spyOn(fileApi, "playAddress").mockImplementation(async () => {
    given += 1;
    return `address ${given}`;
  });
});
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});
const wait = (ms = 0) =>
  act(async () => void (await vi.advanceTimersByTimeAsync(ms)));
const open = async () => {
  const hook = renderHook(({ file }) => usePlayAddress(file, null), {
    initialProps: { file: film },
  });
  await wait();
  return hook;
};

it("asks for a new address when the old one ended", async () => {
  const { result } = await open();
  await wait(60_000);
  act(() => result.current.failed(false));
  await wait();
  expect(result.current).toMatchObject({ url: "address 2", cannotPlay: false });
});

it("does not go on asking for something the browser cannot play", async () => {
  const { result } = await open();
  act(() => result.current.failed(false));
  await wait(60_000);
  expect(result.current).toMatchObject({ url: "address 1", cannotPlay: true });
});

it("tries again by itself when HQ cannot be reached", async () => {
  vi.mocked(fileApi.playAddress).mockRejectedValueOnce(new Error("Offline"));
  const { result } = await open();
  expect(result.current).toMatchObject({ url: null, problem: "Offline" });
  await wait(5_000);
  expect(result.current).toMatchObject({ url: "address 1", problem: null });
});

it("plays the new one when someone replaced the file", async () => {
  const { result, rerender } = await open();
  rerender({ file: { ...film, rev: 2 } });
  await wait();
  expect(result.current.url).toBe("address 2");
});
