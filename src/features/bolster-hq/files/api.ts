import {
  callHqServer,
  getStoredAuthToken,
  HqServerError,
  requestHqServer,
  resolveControlPlaneBaseUrl,
} from "../platform/bridge";
import { useBolsterHqStore } from "../store/useBolsterHqStore";
import { dated } from "./freshness";
import { passing } from "./passing";
import type {
  AgentRequest,
  FileAccess,
  FileChatMessage,
  FileComment,
  FileHistory,
  FileHit,
  FileNotice,
  FilePeople,
  FileVisitor,
  HqFile,
  NewFileKind,
  ShareChange,
} from "./types";

const ROOT = "/api/v1/files";
const serverUrl = () => useBolsterHqStore.getState().controlPlaneUrl;

const call = <T>(
  method: string,
  path: string,
  body?: unknown,
  options?: Parameters<typeof callHqServer>[4],
) => callHqServer<T>(method, `${ROOT}${path}`, body, serverUrl(), options);

const query = (values: Record<string, string | number | null | undefined>) => {
  const set = Object.entries(values).filter(([, v]) => v != null && v !== "");
  return set.length
    ? `?${new URLSearchParams(set.map(([k, v]) => [k, String(v)]))}`
    : "";
};

const at = (id: string) => `/${encodeURIComponent(id)}`;

const file = (answer: Promise<{ file: HqFile }>) =>
  dated(answer.then((a) => a.file));

/** Files are kept on the HQ server, so without one there are none. */
export const hasFileServer = () =>
  Boolean(resolveControlPlaneBaseUrl(serverUrl()));

export interface NewFile {
  kind: NewFileKind;
  title?: string;
  icon?: string | null;
  parentId?: string | null;
  position?: number;
  access?: FileAccess | null;
  props?: Record<string, unknown>;
  /** What a new page starts with. */
  markdown?: string;
  doc?: unknown;
}

export type FileChange = Partial<
  Pick<HqFile, "title" | "icon" | "cover" | "props" | "parentId" | "position">
>;

/** Every call to the server about files. Each throws the server's own words when
    it refuses, ready to show. */
