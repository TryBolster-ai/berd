import { toast } from "sonner";
import { create } from "zustand";
import { joinFiles, type MessageFile, splitFiles } from "../chat/files";
import { mentionedAgent as findMentionedAgent } from "../chat/mentionPattern";
import { plainText } from "../chat/plainText";
import { copyFiles } from "../chat/storedFiles";
import {
  apiDeleteMessage,
  apiDeleteUser,
  apiPatchMessage,
  apiPostMessage,
  apiPostReply,
  type PostResult,
  apiSaveNotepad,
  apiUpsertChannel,
  apiUpsertTask,
  apiUpsertUser,
  commitToNativeBrain,
  copyToClipboard,
  fetchDbStats,
  getStoredAuthToken,
  loadNativeWorkspace,
  loginBackendSession,
  openExternalUrl,
  resolveControlPlaneBaseUrl,
  saveNativeWorkspace,
  sendPresenceHeartbeatApi,
  sendTypingIndicatorApi,
  setBackendUserPassword,
  syncOutboxMutationApi,
  steerPluginSessionApi,
  syncDollPositionApi,
} from "../platform/bridge";
import { emitRealtime, REALTIME_EVENTS } from "../platform/realtime";
import { createCleanCompanyWorkspace, createSeedWorkspace } from "../seedData";
import { dispatchAgentPrompt } from "../services/agentBridge";
import {
  clearIdbCache,
  loadCachedSnapshot,
  loadOutboxQueue,
  putOutboxMutation,
  readSyncWarmOutbox,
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
  HqPerson,
  HqThemeMode,
  HqViewId,
  MeetingProviderId,
  OutboxMutation,
  PersistedHqData,
  SettingsSectionId,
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
  needsCompanySetup: boolean;
  mutationEpoch: number;
  isOnline: boolean;
  simulateOffline: boolean;
  syncingOutbox: boolean;
  lastSyncedAt: string | null;
  dbStats: DbStats | null;
  realtimeConnected: boolean;
  serverAuthenticated: boolean;
  outbox: OutboxMutation[];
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
  activeFilePath: string | null;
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

  // Navigation & Theme
  setTheme: (theme: HqThemeMode) => void;
  toggleTheme: () => void;
  switchView: (view: HqViewId) => void;
  /** Opens a company brain page; null starts a new one. */
  openFile: (path: string | null) => void;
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
    nextTaskNum: s.nextTaskNum,
  };
}

let persistTimer: ReturnType<typeof setTimeout> | null = null;
const dollMoveTimers = new Map<string, ReturnType<typeof setTimeout>>();

function scheduleDollPositionSync(
  kind: "person" | "agent" | "widget",
  id: string,
  x: number,
  y: number,
  getState: () => BolsterHqState,
) {
  const key = `${kind}:${id}`;
  const existing = dollMoveTimers.get(key);
  if (existing) clearTimeout(existing);
  dollMoveTimers.set(
    key,
    setTimeout(() => {
      dollMoveTimers.delete(key);
      const s = getState();
      if (!isEffectivelyOnline(s)) return;
      void syncDollPositionApi(kind, id, x, y, s.controlPlaneUrl);
    }, 90),
  );
}

function schedulePersist(getState: () => BolsterHqState) {
  useBolsterHqStore.setState((s) => ({ mutationEpoch: s.mutationEpoch + 1 }));
  if (persistTimer) clearTimeout(persistTimer);
  persistTimer = setTimeout(async () => {
    const snap = extractPersistedData(getState());
    await saveCachedSnapshot(snap);
    const saved = await saveNativeWorkspace(snap);
    if (saved) {
      await getState().refreshDbStats();
    }
  }, 180);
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
  /** The agent to ask once it is delivered. */
  responderAgentId?: string;
}

/* Messages deleted here. One can be on its way at that moment, when neither the
   queue nor the server has it yet. */
const deleted = new Set<string>();

/** Sends a message or reply as it is now, and brings the server up to date if it
    was edited or deleted meanwhile. */
