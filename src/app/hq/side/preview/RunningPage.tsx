import { useState } from "react";
import { FaIcon } from "@/features/bolster-hq/components/FaIcon";
import { Muted } from "@/features/bolster-hq/products/parts";
import { BusyLine, Button } from "@/features/bolster-hq/products/setup/pieces";
import { nameForAgent } from "../../browser/address";
import { BrowserBar } from "../../browser/BrowserBar";
import { PageView } from "../../browser/PageView";
import { hasNothingToShow } from "../../browser/page";
import { usePage } from "../../browser/pages";
import { GiveToAgent } from "../GiveToAgent";
import { useInPanel } from "../inPanel";
import { Markable } from "../Markable";
import { Message } from "../Message";
import { OpenLinksHere } from "../OpenLinksHere";
import { dismissReloadHint, useSideChoices } from "../sideChoices";
import { PreviewOutput } from "./PreviewOutput";
import { StopApp } from "./StopApp";
import { failureForAgent, outputForAgent } from "./tellAgent";
import type { Preview } from "./usePreview";
import { usePreviewPage } from "./usePreviewPage";

/** The app as it runs, beside the conversation. HQ does not load it again when the agent
    changes something: most servers bring that to the page themselves, and it would throw away
    where the person is. For the others there is the button. */
export function RunningPage({
  url,
  log,
  stop,
}: {
  url: string;
  log: string;
} & Pick<Preview, "stop">) {
  const { changeId } = useInPanel();
  const { id, isTrying, failure, tryAgain } = usePreviewPage(changeId, url);
  const page = usePage(id);
  const [isOutputOpen, setOutputOpen] = useState(false);
  const reloadHintDismissed = useSideChoices((s) =>
    Boolean(s.reloadHintDismissed),
  );
  const showReloadHint =
    !reloadHintDismissed &&
    failure === null &&
    !isTrying &&
    Boolean(page && !hasNothingToShow(page));
  return (
    <>
      <BrowserBar id={id} isAddressFixed menu={<OpenLinksHere />}>
        <Button
          aria-expanded={isOutputOpen}
          className={isOutputOpen ? "b-btn-selected" : undefined}
          onClick={() => setOutputOpen(!isOutputOpen)}
        >
          Output
        </Button>
        <StopApp stop={stop} />
      </BrowserBar>
      {showReloadHint && (
        <div
          className="shrink-0 flex items-center gap-2 px-3 py-1"
          style={{
            background: "var(--b-white)",
            borderBottom: "1px solid var(--b-line-card)",
          }}
        >
          <Muted className="flex-1 min-w-0 truncate">
            Apps that do not update by themselves need Reload (⌘R) above after
            an edit.
          </Muted>
          <button
            type="button"
            onClick={dismissReloadHint}
            aria-label="Hide reload hint"
            title="Got it"
            className="b-icon-btn w-5 h-5"
          >
            <FaIcon name="x" className="w-2.5 h-2.5" />
          </button>
        </div>
      )}
      {failure !== null ? (
        <Message
          isWrong
          inPlaceOf={id}
          title="It runs, but its page does not open"
          actions={
            <>
              <Button kind="main" icon="refresh" onClick={tryAgain}>
                Try again
              </Button>
              <GiveToAgent text={failureForAgent(failure)} />
            </>
          }
        >
          {failure}
        </Message>
      ) : isTrying ? (
        <div className="flex-1 grid place-items-center">
          <BusyLine>It runs. Waiting for its page</BusyLine>
        </div>
      ) : page && hasNothingToShow(page) ? (
        <PageView id={id} />
      ) : (
        <Markable of={nameForAgent(page?.address || url)} pageId={id}>
          <PageView id={id} />
        </Markable>
      )}
      {isOutputOpen && (
        <div
          className="shrink-0 h-1/3 flex flex-col"
          style={{ background: "var(--b-white)" }}
        >
          <PreviewOutput log={log} />
          <div
            className="shrink-0 flex justify-end px-2 py-1.5 empty:hidden"
            style={{ borderTop: "1px solid var(--b-line-card)" }}
          >
            <GiveToAgent text={outputForAgent(log)} />
          </div>
        </div>
      )}
    </>
  );
}
