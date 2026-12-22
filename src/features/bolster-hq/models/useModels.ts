import { toast } from "sonner";
import { create } from "zustand";
import { callHqServer } from "../platform/bridge";
import { onRealtime } from "../platform/realtime";
import { useBolsterHqStore } from "../store/useBolsterHqStore";
import type { ModelSettings } from "./types";

const call = (method: string, path: string, body?: unknown) =>
  callHqServer<ModelSettings>(
    method,
    `/api/v1/ai/models${path}`,
    body,
    useBolsterHqStore.getState().controlPlaneUrl,
  );

export const useModels = create<ModelSettings>(() => ({
  providers: [],
  agents: {},
}));

export const modelApi = {
  load: async () => useModels.setState(await call("GET", "")),
  /** Asks every provider again now, instead of waiting for the daily check. */
  refresh: async () => useModels.setState(await call("POST", "/refresh")),
  /** Picks a model for an agent, or for a provider when no agent is given. A null
      model goes back to HQ's pick. */
  choose: async (choice: {
    provider?: string;
    model: string | null;
    agentId?: string;
  }) => useModels.setState(await call("PUT", "/choice", choice)),
};

/* Models change without anyone here doing it: one can be retired at any time. The
   toast is for that. Settings keeps saying so for people who were away. */
export function connectModels() {
  return onRealtime("models_changed", ({ replaced }) => {
    if (replaced)
      toast.warning(
        "An AI model HQ used is no longer available, so another took over. See AI subscriptions and Agents in Settings.",
      );
    // Only a screen that has loaded them needs them kept current.
    if (useModels.getState().providers.length > 0)
      void modelApi.load().catch(() => {});
  });
}
