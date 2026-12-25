import { useQuery } from "@tanstack/react-query";
import { useEffect, useRef, useState } from "react";
import { openExternalUrl } from "@/features/bolster-hq/platform/bridge";
import type { FileLike } from "@/shared/api/git";
import {
  hasTryout,
  NotStarted,
  startTryout,
  stopTryout,
} from "@/shared/api/tryout";
import { useAgentState } from "../../agents/agentState";
import { closePage, useHasBrowser } from "../../browser/pages";
import { wordsOf } from "../../failure";
import { type LocalWork, useLocalWork, workOn } from "../../localWork";
import { useQuestions } from "../../mayStart";
import { agreeTo, unseenIn } from "../../runsByItself";
import { offerTab, useSide } from "../side";
import { turnPreview, useSideChoices } from "../sideChoices";
import { previewPage } from "../tabs";
import { runsAt } from "./addressOfPreview";
import { useRun } from "./useRun";
import { whoRuns } from "./whoRuns";

/** What stands in the way of starting it. */
type WhyNot =
  | { is: "toLookAt"; files: FileLike[] }
  /** `name` is “Title”, with the product when it is another. */
  | { is: "otherRuns"; folder: string; name: string }
  | { is: "addressTaken"; url: string }
  | { is: "failed"; words: string };

export type PreviewState =
  | { is: "looking" }
  /** It is still being made, or it was thrown away. */
  | { is: "noFolder" }
  | { is: "notSetUp" }
  | { is: "off" }
  | WhyNot
  | { is: "starting"; log: string }
  | { is: "running"; url: string; log: string }
  | { is: "stopped"; log: string };

export interface Preview {
  state: PreviewState;
  /** The person's yes: from now on it also starts by itself, for this product. */
  start(): Promise<void>;
  /** Ends it, and it does not start by itself any more. */
  stop(): Promise<void>;
  /** The files were looked at, so it goes on. */
  agree(): Promise<void>;
  /** Ends the other one first. */
  takeOver(): Promise<void>;
}

/**
 * The running app of a change, started as the project itself says in `.bolster/try.json`.
 *
 * It runs the project's code with everything the agent wrote into it, under the person's own
 * rights and without the agent asking first. So the first time in a product is a person's
 * press, on this computer. After that it starts by itself when a change of that product is
 * opened, as long as nothing waits for the person. A start by itself is quiet when something
 * is in the way: the tab says so, and the panel does not open for it.
 *
 * It used to need a press for each change, and opened the person's own browser. It still does
 * that where the app cannot show pages.
 */
