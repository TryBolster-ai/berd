export type RequestKind = "bug" | "feature" | "build";
export type RequestSeverity = "critical" | "high" | "normal" | "low";
export type RequestStatus =
  | "triage"
  | "needs_context"
  | "ready"
  | "in_progress"
  | "qc"
  | "deployed";

export interface RequestVideo {
  name: string;
  duration?: string;
  url?: string;
  observations?: string[];
}

export interface RequestLogRocket {
  id: string;
  url: string;
  matchedBy?: string;
  signals?: string;
}

export interface RequestUserFlow {
  steps: string[];
  current: string;
  expected: string;
}

export interface RequestFix {
  files: string[];
  summary: string;
  test: string;
}

export interface BlastRadiusItem {
  id: string;
  component: string;
  flow: string;
  autoStatus?: "passed" | "corrected" | "running" | "queued";
  humanChecked?: boolean;
  screenshots?: string[];
}

export interface QcCheckItem {
  id: string;
  group: "automated" | "flow" | "criteria" | "blast";
  title: string;
  meta: string;
  status: "succeeded" | "corrected" | "running" | "queued";
  screenshots?: string[];
}

export interface HqRequestMessage {
  id: string;
  requestId: string;
  authorId: string;
  authorName: string;
  authorRole: string;
  text: string;
  autoAsk: boolean;
  attachments: string[];
  createdAt: string;
}

export interface HqRequest {
  id: string;
  kind: RequestKind;
  productId: string;
  productName: string;
  title: string;
  rawReport: string;
  restated: string;
  severity: RequestSeverity;
  status: RequestStatus;
  understandingPct: number;
  fixConfidencePct: number;
  blastSafetyPct: number;
  combinedPct: number;
  votes: number;
  posterId: string;
  posterName: string;
  coPosters: string[];
  customers: string[];
  videos: RequestVideo[];
  logRocket: RequestLogRocket[];
  userFlow: RequestUserFlow;
  acceptanceCriteria: string[];
  fix: RequestFix;
  blastRadius: BlastRadiusItem[];
  qcChecks: QcCheckItem[];
  changeId: string | null;
  chatSessionId: string | null;
  deployedTo: string | null;
  prNumber: number | null;
  createdAt: string;
  updatedAt: string;
  messages?: HqRequestMessage[];
}

export interface PreflightResult {
  clarityScore: number;
  missing: string[];
  duplicates: HqRequest[];
}
