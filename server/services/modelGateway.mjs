import crypto from "node:crypto";
import { costOf } from "../models/prices.mjs";
import { PROVIDERS } from "../models/providers.mjs";
import { keyFetch } from "./keyFetch.mjs";

const NOT_CONNECTED = {
  live: false,
  provider: "none",
  model: "unconfigured",
  text: null,
  reason:
    "No AI account is connected. Add an Anthropic, OpenAI or Gemini key in Settings, Vault & credentials.",
};

/** Too much was asked of a provider at once, or it is down for a moment. */
const BUSY = [429, 500, 502, 503, 504, 529];

/** The words in an error of a provider, which come wrapped in JSON. People read them,
    for example that the credit is used up. */
function whatItSays(detail) {
  let words = detail;
  try {
    words = JSON.parse(detail).error?.message ?? detail;
  } catch {
    // Some answer with a web page.
  }
  return String(words).slice(0, 200);
}

/** Agents repeat this in the conversation, for everyone in it. What a provider says of a
    key it does not accept can have part of that key in it, so that is left out. */
const whyRefused = ({ label }, status, detail) =>
  status === 401 || status === 403
    ? `${label} did not accept its key (${status}). An admin can replace it in Settings, Vault & credentials.`
    : `${label} error (${status}): ${whatItSays(detail)}`;

/** A model that did not answer. `busy` says that asking again later may help. */
export class ModelError extends Error {
  constructor(message, { model, busy = false }) {
    super(message);
    this.model = model.name;
    this.busy = busy;
  }
}

/**
 * Sends text requests to whichever model the catalog chooses, and turns text into
 * speech with ElevenLabs. Keys come from the server's settings or the Vault and
 * never reach a prompt.
 */
export class ModelGatewayService {
  constructor(db, vault, blobStore, catalog) {
    this.db = db;
    this.vault = vault;
    this.blobStore = blobStore;
    this.catalog = catalog;
  }

