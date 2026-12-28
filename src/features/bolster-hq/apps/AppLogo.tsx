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
const BORROWED = new Map([["google-sign-in", "google-admin"]]);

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
  appId === "bolster" || LOGOS.has(appId);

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
        background: "var(--b-cement-200)",
        color: "var(--b-pitch)",
      }}
    >
      {icon ? <FaIcon name={icon} className="" /> : lettersOf(name)}
    </span>
  );
}
