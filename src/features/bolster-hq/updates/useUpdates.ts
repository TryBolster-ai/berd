import { toast } from "sonner";
import { create } from "zustand";
import { isMobilePlatform, isTauriRuntime } from "../platform/bridge";
import { onRealtime } from "../platform/realtime";
import {
  installRelease,
  lookAtRelease,
  type Offer,
  reportScreensCameUp,
  restartApp,
} from "./appRelease";
import { bringDraftsBack, keepDrafts, overRestart } from "./keepDrafts";
import {
  checkNativeUpdate,
  INSTALLER_DOWNLOAD_URL,
  type NativeUpdateHandle,
  relaunchNativeApp,
} from "./nativeUpdate";
import { newestRelease, runningRelease } from "./release";
import { whenSaved } from "./whenSaved";

/* "Update available": every release of HQ shows it, in the desktop app and in a tab that
   was open before it. One click gets the release and starts HQ with it.

   Nothing is downloaded and nothing restarts before that click, because people may be in
   the middle of something. The phone apps are left out: they come from a store. */

type Phase =
  | "none"
  | "available"
  /** A signed native binary update (.app.tar.gz) is ready to install OTA. */
  | "nativeAvailable"
  /** It changes the app itself too, and this binary cannot self-update yet. */
  | "needsInstaller"
  | "downloading"
  | "restarting"
  | "failed";

interface UpdatesState {
  phase: Phase;
  /** Of the download, from 0 to 1. */
  progress: number;
}

export const useUpdates = create<UpdatesState>(() => ({
  phase: "none",
  progress: 0,
}));

const CHECK_MS = 5 * 60_000;
/** For someone who goes back and forth between windows. */
const SOONEST_MS = 60_000;
/** Which release HQ restarted for, to say how that went. */
const RESTARTED_FOR = "bolster-hq:restarted-for-release";

const PHASES: Record<Offer["kind"], Phase> = {
  nothing: "none",
  needsInstaller: "needsInstaller",
  installable: "available",
};

const isBusy = () =>
  ["downloading", "restarting"].includes(useUpdates.getState().phase);

/** The release that was looked at last, so that the app is asked about each one once. */
let lookedAt = "";
/** Pending native binary update handle from `tauri-plugin-updater`. */
let pendingNativeUpdate: NativeUpdateHandle | null = null;

async function check() {
  const running = runningRelease();
  const newest = await newestRelease();
  if (!running || !newest || isBusy()) return;

  const hasNewerUi =
    newest.id !== lookedAt &&
    newest.id !== running.id &&
    newest.committedAt > running.committedAt;

  if (!hasNewerUi) {
    // Even when UI screens are current, check if a newer native shell build is out.
    if (isTauriRuntime() && useUpdates.getState().phase === "none") {
      const native = await checkNativeUpdate();
      if (native && !isBusy()) {
        pendingNativeUpdate = native;
        useUpdates.setState({ phase: "nativeAvailable" });
      }
    }
    return;
  }

  if (isTauriRuntime()) {
    if (!newest.signed) return;
    try {
      const { id, offer } = await lookAtRelease();
      // During a release two servers answer, and this can be from the old one.
      if (id !== newest.id || isBusy()) return;
      if (offer.kind === "needsInstaller") {
        const native = await checkNativeUpdate();
        if (native && !isBusy()) {
          pendingNativeUpdate = native;
          useUpdates.setState({ phase: "nativeAvailable" });
        } else {
          useUpdates.setState({ phase: "needsInstaller" });
        }
      } else {
        useUpdates.setState({ phase: PHASES[offer.kind] });
      }
    } catch (err) {
      // Asked again next time: the files can also be some of one and some of the other.
      console.warn("[updates]", err);
      return;
    }
  } else useUpdates.setState({ phase: "available" });
  lookedAt = newest.id;
}

function rememberRestart(id: string) {
  try {
    overRestart().setItem(RESTARTED_FOR, id);
  } catch {
    // Then nothing is said about it.
  }
}

/** After the restart: says that it worked, or that the app went back to what it was. A tab
    that still got the old screens says nothing. The old server answered it, which it does
    for a moment during a release, and the button is there again. */
function tellHowItWent(running: string) {
  let wanted: string | null = null;
  try {
    wanted = overRestart().getItem(RESTARTED_FOR);
    overRestart().removeItem(RESTARTED_FOR);
  } catch {
    return;
  }
  if (wanted === running) toast.success("Bolster HQ is up to date");
  else if (wanted && isTauriRuntime())
    toast.error("The update did not start", {
      description: "This is the version you had. The next update may fix it.",
    });
}

