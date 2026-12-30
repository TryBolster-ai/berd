/* Live server events for features that keep their own state. The main store owns
   the one connection and passes these on, so a feature never opens another. */
export type RealtimeEvent =
  /** Connected, also again: whatever happened during a break was missed. */
  | "connected"
  /** This person may see more or less than before. */
  | "workspace_refresh"
  | "list_changed"
  | "workflow_changed"
  | "mod_changed"
  | "product_changed"
  | "marketing_changed"
  | "social_changed"
  | "stuff_changed"
  | "models_changed"
  | "apps_changed"
  | "file_changed"
  | "file_update"
  | "file_live"
  | "file_presence"
  | "file_comments"
  | "file_chat"
  | "file_notice"
  | "needs_you_updated"
  | "governance_updated"
  | "browser_session_updated";

export const REALTIME_EVENTS: RealtimeEvent[] = [
  "connected",
  "workspace_refresh",
  "list_changed",
  "workflow_changed",
  "mod_changed",
  "product_changed",
  "marketing_changed",
  "social_changed",
  "stuff_changed",
  "models_changed",
  "apps_changed",
  "file_changed",
  "file_update",
  "file_live",
  "file_presence",
  "file_comments",
  "file_chat",
  "file_notice",
  "needs_you_updated",
  "governance_updated",
  "browser_session_updated",
];

type Listener = (data: Record<string, unknown>) => void;

const listeners = new Map<RealtimeEvent, Set<Listener>>();

export function onRealtime(event: RealtimeEvent, listener: Listener) {
  const set = listeners.get(event) ?? new Set();
  listeners.set(event, set.add(listener));
  return () => {
    set.delete(listener);
  };
}

export function emitRealtime(event: RealtimeEvent, raw: string) {
  let data: Record<string, unknown>;
  try {
    data = JSON.parse(raw);
  } catch {
    return;
  }
  for (const listener of listeners.get(event) ?? []) listener(data);
}
