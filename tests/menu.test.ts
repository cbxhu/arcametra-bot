import { describe, it, beforeEach } from 'node:test';
import * as assert from 'node:assert';
import { Pool } from 'pg';
import { setPool } from '../src/db.js';
import {
  mainKeyboard,
  showMainMenu,
  onMenuCallback,
} from '../src/menu.js';

// ---- minimal in-memory mock of pg.Pool.query (staff + customers) ----
class MockPool {
  private tables = new Map<string, Map<unknown, Record<string, unknown>>>();
  async query(sql: string, params?: unknown[]) {
    const u = sql.trim().toUpperCase();

    if (u.startsWith("SELECT ROLE FROM STAFF WHERE TELEGRAM_ID = $1 AND ACTIVE = TRUE")) {
      const staff = this.tables.get('staff');
      const tid = params?.[0];
      if (staff) {
        for (const row of staff.values()) {
          if (row.telegram_id === tid && row.active === true) {
            return { rows: [{ role: row.role }], rowCount: 1 };
          }
        }
      }
      return { rows: [], rowCount: 0 };
    }

    if (u.startsWith('SELECT TELEGRAM_ID, ROLE, NAME, ACTIVE, CREATED_AT FROM STAFF')) {
      const staff = this.tables.get('staff');
      return {
        rows: staff ? Array.from(staff.values()) : [],
        rowCount: staff ? staff.size : 0,
      };
    }

    if (u.startsWith('SELECT PLAN, PLAN_EXPIRES_AT FROM CUSTOMERS WHERE TELEGRAM_ID = $1')) {
      const customers = this.tables.get('customers');
      const row = customers?.get(params?.[0]);
      if (row) return { rows: [row], rowCount: 1 };
      return { rows: [], rowCount: 0 };
    }

    return { rows: [], rowCount: 0 };
  }
  end = async () => {};
}

const mockPool = new MockPool();
setPool(mockPool as unknown as Pool);

function ensureTable(name: string) {
  if (!mockPool.tables.has(name)) mockPool.tables.set(name, new Map());
  return mockPool.tables.get(name)!;
}

const STAFF_ID = '111';
const NONSTAFF_ID = '222';
const CUSTOMER_ID = '123456789';

let cbAnswered = 0;

function makeCtx(id: string, data?: string): any {
  cbAnswered = 0;
  const edited: Array<{ text: string; opts: any }> = [];
  const replied: Array<{ text: string; opts: any }> = [];
  const ctx = {
    from: { id },
    callbackQuery: data ? { data } : undefined,
    answerCallbackQuery: async () => {
      cbAnswered++;
    },
    reply: async (text: string, opts: any) => {
      replied.push({ text, opts });
      return {};
    },
    editMessageText: async (text: string, opts: any) => {
      edited.push({ text, opts });
      return {};
    },
  };
  return Object.assign(ctx, { _edited: edited, _replied: replied });
}

function lastKeyboard(ctx: any): any[][] {
  const last =
    ctx._edited[ctx._edited.length - 1]?.opts ??
    ctx._replied[ctx._replied.length - 1]?.opts;
  return last?.reply_markup?.inline_keyboard ?? [];
}

