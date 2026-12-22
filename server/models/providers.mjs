/**
 * The AI companies HQ can use. Everything that differs between them lives here:
 * how to list models, how to ask, and how to read the answer. The catalog and the
 * gateway treat them all the same, so adding one means adding an entry.
 *
 * A model is described as:
 *   id, name    what to send, and what to show
 *   family      the same for each version of a model, such as "opus"
 *   releasedAt  ISO date, or null when the provider does not say
 *   retiresAt   ISO date, or null
 *   retiring    the provider is phasing it out, with or without a date
 *   preview     not finished, so only a person may pick it
 *   efforts     the effort levels it accepts
 *   thinks      thinking counts toward its output limit
 *   maxOutput   its output limit, or null when unknown
 */

/* Models that think spend output tokens on it first. Without room for that, a
   short limit would end the call before any answer. */
const THINKING_ROOM = 8_000;
const LIST_TIMEOUT_MS = 15_000;
const MAX_PAGES = 20;

const outputLimit = (model, maxTokens) =>
  Math.min(
    maxTokens + (model.thinks ? THINKING_ROOM : 0),
    model.maxOutput ?? Number.POSITIVE_INFINITY,
  );

const describe = (id, facts = {}) => ({
  id,
  name: id,
  family: familyOf(id),
  releasedAt: null,
  retiresAt: null,
  retiring: false,
  preview: /preview|experimental|-exp\b/.test(id),
  efforts: [],
  thinks: false,
  maxOutput: null,
  ...facts,
});

/** "gpt-6.3-astra" and "gpt-6-astra-2026-05-01" are both "gpt-astra". */
const familyOf = (id) => id.replace(/-\d[\d.]*(?=-|$)/g, "");

const toIso = (value) => {
  const date = new Date(value ?? Number.NaN);
  return Number.isNaN(date.getTime()) ? null : date.toISOString();
};

async function getJson(url, headers) {
  const res = await fetch(url, {
    headers,
    signal: AbortSignal.timeout(LIST_TIMEOUT_MS),
  });
  if (res.ok) return res.json();
  // Google answers 400 for a wrong key and names the reason in the body.
  const badKey =
    res.status === 401 ||
    res.status === 403 ||
    (await res.text().catch(() => "")).includes("API_KEY_INVALID");
  throw new Error(
    badKey
      ? "The provider did not accept the key"
      : `The provider answered ${res.status}`,
  );
}

/** Follows pages until there are none. `next` returns the next address or null. */
async function allPages(first, headers, next) {
  const pages = [];
  for (let url = first; url && pages.length < MAX_PAGES; ) {
    const page = await getJson(url, headers);
    pages.push(page);
    url = next(page);
  }
  return pages;
}

/* Claude models that accept Anthropic's own stand-in when safety checks decline
   by mistake. The model list does not say, and others refuse the request. */
const CLAUDE_FALLBACKS = new Set([
  "claude-fable-5-2",
  "claude-fable-5-1",
  "claude-fable-5",
  "claude-opus-5-6",
  "claude-opus-5-5",
  "claude-opus-5",
  "claude-sonnet-5-6",
  "claude-sonnet-5-5",
]);

