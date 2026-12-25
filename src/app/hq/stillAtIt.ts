import { productApi } from "@/features/bolster-hq/products/useProducts";
import { stopSession } from "@/features/chat/lib/stopSession";
import { useChatStore } from "@/features/chat/stores/chatStore";
import { usePermissionQuestionStore } from "@/features/chat/stores/permissionQuestionStore";
import { type AgentState, agentStateOf } from "./agents/agentState";
import { PEOPLE_READ } from "./agents/whatPeopleRead";
import { goneOn } from "./failure";
import { changeWork, type LocalWork, useLocalWork } from "./localWork";
import { useParcels } from "./sendWork";

/** How often the server hears of work that goes on without anything new. Others see when
    this computer was last seen, and a computer that sleeps says nothing. */
const AGAIN_AFTER = 2 * 60_000;

/**
 * Tells the others in HQ that this computer is still at a change: that an agent works on it,
 * waits for an answer, or stopped. Never more than that.
 *
 * It says so when that changes and every two minutes in between, for work that began since
 * HQ was opened. What nobody heard, because there was no connection, is said again after
 * two minutes, also that the agent stopped. Others used to read "Working on it" for good
 * then. When the server answers that the change is no longer this person's, the agent is
 * stopped, because what it does from then on would be for nothing. Its folder and what is in
 * it stay.
 *
 * @param onLost says so to the person, in the words of the server
 * @returns what ends it
 */
export function sayStillAtIt(
  onLost: (changeId: string, work: LocalWork, why: string) => void,
): () => void {
  /** What was said last, by the claim it was said with. */
  const said = new Map<string, AgentState>();
  /** The claims with which that did not arrive. */
  const unheard = new Set<string>();
  /** The claims the server wants to hear nothing more with. */
  const over = new Set<string>();

  const say = async (changeId: string, work: LocalWork, state: AgentState) => {
    const { claim, sessionId } = work;
    said.set(claim, state);
    unheard.delete(claim);
    try {
      await productApi.codeStep(changeId, { claim, text: PEOPLE_READ[state] });
    } catch (error) {
      const became = goneOn(error);
      if (!became) unheard.add(claim);
      if (!became || over.has(claim)) return;
      over.add(claim);
      // The agent may go on with a change that was sent. It is only no news any more.
      if (became === "done") return;
      changeWork(changeId, { claim: "" });
      await stopSession(sessionId);
      onLost(changeId, work, (error as Error).message);
    }
  };

  const look = (again: boolean) => {
    const { work } = useLocalWork.getState();
    const parcels = useParcels.getState();
    for (const [changeId, one] of Object.entries(work)) {
      const { claim, sessionId } = one;
      if (!claim || !sessionId || over.has(claim) || parcels[changeId]?.step)
        continue;
      const now = agentStateOf(sessionId);
      const before = said.get(claim) ?? "idle";
      const isDue = again && (now !== "idle" || unheard.has(claim));
      if (now && (now !== before || isDue)) void say(changeId, one, now);
    }
  };

  const onChange = () => look(false);
  const timer = setInterval(() => look(true), AGAIN_AFTER);
  const stops = [
    useChatStore.subscribe(onChange),
    usePermissionQuestionStore.subscribe(onChange),
    () => clearInterval(timer),
  ];
  return () => {
    for (const stop of stops) stop();
  };
}
