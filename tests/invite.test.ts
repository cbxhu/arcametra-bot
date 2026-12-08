import { describe, it, beforeEach } from 'node:test';
import { Pool } from 'pg';
import * as assert from 'node:assert';

// ---- minimal in-memory mock of pg.Pool.query ----
type Table = Map<unknown, Record<string, unknown>>;

class MockPool {
  private tables = new Map<string, Table>();
  query: (sql: string, params?: unknown[]) => Promise<any> = async (sql, params) => {
    const s = sql.trim();
    const u = s.toUpperCase();

    if (u.startsWith("SELECT ROLE FROM STAFF WHERE TELEGRAM_ID = $1 AND ACTIVE = TRUE")) {
      const staff = this.tables.get('staff');
      if (staff) {
        for (const row of staff.values()) {
          if (row.telegram_id === params?.[0] && row.active === true) {
            return { rows: [{ role: row.role }], rowCount: 1 };
          }
        }
      }
      return { rows: [], rowCount: 0 };
    }
    if (u.startsWith("INSERT INTO STAFF (TELEGRAM_ID, ROLE, NAME, ACTIVE)")) {
      if (!this.tables.has('staff')) this.tables.set('staff', new Map());
      this.tables.get('staff')!.set(params![0], {
        telegram_id: params[0], role: params[1], name: params[2], active: true,
      });
      return { rows: [], rowCount: 1 };
    }
    if (u.startsWith('INSERT INTO INVITES')) {
      if (!this.tables.has('invites')) this.tables.set('invites', new Map());
      this.tables.get('invites')!.set(params![0], {
        code: params[0], role: params[1], created_by: params[2],
        expires_at: params[3], used_by: null, used_at: null,
      });
      return { rows: [], rowCount: 1 };
    }
    if (u.startsWith('SELECT ROLE, EXPIRES_AT, USED_BY FROM INVITES WHERE CODE = $1')) {
      const invites = this.tables.get('invites');
      const row = invites?.get(params?.[0]);
      if (row) return { rows: [row], rowCount: 1 };
      return { rows: [], rowCount: 0 };
    }
    if (u.startsWith('UPDATE INVITES SET USED_BY = $1')) {
      const invites = this.tables.get('invites');
      if (invites && invites.has(params?.[1])) {
        const row = invites.get(params[1])!;
        row.used_by = params[0];
        row.used_at = new Date();
      }
      return { rows: [], rowCount: 1 };
    }
    if (u.startsWith("INSERT INTO AUDIT_LOG")) {
      return { rows: [], rowCount: 1 };
    }
    if (u.startsWith("UPDATE STAFF SET ACTIVE = FALSE")) {
      const staff = this.tables.get('staff');
      if (staff && staff.has(params?.[0])) {
        staff.get(params[0])!.active = false;
      }
      return { rows: [], rowCount: 1 };
    }
    if (u.startsWith('SELECT TELEGRAM_ID, ROLE, NAME, ACTIVE, CREATED_AT FROM STAFF')) {
      const staff = this.tables.get('staff');
      const rows = staff ? Array.from(staff.values()) : [];
      return { rows, rowCount: rows.length };
    }
    return { rows: [], rowCount: 0 };
  };
  end = async () => {};
}

const mockPool = new MockPool();

// Inject mock pool into db.ts before importing invites.ts
import { setPool } from '../src/db.js';
setPool(mockPool as unknown as Pool);

import {
  createInvite,
  redeemInvite,
  isAdmin,
  getRole,
} from '../src/invites.js';

const ADMIN_ID = 111n;
const NONADMIN_ID = 222n;

function ensureTable(name: string): Table {
  if (!mockPool.tables.has(name)) mockPool.tables.set(name, new Map());
  return mockPool.tables.get(name)!;
}

async function seedAdmin() {
  ensureTable('staff').set(ADMIN_ID, {
    telegram_id: ADMIN_ID, role: 'admin', name: 'First admin', active: true,
  });
}

describe('invites', () => {
  beforeEach(() => {
    mockPool.tables.clear();
    seedAdmin();
  });

  it('admin can create a single-use invite and user redeems it', async () => {
    const result = await createInvite(ADMIN_ID, 'agent');
    assert.ok(result, 'invite code should be created');

    const redeem = await redeemInvite(result!.code, NONADMIN_ID);
    assert.ok('role' in redeem, 'redeem should succeed');
    assert.strictEqual((redeem as { role: string }).role, 'agent');

    const role = await getRole(NONADMIN_ID);
    assert.strictEqual(role, 'agent');
  });

  it('invite expires after 24h', async () => {
    const past = new Date(Date.now() - 25 * 60 * 60 * 1000).toISOString();
    ensureTable('invites').set('EXPIRED1', {
      code: 'EXPIRED1', role: 'agent', created_by: ADMIN_ID,
      expires_at: past, used_by: null, used_at: null,
    });

    const redeem = await redeemInvite('EXPIRED1', NONADMIN_ID);
    assert.ok('error' in redeem, 'expired invite should be rejected');
    assert.strictEqual(
      (redeem as { error: string }).error,
      'Invite code expired.'
    );

    const role = await getRole(NONADMIN_ID);
    assert.strictEqual(role, null, 'user should not be registered');
  });

  it('invite is single-use', async () => {
    const result = await createInvite(ADMIN_ID, 'co-worker');
    assert.ok(result);

    const first = await redeemInvite(result!.code, NONADMIN_ID);
    assert.ok('role' in first, 'first redemption should succeed');

    const second = await redeemInvite(result!.code, 333n);
    assert.ok('error' in second, 'second redemption should fail');
    assert.strictEqual(
      (second as { error: string }).error,
      'Invite code already used.'
    );

    const role = await getRole(333n);
    assert.strictEqual(role, null, 'second user should not be registered');
  });

  it('non-admin cannot create invites', async () => {
    const result = await createInvite(NONADMIN_ID, 'agent');
    assert.strictEqual(
      result,
      null,
      'non-admin invite creation should return null'
    );
  });

  it('role cannot be self-assigned (no invite code -> no registration)', async () => {
    const redeem = await redeemInvite('NOPE', NONADMIN_ID);
    assert.ok('error' in redeem, 'invalid code should be rejected');

    const role = await getRole(NONADMIN_ID);
    assert.strictEqual(
      role,
      null,
      'user should not be registered without valid invite'
    );
  });

  it('only active staff are recognized', async () => {
    const staffRow = ensureTable('staff').get(ADMIN_ID)!;
    staffRow.active = false;

    const result = await createInvite(ADMIN_ID, 'agent');
    assert.strictEqual(
      result,
      null,
      'inactive admin cannot create invites'
    );
  });
});
