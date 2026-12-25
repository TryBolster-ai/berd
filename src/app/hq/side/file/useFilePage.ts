import { useEffect, useState } from "react";
import type { Target } from "@/shared/api/browser";
import { fileStatErrorKind, readTextFile, statFile } from "@/shared/api/system";
import { openPage } from "../../browser/pages";
import { pageOf } from "../../browser/store";
import { wordsOf } from "../../failure";
import { namesNeighbours } from "../fileKind";
import { filePage } from "../tabs";

/** How often it is looked at while it is in front. As often as the chat's own viewer does. */
const LOOK_EVERY = 2_000;

/** What the page of a file shows. */
interface Shown {
  /** Tells one version of the file from another. */
  version: string;
  /** What the page does without: files that lie beside it, or the end of a very long text. */
  lacks: "neighbours" | "end" | null;
}

/** By the id of the page. The page stays when another tab is in front, and coming back must
    not begin the video anew. */
const shownIn = new Map<string, Shown>();

async function read(
  path: string,
  kind: "html" | "media",
): Promise<{ target: Target; lacks: Shown["lacks"] }> {
  if (kind === "media") return { target: { file: path }, lacks: null };
  const { contents, truncated } = await readTextFile(path);
  return {
    target: { html: contents },
    lacks: truncated ? "end" : namesNeighbours(contents) ? "neighbours" : null,
  };
}

/** Shows a file as a page of the browser and follows it while the agent goes on writing. When
    it is gone, or cannot be read for a moment, what was shown last stays. */
export function useFilePage(
  changeId: string,
  path: string,
  kind: "html" | "media",
) {
  const id = filePage(changeId, path);
  const [shown, setShown] = useState(() =>
    pageOf(id) ? shownIn.get(id) : undefined,
  );
  const [problem, setProblem] = useState<{
    words: string;
    isGone: boolean;
  } | null>(null);
  const [again, setAgain] = useState(0);

  // biome-ignore lint/correctness/useExhaustiveDependencies: and when it is asked for again
  useEffect(() => {
    let isOver = false;
    let isLooking = false;
    const look = async () => {
      if (isLooking) return;
      isLooking = true;
      try {
        const { byteSize, modifiedAtNs, changedAtNs } = await statFile(path);
        const version = `${byteSize} ${modifiedAtNs} ${changedAtNs}`;
        const isSame = pageOf(id) && shownIn.get(id)?.version === version;
        // Written to while it was read? Then it is another version at the next look.
        const { target, lacks } = isSame
          ? { target: null, lacks: null }
          : await read(path, kind);
        if (isOver) return;
        setProblem(null);
        if (!target) return;
        const now = { version, lacks };
        shownIn.set(id, now);
        setShown(now);
        openPage(changeId, target, id);
      } catch (error) {
        if (isOver) return;
        const isGone = fileStatErrorKind(error) === "missing";
        setProblem({
          isGone,
          words: isGone ? "It is not there any more" : wordsOf(error),
        });
      } finally {
        isLooking = false;
      }
    };
    void look();
    const timer = setInterval(() => {
      if (document.visibilityState !== "hidden") void look();
    }, LOOK_EVERY);
    return () => {
      isOver = true;
      clearInterval(timer);
    };
  }, [changeId, id, path, kind, again]);

  /** From where a link in it led. The file is read anew: the page may have slept since, or
      tried an address once more, and then remembers only that. */
  const goBack = () => {
    shownIn.delete(id);
    setAgain(again + 1);
  };
  return { id, shown, problem, goBack };
}
