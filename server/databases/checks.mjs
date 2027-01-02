const SQL_WRITE_RE =
  /\b(INSERT|UPDATE|DELETE|DROP|ALTER|TRUNCATE|CREATE|REPLACE|GRANT|REVOKE|RENAME|MERGE|CALL|EXEC|EXECUTE|SET\s+GLOBAL)\b/i;

const SQL_DESTRUCTIVE_RE =
  /\b(DROP\s+(TABLE|DATABASE|SCHEMA|INDEX|COLUMN)|TRUNCATE\s+TABLE|DELETE\s+FROM\s+\S+\s*(;|$)|UPDATE\s+\S+\s+SET\s+(?:(?!\bWHERE\b)[\s\S])*(;|$))/i;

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

/**
 * Why someone may not run these statements now, or null when they may.
 *
 * What deletes things has to be confirmed first. The lines it is on are told, because a
 * long script is often from somebody else. Dropping a column used to need no answer.
 *
 * @param role what `roleForDatabase` says
 * @param statements from `splitStatements`
 */
export function refusal({ db, role, statements, confirmed }) {
  if (statements.length === 0)
    return { status: 400, error: "There is nothing to run in this script" };
  if (
    (db.config?.readOnly || role === "viewer") &&
    statements.some((s) => isWriteScript(db.engine, s.text))
  )
    return {
      status: 403,
      error: db.config?.readOnly
        ? "This database connection is in read-only mode"
        : "You have view-only access to this database",
    };
  if (confirmed) return null;
  const lines = statements
    .filter((s) => isDestructiveScript(db.engine, s.text))
    .map((s) => s.line);
  return lines.length === 0
    ? null
    : {
        status: 409,
        requiresConfirmation: true,
        lines: [...new Set(lines)],
        error:
          "This script contains a destructive statement (DROP, TRUNCATE, FLUSH, or unqualified DELETE/UPDATE). Confirm before running.",
      };
}
