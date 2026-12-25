import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Ink } from "@/features/bolster-hq/markup/drawMarks";
import type { Mark } from "@/features/bolster-hq/markup/marks";
import { drawMarkUp } from "../drawMarkUp";

/* The test page has no canvas. This one only remembers what was written on it and gives
   files of the sizes a test wants. How it looks is checked by eye. */
const written: string[] = [];
const made = { width: 0, height: 0 };
let sizeOf: Record<string, number>;

const ctx = new Proxy({} as Record<string, unknown>, {
  get: (kept, name: string) =>
    kept[name] ??
    ((text: unknown) => {
      if (name === "fillText") written.push(String(text));
    }),
});

beforeEach(() => {
  written.length = 0;
  sizeOf = { "image/png": 10, "image/jpeg": 5 };
  vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue(
    ctx as never,
  );
  vi.spyOn(HTMLCanvasElement.prototype, "toBlob").mockImplementation(function (
    this: HTMLCanvasElement,
    done,
    type = "image/png",
  ) {
    Object.assign(made, { width: this.width, height: this.height });
    done(new Blob([new Uint8Array(sizeOf[type])], { type }));
  });
});
afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

const picture = (width: number, height: number) => {
  vi.stubGlobal("createImageBitmap", async () => ({
    width,
    height,
    close: () => {},
  }));
  return new Blob(["x"], { type: "image/png" });
};
const marks: Mark[] = [
  {
    kind: "box",
    box: { x: 0, y: 0, width: 90, height: 90 },
    scale: 2,
    says: "private words",
  },
  { kind: "note", at: { x: 50, y: 50 }, text: "more words", scale: 2 },
];

describe("the picture for the message", () => {
  it("has the numbers on it and none of the comments", async () => {
    await drawMarkUp(picture(800, 600), marks, {} as Ink);
    expect(written).toEqual(["1", "2"]);
  });

  it("is a PNG, never larger than the picture was and at most 2,000 px", async () => {
    const file = await drawMarkUp(picture(800, 600), marks, {} as Ink);
    expect([file.name, file.type]).toEqual(["mark-up.png", "image/png"]);
    expect(made).toEqual({ width: 800, height: 600 });
    await drawMarkUp(picture(1500, 4000), marks, {} as Ink);
    expect(made).toEqual({ width: 750, height: 2000 });
  });

  it("becomes a JPEG above 2 MB", async () => {
    sizeOf["image/png"] = 2 * 1024 * 1024 + 1;
    const file = await drawMarkUp(picture(800, 600), marks, {} as Ink);
    expect([file.name, file.type]).toEqual(["mark-up.jpg", "image/jpeg"]);
  });
});