const anthropic = {
  id: "anthropic",
  label: "Anthropic",
  envKeys: ["ANTHROPIC_API_KEY"],
  /* What HQ uses until told otherwise. The first default,
     claude-sonnet-4-20250514, was retired on June 15, 2026, and every Claude call
     failed from then on. The catalog now moves off a model once it is gone. */
  standard: describe("claude-opus-5-6", {
    name: "Claude Opus 5.6",
    family: "opus",
    efforts: ["low", "medium", "high"],
    thinks: true,
  }),
  owns: (id) => id.startsWith("claude-"),

  headers: (apiKey) => ({
    "x-api-key": apiKey,
    "anthropic-version": "2023-06-01",
  }),
  async list(apiKey) {
    const url = "https://api.anthropic.com/v1/models?limit=1000";
    const pages = await allPages(url, this.headers(apiKey), (page) =>
      page.has_more
        ? `${url}&after_id=${encodeURIComponent(page.last_id)}`
        : null,
    );
    return pages
      .flatMap((page) => page.data)
      .filter((m) => m.lifecycle !== "retired")
      .map((m) => {
        const { effort, thinking } = m.capabilities ?? {};
        return describe(m.id, {
          name: m.display_name || m.id,
          ...(m.line ? { family: m.line } : {}),
          releasedAt: toIso(m.created_at),
          retiresAt: toIso(m.retires_at),
          retiring: m.lifecycle === "deprecated",
          efforts: ["low", "medium", "high"].filter(
            (level) => effort?.[level]?.supported,
          ),
          thinks: Boolean(thinking?.types?.adaptive?.supported),
          maxOutput: m.max_tokens || null,
        });
      });
  },
  request({ apiKey, model, systemPrompt, prompt, maxTokens, effort }) {
    const fallback = CLAUDE_FALLBACKS.has(model.id);
    return {
      url: "https://api.anthropic.com/v1/messages",
      headers: {
        ...this.headers(apiKey),
        ...(fallback
          ? { "anthropic-beta": "server-side-fallback-2026-07-01" }
          : {}),
      },
      body: {
        model: model.id,
        max_tokens: outputLimit(model, maxTokens),
        system: systemPrompt || undefined,
        messages: [{ role: "user", content: prompt }],
        stream: true,
        ...(model.efforts.includes(effort)
          ? { output_config: { effort } }
          : {}),
        ...(fallback ? { fallbacks: "default" } : {}),
      },
    };
  },
  read: (event) => ({
    text: event.type === "content_block_delta" ? event.delta?.text : undefined,
    inputTokens: event.message?.usage?.input_tokens,
    outputTokens: event.usage?.output_tokens,
    declined: event.delta?.stop_reason === "refusal",
    error: event.type === "error" ? event.error?.message : undefined,
  }),
};

/* OpenAI lists every kind of model without saying what each is for, so models
   that cannot hold a chat are told apart by name. */
const OPENAI_CHAT = /^(gpt-|o\d|chat-latest|chatgpt-)/;
const OPENAI_OTHER =
  /audio|realtime|live|image|tts|transcribe|whisper|search|instruct|embedding|moderation|codex|deep-research|computer-use|-pro\b|oss/;
const DATED = /-\d{4}-\d{2}-\d{2}$/;
/* Output limits of older models that do not think. OpenAI refuses a request that
   asks for more, and its list does not give the limits. */
const OPENAI_OLDER_LIMITS = {
  "gpt-4.1": 32_768,
  "gpt-4.1-mini": 32_768,
  "gpt-4.1-nano": 32_768,
  "gpt-4o": 16_384,
  "gpt-4o-mini": 16_384,
  "gpt-4-turbo": 4_096,
  "gpt-4": 4_096,
  "gpt-3.5-turbo": 4_096,
};

const openai = {
  id: "openai",
  label: "OpenAI",
  envKeys: ["OPENAI_API_KEY"],
  // OpenAI's own replacement for gpt-4o-mini, which it shuts down in January 2027.
  standard: describe("gpt-6-luna", {
    efforts: ["low", "medium", "high"],
    thinks: true,
  }),
  owns: (id) => OPENAI_CHAT.test(id),

  async list(apiKey) {
    const url = "https://api.openai.com/v1/models";
    const pages = await allPages(
      url,
      { Authorization: `Bearer ${apiKey}` },
      (page) =>
        page.has_more
          ? `${url}?after=${encodeURIComponent(page.last_id)}`
          : null,
    );
    const now = Date.now();
    const all = pages.flatMap((page) => page.data);
    const ids = new Set(all.map((m) => m.id));
    return (
      all
        .filter((m) => OPENAI_CHAT.test(m.id) && !OPENAI_OTHER.test(m.id))
        .filter((m) => !m.shutdown_date || Date.parse(m.shutdown_date) > now)
        // A dated copy only repeats the model it is a copy of.
        .filter((m) => !DATED.test(m.id) || !ids.has(m.id.replace(DATED, "")))
        .map((m) => {
          const olderLimit = OPENAI_OLDER_LIMITS[m.id.replace(DATED, "")];
          return describe(m.id, {
            releasedAt: toIso(m.created * 1000),
            retiresAt: toIso(m.shutdown_date),
            retiring: Boolean(m.shutdown_date),
            // Not in the list, so only the one HQ knows gets an effort level.
            efforts: m.id === openai.standard.id ? openai.standard.efforts : [],
            thinks: !olderLimit,
            maxOutput: olderLimit ?? null,
          });
        })
    );
  },
  request({ apiKey, model, systemPrompt, prompt, maxTokens, effort }) {
    return {
      url: "https://api.openai.com/v1/chat/completions",
      headers: { Authorization: `Bearer ${apiKey}` },
      body: {
        model: model.id,
        // Current models refuse the older max_tokens.
        max_completion_tokens: outputLimit(model, maxTokens),
        messages: [
          ...(systemPrompt ? [{ role: "system", content: systemPrompt }] : []),
          { role: "user", content: prompt },
        ],
        stream: true,
        stream_options: { include_usage: true },
        ...(model.efforts.includes(effort) ? { reasoning_effort: effort } : {}),
      },
    };
  },
  read: (event) => ({
    text: event.choices?.[0]?.delta?.content,
    inputTokens: event.usage?.prompt_tokens,
    outputTokens: event.usage?.completion_tokens,
    declined: Boolean(event.choices?.[0]?.delta?.refusal),
    error: event.error?.message,
  }),
};

