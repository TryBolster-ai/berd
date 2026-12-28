import { callHqServer } from "../platform/bridge";
import { useBolsterHqStore } from "../store/useBolsterHqStore";
import type {
  HqRequest,
  HqRequestMessage,
  PreflightResult,
  RequestKind,
  RequestLogRocket,
  RequestSeverity,
  RequestVideo,
} from "./types";

const call = <T>(method: string, path: string, body?: unknown) =>
  callHqServer<T>(
    method,
    `/api/v1/requests${path}`,
    body,
    useBolsterHqStore.getState().controlPlaneUrl,
  );

export const requestsApi = {
  async list(params?: {
    productId?: string;
    kind?: RequestKind | "all";
    status?: "open" | "done";
  }): Promise<HqRequest[]> {
    const qs = new URLSearchParams();
    if (params?.productId) qs.set("productId", params.productId);
    if (params?.kind && params.kind !== "all") qs.set("kind", params.kind);
    if (params?.status) qs.set("status", params.status);
    const suffix = qs.toString() ? `?${qs.toString()}` : "";
    const res = await call<{ ok: boolean; requests: HqRequest[] }>(
      "GET",
      suffix,
    );
    return res.requests ?? [];
  },

  async get(id: string): Promise<HqRequest> {
    const res = await call<{ ok: boolean; request: HqRequest }>(
      "GET",
      `/${encodeURIComponent(id)}`,
    );
    return res.request;
  },

  async preflight(input: {
    title?: string;
    notes: string;
    hasVideo?: boolean;
    hasLogRocket?: boolean;
  }): Promise<PreflightResult> {
    return call<PreflightResult>("POST", "/preflight", input);
  },

  async create(input: {
    kind: RequestKind;
    productId: string;
    productName: string;
    title?: string;
    notes: string;
    severity: RequestSeverity;
    status?: HqRequest["status"];
    customers?: string[];
    videos?: RequestVideo[];
    logRocket?: RequestLogRocket[];
    changeId?: string | null;
    chatSessionId?: string | null;
    deployedTo?: string | null;
    qcChecks?: HqRequest["qcChecks"];
    fix?: HqRequest["fix"];
    understandingPct?: number;
    fixConfidencePct?: number;
    blastSafetyPct?: number;
  }): Promise<HqRequest> {
    const res = await call<{ ok: boolean; request: HqRequest }>(
      "POST",
      "",
      input,
    );
    return res.request;
  },

  async upvote(
    id: string,
    input: {
      notes?: string;
      customers?: string[];
      videos?: RequestVideo[];
      logRocket?: RequestLogRocket[];
      severity?: RequestSeverity;
    } = {},
  ): Promise<HqRequest> {
    const res = await call<{ ok: boolean; request: HqRequest }>(
      "POST",
      `/${encodeURIComponent(id)}/upvote`,
      input,
    );
    return res.request;
  },

  async update(id: string, patch: Partial<HqRequest>): Promise<HqRequest> {
    const res = await call<{ ok: boolean; request: HqRequest }>(
      "PATCH",
      `/${encodeURIComponent(id)}`,
      patch,
    );
    return res.request;
  },

  async sendMessage(
    id: string,
    text: string,
    attachments: string[] = [],
  ): Promise<HqRequestMessage> {
    const res = await call<{ ok: boolean; message: HqRequestMessage }>(
      "POST",
      `/${encodeURIComponent(id)}/messages`,
      { text, attachments },
    );
    return res.message;
  },
};
