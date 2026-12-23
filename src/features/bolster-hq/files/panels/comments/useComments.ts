import { useEffect, useMemo } from "react";
import { create } from "zustand";
import { onRealtime } from "../../../platform/realtime";
import { useBolsterHqStore } from "../../../store/useBolsterHqStore";
import { fileApi } from "../../api";
import type { FileComment } from "../../types";
import { latest } from "../latest";
import { type Thread, threadsOf, unsentId } from "./threads";

/** Something this person did, shown before the server has it. */
interface Change {
  show: (now: FileComment[]) => FileComment[];
  /** The server has it. It stays until the next list, which holds it too. */
  done: boolean;
}
interface Loaded {
  /** As the server last sent them. */
  saved: FileComment[] | null;
  changes: Change[];
  problem: string | null;
}
const NOTHING: Loaded = { saved: null, changes: [], problem: null };

/* Outside the panel, so that an editor can show in the file what has a comment
   while the panel is closed. */
const useStore = create<Record<string, Loaded>>(() => ({}));
const loadedOf = (fileId: string) => useStore.getState()[fileId] ?? NOTHING;
const set = (fileId: string, change: Partial<Loaded>) =>
  useStore.setState({ [fileId]: { ...loadedOf(fileId), ...change } });
const loaders = new Map<string, () => Promise<void>>();

const withChanges = ({ saved, changes }: Loaded) =>
  saved && changes.reduce((now, { show }) => show(now), saved);

/** What is on screen now: what the server has and what is on its way to it. */
export const commentsOf = (fileId: string) => withChanges(loadedOf(fileId));

export function loadComments(fileId: string) {
  const load =
    loaders.get(fileId) ??
    latest(async () => {
      const before = loadedOf(fileId).changes;
      try {
        const saved = await fileApi.comments(fileId);
        const { changes } = loadedOf(fileId);
        /* A list from before a change would undo it on screen for a moment. The
           list that is asked for after the change has everything. */
        if (changes === before && changes.every((c) => c.done))
          set(fileId, { saved, changes: [], problem: null });
      } catch (err) {
        set(fileId, { problem: (err as Error).message });
      }
    });
  loaders.set(fileId, load);
  return load();
}

/** The comments on a file, live. Null until the first ones have arrived. */
export function useComments(fileId: string): {
  threads: Thread[] | null;
  problem: string | null;
} {
  useEffect(() => {
    void loadComments(fileId);
    const stops = [
      onRealtime("connected", () => void loadComments(fileId)),
      onRealtime("file_comments", (data) => {
        if (data.fileId === fileId) void loadComments(fileId);
      }),
    ];
    return () => {
      for (const stop of stops) stop();
    };
  }, [fileId]);
  const loaded = useStore((s) => s[fileId]) ?? NOTHING;
  const threads = useMemo(() => {
    const comments = withChanges(loaded);
    return comments && threadsOf(comments);
  }, [loaded]);
  return { threads, problem: loaded.problem };
}

/** Shows a change at once and then brings what the server made of it. When the
    server refuses, that takes it back, and this throws words that can be shown.
    Only that change: others may be on their way at the same time. */
async function attempt<T>(
  fileId: string,
  show: Change["show"],
  work: () => Promise<T>,
): Promise<T> {
  const change: Change = { show, done: false };
  const changes = () => loadedOf(fileId).changes;
  set(fileId, { changes: [...changes(), change] });
  let result: T;
  try {
    result = await work();
  } catch (err) {
    set(fileId, { changes: changes().filter((c) => c !== change) });
    // Not waited for, as it may not come when HQ cannot be reached.
    void loadComments(fileId);
    throw err;
  }
  set(fileId, {
    changes: changes().map((c) => (c === change ? { show, done: true } : c)),
  });
  await loadComments(fileId);
  return result;
}

/* A comment gets its id from the server, some time after it is on screen. */
const firstIds = new Map<string, string>();
/** The same before and after that, so that its card stays and keeps the keyboard. */
export const keyOf = (id: string) => firstIds.get(id) ?? id;

const now = () => new Date().toISOString();
const me = () => useBolsterHqStore.getState().currentUserId;

export const commentActions = {
  /** Returns the id of the thread it is in.
      @param to with a `key` that is the same when it is sent again */
  async add(
    fileId: string,
    text: string,
    to: { threadId?: string; anchor?: unknown; key?: string },
  ) {
    const id = unsentId();
    const comment: FileComment = {
      id,
      threadId: to.threadId ?? id,
      authorId: me(),
      body: text,
      anchor: to.anchor ?? null,
      createdAt: now(),
      editedAt: null,
      resolvedBy: null,
      resolvedAt: null,
    };
    let sentId = "";
    const made = await attempt(
      fileId,
      // An answer opens a settled thread again. See server/files/comments.mjs.
      (all) => [
        ...all.map((c) =>
          c.id === to.threadId ? { ...c, resolvedAt: null } : c,
        ),
        // The server had it already when only its answer got lost the time before.
        ...(all.some((c) => c.id === sentId) ? [] : [comment]),
      ],
      async () => {
        const sent = await fileApi.comment(fileId, { ...to, text });
        firstIds.set(sent.id, id);
        sentId = sent.id;
        return sent;
      },
    );
    return to.threadId ?? made.id;
  },

  edit: (fileId: string, comment: FileComment, text: string) =>
    attempt(
      fileId,
      (all) =>
        all.map((c) =>
          c.id === comment.id ? { ...c, body: text, editedAt: now() } : c,
        ),
      () => fileApi.changeComment(fileId, comment.id, { text }),
    ),

  /** The first comment of a thread takes the answers with it. */
  remove: (fileId: string, comment: FileComment) =>
    attempt(
      fileId,
      (all) =>
        all.filter((c) => c.id !== comment.id && c.threadId !== comment.id),
      () => fileApi.removeComment(fileId, comment.id),
    ),

  resolve: (fileId: string, threadId: string, resolved: boolean) =>
    attempt(
      fileId,
      (all) =>
        all.map((c) =>
          c.id === threadId
            ? {
                ...c,
                resolvedAt: resolved ? now() : null,
                resolvedBy: resolved ? me() : null,
              }
            : c,
        ),
      () => fileApi.changeComment(fileId, threadId, { resolved }),
    ),
};
