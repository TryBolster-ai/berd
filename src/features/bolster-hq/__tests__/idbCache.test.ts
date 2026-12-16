import { beforeEach, describe, expect, it } from "vitest";
import { createSeedWorkspace } from "../seedData";
import {
  clearIdbCache,
  loadCachedSnapshot,
  loadOutboxQueue,
  putOutboxMutation,
  readSyncWarmSnapshot,
  removeOutboxMutation,
  saveCachedSnapshot,
} from "../storage/idbCache";
import type { OutboxMutation } from "../types";

describe("Bolster HQ local-first IDB cache & outbox", () => {
  beforeEach(async () => {
    window.localStorage.clear();
    await clearIdbCache();
  });

  it("persists snapshots for instant synchronous warm start and async hydration", async () => {
    const seed = createSeedWorkspace();
    seed.theme = "light";
    seed.controlPlaneUrl = "https://hq.bolster.ai";

    await saveCachedSnapshot(seed);

    const warm = readSyncWarmSnapshot();
    expect(warm?.theme).toBe("light");
    expect(warm?.controlPlaneUrl).toBe("https://hq.bolster.ai");

    const loaded = await loadCachedSnapshot();
    expect(loaded?.theme).toBe("light");
    expect(loaded?.channels.length).toBe(seed.channels.length);
  });

  it("maintains strict FIFO ordering for queued offline mutations", async () => {
    const first: OutboxMutation = {
      id: "m-1",
      kind: "chat_message",
      createdAt: "2026-12-16T08:00:01.000Z",
      status: "queued",
      attempts: 0,
      payload: { text: "First offline message" },
    };
    const second: OutboxMutation = {
      id: "m-2",
      kind: "brain_remember",
      createdAt: "2026-12-16T08:00:02.000Z",
      status: "queued",
      attempts: 0,
      payload: { title: "Second offline decision" },
    };

    // Insert out of order to verify chronological FIFO sorting
    await putOutboxMutation(second);
    await putOutboxMutation(first);

    const queued = await loadOutboxQueue();
    expect(queued.map((m) => m.id)).toEqual(["m-1", "m-2"]);

    await removeOutboxMutation("m-1");
    const afterRemove = await loadOutboxQueue();
    expect(afterRemove.map((m) => m.id)).toEqual(["m-2"]);
  });
});
