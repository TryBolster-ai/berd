import { useEffect, useState } from "react";
import { FaIcon } from "@/features/bolster-hq/components/FaIcon";
import { fileApi } from "@/features/bolster-hq/files/api";
import { FileIcon } from "@/features/bolster-hq/files/FileIcon";
import { titleOf } from "@/features/bolster-hq/files/types";
import { Popup } from "@/features/bolster-hq/files/ui/Menu";
import { useFiles } from "@/features/bolster-hq/files/useFiles";
import { openHqFile, whereIs } from "../features/inline/common/files";

/** The pages that link here or mention this one. Only those this person may open, so
    the number can be another one for someone else. Not there when there are none.
    It looks when the page opens, so a link made after that shows the next time. */
export function LinkedFrom({ id }: { id: string }) {
  const [ids, setIds] = useState<string[]>([]);
  const [isOpen, setIsOpen] = useState(false);
  const files = useFiles((s) => s.files);
  useEffect(() => {
    let isOld = false;
    // Again when they look, because a link may have been added since.
    void isOpen;
    fileApi.linkedFrom(id).then(
      (found) => !isOld && setIds(found),
      () => {},
    );
    return () => {
      isOld = true;
    };
  }, [id, isOpen]);

  const pages = ids.flatMap((page) =>
    page !== id && files[page] && !files[page].trashed ? [files[page]] : [],
  );
  if (pages.length === 0) return null;
  return (
    <div className="-ml-2 mb-3">
      <Popup
        open={isOpen}
        onOpenChange={setIsOpen}
        trigger={
          <button type="button" className="b-page-top-button">
            <FaIcon name="link" className="h-3.5 w-3.5" />
            Linked from {pages.length} {pages.length === 1 ? "page" : "pages"}
          </button>
        }
      >
        <ul className="w-72">
          {pages.map((page) => (
            <li key={page.id}>
              <button
                type="button"
                className="b-hover-btn flex w-full items-center gap-2.5 rounded-(--b-radius-control) px-2.5 py-1.5 text-left"
                onClick={(e) => openHqFile(page.id, e.nativeEvent)}
              >
                <FileIcon file={page} />
                <span className="truncate">{titleOf(page)}</span>
                <span
                  className="ml-auto max-w-[40%] truncate text-xs"
                  style={{ color: "var(--b-pitch-600)" }}
                >
                  {whereIs(page)}
                </span>
              </button>
            </li>
          ))}
        </ul>
      </Popup>
    </div>
  );
}
