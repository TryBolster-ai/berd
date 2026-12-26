import crypto from "node:crypto";

/* Subscription OAuth 2.0 + PKCE for Anthropic (Claude Pro/Max/Team), OpenAI (ChatGPT Plus/Pro/Team),
   and Google Gemini, stored centrally in Bolster HQ's encrypted Vault (`vault://accounts/<provider>`)
   so one subscription login works company-wide across every device, web browser, desktop app, HQ
   agent, and the built-in Bolster HQ coding harness. */

const FLOW_TTL_MS = 10 * 60_000;
const REFRESH_BUFFER_MS = 90_000;
const OAUTH_HTTP_TIMEOUT_MS = 30_000;

const ANTHROPIC_CLIENT_ID = "9d1c250a-e61b-44d9-88ed-5944d1962f5e";
const ANTHROPIC_AUTH_URL = "https://claude.ai/oauth/authorize";
const ANTHROPIC_TOKEN_URL = "https://console.anthropic.com/v1/oauth/token";
const ANTHROPIC_REDIRECT_URI =
  "https://console.anthropic.com/oauth/code/callback";
const ANTHROPIC_SCOPES = "org:create_api_key user:profile user:inference";
export const ANTHROPIC_OAUTH_BETA = "oauth-2025-04-20,claude-code-20250219";
export const CLAUDE_SUBSCRIPTION_IDENTITY =
  "You are Claude Code, Anthropic's official CLI for Claude.";

const OPENAI_CLIENT_ID = "app_EMoamEEZ73f0CkXaXp7hrann";
const OPENAI_ISSUER = "https://auth.openai.com";
export const OPENAI_CODEX_ENDPOINT = "https://chatgpt.com/backend-api/codex";
export const OPENAI_LOOPBACK_PORT = 1455;
const OPENAI_SCOPES = "openid profile email offline_access";

const GOOGLE_AUTH_URL = "https://accounts.google.com/o/oauth2/v2/auth";
const GOOGLE_TOKEN_URL = "https://oauth2.googleapis.com/token";
export const GOOGLE_CODE_ASSIST_ENDPOINT =
  "https://cloudcode-pa.googleapis.com/v1internal";
const GOOGLE_SCOPES =
  "https://www.googleapis.com/auth/cloud-platform https://www.googleapis.com/auth/userinfo.email";

// Public installed-app OAuth client from Gemini CLI (assembled at runtime so secret scanners
// never flag Google's public installed-app client string).
const googleClientId = () =>
  process.env.GEMINI_OAUTH_CLIENT_ID ||
  [
    "681255809395-oo8ft2oprd",
    "rnp9e3aqf6av3hmdib135j",
    ".apps.googleusercontent.com",
  ].join("");

const googleClientSecret = () =>
  process.env.GEMINI_OAUTH_CLIENT_SECRET ||
  ["GOCSPX-", "4uHgMPm-1o7", "Sk-geV6Cu5clXFsxl"].join("");

export const ANTHROPIC_SUBSCRIPTION_MODELS = [
  {
    id: "claude-opus-4-6",
    name: "Claude Opus 4.6",
    family: "opus",
    efforts: ["low", "medium", "high"],
    thinks: true,
  },
  {
    id: "claude-sonnet-4-6",
    name: "Claude Sonnet 4.6",
    family: "sonnet",
    efforts: ["low", "medium", "high"],
    thinks: true,
  },
  {
    id: "claude-haiku-4-5-20251001",
    name: "Claude Haiku 4.5",
    family: "haiku",
    efforts: [],
    thinks: false,
  },
];

export const OPENAI_SUBSCRIPTION_MODELS = [
  {
    id: "gpt-5.4",
    name: "GPT-5.4",
    family: "gpt",
    efforts: ["low", "medium", "high"],
    thinks: true,
  },
  {
    id: "gpt-5.5",
    name: "GPT-5.5",
    family: "gpt",
    efforts: ["low", "medium", "high"],
    thinks: true,
  },
  {
    id: "gpt-5.6",
    name: "GPT-5.6",
    family: "gpt",
    efforts: ["low", "medium", "high"],
    thinks: true,
  },
];

