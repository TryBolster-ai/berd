import { toast } from "sonner";
import { type SendOptions, sendBytes } from "../platform/sendBytes";
import type {
  AdAccount,
  AdCampaign,
  AdCreative,
  AdPlatformId,
  AdRule,
  AdRuleRun,
  AvailableAccount,
  BuyerObjection,
  CompetitorSwipe,
  CreativeComment,
  CreativeMedia,
  HubConfig,
  MarketingHub,
  Partner,
} from "./types";
import {
  at,
  beginChange,
  call,
  forgetHub,
  ROOT,
  reloadHub,
  serverUrl,
  showHub,
  useMarketing,
  wordsOf,
} from "./useMarketing";

type Answer<T> = (T & { hub: MarketingHub | null }) | null;

/**
 * Changes something in a hub. `shown` is how it looks right away, before the server has
 * answered. When it says no, the hub is put back as it was and the person reads why.
 *
 * Gives back what the server answered, or null when it did not work, so that a dialog can
 * stay open. Every refusal used to be swallowed, and the screen went on showing things
 * that were never saved.
 */
async function change<T = unknown>(
  hubId: string,
  method: string,
  path: string,
  body?: unknown,
  shown?: (hub: MarketingHub) => MarketingHub,
): Promise<Answer<T>> {
  const before = useMarketing.getState().details[hubId];
  const end = beginChange(hubId);
  if (before && shown) showHub(shown(before));
  try {
    const answer = await call<T & { hub: MarketingHub | null }>(
      method,
      `${at(hubId)}${path}`,
      body,
    );
    const { wasAlone, isLast } = end();
    if (!answer.hub) forgetHub(hubId);
    else if (wasAlone) showHub(answer.hub);
    else if (isLast) void reloadHub(hubId);
    return answer;
  } catch (err) {
    const { wasAlone, isLast } = end();
    if (before && shown && wasAlone) showHub(before);
    else if (isLast) void reloadHub(hubId);
    toast.error(wordsOf(err));
    return null;
  }
}

const patched =
  <K extends "campaigns" | "creatives" | "partners" | "rules" | "accounts">(
    list: K,
    id: string,
    patch: Partial<MarketingHub[K][number]>,
  ) =>
  (hub: MarketingHub): MarketingHub => ({
    ...hub,
    [list]: hub[list].map((it) => (it.id === id ? { ...it, ...patch } : it)),
  });
const without =
  <
    K extends
      | "campaigns"
      | "creatives"
      | "rules"
      | "swipes"
      | "objections"
      | "accounts",
  >(
    list: K,
    id: string,
  ) =>
  (hub: MarketingHub): MarketingHub => ({
    ...hub,
    [list]: hub[list].filter((it) => it.id !== id),
  });

export type HubSettings = Partial<
  Pick<
    MarketingHub,
    | "name"
    | "domain"
    | "status"
    | "visibility"
    | "monthlyBudgetUsd"
    | "targetRoas"
    | "targetCacUsd"
  >
>;
export type PartnerFields = Partial<
  Pick<
    Partner,
    | "name"
    | "email"
    | "kind"
    | "tier"
    | "code"
    | "commissionPct"
    | "status"
    | "stripeConnectAccountId"
  >
>;

