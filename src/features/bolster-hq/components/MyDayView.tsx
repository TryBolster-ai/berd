import { useState } from "react";
import {
  canUserSeeAgent,
  canUserSeeChannel,
  useBolsterHqStore,
} from "../store/useBolsterHqStore";
import { FaIcon } from "./FaIcon";
import { NeedsYouPanel } from "./NeedsYouPanel";

export function MyDayView() {
  const currentUserId = useBolsterHqStore((s) => s.currentUserId);
  const activePersonId = useBolsterHqStore((s) => s.activePersonId);
  const people = useBolsterHqStore((s) => s.people);
  const agents = useBolsterHqStore((s) => s.agents);
  const channels = useBolsterHqStore((s) => s.channels);
  const tasks = useBolsterHqStore((s) => s.tasks);
  const dailyNotepads = useBolsterHqStore((s) => s.dailyNotepads);
  const taskRailFilter = useBolsterHqStore((s) => s.taskRailFilter);

  const setActivePersonId = useBolsterHqStore((s) => s.setActivePersonId);
  const setTaskRailFilter = useBolsterHqStore((s) => s.setTaskRailFilter);
  const setNotepadCursorBlockId = useBolsterHqStore(
    (s) => s.setNotepadCursorBlockId,
  );
  const updateNotepadNote = useBolsterHqStore((s) => s.updateNotepadNote);
  const insertNoteBlockAtCursor = useBolsterHqStore(
    (s) => s.insertNoteBlockAtCursor,
  );
  const insertTaskAtCursor = useBolsterHqStore((s) => s.insertTaskAtCursor);
  const addTaskToNotepad = useBolsterHqStore((s) => s.addTaskToNotepad);
  const toggleTaskDone = useBolsterHqStore((s) => s.toggleTaskDone);
  const renameTask = useBolsterHqStore((s) => s.renameTask);
  const setTaskChannel = useBolsterHqStore((s) => s.setTaskChannel);
  const cycleTaskDue = useBolsterHqStore((s) => s.cycleTaskDue);
  const openChannel = useBolsterHqStore((s) => s.openChannel);

  const [pickerOpen, setPickerOpen] = useState(false);
  const [pickerQuery, setPickerQuery] = useState("");

  const visibleAgents = agents.filter((a) => canUserSeeAgent(a, currentUserId));
  const visibleChannels = channels.filter((c) =>
    canUserSeeChannel(c, currentUserId),
  );

  const selectedPerson = people.find((p) => p.id === activePersonId);
  const selectedAgent = visibleAgents.find((a) => a.handle === activePersonId);
  const activeLabel = selectedPerson
    ? `${selectedPerson.name}${selectedPerson.id === currentUserId ? " (you)" : ""}`
    : selectedAgent
      ? `${selectedAgent.handle} (${selectedAgent.name})`
      : "My day";

  const blocks = dailyNotepads[activePersonId] ?? [
    {
      id: "nb-default",
      type: "note" as const,
      text: "Write notes freely and drop a synced task anywhere at your cursor.",
    },
  ];

  const assignedTasks = tasks.filter((t) => t.assigneeId === activePersonId);
  const filteredRailTasks = assignedTasks.filter((t) => {
    if (taskRailFilter === "today") return t.due === "Today";
    if (taskRailFilter === "project") return t.channelId !== null;
    if (taskRailFilter === "notepad") return t.source === "notepad";
    return true;
  });

  const q = pickerQuery.trim().toLowerCase();
  const filteredPeople = people.filter(
    (p) =>
      !q ||
      p.name.toLowerCase().includes(q) ||
      p.role.toLowerCase().includes(q),
  );
  const filteredAgents = visibleAgents.filter(
    (a) =>
      !q ||
      a.handle.toLowerCase().includes(q) ||
      a.name.toLowerCase().includes(q),
  );

  return (
    <div className="h-full overflow-y-auto b-scroll p-5">
      <div className="max-w-5xl mx-auto space-y-5">
        {/* Header with Right-Aligned Searchable People & Agents Dropdown */}
        <div className="flex items-center justify-between gap-3">
          <h1 className="b-h text-2xl leading-tight">My day</h1>
          <div className="relative">
            <button
              type="button"
              onClick={() => setPickerOpen((v) => !v)}
              className="b-btn b-btn-secondary px-3 py-1.5"
            >
              {selectedAgent ? (
                <FaIcon name="sparkles" className="w-3.5 h-3.5" />
              ) : (
                <span
                  className="w-5 h-5 rounded-full text-[10px] font-medium inline-flex items-center justify-center"
                  style={{
                    background: "var(--b-btn-primary-bg)",
                    color: "var(--b-btn-primary-fg)",
                  }}
                >
                  {selectedPerson?.initials ?? "SC"}
                </span>
              )}
              <span>{activeLabel}</span>
              <FaIcon name="chevronDown" className="w-3 h-3" />
            </button>

            {pickerOpen && (
              <div
                className="absolute right-0 mt-1.5 w-72 b-card p-2 z-30 space-y-2"
                style={{ boxShadow: "var(--b-shadow-md)" }}
              >
                <input
                  type="text"
                  value={pickerQuery}
                  onChange={(e) => setPickerQuery(e.target.value)}
                  placeholder="Search people or @agents…"
                  className="b-input w-full px-2.5 py-1.5 text-xs"
                />
                <div className="max-h-64 overflow-y-auto b-scroll space-y-2">
                  <div>
                    <div className="b-eyebrow px-2 py-1">People</div>
                    {filteredPeople.map((p) => (
                      <button
                        key={p.id}
                        type="button"
                        onClick={() => {
                          setActivePersonId(p.id);
                          setPickerOpen(false);
                        }}
                        className="w-full text-left px-2 py-1.5 rounded-(--b-radius) text-xs b-hover-btn flex items-center justify-between"
                      >
                        <span style={{ color: "var(--b-pitch)" }}>
                          {p.name}
                          {p.id === currentUserId ? " (you)" : ""}
                        </span>
                        <span style={{ color: "var(--b-pitch-500)" }}>
                          {tasks.filter((t) => t.assigneeId === p.id).length}
                        </span>
                      </button>
                    ))}
                  </div>
                  <div>
                    <div className="b-eyebrow px-2 py-1">Agents</div>
                    {filteredAgents.map((a) => (
                      <button
                        key={a.id}
                        type="button"
                        onClick={() => {
                          setActivePersonId(a.handle);
                          setPickerOpen(false);
                        }}
                        className="w-full text-left px-2 py-1.5 rounded-(--b-radius) text-xs b-hover-btn flex items-center justify-between"
                      >
                        <span style={{ color: "var(--b-blueprint)" }}>
                          {a.handle}
                        </span>
                        <span style={{ color: "var(--b-pitch-500)" }}>
                          {
                            tasks.filter((t) => t.assigneeId === a.handle)
                              .length
                          }
                        </span>
                      </button>
                    ))}
                  </div>
                </div>
              </div>
            )}
          </div>
        </div>

        {/* Unified Needs You / Working Now / Handled Inbox (Org Chart Bubble-Up) */}
        <NeedsYouPanel activePersonId={activePersonId} />

        {/* Two-Column Freeform Daily Notepad + Synced Task List */}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
          {/* Freeform Daily Notepad Canvas */}
          <div className="lg:col-span-7 b-card overflow-hidden">
            <div
              className="px-4 py-3 flex items-center justify-between gap-2"
              style={{ borderBottom: "1px solid var(--b-pitch-200)" }}
            >
              <div className="b-h text-sm">
                {new Date().toLocaleDateString(undefined, {
                  weekday: "long",
                  month: "short",
                  day: "numeric",
                })}
              </div>
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => insertNoteBlockAtCursor(activePersonId)}
                  className="b-btn b-btn-secondary"
                >
                  + Note
                </button>
                <button
                  type="button"
                  onClick={() => insertTaskAtCursor(activePersonId)}
                  className="b-btn b-btn-bolster"
                >
                  <FaIcon name="plus" className="w-3.5 h-3.5" />
                  <span>Add task</span>
                </button>
              </div>
            </div>

            <div className="p-4 space-y-2.5">
              {blocks.map((block) => {
                if (block.type === "note") {
                  return (
                    <textarea
                      key={block.id}
                      rows={2}
                      value={block.text ?? ""}
                      onFocus={() => setNotepadCursorBlockId(block.id)}
                      onChange={(e) =>
                        updateNotepadNote(
                          activePersonId,
                          block.id,
                          e.target.value,
                        )
                      }
                      placeholder="Write freely…"
                      className="w-full text-sm bg-transparent resize-none focus:outline-none leading-relaxed p-1.5 rounded-(--b-radius)"
                      style={{ color: "var(--b-body)" }}
                    />
                  );
                }

                const task = tasks.find((t) => t.id === block.taskId);
                if (!task) return null;
                return (
                  <div
                    key={block.id}
                    className="p-2.5 rounded-(--b-radius) flex flex-wrap items-center gap-2"
                    style={{
                      background: "var(--b-page)",
                      border: "1px solid var(--b-pitch-200)",
                    }}
                  >
                    <button
                      type="button"
                      onClick={() => toggleTaskDone(task.id)}
                      className="w-4 h-4 rounded flex items-center justify-center shrink-0"
                      style={{
                        border: "1px solid var(--b-pitch-300)",
                        background:
                          task.status === "done"
                            ? "var(--b-check)"
                            : "transparent",
                        color: "#ffffff",
                      }}
                      aria-label="Toggle task complete"
                    >
                      {task.status === "done" && (
                        <FaIcon name="check" className="w-3 h-3" />
                      )}
                    </button>
                    <input
                      type="text"
                      value={task.title}
                      onFocus={() => setNotepadCursorBlockId(block.id)}
                      onChange={(e) => renameTask(task.id, e.target.value)}
                      placeholder="Task title…"
                      className={`flex-1 min-w-[140px] text-xs bg-transparent focus:outline-none ${task.status === "done" ? "line-through opacity-60" : ""}`}
                      style={{ color: "var(--b-pitch)" }}
                    />
                    <select
                      value={task.channelId ?? ""}
                      onChange={(e) =>
                        setTaskChannel(task.id, e.target.value || null)
                      }
                      className="b-input px-1.5 py-0.5 text-xs"
                    >
                      <option value="">Personal</option>
                      {visibleChannels.map((c) => (
                        <option key={c.id} value={c.id}>
                          #{c.name}
                        </option>
                      ))}
                    </select>
                    <button
                      type="button"
                      onClick={() => cycleTaskDue(task.id)}
                      className="text-xs px-2 py-0.5 rounded-full b-hover-btn"
                      style={{
                        background: "var(--b-cement-200)",
                        color: "var(--b-pitch-700)",
                      }}
                    >
                      {task.due}
                    </button>
                  </div>
                );
              })}
            </div>
          </div>

          {/* Synced Task Database Rail */}
          <div className="lg:col-span-5 b-card overflow-hidden">
            <div
              className="px-4 py-3 flex items-center justify-between gap-2"
              style={{ borderBottom: "1px solid var(--b-pitch-200)" }}
            >
              <div className="b-h text-sm">
                Synced tasks ({assignedTasks.length})
              </div>
              <div className="flex items-center gap-1">
                {(
                  [
                    ["all", "All"],
                    ["today", "Today"],
                    ["project", "Channel"],
                    ["notepad", "Notepad"],
                  ] as const
                ).map(([f, lbl]) => (
                  <button
                    key={f}
                    type="button"
                    onClick={() => setTaskRailFilter(f)}
                    className={`px-2 py-0.5 rounded-(--b-radius) text-xs font-medium ${taskRailFilter === f ? "b-btn-selected" : "b-btn-ghost"}`}
                  >
                    {lbl}
                  </button>
                ))}
              </div>
            </div>

            <div
              className="divide-y"
              style={{ borderColor: "var(--b-pitch-200)" }}
            >
              {filteredRailTasks.length === 0 ? (
                <div
                  className="p-6 text-center text-xs"
                  style={{ color: "var(--b-pitch-500)" }}
                >
                  No tasks match this filter.
                </div>
              ) : (
                filteredRailTasks.map((t) => {
                  const ch = channels.find((c) => c.id === t.channelId);
                  return (
                    <div
                      key={t.id}
                      className="px-3.5 py-2.5 flex items-start justify-between gap-2.5 text-xs"
                    >
                      <div className="flex items-start gap-2 min-w-0">
                        <button
                          type="button"
                          onClick={() => toggleTaskDone(t.id)}
                          className="w-4 h-4 mt-0.5 rounded flex items-center justify-center shrink-0"
                          style={{
                            border: "1px solid var(--b-pitch-300)",
                            background:
                              t.status === "done"
                                ? "var(--b-check)"
                                : "transparent",
                            color: "#ffffff",
                          }}
                          aria-label="Toggle task complete"
                        >
                          {t.status === "done" && (
                            <FaIcon name="check" className="w-3 h-3" />
                          )}
                        </button>
                        <div className="min-w-0">
                          <div
                            className={
                              t.status === "done"
                                ? "line-through opacity-60"
                                : ""
                            }
                            style={{ color: "var(--b-pitch)" }}
                          >
                            {t.title || "(Untitled task)"}
                          </div>
                          <div className="flex items-center gap-2 mt-0.5 text-xs">
                            {ch ? (
                              <button
                                type="button"
                                onClick={() => openChannel(ch.id, "tasks")}
                                className="hover:underline"
                                style={{ color: "var(--b-blueprint)" }}
                              >
                                #{ch.name}
                              </button>
                            ) : (
                              <span style={{ color: "var(--b-pitch-500)" }}>
                                Personal
                              </span>
                            )}
                            <span style={{ color: "var(--b-pitch-500)" }}>
                              · {t.due}
                            </span>
                          </div>
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={() => addTaskToNotepad(activePersonId, t.id)}
                        className="b-btn b-btn-ghost px-1.5 py-0.5 shrink-0"
                        title="Pin to today's notepad"
                      >
                        Pin
                      </button>
                    </div>
                  );
                })
              )}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
