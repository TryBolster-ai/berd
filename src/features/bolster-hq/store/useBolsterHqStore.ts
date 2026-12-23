import { brainIdsForAnswer } from "@hq-shared/brains/forAnswer.mjs";
import { toast } from "sonner";
import { create } from "zustand";
import { joinFiles, type MessageFile, splitFiles } from "../chat/files";
import { mentionedAgent as findMentionedAgent } from "../chat/mentionPattern";
import { plainText } from "../chat/plainText";
import { copyFiles } from "../chat/storedFiles";
import { agentOfThread, currentThreadKey } from "../lib/directMessages";
import { withSidebarChanges } from "../lib/sidebarLayout";
import { newId } from "../lib/ids";
import {
  apiPostMessage,
  apiPostReply,
  type PostResult,
  commitToNativeBrain,
  copyToClipboard,
  fetchDbStats,
  getStoredAuthToken,
  callHqServer,
  loadLocalWorkspace,
  saveLocalWorkspace,
  loginBackendSession,
  openExternalUrl,
  resolveControlPlaneBaseUrl,
  sendPresenceHeartbeatApi,
  sendTypingIndicatorApi,
  setBackendUserPassword,
  syncOutboxMutationApi,
  steerPluginSessionApi,
} from "../platform/bridge";
import { emitRealtime, REALTIME_EVENTS } from "../platform/realtime";
import { type NewChange, pickShared } from "../sync/changes";
import { createWorkspaceSync } from "../sync/workspaceSync";
import { createCleanCompanyWorkspace, createSeedWorkspace } from "../seedData";
import { dispatchAgentPrompt } from "../services/agentBridge";
import {
  clearIdbCache,
  loadCachedSnapshot,
  loadOutboxQueue,
  putOutboxMutation,
  readSyncWarmSnapshot,
  removeOutboxMutation,
  saveCachedSnapshot,
} from "../storage/idbCache";
import type {
  BrainDoc,
  ChannelTabId,
  ChatMessage,
  CustomDashboard,
  DashboardWidgetType,
  DbStats,
  HqAgent,
  HqChannel,
  HqPermission,
  HqTask,
  HqPerson,
  HqThemeMode,
  HqViewId,
  MeetingProviderId,
  OutboxMutation,
  PersistedHqData,
  SettingsSectionId,
  SidebarItem,
  SidePanelTab,
  SidePanelTabKind,
  TaskStatus,
  DeliveryStatus,
  ThreadReply,
} from "../types";

export interface ActiveThreadRef {
  key: string;
  msgId: string;
}

interface BolsterHqState extends PersistedHqData {
  // Hydration & Offline Sync
  hydrated: boolean;
  /** Shows the screen to sign in or start a company. */
  needsCompanySetup: boolean;
  /** The server answers only people who have signed in, so none can be started. */
  signInRequired: boolean;
  isOnline: boolean;
  simulateOffline: boolean;
  syncingOutbox: boolean;
  lastSyncedAt: string | null;
  dbStats: DbStats | null;
  realtimeConnected: boolean;
  serverAuthenticated: boolean;
  outbox: OutboxMutation[];
  /** Changes, other than messages, that the server does not have yet. */
  unsentChanges: number;
  typingUsers: Record<string, Array<{ userId: string; userName: string }>>;
  brandTokensVersion: number;
  activeAgentTurns: Record<
    string,
    {
      sessionId: string;
      agentId: string;
      agentHandle: string;
      pluginId: string;
    }
  >;

  // UI Navigation & Panels
  view: HqViewId;
  lastWorkspaceView: HqViewId;
  activeChannelId: string;
  activeChannelTab: ChannelTabId;
  activeDmId: string;
  activeThread: ActiveThreadRef | null;
  settingsSection: SettingsSectionId;
  /** The open file, or null for the list of all files. */
  activeFileId: string | null;
  /** The open mod page, as "modId/pageId". */
  activeModPage: string | null;
  activePersonId: string;
  canvasFilter: "all" | "people" | "agents";
  canvasZoom: number;
  selectedDollId: string | null;
  commandPaletteOpen: boolean;

  // Resizable & Collapsible Panels
  sidebarCollapsed: boolean;
  mobileSidebarOpen: boolean;
  sidebarWidth: number;
  sidePanelOpen: boolean;
  sidePanelWidth: number;
  threadWidth: number;
  sidePanelTabs: SidePanelTab[];
  activeSideTabId: string;

  // Drafts & Ephemeral UI state
  canvasComposerDraft: string;
  chatDrafts: Record<string, string>;
  unreadFrom: Record<string, string>;
  brainSelected: string;
  brainShowHistory: boolean;
  activeDashboardId: string;
  customizingDashboard: boolean;
  browserMode: "agent" | "manual";
  browserUrl: string;
  projectLayout: "list" | "board";
  notepadCursorBlockId: string;
  taskRailFilter: "all" | "today" | "project" | "notepad";
  nextSideTabNum: number;

  // Lifecycle & Offline Sync Actions
  hydrate: () => Promise<void>;
  setNetworkOnline: (online: boolean) => void;
  setSimulateOffline: (offline: boolean) => void;
  flushOutbox: () => Promise<void>;
  refreshDbStats: () => Promise<void>;
  connectRealtimeEvents: () => () => void;
  loginAsUser: (identifier: string, password?: string) => Promise<boolean>;
  /** Shows HQ to someone who has just signed in, whichever way they did. */
  finishSignIn: (user: { id: string; name: string }) => Promise<void>;
  setAccountPassword: (userId: string, password: string) => Promise<boolean>;
  resetWorkspaceData: () => Promise<void>;
  initializeRealCompanyWorkspace: (params: {
    companyName: string;
    founderName: string;
    founderEmail?: string;
    founderRole?: string;
    avatarId?: string;
  }) => Promise<void>;
  setCompanyName: (name: string) => void;
  addPerson: (params: {
    name: string;
    email?: string;
    role: string;
    zone?: string;
  }) => void;
  removePerson: (personId: string) => void;
  deleteChannel: (channelId: string) => void;
  /** Lets someone do something for the whole company, or no longer. */
  setPermission: (
    personId: string,
    permission: HqPermission,
    on: boolean,
  ) => void;

  // The company's sidebar
  changeSidebar: (
    changes: { item: SidebarItem; patch: Partial<SidebarItem> }[],
  ) => void;
  removeSidebarItem: (id: string) => void;
  placeChannels: (places: { id: string; position: number }[]) => void;

  // Navigation & Theme
  setTheme: (theme: HqThemeMode) => void;
  toggleTheme: () => void;
  switchView: (view: HqViewId) => void;
  /** Opens a file; null shows all files. */
  openFile: (id: string | null) => void;
  openModPage: (page: string) => void;
  openChannel: (channelId: string, tab?: ChannelTabId) => void;
  openDm: (dmKey: string) => void;
  openSettings: (section?: SettingsSectionId) => void;
  exitSettings: () => void;
  setActiveChannelTab: (tab: ChannelTabId) => void;
  setActivePersonId: (id: string) => void;
  switchCurrentUser: (userId: string) => void;
  setCommandPaletteOpen: (open: boolean) => void;
  setControlPlaneUrl: (url: string) => void;

  // Panels & Resizing
  toggleSidebarCollapsed: () => void;
  setMobileSidebarOpen: (open: boolean) => void;
  setSidebarWidth: (w: number) => void;
  toggleSidePanel: (force?: boolean) => void;
  openSidePanel: (
    kind: SidePanelTabKind,
    mode?: "product" | "marketing",
    titleLabel?: string,
  ) => void;
  addDesignCanvasTab: (
    mode?: "product" | "marketing",
    titleLabel?: string,
  ) => void;
  selectSideTab: (tabId: string) => void;
  closeSideTab: (tabId: string) => void;
  updateActiveDesignTab: (patch: Partial<SidePanelTab>) => void;
  setSidePanelWidth: (w: number) => void;
  toggleSidePanelExpand: () => void;
  setThreadWidth: (w: number) => void;
  openMessageThread: (key: string, msgId: string) => void;
  closeMessageThread: () => void;

  // HQ Canvas
  setCanvasFilter: (filter: "all" | "people" | "agents") => void;
  adjustCanvasZoom: (delta: number) => void;
  setSelectedDollId: (id: string | null) => void;
  moveDoll: (
    kind: "person" | "agent",
    id: string,
    x: number,
    y: number,
  ) => void;
  moveCanvasWidget: (id: string, x: number, y: number) => void;
  setCanvasComposerDraft: (val: string) => void;
  tagOnCanvasComposer: (handle: string) => void;
  submitCanvasComposer: () => Promise<void>;
  joinPersonView: (personId: string) => void;

  // Channels & Messages (with offline outbox queueing)
  createChannel: (name: string, isPrivate: boolean, desc?: string) => void;
  toggleChannelPrivate: (channelId: string) => void;
  toggleChannelMember: (channelId: string, personId: string) => void;
  toggleChannelAgent: (channelId: string, agentId: string) => void;
  setChatDraft: (key: string, value: string) => void;
  setTypingInThread: (threadKey: string, isTyping: boolean) => void;
  /** Sends given text as the signed-in person, leaving any draft alone. */
  sendText: (key: string, text: string) => Promise<void>;
  sendThreadReply: (key: string, msgId: string, text: string) => Promise<void>;
  toggleReaction: (key: string, msgId: string, label: string) => void;
  editMessage: (key: string, msgId: string, newText: string) => void;
  deleteMessage: (key: string, msgId: string) => void;
  deleteSavedPage: (key: string, msgId: string) => Promise<void>;
  markUnreadFrom: (key: string, msgId: string) => void;
  toggleSaveMessage: (key: string, msgId: string) => void;
  togglePinMessage: (key: string, msgId: string) => void;
  toggleMuteMessage: (key: string, msgId: string) => void;
  setReminderOnMessage: (key: string, msgId: string, label: string) => void;
  forwardMessage: (
    srcKey: string,
    msgId: string,
    destKey: string,
    destLabel: string,
  ) => Promise<void>;
  saveMessageToMemory: (key: string, msgId: string) => Promise<void>;
  createTaskFromMessage: (
    key: string,
    msgId: string,
    addToNotepad: boolean,
  ) => void;
  runAgentOnMessage: (
    key: string,
    msgId: string,
    agentHandle: string,
  ) => Promise<void>;
  copyMessageText: (key: string, msgId: string) => Promise<void>;
  copyMessageLink: (key: string, msgId: string) => Promise<void>;
  launchHuddle: (
    provider: MeetingProviderId,
    channelName: string,
    externalInvite?: boolean,
  ) => Promise<void>;

  // My Day Notepad & Two-Way Synced Tasks
  setProjectLayout: (layout: "list" | "board") => void;
  setTaskRailFilter: (filter: "all" | "today" | "project" | "notepad") => void;
  setNotepadCursorBlockId: (id: string) => void;
  updateNotepadNote: (personId: string, blockId: string, text: string) => void;
  insertNoteBlockAtCursor: (personId: string) => void;
  insertTaskAtCursor: (personId: string, title?: string) => void;
  addTaskToNotepad: (personId: string, taskId: string) => void;
  addChannelTask: (
    channelId: string | null,
    title: string,
    assigneeId: string,
    due: string,
  ) => void;
  toggleTaskDone: (taskId: string) => void;
  updateTask: (
    taskId: string,
    changes: Partial<
      Pick<HqTask, "title" | "status" | "assigneeId" | "due" | "channelId">
    >,
  ) => void;
  renameTask: (taskId: string, title: string) => void;
  setTaskChannel: (taskId: string, channelId: string | null) => void;
  setTaskAssignee: (taskId: string, assigneeId: string) => void;
  cycleTaskDue: (taskId: string) => void;
  cycleTaskStatus: (taskId: string) => void;

  // Agents, Harnesses, Brain, Dashboards & Settings
  setAgentHarness: (agentId: string, harness: string) => void;
  toggleAgentPrivate: (agentId: string) => void;
  toggleAgentMember: (agentId: string, personId: string) => void;
  setBrainSelected: (path: string) => void;
  toggleBrainHistory: () => void;
  rememberToBrain: (params: {
    repoId: string;
    path: string;
    title: string;
    folder: string;
    summary: string;
  }) => Promise<void>;
  toggleRepoPrivate: (repoId: string) => void;
  toggleRepoMember: (repoId: string, personId: string) => void;
  addVcsConnection: (
    provider: "GitHub" | "GitLab" | "Bitbucket",
    org: string,
  ) => void;
  toggleIntegration: (id: string) => void;
  toggleSubscription: (id: string) => void;
  addSubscription: (
    provider: string,
    plan: string,
    tier: string,
    cap: number,
  ) => void;
  toggleRoutine: (id: string) => void;
  runRoutineNow: (id: string) => void;
  setSettingFlag: <
    K extends
      | "defaultMeetingProvider"
      | "autoRecordMeetings"
      | "meetingRetention"
      | "emailRetention"
      | "emailIngressToS3"
      | "emailMonitorAutoTask"
      | "syncEmail"
      | "syncCalendar"
      | "autoMatchMeetings",
  >(
    key: K,
    value: PersistedHqData[K],
  ) => void;

