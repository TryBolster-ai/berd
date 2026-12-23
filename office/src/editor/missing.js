/** Notices when a part of the editor does not come: HQ's server stopped for a moment, the
    connection broke off, or a new version of HQ went out and the files of this one are
    gone.

    The editor says nothing of that itself. Without one of its scripts it never starts, and
    without another one it opens the file and then stops as if something in the file were
    wrong. HQ said so too, and offered to go back to the last saved version, while nothing
    was wrong with the file.

    While the editor opens, every script, style and list counts that it fetches: starting
    again is cheap then. Once the file is on screen only the scripts count that it cannot be
    without. It asks again by itself for the others, and for fonts, see stopping.js. Pictures
    of buttons never count.

    @param app what the editor's page finds as `parent.APP`. That page calls `watchParts`
    before its first script, see build/patches.mjs
    @param document of the page around the editor
    @param onMissing is called once, at the first part that does not come */
export function noticeMissing({ app, document, onMissing }) {
  let isOpening = true;
  let isMissing = false;
  let isThere = false;
  const miss = (address) => {
    if (isMissing) return;
    isMissing = true;
    console.error("[office] this did not come:", address);
    onMissing();
  };

  app.watchParts = (frame) => {
    isThere = true;
    const onError = ({ target }) => {
      const isPart =
        target.localName === "script" || target.localName === "link";
      // What require.js fetches has a name on it. It asks for each only once.
      if (isPart && (isOpening || target.dataset.requiremodule))
        miss(target.src || target.href);
    };
    frame.addEventListener("error", onError, true);

    const { fetch } = frame;
    frame.fetch = async (...asked) => {
      const missed = () => isOpening && miss(String(asked[0]?.url ?? asked[0]));
      try {
        const answer = await fetch.apply(frame, asked);
        if (!answer.ok) missed();
        return answer;
      } catch (err) {
        missed();
        throw err;
      }
    };
  };
  // The page itself. What the browser shows instead of it does not call `watchParts`.
  const onLoad = ({ target }) => {
    if (target.localName === "iframe" && !isThere) miss(target.src);
  };
  document.addEventListener("load", onLoad, true);

  return {
    /** The file is on screen. */
    opened() {
      isOpening = false;
    },
  };
}
