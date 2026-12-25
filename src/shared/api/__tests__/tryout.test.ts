import { invoke } from "@tauri-apps/api/core";
import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  getTryout,
  hasTryout,
  startTryout,
  stopTryout,
} from "@/shared/api/tryout";

vi.mock("@tauri-apps/api/core", () => ({ invoke: vi.fn() }));

describe("tryout API", () => {
  beforeEach(() => vi.clearAllMocks());

  it("names a folder and never what runs in it", async () => {
    vi.mocked(invoke).mockResolvedValue(null);
    await hasTryout("/work");
    await startTryout("/work");
    await getTryout("/work");
    await stopTryout("/work");
    expect(vi.mocked(invoke).mock.calls).toEqual([
      ["has_tryout", { path: "/work" }],
      ["start_tryout", { path: "/work" }],
      ["get_tryout", { path: "/work" }],
      ["stop_tryout", { path: "/work" }],
    ]);
  });
});
