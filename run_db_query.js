const { readFileSync, existsSync } = require("node:fs");
const { join } = require("node:path");
const pg = require("pg");

const ROOT = __dirname;
const ENV_PATH = join(ROOT, ".env");
const ENV_LOCAL_PATH = join(ROOT, ".env.local");

/**
 * Parses a simple KEY=VALUE .env file.
 * @returns {Record<string, string>}
 */
function parseEnvFile(path) {
  if (!existsSync(path)) {
    return {};
  }

  const vars = {};

  for (const line of readFileSync(path, "utf8").split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith("#")) continue;

    const eq = trimmed.indexOf("=");
    if (eq === -1) continue;

    const key = trimmed.slice(0, eq).trim();
    let value = trimmed.slice(eq + 1).trim();

    if (
      (value.startsWith('"') && value.endsWith('"')) ||
      (value.startsWith("'") && value.endsWith("'"))
    ) {
      value = value.slice(1, -1);
    }

    vars[key] = value;
  }

  return vars;
}

/**
 * Loads .env then .env.local (local overrides).
 * @returns {Record<string, string>}
 */
function loadEnvVars() {
  return { ...parseEnvFile(ENV_PATH), ...parseEnvFile(ENV_LOCAL_PATH) };
}

/**
 * Builds a valid Postgres URL. Handles passwords with `#` (must be encoded).
 * Direct `db.*.supabase.co` hosts are IPv6-only on some networks — use pooler when set.
 * @param {Record<string, string>} vars
 * @returns {string}
 */
function getDatabaseUrl(vars) {
  const fromProcess = process.env.DATABASE_URL || process.env.DB_URL;
  if (fromProcess) return normalizeConnectionString(fromProcess, vars);

  const fromFile = vars.DATABASE_URL || vars.DB_URL;
  if (fromFile) return normalizeConnectionString(fromFile, vars);

  const password = vars.DB_PASSWORD || "";
  const user = vars.DB_USER || vars.DB_USERNAME || "postgres";
  const host = vars.DB_HOST || "aws-0-ap-southeast-1.pooler.supabase.com";
  const port = vars.DB_PORT || "6543";
  const database = vars.DB_NAME || "postgres";
  const projectRef = vars.SUPABASE_PROJECT_REF || "";

  if (!password) {
    throw new Error(
      `No DATABASE_URL/DB_URL in ${ENV_PATH} or ${ENV_LOCAL_PATH}, and DB_PASSWORD is missing. ` +
        "Add DATABASE_URL from Supabase → Settings → Database → Connection string (URI).",
    );
  }

  const poolUser = projectRef ? `postgres.${projectRef}` : user;
  return `postgresql://${poolUser}:${encodeURIComponent(password)}@${host}:${port}/${database}`;
}

/**
 * Rewrites direct Supabase DB host to IPv4 pooler when needed.
 * @param {string} connectionString
 * @param {Record<string, string>} vars
 * @returns {string}
 */
function normalizeConnectionString(connectionString, vars) {
  try {
    const u = new URL(connectionString);
    const match = u.hostname.match(/^db\.([a-z0-9]+)\.supabase\.co$/i);
    const forcePooler = vars.DB_USE_POOLER === "true" || vars.USE_POOLER === "true";
    if (!match && !forcePooler) return connectionString;

    const ref = match?.[1] || vars.SUPABASE_PROJECT_REF;
    if (!ref) return connectionString;

    const poolerHost = vars.DB_POOLER_HOST || "aws-0-ap-southeast-1.pooler.supabase.com";
    const port = vars.DB_POOLER_PORT || vars.DB_PORT || "6543";
    const user = u.username.startsWith("postgres.") ? u.username : `postgres.${ref}`;
    const password = u.password;
    const db = u.pathname || "/postgres";
    return `postgresql://${user}:${password}@${poolerHost}:${port}${db}`;
  } catch {
    return connectionString;
  }
}

/**
 * Runs a SQL query against the database from .env.
 * @param {string} query
 * @returns {Promise<unknown>}
 */
async function runDbQuery(query) {
  const vars = loadEnvVars();
  const connectionString = getDatabaseUrl(vars);
  const host = new URL(connectionString).hostname;
  const isLocal = host === "127.0.0.1" || host === "localhost" || host === "::1";

  const client = new pg.Client({
    connectionString,
    ssl: isLocal ? false : { rejectUnauthorized: false },
    connectionTimeoutMillis: 15000,
  });

  if (vars.DB_DEBUG === "true") {
    const debugUrl = new URL(connectionString);
    console.error(`[db] host=${debugUrl.hostname} port=${debugUrl.port} user=${debugUrl.username}`);
  }

  await client.connect();

  try {
    const result = await client.query(query);
    return result.rows ?? result;
  } finally {
    await client.end();
  }
}

/**
 * Reads SQL from argv: inline string or --file path.sql
 * @returns {string}
 */
function readQueryFromArgv() {
  const args = process.argv.slice(2);

  if (args[0] === "--file" && args[1]) {
    const filePath = join(process.cwd(), args[1]);
    return readFileSync(filePath, "utf8");
  }

  return args.join(" ").trim();
}

if (require.main === module) {
  const query = readQueryFromArgv();

  if (!query) {
    console.error('Usage:');
    console.error('  node run_db_query.js "SELECT 1"');
    console.error('  node run_db_query.js --file src/migration/001_create_users_table_001.sql');
    process.exit(1);
  }

  runDbQuery(query)
    .then((rows) => {
      console.log(JSON.stringify(rows, null, 2));
    })
    .catch((err) => {
      console.error(err.message);
      process.exit(1);
    });
}

module.exports = { runDbQuery, getDatabaseUrl, parseEnvFile, loadEnvVars, normalizeConnectionString };

// TEST
