/* HQ opens every link, once it has shown where it leads: what a link says and where it goes
   are two things, and files come from anywhere. The frame may not open a window at all, see
   stage.ts, so without this a link would do nothing.

   The editors open the links in a file with `window.open`, and the few of their own, such as
   to the licence in About, are plain links in the page. */

/** @param frame the window that the editor runs in
    @param openLink gets any address, also one that HQ will not open */
export function handOnLinks(frame, openLink) {
  frame.open = (address) => {
    if (address) openLink(String(address));
    // As when the browser does not allow a window. The editors know that.
    return null;
  };
  frame.document.addEventListener(
    "click",
    (event) => {
      const link = event.target.closest?.('a[href][target="_blank"]');
      if (!link) return;
      event.preventDefault();
      openLink(link.href);
    },
    true,
  );
}
