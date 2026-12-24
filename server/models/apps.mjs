import { AppError } from "../apps/index.mjs";
import { VAULT_OWNERS } from "../services/vaultService.mjs";
import { KEY_REFUSED, PROVIDERS } from "./providers.mjs";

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
    const { id, label, about, keyHelp } = provider;
    const handle = `vault://${VAULT_OWNERS.accounts}${id}`;
    const forgetOlder = async (userId) => {
      for (const secret of await vault.listSecrets())
        if (secret.provider === id)
          await vault.deleteSecret(secret.handle, userId);
    };
    const mayChange = async () => {
      if ((await catalog.account(id))?.fixed)
        throw new AppError(
          `${label} is set where HQ's server is started, so it can only be changed there`,
        );
    };
    const save = async (userId, { secret }) => {
      await mayChange();
      const key = String(secret ?? "").trim();
      if (!key) throw new AppError("API key is required");
      // It would break the request, and the provider would seem to be out of reach.
      if (/\s/.test(key))
        throw new AppError("Enter the API key without spaces");
      // A provider that is down says nothing about the key, so only a clear no counts.
      await provider.list(key).catch((err) => {
        if (err.refusedKey)
          throw new AppError(`${label} did not accept that API key`);
      });
      await own.setSecret({
        handle,
        label,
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
        const { fixed, createdAt, createdBy, error } = account;
        return [
          {
            id: "key",
            name: fixed ? "Set on the server" : `${label} account`,
            fixed,
            createdAt,
            createdBy,
            // A provider that is down for a while needs nobody to do anything.
            ...(error === KEY_REFUSED
              ? {
                  status: "broken",
                  note: `${label} no longer accepts its API key. Put in a new one.`,
                }
              : {}),
          },
        ];
      },
      async connect(userId, input) {
        await save(userId, input);
        return { id: "key", secret: null, secretName: "" };
      },
      change: (userId, _, input) => save(userId, input),
      async disconnect(userId) {
        await mayChange();
        await own.deleteSecret(handle, userId);
        await forgetOlder(userId);
      },
    };
  });
}
