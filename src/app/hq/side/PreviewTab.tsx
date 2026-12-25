import { openExternalUrl } from "@/features/bolster-hq/platform/bridge";
import { BusyLine, Button } from "@/features/bolster-hq/products/setup/pieces";
import { shortAddress } from "../browser/address";
import { OPEN_OUTSIDE } from "../browser/OpenOutside";
import { useHasBrowser } from "../browser/pages";
import { FileList } from "../work/FileList";
import { GiveToAgent } from "./GiveToAgent";
import { useInPanel } from "./inPanel";
import { Message } from "./Message";
import { NoFolder } from "./NoFolder";
import { RunningPage } from "./preview/RunningPage";
import { StopApp } from "./preview/StopApp";
import { WithOutput } from "./preview/WithOutput";
import { SET_UP_REQUEST } from "./preview/setUpRequest";
import {
  failureForAgent,
  stopForAgent,
  takenForAgent,
} from "./preview/tellAgent";
import type { Preview } from "./preview/usePreview";
import { showAddress, showEmptyPage } from "./showPage";
import { Words } from "./Words";

/** The running app of the change, or why it does not run and what can be done about it. */
export function PreviewTab({ preview }: { preview: Preview }) {
  const hasPages = useHasBrowser();
  return (
    <>
      {/* Everything else here is read out when it comes. The page of the app is not, and
          whoever cannot see it would go on waiting. */}
      <p aria-live="polite" className="sr-only">
        {hasPages && preview.state.is === "running" && "The app runs"}
      </p>
      <Shown preview={preview} />
    </>
  );
}

/** One thing is asked of the person at a time, and each press says what it does. */
function Shown({ preview }: { preview: Preview }) {
  const { state, start, stop, agree, takeOver } = preview;
  const { changeId } = useInPanel();
  const hasPages = useHasBrowser();
  const again = (words = "Try again") => (
    <Button kind="main" icon="refresh" onClick={() => void start()}>
      {words}
    </Button>
  );

  switch (state.is) {
    case "looking":
      return null;

    case "noFolder":
      return <NoFolder changeId={changeId} />;

    case "notSetUp":
      return (
        <Message
          title="This project does not say yet how it is shown"
          actions={
            <>
              <GiveToAgent kind="main" text={SET_UP_REQUEST}>
                Let the agent set it up
              </GiveToAgent>
              {hasPages && (
                <Button icon="globe" onClick={() => showEmptyPage(changeId)}>
                  Open an address
                </Button>
              )}
            </>
          }
        />
      );

    case "off":
      return (
        <Message
          title="See this change while the agent works on it"
          actions={
            <Button kind="main" icon="play" onClick={() => void start()}>
              Show it
            </Button>
          }
        >
          It runs this project's own code on your computer until you stop it or
          close HQ.
        </Message>
      );

    case "toLookAt":
      return (
        <div className="flex-1 min-h-0 overflow-y-auto b-scroll px-4 py-4 space-y-3">
          <div role="status">
            <Words title="These files run commands on your computer">
              They changed. Look at them before it starts.
            </Words>
          </div>
          <FileList files={state.files} />
          <Button kind="main" onClick={() => void agree()}>
            I looked, go on
          </Button>
        </div>
      );

    case "otherRuns":
      return (
        <Message
          title={`${state.name} is running now`}
          actions={
            <Button kind="main" icon="play" onClick={() => void takeOver()}>
              Show this one instead
            </Button>
          }
        >
          Only one can at a time.
        </Message>
      );

    case "addressTaken":
      return (
        <Message
          title={`Something else already runs at ${state.url.replace(/\/$/, "")}`}
          actions={
            <>
              {again()}
              <GiveToAgent text={takenForAgent(state.url)} />
              {hasPages && (
                <Button
                  icon="globe"
                  onClick={() => showAddress(changeId, state.url)}
                >
                  Open what runs there
                </Button>
              )}
            </>
          }
        >
          HQ did not start it, so it is not this change.
        </Message>
      );

    case "starting":
      return (
        <WithOutput log={state.log} actions={<StopApp stop={stop} />}>
          <BusyLine>It starts. The first time can take a few minutes</BusyLine>
        </WithOutput>
      );

    case "stopped":
      return (
        <WithOutput
          log={state.log}
          actions={
            <>
              {again("Start again")}
              <GiveToAgent text={stopForAgent(state.log)} />
            </>
          }
        >
          <div role="alert">
            <Words title="It stopped by itself">
              What it printed last says why.
            </Words>
          </div>
        </WithOutput>
      );

    case "failed":
      return (
        <Message
          isWrong
          title="It could not start"
          actions={
            <>
              {again()}
              <GiveToAgent text={failureForAgent(state.words)} />
            </>
          }
        >
          {state.words}
        </Message>
      );

    case "running":
      // Asked for the first time, which takes a moment.
      if (hasPages === undefined) return null;
      if (hasPages) return <RunningPage {...state} stop={stop} />;
      return (
        <WithOutput
          log={state.log}
          actions={
            <>
              <Button
                kind="main"
                icon="external"
                onClick={() => void openExternalUrl(state.url)}
              >
                {OPEN_OUTSIDE}
              </Button>
              <StopApp stop={stop} />
            </>
          }
        >
          <div role="status">
            <Words title={`It runs at ${shortAddress(state.url)}`} />
          </div>
        </WithOutput>
      );
  }
}
