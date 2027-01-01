import { MarketingError } from "../errors.mjs";
import { newId, newToken } from "../ids.mjs";

const KINDS = ["affiliate", "creator", "referral", "agency"];
const words = (value, most) =>
  String(value ?? "")
    .trim()
    .slice(0, most);
const percent = (value) => {
  const n = Number(value);
  if (!(n >= 0 && n <= 100))
    throw new MarketingError("A commission is from 0 to 100 percent");
  return n;
};
/** What is in the link of a partner, in small letters, as the website's tag sends it. */
const codeOf = (typed) =>
  words(typed, 40)
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "");

const READ = {
  name: (v) => {
    if (!words(v, 120)) throw new MarketingError("Enter a name");
    return words(v, 120);
  },
  email: (v) => words(v, 200),
  kind: (v) => (KINDS.includes(v) ? v : "affiliate"),
  tier: (v) => words(v, 80),
  commissionPct: percent,
  status: (v) => (v === "paused" ? "paused" : "active"),
  stripeConnectAccountId: (v) => {
    const id = words(v, 80);
    if (id && !/^acct_\w+$/.test(id))
      throw new MarketingError("The id of a Stripe account starts with acct_");
    return id;
  },
};
const read = (body) =>
  Object.fromEntries(
    Object.entries(READ)
      .filter(([key]) => body[key] !== undefined)
      .map(([key, readOne]) => [key, readOne(body[key])]),
  );

/** People and companies who send buyers and get a share. Their terms and payouts are for
    who manages the hub. Approving a payout is in "Needs you", for an admin. */
export const partnerRoutes = ({ approvals, payouts }) => ({
  "POST partners": async ({ body, manage, edit }) => {
    manage();
    const sent = await body();
    const fields = read({ ...sent, name: sent.name ?? "" });
    const code = codeOf(sent.code || fields.name);
    if (!code) throw new MarketingError("Enter a code for their link");
    let partner;
    await edit((hub) => {
      if (hub.partners.some((p) => p.code === code))
        throw new MarketingError(`Somebody else has the code ${code}`, 409);
      partner = {
        id: newId("pt"),
        kind: "affiliate",
        email: "",
        tier: "",
        commissionPct: hub.commissionConfig.affiliatePct,
        status: "active",
        stripeConnectAccountId: "",
        ...fields,
        code,
        portalToken: newToken("pt"),
        payouts: [],
        pendingPayout: null,
      };
      return { partners: [partner, ...hub.partners] };
    });
    return { partner };
  },

  "PATCH partners/:id": async ({ params, body, manage, edit }) => {
    manage();
    const fields = read(await body());
    await edit((hub) => {
      const partner = hub.partners.find((p) => p.id === params.id);
      if (!partner) throw new MarketingError("Partner not found", 404);
      if (partner.pendingPayout && fields.stripeConnectAccountId !== undefined)
        throw new MarketingError(
          "Wait until their payout is done. It goes to the account that was approved.",
          409,
        );
      return {
        partners: hub.partners.map((p) =>
          p.id === params.id ? { ...p, ...fields } : p,
        ),
      };
    });
  },

  "POST partners/:id/payout": async ({ hub, params, manage }) => {
    manage();
    await approvals.askForPayout(hub, params.id);
  },
  /** After Stripe refused an approved one. */
  "POST partners/:id/payout/retry": ({ hub, params, personId, connect }) => {
    connect();
    return payouts.tryAgain(hub.id, params.id, personId);
  },
  "POST partners/:id/payout/paid": ({ hub, params, personId, connect }) => {
    connect();
    return payouts.markPaid(hub.id, params.id, personId);
  },
});
