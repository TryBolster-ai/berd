import { newId, newToken } from "./ids.mjs";

export const CREATIVE_STAGES = [
  "brief",
  "script",
  "produce",
  "edit",
  "qa",
  "live",
  "winner",
  "killed",
];

export const NO_METRICS = {
  spendUsd: 0,
  revenueUsd: 0,
  roas: 0,
  cpaUsd: 0,
  ctr: 0,
  hookRate: 0,
  holdRate: 0,
  frequency: 0,
  conversions: 0,
};

const text = (value, most = 400) => String(value ?? "").slice(0, most);
const list = (value, fallback = []) =>
  Array.isArray(value) && value.length ? value : fallback;

/** The next free code. HQ finds the ads of a cut by it, so two never have the same. It used
    to be the number of cuts there are, and after one was deleted came the same one again. */
export const nextCode = (creatives) =>
  `AD-${Math.max(100, ...creatives.map((c) => Number(/\d+$/.exec(c.code)?.[0] ?? 0))) + 1}`;

/** What people may fill in or change about a cut, tidied up. Its numbers come from the ad
    network and its link from HQ, so neither can be sent along. */
const READ = {
  title: text,
  stage: (v) => (CREATIVE_STAGES.includes(v) ? v : undefined),
  format: text,
  productionMode: (v) => (v === "ai" ? "ai" : "ugc"),
  angle: text,
  owner: text,
  creator: text,
  ratios: (v) => list(v, undefined),
  platforms: (v) => list(v, undefined),
  iterationNote: text,
  landingUrl: (v) => text(v, 2000),
  cta: text,
  hooks: (v) => list(v),
  shots: (v) => list(v),
};

export const readCreative = (body) =>
  Object.fromEntries(
    Object.entries(READ)
      .filter(([key]) => body[key] !== undefined)
      .map(([key, read]) => [key, read(body[key])])
      .filter(([, value]) => value !== undefined),
  );

/** A cut that starts from nothing: no numbers, no footage and no comments, also when it is
    made from another one. */
export const newCreative = (hub, fields) => ({
  title: "New ad",
  stage: "brief",
  format: "UGC Video",
  productionMode: "ugc",
  angle: "",
  owner: "@marketing",
  creator: "Unassigned",
  ratios: ["9:16", "4:5"],
  platforms: ["meta"],
  parentId: null,
  iterationNote: "",
  landingUrl: hub.domain ? `https://${hub.domain}/` : "",
  cta: "Learn more",
  hooks: [],
  shots: [],
  code: nextCode(hub.creatives),
  ...fields,
  id: newId("cr"),
  shareToken: newToken("cr"),
  metrics: NO_METRICS,
  media: null,
  assets: [],
  comments: [],
  updatedAt: new Date().toISOString(),
});

/** Whether an ad shows this cut: its code is in the name, as HQ names them, AD-104 or
    202701_AD104_H1_Jake_9x16. AD-1041 is another one. */
export function showsCode(adName, code) {
  const [, letters, number] = /^([A-Z]+)-?(\d+)$/i.exec(code) ?? [];
  return (
    Boolean(number) &&
    new RegExp(`(^|[^a-z0-9])${letters}-?${number}(?!\\d)`, "i").test(adName)
  );
}