  // Customizable Dashboards & Ads Optimizer
  setActiveDashboardId: (id: string) => void;
  toggleCustomizingDashboard: () => void;
  createDashboardFromTemplate: (
    template: "ads" | "finance" | "custom",
    customName?: string,
  ) => void;
  addWidgetToDashboard: (
    dashboardId: string,
    type: DashboardWidgetType,
    title: string,
  ) => void;
  removeWidgetFromDashboard: (dashboardId: string, widgetId: string) => void;
  moveDashboardWidget: (
    dashboardId: string,
    widgetId: string,
    dir: -1 | 1,
  ) => void;
  scaleAdWinner: (testId: string) => void;
  applyOptimizerPlay: (playId: string) => void;
  setBrowserMode: (mode: "agent" | "manual") => void;
  setBrowserUrl: (url: string) => void;
}

function extractPersistedData(s: BolsterHqState): PersistedHqData {
  return {
    version: s.version,
    updatedAt: new Date().toISOString(),
    companyName: s.companyName || "Bolster HQ",
    isDemoData: s.isDemoData,
    theme: s.theme,
    currentUserId: s.currentUserId,
    controlPlaneUrl: s.controlPlaneUrl,
    people: s.people,
    agents: s.agents,
    canvasWidgets: s.canvasWidgets,
    channels: s.channels,
    sidebarItems: s.sidebarItems,
    messages: s.messages,
    tasks: s.tasks,
    dailyNotepads: s.dailyNotepads,
    brainDocs: s.brainDocs,
    vcsConnections: s.vcsConnections,
    connectedRepos: s.connectedRepos,
    integrations: s.integrations,
    subscriptions: s.subscriptions,
    vaultHandles: s.vaultHandles,
    routines: s.routines,
    dashboards: s.dashboards,
    adTests: s.adTests,
    optimizerPlays: s.optimizerPlays,
    defaultMeetingProvider: s.defaultMeetingProvider,
    autoRecordMeetings: s.autoRecordMeetings,
    meetingRetention: s.meetingRetention,
    emailRetention: s.emailRetention,
    emailIngressToS3: s.emailIngressToS3,
    emailMonitorAutoTask: s.emailMonitorAutoTask,
    syncEmail: s.syncEmail,
    syncCalendar: s.syncCalendar,
    autoMatchMeetings: s.autoMatchMeetings,
  };
}

/* Messages and replies on their way to the server, by id. */
const inFlight = new Set<string>();

/* Messages deleted here. One can be on its way at that moment, when neither the
   queue nor the server has it yet. */
const deleted = new Set<string>();

const sync = createWorkspaceSync({
  data: () => extractPersistedData(useBolsterHqStore.getState()),
  show: (data) => useBolsterHqStore.setState((s) => keepOnScreen(s, data)),
  isOnline: () => isEffectivelyOnline(useBolsterHqStore.getState()),
  isLive: () => useBolsterHqStore.getState().realtimeConnected,
  isSignedIn: () => useBolsterHqStore.getState().serverAuthenticated,
  undelivered: () => {
    const ids = new Set(inFlight);
    for (const { payload } of useBolsterHqStore.getState().outbox) {
      const { msgId, replyId, delivered } = payload as Partial<QueuedPost>;
      const id = replyId ?? msgId;
      if (id && !delivered) ids.add(id);
    }
    return ids;
  },
  isDeleted: (id) => deleted.has(id),
  // Asks rather than changing the screen, which would take away what they write.
  signedOut: () => {
    useBolsterHqStore.setState({ signInRequired: true });
    const { hydrated, needsCompanySetup } = useBolsterHqStore.getState();
    if (!hydrated || needsCompanySetup) return;
    toast.error("You are signed out. Sign in again to save your changes.", {
      id: "signed-out",
      duration: Number.POSITIVE_INFINITY,
      action: {
        label: "Sign in",
        onClick: () => useBolsterHqStore.setState({ needsCompanySetup: true }),
      },
    });
  },
  waiting: (unsentChanges) => {
    if (useBolsterHqStore.getState().unsentChanges !== unsentChanges)
      useBolsterHqStore.setState({ unsentChanges });
  },
});

/** New shared data, without leaving someone on a channel or agent that is gone or
    that they may no longer see. */
function keepOnScreen(
  s: BolsterHqState,
  data: Partial<PersistedHqData>,
): Partial<BolsterHqState> {
  const next = { ...s, ...data };
  const me = next.currentUserId;
  const channel = next.channels.find((c) => c.id === s.activeChannelId);
  const channelOpen = channel && canUserSeeChannel(channel, me);
  const dmAgent = s.activeDmId.startsWith("agent:")
    ? next.agents.find((a) => `agent:${a.id}` === s.activeDmId)
    : null;
  const lost =
    (s.view === "channel" && !channelOpen) ||
    (s.view === "dm" &&
      dmAgent !== null &&
      !(dmAgent && canUserSeeAgent(dmAgent, me)));
  return {
    ...data,
    ...(next.people.some((p) => p.id === s.activePersonId)
      ? {}
      : { activePersonId: me }),
    ...(channelOpen
      ? {}
      : {
          activeChannelId:
            next.channels.find((c) => canUserSeeChannel(c, me))?.id ?? "",
        }),
    ...(lost ? { view: "canvas" as const, activeThread: null } : {}),
  };
}

let persistTimer: ReturnType<typeof setTimeout> | null = null;

/** Saves shortly after the last change. With a server only what changed is sent.
    Without one, everything stays in this device's own file. */
function schedulePersist(getState: () => BolsterHqState) {
  if (persistTimer) clearTimeout(persistTimer);
  persistTimer = setTimeout(() => {
    persistTimer = null;
    const snap = extractPersistedData(getState());
    void saveCachedSnapshot(snap);
    if (sync.isShared()) void sync.send();
    else void saveLocalWorkspace(snap);
  }, 180);
}

/** A saved copy as this version stores it. */
function upgraded(snap: PersistedHqData): PersistedHqData {
  const messages: PersistedHqData["messages"] = {};
  for (const [key, list] of Object.entries(snap.messages)) {
    const now = currentThreadKey(key, snap.currentUserId);
    messages[now] = [...(messages[now] ?? []), ...list];
  }
  return { ...snap, messages, sidebarItems: snap.sidebarItems ?? [] };
}

/** Waiting messages, and the changes that sync sends itself. A message saved by an
    older version does not say whose it is: it was `lastUserId`'s. */
function splitQueue(queue: OutboxMutation[], lastUserId: string) {
  const changes = queue.filter((m) => m.kind === "workspace_change");
  const posts = queue
    .filter((m) => m.kind !== "workspace_change")
    .map((m) => {
      const { threadKey, userId = lastUserId } =
        m.payload as Partial<QueuedPost>;
      return {
        ...m,
        payload: {
          ...m.payload,
          userId,
          ...(threadKey
            ? { threadKey: currentThreadKey(threadKey, userId) }
            : {}),
        },
      };
    });
  return { posts, changes };
}

/** Whether this person may send something that waits. Without sign-in anyone at
    this computer may, since the message itself says who wrote it. */
const mayDeliver = (
  s: Pick<BolsterHqState, "serverAuthenticated" | "currentUserId">,
  { userId }: Partial<QueuedPost>,
) => !s.serverAuthenticated || !userId || userId === s.currentUserId;

/** Puts what this person still has to send on screen. What someone else left
    unsent on this computer stays on disk for them. */
async function showOwnQueue(lastUserId: string) {
  const { posts } = splitQueue(await loadOutboxQueue(), lastUserId);
  useBolsterHqStore.setState((s) => ({
    outbox: posts.filter((m) => mayDeliver(s, m.payload)),
  }));
}

export function canUserSeeChannel(ch: HqChannel, userId: string): boolean {
  return !ch.private || ch.memberIds.includes(userId);
}

export function canUserSeeAgent(agent: HqAgent, userId: string): boolean {
  return !agent.private || agent.memberIds.includes(userId);
}

export function getAuthorizedBrainRepoIds(
  state: Pick<PersistedHqData, "connectedRepos" | "currentUserId">,
): string[] {
  return state.connectedRepos
    .filter(
      (r) =>
        r.isBrain && (!r.private || r.memberIds.includes(state.currentUserId)),
    )
    .map((r) => r.id);
}

/** Adds a reply to its message. One that is already there stays as it is: the
    sender also hears about their own reply from the server. */
function withReply(
  s: Pick<BolsterHqState, "messages">,
  threadKey: string,
  msgId: string,
  reply: ThreadReply,
): Pick<BolsterHqState, "messages"> {
  return {
    messages: {
      ...s.messages,
      [threadKey]: (s.messages[threadKey] ?? []).map((m) =>
        m.id === msgId && !m.replies.some((r) => r.id === reply.id)
          ? { ...m, replies: [...m.replies, reply] }
          : m,
      ),
    },
  };
}

/** Starts a workspace over. A server refuses when people already use it, and then
    nothing here changes either. */
async function replaceWorkspace(workspace: PersistedHqData): Promise<boolean> {
  if (sync.isShared())
    try {
      await callHqServer(
        "POST",
        "/api/v1/workspace/setup",
        { workspace, replace: true },
        useBolsterHqStore.getState().controlPlaneUrl,
      );
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "HQ was not set up");
      return false;
    }
  await clearIdbCache();
  return true;
}

/** Marks a message, or one reply to it, as waiting or delivered. */
function withDelivery(
  s: Pick<BolsterHqState, "messages">,
  { threadKey, msgId, replyId }: QueuedPost,
  deliveryStatus: DeliveryStatus,
): Pick<BolsterHqState, "messages"> {
  return {
    messages: {
      ...s.messages,
      [threadKey]: (s.messages[threadKey] ?? []).map((m) => {
        if (m.id !== msgId) return m;
        if (!replyId) return { ...m, deliveryStatus };
        return {
          ...m,
          replies: m.replies.map((r) =>
            r.id === replyId ? { ...r, deliveryStatus } : r,
          ),
        };
      }),
    },
  };
}

/** What waits in the queue. It holds the whole message, because the copy on screen
    is replaced by the server's when the app opens again, and used to be lost. */
interface QueuedPost {
  threadKey: string;
  msgId: string;
  message?: ChatMessage;
  replyId?: string;
  reply?: ThreadReply;
  text: string;
  /** Who wrote it. Only they may send it. */
  userId?: string;
  /** The agent to ask once it is delivered. */
  responderAgentId?: string;
  /** The server has it, and only the agent's answer is still to come. */
  delivered?: boolean;
}

/** Sends a message or reply as it is now. An edit made meanwhile waits in the sync
    queue until the message is there. */
async function sendPost(
  get: () => BolsterHqState,
  post: QueuedPost,
): Promise<PostResult | "deleted"> {
  const { threadKey, msgId, replyId, message, reply } = post;
  const id = replyId ?? msgId;
  inFlight.add(id);
  try {
    // The channel it is in may have been made a moment ago.
    await sync.send();
    if (sync.isUnsentChannel(threadKey)) return "unreachable";
    if (sync.isShared() && !sync.isConfirmed()) return "unreachable";
    if (!mayDeliver(get(), post)) return "unreachable";
    const url = get().controlPlaneUrl;
    if (reply)
      return await apiPostReply(
        msgId,
        { ...reply, deliveryStatus: "sent" },
        url,
      );
    if (!message) return "sent";
    if (deleted.has(msgId)) return "deleted";
    const result = await apiPostMessage(
      threadKey,
      { ...message, deliveryStatus: "sent" },
      url,
    );
    if (!deleted.has(msgId)) return result;
    if (result === "sent")
      sync.make({
        collection: "messages",
        key: msgId,
        threadKey,
        op: "delete",
      });
    return "deleted";
  } finally {
    inFlight.delete(id);
  }
}

type SetState = (
  change: (s: BolsterHqState) => Partial<BolsterHqState>,
) => void;

