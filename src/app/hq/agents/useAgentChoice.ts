import { useState } from "react";
import { useAgentProviderStatus } from "@/features/providers/hooks/useAgentProviderStatus";
import { useLocalWork } from "../localWork";
import {
  BOLSTER_HQ,
  CLAUDE_CODE,
  type HowItWorks,
  modeFor,
} from "./howItWorks";
import { useEngine } from "./useEngine";

/** Which agent a person starts with and how much it asks: what they pick here, or else
    their last choice on this computer, or else the built-in Bolster HQ harness (falling back
    to Claude Code or any ready agent when Bolster HQ is absent in tests). It used to prefer
    Claude Code first. One that cannot be used any more, such as after signing out, is passed
    over, and with it how much that one asked: nobody said that another one may do as much. */
export function useAgentChoice() {
  const engine = useEngine();
  const { readyAgentIds, loading } = useAgentProviderStatus();
  const last = useLocalWork((s) => s.last);
  const [picked, setPicked] = useState<HowItWorks | null>(null);

  // Before the engine runs, an agent can count as ready that nobody has set up.
  const known = engine.state === "ready" && !loading;
  const wanted = [picked, last].find((how) =>
    how ? readyAgentIds.has(how.harness) : false,
  );
  const harness =
    wanted?.harness ??
    (readyAgentIds.has(BOLSTER_HQ)
      ? BOLSTER_HQ
      : readyAgentIds.has(CLAUDE_CODE)
        ? CLAUDE_CODE
        : [...readyAgentIds][0]);
  const how: HowItWorks | null =
    known && harness
      ? {
          harness,
          mode: modeFor(harness, wanted?.mode),
          ...(wanted?.effort ? { effort: wanted.effort } : {}),
        }
      : null;

  return {
    engine,
    /** null while it is not known yet, and when no agent can be used. */
    how,
    /** Nobody is signed in to any agent here. */
    nobody: known && !harness,
    pick: (change: Partial<HowItWorks>) => {
      if (!how) return;
      const next = { ...how, ...change };
      setPicked({ ...next, mode: modeFor(next.harness, next.mode) });
    },
  };
}
