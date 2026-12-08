import { describe, it, beforeEach, afterEach } from 'node:test';
import * as assert from 'node:assert';
import { Pool } from 'pg';
import { setPool } from '../src/db.js';
import {
  isStaff,
  checkAndIncrement,
  getHistory,
  saveHistory,
  callLLM,
  aiTooManyMessages,
  aiRateLimited,
  aiTimeout,
} from '../src/llm.js';

// ---- minimal in-memory mock of pg.Pool.query (staff + ai_daily_counts) ----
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

    if (u.startsWith('SELECT COUNT_TODAY, COUNT_DATE FROM AI_DAILY_COUNTS WHERE TELEGRAM_ID = $1')) {
      const rows = this.tables.get('ai_daily_counts');
      const row = rows?.get(params?.[0]);
      if (row) return { rows: [row], rowCount: 1 };
      return { rows: [], rowCount: 0 };
    }

    if (u.startsWith('SELECT 1 FROM AI_DAILY_COUNTS WHERE TELEGRAM_ID = $1')) {
      const rows = this.tables.get('ai_daily_counts');
      const exists = rows?.has(params?.[0]) ?? false;
      return { rows: exists ? [{ 1: 1 }] : [], rowCount: exists ? 1 : 0 };
    }

    if (u.startsWith('INSERT INTO AI_DAILY_COUNTS')) {
      const rows = this.tables.get('ai_daily_counts') ?? new Map();
      this.tables.set('ai_daily_counts', rows);
      rows.set(params![0], {
        telegram_id: params[0],
        count_today: Number(params[1]),
        count_date: String(params[2]),
        history: params[3] ?? '[]',
      });
      return { rows: [], rowCount: 1 };
    }

    if (u.startsWith('UPDATE AI_DAILY_COUNTS SET COUNT_TODAY = COUNT_TODAY + 1')) {
      const rows = this.tables.get('ai_daily_counts');
      if (rows && rows.has(params?.[0])) {
        const row = rows.get(params[0])!;
        row.count_today = (Number(row.count_today) ?? 0) + 1;
      }
      return { rows: [], rowCount: 1 };
    }

    if (u.startsWith('SELECT HISTORY FROM AI_DAILY_COUNTS WHERE TELEGRAM_ID = $1')) {
      const rows = this.tables.get('ai_daily_counts');
      const row = rows?.get(params?.[0]);
      if (row) return { rows: [{ history: row.history }], rowCount: 1 };
      return { rows: [], rowCount: 0 };
    }

    if (u.startsWith('UPDATE AI_DAILY_COUNTS SET HISTORY')) {
      const rows = this.tables.get('ai_daily_counts');
      if (rows && rows.has(params?.[0])) {
        const row = rows.get(params[0])!;
        row.history = params[1];
      }
      return { rows: [], rowCount: 1 };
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

const STAFF_ID = 111n;
const NONSTAFF_ID = 222n;

function mockResponse(status: number, body: any): Response {
  return {
    status,
    ok: status >= 200 && status < 300,
    json: async () => body,
  } as unknown as Response;
}

beforeEach(() => {
  mockPool.tables.clear();
  ensureTable('staff').set(STAFF_ID, {
    telegram_id: STAFF_ID, role: 'admin', name: 'First admin', active: true,
  });
  process.env.LLM_BASE_URL = 'http://localhost:9999';
  process.env.LLM_MODEL = 'openai/gpt-oss-120b';
  process.env.LLM_API_KEY = 'test-key';
});

afterEach(() => {
  delete process.env.LLM_BASE_URL;
  delete process.env.LLM_MODEL;
  delete process.env.LLM_API_KEY;
});

describe('LLM chat (Step 4)', () => {
  it('recognizes registered staff and rejects non-staff', async () => {
    assert.strictEqual(await isStaff(STAFF_ID), true);
    assert.strictEqual(await isStaff(NONSTAFF_ID), false);
  });

  it('allows 10 messages per day then blocks the 11th', async () => {
    for (let i = 1; i <= 10; i++) {
      const result = await checkAndIncrement(STAFF_ID);
      assert.strictEqual(result.allowed, true, `message ${i} should be allowed`);
    }
    const blocked = await checkAndIncrement(STAFF_ID);
    assert.strictEqual(blocked.allowed, false);
    assert.strictEqual(blocked.remaining, 0);
  });

  it('resets the counter on a new Asia/Kolkata day', async () => {
    const yesterday = new Date(Date.now() - 24 * 60 * 60 * 1000);
    const yesterdayStr = yesterday.toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' });
    ensureTable('ai_daily_counts').set(STAFF_ID, {
      telegram_id: STAFF_ID, count_today: 10, count_date: yesterdayStr, history: '[]',
    });

    const result = await checkAndIncrement(STAFF_ID);
    assert.strictEqual(result.allowed, true, 'new day should reset the counter');
    assert.strictEqual(result.remaining, 9);
  });

  it('callLLM sends a small payload (system prompt, last turns, max_tokens cap)', async () => {
    let lastUrl = '';
    let lastBody: any = null;
    const fetchImpl = async (url: string, init: any) => {
      lastUrl = url;
      lastBody = JSON.parse(init.body);
      return mockResponse(200, { choices: [{ message: { content: 'Hello!' } }] });
    };

    const reply = await callLLM(
      [
        { role: 'system', content: 'You are an Arcametra support assistant. Do not give trade advice.' },
        { role: 'user', content: 'hi' },
      ],
      fetchImpl
    );
    assert.strictEqual(reply, 'Hello!');
    assert.strictEqual(lastUrl, 'http://localhost:9999/chat/completions');
    assert.strictEqual(lastBody.model, 'openai/gpt-oss-120b');
    assert.strictEqual(lastBody.max_tokens, 500);
    assert.ok(lastBody.messages.some((m: any) => m.role === 'system' && /trade advice/.test(m.content)));
    assert.strictEqual(lastBody.messages.at(-1)?.content, 'hi');
  });

  it('callLLM throws RATE_LIMITED on 429', async () => {
    const fetchImpl = async () => mockResponse(429, {});
    await assert.rejects(callLLM([{ role: 'user', content: 'hi' }], fetchImpl), /RATE_LIMITED/);
  });

  it('callLLM throws TIMEOUT on abort', async () => {
    const fetchImpl = async () => {
      throw Object.assign(new Error('aborted'), { name: 'AbortError' });
    };
    await assert.rejects(callLLM([{ role: 'user', content: 'hi' }], fetchImpl), /TIMEOUT/);
  });

  it('callLLM throws when LLM env vars are missing', async () => {
    delete process.env.LLM_API_KEY;
    await assert.rejects(callLLM([{ role: 'user', content: 'hi' }]), /LLM_NOT_CONFIGURED/);
  });

  it('getHistory / saveHistory round trip', async () => {
    const history = [
      { role: 'user', content: 'a' },
      { role: 'assistant', content: 'b' },
    ];
    await saveHistory(STAFF_ID, history);
    const loaded = await getHistory(STAFF_ID);
    assert.deepStrictEqual(loaded, history);
    assert.deepStrictEqual(await getHistory(NONSTAFF_ID), []);
  });

  it('polite messages for limits and failures', async () => {
    assert.ok(aiTooManyMessages().includes('10 AI messages'));
    assert.ok(aiTooManyMessages().includes('/agent'));
    assert.ok(aiRateLimited().includes('busy'));
    assert.ok(aiTimeout().includes('too long'));
  });
});
