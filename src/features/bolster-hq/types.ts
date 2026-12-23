export type HqThemeMode = "light" | "dark";

export type HqViewId =
  | "canvas"
  | "myday"
  | "channel"
  | "dm"
  | "file"
  | "mod"
  | "product"
  | "apps"
  | "settings";

export type ChannelTabId =
  | "chat"
  | "tasks"
  | "files"
  | "memory"
  | "settings"
  | "workflows"
  | `list:${string}`;

export type SettingsSectionId =
  | "general"
  | "members"
  | "agents"
  | "brain"
  | "artifacts"
  | "storage"
  | "repos"
  | "subscriptions"
  | "vault"
  | "routines"
  | "integrations"
  | "mods";

export type SidePanelTabKind = "design" | "brand" | "browser";

export type DeliveryStatus = "sent" | "queued" | "syncing" | "failed";

export type RetentionOption = "never" | "30d" | "90d" | "1y" | "3y";

export type MeetingProviderId = "gmeet" | "zoom" | "teams";

export type TaskStatus = "todo" | "in_progress" | "review" | "done";

export type HarnessCategoryName =
  | "Coding"
  | "Design & UI"
  | "Operations & general"
  | "Media & ads"
  | "Browser & QA";

export interface HarnessDefinition {
  name: string;
  purpose: string;
  category: HarnessCategoryName;
  acpBackendId?: string;
}

export interface HqPerson {
  id: string;
  name: string;
  email?: string;
  handle: string;
  role: string;
  initials: string;
  skin: string;
  hair: string;
  hairStyle: "bob" | "short" | "bun" | "wavy" | "cap";
  shirt: string;
  glasses?: boolean;
  avatarId?: string;
  activity: string;
  zone: string;
  channelId?: string;
  panel?: SidePanelTabKind;
  panelMode?: "product" | "marketing";
  x: number;
  y: number;
  online: boolean;
  /** What they may do for the whole company. Their `role` is only a job title. */
  permissions?: HqPermission[];
}

export type HqPermission = "admin" | "sidebar" | "mods.build" | "mods.install";

/** Something in the company's sidebar. Only what someone changed is saved. */
export interface SidebarItem {
  id: string;
  /** Part of HQ, a page from a mod, or a website someone added. */
  kind: "builtin" | "mod" | "link";
  /** Empty when nobody renamed it. */
  title: string;
  url?: string;
  /** The marketplace app it came from, for its logo. */
  appId?: string;
  position: number;
  hidden: boolean;
}

/** What is saved of one: for an item HQ or a mod shows by itself, only what
    someone changed about it. */
export type SavedSidebarItem = Pick<SidebarItem, "id" | "kind"> &
  Partial<Omit<SidebarItem, "position">> & { position?: number | null };

export interface HqAgent {
  id: string;
  handle: string;
  name: string;
  harness: string;
  private: boolean;
  memberIds: string[];
  status: "working" | "idle";
  unread: boolean;
  task: string;
  avatarId?: string;
  x: number;
  y: number;
}

export interface CanvasWidgetItem {
  id: string;
  type: "sticky" | "runway" | "brief";
  x: number;
  y: number;
  title?: string;
  body?: string;
}

export interface MessageReaction {
  label: string;
  count: number;
  mine: boolean;
}

export interface ThreadReply {
  id: string;
  author: string;
  isAgent: boolean;
  time: string;
  text: string;
  deliveryStatus?: DeliveryStatus;
}

export interface MessageAttachmentCard {
  title: string;
  sub: string;
  panel?: SidePanelTabKind;
  panelMode?: "product" | "marketing";
  panelLabel?: string;
  /** A page in Files that it opens, such as what was saved to the company brain. */
  fileId?: string;
  /** HQ saved that page from this conversation, and whoever is in it can delete it. */
  canTakeBack?: boolean;
}

export interface ChatMessage {
  id: string;
  author: string;
  badge: string;
  isAgent: boolean;
  time: string;
  text: string;
  card?: MessageAttachmentCard;
  reactions: MessageReaction[];
  replies: ThreadReply[];
  pinned?: boolean;
  saved?: boolean;
  edited?: boolean;
  muted?: boolean;
  reminder?: string;
  taskId?: string;
  deliveryStatus?: DeliveryStatus;
}

export interface ChannelFileItem {
  id: string;
  name: string;
  kind: "design" | "artifact" | "recording" | "doc";
  meta: string;
  panel?: SidePanelTabKind;
  panelMode?: "product" | "marketing";
}

export interface ChannelMemoryEntry {
  id: string;
  title: string;
  meta: string;
  summary: string;
}

export interface HqChannel {
  id: string;
  name: string;
  desc: string;
  private: boolean;
  memberIds: string[];
  agentIds: string[];
  unread: number;
  linkedRepos: string[];
  files: ChannelFileItem[];
  memory: ChannelMemoryEntry[];
  /** Its place in the sidebar, once someone has arranged the channels. */
  position?: number | null;
}

