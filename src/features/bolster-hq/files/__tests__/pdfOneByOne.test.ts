import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { createOneByOne } from "../editors/pdf/oneByOne";

beforeEach(() => void vi.useFakeTimers());
afterEach(() => void vi.useRealTimers());
const wait = (ms: number) => vi.advanceTimersByTimeAsync(ms);

test("the next thing starts when the one before is done", async () => {
  const did: string[] = [];
  const { next, settled } = createOneByOne(
    () => false,
    () => false,
  );
  void next(async () => {
    await new Promise((resolve) => setTimeout(resolve, 50));
    did.push("open");
  });
  void next(async () => void did.push("join"));
  await wait(0);
  expect(did).toEqual([]);
  await wait(50);
  await settled();
  expect(did).toEqual(["open", "join"]);
});

test("what did not work is tried again when that can help, and until it is over", async () => {
  let isOver = false;
  let canHelp = true;
  const work = vi.fn(async () => {
    throw new Error("offline");
  });
  const { next } = createOneByOne(
    () => isOver,
    () => canHelp,
  );
  await next(work);
  await wait(3_000);
  expect(work).toHaveBeenCalledTimes(2);
  canHelp = false;
  await wait(60_000);
  expect(work).toHaveBeenCalledTimes(3);
  canHelp = true;
  await next(work);
  isOver = true;
  await wait(60_000);
  expect(work).toHaveBeenCalledTimes(4);
});
