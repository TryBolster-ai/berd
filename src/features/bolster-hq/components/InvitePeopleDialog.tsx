import { useMemo, useState } from "react";
import { useBolsterHqStore } from "../store/useBolsterHqStore";
import { INPUT_CLASS } from "../workflows/fields";
import { MiniPersonAvatar } from "./DollArtwork";
import { FaIcon } from "./FaIcon";
import { HqDialog } from "./HqDialog";

/** Lets the creator or an admin invite teammates to a private browser tab or Stuff folder. */
export function InvitePeopleDialog({
  title,
  ownerId,
  initialMemberIds,
  onSave,
  onClose,
}: {
  title: string;
  ownerId?: string;
  initialMemberIds: string[];
  onSave: (memberIds: string[]) => void;
  onClose: () => void;
}) {
  const people = useBolsterHqStore((s) => s.people);
  const currentUserId = useBolsterHqStore((s) => s.currentUserId);
  const resolvedOwner = ownerId || currentUserId;
  const [selected, setSelected] = useState<Set<string>>(
    () => new Set(initialMemberIds.filter((id) => id !== resolvedOwner)),
  );
  const [search, setSearch] = useState("");

  const others = useMemo(() => {
    const q = search.trim().toLowerCase();
    return people.filter((p) => {
      if (p.id === resolvedOwner) return false;
      if (!q) return true;
      return (
        p.name.toLowerCase().includes(q) ||
        p.handle.toLowerCase().includes(q) ||
        (p.role ?? "").toLowerCase().includes(q)
      );
    });
  }, [people, resolvedOwner, search]);

  const owner = people.find((p) => p.id === resolvedOwner);

  const toggle = (id: string) => {
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  return (
    <HqDialog
      title={`Invite people to ${title}`}
      onClose={onClose}
      footer={
        <>
          <button type="button" className="b-btn b-btn-ghost" onClick={onClose}>
            Cancel
          </button>
          <button
            type="button"
            className="b-btn b-btn-bolster"
            onClick={() => {
              onSave([...selected]);
              onClose();
            }}
          >
            Save ({selected.size + 1})
          </button>
        </>
      }
    >
      <div className="space-y-3 text-sm">
        <p className="text-xs" style={{ color: "var(--b-pitch-600)" }}>
          Only you and the people you invite can see this in the sidebar.
        </p>

        {owner && (
          <div
            className="flex items-center justify-between gap-2.5 rounded-(--b-radius) px-3 py-2"
            style={{
              background: "var(--b-cement-100)",
              border: "1px solid var(--b-line-card)",
            }}
          >
            <div className="flex items-center gap-2.5 min-w-0">
              <MiniPersonAvatar person={owner} size={24} />
              <div className="min-w-0">
                <div
                  className="truncate text-xs font-medium"
                  style={{ color: "var(--b-pitch)" }}
                >
                  {owner.name}
                </div>
                <div
                  className="truncate text-[11px]"
                  style={{ color: "var(--b-pitch-500)" }}
                >
                  {owner.handle}
                </div>
              </div>
            </div>
            <span
              className="rounded-full px-2 py-0.5 text-[10px] font-medium"
              style={{
                background: "var(--b-cement-200)",
                color: "var(--b-pitch-600)",
              }}
            >
              Owner
            </span>
          </div>
        )}

        {people.length > 1 && (
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search people…"
            className={INPUT_CLASS}
          />
        )}

        <div className="max-h-60 overflow-y-auto b-scroll space-y-1">
          {others.length === 0 ? (
            <p
              className="py-4 text-center text-xs"
              style={{ color: "var(--b-pitch-500)" }}
            >
              {people.length <= 1
                ? "No other teammates yet."
                : "No matching people."}
            </p>
          ) : (
            others.map((person) => {
              const checked = selected.has(person.id);
              return (
                <button
                  key={person.id}
                  type="button"
                  onClick={() => toggle(person.id)}
                  className="w-full flex items-center justify-between gap-2.5 rounded-(--b-radius) px-3 py-2 text-left transition b-hover-btn"
                  style={{
                    background: checked ? "var(--b-selected-bg)" : undefined,
                  }}
                >
                  <div className="flex items-center gap-2.5 min-w-0">
                    <MiniPersonAvatar person={person} size={24} />
                    <div className="min-w-0">
                      <div
                        className="truncate text-xs font-medium"
                        style={{ color: "var(--b-pitch)" }}
                      >
                        {person.name}
                      </div>
                      <div
                        className="truncate text-[11px]"
                        style={{ color: "var(--b-pitch-500)" }}
                      >
                        {person.handle}
                      </div>
                    </div>
                  </div>
                  <span
                    className="flex h-4.5 w-4.5 shrink-0 items-center justify-center rounded-sm"
                    style={
                      checked
                        ? {
                            background: "var(--b-bolster)",
                            color: "#111111",
                          }
                        : {
                            border: "1px solid var(--b-line-input)",
                            color: "transparent",
                          }
                    }
                  >
                    <FaIcon name="check" className="w-2.5 h-2.5" />
                  </span>
                </button>
              );
            })
          )}
        </div>
      </div>
    </HqDialog>
  );
}
