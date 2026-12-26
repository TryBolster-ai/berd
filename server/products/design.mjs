import { ProductError } from "./errors.mjs";
import { DEFAULT_SETTINGS, needed, newId, nowIso, text } from "./store.mjs";

/* The look of Bolster, from its design system. HQ's own copy of the same values is in
   src/features/bolster-hq/bolster-hq.css. */
const BOLSTER = {
  colours: {
    Page: { light: "#f7f6f3", dark: "#141213" },
    Card: { light: "#ffffff", dark: "#242123" },
    Text: { light: "#1c1a1b", dark: "#f4f3f4" },
    "Muted text": { light: "#6b6467", dark: "#c3bec1" },
    Line: { light: "#e5e3e0", dark: "#443f41" },
    "Input line": { light: "#ccc7c4", dark: "#443f41" },
    Fill: { light: "#f2efe8", dark: "#363335" },
    Accent: { light: "#084bff", dark: "#779cff" },
    "Accent fill": { light: "#ebf5ff", dark: "#28324f" },
    Yellow: { light: "#fbff00", dark: "#fbff00" },
    Button: { light: "#1c1a1b", dark: "#fbff00" },
    "Button text": { light: "#fbff00", dark: "#1c1a1b" },
    Danger: { light: "#c32121", dark: "#eb8c8c" },
    "Danger fill": { light: "#fff0f0", dark: "#491718" },
    Warning: { light: "#75490a", dark: "#f6ce95" },
    "Warning fill": { light: "#fff3e2", dark: "#553913" },
  },
  type: {
    Font: '"Cera Pro", ui-sans-serif, system-ui, sans-serif',
    "Heading font":
      '"Space Grotesk Variable", "Space Grotesk", "Cera Pro", ui-sans-serif, sans-serif',
    "Page title": "20px",
    "Card title": "16px",
    Body: "14px",
    Small: "12px",
  },
  shape: {
    "Card corner": "12px",
    "Button corner": "8px",
    "Input corner": "6px",
    "Card padding": "20px",
    Gap: "16px",
    "Button height": "32px",
  },
};
const BOLSTER_RULES = `- Weights stop at medium (500). Body text is never bold.
- One main button on a screen. It is black with yellow text, and yellow with black text in dark mode.
- Cards have a thin line and no shadow.
- Sentence case everywhere. No exclamation marks.
- Everything works in light and dark, and at 390px wide.`;

const GROUPS = ["colours", "type", "shape"];
const MOST_HTML = 60_000;
const NAME = /^[\p{L}\p{N}][\p{L}\p{N} -]{0,39}$/u;

/**
 * A mock-up without what could run or load something. The page that shows it blocks
 * both as well, so this is the second lock and not the only one.
 */
