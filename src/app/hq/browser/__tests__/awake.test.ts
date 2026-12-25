import { expect, it } from "vitest";
import { whoSleeps } from "../awake";

const nobody = () => false;

it("lets six stay awake", () => {
  expect(whoSleeps(["1", "2", "3", "4", "5", "6"], nobody)).toEqual([]);
});

it("puts those to sleep that were shown longest ago", () => {
  const eight = ["1", "2", "3", "4", "5", "6", "7", "8"];
  expect(whoSleeps(eight, nobody)).toEqual(["1", "2"]);
});

it("counts Preview and takes it last", () => {
  const seven = ["preview:c1", "2", "3", "4", "5", "6", "7"];
  expect(whoSleeps(seven, nobody)).toEqual(["2"]);
  const previews = ["1", "2", "3", "4", "5", "6", "7"].map(
    (n) => `preview:${n}`,
  );
  expect(whoSleeps(previews, nobody)).toEqual(["preview:1"]);
});

it("never takes one that is on screen", () => {
  const seven = ["1", "2", "3", "4", "5", "6", "7"];
  expect(whoSleeps(seven, (id) => id === "1")).toEqual(["2"]);
});
