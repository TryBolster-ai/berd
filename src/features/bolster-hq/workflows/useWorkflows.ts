import { create } from "zustand";
import { callHqServer } from "../platform/bridge";
import { onRealtime } from "../platform/realtime";
import { useBolsterHqStore } from "../store/useBolsterHqStore";
import type {
  Connection,
  Connector,
  HqList,
  ListField,
  ListItem,
  Workflow,
  WorkflowDefinition,
  WorkflowRun,
} from "./types";

const call = <T>(method: string, path: string, body?: unknown) =>
  callHqServer<T>(
    method,
    `/api/v1/workflows${path}`,
    body,
    useBolsterHqStore.getState().controlPlaneUrl,
  );

interface WorkflowState {
  loaded: boolean;
  workflows: Workflow[];
  lists: HqList[];
  connections: Connection[];
  connectors: Connector[];
  /** Items by list, only for lists someone has opened. */
  items: Record<string, ListItem[]>;
  refresh: () => Promise<void>;
  loadItems: (listId: string) => Promise<void>;
}

/* Workflows and lists live on the server only. They are not cached offline like
   messages are, because running and editing them needs the server anyway. */
export const useWorkflows = create<WorkflowState>((set) => ({
  loaded: false,
  workflows: [],
  lists: [],
  connections: [],
  connectors: [],
  items: {},
  refresh: async () => {
    const data = await call<Omit<WorkflowState, "loaded" | "items">>("GET", "");
    set({
      loaded: true,
      workflows: data.workflows,
      lists: data.lists,
      connections: data.connections,
      connectors: data.connectors,
    });
  },
  loadItems: async (listId) => {
    const { items } = await call<{ items: ListItem[] }>(
      "GET",
      `/lists/${listId}/items`,
    );
    set((s) => ({ items: { ...s.items, [listId]: items } }));
  },
}));

/** Loads workflows and keeps them current. Quiet when signed out or offline. */
export function connectWorkflows() {
  const state = useWorkflows.getState();
  const refresh = () => void state.refresh().catch(() => {});
  refresh();
  const stops = [
    // Also after signing in, before which there was nothing to load.
    onRealtime("connected", refresh),
    onRealtime("workflow_changed", refresh),
    // Lists and workflows of a channel that someone was added to, or left.
    onRealtime("workspace_refresh", refresh),
    onRealtime("list_changed", ({ listId, itemId }) => {
      if (!itemId) refresh();
      if (String(listId) in useWorkflows.getState().items)
        void state.loadItems(String(listId)).catch(() => {});
    }),
  ];
  return () => {
    for (const stop of stops) stop();
  };
}

const refresh = () => useWorkflows.getState().refresh();

export const workflowApi = {
  async save(input: {
    id?: string;
    name: string;
    channelId: string;
    enabled?: boolean;
    definition: WorkflowDefinition;
  }) {
    await call("POST", "/save", input);
    await refresh();
  },
  async remove(id: string) {
    await call("DELETE", `/item/${id}`);
    await refresh();
  },
  runs: async (id: string) =>
    (await call<{ runs: WorkflowRun[] }>("GET", `/item/${id}/runs`)).runs,
  resume: (runId: string) => call("POST", `/runs/${runId}`),
  submitForm: (id: string, values: Record<string, string>) =>
    call("POST", `/item/${id}/submit`, { values }),

  async createConnection(input: {
    connectorId: string;
    name: string;
    config: Record<string, string>;
    secret: string;
    webhookSecret: string;
  }) {
    const made = await call<{
      connection: Connection;
      webhookSecret: string | null;
    }>("POST", "/connections", input);
    await refresh();
    return made;
  },
  async removeConnection(id: string) {
    await call("DELETE", `/connections/${id}`);
    await refresh();
  },

  async addBugTracker(input: {
    channelId: string;
    connectionId: string;
    repo: string;
  }) {
    const made = await call<{ list: HqList }>(
      "POST",
      "/templates/bug-tracker",
      input,
    );
    await refresh();
    return made.list;
  },
  async createList(input: {
    name: string;
    channelId: string;
    fields: ListField[];
  }) {
    const made = await call<{ list: HqList }>("POST", "/lists", input);
    await refresh();
    return made.list;
  },
  async saveItem(
    listId: string,
    itemId: string | null,
    values: Record<string, string>,
  ) {
    await (itemId
      ? call("PATCH", `/items/${itemId}`, { values })
      : call("POST", `/lists/${listId}/items`, { values }));
    await useWorkflows.getState().loadItems(listId);
  },
  async deleteItem(listId: string, itemId: string) {
    await call("DELETE", `/items/${itemId}`);
    await useWorkflows.getState().loadItems(listId);
  },
};