export const fileApi = {
  list: () => dated(call<{ files: HqFile[] }>("GET", "").then((a) => a.files)),
  get: (id: string) => file(call("GET", at(id))),
  create: (input: NewFile) => file(call("POST", "", input)),
  update: (id: string, change: FileChange) =>
    file(call("PATCH", at(id), change)),
  copy: (id: string, to: { parentId?: string | null; title?: string } = {}) =>
    file(call("POST", `${at(id)}/copy`, to)),
  trash: (id: string) => call<unknown>("POST", `${at(id)}/trash`),
  untrash: (id: string) => call<unknown>("POST", `${at(id)}/untrash`),
  /** Cannot be undone. */
  remove: (id: string) => call<unknown>("DELETE", at(id)),
  star: (id: string, on: boolean) =>
    call<unknown>("POST", `${at(id)}/star`, { on }),
  opened: (id: string) => call<unknown>("POST", `${at(id)}/opened`),

  people: (id: string) => call<FilePeople>("GET", `${at(id)}/people`),
  share: (id: string, change: ShareChange) =>
    call<unknown>("POST", `${at(id)}/people`, change),
  /** For someone with a link to a file they cannot open. */
  request: (id: string, message: string) =>
    call<unknown>("POST", `${at(id)}/request`, { message }),

  search: async (text: string) =>
    (await call<{ hits: FileHit[] }>("GET", `/search${query({ q: text })}`))
      .hits,
  notices: async () =>
    (await call<{ notices: FileNotice[] }>("GET", "/inbox")).notices,
  readNotices: () => call<unknown>("POST", "/inbox"),
  /** Turns down a request to open a file, or takes that back. */
  answerRequest: (noticeId: string, answered: boolean) =>
    call<unknown>("POST", "/inbox", { id: noticeId, answered }),

  /** Puts real ids in an imported page, in place of the ones it was written with. */
  repoint: (id: string, ids: Record<string, string>) =>
    call<unknown>("POST", `${at(id)}/repoint`, { ids }),
  /** The ids of the pages that point to a file. */
  linkedFrom: async (id: string) =>
    (await call<{ pages: string[] }>("GET", `${at(id)}/links`)).pages,

  history: (id: string) => call<FileHistory>("GET", `${at(id)}/history`),
  nameVersion: (id: string, versionId: string, name: string) =>
    call<unknown>("PATCH", `${at(id)}/history${at(versionId)}`, { name }),
  restore: (id: string, versionId: string) =>
    call<unknown>("POST", `${at(id)}/history${at(versionId)}/restore`),

  comments: async (id: string) =>
    (await call<{ comments: FileComment[] }>("GET", `${at(id)}/comments`))
      .comments,
  comment: (
    id: string,
    input: {
      text: string;
      threadId?: string;
      anchor?: unknown;
      /** The same again for the same comment, which is there once then. */
      key?: string;
    },
  ) => call<{ id: string }>("POST", `${at(id)}/comments`, input),
  changeComment: (
    id: string,
    commentId: string,
    change: { text?: string; resolved?: boolean },
  ) => call<unknown>("PATCH", `${at(id)}/comments${at(commentId)}`, change),
  removeComment: (id: string, commentId: string) =>
    call<unknown>("DELETE", `${at(id)}/comments${at(commentId)}`),

  chat: (id: string) =>
    call<{ messages: FileChatMessage[]; working: boolean }>(
      "GET",
      `${at(id)}/agent`,
    ),
  /** Returns at once. The answer comes with the live event `file_chat`. */
  ask: (id: string, request: AgentRequest) =>
    call<unknown>("POST", `${at(id)}/agent`, request),
  stopAgent: (id: string) => call<unknown>("POST", `${at(id)}/agent/stop`, {}),
  clearChat: (id: string) => call<unknown>("DELETE", `${at(id)}/agent`),
  undoAgent: (id: string, messageId: string) =>
    call<unknown>("POST", `${at(id)}/agent${at(messageId)}/undo`),
  /** Tells HQ how carrying out `operations` went. */
  carriedOut: (
    id: string,
    messageId: string,
    outcome: { result: string; failed?: boolean },
  ) => call<unknown>("POST", `${at(id)}/agent${at(messageId)}/done`, outcome),
  /** Text in place of other text, as the model writes it. Changes nothing itself. */
  async *suggest(
    id: string,
    input: { instruction: string; text?: string; around?: string },
    signal?: AbortSignal,
  ): AsyncGenerator<string> {
    const res = await requestHqServer(
      `${ROOT}${at(id)}/suggest`,
      { method: "POST", body: JSON.stringify(input), signal },
      serverUrl(),
    );
    if (!res.ok || !res.body) throw await refusal(res);
    const reader = res.body.pipeThrough(new TextDecoderStream()).getReader();
    let rest = "";
    let done = false;
    for (;;) {
      const part = await reader.read();
      const lines = (rest + (part.value ?? "")).split("\n");
      rest = lines.pop() ?? "";
      for (const line of lines.filter(Boolean)) {
        const said = JSON.parse(line) as {
          text?: string;
          error?: string;
          done?: boolean;
        };
        if (said.error) throw new Error(said.error);
        if (said.done) done = true;
        if (said.text) yield said.text;
      }
      if (part.done) break;
    }
    if (!done)
      throw new Error("The connection was lost before it was finished");
  },

  /** A page as it is now, or in an earlier version. `blame` says who wrote which
      letters: see server/files/blame.mjs. */
  page: (id: string, versionId?: string) =>
    call<{ doc: unknown; blame: [number, string | null][][] | null }>(
      "GET",
      `${at(id)}/content${query({ version: versionId })}`,
    ),
  markdown: async (id: string) =>
    (await call<{ markdown: string }>("GET", `${at(id)}/markdown`)).markdown,
  /** Sends what this tab typed and gets what it missed. All values are base64.
      @param leaving the tab is closing, which takes other requests with it */
  sync: (
    id: string,
    input: {
      clientId: string;
      /** What this tab has. Without it, the answer has no `update`. */
      known?: string;
      update?: string;
      format: number;
    },
    { leaving = false } = {},
  ) =>
    call<{ seq: number; known: string; update: string | null }>(
      "POST",
      `${at(id)}/sync`,
      input,
      { keepalive: leaving },
    ),
  presence: (
    id: string,
    input: { clientId: string; state?: string | null; leaving?: boolean },
  ) =>
    callHqServer<{ others: FileVisitor[] }>(
      "POST",
      `${ROOT}${at(id)}/presence`,
      input,
      serverUrl(),
      // Often said by a tab that is closing, which takes other requests with it.
      { keepalive: input.leaving },
    ),

  /** An address that a video or sound can be played from, for some hours. Anyone who
      has it can play the file, so it is never shown or stored. */
  async playAddress(id: string, versionId?: string) {
    if (!versionId) passing.tell({ id, data: null });
    const { path } = await call<{ path: string }>("POST", `${at(id)}/play`, {
      versionId,
    });
    return `${resolveControlPlaneBaseUrl(serverUrl())}${path}`;
  },
  /** The bytes of anything that is not a page. */
  bytes(id: string, versionId?: string, signal?: AbortSignal) {
    const data = receive(
      `${at(id)}/content${query({ version: versionId })}`,
      signal,
    );
    if (!versionId) passing.tell({ id, data });
    return data;
  },
  /**
   * Saves the bytes of anything that is not a page. `rev` is the one they were
   * opened at: when someone else saved since, this throws with status 409.
   */
  save(
    id: string,
    bytes: Blob | ArrayBuffer | Uint8Array<ArrayBuffer>,
    { rev, upload = false }: { rev: number | null; upload?: boolean },
    options?: SendOptions,
  ) {
    return send(
      "PUT",
      `${at(id)}/content${query({ rev, kind: upload ? "upload" : null })}`,
      bytes,
      options,
    );
  },
  /** Sends a new file. */
  upload: (
    data: Blob,
    to: {
      name: string;
      parentId?: string | null;
      access?: FileAccess | null;
      /** A picture or file in the text of the page `parentId`. */
      inPage?: "1";
    },
    options?: SendOptions,
  ) => send("POST", `/upload${query({ ...to })}`, data, options),
};

