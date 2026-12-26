import crypto from "node:crypto";
import { keyFetch } from "../services/keyFetch.mjs";
import { VAULT_OWNERS } from "../services/vaultService.mjs";
import { PROVIDERS, isKeyRefused, providerById } from "./providers.mjs";
import {
  chatCompletionsToCodexResponses,
  ensureFreshCredential,
  fetchSubscriptionQuota,
  GOOGLE_CODE_ASSIST_ENDPOINT,
  isSubscriptionSecret,
  mergeAnthropicBeta,
  OPENAI_CODEX_ENDPOINT,
  parseStoredCredential,
  serializeSubscriptionCredential,
  withClaudeSubscriptionSystem,
} from "./subscriptions.mjs";

const PREFIX = "/api/v1/ai/coding";

/** Reads raw request bytes (capped at 35 MB so screenshots and tool histories pass cleanly). */
async function readRawBody(req, maxBytes = 35 * 1024 * 1024) {
  const chunks = [];
  let total = 0;
  for await (const chunk of req) {
    total += chunk.length;
    if (total > maxBytes) {
      const err = new Error("Request body exceeds 35 MB limit");
      err.statusCode = 413;
      throw err;
    }
    chunks.push(chunk);
  }
  return Buffer.concat(chunks);
}

/** Extracts the HQ session token from Bearer header, `x-api-key`, `x-goog-api-key`, or `?key=`. */
export function extractCodingProxyToken(req, query) {
  const auth = req.headers.authorization ?? "";
  if (/^Bearer\s+/i.test(auth)) return auth.replace(/^Bearer\s+/i, "").trim();
  const xApiKey = req.headers["x-api-key"];
  if (typeof xApiKey === "string" && xApiKey.trim()) return xApiKey.trim();
  const xGoogKey = req.headers["x-goog-api-key"];
  if (typeof xGoogKey === "string" && xGoogKey.trim()) return xGoogKey.trim();
  const queryKey = query?.get?.("key");
  if (typeof queryKey === "string" && queryKey.trim()) return queryKey.trim();
  return "";
}

async function sendUpstreamError(upstream, res, provider, catalog) {
  const detail = await upstream.text().catch(() => "");
  if (isKeyRefused(upstream.status, detail)) {
    catalog.recheck(provider.id).catch(() => {});
  }
  res.writeHead(upstream.status, {
    "Content-Type": upstream.headers.get("content-type") || "application/json",
  });
  res.end(
    detail ||
      JSON.stringify({
        error: {
          message: `${provider.label} answered ${upstream.status}. Check the company AI connection in Apps.`,
        },
      }),
  );
}

/** Translates a ChatGPT Codex Responses SSE stream (`chatgpt.com/backend-api/codex/responses`)
    into OpenAI Chat Completions SSE chunks (`choices[0].delta`) so Goose's native
    `OpenAiProvider` handles text, tool calls, and token usage transparently. */