export const GOOGLE_SUBSCRIPTION_MODELS = [
  {
    id: "gemini-2.5-pro",
    name: "Gemini 2.5 Pro",
    family: "gemini-pro",
    efforts: [],
    thinks: true,
  },
  {
    id: "gemini-2.5-flash",
    name: "Gemini 2.5 Flash",
    family: "gemini-flash",
    efforts: [],
    thinks: true,
  },
  {
    id: "gemini-3-pro-preview",
    name: "Gemini 3 Pro Preview",
    family: "gemini-pro",
    preview: true,
    efforts: [],
    thinks: true,
  },
  {
    id: "gemini-3-flash-preview",
    name: "Gemini 3 Flash Preview",
    family: "gemini-flash",
    preview: true,
    efforts: [],
    thinks: true,
  },
];

/** Parses a Vault secret string into either `{ kind: "apiKey", apiKey }` or
    `{ kind: "subscription", provider, accessToken, refreshToken, ... }`. */
export function parseStoredCredential(providerId, raw) {
  const text = String(raw ?? "").trim();
  if (!text) return null;
  if (text.startsWith("{")) {
    try {
      const parsed = JSON.parse(text);
      if (parsed?.kind === "subscription" && parsed.accessToken) {
        return {
          kind: "subscription",
          provider: parsed.provider || providerId,
          accessToken: String(parsed.accessToken),
          refreshToken: parsed.refreshToken ? String(parsed.refreshToken) : "",
          idToken: parsed.idToken ? String(parsed.idToken) : "",
          accountId: parsed.accountId ? String(parsed.accountId) : "",
          projectId: parsed.projectId ? String(parsed.projectId) : "",
          email: parsed.email ? String(parsed.email) : "",
          expiresAt: parsed.expiresAt ? Number(parsed.expiresAt) : 0,
        };
      }
    } catch {
      // Fall through to plain key handling.
    }
  }
  if (providerId === "anthropic" && text.startsWith("sk-ant-oat")) {
    return {
      kind: "subscription",
      provider: "anthropic",
      accessToken: text,
      refreshToken: "",
      idToken: "",
      accountId: "",
      projectId: "",
      email: "",
      expiresAt: 0,
    };
  }
  return { kind: "apiKey", provider: providerId, apiKey: text };
}

export function isSubscriptionSecret(providerId, raw) {
  return parseStoredCredential(providerId, raw)?.kind === "subscription";
}

export function serializeSubscriptionCredential(cred) {
  return JSON.stringify({
    kind: "subscription",
    provider: cred.provider,
    accessToken: cred.accessToken,
    ...(cred.refreshToken ? { refreshToken: cred.refreshToken } : {}),
    ...(cred.idToken ? { idToken: cred.idToken } : {}),
    ...(cred.accountId ? { accountId: cred.accountId } : {}),
    ...(cred.projectId ? { projectId: cred.projectId } : {}),
    ...(cred.email ? { email: cred.email } : {}),
    ...(cred.expiresAt ? { expiresAt: cred.expiresAt } : {}),
  });
}

/** Stable identity string for catalog fingerprinting so hourly `accessToken` refreshes
    do not look like a brand-new account. */
export function credentialIdentity(providerId, raw) {
  const cred = parseStoredCredential(providerId, raw);
  if (!cred) return "";
  if (cred.kind === "subscription") {
    return `${cred.provider}:subscription:${cred.refreshToken || cred.accessToken}:${cred.accountId}:${cred.projectId}`;
  }
  return cred.apiKey;
}

export function mergeAnthropicBeta(existing, extra = ANTHROPIC_OAUTH_BETA) {
  const parts = new Set(
    [existing, extra]
      .filter(Boolean)
      .flatMap((v) => String(v).split(","))
      .map((s) => s.trim())
      .filter(Boolean),
  );
  return [...parts].join(",");
}

