import { FaIcon, type FaIconName } from "../components/FaIcon";
import { isTauriRuntime } from "../platform/bridge";
import { update, useUpdates } from "./useUpdates";

/** Wherever HQ can get stuck: in the bar at the top, on the sign-in screen and where HQ
    says that it failed. Only while there is an update. Yellow, because it is the one thing
    there that waits for the person. */
export function UpdateButton() {
  const phase = useUpdates((s) => s.phase);
  const percent = useUpdates((s) => Math.floor(s.progress * 100));
  if (phase === "none") return null;

  const isBusy = phase === "downloading" || phase === "restarting";
  const label = {
    available: "Update available",
    nativeAvailable: "Update available",
    needsInstaller: "Update available",
    downloading: isTauriRuntime() ? `Downloading ${percent}%` : "Updating…",
    restarting: "Restarting…",
    failed: "Update failed. Try again",
  }[phase];
  const icon: FaIconName = isBusy
    ? "refresh"
    : phase === "failed"
      ? "warning"
      : "download";
  return (
    <button
      type="button"
      data-mod-safe
      onClick={() => void update()}
      aria-disabled={isBusy}
      aria-label={label}
      className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-(--b-radius) text-xs font-medium tabular-nums whitespace-nowrap"
      // Where HQ says that it failed there are none of its colours.
      style={{ background: "var(--b-yellow, #fbff00)", color: "#1c1a1b" }}
      title={
        isBusy
          ? label
          : phase === "needsInstaller"
            ? "This update needs a new installer"
            : "Get the newest Bolster HQ and restart it"
      }
    >
      <FaIcon name={icon} className="w-3.5 h-3.5" spin={isBusy} />
      {/* A phone has no room for it beside the button of the sidebar. */}
      <span className="hidden sm:inline">{label}</span>
    </button>
  );
}
