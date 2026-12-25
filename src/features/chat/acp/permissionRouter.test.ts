import type { RequestPermissionRequest } from "@agentclientprotocol/sdk";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { usePermissionModeStore } from "@/features/chat/stores/permissionModeStore";
import { usePermissionQuestionStore } from "@/features/chat/stores/permissionQuestionStore";
import { useSecurityConfirmationStore } from "@/features/security/stores/securityConfirmationStore";
import { routePermissionRequest } from "./permissionRouter";

const build = vi.hoisted(() => ({ securityMl: false }));

vi.mock("@/shared/profile/buildProfile", async (importOriginal) => ({
  ...(await importOriginal<object>()),
  getBuildFeatureState: () => build,
}));
vi.mock("@/features/security/lib/inferExplanation", () => ({
  alertLacksExplanation: () => false,
  extractConfidence: () => null,
}));

let calls = 0;

function request(sessionId: string, text?: string): RequestPermissionRequest {
  calls += 1;
  return {
    sessionId,
    toolCall: {
      toolCallId: `call-${calls}`,
      title: "Run command · ls",
      rawInput: { command: "ls" },
      content: text
        ? [{ type: "content", content: { type: "text", text } }]
        : undefined,
    },
    options: [
      { optionId: "always", name: "Always", kind: "allow_always" },
      { optionId: "once", name: "Once", kind: "allow_once" },
      { optionId: "no", name: "No", kind: "reject_once" },
    ],
  };
}

const ALERT = "🔒 Security Alert\nThis looks dangerous.";

describe("who answers an agent", () => {
  beforeEach(() => {
    build.securityMl = false;
    localStorage.clear();
    usePermissionModeStore.setState({
      chosenBySessionId: { asking: "ask", loud: "auto" },
    });
    usePermissionQuestionStore.setState({ questionsBySessionId: {} });
    useSecurityConfirmationStore.setState({ pendingBySessionId: {} });
  });

  it.each([
    "classic",
    "loud",
  ])("says yes at once in the chat %s, which does not ask, as Berd always did", async (sessionId) => {
    await expect(routePermissionRequest(request(sessionId))).resolves.toEqual({
      outcome: { outcome: "selected", optionId: "always" },
    });
    expect(usePermissionQuestionStore.getState().questionsBySessionId).toEqual(
      {},
    );
  });

  it("says yes once in such a chat of a build that looks for alerts, as before", async () => {
    build.securityMl = true;
    await expect(routePermissionRequest(request("classic"))).resolves.toEqual({
      outcome: { outcome: "selected", optionId: "once" },
    });
  });

  it.each([
    true,
    false,
  ])("leaves it to the person in a chat that is set to ask (alerts: %s)", async (securityMl) => {
    build.securityMl = securityMl;
    const asked = request("asking");
    const answer = routePermissionRequest(asked);
    await vi.waitFor(() =>
      expect(
        usePermissionQuestionStore.getState().questionsBySessionId.asking,
      ).toHaveLength(1),
    );
    usePermissionQuestionStore.getState().answer(asked, "no");
    await expect(answer).resolves.toEqual({
      outcome: { outcome: "selected", optionId: "no" },
    });
  });

  it.each([
    "classic",
    "asking",
  ])("gives an alert to its own panel in the chat %s", (sessionId) => {
    build.securityMl = true;
    void routePermissionRequest(request(sessionId, ALERT));
    expect(
      useSecurityConfirmationStore.getState().pendingBySessionId[sessionId],
    ).toHaveLength(1);
    expect(usePermissionQuestionStore.getState().questionsBySessionId).toEqual(
      {},
    );
  });

  it("still asks about an alert when the build has no panel for it", async () => {
    void routePermissionRequest(request("asking", ALERT));
    await vi.waitFor(() =>
      expect(
        usePermissionQuestionStore.getState().questionsBySessionId.asking,
      ).toHaveLength(1),
    );
  });
});
