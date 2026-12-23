const words = (text) =>
  String(text ?? "")
    .toLowerCase()
    .match(/[\p{L}\p{N}]+/gu) ?? [];

/** "schedules" and "schedule", "quoting" and "quote" are the same word here. */
const stem = (word) =>
  word.length > 4 ? word.replace(/(ing|ies|es|ed|s|e|y)$/, "") : word;

/** How often what a product goes by turns up in a text. A name of two words has to
    turn up whole, or "change order" would match every "change". */
function hits(text, terms) {
  const inText = words(text).map(stem);
  const line = ` ${inText.join(" ")} `;
  return terms.filter((term) => {
    const wanted = words(term).map(stem).join(" ");
    return wanted && line.includes(` ${wanted} `);
  }).length;
}

/* The page it happened on, or a label somebody gave it, says more than the words
   chosen for it. */
const WEIGHT = { page: 4, title: 3, body: 1 };
const ENOUGH = 3;

/**
 * Which product a bug belongs to. `productId` is set only for a clear match, which is
 * at least one hit in the page or title and twice the points of the next product.
 * Otherwise a person decides, and `guessId` is the best guess to offer them.
 */
export function sortBug({ title, page, body, labels = [] }, products) {
  const place = [page ?? "", ...labels].join(" ").replace(/[/_-]+/g, " ");
  const scores = products
    .map(({ id, name, words: own }) => {
      const terms = [...new Set([name, ...own])];
      // Long texts mention many things in passing, so the body counts up to three.
      const score =
        WEIGHT.page * hits(place, terms) +
        WEIGHT.title * hits(title, terms) +
        WEIGHT.body * Math.min(3, hits(body, terms));
      return { id, score };
    })
    .sort((a, b) => b.score - a.score);
  const [best, next] = scores;
  if (!best?.score) return { productId: null, guessId: null };
  const clear = best.score >= ENOUGH && best.score >= 2 * (next?.score ?? 0);
  return { productId: clear ? best.id : null, guessId: best.id };
}

const SMALL_WORDS = new Set(
  "a an and are as at be bug by can cannot cant do does doesnt doing dont error for from get has have in is isnt issue it its not of on or that the this to when while will with wont work working".split(
    " ",
  ),
);
const telling = (text) =>
  new Set(
    words(text.replace(/['’]/g, ""))
      .filter((w) => !SMALL_WORDS.has(w))
      .map(stem),
  );

/** Whether two titles are about the same bug. Most of what they say has to be the
    same, because a wrong match hides a bug behind another. */
export function isSameBug(a, b) {
  const [one, two] = [telling(a), telling(b)];
  if (Math.min(one.size, two.size) < 2) return false;
  const shared = [...one].filter((w) => two.has(w)).length;
  return shared / new Set([...one, ...two]).size >= 0.7;
}

/** The order to fix them in: what a person put first, what stops people working, what
    hits the most companies, then the oldest. */
export const byUrgency = (a, b) =>
  Number(b.first) - Number(a.first) ||
  Number(b.stopsWork) - Number(a.stopsWork) ||
  b.companies.length - a.companies.length ||
  a.reportedAt.localeCompare(b.reportedAt);

export const FIXES_A_WEEK = 3;
const DAY = 86_400_000;
const isoDay = (date) => date.toISOString().slice(0, 10);

/**
 * The day a fix is planned for. One that stops people working is for today, whatever
 * else is planned. Others take the first Friday that has fewer than three.
 */
export function planDay({ stopsWork, now, taken }) {
  if (stopsWork) return isoDay(now);
  const friday = new Date(now);
  friday.setUTCDate(friday.getUTCDate() + ((5 - friday.getUTCDay() + 7) % 7));
  while (taken.filter((day) => day === isoDay(friday)).length >= FIXES_A_WEEK)
    friday.setTime(friday.getTime() + 7 * DAY);
  return isoDay(friday);
}
