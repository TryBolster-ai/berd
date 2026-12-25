import { useEffect, useState } from "react";
import { hostOf } from "../../browser/address";
import { movePage, openPage, usePage } from "../../browser/pages";
import { pageOf } from "../../browser/store";
import { previewPage } from "../tabs";

/** A server can answer before it is done, and one that starts anew while the agent edits is
    gone for a moment. */
const TRY_EVERY = 1_000;
const MOST_TRIES = 10;

/** The page that shows what runs. It is opened when Preview is looked at, and loads again by
    itself while it cannot be reached. That holds only for what runs: where a link in it led
    to is an ordinary page. */
export function usePreviewPage(changeId: string, url: string) {
  const id = previewPage(changeId);
  const page = usePage(id);
  const [tries, setTries] = useState(0);
  const [wasOpened, setOpened] = useState(false);
  useEffect(() => {
    if (!pageOf(id)) openPage(changeId, { url }, id);
    setOpened(true);
  }, [changeId, id, url]);

  const trouble =
    page?.trouble?.is === "failed" &&
    hostOf(page.trouble.address) === hostOf(url)
      ? page.trouble
      : null;
  const isThere = Boolean(page?.address && !page.loading && !page.trouble);
  // Only once it has stayed. With each new try it looks for a moment as if the page that was
  // there before was back, and then it would be tried for ever and nobody be told why.
  useEffect(() => {
    if (!isThere) return;
    const timer = setTimeout(() => setTries(0), 2 * TRY_EVERY);
    return () => clearTimeout(timer);
  }, [isThere]);
  useEffect(() => {
    if (!trouble || tries >= MOST_TRIES) return;
    const timer = setTimeout(() => {
      setTries(tries + 1);
      movePage(id, "reload");
    }, TRY_EVERY);
    return () => clearTimeout(timer);
  }, [id, trouble, tries]);

  /** It closed itself, or crashed over and over. */
  const isGone = wasOpened && !page;
  const hasGivenUp = trouble !== null && tries >= MOST_TRIES;
  return {
    id,
    /** Why it does not open, once it was tried long enough. */
    failure: isGone ? "It closed by itself" : hasGivenUp ? trouble.words : null,
    isTrying: !hasGivenUp && !isThere && (trouble !== null || tries > 0),
    tryAgain: () => {
      setTries(0);
      if (isGone) openPage(changeId, { url }, id);
      else movePage(id, "reload");
    },
  };
}
