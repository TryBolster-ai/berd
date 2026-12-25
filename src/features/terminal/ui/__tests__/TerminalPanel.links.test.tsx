import { render } from "@testing-library/react";
import { beforeEach, expect, it, vi } from "vitest";
import { type LinkHost, LinkHostProvider } from "@/shared/ui/LinkHost";
import { getOrCreateTerminalSession } from "../../lib/terminalSessionManager";
import { TerminalPanel } from "../TerminalPanel";

vi.mock("@/shared/theme/ThemeProvider", () => ({
  useTheme: () => ({ resolvedTheme: "light" }),
}));

vi.mock("../../lib/terminalSessionManager", () => ({
  getTerminalSessionStatus: () => "running",
  subscribeTerminalSessionStatus: () => () => {},
  getOrCreateTerminalSession: vi.fn(() => ({
    attach: () => () => {},
    updateLabels: () => {},
  })),
}));

const PAGE = "http://localhost:5173/";
const PLAIN = new MouseEvent("mouseup");

function pressIn(host: LinkHost | null) {
  render(
    <LinkHostProvider host={host}>
      <TerminalPanel sessionKey="s1:tab" cwd="/work" />
    </LinkHostProvider>,
  );
  const given = vi.mocked(getOrCreateTerminalSession).mock.calls.at(-1)?.[0];
  return given?.pressLink?.(PAGE, PLAIN);
}

beforeEach(() => {
  vi.mocked(getOrCreateTerminalSession).mockClear();
});

it("takes an address in the terminal to the host around it", () => {
  const openPage = vi.fn(() => true);
  expect(pressIn({ openPage, openFile: () => false })).toBe(true);
  expect(openPage).toHaveBeenCalledExactlyOnceWith(PAGE);
});

it("leaves it to the terminal without a host", () => {
  expect(pressIn(null)).toBe(false);
});
