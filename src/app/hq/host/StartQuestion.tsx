import { useEffect } from "react";
import { HqDialog } from "@/features/bolster-hq/components/HqDialog";
import { Muted } from "@/features/bolster-hq/products/parts";
import { Button } from "@/features/bolster-hq/products/setup/pieces";
import { useChatSessionStore } from "@/features/chat/stores/chatSessionStore";
import { BerdLook } from "../BerdLook";
import { failureOf, RunsByItself } from "../failure";
import { useLocalWork } from "../localWork";
import { askHere, useQuestions } from "../mayStart";
import { FailureWords } from "../work/FailureWords";

/** Holds an agent up that is about to start beside files that run commands by themselves,
    until the person looked at them. It can be on any page of HQ, because a message that
    waited starts an agent too while the person looks at something else.

    "Not now" leaves everything as it was: the agent that was at it stays, and what was
    written waits. The page of the change then offers to look at the files again. */
export function StartQuestion() {
  useEffect(() => askHere(), []);
  const changeId = useQuestions((s) =>
    Object.keys(s).find((id) => s[id].isOpen),
  );
  const question = useQuestions((s) => (changeId ? s[changeId] : undefined));
  const work = useLocalWork((s) => (changeId ? s.work[changeId] : undefined));
  const title = useChatSessionStore((s) =>
    work ? s.sessions.find(({ id }) => id === work.sessionId)?.title : "",
  );
  if (!question || !work) return null;
  const { files, give } = question;
  return (
    <BerdLook>
      <HqDialog
        key={changeId}
        title="Before the agent starts"
        wide
        onClose={() => void give(false)}
        footer={
          <>
            <Button kind="quiet" onClick={() => void give(false)}>
              Not now
            </Button>
            <Button kind="main" onClick={() => void give(true)}>
              I looked, go on
            </Button>
          </>
        }
      >
        <div className="space-y-3">
          <Muted>{title || work.branch}</Muted>
          <FailureWords
            failure={failureOf(new RunsByItself(files), "", work.harness)}
          />
        </div>
      </HqDialog>
    </BerdLook>
  );
}
