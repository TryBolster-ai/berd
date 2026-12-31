import { dmThreadKey } from "../lib/directMessages";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { cn } from "@/shared/lib/cn";
import { Badge } from "../ui";
import type { VoiceTarget } from "../hooks/useVoiceTranscription";
import {
  canUserSeeAgent,
  canUserSeeChannel,
  useBolsterHqStore,
} from "../store/useBolsterHqStore";
import type {
  ChannelTabId,
  ChatMessage,
  MeetingProviderId,
  TaskStatus,
} from "../types";
import { AnswerRows } from "../agents/AnswerRows";
import { Avatar } from "../chat/Avatar";
import { Composer, type ComposerHandle } from "../chat/Composer";
import { ConversationComposer } from "../chat/ConversationComposer";
import { DeliveryPill } from "../chat/DeliveryPill";
import {
  addFiles,
  discardEdit,
  editDraftKey,
  readDraft,
  writeDraft,
} from "../chat/drafts";
import { FileDrop } from "../chat/FileDrop";
import { MessageText } from "../chat/MessageText";
import { PageActions } from "../chat/PageActions";
import { stickToBottom } from "../chat/stickToBottom";
import { ThreadPane } from "../chat/ThreadPane";
import { FaIcon } from "./FaIcon";
import { ModSlot } from "../mods/ModSlot";
import type { ModAnchorName } from "../mods/types";
import { ListView } from "../workflows/ListView";
import { useWorkflows } from "../workflows/useWorkflows";
import { WorkflowForms } from "../workflows/WorkflowForms";
import { WorkflowsView } from "../workflows/WorkflowsView";

interface SlackChatViewProps {
  mode: "channel" | "dm";
  activeVoiceTarget: VoiceTarget | null;
  onToggleVoice: (target: VoiceTarget) => void;
}

const REACTION_PRESETS = ["+1", "Ship", "Eyes", "Noted", "Done"];

