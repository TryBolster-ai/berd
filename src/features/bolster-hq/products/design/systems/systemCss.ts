import type { CSSProperties } from "react";
import type { SystemValues } from "../../types";

/** "Muted text" becomes "muted-text". */
const kebab = (name: string) =>
  name
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "");

/* People and product managers type these values, and they end up inside a style tag. One
   that could end the tag, or the rule it is in, is cut. One with an open quote or bracket
   would swallow every value after it, so it is left out. So is one that fetches something:
   the samples on the design systems page are part of HQ, and HQ asks nobody else for it. */
function safe(value: string): string | null {
  const text = value.replace(/[<>{};\\]|\/\*|\*\//g, "").replace(/\s+/g, " ");
  const count = (mark: string) => text.split(mark).length - 1;
  return /(url|image|image-set|src)\(/i.test(text) ||
    count('"') % 2 ||
    count("'") % 2 ||
    count("(") !== count(")")
    ? null
    : text.trim();
}

/** A design system as CSS variables: --colour-muted-text, --type-page-title,
    --shape-card-corner. Mock-ups are written with these names, and the server tells
    product managers the same ones. */
function variables(values: SystemValues, dark: boolean): [string, string][] {
  const groups = [
    [
      "colour",
      Object.entries(values.colours).map(
        ([name, pair]) => [name, dark ? pair.dark : pair.light] as const,
      ),
    ],
    ["type", Object.entries(values.type)],
    ["shape", Object.entries(values.shape)],
  ] as const;
  return groups.flatMap(([group, entries]) =>
    entries.flatMap(([name, value]): [string, string][] => {
      const clean = safe(value);
      return clean && kebab(name) ? [[`--${group}-${kebab(name)}`, clean]] : [];
    }),
  );
}

/** For the top of a page, so that one mock-up can be looked at in any design system, and
    in light or dark. */
export const systemCss = (values: SystemValues, dark: boolean) =>
  `:root {
color-scheme: ${dark ? "dark" : "light"};
${variables(values, dark)
  .map(([name, value]) => `${name}: ${value};`)
  .join("\n")}
}`;

/** For one part of an HQ page, to show samples in without changing HQ. */
export const systemStyle = (values: SystemValues, dark: boolean) =>
  Object.fromEntries(variables(values, dark)) as CSSProperties;
