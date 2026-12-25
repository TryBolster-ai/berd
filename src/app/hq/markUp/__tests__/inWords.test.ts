import { describe, expect, it } from "vitest";
import type { Mark } from "@/features/bolster-hq/markup/marks";
import { markUpInWords } from "../inWords";

const size = { width: 900, height: 600 };
const box = (x: number, y: number, says?: string): Mark => ({
  kind: "box",
  box: { x: x - 10, y: y - 10, width: 20, height: 20 },
  scale: 1,
  says,
});
const words = (...marks: Mark[]) =>
  markUpInWords("localhost:5173/settings", marks, size).split("\n");

describe("what goes into the message", () => {
  it("numbers each mark, with its place and its comment", () => {
    expect(
      words(
        box(100, 100, "this button should be green"),
        {
          kind: "note",
          at: { x: 450, y: 300 },
          text: "too much room",
          scale: 1,
        },
        {
          kind: "pen",
          points: [
            { x: 700, y: 500 },
            { x: 880, y: 580 },
          ],
          scale: 1,
        },
      ),
    ).toEqual([
      "On the picture of localhost:5173/settings:",
      "1. Box near the top left: this button should be green",
      "2. Point in the middle: too much room",
      "3. Line near the bottom right",
    ]);
  });

  it("has a word for every part of the picture", () => {
    const places = [100, 300, 500].flatMap((y) =>
      [100, 450, 800].map((x) => words(box(x, y))[1].replace("1. Box ", "")),
    );
    expect(places).toEqual([
      "near the top left",
      "near the top",
      "near the top right",
      "near the left",
      "in the middle",
      "near the right",
      "near the bottom left",
      "near the bottom",
      "near the bottom right",
    ]);
  });

  it("is only the first line without a mark, for the person to go on from", () => {
    expect(words()).toEqual(["On the picture of localhost:5173/settings:"]);
  });
});
