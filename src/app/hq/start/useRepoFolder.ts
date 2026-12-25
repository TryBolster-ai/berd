import { useEffect, useState } from "react";
import { wordsOf } from "../failure";
import { keepRepoFolder, useLocalWork } from "../localWork";
import { findRepoFolder, pickRepoFolder, repoFolderAt } from "../repoFolders";

/** The person's own copy of a repo: the one they picked before, or one that is where people
    mostly have it. It is asked for once and then kept. One that was moved or now belongs to
    something else is asked for again.

    Picking a wrong folder says so and changes nothing else: a copy that could be used
    before can still be used. */
export function useRepoFolder(repo: string) {
  const folder = useLocalWork((s) => s.repoFolders[repo]) ?? null;
  const [looking, setLooking] = useState(true);
  const [isGood, setGood] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    let gone = false;
    const look = async () => {
      const kept = useLocalWork.getState().repoFolders[repo];
      const found = kept
        ? await repoFolderAt(kept, repo)
        : await findRepoFolder(repo);
      if (!found || gone) return;
      keepRepoFolder(repo, found);
      setGood(true);
    };
    setLooking(true);
    setGood(false);
    setError("");
    look()
      .catch((err) => !gone && setError(wordsOf(err)))
      .finally(() => !gone && setLooking(false));
    return () => {
      gone = true;
    };
  }, [repo]);

  const pick = async () => {
    try {
      const picked = await pickRepoFolder(repo);
      if (!picked) return;
      keepRepoFolder(repo, picked);
      setGood(true);
      setError("");
    } catch (err) {
      setError(wordsOf(err));
    }
  };

  return {
    /** null until there is one that can be used. */
    folder: isGood ? folder : null,
    looking,
    /** Why the kept one cannot be used, or the one that was picked last. */
    error,
    pick,
  };
}
export type RepoFolder = ReturnType<typeof useRepoFolder>;
