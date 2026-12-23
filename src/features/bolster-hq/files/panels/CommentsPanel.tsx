import { useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import { FaIcon } from "../../components/FaIcon";
import { openFileActions, useOpenFile } from "../screen/useOpenFile";
import { canDo, type HqFile } from "../types";
import { useBegunAnswers } from "./comments/drafts";
import { NewComment } from "./comments/NewComment";
import { ThreadCard } from "./comments/ThreadCard";
import {
  placeIn,
  showsIn,
  type Thread,
  type ThreadFilter,
} from "./comments/threads";
import { commentActions, keyOf, useComments } from "./comments/useComments";
import { PanelHeader, PanelNote } from "./PanelHeader";
import { useNames } from "./people";
import { Tabs } from "./Tabs";

const EMPTY: Record<ThreadFilter, [title: string, text: string]> = {
  open: [
    "No open comments",
    "Select something in the file to comment on it, or write about all of it below.",
  ],
  mine: ["Nothing for you", "Threads you wrote in or were named in show here."],
  resolved: ["Nothing resolved yet", "Resolved threads stay here to read."],
};

/** The comments on a file. Whoever may only view it reads them without writing. */
export function CommentsPanel({ file }: { file: HqFile }) {
  const { threads, problem } = useComments(file.id);
  const { me, find } = useNames();
  const active = useOpenFile((s) => s.activeThread);
  const [filter, setFilter] = useState<ThreadFilter>("open");
  const list = useRef<HTMLDivElement>(null);
  const canWrite = canDo(file, "commenter") && !file.trashed;
  const self = { id: me, handle: find(me)?.handle.toLowerCase() ?? "" };
  const begun = useBegunAnswers(file.id);
  const isIn = (thread: Thread, id: ThreadFilter) =>
    showsIn(thread, id, self, begun(thread.id));
  const inFilter = (id: ThreadFilter) =>
    (threads ?? []).filter((t) => isIn(t, id));
  const shown = inFilter(filter);

  useShowActive(active, threads, list, (thread) => {
    if (!isIn(thread, filter)) setFilter(thread.resolved ? "resolved" : "open");
  });

  const cardOf = (id: string) =>
    list.current?.querySelector<HTMLElement>(`[data-thread="${id}"]`);
  const open = (thread: Thread) => {
    if (active !== thread.id) openFileActions.showThread(thread.id);
    if (thread.first.anchor)
      useOpenFile.getState().editor.goTo?.(placeIn(thread.first.anchor));
  };
  const step = (thread: Thread, by: number) => {
    const next = shown[shown.indexOf(thread) + by];
    if (!next) return;
    open(next);
    cardOf(next.id)?.focus();
  };
  /** It is about to leave this list, so the keyboard goes on to the next one. */
  const moveOn = (thread: Thread) => {
    const at = shown.indexOf(thread);
    const next = shown[at + 1] ?? shown[at - 1];
    (next ? cardOf(next.id) : list.current)?.focus();
  };
  const resolve = (thread: Thread, resolved = !thread.resolved) => {
    moveOn(thread);
    if (active === thread.id) openFileActions.showThread(null);
    commentActions.resolve(file.id, thread.id, resolved).then(
      () =>
        toast(resolved ? "Resolved" : "Open again", {
          id: "comment-resolved",
          action: {
            label: "Undo",
            onClick: () =>
              void commentActions
                .resolve(file.id, thread.id, !resolved)
                .catch((err: Error) => toast.error(err.message)),
          },
        }),
      (err: Error) => toast.error(err.message),
    );
  };

  return (
    <>
      <PanelHeader title="Comments" />
      <Tabs
        label="Which comments"
        tabs={[
          { id: "open", name: "Open", count: inFilter("open").length },
          { id: "mine", name: "Mine", count: inFilter("mine").length },
          { id: "resolved", name: "Resolved" },
        ]}
        value={filter}
        onChange={setFilter}
      />
      <div
        ref={list}
        tabIndex={-1}
        className="flex-1 min-h-0 overflow-y-auto b-scroll p-3 space-y-2.5 outline-none"
        style={{ background: "var(--b-cement-50)" }}
      >
        {!threads &&
          (problem ? (
            <PanelNote title="The comments could not be loaded">
              {problem}
            </PanelNote>
          ) : (
            <Loading />
          ))}
        {threads && shown.length === 0 && (
          <PanelNote title={EMPTY[filter][0]}>
            {(canWrite || filter !== "open") && EMPTY[filter][1]}
          </PanelNote>
        )}
        {shown.map((thread) => (
          <ThreadCard
            key={keyOf(thread.id)}
            file={file}
            thread={thread}
            active={thread.id === active}
            canWrite={canWrite}
            onOpen={() => open(thread)}
            onResolve={() => resolve(thread)}
            onStep={(by) => step(thread, by)}
            onGone={() => moveOn(thread)}
          />
        ))}
      </div>
      {canWrite ? (
        <NewComment file={file} />
      ) : (
        <p
          className="shrink-0 px-4 py-3 text-xs"
          style={{
            borderTop: "1px solid var(--b-line-card)",
            color: "var(--b-pitch-600)",
          }}
        >
          {file.trashed
            ? "Take this file out of the trash to comment on it."
            : "You can read the comments on this file but not add to them."}
        </p>
      )}
    </>
  );
}

/** Brings the thread that was chosen in the file or in the inbox into view, once,
    so that looking at another list afterwards does not jump back to it. */
function useShowActive(
  active: string | null,
  threads: Thread[] | null,
  list: React.RefObject<HTMLElement | null>,
  onShow: (thread: Thread) => void,
) {
  const shown = useRef<string | null>(null);
  const show = useRef(onShow);
  show.current = onShow;
  const thread = threads?.find((t) => t.id === active);
  useEffect(() => {
    if (!active) shown.current = null;
    if (!thread || shown.current === thread.id) return;
    shown.current = thread.id;
    show.current(thread);
    // After the list with it is on screen.
    const frame = requestAnimationFrame(() =>
      list.current
        ?.querySelector(`[data-thread="${thread.id}"]`)
        ?.scrollIntoView({ block: "nearest", behavior: "smooth" }),
    );
    return () => cancelAnimationFrame(frame);
  }, [active, thread, list]);
}

function Loading() {
  return (
    <p role="status" className="py-10 text-center">
      <FaIcon
        name="refresh"
        spin
        className="w-4 h-4"
        style={{ color: "var(--b-pitch-500)" }}
      />
      <span className="sr-only">Loading</span>
    </p>
  );
}
