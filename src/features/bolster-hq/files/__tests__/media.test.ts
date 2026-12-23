import { expect, test, vi } from "vitest";
import { addressFor } from "../editors/media/address";
import {
  type Camera,
  fitScale,
  keepInFrame,
  placeIn,
  zoomTo,
} from "../editors/media/camera";
import { spotOf, timeIn, timeText } from "../editors/media/time";

const frame = { width: 1_000, height: 800 };
const photo = { width: 4_000, height: 2_000 };
const at = (more: Partial<Camera> = {}): Camera => ({
  scale: 1,
  x: 0,
  y: 0,
  turns: 0,
  ...more,
});

test("a large picture is made to fit, a small one is not blown up", () => {
  expect(fitScale(photo, frame) * photo.width).toBeLessThan(frame.width);
  expect(fitScale({ width: 40, height: 40 }, frame)).toBe(1);
  // Drawings made of lines are.
  expect(fitScale({ width: 40, height: 40 }, frame, 0, true)).toBeGreaterThan(
    1,
  );
  // On its side its height has to fit in the width.
  expect(fitScale(photo, { width: 500, height: 5_000 }, 1)).toBeCloseTo(
    452 / 2_000,
  );
});

test("zooming keeps what is under the pointer where it is", () => {
  const pointer = { x: 120, y: -80 };
  const before = at({ scale: 0.5, x: 30, y: 10 });
  const after = zoomTo(before, 1.7, pointer, 0.2);
  const under = (c: Camera) => placeIn(photo, c, pointer);
  expect(under(after)?.x).toBeCloseTo(under(before)?.x ?? 0);
  expect(under(after)?.y).toBeCloseTo(under(before)?.y ?? 0);
});

test("zooming ends at a size where the picture can still be found", () => {
  expect(zoomTo(at(), 9_999, { x: 0, y: 0 }, 0.2).scale).toBe(32);
  expect(zoomTo(at(), 0, { x: 0, y: 0 }, 0.2).scale).toBeCloseTo(0.05);
});

test("a picture cannot be pushed out of its frame", () => {
  const far = keepInFrame(at({ x: 99_999, y: -99_999 }), photo, frame);
  expect(far.x).toBe((4_000 - 1_000) / 2 + 24);
  const small = { width: 100, height: 100 };
  expect(keepInFrame(at({ x: 50, y: 50 }), small, frame)).toEqual(at());
});

test("a spot is the same part of the picture when the view is turned", () => {
  // Turned to the right, the top left corner is at the top right.
  const corner = placeIn(photo, at({ turns: 1 }), { x: 999, y: -1_999 });
  expect(corner?.x).toBeCloseTo(0, 2);
  expect(corner?.y).toBeCloseTo(0, 2);
  expect(placeIn(photo, at(), { x: 2_001, y: 0 })).toBeNull();
});

test("moments are written as in a player", () => {
  expect(timeText(65.9)).toBe("1:05");
  expect(timeText(3_725)).toBe("1:02:05");
  expect(timeIn(spotOf(65.9))).toBe(65);
  expect(timeIn("line=65")).toBeNull();
  expect(timeIn(null)).toBeNull();
});

test("an SVG gets an address that is not HQ's own, where its scripts reach nothing", async () => {
  const create = vi.fn(() => "blob:hq");
  const revoke = vi.fn();
  // The test browser has neither.
  Object.assign(URL, { createObjectURL: create, revokeObjectURL: revoke });
  const svg = await addressFor(new Blob(["<svg/>"]), "image/svg+xml");
  expect(svg.url).toBe(`data:image/svg+xml;base64,${btoa("<svg/>")}`);
  expect(create).not.toHaveBeenCalled();
  const photo = await addressFor(new Blob(["x"]), "image/jpeg");
  expect(photo.url).toBe("blob:hq");
  photo.release();
  expect(revoke).toHaveBeenCalledWith("blob:hq");
});