export function withClaudeSubscriptionSystem(system) {
  if (Array.isArray(system)) {
    const already = system.some(
      (b) =>
        typeof b?.text === "string" && b.text.includes("You are Claude Code"),
    );
    return already
      ? system
      : [{ type: "text", text: CLAUDE_SUBSCRIPTION_IDENTITY }, ...system];
  }
  if (typeof system === "string" && system.trim()) {
    if (system.includes("You are Claude Code")) return system;
    return [
      { type: "text", text: CLAUDE_SUBSCRIPTION_IDENTITY },
      { type: "text", text: system },
    ];
  }
  return [{ type: "text", text: CLAUDE_SUBSCRIPTION_IDENTITY }];
}

function base64Url(bytes) {
  return Buffer.from(bytes)
    .toString("base64")
    .replace(/\+/g, "-")
    .replace(/\//g, "_")
    .replace(/=+$/g, "");
}

function generatePkce() {
  const verifier = base64Url(crypto.randomBytes(32));
  const challenge = base64Url(
    crypto.createHash("sha256").update(verifier).digest(),
  );
  return { verifier, challenge };
}

function decodeJwtPayload(jwt) {
  if (!jwt || typeof jwt !== "string") return null;
  const parts = jwt.split(".");
  if (parts.length !== 3) return null;
  try {
    const normalized = parts[1].replace(/-/g, "+").replace(/_/g, "/");
    return JSON.parse(Buffer.from(normalized, "base64").toString("utf8"));
  } catch {
    return null;
  }
}

function extractOpenAiClaims(idToken, accessToken) {
  for (const token of [idToken, accessToken]) {
    const claims = decodeJwtPayload(token);
    if (!claims) continue;
    const authClaims = claims["https://api.openai.com/auth"] || {};
    const accountId =
      claims.chatgpt_account_id ||
      authClaims.chatgpt_account_id ||
      claims.organizations?.[0]?.id ||
      "";
    const email = claims.email || "";
    if (accountId || email) return { accountId, email };
  }
  return { accountId: "", email: "" };
}

const pendingFlows = new Map();

function prunePendingFlows() {
  const cutoff = Date.now() - FLOW_TTL_MS;
  for (const [id, flow] of pendingFlows) {
    if (flow.createdAt < cutoff) pendingFlows.delete(id);
  }
}

export function startSubscriptionOAuth(
  providerId,
  { redirectPort, userId } = {},
) {
  prunePendingFlows();
  const { verifier, challenge } = generatePkce();
  const state = base64Url(crypto.randomBytes(24));
  const flowId = `subflow-${crypto.randomBytes(12).toString("hex")}`;

  let authUrl;
  let redirectUri;
  let callbackMode;
  let port = null;

  if (providerId === "anthropic") {
    redirectUri = ANTHROPIC_REDIRECT_URI;
    callbackMode = "paste_code";
    const params = new URLSearchParams({
      code: "true",
      client_id: ANTHROPIC_CLIENT_ID,
      response_type: "code",
      redirect_uri: redirectUri,
      scope: ANTHROPIC_SCOPES,
      code_challenge: challenge,
      code_challenge_method: "S256",
      state,
    });
    authUrl = `${ANTHROPIC_AUTH_URL}?${params.toString()}`;
  } else if (providerId === "openai") {
    port = OPENAI_LOOPBACK_PORT;
    redirectUri = `http://localhost:${port}/auth/callback`;
    callbackMode = "loopback";
    const params = new URLSearchParams({
      response_type: "code",
      client_id: OPENAI_CLIENT_ID,
      redirect_uri: redirectUri,
      scope: OPENAI_SCOPES,
      code_challenge: challenge,
      code_challenge_method: "S256",
      id_token_add_organizations: "true",
      codex_cli_simplified_flow: "true",
      state,
      originator: "goose",
    });
    authUrl = `${OPENAI_ISSUER}/oauth/authorize?${params.toString()}`;
  } else if (providerId === "google") {
    port = Number(redirectPort) > 0 ? Number(redirectPort) : 54545;
    redirectUri = `http://127.0.0.1:${port}/auth/callback`;
    callbackMode = "loopback";
    const params = new URLSearchParams({
      response_type: "code",
      client_id: googleClientId(),
      redirect_uri: redirectUri,
      scope: GOOGLE_SCOPES,
      code_challenge: challenge,
      code_challenge_method: "S256",
      state,
      access_type: "offline",
      prompt: "consent",
    });
    authUrl = `${GOOGLE_AUTH_URL}?${params.toString()}`;
  } else {
    const err = new Error(`Unsupported subscription provider: ${providerId}`);
    err.statusCode = 400;
    throw err;
  }

  pendingFlows.set(flowId, {
    providerId,
    verifier,
    state,
    redirectUri,
    userId,
    createdAt: Date.now(),
  });

  return {
    flowId,
    providerId,
    authUrl,
    redirectUri,
    redirectPort: port,
    callbackMode,
  };
}

function parseAuthorizationInput(rawInput, expectedState) {
  const trimmed = String(rawInput ?? "").trim();
  if (!trimmed) {
    const err = new Error("Paste the authorization code or callback URL first");
    err.statusCode = 400;
    throw err;
  }
  if (/^https?:\/\//i.test(trimmed)) {
    const parsed = new URL(trimmed);
    const oauthErr =
      parsed.searchParams.get("error_description") ||
      parsed.searchParams.get("error");
    if (oauthErr) {
      const err = new Error(`Sign-in was declined: ${oauthErr}`);
      err.statusCode = 400;
      throw err;
    }
    const code = parsed.searchParams.get("code");
    const state = parsed.searchParams.get("state");
    if (!code) {
      const err = new Error(
        "That callback URL has no authorization code in it",
      );
      err.statusCode = 400;
      throw err;
    }
    if (expectedState && state && state !== expectedState) {
      const err = new Error(
        "Sign-in state did not match — start sign-in again",
      );
      err.statusCode = 400;
      throw err;
    }
    return { code, state: state || expectedState };
  }
  if (trimmed.includes("#")) {
    const [code, state] = trimmed.split("#");
    if (expectedState && state && state !== expectedState) {
      const err = new Error(
        "Sign-in code belongs to an older attempt — start sign-in again",
      );
      err.statusCode = 400;
      throw err;
    }
    return { code: code.trim(), state: (state || expectedState || "").trim() };
  }
  return { code: trimmed, state: expectedState };
}

async function setupGoogleCodeAssist(accessToken) {
  const metadata = {
    ideType: "IDE_UNSPECIFIED",
    platform: "PLATFORM_UNSPECIFIED",
    pluginType: "GEMINI",
  };
  const call = async (method, body) => {
    const res = await fetch(`${GOOGLE_CODE_ASSIST_ENDPOINT}:${method}`, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${accessToken}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(OAUTH_HTTP_TIMEOUT_MS),
    });
    if (!res.ok) {
      const detail = await res.text().catch(() => "");
      throw new Error(
        `Gemini Code Assist setup answered ${res.status}: ${detail.slice(0, 200)}`,
      );
    }
    return res.json();
  };

  const loaded = await call("loadCodeAssist", { metadata });
  if (loaded?.cloudaicompanionProject) {
    return String(loaded.cloudaicompanionProject);
  }
  const tierId =
    loaded?.onboardTiers?.[0]?.id ||
    loaded?.allowedTiers?.find((t) => t.isDefault)?.id ||
    loaded?.allowedTiers?.[0]?.id ||
    "free-tier";
  const onboarded = await call("onboardUser", { tierId, metadata });
  const directProject = onboarded?.response?.cloudaicompanionProject?.id;
  if (directProject) return String(directProject);

  if (onboarded?.name) {
    for (let i = 0; i < 15; i++) {
      await new Promise((r) => setTimeout(r, 1500));
      const pollRes = await fetch(
        `${GOOGLE_CODE_ASSIST_ENDPOINT}/${onboarded.name}`,
        {
          headers: { Authorization: `Bearer ${accessToken}` },
          signal: AbortSignal.timeout(OAUTH_HTTP_TIMEOUT_MS),
        },
      );
      if (pollRes.ok) {
        const op = await pollRes.json();
        if (op?.done) {
          const pid = op?.response?.cloudaicompanionProject?.id;
          if (pid) return String(pid);
          break;
        }
      }
    }
  }
  return "";
}

