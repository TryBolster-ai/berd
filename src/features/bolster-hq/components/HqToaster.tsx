import type { CSSProperties } from "react";
import { Toaster } from "@/shared/ui/sonner";
import { useBolsterHqStore } from "../store/useBolsterHqStore";

/* Pop-up messages in HQ's own colours. They used to follow Berd's theme, which
   follows the computer, so with HQ light on a dark computer they were white on
   white. Solid, because the text under a see-through one showed through. */
export function HqToaster() {
  const dark = useBolsterHqStore((s) => s.theme === "dark");
  return (
    // Only passes HQ's colours down, as they are without mods. It takes up no space
    // of its own.
    <div className={`b-own-colors contents ${dark ? "bolster-dark" : ""}`}>
      <Toaster
        theme={dark ? "dark" : "light"}
        position="top-right"
        offset={{ top: 56, right: 16 }}
        style={
          {
            "--normal-bg": "var(--b-white)",
            "--normal-text": "var(--b-pitch)",
            "--normal-border": "var(--b-line-card)",
            "--border-radius": "var(--b-radius-card)",
          } as CSSProperties
        }
      />
    </div>
  );
}
