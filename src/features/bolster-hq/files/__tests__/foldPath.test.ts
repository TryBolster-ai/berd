import { expect, it } from "vitest";
import { foldPath } from "../ui/FoldedSteps";
import { fileWith } from "./driveFiles";

const path = ["Customers", "Acme", "2026", "Drawings"].map((title) =>
  fileWith({ id: title, title }),
);
const titles = (room: number) => {
  const { folded, shown } = foldPath(path, room);
  return [folded, shown].map((list) => list.map((f) => f.title).join(" "));
};

it("keeps the folders nearest to the file and folds the others away", () => {
  expect(titles(2_000)).toEqual(["", "Customers Acme 2026 Drawings"]);
  expect(titles(320)).toEqual(["Customers Acme", "2026 Drawings"]);
  // The one it is in shows for as long as there is any room at all.
  expect(titles(20)).toEqual(["Customers Acme 2026", "Drawings"]);
  expect(titles(-5)).toEqual(["Customers Acme 2026 Drawings", ""]);
});
