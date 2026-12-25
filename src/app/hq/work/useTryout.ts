import { useQuery } from "@tanstack/react-query";
import { useEffect, useRef, useState } from "react";
import { openExternalUrl } from "@/features/bolster-hq/platform/bridge";
import {
  getTryout,
  hasTryout,
  startTryout,
  stopTryout,
  type Tryout,
} from "@/shared/api/tryout";
import { wordsOf } from "../failure";

/** How often a tryout is asked how far it is. It prints a lot while it starts. */
const ASK_EVERY = 1_000;

/** Trying a change out on this computer, as the project itself says how. The address opens
    in the person's browser by itself, once it answers and only when they asked for it. It
    goes on while they look at something else, until they stop it or HQ is closed. */
export function useTryout(folder: string) {
  const [tryout, setTryout] = useState<Tryout | null>(null);
  const [error, setError] = useState("");
  const wantsToSee = useRef(false);
  const { data: possible = false } = useQuery({
    queryKey: ["hq-code-has-tryout", folder],
    enabled: Boolean(folder),
    queryFn: () => hasTryout(folder),
  });

  const goesOn = tryout !== null && tryout.state !== "stopped";
  useEffect(() => {
    if (!folder || !possible) return;
    let gone = false;
    const ask = async () => {
      const now = await getTryout(folder).catch(() => null);
      if (!gone) setTryout(now);
    };
    void ask();
    // One that does not run changes only when somebody presses a button.
    const timer = goesOn ? setInterval(ask, ASK_EVERY) : undefined;
    return () => {
      gone = true;
      clearInterval(timer);
    };
  }, [folder, possible, goesOn]);

  const url = tryout?.state === "running" ? tryout.url : null;
  useEffect(() => {
    if (!url || !wantsToSee.current) return;
    wantsToSee.current = false;
    void openExternalUrl(url);
  }, [url]);

  return {
    /** Whether the project says how it is tried at all. */
    possible,
    tryout,
    error,
    /** Starts it, or shows the one that runs. Safe to press twice. */
    start: async () => {
      setError("");
      if (url) return void openExternalUrl(url);
      wantsToSee.current = true;
      try {
        setTryout(await startTryout(folder));
      } catch (err) {
        wantsToSee.current = false;
        setError(wordsOf(err));
      }
    },
    stop: async () => {
      wantsToSee.current = false;
      try {
        await stopTryout(folder);
        setTryout(null);
      } catch (err) {
        setError(wordsOf(err));
      }
    },
  };
}
export type TryingOut = ReturnType<typeof useTryout>;
