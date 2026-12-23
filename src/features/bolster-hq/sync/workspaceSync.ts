import { toast } from "sonner";
import {
  callHqServer,
  HqServerError,
  isWorthRetrying,
  resolveControlPlaneBaseUrl,
} from "../platform/bridge";
import { newId } from "../lib/ids";
import {
  putOutboxMutation,
  removeOutboxMutation,
  saveCachedSnapshot,
} from "../storage/idbCache";
import type { ChatMessage, OutboxMutation, PersistedHqData } from "../types";
import {
  changesBetween,
  type NewChange,
  pickShared,
  type SharedData,
  withChange,
  type WorkspaceChange,
} from "./changes";

/* Keeps this device's view of a shared workspace in step with the server.

   The server's copy is always the truth. What someone does here is noted as small
   changes, shown at once, kept on disk until the server has them, and laid over
   whatever arrives from others. HQ used to compare the times of two whole copies
   and keep the newer one, so an old tab could win over a colleague's work. */

const RETRY_MS = 15_000;

export type WorkspaceLoad = "ok" | "empty" | "signed-out" | "unreachable";

interface Pending {
  change: WorkspaceChange;
  /** Changes are only ever sent by the person who made them. */
  userId: string;
  createdAt: string;
  /** The server has it. It stays laid over what others do until the server's own
      message about it arrives, which puts the two in order. */
  acknowledged?: boolean;
}

interface Host {
  data: () => PersistedHqData;
  /** Shows new shared data. */
  show: (data: SharedData) => void;
  isOnline: () => boolean;
  /** Whether the server tells us about changes as they happen. */
  isLive: () => boolean;
  isSignedIn: () => boolean;
  /** Messages and replies the server does not have yet, by id. */
  undelivered: () => Set<string>;
  isDeleted: (messageId: string) => boolean;
  /** The session has ended, so nothing can be sent until they sign in again. */
  signedOut: () => void;
  /** How many changes the server does not have, after trying. */
  waiting: (count: number) => void;
}

