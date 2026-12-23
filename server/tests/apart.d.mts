/** What the browser tests use of apart.mjs. */
export interface Apart {
  url: string;
  tokens: Record<string, string>;
  /** The folder with one folder for each brain. */
  brains: string;
  db: {
    queryAll<T>(sql: string, params?: unknown[]): Promise<T[]>;
    queryOne<T>(sql: string, params?: unknown[]): Promise<T | null>;
    exec(sql: string, params?: unknown[]): Promise<void>;
  };
  log(): string;
  start(): Promise<void>;
  kill(): Promise<void>;
  stop(): Promise<void>;
  close(): Promise<void>;
}
export function startApart(people: string[]): Promise<Apart>;
