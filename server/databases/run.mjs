import {
  withDynamo,
  withMysql,
  withPostgres,
  withRedis,
  withSqlite,
} from "./connect.mjs";
import { normalizeRows } from "./drivers.mjs";

const answer = (rows, { columns, affectedRows = 0, note = "" } = {}) => {
  const norm = normalizeRows(rows);
  return {
    columns: norm.rows.length > 0 ? norm.columns : (columns ?? []),
    rows: norm.rows,
    affectedRows,
    note,
  };
};

const namesOf = (fields) => (fields ?? []).map((f) => f.name);

/* What MySQL says about a statement without rows. It used to be shown as a row itself,
   with names such as "serverStatus". */
const isHeader = (r) => r?.constructor?.name === "ResultSetHeader";

const ofMysql = (conn) => async (text) => {
  const [result, fields] = await conn.query(text);
  if (Array.isArray(result)) {
    // A procedure answers with several tables, and then how it went.
    const several = result.some((r) => Array.isArray(r) || isHeader(r));
    if (!several) return answer(result, { columns: namesOf(fields) });
    const last = result.findLastIndex((r) => Array.isArray(r));
    if (last >= 0)
      return answer(result[last], { columns: namesOf(fields?.[last]) });
    return answer([], { affectedRows: result.at(-1)?.affectedRows ?? 0 });
  }
  const note = String(result?.info ?? "").trim();
  return answer([], {
    // MySQL counts the rows an UPDATE found, also those that were already like that.
    affectedRows: Number(
      (/Changed:/.test(note) ? result.changedRows : result?.affectedRows) ?? 0,
    ),
    note,
  });
};

const ofPostgres = (client) => async (text) => {
  const res = await client.query(text);
  const last = Array.isArray(res) ? res.at(-1) : res;
  const reads = (last.fields ?? []).length > 0;
  return answer(last.rows ?? [], {
    columns: namesOf(last.fields),
    affectedRows: reads ? 0 : Number(last.rowCount ?? 0),
  });
};

const ofSqlite = (sqlite) => async (text) => {
  const statement = sqlite.prepare(text);
  const columns = namesOf(statement.columns());
  if (columns.length > 0) return answer(statement.all(), { columns });
  const { changes } = statement.run();
  return answer([], {
    // After others it still says what the last change was.
    affectedRows: /^(INSERT|UPDATE|DELETE|REPLACE|WITH)\b/i.test(text)
      ? Number(changes)
      : 0,
  });
};

