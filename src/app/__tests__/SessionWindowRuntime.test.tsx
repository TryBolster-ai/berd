import { QueryClient } from "@tanstack/react-query";
import { act, render, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { SessionWindowRuntime } from "@/app/SessionWindowRuntime";
import { requestOpenSettings } from "@/features/settings/lib/settingsEvents";

const mocks = vi.hoisted(() => ({
  emitTo: vi.fn(async (_window: string, _event: string, _sent: unknown) => {}),
  main: { show: vi.fn(async () => {}), setFocus: vi.fn(async () => {}) },
}));

vi.mock("@tauri-apps/api/event", () => ({
  emitTo: mocks.emitTo,
  listen: vi.fn(async () => () => {}),
}));
vi.mock("@tauri-apps/api/window", () => ({
  Window: {
    getByLabel: async (label: string) => (label === "main" ? mocks.main : null),
  },
}));

const chatWindow = () =>
  render(
    <SessionWindowRuntime queryClient={new QueryClient()} sessionId="chat">
      The chat
    </SessionWindowRuntime>,
  );

describe("settings that a chat in a window of its own asks for", () => {
  beforeEach(() => vi.clearAllMocks());

  it("open in the main window, which comes to the front", async () => {
    chatWindow();
    act(() => requestOpenSettings("providers"));
    await waitFor(() => expect(mocks.main.setFocus).toHaveBeenCalledOnce());
    expect(mocks.main.show).toHaveBeenCalledOnce();
    expect(mocks.emitTo).toHaveBeenCalledExactlyOnceWith(
      "main",
      "open-settings-in-main-window",
      { section: "providers" },
    );
  });

  it("do not take the main window back to the chat, which is open here", async () => {
    chatWindow();
    act(() =>
      requestOpenSettings("voice", {
        returnTarget: { type: "voice-setup", sessionId: "chat" },
      }),
    );
    await waitFor(() => expect(mocks.emitTo).toHaveBeenCalledOnce());
    expect(mocks.emitTo.mock.lastCall?.[2]).toEqual({ section: "voice" });
  });

  it("are nobody's business any more once the window is gone", () => {
    chatWindow().unmount();
    requestOpenSettings("providers");
    expect(mocks.emitTo).not.toHaveBeenCalled();
  });
});