async function queuePost(set: SetState, given: QueuedPost) {
  const { currentUserId } = useBolsterHqStore.getState();
  const post = { ...given, userId: given.userId ?? currentUserId };
  const mutation: OutboxMutation = {
    id: `outbox-${Date.now()}-${Math.random().toString(16).slice(2, 6)}`,
    kind: post.replyId ? "thread_reply" : "chat_message",
    createdAt: new Date().toISOString(),
    status: "queued",
    attempts: 0,
    payload: { ...post },
  };
  await putOutboxMutation(mutation);
  set((cur) =>
    mayDeliver(cur, post)
      ? {
          outbox: [...cur.outbox, mutation],
          ...withDelivery(cur, post, "queued"),
        }
      : {},
  );
}

/** Sends now, and queues what did not get through. It used to be shown as sent
    either way. */
async function deliver(
  set: SetState,
  get: () => BolsterHqState,
  given: QueuedPost,
) {
  const post = { ...given, userId: get().currentUserId };
  const result = await sendPost(get, post);
  if (result === "refused") giveBack(set, get, post);
  if (result === "sent") void sync.send();
  if (result !== "unreachable" || deleted.has(post.msgId)) return;
  // It may have been edited since.
  const message = get().messages[post.threadKey]?.find(
    (m) => m.id === post.msgId,
  );
  await queuePost(
    set,
    message && post.message ? { ...post, message, text: message.text } : post,
  );
  toast.error("Not delivered yet. It will be sent when HQ is reachable.");
  // Finds out whether that is because they are signed out.
  void sync.load();
}

/** Takes a post the server will never accept off the screen, where it would look
    sent, and puts its words back in the box. An agent's answer is only removed. */
function giveBack(
  set: SetState,
  get: () => BolsterHqState,
  { threadKey, msgId, replyId, message, reply }: QueuedPost,
) {
  set((s) => ({
    messages: {
      ...s.messages,
      [threadKey]: (s.messages[threadKey] ?? []).flatMap((m) => {
        if (m.id !== msgId) return [m];
        if (!replyId) return [];
        return [{ ...m, replies: m.replies.filter((r) => r.id !== replyId) }];
      }),
    },
  }));
  const post = reply ?? message;
  if (!post || post.isAgent) {
    toast.error("HQ did not accept an agent's answer, so it was removed.");
    return;
  }
  const inThread =
    replyId && get().messages[threadKey]?.some((m) => m.id === msgId);
  const key = inThread ? `thread:${msgId}` : threadKey;
  const draft = splitFiles(get().chatDrafts[key] ?? "");
  const returned = splitFiles(post.text);
  get().setChatDraft(
    key,
    joinFiles([draft.body, returned.body].filter(Boolean).join("\n\n"), [
      ...draft.files,
      ...returned.files,
    ]),
  );
  toast.error("HQ did not accept your message. Its text is back in the box.");
}

/** Changes part of a message for everyone in its conversation. */
const patchMessage = (
  threadKey: string,
  key: string,
  patch: Partial<ChatMessage>,
) =>
  sync.make({
    collection: "messages",
    key,
    threadKey,
    op: "update",
    set: patch,
  });

/** Shows an agent's answer in a thread and sends it to everyone else. */
function postAgentReply(
  set: SetState,
  get: () => BolsterHqState,
  threadKey: string,
  msgId: string,
  handle: string,
  text: string,
) {
  const reply: ThreadReply = {
    id: `rep-ag-${Date.now()}-${Math.random().toString(16).slice(2, 6)}`,
    author: handle,
    isAgent: true,
    time: nowTimeLabel(),
    text,
    deliveryStatus: "sent",
  };
  set((s) => withReply(s, threadKey, msgId, reply));
  void deliver(set, get, { threadKey, msgId, replyId: reply.id, reply, text });
}

function nowTimeLabel(): string {
  return new Date().toLocaleTimeString([], {
    hour: "numeric",
    minute: "2-digit",
  });
}

function isEffectivelyOnline(
  s: Pick<BolsterHqState, "isOnline" | "simulateOffline">,
): boolean {
  return s.isOnline && !s.simulateOffline;
}

// Synchronous warm boot from localStorage mirror for instant 0ms first render!
const storedSnapshot = readSyncWarmSnapshot();
const warmSnapshot = upgraded(storedSnapshot ?? createSeedWorkspace());
let closeEvents = () => {};
const RECONNECT_MS = 5_000;

/** Whether HQ is still finding out whose workspace to show, with no copy of it on this
    device. What it holds until then is the sample company, whose people and messages
    used to be on screen for a moment before the sign-in page. */
export const isOpening = (s: BolsterHqState) => !s.hydrated && !storedSnapshot;