export function SlackChatView({
  mode,
  activeVoiceTarget,
  onToggleVoice,
}: SlackChatViewProps) {
  const currentUserId = useBolsterHqStore((s) => s.currentUserId);
  const activeChannelId = useBolsterHqStore((s) => s.activeChannelId);
  const activeChannelTab = useBolsterHqStore((s) => s.activeChannelTab);
  const lists = useWorkflows((s) => s.lists);
  const activeDmId = useBolsterHqStore((s) => s.activeDmId);
  const channels = useBolsterHqStore((s) => s.channels);
  const people = useBolsterHqStore((s) => s.people);
  const agents = useBolsterHqStore((s) => s.agents);
  const messages = useBolsterHqStore((s) => s.messages);
  const tasks = useBolsterHqStore((s) => s.tasks);
  const activeThread = useBolsterHqStore((s) => s.activeThread);
  const sidePanelOpen = useBolsterHqStore((s) => s.sidePanelOpen);
  const unreadFrom = useBolsterHqStore((s) => s.unreadFrom);
  const projectLayout = useBolsterHqStore((s) => s.projectLayout);
  const typingUsers = useBolsterHqStore((s) => s.typingUsers);

  const setActiveChannelTab = useBolsterHqStore((s) => s.setActiveChannelTab);
  const toggleSidePanel = useBolsterHqStore((s) => s.toggleSidePanel);
  const openSidePanel = useBolsterHqStore((s) => s.openSidePanel);
  const toggleReaction = useBolsterHqStore((s) => s.toggleReaction);
  const openMessageThread = useBolsterHqStore((s) => s.openMessageThread);
  const editMessage = useBolsterHqStore((s) => s.editMessage);
  const deleteMessage = useBolsterHqStore((s) => s.deleteMessage);
  const markUnreadFrom = useBolsterHqStore((s) => s.markUnreadFrom);
  const toggleSaveMessage = useBolsterHqStore((s) => s.toggleSaveMessage);
  const togglePinMessage = useBolsterHqStore((s) => s.togglePinMessage);
  const toggleMuteMessage = useBolsterHqStore((s) => s.toggleMuteMessage);
  const setReminderOnMessage = useBolsterHqStore((s) => s.setReminderOnMessage);
  const forwardMessage = useBolsterHqStore((s) => s.forwardMessage);
  const saveMessageToMemory = useBolsterHqStore((s) => s.saveMessageToMemory);
  const createTaskFromMessage = useBolsterHqStore(
    (s) => s.createTaskFromMessage,
  );
  const runAgentOnMessage = useBolsterHqStore((s) => s.runAgentOnMessage);
  const copyMessageText = useBolsterHqStore((s) => s.copyMessageText);
  const copyMessageLink = useBolsterHqStore((s) => s.copyMessageLink);
  const launchHuddle = useBolsterHqStore((s) => s.launchHuddle);
  const toggleChannelPrivate = useBolsterHqStore((s) => s.toggleChannelPrivate);
  const toggleChannelMember = useBolsterHqStore((s) => s.toggleChannelMember);
  const toggleChannelAgent = useBolsterHqStore((s) => s.toggleChannelAgent);
  const setProjectLayout = useBolsterHqStore((s) => s.setProjectLayout);
  const addChannelTask = useBolsterHqStore((s) => s.addChannelTask);
  const toggleTaskDone = useBolsterHqStore((s) => s.toggleTaskDone);
  const cycleTaskStatus = useBolsterHqStore((s) => s.cycleTaskStatus);
  const openSettings = useBolsterHqStore((s) => s.openSettings);

  const [huddleOpen, setHuddleOpen] = useState(false);
  const [openMenu, setOpenMenu] = useState<{
    msgId: string;
    kind: "react" | "forward" | "agent" | "more";
  } | null>(null);
  const [editing, setEditing] = useState<ChatMessage | null>(null);
  const [newTaskTitle, setNewTaskTitle] = useState("");
  const [newTaskAssignee, setNewTaskAssignee] = useState(currentUserId);
  const [newTaskDue, setNewTaskDue] = useState("Today");

  const composerRef = useRef<ComposerHandle>(null);
  const endRef = useRef<HTMLDivElement>(null);

  const visibleChannels = channels.filter((c) =>
    canUserSeeChannel(c, currentUserId),
  );
  const visibleAgents = agents.filter((a) => canUserSeeAgent(a, currentUserId));

  const channel =
    mode === "channel"
      ? (visibleChannels.find((c) => c.id === activeChannelId) ??
        visibleChannels[0])
      : null;
  const channelLists = lists.filter((l) => l.channelId === channel?.id);
  const activeList = channelLists.find(
    (l) => `list:${l.id}` === activeChannelTab,
  );

  const dmPerson =
    mode === "dm" && activeDmId.startsWith("person:")
      ? people.find((p) => p.id === activeDmId.split(":")[1])
      : null;
  const dmAgent =
    mode === "dm" && activeDmId.startsWith("agent:")
      ? visibleAgents.find((a) => a.id === activeDmId.split(":")[1])
      : null;

  const threadKey =
    mode === "channel"
      ? (channel?.id ?? "q1-checkout-launch")
      : dmThreadKey(activeDmId, currentUserId);
  const headerTitle =
    mode === "channel"
      ? (channel?.name ?? "channel")
      : dmPerson
        ? dmPerson.name
        : dmAgent
          ? `${dmAgent.name} (${dmAgent.handle})`
          : "Direct message";
  const headerDesc =
    mode === "channel"
      ? (channel?.desc ?? "")
      : dmPerson
        ? `${dmPerson.role} · ${dmPerson.activity}`
        : dmAgent
          ? dmAgent.task
          : "";
  const placeholderTarget =
    mode === "channel" ? `#${headerTitle}` : headerTitle;

  const whoReads = channel?.private
    ? "Only its members can read this channel."
    : dmPerson && dmPerson.id !== currentUserId
      ? "Only the two of you can read this chat."
      : dmPerson || dmAgent
        ? "Only you can read this chat."
        : null;

  const threadMessages = messages[threadKey] ?? [];
  const activeTypers = (typingUsers[threadKey] ?? []).filter(
    (u) => u.userId !== currentUserId,
  );

  const activeThreadMessage =
    activeThread && activeThread.key === threadKey
      ? (threadMessages.find((m) => m.id === activeThread.msgId) ?? null)
      : null;

  const myName = people.find((p) => p.id === currentUserId)?.name ?? "You";
  // Messages hold their author's name and not an id, so a name has to do.
  const isOwn = (m: ChatMessage) => !m.isAgent && m.author === myName;
  const editLastMessage = () => {
    const last = threadMessages.findLast(isOwn);
    if (last) startEdit(last);
    return Boolean(last);
  };
  const startEdit = (msg: ChatMessage) => {
    if (editing?.id === msg.id) return;
    if (editing) discardEdit(editDraftKey(editing.id), editing.text);
    // Words that are there already are from an edit that something interrupted, such as an
    // update of HQ. They used to be written over.
    if (!readDraft(editDraftKey(msg.id)))
      writeDraft(editDraftKey(msg.id), msg.text);
    setEditing(msg);
  };
  const endEdit = () => {
    if (editing) discardEdit(editDraftKey(editing.id), editing.text);
    setEditing(null);
    // Otherwise the cursor is nowhere, and what is typed next is lost.
    composerRef.current?.focus();
  };

  const msgCount = threadMessages.length;
  useEffect(() => {
    void msgCount;
    if (typeof endRef.current?.scrollIntoView === "function") {
      endRef.current.scrollIntoView({ behavior: "smooth" });
    }
  }, [msgCount]);

  useEffect(() => {
    const onGlobalClick = () => {
      setOpenMenu(null);
      setHuddleOpen(false);
    };
    window.addEventListener("click", onGlobalClick);
    return () => window.removeEventListener("click", onGlobalClick);
  }, []);

  const channelTasks = channel
    ? tasks.filter((t) => t.channelId === channel.id)
    : [];

  return (
    <div
      className="h-full flex flex-col min-h-0"
      style={{ background: "var(--b-white)" }}
    >
      {/* Channel / DM Header: Name + Description underneath, Huddle + Side Panel pinned Top-Right */}
      <div
        data-part="channel-header"
        className="px-5 pt-3.5 pb-2.5 shrink-0"
        style={{ borderBottom: "1px solid var(--b-pitch-200)" }}
      >
        <div className="flex items-start justify-between gap-3">
          <div className="flex-1 min-w-0">
            <div className="flex items-center gap-1.5 min-w-0">
              {mode === "channel" &&
                (channel?.private ? (
                  <FaIcon
                    name="lock"
                    className="w-4 h-4 shrink-0"
                    style={{ color: "var(--b-pitch-600)" }}
                  />
                ) : (
                  <FaIcon
                    name="hash"
                    className="w-4 h-4 shrink-0"
                    style={{ color: "var(--b-pitch-600)" }}
                  />
                ))}
              <h1 className="b-h text-xl leading-tight truncate">
                {headerTitle}
              </h1>
              {dmAgent?.private && (
                <span
                  className="text-xs px-1.5 py-0.5 rounded-full"
                  style={{
                    background: "var(--b-cement-200)",
                    color: "var(--b-pitch-600)",
                  }}
                >
                  Private
                </span>
              )}
            </div>
            {headerDesc && (
              <p
                className="text-xs mt-1 truncate"
                style={{ color: "var(--b-pitch-500)" }}
              >
                {headerDesc}
              </p>
            )}
          </div>

          {/* Top-Right Controls: Huddle + Side Panel */}
          <div className="flex items-center gap-1.5 shrink-0 ml-auto">
            {dmAgent && (
              <button
                type="button"
                onClick={() => openSettings("agents")}
                className="b-btn b-btn-ghost px-2.5 py-1.5"
              >
                Access
              </button>
            )}
            <div className="relative">
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  setHuddleOpen((v) => !v);
                }}
                className="b-btn b-btn-secondary px-2.5 py-1.5"
              >
                <FaIcon name="headphones" className="w-3.5 h-3.5" />
                <span>Huddle</span>
              </button>
              {huddleOpen && (
                <div
                  className="absolute right-0 mt-1.5 w-64 b-card p-2 z-30 space-y-1"
                  style={{ boxShadow: "var(--b-shadow-md)" }}
                >
                  <div className="b-eyebrow px-2 py-1">Start meeting</div>
                  {(
                    [
                      ["gmeet", "Google Meet"],
                      ["zoom", "Zoom"],
                      ["teams", "Microsoft Teams"],
                    ] as [MeetingProviderId, string][]
                  ).map(([id, label]) => (
                    <button
                      key={id}
                      type="button"
                      onClick={() => {
                        setHuddleOpen(false);
                        void launchHuddle(id, headerTitle, false);
                      }}
                      className="w-full text-left px-2.5 py-1.5 rounded-(--b-radius) text-xs b-hover-btn flex items-center justify-between"
                      style={{ color: "var(--b-pitch)" }}
                    >
                      <span>{label}</span>
                      <span
                        className="text-xs"
                        style={{ color: "var(--b-pitch-500)" }}
                      >
                        Archive S3
                      </span>
                    </button>
                  ))}
                  <div
                    className="my-1"
                    style={{ borderTop: "1px solid var(--b-pitch-200)" }}
                  />
                  <button
                    type="button"
                    onClick={() => {
                      setHuddleOpen(false);
                      void launchHuddle("gmeet", headerTitle, true);
                    }}
                    className="w-full text-left px-2.5 py-1.5 rounded-(--b-radius) text-xs b-hover-btn font-medium"
                    style={{ color: "var(--b-blueprint)" }}
                  >
                    Copy customer invite link
                  </button>
                </div>
              )}
            </div>

            {channel && (
              <ModSlot
                name="channel.header"
                props={{ channelId: channel.id }}
              />
            )}
            <button
              type="button"
              onClick={() => toggleSidePanel()}
              className={`b-btn px-2.5 py-1.5 ${sidePanelOpen ? "b-btn-selected" : "b-btn-secondary"}`}
              title="Toggle dual side panel (⌘\)"
            >
              <FaIcon name="panelRight" className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">Side panel</span>
            </button>
          </div>
        </div>

        {/* Channel Sub-Tabs */}
        {mode === "channel" && (
          <div className="flex items-center gap-1 mt-2.5 overflow-x-auto b-no-scrollbar">
            {(
              [
                ["chat", "Messages"],
                ["tasks", `Tasks (${channelTasks.length})`],
                ["files", "Files & artifacts"],
                ["memory", "Memory"],
                ...channelLists.map((l) => [`list:${l.id}`, l.name]),
                ["workflows", "Workflows"],
                ["settings", "Settings"],
              ] as [ChannelTabId, string][]
            ).map(([tabId, label]) => {
              const active = activeChannelTab === tabId;
              return (
                <button
                  key={tabId}
                  type="button"
                  onClick={() => setActiveChannelTab(tabId)}
                  className="px-2.5 py-1 rounded-(--b-radius) text-xs font-medium shrink-0 transition"
                  style={
                    active
                      ? {
                          background: "var(--b-cement-200)",
                          color: "var(--b-pitch)",
                        }
                      : { color: "var(--b-pitch-600)" }
                  }
                >
                  {label}
                </button>
              );
            })}
          </div>
        )}
      </div>

      {/* Main Content Area */}
      {mode === "channel" && activeList ? (
        <ListView key={activeList.id} list={activeList} />
      ) : mode === "channel" && activeChannelTab === "workflows" && channel ? (
        <WorkflowsView key={channel.id} channelId={channel.id} />
      ) : mode === "channel" && activeChannelTab === "tasks" && channel ? (
        <div className="flex-1 overflow-y-auto b-scroll p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="b-h text-sm">Channel tasks</div>
            <div className="flex items-center gap-1.5">
              {(["list", "board"] as const).map((layout) => (
                <button
                  key={layout}
                  type="button"
                  onClick={() => setProjectLayout(layout)}
                  className={`b-btn ${projectLayout === layout ? "b-btn-selected" : "b-btn-secondary"}`}
                >
                  {layout === "list" ? "List" : "Board"}
                </button>
              ))}
            </div>
          </div>

          <div className="b-card p-4 flex flex-wrap items-center gap-2">
            <input
              type="text"
              value={newTaskTitle}
              onChange={(e) => setNewTaskTitle(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter" && newTaskTitle.trim()) {
                  addChannelTask(
                    channel.id,
                    newTaskTitle,
                    newTaskAssignee,
                    newTaskDue,
                  );
                  setNewTaskTitle("");
                }
              }}
              placeholder="Add a task synced to My day…"
              className="b-input flex-1 min-w-[200px] px-2.5 py-1.5 text-xs"
            />
            <select
              value={newTaskAssignee}
              onChange={(e) => setNewTaskAssignee(e.target.value)}
              className="b-input px-2 py-1.5 text-xs"
            >
              <optgroup label="People">
                {people.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name}
                  </option>
                ))}
              </optgroup>
              <optgroup label="Agents">
                {visibleAgents.map((a) => (
                  <option key={a.id} value={a.handle}>
                    {a.handle} ({a.name})
                  </option>
                ))}
              </optgroup>
            </select>
            <select
              value={newTaskDue}
              onChange={(e) => setNewTaskDue(e.target.value)}
              className="b-input px-2 py-1.5 text-xs"
            >
              <option value="Today">Today</option>
              <option value="Tomorrow">Tomorrow</option>
              <option value="This week">This week</option>
            </select>
            <button
              type="button"
              onClick={() => {
                if (!newTaskTitle.trim()) return;
                addChannelTask(
                  channel.id,
                  newTaskTitle,
                  newTaskAssignee,
                  newTaskDue,
                );
                setNewTaskTitle("");
              }}
              className="b-btn b-btn-bolster"
            >
              Add task
            </button>
          </div>

          {projectLayout === "list" ? (
            <div
              className="b-card divide-y"
              style={{ borderColor: "var(--b-pitch-200)" }}
            >
              {channelTasks.map((t) => {
                const assignee =
                  people.find((p) => p.id === t.assigneeId)?.name ??
                  t.assigneeId;
                return (
                  <div
                    key={t.id}
                    className="px-3.5 py-2.5 flex items-center justify-between gap-3 text-xs"
                  >
                    <div className="flex items-center gap-2.5 min-w-0">
                      <button
                        type="button"
                        onClick={() => toggleTaskDone(t.id)}
                        className="w-4 h-4 rounded flex items-center justify-center shrink-0"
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
                      <span
                        className={
                          t.status === "done" ? "line-through opacity-60" : ""
                        }
                        style={{ color: "var(--b-pitch)" }}
                      >
                        {t.title}
                      </span>
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
                      <span style={{ color: "var(--b-pitch-600)" }}>
                        {assignee}
                      </span>
                      <button
                        type="button"
                        onClick={() => cycleTaskStatus(t.id)}
                        className="b-btn b-btn-secondary py-0.5 px-2"
                      >
                        {t.status.replace("_", " ")}
                      </button>
                      <span style={{ color: "var(--b-pitch-500)" }}>
                        {t.due}
                      </span>
                    </div>
                  </div>
                );
              })}
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-4 gap-3">
              {(
                [
                  ["todo", "To do"],
                  ["in_progress", "In progress"],
                  ["review", "In review"],
                  ["done", "Done"],
                ] as [TaskStatus, string][]
              ).map(([st, label]) => (
                <div key={st} className="b-card p-4 space-y-2">
                  <div className="flex items-center justify-between text-xs font-medium">
                    <span style={{ color: "var(--b-pitch)" }}>{label}</span>
                    <span style={{ color: "var(--b-pitch-500)" }}>
                      {channelTasks.filter((t) => t.status === st).length}
                    </span>
                  </div>
                  {channelTasks
                    .filter((t) => t.status === st)
                    .map((t) => (
                      <button
                        key={t.id}
                        type="button"
                        onClick={() => cycleTaskStatus(t.id)}
                        className="w-full text-left p-2.5 rounded-(--b-radius) text-xs space-y-1 transition b-hover-btn"
                        style={{
                          background: "var(--b-page)",
                          border: "1px solid var(--b-pitch-200)",
                        }}
                      >
                        <div style={{ color: "var(--b-pitch)" }}>{t.title}</div>
                        <div
                          className="text-xs"
                          style={{ color: "var(--b-pitch-500)" }}
                        >
                          {people.find((p) => p.id === t.assigneeId)?.name ??
                            t.assigneeId}{" "}
                          · {t.due}
                        </div>
                      </button>
                    ))}
                </div>
              ))}
            </div>
          )}
        </div>
      ) : mode === "channel" && activeChannelTab === "files" && channel ? (
        <div className="flex-1 overflow-y-auto b-scroll p-5 space-y-3">
          <div className="flex items-center justify-between">
            <div className="b-h text-sm">Files & artifacts</div>
            <button
              type="button"
              onClick={() =>
                openSidePanel("design", "product", `${channel.name} design`)
              }
              className="b-btn b-btn-bolster"
            >
              Open design canvas
            </button>
          </div>
          {channel.files.length === 0 ? (
            <div
              className="b-card p-8 text-center text-xs"
              style={{ color: "var(--b-pitch-500)" }}
            >
              No files or artifacts in #{channel.name} yet.
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              {channel.files.map((f) => (
                <button
                  key={f.id}
                  type="button"
                  onClick={() => {
                    if (f.panel) {
                      openSidePanel(f.panel, f.panelMode, f.name);
                    }
                  }}
                  className="b-card p-5 text-left flex items-center justify-between gap-3 transition b-hover-btn"
                >
                  <div className="flex items-center gap-3 min-w-0">
                    <FaIcon
                      name="fileText"
                      className="w-4 h-4 shrink-0"
                      style={{ color: "var(--b-pitch-600)" }}
                    />
                    <div className="min-w-0">
                      <div
                        className="text-xs font-medium truncate"
                        style={{ color: "var(--b-pitch)" }}
                      >
                        {f.name}
                      </div>
                      <div
                        className="text-xs truncate"
                        style={{ color: "var(--b-pitch-500)" }}
                      >
                        {f.meta}
                      </div>
                    </div>
                  </div>
                  {f.panel && (
                    <span
                      className="text-xs font-medium shrink-0"
                      style={{ color: "var(--b-blueprint)" }}
                    >
                      Open
                    </span>
                  )}
                </button>
              ))}
            </div>
          )}
        </div>
      ) : mode === "channel" && activeChannelTab === "memory" && channel ? (
        <div className="flex-1 overflow-y-auto b-scroll p-5 space-y-3">
          <div className="flex items-center justify-between">
            <div className="b-h text-sm">Channel memory</div>
            <button
              type="button"
              onClick={() => openSettings("brain")}
              className="b-btn b-btn-secondary"
            >
              Open Company brain
            </button>
          </div>
          {channel.memory.length === 0 ? (
            <div
              className="b-card p-8 text-center text-xs"
              style={{ color: "var(--b-pitch-500)" }}
            >
              Save any message to memory from the hover menu to persist it into
              this channel&apos;s Brain scope.
            </div>
          ) : (
            channel.memory.map((m) => (
              <div key={m.id} className="b-card p-5 space-y-1">
                <div className="flex items-center justify-between gap-2">
                  <div className="b-h text-sm">{m.title}</div>
                  <span
                    className="text-xs"
                    style={{ color: "var(--b-pitch-500)" }}
                  >
                    {m.meta}
                  </span>
                </div>
                <p
                  className="text-xs leading-relaxed"
                  style={{ color: "var(--b-body)" }}
                >
                  {m.summary}
                </p>
              </div>
            ))
          )}
        </div>
      ) : mode === "channel" && activeChannelTab === "settings" && channel ? (
        <div className="flex-1 overflow-y-auto b-scroll p-5 space-y-4 max-w-2xl">
          <div className="b-card p-5 space-y-3">
            <div className="flex items-center justify-between gap-3">
              <div>
                <div className="b-h text-sm">Channel visibility</div>
                <div
                  className="text-xs"
                  style={{ color: "var(--b-pitch-500)" }}
                >
                  {channel.private
                    ? "Private — only invited people and agents can see this channel, its tasks, or its memory."
                    : "Public — everyone in Bolster HQ can view and join."}
                </div>
              </div>
              <button
                type="button"
                onClick={() => toggleChannelPrivate(channel.id)}
                className="b-btn b-btn-secondary"
              >
                {channel.private ? "Make public" : "Make private"}
              </button>
            </div>
          </div>

          <div className="b-card p-5 space-y-3">
            <div className="b-h text-sm">People with access</div>
            <div className="flex flex-wrap gap-2">
              {people.map((p) => {
                const active = channel.memberIds.includes(p.id);
                return (
                  <button
                    key={p.id}
                    type="button"
                    onClick={() => toggleChannelMember(channel.id, p.id)}
                    className={`b-btn ${active ? "b-btn-selected" : "b-btn-secondary"}`}
                  >
                    {active && <FaIcon name="check" className="w-3 h-3" />}
                    <span>{p.name}</span>
                  </button>
                );
              })}
            </div>
          </div>

          <div className="b-card p-5 space-y-3">
            <div className="b-h text-sm">Agents in this channel</div>
            <div className="flex flex-wrap gap-2">
              {visibleAgents.map((a) => {
                const active = channel.agentIds.includes(a.id);
                return (
                  <button
                    key={a.id}
                    type="button"
                    onClick={() => toggleChannelAgent(channel.id, a.id)}
                    className={`b-btn ${active ? "b-btn-selected" : "b-btn-secondary"}`}
                  >
                    {active && <FaIcon name="check" className="w-3 h-3" />}
                    <span>{a.handle}</span>
                  </button>
                );
              })}
            </div>
          </div>
        </div>
      ) : (
        /* Slack-style Messages + Thread Split */
        <div className="flex-1 flex min-h-0 min-w-0 overflow-hidden">
          <FileDrop
            className="flex-1 flex flex-col min-h-0 min-w-0"
            onFiles={(files) =>
              addFiles(
                editing && threadMessages.some((m) => m.id === editing.id)
                  ? editDraftKey(editing.id)
                  : threadKey,
                threadKey,
                files,
              )
            }
          >
            <div
              ref={stickToBottom}
              data-part="messages"
              className="flex-1 overflow-y-auto b-scroll py-3"
            >
              <ChannelSlot name="channel.messages" channelId={channel?.id}>
                {" "}
                {threadMessages.length === 0 ? (
                  <div
                    className="px-5 py-10 text-xs text-center"
                    style={{ color: "var(--b-pitch-500)" }}
                  >
                    This is the beginning of {placeholderTarget}.
                  </div>
                ) : (
                  threadMessages.map((msg) => {
                    const isMenuOpen = openMenu?.msgId === msg.id;
                    const isUnreadMarker = unreadFrom[threadKey] === msg.id;
                    const isEditingThis = editing?.id === msg.id;
                    return (
                      <div key={msg.id}>
                        {isUnreadMarker && (
                          <div className="px-5 py-1 flex items-center gap-2">
                            <span
                              className="flex-1 h-px"
                              style={{ background: "var(--b-red)" }}
                            />
                            <span
                              className="text-xs font-medium"
                              style={{ color: "var(--b-danger-ink)" }}
                            >
                              New
                            </span>
                          </div>
                        )}
                        <div
                          data-menu-open={isMenuOpen}
                          className="slack-msg-row px-5 py-2 flex items-start gap-3"
                        >
                          <Avatar author={msg.author} isAgent={msg.isAgent} />

                          <div className="flex-1 min-w-0">
                            <div className="flex items-center flex-wrap gap-1.5">
                              <span
                                className="text-xs font-medium"
                                style={{ color: "var(--b-pitch)" }}
                              >
                                {msg.author}
                              </span>
                              <span
                                className="text-xs px-1.5 py-0.2 rounded-(--b-radius)"
                                style={{
                                  background: "var(--b-cement-200)",
                                  color: "var(--b-pitch-600)",
                                }}
                              >
                                {msg.badge}
                              </span>
                              <span
                                className="text-xs"
                                style={{ color: "var(--b-pitch-500)" }}
                              >
                                {msg.time}
                              </span>
                              {msg.edited && (
                                <span
                                  className="text-xs"
                                  style={{ color: "var(--b-pitch-500)" }}
                                >
                                  (edited)
                                </span>
                              )}
                              {msg.pinned && (
                                <span
                                  className="text-xs"
                                  style={{ color: "var(--b-blueprint)" }}
                                >
                                  Pinned
                                </span>
                              )}
                              {msg.saved && (
                                <span
                                  className="text-xs"
                                  style={{ color: "var(--b-blueprint)" }}
                                >
                                  Saved
                                </span>
                              )}
                              {msg.reminder && (
                                <span
                                  className="text-xs"
                                  style={{ color: "var(--b-orange-900)" }}
                                >
                                  Reminder: {msg.reminder}
                                </span>
                              )}
                              <DeliveryPill status={msg.deliveryStatus} />
                            </div>

                            {isEditingThis ? (
                              <div className="mt-1.5">
                                <Composer
                                  threadKey={threadKey}
                                  draftKey={editDraftKey(msg.id)}
                                  sentText={msg.text}
                                  onSubmit={(text) => {
                                    editMessage(threadKey, msg.id, text);
                                    // Saved, so its files must stay.
                                    writeDraft(editDraftKey(msg.id), "");
                                    endEdit();
                                  }}
                                  onCancel={endEdit}
                                  placeholder="Edit message"
                                  autoFocus
                                />
                              </div>
                            ) : (
                              <>
                                <MessageText text={msg.text} />
                                {msg.steps && msg.steps.length > 0 && (
                                  <MessageStepsTrail steps={msg.steps} />
                                )}
                                {msg.citations && msg.citations.length > 0 && (
                                  <MessageCitations
                                    citations={msg.citations}
                                    onOpenBrain={() => openSettings("brain")}
                                  />
                                )}
                              </>
                            )}

                            {msg.card && (
                              <div
                                // On a phone the buttons go below. Beside them nobody could
                                // read what was saved, or who can read it.
                                className="mt-2 p-3 rounded-(--b-radius) flex flex-wrap items-center justify-between gap-3 max-w-lg"
                                style={{
                                  background: "var(--b-page)",
                                  border: "1px solid var(--b-pitch-200)",
                                }}
                              >
                                <div className="min-w-0 flex-1 basis-48">
                                  <div
                                    className="text-xs font-medium line-clamp-2"
                                    style={{ color: "var(--b-pitch)" }}
                                  >
                                    {msg.card.title}
                                  </div>
                                  <div
                                    className="text-xs line-clamp-2"
                                    style={{ color: "var(--b-pitch-500)" }}
                                  >
                                    {msg.card.sub}
                                  </div>
                                </div>
                                {msg.card.panel && (
                                  <button
                                    type="button"
                                    onClick={() => {
                                      const card = msg.card;
                                      if (!card?.panel) return;
                                      openSidePanel(
                                        card.panel,
                                        card.panelMode,
                                        card.title,
                                      );
                                    }}
                                    className="b-btn b-btn-info-soft shrink-0"
                                  >
                                    {msg.card.panelLabel ?? "Open"}
                                  </button>
                                )}
                                <PageActions
                                  threadKey={threadKey}
                                  message={msg}
                                />
                              </div>
                            )}

                            {/* Reactions + Thread Reply Count */}
                            {(msg.reactions.length > 0 ||
                              msg.replies.length > 0) && (
                              <div className="mt-1.5 flex items-center flex-wrap gap-1.5">
                                {msg.reactions.map((r) => (
                                  <button
                                    key={r.label}
                                    type="button"
                                    onClick={() =>
                                      toggleReaction(threadKey, msg.id, r.label)
                                    }
                                    className="px-2 py-0.5 rounded-full text-xs font-medium transition"
                                    style={{
                                      background: r.mine
                                        ? "var(--b-blueprint-50)"
                                        : "var(--b-cement-200)",
                                      color: r.mine
                                        ? "var(--b-blueprint)"
                                        : "var(--b-pitch-700)",
                                      border: r.mine
                                        ? "1px solid var(--b-blueprint-100)"
                                        : "1px solid transparent",
                                    }}
                                  >
                                    {r.label} {r.count}
                                  </button>
                                ))}
                                {msg.replies.length > 0 && (
                                  <button
                                    type="button"
                                    onClick={() =>
                                      openMessageThread(threadKey, msg.id)
                                    }
                                    className="text-xs font-medium hover:underline ml-1"
                                    style={{ color: "var(--b-blueprint)" }}
                                  >
                                    {msg.replies.length}{" "}
                                    {msg.replies.length === 1
                                      ? "reply"
                                      : "replies"}
                                  </button>
                                )}
                              </div>
                            )}
                          </div>

                          {/* Floating Slack 6-Action Hover Bar */}
                          <div
                            className="slack-msg-actions absolute right-4 -top-2.5 z-20 b-card p-0.5 flex items-center gap-0.5"
                            style={{ boxShadow: "var(--b-shadow-sm)" }}
                          >
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                setOpenMenu(
                                  openMenu?.msgId === msg.id &&
                                    openMenu.kind === "react"
                                    ? null
                                    : { msgId: msg.id, kind: "react" },
                                );
                              }}
                              className="b-icon-btn b-hover-btn"
                              title="Add reaction"
                              aria-label="Add reaction"
                            >
                              <FaIcon
                                name="smilePlus"
                                className="w-3.5 h-3.5"
                              />
                            </button>
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                openMessageThread(threadKey, msg.id);
                              }}
                              className="b-icon-btn b-hover-btn"
                              title="Reply in thread"
                              aria-label="Reply in thread"
                            >
                              <FaIcon name="message" className="w-3.5 h-3.5" />
                            </button>
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                setOpenMenu(
                                  openMenu?.msgId === msg.id &&
                                    openMenu.kind === "forward"
                                    ? null
                                    : { msgId: msg.id, kind: "forward" },
                                );
                              }}
                              className="b-icon-btn b-hover-btn"
                              title="Forward message"
                              aria-label="Forward message"
                            >
                              <FaIcon name="forward" className="w-3.5 h-3.5" />
                            </button>
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                createTaskFromMessage(threadKey, msg.id, false);
                              }}
                              className="b-icon-btn b-hover-btn"
                              title="Create synced task"
                              aria-label="Create synced task"
                            >
                              <FaIcon
                                name="checkCircle"
                                className="w-3.5 h-3.5"
                              />
                            </button>
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                setOpenMenu(
                                  openMenu?.msgId === msg.id &&
                                    openMenu.kind === "agent"
                                    ? null
                                    : { msgId: msg.id, kind: "agent" },
                                );
                              }}
                              className="b-icon-btn b-hover-btn"
                              title="Ask agent"
                              aria-label="Ask agent"
                            >
                              <FaIcon name="sparkles" className="w-3.5 h-3.5" />
                            </button>
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                setOpenMenu(
                                  openMenu?.msgId === msg.id &&
                                    openMenu.kind === "more"
                                    ? null
                                    : { msgId: msg.id, kind: "more" },
                                );
                              }}
                              className="b-icon-btn b-hover-btn"
                              title="More actions"
                              aria-label="More actions"
                            >
                              <FaIcon
                                name="moreVertical"
                                className="w-3.5 h-3.5"
                              />
                            </button>

                            {/* Popovers */}
                            {isMenuOpen && openMenu?.kind === "react" && (
                              <div
                                className="absolute right-0 top-full mt-1 b-card p-1.5 flex items-center gap-1 z-30"
                                style={{ boxShadow: "var(--b-shadow-md)" }}
                              >
                                {REACTION_PRESETS.map((label) => (
                                  <button
                                    key={label}
                                    type="button"
                                    onClick={() => {
                                      toggleReaction(threadKey, msg.id, label);
                                      setOpenMenu(null);
                                    }}
                                    className="px-2 py-1 rounded-(--b-radius) text-xs b-hover-btn"
                                  >
                                    {label}
                                  </button>
                                ))}
                              </div>
                            )}

                            {isMenuOpen && openMenu?.kind === "forward" && (
                              <div
                                className="absolute right-0 top-full mt-1 w-52 b-card p-1.5 z-30 space-y-0.5"
                                style={{ boxShadow: "var(--b-shadow-md)" }}
                              >
                                <div className="b-eyebrow px-2 py-1">
                                  Forward to
                                </div>
                                {visibleChannels.map((c) => (
                                  <button
                                    key={c.id}
                                    type="button"
                                    onClick={() => {
                                      forwardMessage(
                                        threadKey,
                                        msg.id,
                                        c.id,
                                        `#${c.name}`,
                                      );
                                      setOpenMenu(null);
                                    }}
                                    className="w-full text-left px-2 py-1.5 rounded-(--b-radius) text-xs b-hover-btn"
                                  >
                                    #{c.name}
                                  </button>
                                ))}
                              </div>
                            )}

                            {isMenuOpen && openMenu?.kind === "agent" && (
                              <div
                                className="absolute right-0 top-full mt-1 w-56 b-card p-1.5 z-30 space-y-0.5"
                                style={{ boxShadow: "var(--b-shadow-md)" }}
                              >
                                <div className="b-eyebrow px-2 py-1">
                                  Ask agent in thread
                                </div>
                                {visibleAgents.slice(0, 6).map((a) => (
                                  <button
                                    key={a.id}
                                    type="button"
                                    onClick={() => {
                                      setOpenMenu(null);
                                      void runAgentOnMessage(
                                        threadKey,
                                        msg.id,
                                        a.handle,
                                      );
                                    }}
                                    className="w-full text-left px-2 py-1.5 rounded-(--b-radius) text-xs b-hover-btn flex items-center justify-between"
                                  >
                                    <span
                                      style={{ color: "var(--b-blueprint)" }}
                                    >
                                      {a.handle}
                                    </span>
                                    <span
                                      style={{ color: "var(--b-pitch-500)" }}
                                    >
                                      {a.name}
                                    </span>
                                  </button>
                                ))}
                              </div>
                            )}

                            {isMenuOpen && openMenu?.kind === "more" && (
                              <div
                                className="absolute right-0 top-full mt-1 w-60 b-card p-1.5 z-30 space-y-0.5 text-xs"
                                style={{ boxShadow: "var(--b-shadow-md)" }}
                              >
                                {isOwn(msg) && (
                                  <button
                                    type="button"
                                    onClick={() => {
                                      startEdit(msg);
                                      setOpenMenu(null);
                                    }}
                                    className="w-full text-left px-2.5 py-1.5 rounded-(--b-radius) b-hover-btn flex items-center gap-2"
                                  >
                                    <FaIcon
                                      name="pencil"
                                      className="w-3.5 h-3.5"
                                    />
                                    <span>Edit message</span>
                                  </button>
                                )}
                                <button
                                  type="button"
                                  onClick={() => {
                                    markUnreadFrom(threadKey, msg.id);
                                    setOpenMenu(null);
                                  }}
                                  className="w-full text-left px-2.5 py-1.5 rounded-(--b-radius) b-hover-btn flex items-center gap-2"
                                >
                                  <FaIcon
                                    name="clock"
                                    className="w-3.5 h-3.5"
                                  />
                                  <span>Mark unread</span>
                                </button>
                                <button
                                  type="button"
                                  onClick={() => {
                                    toggleSaveMessage(threadKey, msg.id);
                                    setOpenMenu(null);
                                  }}
                                  className="w-full text-left px-2.5 py-1.5 rounded-(--b-radius) b-hover-btn flex items-center gap-2"
                                >
                                  <FaIcon
                                    name="bookmark"
                                    className="w-3.5 h-3.5"
                                  />
                                  <span>
                                    {msg.saved
                                      ? "Remove from saved"
                                      : "Add to saved"}
                                  </span>
                                </button>
                                <button
                                  type="button"
                                  onClick={() => {
                                    setReminderOnMessage(
                                      threadKey,
                                      msg.id,
                                      "Tomorrow 9:00 am",
                                    );
                                    setOpenMenu(null);
                                  }}
                                  className="w-full text-left px-2.5 py-1.5 rounded-(--b-radius) b-hover-btn flex items-center gap-2"
                                >
                                  <FaIcon
                                    name="clock"
                                    className="w-3.5 h-3.5"
                                  />
                                  <span>Remind tomorrow 9 am</span>
                                </button>
                                <button
                                  type="button"
                                  onClick={() => {
                                    toggleMuteMessage(threadKey, msg.id);
                                    setOpenMenu(null);
                                  }}
                                  className="w-full text-left px-2.5 py-1.5 rounded-(--b-radius) b-hover-btn flex items-center gap-2"
                                >
                                  <FaIcon
                                    name="bellOff"
                                    className="w-3.5 h-3.5"
                                  />
                                  <span>
                                    {msg.muted
                                      ? "Resume reply notifications"
                                      : "Turn off notifications for replies"}
                                  </span>
                                </button>
                                <button
                                  type="button"
                                  onClick={() => {
                                    void copyMessageLink(threadKey, msg.id);
                                    setOpenMenu(null);
                                  }}
                                  className="w-full text-left px-2.5 py-1.5 rounded-(--b-radius) b-hover-btn flex items-center gap-2"
                                >
                                  <FaIcon name="link" className="w-3.5 h-3.5" />
                                  <span>Copy link</span>
                                </button>
                                <button
                                  type="button"
                                  onClick={() => {
                                    void copyMessageText(threadKey, msg.id);
                                    setOpenMenu(null);
                                  }}
                                  className="w-full text-left px-2.5 py-1.5 rounded-(--b-radius) b-hover-btn flex items-center gap-2"
                                >
                                  <FaIcon name="copy" className="w-3.5 h-3.5" />
                                  <span>Copy message</span>
                                </button>
                                <div
                                  className="my-1"
                                  style={{
                                    borderTop: "1px solid var(--b-pitch-200)",
                                  }}
                                />
                                <button
                                  type="button"
                                  onClick={() => {
                                    togglePinMessage(threadKey, msg.id);
                                    setOpenMenu(null);
                                  }}
                                  className="w-full text-left px-2.5 py-1.5 rounded-(--b-radius) b-hover-btn flex items-center gap-2"
                                >
                                  <FaIcon name="pin" className="w-3.5 h-3.5" />
                                  <span>
                                    {msg.pinned
                                      ? "Unpin message"
                                      : "Pin to channel"}
                                  </span>
                                </button>
                                <button
                                  type="button"
                                  onClick={() => {
                                    setOpenMenu(null);
                                    void saveMessageToMemory(threadKey, msg.id);
                                  }}
                                  className="w-full text-left px-2.5 py-1.5 rounded-(--b-radius) b-hover-btn flex items-center gap-2"
                                >
                                  <FaIcon
                                    name="sparkles"
                                    className="w-3.5 h-3.5"
                                  />
                                  <span>Save to memory & Brain</span>
                                </button>
                                <button
                                  type="button"
                                  onClick={() => {
                                    createTaskFromMessage(
                                      threadKey,
                                      msg.id,
                                      true,
                                    );
                                    setOpenMenu(null);
                                  }}
                                  className="w-full text-left px-2.5 py-1.5 rounded-(--b-radius) b-hover-btn flex items-center gap-2"
                                >
                                  <FaIcon
                                    name="checkSquare"
                                    className="w-3.5 h-3.5"
                                  />
                                  <span>Add task to My day</span>
                                </button>
                                <div
                                  className="my-1"
                                  style={{
                                    borderTop: "1px solid var(--b-pitch-200)",
                                  }}
                                />
                                {(isOwn(msg) || msg.isAgent) && (
                                  <button
                                    type="button"
                                    onClick={() => {
                                      deleteMessage(threadKey, msg.id);
                                      setOpenMenu(null);
                                    }}
                                    className="w-full text-left px-2.5 py-1.5 rounded-(--b-radius) b-hover-btn flex items-center gap-2"
                                    style={{ color: "var(--b-danger-ink)" }}
                                  >
                                    <FaIcon
                                      name="trash"
                                      className="w-3.5 h-3.5"
                                    />
                                    <span>Delete message</span>
                                  </button>
                                )}
                              </div>
                            )}
                          </div>
                        </div>
                      </div>
                    );
                  })
                )}
                <AnswerRows threadKey={threadKey} />
              </ChannelSlot>
              <div ref={endRef} />
            </div>

            <div data-part="composer" className="px-5 pt-2 relative shrink-0">
              <ChannelSlot name="channel.composer" channelId={channel?.id}>
                {channel && <WorkflowForms channelId={channel.id} />}
                {activeTypers.length > 0 && (
                  <div
                    className="mb-1.5 px-1 text-xs flex items-center gap-1.5"
                    style={{ color: "var(--b-pitch-500)" }}
                  >
                    <span
                      className="inline-block w-1.5 h-1.5 rounded-full animate-pulse"
                      style={{ background: "var(--b-yellow)" }}
                    />
                    <span>
                      {activeTypers.length === 1
                        ? `${activeTypers[0].userName} is typing…`
                        : `${activeTypers.map((t) => t.userName).join(" and ")} are typing…`}
                    </span>
                  </div>
                )}
                {/* Always there and not only in an empty chat: people should know
                    what happens with their words while they write them. Not in open
                    channels, where everyone can read them anyway. */}
                {whoReads && (
                  <div
                    className="mb-1.5 px-1 text-xs"
                    style={{ color: "var(--b-pitch-500)" }}
                  >
                    {whoReads} HQ's AI reads along, saves what helps others to
                    the company brain without names, and tells you here.
                  </div>
                )}
                <ConversationComposer
                  key={threadKey}
                  ref={composerRef}
                  threadKey={threadKey}
                  channelId={channel?.id ?? null}
                  target={placeholderTarget}
                  activeVoiceTarget={activeVoiceTarget}
                  onToggleVoice={onToggleVoice}
                  onEditLast={editLastMessage}
                />
              </ChannelSlot>
            </div>
          </FileDrop>

          {activeThreadMessage && (
            <ThreadPane
              threadKey={threadKey}
              message={activeThreadMessage}
              title={placeholderTarget}
              activeVoiceTarget={activeVoiceTarget}
              onToggleVoice={onToggleVoice}
            />
          )}
        </div>
      )}
    </div>
  );
}

