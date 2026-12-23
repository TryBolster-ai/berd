const MARK = "[REDACTED_VAULT_SECRET]";
/** Shorter ones would be found by chance, and cutting them out ruins the text. */
export const MIN_SECRET = 6;

/** How a text looks inside base64, for each way its bytes can line up there. */
const insideBase64 = (secret) =>
  [0, 1, 2].map((skip) => {
    const bytes = Buffer.concat([Buffer.alloc(skip), Buffer.from(secret)]);
    const whole = Math.floor(bytes.length / 3) * 4;
    return bytes.toString("base64").slice(skip ? 4 : 0, whole);
  });

/**
 * Takes a secret out of what an outside service answered. Some repeat the headers
 * they were sent, and the answer goes to people, agents and mods.
 *
 * `json` works on parsed JSON, where a secret with a quote in it is spelled as it
 * was entered. Both also find it URL-encoded and in base64. A service that means
 * to give the key away can still disguise it: the hosts a key is for are what
 * protects it.
 */
export function createRedactor(secret) {
  const encoded = insideBase64(secret);
  const forms =
    secret.length < MIN_SECRET
      ? []
      : [
          ...new Set([
            secret,
            encodeURIComponent(secret),
            ...encoded,
            ...encoded.map((f) => f.replace(/\+/g, "-").replace(/\//g, "_")),
          ]),
        ].filter((form) => form.length >= MIN_SECRET);
  const text = (value) =>
    forms.reduce((now, form) => now.split(form).join(MARK), String(value));
  const json = (value) => {
    if (typeof value === "string") return text(value);
    if (Array.isArray(value)) return value.map(json);
    if (!value || typeof value !== "object") return value;
    return Object.fromEntries(
      Object.entries(value).map(([key, v]) => [text(key), json(v)]),
    );
  };
  return { text, json };
}
