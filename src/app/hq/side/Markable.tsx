import { type ReactNode, useEffect, useRef } from "react";
import { pictureOf } from "../browser/takePagePicture";
import { MarkUp } from "../markUp/MarkUp";
import { useInPanel } from "./inPanel";
import { endMarking, useMarking } from "./marking";
import { leadToTab } from "./side";
import { putInMessage } from "./toMessage";

/** Cursor's bridge leaves pictures out. */
const CURSOR = "cursor-agent";

/** The part of a tab that "Mark up" takes a picture of. The picture then lies over exactly the
    same place, and what is under it goes on. It stays there when the person looks at another
    tab and comes back.
    @param of how the message names it: a short address, or a path in the project
    @param pageId missing for a part of HQ's own screen */
export function Markable({
  of,
  pageId,
  children,
}: {
  of: string;
  pageId?: string;
  children: ReactNode;
}) {
  const { changeId, tab, agent, onMarkable } = useInPanel();
  const place = useRef<HTMLDivElement>(null);
  const marking = useMarking(changeId);

  useEffect(() => {
    onMarkable({
      of,
      takePicture: async () => {
        if (pageId) return pictureOf({ page: pageId });
        if (!place.current) throw new Error("It is not on the screen any more");
        return pictureOf({ element: place.current });
      },
    });
    return () => onMarkable(null);
  }, [of, pageId, onMarkable]);

  return (
    <div ref={place} className="relative flex-1 min-h-0 min-w-0 flex flex-col">
      {children}
      {marking?.tab === tab && (
        <MarkUp
          changeId={changeId}
          of={marking.of}
          onlyWords={
            agent === CURSOR ? "Cursor only gets the words" : undefined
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
    </div>
  );
}
