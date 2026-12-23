import { readInitialShellMode } from "@/app/shellMode";
import "./entry.css";

/* The first code to run, in the desktop app and in a browser. It only picks which app to
   load.

   A browser gets Bolster HQ by itself. It used to get the whole Berd desktop app around
   it as well, which it cannot use, and that made up most of what it had to download
   before anything showed. The desktop app has all of it on disk, and needs it for its
   session windows and for switching to classic Berd. */

const params = new URLSearchParams(window.location.search);
const isDesktop = "__TAURI_INTERNALS__" in window;
const isBerdWindow = params.has("sessionKey") || params.has("voiceBuddy");

if (isDesktop || isBerdWindow || readInitialShellMode() === "classic") {
  void import("./main");
} else {
  const root = document.getElementById("root");
  root?.setAttribute("data-opening", "");
  import("@/app/web/HqWeb").catch((error: unknown) => {
    console.error("Bolster HQ could not be loaded:", error);
    if (!root) return;
    // Plain text, because what would draw something better is what did not arrive.
    root.textContent = "Bolster HQ could not be loaded. Reload to try again.";
    root.setAttribute("data-opening", "failed");
  });
}