const tellAboutInstaller = () =>
  toast("This update needs a new installer", {
    description:
      "It changes the app itself. Download the newest Bolster HQ installer once — future updates will install automatically.",
    action: {
      label: "Download installer",
      onClick: () => {
        window.open(INSTALLER_DOWNLOAD_URL, "_blank", "noopener,noreferrer");
      },
    },
  });

/** Only loaded here, because Berd's chats are no part of HQ in a browser. */
const whatStopsOnRestart = async () =>
  isTauriRuntime()
    ? (await import("./localAgents")).whatStopsOnRestart()
    : null;

/** Gets the release and starts HQ with it.
    @param isAgreed that agents on this computer stop */
export async function update(isAgreed = false) {
  const { phase } = useUpdates.getState();
  if (isBusy() || phase === "none") return;
  if (phase === "needsInstaller") {
    const native = await checkNativeUpdate();
    if (!native) {
      tellAboutInstaller();
      return;
    }
    pendingNativeUpdate = native;
    useUpdates.setState({ phase: "nativeAvailable" });
  }
  const activePhase = useUpdates.getState().phase;
  const stopsDescription = isAgreed ? null : await whatStopsOnRestart();
  if (stopsDescription) {
    toast("The update stops agents on this computer", {
      description: stopsDescription,
      action: { label: "Update anyway", onClick: () => void update(true) },
    });
    return;
  }
  // Clicked twice, while that was looked up.
  if (isBusy()) return;
  useUpdates.setState({ phase: "downloading", progress: 0 });
  try {
    if (activePhase === "nativeAvailable") {
      const native = pendingNativeUpdate ?? (await checkNativeUpdate());
      if (!native) {
        useUpdates.setState({ phase: "needsInstaller" });
        tellAboutInstaller();
        return;
      }
      await native.downloadAndInstall((progress) =>
        useUpdates.setState({ progress }),
      );
      useUpdates.setState({ phase: "restarting" });
      if (!(await whenSaved())) {
        useUpdates.setState({ phase: "nativeAvailable" });
        toast.error("Something here is not saved yet", {
          description: "Update again once it is, so that it is not lost.",
        });
        return;
      }
      keepDrafts();
      await relaunchNativeApp();
      return;
    }

    let id = lookedAt;
    if (isTauriRuntime()) {
      // Looked at again: there may have been another one since the button came.
      const { offer, ...newest } = await lookAtRelease();
      id = newest.id;
      if (offer.kind === "needsInstaller") {
        const native = await checkNativeUpdate();
        if (native) {
          await native.downloadAndInstall((progress) =>
            useUpdates.setState({ progress }),
          );
          useUpdates.setState({ phase: "restarting" });
          if (!(await whenSaved())) {
            useUpdates.setState({ phase: "nativeAvailable" });
            toast.error("Something here is not saved yet", {
              description: "Update again once it is, so that it is not lost.",
            });
            return;
          }
          keepDrafts();
          await relaunchNativeApp();
          return;
        }
        useUpdates.setState({ phase: "needsInstaller" });
        tellAboutInstaller();
        return;
      }
      // Was offered a moment ago, so the old server answered.
      if (offer.kind === "nothing") throw new Error("The release is gone");
      await installRelease(offer.files, (progress) =>
        useUpdates.setState({ progress }),
      );
    }
    useUpdates.setState({ phase: "restarting" });
    if (!(await whenSaved())) {
      useUpdates.setState({ phase: "available" });
      toast.error("Something here is not saved yet", {
        description: "Update again once it is, so that it is not lost.",
      });
      return;
    }
    rememberRestart(id);
    keepDrafts();
    if (isTauriRuntime()) await restartApp();
    else window.location.reload();
  } catch (err) {
    console.error("[updates]", err);
    useUpdates.setState({ phase: "failed" });
  }
}

/** Once HQ is on screen. Not before: a release that fails is no success, and the drafts
    are for the one that the app goes back to. */
export function screensCameUp() {
  reportScreensCameUp();
  bringDraftsBack();
  const running = runningRelease();
  if (running) tellHowItWent(running.id);
}

/** Looks for a newer release now and then. Also whenever the connection to HQ's server is
    back: a release starts that server again, so people see it within seconds. */
export function connectUpdates() {
  const running = runningRelease();
  if (!running || isMobilePlatform()) return () => {};
  let last = 0;
  const look = () => {
    last = Date.now();
    void check();
  };
  const onFocus = () => {
    if (Date.now() - last >= SOONEST_MS) look();
  };
  look();
  const timer = setInterval(look, CHECK_MS);
  const stop = onRealtime("connected", look);
  window.addEventListener("focus", onFocus);
  return () => {
    clearInterval(timer);
    stop();
    window.removeEventListener("focus", onFocus);
  };
}
