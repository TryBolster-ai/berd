import crypto from "node:crypto";
import { ModError } from "../errors.mjs";

const PREFIX = "vault://mods/";
const MAX_KEY = 8_000;

/** Kept from everything that lists or uses the vault by handle. */
export const isModKey = (handle) =>
  String(handle ?? "")
    .trim()
    .replace(/^vault:\/\//, "")
    .startsWith("mods/");

/**
 * The keys a mod needs for outside services. A person types each one once. Mods
 * can have it added to a request to the one host it is for, or sign with it, and
 * never see it.
 *
 * `space` is a mod, or one person's draft of it, which has keys of its own.
 */
export function createKeys({ vault }) {
  // Hashed, because the vault allows neither the length nor every character of it.
  const handleOf = (space, name) =>
    `${PREFIX}${crypto.createHash("sha256").update(space).digest("hex").slice(0, 40)}/${name}`;
  /* What the key was entered for. A version that sends it somewhere else has to
     ask again. */
  const boundTo = ({ host = "", header = "" }) => [host, header].join(" ");

  const stored = async (space, spec) => {
    const found = await vault.getDecryptedSecretInternal(
      handleOf(space, spec.name),
    );
    return found?.scope === boundTo(spec) ? found.secret : null;
  };
  const set = (space, spec, value, actorId) =>
    vault.setSecret({
      handle: handleOf(space, spec.name),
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

    async enter(space, specs, { name, value }, actorId) {
      const spec = specs.find((s) => s.name === name);
      if (!spec) throw new ModError("The mod does not use that key");
      const text = String(value ?? "").trim();
      if (!text || text.length > MAX_KEY || /[\r\n]/.test(text))
        throw new ModError("Enter the key on one line");
      await set(space, spec, text, actorId);
    },

    /** The headers that carry a key to its host. */
    async headersFor(space, specs, name, host) {
      const spec = specs.find((s) => s.name === name);
      if (!spec) throw new ModError(`There is no key "${name}"`);
      if (spec.host !== host)
        throw new ModError(`The key "${name}" is not for ${host}`);
      const secret = await stored(space, spec);
      if (!secret) throw new ModError(`Enter the key "${spec.label}" first`);
      return spec.header
        ? { [spec.header.toLowerCase()]: secret }
        : { authorization: `Bearer ${secret}` };
    },

    async sign(space, specs, name, text) {
      const spec = specs.find((s) => s.name === name);
      if (!spec) throw new ModError(`There is no key "${name}"`);
      const secret = await stored(space, spec);
      if (!secret) throw new ModError(`Enter the key "${spec.label}" first`);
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
        if (handle.startsWith(handleOf(space, "")))
          await vault.deleteSecret(handle, actorId);
    },
  };
}
