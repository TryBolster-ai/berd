import crypto from "node:crypto";
import { cleanKey } from "../apps/sendable.mjs";
import { isDatabaseTrouble } from "../db/errors.mjs";
import { VAULT_OWNERS } from "../services/vaultService.mjs";
import { WorkflowError } from "./errors.mjs";

const secretHandle = (id) => `vault://${VAULT_OWNERS.workflows}${id}`;
const webhookHandle = (id) => `${secretHandle(id)}/webhook`;
/** How long a tool may take to say whether it accepts a secret. An admin waits for it,
    and a proxy in between gives up after a minute. */
const CHECK_MS = 15_000;

/** Compared in constant time, so that how long a refusal takes says nothing. */
const isSame = (given, expected) => {
  const [a, b] = [Buffer.from(given), Buffer.from(expected)];
  return a.length === b.length && crypto.timingSafeEqual(a, b);
};

/** "Access token" becomes "access token", and "API key" stays. */
export const inSentence = (label) =>
  /^[A-Z][a-z]/.test(label) ? label[0].toLowerCase() + label.slice(1) : label;

/**
 * Links to outside tools. Secrets live only in the vault: requests go through its
 * proxy, which adds the secret for approved addresses, so no workflow, log or
 * agent ever sees one.
 *
 * Connections are shared by the whole workspace, like the vault itself.
 *
 * `onChange()` is called when a connection stops working or works again, which nobody
 * presses a button for. Whoever connects or disconnects tells the others itself.
 */
