import fs from "node:fs";
import { strToU8, zipSync } from "fflate";

/* What the three have in common: how such a file is packed, and how it looks. */

export const FONT = "Arial";
const HEAD = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n';
/** What the names of all three begin with. */
export const OFFICE = "http://schemas.openxmlformats.org/officeDocument/2006";
const PACKAGE = "http://schemas.openxmlformats.org/package/2006";
export const DRAWING = "http://schemas.openxmlformats.org/drawingml/2006/main";
const TYPE = "application/vnd.openxmlformats-officedocument";

const relations = (list) =>
  `<Relationships xmlns="${PACKAGE}/relationships">${list
    .map(
      ([type, target], i) =>
        `<Relationship Id="rId${i + 1}" Type="${OFFICE}/relationships/${type}" Target="${target}"/>`,
    )
    .join("")}</Relationships>`;

/** @param parts `{ path: [content type, xml] }` */
export function save(name, main, parts, relationsOf = {}) {
  const files = {
    "[Content_Types].xml": `<Types xmlns="${PACKAGE}/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/>${Object.entries(
      parts,
    )
      .map(
        ([path, [type]]) =>
          `<Override PartName="/${path}" ContentType="${TYPE}.${type}+xml"/>`,
      )
      .join("")}</Types>`,
    "_rels/.rels": relations([["officeDocument", main]]),
    ...Object.fromEntries(
      Object.entries(parts).map(([path, [, xml]]) => [path, xml]),
    ),
    ...Object.fromEntries(
      Object.entries(relationsOf).map(([path, list]) => [
        path.replace(/([^/]+)$/, "_rels/$1.rels"),
        relations(list),
      ]),
    ),
  };
  const zip = zipSync(
    Object.fromEntries(
      Object.entries(files).map(([path, xml]) => [path, strToU8(HEAD + xml)]),
    ),
    // The same bytes every time.
    { level: 9, mtime: new Date(1980, 0, 2) },
  );
  fs.writeFileSync(
    new URL(`../../server/files/blank/new.${name}`, import.meta.url),
    zip,
  );
}

const COLORS = {
  dk1: "1E1C1A",
  lt1: "FFFFFF",
  dk2: "44403B",
  lt2: "F6F4F1",
  accent1: "084BFF",
  accent2: "0C8A4D",
  accent3: "E8590C",
  accent4: "7C3AED",
  accent5: "0E7490",
  accent6: "D6336C",
  hlink: "084BFF",
  folHlink: "7C3AED",
};
const fill = '<a:solidFill><a:schemeClr val="phClr"/></a:solidFill>';
const line = (width) =>
  `<a:ln w="${width}">${fill}<a:prstDash val="solid"/></a:ln>`;
const effect = "<a:effectStyle><a:effectLst/></a:effectStyle>";
const font = `<a:latin typeface="${FONT}"/><a:ea typeface=""/><a:cs typeface=""/>`;
/** Colours and fonts, the same in all three. */
export const theme = `<a:theme xmlns:a="${DRAWING}" name="HQ"><a:themeElements><a:clrScheme name="HQ">${Object.entries(
  COLORS,
)
  .map(([name, rgb]) => `<a:${name}><a:srgbClr val="${rgb}"/></a:${name}>`)
  .join(
    "",
  )}</a:clrScheme><a:fontScheme name="HQ"><a:majorFont>${font}</a:majorFont><a:minorFont>${font}</a:minorFont></a:fontScheme><a:fmtScheme name="HQ"><a:fillStyleLst>${fill.repeat(3)}</a:fillStyleLst><a:lnStyleLst>${line(6350)}${line(12700)}${line(19050)}</a:lnStyleLst><a:effectStyleLst>${effect.repeat(3)}</a:effectStyleLst><a:bgFillStyleLst>${fill.repeat(3)}</a:bgFillStyleLst></a:fmtScheme></a:themeElements></a:theme>`;
