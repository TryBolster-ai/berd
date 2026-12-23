import { HqServerError, requestHqServer } from "../../platform/bridge";
import { useBolsterHqStore } from "../../store/useBolsterHqStore";

const ask = async (id: string, query: string, init: RequestInit) => {
  const res = await requestHqServer(
    `/api/v1/files/${encodeURIComponent(id)}/preview?${query}`,
    init as RequestInit & { headers?: Record<string, string> },
    useBolsterHqStore.getState().controlPlaneUrl,
  );
  if (!res.ok) throw new HqServerError("There is no preview", res.status);
  return res;
};

/** The server's part of previews, see server/files/previews. */
export const previewApi = {
  /** @param as what the list of files calls it, by which the browser keeps it */
  get: (id: string, as: string | number, signal?: AbortSignal) =>
    ask(id, `as=${encodeURIComponent(as)}`, { signal }),
  /** Refused when the file was saved after `rev`. */
  give: (id: string, rev: number, picture: Blob) =>
    ask(id, `rev=${rev}`, { method: "PUT", body: picture }),
};