/* Mods change channels and never direct messages, which are private to the people
   in them. */
function ChannelSlot({
  name,
  channelId,
  children,
}: {
  name: ModAnchorName;
  channelId: string | undefined;
  children: ReactNode;
}) {
  return channelId ? (
    <ModSlot name={name} props={{ channelId }}>
      {children}
    </ModSlot>
  ) : (
    children
  );
}

/** Collapsible subagent execution trail showing each subagent's identity and delegated task
    (per LAWS/CHAT.md), keeping channels scannable by default while preserving full auditability. */
function MessageStepsTrail({
  steps,
}: {
  steps: NonNullable<ChatMessage["steps"]>;
}) {
  const [expanded, setExpanded] = useState(false);
  const agentsInvolved = Array.from(new Set(steps.map((s) => s.agent)));
  return (
    <div
      className="mt-2 max-w-xl rounded-(--b-radius-control) overflow-hidden"
      style={{
        background: "var(--b-cement-100)",
        border: "1px solid var(--b-line-card)",
      }}
    >
      <button
        type="button"
        onClick={() => setExpanded((v) => !v)}
        aria-expanded={expanded}
        className="w-full px-2.5 py-1.5 text-xs flex items-center gap-2 text-left transition hover:bg-(--b-cement-200)"
      >
        <span className="w-4 h-4 grid place-items-center shrink-0">
          <FaIcon
            name="chevronRight"
            className={cn(
              "w-2.5 h-2.5 transition-transform duration-200 motion-reduce:transition-none",
              expanded ? "rotate-90" : "rotate-0",
            )}
            style={{ color: "var(--b-pitch-500)" }}
          />
        </span>
        <FaIcon
          name="layers"
          className="w-3 h-3 shrink-0"
          style={{ color: "var(--b-blueprint)" }}
        />
        <span className="font-medium" style={{ color: "var(--b-pitch)" }}>
          {steps.length} subagent {steps.length === 1 ? "step" : "steps"}
        </span>
        <span
          className="truncate text-[11px]"
          style={{ color: "var(--b-pitch-500)" }}
        >
          {agentsInvolved.join(" · ")}
        </span>
      </button>
      {expanded && (
        <div
          className="px-3 py-2 space-y-1.5"
          style={{
            background: "var(--b-white)",
            borderTop: "1px solid var(--b-line-card)",
          }}
        >
          {steps.map((step) => (
            <div
              key={`${step.agent}-${step.task}`}
              className="flex items-start justify-between gap-2 text-xs"
            >
              <div className="min-w-0 flex items-center flex-wrap gap-1.5">
                <span
                  className="font-medium"
                  style={{ color: "var(--b-blueprint)" }}
                >
                  {step.agent}
                </span>
                {step.outside && <Badge tone="warn">Outside agent</Badge>}
                <span style={{ color: "var(--b-pitch-700)" }}>{step.task}</span>
              </div>
              {step.duration && (
                <span
                  className="text-[11px] shrink-0 tabular-nums"
                  style={{ color: "var(--b-pitch-500)" }}
                >
                  {step.duration}
                </span>
              )}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

/** Inline dated Brain citation chips attached to agent answers so teammates can verify
    source freshness at a glance and jump straight to the Company Brain. */
function MessageCitations({
  citations,
  onOpenBrain,
}: {
  citations: NonNullable<ChatMessage["citations"]>;
  onOpenBrain: () => void;
}) {
  return (
    <div className="mt-2 flex items-center flex-wrap gap-1.5">
      {citations.map((cite) => (
        <button
          key={`${cite.path}-${cite.updated}`}
          type="button"
          onClick={onOpenBrain}
          title={`Source: ${cite.path} (${cite.updated})`}
          className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded-full text-[11px] font-medium transition hover:opacity-85"
          style={{
            background: "var(--b-blueprint-50)",
            color: "var(--b-blueprint)",
            border: "1px solid var(--b-blueprint-100)",
          }}
        >
          <FaIcon name="fileText" className="w-2.5 h-2.5 shrink-0" />
          <span className="truncate max-w-44">{cite.title}</span>
          <span className="opacity-70 tabular-nums">· {cite.updated}</span>
        </button>
      ))}
    </div>
  );
}