export const useBolsterHqStore = create<BolsterHqState>((set, get) => ({
  ...warmSnapshot,
  hydrated: false,
  needsCompanySetup: false,
  signInRequired: false,
  isOnline: typeof navigator === "undefined" ? true : navigator.onLine,
  simulateOffline: false,
  syncingOutbox: false,
  lastSyncedAt: warmSnapshot.updatedAt,
  dbStats: null,
  realtimeConnected: false,
  serverAuthenticated: Boolean(getStoredAuthToken()),
  outbox: [],
  unsentChanges: 0,
  typingUsers: {},
  brandTokensVersion: 0,
  activeAgentTurns: {},

  view: "canvas",
  lastWorkspaceView: "canvas",
  activeChannelId: warmSnapshot.channels[0]?.id ?? "q1-checkout-launch",
  activeChannelTab: "chat",
  activeDmId: "person:marcus",
  activeThread: null,
  settingsSection: "general",
  activeFileId: null,
  activeModPage: null,
  activePersonId: warmSnapshot.currentUserId,
  canvasFilter: "all",
  canvasZoom: 1,
  selectedDollId: null,
  commandPaletteOpen: false,

  sidebarCollapsed: false,
  mobileSidebarOpen: false,
  sidebarWidth: 240,
  sidePanelOpen: false,
  sidePanelWidth: 500,
  threadWidth: 340,
  sidePanelTabs: [
    {
      id: "tab-design-1",
      kind: "design",
      title: "Design canvas",
      mode: "product",
      subject: "Checkout v3",
      accentKey: "bolster-yellow",
      adHeadline: "Run your entire software company from one harness.",
      adCta: "Start workspace",
    },
    { id: "tab-brand", kind: "brand", title: "Brand" },
    { id: "tab-browser", kind: "browser", title: "Browser" },
  ],
  activeSideTabId: "tab-design-1",

  canvasComposerDraft: "",
  chatDrafts: {},
  unreadFrom: {},
  brainSelected:
    Object.keys(warmSnapshot.brainDocs)[0] ??
    "meetings/2026/12/2026-12-15_q1-launch-sync.md",
  brainShowHistory: false,
  activeDashboardId: warmSnapshot.dashboards[0]?.id ?? "dash-ads",
  customizingDashboard: false,
  browserMode: "agent",
  browserUrl: "http://localhost:1520/",
  projectLayout: "list",
  notepadCursorBlockId: "nb-1",
  taskRailFilter: "all",
  nextSideTabNum: 2,

  hydrate: async () => {
    // Changes made while HQ opens are kept from here on. Only the first time: this
    // also runs to refresh, and the copy from the start is old by then.
    if (storedSnapshot && !get().hydrated && sync.isShared())
      sync.start(warmSnapshot);
    const lastUserId = get().currentUserId;
    const before = pickShared(get());
    const [cached, local, queue] = await Promise.all([
      loadCachedSnapshot(),
      sync.isShared() ? null : loadLocalWorkspace(),
      loadOutboxQueue(),
    ]);
    const { posts, changes } = splitQueue(queue, lastUserId);
    set((s) => ({ outbox: posts.filter((m) => mayDeliver(s, m.payload)) }));

    if (!sync.isShared()) {
      const saved = [cached, local]
        .filter((x): x is PersistedHqData => x?.version === 1)
        .sort((a, b) =>
          (b.updatedAt || "").localeCompare(a.updatedAt || ""),
        )[0];
      // Something done while this loaded is newer than any saved copy.
      const now = pickShared(get());
      const touched =
        persistTimer !== null ||
        (Object.keys(now) as (keyof typeof now)[]).some(
          (key) => now[key] !== before[key],
        );
      if (saved && !touched) {
        const snap = upgraded(saved);
        set((s) => ({
          ...keepOnScreen(s, snap),
          lastSyncedAt: snap.updatedAt,
        }));
      }
      // The sample workspace is only for tests.
      const empty = !saved && !touched && import.meta.env.MODE !== "test";
      set({ hydrated: true, needsCompanySetup: empty });
      return;
    }

    // What was changed while the queue was read is a change like any other.
    sync.note();
    sync.restore(changes);
    const result = await sync.load();
    // The server may have answered that someone else is signed in now.
    if (get().currentUserId !== lastUserId) await showOwnQueue(lastUserId);
    // Nothing is deleted when someone is signed out: what they had not sent yet is
    // still there after they sign in again.
    const noCopy = result === "unreachable" && !storedSnapshot;
    set({
      hydrated: true,
      needsCompanySetup:
        result === "empty" || result === "signed-out" || noCopy,
      ...(result === "ok" ? { lastSyncedAt: new Date().toISOString() } : {}),
    });
    await get().refreshDbStats();
    if (result === "ok") void get().flushOutbox();
  },

  refreshDbStats: async () => {
    const stats = await fetchDbStats(get().controlPlaneUrl);
    if (stats) {
      set({ dbStats: stats });
    }
  },

  connectRealtimeEvents: () => {
    closeEvents();
    if (typeof window === "undefined" || typeof EventSource === "undefined") {
      return () => {};
    }
    const base = resolveControlPlaneBaseUrl(get().controlPlaneUrl);
    if (!base) return () => {};
    const token = getStoredAuthToken();
    const url = `${base}/api/v1/events${token ? `?token=${encodeURIComponent(token)}` : ""}`;
    const es = new EventSource(url);

    const on = <T>(name: string, handle: (data: T) => void) =>
      es.addEventListener(name, (ev) => {
        let data: T;
        try {
          data = JSON.parse((ev as MessageEvent).data);
        } catch {
          return; // Not an event of ours.
        }
        handle(data);
      });
    // Not mixed into a copy of the workspace that is still loading, which could be
    // older and would undo them.
    const onShared = <T>(name: string, handle: (data: T) => void) =>
      on<T>(name, (data) => sync.afterLoad(() => handle(data)));

    on("connected", () => {
      set({ realtimeConnected: true });
      // Whatever happened while disconnected was missed.
      void sync.load().then(() => {
        // The server is back, which the browser's own online event cannot tell.
        // While HQ is still opening, that sends the queue itself when it is done.
        if (get().hydrated) void get().flushOutbox();
      });
    });
    on("workspace_refresh", () => void sync.load());
    on<{ change: NewChange & { id: string } }>(
      "workspace_changed",
      ({ change }) => sync.receive(change),
    );
    on<{ task: BolsterHqState["tasks"][number] }>("task_upserted", ({ task }) =>
      sync.receiveItem("tasks", task),
    );
    on<{ user: HqPerson }>("user_upserted", ({ user }) =>
      sync.receiveItem("people", user),
    );
    on<{
      threadKey: string;
      msgId: string;
      patch: Partial<ChatMessage>;
      changeId?: string;
    }>("message_updated", ({ threadKey, msgId, patch, changeId }) =>
      sync.receive({
        id: changeId,
        collection: "messages",
        key: msgId,
        threadKey,
        op: "update",
        set: patch,
      }),
    );
    onShared<{ msgId: string; changeId?: string | null }>(
      "message_deleted",
      ({ msgId, changeId }) => {
        const threadKey = Object.keys(get().messages).find((key) =>
          get().messages[key].some((m) => m.id === msgId),
        );
        sync.receive({
          id: changeId ?? undefined,
          collection: "messages",
          key: msgId,
          threadKey,
          op: "delete",
        });
      },
    );
    onShared<{ threadKey: string; message: ChatMessage }>(
      "message_created",
      ({ threadKey, message }) =>
        set((s) => {
          const list = s.messages[threadKey] ?? [];
          return list.some((m) => m.id === message.id)
            ? {}
            : { messages: { ...s.messages, [threadKey]: [...list, message] } };
        }),
    );
    onShared<{ threadKey: string; msgId: string; reply: ThreadReply }>(
      "reply_created",
      ({ threadKey, msgId, reply }) =>
        set((s) => withReply(s, threadKey, msgId, reply)),
    );
    onShared<{
      userId: string;
      activity?: string;
      channelId?: string;
      online?: boolean;
    }>("presence_updated", ({ userId, activity, channelId, online }) =>
      set((s) => ({
        people: s.people.map((p) =>
          p.id === userId
            ? {
                ...p,
                ...(activity !== undefined ? { activity } : {}),
                ...(channelId !== undefined ? { channelId } : {}),
                ...(online !== undefined ? { online } : {}),
              }
            : p,
        ),
      })),
    );
    on<{
      threadKey: string;
      userId: string;
      userName: string;
      isTyping: boolean;
    }>("typing_indicator", ({ threadKey, userId, userName, isTyping }) =>
      set((s) => {
        if (userId === s.currentUserId) return {};
        const others = (s.typingUsers[threadKey] ?? []).filter(
          (u) => u.userId !== userId,
        );
        return {
          typingUsers: {
            ...s.typingUsers,
            [threadKey]: isTyping ? [...others, { userId, userName }] : others,
          },
        };
      }),
    );

    for (const name of REALTIME_EVENTS) {
      es.addEventListener(name, (ev) =>
        emitRealtime(name, (ev as MessageEvent).data),
      );
    }

    on("brand_updated", () => {
      set((s) => ({ brandTokensVersion: s.brandTokensVersion + 1 }));
    });

    /* After a break the browser connects again by itself, but it gives up for good after
       an answer that is no stream. That comes from a proxy while the server restarts,
       and from HQ when this person was removed or signed out somewhere else. Their
       screen used to stay as it was, with nothing to say that it was over. */
    let isOver = false;
    let again: ReturnType<typeof setTimeout> | undefined;
    es.onerror = () => {
      set({ realtimeConnected: false });
      if (es.readyState !== EventSource.CLOSED) return;
      again = setTimeout(async () => {
        // It asks them to sign in when that is why.
        const answer = await sync.load();
        if (!isOver && answer !== "signed-out") get().connectRealtimeEvents();
      }, RECONNECT_MS);
    };

    // The last moment to keep a change made just before the page closes.
    const keep = () => void sync.send();
    window.addEventListener("pagehide", keep);

    closeEvents = () => {
      closeEvents = () => {};
      isOver = true;
      clearTimeout(again);
      window.removeEventListener("pagehide", keep);
      es.close();
      set({ realtimeConnected: false });
    };
    return () => closeEvents();
  },

  loginAsUser: async (identifier, password = "") => {
    const res = await loginBackendSession(
      identifier,
      password,
      get().controlPlaneUrl,
    );
    if (!res) {
      toast.error("Sign in failed — check credentials or backend connection");
      return false;
    }
    await get().finishSignIn(res.user);
    return true;
  },

  finishSignIn: async (user) => {
    // What is on screen and not yet noted was the last person's.
    sync.note();
    const lastUserId = get().currentUserId;
    toast.dismiss("signed-out");
    set({
      serverAuthenticated: true,
      currentUserId: user.id,
      activePersonId: user.id,
      outbox: [],
    });
    // What the last person could see is not theirs. Unsent changes stay on disk for
    // whoever made them.
    sync.start(null);
    sync.restore(splitQueue(await loadOutboxQueue(), lastUserId).changes);
    set({ messages: {} });
    await showOwnQueue(lastUserId);
    if ((await sync.load()) === "ok") {
      set({ needsCompanySetup: false });
      void get().flushOutbox();
    }
    // Events are only sent to someone who is signed in.
    get().connectRealtimeEvents();
    toast.success(`Signed in as ${user.name}`);
  },

  setAccountPassword: async (userId, password) => {
    const ok = await setBackendUserPassword(
      userId,
      password,
      get().controlPlaneUrl,
    );
    if (ok) {
      set({ serverAuthenticated: true });
      toast.success("Password saved & server session issued");
    } else {
      toast.error("Password must be at least 6 characters");
    }
    return ok;
  },

  setNetworkOnline: (online) => {
    const prevOnline = isEffectivelyOnline(get());
    set({ isOnline: online });
    const nowOnline = isEffectivelyOnline(get());
    if (!prevOnline && nowOnline) {
      toast.success("Back online — syncing queued updates");
      void sync.send();
      void get().flushOutbox();
    } else if (prevOnline && !nowOnline) {
      toast.message("You are offline — messages & edits will queue locally");
    }
  },

  setSimulateOffline: (offline) => {
    const wasOnline = isEffectivelyOnline(get());
    set({ simulateOffline: offline });
    const nowOnline = isEffectivelyOnline(get());
    if (wasOnline && !nowOnline) {
      toast.message(
        "Offline mode enabled — messages & Brain saves will queue in IndexedDB",
      );
    } else if (!wasOnline && nowOnline) {
      toast.success("Reconnected — flushing offline queue");
      void sync.send();
      void get().flushOutbox();
    }
  },

  flushOutbox: async () => {
    const state = get();
    if (state.syncingOutbox || !isEffectivelyOnline(state)) return;
    if (state.outbox.length === 0) return void sync.send();

    set({ syncingOutbox: true });
    let syncedCount = 0;

    for (const { id } of [...get().outbox]) {
      if (!isEffectivelyOnline(get())) break;
      // It may have been edited or deleted while the ones before it were sent.
      const item = get().outbox.find((m) => m.id === id);
      if (!item) continue;

      // Mark item syncing
      const syncingItem: OutboxMutation = {
        ...item,
        status: "syncing",
        attempts: item.attempts + 1,
      };
      set((s) => ({
        outbox: s.outbox.map((m) => (m.id === item.id ? syncingItem : m)),
      }));
      await putOutboxMutation(syncingItem);

      try {
        if (item.kind === "chat_message" || item.kind === "thread_reply") {
          const post = item.payload as unknown as QueuedPost;
          const { threadKey, msgId } = post;
          // The copy on screen may have been edited while it waited.
          const shown = get().messages[threadKey]?.find((m) => m.id === msgId);
          const current: QueuedPost = post.replyId
            ? {
                ...post,
                reply:
                  shown?.replies.find((r) => r.id === post.replyId) ??
                  post.reply,
              }
            : { ...post, message: shown ?? post.message };
          const result = post.delivered ? "sent" : await sendPost(get, current);
          if (result === "unreachable") throw new Error("HQ is not reachable");
          if (result !== "sent") {
            if (result === "refused") giveBack(set, get, current);
            await removeOutboxMutation(item.id);
            set((s) => ({ outbox: s.outbox.filter((m) => m.id !== item.id) }));
            continue;
          }
          const { message, reply } = current;
          set((s) => {
            if (reply) return withReply(s, threadKey, msgId, reply);
            if (!message || s.messages[threadKey]?.some((m) => m.id === msgId))
              return {};
            return {
              messages: {
                ...s.messages,
                [threadKey]: [...(s.messages[threadKey] ?? []), message],
              },
            };
          });
          set((s) => withDelivery(s, post, "sent"));

          const cur = get();
          const agent = cur.agents.find((a) => a.id === post.responderAgentId);
          if (agent) {
            // An answer can take minutes. Until then it is no longer unsent, or
            // deleting it would leave it on everyone else's screen. It stays in the
            // queue so that a closed page still asks the agent later.
            const answering: OutboxMutation = {
              ...syncingItem,
              payload: { ...current, delivered: true },
            };
            await putOutboxMutation(answering);
            set((s) => ({
              outbox: s.outbox.map((m) => (m.id === item.id ? answering : m)),
            }));
            void sync.send();
            const user = cur.people.find((p) => p.id === cur.currentUserId);
            const answer = await dispatchAgentPrompt({
              agent,
              prompt: post.text,
              threadKey,
              authorName: user?.name ?? "You",
              allowedBrainRepoIds: brainIdsForAnswer(
                cur,
                cur.currentUserId,
                threadKey,
              ),
              cachedBrainDocs: Object.values(cur.brainDocs),
            });
            // Deleted while the agent was answering.
            if (deleted.has(msgId)) continue;
            if (post.replyId) {
              postAgentReply(
                set,
                get,
                threadKey,
                msgId,
                agent.handle,
                answer.text,
              );
            } else {
              const agentMsg: ChatMessage = {
                id: `msg-agent-${Date.now()}-${Math.random().toString(16).slice(2, 6)}`,
                author: agent.handle,
                badge: agent.name,
                isAgent: true,
                time: nowTimeLabel(),
                text: answer.text,
                card: answer.card,
                reactions: [],
                replies: [],
                deliveryStatus: "sent",
              };
              set((s) => ({
                messages: {
                  ...s.messages,
                  [threadKey]: [...(s.messages[threadKey] ?? []), agentMsg],
                },
              }));
              void deliver(set, get, {
                threadKey,
                msgId: agentMsg.id,
                message: agentMsg,
                text: agentMsg.text,
              });
            }
          }
        } else if (item.kind === "brain_remember") {
          const { repoId, path, title, summary, author } = item.payload as {
            repoId: string;
            path: string;
            title: string;
            summary: string;
            author: string;
          };
          const commit = await commitToNativeBrain({
            repoId,
            relPath: path,
            title,
            content: summary,
            author,
          });
          if (commit) {
            set((s) => {
              const existing = s.brainDocs[path];
              if (!existing) return {};
              return {
                brainDocs: {
                  ...s.brainDocs,
                  [path]: {
                    ...existing,
                    gitCommit: `Revision ${commit.commitHash} · Synced · ${author}`,
                  },
                },
              };
            });
          }
        }

        // Push mutation to local or remote Control Plane when configured/running
        // Best effort: the change itself was applied above, this only records it.
        await syncOutboxMutationApi(item, get().controlPlaneUrl);

        await removeOutboxMutation(item.id);
        set((s) => ({
          outbox: s.outbox.filter((m) => m.id !== item.id),
          lastSyncedAt: new Date().toISOString(),
        }));
        syncedCount += 1;
      } catch (err) {
        const latest = get().outbox.find((m) => m.id === item.id);
        if (!latest) continue;
        const failed: OutboxMutation = {
          ...latest,
          status: "failed",
          lastError: err instanceof Error ? err.message : "Sync failed",
        };
        await putOutboxMutation(failed);
        set((s) => ({
          outbox: s.outbox.map((m) => (m.id === item.id ? failed : m)),
        }));
      }
    }

    set({ syncingOutbox: false });
    schedulePersist(get);
    if (syncedCount > 0) {
      toast.success(
        `Synced ${syncedCount} queued update${syncedCount === 1 ? "" : "s"}`,
      );
    }
  },

  resetWorkspaceData: async () => {
    const fresh = upgraded(createSeedWorkspace());
    if (!(await replaceWorkspace(fresh))) return;
    set({
      ...fresh,
      outbox: [],
      needsCompanySetup: false,
      activeChannelId: fresh.channels[0]?.id ?? "q1-checkout-launch",
      activePersonId: fresh.currentUserId,
      activeThread: null,
      lastSyncedAt: fresh.updatedAt,
    });
    sync.restart(get());
    schedulePersist(get);
    toast.success("Loaded sample workspace");
  },

  initializeRealCompanyWorkspace: async (params) => {
    const clean = createCleanCompanyWorkspace(params);
    if (!(await replaceWorkspace(clean))) return;
    set({
      ...clean,
      outbox: [],
      needsCompanySetup: false,
      view: "canvas",
      activeChannelId: clean.channels[0]?.id ?? "general",
      activePersonId: clean.currentUserId,
      activeDmId: `agent:${clean.agents[0]?.id ?? "coder"}`,
      activeThread: null,
      brainSelected: "INDEX.md",
      activeDashboardId: clean.dashboards[0]?.id ?? "dash-main",
      lastSyncedAt: clean.updatedAt,
    });
    sync.restart(get());
    schedulePersist(get);
    toast.success(`Created clean company workspace for ${clean.companyName}`);
  },

  setCompanyName: (name) => {
    const clean = name.trim() || "Bolster HQ";
    set({ companyName: clean });
    schedulePersist(get);
  },

  addPerson: ({ name, email, role, zone }) => {
    const cleanName = name.trim();
    if (!cleanName) return;
    const address = email?.trim().toLowerCase();
    if (
      address &&
      get().people.some((p) => p.email?.trim().toLowerCase() === address)
    ) {
      toast.error("Someone with that email is already here");
      return;
    }
    const baseSlug =
      cleanName
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, "")
        .slice(0, 18) || "member";
    const s = get();
    // The id is never used again for someone else, who would otherwise find this
    // person's private messages. The handle is only a name to call them by.
    const id = newId(baseSlug);
    const handle = s.people.some((p) => p.handle === `@${baseSlug}`)
      ? `@${id}`
      : `@${baseSlug}`;
    const initials =
      cleanName
        .split(/\s+/)
        .map((w) => w[0] || "")
        .join("")
        .toUpperCase()
        .slice(0, 2) || "TM";
    const styles: HqPerson["hairStyle"][] = [
      "bob",
      "short",
      "bun",
      "wavy",
      "cap",
    ];
    const shirts = ["#084bff", "#353133", "#4f494b", "#75663f", "#1c1a1b"];
    const idx = s.people.length;
    const newPerson: HqPerson = {
      id,
      name: cleanName,
      email: email?.trim() || "",
      handle,
      role: role.trim() || "Team member",
      initials,
      skin: "#f2c9a6",
      hair: "#1c1a1b",
      hairStyle: styles[idx % styles.length],
      shirt: shirts[idx % shirts.length],
      activity: "Active in workspace",
      zone: zone?.trim() || "Engineering",
      channelId: s.channels[0]?.id,
      x: 100 + ((idx * 135) % 720),
      y: 105 + Math.floor(idx / 5) * 140,
      online: true,
    };

    sync.make({
      collection: "people",
      key: id,
      op: "create",
      value: { ...newPerson },
    });
    schedulePersist(get);
    toast.success(`Added ${cleanName}`);
  },

  removePerson: (personId) => {
    const s = get();
    if (s.people.length <= 1) {
      toast.error("Workspace must have at least one member");
      return;
    }
    if (s.serverAuthenticated && s.currentUserId === personId) {
      toast.error("You cannot remove yourself");
      return;
    }
    const target = s.people.find((p) => p.id === personId);
    if (s.currentUserId === personId) {
      const other = s.people.find((p) => p.id !== personId)?.id ?? "";
      set({ currentUserId: other, activePersonId: other });
    }
    sync.make({ collection: "people", key: personId, op: "delete" });
    schedulePersist(get);
    toast.message(`Removed ${target?.name ?? personId}`);
  },

  setPermission: (personId, permission, on) => {
    set((s) => ({
      people: s.people.map((p) => {
        if (p.id !== personId) return p;
        const others = (p.permissions ?? []).filter((x) => x !== permission);
        return { ...p, permissions: on ? [...others, permission] : others };
      }),
    }));
    schedulePersist(get);
  },

  changeSidebar: (changes) => {
    set((s) => ({ sidebarItems: withSidebarChanges(s.sidebarItems, changes) }));
    schedulePersist(get);
  },

  removeSidebarItem: (id) => {
    sync.make({ collection: "sidebarItems", key: id, op: "delete" });
    schedulePersist(get);
  },

  placeChannels: (places) => {
    const at = new Map(places.map((p) => [p.id, p.position]));
    set((s) => ({
      channels: s.channels.map((c) =>
        at.has(c.id) ? { ...c, position: at.get(c.id) } : c,
      ),
    }));
    schedulePersist(get);
  },

  deleteChannel: (channelId) => {
    const s = get();
    if (s.channels.length <= 1) {
      toast.error("Keep at least one channel in the workspace");
      return;
    }
    sync.make({ collection: "channels", key: channelId, op: "delete" });
    schedulePersist(get);
    toast.message(`Deleted #${channelId}`);
  },

  setTheme: (theme) => {
    set({ theme });
    schedulePersist(get);
  },

  toggleTheme: () => {
    set((s) => ({ theme: s.theme === "dark" ? "light" : "dark" }));
    schedulePersist(get);
  },

  switchView: (view) => {
    set((s) => ({
      view,
      lastWorkspaceView: view !== "settings" ? view : s.lastWorkspaceView,
      selectedDollId: null,
      mobileSidebarOpen: false,
    }));
  },

  openFile: (id) => {
    set({ activeFileId: id });
    get().switchView("file");
  },

  openModPage: (page) => {
    set({ activeModPage: page });
    get().switchView("mod");
  },

  openChannel: (channelId, tab = "chat") => {
    set((s) => ({
      view: "channel",
      lastWorkspaceView: "channel",
      activeChannelId: channelId,
      activeChannelTab: tab,
      activeThread: null,
      mobileSidebarOpen: false,
      channels: s.channels.map((c) =>
        c.id === channelId ? { ...c, unread: 0 } : c,
      ),
    }));
    const cur = get();
    if (isEffectivelyOnline(cur)) {
      const ch = cur.channels.find((c) => c.id === channelId);
      void sendPresenceHeartbeatApi(
        {
          userId: cur.currentUserId,
          channelId,
          activity: ch ? `In #${ch.name}` : `In #${channelId}`,
          online: true,
        },
        cur.controlPlaneUrl,
      );
    }
    schedulePersist(get);
  },

  openDm: (dmKey) => {
    set({
      view: "dm",
      lastWorkspaceView: "dm",
      activeDmId: dmKey,
      activeThread: null,
      mobileSidebarOpen: false,
    });
    const cur = get();
    if (isEffectivelyOnline(cur)) {
      void sendPresenceHeartbeatApi(
        {
          userId: cur.currentUserId,
          activity: cur.agents.some(
            (a) => dmKey === `agent:${a.id}` && !a.private,
          )
            ? `Chatting with @${dmKey.split(":")[1]}`
            : "In direct messages",
          online: true,
        },
        cur.controlPlaneUrl,
      );
    }
  },

  openSettings: (section) => {
    set((s) => ({
      lastWorkspaceView: s.view !== "settings" ? s.view : s.lastWorkspaceView,
      view: "settings",
      settingsSection: section ?? s.settingsSection,
      selectedDollId: null,
      mobileSidebarOpen: false,
    }));
  },

  exitSettings: () => {
    set((s) => ({
      view: s.lastWorkspaceView === "settings" ? "canvas" : s.lastWorkspaceView,
      mobileSidebarOpen: false,
    }));
  },

  setActiveChannelTab: (tab) => set({ activeChannelTab: tab }),

  setActivePersonId: (id) => set({ activePersonId: id }),

  switchCurrentUser: (userId) => {
    const s = get();
    // Looking as someone else would open their private conversations. The server
    // refuses it too, so this only works on one's own computer without sign-in.
    if (s.serverAuthenticated && userId !== s.currentUserId) return;
    const person = s.people.find((p) => p.id === userId);
    let nextView = s.view;
    let nextChannelId = s.activeChannelId;

    if (s.view === "channel") {
      const ch = s.channels.find((c) => c.id === s.activeChannelId);
      if (ch && !canUserSeeChannel(ch, userId)) {
        const fallback = s.channels.find((c) => canUserSeeChannel(c, userId));
        if (fallback) nextChannelId = fallback.id;
        else nextView = "canvas";
      }
    } else if (s.view === "dm" && s.activeDmId.startsWith("agent:")) {
      const aid = s.activeDmId.split(":")[1];
      const ag = s.agents.find((a) => a.id === aid);
      if (ag && !canUserSeeAgent(ag, userId)) {
        nextView = "canvas";
      }
    }

    set({
      currentUserId: userId,
      activePersonId: userId,
      view: nextView,
      activeChannelId: nextChannelId,
    });
    schedulePersist(get);
    toast.message(`Viewing workspace as ${person?.name ?? userId}`);
  },

  setCommandPaletteOpen: (open) => set({ commandPaletteOpen: open }),

  setControlPlaneUrl: (url) => {
    // Another workspace altogether. What was here is not a change to it.
    if (url !== get().controlPlaneUrl) sync.start(null);
    set({ controlPlaneUrl: url });
    schedulePersist(get);
  },

  toggleSidebarCollapsed: () =>
    set((s) => ({ sidebarCollapsed: !s.sidebarCollapsed })),

  setMobileSidebarOpen: (open) => set({ mobileSidebarOpen: open }),

  setSidebarWidth: (w) =>
    set({ sidebarWidth: Math.min(400, Math.max(180, Math.round(w))) }),

  toggleSidePanel: (force) => {
    set((s) => {
      const next = force !== undefined ? force : !s.sidePanelOpen;
      if (next && s.sidePanelTabs.length === 0) {
        const defaultTabs: SidePanelTab[] = [
          {
            id: "tab-design-1",
            kind: "design",
            title: "Design canvas",
            mode: "product",
            subject: "Checkout v3",
            accentKey: "bolster-yellow",
            adHeadline: "Run your entire software company from one harness.",
            adCta: "Start workspace",
          },
          { id: "tab-brand", kind: "brand", title: "Brand" },
          { id: "tab-browser", kind: "browser", title: "Browser" },
        ];
        return {
          sidePanelOpen: true,
          sidePanelTabs: defaultTabs,
          activeSideTabId: defaultTabs[0].id,
        };
      }
      return { sidePanelOpen: next };
    });
  },

  openSidePanel: (kind, mode, titleLabel) => {
    set((s) => {
      const tabs = [...s.sidePanelTabs];
      if (kind === "design") {
        const cleanTitle = (titleLabel ?? "").trim();
        const existing = cleanTitle
          ? tabs.find(
              (t) =>
                t.kind === "design" &&
                (t.title === cleanTitle || t.subject === cleanTitle),
            )
          : tabs.find((t) => t.kind === "design");
        if (existing) {
          const updated = tabs.map((t) =>
            t.id === existing.id && mode ? { ...t, mode } : t,
          );
          return {
            sidePanelOpen: true,
            sidePanelTabs: updated,
            activeSideTabId: existing.id,
          };
        }
        const id = `tab-design-${Date.now()}`;
        const num = s.nextSideTabNum;
        const newTab: SidePanelTab = {
          id,
          kind: "design",
          title: cleanTitle || `Design canvas ${num}`,
          subject: cleanTitle || `Design canvas ${num}`,
          mode: mode ?? "product",
          accentKey: "bolster-yellow",
          adHeadline: "Run your entire software company from one harness.",
          adCta: "Start workspace",
        };
        return {
          sidePanelOpen: true,
          sidePanelTabs: [...tabs, newTab],
          activeSideTabId: id,
          nextSideTabNum: num + 1,
        };
      }

      const existing = tabs.find((t) => t.kind === kind);
      if (existing) {
        return { sidePanelOpen: true, activeSideTabId: existing.id };
      }
      const id = `tab-${kind}-${Date.now()}`;
      const newTab: SidePanelTab = {
        id,
        kind,
        title: kind === "brand" ? "Brand" : "Browser",
      };
      return {
        sidePanelOpen: true,
        sidePanelTabs: [...tabs, newTab],
        activeSideTabId: id,
      };
    });
  },

  addDesignCanvasTab: (mode = "product", titleLabel) => {
    set((s) => {
      const num = s.nextSideTabNum;
      const title = titleLabel || `Design canvas ${num}`;
      const id = `tab-design-${Date.now()}-${num}`;
      const tab: SidePanelTab = {
        id,
        kind: "design",
        title,
        subject: title,
        mode,
        accentKey: "bolster-yellow",
        adHeadline: "Run your entire software company from one harness.",
        adCta: "Start workspace",
      };
      return {
        sidePanelOpen: true,
        sidePanelTabs: [...s.sidePanelTabs, tab],
        activeSideTabId: id,
        nextSideTabNum: num + 1,
      };
    });
  },

  selectSideTab: (tabId) =>
    set({ activeSideTabId: tabId, sidePanelOpen: true }),

  closeSideTab: (tabId) => {
    set((s) => {
      const idx = s.sidePanelTabs.findIndex((t) => t.id === tabId);
      if (idx < 0) return {};
      const nextTabs = s.sidePanelTabs.filter((t) => t.id !== tabId);
      if (nextTabs.length === 0) {
        return { sidePanelTabs: [], sidePanelOpen: false };
      }
      const nextActive =
        s.activeSideTabId === tabId
          ? nextTabs[Math.max(0, idx - 1)].id
          : s.activeSideTabId;
      return { sidePanelTabs: nextTabs, activeSideTabId: nextActive };
    });
  },

  updateActiveDesignTab: (patch) => {
    set((s) => ({
      sidePanelTabs: s.sidePanelTabs.map((t) =>
        t.id === s.activeSideTabId ? { ...t, ...patch } : t,
      ),
    }));
  },

  setSidePanelWidth: (w) =>
    set({ sidePanelWidth: Math.min(920, Math.max(320, Math.round(w))) }),

  toggleSidePanelExpand: () =>
    set((s) => ({
      sidePanelWidth: s.sidePanelWidth >= 660 ? 500 : 740,
    })),

  setThreadWidth: (w) =>
    set({ threadWidth: Math.min(540, Math.max(260, Math.round(w))) }),

  openMessageThread: (key, msgId) => set({ activeThread: { key, msgId } }),

  closeMessageThread: () => set({ activeThread: null }),

  setCanvasFilter: (filter) => set({ canvasFilter: filter }),

  adjustCanvasZoom: (delta) =>
    set((s) => ({
      canvasZoom: Math.min(
        1.25,
        Math.max(0.7, Number((s.canvasZoom + delta).toFixed(2))),
      ),
    })),

  setSelectedDollId: (id) => set({ selectedDollId: id }),

  moveDoll: (kind, id, x, y) => {
    const cx = Math.max(-50000, Math.min(50000, Math.round(x)));
    const cy = Math.max(-50000, Math.min(50000, Math.round(y)));
    set((s) =>
      kind === "person"
        ? {
            people: s.people.map((p) =>
              p.id === id ? { ...p, x: cx, y: cy } : p,
            ),
          }
        : {
            agents: s.agents.map((a) =>
              a.id === id ? { ...a, x: cx, y: cy } : a,
            ),
          },
    );
    schedulePersist(get);
  },

  moveCanvasWidget: (id, x, y) => {
    const cx = Math.max(-50000, Math.min(50000, Math.round(x)));
    const cy = Math.max(-50000, Math.min(50000, Math.round(y)));
    set((s) => ({
      canvasWidgets: s.canvasWidgets.map((w) =>
        w.id === id ? { ...w, x: cx, y: cy } : w,
      ),
    }));
    schedulePersist(get);
  },

  setCanvasComposerDraft: (val) => set({ canvasComposerDraft: val }),

  tagOnCanvasComposer: (handle) =>
    set((s) => ({
      canvasComposerDraft: `${s.canvasComposerDraft ? `${s.canvasComposerDraft.trim()} ` : ""}${handle} `,
    })),

  submitCanvasComposer: async () => {
    const s = get();
    const txt = s.canvasComposerDraft.trim();
    if (!txt) return;
    const targetChannel =
      s.channels.find((c) => canUserSeeChannel(c, s.currentUserId))?.id ??
      "q1-checkout-launch";
    set({ canvasComposerDraft: "" });
    // Sent directly. Going through the channel's draft used to erase whatever was
    // half-written there.
    await get().sendText(targetChannel, txt);
    get().openChannel(targetChannel, "chat");
  },

  joinPersonView: (personId) => {
    const s = get();
    const p = s.people.find((x) => x.id === personId);
    if (!p) return;
    set({ selectedDollId: null, activePersonId: p.id });
    if (p.channelId) {
      get().openChannel(p.channelId, "chat");
    } else {
      get().switchView("myday");
    }
    if (p.panel) {
      get().openSidePanel(
        p.panel,
        p.panelMode,
        p.panel === "design"
          ? p.panelMode === "marketing"
            ? "Q1 Launch Ads"
            : "Checkout v3"
          : undefined,
      );
    }
  },

  createChannel: (rawName, isPrivate, desc) => {
    const id = rawName
      .toLowerCase()
      .replace(/[^a-z0-9-]+/g, "-")
      .replace(/^-+|-+$/g, "");
    if (!id) return;
    const s = get();
    if (s.channels.some((c) => c.id === id)) {
      get().openChannel(id, "chat");
      return;
    }
    const newChannel: HqChannel = {
      id,
      name: id,
      desc: desc?.trim() || "Project channel",
      private: isPrivate,
      memberIds: isPrivate ? [s.currentUserId] : s.people.map((p) => p.id),
      agentIds: ["coder", "coo"],
      unread: 0,
      linkedRepos: [],
      files: [],
      memory: [],
    };
    set((cur) => ({
      channels: [...cur.channels, newChannel],
      messages: { ...cur.messages, [id]: [] },
    }));
    schedulePersist(get);
    get().openChannel(id, "chat");
    toast.success(`Created ${isPrivate ? "private" : "public"} channel #${id}`);
  },

  toggleChannelPrivate: (channelId) => {
    set((s) => ({
      channels: s.channels.map((c) => {
        if (c.id !== channelId) return c;
        const nextPrivate = !c.private;
        const memberIds = nextPrivate
          ? Array.from(new Set([...c.memberIds, s.currentUserId]))
          : s.people.map((p) => p.id);
        return { ...c, private: nextPrivate, memberIds };
      }),
    }));
    schedulePersist(get);
  },

  toggleChannelMember: (channelId, personId) => {
    set((s) => ({
      channels: s.channels.map((c) => {
        if (c.id !== channelId) return c;
        const exists = c.memberIds.includes(personId);
        if (exists && personId === s.currentUserId) return c;
        return {
          ...c,
          memberIds: exists
            ? c.memberIds.filter((id) => id !== personId)
            : [...c.memberIds, personId],
        };
      }),
    }));
    schedulePersist(get);
  },

  toggleChannelAgent: (channelId, agentId) => {
    set((s) => ({
      channels: s.channels.map((c) => {
        if (c.id !== channelId) return c;
        const exists = c.agentIds.includes(agentId);
        return {
          ...c,
          agentIds: exists
            ? c.agentIds.filter((id) => id !== agentId)
            : [...c.agentIds, agentId],
        };
      }),
    }));
    schedulePersist(get);
  },

  setChatDraft: (key, value) =>
    set((s) => ({ chatDrafts: { ...s.chatDrafts, [key]: value } })),

  setTypingInThread: (threadKey, isTyping) => {
    const cur = get();
    if (!isEffectivelyOnline(cur)) return;
    void sendTypingIndicatorApi(threadKey, isTyping, cur.controlPlaneUrl);
  },

  sendText: async (threadKey, rawText) => {
    const s = get();
    const text = rawText.trim();
    if (!text) return;

    const currentUser = s.people.find((p) => p.id === s.currentUserId);
    const online = isEffectivelyOnline(s);
    const msgId = `msg-${Date.now()}-${Math.random().toString(16).slice(2, 6)}`;

    const allowedAgents = s.agents.filter((a) =>
      canUserSeeAgent(a, s.currentUserId),
    );
    const mentionedAgent = findMentionedAgent(text, allowedAgents);
    const directAgent = allowedAgents.find(
      (a) => a.id === agentOfThread(threadKey),
    );
    const responder = mentionedAgent ?? directAgent;

    const userMsg: ChatMessage = {
      id: msgId,
      author: currentUser?.name ?? "You",
      badge: currentUser?.role ?? "Owner",
      isAgent: false,
      time: nowTimeLabel(),
      text,
      reactions: [],
      replies: [],
      deliveryStatus: online ? "sent" : "queued",
    };

    set((cur) => ({
      messages: {
        ...cur.messages,
        [threadKey]: [...(cur.messages[threadKey] ?? []), userMsg],
      },
    }));
    const post = { threadKey, msgId, message: userMsg, text };
    if (online) void deliver(set, get, post);
    schedulePersist(get);

    // Buzz 1.0 Mid-Turn Steering: if an agent is already streaming in this thread,
    // steer its active session in-flight instead of starting a conflicting run!
    const liveTurn = get().activeAgentTurns[threadKey];
    if (
      online &&
      liveTurn &&
      (!mentionedAgent || mentionedAgent.id === liveTurn.agentId)
    ) {
      const steered = await steerPluginSessionApi(
        liveTurn.sessionId,
        text,
        get().controlPlaneUrl,
      );
      if (steered?.ok) {
        toast.message(`Steered active ${liveTurn.agentHandle} turn mid-flight`);
        return;
      }
    }

    if (!online) {
      await queuePost(set, { ...post, responderAgentId: responder?.id });
      toast.message("Queued offline — will send automatically on reconnect");
      return;
    }

    if (responder) {
      const latest = get();
      const agentMsgId = `msg-agent-${Date.now()}-${Math.random().toString(16).slice(2, 6)}`;
      const streamingPlaceholder: ChatMessage = {
        id: agentMsgId,
        author: responder.handle,
        badge: responder.name,
        isAgent: true,
        time: nowTimeLabel(),
        text: "Thinking…",
        reactions: [],
        replies: [],
        deliveryStatus: "syncing",
      };
      set((cur) => ({
        messages: {
          ...cur.messages,
          [threadKey]: [
            ...(cur.messages[threadKey] ?? []),
            streamingPlaceholder,
          ],
        },
      }));

      try {
        const reply = await dispatchAgentPrompt({
          agent: responder,
          prompt: text,
          threadKey,
          authorName: currentUser?.name ?? "You",
          allowedBrainRepoIds: brainIdsForAnswer(
            latest,
            latest.currentUserId,
            threadKey,
          ),
          cachedBrainDocs: Object.values(latest.brainDocs),
          onStart: ({ sessionId, pluginId }) => {
            set((cur) => ({
              activeAgentTurns: {
                ...cur.activeAgentTurns,
                [threadKey]: {
                  sessionId,
                  agentId: responder.id,
                  agentHandle: responder.handle,
                  pluginId,
                },
              },
            }));
          },
          onDelta: (partialText) => {
            set((cur) => ({
              messages: {
                ...cur.messages,
                [threadKey]: (cur.messages[threadKey] ?? []).map((m) =>
                  m.id === agentMsgId ? { ...m, text: partialText } : m,
                ),
              },
            }));
          },
        });
        const agentMsg: ChatMessage = {
          ...streamingPlaceholder,
          text: reply.text,
          card: reply.card,
          deliveryStatus: "sent",
        };
        set((cur) => ({
          messages: {
            ...cur.messages,
            [threadKey]: (cur.messages[threadKey] ?? []).map((m) =>
              m.id === agentMsgId ? agentMsg : m,
            ),
          },
        }));
        void deliver(set, get, {
          threadKey,
          msgId: agentMsgId,
          message: agentMsg,
          text: reply.text,
        });
        schedulePersist(get);
      } finally {
        set((cur) => {
          const next = { ...cur.activeAgentTurns };
          delete next[threadKey];
          return { activeAgentTurns: next };
        });
      }
    }
  },

  sendThreadReply: async (threadKey, msgId, rawText) => {
    const s = get();
    const text = rawText.trim();
    if (!text) return;

    const currentUser = s.people.find((p) => p.id === s.currentUserId);
    const online = isEffectivelyOnline(s);
    const replyId = `rep-${Date.now()}-${Math.random().toString(16).slice(2, 6)}`;
    const allowedAgents = s.agents.filter((a) =>
      canUserSeeAgent(a, s.currentUserId),
    );
    const responder = findMentionedAgent(text, allowedAgents);

    const userReply: ThreadReply = {
      id: replyId,
      author: currentUser?.name ?? "You",
      isAgent: false,
      time: nowTimeLabel(),
      text,
      deliveryStatus: online ? "sent" : "queued",
    };
    set((cur) => withReply(cur, threadKey, msgId, userReply));
    const post = { threadKey, msgId, replyId, reply: userReply, text };
    if (online) void deliver(set, get, post);
    schedulePersist(get);

    if (!online) {
      await queuePost(set, { ...post, responderAgentId: responder?.id });
      toast.message("Thread reply queued offline");
      return;
    }

    if (responder) {
      const latest = get();
      const reply = await dispatchAgentPrompt({
        agent: responder,
        prompt: text,
        threadKey,
        authorName: currentUser?.name ?? "You",
        allowedBrainRepoIds: brainIdsForAnswer(
          latest,
          latest.currentUserId,
          threadKey,
        ),
        cachedBrainDocs: Object.values(latest.brainDocs),
      });
      postAgentReply(set, get, threadKey, msgId, responder.handle, reply.text);
      schedulePersist(get);
    }
  },

  toggleReaction: (key, msgId, label) => {
    const message = get().messages[key]?.find((m) => m.id === msgId);
    const given = message?.reactions.find((r) => r.label === label)?.mine;
    sync.make({
      collection: "messages",
      key: msgId,
      threadKey: key,
      op: "react",
      label,
      on: !given,
    });
    schedulePersist(get);
  },

  editMessage: (key, msgId, newText) => {
    const trimmed = newText.trim();
    if (!trimmed) return;
    // One still waiting must be sent with the new words, also after a restart.
    for (const item of get().outbox) {
      const post = item.payload as Partial<QueuedPost>;
      if (post.msgId !== msgId || !post.message) continue;
      const message = { ...post.message, text: trimmed, edited: true };
      const changed = { ...item, payload: { ...post, message, text: trimmed } };
      void putOutboxMutation(changed);
      set((s) => ({
        outbox: s.outbox.map((m) => (m.id === item.id ? changed : m)),
      }));
    }
    patchMessage(key, msgId, { text: trimmed, edited: true });
    schedulePersist(get);
    toast.success("Message updated");
  },

  deleteMessage: (key, msgId) => {
    set((s) => ({
      activeThread:
        s.activeThread?.key === key && s.activeThread.msgId === msgId
          ? null
          : s.activeThread,
    }));
    deleted.add(msgId);
    // One still waiting to be sent must not be sent after all, and the server has
    // nothing to delete.
    const waiting = get().outbox.filter(
      (m) => (m.payload as Partial<QueuedPost>).msgId === msgId,
    );
    for (const { id } of waiting) void removeOutboxMutation(id);
    const unsent =
      inFlight.has(msgId) ||
      waiting.some((m) => m.kind === "chat_message" && !m.payload.delivered);
    set((s) => ({
      outbox: s.outbox.filter((m) => !waiting.includes(m)),
      ...(unsent
        ? {
            messages: {
              ...s.messages,
              [key]: (s.messages[key] ?? []).filter((m) => m.id !== msgId),
            },
          }
        : {}),
    }));
    if (!unsent)
      sync.make({
        collection: "messages",
        key: msgId,
        threadKey: key,
        op: "delete",
      });
    schedulePersist(get);
    toast.message("Message deleted");
  },

  /* The page that HQ saved from a private conversation, and HQ's message about it. Not
     queued like the message alone: whoever does this has to know that it is gone. */
  deleteSavedPage: async (key, msgId) => {
    await callHqServer(
      "DELETE",
      `/api/v1/messages/${encodeURIComponent(msgId)}/page`,
      undefined,
      get().controlPlaneUrl,
    );
    // Also said by the server, but this device may not hear that now.
    sync.receive({
      collection: "messages",
      key: msgId,
      threadKey: key,
      op: "delete",
    });
  },

  markUnreadFrom: (key, msgId) => {
    set((s) => ({
      unreadFrom: { ...s.unreadFrom, [key]: msgId },
    }));
    toast.message("Marked unread from this message");
  },

  toggleSaveMessage: (key, msgId) => {
    const savedNow = !get().messages[key]?.find((m) => m.id === msgId)?.saved;
    patchMessage(key, msgId, { saved: savedNow });
    schedulePersist(get);
    toast.message(savedNow ? "Added to saved items" : "Removed from saved");
  },

  togglePinMessage: (key, msgId) => {
    const pinnedNow = !get().messages[key]?.find((m) => m.id === msgId)?.pinned;
    patchMessage(key, msgId, { pinned: pinnedNow });
    schedulePersist(get);
    toast.message(pinnedNow ? "Pinned to channel" : "Unpinned message");
  },

  toggleMuteMessage: (key, msgId) => {
    const mutedNow = !get().messages[key]?.find((m) => m.id === msgId)?.muted;
    patchMessage(key, msgId, { muted: mutedNow });
    schedulePersist(get);
    toast.message(
      mutedNow
        ? "Notifications turned off for replies"
        : "Reply notifications resumed",
    );
  },

  setReminderOnMessage: (key, msgId, label) => {
    patchMessage(key, msgId, { reminder: label });
    schedulePersist(get);
    toast.success(`Reminder set: ${label}`);
  },

  forwardMessage: async (srcKey, msgId, destKey, destLabel) => {
    const s = get();
    const msg = (s.messages[srcKey] ?? []).find((m) => m.id === msgId);
    if (!msg) return;
    const currentUser = s.people.find((p) => p.id === s.currentUserId);
    // The people there may not open files from here, so they get their own copies.
    let files: MessageFile[];
    try {
      files = await copyFiles(
        splitFiles(msg.text).files,
        destKey,
        s.controlPlaneUrl,
      );
    } catch {
      toast.error("Not forwarded, because its files could not be copied");
      return;
    }
    const forwarded: ChatMessage = {
      id: newId("msg-fwd"),
      author: currentUser?.name ?? "You",
      badge: currentUser?.role ?? "Owner",
      isAgent: false,
      time: nowTimeLabel(),
      text: joinFiles(`Forwarded from ${msg.author}:`, files),
      card: { title: msg.author, sub: plainText(msg.text) },
      reactions: [],
      replies: [],
      deliveryStatus: isEffectivelyOnline(s) ? "sent" : "queued",
    };
    set((cur) => ({
      messages: {
        ...cur.messages,
        [destKey]: [...(cur.messages[destKey] ?? []), forwarded],
      },
      channels: cur.channels.map((c) =>
        c.id === destKey ? { ...c, unread: c.unread + 1 } : c,
      ),
    }));
    const post = {
      threadKey: destKey,
      msgId: forwarded.id,
      message: forwarded,
      text: forwarded.text,
    };
    if (isEffectivelyOnline(get())) void deliver(set, get, post);
    else await queuePost(set, post);
    schedulePersist(get);
    toast.success(`Forwarded to ${destLabel}`);
  },

  saveMessageToMemory: async (key, msgId) => {
    const s = get();
    const msg = (s.messages[key] ?? []).find((m) => m.id === msgId);
    if (!msg) return;
    const ch = s.channels.find((c) => c.id === key);
    if (ch) {
      set((cur) => ({
        channels: cur.channels.map((c) =>
          c.id === key
            ? {
                ...c,
                memory: [
                  {
                    id: newId("mem"),
                    title: `Note from ${msg.author}`,
                    meta: "Just now · Saved from chat",
                    summary: plainText(msg.text),
                  },
                  ...c.memory,
                ],
              }
            : c,
        ),
      }));
    }
    const targetRepoId =
      ch?.private && ch.id === "finance-private"
        ? "repo-brain-fin"
        : ch?.private && ch.id === "soc2-type-ii"
          ? "repo-brain-sec"
          : "repo-brain-pub";
    await get().rememberToBrain({
      repoId: targetRepoId,
      path: `notes/${new Date().toISOString().slice(0, 10)}_${Date.now().toString(36)}.md`,
      title: `Note from ${msg.author}`,
      folder: ch ? `#${ch.name}` : "Direct messages",
      summary: plainText(msg.text),
    });
  },

  createTaskFromMessage: (key, msgId, addToNotepad) => {
    const s = get();
    const msg = (s.messages[key] ?? []).find((m) => m.id === msgId);
    if (!msg) return;
    const taskId = newId("Tsk");
    const isChannel = s.channels.some((c) => c.id === key);
    const mentionedAgent = findMentionedAgent(msg.text, s.agents);
    const assigneeId = addToNotepad
      ? s.currentUserId
      : (mentionedAgent?.handle ?? s.currentUserId);
    const words = plainText(msg.text).replace(/\s+/g, " ");
    const title = words.length > 76 ? `${words.slice(0, 73).trim()}…` : words;

    set((cur) => {
      const nextTasks = [
        {
          id: taskId,
          title,
          channelId: isChannel ? key : null,
          assigneeId,
          due: "Today",
          status: "todo" as TaskStatus,
          source: isChannel ? ("channel" as const) : ("notepad" as const),
        },
        ...cur.tasks,
      ];
      const nextNotepads = { ...cur.dailyNotepads };
      if (addToNotepad || assigneeId === cur.currentUserId) {
        const blocks = nextNotepads[cur.currentUserId] ?? [];
        nextNotepads[cur.currentUserId] = [
          { id: newId("nb"), type: "task", taskId },
          ...blocks,
        ];
      }
      return {
        tasks: nextTasks,
        dailyNotepads: nextNotepads,
      };
    });
    patchMessage(key, msgId, { taskId });
    schedulePersist(get);
    toast.success(`Created synced task ${taskId}`);
  },

  runAgentOnMessage: async (key, msgId, agentHandle) => {
    const s = get();
    const msg = (s.messages[key] ?? []).find((m) => m.id === msgId);
    const agent = s.agents.find((a) => a.handle === agentHandle);
    const user = s.people.find((p) => p.id === s.currentUserId);
    if (!msg || !agent) return;

    const reply = await dispatchAgentPrompt({
      agent,
      prompt: `Follow up on this message from ${msg.author}: "${msg.text}"`,
      threadKey: key,
      authorName: user?.name ?? "You",
      allowedBrainRepoIds: brainIdsForAnswer(s, s.currentUserId, key),
      cachedBrainDocs: Object.values(s.brainDocs),
    });

    set({ activeThread: { key, msgId } });
    postAgentReply(set, get, key, msgId, agent.handle, reply.text);
    schedulePersist(get);
    toast.success(`${agent.handle} replied in thread`);
  },

  copyMessageText: async (key, msgId) => {
    const msg = (get().messages[key] ?? []).find((m) => m.id === msgId);
    if (!msg) return;
    await copyToClipboard(plainText(msg.text));
    toast.message("Message copied");
  },

  copyMessageLink: async (key, msgId) => {
    await copyToClipboard(`bolster-hq://${key}/messages/${msgId}`);
    toast.message("Link copied");
  },

  launchHuddle: async (provider, channelName, externalInvite = false) => {
    const urls: Record<MeetingProviderId, string> = {
      gmeet: "https://meet.google.com/new",
      zoom: "https://zoom.us/start/videomeeting",
      teams: "https://teams.microsoft.com/l/meeting/new",
    };
    const labels: Record<MeetingProviderId, string> = {
      gmeet: "Google Meet",
      zoom: "Zoom",
      teams: "Microsoft Teams",
    };
    if (externalInvite) {
      const invite = `${urls[provider]}?topic=${encodeURIComponent(channelName)}`;
      await copyToClipboard(invite);
      toast.success(
        `Copied ${labels[provider]} customer invite link (recording → S3 & Brain)`,
      );
      return;
    }
    await openExternalUrl(urls[provider]);
    toast.success(
      `Started ${labels[provider]} huddle for ${channelName} (auto-archived to S3)`,
    );
  },

  setProjectLayout: (layout) => set({ projectLayout: layout }),

  setTaskRailFilter: (filter) => set({ taskRailFilter: filter }),

  setNotepadCursorBlockId: (id) => set({ notepadCursorBlockId: id }),

  updateNotepadNote: (personId, blockId, text) => {
    set((s) => ({
      dailyNotepads: {
        ...s.dailyNotepads,
        [personId]: (s.dailyNotepads[personId] ?? []).map((b) =>
          b.id === blockId ? { ...b, text } : b,
        ),
      },
    }));
    schedulePersist(get);
  },

  insertNoteBlockAtCursor: (personId) => {
    const blockId = newId("nb");
    set((s) => {
      const blocks = [...(s.dailyNotepads[personId] ?? [])];
      const idx = blocks.findIndex((b) => b.id === s.notepadCursorBlockId);
      const item = { id: blockId, type: "note" as const, text: "" };
      if (idx >= 0) blocks.splice(idx + 1, 0, item);
      else blocks.push(item);
      return {
        notepadCursorBlockId: blockId,
        dailyNotepads: { ...s.dailyNotepads, [personId]: blocks },
      };
    });
    schedulePersist(get);
  },

  insertTaskAtCursor: (personId, title = "") => {
    const taskId = newId("Tsk");
    const newBlockId = newId("nb");
    set((cur) => {
      const blocks = [...(cur.dailyNotepads[personId] ?? [])];
      const idx = blocks.findIndex((b) => b.id === cur.notepadCursorBlockId);
      const block = { id: newBlockId, type: "task" as const, taskId };
      if (idx >= 0) blocks.splice(idx + 1, 0, block);
      else blocks.push(block);
      return {
        notepadCursorBlockId: newBlockId,
        tasks: [
          {
            id: taskId,
            title,
            channelId: null,
            assigneeId: personId,
            due: "Today",
            status: "todo",
            source: "notepad",
          },
          ...cur.tasks,
        ],
        dailyNotepads: { ...cur.dailyNotepads, [personId]: blocks },
      };
    });
    schedulePersist(get);
  },

  addTaskToNotepad: (personId, taskId) => {
    const newBlockId = newId("nb");
    set((s) => {
      const blocks = [...(s.dailyNotepads[personId] ?? [])];
      if (blocks.some((b) => b.taskId === taskId)) return {};
      const idx = blocks.findIndex((b) => b.id === s.notepadCursorBlockId);
      const block = { id: newBlockId, type: "task" as const, taskId };
      if (idx >= 0) blocks.splice(idx + 1, 0, block);
      else blocks.push(block);
      return {
        notepadCursorBlockId: newBlockId,
        dailyNotepads: { ...s.dailyNotepads, [personId]: blocks },
      };
    });
    schedulePersist(get);
    toast.message("Pinned task to notepad");
  },

  addChannelTask: (channelId, title, assigneeId, due) => {
    const trimmed = title.trim();
    if (!trimmed) return;
    const createdTask = {
      id: newId("Tsk"),
      title: trimmed,
      channelId,
      assigneeId,
      due,
      status: "todo" as const,
      source: channelId ? ("channel" as const) : ("notepad" as const),
    };
    set((s) => ({
      tasks: [createdTask, ...s.tasks],
    }));
    schedulePersist(get);
    toast.success("Task created and synced");
  },

  toggleTaskDone: (taskId) => {
    set((s) => ({
      tasks: s.tasks.map((t) =>
        t.id === taskId
          ? { ...t, status: t.status === "done" ? "todo" : "done" }
          : t,
      ),
    }));
    schedulePersist(get);
  },

  updateTask: (taskId, changes) => {
    set((s) => ({
      tasks: s.tasks.map((t) => (t.id === taskId ? { ...t, ...changes } : t)),
    }));
    schedulePersist(get);
  },

  renameTask: (taskId, title) => {
    set((s) => ({
      tasks: s.tasks.map((t) => (t.id === taskId ? { ...t, title } : t)),
    }));
    schedulePersist(get);
  },

  setTaskChannel: (taskId, channelId) => {
    set((s) => ({
      tasks: s.tasks.map((t) => (t.id === taskId ? { ...t, channelId } : t)),
    }));
    schedulePersist(get);
  },

  setTaskAssignee: (taskId, assigneeId) => {
    set((s) => ({
      tasks: s.tasks.map((t) => (t.id === taskId ? { ...t, assigneeId } : t)),
    }));
    schedulePersist(get);
  },

  cycleTaskDue: (taskId) => {
    const order = ["Today", "Tomorrow", "This week"];
    set((s) => ({
      tasks: s.tasks.map((t) =>
        t.id === taskId
          ? { ...t, due: order[(order.indexOf(t.due) + 1) % order.length] }
          : t,
      ),
    }));
    schedulePersist(get);
  },

  cycleTaskStatus: (taskId) => {
    const order: TaskStatus[] = ["todo", "in_progress", "review", "done"];
    set((s) => ({
      tasks: s.tasks.map((t) =>
        t.id === taskId
          ? {
              ...t,
              status: order[(order.indexOf(t.status) + 1) % order.length],
            }
          : t,
      ),
    }));
    schedulePersist(get);
  },

  setAgentHarness: (agentId, harness) => {
    set((s) => ({
      agents: s.agents.map((a) => (a.id === agentId ? { ...a, harness } : a)),
    }));
    schedulePersist(get);
    toast.success(`Updated harness to ${harness}`);
  },

  toggleAgentPrivate: (agentId) => {
    set((s) => ({
      agents: s.agents.map((a) => {
        if (a.id !== agentId) return a;
        const nextPrivate = !a.private;
        return {
          ...a,
          private: nextPrivate,
          memberIds: nextPrivate
            ? Array.from(new Set([...a.memberIds, s.currentUserId]))
            : s.people.map((p) => p.id),
        };
      }),
    }));
    schedulePersist(get);
  },

  toggleAgentMember: (agentId, personId) => {
    set((s) => ({
      agents: s.agents.map((a) => {
        if (a.id !== agentId) return a;
        const has = a.memberIds.includes(personId);
        return {
          ...a,
          memberIds: has
            ? a.memberIds.filter((id) => id !== personId)
            : [...a.memberIds, personId],
        };
      }),
    }));
    schedulePersist(get);
  },

  setBrainSelected: (path) => set({ brainSelected: path }),

  toggleBrainHistory: () =>
    set((s) => ({ brainShowHistory: !s.brainShowHistory })),

  rememberToBrain: async ({ repoId, path, title, folder, summary }) => {
    const s = get();
    const author =
      s.people.find((p) => p.id === s.currentUserId)?.name ?? "You";
    const repo = s.connectedRepos.find((r) => r.id === repoId);
    const online = isEffectivelyOnline(s);
    // The page editor only edits title and text, so decisions, actions and
    // attached media stay. Saving over a page used to erase them.
    const existing = s.brainDocs[path];

    const newDoc: BrainDoc = {
      path,
      repoId,
      title,
      folder,
      updated: `Just now · ${author}`,
      acl: repo?.private ? "Restricted members" : "All employees",
      restricted: Boolean(repo?.private),
      summary,
      blob: existing?.blob,
      decisions: existing?.decisions ?? [],
      actions: existing?.actions ?? [],
      gitCommit: online
        ? `Committing to ${repo?.name ?? repoId}…`
        : "Queued offline for Git Brain commit",
    };

    set((cur) => ({
      brainSelected: path,
      brainDocs: { ...cur.brainDocs, [path]: newDoc },
    }));
    schedulePersist(get);

    if (!online) {
      const mutation: OutboxMutation = {
        id: newId("outbox-brain"),
        kind: "brain_remember",
        createdAt: new Date().toISOString(),
        status: "queued",
        attempts: 0,
        payload: {
          repoId,
          path,
          title,
          summary,
          author,
          userId: get().currentUserId,
        },
      };
      await putOutboxMutation(mutation);
      set((cur) => ({ outbox: [...cur.outbox, mutation] }));
      toast.message("Saved to local Brain cache — Git commit queued offline");
      return;
    }

    const commit = await commitToNativeBrain({
      repoId,
      relPath: path,
      title,
      content: summary,
      author,
    });
    set((cur) => ({
      brainDocs: {
        ...cur.brainDocs,
        [path]: {
          ...newDoc,
          gitCommit: commit
            ? `Revision ${commit.commitHash} · ${repo?.name ?? repoId} · ${author}`
            : `Revision ${Date.now().toString(16).slice(-7)} · ${repo?.name ?? repoId} · ${author}`,
        },
      },
    }));
    schedulePersist(get);
    toast.success(`Saved to ${repo?.name ?? "Company brain"}`);
  },

  toggleRepoPrivate: (repoId) => {
    set((s) => ({
      connectedRepos: s.connectedRepos.map((r) =>
        r.id === repoId
          ? {
              ...r,
              private: !r.private,
              memberIds: !r.private
                ? Array.from(new Set([...r.memberIds, s.currentUserId]))
                : s.people.map((p) => p.id),
            }
          : r,
      ),
    }));
    schedulePersist(get);
  },

  toggleRepoMember: (repoId, personId) => {
    set((s) => ({
      connectedRepos: s.connectedRepos.map((r) => {
        if (r.id !== repoId) return r;
        const has = r.memberIds.includes(personId);
        return {
          ...r,
          memberIds: has
            ? r.memberIds.filter((id) => id !== personId)
            : [...r.memberIds, personId],
        };
      }),
    }));
    schedulePersist(get);
  },

  addVcsConnection: (provider, org) => {
    const cleanOrg = org.trim();
    if (!cleanOrg) return;
    set((s) => ({
      vcsConnections: [
        ...s.vcsConnections,
        {
          id: newId("vcs"),
          provider,
          org: cleanOrg,
          label: `${provider} · ${cleanOrg}`,
          auth: provider === "GitHub" ? "GitHub App" : "OAuth token",
          reposCount: 0,
          isBrainHost: false,
          connected: true,
        },
      ],
    }));
    schedulePersist(get);
    toast.success(`Connected ${provider} · ${cleanOrg}`);
  },

  toggleIntegration: (id) => {
    set((s) => ({
      integrations: s.integrations.map((i) =>
        i.id === id ? { ...i, connected: !i.connected } : i,
      ),
    }));
    schedulePersist(get);
  },

  toggleSubscription: (id) => {
    set((s) => ({
      subscriptions: s.subscriptions.map((sub) =>
        sub.id === id ? { ...sub, enabled: !sub.enabled } : sub,
      ),
    }));
    schedulePersist(get);
  },

  addSubscription: (provider, plan, tier, cap) => {
    if (!provider.trim()) return;
    set((s) => ({
      subscriptions: [
        ...s.subscriptions,
        {
          id: newId("sub"),
          provider: provider.trim(),
          plan: plan.trim() || "API subscription",
          tier: tier.trim() || "General",
          monthlySpend: 0,
          monthlyCap: Math.max(50, cap || 500),
          enabled: true,
        },
      ],
    }));
    schedulePersist(get);
    toast.success(`Added ${provider.trim()} subscription`);
  },

  toggleRoutine: (id) => {
    set((s) => ({
      routines: s.routines.map((r) =>
        r.id === id
          ? {
              ...r,
              enabled: !r.enabled,
              status: !r.enabled ? "Active" : "Paused",
            }
          : r,
      ),
    }));
    schedulePersist(get);
  },

  runRoutineNow: (id) => {
    const r = get().routines.find((x) => x.id === id);
    if (!r) return;
    set((s) => ({
      routines: s.routines.map((item) =>
        item.id === id
          ? { ...item, status: "Ran just now", enabled: true }
          : item,
      ),
    }));
    schedulePersist(get);
    toast.success(`Triggered routine: ${r.name}`);
  },

  setSettingFlag: (key, value) => {
    set({ [key]: value } as Partial<BolsterHqState>);
    schedulePersist(get);
  },

  setActiveDashboardId: (id) =>
    set({ activeDashboardId: id, customizingDashboard: false }),

  toggleCustomizingDashboard: () =>
    set((s) => ({ customizingDashboard: !s.customizingDashboard })),

  createDashboardFromTemplate: (template, customName) => {
    const id = newId("dash");
    const name =
      customName?.trim() ||
      (template === "ads"
        ? "Ad performance & A/B testing"
        : template === "finance"
          ? "Runway & AI spend"
          : "Custom workspace dashboard");
    const slug = name
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-+|-+$/g, "");
    const dash: CustomDashboard = {
      id,
      name,
      repo: `artifacts/${slug || "dashboard"}`,
      owner:
        template === "ads"
          ? "@ads-optimizer"
          : template === "finance"
            ? "@finance"
            : "You",
      updated: "Just created",
      template,
      widgets:
        template === "ads"
          ? [
              {
                id: newId("w"),
                type: "ad-kpis",
                title: "Conversion & revenue KPIs",
                span: 2,
              },
              {
                id: newId("w"),
                type: "ab-tests",
                title: "Active A/B creative tests",
                span: 1,
              },
              {
                id: newId("w"),
                type: "optimizer-plays",
                title: "@ads-optimizer conversion plays",
                span: 1,
              },
              {
                id: newId("w"),
                type: "ad-roas-table",
                title: "Platform ROAS & attributed sales",
                span: 2,
              },
            ]
          : template === "finance"
            ? [
                {
                  id: newId("w"),
                  type: "runway-summary",
                  title: "Runway & AI spend summary",
                  span: 2,
                },
                {
                  id: newId("w"),
                  type: "conversion-funnel",
                  title: "Conversion funnel",
                  span: 2,
                },
              ]
            : [
                {
                  id: newId("w"),
                  type: "custom-note",
                  title: "Dashboard brief",
                  span: 2,
                  note: "Add live widgets or tag any @agent to wire new data queries.",
                },
              ],
    };
    set((s) => ({
      dashboards: [dash, ...s.dashboards],
      activeDashboardId: id,
      customizingDashboard: template === "custom",
    }));
    schedulePersist(get);
    toast.success(`Created dashboard repo ${dash.repo}`);
  },

  addWidgetToDashboard: (dashboardId, type, title) => {
    set((s) => ({
      dashboards: s.dashboards.map((d) =>
        d.id === dashboardId
          ? {
              ...d,
              widgets: [
                ...d.widgets,
                {
                  id: newId("w"),
                  type,
                  title,
                  span:
                    type === "ad-kpis" ||
                    type === "ad-roas-table" ||
                    type === "runway-summary"
                      ? 2
                      : 1,
                },
              ],
            }
          : d,
      ),
    }));
    schedulePersist(get);
  },

  removeWidgetFromDashboard: (dashboardId, widgetId) => {
    set((s) => ({
      dashboards: s.dashboards.map((d) =>
        d.id === dashboardId
          ? { ...d, widgets: d.widgets.filter((w) => w.id !== widgetId) }
          : d,
      ),
    }));
    schedulePersist(get);
  },

  moveDashboardWidget: (dashboardId, widgetId, dir) => {
    set((s) => ({
      dashboards: s.dashboards.map((d) => {
        if (d.id !== dashboardId) return d;
        const idx = d.widgets.findIndex((w) => w.id === widgetId);
        const nextIdx = idx + dir;
        if (idx < 0 || nextIdx < 0 || nextIdx >= d.widgets.length) return d;
        const copy = [...d.widgets];
        const [item] = copy.splice(idx, 1);
        copy.splice(nextIdx, 0, item);
        return { ...d, widgets: copy };
      }),
    }));
    schedulePersist(get);
  },

  scaleAdWinner: (testId) => {
    set((s) => ({
      adTests: s.adTests.map((t) =>
        t.id === testId ? { ...t, status: "scaled" } : t,
      ),
    }));
    schedulePersist(get);
    toast.success("Scaled winning ad variant (+budget reallocation queued)");
  },

  applyOptimizerPlay: (playId) => {
    set((s) => ({
      optimizerPlays: s.optimizerPlays.map((p) =>
        p.id === playId ? { ...p, applied: true } : p,
      ),
    }));
    schedulePersist(get);
    toast.success("Applied @ads-optimizer conversion play");
  },

  setBrowserMode: (mode) => set({ browserMode: mode }),
  setBrowserUrl: (url) => set({ browserUrl: url }),
}));
