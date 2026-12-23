import { useEffect, useState } from "react";
import type { DesignSystem } from "../../types";

/* The page a mock-up is shown in may load nothing, not even a font. So the fonts HQ has
   itself are written into it. Without this, a mock-up looked right only on computers that
   have Bolster's fonts installed. A font HQ does not have falls back as it does on any
   other page. */

const faces = new Map<string, Promise<string>>();

/** The first piece of a font that comes in pieces, which holds the letters of English. */
const hasLetters = (range: string) =>
  !range || /(^|,)\s*U\+0+(-|\?)/i.test(range);

const isFontFace = (rule: CSSRule): rule is CSSFontFaceRule =>
  rule.cssText.startsWith("@font-face");

function asDataUrl(file: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(file);
  });
}

async function writeFace({ style }: CSSFontFaceRule, base: string) {
  const file = /url\(["']?([^"')]+)/.exec(style.getPropertyValue("src"))?.[1];
  if (!file) return "";
  const res = await fetch(new URL(file, base));
  // A build without Bolster's licensed fonts has the rule and not the file.
  if (!res.ok || res.headers.get("content-type")?.includes("html")) return "";
  const own = ["font-family", "font-style", "font-weight"]
    .map((name) => `${name}: ${style.getPropertyValue(name)};`)
    .join(" ");
  return `@font-face { ${own} src: url("${await asDataUrl(await res.blob())}"); }`;
}

/** HQ's own upright fonts that `names` mentions, as CSS that needs nothing else. */
export async function fontCss(names: string): Promise<string> {
  const wanted = [...document.styleSheets].flatMap((sheet) => {
    const base = sheet.href ?? document.baseURI;
    let rules: CSSRule[];
    try {
      rules = [...sheet.cssRules];
    } catch {
      // Another site's, which a browser extension put here.
      return [];
    }
    return rules
      .filter((rule) => isFontFace(rule))
      .filter(({ style }) => {
        const family = style
          .getPropertyValue("font-family")
          .replace(/["']/g, "");
        return (
          names.includes(family) &&
          style.getPropertyValue("font-style") !== "italic" &&
          hasLetters(style.getPropertyValue("unicode-range"))
        );
      })
      .map((rule) => ({ rule, base }));
  });
  const written = await Promise.all(
    wanted.map(({ rule, base }) => {
      const face =
        faces.get(rule.cssText) ?? writeFace(rule, base).catch(() => "");
      faces.set(rule.cssText, face);
      return face;
    }),
  );
  return written.filter(Boolean).join("\n");
}

/** The fonts these design systems name. Empty until they are read. */
export function useMockupFonts(systems: DesignSystem[]): string {
  const names = systems
    .flatMap((s) => Object.values(s.values.type))
    .filter((value) => value.includes(","))
    .join("\n");
  const [css, setCss] = useState("");
  useEffect(() => {
    let left = false;
    void fontCss(names).then((read) => {
      if (!left) setCss(read);
    });
    return () => {
      left = true;
    };
  }, [names]);
  return css;
}