export function createWorkspaceSync(host: Host) {
  // The workspace with every noted change in it. What differs from it on screen
  // has not been noted yet. Null until there is something to compare with.
  let noted: SharedData | null = null;
  // Whether the server has said who is signed in. What this device last showed can
  // be another person's, whose work must not be sent as this one's.
  let confirmed = false;
  let pending: Pending[] = [];
  let sending: Promise<void> | null = null;
  let loading: Promise<WorkspaceLoad> | null = null;
  let loadAgain = false;
  let waiting: (() => void)[] = [];
  let retry: ReturnType<typeof setTimeout> | undefined;
  let caching: ReturnType<typeof setTimeout> | undefined;

  const url = () => host.data().controlPlaneUrl;
  const isShared = () => Boolean(resolveControlPlaneBaseUrl(url()));
  const mine = () =>
    pending.filter((p) => p.userId === host.data().currentUserId);

  function show(data: SharedData) {
    noted = mine().reduce((d, { change }) => withChange(d, change), data);
    host.show(noted);
    cacheSoon();
  }

  function cacheSoon() {
    clearTimeout(caching);
    caching = setTimeout(() => void saveCachedSnapshot(host.data()), 180);
  }

  function drop(ids: string[]) {
    pending = pending.filter((p) => !ids.includes(p.change.id));
    for (const id of ids) void removeOutboxMutation(id);
  }

  function add(change: NewChange) {
    const entry: Pending = {
      change: { ...change, id: newId("chg") },
      userId: host.data().currentUserId,
      createdAt: new Date().toISOString(),
    };
    pending.push(entry);
    void putOutboxMutation({
      id: entry.change.id,
      kind: "workspace_change",
      createdAt: entry.createdAt,
      status: "queued",
      attempts: 0,
      payload: { change: entry.change, userId: entry.userId },
    });
  }

  /** Notes what was changed on screen since the last time. */
  function note() {
    if (!noted || !isShared()) return;
    const now = pickShared(host.data());
    const before = noted;
    noted = now;
    for (const change of changesBetween(before, now)) {
      // Someone signed in is always themselves.
      if (change.set?.currentUserId && host.isSignedIn())
        delete change.set.currentUserId;
      add(change);
    }
  }

  function sendOne({ collection, key, op, ...rest }: WorkspaceChange) {
    const message = `/api/v1/messages/${encodeURIComponent(key)}`;
    if (collection !== "messages")
      return callHqServer<{ status?: string }>(
        "POST",
        "/api/v1/workspace/changes",
        { change: { collection, key, op, ...rest } },
        url(),
      );
    const { id: changeId, set, label, on } = rest;
    if (op === "react")
      return callHqServer<{ status?: string }>(
        "POST",
        `${message}/reactions`,
        { label, on, changeId },
        url(),
      );
    return op === "delete"
      ? callHqServer<{ status?: string }>(
          "DELETE",
          `${message}?changeId=${encodeURIComponent(changeId)}`,
          undefined,
          url(),
        )
      : callHqServer<{ status?: string }>(
          "PATCH",
          message,
          { ...set, changeId },
          url(),
        );
  }

  function tryLater() {
    clearTimeout(retry);
    retry = setTimeout(() => void send(), RETRY_MS);
  }

  async function sendAll() {
    if (host.isOnline() && isShared() && !confirmed) {
      const result = await load();
      if (result === "unreachable") tryLater();
      if (result !== "ok") return;
    }
    for (;;) {
      if (!host.isOnline() || !isShared()) return;
      const next = mine().find(
        ({ change, acknowledged }) =>
          !acknowledged &&
          // The server must have a message before it can change it.
          !(
            change.collection === "messages" &&
            host.undelivered().has(change.key)
          ),
      );
      if (!next) return;
      const { change } = next;
      try {
        const { status } = await sendOne(change);
        void removeOutboxMutation(change.id);
        next.acknowledged = true;
        // Sent before, and others may have changed the item since.
        if (status === "repeated") void load();
        else if (!host.isLive()) drop([change.id]);
      } catch (err) {
        // During an update an older server can answer, which does not know changes.
        const olderServer =
          err instanceof HqServerError &&
          err.status === 404 &&
          change.collection !== "messages";
        // Trying again cannot help here. It used to go on in silence for days,
        // while events from others still arrived and all looked well.
        if (err instanceof HqServerError && err.status === 401)
          return host.signedOut();
        if (isWorthRetrying(err) || olderServer) return tryLater();
        drop([change.id]);
        // A message someone else just deleted needs no explanation.
        const gone =
          change.collection === "messages" &&
          err instanceof HqServerError &&
          err.status === 404;
        if (!gone)
          toast.error(
            `Not saved: ${err instanceof Error ? err.message : "HQ refused it"}`,
          );
        // Shows what is really there instead of what was refused.
        void load();
      }
    }
  }

  /** Notes and sends everything that waits. Resolves when it has tried. */
  function send(): Promise<void> {
    note();
    sending ??= sendAll().finally(() => {
      sending = null;
      host.waiting(
        isShared() ? mine().filter((p) => !p.acknowledged).length : 0,
      );
    });
    return sending;
  }

  /** Runs once no load is under way, because a loaded copy may be older than what
      arrives during it. */
  function afterLoad(run: () => void) {
    if (loading) waiting.push(run);
    else run();
  }

  /** Someone's change, or our own coming back. */
  function receive(change: NewChange & { id?: string }) {
    afterLoad(() => {
      note();
      const { id } = change;
      if (id) drop([id]);
      if (noted) show(withChange(noted, change));
    });
  }

  /** New data from an older kind of event, as a change. */
  const receiveItem = (collection: string, value: { id: string }) =>
    receive({
      collection,
      key: value.id,
      op: "create",
      value: value as unknown as Record<string, unknown>,
    });

  /** The server's messages, and those from here it does not have yet. */
  function mergeMessages(server: SharedData["messages"], unsent: Set<string>) {
    const shown = host.data().messages;
    const merged: SharedData["messages"] = {};
    for (const key of new Set([
      ...Object.keys(server),
      ...Object.keys(shown),
    ])) {
      const list: ChatMessage[] = (server[key] ?? [])
        .filter((m) => !host.isDeleted(m.id))
        .map((m) => {
          const replies = shown[key]
            ?.find((x) => x.id === m.id)
            ?.replies.filter(
              (r) => unsent.has(r.id) && !m.replies.some((x) => x.id === r.id),
            );
          return replies?.length
            ? { ...m, replies: [...m.replies, ...replies] }
            : m;
        });
      const has = new Set(list.map((m) => m.id));
      for (const m of shown[key] ?? [])
        if (
          !has.has(m.id) &&
          (unsent.has(m.id) || m.deliveryStatus === "syncing")
        )
          list.push(m);
      if (server[key] || list.length) merged[key] = list;
    }
    return merged;
  }

  async function loadOnce(): Promise<WorkspaceLoad> {
    const known = pending.filter((p) => p.acknowledged).map((p) => p.change.id);
    const unsent = new Set(host.undelivered());
    let workspace: PersistedHqData | null;
    try {
      ({ workspace } = await callHqServer<{
        workspace: PersistedHqData | null;
      }>("GET", "/api/v1/workspace", undefined, url()));
    } catch (err) {
      if (!(err instanceof HqServerError && err.status === 401))
        return "unreachable";
      host.signedOut();
      return "signed-out";
    }
    if (!workspace) return "empty";
    note();
    drop(known);
    const here = host.data();
    confirmed = true;
    // The next person on this computer sees none of the last one's messages.
    const samePerson =
      !host.isSignedIn() || workspace.currentUserId === here.currentUserId;
    const unread = new Map(
      samePerson ? here.channels.map((c) => [c.id, c.unread]) : [],
    );
    show({
      ...pickShared(workspace),
      currentUserId:
        host.isSignedIn() || !noted
          ? workspace.currentUserId
          : here.currentUserId,
      channels: workspace.channels.map((c) => ({
        ...c,
        unread: unread.get(c.id) ?? 0,
      })),
      messages: samePerson
        ? mergeMessages(
            workspace.messages,
            new Set([...unsent, ...host.undelivered()]),
          )
        : workspace.messages,
    });
    return "ok";
  }

  /** Gets the server's copy. Asking again during a load repeats it, since the one
      under way may have started too early. */
  function load(): Promise<WorkspaceLoad> {
    if (loading) {
      loadAgain = true;
      return loading;
    }
    loading = (async () => {
      let result: WorkspaceLoad;
      do {
        loadAgain = false;
        result = await loadOnce();
      } while (loadAgain && result === "ok");
      return result;
    })().finally(() => {
      loading = null;
      const runs = waiting;
      waiting = [];
      for (const run of runs) run();
      void send();
    });
    return loading;
  }

  return {
    isShared,
    note,
    send,
    load,
    afterLoad,
    receive,
    receiveItem,

    /** Whether the server has said who is signed in. */
    isConfirmed: () => confirmed,

    /** Starts from what this device last showed, or from nothing. Only for the first
        time and for someone new: starting again from an older copy would take what
        others did since for this person's own changes. */
    start(cached: SharedData | null) {
      noted = cached && pickShared(cached);
      confirmed = false;
    },

    /** Adds changes that an earlier visit could not send. */
    restore(stored: OutboxMutation[]) {
      const known = new Set(pending.map((p) => p.change.id));
      pending = [
        ...stored.flatMap((m): Pending[] => {
          const { change, userId } = m.payload as unknown as Pending;
          return known.has(m.id)
            ? []
            : [{ change, userId, createdAt: m.createdAt }];
        }),
        ...pending,
      ];
    },

    /** Forgets everything, for a workspace that replaces this one. */
    restart(data: SharedData) {
      pending = [];
      noted = pickShared(data);
      confirmed = true;
    },

    /** Notes a change that comparing cannot find: deleting something, and anything
        about a message. Shown at once. */
    make(change: NewChange) {
      note();
      const next = withChange(pickShared(host.data()), change);
      if (noted) noted = next;
      host.show(next);
      if (isShared()) {
        add(change);
        void send();
      }
    },

    /** Whether a channel made here has not reached the server yet. */
    isUnsentChannel: (id: string) =>
      pending.some(
        ({ change, acknowledged }) =>
          !acknowledged &&
          change.collection === "channels" &&
          change.op === "create" &&
          change.key === id,
      ),
  };
}
