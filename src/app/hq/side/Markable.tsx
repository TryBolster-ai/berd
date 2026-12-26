import { type ReactNode, useLayoutEffect, useRef } from "react";
import { pictureOf } from "../browser/takePagePicture";
import { useInPanel } from "./inPanel";
import { MarkUpHere } from "./MarkUpHere";

/** The part of a tab that "Mark up" takes a picture of. The picture then lies over exactly the
    same place. It stays there when the person looks at another
    tab and comes back. When the part itself is gone, such as an app that stopped, the panel
    shows the picture over the whole tab.
    @param of how the message names it: `nameForAgent` of a page, or a path in the project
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
  const { onMarkable } = useInPanel();
  const place = useRef<HTMLDivElement>(null);

  // Before anything is painted, because the panel shows the picture while nobody told it.
  useLayoutEffect(() => {
    onMarkable({
      of,
      takePicture: async () => {
        if (pageId) return pictureOf({ page: pageId });
        if (!place.current) throw new Error("It is not on the screen any more");
        const el = place.current;
        el.dataset.capturing = "true";
        // Flush layout so the canvas toolbar is hidden before the snapshot is taken.
        void el.offsetHeight;
        try {
          return await pictureOf({ element: el });
        } finally {
          delete el.dataset.capturing;
        }
      },
    });
    return () => onMarkable(null);
  }, [of, pageId, onMarkable]);

  return (
    <div className="relative flex-1 min-h-0 min-w-0 flex flex-col">
      <MarkUpHere under={place}>{children}</MarkUpHere>
    </div>
  );
}
