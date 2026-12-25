import { renderHook } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { useSessionHost } from "../useSessionHost";

const mocks = vi.hoisted(() => ({
  useSessionWindowTracking: vi.fn(),
  useWorkspaceAttachmentSync: vi.fn(),
  usePendingSessionWorkspaceActivationDrain: vi.fn(),
}));

vi.mock("../useSessionWindowTracking", () => mocks);
vi.mock("../useWorkspaceAttachmentSync", () => mocks);
vi.mock(
  "@/features/berdctl/bridge/usePendingSessionWorkspaceActivationDrain",
  () => mocks,
);

describe("useSessionHost", () => {
  beforeEach(() => vi.clearAllMocks());

  it("does for the window of one chat what that window always did", () => {
    renderHook(() => useSessionHost("chat"));
    expect(mocks.useSessionWindowTracking).toHaveBeenCalledWith();
    expect(mocks.useWorkspaceAttachmentSync).toHaveBeenCalledWith();
    expect(
      mocks.usePendingSessionWorkspaceActivationDrain,
    ).toHaveBeenCalledWith({ allowWindowed: true, sessionId: "chat" });
  });

  it("keeps its hands off chats with a window of their own when it hosts all", () => {
    renderHook(() => useSessionHost());
    expect(
      mocks.usePendingSessionWorkspaceActivationDrain,
    ).toHaveBeenCalledWith({ allowWindowed: false, sessionId: undefined });
  });
});
