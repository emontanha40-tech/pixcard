import { readdir, readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createDatabasePool, type DatabasePool } from './pool.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

export function resolveMigrationsDir(): string {
  // Works from both packages/database/src and packages/database/dist/src
  const candidateDist = path.resolve(__dirname, '../../migrations');
  if (__dirname.includes(`${path.sep}dist${path.sep}`)) {
    return candidateDist;
  }
  return path.resolve(__dirname, '../migrations');
}

export async function runMigrations(pool: DatabasePool): Promise<string[]> {
  const migrationsDir = resolveMigrationsDir();
  const files = (await readdir(migrationsDir))
    .filter((file) => file.endsWith('.sql'))
    .sort((a, b) => a.localeCompare(b));

  await pool.query(`
    CREATE TABLE IF NOT EXISTS schema_migrations (
      version TEXT PRIMARY KEY,
      applied_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );
  `);

  const appliedRes = await pool.query<{ version: string }>('SELECT version FROM schema_migrations');
  const appliedSet = new Set(appliedRes.rows.map((r) => r.version));
  const newlyApplied: string[] = [];

  for (const file of files) {
    if (appliedSet.has(file)) {
      continue;
    }
    const sql = await readFile(path.join(migrationsDir, file), 'utf8');
    const client = await pool.connect();
    try {
      await client.query('BEGIN');
      await client.query(sql);
      await client.query('INSERT INTO schema_migrations (version) VALUES ($1)', [file]);
      await client.query('COMMIT');
      newlyApplied.push(file);
    } catch (error) {
      await client.query('ROLLBACK');
      throw error;
    } finally {
      client.release();
    }
  }

  return newlyApplied;
}

export async function getLatestMigrationVersion(pool: DatabasePool): Promise<string | null> {
  const res = await pool.query<{ version: string }>(
    'SELECT version FROM schema_migrations ORDER BY version DESC LIMIT 1',
  );
  return res.rows[0]?.version ?? null;
}

// Direct CLI execution support (`node dist/src/migrate.js`)
const isDirectExecution = process.argv[1] && path.resolve(process.argv[1]) === __filename;
if (isDirectExecution) {
  const pool = createDatabasePool();
  runMigrations(pool)
    .then((applied) => {
      console.log(JSON.stringify({ event: 'migrations_completed', appliedCount: applied.length, applied }));
    })
    .catch((err) => {
      console.error(JSON.stringify({ event: 'migrations_failed', error: String(err) }));
      process.exitCode = 1;
    })
    .finally(async () => {
      await pool.end();
    });
}
