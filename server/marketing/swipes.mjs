import { web } from "../files/webCard.mjs";
import { MarketingError } from "./errors.mjs";
import { newId } from "./ids.mjs";

const HOSTS = {
  "facebook.com": "meta",
  "instagram.com": "meta",
  "tiktok.com": "tiktok",
  "youtube.com": "youtube",
  "youtu.be": "youtube",
  "x.com": "x",
  "twitter.com": "x",
  "linkedin.com": "linkedin",
  "bing.com": "bing",
};
const platformOf = (host) =>
  Object.entries(HOSTS).find(
    ([name]) => host === name || host.endsWith(`.${name}`),
  )?.[1] ?? "google";
const text = (value, most) =>
  String(value ?? "")
    .trim()
    .slice(0, most);

/** An ad of somebody else, as it is kept. How long it has been running is left out when
    nobody said: this used to say 14 days for every one. */
export const newSwipe = (fields) => {
  const days = Number(fields.daysActive ?? fields.daysRunning);
  const safe = (url) =>
    /^https?:\/\//i.test(url ?? "") ? text(url, 2000) : "";
  return {
    id: newId("sw"),
    brand: text(fields.brand, 80) || "Competitor",
    platform: fields.platform,
    format: text(fields.format, 40) || "Video",
    daysActive: days > 0 ? Math.round(days) : null,
    hookText: text(fields.hookText, 260),
    angle: text(fields.angle, 160),
    landingUrl: safe(fields.landingUrl),
    url: safe(fields.url),
    thumbnail: safe(fields.thumbnail) || null,
    notes: text(fields.notes, 2000),
    savedAt: new Date().toISOString(),
  };
};

/** One from its address: what the page says about itself. It is read by the same reader as
    links in Files, which refuses addresses inside the company's own network. A site that
    does not answer still gives an entry, for somebody to fill in. */
export async function swipeFromUrl(typed) {
  let url;
  try {
    url = new URL(String(typed ?? "").trim());
  } catch {
    url = null;
  }
  if (!/^https?:$/.test(url?.protocol ?? ""))
    throw new MarketingError("Enter a whole address, starting with https://");
  const host = url.hostname.toLowerCase();
  const card = await web.card(url.href).catch(() => null);
  const name = host.split(".").at(-2) ?? host;
  return newSwipe({
    brand: name.replace(/^./, (l) => l.toUpperCase()),
    platform: platformOf(host),
    hookText: card?.title,
    angle: card?.description,
    url: url.href,
    thumbnail: card?.image,
  });
}
