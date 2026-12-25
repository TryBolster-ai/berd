function getErrorMessage(error: unknown): string {
  if (typeof error === "string") {
    return error.trim();
  }

  if (error instanceof Error) {
    return error.message.trim();
  }

  if (
    typeof error === "object" &&
    error !== null &&
    "message" in error &&
    typeof error.message === "string"
  ) {
    return error.message.trim();
  }

  return "";
}

/** Match Goose's missing-session detail, not unrelated missing resources. */
export function isAcpSessionNotFoundError(error: unknown): boolean {
  return /^Session not found:\s*\S+/i.test(formatAcpErrorMessage(error, ""));
}

function stringifyData(data: unknown): string {
  try {
    return JSON.stringify(data);
  } catch {
    return String(data);
  }
}

export function formatAcpErrorMessage(
  error: unknown,
  fallback = "Unknown error",
): string {
  const message = getErrorMessage(error);
  if (typeof error === "object" && error !== null && "data" in error) {
    const data = error.data;
    if (typeof data === "string") {
      const detail = data.trim();
      if (detail) {
        return detail;
      }
    } else if (data !== undefined && data !== null) {
      return `${message || String(error)}: ${stringifyData(data)}`;
    }
  }

  return message || fallback;
}

// Match "provider not set" only where "set" is the complete trailing word, not
// the start of a phrase like "provider not set up correctly". The `\b` rejects
// "set"-prefixed words (e.g. "settings") and the negative lookahead rejects the
// "set up" case a plain substring match would otherwise accept — a false
// positive here silently discards the current session onto a fresh one.
const PROVIDER_NOT_SET_PATTERN = /provider not set\b(?!\s+up\b)/i;

/**
 * True when an ACP error indicates the session's live provider is unset. Goose
 * reports this as `"Provider not set"`, usually wrapped as
 * `"Failed to get provider: Provider not set"`, when a provider failed to
 * construct (e.g. the default databricks provider on a machine with no Block
 * auth). Provider and model switches read the current provider before applying
 * a change, so a stranded session reports this for every switch attempt — the
 * signal callers use to recover by recreating the session on a fresh provider
 * rather than reconfiguring the dead one in place.
 */
export function isProviderNotSetError(error: unknown): boolean {
  return PROVIDER_NOT_SET_PATTERN.test(formatAcpErrorMessage(error, ""));
}

// Seen for real, with nobody signed in, a sign-in that had expired or a key
// that was refused:
// - "Authentication required", code -32000: Codex when a session is made,
//   Claude Code when a prompt is sent, and goose for every key that a provider
//   does not accept.
// - "… Failed to authenticate: OAuth session expired …", with an errorKind of
//   "authentication_failed", code -32603: Claude Code, sign-in expired.
// So the code alone would miss one of them. It is not looked at, because
// -32000 is a code that servers use for other things, too.
const AUTH_REQUIRED_PATTERN =
  /\bauthentication required\b|\bauthentication_failed\b|\bfailed to authenticate\b/i;

/**
 * True when the agent could not sign in: nobody is signed in to it on this
 * computer, the sign-in has expired, or the provider did not accept the key.
 * goose reports the last one with the same words as the others, so callers must
 * not say which of them it was. Only the person can put it right, so they offer
 * the way to do it instead of the raw error.
 *
 * What the provider says about a key is not lost: goose writes it into the chat.
 */
export function isAuthRequired(error: unknown): boolean {
  return [getErrorMessage(error), formatAcpErrorMessage(error, "")].some(
    (text) => AUTH_REQUIRED_PATTERN.test(text),
  );
}
