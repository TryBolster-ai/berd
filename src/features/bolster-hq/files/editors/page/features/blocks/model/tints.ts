import { TINTS } from "@hq-shared/page/extensions.mjs";
import type { Node } from "@tiptap/pm/model";
import type { Transaction } from "@tiptap/pm/state";
import { setAttrs } from "./changes";
import type { Unit } from "./units";

/* Colors of blocks and of text. A color is a name such as "red", or "red-bg" for the
   space behind it. */

export interface TintChoice {
  /** Null takes the color away. */
  color: string | null;
  label: string;
}

const named = (color: string) => color[0].toUpperCase() + color.slice(1);
export const TEXT_TINTS: TintChoice[] = [
  { color: null, label: "Default" },
  ...TINTS.map((c: string) => ({ color: c, label: named(c) })),
];
export const BACK_TINTS: TintChoice[] = TINTS.map((c: string) => ({
  color: `${c}-bg`,
  label: `${named(c)} background`,
}));

/** How something looks in a color. The colors themselves are CSS variables, which are
    others in dark. */
export const tintStyle = (color: string | null) =>
  color?.endsWith("-bg")
    ? { background: `var(--b-tint-${color})` }
    : { color: color ? `var(--b-tint-${color})` : undefined };

/** A callout has its color as `tone`, always behind the text. */
export const tintOf = (node: Node): string | null =>
  node.type.name === "callout"
    ? node.attrs.tone && `${node.attrs.tone}-bg`
    : (node.attrs.tint ?? null);

const settingFor = (node: Node, color: string | null) => {
  if (node.type.name === "callout")
    return { tone: color?.replace(/-bg$/, "") ?? null };
  return node.type.spec.attrs?.tint ? { tint: color } : null;
};

/** The node with this color, or as it was if its kind has no colors. */
export const tinted = (node: Node, color: string | null): Node =>
  node.type.create(
    { ...node.attrs, ...settingFor(node, color) },
    node.content,
    node.marks,
  );

export function tintUnits(
  tr: Transaction,
  units: Unit[],
  color: string | null,
) {
  for (const { node, pos } of units)
    setAttrs(tr, pos, settingFor(node, color) ?? {});
}

/* The color someone used last, for the key that uses it again. */
const LAST_KEY = "bolster-hq:last-tint";
export function lastTint(): string {
  try {
    return localStorage.getItem(LAST_KEY) ?? "yellow-bg";
  } catch {
    return "yellow-bg";
  }
}
export function rememberTint(color: string | null) {
  if (!color) return;
  try {
    localStorage.setItem(LAST_KEY, color);
  } catch {
    // Without storage the key goes on using yellow.
  }
}
