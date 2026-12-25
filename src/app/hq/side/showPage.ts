import { sameAddress } from "../browser/address";
import { openPage } from "../browser/pages";
import { useBrowser } from "../browser/store";
import { addressOfPreview } from "./preview/addressOfPreview";
import { showTab } from "./side";
import { pageTab, tabOf } from "./tabs";

/** Shows an address in the panel, because the person pressed something. What is open already
    comes to the front instead of opening twice, and the address of what runs goes to Preview.
    Only that one address: another page of the same server gets a tab of its own, so that
    Preview stays where the person is. */
export function showAddress(changeId: string, url: string) {
  const running = addressOfPreview(changeId);
  if (running && sameAddress(running, url)) return showTab(changeId, "preview");
  const open = useBrowser
    .getState()
    .pages.find(
      (page) =>
        page.changeId === changeId &&
        tabOf(page) === pageTab(page.id) &&
        sameAddress(
          page.address || ("url" in page.target ? page.target.url : ""),
          url,
        ),
    );
  showTab(changeId, pageTab(open?.id ?? openPage(changeId, { url })));
}

/** With the cursor in the address field. */
export const showEmptyPage = (changeId: string) =>
  showTab(changeId, pageTab(openPage(changeId, { url: "about:blank" })));