async function streamCodexResponsesAsChatCompletions({
  upstream,
  res,
  provider,
  requestedModel,
  userId,
  modelGateway,
  catalog,
}) {
  if (!upstream.ok || !upstream.body) {
    await sendUpstreamError(upstream, res, provider, catalog);
    return;
  }

  res.writeHead(200, {
    "Content-Type": "text/event-stream",
    "Cache-Control": "no-cache",
    Connection: "keep-alive",
  });

  const chatId = `chatcmpl-${crypto.randomBytes(8).toString("hex")}`;
  const created = Math.floor(Date.now() / 1000);
  const model = requestedModel || "gpt-5.4";
  const writeChunk = (choice, usage = undefined) => {
    const chunk = {
      id: chatId,
      object: "chat.completion.chunk",
      created,
      model,
      choices: [{ index: 0, ...choice }],
      ...(usage ? { usage } : {}),
    };
    res.write(`data: ${JSON.stringify(chunk)}\n\n`);
  };

  const decoder = new TextDecoder();
  let buffer = "";
  let inputTokens = 0;
  let outputTokens = 0;
  let cacheRead = 0;
  let toolIndex = 0;
  let sawToolCalls = false;

  const handleEvent = (raw) => {
    if (!raw || raw === "[DONE]") return;
    let evt;
    try {
      evt = JSON.parse(raw);
    } catch {
      return;
    }
    if (evt.type === "response.output_text.delta" && evt.delta) {
      writeChunk({ delta: { content: evt.delta }, finish_reason: null });
    } else if (
      evt.type === "response.output_item.done" &&
      evt.item?.type === "function_call"
    ) {
      sawToolCalls = true;
      writeChunk({
        delta: {
          tool_calls: [
            {
              index: toolIndex++,
              id: evt.item.call_id || `call_${toolIndex}`,
              type: "function",
              function: {
                name: evt.item.name || "",
                arguments: evt.item.arguments || "{}",
              },
            },
          ],
        },
        finish_reason: null,
      });
    } else if (evt.type === "response.completed") {
      const usage = evt.response?.usage;
      if (usage) {
        cacheRead = Number(usage.input_tokens_details?.cached_tokens ?? 0);
        inputTokens = Math.max(0, Number(usage.input_tokens ?? 0) - cacheRead);
        outputTokens = Number(usage.output_tokens ?? 0);
      }
      writeChunk(
        {
          delta: {},
          finish_reason: sawToolCalls ? "tool_calls" : "stop",
        },
        {
          prompt_tokens: inputTokens + cacheRead,
          completion_tokens: outputTokens,
          total_tokens: inputTokens + cacheRead + outputTokens,
        },
      );
    }
  };

  for await (const chunk of upstream.body) {
    const lines = (buffer + decoder.decode(chunk, { stream: true })).split(
      /\r?\n/,
    );
    buffer = lines.pop() ?? "";
    for (const line of lines) {
      if (line.startsWith("data:")) handleEvent(line.slice(5).trim());
    }
  }
  if (buffer.startsWith("data:")) handleEvent(buffer.slice(5).trim());
  res.write("data: [DONE]\n\n");
  res.end();

  if (inputTokens > 0 || outputTokens > 0) {
    await modelGateway
      .logUsage({
        provider: provider.id,
        model,
        agentId: "bolster-hq",
        userId,
        inputTokens,
        outputTokens,
        cacheRead,
      })
      .catch(() => {});
  }
}

/** Unwraps Google Code Assist `{"response": ...}` SSE / JSON payloads so Goose's native
    `GoogleProvider` parses Gemini subscription streams identically to AI Studio streams. */
async function streamGoogleCodeAssist({
  upstream,
  res,
  provider,
  requestedModel,
  userId,
  modelGateway,
  catalog,
}) {
  if (!upstream.ok || !upstream.body) {
    await sendUpstreamError(upstream, res, provider, catalog);
    return;
  }

  const contentType =
    upstream.headers.get("content-type") || "application/json";
  const isEventStream = contentType.includes("text/event-stream");
  res.writeHead(upstream.status, {
    "Content-Type": contentType,
    "Cache-Control": "no-cache",
    ...(isEventStream ? { Connection: "keep-alive" } : {}),
  });

  const decoder = new TextDecoder();
  let buffer = "";
  let inputTokens = 0;
  let outputTokens = 0;
  let cacheRead = 0;

  const unwrapJson = (raw) => {
    try {
      const parsed = JSON.parse(raw);
      const inner = parsed?.response ?? parsed;
      const part = provider.read(inner);
      if (part.inputTokens) inputTokens = Number(part.inputTokens);
      if (part.outputTokens) outputTokens = Number(part.outputTokens);
      if (part.cacheRead) cacheRead = Number(part.cacheRead);
      return JSON.stringify(inner);
    } catch {
      return raw;
    }
  };

  if (isEventStream) {
    for await (const chunk of upstream.body) {
      const lines = (buffer + decoder.decode(chunk, { stream: true })).split(
        /\r?\n/,
      );
      buffer = lines.pop() ?? "";
      for (const line of lines) {
        if (line.startsWith("data:")) {
          const payload = line.slice(5).trim();
          res.write(`data: ${unwrapJson(payload)}\n`);
        } else {
          res.write(`${line}\n`);
        }
      }
    }
    if (buffer) {
      if (buffer.startsWith("data:")) {
        res.write(`data: ${unwrapJson(buffer.slice(5).trim())}\n`);
      } else {
        res.write(buffer);
      }
    }
  } else {
    for await (const chunk of upstream.body) {
      buffer += decoder.decode(chunk, { stream: true });
    }
    res.write(unwrapJson(buffer));
  }
  res.end();

  if (inputTokens > 0 || outputTokens > 0) {
    await modelGateway
      .logUsage({
        provider: provider.id,
        model: requestedModel || provider.standard.id,
        agentId: "bolster-hq",
        userId,
        inputTokens,
        outputTokens,
        cacheRead,
      })
      .catch(() => {});
  }
}

