import crypto from "node:crypto";
import { VAULT_OWNERS } from "../services/vaultService.mjs";
import { chooseModel } from "./choose.mjs";
import {
  KEY_REFUSED,
  PROVIDERS,
  providerById,
  unlistedModel,
} from "./providers.mjs";
import {
  credentialIdentity,
  ensureFreshCredential,
  isSubscriptionSecret,
  serializeSubscriptionCredential,
} from "./subscriptions.mjs";

const CHECK_EVERY_MS = 3_600_000;
const FRESH_FOR_MS = 24 * 3_600_000;

export class ModelChoiceError extends Error {
  statusCode = 400;
}

/**
 * Knows which models each connected AI account offers and which one to use.
 *
 * HQ used to name one model per provider in code. When Anthropic retired that
 * one, every agent stopped. Now the lists come from the providers, daily and
 * whenever a key changes, and a model that disappears is replaced.
 */
export function createModelCatalog({ db, vault, broadcast }) {
  /** Which key each list was fetched with. In memory, so no trace is stored. */
  const fetchedWith = new Map();
  let queue = Promise.resolve();
  let timer = null;
  let stopListening = null;

  /** One at a time, so a slow answer for an old key never lands last. */
  const inTurn = (work) => {
    const result = queue.then(work);
    queue = result.catch(() => {});
    return result;
  };

  /** The key of a provider that the server was started with. */
  const keyFromServer = ({ envKeys }) =>
    envKeys.map((name) => process.env[name]?.trim()).find(Boolean);

  /** The account HQ uses with a provider. A key the server was started with is
      `fixed`, and comes before one that an admin typed. Vault-stored OAuth subscriptions
      are transparently refreshed and re-saved into the Vault before expiry. */
  const findAccount = async (provider) => {
    const fromServer = keyFromServer(provider);
    if (fromServer)
      return {
        key: fromServer,
        authKind: isSubscriptionSecret(provider.id, fromServer)
          ? "subscription"
          : "apiKey",
        fixed: true,
        createdAt: null,
        createdBy: null,
      };
    const found = await vault.findSecretByProviderInternal(provider.id);
    if (!found) return null;
    let { secret: key } = found;
    const { createdAt, createdBy, handle, label } = found;
    if (isSubscriptionSecret(provider.id, key)) {
      try {
        const refreshed = await ensureFreshCredential(
          provider.id,
          key,
          async (updatedSecret) => {
            await vault.ownedBy(VAULT_OWNERS.accounts).setSecret({
              handle:
                handle || `vault://${VAULT_OWNERS.accounts}${provider.id}`,
              label: label || provider.label,
              provider: provider.id,
              secretValue: updatedSecret,
              actorId: createdBy || "system",
            });
          },
        );
        if (refreshed?.kind === "subscription") {
          key = serializeSubscriptionCredential(refreshed);
        }
      } catch (err) {
        console.warn(
          `[models] ${provider.id} subscription refresh:`,
          err.message,
        );
      }
    }
    return {
      key,
      authKind: isSubscriptionSecret(provider.id, key)
        ? "subscription"
        : "apiKey",
      fixed: false,
      createdAt,
      createdBy,
    };
  };
  const findKey = async (provider) => (await findAccount(provider))?.key;

  const readList = async (providerId) => {
    const row = await db.queryOne(
      "SELECT * FROM ai_model_lists WHERE provider = ?",
      [providerId],
    );
    return {
      models: row ? JSON.parse(row.models_json) : [],
      checkedAt: row?.checked_at ?? null,
      error: row?.error ?? null,
    };
  };
  const readChoice = async (scope) => {
    const row = await db.queryOne(
      "SELECT * FROM ai_model_choices WHERE scope = ?",
      [scope],
    );
    return row && { provider: row.provider, model: JSON.parse(row.model_json) };
  };
  const saveChoice = (scope, providerId, model, userId) =>
    db.exec(
      `INSERT INTO ai_model_choices (scope, provider, model_json, chosen_by, chosen_at)
       VALUES (?, ?, ?, ?, ?)
       ON CONFLICT(scope) DO UPDATE SET
         provider = excluded.provider, model_json = excluded.model_json,
         chosen_by = excluded.chosen_by, chosen_at = excluded.chosen_at`,
      [
        scope,
        providerId,
        JSON.stringify(model),
        userId,
        new Date().toISOString(),
      ],
    );

  /** A model somebody picks, as `{ provider, model }` to store. The whole model is in
      it, so that a relative can take over once it is gone. */
  const findModel = async (providerId, modelId) => {
    const provider = providerById(providerId);
    if (!provider) throw new ModelChoiceError("Choose a provider");
    const { models } = await readList(provider.id);
    const model = models.find((m) => m.id === modelId);
    if (!model)
      throw new ModelChoiceError(
        `${provider.label} does not offer that model to your account`,
      );
    return { provider: provider.id, model };
  };

  /** Choices whose model is gone, to notice when a refresh adds one. */
  const missingFrom = async (providerId) => {
    const { models } = await readList(providerId);
    const rows = await db.queryAll(
      "SELECT scope, model_json FROM ai_model_choices WHERE provider = ?",
      [providerId],
    );
    return rows
      .filter(
        (r) =>
          models.length > 0 &&
          !models.some((m) => m.id === JSON.parse(r.model_json).id),
      )
      .map((r) => r.scope);
  };

  const fingerprint = (providerId, key) =>
    crypto
      .createHash("sha256")
      .update(credentialIdentity(providerId, key))
      .digest("hex");

  const fetchList = async (provider, key) => {
    const before = await missingFrom(provider.id);
    const previous = await readList(provider.id);
    let next;
    try {
      const models = await provider.list(key);
      if (models.length === 0) throw new Error("The provider listed no models");
      next = { models, checkedAt: new Date().toISOString(), error: null };
    } catch (err) {
      // A failed request can repeat its headers, key included, so that text is
      // neither logged nor stored.
      const error =
        err.name === "TimeoutError" || err instanceof TypeError
          ? "The provider could not be reached"
          : err.message;
      console.error(`[models] ${provider.id}: ${error}`, err.cause?.code ?? "");
      next = { ...previous, error };
    }
    await db.exec(
      `INSERT INTO ai_model_lists (provider, models_json, checked_at, error) VALUES (?, ?, ?, ?)
       ON CONFLICT(provider) DO UPDATE SET
         models_json = excluded.models_json, checked_at = excluded.checked_at, error = excluded.error`,
      [provider.id, JSON.stringify(next.models), next.checkedAt, next.error],
    );
    fetchedWith.set(provider.id, fingerprint(provider.id, key));
    const after = await missingFrom(provider.id);
    // No names: an agent may be private, and this goes to everyone.
    broadcast("models_changed", {
      replaced: after.some((scope) => !before.includes(scope)),
    });
  };

  const forget = async (provider) => {
    fetchedWith.delete(provider.id);
    const known = await db.queryOne(
      "SELECT provider FROM ai_model_lists WHERE provider = ?",
      [provider.id],
    );
    if (!known) return;
    await db.exec("DELETE FROM ai_model_lists WHERE provider = ?", [
      provider.id,
    ]);
    broadcast("models_changed", { replaced: false });
  };

  const refreshOne = async (provider) => {
    const key = await findKey(provider);
    if (key) await fetchList(provider, key);
    else await forget(provider);
  };

  const catalog = {
    /** Who connected a provider's account and what is wrong with it, or null when there
        is none. Without the key, so it may be shown. What was wrong with the key before
        this one does not count: right after a good one was saved, Apps said that it was
        not accepted, until the list was fetched again. */
    async account(providerId) {
      const found = await findAccount(providerById(providerId));
      if (!found) return null;
      const { key, ...account } = found;
      const triedWith = fetchedWith.get(providerId);
      const isNew = triedWith && triedWith !== fingerprint(providerId, key);
      const { error } = await readList(providerId);
      return { ...account, error: isNew ? null : error };
    },

    /** Whether a provider's key is one the server was started with, which cannot be
        changed in HQ. It does not look at a saved key, so that one which cannot be read
        any more can still be replaced or removed. */
    isFixed: (providerId) => Boolean(keyFromServer(providerById(providerId))),

    /** Fetches every list again, for a person who does not want to wait. */
    refreshAll: () =>
      inTurn(() => Promise.all(PROVIDERS.map((p) => refreshOne(p)))),
    refresh: (providerId) => inTurn(() => refreshOne(providerById(providerId))),

    /** For when a provider refused the key during an answer: looks whether it is no good.
        Not again once that is known. Agents go on asking, and each of their answers used
        to fetch the list and have every open HQ load again. Another key is looked at by
        itself. */
    recheck: (providerId) =>
      inTurn(async () => {
        const { error } = await readList(providerId);
        if (error !== KEY_REFUSED) await refreshOne(providerById(providerId));
      }),

    /** Fetches only lists that are a day old, failed, or from another key. */
    sync: () =>
      inTurn(() =>
        Promise.all(
          PROVIDERS.map(async (provider) => {
            const key = await findKey(provider);
            const { checkedAt, error } = await readList(provider.id);
            const fresh =
              key &&
              !error &&
              fetchedWith.get(provider.id) === fingerprint(provider.id, key) &&
              Date.now() - Date.parse(checkedAt) < FRESH_FOR_MS;
            if (!fresh) await refreshOne(provider);
          }),
        ),
      ),

    /**
     * What to call for one request, or null when no provider has a key.
     *
     * A model the caller named comes first and is sent exactly as named. Then
     * `picks`, which people chose with `find` and the caller stores itself, the
     * closest first. The catalog does not know those, so when one is gone the screen it
     * was picked on has to say so. Then the agent's own model. A provider without a model is only a
     * hint, which chat gives for every Claude and Codex agent, so it comes after that.
     * Last is the first connected provider.
     *
     * A choice for a provider without a key is passed over, so removing a key never
     * stops an agent.
     *
     * `fixed` says that the key is one the server was started with, for whoever has to
     * say where another one is put in.
     */
    async choose({ provider: wanted, model: named, picks = [], agentId }) {
      const reach = async (provider, picked) => {
        const account = provider && (await findAccount(provider));
        if (!account?.key) return null;
        const { models } = await readList(provider.id);
        const { model } = chooseModel({
          standard: provider.standard,
          models,
          picked,
        });
        const { key: apiKey, fixed } = account;
        return { provider, apiKey, fixed, model, asked: false };
      };
      const reachDefault = async (provider) =>
        reach(
          provider,
          (await readChoice(`provider:${provider.id}`))?.model ?? null,
        );

      if (named) {
        const owner = wanted
          ? providerById(wanted)
          : PROVIDERS.find((p) => p.owns(named));
        // A name nobody recognises, such as a fine-tuned model, goes to the first
        // connected provider.
        for (const provider of owner ? [owner] : PROVIDERS) {
          const target = await reachDefault(provider);
          if (!target) continue;
          const { models } = await readList(provider.id);
          target.model =
            models.find((m) => m.id === named) ??
            unlistedModel(provider, named);
          target.asked = true;
          return target;
        }
        for (const provider of PROVIDERS)
          if (await findKey(provider))
            throw new ModelChoiceError(
              `No connected AI account can use the model ${named}`,
            );
        return null;
      }
      for (const { provider, model } of picks) {
        const target = await reach(providerById(provider), model);
        if (target) return target;
      }
      if (agentId) {
        // Routines know an agent by its handle, everything else by its id.
        const agent = await db.queryOne(
          "SELECT id FROM agents WHERE id = ? OR handle = ?",
          [agentId, `@${agentId}`],
        );
        const choice = await readChoice(`agent:${agent?.id ?? agentId}`);
        const target =
          choice && (await reach(providerById(choice.provider), choice.model));
        if (target) return target;
      }
      const preferred = PROVIDERS.filter((p) => p.id === wanted);
      for (const provider of [...preferred, ...PROVIDERS]) {
        const target = await reachDefault(provider);
        if (target) return target;
      }
      return null;
    },

    /** Everything Settings shows. `agentIds` are the ones this person may see. */
    async describe(agentIds) {
      const lists = new Map();
      const state = (provider, picked) => {
        const { models } = lists.get(provider.id);
        const { model, missing } = chooseModel({
          standard: provider.standard,
          models,
          picked,
        });
        return {
          picked: picked && { id: picked.id, name: picked.name },
          missing,
          using: {
            id: model.id,
            name: model.name,
            retiring: model.retiring,
            retiresAt: model.retiresAt,
          },
        };
      };
      const providers = [];
      for (const provider of PROVIDERS) {
        const list = await readList(provider.id);
        lists.set(provider.id, list);
        const choice = await readChoice(`provider:${provider.id}`);
        providers.push({
          id: provider.id,
          label: provider.label,
          connected: Boolean(await findKey(provider)),
          checkedAt: list.checkedAt,
          error: list.error,
          models: list.models.map(({ id, name, retiring, preview }) => ({
            id,
            name,
            retiring,
            preview,
          })),
          automatic: state(provider, null).using,
          ...state(provider, choice?.model ?? null),
        });
      }
      const agents = {};
      for (const id of agentIds) {
        const choice = await readChoice(`agent:${id}`);
        const provider = choice && providerById(choice.provider);
        if (provider)
          agents[id] = {
            provider: provider.id,
            ...state(provider, choice.model),
          };
      }
      return { providers, agents };
    },

    find: findModel,

    /** Picks a model for a provider or an agent. No model goes back to HQ's pick. */
    async setChoice(userId, scope, providerId, modelId) {
      if (!modelId) {
        await db.exec("DELETE FROM ai_model_choices WHERE scope = ?", [scope]);
      } else {
        const { provider, model } = await findModel(providerId, modelId);
        await saveChoice(scope, provider, model, userId);
      }
      broadcast("models_changed", { replaced: false });
    },

    start() {
      const sync = () =>
        void catalog
          .sync()
          .catch((err) => console.error("[models]", err.message));
      sync();
      stopListening = vault.onChange(sync);
      timer = setInterval(sync, CHECK_EVERY_MS);
      timer.unref?.();
    },
    stop() {
      clearInterval(timer);
      stopListening?.();
    },
  };
  return catalog;
}
