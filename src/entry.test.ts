import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const berd = vi.fn(() => ({}));
const hq = vi.fn(() => ({}));

async function open(address: string) {
  vi.resetModules();
  vi.clearAllMocks();
  // Set again each time, because a mocked module is only made once.
  vi.doMock("./main", berd);
  vi.doMock("@/app/web/HqWeb", hq);
  window.history.replaceState({}, "", address);
  document.body.innerHTML = '<div id="root"></div>';
  await import("./entry");
  await vi.waitFor(() =>
    expect(berd.mock.calls.length + hq.mock.calls.length).toBe(1),
  );
  return hq.mock.calls.length > 0 ? "hq" : "berd";
}

describe("which app loads", () => {
  beforeEach(() => localStorage.clear());

  afterEach(() => {
    Reflect.deleteProperty(window, "__TAURI_INTERNALS__");
  });

  it("is only HQ in a browser, with its mark while it downloads", async () => {
    expect(await open("/?mode=hq")).toBe("hq");
    expect(document.getElementById("root")?.dataset.opening).toBe("");
  });

  it("is all of Berd in the desktop app, which HQ is a part of", async () => {
    Object.assign(window, { __TAURI_INTERNALS__: {} });
    expect(await open("/?mode=hq")).toBe("berd");
  });

  it("is Berd for its own windows, and for whoever switched to it", async () => {
    expect(await open("/?mode=hq&sessionKey=abc")).toBe("berd");
    localStorage.setItem("bolster-hq:shell-mode", "classic");
    expect(await open("/")).toBe("berd");
  });

  it("is HQ for a link to a file, also after switching to Berd", async () => {
    localStorage.setItem("bolster-hq:shell-mode", "classic");
    expect(await open("/#file=abc")).toBe("hq");
  });
});
