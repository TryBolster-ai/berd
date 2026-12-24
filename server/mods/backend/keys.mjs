import crypto from "node:crypto";
import { createRedactor, MIN_SECRET } from "../../services/redact.mjs";
import { VAULT_OWNERS } from "../../services/vaultService.mjs";
import { ModError } from "../errors.mjs";

const MAX_KEY = 8_000;

/* As long as the vault has room for, and too long for anyone to find another text
   with the same one. A host with the same one would get the key of the first. */
const short = (text) =>
  crypto.createHash("sha256").update(text).digest("hex").slice(0, 24);

/**
 * The keys a mod needs for outside services. A person types each one once. Mods
 * can have it added to a request to the one host it is for, or sign with it, and
 * never see it.
 *
 * `space` is a mod, or one person's draft of it, which has keys of its own.
 */
export function createKeys({ vault: wholeVault }) {
  const vault = wholeVault.ownedBy(VAULT_OWNERS.mods);
  // Hashed, because the vault allows neither the length nor every character of it.
  const folderOf = (space) => `vault://${VAULT_OWNERS.mods}${short(space)}/`;
  /* Where a key goes is part of its name. A version that sends it somewhere else
     has to ask for one, and going back to the version before still finds its own. */
  const boundTo = ({ host = "", header = "" }) => [host, header].join(" ");
  const handleOf = (space, spec) =>
    `${folderOf(space)}${short(boundTo(spec))}/${spec.name}`;

  const stored = async (space, spec) =>
    (await vault.getDecryptedSecretInternal(handleOf(space, spec)))?.secret ??
    null;
  /** The key a mod means by `name`. */
  const find = async (space, specs, name, host) => {
    const spec = specs.find((s) => s.name === name);
    if (!spec) throw new ModError(`There is no key "${name}"`);
    if (host !== undefined && spec.host !== host)
      throw new ModError(`The key "${name}" is not for ${host}`);
    const secret = await stored(space, spec);
    if (!secret) throw new ModError(`Enter the key "${spec.label}" first`);
    return { spec, secret };
  };
  const set = (space, spec, value, actorId) =>
    vault.setSecret({
      handle: handleOf(space, spec),
      label: `Mod: ${spec.label}`,
      provider: "mod",
      scope: boundTo(spec),
      injectMode: "header",
      headerName: spec.header,
      allowedDomains: spec.host ? [spec.host] : [],
      secretValue: value,
      actorId,
    });

  return {
    /** Which keys are there. Never the keys themselves. */
    describe: (space, specs) =>
      Promise.all(
        specs.map(async (spec) => ({
          ...spec,
          entered: (await stored(space, spec)) !== null,
        })),
      ),

    /** Gives a function that says which keys nobody entered yet, by name. It looks into
        the vault once, because the list of mods asks about every mod. */
    async missing() {
      const there = new Set((await vault.listSecrets()).map((s) => s.handle));
      return (space, specs) =>
        specs
          .filter((spec) => !there.has(handleOf(space, spec)))
          .map((spec) => spec.name);
    },

    async enter(space, specs, { name, value }, actorId) {
      const spec = specs.find((s) => s.name === name);
      if (!spec) throw new ModError("The mod does not use that key");
      const text = String(value ?? "").trim();
      if (!text || text.length > MAX_KEY || /[\r\n]/.test(text))
        throw new ModError("Enter the key on one line");
      // It could not be told apart from other text in an answer.
      if (text.length < MIN_SECRET)
        throw new ModError("That is too short to be a key");
      await set(space, spec, text, actorId);
    },

    /**
     * The headers that carry a key to its host, and `redact` to take the key out of
     * the answer: some services repeat what they were sent.
     */
    async forRequest(space, specs, name, host) {
      const { spec, secret } = await find(space, specs, name, host);
      return {
        headers: spec.header
          ? { [spec.header.toLowerCase()]: secret }
          : { authorization: `Bearer ${secret}` },
        redact: createRedactor(secret),
      };
    },

    async sign(space, specs, name, text) {
      const { secret } = await find(space, specs, name);
      return crypto
        .createHmac("sha256", secret)
        .update(String(text))
        .digest("hex");
    },

    /** Takes the keys entered while trying a draft along when it is published,
        except where the published mod has one already. */
    async move(from, to, specs, actorId) {
      for (const spec of specs) {
        const secret = await stored(from, spec);
        if (secret && (await stored(to, spec)) === null)
          await set(to, spec, secret, actorId);
      }
    },

    async forget(space, actorId) {
      for (const { handle } of await vault.listSecrets())
        if (handle.startsWith(folderOf(space)))
          await vault.deleteSecret(handle, actorId);
    },
  };
}
