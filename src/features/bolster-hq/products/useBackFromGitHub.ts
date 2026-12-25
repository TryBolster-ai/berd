import { useEffect } from "react";
import type { Change } from "./types";
import { productApi } from "./useProducts";

/** People can also merge on GitHub and come back. HQ would notice within five minutes,
    and until then ask them to merge what they merged. So it looks when the page opens and
    each time the window gets its focus back, while the change waits for a person. */
export function useBackFromGitHub(change: Change) {
  const { id, status } = change;
  useEffect(() => {
    if (status !== "ready") return;
    // Nothing to say when it fails: HQ looks by itself a little later.
    const look = () => void productApi.lookAt(id).catch(() => {});
    look();
    window.addEventListener("focus", look);
    return () => window.removeEventListener("focus", look);
  }, [id, status]);
}
