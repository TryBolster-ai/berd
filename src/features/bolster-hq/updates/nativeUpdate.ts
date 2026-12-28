import { isTauriRuntime } from "../platform/bridge";

/**
 * Native Mac/desktop binary OTA updater backed by `tauri-plugin-updater`.
 *
 * Why this exists:
 * - Screen/JS updates install via `appRelease.ts` without replacing the `.app` bundle.
 * - Whenever Rust/Tauri code changes, `checkNativeUpdate()` asks `hq.bolsterbuilt.com`
 *   for a newer signed `.app.tar.gz` and `installNativeUpdate()` replaces the app in place
 *   and relaunches — no `.dmg` download needed after this binary is installed once.
 * - On older `.dmg` builds where `tauri-plugin-updater` was not yet registered,
 *   `checkNativeUpdate()` returns `null` cleanly so `useUpdates.ts` falls back to
 *   the direct `.dmg` download link.
 */

export interface NativeUpdateHandle {
  version: string;
  downloadAndInstall: (
    onProgress?: (fraction: number) => void,
  ) => Promise<void>;
}

/** Direct download URL for the latest macOS DMG (fallback for pre-updater binaries). */
export const INSTALLER_DOWNLOAD_URL =
  "https://hq.bolsterbuilt.com/api/v1/desktop-update/download/Bolster-HQ.dmg";

export async function checkNativeUpdate(): Promise<NativeUpdateHandle | null> {
  if (!isTauriRuntime()) return null;
  try {
    const { check } = await import("@tauri-apps/plugin-updater");
    const update = await check();
    if (!update?.available) return null;
    return {
      version: update.version,
      async downloadAndInstall(onProgress) {
        let total = 0;
        let downloaded = 0;
        await update.downloadAndInstall((event) => {
          if (event.event === "Started") {
            total = event.data.contentLength ?? 0;
            onProgress?.(0);
          } else if (event.event === "Progress") {
            downloaded += event.data.chunkLength;
            if (total > 0) {
              onProgress?.(Math.min(0.99, downloaded / total));
            }
          } else if (event.event === "Finished") {
            onProgress?.(1);
          }
        });
      },
    };
  } catch (err) {
    // Older desktop binaries without `tauri-plugin-updater` registered (or offline/404)
    // land here; keep UI updates working and fall back to the installer toast if needed.
    console.warn("[updates] native updater check skipped:", err);
    return null;
  }
}

export async function relaunchNativeApp(): Promise<void> {
  const { relaunch } = await import("@tauri-apps/plugin-process");
  await relaunch();
}
