import { useMemo } from "react";
import type { LinkHost } from "@/shared/ui/LinkHost";
import { addressOf } from "../browser/address";
import { useHasBrowser } from "../browser/pages";
import { fileKind } from "./fileKind";
import { showAddress } from "./showPage";
import { offerTab, showTab } from "./side";
import { useSideChoices } from "./sideChoices";
import { fileTab } from "./tabs";

/** Shows links and files of the conversation in the panel. null where the app cannot show
    pages, and when the person switched "Open links here" off. Then everything is as it was
    without a panel, with the question for unknown sites. */
export function useLinksToPanel(changeId: string): LinkHost | null {
  const hasBrowser = useHasBrowser();
  const linksHere = useSideChoices((s) => s.linksHere);
  return useMemo(
    () => (hasBrowser && linksHere ? toPanelOf(changeId) : null),
    [changeId, hasBrowser, linksHere],
  );
}

const toPanelOf = (changeId: string): LinkHost => ({
  openPage: (address) => {
    const url = addressOf(address);
    if (url) showAddress(changeId, url);
    return url !== null;
  },
  openFile: (path, isAsked) => {
    if (!fileKind(path)) return false;
    (isAsked ? showTab : offerTab)(changeId, fileTab(path));
    return true;
  },
});
