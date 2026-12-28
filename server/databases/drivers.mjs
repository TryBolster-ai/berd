import { DatabaseSync } from "node:sqlite";
import pg from "pg";
import { openSshTunnel } from "./tunnel.mjs";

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

const SQL_WRITE_RE =
  /\b(INSERT|UPDATE|DELETE|DROP|ALTER|TRUNCATE|CREATE|REPLACE|GRANT|REVOKE|RENAME|MERGE|CALL|EXEC|EXECUTE|SET\s+GLOBAL)\b/i;

const SQL_DESTRUCTIVE_RE =
  /\b(DROP\s+(TABLE|DATABASE|SCHEMA|INDEX)|TRUNCATE\s+TABLE|DELETE\s+FROM\s+\S+\s*(;|$)|UPDATE\s+\S+\s+SET\s+(?:(?!\bWHERE\b)[\s\S])*(;|$))/i;

const REDIS_WRITE_CMDS = new Set([
  "SET",
  "SETEX",
  "PSETEX",
  "SETNX",
  "MSET",
  "DEL",
  "UNLINK",
  "FLUSHDB",
  "FLUSHALL",
  "HSET",
  "HDEL",
  "LPUSH",
  "RPUSH",
  "LPOP",
  "RPOP",
  "SADD",
  "SREM",
  "ZADD",
  "ZREM",
  "EXPIRE",
  "PEXPIRE",
  "PERSIST",
  "RENAME",
  "INCR",
  "DECR",
  "INCRBY",
  "DECRBY",
  "APPEND",
]);

export function isWriteScript(engine, script) {
  const s = String(script || "").trim();
  if (!s) return false;
  if (engine === "redis") {
    return s
      .split(/\r?\n/)
      .map((l) => l.trim())
      .filter((l) => l && !l.startsWith("#"))
      .some((line) => REDIS_WRITE_CMDS.has(line.split(/\s+/)[0].toUpperCase()));
  }
  if (engine === "dynamodb") {
    if (s.startsWith("{")) {
      try {
        const parsed = JSON.parse(s);
        return ["put", "delete", "update"].includes(
          String(parsed.action || "").toLowerCase(),
        );
      } catch {
        return false;
      }
    }
    return SQL_WRITE_RE.test(s);
  }
  return SQL_WRITE_RE.test(s);
}

export function isDestructiveScript(engine, script) {
  const s = String(script || "").trim();
  if (!s) return false;
  if (engine === "redis") {
    return /\b(FLUSHDB|FLUSHALL|DEL)\b/i.test(s);
  }
  if (engine === "dynamodb") {
    if (s.startsWith("{")) {
      try {
        const parsed = JSON.parse(s);
        return String(parsed.action || "").toLowerCase() === "delete";
      } catch {
        return false;
      }
    }
    return /\bDELETE\b/i.test(s);
  }
  return SQL_DESTRUCTIVE_RE.test(s);
}

function safeIdent(name, quote = "`") {
  const clean = String(name || "").trim();
  if (!/^[a-zA-Z0-9_.$ -]+$/.test(clean)) {
    throw new Error(`Invalid identifier: ${clean}`);
  }
  return `${quote}${clean.replaceAll(quote, quote + quote)}${quote}`;
}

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

function normalizeRows(rows) {
  if (!Array.isArray(rows) || rows.length === 0) {
    return { columns: [], rows: [] };
  }
  const colSet = new Set();
  for (const r of rows) {
    if (r && typeof r === "object") {
      for (const k of Object.keys(r)) colSet.add(k);
    }
  }
  const columns = [...colSet];
  return {
    columns,
    rows: rows.map((r) => {
      const out = {};
      for (const c of columns) {
        const v = r?.[c];
        out[c] =
          v instanceof Buffer
            ? `<Buffer ${v.length} bytes>`
            : typeof v === "bigint"
              ? v.toString()
              : v;
      }
      return out;
    }),
  };
}

