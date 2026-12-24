import crypto from "node:crypto";
import { ProductError } from "./errors.mjs";
import { mondayOf } from "./impact.mjs";
import { needed, newId, nowIso, starIn, text } from "./store.mjs";

const MOST_BYTES = 1_000_000;
const MOST_PEOPLE = 1_000;
const MOST_WEEKS = 60;
/** Requests a minute with one key. */
const MOST_A_MINUTE = 120;

const hashOf = (key) => crypto.createHash("sha256").update(key).digest("hex");

async function readJson(req) {
  const chunks = [];
  let size = 0;
  for await (const chunk of req) {
    size += chunk.length;
    if (size > MOST_BYTES)
      throw new ProductError("That is too much at once", 413);
    chunks.push(chunk);
  }
  try {
    return JSON.parse(Buffer.concat(chunks).toString("utf8"));
  } catch {
    throw new ProductError("Send it as JSON");
  }
}

const whole = (value, what) => {
  const n = Number(value);
  if (!Number.isInteger(n) || n < 0 || n > 1_000_000_000)
    throw new ProductError(`${what} has to be a whole number from 0 up`);
  return n;
};
/** What is not sent stays "not measured". It must not become 0. */
const wholeOrNull = (value, what) =>
  value === undefined || value === null ? null : whole(value, what);

/**
 * How Bolster's own server tells HQ how much each product is used, and about bugs
 * customers report. It is the only part of products that works without sign-in: a key
 * does instead, and only its hash is kept here.
 *
 * Numbers come once a week for each product, already counted. HQ never gets what a
 * customer did, only how often.
 *
 * `onFirstUse()` is called when a key is used for the first time. Until then Apps says
 * that nothing has come in, and whoever set it up is watching for that to change.
 */
export function createIntake({ db, store, bugs, onFirstUse }) {
  const recent = new Map();

  async function keyOf(req) {
    const [, key] =
      /^Bearer (\S{20,200})$/.exec(req.headers.authorization ?? "") ?? [];
    const row =
      key &&
      (await db.queryOne(
        "SELECT id, last_used_at FROM pm_keys WHERE hash = ?",
        [hashOf(key)],
      ));
    if (!row) throw new ProductError("Not accepted", 401);
    const minute = Math.floor(Date.now() / 60_000);
    const used = recent.get(row.id);
    const count = used?.minute === minute ? used.count + 1 : 1;
    recent.set(row.id, { minute, count });
    if (count > MOST_A_MINUTE)
      throw new ProductError("Too many requests. Wait a minute", 429);
    await db.exec("UPDATE pm_keys SET last_used_at = ? WHERE id = ?", [
      nowIso(),
      row.id,
    ]);
    if (!row.last_used_at) onFirstUse();
  }

  async function productNamed(name) {
    const products = await store.list();
    const wanted = text(name, 100).toLowerCase();
    const found = products.find(
      (p) => p.handle === wanted || p.name.toLowerCase() === wanted,
    );
    if (!found)
      throw new ProductError(
        `There is no product "${wanted}". There is ${products.map((p) => p.handle).join(", ")}`,
      );
    return found;
  }

  async function addWeek(product, input) {
    if (
      !/^\d{4}-\d{2}-\d{2}$/.test(input?.week ?? "") ||
      Number.isNaN(Date.parse(input.week))
    )
      throw new ProductError("Give the week as its Monday, like 2026-12-21");
    const week = mondayOf(input.week);
    const people = Array.isArray(input.persons)
      ? input.persons.slice(0, MOST_PEOPLE)
      : [];
    // Whole weeks replace whole weeks, so sending one again puts it right.
    await db.transaction(async (tx) => {
      await tx.exec("DELETE FROM pm_usage WHERE product_id = ? AND week = ?", [
        product.id,
        week,
      ]);
      await tx.exec(
        `INSERT INTO pm_usage
         (product_id, week, people, uses, everyone, first_time, started, finished, failed, north_star)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          product.id,
          week,
          whole(input.people, "people"),
          whole(input.uses, "uses"),
          wholeOrNull(input.everyone, "everyone"),
          wholeOrNull(input.firstTime, "firstTime"),
          wholeOrNull(input.started, "started"),
          wholeOrNull(input.finished, "finished"),
          wholeOrNull(input.failed, "failed"),
          starIn(product, week),
        ],
      );
      await tx.exec("DELETE FROM pm_people WHERE product_id = ? AND week = ?", [
        product.id,
        week,
      ]);
      const seen = new Set();
      for (const person of people) {
        const id = needed(person?.id, "The id of a person", 100);
        if (seen.has(id)) continue;
        seen.add(id);
        const url = text(person.recordingUrl, 500);
        await tx.exec(
          `INSERT INTO pm_people (product_id, week, person_id, name, company, uses, recording_url)
           VALUES (?, ?, ?, ?, ?, ?, ?)`,
          [
            product.id,
            week,
            id,
            text(person.name, 100) || id,
            text(person.company, 100),
            whole(person.uses, "uses"),
            // It becomes a link people press.
            /^https:\/\//i.test(url) ? url : "",
          ],
        );
      }
    });
  }

  return {
    async handle({ req, pathname }) {
      const prefix = "/api/v1/product-data/";
      if (!pathname.startsWith(prefix) || req.method !== "POST") return null;
      const what = pathname.slice(prefix.length);
      if (!["usage", "bugs"].includes(what)) return null;
      await keyOf(req);
      const input = await readJson(req);
      if (what === "usage") {
        const weeks = Array.isArray(input) ? input : [input];
        if (weeks.length > MOST_WEEKS)
          throw new ProductError(`Send up to ${MOST_WEEKS} weeks at once`);
        const told = new Set();
        for (const week of weeks) {
          const product = await productNamed(week?.product);
          await addWeek(product, week);
          told.add(product.id);
        }
        for (const id of told) store.announce(id);
        return { status: 202, body: { ok: true, weeks: weeks.length } };
      }
      const company = text(input.company, 100);
      const id = await bugs.add({
        source: "bolster",
        externalId: needed(input.id, "The id of the report", 200),
        fromCustomer: true,
        productId: input.product
          ? (await productNamed(input.product)).id
          : undefined,
        title: input.title,
        body: input.text,
        page: input.page,
        companies: company ? [company] : [],
        stopsWork: Boolean(input.stopsWork),
        reportedBy: input.reportedBy || company || "A customer",
        url: "",
      });
      return { status: 202, body: { ok: true, known: !id } };
    },

    /** Who may send. Never the keys themselves. */
    async keys() {
      const rows = await db.queryAll(
        "SELECT id, name, created_by, created_at, last_used_at FROM pm_keys ORDER BY created_at ASC",
      );
      return rows.map((k) => ({
        id: k.id,
        name: k.name,
        createdBy: k.created_by,
        createdAt: k.created_at,
        lastUsedAt: k.last_used_at,
      }));
    },
    /** The key itself is given back once and never again. */
    async createKey(userId, name) {
      const id = newId("key");
      const key = `hqdata_${crypto.randomBytes(24).toString("hex")}`;
      await db.exec(
        "INSERT INTO pm_keys (id, hash, name, created_by, created_at) VALUES (?, ?, ?, ?, ?)",
        [id, hashOf(key), needed(name, "A name", 60), userId, nowIso()],
      );
      store.announce();
      return { id, key };
    },
    async removeKey(id) {
      await db.exec("DELETE FROM pm_keys WHERE id = ?", [id]);
      recent.delete(id);
      store.announce();
    },
  };
}
