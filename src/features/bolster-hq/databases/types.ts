export type DbEngine = "mysql" | "postgres" | "sqlite" | "dynamodb" | "redis";

export type DbRole = "owner" | "editor" | "viewer";

export interface DbMember {
  personId: string;
  role: "viewer" | "editor";
}

export interface DbSavedQuery {
  id: string;
  name: string;
  sql: string;
  updatedAt: string;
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
  savedQueries: DbSavedQuery[];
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

export interface DbQueryResult {
  columns: string[];
  rows: Record<string, unknown>[];
  rowCount: number;
  affectedRows?: number;
  durationMs: number;
}

export const DB_ENGINE_LABELS: Record<DbEngine, string> = {
  mysql: "MySQL",
  postgres: "PostgreSQL",
  dynamodb: "DynamoDB",
  redis: "Redis",
  sqlite: "SQLite",
};