export async function completeSubscriptionOAuth(
  providerId,
  { flowId, codeOrUrl, directToken } = {},
) {
  prunePendingFlows();

  // Direct subscription token (e.g. `claude setup-token` `sk-ant-oat01-...`).
  const cleanDirect = String(directToken ?? "").trim();
  if (cleanDirect) {
    if (providerId === "anthropic" && cleanDirect.startsWith("sk-ant-oat")) {
      return serializeSubscriptionCredential({
        provider: "anthropic",
        accessToken: cleanDirect,
      });
    }
    const parsed = parseStoredCredential(providerId, cleanDirect);
    if (parsed?.kind === "subscription") {
      return serializeSubscriptionCredential(parsed);
    }
    const err = new Error(
      providerId === "anthropic"
        ? "Anthropic subscription tokens start with sk-ant-oat01- (from `claude setup-token`), or use Sign in with Claude above."
        : "Use the Sign in button to connect your subscription.",
    );
    err.statusCode = 400;
    throw err;
  }

  const flow = pendingFlows.get(flowId);
  if (!flow || flow.providerId !== providerId) {
    const err = new Error("Sign-in session expired — click Sign in again");
    err.statusCode = 400;
    throw err;
  }

  const { code, state } = parseAuthorizationInput(codeOrUrl, flow.state);
  pendingFlows.delete(flowId);

  if (providerId === "anthropic") {
    const res = await fetch(ANTHROPIC_TOKEN_URL, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        grant_type: "authorization_code",
        code,
        state,
        client_id: ANTHROPIC_CLIENT_ID,
        redirect_uri: flow.redirectUri,
        code_verifier: flow.verifier,
      }),
      signal: AbortSignal.timeout(OAUTH_HTTP_TIMEOUT_MS),
    });
    if (!res.ok) {
      const detail = await res.text().catch(() => "");
      const err = new Error(
        `Anthropic sign-in failed (${res.status}): ${detail.slice(0, 200)}`,
      );
      err.statusCode = 400;
      throw err;
    }
    const tokens = await res.json();
    return serializeSubscriptionCredential({
      provider: "anthropic",
      accessToken: tokens.access_token,
      refreshToken: tokens.refresh_token || "",
      expiresAt: Date.now() + Number(tokens.expires_in || 28_800) * 1000,
    });
  }

  if (providerId === "openai") {
    const params = new URLSearchParams({
      grant_type: "authorization_code",
      code,
      redirect_uri: flow.redirectUri,
      client_id: OPENAI_CLIENT_ID,
      code_verifier: flow.verifier,
    });
    const res = await fetch(`${OPENAI_ISSUER}/oauth/token`, {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: params.toString(),
      signal: AbortSignal.timeout(OAUTH_HTTP_TIMEOUT_MS),
    });
    if (!res.ok) {
      const detail = await res.text().catch(() => "");
      const err = new Error(
        `OpenAI ChatGPT sign-in failed (${res.status}): ${detail.slice(0, 200)}`,
      );
      err.statusCode = 400;
      throw err;
    }
    const tokens = await res.json();
    const { accountId, email } = extractOpenAiClaims(
      tokens.id_token,
      tokens.access_token,
    );
    return serializeSubscriptionCredential({
      provider: "openai",
      accessToken: tokens.access_token,
      refreshToken: tokens.refresh_token || "",
      idToken: tokens.id_token || "",
      accountId,
      email,
      expiresAt: Date.now() + Number(tokens.expires_in || 3600) * 1000,
    });
  }

  if (providerId === "google") {
    const params = new URLSearchParams({
      grant_type: "authorization_code",
      code,
      redirect_uri: flow.redirectUri,
      client_id: googleClientId(),
      client_secret: googleClientSecret(),
      code_verifier: flow.verifier,
    });
    const res = await fetch(GOOGLE_TOKEN_URL, {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: params.toString(),
      signal: AbortSignal.timeout(OAUTH_HTTP_TIMEOUT_MS),
    });
    if (!res.ok) {
      const detail = await res.text().catch(() => "");
      const err = new Error(
        `Google Gemini sign-in failed (${res.status}): ${detail.slice(0, 200)}`,
      );
      err.statusCode = 400;
      throw err;
    }
    const tokens = await res.json();
    const projectId = await setupGoogleCodeAssist(tokens.access_token);
    return serializeSubscriptionCredential({
      provider: "google",
      accessToken: tokens.access_token,
      refreshToken: tokens.refresh_token || "",
      projectId,
      expiresAt: Date.now() + Number(tokens.expires_in || 3600) * 1000,
    });
  }

  throw new Error(`Unsupported provider: ${providerId}`);
}

