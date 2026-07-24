import { readFileSync } from "node:fs";
import pg from "pg";

// Return DATE (oid 1082) columns as raw 'YYYY-MM-DD' strings instead of letting
// node-postgres parse them into timezone-shifted Date objects. Without this,
// String(dateValue).slice(0,10) yields garbage like "Sat Oct 17" and dates
// drift by a day across the +/- UTC boundary.
pg.types.setTypeParser(1082, (value: string) => value);

const globalForPg = globalThis as typeof globalThis & { __pgPool?: pg.Pool };

/**
 * Rewrites direct Supabase DB host to IPv4 pooler (Windows often lacks IPv6 route).
 * @param {string} connectionString - Raw DATABASE_URL
 * @returns {string} Normalized connection string
 */
function normalizeConnectionString(connectionString: string): string {
  try {
    const u = new URL(connectionString);
    const match = u.hostname.match(/^db\.([a-z0-9]+)\.supabase\.co$/i);
    const forcePooler = process.env.DB_USE_POOLER === "true";
    if (!match && !forcePooler) return connectionString;

    const ref = match?.[1] || process.env.SUPABASE_PROJECT_REF;
    if (!ref) return connectionString;

    const poolerHost = process.env.DB_POOLER_HOST || "aws-0-ap-southeast-1.pooler.supabase.com";
    const port = process.env.DB_POOLER_PORT || process.env.DB_PORT || "6543";
    const user = u.username.startsWith("postgres.") ? u.username : `postgres.${ref}`;
    const db = u.pathname || "/postgres";
    return `postgresql://${user}:${u.password}@${poolerHost}:${port}${db}`;
  } catch {
    return connectionString;
  }
}

/**
 * Resolves TLS config. Set DB_SSL_CA (path to Supabase CA cert, or the PEM
 * itself) to enable full certificate verification; without it we still use TLS
 * but skip chain verification because the Supabase pooler presents a
 * project-CA-signed cert that public roots cannot validate.
 * @param {boolean} isLocal - Connecting to localhost
 * @returns {false | pg.ConnectionConfig["ssl"]} ssl option for pg
 */
function resolveSsl(isLocal: boolean): false | { rejectUnauthorized: boolean; ca?: string } {
  if (isLocal) return false;
  const caInput = process.env.DB_SSL_CA;
  if (caInput) {
    const ca = caInput.includes("-----BEGIN") ? caInput.replace(/\\n/g, "\n") : readFileSync(caInput, "utf8");
    return { rejectUnauthorized: true, ca };
  }
  return { rejectUnauthorized: false };
}

/**
 * Returns shared Postgres pool (Supabase).
 * @returns {pg.Pool} Connection pool
 */
export function getPool(): pg.Pool {
  if (!process.env.DATABASE_URL) {
    throw new Error("DATABASE_URL is not configured");
  }
  if (!globalForPg.__pgPool) {
    const connectionString = normalizeConnectionString(process.env.DATABASE_URL);
    const url = new URL(connectionString);
    const isLocal = url.hostname === "localhost" || url.hostname === "127.0.0.1";
    const pool = new pg.Pool({
      connectionString,
      ssl: resolveSsl(isLocal),
      max: 10,
      connectionTimeoutMillis: 10_000,
      idleTimeoutMillis: 30_000,
      statement_timeout: 15_000,
      query_timeout: 20_000,
    });
    pool.on("error", (err) => {
      console.error("[db] idle client error:", err.message);
    });
    globalForPg.__pgPool = pool;
  }
  return globalForPg.__pgPool;
}

/** Minimal query surface shared by the pool and a checked-out client. */
export type DbExecutor = Pick<pg.Pool, "query">;

/**
 * Runs a parameterized SQL query.
 * @template T
 * @param {string} text - SQL
 * @param {unknown[]} [params] - Bind params
 * @param {DbExecutor} [executor] - Optional transaction client
 * @returns {Promise<T[]>} Rows
 */
export async function dbQuery<T = Record<string, unknown>>(
  text: string,
  params: unknown[] = [],
  executor: DbExecutor = getPool(),
): Promise<T[]> {
  const result = await executor.query(text, params);
  return result.rows as T[];
}

/**
 * Runs SQL and returns first row or null.
 * @template T
 * @param {string} text - SQL
 * @param {unknown[]} [params] - Bind params
 * @param {DbExecutor} [executor] - Optional transaction client
 * @returns {Promise<T|null>} Row
 */
export async function dbOne<T = Record<string, unknown>>(
  text: string,
  params: unknown[] = [],
  executor: DbExecutor = getPool(),
): Promise<T | null> {
  const rows = await dbQuery<T>(text, params, executor);
  return rows[0] ?? null;
}

/**
 * Runs a callback inside a transaction. Rolls back on any throw.
 * @template T
 * @param {(tx: DbExecutor) => Promise<T>} fn - Work using the transaction client
 * @returns {Promise<T>} Callback result
 */
export async function withTransaction<T>(fn: (tx: DbExecutor) => Promise<T>): Promise<T> {
  const client = await getPool().connect();
  try {
    await client.query("BEGIN");
    const result = await fn(client);
    await client.query("COMMIT");
    return result;
  } catch (err) {
    try {
      await client.query("ROLLBACK");
    } catch {
      // connection-level failure; release() below discards the client
    }
    throw err;
  } finally {
    client.release();
  }
}
