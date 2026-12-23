import { type DateFormat, dateText } from "../model";
import { locale, today } from "../store/clock";

/* What settings are called on screen. */

export const NUMBER_NAMES: Record<string, string> = {
  plain: "1234.5",
  comma: "1,234.5",
  percent: "Percent",
  USD: "US dollar",
  EUR: "Euro",
  GBP: "Pound",
  CAD: "Canadian dollar",
  AUD: "Australian dollar",
  JPY: "Yen",
  CNY: "Yuan",
  INR: "Rupee",
  CHF: "Swiss franc",
  SEK: "Swedish krona",
  BRL: "Real",
  MXN: "Mexican peso",
};

/** A date in each format, as this person reads it. */
export const dateName = (format: DateFormat) =>
  format === "relative"
    ? "Today, tomorrow"
    : dateText({ start: today() }, { format, locale: locale() });

/** What can be said about all values of a column. */
export const TOTAL_NAMES: Record<string, string> = {
  all: "Show all",
  distinct: "Show different ones",
  count: "Count",
  filled: "Filled in",
  empty: "Empty",
  unique: "Different values",
  partFilled: "Percent filled in",
  partEmpty: "Percent empty",
  sum: "Sum",
  average: "Average",
  median: "Median",
  min: "Smallest",
  max: "Largest",
  range: "Range",
  earliest: "Earliest",
  latest: "Latest",
  span: "Days between",
  checked: "Ticked",
  unchecked: "Not ticked",
  partChecked: "Percent ticked",
};

/** The same at the foot of a table, where there is little room. */
export const SHORT_TOTALS: Record<string, string> = {
  ...TOTAL_NAMES,
  filled: "Filled",
  unique: "Different",
  partFilled: "Filled",
  partEmpty: "Empty",
  partChecked: "Ticked",
  span: "Span",
};
