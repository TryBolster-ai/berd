import { productApi } from "@/features/bolster-hq/products/useProducts";
import { isSessionRunning } from "@/features/chat/lib/sessionActivity";
import { stopSession } from "@/features/chat/lib/stopSession";
import { useChatStore } from "@/features/chat/stores/chatStore";
import { usePermissionQuestionStore } from "@/features/chat/stores/permissionQuestionStore";
import { setKeepAwake } from "@/shared/api/keepAwake";
import { type AgentState, agentStateOf } from "./agents/agentState";
import { PEOPLE_READ } from "./agents/whatPeopleRead";
import { goneOn } from "./failure";
import {
  changeWork,
  keepWork,
  type LocalWork,
  useLocalWork,
  workOn,
} from "./localWork";
import { useParcels } from "./sendWork";

/** How often the server hears of work that goes on without anything new. Others see when
    this computer was last seen, and a computer that sleeps says nothing. */
const AGAIN_AFTER = 2 * 60_000;

/**
 * Tells the others in HQ that this computer is still at a change: that an agent works on it,
 * waits for an answer, or stopped. Never more than that.
 *
 * Also keeps the computer awake while an agent is actively working (and lets it sleep again
 * once every agent is idle or waiting for the person), and records `wasAtIt` on `LocalWork`
 * while a turn runs so a quit or update that cuts the engine off can say "It was cut off"
 * with "Go on" instead of looking as if the agent finished cleanly.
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
  let heldAwake = false;

  const updateAwake = (shouldStayAwake: boolean) => {
    if (shouldStayAwake === heldAwake) return;
    heldAwake = shouldStayAwake;
    void setKeepAwake(shouldStayAwake);
  };

  const clearWasAtIt = (changeId: string) => {
    const current = workOn(changeId);
    if (!current || !("wasAtIt" in current)) return;
    const { wasAtIt: _cleared, ...rest } = current;
    keepWork(changeId, rest);
  };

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
      clearWasAtIt(changeId);
      changeWork(changeId, { claim: "" });
      await stopSession(sessionId);
      const { wasAtIt: _ignored, ...cleanWork } = work;
      onLost(changeId, cleanWork, (error as Error).message);
    }
  };

  const look = (again: boolean) => {
    const { work } = useLocalWork.getState();
    const parcels = useParcels.getState();
    let anyWorking = false;

    for (const [changeId, one] of Object.entries(work)) {
      const { claim, sessionId } = one;
      const now = sessionId ? agentStateOf(sessionId) : null;
      if (now === "working" && claim && !over.has(claim)) {
        anyWorking = true;
        if (!one.wasAtIt) changeWork(changeId, { wasAtIt: true });
      } else if ((now !== null || !claim || over.has(claim)) && one.wasAtIt) {
        // Only clear when the conversation actually reached `waiting` or `idle` in this run
        // (or lost its claim). After a restart `now` is `null`, preserving `wasAtIt`.
        clearWasAtIt(changeId);
      }

      if (!claim || !sessionId || over.has(claim) || parcels[changeId]?.step)
        continue;
      const before = said.get(claim) ?? "idle";
      const isDue = again && (now !== "idle" || unheard.has(claim));
      if (now && (now !== before || isDue)) void say(changeId, one, now);
    }

    if (!anyWorking) {
      const questions =
        usePermissionQuestionStore.getState().questionsBySessionId;
      const chats = Object.entries(useChatStore.getState().sessionStateById);
      anyWorking = chats.some(
        ([id, chat]) =>
          isSessionRunning(chat.chatState) && !questions[id]?.length,
      );
    }
    updateAwake(anyWorking);
  };

  const onChange = () => look(false);
  const timer = setInterval(() => look(true), AGAIN_AFTER);
  const stops = [
    // Only react when session running states change, not on every streamed text token.
    useChatStore.subscribe((now, before) => {
      if (now.sessionStateById !== before.sessionStateById) look(false);
    }),
    usePermissionQuestionStore.subscribe(onChange),
    useLocalWork.subscribe(onChange),
    () => clearInterval(timer),
    () => updateAwake(false),
  ];
  look(false);
  return () => {
    for (const stop of stops) stop();
  };
}
