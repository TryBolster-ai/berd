import { FaIcon, type FaIconName } from "../components/FaIcon";
import { HqMark } from "../components/HqMark";

/* The logo of every app in catalog.ts, as `logos/<id>.webp`: 96 by 96, and opaque to the
   edge, so that a dark logo can be seen in the dark too. The company's colours are kept.

   They come with HQ and are never fetched from a logo service or from the app, because
   that would tell it which tools the company uses. An app that is added to the catalog
   needs one here, which a test keeps. Almost all of them used to show as two letters,
   because only the few in Font Awesome had a logo. */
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

/** An app's logo, or its initials when HQ has none for it, as for a website that somebody
    added. */
export function AppLogo({
  appId,
  name,
  size = 40,
}: {
  appId?: string;
  name: string;
  size?: number;
}) {
  const logo = LOGOS.get(BORROWED.get(appId ?? "") ?? appId ?? "");
  const icon = ICONS.get(appId ?? "");
  if (appId === "bolster")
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
