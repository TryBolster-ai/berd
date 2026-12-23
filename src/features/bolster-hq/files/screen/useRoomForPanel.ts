import { useEffect } from "react";
import { useBolsterHqStore } from "../../store/useBolsterHqStore";
import { useMedia } from "../ui/useMedia";

/** HQ's sidebar, a panel and the file beside each other, with less than 600 px left for
    the file. Below that range the sidebar is not beside anything: it opens over HQ. */
const CROWDED = "(min-width: 768px) and (max-width: 1199px)";

/**
 * Folds HQ's sidebar away while a panel is open beside a file and there is no room for
 * both, and gives it back afterwards. At 1024 px the file had 420 px left, and at 900 px
 * no more than 220.
 *
 * The sidebar and not the panel, because people read the file and what was said about it
 * side by side. Whoever opens the sidebar meanwhile keeps it, and one that they had folded
 * away themselves stays that way.
 */
export function useRoomForPanel(hasPanel: boolean) {
  const isCrowded = useMedia(CROWDED) && hasPanel;
  useEffect(() => {
    const { getState, setState, subscribe } = useBolsterHqStore;
    if (!isCrowded || getState().sidebarCollapsed) return;
    setState({ sidebarCollapsed: true });
    let isOurs = true;
    const stop = subscribe((s) => {
      if (!s.sidebarCollapsed) isOurs = false;
    });
    return () => {
      stop();
      if (isOurs) setState({ sidebarCollapsed: false });
    };
  }, [isCrowded]);
}
