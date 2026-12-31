import { useState } from "react";
import { FaIcon, type FaIconName } from "../components/FaIcon";
import { HqMark } from "../components/HqMark";
import { CATALOG } from "./catalog";

/* The logo of every app in catalog.ts, as `logos/<id>.webp`: 96 by 96, and opaque to the
   edge, so that a dark logo can be seen in the dark too. The company's colours are kept.

   Built-in catalog apps always use their bundled logo; custom websites added by people
   fetch their favicon with a clean fallback to initials when unreachable. */
const LOGOS = new Map(
  Object.entries(
    // Files of their own: inside the code they would make HQ slower to start.
    import.meta.glob<string>("./logos/*.webp", {
      eager: true,
      query: "?url&no-inline",
      import: "default",
    }),
  ).map(([path, url]) => [path.slice("./logos/".length, -".webp".length), url]),
);

/** What HQ works with that is no company's. */
const ICONS = new Map<string, FaIconName>([
  ["http", "globe"],
  ["s3", "database"],
]);
/** Has no website in the catalog, so it goes by the logo of the place it is set up in. */
const BORROWED = new Map([
  ["google-sign-in", "google-admin"],
  ["jira-data-center", "jira"],
  ["gitlab-self-managed", "gitlab"],
]);

/** Brand-coloured opaque tiles for newly added 83+ catalog integrations while falling
    back gracefully when a live favicon is unavailable or offline. */
const BRAND_TILES = new Map<string, { bg: string; fg: string; text: string }>([
  ["luma", { bg: "#111111", fg: "#ffffff", text: "Lu" }],
  ["x-twitter", { bg: "#0f1419", fg: "#ffffff", text: "X" }],
  ["linkedin", { bg: "#0a66c2", fg: "#ffffff", text: "in" }],
  ["twilio", { bg: "#f22f46", fg: "#ffffff", text: "Tw" }],
  ["discourse", { bg: "#231f20", fg: "#fff9ae", text: "Di" }],
  ["telegram", { bg: "#229ed9", fg: "#ffffff", text: "Tg" }],
  ["coda", { bg: "#f46a54", fg: "#ffffff", text: "Co" }],
  ["jotform", { bg: "#0a1551", fg: "#ff6100", text: "Jf" }],
  ["incident-io", { bg: "#f25533", fg: "#ffffff", text: "in" }],
  ["attio", { bg: "#1c1f23", fg: "#ffffff", text: "At" }],
  ["gong", { bg: "#8039df", fg: "#ffffff", text: "Go" }],
  ["fireflies", { bg: "#100c2a", fg: "#ff4f9a", text: "Ff" }],
  ["granola", { bg: "#1d3d2f", fg: "#dff279", text: "Gr" }],
  ["apollo", { bg: "#1a1a1a", fg: "#ebf212", text: "Ap" }],
  ["copper", { bg: "#f80067", fg: "#ffffff", text: "Cu" }],
  ["klaviyo", { bg: "#1c1c1c", fg: "#ffffff", text: "Kl" }],
  ["sendgrid", { bg: "#1a82e2", fg: "#ffffff", text: "SG" }],
  ["instantly", { bg: "#3b5bfd", fg: "#ffffff", text: "In" }],
  ["brevo", { bg: "#0b996e", fg: "#ffffff", text: "Br" }],
  ["braze", { bg: "#300266", fg: "#ff9349", text: "Bz" }],
  ["customer-io", { bg: "#1e3a34", fg: "#b7e4c7", text: "Ci" }],
  ["loops", { bg: "#18181b", fg: "#ffffff", text: "Lo" }],
  ["kustomer", { bg: "#4e2a84", fg: "#ffffff", text: "Ku" }],
  ["gorgias", { bg: "#1f2937", fg: "#60a5fa", text: "Go" }],
  ["canny", { bg: "#525df9", fg: "#ffffff", text: "Ca" }],
  ["pendo", { bg: "#ec2059", fg: "#ffffff", text: "Pe" }],
  ["chargebee", { bg: "#ff6600", fg: "#ffffff", text: "Cb" }],
  ["woocommerce", { bg: "#7f54b3", fg: "#ffffff", text: "Wc" }],
  ["recharge", { bg: "#262861", fg: "#54e0c8", text: "Rc" }],
  ["shopline", { bg: "#0052ff", fg: "#ffffff", text: "SL" }],
  ["shopify", { bg: "#1f513f", fg: "#95bf47", text: "Sh" }],
  ["paddle", { bg: "#161616", fg: "#fddd34", text: "Pa" }],
  ["ashby", { bg: "#4f46e5", fg: "#ffffff", text: "As" }],
  ["greenhouse", { bg: "#008561", fg: "#ffffff", text: "Gh" }],
  ["hibob", { bg: "#d91656", fg: "#ffffff", text: "Hi" }],
  ["lattice", { bg: "#0b4642", fg: "#6ee7b7", text: "La" }],
  ["teamtailor", { bg: "#f43f8e", fg: "#ffffff", text: "Tt" }],
  ["workable", { bg: "#00756a", fg: "#ffffff", text: "Wk" }],
  ["lever", { bg: "#22242a", fg: "#38bdf8", text: "Lv" }],
]);

const NON_ROUTABLE_HOST =
  /^(localhost|127\.\d+\.\d+\.\d+|0\.0\.0\.0|\[::1\]|.*\.(local|localhost|example|test|invalid))$/i;

