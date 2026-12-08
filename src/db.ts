import { Pool } from 'pg';

let _pool: Pool | null = null;

export function getPool(): Pool {
  if (!_pool) {
    _pool = new Pool({
      connectionString: process.env.DATABASE_URL,
      ssl: process.env.DATABASE_SSL === 'true' ? { rejectUnauthorized: false } : undefined,
    });
  }
  return _pool;
}

export function setPool(p: Pool): void {
  _pool = p;
}

export async function query(text: string, params?: unknown[]): Promise<unknown[]> {
  const result = await getPool().query(text, params);
  return result.rows;
}

export async function runMigrations(): Promise<void> {
  await getPool().query(`
    CREATE TABLE IF NOT EXISTS schema_migrations (
      filename TEXT PRIMARY KEY,
      applied_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )
  `);

  const fs = await import('fs');
  const path = await import('path');

  const migrationsDir = path.join(import.meta.dirname, '..', 'migrations');
  const files = fs.readdirSync(migrationsDir).sort();

  for (const file of files) {
    if (!file.endsWith('.sql')) continue;
    const already = await getPool().query(
      'SELECT 1 FROM schema_migrations WHERE filename = $1',
      [file]
    );
    if ((already.rowCount ?? 0) > 0) continue;

    const sql = fs.readFileSync(path.join(migrationsDir, file), 'utf8');
    await getPool().query(sql);
    await getPool().query('INSERT INTO schema_migrations (filename) VALUES ($1)', [file]);
  }
}

export async function seedFirstAdmin(): Promise<void> {
  const id = process.env.FIRST_ADMIN_TELEGRAM_ID;
  if (!id) return;

  const telegramId = BigInt(id);
  const existing = await query('SELECT 1 FROM staff WHERE telegram_id = $1', [
    telegramId,
  ]);
  if (existing.length > 0) return;

  await query(
    `INSERT INTO staff (telegram_id, role, name, active)
     VALUES ($1, 'admin', 'First admin', true)`,
    [telegramId]
  );
}

export async function closePool(): Promise<void> {
  if (_pool) {
    await _pool.end();
    _pool = null;
  }
}
