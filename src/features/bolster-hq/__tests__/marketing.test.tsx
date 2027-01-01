import { act, fireEvent, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { toast } from "sonner";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { setConnected } from "../apps/__tests__/connected";
import { marketingApi } from "../marketing/api";
import { MarketingView } from "../marketing/MarketingView";
import type {
  AdCampaign,
  MarketingHub,
  MarketingNumbers,
  Partner,
  Sums,
} from "../marketing/types";
import { connectMarketing, useMarketing } from "../marketing/useMarketing";
import { emitRealtime } from "../platform/realtime";
import { useBolsterHqStore } from "../store/useBolsterHqStore";

/* The screens of Marketing. What the server counts and allows has tests of its own. */

vi.mock("sonner", () => ({
  toast: { success: vi.fn(), message: vi.fn(), error: vi.fn() },
}));

const sums = (more: Partial<Sums> = {}): Sums => ({
  ...{ spend: 1000, impressions: 9000, clicks: 300 },
  ...{ conversions: 20, value: 4000, orders: 10, revenue: 2000 },
  ...{ roas: 2, networkRoas: 4, cpa: 100, networkCpa: 50 },
  ...more,
});
const numbers = (more: Partial<MarketingNumbers> = {}): MarketingNumbers => ({
  ...{ currency: "USD", from: "2026-12-03", to: "2027-01-01" },
  ...{ countedFrom: "stripe", countedSince: "2026-06-01" },
  ...{ total: sums(), before: null, platforms: { meta: sums() } },
  ...{ campaigns: { c1: sums() }, days: [], otherCurrencies: {} },
  ...more,
});
const campaign: AdCampaign = {
  ...{ id: "c1", name: "Jobsite quotes", platform: "meta" },
  ...{ objective: "Sales", status: "active", dailyBudgetUsd: 50 },
  ...{ creativeIds: [], adSets: [] },
};
const partner: Partner = {
  ...{ id: "p1", name: "Jake", email: "", kind: "affiliate", tier: "" },
  ...{ code: "jake", commissionPct: 20, status: "active", portalToken: "pt" },
  ...{ stripeConnectAccountId: "", payouts: [], pendingPayout: null },
  ...{ clicks: 1, signups: 0, conversions: 1, revenueUsd: 450 },
  ...{ unpaidCommissionUsd: 90, paidCommissionUsd: 0 },
};
const hubWith = (more: Partial<MarketingHub> = {}): MarketingHub => ({
  ...{ id: "h1", name: "Growth", domain: "shop.test", productId: null },
  ...{ status: "active", visibility: "company", ownerId: "ada" },
  ...{ sample: false, updatedAt: "", currency: "USD", timeZone: "UTC" },
  ...{ monthlyBudgetUsd: 0, targetRoas: 3, targetCacUsd: 0 },
  accounts: [
    {
      ...{ id: "a1", accountId: "act_1", name: "Shop", network: "meta" },
      ...{ pixelId: "", lastSyncAt: null },
    },
  ],
  campaigns: [campaign],
  ...{ creatives: [], swipes: [], objections: [], partners: [partner] },
  ...{ rules: [], ruleRuns: [] },
  commissionConfig: {
    ...{ currency: "USD", affiliatePct: 20, recurringMonths: 12 },
    ...{ cookieWindowDays: 60, optimizerCadence: "manual" },
    ...{ stripeConnectionId: "st", payFromHq: false, extensionToken: null },
  },
  can: { manage: true, connect: true },
  ...more,
});

/** What the server has, and how it answers to a change. */
let hub: MarketingHub | null;
let counted: MarketingNumbers;
let answer: () => Response | Promise<Response>;
let sent: { method: string; path: string; body: unknown }[];

const start = useMarketing.getState();
beforeEach(() => {
  hub = hubWith();
  counted = numbers();
  answer = () => Response.json({ hub });
  sent = [];
  vi.clearAllMocks();
  vi.stubGlobal("fetch", async (url: string, init: RequestInit = {}) => {
    const path = new URL(url).pathname.replace("/api/v1/marketing", "");
    if ((init.method ?? "GET") !== "GET") {
      const body = init.body && JSON.parse(String(init.body));
      sent.push({ method: String(init.method), path, body });
      return answer();
    }
    if (!hub) return Response.json({ error: "HQ is asleep" }, { status: 503 });
    if (path === "") return Response.json({ hubs: [hub] });
    return Response.json(path.endsWith("/numbers") ? counted : { hub });
  });
  useBolsterHqStore.setState({ controlPlaneUrl: "http://hq.test" });
  useMarketing.setState(start, true);
  setConnected({});
});
afterEach(() => {
  vi.unstubAllGlobals();
  useBolsterHqStore.setState({ controlPlaneUrl: "" });
});

const open = async (tab: "overview" | "channels" | "partners") => {
  useMarketing.setState({ activeTab: tab });
  await useMarketing.getState().refresh();
  render(<MarketingView />);
  await screen.findByRole("heading", { name: "Growth" });
};
const button = (name: string | RegExp) => screen.getByRole("button", { name });
const noButton = (name: string | RegExp) =>
  expect(screen.queryByRole("button", { name })).not.toBeInTheDocument();

describe("when the server cannot be read", () => {
  it("says so and shows no hub of its own making", async () => {
    hub = null;
    await useMarketing.getState().refresh();
    render(<MarketingView />);
    expect(screen.getByRole("alert")).toHaveTextContent("HQ is asleep");
    expect(useMarketing.getState().hubs).toEqual([]);

    hub = hubWith();
    await userEvent.click(button("Try again"));
    await screen.findByRole("heading", { name: "Growth" });
  });
});

describe("sample data", () => {
  it("is called that, for as long as it is there", async () => {
    hub = hubWith({ sample: true });
    await open("overview");
    expect(screen.getByRole("note")).toHaveTextContent(
      "This is sample data. None of these ads, sales or partners are real.",
    );
    // Nobody pays a partner who does not exist.
    act(() => useMarketing.getState().setTab("partners"));
    noButton("Pay Jake");
  });

  it("is deleted only after asking", async () => {
    hub = hubWith({ sample: true });
    await open("overview");
    await userEvent.click(button("Start empty"));
    expect(sent).toEqual([]);
    hub = hubWith({ accounts: [], campaigns: [], partners: [] });
    await userEvent.click(button("Delete the samples"));
    await screen.findByText("No ad account is linked yet");
    expect(sent).toMatchObject([{ method: "POST", path: "/h1/start" }]);
    expect(screen.queryByRole("note")).not.toBeInTheDocument();
  });
});

describe("who counted the sales", () => {
  it("is HQ or the networks, whichever somebody chooses", async () => {
    await open("overview");
    expect(await screen.findAllByText("2.00x")).not.toEqual([]);
    await userEvent.click(button("Said by networks"));
    expect(await screen.findAllByText("4.00x")).not.toEqual([]);
  });

  it("is the networks until HQ heard of a sale, and that is said", async () => {
    counted = numbers({ countedFrom: null, countedSince: null });
    await open("overview");
    await screen.findByText(/what the ad networks say of themselves/);
    expect(screen.getAllByText("4.00x")).not.toEqual([]);
    noButton("Counted by HQ");
  });

  it("warns when HQ began to count part of the way through", async () => {
    counted = numbers({ countedSince: "2026-12-20" });
    await open("channels");
    await screen.findByText(/HQ counts sales since 20 Dec/);
  });
});

describe("a change", () => {
  const pause = () =>
    marketingApi.changeCampaign("h1", "c1", { status: "paused" });
  const status = () => useMarketing.getState().details.h1.campaigns[0].status;

  it("shows at once, and is put back with the reason when it is refused", async () => {
    await open("channels");
    let refuse = () => {};
    answer = () =>
      new Promise((done) => {
        refuse = () =>
          done(
            Response.json({ error: "Meta did not take it" }, { status: 502 }),
          );
      });
    const done = pause();
    expect(status()).toBe("paused");
    await vi.waitFor(() => expect(sent).toHaveLength(1));
    await act(async () => {
      refuse();
      await done;
    });
    expect(status()).toBe("active");
    expect(toast.error).toHaveBeenCalledWith("Meta did not take it");
  });

  it("of somebody else comes up on its own", async () => {
    const stop = connectMarketing();
    await open("channels");
    hub = hubWith({ campaigns: [{ ...campaign, name: "Retargeting" }] });
    act(() => emitRealtime("marketing_changed", '{"hubId":"h1"}'));
    await screen.findByText("Retargeting");
    stop();
  });
});

describe("a plan", () => {
  it("is a note until somebody creates it in the ad network", async () => {
    hub = hubWith({ campaigns: [{ ...campaign, status: "planned" }] });
    await open("channels");
    expect(screen.getByText("Jobsite quotes")).toBeInTheDocument();
    // There is nothing in the ad network to pause or to give a budget.
    expect(
      screen.queryByRole("checkbox", { name: "Select all" }),
    ).not.toBeInTheDocument();
  });

  it("is saved with Enter", async () => {
    await open("channels");
    await userEvent.click(button("Plan a campaign"));
    const name = screen.getByLabelText<HTMLInputElement>("Name");
    await userEvent.type(name, "Spring");
    // What makes a browser press it on Enter. The test tool does not do that for a button
    // outside the form.
    const plan = button("Plan it") as HTMLButtonElement;
    expect(plan.type).toBe("submit");
    expect(plan.form).toBe(name.form);
    await userEvent.click(plan);
    await vi.waitFor(() =>
      expect(sent).toMatchObject([
        { method: "POST", body: { name: "Spring", dailyBudgetUsd: 50 } },
      ]),
    );
    await vi.waitFor(() =>
      expect(screen.queryByRole("dialog")).not.toBeInTheDocument(),
    );
  });
});

describe("paying a partner", () => {
  it("is asked for, waits, and is then marked by whoever paid", async () => {
    await open("partners");
    hub = hubWith({
      partners: [
        {
          ...partner,
          pendingPayout: { amountUsd: 90, destination: "", approved: false },
        },
      ],
    });
    await userEvent.click(button("Pay Jake"));
    await screen.findByText("$90.00 waits in Needs you");
    noButton(/Mark Jake as paid|Pay Jake/);

    hub = hubWith({
      partners: [
        {
          ...partner,
          pendingPayout: { amountUsd: 90, destination: "", approved: true },
        },
      ],
    });
    await act(() => useMarketing.getState().loadHub("h1"));
    await userEvent.click(button("Mark Jake as paid"));
    expect(sent).toHaveLength(1);
    await userEvent.click(button("I paid it"));
    await vi.waitFor(() =>
      expect(sent[1].path).toBe("/h1/partners/p1/payout/paid"),
    );
  });

  it("says why Stripe refused, and can be tried again", async () => {
    hub = hubWith({
      partners: [
        {
          ...partner,
          pendingPayout: {
            ...{ amountUsd: 90, destination: "acct_1", approved: true },
            error: "Your balance is too low",
          },
        },
      ],
    });
    await open("partners");
    expect(screen.getByRole("alert")).toHaveTextContent(
      "Your balance is too low",
    );
    await userEvent.click(button("Send the payout to Jake again"));
    expect(sent).toHaveLength(1);
  });
});

describe("somebody who may only look", () => {
  it("is offered nothing that the server would refuse", async () => {
    hub = hubWith({ can: { manage: false, connect: false } });
    await open("partners");
    noButton("Pay Jake");
    noButton("Add a partner");
    fireEvent.click(button("Channels"));
    noButton("Ad accounts");
    expect(
      screen.queryByRole("checkbox", { name: "Select all" }),
    ).not.toBeInTheDocument();
  });
});
