import { asDate, readDate } from "../dates.mjs";
import { readNumber } from "../numbers.mjs";
import { FormulaError } from "./read.mjs";

/* Reads what a function was given as what it needs. Says so in words when it cannot. */

export const MAX_LENGTH = 100_000;

export const isDate = (v) => Boolean(v && typeof v === "object" && v.start);
export const isNothing = (v) =>
  v === null ||
  v === undefined ||
  v === "" ||
  v === 0 ||
  v === false ||
  (Array.isArray(v) && v.length === 0);

export const asNumber = (v) => {
  if (v === null || v === undefined || v === "") return 0;
  if (typeof v === "number") return v;
  if (typeof v === "boolean") return v ? 1 : 0;
  if (Array.isArray(v) && v.length === 1) return asNumber(v[0]);
  const n = typeof v === "string" ? readNumber(v) : null;
  if (n === null)
    throw new FormulaError(
      isDate(v) ? "A date is used as a number" : `"${v}" is not a number`,
    );
  return n;
};
export const asList = (v) =>
  Array.isArray(v) ? v : v === null || v === undefined || v === "" ? [] : [v];
export const asMoment = (v) => {
  if (v === null || v === undefined || v === "") return null;
  if (isDate(v)) return v;
  if (Array.isArray(v) && v.length === 1) return asMoment(v[0]);
  const read = typeof v === "string" ? readDate(v) : null;
  if (!read) throw new FormulaError("A date is needed here");
  return read;
};

const UNITS = [
  "years",
  "quarters",
  "months",
  "weeks",
  "days",
  "hours",
  "minutes",
];
export const asUnit = (v) => {
  const word = String(v ?? "").toLowerCase();
  const unit = UNITS.find((u) => u === word || u === `${word}s`);
  if (!unit)
    throw new FormulaError(
      `Write a unit such as "days", one of ${UNITS.join(", ")}`,
    );
  return unit;
};
export const long = (text) => {
  if (text.length > MAX_LENGTH)
    throw new FormulaError("This gives too much text");
  return text;
};
export const numbers = (values) =>
  values
    .flat(9)
    .filter((v) => !(v === null || v === undefined || v === ""))
    .map(asNumber);
export const onDate = (work) => (v) => {
  const date = asMoment(v);
  return date && work(asDate(date.start), date);
};