async function sendPost(
  get: () => BolsterHqState,
  post: QueuedPost,
): Promise<PostResult | "deleted"> {
  const url = get().controlPlaneUrl;
  const { threadKey, msgId, message, reply } = post;
  if (reply)
    return apiPostReply(msgId, { ...reply, deliveryStatus: "sent" }, url);
  if (!message) return "sent";
  const result = await apiPostMessage(
    threadKey,
    { ...message, deliveryStatus: "sent" },
    url,
  );
  if (deleted.has(msgId)) {
    if (result === "sent") void apiDeleteMessage(msgId, url);
    return "deleted";
  }
  const now = get().messages[threadKey]?.find((m) => m.id === msgId);
  if (result === "sent" && now && now.text !== message.text)
    void apiPatchMessage(msgId, { text: now.text, edited: true }, url);
  return result;
}

type SetState = (
  change: (s: BolsterHqState) => Partial<BolsterHqState>,
) => void;

async function queuePost(set: SetState, post: QueuedPost) {
  const mutation: OutboxMutation = {
    id: `outbox-${Date.now()}-${Math.random().toString(16).slice(2, 6)}`,
    kind: post.replyId ? "thread_reply" : "chat_message",
    createdAt: new Date().toISOString(),
    status: "queued",
    attempts: 0,
    payload: { ...post },
  };
  await putOutboxMutation(mutation);
  set((cur) => ({
    outbox: [...cur.outbox, mutation],
    ...withDelivery(cur, post, "queued"),
  }));
}

/** Sends now, and queues what did not get through. It used to be shown as sent
    either way. */
