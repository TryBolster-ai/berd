import {
  callHqServer,
  HqServerError,
  requestHqServer,
} from "@/features/bolster-hq/platform/bridge";
import { useBolsterHqStore } from "@/features/bolster-hq/store/useBolsterHqStore";

/* Other websites, read through HQ's server: see server/files/webCard.mjs. The
   browser never asks them itself, so they do not learn who opens a page. */

export interface WebCard {
  title: string;
  description: string;
  image: string | null;
}

const at = (url: string, as = "") =>
  `/api/v1/files/web?${new URLSearchParams({ url, ...(as && { as }) })}`;
const server = () => useBolsterHqStore.getState().controlPlaneUrl;

/** What a link is about, or null when its site does not say. */
export const readWebCard = async (url: string) =>
  (
    await callHqServer<{ card: WebCard | null }>(
      "GET",
      at(url),
      undefined,
      server(),
    )
  ).card;

/** The bytes of a picture on another site. */
export async function readWebPicture(url: string): Promise<Blob> {
  const res = await requestHqServer(at(url, "picture"), {}, server());
  // The server says in words when there is no picture there.
  const isPicture = res.headers.get("Content-Type")?.startsWith("image/");
  if (!res.ok || !isPicture)
    throw new HqServerError("That picture could not be loaded", res.status);
  return res.blob();
}