export interface HqTask {
  id: string;
  title: string;
  channelId: string | null;
  assigneeId: string;
  due: string;
  status: TaskStatus;
  source: "channel" | "notepad";
}

export interface NotepadBlock {
  id: string;
  type: "note" | "task";
  text?: string;
  taskId?: string;
}

export interface BrainDoc {
  path: string;
  repoId: string;
  title: string;
  folder: string;
  updated: string;
  acl: string;
  restricted: boolean;
  blob?: { id: string; label: string };
  summary: string;
  decisions: string[];
  actions: string[];
  gitCommit: string;
}

export interface VcsConnection {
  id: string;
  provider: "GitHub" | "GitLab" | "Bitbucket";
  org: string;
  label: string;
  auth: string;
  reposCount: number;
  isBrainHost: boolean;
  connected: boolean;
}

export interface ConnectedRepo {
  id: string;
  name: string;
  vcsId: string;
  role: string;
  branch: string;
  access: string;
  agents: string;
  isBrain: boolean;
  private: boolean;
  s3Prefix?: string;
  memberIds: string[];
}

export interface IntegrationItem {
  id: string;
  cls: "meetings" | "calendar" | "code" | "ads" | "testing" | "finance";
  name: string;
  desc: string;
  connected: boolean;
}

export interface AiSubscription {
  id: string;
  provider: string;
  plan: string;
  tier: string;
  monthlySpend: number;
  monthlyCap: number;
  enabled: boolean;
}

export interface VaultHandle {
  id: string;
  handle: string;
  scope: string;
  allowedAgents: string;
  authType: string;
  lastUsed: string;
}

export interface RoutineItem {
  id: string;
  name: string;
  cron: string;
  agent: string;
  target: string;
  status: string;
  enabled: boolean;
}

export interface AdTestItem {
  id: string;
  name: string;
  platform: string;
  status: "winner" | "testing" | "scaled";
  cpa: string;
  roas: string;
  confidence: string;
  lift: string;
}

export interface OptimizerPlay {
  id: string;
  title: string;
  impact: string;
  rationale: string;
  applied: boolean;
}

export type DashboardWidgetType =
  | "ad-kpis"
  | "ab-tests"
  | "optimizer-plays"
  | "ad-roas-table"
  | "runway-summary"
  | "conversion-funnel"
  | "custom-note";

export interface DashboardWidget {
  id: string;
  type: DashboardWidgetType;
  title: string;
  span: 1 | 2;
  note?: string;
}

export interface CustomDashboard {
  id: string;
  name: string;
  repo: string;
  owner: string;
  updated: string;
  template: "ads" | "finance" | "custom";
  widgets: DashboardWidget[];
}

export interface SidePanelTab {
  id: string;
  kind: SidePanelTabKind;
  title: string;
  subject?: string;
  mode?: "product" | "marketing";
  accentKey?: "bolster-yellow" | "blue-print" | "pitch-black" | "cement-warm";
  adHeadline?: string;
  adCta?: string;
}

export type OutboxMutationKind =
  | "chat_message"
  | "thread_reply"
  | "brain_remember"
  /** Kept in the same store, but sent by sync/workspaceSync.ts. */
  | "workspace_change";

export interface OutboxMutation {
  id: string;
  kind: OutboxMutationKind;
  createdAt: string;
  status: "queued" | "syncing" | "failed";
  attempts: number;
  lastError?: string;
  payload: Record<string, unknown>;
}

export interface DbStats {
  engine: string;
  dbPath: string;
  tables: {
    users: number;
    agents: number;
    channels: number;
    messages: number;
    tasks: number;
    brainDocs: number;
    repositories: number;
    dashboards: number;
    syncAudit: number;
  };
}

export interface PersistedHqData {
  version: number;
  updatedAt: string;
  companyName: string;
  isDemoData?: boolean;
  theme: HqThemeMode;
  currentUserId: string;
  controlPlaneUrl: string;
  people: HqPerson[];
  agents: HqAgent[];
  canvasWidgets: CanvasWidgetItem[];
  channels: HqChannel[];
  sidebarItems: SavedSidebarItem[];
  messages: Record<string, ChatMessage[]>;
  tasks: HqTask[];
  dailyNotepads: Record<string, NotepadBlock[]>;
  brainDocs: Record<string, BrainDoc>;
  vcsConnections: VcsConnection[];
  connectedRepos: ConnectedRepo[];
  integrations: IntegrationItem[];
  subscriptions: AiSubscription[];
  vaultHandles: VaultHandle[];
  routines: RoutineItem[];
  dashboards: CustomDashboard[];
  adTests: AdTestItem[];
  optimizerPlays: OptimizerPlay[];
  defaultMeetingProvider: MeetingProviderId;
  autoRecordMeetings: boolean;
  meetingRetention: RetentionOption;
  emailRetention: RetentionOption;
  emailIngressToS3: boolean;
  emailMonitorAutoTask: boolean;
  syncEmail: boolean;
  syncCalendar: boolean;
  autoMatchMeetings: boolean;
}
