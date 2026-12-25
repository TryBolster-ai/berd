import { openUrl } from "@tauri-apps/plugin-opener";
import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  getOrCreateTerminalSession,
  stopTerminalSession,
  type TerminalLinkPress,
} from "./terminalSessionManager";

const mocks = vi.hoisted(() => ({
  pressIn: undefined as
    | ((event: MouseEvent, address: string) => void)
    | undefined,
}));

vi.mock("@xterm/xterm", () => ({
  Terminal: class {
    cols = 80;
    rows = 24;
    options = {};
    dispose() {}
    loadAddon() {}
    onData() {
      return { dispose() {} };
    }
  },
}));
vi.mock("@xterm/addon-fit", () => ({ FitAddon: class {} }));
vi.mock("@xterm/addon-web-links", () => ({
  WebLinksAddon: class {
    constructor(press: typeof mocks.pressIn) {
      mocks.pressIn = press;
    }
  },
}));
vi.mock("../api/terminal", () => ({
  startTerminal: () => new Promise(() => {}),
  stopTerminal: async () => {},
  resizeTerminal: async () => {},
  writeTerminal: async () => {},
}));

const PAGE = "http://localhost:5173/";

const show = (pressLink?: TerminalLinkPress) =>
  getOrCreateTerminalSession({
    key: "s1:tab",
    cwd: "/work",
    labels: { startFailed: "", stopped: "", exitedWithSignal: () => "" },
    pressLink,
    theme: {},
    fontFamily: "monospace",
  });

function press() {
  const event = new MouseEvent("mouseup", { metaKey: true, cancelable: true });
  mocks.pressIn?.(event, PAGE);
  expect(event.defaultPrevented).toBe(true);
  return event;
}

beforeEach(() => {
  stopTerminalSession("s1:tab");
  vi.mocked(openUrl).mockReset().mockResolvedValue(undefined);
});

describe("an address in the terminal", () => {
  it("is left to whoever deals with links around it, with the keys held", () => {
    const pressLink = vi.fn(() => true);
    show(pressLink);
    const event = press();

    expect(pressLink).toHaveBeenCalledExactlyOnceWith(PAGE, event);
    expect(openUrl).not.toHaveBeenCalled();
  });

  it("opens in the browser when that says no", () => {
    show(() => false);
    press();
    expect(openUrl).toHaveBeenCalledExactlyOnceWith(PAGE);
  });

  it("opens in the browser when nobody deals with links", () => {
    show();
    press();
    expect(openUrl).toHaveBeenCalledExactlyOnceWith(PAGE);
  });

  it("goes by where the terminal is shown now, not where it was begun", () => {
    const first = vi.fn(() => true);
    show(first);
    const now = vi.fn(() => true);
    show(now);
    press();

    expect(now).toHaveBeenCalledOnce();
    expect(first).not.toHaveBeenCalled();
  });
});
