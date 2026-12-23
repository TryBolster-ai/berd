const STORAGE_KEY = "bolster-hq:shell-mode";

/** Which app fills the window: Bolster HQ, or the Berd desktop app it is built on. */
export type ShellMode = "bolster-hq" | "classic";

/** The address can say so (`?mode=classic`), and a link to a file is one into HQ: it used
    to open Berd for whoever had switched to that, without the file. Then what this device
    used last. HQ otherwise. */
export function readInitialShellMode(): ShellMode {
  try {
    const params = new URLSearchParams(window.location.search);
    if (params.get("mode") === "classic") return "classic";
    if (params.get("mode") === "hq") return "bolster-hq";
    // As files/links.ts makes them.
    if (new URLSearchParams(window.location.hash.slice(1)).has("file"))
      return "bolster-hq";
    const stored = window.localStorage.getItem(STORAGE_KEY);
    if (stored === "classic" || stored === "bolster-hq") return stored;
  } catch {
    // Ignore storage read errors in restricted contexts.
  }
  return import.meta.env.MODE === "test" ? "classic" : "bolster-hq";
}

export function storeShellMode(mode: ShellMode) {
  try {
    window.localStorage.setItem(STORAGE_KEY, mode);
  } catch {
    // Ignore storage write errors.
  }
}
