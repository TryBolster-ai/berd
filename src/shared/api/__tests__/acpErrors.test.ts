import { describe, expect, it } from "vitest";
import {
  formatAcpErrorMessage,
  isAuthRequired,
  isProviderNotSetError,
} from "../acpErrors";

function requestError(message: string, data?: unknown) {
  const error = new Error(message) as Error & { code: number; data?: unknown };
  error.name = "RequestError";
  error.code = -32603;
  error.data = data;
  return error;
}

describe("formatAcpErrorMessage", () => {
  it("surfaces ACP data directly when the JSON-RPC message is generic", () => {
    expect(
      formatAcpErrorMessage(
        requestError(
          "Internal error",
          "Failed to fetch provider supported models: missing API key",
        ),
      ),
    ).toBe("Failed to fetch provider supported models: missing API key");
  });

  it("includes structured data without interpreting the payload shape", () => {
    expect(
      formatAcpErrorMessage(
        requestError("Internal error", {
          details: "Error getting agent reply: provider timed out",
        }),
      ),
    ).toBe(
      'Internal error: {"details":"Error getting agent reply: provider timed out"}',
    );
  });

  it("keeps structured data visible when it has no obvious message field", () => {
    expect(
      formatAcpErrorMessage(
        requestError("Invalid params", {
          providerId: "missing_provider",
        }),
      ),
    ).toBe('Invalid params: {"providerId":"missing_provider"}');
  });

  it("preserves existing string and Error fallbacks", () => {
    expect(formatAcpErrorMessage("plain failure")).toBe("plain failure");
    expect(formatAcpErrorMessage(new Error("network down"))).toBe(
      "network down",
    );
    expect(formatAcpErrorMessage(requestError("Internal error", ""))).toBe(
      "Internal error",
    );
    expect(formatAcpErrorMessage("", "fallback")).toBe("fallback");
  });
});

describe("isProviderNotSetError", () => {
  it("detects the wrapped provider-not-set failure from ACP data", () => {
    expect(
      isProviderNotSetError(
        requestError(
          "Internal error",
          "Failed to get provider: Provider not set",
        ),
      ),
    ).toBe(true);
  });

  it("detects the bare provider-not-set message regardless of case", () => {
    expect(isProviderNotSetError(new Error("provider not set"))).toBe(true);
    expect(isProviderNotSetError("Provider Not Set")).toBe(true);
  });

  it("ignores unrelated failures", () => {
    expect(isProviderNotSetError(new Error("network down"))).toBe(false);
    expect(
      isProviderNotSetError(requestError("Internal error", "missing API key")),
    ).toBe(false);
    expect(isProviderNotSetError(undefined)).toBe(false);
    expect(isProviderNotSetError(null)).toBe(false);
  });
});

describe("isAuthRequired", () => {
  const error = (code: number, message: string, data?: unknown) =>
    Object.assign(new Error(message), { code, data });

  it.each([
    [
      "a session with Codex and no sign-in",
      error(-32000, "Authentication required"),
    ],
    [
      // Goose says nothing else when a provider refused the key.
      "a prompt without a sign-in or with a wrong key",
      error(-32000, "Authentication required", { reason: "turn_failed" }),
    ],
    [
      "a sign-in of Claude Code that has expired",
      error(
        -32603,
        'Ran into this error: Request failed: Internal error: Failed to authenticate: OAuth session expired and could not be refreshed: {\n  "errorKind": "authentication_failed"\n}.\n\nPlease retry if you think this is a transient or recoverable error.',
        { reason: "turn_failed" },
      ),
    ],
    [
      "an error that says so only in its data",
      error(-32603, "Internal error", { details: "Authentication required" }),
    ],
  ])("is true for %s", (_name, authError) => {
    expect(isAuthRequired(authError)).toBe(true);
  });

  it.each([
    error(-32000, "Connection closed"),
    error(-32603, "Provider authentication failed"),
    error(-32603, "Authentication error: Invalid API key provided"),
    error(-32603, "Rate limit reached"),
    new Error("Unknown error"),
    null,
    undefined,
  ])("is false for %s", (otherError) => {
    expect(isAuthRequired(otherError)).toBe(false);
  });
});
