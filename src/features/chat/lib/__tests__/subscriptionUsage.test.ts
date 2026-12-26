import { describe, expect, it } from "vitest";
import {
  formatResetCountdown,
  inferVaultProviderFromModel,
  isLocalSubscriptionProvider,
  selectPrimaryRemainingPercent,
  type SubscriptionUsageSnapshot,
} from "../subscriptionUsage";

describe("subscriptionUsage helpers", () => {
  it("identifies local subscription providers and suppresses retail dollar cost", () => {
    expect(isLocalSubscriptionProvider("antigravity")).toBe(true);
    expect(isLocalSubscriptionProvider("claude-acp")).toBe(true);
    expect(isLocalSubscriptionProvider("codex-acp")).toBe(true);
    expect(isLocalSubscriptionProvider("cursor-agent")).toBe(true);
    expect(isLocalSubscriptionProvider("goose")).toBe(false);
  });

  it("picks the active model group's tightest remaining percent on multi-group plans", () => {
    const agySnapshot: SubscriptionUsageSnapshot = {
      provider: "antigravity",
      planLabel: "Antigravity",
      fetchedAtMs: 1_000,
      groups: [
        {
          name: "Gemini Models",
          modelHint: "gemini",
          buckets: [
            {
              id: "gemini-weekly",
              label: "Weekly limit",
              window: "weekly",
              remainingPercent: 67,
              resetsAt: "2026-12-29T06:34:40Z",
            },
            {
              id: "gemini-5h",
              label: "5h limit",
              window: "5h",
              remainingPercent: 69,
              resetsAt: "2026-12-26T17:30:47Z",
            },
          ],
        },
        {
          name: "Claude and GPT models",
          modelHint: "third-party",
          buckets: [
            {
              id: "3p-weekly",
              label: "Weekly limit",
              window: "weekly",
              remainingPercent: 100,
              resetsAt: null,
            },
            {
              id: "3p-5h",
              label: "5h limit",
              window: "5h",
              remainingPercent: 100,
              resetsAt: null,
            },
          ],
        },
      ],
    };

    expect(selectPrimaryRemainingPercent(agySnapshot, "Gemini 4 Neon")).toBe(
      67,
    );
    expect(selectPrimaryRemainingPercent(agySnapshot, "Claude Opus 5.5")).toBe(
      100,
    );
  });

  it("formats reset countdowns and infers vault providers from model names", () => {
    const baseMs = Date.parse("2026-12-26T12:00:00Z");
    expect(formatResetCountdown("2026-12-29T04:00:00Z", baseMs)).toBe("2d 16h");
    expect(formatResetCountdown("2026-12-26T15:42:00Z", baseMs)).toBe("3h 42m");
    expect(inferVaultProviderFromModel("claude-opus-4-6")).toBe("anthropic");
    expect(inferVaultProviderFromModel("gpt-5.4")).toBe("openai");
    expect(inferVaultProviderFromModel("gemini-3-pro-preview")).toBe("google");
  });
});
