import { VAULT_OWNERS } from "../services/vaultService.mjs";

/**
 * The passwords and keys of connected databases. HQ keeps one encrypted entry for
 * each database, in a part of the vault that only this file reaches, and no route or
 * agent tool ever gives one back.
 *
 * This was written twice, in the routes and in the agent tools, against the vault as a
 * whole. That refuses what belongs to databases, so no database with a password could
 * be added: "This key is set and used in its own place in HQ". Both copies also called
 * a method that the vault does not have and took the error for "no password", which
 * would have shown up as the database refusing the person.
 */
export function createDatabaseSecrets(wholeVault) {
  const vault = wholeVault.ownedBy(VAULT_OWNERS.databases);
  const handleOf = (dbId) => `vault://${VAULT_OWNERS.databases}${dbId}`;

  /** What is kept for a database, or null when the vault has nothing under its handle. */
  const kept = async (db) => {
    if (!db.secretHandle) return {};
    const entry = await vault.getDecryptedSecretInternal(db.secretHandle);
    return entry && JSON.parse(entry.secret);
  };

  /** Keeps `values` for a database and returns the handle to store with it, or null
      when there is nothing to keep, as for a database that needs no password. */
  const save = async (dbId, values, actorId) => {
    if (!values || Object.keys(values).length === 0) return null;
    const { handle } = await vault.setSecret({
      handle: handleOf(dbId),
      label: "Database connection",
      provider: "database",
      secretValue: JSON.stringify(values),
      actorId,
    });
    return handle;
  };

  return {
    save,

    async read(db) {
      const values = await kept(db);
      /* Said here, because going on without it only gets "Access denied" from the
         database, and that sends people looking in the wrong place. */
      if (!values)
        throw new Error(
          "HQ no longer has the password for this database. The owner can enter it again under Connection.",
        );
      return values;
    },

    /** Changes only what is in `values`: the dialog cannot show what is kept, so it sends
        just what was typed again, such as a new password beside the same SSH key. */
    async change(db, values, actorId) {
      if (!values || Object.keys(values).length === 0) return db.secretHandle;
      return save(db.id, { ...(await kept(db)), ...values }, actorId);
    },

    async remove(handle, actorId) {
      if (handle) await vault.deleteSecret(handle, actorId);
    },
  };
}
