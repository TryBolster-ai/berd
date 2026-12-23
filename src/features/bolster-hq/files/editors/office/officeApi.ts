import {
  callHqServer,
  HqServerError,
  requestHqServer,
} from "../../../platform/bridge";
import { useBolsterHqStore } from "../../../store/useBolsterHqStore";
import { fileApi } from "../../api";
import type { HqFile } from "../../types";
import type { LiveEntry, LiveItem } from "./conversation";

/* The server's calls about office files that are open: server/files/liveRoutes.mjs. */

export interface LiveStart {
  session: string;
  /** Where what everyone starts from is: "ready" on the server, "make" it here, "wait"
      for whoever makes it, or "alone" for somebody who looks while nobody edits. */
  base: "ready" | "make" | "wait" | "alone";
  canEdit: boolean;
  /** Everything up to this entry is in the stored file. */
  saved: number;
  entries: LiveEntry[];
}

const server = () => useBolsterHqStore.getState().controlPlaneUrl;

/** Where the editors are, or null when this server has none. */
export const officeAddress = async () =>
  (
    await callHqServer<{ address: string | null }>(
      "GET",
      "/api/v1/files/office",
      undefined,
      server(),
    )
  ).address;

async function bytes(
  path: string,
  init?: { method: string; body: BodyInit },
): Promise<Response> {
  const res = await requestHqServer(`/api/v1/files${path}`, init, server());
  if (res.ok) return res;
  const said = (await res.json().catch(() => null)) as {
    error?: string;
  } | null;
  throw new HqServerError(
    said?.error || "The HQ server could not do that",
    res.status,
  );
}

/** A copy in the format the editors save, beside an old one, which stays. */
export const convertFile = async (
  id: string,
  body: Uint8Array<ArrayBuffer>,
) => {
  const res = await bytes(`/${encodeURIComponent(id)}/convert`, {
    method: "POST",
    body,
  });
  return ((await res.json()) as { file: HqFile }).file;
};

export type OfficeApi = ReturnType<typeof officeApi>;

export function officeApi(fileId: string, clientId: string) {
  const root = `/${encodeURIComponent(fileId)}/live`;
  const post = <T>(path: string, body: object) =>
    callHqServer<T>(
      "POST",
      `/api/v1/files${root}${path}`,
      { ...body, clientId },
      server(),
    );
  const at = (path: string, query: Record<string, string>) =>
    `${root}${path}?${new URLSearchParams({ clientId, ...query })}`;
  const put = (
    path: string,
    query: Record<string, string>,
    body: Uint8Array<ArrayBuffer>,
  ) => bytes(at(path, query), { method: "PUT", body });

  return {
    /** Without a session this tab starts from nothing. */
    open: (known: { session?: string; after?: number }) =>
      post<LiveStart>("", known),
    send: (session: string, item: LiveItem & { n: number }) =>
      post<{ seq: number }>("/send", { ...item, session }),
    mayWrite: async (session: string, seen: number) =>
      (await post<{ granted: boolean }>("/may-write", { session, seen }))
        .granted,
    doneWriting: (session: string) =>
      post<unknown>("/done-writing", { session }),
    base: async (session: string) =>
      (await bytes(at("/base", { session }))).arrayBuffer(),
    /** Whether this one is what everyone starts from. */
    putBase: async (session: string, base: Uint8Array<ArrayBuffer>) =>
      (
        (await (await put("/base", { session }, base)).json()) as {
          taken: boolean;
        }
      ).taken,
    media: async (session: string, name: string) =>
      (await bytes(at("/media", { session, name }))).arrayBuffer(),
    putMedia: (
      session: string,
      name: string,
      picture: Uint8Array<ArrayBuffer>,
    ) => put("/media", { session, name }, picture),
    /** The whole file, with everything in the list up to `seq`. */
    putFile: (session: string, seq: number, file: Uint8Array<ArrayBuffer>) =>
      put("/file", { session, seq: String(seq) }, file),
    /** This tab has the file open no more. */
    leave: () => fileApi.presence(fileId, { clientId, leaving: true }),
  };
}
