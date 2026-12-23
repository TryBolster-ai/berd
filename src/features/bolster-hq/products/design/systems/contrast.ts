import type { SystemValues } from "../../types";

/** Red, green and blue from 0 to 1. null for what cannot be read off the text, such as a
    colour that lets the one behind it through. */
function parse(colour: string): number[] | null {
  const text = colour.trim().toLowerCase();
  const hex = /^#([0-9a-f]{3}|[0-9a-f]{6})$/.exec(text)?.[1];
  if (hex)
    return (
      (hex.length === 3 ? [...hex].map((c) => c + c) : hex.match(/../g))?.map(
        (c) => Number.parseInt(c, 16) / 255,
      ) ?? null
    );
  const rgb = /^rgb\((\d+)[\s,]+(\d+)[\s,]+(\d+)\)$/.exec(text);
  return rgb ? rgb.slice(1).map((n) => Math.min(255, Number(n)) / 255) : null;
}

const brightness = (rgb: number[]) => {
  const [r, g, b] = rgb.map((c) =>
    c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4,
  );
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};

/** How far text stands out from what is behind it, from 1 to 21, as WCAG counts it.
    null when it cannot be measured. */
export function contrast(text: string, behind: string): number | null {
  const [a, b] = [parse(text), parse(behind)];
  if (!a || !b) return null;
  const [low, high] = [brightness(a), brightness(b)].sort((x, y) => x - y);
  return (high + 0.05) / (low + 0.05);
}

/** Under this, people with weaker eyes cannot read normal text. */
export const EASY_TO_READ = 4.5;

/** Cut and not rounded: 4.49 is not enough, and must not read as 4.5. */
export const toOne = (ratio: number) => `${Math.floor(ratio * 10) / 10} to 1`;

/** What a colour is read on, by its name. "Button text" is read on Button, other text on
    a card, and so is a colour that has a fill of its own, such as Danger. null for one
    that text is never written in. */
export function readOn(
  name: string,
  colours: SystemValues["colours"],
): string | null {
  const on = /^(.+) text$/i.exec(name)?.[1];
  if (on && on in colours) return on;
  const isInk = /\btext$/i.test(name) || `${name} fill` in colours;
  return isInk && "Card" in colours ? "Card" : null;
}
