import { useMemo, useState } from "react";
import { toast } from "sonner";
import { CREW_PACKS, type CrewPackTemplate } from "../lib/orgChart";
import { useBolsterHqStore } from "../store/useBolsterHqStore";
import { Badge, Btn, Choose, Input } from "../ui";
import { HqDialog } from "./HqDialog";

type Mode = "crews" | "custom" | "chats";

const CHAT_EXTRACTS = [
  {
    id: "memo",
    handle: "@board-memo",
    name: "Weekly board memo",
    task: "Compiles Friday revenue, blockers & shipped PRs",
    avatarId: "gloopies-3",
    source: "14 matching threads",
  },
  {
    id: "quote",
    handle: "@quote-builder",
    name: "Site-walk quote drafter",
    task: "Turns job notes into draft quotes queued in Needs you",
    avatarId: "gloopies-14",
    source: "29 matching threads",
  },
  {
    id: "changelog",
    handle: "@release-notes",
    name: "Release changelog editor",
    task: "Groups merged PRs into customer-facing notes",
    avatarId: "gloopies-8",
    source: "9 matching threads",
  },
];

/**
 * Inline Org Chart dialog to hire a single agent, drop a pre-wired crew pack,
 * or extract draft agents from chat exports directly under any manager node.
 */
export function AddCrewDialog({
  defaultManagerId,
  onClose,
}: {
  defaultManagerId: string | null;
  onClose: () => void;
}) {
  const people = useBolsterHqStore((s) => s.people);
  const agents = useBolsterHqStore((s) => s.agents);
  const addOrgAgent = useBolsterHqStore((s) => s.addOrgAgent);
  const autoArrangeOrg = useBolsterHqStore((s) => s.autoArrangeOrg);

  const [mode, setMode] = useState<Mode>("crews");
  const [managerId, setManagerId] = useState<string | null>(
    defaultManagerId ?? people[0]?.id ?? null,
  );
  const [customName, setCustomName] = useState("");
  const [customHandle, setCustomHandle] = useState("");
  const [customTask, setCustomTask] = useState("");

  const managerOptions = useMemo(
    () => [
      ...people.map((p) => ({
        value: p.id,
        label: p.name,
        description: `${p.role} · Person`,
      })),
      ...agents.map((a) => ({
        value: a.id,
        label: a.handle,
        description: `${a.name} · Agent`,
      })),
    ],
    [people, agents],
  );

  const installPack = (pack: CrewPackTemplate) => {
    const createdIds: string[] = [];
    for (const def of pack.agents) {
      const parentId =
        def.reportsToIndex !== undefined
          ? (createdIds[def.reportsToIndex] ?? managerId)
          : managerId;
      const id = addOrgAgent({
        handle: def.handle,
        name: def.name,
        harness: def.harness,
        task: def.task,
        avatarId: def.avatarId,
        reportsTo: parentId,
      });
      createdIds.push(id);
    }
    autoArrangeOrg();
    toast.success(`Added ${pack.name} to your Org Chart`);
    onClose();
  };

  const createCustom = () => {
    const name = customName.trim();
    if (!name) return;
    const handle =
      customHandle.trim() ||
      `@${name
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, "-")
        .replace(/^-|-$/g, "")}`;
    addOrgAgent({
      handle,
      name,
      task: customTask.trim() || "Ready for assignments",
      avatarId: "gloopies-3",
      reportsTo: managerId,
    });
    autoArrangeOrg();
    toast.success(`Added ${handle} to Org Chart`);
    onClose();
  };

  return (
    <HqDialog title="Add agent or crew to Org Chart" onClose={onClose} wide>
      <div className="space-y-4">
        <p className="text-xs" style={{ color: "var(--b-pitch-500)" }}>
          New agents inherit reporting lines immediately and bubble
          human-required actions upward.
        </p>
        <Choose
          label="Reports to"
          options={managerOptions}
          value={managerId}
          onChange={setManagerId}
          placeholder="Select a person or manager agent…"
          clearable
        />

        <div
          className="inline-flex items-center p-1 rounded-(--b-radius) gap-1"
          style={{ background: "var(--b-cement-200)" }}
        >
          {(
            [
              ["crews", "Crew packs"],
              ["custom", "Custom agent"],
              ["chats", "From your chats"],
            ] as const
          ).map(([id, label]) => (
            <button
              key={id}
              type="button"
              onClick={() => setMode(id)}
              className="px-2.5 py-1 rounded-(--b-radius-control) text-xs font-medium transition"
              style={
                mode === id
                  ? {
                      background: "var(--b-white)",
                      color: "var(--b-pitch)",
                      boxShadow: "var(--b-shadow-xs)",
                    }
                  : { color: "var(--b-pitch-600)" }
              }
            >
              {label}
            </button>
          ))}
        </div>

        {mode === "crews" && (
          <div className="space-y-2.5">
            {CREW_PACKS.map((pack) => (
              <div
                key={pack.id}
                className="b-card p-3 flex items-center justify-between gap-3"
              >
                <div className="min-w-0 space-y-1">
                  <div className="flex items-center gap-2">
                    <span
                      className="text-xs font-medium"
                      style={{ color: "var(--b-pitch)" }}
                    >
                      {pack.name}
                    </span>
                    <Badge tone="plain">
                      {pack.agents.length}{" "}
                      {pack.agents.length === 1 ? "agent" : "agents"}
                    </Badge>
                  </div>
                  <p
                    className="text-xs"
                    style={{ color: "var(--b-pitch-600)" }}
                  >
                    {pack.summary}
                  </p>
                </div>
                <Btn
                  severity="info"
                  size="sm"
                  onClick={() => installPack(pack)}
                >
                  Add to chart
                </Btn>
              </div>
            ))}
          </div>
        )}

        {mode === "custom" && (
          <div className="space-y-3">
            <Input
              label="Agent name"
              value={customName}
              onChange={(e) => setCustomName(e.target.value)}
              placeholder="e.g. Renewals specialist"
            />
            <Input
              label="Handle (optional)"
              value={customHandle}
              onChange={(e) => setCustomHandle(e.target.value)}
              placeholder="@renewals"
            />
            <Input
              label="What it looks after"
              value={customTask}
              onChange={(e) => setCustomTask(e.target.value)}
              placeholder="Tracks upcoming contract renewals and drafts check-ins"
            />
            <div className="flex justify-end gap-2 pt-1">
              <Btn severity="tertiary-borderless" onClick={onClose}>
                Cancel
              </Btn>
              <Btn
                severity="bolster"
                disabled={!customName.trim()}
                onClick={createCustom}
              >
                Add agent
              </Btn>
            </div>
          </div>
        )}

        {mode === "chats" && (
          <div className="space-y-2.5">
            <p className="text-xs" style={{ color: "var(--b-pitch-600)" }}>
              Draft agents suggested from recurring channel prompts or uploaded
              Claude / ChatGPT exports:
            </p>
            {CHAT_EXTRACTS.map((item) => (
              <div
                key={item.id}
                className="b-card p-3 flex items-center justify-between gap-3"
              >
                <div className="min-w-0 space-y-0.5">
                  <div className="flex items-center gap-2">
                    <span
                      className="text-xs font-medium"
                      style={{ color: "var(--b-pitch)" }}
                    >
                      {item.name}
                    </span>
                    <Badge tone="info">{item.source}</Badge>
                  </div>
                  <p
                    className="text-xs"
                    style={{ color: "var(--b-pitch-600)" }}
                  >
                    {item.task}
                  </p>
                </div>
                <Btn
                  severity="secondary"
                  size="sm"
                  onClick={() => {
                    addOrgAgent({
                      handle: item.handle,
                      name: item.name,
                      task: item.task,
                      avatarId: item.avatarId,
                      reportsTo: managerId,
                    });
                    autoArrangeOrg();
                    toast.success(`Added ${item.handle} draft to Org Chart`);
                    onClose();
                  }}
                >
                  Create draft
                </Btn>
              </div>
            ))}
          </div>
        )}
      </div>
    </HqDialog>
  );
}
