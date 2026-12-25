import { isTauriRuntime, resolveControlPlaneBaseUrl } from "../platform/bridge";
import { useBolsterHqStore } from "../store/useBolsterHqStore";

/* Which release of HQ's screens this is, and which one HQ's server has. The build writes
   both down, see scripts/release/client/describe.mjs. */

export interface Release {
  /** Of what is in it: a release that changes nothing on the screens has the same one. */
  id: string;
  /** When the code it was made from was committed: which of two is the newer one. */
  committedAt: number;
  /** Apps can take it. Tabs do not need that. */
  signed?: boolean;
}

/** The release that is on screen. Null while developing, where there are none. */
export function runningRelease(): Release | null {
  const mark = document.querySelector<HTMLMetaElement>(
    'meta[name="hq-release"]',
  );
  const committedAt = Number(mark?.dataset.committedAt);
  return mark?.content && committedAt
    ? { id: mark.content, committedAt }
    : null;
}

/** Where a release is. A tab has its screens from the address it is at, also when it
    works with an HQ server somewhere else. */
export const releaseUrl = (path: string) =>
  `${
    isTauriRuntime()
      ? resolveControlPlaneBaseUrl(useBolsterHqStore.getState().controlPlaneUrl)
      : window.location.origin
  }/${path}`;

/** Never from the browser's memory: a file can keep its name and change. */
export async function fetchOfRelease(path: string) {
  const res = await fetch(releaseUrl(path), { cache: "no-store" });
  if (!res.ok) throw new Error(`HQ's server answered ${res.status}`);
  return res;
}

/** Null when the server cannot be reached, or is from before there were updates: that one
    answers with HQ's page. */
export async function newestRelease(): Promise<Release | null> {
  try {
    const release = await (await fetchOfRelease("release.json")).json();
    return typeof release.id === "string" && release.committedAt > 0
      ? release
      : null;
  } catch {
    return null;
  }
}
