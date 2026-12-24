import crypto from "node:crypto";
import { VAULT_OWNERS } from "../services/vaultService.mjs";
import { WorkflowError } from "./errors.mjs";

const secretHandle = (id) => `vault://${VAULT_OWNERS.workflows}${id}`;
const webhookHandle = (id) => `${secretHandle(id)}/webhook`;
/** "Access token" becomes "access token", and "API key" stays. */
export const inSentence = (label) =>
  /^[A-Z][a-z]/.test(label) ? label[0].toLowerCase() + label.slice(1) : label;

/**
 * Links to outside tools. Secrets live only in the vault: requests go through its
 * proxy, which adds the secret for approved addresses, so no workflow, log or
 * agent ever sees one.
 *
 * Connections are shared by the whole workspace, like the vault itself.
 */
export function createConnections({ db, vault: wholeVault, registry }) {
  const vault = wholeVault.ownedBy(VAULT_OWNERS.workflows);
  const toConnection = (row) => ({
    id: row.id,
    connectorId: row.connector_id,
    name: row.name,
    config: JSON.parse(row.config_json),
    createdBy: row.created_by,
    createdAt: row.created_at,
  });
  const get = async (id) => {
    const row = await db.queryOne("SELECT * FROM wf_connections WHERE id = ?", [
      String(id ?? ""),
    ]);
    if (!row) throw new WorkflowError("That connection no longer exists", 404);
    return toConnection(row);
  };
  /** Those whose tool last said that it does not take the secret. Kept in memory: after
      a restart the first request says it again. */
  const refused = new Set();

  /** What was typed for a secret, or nothing when this tool has none. */
  const cleanSecret = (value, spec) => {
    if (!spec) return "";
    const secret = String(value ?? "").trim();
    // It would break the request, and the tool would seem to be out of reach.
    if (/[\r\n]/.test(secret))
      throw new WorkflowError(
        `Enter the ${inSentence(spec.label)} on one line`,
      );
    return secret;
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

  /** The request function a connector's action gets. Failures become errors. */
  const requester = (connection, actorId) => {
    return async ({ method, url, headers, body }) => {
      const res = await vault.proxyRequest({
        handle: secretHandle(connection.id),
        method,
        url,
        headers,
        body,
        actorId,
      });
      if (res.status === 401) refused.add(connection.id);
      else if (res.ok) refused.delete(connection.id);
      if (!res.ok) {
        const reason =
          res.body?.message ??
          res.body?.error ??
          (res.location ? `it sends you to ${res.location}` : "");
        // `answered` tells "not there" from "not allowed" without reading words. The
        // vault follows no redirect, so `location` is for a caller that may.
        throw Object.assign(
          new WorkflowError(
            `${connection.name} answered ${res.status}${reason ? `: ${String(reason).slice(0, 300)}` : ""}`,
          ),
          { answered: res.status, location: res.location },
        );
      }
      return res.body;
    };
  };

  /**
   * Asks the tool whether it takes a secret before anything is kept with it, under a
   * name of its own because only the vault sends secrets. A wrong one used to show as
   * connected until a workflow failed.
   *
   * Only a clear no stops it. A tool that is down, or a token that may do little,
   * says nothing about the secret.
   */
  const tryOut = async (connector, config, token, actorId) => {
    if (!connector.check) return;
    const id = `try-${crypto.randomBytes(10).toString("hex")}`;
    const label = `${connector.name}, being checked`;
    await saveSecret(id, connector, { label, config, token, actorId });
    try {
      await connector.check(requester({ id, name: connector.name }, actorId));
    } catch (err) {
      if (err.answered === 401)
        throw new WorkflowError(
          `${connector.name} did not accept that ${inSentence(connector.connection.secret.label)}`,
        );
    } finally {
      refused.delete(id);
      await vault.deleteSecret(secretHandle(id), actorId);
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
    async create(userId, { connectorId, name, config, secret, webhookSecret }) {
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
      const token = cleanSecret(secret, connector.connection.secret);
      if (connector.connection.secret?.required && !token)
        throw new WorkflowError(
          `${connector.connection.secret.label} is required`,
        );
      if (token) await tryOut(connector, clean, token, userId);

      // Long and random: for tools that cannot sign, the address is the secret.
      const id = `cn-${crypto.randomBytes(20).toString("hex")}`;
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
      const hookSecret =
        generated ??
        cleanSecret(webhookSecret, connector.connection.webhookSecret);
      if (hookSecret) await saveWebhookSecret(id, label, hookSecret, userId);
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
     */
    async changeSecrets(userId, id, { secret, webhookSecret }) {
      const { connectorId, config, name } = await get(id);
      const connector = registry.get(connectorId);
      const { connection: spec } = connector;
      const token = cleanSecret(secret, spec.secret);
      const hookSecret = cleanSecret(webhookSecret, spec.webhookSecret);
      if (!token && !hookSecret)
        throw new WorkflowError(`Enter the ${inSentence(spec.secret.label)}`);
      if (token) {
        await tryOut(connector, config, token, userId);
        await saveSecret(id, connector, {
          label: name,
          config,
          token,
          actorId: userId,
        });
        refused.delete(id);
      }
      if (hookSecret) await saveWebhookSecret(id, name, hookSecret, userId);
    },

    async remove(userId, id) {
      const connection = await get(id);
      await db.exec("DELETE FROM wf_connections WHERE id = ?", [connection.id]);
      await vault.deleteSecret(secretHandle(id), userId);
      await vault.deleteSecret(webhookHandle(id), userId);
      refused.delete(id);
    },

    /** Events in one webhook call, or null when it is not genuine. */
    async readWebhook(id, { method, url, headers, rawBody }) {
      const connection = await get(id);
      const { webhook } = registry.get(connection.connectorId);
      if (!webhook) return null;
      const stored = await vault.getDecryptedSecretInternal(webhookHandle(id));
      if (!webhook.unsigned && !stored) return null;
      if (
        !webhook.verify({
          method,
          url,
          headers,
          rawBody,
          secret: stored?.secret ?? "",
        })
      )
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