async function receive(path: string, signal?: AbortSignal) {
  const res = await requestHqServer(`${ROOT}${path}`, { signal }, serverUrl());
  if (!res.ok) throw await refusal(res);
  return res.blob();
}

const refusal = async (res: Response) =>
  new HqServerError(
    ((await res.json().catch(() => null)) as { error?: string } | null)
      ?.error || "The HQ server could not do that",
    res.status,
  );

interface SendOptions {
  /** From 0 to 1. */
  onProgress?: (part: number) => void;
  signal?: AbortSignal;
}

/** Sends the bytes of a file. Not with fetch, which cannot say how far it is. */
function send(
  method: "POST" | "PUT",
  path: string,
  data: Blob | ArrayBuffer | Uint8Array<ArrayBuffer>,
  { onProgress, signal }: SendOptions = {},
): Promise<HqFile> {
  return new Promise((resolve, reject) => {
    const req = new XMLHttpRequest();
    req.open(
      method,
      `${resolveControlPlaneBaseUrl(serverUrl())}${ROOT}${path}`,
    );
    const token = getStoredAuthToken();
    if (token) req.setRequestHeader("Authorization", `Bearer ${token}`);
    req.responseType = "json";
    req.upload.onprogress = (e) => {
      if (e.lengthComputable) onProgress?.(e.loaded / e.total);
    };
    req.onload = () => {
      const file: HqFile | undefined = req.response?.file;
      if (req.status < 300 && file) {
        passing.tell({ file, data });
        return resolve(file);
      }
      reject(
        new HqServerError(
          req.response?.error || "The HQ server could not do that",
          req.status,
        ),
      );
    };
    req.onerror = () => reject(new Error("The HQ server could not be reached"));
    req.onabort = () => reject(new DOMException("Stopped", "AbortError"));
    signal?.addEventListener("abort", () => req.abort(), { once: true });
    if (signal?.aborted)
      return reject(new DOMException("Stopped", "AbortError"));
    req.send(data);
  });
}
