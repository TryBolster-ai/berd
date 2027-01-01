const NOTHING = "–";

/** Writes amounts in the currency of a hub. Whole ones: cents do not matter in what ads
    cost. `exact` is for what somebody is paid. What is not known is a dash, never zero. */
export function moneyIn(currency: string, { exact = false } = {}) {
  const format = new Intl.NumberFormat("en-US", {
    style: "currency",
    currency,
    ...(exact ? {} : { maximumFractionDigits: 0 }),
  });
  return (amount: number | null | undefined) =>
    amount == null ? NOTHING : format.format(amount);
}

/** How many times its cost something brought in. */
export const times = (n: number | null | undefined, digits = 2) =>
  n == null ? NOTHING : `${n.toFixed(digits)}x`;

export const count = (n: number) =>
  n.toLocaleString("en-US", { maximumFractionDigits: 1 });

/** "1 ad", "3 ads". */
export const counted = (n: number, what: string) =>
  `${count(n)} ${what}${n === 1 ? "" : "s"}`;

/** A moment in a film, such as 0:07. */
export const clock = (sec: number) => {
  const s = Math.max(0, Math.round(sec));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
};