/** Streams the upstream LLM HTTP response straight to `res` and logs token usage to `ai_usage_log`. */
async function streamAndLogUsage({
  upstream,
  res,
  provider,
  requestedModel,
  userId,
  modelGateway,
  catalog,
}) {
  if (!upstream.ok || !upstream.body) {
    await sendUpstreamError(upstream, res, provider, catalog);
    return;
  }

  const contentType =
    upstream.headers.get("content-type") || "application/json";
  const isEventStream = contentType.includes("text/event-stream");
  res.writeHead(upstream.status, {
    "Content-Type": contentType,
    "Cache-Control": "no-cache",
    ...(isEventStream ? { Connection: "keep-alive" } : {}),
  });

  const decoder = new TextDecoder();
  let buffer = "";
  let inputTokens = 0;
  let outputTokens = 0;
  let cacheRead = 0;
  let cacheWritten = 0;
  let searches = 0;

  const inspectEvent = (data) => {
    try {
      const parsed = JSON.parse(data);
      const part = provider.read(parsed);
      if (part.inputTokens) inputTokens = Number(part.inputTokens);
      if (part.outputTokens) outputTokens = Number(part.outputTokens);
      if (part.cacheRead) cacheRead = Number(part.cacheRead);
      if (part.cacheWritten) cacheWritten = Number(part.cacheWritten);
      if (part.searches) searches = Number(part.searches);
    } catch {
      // Non-JSON keepalive or final [DONE] marker.
    }
  };

  for await (const chunk of upstream.body) {
    res.write(chunk);
    if (isEventStream) {
      const lines = (buffer + decoder.decode(chunk, { stream: true })).split(
        /\r?\n/,
      );
      buffer = lines.pop() ?? "";
      for (const line of lines) {
        if (line.startsWith("data:")) inspectEvent(line.slice(5).trim());
      }
    } else {
      buffer += decoder.decode(chunk, { stream: true });
    }
  }
  if (!isEventStream && buffer.trim()) {
    try {
      const parsed = JSON.parse(buffer);
      const usage = parsed.usage ?? parsed.usageMetadata;
      if (usage) {
        inputTokens = Number(
          usage.input_tokens ??
            usage.prompt_tokens ??
            usage.promptTokenCount ??
            0,
        );
        outputTokens = Number(
          usage.output_tokens ??
            usage.completion_tokens ??
            usage.candidatesTokenCount ??
            0,
        );
        cacheRead = Number(
          usage.cache_read_input_tokens ??
            usage.prompt_tokens_details?.cached_tokens ??
            usage.cachedContentTokenCount ??
            0,
        );
        cacheWritten = Number(usage.cache_creation_input_tokens ?? 0);
      }
    } catch {
      // Ignore non-JSON body.
    }
  }
  res.end();

  if (inputTokens > 0 || outputTokens > 0) {
    await modelGateway
      .logUsage({
        provider: provider.id,
        model: requestedModel || provider.standard.id,
        agentId: "bolster-hq",
        userId,
        inputTokens,
        outputTokens,
        cacheRead,
        cacheWritten,
        searches,
      })
      .catch(() => {});
  }
}

