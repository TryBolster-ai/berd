import { AppError } from "../apps/index.mjs";
import { cleanKey } from "../apps/sendable.mjs";
import { STORAGE_KEYS } from "../services/blobStore.mjs";
import { mayGoTo, VAULT_OWNERS } from "../services/vaultService.mjs";
import { KEY_REFUSED, PROVIDERS } from "./providers.mjs";
import { isSubscriptionSecret } from "./subscriptions.mjs";

/**
 * The AI accounts, as apps. What an app is, is described in server/apps/index.mjs.
 *
 * An account has one key, so putting in another takes the place of the first. Keys
 * typed into the vault before accounts were apps can have any name there. They go on
 * working and show as connected, until a new one takes their place.
 */
export function aiApps({ vault, catalog }) {
  const own = vault.ownedBy(VAULT_OWNERS.accounts);

  return PROVIDERS.map((provider) => {
    const { id, label, about, keyHelp, host } = provider;
    const handle = `vault://${VAULT_OWNERS.accounts}${id}`;
    /**
     * The keys of this account from before accounts were apps go, or one of them would be
     * found again.
     *
     * Only those, because what is deleted here cannot be read back. The vault's form began
     * with Anthropic chosen and had no choice for something else, so other secrets can
     * have that name too: a token of another service, or the keys of the file storage. All
     * of them used to go. They stay, without the name.
     */
    const forgetOlder = async (userId) => {
      for (const secret of await vault.listSecrets()) {
        if (secret.provider !== id) continue;
        const isItsKey =
          mayGoTo(secret, host) && !STORAGE_KEYS.includes(secret.handle);
        if (isItsKey) await vault.deleteSecret(secret.handle, userId);
        else await vault.leaveProvider(secret.handle, userId);
      }
    };
    const mayChange = () => {
      if (catalog.isFixed(id))
        throw new AppError(
          `${label} is set where HQ's server is started, so it can only be changed there`,
        );
    };
    const save = async (userId, { secret, subscriptionSecret }) => {
      mayChange();
      const isSub = Boolean(subscriptionSecret);
      const key = isSub ? String(subscriptionSecret).trim() : cleanKey(secret);
      if (!key) throw new AppError("API key is required");
      // A provider that is down says nothing about the key, so only a clear no counts.
      await provider.list(key).catch((err) => {
        if (err.refusedKey)
          throw new AppError(
            isSub
              ? `${label} did not accept that subscription token`
              : `${label} did not accept that API key`,
          );
      });
      await own.setSecret({
        handle,
        label: isSubscriptionSecret(id, key) ? `${label} subscription` : label,
        provider: id,
        secretValue: key,
        actorId: userId,
      });
      await forgetOlder(userId);
    };

    return {
      id,
      name: label,
      description: about,
      form: {
        fields: [],
        secret: { label: "API key", help: keyHelp, required: true },
        webhookSecret: null,
      },
      many: false,

      async connections() {
        const account = await catalog.account(id);
        if (!account) return [];
        const { fixed, authKind, createdAt, createdBy, error } = account;
        const isSub = authKind === "subscription";
        return [
          {
            id: "key",
            name: fixed
              ? "Set on the server"
              : isSub
                ? `${label} subscription (Vault)`
                : `${label} account`,
            fixed,
            createdAt,
            createdBy,
            // A provider that is down for a while needs nobody to do anything.
            ...(error === KEY_REFUSED
              ? {
                  status: "broken",
                  // A `fixed` one has no button here that puts in another.
                  note: fixed
                    ? `${label} no longer accepts the API key that HQ's server is started with. Put in a new one there.`
                    : isSub
                      ? `${label} subscription needs to be signed in again.`
                      : `${label} no longer accepts its API key. Put in a new one.`,
                }
              : {}),
          },
        ];
      },
      async connect(userId, input) {
        await save(userId, input);
        return { id: "key", secret: null, secretName: "" };
      },
      // There is one key, so which connection is meant does not matter. One that cannot
      // be read shows under another id, see `list` in server/apps/index.mjs.
      change: (userId, _, input) => save(userId, input),
      async disconnect(userId) {
        mayChange();
        await own.deleteSecret(handle, userId);
        await forgetOlder(userId);
      },
    };
  });
}