const GEMINI_OTHER =
  /image|nano-banana|tts|audio|transcribe|live|omni|decision|embedding|robotics|computer-use|customtools|veo|deep-research/;

const google = {
  id: "google",
  label: "Google Gemini",
  envKeys: ["GEMINI_API_KEY", "GOOGLE_API_KEY"],
  // Google's own replacement for gemini-2.5-flash, shut down December 1, 2026.
  standard: describe("gemini-3.5-flash-lite", {
    name: "Gemini 3.5 Flash-Lite",
    thinks: true,
  }),
  owns: (id) => id.startsWith("gemini-"),

  async list(apiKey) {
    const url = `https://generativelanguage.googleapis.com/v1beta/models?pageSize=1000&key=${encodeURIComponent(apiKey)}`;
    const pages = await allPages(url, {}, (page) =>
      page.nextPageToken
        ? `${url}&pageToken=${encodeURIComponent(page.nextPageToken)}`
        : null,
    );
    return pages
      .flatMap((page) => page.models ?? [])
      .filter((m) => m.supportedGenerationMethods?.includes("generateContent"))
      .map((m) => ({ ...m, id: m.name.replace(/^models\//, "") }))
      .filter((m) => google.owns(m.id) && !GEMINI_OTHER.test(m.id))
      .map((m) =>
        describe(m.id, {
          name: m.displayName || m.id,
          thinks: Boolean(m.thinking),
          maxOutput: m.outputTokenLimit || null,
        }),
      );
  },
  request({ apiKey, model, systemPrompt, prompt, maxTokens }) {
    return {
      url: `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model.id)}:streamGenerateContent?alt=sse&key=${encodeURIComponent(apiKey)}`,
      headers: {},
      body: {
        systemInstruction: systemPrompt
          ? { parts: [{ text: systemPrompt }] }
          : undefined,
        contents: [{ role: "user", parts: [{ text: prompt }] }],
        generationConfig: { maxOutputTokens: outputLimit(model, maxTokens) },
      },
    };
  },
  read: (event) => {
    const candidate = event.candidates?.[0];
    const usage = event.usageMetadata;
    return {
      text: candidate?.content?.parts
        ?.filter((p) => !p.thought)
        .map((p) => p.text ?? "")
        .join(""),
      inputTokens: usage?.promptTokenCount,
      // Google bills thinking as output but counts it apart.
      outputTokens:
        usage &&
        (usage.candidatesTokenCount ?? 0) + (usage.thoughtsTokenCount ?? 0),
      declined:
        Boolean(event.promptFeedback?.blockReason) ||
        candidate?.finishReason === "SAFETY",
      error: event.error?.message,
    };
  },
};

/** In the order HQ prefers them when more than one has a key. */
export const PROVIDERS = [anthropic, openai, google];

export const providerById = (id) => PROVIDERS.find((p) => p.id === id);

/** A model someone asked for by name that is not in any list. */
export const unlistedModel = (provider, id) =>
  provider.standard.id === id ? provider.standard : describe(id);
