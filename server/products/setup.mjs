import { ProductError } from "./errors.mjs";
import { nowIso } from "./store.mjs";

/**
 * Setting up a product manager. First what counts value, then counting it, then what
 * exists today, and only then changes. Without that baseline nobody could say what a
 * change did, or what it took away.
 */
export function createSetup({ db, store, spec, manager, think, view }) {
  const mark = (productId, values) =>
    store.updateJson(productId, "setup_json", (s) => ({ ...s, ...values }));

  /** Tells it in the chat when something that runs by itself went wrong. */
  const run = (productId, words, job) =>
    think.add(productId, words, async () => {
      try {
        await job();
      } catch (err) {
        if (!err.statusCode) console.error("[products]", err);
        await manager.say(
          productId,
          err.statusCode
            ? `That did not work. ${err.message}`
            : "That did not work, and it is HQ's fault. Try it again.",
          { failed: true },
        );
      }
    });

  const mustBeSettingUp = (product) => {
    if (product.stage === "off")
      throw new ProductError("Press Set up first", 409);
  };

  return {
    async start(product, userId, { timezone } = {}) {
      if (product.stage !== "off")
        throw new ProductError("It has a product manager already", 409);
      await db.exec(
        `UPDATE pm_products SET stage = 'setup', setup_by = ?, setup_at = ?,
         responsible_id = COALESCE(responsible_id, ?) WHERE id = ?`,
        [userId || null, nowIso(), userId || null, product.id],
      );
      await spec.addRoutines(product.id, timezone);
      store.announce(product.id);
    },

    async pickNorthStar(product) {
      mustBeSettingUp(product);
      if (!product.repos.length)
        throw new ProductError("Tie it to a repo first", 409);
      run(product.id, "Reading the code to pick the north star", async () => {
        const star = await manager.pickNorthStar(product.id);
        await spec.setNorthStar(await store.get(product.id), star, null);
        await manager.say(
          product.id,
          `I picked "${star.name}" as the north star. ${star.why}`,
        );
      });
    },

    /** From now on Bolster's code counts this north star, or did all along. */
    startsCounting: (productId, name) =>
      store.updateJson(productId, "setup_json", (s) => ({
        ...s,
        counted: [
          ...(s.counted ?? []),
          // Weeks from before HQ knew this product may still be sent.
          { name, since: s.counted?.length ? nowIso() : "2000-01-03" },
        ].slice(-20),
      })),

    async writeBaseline(product) {
      mustBeSettingUp(product);
      if (!product.repos.length)
        throw new ProductError("Tie it to a repo first", 409);
      if (product.setup.baseline === "working")
        throw new ProductError("It is reading the code already", 409);
      await mark(product.id, { baseline: "working" });
      run(product.id, "Reading the code", async () => {
        try {
          await manager.writeBaseline(product.id, (step) =>
            think.show(product.id, step),
          );
          await mark(product.id, { baseline: "read" });
        } catch (err) {
          await mark(product.id, {
            baseline: product.setup.baseline ?? "todo",
          });
          throw err;
        }
      });
    },

    async finish(product) {
      if (product.stage !== "setup")
        throw new ProductError("It is not being set up", 409);
      const { left } = await view.setupOf(product.id);
      if (left.length) throw new ProductError(`Not yet. ${left[0]}`, 409);
      await db.exec("UPDATE pm_products SET stage = 'on' WHERE id = ?", [
        product.id,
      ]);
      await manager.say(
        product.id,
        `I am the product manager of ${product.name} now. Each weekday morning I look at its bugs and tell you what needs you. Ask me for a change at any time.`,
      );
    },

    /** Reading that a restart cut short can be started again. */
    async rescue() {
      for (const product of await store.list())
        if (product.setup.baseline === "working")
          await mark(product.id, { baseline: "todo" });
    },
  };
}