export function usePreview({
  changeId,
  work,
  mayRun,
  mayStartByItself,
}: {
  changeId: string;
  work: LocalWork;
  /** Its folder is there. */
  mayRun: boolean;
  /** The change is not over and nothing about it waits for the person. */
  mayStartByItself: boolean;
}): Preview {
  const { folder, productId } = work;
  const [run, setRun] = useRun(folder);
  const [whyNot, setWhyNot] = useState<WhyNot | null>(null);
  const [isStarting, setStarting] = useState(false);
  const isSetUp = useIsSetUp(work);
  const hasPages = useHasBrowser();

  const url = run?.state === "running" ? run.url : null;
  useEffect(() => (url ? runsAt(changeId, url) : undefined), [changeId, url]);

  // Whatever answers there next is another program, or another change.
  const hasEnded = run === null || run?.state === "stopped";
  useEffect(() => {
    if (hasEnded) closePage(previewPage(changeId));
  }, [changeId, hasEnded]);

  /** Pressed where pages cannot be shown. */
  const wantsItOutside = useRef(false);
  useEffect(() => {
    if (!url || !wantsItOutside.current) return;
    wantsItOutside.current = false;
    void openExternalUrl(url);
  }, [url]);

  /** One thing at a time, so that pressing twice does it once. */
  const underWay = useRef<Promise<void> | null>(null);
  const once = (act: () => Promise<void>) => {
    underWay.current ??= act()
      .catch((error) => setWhyNot(whyNotOf(error, productId)))
      .finally(() => {
        underWay.current = null;
        setStarting(false);
      });
    return underWay.current;
  };
  /** The files that run by themselves are looked at before every start, pressed or not. The
      agent can have written one a moment ago, and what is started is one of them.
      @param first what has to be done for it */
  const begin = (first?: () => Promise<unknown>) =>
    once(async () => {
      setWhyNot(null);
      setStarting(true);
      await first?.();
      const files = await unseenIn(workOn(changeId) ?? work);
      if (files.length) return setWhyNot({ is: "toLookAt", files });
      setRun(await startTryout(folder));
    });

  // One yes counts everywhere. The page of the change can ask for the same files beside this
  // one, and once they were looked at there it goes on here with what was pressed.
  const agreed = useLocalWork((s) => s.work[changeId]?.agreedTo?.length);
  // biome-ignore lint/correctness/useExhaustiveDependencies: with every other yes
  useEffect(() => {
    if (whyNot?.is === "toLookAt") void begin();
  }, [agreed]);

  const isOn = useSideChoices((s) => productId in s.previewOn);
  const { wasClosed } = useSide(changeId);
  const mayBeginNow =
    isOn &&
    mayRun &&
    mayStartByItself &&
    !wasClosed &&
    // Nobody would see it, and their own browser should not open by itself.
    hasPages === true &&
    isSetUp === true &&
    run === null &&
    !whyNot &&
    !isStarting;
  /** Once for each time the change is opened. One that ended is not started over and over. */
  const hasBegun = useRef(false);
  // One that runs already counts too. Stopped to take the change off this computer, it would
  // otherwise start again in the folder that is being removed.
  useEffect(() => {
    if (run) hasBegun.current = true;
  }, [run]);
  /** The panel opens for it only once it really starts. */
  const isToBeOffered = useRef(false);
  // biome-ignore lint/correctness/useExhaustiveDependencies: as soon as all of it is so
  useEffect(() => {
    if (!mayBeginNow || hasBegun.current) return;
    hasBegun.current = true;
    isToBeOffered.current = true;
    void begin();
  }, [mayBeginNow]);
  const goesOn = Boolean(run) && !hasEnded;
  useEffect(() => {
    if (goesOn && isToBeOffered.current) offerTab(changeId, "preview");
    if (goesOn) isToBeOffered.current = false;
  }, [changeId, goesOn]);

  return {
    state: stateOf(),
    start: () => {
      turnPreview(productId, true);
      hasBegun.current = true;
      wantsItOutside.current = hasPages === false;
      return begin();
    },
    stop: async () => {
      turnPreview(productId, false);
      wantsItOutside.current = false;
      // One that is just being started would otherwise run on.
      await underWay.current;
      await once(async () => {
        await stopTryout(folder);
        setWhyNot(null);
        setRun(null);
      });
    },
    agree: () =>
      begin(async () => {
        if (whyNot?.is !== "toLookAt") return;
        await agreeTo(changeId, whyNot.files);
        // These were all that a refused agent waited for. It looks again before it starts.
        useQuestions.getState()[changeId]?.settle();
      }),
    takeOver: () =>
      begin(async () => {
        if (whyNot?.is !== "otherRuns") return;
        await stopTryout(whyNot.folder);
        const other = whoRuns(whyNot.folder, productId).changeId;
        if (other) closePage(previewPage(other));
      }),
  };

  function stateOf(): PreviewState {
    if (whyNot) return whyNot;
    if (isStarting) return { is: "starting", log: "" };
    if (run) {
      const { state, url, log } = run;
      return state === "running" ? { is: state, url, log } : { is: state, log };
    }
    if (!mayRun) return { is: "noFolder" };
    if (isSetUp === undefined || run === undefined) return { is: "looking" };
    return { is: isSetUp ? "off" : "notSetUp" };
  }
}

/** Whether the project says how it is shown. Asked again when the agent stops, because it may
    have just written it. It used to be asked only once. */
function useIsSetUp({ folder, sessionId }: LocalWork) {
  const isAtWork = useAgentState(sessionId) === "working";
  const { data, isError, refetch } = useQuery({
    queryKey: ["hq-code-has-tryout", folder],
    enabled: Boolean(folder),
    queryFn: () => hasTryout(folder),
  });
  useEffect(() => {
    if (folder && !isAtWork) void refetch();
  }, [folder, isAtWork, refetch]);
  return isError ? false : data;
}

/** The app says which case it is, because only it knows what runs over all products. */
function whyNotOf(error: unknown, productId: string): WhyNot {
  if (error instanceof NotStarted) {
    const { otherFolder, takenUrl } = error;
    if (otherFolder)
      return {
        is: "otherRuns",
        folder: otherFolder,
        name: whoRuns(otherFolder, productId).name,
      };
    if (takenUrl) return { is: "addressTaken", url: takenUrl };
  }
  return { is: "failed", words: wordsOf(error) };
}
