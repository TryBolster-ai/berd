import type { AppConnection, OutsideApp } from "../types";
import { useApps } from "../useApps";

/** The apps as HQ's server lists them, with nothing connected. */
export const OUTSIDE: OutsideApp[] = [
  {
    id: "github",
    name: "GitHub",
    description: "Issues and pull requests",
    form: {
      fields: [],
      secret: { label: "Access token", required: true },
      webhookSecret: null,
    },
    many: true,
    settings: null,
    connections: [],
  },
  {
    id: "http",
    name: "Any web address",
    description: "Any other tool",
    form: {
      fields: [{ key: "url", label: "Web address", required: true }],
      secret: { label: "Access token" },
      webhookSecret: null,
    },
    many: true,
    settings: null,
    connections: [],
  },
  ...[
    ["anthropic", "Anthropic"],
    ["openai", "OpenAI"],
    ["google", "Google"],
  ].map(
    ([id, name]): OutsideApp => ({
      id,
      name,
      description: "Models for agents",
      form: {
        fields: [],
        secret: { label: "API key", required: true },
        webhookSecret: null,
      },
      many: false,
      settings: null,
      connections: [],
    }),
  ),
  ...[
    ["meta-ads", "Meta Ads"],
    ["google-ads", "Google Ads"],
  ].map(
    ([id, name]): OutsideApp => ({
      id,
      name,
      description: "What ads cost and bring in",
      form: {
        fields: [],
        secret: { label: "Key", required: true },
        webhookSecret: null,
      },
      many: true,
      settings: null,
      connections: [],
    }),
  ),
  {
    id: "bolster",
    name: "Bolster",
    description: "Usage and bugs",
    form: { fields: [], secret: null, webhookSecret: null },
    many: true,
    settings: null,
    connections: [],
  },
  {
    id: "google-sign-in",
    name: "Google sign-in",
    description: "People sign in with Google",
    form: null,
    many: false,
    settings: "members",
    connections: [],
  },
];

export const connection = (
  over: Partial<AppConnection> = {},
): AppConnection => ({
  id: "c1",
  name: "Ours",
  createdAt: "2026-02-03T09:00:00.000Z",
  createdBy: null,
  usedAt: null,
  fixed: false,
  status: "on",
  note: null,
  addresses: [],
  ...over,
});

/** The same list with these connected, by the id of the app. */
export const withConnected = (
  connected: Record<string, Partial<AppConnection>[]>,
) =>
  OUTSIDE.map((app) => ({
    ...app,
    connections: (connected[app.id] ?? []).map((c) => connection(c)),
  }));

/** HQ, connected to these and nothing else. */
export const setConnected = (
  connected: Record<string, Partial<AppConnection>[]>,
) =>
  useApps.setState({
    loaded: true,
    failed: false,
    apps: withConnected(connected),
    opened: null,
    made: [],
  });
