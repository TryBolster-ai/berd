/* What the server sends about products and their product managers. The server's own
   descriptions of each are in server/db/products-schema.sql. */

import type { PickedModel } from "../models/types";

/** "setup" is there until its product manager is on. */
export type ProductTab =
  | "setup"
  | "chat"
  | "design"
  | "spec"
  | "work"
  | "code"
  | "health";
export type HealthTab = "usage" | "bugs" | "sessions" | "competitors";

export interface NorthStar {
  name: string;
  why: string;
  /** What else could have been the number, and why it is not. */
  turnedDown: { name: string; why: string }[];
  pickedBy: string | null;
  since: string;
}

export interface ProductSpec {
  purpose: string;
  always: string;
  goal: string;
  northStar: NorthStar | null;
  oldNorthStars: NorthStar[];
  updatedBy: string | null;
  updatedAt: string | null;
}

/** What agents do for a product, from server/products/agents.mjs. */
export type AgentRole = "plan" | "build" | "check";
/** The model somebody picked for each. Without one, a change uses what its product
    uses, and a product uses HQ's pick. */
export type AgentPicks = Partial<Record<AgentRole, PickedModel | null>>;

export interface ReleaseTarget {
  id: string;
  name: string;
  branch: string;
  fromBranch: string;
  endpointUrl: string;
  createdAt: string;
}

export interface ProductDeployConfig {
  /** Auto-manage Live (main/master), Staging (develop), and Next (next/nextnext) with automatic roll-up. */
  autoManage: boolean;
  liveBranch: string;
  stagingBranch: string;
  nextBranch: string;
  /** URL template for auto-provisioned isolated release endpoints, e.g. "https://{branch}.staging.bolsterbuilt.com". */
  endpointTemplate: string;
  /** Auto-incrementing counter for release-1xxx branches (starts at 1001). */
  nextReleaseNumber: number;
  /** Isolated single-release staging targets branched cleanly off liveBranch. */
  releaseTargets: ReleaseTarget[];
}

export type DeployTargetKind = "next" | "staging" | "live" | "release";

export interface DeployTargetChoice {
  kind: DeployTargetKind;
  branch?: string;
  targetId?: string;
}

export interface ProductSettings {
  /** Ask before building anything, or start on fixes and its own ideas by itself. */
  build: "ask" | "auto";
  changeLimitUsd: number;
  /** The same for a deep change. */
  deepLimitUsd: number;
  monthLimitUsd: number;
  designSystemId: string;
  agents: AgentPicks;
  deploy?: ProductDeployConfig;
}

export interface ProductRepo {
  id: string;
  repo: string;
  connectionId: string;
  access: "change" | "read";
  baseBranch: string;
  liveBranch: string;
  folders: string[];
  note: string;
  /** HQ's own code. A change of it reaches people with HQ's next release and not when it
      is merged. */
  isHq: boolean;
}

export interface Product {
  id: string;
  name: string;
  handle: string;
  covers: string;
  words: string[];
  position: number;
  stage: "off" | "setup" | "on";
  paused: boolean;
  responsibleId: string | null;
  settings: ProductSettings;
  spec: ProductSpec;
  repos: ProductRepo[];
  setupBy: string | null;
  setupAt: string | null;
  /** Whether you may press Build it, change must-keeps and finish the setup. */
  mayDecide: boolean;
  /** What waits for a person: finished changes, plans, stuck work, unread must-keeps. */
  needsYou: number;
  /** Changes people are making themselves, from the first word until they are merged. */
  coding: number;
  openBugs: number;
  keeps: { confirmed: number; unread: number };
  /** The last weeks, oldest first. Empty when nothing counts it. */
  usage: UsageWeek[];
  nextCheckAt: string | null;
}

export interface UsageWeek {
  /** The Monday it starts on, as YYYY-MM-DD. */
  week: string;
  people: number;
  uses: number;
  /** Everyone who could use it. null when that is not sent. */
  everyone: number | null;
  firstTime: number | null;
  started: number | null;
  finished: number | null;
  failed: number | null;
  northStar: string;
}

export interface MustKeep {
  id: string;
  text: string;
  place: string;
  why: string;
  confirmedBy: string | null;
  confirmedAt: string | null;
  droppedBy: string | null;
  droppedAt: string | null;
  droppedWhy: string;
}