export function cleanHtml(html) {
  const clean = String(html ?? "")
    .replace(/<!doctype[^>]*>|<\/?(html|head|body)\b[^>]*>/gi, "")
    .replace(/<(script|iframe|object|noscript)\b[\s\S]*?<\/\1\s*>/gi, "")
    .replace(
      /<\/?(script|iframe|object|embed|link|meta|base|form|noscript)\b[^>]*>?/gi,
      "",
    )
    .replace(/\son\w+\s*=\s*("[^"]*"|'[^']*'|[^\s>]+)/gi, "")
    .replace(/(href|src|action)\s*=\s*(["'])\s*javascript:[^"']*\2/gi, "")
    .trim();
  if (clean.length > MOST_HTML)
    throw new ProductError("The mock-up is too large. Draw it with less");
  return clean;
}

/**
 * The two sizes of a drawing, clean. Always both: a mock-up that forgets the phone is how
 * screens come out broken there. For whoever reads an answer as well, so that an agent is
 * told while it can still draw it again.
 */
export function cleanDrawing({ desktop, phone }) {
  const clean = { desktop: cleanHtml(desktop), phone: cleanHtml(phone) };
  if (!clean.desktop || !clean.phone)
    throw new ProductError("Draw it for desktop and for phone");
  return clean;
}

/** Only values with a name and a type HQ can show, or the page could not draw them. */
function readOwn(own) {
  const out = {};
  for (const group of GROUPS) {
    const values = own?.[group];
    if (!values || typeof values !== "object") continue;
    out[group] = Object.fromEntries(
      Object.entries(values)
        .slice(0, 80)
        .map(([name, value]) => {
          if (!NAME.test(name))
            throw new ProductError(`"${name}" cannot be the name of a value`);
          const one = (v) => needed(v, `The value of ${name}`, 200);
          return [
            name,
            group === "colours"
              ? { light: one(value?.light), dark: one(value?.dark) }
              : one(value),
          ];
        }),
    );
  }
  return out;
}

/**
 * Design systems, the screens of each product and the mock-ups drawn for them.
 *
 * A design system can follow another one: it takes every value it does not set itself,
 * so a new blue in Bolster is a new blue in each one that follows it.
 */
export function createDesign({ db, store }) {
  async function systems() {
    const rows = await db.queryAll(
      "SELECT * FROM pm_systems ORDER BY created_at ASC, id ASC",
    );
    const users = await store.list();
    const byId = new Map(rows.map((r) => [r.id, r]));
    const valuesOf = (row) => {
      const own = JSON.parse(row.values_json);
      const parent = byId.get(row.parent_id);
      const from = parent ? valuesOf(parent) : {};
      return Object.fromEntries(
        GROUPS.map((g) => [g, { ...from[g], ...own[g] }]),
      );
    };
    return rows.map((row) => ({
      id: row.id,
      name: row.name,
      parentId: byId.has(row.parent_id) ? row.parent_id : null,
      own: JSON.parse(row.values_json),
      values: valuesOf(row),
      rules: row.rules,
      // New products start with it, so it can never be removed.
      isDefault: row.id === DEFAULT_SETTINGS.designSystemId,
      usedBy: users
        .filter((p) => p.settings.designSystemId === row.id)
        .map((p) => p.name),
      updatedAt: row.updated_at,
    }));
  }

  async function system(id) {
    const all = await systems();
    // Its own may be gone, and Bolster's is always there.
    return (
      all.find((s) => s.id === id) ??
      all.find((s) => s.id === DEFAULT_SETTINGS.designSystemId)
    );
  }
  async function mustHave(id) {
    const found = (await systems()).find((s) => s.id === id);
    if (!found) throw new ProductError("That design system is gone", 404);
    return found;
  }
  async function screen(productId, id) {
    const row = await db.queryOne(
      "SELECT * FROM pm_screens WHERE id = ? AND product_id = ?",
      [String(id ?? ""), productId],
    );
    if (!row) throw new ProductError("That screen is no longer there", 404);
    return row;
  }

  return {
    systems,
    system,

    async seed() {
      const now = nowIso();
      await db.exec(
        `INSERT INTO pm_systems (id, name, values_json, rules, created_at, updated_at)
         VALUES (?, 'Bolster', ?, ?, ?, ?) ON CONFLICT (id) DO NOTHING`,
        [
          DEFAULT_SETTINGS.designSystemId,
          JSON.stringify(BOLSTER),
          BOLSTER_RULES,
          now,
          now,
        ],
      );
    },

    async createSystem(userId, { name, parentId }) {
      const parent = parentId ? await mustHave(parentId) : null;
      const id = newId("system");
      const now = nowIso();
      await db.exec(
        `INSERT INTO pm_systems
         (id, name, parent_id, values_json, rules, created_by, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          id,
          needed(name, "A name", 60),
          parent?.id ?? null,
          // Without one to follow, mock-ups still need a page, a card and a text colour.
          JSON.stringify(parent ? {} : BOLSTER),
          parent?.rules ?? "",
          userId,
          now,
          now,
        ],
      );
      store.announce();
      return mustHave(id);
    },

    async updateSystem(id, { name, rules, own }) {
      const now = await mustHave(id);
      const clean = own === undefined ? now.own : readOwn(own);
      // Whoever follows nobody has nowhere else to take a value from.
      if (!now.parentId)
        for (const group of GROUPS)
          for (const key of Object.keys(now.own[group] ?? {}))
            if (own !== undefined && !clean[group]?.[key])
              throw new ProductError(
                `${now.name} follows no other design system, so it needs its own ${key}`,
              );
      await db.exec(
        "UPDATE pm_systems SET name = ?, rules = ?, values_json = ?, updated_at = ? WHERE id = ?",
        [
          name === undefined ? now.name : needed(name, "A name", 60),
          rules === undefined ? now.rules : text(rules, 6_000),
          JSON.stringify(clean),
          nowIso(),
          id,
        ],
      );
      store.announce();
    },

    async removeSystem(id) {
      const found = await mustHave(id);
      if (id === DEFAULT_SETTINGS.designSystemId)
        throw new ProductError(
          "This is the one every new product starts with, so it stays",
        );
      if (found.usedBy.length)
        throw new ProductError(
          `${found.usedBy.join(", ")} still uses it. Choose another one there first`,
        );
      if ((await systems()).some((s) => s.parentId === id))
        throw new ProductError("Another design system follows it");
      await db.exec("DELETE FROM pm_systems WHERE id = ?", [id]);
      store.announce();
    },

    async screens(productId) {
      const rows = await db.queryAll(
        "SELECT * FROM pm_screens WHERE product_id = ? ORDER BY position ASC, id ASC",
        [productId],
      );
      return rows.map((r) => ({
        id: r.id,
        name: r.name,
        position: Number(r.position),
        desktopPicture: r.desktop_picture,
        phonePicture: r.phone_picture,
        picturedAt: r.pictured_at,
      }));
    },

    async addScreen(productId, name) {
      const id = newId("screen");
      const last = await db.queryOne(
        "SELECT MAX(position) AS position FROM pm_screens WHERE product_id = ?",
        [productId],
      );
      await db.exec(
        "INSERT INTO pm_screens (id, product_id, name, position, created_at) VALUES (?, ?, ?, ?, ?)",
        [
          id,
          productId,
          needed(name, "A name", 80),
          Number(last?.position ?? 0) + 1,
          nowIso(),
        ],
      );
      store.announce(productId);
      return id;
    },

    async updateScreen(productId, id, patch) {
      const now = await screen(productId, id);
      const picture = (key, before) =>
        patch[key] === undefined
          ? before
          : patch[key] === null
            ? null
            : needed(patch[key], "The picture", 80);
      await db.exec(
        "UPDATE pm_screens SET name = ?, desktop_picture = ?, phone_picture = ?, pictured_at = ? WHERE id = ?",
        [
          patch.name === undefined
            ? now.name
            : needed(patch.name, "A name", 80),
          picture("desktopPicture", now.desktop_picture),
          picture("phonePicture", now.phone_picture),
          patch.desktopPicture || patch.phonePicture
            ? nowIso()
            : now.pictured_at,
          id,
        ],
      );
      store.announce(productId);
    },

    async removeScreen(productId, id) {
      await screen(productId, id);
      await db.exec("DELETE FROM pm_mockups WHERE screen_id = ?", [id]);
      await db.exec("DELETE FROM pm_screens WHERE id = ?", [id]);
      store.announce(productId);
    },

    /** Mock-ups without their drawings, which are large and never change. HQ in the
        browser asks for each drawing once, with `drawings`. */
    async mockups(productId) {
      const rows = await db.queryAll(
        `SELECT id, series_id, version, screen_id, change_id, title, note, system_id,
                is_baseline, turned_down, created_at
         FROM pm_mockups WHERE product_id = ? ORDER BY created_at ASC, version ASC`,
        [productId],
      );
      return rows.map((r) => ({
        id: r.id,
        seriesId: r.series_id,
        version: Number(r.version),
        screenId: r.screen_id,
        changeId: r.change_id,
        title: r.title,
        note: r.note,
        systemId: r.system_id,
        isBaseline: Boolean(r.is_baseline),
        turnedDown: Boolean(r.turned_down),
        createdAt: r.created_at,
      }));
    },
    async drawings(productId) {
      const rows = await db.queryAll(
        "SELECT id, desktop_html, phone_html FROM pm_mockups WHERE product_id = ?",
        [productId],
      );
      return rows.map((r) => ({
        id: r.id,
        desktopHtml: r.desktop_html,
        phoneHtml: r.phone_html,
      }));
    },
    async newest(productId, seriesId) {
      return db.queryOne(
        "SELECT * FROM pm_mockups WHERE product_id = ? AND series_id = ? ORDER BY version DESC LIMIT 1",
        [productId, String(seriesId ?? "")],
      );
    },

    /** One version of a mock-up with its drawing, or null when it is gone. */
    drawing: async (id) =>
      id ? db.queryOne("SELECT * FROM pm_mockups WHERE id = ?", [id]) : null,

    /** The mock-up that belongs to a change now, or null. */
    async ofChange(changeId) {
      const row = await db.queryOne(
        `SELECT id FROM pm_mockups WHERE change_id = ? AND turned_down = 0
         ORDER BY created_at DESC, version DESC LIMIT 1`,
        [changeId],
      );
      return row?.id ?? null;
    },

    /** Every version of what was drawn for a change and not turned down, with the
        drawings, oldest first. */
    async drawnFor(changeId) {
      return db.queryAll(
        `SELECT * FROM pm_mockups
         WHERE change_id = ? AND turned_down = 0 AND is_baseline = 0
         ORDER BY created_at ASC, version ASC`,
        [changeId],
      );
    },

    /** Turns mock-ups down without removing them, so that a person can bring them
        back. */
    async putAside(mockups) {
      for (const { id } of mockups)
        await db.exec("UPDATE pm_mockups SET turned_down = 1 WHERE id = ?", [
          id,
        ]);
    },

    /** Adds a mock-up, or the next version of one with `seriesId`. */
    async addMockup(
      product,
      {
        seriesId,
        screenId,
        changeId,
        title,
        note,
        desktop,
        phone,
        systemId,
        isBaseline,
      },
    ) {
      const clean = cleanDrawing({ desktop, phone });
      if (systemId !== undefined) await mustHave(systemId);
      const before = seriesId ? await this.newest(product.id, seriesId) : null;
      const place = await screen(product.id, before?.screen_id ?? screenId);
      const id = newId("mockup");
      await db.exec(
        `INSERT INTO pm_mockups
         (id, series_id, version, product_id, screen_id, change_id, title, note,
          desktop_html, phone_html, system_id, is_baseline, turned_down, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, ?)`,
        [
          id,
          before?.series_id ?? id,
          before ? Number(before.version) + 1 : 1,
          product.id,
          place.id,
          changeId ?? before?.change_id ?? null,
          needed(title || before?.title || place.name, "A title", 120),
          text(note, 600),
          clean.desktop,
          clean.phone,
          systemId ?? before?.system_id ?? product.settings.designSystemId,
          isBaseline ? 1 : 0,
          nowIso(),
        ],
      );
      store.announce(product.id);
      return id;
    },

    async updateMockup(productId, seriesId, { turnedDown, systemId }) {
      const newest = await this.newest(productId, seriesId);
      if (!newest) throw new ProductError("That mock-up is gone", 404);
      if (systemId !== undefined) await mustHave(systemId);
      await db.exec(
        "UPDATE pm_mockups SET turned_down = ?, system_id = ? WHERE product_id = ? AND series_id = ?",
        [
          (turnedDown ?? Boolean(newest.turned_down)) ? 1 : 0,
          systemId ?? newest.system_id,
          productId,
          seriesId,
        ],
      );
      store.announce(productId);
    },
  };
}