  async logUsage({
    provider,
    model,
    agentId = "",
    userId = "",
    inputTokens = 0,
    outputTokens = 0,
    cacheRead = 0,
    cacheWritten = 0,
    searches = 0,
  }) {
    const cost = costOf(model, inputTokens, outputTokens, {
      cacheRead,
      cacheWritten,
      searches,
    });
    await this.db.exec(
      `INSERT INTO ai_usage_log
       (id, provider, model, agent_id, user_id, input_tokens, cached_tokens, output_tokens, estimated_cost_usd, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        `aiu-${crypto.randomBytes(6).toString("hex")}`,
        provider,
        model,
        agentId,
        userId,
        inputTokens + cacheRead + cacheWritten,
        cacheRead,
        outputTokens,
        cost ?? 0,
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
              COALESCE(SUM(estimated_cost_usd), 0) AS total_usd,
              COALESCE(SUM(CASE WHEN estimated_cost_usd = 0 THEN 1 ELSE 0 END), 0) AS unpriced_calls
       FROM ai_usage_log`,
    );
    const byProvider = await this.db.queryAll(
      `SELECT provider, COUNT(*) AS calls, COALESCE(SUM(estimated_cost_usd), 0) AS usd
       FROM ai_usage_log GROUP BY provider ORDER BY usd DESC`,
    );
    return {
      /* Added nothing to the total, which would otherwise look complete. */
      unpricedCalls: Number(totals?.unpriced_calls ?? 0),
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

  /**
   * Asks a model and returns the whole answer. `onChunk` also gets it as it
   * arrives.
   *
   * Always streamed, even when nobody watches: a long answer would outlast the
   * wait for one in a single piece.
   *
   * `prompt` is text, or a list of texts when the next request will start with the
   * same ones. `picks` are the models a person chose for this kind of work, as the
   * catalog's `find` gives them. `images` are `{ mimeType, base64 }`. With `searches`
   * the model may look things up on the web that many times, and `links` holds every
   * page it was given.
   * Only Anthropic can do that here, so another provider is passed over for it.
   * `cutOff` says that the answer ended before the model was done.
   */
  async complete({
    provider: wantedProvider,
    model: wantedModel,
    picks = [],
    systemPrompt = "",
    prompt = "",
    images = [],
    searches = 0,
    agentId = "",
    userId = "",
    maxTokens = 700,
    effort = "low",
    onChunk,
  }) {
    const wanted = {
      provider: wantedProvider,
      model: wantedModel,
      picks,
      agentId,
    };
    const searcher = PROVIDERS.find((p) => p.searchesWeb);
    const fits = ({ provider }) => !searches || provider.searchesWeb;
    const choose = async () => {
      const chosen = await this.catalog.choose(wanted);
      return !chosen || fits(chosen)
        ? chosen
        : this.catalog.choose({ provider: searcher.id });
    };
    let target = await choose();
    if (!target) return { ...NOT_CONNECTED };
    if (!fits(target))
      return {
        ...NOT_CONNECTED,
        reason: `Looking things up on the web needs an ${searcher.label} key in Settings, Vault & credentials.`,
      };
    const send = ({ provider, apiKey, model }) => {
      const { url, headers, body } = provider.request({
        apiKey,
        model,
        systemPrompt,
        prompt,
        images,
        searches,
        maxTokens,
        effort,
      });
      return keyFetch(provider.label, url, {
        method: "POST",
        headers: { "Content-Type": "application/json", ...headers },
        body: JSON.stringify(body),
      });
    };

    let res = await send(target);
    if (res.status === 404 && !target.asked) {
      // Retired since the last daily check. Look again and use what is there now.
      await this.catalog.refresh(target.provider.id);
      const next = await choose();
      if (next && fits(next) && next.model.id !== target.model.id) {
        await res.body?.cancel();
        target = next;
        res = await send(target);
      }
    }
    const { provider, model } = target;
    if (!res.ok || !res.body) {
      const detail = await res.text().catch(() => "");
      throw new ModelError(whyRefused(provider, res.status, detail), {
        model,
        busy: BUSY.includes(res.status),
      });
    }

    let text = "";
    let inputTokens = 0;
    let outputTokens = 0;
    let cutOff = false;
    const links = new Set();
    // Counted for everything so far in each event, so the last one is the total.
    const counted = { cacheRead: 0, cacheWritten: 0, searches: 0 };
    for await (const event of readEvents(res.body)) {
      const part = provider.read(event);
      if (part.error)
        throw new ModelError(`${provider.label}: ${part.error}`, {
          model,
          busy: /overloaded|rate limit/i.test(part.error),
        });
      if (part.declined)
        throw new ModelError("The model declined to answer this request.", {
          model,
        });
      if (part.inputTokens) inputTokens = Number(part.inputTokens);
      if (part.outputTokens) outputTokens = Number(part.outputTokens);
      for (const key of Object.keys(counted))
        if (part[key]) counted[key] = Number(part[key]);
      for (const link of part.links ?? []) links.add(link);
      if (part.cutOff) cutOff = true;
      if (part.text) {
        text += part.text;
        onChunk?.(part.text);
      }
    }
    // A provider that reports nothing still counts, at about 4 letters a token.
    if (!counted.cacheRead && !counted.cacheWritten)
      inputTokens ||= Math.ceil(
        (systemPrompt.length + [prompt].flat().join("").length) / 4,
      );
    outputTokens ||= Math.ceil(text.length / 4);
    const costUsd = await this.logUsage({
      provider: provider.id,
      model: model.id,
      agentId,
      userId,
      inputTokens,
      outputTokens,
      ...counted,
    });
    return {
      live: true,
      provider: provider.id,
      model: model.id,
      modelName: model.name,
      text: text.trim(),
      cutOff,
      links: [...links],
      inputTokens,
      outputTokens,
      cacheRead: counted.cacheRead,
      cacheWritten: counted.cacheWritten,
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
    const apiKey =
      process.env.ELEVENLABS_API_KEY?.trim() ||
      (await this.vault.findSecretByProviderInternal("elevenlabs"))?.secret;
    if (!apiKey) {
      throw new Error(
        "ElevenLabs API key not configured in Vault (provider: elevenlabs) or ELEVENLABS_API_KEY",
      );
    }
    const res = await keyFetch(
      "ElevenLabs",
      `https://api.elevenlabs.io/v1/text-to-speech/${encodeURIComponent(voiceId)}`,
      {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "xi-api-key": apiKey,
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

/** The JSON events in a server-sent stream. Anything else in it is skipped. */
async function* readEvents(body) {
  const decoder = new TextDecoder();
  let rest = "";
  const parse = (line) => {
    if (!line.startsWith("data:")) return null;
    try {
      return JSON.parse(line.slice(5));
    } catch {
      return null;
    }
  };
  for await (const chunk of body) {
    const lines = (rest + decoder.decode(chunk, { stream: true })).split(
      /\r?\n/,
    );
    rest = lines.pop();
    for (const line of lines) {
      const event = parse(line);
      if (event) yield event;
    }
  }
  const last = parse(rest);
  if (last) yield last;
}