/** Executes an operation against any supported database engine. */
export async function runDatabaseOp(db, secrets, op) {
  const { engine, config } = db;
  const started = Date.now();

  if (engine === "mysql") {
    return withTunnelIfEnabled(config, secrets, 3306, async (host, port) => {
      const mysql = await loadMysql();
      const conn = await mysql.createConnection({
        host,
        port,
        user: config.username || undefined,
        password: secrets.password || undefined,
        database: config.database || undefined,
        ssl: config.ssl ? { rejectUnauthorized: false } : undefined,
        multipleStatements: true,
        connectTimeout: 10_000,
      });
      try {
        if (op.type === "test") {
          const [rows] = await conn.query("SELECT VERSION() AS version");
          return {
            ok: true,
            version: rows?.[0]?.version ?? "MySQL",
            durationMs: Date.now() - started,
          };
        }
        if (op.type === "listTables") {
          const [rows] = await conn.query(
            `SELECT TABLE_NAME AS name, TABLE_TYPE AS tableType, TABLE_ROWS AS rowCount
             FROM information_schema.tables
             WHERE TABLE_SCHEMA = DATABASE()
             ORDER BY TABLE_NAME`,
          );
          return {
            tables: rows.map((r) => ({
              name: r.name,
              kind: r.tableType === "VIEW" ? "view" : "table",
              rowCount: Number(r.rowCount ?? 0),
            })),
          };
        }
        if (op.type === "describeTable") {
          const [rows] = await conn.query(
            `DESCRIBE ${safeIdent(op.table, "`")}`,
          );
          return {
            columns: rows.map((r) => ({
              name: r.Field,
              type: r.Type,
              nullable: r.Null === "YES",
              key: r.Key || "",
            })),
          };
        }
        if (op.type === "browseTable") {
          const limit = Math.min(Math.max(1, Number(op.limit) || 100), 500);
          const offset = Math.max(0, Number(op.offset) || 0);
          const orderClause = op.orderBy
            ? ` ORDER BY ${safeIdent(op.orderBy, "`")} ${op.orderDir === "desc" ? "DESC" : "ASC"}`
            : "";
          const [rows] = await conn.query(
            `SELECT * FROM ${safeIdent(op.table, "`")}${orderClause} LIMIT ? OFFSET ?`,
            [limit, offset],
          );
          const norm = normalizeRows(rows);
          return {
            ...norm,
            rowCount: norm.rows.length,
            durationMs: Date.now() - started,
          };
        }
        if (op.type === "query") {
          const [result] = await conn.query(op.script);
          if (Array.isArray(result)) {
            const lastSet = Array.isArray(result[0])
              ? result[result.length - 1]
              : result;
            if (Array.isArray(lastSet)) {
              const norm = normalizeRows(lastSet);
              return {
                ...norm,
                rowCount: norm.rows.length,
                affectedRows: 0,
                durationMs: Date.now() - started,
              };
            }
          }
          return {
            columns: [],
            rows: [],
            rowCount: 0,
            affectedRows: Number(result?.affectedRows ?? 0),
            durationMs: Date.now() - started,
          };
        }
      } finally {
        await conn.end();
      }
    });
  }

  if (engine === "postgres") {
    return withTunnelIfEnabled(config, secrets, 5432, async (host, port) => {
      const client = new pg.Client({
        host,
        port,
        user: config.username || undefined,
        password: secrets.password || undefined,
        database: config.database || undefined,
        ssl: config.ssl ? { rejectUnauthorized: false } : undefined,
        connectionTimeoutMillis: 10_000,
      });
      await client.connect();
      try {
        if (op.type === "test") {
          const res = await client.query("SELECT version() AS version");
          return {
            ok: true,
            version: res.rows?.[0]?.version ?? "PostgreSQL",
            durationMs: Date.now() - started,
          };
        }
        if (op.type === "listTables") {
          const res = await client.query(
            `SELECT table_name AS name, table_type AS kind
             FROM information_schema.tables
             WHERE table_schema = 'public'
             ORDER BY table_name`,
          );
          return {
            tables: res.rows.map((r) => ({
              name: r.name,
              kind: r.kind === "VIEW" ? "view" : "table",
              rowCount: null,
            })),
          };
        }
        if (op.type === "describeTable") {
          const res = await client.query(
            `SELECT column_name AS name, data_type AS type, is_nullable AS nullable
             FROM information_schema.columns
             WHERE table_schema = 'public' AND table_name = $1
             ORDER BY ordinal_position`,
            [op.table],
          );
          return {
            columns: res.rows.map((r) => ({
              name: r.name,
              type: r.type,
              nullable: r.nullable === "YES",
              key: "",
            })),
          };
        }
        if (op.type === "browseTable") {
          const limit = Math.min(Math.max(1, Number(op.limit) || 100), 500);
          const offset = Math.max(0, Number(op.offset) || 0);
          const orderClause = op.orderBy
            ? ` ORDER BY ${safeIdent(op.orderBy, '"')} ${op.orderDir === "desc" ? "DESC" : "ASC"}`
            : "";
          const res = await client.query(
            `SELECT * FROM ${safeIdent(op.table, '"')}${orderClause} LIMIT $1 OFFSET $2`,
            [limit, offset],
          );
          const norm = normalizeRows(res.rows);
          return {
            ...norm,
            rowCount: norm.rows.length,
            durationMs: Date.now() - started,
          };
        }
        if (op.type === "query") {
          const res = await client.query(op.script);
          const last = Array.isArray(res) ? res[res.length - 1] : res;
          const norm = normalizeRows(last.rows ?? []);
          return {
            ...norm,
            rowCount: norm.rows.length,
            affectedRows: Number(last.rowCount ?? 0),
            durationMs: Date.now() - started,
          };
        }
      } finally {
        await client.end();
      }
    });
  }

  if (engine === "sqlite") {
    const filePath = config.filePath || ":memory:";
    const sqlite = new DatabaseSync(filePath, {
      readOnly: Boolean(config.readOnly && filePath !== ":memory:"),
    });
    try {
      if (op.type === "test") {
        const row = sqlite.prepare("SELECT sqlite_version() AS version").get();
        return {
          ok: true,
          version: `SQLite ${row?.version ?? ""}`.trim(),
          durationMs: Date.now() - started,
        };
      }
      if (op.type === "listTables") {
        const rows = sqlite
          .prepare(
            "SELECT name, type FROM sqlite_master WHERE type IN ('table','view') AND name NOT LIKE 'sqlite_%' ORDER BY name",
          )
          .all();
        return {
          tables: rows.map((r) => ({
            name: r.name,
            kind: r.type === "view" ? "view" : "table",
            rowCount: null,
          })),
        };
      }
      if (op.type === "describeTable") {
        const rows = sqlite
          .prepare(`PRAGMA table_info(${safeIdent(op.table, '"')})`)
          .all();
        return {
          columns: rows.map((r) => ({
            name: r.name,
            type: r.type || "TEXT",
            nullable: r.notnull === 0,
            key: r.pk ? "PRI" : "",
          })),
        };
      }
      if (op.type === "browseTable") {
        const limit = Math.min(Math.max(1, Number(op.limit) || 100), 500);
        const offset = Math.max(0, Number(op.offset) || 0);
        const orderClause = op.orderBy
          ? ` ORDER BY ${safeIdent(op.orderBy, '"')} ${op.orderDir === "desc" ? "DESC" : "ASC"}`
          : "";
        const rows = sqlite
          .prepare(
            `SELECT * FROM ${safeIdent(op.table, '"')}${orderClause} LIMIT ? OFFSET ?`,
          )
          .all(limit, offset);
        const norm = normalizeRows(rows);
        return {
          ...norm,
          rowCount: norm.rows.length,
          durationMs: Date.now() - started,
        };
      }
      if (op.type === "query") {
        const trimmed = String(op.script || "").trim();
        if (/^(SELECT|PRAGMA|EXPLAIN|WITH)\b/i.test(trimmed)) {
          const rows = sqlite.prepare(trimmed).all();
          const norm = normalizeRows(rows);
          return {
            ...norm,
            rowCount: norm.rows.length,
            affectedRows: 0,
            durationMs: Date.now() - started,
          };
        }
        sqlite.exec(trimmed);
        return {
          columns: [],
          rows: [],
          rowCount: 0,
          affectedRows: 1,
          durationMs: Date.now() - started,
        };
      }
    } finally {
      sqlite.close();
    }
  }

  if (engine === "dynamodb") {
    const {
      DescribeTableCommand,
      DynamoDBClient,
      ExecuteStatementCommand,
      ListTablesCommand,
      DeleteCommand,
      DynamoDBDocumentClient,
      GetCommand,
      PutCommand,
      QueryCommand,
      ScanCommand,
    } = await loadDynamo();
    const client = new DynamoDBClient({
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
    const doc = DynamoDBDocumentClient.from(client);
    try {
      if (op.type === "test") {
        const res = await client.send(new ListTablesCommand({ Limit: 1 }));
        return {
          ok: true,
          version: `DynamoDB (${config.region || "us-east-1"}, ${(res.TableNames ?? []).length > 0 ? "reachable" : "empty"})`,
          durationMs: Date.now() - started,
        };
      }
      if (op.type === "listTables") {
        const res = await client.send(new ListTablesCommand({ Limit: 100 }));
        return {
          tables: (res.TableNames ?? []).map((name) => ({
            name,
            kind: "table",
            rowCount: null,
          })),
        };
      }
      if (op.type === "describeTable") {
        const res = await client.send(
          new DescribeTableCommand({ TableName: op.table }),
        );
        const t = res.Table;
        return {
          columns: (t?.AttributeDefinitions ?? []).map((a) => ({
            name: a.AttributeName,
            type: a.AttributeType,
            nullable: false,
            key:
              t?.KeySchema?.find((k) => k.AttributeName === a.AttributeName)
                ?.KeyType || "",
          })),
        };
      }
      if (op.type === "browseTable") {
        const limit = Math.min(Math.max(1, Number(op.limit) || 100), 200);
        const res = await doc.send(
          new ScanCommand({ TableName: op.table, Limit: limit }),
        );
        const norm = normalizeRows(res.Items ?? []);
        return {
          ...norm,
          rowCount: norm.rows.length,
          durationMs: Date.now() - started,
        };
      }
      if (op.type === "query") {
        const trimmed = String(op.script || "").trim();
        if (trimmed.startsWith("{")) {
          const cmd = JSON.parse(trimmed);
          const action = String(cmd.action || "scan").toLowerCase();
          let res;
          if (action === "get") {
            res = await doc.send(
              new GetCommand({ TableName: cmd.table, Key: cmd.key }),
            );
            const norm = normalizeRows(res.Item ? [res.Item] : []);
            return {
              ...norm,
              rowCount: norm.rows.length,
              affectedRows: 0,
              durationMs: Date.now() - started,
            };
          }
          if (action === "query") {
            res = await doc.send(new QueryCommand(cmd.params ?? cmd));
            const norm = normalizeRows(res.Items ?? []);
            return {
              ...norm,
              rowCount: norm.rows.length,
              affectedRows: 0,
              durationMs: Date.now() - started,
            };
          }
          if (action === "put") {
            await doc.send(
              new PutCommand({ TableName: cmd.table, Item: cmd.item }),
            );
            return {
              columns: [],
              rows: [],
              rowCount: 0,
              affectedRows: 1,
              durationMs: Date.now() - started,
            };
          }
          if (action === "delete") {
            await doc.send(
              new DeleteCommand({ TableName: cmd.table, Key: cmd.key }),
            );
            return {
              columns: [],
              rows: [],
              rowCount: 0,
              affectedRows: 1,
              durationMs: Date.now() - started,
            };
          }
          res = await doc.send(
            new ScanCommand({
              TableName: cmd.table,
              Limit: cmd.limit || 100,
            }),
          );
          const norm = normalizeRows(res.Items ?? []);
          return {
            ...norm,
            rowCount: norm.rows.length,
            affectedRows: 0,
            durationMs: Date.now() - started,
          };
        }
        // PartiQL statement
        const res = await client.send(
          new ExecuteStatementCommand({ Statement: trimmed }),
        );
        const norm = normalizeRows(res.Items ?? []);
        return {
          ...norm,
          rowCount: norm.rows.length,
          affectedRows: 0,
          durationMs: Date.now() - started,
        };
      }
    } finally {
      client.destroy();
    }
  }

  if (engine === "redis") {
    return withTunnelIfEnabled(config, secrets, 6379, async (host, port) => {
      const Redis = await loadRedis();
      const redis = new Redis({
        host,
        port,
        username: config.username || undefined,
        password: secrets.password || secrets.redisPassword || undefined,
        db: Number(config.dbIndex) || 0,
        tls: config.ssl ? { rejectUnauthorized: false } : undefined,
        connectTimeout: 10_000,
        maxRetriesPerRequest: 1,
      });
      try {
        if (op.type === "test") {
          const pong = await redis.ping();
          const size = await redis.dbsize();
          return {
            ok: pong === "PONG",
            version: `Redis (${size} keys)`,
            durationMs: Date.now() - started,
          };
        }
        if (op.type === "listTables") {
          const [, keys] = await redis.scan("0", "COUNT", "200");
          const prefixes = new Map();
          for (const k of keys) {
            const p = k.includes(":") ? `${k.split(":")[0]}:*` : k;
            prefixes.set(p, (prefixes.get(p) ?? 0) + 1);
          }
          return {
            tables: [...prefixes.entries()]
              .sort((a, b) => a[0].localeCompare(b[0]))
              .map(([name, rowCount]) => ({
                name,
                kind: "keyspace",
                rowCount,
              })),
          };
        }
        if (op.type === "browseTable") {
          const pattern = op.table || "*";
          const limit = Math.min(Math.max(1, Number(op.limit) || 100), 200);
          const [, keys] = await redis.scan(
            "0",
            "MATCH",
            pattern,
            "COUNT",
            String(limit),
          );
          const rows = [];
          for (const key of keys.slice(0, limit)) {
            const type = await redis.type(key);
            const ttl = await redis.ttl(key);
            let value = "";
            if (type === "string") value = (await redis.get(key)) ?? "";
            else if (type === "hash")
              value = JSON.stringify(await redis.hgetall(key));
            else if (type === "list")
              value = JSON.stringify(await redis.lrange(key, 0, 20));
            else if (type === "set")
              value = JSON.stringify(await redis.smembers(key));
            else if (type === "zset")
              value = JSON.stringify(
                await redis.zrange(key, 0, 20, "WITHSCORES"),
              );
            rows.push({ key, type, ttl, value });
          }
          return {
            columns: ["key", "type", "ttl", "value"],
            rows,
            rowCount: rows.length,
            durationMs: Date.now() - started,
          };
        }
        if (op.type === "query") {
          const lines = String(op.script || "")
            .split(/\r?\n/)
            .map((l) => l.trim())
            .filter((l) => l && !l.startsWith("#"));
          const rows = [];
          for (const line of lines) {
            const parts =
              line
                .match(/(?:[^\s"]+|"[^"]*")+/g)
                ?.map((p) => p.replace(/^"|"$/g, "")) ?? [];
            if (!parts.length) continue;
            const [cmd, ...args] = parts;
            const result = await redis.call(cmd, ...args);
            rows.push({
              command: line,
              result:
                typeof result === "object"
                  ? JSON.stringify(result)
                  : String(result ?? "OK"),
            });
          }
          return {
            columns: ["command", "result"],
            rows,
            rowCount: rows.length,
            affectedRows: rows.length,
            durationMs: Date.now() - started,
          };
        }
      } finally {
        redis.disconnect();
      }
    });
  }

  throw new Error(`Unsupported database engine: ${engine}`);
}