export interface Bug {
  id: string;
  productId: string | null;
  guessId: string | null;
  source: "github" | "bolster" | "hq";
  url: string;
  title: string;
  body: string;
  page: string;
  companies: string[];
  /** This report and its copies. */
  reports: number;
  stopsWork: boolean;
  /** Only in the version customers do not have yet. */
  nextOnly: boolean;
  status: "open" | "fixed" | "not_a_bug";
  sortedBy: string;
  first: boolean;
  fixBy: string | null;
  reportedBy: string;
  reportedAt: string;
  fixedAt: string | null;
  changeId: string | null;
}

export type ChangeStatus =
  | "suggested"
  | "planning"
  | "plan"
  | "queued"
  | "building"
  /** A person changes the code on their own computer. HQ's agent leaves it alone. */
  | "coding"
  | "stuck"
  | "ready"
  | "merged"
  | "live"
  | "dropped";

export interface ChangePlan {
  why: string;
  what: string;
  mustStay: string[];
  workedIf: string;
  /** When it was written, by how many agents, and the ways they decided against. All are
      missing in a plan from the chat, and in one to undo or to count something. */
  writtenAt?: string;
  deep?: boolean;
  others?: string[];
  /** Deployment target branch this change was deployed or merged into (e.g. next, develop, main, release-1001). */
  deployedBranch?: string;
  deployedTarget?: DeployTargetKind;
  deployedUrl?: string;
}

export interface ChangeStep {
  text: string;
  state: "done" | "now" | "problem";
}

export interface ChangeCheck {
  id: string;
  text: string;
  detail: string;
  state: "ok" | "problem" | "waiting" | "unknown";
}

export interface Change {
  id: string;
  productId: string;
  kind: "change" | "fix" | "count" | "undo";
  status: ChangeStatus;
  title: string;
  origin: "person" | "idea" | "bug";
  fromCustomer: boolean;
  askedBy: string | null;
  bugId: string | null;
  /** The change it takes out again. */
  undoes: string | null;
  problem: string;
  solution: string;
  proof: string;
  plan: ChangePlan | null;
  approvedBy: string | null;
  approvedAt: string | null;
  repo: string | null;
  prNumber: number | null;
  prUrl: string | null;
  steps: ChangeStep[];
  checks: ChangeCheck[];
  /** Paths it changes, with how many lines were added and removed. */
  files: { path: string; added: number; removed: number }[];
  costUsd: number;
  /** Where it stops and asks. Each press of a button that sets it to work moves it. */
  limitUsd: number;
  note: string;
  readyAt: string | null;
  mergedAt: string | null;
  liveAt: string | null;
  createdAt: string;
  updatedAt: string;
  mockupId: string | null;
  /** Several agents plan and check it, where one does otherwise. */
  deep: boolean;
  /** Picked for this change alone. They come before the product's. */
  agents: AgentPicks;
  /** Who codes it on their own computer, or did, and with which agent. null when HQ's
      own agent builds it. */
  coder: { personId: string; harness: string } | null;
  /** The last sign of life from that computer, only while it is being coded. */
  seenAt: string | null;
  branch: string | null;
  /** The version that was checked. Only that one is merged. */
  sha: string | null;
  /** Who merged it here. null for one that was merged on GitHub. */
  mergedBy: string | null;
  /** Who asked when sending that HQ merge this exact version once every check passes. */
  mergeWhenReadyBy?: string | null;
}

/** What the server gives the computer on which a change is about to be coded. */
export interface CodingStart {
  changeId: string;
  /** Proves on each later call that this computer still has the change. Somebody who
      takes it over gets a new one. */
  claim: string;
  repo: string;
  baseBranch: string;
  /** The same on every start, so that work goes on where it was. */
  branch: string;
  /** Whether that branch is on GitHub already. */
  isPushed: boolean;
  /** What the agent is told before the person's own words. */
  brief: string;
}

export interface PmMessage {
  id: string;
  /** null for the product manager itself. */
  authorId: string | null;
  text: string;
  changeId: string | null;
  mockupId: string | null;
  /** A drawing on the canvas comes before a picture that was added to it. */
  pictureIds: string[];
  failed: boolean;
  createdAt: string;
}

