import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { emitRealtime } from "../platform/realtime";
import { useBolsterHqStore } from "../store/useBolsterHqStore";
import {
  connectGovernance,
  useGovernanceStore,
} from "../store/useGovernanceStore";

/* What waits for someone, "Needs you". */

const item = {
  id: "ny_1",
  originAgentId: "coo",
  ownerId: "mo",
  ownerName: "Mo",
  escalationPath: [],
  category: "external" as const,
  kind: "Approval gate",
  scope: "#general",
  toolName: "send_email",
  appName: "HQ",
  title: "Send it",
  meta: "",
  financial: false,
  status: "pending" as const,
  createdAt: "2026-12-31T10:00:00.000Z",
};

const server = vi.hoisted(() => ({
  refuse: false,
  pending: [] as unknown[],
}));
vi.mock("../platform/bridge", async (original) => ({
  ...(await original<typeof import("../platform/bridge")>()),
  callHqServer: async (method: string, path: string) => {
    if (server.refuse && method !== "GET")
      throw new Error("Only an admin can approve payments");
    if (path.endsWith("/governance"))
      return {
        policy: {},
        grants: [],
        brainSync: { enabledApps: [], websites: [] },
        needsYou: { pending: server.pending, handled: [] },
        mcpEndpoint: "",
      };
    return {};
  },
}));

const start = useGovernanceStore.getState();
let stop = () => {};
beforeEach(async () => {
  server.refuse = false;
  server.pending = [];
  await useBolsterHqStore.getState().resetWorkspaceData();
  useGovernanceStore.setState(start, true);
});
afterEach(() => stop());

describe("Needs you", () => {
  it("shows invented items in the demo workspace, and never in a real one", async () => {
    stop = connectGovernance();
    await useGovernanceStore.getState().refresh();
    expect(useGovernanceStore.getState().pending).not.toEqual([]);

    const [someone] = useBolsterHqStore.getState().people;
    useBolsterHqStore.setState({
      people: [{ ...someone, id: "mo", name: "Mo", reportsTo: null }],
    });
    expect(useGovernanceStore.getState()).toMatchObject({
      pending: [],
      handled: [],
    });
    await useGovernanceStore.getState().refresh();
    expect(useGovernanceStore.getState().pending).toEqual([]);
  });

  it("comes up on its own, also what was asked while the connection was gone", async () => {
    const [someone] = useBolsterHqStore.getState().people;
    useBolsterHqStore.setState({
      people: [{ ...someone, id: "mo", name: "Mo", reportsTo: null }],
    });
    stop = connectGovernance();
    for (const event of ["needs_you_updated", "connected"] as const) {
      server.pending = [];
      await useGovernanceStore.getState().refresh();
      server.pending = [item];
      emitRealtime(event, "{}");
      await vi.waitFor(() =>
        expect(useGovernanceStore.getState().pending).toEqual([item]),
      );
    }
  });

  it("puts back what the server does not let someone approve", async () => {
    server.refuse = true;
    useGovernanceStore.setState({ pending: [item], handled: [] });
    await useGovernanceStore.getState().decideEscalation("ny_1", "approve");
    expect(useGovernanceStore.getState()).toMatchObject({
      pending: [item],
      handled: [],
    });
  });
});
