import { describe, it, beforeEach } from 'node:test';
import * as assert from 'node:assert';
import { Pool } from 'pg';
import { setPool } from '../src/db.js';
import {
  createInvite,
  inviteKeyboard,
  sendInviteLink,
  handleInviteCallback,
} from '../src/invites.js';

// ---- minimal in-memory mock of pg.Pool.query (staff + invites + audit_log) ----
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
    if (u.startsWith('INSERT INTO INVITES')) {
      if (!this.tables.has('invites')) this.tables.set('invites', new Map());
      this.tables.get('invites')!.set(params![0], {
        code: params[0], role: params[1], created_by: params[2],
        expires_at: params[3], used_by: null, used_at: null,
      });
      return { rows: [], rowCount: 1 };
    }
    if (u.startsWith("INSERT INTO AUDIT_LOG")) {
      return { rows: [], rowCount: 1 };
    }
    return { rows: [], rowCount: 0 };
  };
  end = async () => {};
}

const mockPool = new MockPool();

// Inject mock pool into db.ts before importing invites.ts
setPool(mockPool as unknown as Pool);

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

function makeCtx(id: bigint, data?: string): any {
  const replied: Array<{ text: string; opts: any }> = [];
  const ctx = {
    from: { id },
    callbackQuery: data ? { data } : undefined,
    answerCallbackQuery: async () => {},
    reply: async (text: string, opts: any) => {
      replied.push({ text, opts });
      return {};
    },
  };
  return Object.assign(ctx, { _replied: replied });
}

function lastLink(ctx: any): string {
  const last = ctx._replied[ctx._replied.length - 1];
  return last ? last.text : '';
}

describe('/invite command (friendly buttons)', () => {
  beforeEach(() => {
    mockPool.tables.clear();
    seedAdmin();
  });

  describe('inviteKeyboard', () => {
    it('shows three buttons: Agent, Co-worker, Admin', () => {
      const rows = inviteKeyboard().inline_keyboard;
      assert.strictEqual(rows.length, 3);
      assert.strictEqual(rows[0][0].text, 'Agent');
      assert.strictEqual(rows[0][0].callback_data, 'invite:agent');
      assert.strictEqual(rows[1][0].text, 'Co-worker');
      assert.strictEqual(rows[1][0].callback_data, 'invite:co-worker');
      assert.strictEqual(rows[2][0].text, 'Admin');
      assert.strictEqual(rows[2][0].callback_data, 'invite:admin');
    });
  });

  describe('createInvite link', () => {
    it('uses detritech_connectsbot as the bot username', async () => {
      const result = await createInvite(ADMIN_ID, 'agent');
      assert.ok(result);
      assert.ok(
        result!.link.includes('https://t.me/detritech_connectsbot?start=inv_'),
        `unexpected link: ${result!.link}`
      );
    });
  });

  describe('button tap (handleInviteCallback)', () => {
    it('agent button creates the invite and replies with the link', async () => {
      const ctx = makeCtx(ADMIN_ID, 'invite:agent');
      await handleInviteCallback(ctx);
      assert.strictEqual(ctx._replied.length, 1);
      const text = lastLink(ctx);
      assert.ok(text.includes('Invite created for *agent*:'), text);
      assert.ok(text.includes('https://t.me/detritech_connectsbot?start=inv_'), text);
      assert.ok(text.includes('Single-use, expires in 24 hours.'), text);
    });

    it('co-worker button creates the invite and replies with the link', async () => {
      const ctx = makeCtx(ADMIN_ID, 'invite:co-worker');
      await handleInviteCallback(ctx);
      const text = lastLink(ctx);
      assert.ok(text.includes('Invite created for *co-worker*:'), text);
      assert.ok(text.includes('https://t.me/detritech_connectsbot?start=inv_'), text);
    });

    it('admin button creates the invite and replies with the link', async () => {
      const ctx = makeCtx(ADMIN_ID, 'invite:admin');
      await handleInviteCallback(ctx);
      const text = lastLink(ctx);
      assert.ok(text.includes('Invite created for *admin*:'), text);
      assert.ok(text.includes('https://t.me/detritech_connectsbot?start=inv_'), text);
    });

    it('non-admin tapping a button is rejected', async () => {
      const ctx = makeCtx(NONADMIN_ID, 'invite:agent');
      await handleInviteCallback(ctx);
      assert.strictEqual(ctx._replied.length, 1);
      assert.strictEqual(lastLink(ctx), 'Admin only.');
    });
  });

  describe('sendInviteLink (direct /invite <role> shares this path)', () => {
    it('creates an invite and replies with the detritech_connectsbot link', async () => {
      const ctx = makeCtx(ADMIN_ID);
      await sendInviteLink(ctx, ADMIN_ID, 'agent');
      const text = lastLink(ctx);
      assert.ok(text.includes('Invite created for *agent*:'), text);
      assert.ok(text.includes('https://t.me/detritech_connectsbot?start=inv_'), text);
    });

    it('fails gracefully for a non-admin', async () => {
      const ctx = makeCtx(NONADMIN_ID);
      await sendInviteLink(ctx, NONADMIN_ID, 'agent');
      assert.strictEqual(ctx._replied.length, 1);
      assert.strictEqual(lastLink(ctx), 'Failed to create invite.');
    });
  });
});