function normalizeHost(rawUrl: string): string | null {
  try {
    const u = new URL(rawUrl);
    if (u.protocol !== "http:" && u.protocol !== "https:") return null;
    return u.hostname.toLowerCase().replace(/^www\./, "") || null;
  } catch {
    return null;
  }
}

/** Maps normalized catalog hostnames to their built-in app id so typed URLs like
    `github.com` or `linear.app` automatically get their crisp built-in logo. */
const CATALOG_BY_HOST: Map<string, string> = (() => {
  const exact = new Map<string, string>();
  const apexCounts = new Map<string, number>();
  const apexToId = new Map<string, string>();
  for (const app of CATALOG) {
    const host = normalizeHost(app.url);
    if (!host) continue;
    if (!exact.has(host)) exact.set(host, app.id);
    const parts = host.split(".");
    if (parts.length >= 2) {
      const apex = parts.slice(-2).join(".");
      apexCounts.set(apex, (apexCounts.get(apex) ?? 0) + 1);
      if (!apexToId.has(apex)) apexToId.set(apex, app.id);
    }
  }
  // Only map an apex domain when it uniquely belongs to one catalog app (so e.g.
  // `google.com` isn't mis-assigned to Gmail or Drive).
  for (const [apex, id] of apexToId) {
    if (apexCounts.get(apex) === 1 && !exact.has(apex)) {
      exact.set(apex, id);
    }
  }
  return exact;
})();

function catalogIdForUrl(url?: string): string | undefined {
  if (!url) return undefined;
  const host = normalizeHost(url);
  if (!host) return undefined;
  if (host === "bolsterbuilt.com" || host.endsWith(".bolsterbuilt.com")) {
    return "bolster";
  }
  const direct = CATALOG_BY_HOST.get(host);
  if (direct) return direct;
  const parts = host.split(".");
  if (parts.length > 2) {
    return CATALOG_BY_HOST.get(parts.slice(-2).join("."));
  }
  return undefined;
}

function faviconUrlsFor(url?: string): string[] {
  if (!url) return [];
  const host = normalizeHost(url);
  if (!host || NON_ROUTABLE_HOST.test(host)) return [];
  return [
    `https://www.google.com/s2/favicons?domain=${encodeURIComponent(host)}&sz=64`,
    `https://${host}/favicon.ico`,
  ];
}

export const hasLogo = (appId: string) =>
  appId === "bolster" ||
  LOGOS.has(appId) ||
  BORROWED.has(appId) ||
  BRAND_TILES.has(appId);

function lettersOf(name: string) {
  const words = name
    .replace(/[^\p{L}\p{N} ]/gu, " ")
    .trim()
    .split(/\s+/);
  return (
    words.length > 1 ? `${words[0][0]}${words[1][0]}` : words[0].slice(0, 2)
  ).toUpperCase();
}

/** An app's built-in logo, a website's favicon, or initials as fallback. */
export function AppLogo({
  appId,
  name,
  url,
  size = 40,
}: {
  appId?: string;
  name: string;
  url?: string;
  size?: number;
}) {
  const resolvedId = appId || catalogIdForUrl(url);
  const logo = LOGOS.get(BORROWED.get(resolvedId ?? "") ?? resolvedId ?? "");
  const icon = ICONS.get(resolvedId ?? "");
  const brandTile = BRAND_TILES.get(resolvedId ?? "");
  const favicons =
    !logo && !icon && resolvedId !== "bolster" ? faviconUrlsFor(url) : [];
  const faviconKey = `${url ?? ""}|${resolvedId ?? ""}`;
  const [faviconState, setFaviconState] = useState({ key: faviconKey, idx: 0 });
  const faviconIdx = faviconState.key === faviconKey ? faviconState.idx : 0;

  if (resolvedId === "bolster")
    return (
      <span
        className="shrink-0 inline-flex items-center justify-center rounded-(--b-radius)"
        style={{ width: size, height: size, background: "var(--b-yellow)" }}
      >
        <HqMark size={size * 0.6} />
      </span>
    );
  if (logo)
    return (
      <img
        src={logo}
        alt=""
        // Hundreds of them are in one list.
        loading="lazy"
        className="shrink-0 rounded-(--b-radius)"
        style={{ width: size, height: size }}
      />
    );
  const faviconSrc = favicons[faviconIdx];
  if (faviconSrc)
    return (
      <img
        src={faviconSrc}
        alt=""
        loading="lazy"
        onError={() =>
          setFaviconState({ key: faviconKey, idx: faviconIdx + 1 })
        }
        className="shrink-0 rounded-(--b-radius) object-contain"
        style={{ width: size, height: size }}
      />
    );
  return (
    <span
      aria-hidden="true"
      className="shrink-0 inline-flex items-center justify-center rounded-(--b-radius) font-medium"
      style={{
        width: size,
        height: size,
        fontSize: size * (icon ? 0.5 : 0.36),
        background: brandTile ? brandTile.bg : "var(--b-cement-200)",
        color: brandTile ? brandTile.fg : "var(--b-pitch)",
      }}
    >
      {icon ? (
        <FaIcon name={icon} className="" />
      ) : brandTile ? (
        brandTile.text
      ) : (
        lettersOf(name)
      )}
    </span>
  );
}