export interface Lesson {
  id: string;
  text: string;
  learnedFrom: string;
}

export type RoutineKind = "check" | "suggest" | "usage" | "competitors";

export interface Routine {
  kind: RoutineKind;
  name: string;
  help: string;
  /** "Weekdays", "Mondays", "Every 4 weeks" or "Once a month". */
  when: string;
  enabled: boolean;
  /** HH:MM in `timezone`. */
  time: string;
  timezone: string;
  nextAt: string;
  lastAt: string | null;
  lastNote: string;
}

export interface Screen {
  id: string;
  name: string;
  position: number;
  desktopPicture: string | null;
  phonePicture: string | null;
  picturedAt: string | null;
}

export interface Mockup {
  id: string;
  seriesId: string;
  version: number;
  screenId: string;
  changeId: string | null;
  title: string;
  note: string;
  desktopHtml: string;
  phoneHtml: string;
  systemId: string;
  isBaseline: boolean;
  turnedDown: boolean;
  createdAt: string;
}

/** What happened to a change after customers got it. */
export type Verdict = "worked" | "worse" | "cant_tell" | "too_early";

export interface Release {
  id: string;
  title: string;
  titles: string[];
  repo: string;
  at: string;
  verdict: Verdict;
  /** Weekly averages of the 2 weeks before and of weeks 3 and 4 after. */
  before: { people: number; usesEach: number } | null;
  after: { people: number; usesEach: number } | null;
  bugsAfter: number;
}

export interface PersonUsage {
  personId: string;
  name: string;
  company: string;
  uses: number;
  weeks: { week: string; uses: number }[];
  recordingUrl: string;
}

export interface CompetitorAnswer {
  answer: "yes" | "no" | "coming" | "not_sure";
  /** The page it was read on. An answer without one is "not_sure". */
  url: string;
  note: string;
}

export interface Competitors {
  readAt: string | null;
  names: string[];
  rows: {
    name: string;
    ours: CompetitorAnswer;
    theirs: Record<string, CompetitorAnswer>;
  }[];
}

/** One colour, for light and dark. */
export interface ColourPair {
  light: string;
  dark: string;
}

export interface SystemValues {
  colours: Record<string, ColourPair>;
  /** CSS font stacks and sizes, corners and spacing, by name. */
  type: Record<string, string>;
  shape: Record<string, string>;
}

export interface DesignSystem {
  id: string;
  name: string;
  parentId: string | null;
  /** Only what it sets itself. */
  own: Partial<SystemValues>;
  /** With everything it takes from the one it follows. */
  values: SystemValues;
  rules: string;
  /** New products start with it. It cannot be removed. */
  isDefault: boolean;
  usedBy: string[];
  updatedAt: string;
}

/** Everything one product's page shows. */
export interface ProductDetail {
  product: Product;
  keeps: MustKeep[];
  bugs: Bug[];
  changes: Change[];
  messages: PmMessage[];
  lessons: Lesson[];
  routines: Routine[];
  screens: Screen[];
  mockups: Mockup[];
  releases: Release[];
  people: PersonUsage[];
  competitors: Competitors;
  /** What this month's thinking and building cost, in dollars. */
  spentThisMonth: number;
  /** "Thinking", "Reading the code"… while it is busy, else null. */
  busy: string | null;
  setup: SetupState;
}

export interface SetupState {
  repos: boolean;
  northStar: boolean;
  /** The change that only adds the count, or null when it was counted already. */
  count: "todo" | "building" | "ready" | "stuck" | "done";
  countChangeId: string | null;
  baseline: "todo" | "working" | "read" | "done";
  left: string[];
}

export interface ProductsHome {
  products: Product[];
  /** Bugs no product was a clear match for. */
  unsorted: Bug[];
  systems: DesignSystem[];
  needsYou: NeedsYou[];
  allPaused: boolean;
}

export interface NeedsYou {
  productId: string;
  changeId: string | null;
  title: string;
  detail: string;
  /** Something went wrong and it does not go on by itself. */
  stuck?: boolean;
  action: "Review" | "Look" | "Confirm" | "Continue";
}
