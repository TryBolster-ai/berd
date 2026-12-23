import { useState } from "react";
import { useBolsterHqStore } from "../../../store/useBolsterHqStore";
import { FileIcon } from "../../FileIcon";
import { filePlace } from "../../links";
import { canDo, type GivenRole, type HqFile, titleOf } from "../../types";
import { openComments } from "../comments/openComments";
import { Face, useNames } from "../people";
import { RoleMenu } from "../share/RoleMenu";
import { agoOf, exactly, useNow } from "../when";
import { approve, decline } from "./answerRequest";
import { deedIn, quoteIn } from "./noticeWords";
import { type InboxItem, isWaiting } from "./useInbox";

function goTo({ notice, file }: InboxItem) {
  const { threadId, blockId } = notice.detail;
  if (threadId) openComments(file.id, threadId);
  // By its link, as that also says where in the file.
  else if (blockId) window.location.assign(filePlace(file.id, blockId));
  else useBolsterHqStore.getState().openFile(file.id);
}

/** One thing that happened, and for a request the answers to it. */
export function NoticeRow({
  item,
  isNew,
  onOpen,
}: {
  item: InboxItem;
  isNew: boolean;
  onOpen: () => void;
}) {
  const { notice, file } = item;
  const { nameOf } = useNames();
  const now = useNow();
  const { before, after } = deedIn(notice);
  const quote = quoteIn(notice);
  return (
    <li className="relative rounded-(--b-radius-control) hover:bg-(--b-hover-wash)">
      <button
        type="button"
        data-notice
        onClick={() => {
          onOpen();
          goTo(item);
        }}
        className="w-full flex gap-3 px-3 py-2.5 text-left rounded-(--b-radius-control)"
      >
        <Face id={notice.fromId} size={28} />
        <span className="flex-1 min-w-0">
          <span className="block text-sm">
            <b className="font-medium" style={{ color: "var(--b-pitch)" }}>
              {nameOf(notice.fromId)}
            </b>{" "}
            {before}
            <Title file={file} />
            {after && ` ${after}`}
          </span>
          {quote && (
            <span
              className="block mt-1 pl-2.5 text-sm line-clamp-2 break-words"
              style={{
                borderLeft: "2px solid var(--b-line-card)",
                color: "var(--b-pitch-600)",
              }}
            >
              {quote}
            </span>
          )}
          <time
            dateTime={notice.createdAt}
            title={exactly(notice.createdAt)}
            className="block mt-0.5 text-xs"
            style={{ color: "var(--b-pitch-500)" }}
          >
            {agoOf(notice.createdAt, now)}
          </time>
        </span>
        {isNew && (notice.kind !== "request" || isWaiting(notice)) && (
          <span
            role="img"
            aria-label="New"
            className="w-2 h-2 mt-2 shrink-0 rounded-full"
            style={{ background: "var(--b-orange)" }}
          />
        )}
      </button>
      {isWaiting(notice) && canDo(file, "owner") && <Answers item={item} />}
    </li>
  );
}

function Title({ file }: { file: HqFile }) {
  const [first, ...rest] = titleOf(file).split(" ");
  return (
    <b className="font-medium break-words" style={{ color: "var(--b-pitch)" }}>
      {/* The icon stays with the first word when the line breaks. */}
      <span className="whitespace-nowrap">
        <span className="inline-block align-[-2px] mx-1">
          <FileIcon file={file} />
        </span>
        {first}
      </span>
      {rest.length > 0 && ` ${rest.join(" ")}`}
    </b>
  );
}

function Answers({ item }: { item: InboxItem }) {
  const { nameOf } = useNames();
  // These buttons go with the answer, and the keyboard stays with the notice.
  const settle = (from: HTMLElement, answer: () => void) => {
    from.closest("li")?.querySelector<HTMLElement>("[data-notice]")?.focus();
    answer();
  };
  // The least that does what they asked for, which is to open it.
  const [role, setRole] = useState<GivenRole>("viewer");
  const name = nameOf(item.notice.fromId);
  return (
    <div className="flex flex-wrap items-center gap-1.5 pl-13 pr-3 pb-3">
      <button
        type="button"
        className="b-btn b-btn-bolster"
        onClick={(e) =>
          settle(e.currentTarget, () => approve(item, role, name))
        }
      >
        Approve
      </button>
      <button
        type="button"
        className="b-btn b-btn-secondary"
        onClick={(e) => settle(e.currentTarget, () => decline(item, name))}
      >
        Decline
      </button>
      <RoleMenu label={name} role={role} onChange={setRole} />
    </div>
  );
}
