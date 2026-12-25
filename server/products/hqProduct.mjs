import { HQ_PRODUCT } from "./catalog.mjs";

const SEEDED = "seeded:bolster-hq";
const TIED = "tied:bolster-hq";
/** How long until a connection that could not is asked again. */
const AGAIN_MS = 10 * 60_000;

const same = (a, b) => a.toLowerCase() === b.toLowerCase();

/**
 * Bolster HQ as a product of its own, so that people can change HQ from inside HQ.
 *
 * It came after the first products, so it has a memory of its own: a company that has been
 * using HQ for months gets it as well, once. Whoever removes it means it, and whoever tied
 * the repo somewhere before keeps it there.
 */
export function createHqProduct({ store, spec, github }) {
  const askedAt = new Map();

  return {
    async seed() {
      if (!(await store.isFirst(SEEDED))) return;
      const { repo, ...product } = HQ_PRODUCT;
      const there = (await store.list()).some(
        (p) =>
          same(p.name, product.name) ||
          p.repos.some((r) => same(r.repo, repo.repo)),
      );
      const made = there ? null : await store.create(product);
      await store.writeState(SEEDED, made?.id ?? "");
      if (made) store.announce();
    },

    /**
     * Ties its repo to it once some GitHub connection may push there, because nobody
     * should have to look up which folders HQ is in. Only once: a person who takes the
     * repo away, or ties one themselves, decided that.
     */
    async tie(now = Date.now()) {
      if (await store.readState(TIED)) return;
      const id = await store.readState(SEEDED);
      const product = (await store.list()).find((p) => p.id === id);
      // Removed, or another server is just making it.
      if (!product) return;
      if (product.repos.length) {
        await store.isFirst(TIED);
        return;
      }
      const { repo } = HQ_PRODUCT;
      for (const connection of await github.connected()) {
        if (now - (askedAt.get(connection.id) ?? 0) < AGAIN_MS) continue;
        askedAt.set(connection.id, now);
        const wanted = { ...repo, connectionId: connection.id };
        if (!(await mayPush(wanted))) continue;
        // Two servers can get here at once during a deploy, and one of them does it.
        if (!(await store.isFirst(TIED))) return;
        try {
          await spec.addRepo(product, wanted);
        } catch (err) {
          await store.forget(TIED);
          throw err;
        }
        return;
      }
    },
  };

  /** Everybody can see a public repo, so seeing it is not enough. */
  async function mayPush(wanted) {
    try {
      const { permissions } = await (await github.open(wanted)).info();
      return Boolean(permissions?.push);
    } catch (err) {
      // Not every connection reaches it, and the next one may.
      if (err.answered !== 404) console.error("[products]", err.message);
      return false;
    }
  }
}
