import pg from 'pg';

// Minimal in-memory mock of pg.Pool.query for testing.
// Supports the subset of SQL used by invites.ts: INSERT, SELECT, UPDATE with $1, $2 params.
export class MockPool {
  private tables = new Map<string, Map<unknown, Record<string, unknown>>>();
  private autoInc = new Map<string, number>();

  async query(sql: string, params?: unknown[]): Promise<pg.QueryResult> {
    const s = sql.trim();
    const upper = s.toUpperCase();

    if (upper.startsWith('CREATE TABLE IF NOT EXISTS schema_migrations')) {
      return { rows: [], rowCount: 0, command: 'CREATE', fields: [] } as pg.QueryResult;
    }
    if (upper.startsWith("SELECT 1 FROM schema_migrations WHERE filename = $1")) {
      const file = params?.[0];
      const exists = this.tables.has('schema_migrations') &&
        this.tables.get('schema_migrations')!.has(file);
      return {
        rows: exists ? [{ 1: 1 }] : [],
        rowCount: exists ? 1 : 0,
        command: 'SELECT',
        fields: [],
      } as pg.QueryResult;
    }
    if (upper.startsWith('INSERT INTO schema_migrations')) {
      const m = s.match(/VALUES\s*\(\s*'([^']+)'\s*\)/);
      if (m) {
        if (!this.tables.has('schema_migrations')) this.tables.set('schema_migrations', new Map());
        this.tables.get('schema_migrations')!.set(m[1], { filename: m[1] });
      }
      return { rows: [], rowCount: 1, command: 'INSERT', fields: [] } as pg.QueryResult;
    }
    if (upper.startsWith('CREATE TABLE') || upper.startsWith('CREATE INDEX')) {
      return { rows: [], rowCount: 0, command: 'CREATE', fields: [] } as pg.QueryResult;
    }
    if (upper.startsWith('SELECT ROLE FROM STAFF WHERE TELEGRAM_ID = $1 AND ACTIVE = TRUE')) {
      const tid = params?.[0];
      const staff = this.tables.get('staff');
      if (staff) {
        for (const [, row] of staff) {
          if (row.telegram_id === tid && row.active === true) {
            return { rows: [{ role: row.role }], rowCount: 1, command: 'SELECT', fields: [] } as pg.QueryResult;
          }
        }
      }
      return { rows: [], rowCount: 0, command: 'SELECT', fields: [] } as pg.QueryResult;
    }
    if (upper.startsWith("INSERT INTO STAFF (TELEGRAM_ID, ROLE, NAME, ACTIVE)")) {
      const m = s.match(/VALUES\s*\(\s*\$1,\s*'([^']*)',\s*'([^']*)',\s*true\s*\)/);
      if (m && params?.[0] !== undefined) {
        if (!this.tables.has('staff')) this.tables.set('staff', new Map());
        this.tables.get('staff')!.set(params[0], {
          telegram_id: params[0], role: m[1], name: m[2], active: true,
        });
      }
      return { rows: [], rowCount: 1, command: 'INSERT', fields: [] } as pg.QueryResult;
    }
    if (upper.startsWith("INSERT INTO INVITES (CODE, ROLE, CREATED_BY, EXPIRES_AT)")) {
      const m = s.match(/VALUES\s*\(\s'\$1',\s'\$2',\s\$3,\s'\$4'\)/);
      if (!m) {
        // fallback: extract from params
        if (!this.tables.has('invites')) this.tables.set('invites', new Map());
        this.tables.get('invites')!.set(params?.[0], {
          code: params[0], role: params[1], created_by: params[2],
          expires_at: params[3], used_by: null, used_at: null,
        });
      }
      return { rows: [], rowCount: 1, command: 'INSERT', fields: [] } as pg.QueryResult;
    }
    if (upper.startsWith('SELECT ROLE, EXPIRES_AT, USED_BY FROM INVITES WHERE CODE = $1')) {
      const code = params?.[0];
      const invites = this.tables.get('invites');
      if (invites && invites.has(code)) {
        const row = invites.get(code)!;
        return {
          rows: [{ role: row.role, expires_at: row.expires_at, used_by: row.used_by }],
          rowCount: 1, command: 'SELECT', fields: [],
        } as pg.QueryResult;
      }
      return { rows: [], rowCount: 0, command: 'SELECT', fields: [] } as pg.QueryResult;
    }
    if (upper.startsWith('UPDATE INVITES SET USED_BY = $1, USED_AT = NOW() WHERE CODE = $2')) {
      const invites = this.tables.get('invites');
      if (invites && invites.has(params?.[1])) {
        const row = invites.get(params[1])!;
        row.used_by = params[0];
        row.used_at = new Date();
      }
      return { rows: [], rowCount: 1, command: 'UPDATE', fields: [] } as pg.QueryResult;
    }
    if (upper.startsWith("INSERT INTO AUDIT_LOG (ACTOR_ID, ACTION, TARGET)")) {
      return { rows: [], rowCount: 1, command: 'INSERT', fields: [] } as pg.QueryResult;
    }
    if (upper.startsWith("UPDATE STAFF SET ACTIVE = FALSE WHERE TELEGRAM_ID = $1")) {
      const staff = this.tables.get('staff');
      if (staff && staff.has(params?.[0])) {
        staff.get(params[0])!.active = false;
      }
      return { rows: [], rowCount: 1, command: 'UPDATE', fields: [] } as pg.QueryResult;
    }
    if (upper.startsWith('SELECT TELEGRAM_ID, ROLE, NAME, ACTIVE, CREATED_AT FROM STAFF ORDER BY CREATED_AT')) {
      const staff = this.tables.get('staff');
      const rows = staff ? Array.from(staff.values()) : [];
      return { rows, rowCount: rows.length, command: 'SELECT', fields: [] } as pg.QueryResult;
    }

    // Default: return empty result
    return { rows: [], rowCount: 0, command: 'UNKNOWN', fields: [] } as pg.QueryResult;
  }

  async end(): Promise<void> {
    // no-op
  }
}