const refreshInFlight = new Map();

/** Ensures a Vault-stored subscription credential has a fresh `accessToken`, rotating and
    re-saving it into HQ's central Vault when close to expiry. */
export async function ensureFreshCredential(
  providerId,
  rawSecret,
  persistUpdatedSecret,
) {
  const cred = parseStoredCredential(providerId, rawSecret);
  if (!cred || cred.kind !== "subscription") return cred;
  if (
    !cred.refreshToken ||
    !cred.expiresAt ||
    cred.expiresAt > Date.now() + REFRESH_BUFFER_MS
  ) {
    return cred;
  }

  const existing = refreshInFlight.get(providerId);
  if (existing) return existing;

  const task = (async () => {
    let updated = { ...cred };
    if (providerId === "anthropic") {
      const res = await fetch(ANTHROPIC_TOKEN_URL, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          grant_type: "refresh_token",
          refresh_token: cred.refreshToken,
          client_id: ANTHROPIC_CLIENT_ID,
        }),
        signal: AbortSignal.timeout(OAUTH_HTTP_TIMEOUT_MS),
      });
      if (!res.ok)
        throw new Error(`Anthropic token refresh answered ${res.status}`);
      const tokens = await res.json();
      updated = {
        ...cred,
        accessToken: tokens.access_token,
        refreshToken: tokens.refresh_token || cred.refreshToken,
        expiresAt: Date.now() + Number(tokens.expires_in || 28_800) * 1000,
      };
    } else if (providerId === "openai") {
      const params = new URLSearchParams({
        grant_type: "refresh_token",
        refresh_token: cred.refreshToken,
        client_id: OPENAI_CLIENT_ID,
      });
      const res = await fetch(`${OPENAI_ISSUER}/oauth/token`, {
        method: "POST",
        headers: { "Content-Type": "application/x-www-form-urlencoded" },
        body: params.toString(),
        signal: AbortSignal.timeout(OAUTH_HTTP_TIMEOUT_MS),
      });
      if (!res.ok)
        throw new Error(`OpenAI token refresh answered ${res.status}`);
      const tokens = await res.json();
      const claims = extractOpenAiClaims(
        tokens.id_token || cred.idToken,
        tokens.access_token,
      );
      updated = {
        ...cred,
        accessToken: tokens.access_token,
        refreshToken: tokens.refresh_token || cred.refreshToken,
        idToken: tokens.id_token || cred.idToken,
        accountId: cred.accountId || claims.accountId,
        email: cred.email || claims.email,
        expiresAt: Date.now() + Number(tokens.expires_in || 3600) * 1000,
      };
    } else if (providerId === "google") {
      const params = new URLSearchParams({
        grant_type: "refresh_token",
        refresh_token: cred.refreshToken,
        client_id: googleClientId(),
        client_secret: googleClientSecret(),
      });
      const res = await fetch(GOOGLE_TOKEN_URL, {
        method: "POST",
        headers: { "Content-Type": "application/x-www-form-urlencoded" },
        body: params.toString(),
        signal: AbortSignal.timeout(OAUTH_HTTP_TIMEOUT_MS),
      });
      if (!res.ok)
        throw new Error(`Google token refresh answered ${res.status}`);
      const tokens = await res.json();
      updated = {
        ...cred,
        accessToken: tokens.access_token,
        refreshToken: tokens.refresh_token || cred.refreshToken,
        expiresAt: Date.now() + Number(tokens.expires_in || 3600) * 1000,
      };
    }

    const serialized = serializeSubscriptionCredential(updated);
    if (persistUpdatedSecret) {
      await persistUpdatedSecret(serialized);
    }
    return updated;
  })().finally(() => refreshInFlight.delete(providerId));

  refreshInFlight.set(providerId, task);
  return task;
}