export const marketingApi = {
  async createHub(input: HubSettings & { name: string }) {
    try {
      const { hub } = await call<{ hub: MarketingHub }>("POST", "", input);
      showHub(hub);
      return hub;
    } catch (err) {
      toast.error(wordsOf(err));
      return null;
    }
  },
  updateHub: (
    id: string,
    patch: HubSettings & { commissionConfig?: Partial<HubConfig> },
  ) =>
    change(id, "PATCH", "", patch, (h) => ({
      ...h,
      ...patch,
      commissionConfig: { ...h.commissionConfig, ...patch.commissionConfig },
    })),
  deleteHub: (id: string) => change(id, "DELETE", ""),
  /** Throws the sample data out and keeps what people added. */
  startOwn: (id: string) => change(id, "POST", "/start"),

  // Ad accounts and Stripe, each a connection in Apps.

  /** Throws, for the form that asks. */
  availableAccounts: async (id: string, connectionId: string) =>
    (
      await call<{ accounts: AvailableAccount[] }>(
        "GET",
        `${at(id)}/accounts/available?connection=${encodeURIComponent(connectionId)}`,
      )
    ).accounts,
  linkAccount: (id: string, connectionId: string, accountId: string) =>
    change(id, "POST", "/accounts", { connectionId, accountId }),
  changeAccount: (
    id: string,
    account: string,
    patch: Partial<Pick<AdAccount, "pixelId" | "sendPurchases">>,
  ) =>
    change(
      id,
      "PATCH",
      `/accounts${at(account)}`,
      patch,
      patched("accounts", account, patch),
    ),
  unlinkAccount: (id: string, account: string) =>
    change(
      id,
      "DELETE",
      `/accounts${at(account)}`,
      undefined,
      without("accounts", account),
    ),
  sync: (id: string) => change(id, "POST", "/sync"),
  setStripe: (
    id: string,
    {
      connectionId,
      payFromHq,
    }: { connectionId: string | null; payFromHq: boolean },
  ) =>
    change(id, "PUT", "/stripe", { connectionId, payFromHq }, (h) => ({
      ...h,
      commissionConfig: {
        ...h.commissionConfig,
        stripeConnectionId: connectionId,
        payFromHq,
      },
    })),

  // Cuts.

  createCreative: (id: string, input: Partial<AdCreative>) =>
    change<{ creative: AdCreative }>(id, "POST", "/creatives", input),
  updateCreative: (id: string, creative: string, patch: Partial<AdCreative>) =>
    change(
      id,
      "PATCH",
      `/creatives${at(creative)}`,
      patch,
      patched("creatives", creative, patch),
    ),
  deleteCreative: (id: string, creative: string) =>
    change(
      id,
      "DELETE",
      `/creatives${at(creative)}`,
      undefined,
      without("creatives", creative),
    ),
  bulkCreatives: (
    id: string,
    ids: string[],
    action: "approve" | "kill" | "clone_v2",
  ) => change(id, "POST", "/creatives/bulk", { ids, action }),
  /** Another cut that starts from this one. */
  iterate: (
    id: string,
    creative: string,
    mode: "hook_swap" | "body_remix" | "format_adapt",
  ) =>
    change<{ creative: AdCreative }>(
      id,
      "POST",
      `/creatives${at(creative)}/iterate`,
      { mode },
    ),
  /** Campaigns to create in the ad networks. HQ starts none of them. */
  plan: (
    id: string,
    creative: string,
    options: {
      platforms: AdPlatformId[];
      ratios: string[];
      dailyBudgetUsd: number;
      audience: string;
      objective: string;
    },
  ) =>
    change<{ planned: AdCampaign[] }>(
      id,
      "POST",
      `/creatives${at(creative)}/plan`,
      options,
    ),
  planMany: (id: string, ids: string[], dailyBudgetUsd: number) =>
    change(id, "POST", "/creatives/bulk", {
      ids,
      action: "plan",
      dailyBudgetUsd,
    }),
  writeHooks: (id: string, creative: string) =>
    change(id, "POST", `/creatives${at(creative)}/hooks`),

  /** Sends the file as it is. It used to be put in the message as letters, which made it a
      third larger and could not be more than 18 MB. */
  async uploadMedia(
    id: string,
    creative: string,
    file: File,
    role: string,
    options?: SendOptions,
  ) {
    try {
      const { asset, hub } = await sendBytes<{
        asset: CreativeMedia;
        hub: MarketingHub;
      }>(
        "POST",
        `${ROOT}${at(id)}/creatives${at(creative)}/media?${new URLSearchParams({ name: file.name, role })}`,
        file,
        serverUrl(),
        options,
      );
      showHub(hub);
      return asset;
    } catch (err) {
      toast.error(`${file.name}: ${wordsOf(err)}`);
      return null;
    }
  },
  removeMedia: (id: string, creative: string, asset: string) =>
    change(id, "DELETE", `/creatives${at(creative)}/media${at(asset)}`),

  addComment: (
    id: string,
    creative: string,
    comment: Pick<CreativeComment, "sec" | "text">,
  ) => change(id, "POST", `/creatives${at(creative)}/comments`, comment),
  resolveComment: (
    id: string,
    creative: string,
    comment: string,
    resolved: boolean,
  ) =>
    change(
      id,
      "PATCH",
      `/creatives${at(creative)}/comments${at(comment)}`,
      { resolved },
      (h) => ({
        ...h,
        creatives: h.creatives.map((c) =>
          c.id === creative
            ? {
                ...c,
                comments: c.comments.map((cm) =>
                  cm.id === comment ? { ...cm, resolved } : cm,
                ),
              }
            : c,
        ),
      }),
    ),

  // Ads of others and what buyers say.

  addSwipe: (id: string, input: Partial<CompetitorSwipe>) =>
    change(id, "POST", "/swipes", input),
  importSwipe: (id: string, url: string) =>
    change(id, "POST", "/swipes/from-url", { url }),
  deleteSwipe: (id: string, swipe: string) =>
    change(
      id,
      "DELETE",
      `/swipes${at(swipe)}`,
      undefined,
      without("swipes", swipe),
    ),
  swipeToBrief: (id: string, swipe: string) =>
    change<{ creative: AdCreative }>(id, "POST", `/swipes${at(swipe)}/brief`),
  addObjection: (id: string, input: Partial<BuyerObjection>) =>
    change(id, "POST", "/objections", input),
  deleteObjection: (id: string, objection: string) =>
    change(
      id,
      "DELETE",
      `/objections${at(objection)}`,
      undefined,
      without("objections", objection),
    ),
  objectionToBrief: (id: string, objection: string) =>
    change<{ creative: AdCreative }>(
      id,
      "POST",
      `/objections${at(objection)}/brief`,
    ),

  // Campaigns. All but plans change in the ad network.

  planCampaign: (
    id: string,
    input: Pick<AdCampaign, "name" | "platform" | "objective"> & {
      dailyBudgetUsd: number;
    },
  ) => change(id, "POST", "/campaigns", input),
  changeCampaign: (
    id: string,
    campaign: string,
    patch: { status?: "active" | "paused"; dailyBudgetUsd?: number },
  ) =>
    change(
      id,
      "PATCH",
      `/campaigns${at(campaign)}`,
      patch,
      patched("campaigns", campaign, patch),
    ),
  /** One that does not work does not stop the others, and each says why. */
  async bulkCampaigns(
    id: string,
    ids: string[],
    op: "pause" | "enable" | "raise_15",
  ) {
    const answer = await change<{ failed: { name: string; error: string }[] }>(
      id,
      "POST",
      "/campaigns/bulk",
      { ids, op },
    );
    for (const { name, error } of answer?.failed ?? [])
      toast.error(`${name}: ${error}`);
    return answer;
  },
  deletePlan: (id: string, campaign: string) =>
    change(
      id,
      "DELETE",
      `/campaigns${at(campaign)}`,
      undefined,
      without("campaigns", campaign),
    ),

  // Partners and what they are paid.

  addPartner: (id: string, input: PartnerFields) =>
    change(id, "POST", "/partners", input),
  updatePartner: (id: string, partner: string, patch: PartnerFields) =>
    change(
      id,
      "PATCH",
      `/partners${at(partner)}`,
      patch,
      patched("partners", partner, patch),
    ),
  askForPayout: (id: string, partner: string) =>
    change(id, "POST", `/partners${at(partner)}/payout`),
  retryPayout: (id: string, partner: string) =>
    change(id, "POST", `/partners${at(partner)}/payout/retry`),
  markPaid: (id: string, partner: string) =>
    change(id, "POST", `/partners${at(partner)}/payout/paid`),

  // Rules.

  addRule: (id: string, input: Omit<AdRule, "id" | "enabled">) =>
    change(id, "POST", "/rules", input),
  updateRule: (id: string, rule: string, patch: Partial<AdRule>) =>
    change(
      id,
      "PATCH",
      `/rules${at(rule)}`,
      patch,
      patched("rules", rule, patch),
    ),
  deleteRule: (id: string, rule: string) =>
    change(
      id,
      "DELETE",
      `/rules${at(rule)}`,
      undefined,
      without("rules", rule),
    ),
  async runRules(id: string) {
    const answer = await change<{ run: AdRuleRun }>(id, "POST", "/rules/run");
    if (answer)
      toast.success(
        answer.run.triggered
          ? `The rules did ${answer.run.triggered} ${answer.run.triggered === 1 ? "thing" : "things"}`
          : "Nothing to do for the rules",
      );
    return answer;
  },
};
