import { render } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { ChatInputProps } from "@/features/chat/types";
import {
  type ConversationComposerBinding,
  ConversationComposerCapability,
  type ConversationComposerTarget,
} from "./ConversationComposerCapability";

const chatInput = vi.hoisted(() => vi.fn());

vi.mock("@/features/monitors/MonitorStatus", () => ({
  useRunningMonitors: () => ({ data: [] }),
  MonitorStatus: () => null,
}));

vi.mock("@/features/chat/ui/ChatInput", () => ({
  ChatInput: (props: ChatInputProps) => {
    chatInput(props);
    return null;
  },
}));

const open = { blocked: false, securityConfirmationPending: false };

/** The conversation whose additions the box takes, or undefined while it takes none. */
function takesFor({
  target = { kind: "existingSession", sessionId: "s1", admission: open },
  controller = {},
  isHandedOver = false,
}: {
  target?: ConversationComposerTarget;
  controller?: Record<string, unknown>;
  isHandedOver?: boolean;
} = {}) {
  const binding = {
    controller: {
      queue: {},
      tokenState: {},
      skillsEnabled: true,
      ...controller,
    },
    target,
    admissionBlocked:
      target.kind === "existingSession" && target.admission.blocked,
    onSend: vi.fn(),
  } as unknown as ConversationComposerBinding;
  render(
    <ConversationComposerCapability
      binding={binding}
      renderingPolicy={{
        presentation: { surface: "bare", providerColumnMode: "gated" },
        lifecycleConstraints: {
          handoff: { active: isHandedOver, inProgress: isHandedOver },
        },
      }}
    />,
  );
  const props: ChatInputProps = chatInput.mock.lastCall?.[0];
  return props.sessionId;
}

beforeEach(() => {
  chatInput.mockClear();
});

describe("which box takes what other parts of the app add", () => {
  it("is the one of a conversation that can be written in", () => {
    expect(takesFor()).toBe("s1");
    // Sending can wait for something else while the person already writes.
    expect(takesFor({ controller: { workspaceSetupInProgress: true } })).toBe(
      "s1",
    );
  });

  it.each([
    [
      "that can only be read",
      {
        target: {
          kind: "existingSession" as const,
          sessionId: "s1",
          admission: { ...open, blocked: true, readOnlyReason: "Finished" },
        },
      },
    ],
    [
      "that waits for an answer of the person",
      {
        target: {
          kind: "existingSession" as const,
          sessionId: "s1",
          admission: { blocked: true, securityConfirmationPending: true },
        },
      },
    ],
    ["that is being shortened", { controller: { isCompactingContext: true } }],
    ["that is still sliding into place", { isHandedOver: true }],
    [
      "that has not begun",
      { target: { kind: "pendingConversation" as const, sessionId: "s1" } },
    ],
  ])("is not one %s", (_, box) => {
    expect(takesFor(box)).toBeUndefined();
  });
});
