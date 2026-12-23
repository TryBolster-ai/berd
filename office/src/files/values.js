/* What the values of a text table are: numbers, days, or text. See tables.js.

   A wrong guess here changes what somebody has, so only what is plain becomes a number or
   a day. 0041 and a long card number stay as they are written, since a sheet would drop
   the zeros and the last digits. */

/** Beyond this a sheet makes zeros of the last ones. */
const MOST_DIGITS = 15;
const DAY_MS = 86_400_000;
/** Day 0 of a sheet. */
const START = Date.UTC(1899, 11, 30);

const NUMBER = /^[-+]?(0|[1-9]\d*)(\.\d+)?(e[-+]?\d{1,3})?$/i;
const GROUPED = /^[-+]?[1-9]\d{0,2}(,\d{3})+(\.\d+)?$/;
const swap = (text) =>
  text.replace(/[.,]/g, (char) => (char === "." ? "," : "."));

/** @param isComma whether a comma stands before the decimals, as in 1.234,50
    @returns the number, or null */
export function numberIn(text, isComma) {
  // 1.500 is a price in one country and one and a half in another. Only with decimals
  // behind it, or a second group, there is no doubt.
  if (isComma && /^[-+]?\d{1,3}\.\d{3}$/.test(text)) return null;
  const plain = isComma ? swap(text) : text;
  const digits = GROUPED.test(plain) ? plain.replaceAll(",", "") : plain;
  if (!NUMBER.test(digits)) return null;
  const count = digits.replace(/e.*$/i, "").replace(/\D/g, "").length;
  return count > MOST_DIGITS ? null : Number(digits);
}

function dayOf(year, month, day) {
  const time = Date.UTC(year, month - 1, day);
  const date = new Date(time);
  // The 31st of February would become a day in March. Before 1900 there are no days.
  const isReal = date.getUTCMonth() === month - 1 && date.getUTCDate() === day;
  return isReal && year >= 1901 && year < 10_000
    ? (time - START) / DAY_MS
    : null;
}

const ISO = /^(\d{4})-(\d\d)-(\d\d)(?:[T ](\d\d):(\d\d)(?::(\d\d))?)?$/;
const DOTS = /^(\d{1,2})\.(\d{1,2})\.(\d{4})$/;
const SLASHES = /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/;

/** Whether the day or the month comes first in 3/4/2025. One value above 12 says it for
    its whole column. Otherwise nobody can know, and they stay text.
    @returns "day", "month" or null */
export function orderOf(texts) {
  const [first, second] = [[], []];
  for (const text of texts) {
    const found = SLASHES.exec(text);
    if (!found) continue;
    first.push(Number(found[1]));
    second.push(Number(found[2]));
  }
  const isDay = first.some((n) => n > 12);
  const isMonth = second.some((n) => n > 12);
  if (isDay === isMonth) return null;
  return isDay ? "day" : "month";
}

/** @param order see orderOf
    @returns {{day: number, hasTime: boolean}}, or null */
export function dayIn(text, order) {
  const iso = ISO.exec(text);
  if (iso) {
    const [year, month, day, h = 0, m = 0, s = 0] = iso
      .slice(1)
      .map((n) => Number(n ?? 0));
    const start = dayOf(year, month, day);
    if (start === null || h > 23 || m > 59 || s > 59) return null;
    return {
      day: start + (h * 3600 + m * 60 + s) / 86_400,
      hasTime: iso[4] !== undefined,
    };
  }
  const dots = DOTS.exec(text);
  const slashes = order && SLASHES.exec(text);
  const [, a, b, year] = dots ?? slashes ?? [];
  if (!year) return null;
  const isDayFirst = dots || order === "day";
  const [day, month] = isDayFirst ? [a, b] : [b, a];
  const start = dayOf(Number(year), Number(month), Number(day));
  return start === null ? null : { day: start, hasTime: false };
}
