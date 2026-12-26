import { keyFetch } from "../services/keyFetch.mjs";
import { PROVIDERS, isKeyRefused, providerById } from "./providers.mjs";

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
    const detail = await upstream.text().catch(() => "");
    if (isKeyRefused(upstream.status, detail)) {
      catalog.recheck(provider.id).catch(() => {});
    }
    res.writeHead(upstream.status, {
      "Content-Type":
        upstream.headers.get("content-type") || "application/json",
    });
    res.end(
      detail ||
        JSON.stringify({
          error: {
            message: `${provider.label} answered ${upstream.status}. Check the company AI connection in Apps.`,
          },
        }),
    );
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
      }
    } catch {
      // Ignore unparseable body.
    }
  }
  res.end();

  if (
    inputTokens > 0 ||
    outputTokens > 0 ||
    cacheRead > 0 ||
    cacheWritten > 0
  ) {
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
      .catch((err) => console.error("[coding-proxy]", err.message));
  }
}

/**
 * Company-wide LLM gateway for Bolster HQ's built-in coding harness (`bolster-hq`).
 *
 * Teammates authenticate with their existing `@bolsterbuilt.com` HQ session token; the
 * server injects the company's vaulted Anthropic, OpenAI, or Google Gemini API key so raw
 * provider keys never leave the server and every coding turn is tracked in `ai_usage_log`.
 */
export async function handleCodingAiProxy({
  req,
  res,
  pathname,
  query,
  resolveUserId,
  catalog,
  vault,
  modelGateway,
  sendJson,
}) {
  if (pathname !== PREFIX && !pathname.startsWith(`${PREFIX}/`)) return false;

  const token = extractCodingProxyToken(req, query);
  const userId = await resolveUserId(token);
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
    if (fromEnv) return { provider, apiKey: fromEnv };
    const found = await vault.findSecretByProviderInternal(provider.id);
    return found?.secret ? { provider, apiKey: found.secret } : null;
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
    // Check env keys too before the first daily catalog refresh finishes.
    if (models.length === 0) {
      for (const def of PROVIDERS) {
        if (await findProviderKey(def.id)) {
          models.push(def.standard.id);
        }
      }
    }
    sendJson(res, 200, {
      defaultModel: models[0] ?? null,
      models,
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
    const rawBody = req.method === "GET" ? undefined : await readRawBody(req);
    let requestedModel = "";
    if (rawBody?.length) {
      try {
        requestedModel = JSON.parse(rawBody.toString("utf8"))?.model ?? "";
      } catch {
        // Forward verbatim.
      }
    }
    const headers = {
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

  // 3. OpenAI Chat Completions / Responses / Models pass-through (`/api/v1/ai/coding/openai/...`).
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
    let requestedModel = "";
    if (rawBody?.length) {
      try {
        requestedModel = JSON.parse(rawBody.toString("utf8"))?.model ?? "";
      } catch {
        // Forward verbatim.
      }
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

  // 4. Google Gemini pass-through (`/api/v1/ai/coding/google/...`).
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
    const forwardParams = new URLSearchParams(query);
    forwardParams.set("key", creds.apiKey);
    const rawBody = req.method === "GET" ? undefined : await readRawBody(req);
    const modelMatch = /models\/([^/:?]+)/.exec(subPath);
    const requestedModel = modelMatch ? decodeURIComponent(modelMatch[1]) : "";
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
