import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { finishLater, whenFinished } from "../editors/leaving";

beforeEach(() => void vi.useFakeTimers());
afterEach(() => void vi.useRealTimers());

const isDone = async (wait: Promise<void>, ms = 0) => {
  let done = false;
  void wait.then(() => {
    done = true;
  });
  await vi.advanceTimersByTimeAsync(ms);
  return done;
};

test("a file that comes back waits for what is still being saved", async () => {
  let saved = () => {};
  finishLater("a", new Promise<void>((resolve) => (saved = resolve)));
  finishLater("a", Promise.reject(new Error("refused")));
  const back = whenFinished("a");
  expect(await isDone(back)).toBe(false);
  expect(await isDone(whenFinished("b"))).toBe(true);
  saved();
  expect(await isDone(back)).toBe(true);
  expect(await isDone(whenFinished("a"))).toBe(true);
});

test("but not forever", async () => {
  finishLater("c", new Promise(() => {}));
  const back = whenFinished("c");
  expect(await isDone(back, 4_000)).toBe(false);
  expect(await isDone(back, 1_000)).toBe(true);
});