async function deliver(
  set: SetState,
  get: () => BolsterHqState,
  post: QueuedPost,
) {
  const result = await sendPost(get, post);
  if (result === "refused") giveBack(set, get, post);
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
const warmSnapshot = readSyncWarmSnapshot() ?? createSeedWorkspace();
const warmOutbox = readSyncWarmOutbox();

export const useBolsterHqStore = create<BolsterHqState>((set, get) => ({
  ...warmSnapshot,
  hydrated: false,
  needsCompanySetup: false,
  mutationEpoch: 0,
  isOnline: typeof navigator === "undefined" ? true : navigator.onLine,
  simulateOffline: false,
  syncingOutbox: false,
  lastSyncedAt: warmSnapshot.updatedAt,
  dbStats: null,
  realtimeConnected: false,
  serverAuthenticated: Boolean(getStoredAuthToken()),
  outbox: warmOutbox,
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
  activeFilePath: null,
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
    const startEpoch = get().mutationEpoch;
    const [idbSnap, nativeSnap, stats] = await Promise.all([
      loadCachedSnapshot(),
      loadNativeWorkspace(),
      fetchDbStats(get().controlPlaneUrl),
    ]);
    // Read last, or something queued or sent during the requests would be missed.
    const queued = await loadOutboxQueue();

    if (get().mutationEpoch !== startEpoch) {
      set({
        outbox: queued,
        hydrated: true,
        ...(stats ? { dbStats: stats } : {}),
      });
      void get().flushOutbox();
      return;
    }

    // If the live backend database is empty (0 users) OR production auth is required (401 on /workspace),
    // open the clean Sign-in / Company Setup screen instead of loading stale or demo data!
    if (
      import.meta.env.MODE !== "test" &&
      !nativeSnap &&
      stats &&
      (stats.tables.users === 0 || !getStoredAuthToken())
    ) {
      await clearIdbCache();
      set({
        dbStats: stats,
        outbox: [],
        hydrated: true,
        needsCompanySetup: true,
      });
      return;
    }

    // Pick the freshest snapshot between IndexedDB and Native Disk / Backend DB
    const candidates = [idbSnap, nativeSnap].filter((x): x is PersistedHqData =>
      Boolean(x && x.version === 1),
    );
    candidates.sort((a, b) =>
      (b.updatedAt || "").localeCompare(a.updatedAt || ""),
    );
    const freshest = candidates[0];

    if (freshest) {
      set({
        ...freshest,
        companyName: freshest.companyName || "Bolster HQ",
        activePersonId: freshest.currentUserId,
        outbox: queued,
        hydrated: true,
        needsCompanySetup: false,
        lastSyncedAt: freshest.updatedAt,
        ...(stats ? { dbStats: stats } : {}),
      });
      void saveCachedSnapshot(freshest);
      if (!nativeSnap && import.meta.env.MODE === "test") {
        void saveNativeWorkspace(freshest);
      }
    } else if (import.meta.env.MODE !== "test") {
      set({
        outbox: queued,
        hydrated: true,
        needsCompanySetup: true,
        ...(stats ? { dbStats: stats } : {}),
      });
    } else {
      set({ outbox: queued, hydrated: true });
      schedulePersist(get);
    }

    if (queued.length > 0 && isEffectivelyOnline(get())) {
      void get().flushOutbox();
    }
  },

  refreshDbStats: async () => {
    const stats = await fetchDbStats(get().controlPlaneUrl);
    if (stats) {
      set({ dbStats: stats });
    }
  },

  connectRealtimeEvents: () => {
    if (typeof window === "undefined" || typeof EventSource === "undefined") {
      return () => {};
    }
    const base = resolveControlPlaneBaseUrl(get().controlPlaneUrl);
    if (!base) return () => {};
    const token = getStoredAuthToken();
    const url = `${base}/api/v1/events${token ? `?token=${encodeURIComponent(token)}` : ""}`;
    const es = new EventSource(url);

    es.addEventListener("connected", () => {
      set({ realtimeConnected: true });
      // The server is back, which the browser's own online event cannot tell. While
      // HQ is still opening, that sends the queue itself when it is done.
      if (get().hydrated) void get().flushOutbox();
    });

    es.addEventListener("message_created", (ev) => {
      try {
        const data = JSON.parse((ev as MessageEvent).data) as {
          threadKey: string;
          message: ChatMessage;
          db?: DbStats;
        };
        set((s) => {
          const existing = s.messages[data.threadKey] ?? [];
          if (existing.some((m) => m.id === data.message.id)) {
            return data.db ? { dbStats: data.db } : {};
          }
          return {
            ...(data.db ? { dbStats: data.db } : {}),
            messages: {
              ...s.messages,
              [data.threadKey]: [...existing, data.message],
            },
          };
        });
      } catch {
        // Ignore malformed SSE payload
      }
    });

    es.addEventListener("task_upserted", (ev) => {
      try {
        const data = JSON.parse((ev as MessageEvent).data) as {
          task: BolsterHqState["tasks"][number];
          db?: DbStats;
        };
        set((s) => {
          const exists = s.tasks.some((t) => t.id === data.task.id);
          return {
            ...(data.db ? { dbStats: data.db } : {}),
            tasks: exists
              ? s.tasks.map((t) => (t.id === data.task.id ? data.task : t))
              : [data.task, ...s.tasks],
          };
        });
      } catch {
        // Ignore
      }
    });

    es.addEventListener("channel_upserted", (ev) => {
      try {
        const data = JSON.parse((ev as MessageEvent).data) as {
          channel: HqChannel;
          db?: DbStats;
        };
        set((s) => {
          const exists = s.channels.some((c) => c.id === data.channel.id);
          return {
            ...(data.db ? { dbStats: data.db } : {}),
            channels: exists
              ? s.channels.map((c) =>
                  c.id === data.channel.id ? data.channel : c,
                )
              : [...s.channels, data.channel],
          };
        });
      } catch {
        // Ignore
      }
    });

    es.addEventListener("user_upserted", (ev) => {
      try {
        const data = JSON.parse((ev as MessageEvent).data) as {
          user: HqPerson;
          db?: DbStats;
        };
        set((s) => {
          const exists = s.people.some((p) => p.id === data.user.id);
          return {
            ...(data.db ? { dbStats: data.db } : {}),
            people: exists
              ? s.people.map((p) => (p.id === data.user.id ? data.user : p))
              : [...s.people, data.user],
          };
        });
      } catch {
        // Ignore
      }
    });

    es.addEventListener("message_updated", (ev) => {
      try {
        const data = JSON.parse((ev as MessageEvent).data) as {
          threadKey: string;
          msgId: string;
          patch: Partial<ChatMessage>;
        };
        set((s) => ({
          messages: {
            ...s.messages,
            [data.threadKey]: (s.messages[data.threadKey] ?? []).map((m) =>
              m.id === data.msgId ? { ...m, ...data.patch } : m,
            ),
          },
        }));
      } catch {
        // Ignore
      }
    });

    es.addEventListener("reply_created", (ev) => {
      try {
        const { threadKey, msgId, reply } = JSON.parse(
          (ev as MessageEvent).data,
        ) as { threadKey: string; msgId: string; reply: ThreadReply };
        set((s) => withReply(s, threadKey, msgId, reply));
      } catch {
        // Ignore malformed SSE payload
      }
    });

    es.addEventListener("message_deleted", (ev) => {
      try {
        const data = JSON.parse((ev as MessageEvent).data) as {
          msgId: string;
        };
        set((s) => {
          const nextMessages: typeof s.messages = {};
          for (const [k, list] of Object.entries(s.messages)) {
            nextMessages[k] = list.filter((m) => m.id !== data.msgId);
          }
          return { messages: nextMessages };
        });
      } catch {
        // Ignore
      }
    });

    es.addEventListener("notepad_updated", (ev) => {
      try {
        const data = JSON.parse((ev as MessageEvent).data) as {
          ownerId: string;
          blocks: BolsterHqState["dailyNotepads"][string];
        };
        set((s) => ({
          dailyNotepads: {
            ...s.dailyNotepads,
            [data.ownerId]: data.blocks,
          },
        }));
      } catch {
        // Ignore
      }
    });

    es.addEventListener("doll_moved", (ev) => {
      try {
        const data = JSON.parse((ev as MessageEvent).data) as {
          kind: "person" | "agent" | "widget";
          id: string;
          x: number;
          y: number;
        };
        set((s) => {
          if (data.kind === "person") {
            return {
              people: s.people.map((p) =>
                p.id === data.id ? { ...p, x: data.x, y: data.y } : p,
              ),
            };
          }
          if (data.kind === "agent") {
            return {
              agents: s.agents.map((a) =>
                a.id === data.id ? { ...a, x: data.x, y: data.y } : a,
              ),
            };
          }
          return {
            canvasWidgets: s.canvasWidgets.map((w) =>
              w.id === data.id ? { ...w, x: data.x, y: data.y } : w,
            ),
          };
        });
      } catch {
        // Ignore
      }
    });

    es.addEventListener("presence_updated", (ev) => {
      try {
        const data = JSON.parse((ev as MessageEvent).data) as {
          userId: string;
          activity?: string;
          channelId?: string;
          online?: boolean;
        };
        set((s) => ({
          people: s.people.map((p) =>
            p.id === data.userId
              ? {
                  ...p,
                  ...(data.activity !== undefined
                    ? { activity: data.activity }
                    : {}),
                  ...(data.channelId !== undefined
                    ? { channelId: data.channelId }
                    : {}),
                  ...(data.online !== undefined ? { online: data.online } : {}),
                }
              : p,
          ),
        }));
      } catch {
        // Ignore
      }
    });

    es.addEventListener("typing_indicator", (ev) => {
      try {
        const data = JSON.parse((ev as MessageEvent).data) as {
          threadKey: string;
          userId: string;
          userName: string;
          isTyping: boolean;
        };
        set((s) => {
          if (data.userId === s.currentUserId) return {};
          const prev = s.typingUsers[data.threadKey] ?? [];
          const filtered = prev.filter((u) => u.userId !== data.userId);
          const nextList = data.isTyping
            ? [...filtered, { userId: data.userId, userName: data.userName }]
            : filtered;
          return {
            typingUsers: {
              ...s.typingUsers,
              [data.threadKey]: nextList,
            },
          };
        });
      } catch {
        // Ignore
      }
    });

    for (const name of REALTIME_EVENTS) {
      es.addEventListener(name, (ev) =>
        emitRealtime(name, (ev as MessageEvent).data),
      );
    }

    es.addEventListener("brand_updated", () => {
      set((s) => ({ brandTokensVersion: s.brandTokensVersion + 1 }));
    });

    es.onerror = () => {
      set({ realtimeConnected: false });
    };

    return () => {
      es.close();
      set({ realtimeConnected: false });
    };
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
    set({ serverAuthenticated: true });
    get().switchCurrentUser(res.user.id);
    // Re-fetch RBAC-filtered workspace from server under the new Bearer token
    const scoped = await loadNativeWorkspace(get().controlPlaneUrl);
    if (scoped) {
      set({
        ...scoped,
        currentUserId: res.user.id,
        activePersonId: res.user.id,
      });
    }
    toast.success(`Signed in as ${res.user.name} (server RBAC active)`);
    return true;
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
      void get().flushOutbox();
    }
  },

  flushOutbox: async () => {
    const state = get();
    if (state.syncingOutbox || !isEffectivelyOnline(state)) return;
    if (state.outbox.length === 0) return;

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
          const result = await sendPost(get, current);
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
            const user = cur.people.find((p) => p.id === cur.currentUserId);
            const answer = await dispatchAgentPrompt({
              agent,
              prompt: post.text,
              threadKey,
              authorName: user?.name ?? "You",
              allowedBrainRepoIds: getAuthorizedBrainRepoIds(cur),
              cachedBrainDocs: Object.values(cur.brainDocs),
            });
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
    await clearIdbCache();
    const fresh = createSeedWorkspace();
    set({
      ...fresh,
      outbox: [],
      needsCompanySetup: false,
      activeChannelId: fresh.channels[0]?.id ?? "q1-checkout-launch",
      activePersonId: fresh.currentUserId,
      activeThread: null,
      lastSyncedAt: fresh.updatedAt,
    });
    const snap = extractPersistedData(get());
    await saveCachedSnapshot(snap);
    await saveNativeWorkspace(snap);
    await get().refreshDbStats();
    toast.success("Loaded sample workspace");
  },

  initializeRealCompanyWorkspace: async (params) => {
    await clearIdbCache();
    const clean = createCleanCompanyWorkspace(params);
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
    const snap = extractPersistedData(get());
    await saveCachedSnapshot(snap);
    await saveNativeWorkspace(snap);
    await get().refreshDbStats();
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
    const baseSlug =
      cleanName
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, "")
        .slice(0, 18) || "member";
    const s = get();
    const id = s.people.some((p) => p.id === baseSlug)
      ? `${baseSlug}-${Date.now().toString(36).slice(-3)}`
      : baseSlug;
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
      handle: `@${id}`,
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

    set((cur) => ({
      people: [...cur.people, newPerson],
      channels: cur.channels.map((c) =>
        c.private ? c : { ...c, memberIds: [...c.memberIds, id] },
      ),
      agents: cur.agents.map((a) =>
        a.private ? a : { ...a, memberIds: [...a.memberIds, id] },
      ),
      connectedRepos: cur.connectedRepos.map((r) =>
        r.private ? r : { ...r, memberIds: [...r.memberIds, id] },
      ),
      dailyNotepads: {
        ...cur.dailyNotepads,
        [id]: [{ id: `nb-${Date.now()}`, type: "note", text: "" }],
      },
    }));
    void apiUpsertUser(newPerson, get().controlPlaneUrl);
    void apiSaveNotepad(
      id,
      get().dailyNotepads[id] ?? [],
      get().controlPlaneUrl,
    );
    schedulePersist(get);
    toast.success(`Added ${cleanName} to database`);
  },

  removePerson: (personId) => {
    const s = get();
    if (s.people.length <= 1) {
      toast.error("Workspace must have at least one member");
      return;
    }
    const target = s.people.find((p) => p.id === personId);
    const remaining = s.people.filter((p) => p.id !== personId);
    const nextCurrent =
      s.currentUserId === personId ? remaining[0].id : s.currentUserId;
    set((cur) => ({
      people: remaining,
      currentUserId: nextCurrent,
      activePersonId:
        cur.activePersonId === personId ? nextCurrent : cur.activePersonId,
      channels: cur.channels.map((c) => ({
        ...c,
        memberIds: c.memberIds.filter((id) => id !== personId),
      })),
      agents: cur.agents.map((a) => ({
        ...a,
        memberIds: a.memberIds.filter((id) => id !== personId),
      })),
      connectedRepos: cur.connectedRepos.map((r) => ({
        ...r,
        memberIds: r.memberIds.filter((id) => id !== personId),
      })),
    }));
    void apiDeleteUser(personId, get().controlPlaneUrl);
    schedulePersist(get);
    toast.message(`Removed ${target?.name ?? personId}`);
  },

  deleteChannel: (channelId) => {
    const s = get();
    if (s.channels.length <= 1) {
      toast.error("Keep at least one channel in the workspace");
      return;
    }
    const remaining = s.channels.filter((c) => c.id !== channelId);
    set((cur) => ({
      channels: remaining,
      activeChannelId:
        cur.activeChannelId === channelId
          ? remaining[0].id
          : cur.activeChannelId,
      view:
        cur.view === "channel" && cur.activeChannelId === channelId
          ? "canvas"
          : cur.view,
    }));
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

  openFile: (path) => {
    set({ activeFilePath: path });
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
          activity: dmKey.startsWith("agent:")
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
    scheduleDollPositionSync(kind, id, cx, cy, get);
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
    scheduleDollPositionSync("widget", id, cx, cy, get);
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
    void apiUpsertChannel(newChannel, get().controlPlaneUrl);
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
    const directAgent = threadKey.startsWith("dm:agent:")
      ? allowedAgents.find((a) => a.id === threadKey.split(":")[2])
      : undefined;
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
          allowedBrainRepoIds: getAuthorizedBrainRepoIds(latest),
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
        allowedBrainRepoIds: getAuthorizedBrainRepoIds(latest),
        cachedBrainDocs: Object.values(latest.brainDocs),
      });
      postAgentReply(set, get, threadKey, msgId, responder.handle, reply.text);
      schedulePersist(get);
    }
  },

  toggleReaction: (key, msgId, label) => {
    set((s) => ({
      messages: {
        ...s.messages,
        [key]: (s.messages[key] ?? []).map((m) => {
          if (m.id !== msgId) return m;
          const existing = m.reactions.find((r) => r.label === label);
          const reactions = existing
            ? m.reactions
                .map((r) =>
                  r.label === label
                    ? {
                        ...r,
                        mine: !r.mine,
                        count: r.count + (r.mine ? -1 : 1),
                      }
                    : r,
                )
                .filter((r) => r.count > 0)
            : [...m.reactions, { label, count: 1, mine: true }];
          return { ...m, reactions };
        }),
      },
    }));
    schedulePersist(get);
  },

  editMessage: (key, msgId, newText) => {
    const trimmed = newText.trim();
    if (!trimmed) return;
    set((s) => ({
      messages: {
        ...s.messages,
        [key]: (s.messages[key] ?? []).map((m) =>
          m.id === msgId ? { ...m, text: trimmed, edited: true } : m,
        ),
      },
    }));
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
    void apiPatchMessage(
      msgId,
      { text: trimmed, edited: true },
      get().controlPlaneUrl,
    );
    schedulePersist(get);
    toast.success("Message updated");
  },

  deleteMessage: (key, msgId) => {
    set((s) => ({
      messages: {
        ...s.messages,
        [key]: (s.messages[key] ?? []).filter((m) => m.id !== msgId),
      },
      activeThread:
        s.activeThread?.key === key && s.activeThread.msgId === msgId
          ? null
          : s.activeThread,
    }));
    // One still waiting to be sent must not be sent after all.
    deleted.add(msgId);
    for (const item of get().outbox) {
      if ((item.payload as Partial<QueuedPost>).msgId !== msgId) continue;
      void removeOutboxMutation(item.id);
      set((s) => ({ outbox: s.outbox.filter((m) => m.id !== item.id) }));
    }
    void apiDeleteMessage(msgId, get().controlPlaneUrl);
    schedulePersist(get);
    toast.message("Message deleted");
  },

  markUnreadFrom: (key, msgId) => {
    set((s) => ({
      unreadFrom: { ...s.unreadFrom, [key]: msgId },
    }));
    toast.message("Marked unread from this message");
  },

  toggleSaveMessage: (key, msgId) => {
    let savedNow = false;
    set((s) => ({
      messages: {
        ...s.messages,
        [key]: (s.messages[key] ?? []).map((m) => {
          if (m.id !== msgId) return m;
          savedNow = !m.saved;
          return { ...m, saved: savedNow };
        }),
      },
    }));
    schedulePersist(get);
    toast.message(savedNow ? "Added to saved items" : "Removed from saved");
  },

  togglePinMessage: (key, msgId) => {
    let pinnedNow = false;
    set((s) => ({
      messages: {
        ...s.messages,
        [key]: (s.messages[key] ?? []).map((m) => {
          if (m.id !== msgId) return m;
          pinnedNow = !m.pinned;
          return { ...m, pinned: pinnedNow };
        }),
      },
    }));
    schedulePersist(get);
    toast.message(pinnedNow ? "Pinned to channel" : "Unpinned message");
  },

  toggleMuteMessage: (key, msgId) => {
    let mutedNow = false;
    set((s) => ({
      messages: {
        ...s.messages,
        [key]: (s.messages[key] ?? []).map((m) => {
          if (m.id !== msgId) return m;
          mutedNow = !m.muted;
          return { ...m, muted: mutedNow };
        }),
      },
    }));
    schedulePersist(get);
    toast.message(
      mutedNow
        ? "Notifications turned off for replies"
        : "Reply notifications resumed",
    );
  },

  setReminderOnMessage: (key, msgId, label) => {
    set((s) => ({
      messages: {
        ...s.messages,
        [key]: (s.messages[key] ?? []).map((m) =>
          m.id === msgId ? { ...m, reminder: label } : m,
        ),
      },
    }));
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
      id: `msg-fwd-${Date.now()}`,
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
                    id: `mem-${Date.now()}`,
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
    const taskId = `Tsk-${s.nextTaskNum}`;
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
          { id: `nb-${Date.now()}`, type: "task", taskId },
          ...blocks,
        ];
      }
      return {
        nextTaskNum: cur.nextTaskNum + 1,
        tasks: nextTasks,
        dailyNotepads: nextNotepads,
        messages: {
          ...cur.messages,
          [key]: (cur.messages[key] ?? []).map((m) =>
            m.id === msgId ? { ...m, taskId } : m,
          ),
        },
      };
    });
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
      allowedBrainRepoIds: getAuthorizedBrainRepoIds(s),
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
    const newId = `nb-${Date.now()}`;
    set((s) => {
      const blocks = [...(s.dailyNotepads[personId] ?? [])];
      const idx = blocks.findIndex((b) => b.id === s.notepadCursorBlockId);
      const item = { id: newId, type: "note" as const, text: "" };
      if (idx >= 0) blocks.splice(idx + 1, 0, item);
      else blocks.push(item);
      return {
        notepadCursorBlockId: newId,
        dailyNotepads: { ...s.dailyNotepads, [personId]: blocks },
      };
    });
    schedulePersist(get);
  },

  insertTaskAtCursor: (personId, title = "") => {
    const s = get();
    const taskId = `Tsk-${s.nextTaskNum}`;
    const newBlockId = `nb-${Date.now()}`;
    set((cur) => {
      const blocks = [...(cur.dailyNotepads[personId] ?? [])];
      const idx = blocks.findIndex((b) => b.id === cur.notepadCursorBlockId);
      const block = { id: newBlockId, type: "task" as const, taskId };
      if (idx >= 0) blocks.splice(idx + 1, 0, block);
      else blocks.push(block);
      return {
        nextTaskNum: cur.nextTaskNum + 1,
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
    const newBlockId = `nb-${Date.now()}`;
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
      id: `Tsk-${get().nextTaskNum}`,
      title: trimmed,
      channelId,
      assigneeId,
      due,
      status: "todo" as const,
      source: channelId ? ("channel" as const) : ("notepad" as const),
    };
    set((s) => ({
      nextTaskNum: s.nextTaskNum + 1,
      tasks: [createdTask, ...s.tasks],
    }));
    void apiUpsertTask(createdTask, get().controlPlaneUrl);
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
    const updated = get().tasks.find((t) => t.id === taskId);
    if (updated) void apiUpsertTask(updated, get().controlPlaneUrl);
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
        id: `outbox-brain-${Date.now()}`,
        kind: "brain_remember",
        createdAt: new Date().toISOString(),
        status: "queued",
        attempts: 0,
        payload: { repoId, path, title, summary, author },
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
          id: `vcs-${Date.now()}`,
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
          id: `sub-${Date.now()}`,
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
    const id = `dash-${Date.now()}`;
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
                id: `w-${Date.now()}-1`,
                type: "ad-kpis",
                title: "Conversion & revenue KPIs",
                span: 2,
              },
              {
                id: `w-${Date.now()}-2`,
                type: "ab-tests",
                title: "Active A/B creative tests",
                span: 1,
              },
              {
                id: `w-${Date.now()}-3`,
                type: "optimizer-plays",
                title: "@ads-optimizer conversion plays",
                span: 1,
              },
              {
                id: `w-${Date.now()}-4`,
                type: "ad-roas-table",
                title: "Platform ROAS & attributed sales",
                span: 2,
              },
            ]
          : template === "finance"
            ? [
                {
                  id: `w-${Date.now()}-1`,
                  type: "runway-summary",
                  title: "Runway & AI spend summary",
                  span: 2,
                },
                {
                  id: `w-${Date.now()}-2`,
                  type: "conversion-funnel",
                  title: "Conversion funnel",
                  span: 2,
                },
              ]
            : [
                {
                  id: `w-${Date.now()}-1`,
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
                  id: `w-${Date.now()}`,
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