export function createConnections({
  db,
  vault: wholeVault,
  registry,
  onChange,
}) {
  const vault = wholeVault.ownedBy(VAULT_OWNERS.workflows);
  const toConnection = (row) => ({
    id: row.id,
    connectorId: row.connector_id,
    name: row.name,
    config: JSON.parse(row.config_json),
    createdBy: row.created_by,
    createdAt: row.created_at,
  });
  const find = async (id) => {
    const row = await db.queryOne("SELECT * FROM wf_connections WHERE id = ?", [
      String(id ?? ""),
    ]);
    return row ? toConnection(row) : null;
  };
  const gone = () => new WorkflowError("That connection no longer exists", 404);
  const get = async (id) => {
    const connection = await find(id);
    if (!connection) throw gone();
    return connection;
  };
  /** Those whose tool last said that it does not take the secret. Kept in memory: after
      a restart the first request says it again. */
  const refused = new Set();
  /** Remembers what the tool made of the secret this time. Only a change is told:
      pages used to go on showing "Connected" after a token had ended, and telling at
      every request would have all of them load again and again. */
  const noteAnswer = (id, { ok, isRefusal }) => {
    if (isRefusal && !refused.has(id)) {
      refused.add(id);
      onChange();
    } else if (ok && refused.delete(id)) onChange();
  };

  /** What was typed for the two secrets, or nothing for one that this tool does not
      have. Only the first is ever sent. An HTTP header may need a space in it. */
  const readSecrets = (spec, { secret, webhookSecret }) => {
    const typed = spec.secret ? cleanKey(secret, { spaces: true }) : "";
    return {
      token: typed && spec.secret.read ? spec.secret.read(typed) : typed,
      hookSecret: spec.webhookSecret ? String(webhookSecret ?? "").trim() : "",
    };
  };
  const saveSecret = (id, connector, { label, config, token, actorId }) =>
    vault.setSecret({
      ...connector.connection.vault(config),
      handle: secretHandle(id),
      label,
      provider: `workflow-${connector.id}`,
      secretValue: token,
      actorId,
    });
  const saveWebhookSecret = (id, name, secretValue, actorId) =>
    vault.setSecret({
      handle: webhookHandle(id),
      label: `${name} webhook`,
      provider: "workflow-webhook",
      secretValue,
      actorId,
    });
  const webhookSecretOf = async (id) =>
    (await vault.getDecryptedSecretInternal(webhookHandle(id)))?.secret ?? "";
  const deleteSecrets = async (id, actorId) => {
    await vault.deleteSecret(secretHandle(id), actorId);
    await vault.deleteSecret(webhookHandle(id), actorId);
  };

  /** What a tool answered. A failure becomes an error that names it. Most tools
      say 401 when they do not take the secret. `refused` is for one that means something
      else by it, or says it in another way. */
  const answerOf = (name, res, refused = (_body, status) => status === 401) => {
    if (res.ok) return res.body;
    const { message, error } = res.body ?? {};
    // Google Ads has its real reason inside, and a general sentence outside.
    const reason =
      message ??
      error?.details?.[0]?.errors?.[0]?.message ??
      error?.message ??
      res.body?.error_description ??
      error ??
      (res.location ? `it sends you to ${res.location}` : "");
    // `answered` tells "not there" from "not allowed" without reading words. The
    // vault follows no redirect, so `location` is for a caller that may.
    throw Object.assign(
      new WorkflowError(
        `${name} answered ${res.status}${reason ? `: ${String(reason).slice(0, 300)}` : ""}`,
      ),
      {
        answered: res.status,
        location: res.location,
        isRefusal: refused(res.body, res.status),
      },
    );
  };

  /** Passes by the secret they were given for, until shortly before they end. Only in
      memory: another one is asked for in a moment. */
  const passes = new Map();
  /**
   * The vault entry to ask a tool with. Most take the secret itself. Google Ads takes only
   * a pass for an hour that it gives for the secret, and a connector says how to get one.
   * The secret stays here then, and the request for the pass is in the vault's log too.
   */
  const entryFor = async (entry, { name, connection: spec }, options) => {
    if (!spec.pass) return entry;
    const key = crypto.createHash("sha256").update(entry.secret).digest("hex");
    const have = passes.get(key);
    if (have?.until > Date.now()) return { ...entry, secret: have.secret };
    passes.delete(key);
    const { secret, seconds } = await spec.pass.get(
      entry.secret,
      async (request) =>
        answerOf(
          name,
          await vault.requestWith(
            {
              ...entry,
              allowedDomains: [spec.pass.host],
              injectMode: "none",
            },
            { ...request, ...options },
          ),
          spec.pass.refused,
        ),
    );
    passes.set(key, { secret, until: Date.now() + (seconds - 120) * 1000 });
    return { ...entry, secret };
  };

  /** The request function a connector's action gets. Failures become errors. */
  const requester = (connection, actorId) => {
    const connector = registry.get(connection.connectorId);
    return async ({ method, url, headers, body }) => {
      const handle = secretHandle(connection.id);
      try {
        const saved = connector.connection.pass
          ? await vault.getDecryptedSecretInternal(handle)
          : null;
        if (connector.connection.pass && !saved) throw gone();
        const request = { method, url, headers, body, actorId };
        const res = saved
          ? await vault.requestWith(
              await entryFor(saved, connector, { actorId }),
              request,
            )
          : await vault.proxyRequest({ handle, ...request });
        const answer = answerOf(
          connection.name,
          res,
          connector.connection.refused,
        );
        noteAnswer(connection.id, { ok: true });
        return answer;
      } catch (err) {
        noteAnswer(connection.id, err);
        throw err;
      }
    };
  };

  /**
   * Asks the tool whether it takes a secret before anything is kept. A wrong one used
   * to show as connected until a workflow failed.
   *
   * Nothing is stored for this. The token used to be in the vault meanwhile, under a
   * name of its own, and stayed there for good when HQ was stopped at that moment.
   *
   * Only a clear no stops it. A tool that is down or takes too long, or a token that
   * may do little, says nothing about the secret.
   */
  const tryOut = async (id, connector, config, token, actorId) => {
    if (!connector.check) return;
    const entry = {
      ...connector.connection.vault(config),
      handle: secretHandle(id),
      secret: token,
    };
    const signal = AbortSignal.timeout(CHECK_MS);
    const ask = async (request) =>
      answerOf(
        connector.name,
        await vault.requestWith(
          await entryFor(entry, connector, { actorId, signal }),
          { ...request, actorId, signal },
        ),
        connector.connection.refused,
      );
    try {
      await connector.check(ask);
    } catch (err) {
      if (err.isRefusal)
        throw new WorkflowError(
          `${connector.name} did not accept that ${inSentence(connector.connection.secret.label)}`,
        );
    }
  };

  return {
    get,
    requester,
    /** Whether its tool last refused the secret, so that somebody has to put in another. */
    isRefused: (id) => refused.has(id),

    async list() {
      const rows = await db.queryAll(
        "SELECT * FROM wf_connections ORDER BY created_at ASC",
      );
      return rows.map(toConnection);
    },

    /**
     * A generated webhook secret is returned here once and never again, because
     * the vault does not give secrets back.
     */
    async create(userId, { connectorId, name, config, ...typed }) {
      const connector = registry.get(connectorId);
      if (!connector.connection)
        throw new WorkflowError(`${connector.name} needs no connection`);
      const clean = Object.fromEntries(
        connector.connection.fields.map((f) => [
          f.key,
          String(config?.[f.key] ?? "").trim(),
        ]),
      );
      connector.connection.validate?.(clean);
      const { token, hookSecret } = readSecrets(connector.connection, typed);
      if (connector.connection.secret?.required && !token)
        throw new WorkflowError(
          `${connector.connection.secret.label} is required`,
        );
      const id = `cn-${crypto.randomBytes(20).toString("hex")}`;
      if (token) await tryOut(id, connector, clean, token, userId);
      const label =
        String(name ?? "")
          .trim()
          .slice(0, 80) || connector.name;
      if (token)
        await saveSecret(id, connector, {
          label,
          config: clean,
          token,
          actorId: userId,
        });
      const generated = connector.webhook?.generatesSecret
        ? crypto.randomBytes(32).toString("hex")
        : null;
      // For a tool that cannot sign, the end of its address is the secret. The id used
      // to be, but everybody in HQ sees that, in workflows and in Apps.
      const inAddress = connector.webhook?.unsigned
        ? crypto.randomBytes(20).toString("hex")
        : null;
      const kept = generated ?? inAddress ?? hookSecret;
      if (kept) await saveWebhookSecret(id, label, kept, userId);
      await db.exec(
        "INSERT INTO wf_connections (id, connector_id, name, config_json, created_by, created_at) VALUES (?, ?, ?, ?, ?, ?)",
        [
          id,
          connector.id,
          label,
          JSON.stringify(clean),
          userId,
          new Date().toISOString(),
        ],
      );
      return { connection: await get(id), webhookSecret: generated };
    },

    /**
     * Puts in other secrets, such as a token that ran out. The connection stays the
     * same one, so the products and workflows that use it go on. Before, the only way
     * was to remove it and set up each of them again. What is left empty stays.
     *
     * The address of a tool that cannot sign stays as well, because the tool has it. One
     * that got out is replaced by connecting again.
     */
    async changeSecrets(userId, id, typed) {
      const { connectorId, config, name } = await get(id);
      const connector = registry.get(connectorId);
      const { connection: spec } = connector;
      const { token, hookSecret } = readSecrets(spec, typed);
      if (!token && !hookSecret)
        throw new WorkflowError(`Enter the ${inSentence(spec.secret.label)}`);
      if (token) {
        await tryOut(id, connector, config, token, userId);
        await saveSecret(id, connector, {
          label: name,
          config,
          token,
          actorId: userId,
        });
        refused.delete(id);
      }
      if (hookSecret) await saveWebhookSecret(id, name, hookSecret, userId);
      // Somebody may have disconnected it during the check. The new token used to stay
      // in the vault then, where no screen shows it. `remove` takes the connection away
      // before its secrets, so one that is still here now has them taken along.
      if (!(await find(id))) {
        await deleteSecrets(id, userId);
        throw gone();
      }
    },

    async remove(userId, id) {
      const connection = await get(id);
      await db.exec("DELETE FROM wf_connections WHERE id = ?", [connection.id]);
      await deleteSecrets(id, userId);
      refused.delete(id);
    },

    /** Where a tool sends its webhooks. Only for an admin: it is all that somebody needs
        to start a workflow with a tool that cannot sign.

        Empty for a tool that sends HQ nothing, such as an ad network: an address was shown
        for it too, and nothing would have come of using it. Null when it cannot be read any
        more, such as after a database was restored next to another vault key. The other
        connections are still listed then. */
    async webhookPath({ id, connectorId }) {
      const { webhook } = registry.get(connectorId);
      if (!webhook) return "";
      const path = `/api/v1/hooks/${id}`;
      if (!webhook.unsigned) return path;
      const token = await webhookSecretOf(id).catch((err) => {
        if (isDatabaseTrouble(err)) throw err;
        return null;
      });
      if (token === null) return null;
      return token ? `${path}/${token}` : path;
    },

    /** Events in one webhook call, or null when it is not genuine. `token` is what came
        after the id in the address.

        A connection from before addresses had a token has none stored, and goes on
        answering at the address its tool knows. Everybody in HQ can work that one out,
        until an admin connects the tool again. */
    async readWebhook(id, { token = "", method, url, headers, rawBody }) {
      const connection = await get(id);
      const { webhook } = registry.get(connection.connectorId);
      if (!webhook) return null;
      const secret = await webhookSecretOf(id);
      if (!webhook.unsigned && !secret) return null;
      if (!isSame(token, webhook.unsigned ? secret : "")) return null;
      if (!webhook.verify({ method, url, headers, rawBody, secret }))
        return null;
      let body;
      try {
        body = JSON.parse(rawBody || "{}");
      } catch {
        throw new WorkflowError("Send the webhook as JSON");
      }
      return webhook.parse({ headers, body }).map((event) => ({
        ...event,
        connectorId: connection.connectorId,
        connectionId: connection.id,
      }));
    },
  };
}
