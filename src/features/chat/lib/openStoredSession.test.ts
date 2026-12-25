import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  type ChatSession,
  useChatSessionStore,
} from "@/features/chat/stores/chatSessionStore";
import { openStoredSession } from "./openStoredSession";

const mocks = vi.hoisted(() => ({ acpGetSessionInfo: vi.fn() }));

vi.mock("@/shared/api/acp", () => ({
  acpGetSessionInfo: (...args: unknown[]) => mocks.acpGetSessionInfo(...args),
}));

const ids = () => useChatSessionStore.getState().sessions.map(({ id }) => id);

describe("openStoredSession", () => {
  beforeEach(() => {
    mocks.acpGetSessionInfo.mockReset();
    mocks.acpGetSessionInfo.mockResolvedValue({
      sessionId: "old",
      title: "An old chat",
      updatedAt: "2026-01-01T00:00:00.000Z",
      messageCount: 3,
    });
    useChatSessionStore.setState({
      sessions: [
        {
          id: "new",
          title: "A new chat",
          createdAt: "2026-02-01T00:00:00.000Z",
          updatedAt: "2026-02-01T00:00:00.000Z",
          messageCount: 1,
        },
      ] satisfies ChatSession[],
    });
  });

  it("finds a chat that is too old for the list, and puts it there", async () => {
    await expect(openStoredSession("old")).resolves.toMatchObject({
      id: "old",
      title: "An old chat",
    });
    expect(ids().sort()).toEqual(["new", "old"]);
  });

  it("leaves the list alone when it only has to look", async () => {
    await expect(
      openStoredSession("old", { updateStore: false }),
    ).resolves.toMatchObject({ id: "old" });
    expect(ids()).toEqual(["new"]);
  });

  it("passes on what goose says when the chat is gone", async () => {
    const error = Object.assign(new Error("not found"), { code: -32002 });
    mocks.acpGetSessionInfo.mockRejectedValue(error);
    await expect(openStoredSession("gone")).rejects.toBe(error);
    expect(ids()).toEqual(["new"]);
  });
});
