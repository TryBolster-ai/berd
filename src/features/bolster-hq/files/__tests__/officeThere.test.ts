import { afterEach, expect, test, vi } from "vitest";
import * as bridge from "../../platform/bridge";
import { newEntries } from "../drive/NewMenu";
import { findOffice, useOffice } from "../editors/office/hasOffice";
import { createStage } from "../editors/office/stage";

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  useOffice.setState({ isThere: true });
});

const offered = () =>
  newEntries({ parentId: null } as Parameters<typeof newEntries>[0]).flatMap(
    (entry) =>
      entry && typeof entry === "object" && "label" in entry
        ? [entry.label]
        : [],
  );

test("a new document is only offered when it can be written in", async () => {
  const server = vi.spyOn(bridge, "callHqServer");
  expect(offered()).toContain("Spreadsheet");
  server.mockResolvedValue({ address: null });
  await findOffice();
  expect(offered()).toContain("Page");
  for (const label of ["Document", "Spreadsheet", "Slides"])
    expect(offered()).not.toContain(label);
  // It may be there after a release.
  server.mockResolvedValue({ address: "https://office.test" });
  await findOffice();
  expect(offered()).toContain("Document");
});

test("nobody waits long for an address that never answers", async () => {
  vi.useFakeTimers();
  const stage = createStage("Plan");
  const loading = stage.load("about:blank#never").then(
    () => "loaded",
    (err: Error) => err.message,
  );
  const frame = document.querySelector("iframe") as HTMLIFrameElement;
  // As when a firewall drops what the browser sends.
  frame.addEventListener("load", (e) => e.stopImmediatePropagation(), true);
  await vi.advanceTimersByTimeAsync(21_000);
  expect(await loading).toBe("The editor could not be reached.");
  expect(document.querySelector("iframe")).toBeNull();
  stage.remove();
});
