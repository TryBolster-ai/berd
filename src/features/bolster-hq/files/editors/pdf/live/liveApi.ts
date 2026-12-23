import {
  callHqServer,
  HqServerError,
  requestHqServer,
} from "../../../../platform/bridge";
import { useBolsterHqStore } from "../../../../store/useBolsterHqStore";
import { fileApi } from "../../../api";

/* HQ's list of what people change in a file they have open together. The server
   keeps the list and its order and lets only people who may edit add to it, see
   server/files/live.mjs. */

export interface LiveEntry {
  seq: number;
  kind: "join" | "leave" | "changes" | "lock" | "release";
  /** The tab it came from, and how many that tab had sent then. */
  clientId: string;
  n: number | null;
  userId: string;
  body: unknown;
}

export interface LiveStart {
  session: string;
  /** Where the bytes to start from come from: they are there, this tab makes them,
      another one is making them, or nobody edits. */
  base: "ready" | "make" | "wait" | "alone";
  entries: LiveEntry[];
}

/** The server cuts off a request with more than 16 MB in it, which looks the same as a
    lost connection. */
const LARGEST_CHANGE = 15 * 1024 * 1024;

export type LiveApi = ReturnType<typeof liveApi>;

export function liveApi(fileId: string, clientId: string) {
  const root = `/api/v1/files/${encodeURIComponent(fileId)}/live`;
  const server = () => useBolsterHqStore.getState().controlPlaneUrl;
  const post = <T>(path: string, body: object) =>
    callHqServer<T>("POST", root + path, { clientId, ...body }, server());
  const bytes = async (
    path: string,
    query: Record<string, string>,
    init?: RequestInit,
  ) => {
    const params = new URLSearchParams({ clientId, ...query });
    const res = await requestHqServer(
      `${root}${path}?${params}`,
      init as Parameters<typeof requestHqServer>[1],
      server(),
    );
    if (res.ok) return res;
    const said = (await res.json().catch(() => null)) as {
      error?: string;
    } | null;
    throw new HqServerError(
      said?.error || "The HQ server could not do that",
      res.status,
    );
  };
  return {
    /**
     * Whether others are editing, or someone's computer stopped before what they did
     * was in the file. Looks as a tab of its own that leaves at once: someone who is
     * alone in a file should not keep the next one waiting for bytes to start from.
     */
    async isBegun() {
      const look = crypto.randomUUID();
      const { base } = await callHqServer<LiveStart>(
        "POST",
        root,
        { clientId: look },
        server(),
      );
      await fileApi.presence(fileId, { clientId: look, leaving: true });
      return base === "ready";
    },
    open: (known: { session?: string; after?: number }) =>
      post<LiveStart>("", known),
    /** One tab writes at a time, and only with everything the others wrote. */
    mayWrite: async (session: string, seen: number) =>
      (await post<{ granted: boolean }>("/may-write", { session, seen }))
        .granted,
    stillWriting: (session: string) =>
      post<unknown>("/still-writing", { session }),
    doneWriting: (session: string) =>
      post<unknown>("/done-writing", { session }),
    /** `n` counts what this tab sent, so that sending it twice counts once. Refuses by
        itself what is too large, such as a photo placed on a page. */
    async send(session: string, n: number, seen: number, body: unknown) {
      if (new Blob([JSON.stringify(body)]).size > LARGEST_CHANGE)
        throw new HqServerError("That is too large to send", 413);
      return post<{ seq: number }>("/send", {
        session,
        n,
        seen,
        kind: "changes",
        body,
      });
    },
    base: async (session: string) => (await bytes("/base", { session })).blob(),
    putBase: (session: string, blob: Blob) =>
      bytes("/base", { session }, { method: "PUT", body: blob }),
    /** The whole file, with everything in the list up to `seq`. */
    putFile: (session: string, seq: number, blob: Blob) =>
      bytes(
        "/file",
        { session, seq: String(seq) },
        { method: "PUT", body: blob },
      ),
  };
}
