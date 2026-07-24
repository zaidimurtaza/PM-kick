const { readFileSync, readdirSync } = require("node:fs");
const { join } = require("node:path");
const { runDbQuery } = require("../run_db_query.js");

const MIGRATIONS_DIR = join(__dirname, "..", "src", "migration");

/**
 * Runs pending SQL migrations in order.
 */
async function migrate() {
  const files = readdirSync(MIGRATIONS_DIR)
    .filter(f => f.endsWith(".sql"))
    .sort();

  for (const file of files) {
    const id = file.replace(/\.sql$/, "");
    let already = false;
    try {
      const applied = await runDbQuery(
        `SELECT id FROM schema_migrations WHERE id = '${id.replace(/'/g, "''")}' LIMIT 1`,
      );
      already = Array.isArray(applied) && applied.length > 0;
    } catch {
      already = false;
    }
    if (already) {
      console.log(`skip ${file}`);
      continue;
    }

    const sql = readFileSync(join(MIGRATIONS_DIR, file), "utf8");
    console.log(`apply ${file}...`);
    await runDbQuery(sql);
    await runDbQuery(
      `INSERT INTO schema_migrations (id) VALUES ('${id.replace(/'/g, "''")}') ON CONFLICT DO NOTHING`,
    );
    console.log(`done ${file}`);
  }

  console.log("All migrations applied.");
}

migrate().catch(err => {
  console.error(err.message);
  process.exit(1);
});
