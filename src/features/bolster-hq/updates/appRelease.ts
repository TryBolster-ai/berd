import { invoke } from "@tauri-apps/api/core";
import { isTauriRuntime } from "../platform/bridge";
import { fetchOfRelease } from "./release";

/* Getting a release into the desktop app. The app checks everything it is given and keeps
   it, see src-tauri/src/services/hq_release.rs. Here it is only fetched. */

export type Offer =
  | { kind: "nothing" }
  | { kind: "needsInstaller" }
  | {
      kind: "installable";
      /** Those the app does not have yet. */
      files: Record<string, { sha256: string; size: number }>;
    };

const AT_ONCE = 6;
const TRIES = 4;
const AGAIN_MS = 2_000;

/** What the app says about the release that HQ's server has now. */
export async function lookAtRelease(): Promise<{ id: string; offer: Offer }> {
  const [release, signature] = await Promise.all(
    ["release-files.json", "release-files.json.sig"].map(async (path) =>
      (await fetchOfRelease(path)).text(),
    ),
  );
  const offer = await invoke<Offer>("look_at_hq_release", {
    release,
    signature,
  });
  // Read only now that the app has checked it.
  return { id: JSON.parse(release).id, offer };
}

/** While HQ is released, the old server still answers some requests for a few minutes,
    with a file of its own or none. So a file that is not right is asked for again. */
async function takeFile(path: string) {
  const address = path.split("/").map(encodeURIComponent).join("/");
  for (let tries = 1; ; tries++) {
    try {
      const data = await (await fetchOfRelease(address)).arrayBuffer();
      await invoke("add_hq_release_file", new Uint8Array(data));
      return;
    } catch (err) {
      if (tries === TRIES) throw err;
      await new Promise((next) => setTimeout(next, AGAIN_MS * tries));
    }
  }
}

/** Downloads a release and puts it in place for the next start of the app.
    @param onProgress how much of it is there, from 0 to 1 */
export async function installRelease(
  files: Extract<Offer, { kind: "installable" }>["files"],
  onProgress: (part: number) => void,
) {
  const waiting = Object.entries(files);
  const total = waiting.reduce((sum, [, { size }]) => sum + size, 0);
  let done = 0;
  const work = async () => {
    for (let next = waiting.pop(); next; next = waiting.pop()) {
      const [path, { size }] = next;
      await takeFile(path);
      done += size;
      onProgress(done / (total || 1));
    }
  };
  await Promise.all(Array.from({ length: AT_ONCE }, work));
  await invoke("install_hq_release");
}

export async function restartApp() {
  const { relaunch } = await import("@tauri-apps/plugin-process");
  await relaunch();
}

/** Tells the app that the screens came up. When a downloaded release does not say this for a
    few starts, the app goes back to the last one that did. */
export function reportScreensCameUp() {
  if (isTauriRuntime()) void invoke("hq_release_came_up").catch(() => {});
}
