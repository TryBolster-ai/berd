import type { ReactNode, Ref } from "react";
import { MarkUp } from "../markUp/MarkUp";
import { useInPanel } from "./inPanel";
import { endMarking, useMarking } from "./marking";
import { leadToTab } from "./side";
import { putInMessage } from "./toMessage";

/** Cursor's bridge leaves pictures out. */
const CURSOR = "cursor-agent";

/** What is being marked up in the tab in front lies over all of `children`. They go on under it,
    but take no keys and are not read out: somebody could write into a field there without
    seeing it. The element around needs a position.
    @param isElsewhere a part of `children` has the picture over itself */
export function MarkUpHere({
  under,
  isElsewhere = false,
  children,
}: {
  under?: Ref<HTMLDivElement>;
  isElsewhere?: boolean;
  children: ReactNode;
}) {
  const { changeId, tab, agent, takesWords } = useInPanel();
  const marking = useMarking(changeId);
  const isHere = marking?.tab === tab && !isElsewhere;
  return (
    <>
      <div
        ref={under}
        inert={isHere}
        className="flex-1 min-h-0 min-w-0 flex flex-col"
      >
        {children}
      </div>
      {isHere && (
        <MarkUp
          changeId={changeId}
          of={marking.of}
          onlyWords={
            agent === CURSOR ? "Cursor only gets the words" : undefined
          }
          // Such as while the agent starts, or once the change was merged by somebody else.
          cannotPut={
            takesWords ? undefined : "The agent cannot be written to right now"
          }
          onPut={(text, picture) => {
            endMarking(changeId);
            putInMessage(changeId, { text, files: [picture] });
          }}
          onClose={() => {
            endMarking(changeId);
            leadToTab(changeId);
          }}
        />
      )}
    </>
  );
}
