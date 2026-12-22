import crypto from "node:crypto";

const MODEL_PRICING_PER_1M = {
  "claude-opus-5-6": { input: 4.0, output: 20.0 },
  "gpt-4o": { input: 2.5, output: 10.0 },
  "gpt-4o-mini": { input: 0.15, output: 0.6 },
  "gemini-2.5-pro": { input: 1.25, output: 10.0 },
  "gemini-2.5-flash": { input: 0.15, output: 0.6 },
};

/* The default used to be claude-sonnet-4-20250514. Anthropic retired it on
   June 15, 2026, after which every Claude call from HQ failed. */
const DEFAULT_CLAUDE_MODEL = "claude-opus-5-6";
/* This model always thinks first, and its thinking counts toward max_tokens.
   Without room for it a short limit would end the call before any answer. */
const THINKING_ROOM = 8_000;

function requestClaude({
  apiKey,
  model,
  systemPrompt,
  prompt,
  maxTokens,
  effort,
  stream,
}) {
  const headers = {
    "Content-Type": "application/json",
    "x-api-key": apiKey,
    "anthropic-version": "2023-06-01",
  };
  const body = {
    model,
    max_tokens: maxTokens,
    system: systemPrompt || undefined,
    messages: [{ role: "user", content: prompt }],
    ...(stream ? { stream: true } : {}),
  };
  // Other models do not all accept these, so a requested model goes as asked.
  if (model === DEFAULT_CLAUDE_MODEL) {
    body.max_tokens += THINKING_ROOM;
    body.output_config = { effort };
    // Another Claude model answers when safety checks decline by mistake.
    headers["anthropic-beta"] = "server-side-fallback-2026-07-01";
    body.fallbacks = "default";
  }
  return fetch("https://api.anthropic.com/v1/messages", {
    method: "POST",
    headers,
    body: JSON.stringify(body),
  });
}

const DECLINED = "The model declined to answer this request.";

function estimateCostUsd(model, inputTokens, outputTokens) {
  const rate = MODEL_PRICING_PER_1M[model] || { input: 1.0, output: 4.0 };
  return Number(
    (
      (inputTokens / 1_000_000) * rate.input +
      (outputTokens / 1_000_000) * rate.output
    ).toFixed(6),
  );
}

/**
 * Multi-Subscription Model & Media Gateway.
 *
 * Routes text completions to Anthropic Claude, OpenAI, or Google Gemini, and
 * media synthesis to ElevenLabs (audio -> brain-blob://) using Zero-Context Vault secrets.
 */
export class ModelGatewayService {
  constructor(db, vault, blobStore) {
    this.db = db;
    this.vault = vault;
    this.blobStore = blobStore;
  }

  async resolveProviderKey(preferredProvider) {
    const order = preferredProvider
      ? [preferredProvider, "anthropic", "openai", "google"]
      : ["anthropic", "openai", "google"];

    for (const provider of [...new Set(order)]) {
      const envMap = {
        anthropic: process.env.ANTHROPIC_API_KEY,
        openai: process.env.OPENAI_API_KEY,
        google: process.env.GEMINI_API_KEY || process.env.GOOGLE_API_KEY,
        elevenlabs: process.env.ELEVENLABS_API_KEY,
      };
      if (envMap[provider]?.trim()) {
        return {
          provider,
          apiKey: envMap[provider].trim(),
          source: "env",
        };
      }
      const vaultEntry =
        await this.vault.findSecretByProviderInternal(provider);
      if (vaultEntry?.secret) {
        return {
          provider,
          apiKey: vaultEntry.secret,
          handle: vaultEntry.handle,
          source: "vault",
        };
      }
    }
    return null;
  }

