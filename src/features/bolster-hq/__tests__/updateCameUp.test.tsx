import { act, render, screen, waitFor } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { BolsterHqApp } from "../BolsterHqApp";
import { createSeedWorkspace } from "../seedData";

const SERVER = "https://server.test";
const cameUp = vi.hoisted(() => vi.fn());
vi.mock("../updates/appRelease", async (original) => ({
  ...(await original<object>()),
  reportScreensCameUp: cameUp,
}));
/* Someone who used HQ here before sees this device's copy at once. */
vi.mock("../storage/idbCache", async (original) => {
  const { createSeedWorkspace: seed } = await import("../seedData");
  const copy = { ...seed(), controlPlaneUrl: "https://server.test" };
  return {
    ...(await original<object>()),
    readSyncWarmSnapshot: () => copy,
    loadCachedSnapshot: async () => copy,
  };
});
afterEach(() => vi.unstubAllGlobals());

it("counts a release as working only with the server's data on screen", async () => {
  let answer = () => {};
  const waiting = new Promise<void>((done) => {
    answer = done;
  });
  const asked = vi.fn(async (url: string) => {
    await waiting;
    return url === `${SERVER}/api/v1/workspace`
      ? Response.json({ workspace: createSeedWorkspace() })
      : new Response(null, { status: 404 });
  });
  vi.stubGlobal("fetch", asked);
  render(<BolsterHqApp />);
  expect(screen.getByText("Bolster HQ")).toBeInTheDocument();
  await waitFor(() =>
    expect(asked.mock.calls.flat()).toContain(`${SERVER}/api/v1/workspace`),
  );
  expect(cameUp).not.toHaveBeenCalled();
  await act(async () => answer());
  await waitFor(() => expect(cameUp).toHaveBeenCalledOnce());
});
