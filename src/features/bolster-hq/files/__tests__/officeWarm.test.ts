import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { inOrder, warmOffice } from "../editors/office/warm";
import { officeAddress } from "../hasOffice";
import { fileWith } from "./driveFiles";

vi.mock("../api", async (original) => ({
  ...(await original<typeof import("../api")>()),
  hasFileServer: () => true,
}));
vi.mock("../hasOffice", async (original) => ({
  ...(await original<typeof import("../hasOffice")>()),
  officeAddress: vi.fn(),
}));

beforeEach(() => {
  vi.useFakeTimers();
});
afterEach(() => {
  vi.useRealTimers();
});

test("all editors are fetched, first those that somebody has files of", () => {
  expect(inOrder({})).toEqual(["document", "sheet", "slides"]);
  const budget = fileWith({ id: "budget", kind: "sheet" });
  expect(inOrder({ budget })).toEqual(["sheet", "document", "slides"]);
  expect(inOrder({ budget: { ...budget, trashed: true } })[0]).toBe("document");
});

test("they are fetched once, and again only when that did not work", async () => {
  const pass = () => vi.advanceTimersByTimeAsync(10_000);
  vi.mocked(officeAddress).mockRejectedValueOnce(new Error("HQ is away"));
  // HQ is often reached twice in a row when it starts.
  warmOffice(() => ({}));
  warmOffice(() => ({}));
  await pass();
  expect(officeAddress).toHaveBeenCalledTimes(1);
  vi.mocked(officeAddress).mockResolvedValue(null);
  warmOffice(() => ({}));
  await pass();
  expect(officeAddress).toHaveBeenCalledTimes(2);
  warmOffice(() => ({}));
  await pass();
  expect(officeAddress).toHaveBeenCalledTimes(2);
});