describe('main menu (inline keyboard)', () => {
  beforeEach(() => {
    mockPool.tables.clear();
  });

  describe('mainKeyboard', () => {
    it('shows 4 buttons for non-staff, no Staff/Tickets', () => {
      const kb = mainKeyboard(false);
      const rows = kb.inline_keyboard;
      assert.strictEqual(rows.length, 4);
      assert.strictEqual(rows[0][0].text, 'My Plan');
      assert.strictEqual(rows[0][0].callback_data, 'menu:plan');
      assert.strictEqual(rows[1][0].text, 'Ask AI');
      assert.strictEqual(rows[1][0].callback_data, 'menu:ai');
      assert.strictEqual(rows[2][0].text, 'Talk to an Agent');
      assert.strictEqual(rows[2][0].callback_data, 'menu:agent');
      assert.strictEqual(rows[3][0].text, 'Help');
      assert.strictEqual(rows[3][0].callback_data, 'menu:help');
      assert.ok(rows.flat().every((b) => b.text !== 'Staff' && b.text !== 'Tickets'));
    });

    it('adds Staff and Tickets for staff users', () => {
      const kb = mainKeyboard(true);
      const rows = kb.inline_keyboard;
      assert.strictEqual(rows.length, 5);
      assert.strictEqual(rows[4][0].text, 'Staff');
      assert.strictEqual(rows[4][0].callback_data, 'menu:staff');
      assert.strictEqual(rows[4][1].text, 'Tickets');
      assert.strictEqual(rows[4][1].callback_data, 'menu:tickets');
    });
  });

  describe('showMainMenu', () => {
    it('replies with the menu on /menu or /start (no callback)', async () => {
      const ctx = makeCtx(NONSTAFF_ID);
      await showMainMenu(ctx);
      assert.strictEqual(cbAnswered, 0);
      assert.strictEqual(ctx._replied.length, 1);
      assert.ok(ctx._replied[0].text.includes('Arcametra Main Menu'));
      const rows = lastKeyboard(ctx);
      assert.strictEqual(rows.length, 4);
      assert.strictEqual(rows[0][0].text, 'My Plan');
    });

    it('edits the same message when a button was tapped', async () => {
      const ctx = makeCtx(NONSTAFF_ID, 'menu:plan');
      await showMainMenu(ctx);
      assert.strictEqual(cbAnswered, 1);
      assert.strictEqual(ctx._edited.length, 1);
      assert.strictEqual(ctx._replied.length, 0);
      assert.ok(ctx._edited[0].text.includes('Arcametra Main Menu'));
    });
  });

  describe('onMenuCallback', () => {
    it('menu:plan shows the plan for a linked customer', async () => {
      ensureTable('customers').set(BigInt(CUSTOMER_ID), {
        telegram_id: BigInt(CUSTOMER_ID),
        plan: 'Max',
        plan_expires_at: new Date('2027-01-01'),
      });
      ensureTable('staff').set(BigInt(STAFF_ID), {
        telegram_id: BigInt(STAFF_ID),
        role: 'agent',
        name: 'Agent',
        active: true,
      });
      const ctx = makeCtx(CUSTOMER_ID, 'menu:plan');
      await onMenuCallback(ctx);
      assert.strictEqual(ctx._edited.length, 1);
      assert.ok(ctx._edited[0].text.includes('Your plan: *Max*.'));
      // keyboard is re-attached
      assert.ok(JSON.stringify(ctx).includes('menu:ai'));
    });

    it('menu:plan says not linked when there is no customer row', async () => {
      const ctx = makeCtx(CUSTOMER_ID, 'menu:plan');
      await onMenuCallback(ctx);
      assert.ok(ctx._edited[0].text.includes('not linked to a Max account'));
    });

    it('menu:ai prompts the user to ask a question', async () => {
      const ctx = makeCtx(STAFF_ID, 'menu:ai');
      await onMenuCallback(ctx);
      assert.ok(ctx._edited[0].text.includes('Type your question'));
    });

    it('menu:agent says coming soon (Step 5 not implemented yet)', async () => {
      const ctx = makeCtx(NONSTAFF_ID, 'menu:agent');
      await onMenuCallback(ctx);
      assert.ok(ctx._edited[0].text.includes('coming soon'));
      assert.ok(ctx._edited[0].text.includes('/support'));
    });

    it('menu:help lists only implemented commands', async () => {
      const ctx = makeCtx(NONSTAFF_ID, 'menu:help');
      await onMenuCallback(ctx);
      const text = ctx._edited[0].text;
      assert.ok(text.includes('/plan — your Arcametra plan'));
      assert.ok(text.includes('/expiry — when your plan expires'));
      assert.ok(text.includes('/support — help and live agent'));
      assert.ok(!text.includes('/agent'));
    });

    it('menu:staff lists staff for an admin', async () => {
      ensureTable('staff').set(BigInt(STAFF_ID), {
        telegram_id: BigInt(STAFF_ID),
        role: 'admin',
        name: 'First admin',
        active: true,
      });
      const ctx = makeCtx(STAFF_ID, 'menu:staff');
      await onMenuCallback(ctx);
      assert.ok(ctx._edited[0].text.includes(`• ${BigInt(STAFF_ID)} — admin — active`));
    });

    it('menu:staff is admin only', async () => {
      ensureTable('staff').set(BigInt(STAFF_ID), {
        telegram_id: BigInt(STAFF_ID),
        role: 'agent',
        name: 'Agent',
        active: true,
      });
      const ctx = makeCtx(STAFF_ID, 'menu:staff');
      await onMenuCallback(ctx);
      assert.ok(ctx._edited[0].text.includes('admin only'));
    });

    it('menu:tickets says coming soon', async () => {
      const ctx = makeCtx(STAFF_ID, 'menu:tickets');
      await onMenuCallback(ctx);
      assert.ok(ctx._edited[0].text.includes('coming soon'));
    });

    it('unknown callback data redisplays the main menu', async () => {
      const ctx = makeCtx(NONSTAFF_ID, 'menu:nothing');
      await onMenuCallback(ctx);
      assert.ok(ctx._edited[0].text.includes('Arcametra Main Menu'));
    });
  });
});
