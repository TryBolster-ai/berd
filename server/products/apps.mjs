import { ProductError } from "./errors.mjs";
import { mondayOf } from "./impact.mjs";

const WEEK_MS = 7 * 86_400_000;

/* What Bolster's server sends, as intake.mjs reads it. */
const usageExample = (product) => ({
  product,
  week: mondayOf(new Date(Date.now() - WEEK_MS).toISOString()),
  people: 86,
  uses: 310,
  everyone: 412,
  firstTime: 9,
  started: 104,
  finished: 51,
  failed: 4,
  persons: [
    {
      id: "u1",
      name: "A person",
      company: "A company",
      uses: 14,
      recordingUrl: "https://...",
    },
  ],
});
const BUG_EXAMPLE = {
  id: "ticket-1",
  title: "...",
  text: "...",
  page: "/jobs/1/schedule",
  company: "A company",
  stopsWork: false,
};

/**
 * Bolster's own server, as an app. What an app is, is described in
 * server/apps/index.mjs.
 *
 * It goes the other way round from the others: HQ makes the key and Bolster's server
 * uses it. HQ never fetches anything itself, so it needs no way into Bolster's
 * database. A key that got out is replaced by making another and removing the first.
 */
export function bolsterApp({ store, intake }) {
  return {
    id: "bolster",
    name: "Bolster",
    description:
      "Sends how much each product is used, and the bugs customers report.",
    form: { fields: [], secret: null, webhookSecret: null },
    many: true,

    async connections() {
      const handles = (await store.list()).map((p) => p.handle);
      return (await intake.keys()).map((key) => ({
        id: key.id,
        name: key.name,
        createdAt: key.createdAt,
        createdBy: key.createdBy,
        usedAt: key.lastUsedAt,
        ...(key.lastUsedAt
          ? {}
          : {
              status: "waiting",
              note: "Nothing has come in yet. Give the key and the addresses to whoever runs Bolster's server.",
            }),
        addresses: [
          {
            name: "Numbers, once a week",
            path: "/api/v1/product-data/usage",
            // All of them, because the example can name only one. Numbers sent under the
            // wrong name take the place of that product's own.
            help: `${handles.length ? `product is one of: ${handles.join(", ")}. ` : ""}week is a Monday. Leave out what you do not count: HQ shows it as Not measured. persons is only for the list of who used it.`,
            example: usageExample(handles[0] ?? "schedule"),
          },
          {
            name: "Bugs, as they are reported",
            path: "/api/v1/product-data/bugs",
            help: "HQ picks the product from the page and the words.",
            example: BUG_EXAMPLE,
          },
        ],
      }));
    },
    async connect(userId, { name }) {
      const { id, key } = await intake.createKey(
        userId,
        String(name ?? "").trim() || "Bolster",
      );
      return { id, secret: key, secretName: "Key" };
    },
    async change() {
      throw new ProductError(
        "HQ makes this key itself. Connect Bolster again for a new one, then disconnect the old one",
      );
    },
    disconnect: (_, id) => intake.removeKey(id),
  };
}
