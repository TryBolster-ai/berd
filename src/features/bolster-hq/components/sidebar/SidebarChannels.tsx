import { useMemo, useState } from "react";
import { inOrder } from "../../lib/sidebarLayout";
import {
  canUserSeeChannel,
  useBolsterHqStore,
} from "../../store/useBolsterHqStore";
import { FaIcon } from "../FaIcon";
import { NavRow } from "./NavRow";
import { SidebarSection } from "./SidebarSection";

/** The channels this person may open, in the company's order. */
export function useMyChannels() {
  const channels = useBolsterHqStore((s) => s.channels);
  const currentUserId = useBolsterHqStore((s) => s.currentUserId);
  return useMemo(
    () => inOrder(channels.filter((c) => canUserSeeChannel(c, currentUserId))),
    [channels, currentUserId],
  );
}

export function SidebarChannels({ title }: { title: string }) {
  const channels = useMyChannels();
  const activeId = useBolsterHqStore((s) =>
    s.view === "channel" ? s.activeChannelId : null,
  );
  const openChannel = useBolsterHqStore((s) => s.openChannel);
  const [creating, setCreating] = useState(false);

  return (
    <SidebarSection
      id="channels"
      title={title}
      action={
        <button
          type="button"
          onClick={() => setCreating((v) => !v)}
          className="p-0.5 rounded-(--b-radius) b-hover-btn"
          style={{ color: "var(--b-pitch-600)" }}
          title="Create channel"
          aria-label="Create channel"
        >
          <FaIcon name="plus" className="w-4 h-4" />
        </button>
      }
    >
      {creating && <NewChannel onDone={() => setCreating(false)} />}
      {channels.map((ch) => (
        <NavRow
          key={ch.id}
          icon={
            <FaIcon
              name={ch.private ? "lock" : "hash"}
              className="w-4 h-4 shrink-0"
            />
          }
          label={ch.name}
          active={activeId === ch.id}
          onClick={() => openChannel(ch.id, "chat")}
          end={<UnreadCount count={ch.unread} />}
        />
      ))}
    </SidebarSection>
  );
}

export function UnreadCount({ count }: { count: number }) {
  if (count <= 0) return null;
  return (
    <span
      className="px-1.5 py-0.2 rounded-full text-[10px] font-medium shrink-0"
      style={{ background: "var(--b-yellow)", color: "#1c1a1b" }}
    >
      {count}
    </span>
  );
}

function NewChannel({ onDone }: { onDone: () => void }) {
  const createChannel = useBolsterHqStore((s) => s.createChannel);
  const [name, setName] = useState("");
  const [isPrivate, setPrivate] = useState(false);
  const create = () => {
    if (!name.trim()) return;
    createChannel(name, isPrivate);
    onDone();
  };
  return (
    <div className="p-2 b-card space-y-1.5 mb-1.5">
      <input
        type="text"
        value={name}
        onChange={(e) => setName(e.target.value)}
        onKeyDown={(e) => e.key === "Enter" && create()}
        placeholder="new-channel-name"
        aria-label="Channel name"
        className="b-input w-full px-2 py-1 text-xs"
      />
      <div className="flex items-center justify-between gap-1">
        <button
          type="button"
          onClick={() => setPrivate((v) => !v)}
          className="text-xs px-1.5 py-0.5 rounded-full b-hover-btn flex items-center gap-1"
          style={{ color: "var(--b-pitch-600)" }}
        >
          <FaIcon name={isPrivate ? "lock" : "hash"} className="w-3 h-3" />
          <span>{isPrivate ? "Private" : "Public"}</span>
        </button>
        <button
          type="button"
          onClick={create}
          className="b-btn b-btn-bolster py-0.5 px-2"
        >
          Create
        </button>
      </div>
    </div>
  );
}
