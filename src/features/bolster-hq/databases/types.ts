export type DbEngine = "mysql" | "postgres" | "sqlite" | "dynamodb" | "redis";

export type DbRole = "owner" | "editor" | "viewer";

export interface DbMember {
  personId: string;
  role: "viewer" | "editor";
}

export interface DbSshTunnelConfig {
  enabled: boolean;
  host: string;
  port: number;
  username: string;
}

export interface DbConfig {
  host?: string;
  port?: number;
  database?: string;
  username?: string;
  ssl?: boolean;
  region?: string;
  endpoint?: string;
  dbIndex?: number;
  filePath?: string;
  readOnly?: boolean;
  sshTunnel?: DbSshTunnelConfig;
}

export interface HqDatabase {
  id: string;
  name: string;
  engine: DbEngine;
  config: DbConfig;
  ownerId: string;
  visibility: "private" | "company";
  members: DbMember[];
  role: DbRole;
  hasSecrets: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface DbTableInfo {
  name: string;
  kind: "table" | "view" | "keyspace";
  rowCount: number | null;
}

export type DbRow = Record<string, unknown>;

/** A table that the database answered with. */
export interface DbResult {
  columns: string[];
  rows: DbRow[];
  /** More than `rows` when there were too many to send. */
  rowCount: number;
}

/** One statement of a script, where it is in the text, and how it went. */
export interface DbStatement {
  from: number;
  to: number;
  /** The line it begins on, from 1. */
  line: number;
  status: "waiting" | "running" | "done" | "failed";
  ms?: number;
  /** Only when it answered with a table, which can have no rows. */
  rowCount?: number;
  /** How many rows it changed. */
  affectedRows?: number;
  /** What the database itself says about it. */
  note?: string;
  error?: string;
  /** Only for who ran it, as long as HQ is open. They are kept nowhere. */
  columns?: string[];
  rows?: DbRow[];
}

/** `stopped` is when HQ was updated meanwhile, and `lost` when nobody knows how it ended. */
export type DbRunStatus = "running" | "done" | "failed" | "stopped" | "lost";

/** One time that a script ran. */
export interface DbRun {
  id: string;
  scriptId: string;
  /** What the script was called then. */
  scriptName: string;
  status: DbRunStatus;
  /** How many statements it has, and how many of them are done. */
  total: number;
  done: number;
  error: string | null;
  /** The line of a BEGIN without its COMMIT. The database undid what came after it. */
  undoneFrom: number | null;
  startedAt: string;
  finishedAt: string | null;
}

/** A script of this person. Nobody else sees it. */
export interface DbScript {
  id: string;
  databaseId: string;
  name: string;
  createdAt: string;
  updatedAt: string;
  lastRun: DbRun | null;
}

export const DB_ENGINE_LABELS: Record<DbEngine, string> = {
  mysql: "MySQL",
  postgres: "PostgreSQL",
  dynamodb: "DynamoDB",
  redis: "Redis",
  sqlite: "SQLite",
};
