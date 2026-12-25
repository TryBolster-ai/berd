import { invoke } from "@tauri-apps/api/core";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { formatAcpErrorMessage } from "@/shared/api/acpErrors";
import {
  getTryout,
  hasTryout,
  NotStarted,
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

  const refused = async (why: unknown) => {
    vi.mocked(invoke).mockRejectedValue(why);
    return startTryout("/work").catch((error) => error);
  };

  it("says which case it is when it did not start", async () => {
    const other = await refused({
      message: "Another change is being tried",
      otherFolder: "/other",
      takenUrl: null,
    });
    expect(other).toBeInstanceOf(NotStarted);
    expect(other).toMatchObject({
      message: "Another change is being tried",
      otherFolder: "/other",
      takenUrl: undefined,
    });
    expect(
      await refused({
        message: "Another program",
        otherFolder: null,
        takenUrl: "http://127.0.0.1:1540/",
      }),
    ).toMatchObject({ takenUrl: "http://127.0.0.1:1540/" });
  });

  it("takes the plain sentence of an older app as it is", async () => {
    const error = await refused("Another program uses it");
    expect(error).toBeInstanceOf(NotStarted);
    expect(error).toMatchObject({
      message: "Another program uses it",
      otherFolder: undefined,
      takenUrl: undefined,
    });
  });

  it("says it so that older screens find their sentence", async () => {
    // Those read whatever came with this.
    expect(
      formatAcpErrorMessage({ message: "No", otherFolder: "/x" }, "Something"),
    ).toBe("No");
  });
});
