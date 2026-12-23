import { useCallback, useEffect, useRef, useState } from "react";
import { fileApi } from "../../api";
import type { FileVersion, HqFile } from "../../types";
import { createPauses, isRefusal } from "../refusal";
import { addressEnded } from "./addressEnded";

/**
 * The address a video or sound plays from. A new one when someone put another version in
 * the file, and when the old one ended, because HQ was restarted or it was open for half
 * a day.
 */
export function usePlayAddress(file: HqFile, version: FileVersion | null) {
  const [url, setUrl] = useState<string | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [cannotPlay, setCannotPlay] = useState(false);
  const since = useRef(0);
  const load = useRef(() => {});
  const { id, rev } = file;
  const versionId = version?.id;

  // biome-ignore lint/correctness/useExhaustiveDependencies: another rev is another video
  useEffect(() => {
    let isLatest = true;
    let later: ReturnType<typeof setTimeout> | undefined;
    const pauses = createPauses();
    const start = async () => {
      clearTimeout(later);
      try {
        const address = await fileApi.playAddress(id, versionId);
        if (!isLatest) return;
        since.current = Date.now();
        setCannotPlay(false);
        setProblem(null);
        setUrl(address);
      } catch (err) {
        if (!isLatest) return;
        setProblem((err as Error).message);
        if (!isRefusal(err)) later = setTimeout(start, pauses.next());
      }
    };
    load.current = () => void start();
    void start();
    return () => {
      isLatest = false;
      clearTimeout(later);
    };
  }, [id, rev, versionId]);

  return {
    url,
    problem,
    /** The browser said that it cannot play this. */
    cannotPlay,
    retry: useCallback(() => load.current(), []),
    /** For when the player stops with an error. */
    failed: useCallback((isLost: boolean) => {
      if (addressEnded(isLost, since.current)) load.current();
      else setCannotPlay(true);
    }, []),
  };
}
