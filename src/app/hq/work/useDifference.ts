import { useQuery } from "@tanstack/react-query";
import { useEffect } from "react";
import type { AgentState } from "../agents/agentState";
import { wordsOf } from "../failure";
import type { LocalWork } from "../localWork";
import { changesIn, neverSent } from "../workFolder";

/** While an agent writes, new lines show at least this often. */
const WHILE_WORKING = 8_000;

/** What is different in the folder of a change, and what of it was never sent. It is looked
    at again while the agent works, once it is done, and when the person comes back to HQ,
    because they may have changed something with another program. */
export function useDifference(
  work: LocalWork,
  baseBranch: string,
  agent: AgentState,
) {
  const { folder, sent } = work;
  const difference = useQuery({
    queryKey: ["hq-code-difference", folder, baseBranch, sent],
    enabled: Boolean(folder),
    queryFn: async () => ({
      all: await changesIn(work, baseBranch),
      unsent: await neverSent(work, baseBranch),
    }),
    // Sending changes what is compared with. The files stay on the page while they are
    // looked at again, and none of them count as unsent, because they went a moment ago.
    // Without that the dialog that is sending them would go in the middle of it.
    placeholderData: (before, query) =>
      before && query?.queryKey[1] === folder
        ? { all: before.all, unsent: [] }
        : undefined,
    refetchInterval: agent === "working" ? WHILE_WORKING : false,
    refetchOnWindowFocus: true,
  });
  const { refetch } = difference;
  useEffect(() => {
    if (folder && agent !== "working") void refetch();
  }, [folder, agent, refetch]);
  return {
    files: difference.data?.all ?? null,
    unsent: difference.data?.unsent ?? null,
    error: difference.error ? wordsOf(difference.error) : "",
  };
}
export type Difference = ReturnType<typeof useDifference>;
