import { type AcpBackendId, LOCAL_BACKEND_ID } from "./acpBackendId";
import { captureBackendConnectionGeneration } from "./acpConnection";
import {
  getClientForSession,
  getSessionBackend,
  getWireSessionId,
} from "./acpSessionBackends";
import { checkDirectoriesExist } from "./pathResolver";

/* An agent acts on the folder it starts in before it is asked anything: it reads settings
   there, and some of those are commands. Whoever shows the chats may know that a folder has
   to be looked at first, so they get a say here, before every start.

   Asked by the calls to Goose themselves (acpApi.ts), and no longer by those who make them:
   six of them had forgotten to, and the next one would have. An error that says why comes
   back to the caller like any other error of the call. Without a guard every agent starts
   at once, and a guard that is not concerned lets it pass. Nobody here knows what is looked
   at, nor for whose sake.

   Not asked for a word to an agent that this window started, because it runs and has read
   what it reads: a prompt, another model, how much it asks. When the connection to Goose was
   lost it counts as stopped, since Goose may have been started anew, and the next word asks.

   Two starts are not seen here. Goose stops an agent that was idle while a hundred others
   were used, and calls it again without telling anybody. And the small apps inside a
   conversation talk to Goose directly; they are shown in one that was opened, so its agent
   runs. In both somebody looked at the folder when this window opened the conversation. */

export interface AgentStart {
  /** Missing for a conversation that is about to be made. */
  sessionId?: string;
  /** Where the agent will work. Missing when nobody knows. */
  workingDir?: string;
}

/** May take as long as a person needs to answer, and rejects when the agent must not start,
    best with an {@link AgentStartRefusedError}. */
export type AgentStartGuard = (start: AgentStart) => Promise<void>;

/** The agent was not started. The message is for the person, and says what they can do. */
export class AgentStartRefusedError extends Error {
  override name = "AgentStartRefusedError";
}

/** Also when somebody on the way put it into an error of their own. */
export const isAgentStartRefused = (error: unknown): error is Error =>
  error instanceof Error &&
  (error instanceof AgentStartRefusedError || isAgentStartRefused(error.cause));

const PASS: unique symbol = Symbol("the guard was asked");
/** Shows that the guard was asked and let the agent start. One start can be several calls to
    Goose, such as one that opens the conversation and one that picks its agent. Whoever
    makes them asks once, before the first, and hands this to each. */
export type AgentStartPass = typeof PASS;

let guard: AgentStartGuard | null = null;

export function setAgentStartGuard(next: AgentStartGuard | null): void {
  guard = next;
}

/** The agents that this window started on this computer, by conversation. */
const agents = new Map<
  string,
  { workingDir?: string; isRunning: () => boolean }
>();

/**
 * Has to be awaited before anything that makes Goose start an agent. When it rejects, that
 * must not happen. Nothing else may wait for it or be timed meanwhile.
 *
 * An agent on another computer is none of the guard's business: it cannot look there.
 *
 * @returns nothing when there was nothing to ask.
 */
export async function beforeAgentStarts({
  sessionId,
  backendId = sessionId ? getSessionBackend(sessionId) : LOCAL_BACKEND_ID,
  startsAnew = false,
  pass,
  ...start
}: AgentStart & {
  /** For a conversation that is not made yet. Of any other it is known. */
  backendId?: AcpBackendId;
  /** Goose stops the agent that runs and starts it again. */
  startsAnew?: boolean;
  /** This is part of a start that the guard was asked about. */
  pass?: AgentStartPass;
}): Promise<AgentStartPass | undefined> {
  if (!guard || pass || backendId !== LOCAL_BACKEND_ID) return pass;
  const agent = sessionId ? agents.get(sessionId) : undefined;
  const { workingDir = agent?.workingDir } = start;
  const goesOn = agent?.isRunning() && agent.workingDir === workingDir;
  if (goesOn && !startsAnew) return;
  await guard({
    sessionId,
    workingDir: workingDir ?? (sessionId && (await folderOf(sessionId))),
  });
  return PASS;
}

/**
 * The same before a conversation gets another folder, where its agent is started anew.
 *
 * When none runs, Goose starts one in the old folder first, only to stop it again, so that
 * one is asked about too. Not when it is gone: nothing in it can run, and people have to get
 * their conversation out of there.
 */
export async function beforeAgentMoves(
  sessionId: string,
  workingDir: string,
): Promise<AgentStartPass | undefined> {
  if (!guard || getSessionBackend(sessionId) !== LOCAL_BACKEND_ID) return;
  const agent = agents.get(sessionId);
  if (!agent?.isRunning()) {
    const old = agent?.workingDir ?? (await folderOf(sessionId));
    if (old && !(await checkDirectoriesExist([old])).length)
      await beforeAgentStarts({ sessionId, workingDir: old });
  }
  return beforeAgentStarts({ sessionId, workingDir, startsAnew: true });
}

/** Of a conversation that this window did not open only Goose knows the folder. */
async function folderOf(sessionId: string): Promise<string | undefined> {
  const client = await getClientForSession(sessionId);
  const { session } = await client.goose.GooseUnstableSessionInfo({
    sessionId: getWireSessionId(sessionId),
  });
  return session.cwd;
}

/** Goose answered a call that starts an agent where none runs.
    @param workingDir where it works, unless it stayed where it was. */
export function agentRuns(sessionId: string, workingDir?: string): void {
  const backendId = getSessionBackend(sessionId);
  if (!guard || backendId !== LOCAL_BACKEND_ID) return;
  agents.set(sessionId, {
    workingDir: workingDir ?? agents.get(sessionId)?.workingDir,
    isRunning: captureBackendConnectionGeneration(backendId).isCurrent,
  });
}

/** Goose is told to start the agent anew where it is. When that fails, none runs. */
export function agentStops(sessionId: string): void {
  const agent = agents.get(sessionId);
  if (agent) agent.isRunning = () => false;
}

/** Goose is told to start the agent in another folder. When that fails, none runs, and only
    Goose knows which folder the conversation has. */
export function agentMoves(sessionId: string): void {
  agents.delete(sessionId);
}
