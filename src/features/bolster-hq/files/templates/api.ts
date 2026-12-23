import { callHqServer } from "../../platform/bridge";
import { useBolsterHqStore } from "../../store/useBolsterHqStore";
import { dated } from "../freshness";
import type { FileAccess, HqFile } from "../types";
import type { ReadyTemplate, Started } from "./types";

const call = <T>(method: string, path: string, body?: unknown) =>
  callHqServer<T>(
    method,
    `/api/v1/files${path}`,
    body,
    useBolsterHqStore.getState().controlPlaneUrl,
  );
const of = (id: string) => `/${encodeURIComponent(id)}/template`;

const file = (answer: Promise<{ file: HqFile }>) =>
  dated(answer.then((a) => a.file));

/** The server's part of templates, see server/files/templates. */
export const templateApi = {
  /** Those that come with HQ. The company's own are in the list of files. */
  ready: async () =>
    (await call<{ templates: ReadyTemplate[] }>("GET", "/templates")).templates,
  /** Makes a file from one. `today` is the day it is here. */
  use: (input: {
    template: string;
    today: string;
    parentId?: string | null;
    access?: FileAccess;
  }) => file(call("POST", "/templates", input)),
  /** Keeps a copy of a file as a template. */
  save: (id: string) => file(call("POST", of(id), {})),
  /** Fills an empty page. */
  async start(id: string, input: { template: string; today: string }) {
    let done: Started;
    const started = await file(
      call<{ file: HqFile; done: Started }>(
        "POST",
        `${of(id)}/start`,
        input,
      ).then((answer) => {
        done = answer.done;
        return answer;
      }),
    );
    return { file: started, done };
  },
  undoStart: (id: string, done: Started) =>
    file(call("POST", `${of(id)}/undo`, done)),
};