const ofRedis = (redis) => async (line) => {
  const [command, ...args] = (line.match(/(?:[^\s"]+|"[^"]*")+/g) ?? []).map(
    (p) => p.replace(/^"|"$/g, ""),
  );
  const result = await redis.call(command, ...args);
  return answer([
    {
      command: line,
      result:
        typeof result === "object"
          ? JSON.stringify(result)
          : String(result ?? "OK"),
    },
  ]);
};

const ofDynamo =
  ({ aws, client, doc }) =>
  async (text) => {
    if (!text.startsWith("{")) {
      const res = await client.send(
        new aws.ExecuteStatementCommand({ Statement: text }),
      );
      return answer(res.Items ?? []);
    }
    const cmd = JSON.parse(text);
    const at = { TableName: cmd.table };
    switch (String(cmd.action || "scan").toLowerCase()) {
      case "get": {
        const res = await doc.send(new aws.GetCommand({ ...at, Key: cmd.key }));
        return answer(res.Item ? [res.Item] : []);
      }
      case "query": {
        const res = await doc.send(new aws.QueryCommand(cmd.params ?? cmd));
        return answer(res.Items ?? []);
      }
      case "put":
        await doc.send(new aws.PutCommand({ ...at, Item: cmd.item }));
        return answer([], { affectedRows: 1 });
      case "delete":
        await doc.send(new aws.DeleteCommand({ ...at, Key: cmd.key }));
        return answer([], { affectedRows: 1 });
      default: {
        const res = await doc.send(
          new aws.ScanCommand({ ...at, Limit: cmd.limit || 100 }),
        );
        return answer(res.Items ?? []);
      }
    }
  };

/** Gives `work` what runs one statement, always over the same connection, so that `USE`,
    variables and transactions hold for the statements after it. */
function withStatements(db, secrets, work) {
  switch (db.engine) {
    case "mysql":
      return withMysql(db, secrets, (conn) => work(ofMysql(conn)));
    case "postgres":
      return withPostgres(db, secrets, (client) => work(ofPostgres(client)));
    case "sqlite":
      return withSqlite(db, (sqlite) => work(ofSqlite(sqlite)));
    case "redis":
      return withRedis(db, secrets, (redis) => work(ofRedis(redis)));
    case "dynamodb":
      return withDynamo(db, secrets, (dynamo) => work(ofDynamo(dynamo)));
    default:
      throw new Error(`Unsupported database engine: ${db.engine}`);
  }
}

const LOCKED = new Set(["ER_LOCK_WAIT_TIMEOUT", "ER_LOCK_DEADLOCK", "55P03"]);

/** What went wrong, and what that means where the database only has its own words for it. */
function said(err) {
  const text = err instanceof Error ? err.message : String(err);
  if (LOCKED.has(err?.code))
    return `${text}. Something else holds a lock on what this statement needs, such as another run. Wait until that is over, then run this again.`;
  if (err?.fatal || /connection (terminated|lost)/i.test(text))
    return `${text}. The connection broke during this statement, so it may have gone through. Check before you run it again.`;
  return text;
}

const BEGINS = /^(BEGIN|START\s+TRANSACTION)\b/i;
const ENDS = /^(COMMIT|END|ROLLBACK(?!\s+(WORK\s+)?TO\b))\b/i;
/* In MySQL these save everything before them by themselves. */
const SAVES = /^(CREATE|ALTER|DROP|TRUNCATE|RENAME)\b/i;

/**
 * Runs the statements one after the other and stops at the first that fails. What ran
 * before it stays done, as in other database tools. In Postgres a script used to be all
 * or nothing. Whoever needs that puts BEGIN and COMMIT around it.
 *
 * @param statements from `splitStatements`
 * @param onBegin gets the index of each before it runs
 * @param onEnd gets the index, and `{ ms, columns, rows, affectedRows, note }` or
 *   `{ ms, error }`
 * @param mayGoOn is asked before each. When it says no, the rest does not run
 * @returns how it ended: `done`, `failed` or `stopped`, at which statement when it did not
 *   get through, and the line of a BEGIN that no COMMIT came after, which means that the
 *   database has undone what followed it. Throws when it cannot connect, and then nothing ran
 */
export function runStatements(
  db,
  secrets,
  statements,
  { onBegin = () => {}, onEnd = () => {}, mayGoOn = () => true } = {},
) {
  return withStatements(db, secrets, async (run) => {
    let undoneFrom = null;
    for (const [i, { text, line }] of statements.entries()) {
      if (!mayGoOn()) return { status: "stopped", at: i, undoneFrom };
      await onBegin(i);
      const started = Date.now();
      try {
        const got = await run(text);
        await onEnd(i, { ms: Date.now() - started, ...got });
      } catch (err) {
        await onEnd(i, { ms: Date.now() - started, error: said(err) });
        return { status: "failed", at: i, undoneFrom };
      }
      if (BEGINS.test(text)) undoneFrom = line;
      else if (ENDS.test(text) || (db.engine === "mysql" && SAVES.test(text)))
        undoneFrom = null;
    }
    return { status: "done", at: null, undoneFrom };
  });
}

/** Runs a script and gives only the last table it answered with. For agents, and for
    versions of the app from before scripts had pages of their own. */
export async function runForLastTable(db, secrets, statements) {
  const started = Date.now();
  let table = null;
  let affectedRows = 0;
  let problem = null;
  const { undoneFrom } = await runStatements(db, secrets, statements, {
    onEnd: (i, { error, columns, rows, affectedRows: n }) => {
      if (error)
        problem =
          statements.length > 1
            ? `Line ${statements[i].line}: ${error}`
            : error;
      else if (columns.length > 0) table = { columns, rows };
      affectedRows += n ?? 0;
    },
  });
  if (problem) throw new Error(problem);
  const { columns, rows } = table ?? { columns: [], rows: [] };
  return {
    columns,
    rows,
    rowCount: rows.length,
    affectedRows,
    statements: statements.length,
    durationMs: Date.now() - started,
    ...(undoneFrom ? { undoneFrom } : {}),
  };
}
