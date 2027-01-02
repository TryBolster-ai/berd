import {
  withDynamo,
  withMysql,
  withPostgres,
  withRedis,
  withSqlite,
} from "./connect.mjs";

function safeIdent(name, quote = "`") {
  const clean = String(name || "").trim();
  if (!/^[a-zA-Z0-9_.$ -]+$/.test(clean)) {
    throw new Error(`Invalid identifier: ${clean}`);
  }
  return `${quote}${clean.replaceAll(quote, quote + quote)}${quote}`;
}

export function normalizeRows(rows) {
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

/** Reads something of a database: `test`, `listTables`, `describeTable` or `browseTable`.
    Scripts are in run.mjs. */
export async function runDatabaseOp(db, secrets, op) {
  const { engine, config } = db;
  const started = Date.now();

  if (engine === "mysql") {
    return withMysql(db, secrets, async (conn) => {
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
        const [rows] = await conn.query(`DESCRIBE ${safeIdent(op.table, "`")}`);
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
    });
  }

  if (engine === "postgres") {
    return withPostgres(db, secrets, async (client) => {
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
    });
  }

  if (engine === "sqlite") {
    return withSqlite(db, async (sqlite) => {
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
    });
  }

  if (engine === "dynamodb") {
    return withDynamo(db, secrets, async ({ aws, client, doc }) => {
      if (op.type === "test") {
        const res = await client.send(new aws.ListTablesCommand({ Limit: 1 }));
        return {
          ok: true,
          version: `DynamoDB (${config.region || "us-east-1"}, ${(res.TableNames ?? []).length > 0 ? "reachable" : "empty"})`,
          durationMs: Date.now() - started,
        };
      }
      if (op.type === "listTables") {
        const res = await client.send(
          new aws.ListTablesCommand({ Limit: 100 }),
        );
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
          new aws.DescribeTableCommand({ TableName: op.table }),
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
          new aws.ScanCommand({ TableName: op.table, Limit: limit }),
        );
        const norm = normalizeRows(res.Items ?? []);
        return {
          ...norm,
          rowCount: norm.rows.length,
          durationMs: Date.now() - started,
        };
      }
    });
  }

  if (engine === "redis") {
    return withRedis(db, secrets, async (redis) => {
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
    });
  }

  throw new Error(`Unsupported database engine: ${engine}`);
}
