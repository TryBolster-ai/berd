import { useState } from "react";
import { FaIcon } from "../../../components/FaIcon";
import { Popup } from "../../ui/Menu";
import { PanelNote } from "../PanelHeader";
import { NoticeRow } from "./NoticeRow";
import { type InboxItem, useInbox } from "./useInbox";

/** What happened with files that someone should know of: shared with them, comments,
    their name in a text, and requests to open their files. A button for the header
    of Files, with how many are new.

    In the sidebar it shows only while something is new. It was in the header of Files
    alone, so a colleague could wait days for an answer from someone who was in a chat
    or in another file. */
export function FilesInbox({ inSidebar = false }: { inSidebar?: boolean }) {
  const [open, setOpen] = useState(false);
  const { items, fresh, unread } = useInbox(open);
  if (inSidebar && !unread && !open) return null;
  const isNew = ({ notice }: InboxItem) =>
    fresh.has(notice.id) || !notice.readAt;
  const groups = [
    { title: "New", items: items.filter(isNew) },
    { title: "Earlier", items: items.filter((i) => !isNew(i)) },
  ].filter((g) => g.items.length > 0);

  return (
    <Popup
      open={open}
      onOpenChange={setOpen}
      align={inSidebar ? "start" : "end"}
      trigger={
        <button
          type="button"
          title={inSidebar ? "Files inbox" : "Inbox"}
          aria-label={`${inSidebar ? "Files inbox" : "Inbox"}${unread ? `, ${unread} new` : ""}`}
          className={
            inSidebar
              ? "relative p-0.5 rounded-(--b-radius) b-hover-btn shrink-0"
              : "relative b-btn b-btn-secondary shrink-0 px-2.5"
          }
          style={inSidebar ? { color: "var(--b-pitch-600)" } : undefined}
        >
          <FaIcon name="inbox" className="w-4 h-4" />
          {unread > 0 && (
            <span
              aria-hidden="true"
              className="absolute -top-1.5 -right-1.5 min-w-4.5 h-4.5 px-1 grid place-items-center text-[10px] font-medium rounded-full"
              // The badge of channels in the sidebar, which is the same in the dark.
              style={{ background: "var(--b-yellow)", color: "#1c1a1b" }}
            >
              {unread > 99 ? "99+" : unread}
            </span>
          )}
        </button>
      }
    >
      {/* biome-ignore lint/a11y/noStaticElementInteractions: arrow keys besides Tab, as in any list */}
      <div
        className="w-104 max-w-[calc(100vw-1.5rem)] p-1"
        onKeyDown={onArrows}
      >
        <h2 className="b-h text-base px-3 pt-1.5 pb-1">Inbox</h2>
        {items.length === 0 && (
          <PanelNote title="Nothing here yet">
            When someone shares a file with you, comments on yours or names you,
            it shows here.
          </PanelNote>
        )}
        {groups.map((group) => (
          <section key={group.title} aria-label={group.title}>
            <h3 className="b-eyebrow px-3 pt-2.5 pb-1">{group.title}</h3>
            <ul>
              {group.items.map((item) => (
                <NoticeRow
                  key={item.notice.id}
                  item={item}
                  isNew={isNew(item)}
                  onOpen={() => setOpen(false)}
                />
              ))}
            </ul>
          </section>
        ))}
      </div>
    </Popup>
  );
}

function onArrows(e: React.KeyboardEvent<HTMLElement>) {
  const by = { ArrowDown: 1, ArrowUp: -1 }[e.key];
  const target = e.target as HTMLElement;
  if (!by || !target.matches("[data-notice], h2, [role=dialog]")) return;
  const all = [
    ...e.currentTarget.querySelectorAll<HTMLElement>("[data-notice]"),
  ];
  all[all.indexOf(target) + by]?.focus();
  e.preventDefault();
}
