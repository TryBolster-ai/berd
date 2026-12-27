import { useEffect, useState } from "react";
import { getTryout, type Tryout } from "@/shared/api/tryout";

/** Fast while starting (startup logs stream quickly); relaxed once running so we do not
    copy full dev-server logs over IPC every second while the agent codes. */
const ASK_WHILE_STARTING = 1_000;
const ASK_WHILE_RUNNING = 3_000;

const isSame = (a: Tryout | null | undefined, b: Tryout | null) =>
  a && b ? a.url === b.url && a.state === b.state && a.log === b.log : a === b;

/** What runs for a folder, or ran and stopped by itself. null when nothing does, undefined
    until that is known. It goes on while the person looks at something else, until they stop
    it or HQ is closed. */
export function useRun(folder: string) {
  const [run, setRun] = useState<Tryout | null>();
  const runState = run?.state;
  const pollMs =
    runState === "starting"
      ? ASK_WHILE_STARTING
      : runState === "running"
        ? ASK_WHILE_RUNNING
        : 0;
  useEffect(() => {
    if (!folder) return;
    let isOld = false;
    const ask = async () => {
      const now = await getTryout(folder).catch(() => null);
      // The whole page is drawn with it, the conversation too, so only when it is different.
      if (!isOld) setRun((before) => (isSame(before, now) ? before : now));
    };
    void ask();
    // One that does not run changes only when somebody presses a button.
    const timer = pollMs ? setInterval(ask, pollMs) : undefined;
    return () => {
      isOld = true;
      clearInterval(timer);
    };
  }, [folder, pollMs]);
  return [run, setRun] as const;
}
