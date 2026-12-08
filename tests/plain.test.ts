import { describe, it, beforeEach } from 'node:test';
import * as assert from 'node:assert';
import { Pool } from 'pg';
import { setPool } from '../src/db.js';
import {
  planCommand,
  expiryCommand,
  supportCommand,
  helpCommand,
  COMMANDS,
} from '../src/plain.js';

// ---- minimal in-memory mock of pg.Pool.query (customers table only) ----
class MockPool {
  private tables = new Map<string, Map<unknown, Record<string, unknown>>>();
  async query(sql: string, params?: unknown[]) {
    const u = sql.trim().toUpperCase();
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

function makeCtx(id: string): any {
  const texts: string[] = [];
  const ctx = {
    from: { id },
    reply: async (text: string) => {
      texts.push(text);
    },
  };
  return Object.assign(ctx, { _texts: texts });
}

const CUSTOMER_ID = '123456789';

describe('plain commands', () => {
  beforeEach(() => {
    mockPool.tables.clear();
  });

  it('/plan shows the plan when the customer is linked', async () => {
    ensureTable('customers').set(BigInt(CUSTOMER_ID), {
      telegram_id: BigInt(CUSTOMER_ID),
      plan: 'Max',
      plan_expires_at: new Date('2027-01-01'),
    });
    const ctx = makeCtx(CUSTOMER_ID);
    await planCommand(ctx);
    assert.strictEqual(ctx._texts[0], 'Your plan: *Max*.');
  });

  it('/plan says not linked when there is no customer row', async () => {
    const ctx = makeCtx(CUSTOMER_ID);
    await planCommand(ctx);
    assert.ok(ctx._texts[0].includes('not linked to a Max account'));
  });

  it('/expiry shows the expiry date when linked', async () => {
    ensureTable('customers').set(BigInt(CUSTOMER_ID), {
      telegram_id: BigInt(CUSTOMER_ID),
      plan: 'Max',
      plan_expires_at: new Date('2027-06-15'),
    });
    const ctx = makeCtx(CUSTOMER_ID);
    await expiryCommand(ctx);
    assert.ok(ctx._texts[0].includes('expires on:'));
    assert.ok(ctx._texts[0].includes('2027'));
  });

  it('/expiry says not linked when there is no customer row', async () => {
    const ctx = makeCtx(CUSTOMER_ID);
    await expiryCommand(ctx);
    assert.ok(ctx._texts[0].includes('not linked to a Max account'));
  });

  it('/help lists only commands that exist (never /agent)', async () => {
    const ctx = makeCtx(CUSTOMER_ID);
    await helpCommand(ctx);
    const text = ctx._texts[0];
    assert.ok(text.includes('/plan — your Arcametra plan'));
    assert.ok(text.includes('/expiry — when your plan expires'));
    assert.ok(text.includes('/support — help and live agent'));
    assert.ok(!text.includes('/agent'), '/help must not list /agent (Step 5)');
  });

  it('/support lists commands and mentions /agent', async () => {
    const ctx = makeCtx(CUSTOMER_ID);
    await supportCommand(ctx);
    const text = ctx._texts[0];
    assert.ok(text.includes('/plan —'));
    assert.ok(text.includes('/expiry —'));
    assert.ok(text.includes('/agent'), '/support must mention /agent');
  });

  it('COMMANDS registry contains exactly the implemented commands', async () => {
    const names = COMMANDS.map((c) => c.command);
    assert.ok(names.includes('plan'));
    assert.ok(names.includes('expiry'));
    assert.ok(names.includes('support'));
    assert.ok(names.includes('help'));
    assert.ok(!names.includes('/agent'), 'agent is Step 5, not yet implemented');
    assert.ok(!names.includes('agent'), 'agent is Step 5, not yet implemented');
  });
});
