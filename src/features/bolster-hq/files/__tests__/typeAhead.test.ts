import { expect, it } from "vitest";
import { typeAhead } from "../drive/typeAhead";
import { fileWith } from "./driveFiles";

const files = ["Budget", "Plan", "Pläne", "Plumber", "Zebra"].map((title) =>
  fileWith({ id: title, title }),
);
let clock = 0;
/** Types quickly, after a pause. */
const type = (keys: string, on: string | null = null) => {
  clock += 10_000;
  let at = files.find((f) => f.title === on) ?? null;
  for (const key of keys) {
    clock += 100;
    at = typeAhead(files, at, key, clock) ?? at;
  }
  return at?.title ?? null;
};

it("goes to the file whose name starts with what is typed", () => {
  expect(type("z")).toBe("Zebra");
  expect(type("plu")).toBe("Plumber");
  expect(type("PLAN")).toBe("Plan");
  expect(type("x", "Plan")).toBe("Plan");
});

it("goes on to the next one with the same letter, and round again", () => {
  expect(type("p", "Plan")).toBe("Pläne");
  expect(type("pp", "Plan")).toBe("Plumber");
  expect(type("p", "Plumber")).toBe("Plan");
});