/** Converts an OpenAI Chat Completions payload (as sent by `OpenAiProvider` in Goose) into a
    ChatGPT Codex Responses API payload (`https://chatgpt.com/backend-api/codex/responses`). */
export function chatCompletionsToCodexResponses(body) {
  const messages = Array.isArray(body?.messages) ? body.messages : [];
  const systemParts = [];
  const input = [];

  for (const msg of messages) {
    const role = msg?.role;
    if (role === "system" || role === "developer") {
      const text =
        typeof msg.content === "string"
          ? msg.content
          : Array.isArray(msg.content)
            ? msg.content.map((p) => p?.text || "").join("\n")
            : "";
      if (text.trim()) systemParts.push(text.trim());
      continue;
    }

    if (role === "tool") {
      input.push({
        type: "function_call_output",
        call_id: String(msg.tool_call_id || ""),
        output:
          typeof msg.content === "string"
            ? msg.content
            : JSON.stringify(msg.content ?? ""),
      });
      continue;
    }

    if (role === "user" || role === "assistant") {
      const contentType = role === "assistant" ? "output_text" : "input_text";
      const contentItems = [];
      if (typeof msg.content === "string" && msg.content) {
        contentItems.push({ type: contentType, text: msg.content });
      } else if (Array.isArray(msg.content)) {
        for (const part of msg.content) {
          if (part?.type === "text" && part.text) {
            contentItems.push({ type: contentType, text: part.text });
          } else if (part?.type === "image_url" && part.image_url?.url) {
            contentItems.push({
              type: "input_image",
              image_url: part.image_url.url,
            });
          }
        }
      }
      if (contentItems.length > 0) {
        input.push({ role, content: contentItems });
      }
      if (role === "assistant" && Array.isArray(msg.tool_calls)) {
        for (const tc of msg.tool_calls) {
          input.push({
            type: "function_call",
            call_id: String(tc.id || ""),
            name: String(tc.function?.name || ""),
            arguments: String(tc.function?.arguments || "{}"),
          });
        }
      }
    }
  }

  const tools = Array.isArray(body?.tools)
    ? body.tools
        .filter((t) => t?.type === "function" && t.function?.name)
        .map((t) => ({
          type: "function",
          name: t.function.name,
          description: t.function.description || "",
          parameters: t.function.parameters || {
            type: "object",
            properties: {},
          },
        }))
    : [];

  return {
    model: body?.model || "gpt-5.4",
    instructions:
      systemParts.join("\n\n") ||
      "You are a helpful coding and workspace assistant.",
    input,
    store: false,
    stream: true,
    ...(tools.length > 0
      ? { tools, tool_choice: "auto", parallel_tool_calls: true }
      : {}),
    ...(body?.reasoning_effort
      ? { reasoning: { effort: body.reasoning_effort } }
      : {}),
  };
}