/**
 * Company-wide LLM proxy for the built-in `Bolster HQ` coding harness (`bolster-hq`).
 *
 * Authenticates the user's HQ session token and routes model calls using EITHER a
 * Vault-stored company subscription OAuth token (auto-refreshed centrally in the Vault)
 * OR a Vault-stored / server API key.
 */
export async function handleCodingAiProxy({
  req,
  res,
  pathname,
  query,
  resolveUserId,
  verifySessionToken,
  vault,
  catalog,
  modelGateway,
  sendJson,
}) {
  if (!pathname.startsWith(PREFIX)) return false;

  const verify = resolveUserId ?? verifySessionToken;
  const sessionToken = extractCodingProxyToken(req, query);
  const userId = verify ? await verify(sessionToken) : null;
  if (!userId) {
    sendJson(res, 401, {
      error: { message: "Sign in to Bolster HQ first." },
    });
    return true;
  }

  const findProviderKey = async (providerId) => {
    const provider = providerById(providerId);
    if (!provider) return null;
    const fromEnv = provider.envKeys
      .map((name) => process.env[name]?.trim())
      .find(Boolean);
    if (fromEnv) {
      return {
        provider,
        apiKey: fromEnv,
        cred: parseStoredCredential(providerId, fromEnv),
      };
    }
    const found = await vault.findSecretByProviderInternal(provider.id);
    if (!found?.secret) return null;
    let rawSecret = found.secret;
    if (isSubscriptionSecret(provider.id, rawSecret)) {
      try {
        const refreshed = await ensureFreshCredential(
          provider.id,
          rawSecret,
          async (updatedSecret) => {
            await vault.ownedBy(VAULT_OWNERS.accounts).setSecret({
              handle:
                found.handle ||
                `vault://${VAULT_OWNERS.accounts}${provider.id}`,
              label: found.label || `${provider.label} subscription`,
              provider: provider.id,
              secretValue: updatedSecret,
              actorId: found.createdBy || userId,
            });
          },
        );
        if (refreshed?.kind === "subscription") {
          rawSecret = serializeSubscriptionCredential(refreshed);
        }
      } catch (err) {
        console.warn(`[codingProxy] ${provider.id} refresh:`, err.message);
      }
    }
    return {
      provider,
      apiKey: rawSecret,
      cred: parseStoredCredential(provider.id, rawSecret),
    };
  };

  // 1. Live company-wide model list for the built-in Bolster HQ coding harness.
  if (pathname === `${PREFIX}/models` && req.method === "GET") {
    const described = await catalog.describe([]);
    const connected = described.providers.filter((p) => p.connected);
    const models = [];
    for (const p of connected) {
      if (Array.isArray(p.models) && p.models.length > 0) {
        for (const m of p.models) {
          if (m?.id && !models.includes(m.id)) models.push(m.id);
        }
      } else {
        const def = providerById(p.id);
        if (def?.standard?.id && !models.includes(def.standard.id)) {
          models.push(def.standard.id);
        }
      }
    }
    if (models.length === 0) {
      for (const def of PROVIDERS) {
        const creds = await findProviderKey(def.id);
        if (creds) {
          const listed = await def.list(creds.apiKey).catch(() => []);
          if (listed.length > 0) {
            for (const m of listed) {
              if (m?.id && !models.includes(m.id)) models.push(m.id);
            }
          } else {
            models.push(def.standard.id);
          }
        }
      }
    }
    sendJson(res, 200, {
      defaultModel: models[0] ?? null,
      models,
    });
    return true;
  }

  // 1b. Live company subscription quota status (`% left` and reset times) so Bolster HQ shows
  // real subscription limits instead of estimated token cents whenever a subscription is active.
  if (pathname === `${PREFIX}/subscriptions/usage` && req.method === "GET") {
    const entries = await Promise.all(
      ["anthropic", "openai", "google"].map(async (id) => {
        const creds = await findProviderKey(id).catch(() => null);
        if (!creds)
          return [id, { connected: false, isSubscription: false, usage: null }];
        const isSub = creds.cred?.kind === "subscription";
        const usage = isSub
          ? await fetchSubscriptionQuota(id, creds.cred).catch(() => null)
          : null;
        return [
          id,
          {
            connected: true,
            isSubscription: isSub,
            usage,
          },
        ];
      }),
    );
    sendJson(res, 200, {
      providers: Object.fromEntries(entries),
    });
    return true;
  }

  // 2. Anthropic Messages & Models pass-through (`/api/v1/ai/coding/anthropic/v1/...`).
  const anthropicPrefix = `${PREFIX}/anthropic/`;
  if (pathname.startsWith(anthropicPrefix)) {
    const creds = await findProviderKey("anthropic");
    if (!creds) {
      sendJson(res, 503, {
        error: {
          message:
            "Anthropic is not connected in Bolster HQ yet. Connect it once under Apps -> Anthropic.",
        },
      });
      return true;
    }
    const subPath = pathname.slice(anthropicPrefix.length);
    let rawBody = req.method === "GET" ? undefined : await readRawBody(req);
    let requestedModel = "";
    const isSub = creds.cred?.kind === "subscription";
    if (rawBody?.length) {
      try {
        const parsed = JSON.parse(rawBody.toString("utf8"));
        requestedModel = parsed?.model ?? "";
        if (isSub && subPath.startsWith("v1/messages")) {
          parsed.system = withClaudeSubscriptionSystem(parsed.system);
          rawBody = Buffer.from(JSON.stringify(parsed), "utf8");
        }
      } catch {
        // Forward verbatim.
      }
    }
    const headers = isSub
      ? {
          Authorization: `Bearer ${creds.cred.accessToken}`,
          "anthropic-version": req.headers["anthropic-version"] || "2023-06-01",
          "anthropic-beta": mergeAnthropicBeta(req.headers["anthropic-beta"]),
          ...(req.headers["content-type"]
            ? { "Content-Type": req.headers["content-type"] }
            : {}),
        }
      : {
          "x-api-key": creds.apiKey,
          "anthropic-version": req.headers["anthropic-version"] || "2023-06-01",
          ...(req.headers["anthropic-beta"]
            ? { "anthropic-beta": req.headers["anthropic-beta"] }
            : {}),
          ...(req.headers["content-type"]
            ? { "Content-Type": req.headers["content-type"] }
            : {}),
        };
    const upstream = await keyFetch(
      creds.provider.label,
      `https://api.anthropic.com/${subPath}`,
      {
        method: req.method,
        headers,
        body: rawBody,
      },
    );
    await streamAndLogUsage({
      upstream,
      res,
      provider: creds.provider,
      requestedModel,
      userId,
      modelGateway,
      catalog,
    });
    return true;
  }

  // 3. OpenAI Chat Completions / Codex Subscription pass-through (`/api/v1/ai/coding/openai/...`).
  const openaiPrefix = `${PREFIX}/openai/`;
  if (pathname.startsWith(openaiPrefix)) {
    const creds = await findProviderKey("openai");
    if (!creds) {
      sendJson(res, 503, {
        error: {
          message:
            "OpenAI is not connected in Bolster HQ yet. Connect it once under Apps -> OpenAI.",
        },
      });
      return true;
    }
    const subPath = pathname.slice(openaiPrefix.length);
    const rawBody = req.method === "GET" ? undefined : await readRawBody(req);
    let parsedBody = null;
    let requestedModel = "";
    if (rawBody?.length) {
      try {
        parsedBody = JSON.parse(rawBody.toString("utf8"));
        requestedModel = parsedBody?.model ?? "";
      } catch {
        // Forward verbatim.
      }
    }

    if (creds.cred?.kind === "subscription") {
      const codexPayload = chatCompletionsToCodexResponses(parsedBody || {});
      const upstream = await keyFetch(
        creds.provider.label,
        `${OPENAI_CODEX_ENDPOINT}/responses`,
        {
          method: "POST",
          headers: {
            Authorization: `Bearer ${creds.cred.accessToken}`,
            "Content-Type": "application/json",
            ...(creds.cred.accountId
              ? { "chatgpt-account-id": creds.cred.accountId }
              : {}),
          },
          body: JSON.stringify(codexPayload),
        },
      );
      await streamCodexResponsesAsChatCompletions({
        upstream,
        res,
        provider: creds.provider,
        requestedModel,
        userId,
        modelGateway,
        catalog,
      });
      return true;
    }

    const headers = {
      Authorization: `Bearer ${creds.apiKey}`,
      ...(req.headers["content-type"]
        ? { "Content-Type": req.headers["content-type"] }
        : {}),
    };
    const upstream = await keyFetch(
      creds.provider.label,
      `https://api.openai.com/${subPath}`,
      {
        method: req.method,
        headers,
        body: rawBody,
      },
    );
    await streamAndLogUsage({
      upstream,
      res,
      provider: creds.provider,
      requestedModel,
      userId,
      modelGateway,
      catalog,
    });
    return true;
  }

  // 4. Google Gemini / Code Assist Subscription pass-through (`/api/v1/ai/coding/google/...`).
  const googlePrefix = `${PREFIX}/google/`;
  if (pathname.startsWith(googlePrefix)) {
    const creds = await findProviderKey("google");
    if (!creds) {
      sendJson(res, 503, {
        error: {
          message:
            "Google Gemini is not connected in Bolster HQ yet. Connect it once under Apps -> Google Gemini.",
        },
      });
      return true;
    }
    const subPath = pathname.slice(googlePrefix.length);
    const rawBody = req.method === "GET" ? undefined : await readRawBody(req);
    const modelMatch = /models\/([^/:?]+)/.exec(subPath);
    const requestedModel = modelMatch ? decodeURIComponent(modelMatch[1]) : "";

    if (creds.cred?.kind === "subscription") {
      const isStream = subPath.includes("streamGenerateContent");
      const action = isStream ? "streamGenerateContent" : "generateContent";
      let innerRequest = {};
      if (rawBody?.length) {
        try {
          innerRequest = JSON.parse(rawBody.toString("utf8"));
        } catch {
          innerRequest = {};
        }
      }
      const wrapped = {
        model: requestedModel || "gemini-2.5-pro",
        project: creds.cred.projectId || "",
        request: innerRequest,
      };
      const upstream = await keyFetch(
        creds.provider.label,
        `${GOOGLE_CODE_ASSIST_ENDPOINT}:${action}${isStream ? "?alt=sse" : ""}`,
        {
          method: "POST",
          headers: {
            Authorization: `Bearer ${creds.cred.accessToken}`,
            "Content-Type": "application/json",
          },
          body: JSON.stringify(wrapped),
        },
      );
      await streamGoogleCodeAssist({
        upstream,
        res,
        provider: creds.provider,
        requestedModel,
        userId,
        modelGateway,
        catalog,
      });
      return true;
    }

    const forwardParams = new URLSearchParams(query);
    forwardParams.set("key", creds.apiKey);
    const headers = {
      ...(req.headers["content-type"]
        ? { "Content-Type": req.headers["content-type"] }
        : {}),
    };
    const upstream = await keyFetch(
      creds.provider.label,
      `https://generativelanguage.googleapis.com/${subPath}?${forwardParams.toString()}`,
      {
        method: req.method,
        headers,
        body: rawBody,
      },
    );
    await streamAndLogUsage({
      upstream,
      res,
      provider: creds.provider,
      requestedModel,
      userId,
      modelGateway,
      catalog,
    });
    return true;
  }

  sendJson(res, 404, { error: { message: "Unknown coding AI route" } });
  return true;
}
