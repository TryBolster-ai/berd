/* Numbers as people write and read them. */

const formats = new Map();
const formatter = (locale, options) => {
  const key = `${locale}:${JSON.stringify(options)}`;
  let made = formats.get(key);
  if (!made) {
    made = new Intl.NumberFormat(locale, options);
    formats.set(key, made);
  }
  return made;
};

/** Half a dozen digits hide what a computer adds to 0.1 + 0.2. */
const MOST_DIGITS = 6;

export function numberText(
  value,
  { format = "plain", decimals = null } = {},
  locale = "en",
) {
  if (typeof value !== "number" || !Number.isFinite(value)) return "";
  const digits =
    decimals === null
      ? { maximumFractionDigits: MOST_DIGITS }
      : { minimumFractionDigits: decimals, maximumFractionDigits: decimals };
  if (format === "plain")
    return formatter(locale, { ...digits, useGrouping: false }).format(value);
  if (format === "comma") return formatter(locale, digits).format(value);
  if (format === "percent")
    return `${formatter(locale, decimals === null ? { maximumFractionDigits: 2 } : digits).format(value * 100)}%`;
  return formatter(locale, {
    style: "currency",
    currency: format,
    // As many decimals as the currency has, so that prices line up.
    ...(decimals !== null && digits),
  }).format(value);
}

const CODES = "USD|EUR|GBP|CAD|AUD|NZD|JPY|CNY|INR|CHF|SEK|NOK|DKK|PLN|BRL|MXN";
const MONEY = new RegExp(
  `^([-+(]?)\\s*(?:(?:${CODES})|[A-Z]{0,2}\\p{Sc})\\s*|\\s*(?:(?:${CODES})|\\p{Sc})(\\)?)$`,
  "gu",
);

/**
 * Reads "1,234.50", "1.234,50", "$12", "(3)" or "45%". Null when it is no number, so
 * that "3 apples" is not quietly turned into 3.
 */
export function readNumber(text) {
  if (typeof text === "number") return Number.isFinite(text) ? text : null;
  let clean = String(text ?? "")
    .trim()
    .replace("\u2212", "-")
    .replace(MONEY, "$1$2")
    // "1 234" and "1'234" are a thousand too.
    .replace(/(\d)[\s\u00a0\u202f'\u2019](?=\d{3}(?!\d))/g, "$1");
  const percent = /%$/.test(clean);
  if (percent) clean = clean.slice(0, -1).trim();
  const negative = /^\(.+\)$/.test(clean);
  if (negative) clean = clean.slice(1, -1);
  const comma = clean.lastIndexOf(",");
  const dot = clean.lastIndexOf(".");
  if (comma >= 0 && dot >= 0)
    // The one that comes last divides whole from part.
    clean =
      comma > dot
        ? clean.replace(/\./g, "").replace(",", ".")
        : clean.replace(/,/g, "");
  else if (comma >= 0)
    // "1,234" is a thousand and "1,5" is one and a half.
    clean = /^[-+]?\d{1,3}(,\d{3})+$/.test(clean)
      ? clean.replace(/,/g, "")
      : clean.replace(",", ".");
  else if (/^[-+]?\d{1,3}(\.\d{3}){2,}$/.test(clean))
    clean = clean.replace(/\./g, "");
  if (!/^[-+]?(\d+\.?\d*|\.\d+)(e[-+]?\d+)?$/i.test(clean)) return null;
  const n = (Number(clean) * (negative ? -1 : 1)) / (percent ? 100 : 1);
  // 45% is 0.45 and not 0.45000000000000001.
  return Number.isFinite(n) ? Number(n.toPrecision(15)) : null;
}