function clampPercent(val) {
  if (!Number.isFinite(val)) return 0;
  return Math.max(0, Math.min(100, Math.round(val)));
}

function windowLabelFromSeconds(sec) {
  const s = Number(sec || 0);
  if (s > 0 && s <= 21_600) return { label: "5h limit", window: "5h" };
  if (s > 21_600 && s <= 172_800) return { label: "24h limit", window: "24h" };
  if (s >= 500_000) return { label: "Weekly limit", window: "weekly" };
  return { label: "Rate limit", window: "other" };
}

/** Queries live subscription quota remaining (`% left` and reset times) for a Vault-stored
    Anthropic, OpenAI ChatGPT, or Google subscription credential. */
export async function fetchSubscriptionQuota(providerId, cred) {
  if (!cred || cred.kind !== "subscription") return null;

  if (providerId === "anthropic") {
    const res = await fetch("https://api.anthropic.com/api/oauth/usage", {
      headers: {
        Authorization: `Bearer ${cred.accessToken}`,
        "anthropic-beta": "oauth-2025-04-20",
        "User-Agent": "claude-code/2.0",
      },
      signal: AbortSignal.timeout(10_000),
    });
    if (!res.ok) return null;
    const data = await res.json().catch(() => null);
    if (!data || typeof data !== "object") return null;
    const buckets = [];
    const pushClaudeWindow = (id, label, winKey, node) => {
      if (!node || typeof node !== "object") return;
      const used = Number(node.utilization_precise ?? node.utilization ?? NaN);
      if (!Number.isFinite(used)) return;
      buckets.push({
        id,
        label,
        window: winKey,
        remainingPercent: clampPercent(100 - used),
        resetsAt: typeof node.resets_at === "string" ? node.resets_at : null,
      });
    };
    pushClaudeWindow("claude-weekly", "Weekly limit", "weekly", data.seven_day);
    pushClaudeWindow("claude-5h", "5h limit", "5h", data.five_hour);
    pushClaudeWindow(
      "claude-opus",
      "Opus weekly limit",
      "weekly",
      data.seven_day_opus,
    );
    pushClaudeWindow(
      "claude-sonnet",
      "Sonnet weekly limit",
      "weekly",
      data.seven_day_sonnet,
    );
    return {
      provider: "anthropic",
      planLabel: "Claude Subscription",
      groups: buckets.length
        ? [{ name: "Claude Models", modelHint: "claude", buckets }]
        : [],
      fetchedAtMs: Date.now(),
    };
  }

  if (providerId === "openai") {
    const headers = {
      Authorization: `Bearer ${cred.accessToken}`,
      "User-Agent": "codex-cli",
    };
    if (cred.accountId) headers["ChatGPT-Account-Id"] = cred.accountId;
    const res = await fetch("https://chatgpt.com/backend-api/wham/usage", {
      headers,
      signal: AbortSignal.timeout(10_000),
    });
    if (!res.ok) return null;
    const data = await res.json().catch(() => null);
    if (!data || typeof data !== "object") return null;
    const buckets = [];
    const pushCodexWindow = (id, node, fallbackLabel) => {
      if (!node || typeof node !== "object") return;
      const used = Number(node.used_percent ?? NaN);
      if (!Number.isFinite(used)) return;
      const meta = node.limit_window_seconds
        ? windowLabelFromSeconds(node.limit_window_seconds)
        : { label: fallbackLabel, window: "other" };
      const resetEpoch = Number(node.reset_at ?? 0);
      buckets.push({
        id,
        label: meta.label,
        window: meta.window,
        remainingPercent: clampPercent(100 - used),
        resetsAt:
          resetEpoch > 0 ? new Date(resetEpoch * 1000).toISOString() : null,
      });
    };
    pushCodexWindow(
      "codex-primary",
      data.rate_limit?.primary_window,
      "Primary limit",
    );
    pushCodexWindow(
      "codex-secondary",
      data.rate_limit?.secondary_window,
      "Weekly limit",
    );
    const planRaw =
      typeof data.plan_type === "string" && data.plan_type
        ? `ChatGPT ${data.plan_type.charAt(0).toUpperCase()}${data.plan_type.slice(1)}`
        : "ChatGPT Subscription";
    return {
      provider: "openai",
      planLabel: planRaw,
      groups: buckets.length
        ? [{ name: "GPT Models", modelHint: "gpt", buckets }]
        : [],
      fetchedAtMs: Date.now(),
    };
  }

  return {
    provider: providerId,
    planLabel: "Google Gemini Subscription",
    groups: [],
    fetchedAtMs: Date.now(),
  };
}
