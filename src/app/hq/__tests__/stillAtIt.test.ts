import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { HqServerError } from "@/features/bolster-hq/platform/bridge";
import { useChatStore } from "@/features/chat/stores/chatStore";
import { usePermissionQuestionStore } from "@/features/chat/stores/permissionQuestionStore";
import { keepWork, type LocalWork, useLocalWork, workOn } from "../localWork";
import { useParcels } from "../sendWork";
import { sayStillAtIt } from "../stillAtIt";

const { codeStep, stopSession } = vi.hoisted(() => ({
  codeStep: vi.fn(),
  stopSession: vi.fn(async () => true),
}));
vi.mock("@/features/bolster-hq/products/useProducts", () => ({
  productApi: { codeStep },
}));
vi.mock("@/features/chat/lib/stopSession", () => ({ stopSession }));

const work: LocalWork = {
  productId: "boats",
  claim: "mine",
  repo: "harbour/app",
  repoFolder: "/repos/app",
  folder: "/repos/app-worktrees/tide",
  branch: "hq/boats/tide",
  sessionId: "s1",
  harness: "claude-acp",
};
const agentIs = (state: "thinking" | "streaming" | "idle", id = "s1") =>
  useChatStore.getState().setChatState(id, state);
const said = () => codeStep.mock.calls.map(([, { text }]) => text);
const onLost = vi.fn();
let stop = () => {};

beforeEach(() => {
  vi.useFakeTimers();
  vi.clearAllMocks();
  codeStep.mockResolvedValue(undefined);
  useChatStore.setState({ sessionStateById: {} });
  usePermissionQuestionStore.setState({ questionsBySessionId: {} });
  useParcels.setState({}, true);
  useLocalWork.setState({ work: {} });
  keepWork("c1", work);
  stop = sayStillAtIt(onLost);
});
afterEach(() => {
  stop();
  vi.useRealTimers();
});

it("tells the others only that it works, waits or stopped", () => {
  agentIs("thinking");
  agentIs("streaming");
  usePermissionQuestionStore.setState({
    questionsBySessionId: { s1: [{ id: "q", request: {}, respond() {} }] },
  } as never);
  usePermissionQuestionStore.setState({ questionsBySessionId: {} });
  agentIs("idle");
  expect(said()).toEqual([
    "Working on it",
    "Waiting for an answer",
    "Working on it",
    "Stopped for now",
  ]);
  expect(codeStep).toHaveBeenCalledWith("c1", {
    claim: "mine",
    text: "Working on it",
  });
});

it("says it again every two minutes, and not after it stopped", () => {
  agentIs("thinking");
  vi.advanceTimersByTime(4 * 60_000);
  expect(said()).toHaveLength(3);
  agentIs("idle");
  vi.advanceTimersByTime(10 * 60_000);
  expect(said()).toHaveLength(4);
});

it("says nothing of work that was only opened, or of classic chats", () => {
  agentIs("idle");
  agentIs("thinking", "a chat of classic Berd");
  vi.advanceTimersByTime(10 * 60_000);
  expect(codeStep).not.toHaveBeenCalled();
});

it.each([
  "taken_over",
  "dropped",
  "stopped",
])("stops the agent when the change is %s, and keeps the folder", async (code) => {
  codeStep.mockRejectedValue(new HqServerError("Cole went on", 409, code));
  agentIs("thinking");
  await vi.advanceTimersByTimeAsync(0);
  expect(stopSession).toHaveBeenCalledWith("s1");
  expect(workOn("c1")).toEqual({ ...work, claim: "" });
  expect(onLost).toHaveBeenCalledExactlyOnceWith("c1", work, "Cole went on");
});

it.each([
  "sent",
  "merged",
])("lets the agent go on when the change was %s, and says no more", async (code) => {
  codeStep.mockRejectedValue(new HqServerError("It was sent", 409, code));
  agentIs("thinking");
  await vi.advanceTimersByTimeAsync(10 * 60_000);
  expect(codeStep).toHaveBeenCalledOnce();
  expect(stopSession).not.toHaveBeenCalled();
  expect(onLost).not.toHaveBeenCalled();
});

it("goes on when there is no connection, and says it the next time", async () => {
  codeStep.mockRejectedValueOnce(new Error("No connection"));
  agentIs("thinking");
  await vi.advanceTimersByTimeAsync(2 * 60_000);
  expect(said()).toEqual(["Working on it", "Working on it"]);
  expect(stopSession).not.toHaveBeenCalled();
});

it("says that it stopped once there is a connection again, and only once", async () => {
  agentIs("thinking");
  codeStep.mockRejectedValueOnce(new Error("No connection"));
  agentIs("idle");
  await vi.advanceTimersByTimeAsync(0);
  // Not with everything that happens in some chat, or it would ask all the time.
  agentIs("thinking", "a chat of classic Berd");
  expect(said()).toEqual(["Working on it", "Stopped for now"]);
  await vi.advanceTimersByTimeAsync(10 * 60_000);
  expect(said()).toEqual([
    "Working on it",
    "Stopped for now",
    "Stopped for now",
  ]);
});

it("is quiet while the change is being sent, which the server hears anyway", () => {
  useParcels.setState({ c1: { step: "sending" } });
  agentIs("thinking");
  expect(codeStep).not.toHaveBeenCalled();
});
