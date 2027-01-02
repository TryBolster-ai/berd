import { DatabaseSync } from "node:sqlite";
import pg from "pg";
import { openSshTunnel } from "./tunnel.mjs";

/* One connection to a database, open for as long as `work` takes. Each of these closes it
   after, also when something failed, and gives what `work` gave.

   A connection can break while nothing waits for it. Without a listener for that, Node
   ends the whole server, so each of them has one. Whatever is asked next fails by itself. */
const ignore = () => {};

// Optional database drivers live in server/package.json and are loaded on demand so
// workspaces/CI environments that only run SQLite/Postgres tests never crash on import.
const loadMysql = async () => (await import("mysql2/promise")).default;
const loadRedis = async () => (await import("ioredis")).default;
const loadDynamo = async () => {
  const [clientMod, docMod] = await Promise.all([
    import("@aws-sdk/client-dynamodb"),
    import("@aws-sdk/lib-dynamodb"),
  ]);
  return { ...clientMod, ...docMod };
};

async function withTunnelIfEnabled(config, secrets, defaultPort, fn) {
  const ssh = config.sshTunnel;
  if (!ssh?.enabled) {
    return fn(config.host || "127.0.0.1", Number(config.port) || defaultPort);
  }
  const tunnel = await openSshTunnel({
    sshHost: ssh.host,
    sshPort: ssh.port || 22,
    sshUsername: ssh.username,
    sshPassword: secrets.sshPassword,
    sshPrivateKey: secrets.sshPrivateKey,
    targetHost: config.host || "127.0.0.1",
    targetPort: Number(config.port) || defaultPort,
  });
  try {
    return await fn(tunnel.localHost, tunnel.localPort);
  } finally {
    await tunnel.close();
  }
}

export const withMysql = (db, secrets, work) =>
  withTunnelIfEnabled(db.config, secrets, 3306, async (host, port) => {
    const mysql = await loadMysql();
    const conn = await mysql.createConnection({
      host,
      port,
      user: db.config.username || undefined,
      password: secrets.password || undefined,
      database: db.config.database || undefined,
      ssl: db.config.ssl ? { rejectUnauthorized: false } : undefined,
      multipleStatements: true,
      connectTimeout: 10_000,
    });
    conn.on("error", ignore);
    try {
      return await work(conn);
    } finally {
      await conn.end().catch(() => conn.destroy());
    }
  });

export const withPostgres = (db, secrets, work) =>
  withTunnelIfEnabled(db.config, secrets, 5432, async (host, port) => {
    const client = new pg.Client({
      host,
      port,
      user: db.config.username || undefined,
      password: secrets.password || undefined,
      database: db.config.database || undefined,
      ssl: db.config.ssl ? { rejectUnauthorized: false } : undefined,
      connectionTimeoutMillis: 10_000,
    });
    client.on("error", ignore);
    await client.connect();
    try {
      return await work(client);
    } finally {
      await client.end().catch(ignore);
    }
  });

export async function withSqlite({ config }, work) {
  const filePath = config.filePath || ":memory:";
  const sqlite = new DatabaseSync(filePath, {
    readOnly: Boolean(config.readOnly && filePath !== ":memory:"),
  });
  try {
    return await work(sqlite);
  } finally {
    sqlite.close();
  }
}

/** Gives `work` the commands of AWS too, which are only loaded when one is needed. */
export async function withDynamo({ config }, secrets, work) {
  const aws = await loadDynamo();
  const client = new aws.DynamoDBClient({
    region: config.region || "us-east-1",
    ...(config.endpoint ? { endpoint: config.endpoint } : {}),
    ...(secrets.awsAccessKeyId && secrets.awsSecretAccessKey
      ? {
          credentials: {
            accessKeyId: secrets.awsAccessKeyId,
            secretAccessKey: secrets.awsSecretAccessKey,
            ...(secrets.awsSessionToken
              ? { sessionToken: secrets.awsSessionToken }
              : {}),
          },
        }
      : {}),
  });
  try {
    const doc = aws.DynamoDBDocumentClient.from(client);
    return await work({ aws, client, doc });
  } finally {
    client.destroy();
  }
}

export const withRedis = (db, secrets, work) =>
  withTunnelIfEnabled(db.config, secrets, 6379, async (host, port) => {
    const Redis = await loadRedis();
    const redis = new Redis({
      host,
      port,
      username: db.config.username || undefined,
      password: secrets.password || secrets.redisPassword || undefined,
      db: Number(db.config.dbIndex) || 0,
      tls: db.config.ssl ? { rejectUnauthorized: false } : undefined,
      connectTimeout: 10_000,
      maxRetriesPerRequest: 1,
    });
    redis.on("error", ignore);
    try {
      return await work(redis);
    } finally {
      redis.disconnect();
    }
  });
