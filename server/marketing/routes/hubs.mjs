import { MarketingError } from "../errors.mjs";
import { isSample, withoutSamples } from "../samples.mjs";

const CADENCES = ["manual", "15m", "hourly", "6h"];
const TIMES = [7, 14, 30, 90];

const number = (from, to) => (value) => {
  const n = Number(value);
  if (!(Number.isFinite(n) && n >= from && n <= to))
    throw new MarketingError(`Enter a number from ${from} to ${to}`);
  return n;
};
const amount = number(0, 100_000_000);

/** "https://www.example.com/shop" becomes "www.example.com". */
const domainOf = (typed) => {
  const text = String(typed ?? "").trim();
  if (!text) return "";
  try {
    return new URL(/^https?:\/\//i.test(text) ? text : `https://${text}`).host;
  } catch {
    throw new MarketingError("Enter your website, such as example.com");
  }
};

/** What people may set, and how each is read. */
const SETTINGS = {
  name: (v) => {
    const name = String(v ?? "")
      .trim()
      .slice(0, 80);
    if (!name) throw new MarketingError("Enter a name");
    return name;
  },
  domain: domainOf,
  productId: (v) => (v ? String(v) : null),
  status: (v) => (v === "paused" ? "paused" : "active"),
  monthlyBudgetUsd: amount,
  targetRoas: number(0, 1000),
  targetCacUsd: amount,
  visibility: (v) => (v === "private" ? "private" : "company"),
};
const CONFIG = {
  affiliatePct: number(0, 100),
  recurringMonths: number(1, 120),
  cookieWindowDays: number(1, 365),
  optimizerCadence: (v) => (CADENCES.includes(v) ? v : "manual"),
  currency: (v) => {
    if (!/^[A-Z]{3}$/.test(v)) throw new MarketingError("Choose a currency");
    return v;
  },
};
const readWith = (readers, body) =>
  Object.fromEntries(
    Object.entries(readers)
      .filter(([key]) => body?.[key] !== undefined)
      .map(([key, read]) => [key, read(body[key])]),
  );

export const newHub = (body) => ({
  ...readWith(SETTINGS, body),
  name: SETTINGS.name(body.name),
});

export const hubRoutes = ({
  store,
  numbers,
  events,
  payments,
  accounts,
  connections,
  media,
}) => ({
  "GET ": () => ({}),

  "PATCH ": async ({ body, manage, edit }) => {
    manage();
    const sent = await body();
    const settings = readWith(SETTINGS, sent);
    const config = readWith(CONFIG, sent.commissionConfig);
    await edit((hub) => {
      if (config.currency && hub.accounts.length)
        throw new MarketingError(
          "It counts in the currency of its ad accounts",
        );
      return {
        ...settings,
        commissionConfig: { ...hub.commissionConfig, ...config },
      };
    });
  },

  "DELETE ": async ({ hub, manage, edit }) => {
    manage();
    await edit(() => null);
    await store.remove(hub.id);
    await media.removeOf(hub.creatives);
  },

  /** Throws the sample data out and keeps what people added. */
  "POST start": async ({ manage, edit }) => {
    manage();
    await edit((hub) => (isSample(hub) ? withoutSamples(hub) : null));
  },

  "GET numbers": ({ hub, query }) => {
    const days = Number(query.get("days"));
    return numbers.of(hub, TIMES.includes(days) ? days : 30);
  },

  /** What came in last, for whoever sets up the website and Stripe. */
  "GET events": async ({ hub }) => ({
    ...(await events.latest(hub.id, 30)),
    payments: await payments.latest(hub.id, 30),
  }),

  // Ad accounts, each of a connection in Apps.
  "GET accounts/available": async ({ query, personId, connect }) => {
    connect();
    return {
      accounts: await accounts.available(query.get("connection"), personId),
    };
  },
  "POST accounts": async ({ hub, body, personId, connect }) => {
    connect();
    const { connectionId, accountId } = await body();
    const account = await accounts.link(
      hub,
      { connectionId, accountId: String(accountId ?? "") },
      personId,
    );
    await accounts.sync(
      { ...(await store.get(hub.id)), accounts: [account] },
      personId,
    );
  },
  "PATCH accounts/:id": async ({ hub, params, body, connect }) => {
    connect();
    await accounts.change(hub, params.id, await body());
  },
  "DELETE accounts/:id": async ({ hub, params, connect }) => {
    connect();
    await accounts.unlink(hub, params.id);
  },
  "POST sync": ({ hub, personId }) => accounts.sync(hub, personId),

  /** Which Stripe account's payments count here, and whether HQ pays partners with it. */
  "PUT stripe": async ({ body, connect, edit }) => {
    connect();
    const { connectionId = null, payFromHq = false } = await body();
    if (connectionId) {
      const { connectorId } = await connections.get(connectionId);
      if (connectorId !== "stripe")
        throw new MarketingError("Choose a Stripe connection");
    }
    await edit((hub) => ({
      ...(connectionId && isSample(hub) && withoutSamples(hub)),
      commissionConfig: {
        ...hub.commissionConfig,
        stripeConnectionId: connectionId,
        payFromHq: Boolean(connectionId && payFromHq),
      },
    }));
  },
});
