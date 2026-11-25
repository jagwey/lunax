export interface D1RunMeta {
  readonly changes?: number;
}

export interface D1Result<T = Record<string, unknown>> {
  readonly results?: ReadonlyArray<T>;
  readonly success?: boolean;
  readonly meta?: D1RunMeta;
}

export interface D1PreparedStatement {
  bind(...values: ReadonlyArray<unknown>): D1PreparedStatement;
  first<T = Record<string, unknown>>(colName?: string): Promise<T | null>;
  run(): Promise<D1Result>;
  all<T = Record<string, unknown>>(): Promise<D1Result<T>>;
}

export interface D1Database {
  prepare(query: string): D1PreparedStatement;
}

export interface WorkersAiBinding {
  run(model: string, input: unknown): Promise<unknown>;
}

export interface Env {
  readonly DB: D1Database;
  readonly AI?: WorkersAiBinding;
  readonly HUB_SESSION_SECRET: string;
  readonly HUB_ENCRYPTION_KEY: string;
  readonly GITHUB_CLIENT_ID?: string;
  readonly GITHUB_CLIENT_SECRET?: string;
}