  async logUsage({
    provider,
    model,
    agentId = "",
    userId = "",
    inputTokens = 0,
    outputTokens = 0,
  }) {
    const cost = estimateCostUsd(model, inputTokens, outputTokens);
    await this.db.exec(
      `INSERT INTO ai_usage_log
       (id, provider, model, agent_id, user_id, input_tokens, output_tokens, estimated_cost_usd, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        `aiu-${crypto.randomBytes(6).toString("hex")}`,
        provider,
        model,
        agentId,
        userId,
        inputTokens,
        outputTokens,
        cost,
        new Date().toISOString(),
      ],
    );
    return cost;
  }

  async getUsageSummary() {
    const totals = await this.db.queryOne(
      `SELECT COUNT(*) AS calls,
              COALESCE(SUM(input_tokens), 0) AS input_tokens,
              COALESCE(SUM(output_tokens), 0) AS output_tokens,
              COALESCE(SUM(estimated_cost_usd), 0) AS total_usd
       FROM ai_usage_log`,
    );
    const byProvider = await this.db.queryAll(
      `SELECT provider, COUNT(*) AS calls, COALESCE(SUM(estimated_cost_usd), 0) AS usd
       FROM ai_usage_log GROUP BY provider ORDER BY usd DESC`,
    );
    return {
      calls: Number(totals?.calls ?? 0),
      inputTokens: Number(totals?.input_tokens ?? 0),
      outputTokens: Number(totals?.output_tokens ?? 0),
      totalUsd: Number(Number(totals?.total_usd ?? 0).toFixed(4)),
      byProvider: byProvider.map((r) => ({
        provider: r.provider,
        calls: Number(r.calls ?? 0),
        usd: Number(Number(r.usd ?? 0).toFixed(4)),
      })),
    };
  }

  async complete({
    provider: preferredProvider,
    model: requestedModel,
    systemPrompt = "",
    prompt,
    agentId = "",
    userId = "",
    maxTokens = 700,
    effort = "low",
  }) {
    const resolved = await this.resolveProviderKey(preferredProvider);
    if (!resolved) {
      return {
        live: false,
        provider: "none",
        model: "unconfigured",
        text: null,
        reason:
          "No live LLM API key found in Vault or environment. Add an Anthropic, OpenAI, or Gemini key in Settings -> Vault & credentials to enable live cloud completions.",
      };
    }

    const { provider, apiKey } = resolved;

    if (provider === "anthropic") {
      const model = requestedModel || DEFAULT_CLAUDE_MODEL;
      const res = await requestClaude({
        apiKey,
        model,
        systemPrompt,
        prompt,
        maxTokens,
        effort,
      });
      if (!res.ok) {
        const err = await res.text().catch(() => "");
        throw new Error(
          `Anthropic API error (${res.status}): ${err.slice(0, 200)}`,
        );
      }
      const data = await res.json();
      if (data.stop_reason === "refusal") throw new Error(DECLINED);
      const text = (data.content || [])
        .filter((b) => b.type === "text")
        .map((b) => b.text)
        .join("\n")
        .trim();
      const inputTokens = Number(data.usage?.input_tokens ?? 0);
      const outputTokens = Number(data.usage?.output_tokens ?? 0);
      const costUsd = await this.logUsage({
        provider,
        model,
        agentId,
        userId,
        inputTokens,
        outputTokens,
      });
      return {
        live: true,
        provider,
        model,
        text,
        inputTokens,
        outputTokens,
        costUsd,
      };
    }

    if (provider === "openai") {
      const model = requestedModel || "gpt-4o-mini";
      const messages = [];
      if (systemPrompt)
        messages.push({ role: "system", content: systemPrompt });
      messages.push({ role: "user", content: prompt });
      const res = await fetch("https://api.openai.com/v1/chat/completions", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${apiKey}`,
        },
        body: JSON.stringify({ model, max_tokens: maxTokens, messages }),
      });
      if (!res.ok) {
        const err = await res.text().catch(() => "");
        throw new Error(
          `OpenAI API error (${res.status}): ${err.slice(0, 200)}`,
        );
      }
      const data = await res.json();
      const text = data.choices?.[0]?.message?.content?.trim() || "";
      const inputTokens = Number(data.usage?.prompt_tokens ?? 0);
      const outputTokens = Number(data.usage?.completion_tokens ?? 0);
      const costUsd = await this.logUsage({
        provider,
        model,
        agentId,
        userId,
        inputTokens,
        outputTokens,
      });
      return {
        live: true,
        provider,
        model,
        text,
        inputTokens,
        outputTokens,
        costUsd,
      };
    }

    // Google Gemini
    const model = requestedModel || "gemini-2.5-flash";
    const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(apiKey)}`;
    const res = await fetch(endpoint, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        systemInstruction: systemPrompt
          ? { parts: [{ text: systemPrompt }] }
          : undefined,
        contents: [{ role: "user", parts: [{ text: prompt }] }],
        generationConfig: { maxOutputTokens: maxTokens },
      }),
    });
    if (!res.ok) {
      const err = await res.text().catch(() => "");
      throw new Error(`Gemini API error (${res.status}): ${err.slice(0, 200)}`);
    }
    const data = await res.json();
    const text = (data.candidates?.[0]?.content?.parts || [])
      .map((p) => p.text || "")
      .join("\n")
      .trim();
    const inputTokens = Number(data.usageMetadata?.promptTokenCount ?? 0);
    const outputTokens = Number(data.usageMetadata?.candidatesTokenCount ?? 0);
    const costUsd = await this.logUsage({
      provider,
      model,
      agentId,
      userId,
      inputTokens,
      outputTokens,
    });
    return {
      live: true,
      provider,
      model,
      text,
      inputTokens,
      outputTokens,
      costUsd,
    };
  }

  /**
   * Real token-by-token streaming completion across Anthropic, OpenAI, and Google Gemini.
   * Calls `onChunk(deltaText)` as chunks arrive from the upstream SSE stream.
   */
  async completeStream({
    provider: preferredProvider,
    model: requestedModel,
    systemPrompt = "",
    prompt,
    agentId = "",
    userId = "",
    maxTokens = 700,
    effort = "low",
    onChunk,
  }) {
    const resolved = await this.resolveProviderKey(preferredProvider);
    if (!resolved) {
      return {
        live: false,
        provider: "none",
        model: "unconfigured",
        text: null,
        reason:
          "No live LLM API key found in Vault or environment. Add an Anthropic, OpenAI, or Gemini key in Settings -> Vault & credentials to enable live streaming.",
      };
    }

    const { provider, apiKey } = resolved;
    let model = requestedModel || "";
    let res;

    if (provider === "anthropic") {
      model = model || DEFAULT_CLAUDE_MODEL;
      res = await requestClaude({
        apiKey,
        model,
        systemPrompt,
        prompt,
        maxTokens,
        effort,
        stream: true,
      });
    } else if (provider === "openai") {
      model = model || "gpt-4o-mini";
      const messages = [];
      if (systemPrompt)
        messages.push({ role: "system", content: systemPrompt });
      messages.push({ role: "user", content: prompt });
      res = await fetch("https://api.openai.com/v1/chat/completions", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${apiKey}`,
        },
        body: JSON.stringify({
          model,
          max_tokens: maxTokens,
          stream: true,
          messages,
        }),
      });
    } else {
      model = model || "gemini-2.5-flash";
      const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:streamGenerateContent?alt=sse&key=${encodeURIComponent(apiKey)}`;
      res = await fetch(endpoint, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          systemInstruction: systemPrompt
            ? { parts: [{ text: systemPrompt }] }
            : undefined,
          contents: [{ role: "user", parts: [{ text: prompt }] }],
          generationConfig: { maxOutputTokens: maxTokens },
        }),
      });
    }

    if (!res.ok || !res.body) {
      const err = await res.text().catch(() => "");
      throw new Error(
        `${provider} stream error (${res.status}): ${err.slice(0, 200)}`,
      );
    }

    const reader = res.body.getReader();
    const decoder = new TextDecoder();
    let buffer = "";
    let fullText = "";
    let inputTokens = Math.ceil(
      (systemPrompt.length + String(prompt || "").length) / 4,
    );
    let outputTokens = 0;
    let declined = false;

    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });
      const lines = buffer.split(/\r?\n/);
      buffer = lines.pop() ?? "";

      for (const rawLine of lines) {
        const line = rawLine.trim();
        if (!line.startsWith("data:")) continue;
        const payload = line.slice(5).trim();
        if (!payload || payload === "[DONE]") continue;
        try {
          const parsed = JSON.parse(payload);
          let delta = "";
          if (provider === "anthropic") {
            if (parsed.type === "content_block_delta" && parsed.delta?.text) {
              delta = parsed.delta.text;
            } else if (
              parsed.type === "message_start" &&
              parsed.message?.usage?.input_tokens
            ) {
              inputTokens = Number(parsed.message.usage.input_tokens);
            } else if (
              parsed.type === "message_delta" &&
              parsed.usage?.output_tokens
            ) {
              outputTokens = Number(parsed.usage.output_tokens);
            }
            if (parsed.delta?.stop_reason === "refusal") declined = true;
          } else if (provider === "openai") {
            delta = parsed.choices?.[0]?.delta?.content || "";
          } else {
            delta = (parsed.candidates?.[0]?.content?.parts || [])
              .map((p) => p.text || "")
              .join("");
            if (parsed.usageMetadata?.promptTokenCount) {
              inputTokens = Number(parsed.usageMetadata.promptTokenCount);
            }
            if (parsed.usageMetadata?.candidatesTokenCount) {
              outputTokens = Number(parsed.usageMetadata.candidatesTokenCount);
            }
          }
          if (delta) {
            fullText += delta;
            if (onChunk) onChunk(delta);
          }
        } catch {
          // Ignore partial/keepalive SSE frames
        }
      }
    }

    if (declined) throw new Error(DECLINED);
    if (!outputTokens) {
      outputTokens = Math.ceil(fullText.length / 4);
    }
    const costUsd = await this.logUsage({
      provider,
      model,
      agentId,
      userId,
      inputTokens,
      outputTokens,
    });

    return {
      live: true,
      provider,
      model,
      text: fullText.trim(),
      inputTokens,
      outputTokens,
      costUsd,
    };
  }

  /**
   * ElevenLabs voice synthesis -> stores MP3 directly in S3/local BlobStore (`brain-blob://<id>`).
   */
  async synthesizeSpeech({
    text,
    voiceId = "21m00Tcm4TlvDq8ikWAM",
    uploadedBy = "system",
    channelId = null,
  }) {
    const resolved = await this.resolveProviderKey("elevenlabs");
    if (!resolved || resolved.provider !== "elevenlabs") {
      throw new Error(
        "ElevenLabs API key not configured in Vault (provider: elevenlabs) or ELEVENLABS_API_KEY",
      );
    }
    const res = await fetch(
      `https://api.elevenlabs.io/v1/text-to-speech/${encodeURIComponent(voiceId)}`,
      {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "xi-api-key": resolved.apiKey,
          Accept: "audio/mpeg",
        },
        body: JSON.stringify({
          text,
          model_id: "eleven_multilingual_v2",
        }),
      },
    );
    if (!res.ok) {
      const err = await res.text().catch(() => "");
      throw new Error(`ElevenLabs error (${res.status}): ${err.slice(0, 200)}`);
    }
    const audioBuffer = Buffer.from(await res.arrayBuffer());
    const blob = await this.blobStore.putBlob({
      filename: `voiceover_${Date.now()}.mp3`,
      contentBuffer: audioBuffer,
      mimeType: "audio/mpeg",
      category: "media",
      retentionPolicy: "never",
      channelId,
      uploadedBy,
      metadata: { provider: "elevenlabs", voiceId, textLength: text.length },
    });
    await this.logUsage({
      provider: "elevenlabs",
      model: "eleven_multilingual_v2",
      userId: uploadedBy,
      inputTokens: text.length,
      outputTokens: audioBuffer.length,
    });
    return blob;
  }
}
