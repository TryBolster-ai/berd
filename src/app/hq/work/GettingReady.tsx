import { useState } from "react";
import { FaIcon } from "@/features/bolster-hq/components/FaIcon";
import { agentName } from "@/features/bolster-hq/products/code/agents";
import { BusyLine, Button } from "@/features/bolster-hq/products/setup/pieces";
import { AgentPick } from "../agents/AgentPick";
import { AgentSetupDialog } from "../agents/AgentSetup";
import { AsksPick } from "../agents/AsksPick";
import { EffortPick } from "../agents/EffortPick";
import type { HowItWorks } from "../agents/howItWorks";
import { useAgentChoice } from "../agents/useAgentChoice";
import { useSignInsReadAgain } from "../agents/useSignInsReadAgain";
import type { Failure } from "../failure";
import type { LocalWork } from "../localWork";
import { type Preparing, type Step, STEPS } from "../startWork";
import { FailureWords } from "./FailureWords";

const doing = (harness: string): Record<Step, string> => ({
  fetching: "Getting the newest code",
  folder: "Making a folder for it",
  agent: `Starting ${agentName(harness)}`,
  handing: "Handing it over",
});

/** HQ was closed in the middle, so nobody saw what happened. */
const CLOSED: Failure = {
  title: "HQ was closed before the agent got this",
  detail: "What you wrote is still here.",
  needsSignIn: false,
};

interface Props {
  work: LocalWork;
  /** Missing when nothing goes on and the words still wait for an agent. */
  preparing?: Preparing;
  /** @param agreed the person looked at the files that run by themselves */
  onTryAgain: (how: HowItWorks, agreed: boolean) => void;
}

/** From the press of Start until the agent has it. The person's words are there from the
    first moment, in the very place where the conversation then begins with them, so that
    they do not jump. Below them stands what is waited for.

    @param onTryAgain missing once the change is over. The words stay, to be copied into a
      new one, and nothing offers to go on: the server refuses that. */
export function GettingReadyPage({
  work,
  preparing,
  onTryAgain,
}: Omit<Props, "onTryAgain"> & Partial<Props>) {
  const words = preparing?.words ?? work.unsent;
  return (
    <div className="h-full overflow-y-auto b-scroll px-6">
      <div className="mx-auto max-w-(--chat-transcript-max-width) pt-16 pb-8 space-y-6">
        <p className="ml-auto w-fit max-w-(--chat-user-message-max-width) rounded-sm bg-message-user-bg px-4 py-2 text-sm leading-normal text-foreground whitespace-pre-wrap wrap-anywhere">
          {words}
        </p>
        {preparing && <Steps work={work} preparing={preparing} />}
        {onTryAgain && <WayOn {...{ work, preparing, onTryAgain }} />}
      </div>
    </div>
  );
}

function Steps({
  work,
  preparing: { step, detail, failure },
}: {
  work: LocalWork;
  preparing: Preparing;
}) {
  const now = STEPS.indexOf(step);
  const words = doing(work.harness);
  return (
    <ol className="space-y-2" aria-label="Getting it ready">
      {STEPS.map((id, i) => (
        <li
          key={id}
          aria-current={i === now ? "step" : undefined}
          className="flex items-center gap-2 text-sm"
          style={{
            color:
              i > now
                ? "var(--b-pitch-500)"
                : i === now && failure
                  ? "var(--b-danger-ink)"
                  : "var(--b-pitch)",
          }}
        >
          <FaIcon
            name={
              i < now
                ? "check"
                : i > now
                  ? "clock"
                  : failure
                    ? "warning"
                    : "refresh"
            }
            className="w-3.5 h-3.5"
            spin={i === now && !failure}
          />
          <span>{words[id]}</span>
          {i === now && !failure && detail && (
            <span className="text-xs" style={{ color: "var(--b-pitch-500)" }}>
              · {detail}
            </span>
          )}
        </li>
      ))}
    </ol>
  );
}

/** The same in one line, above a conversation that is there already. */
export function GettingReadyLine(props: Props) {
  const { work, preparing } = props;
  if (preparing && !preparing.failure)
    return (
      <BusyLine>
        {doing(work.harness)[preparing.step]}
        {preparing.detail ? ` · ${preparing.detail}` : ""}
      </BusyLine>
    );
  return <WayOn {...props} />;
}

/** What went wrong and what the person can do: sign in, pick another agent, or press again.
    What was made before that is used again.

    Files that run commands by themselves stop it too, once for each version of them. An
    agent runs those the moment it starts, also one that asks before each step, and they can
    come from whoever had the change before. So the person reads them first, and only their
    own yes goes on. */
function WayOn({ preparing, onTryAgain }: Props) {
  const agent = useAgentChoice();
  const [signingIn, setSigningIn] = useState(false);
  const failure = preparing ? preparing.failure : CLOSED;
  useSignInsReadAgain(Boolean(failure?.needsSignIn) && !signingIn);
  if (!failure) return null;
  const { how } = agent;
  const { runs } = failure;
  return (
    <div role="alert" className="space-y-3">
      <FailureWords failure={failure} />
      <div className="flex flex-wrap items-center gap-2">
        {(failure.needsSignIn || agent.nobody) && (
          <Button kind="main" onClick={() => setSigningIn(true)}>
            Sign in
          </Button>
        )}
        <Button
          kind={failure.needsSignIn || agent.nobody ? "second" : "main"}
          disabled={!how}
          onClick={() => how && onTryAgain(how, Boolean(runs))}
        >
          {runs ? "I looked, go on" : preparing ? "Try again" : "Go on"}
        </Button>
        {how && (
          <>
            <AgentPick
              harness={how.harness}
              onPick={(harness) => agent.pick({ harness })}
            />
            <EffortPick
              effort={how.effort}
              onPick={(effort) => agent.pick({ effort })}
            />
            <AsksPick
              harness={how.harness}
              mode={how.mode}
              onPick={(mode) => agent.pick({ mode })}
            />
          </>
        )}
      </div>
      {signingIn && <AgentSetupDialog onClose={() => setSigningIn(false)} />}
    </div>
  );
}
