import { Bot, type Context } from 'grammy';
import { query } from './db.js';
import { getRole } from './invites.js';

const SYSTEM_PROMPT =
  'You are an Arcametra support assistant. Do not give trade advice or financial advice. Do not grant plans, refunds, or payments. Answer only what you are asked and keep replies short.';

const DAILY_LIMIT = 10;
const MAX_TURNS = 4;       // last 4 turns => up to 8 stored messages
const MAX_TOKENS = 500;
const REQUEST_TIMEOUT_MS = 20000;

export function todayKolkata(): string {
  return new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' });
}

export async function isStaff(telegramId: bigint): Promise<boolean> {
  const role = await getRole(telegramId);
  return role !== null;
}

export async function checkAndIncrement(
  telegramId: bigint
): Promise<{ allowed: boolean; remaining: number }> {
  const today = todayKolkata();
  const rows = (await query(
    'SELECT count_today, count_date FROM ai_daily_counts WHERE telegram_id = $1',
    [telegramId]
  )) as Array<{ count_today: number; count_date: string }>;

  let count = 0;
  let date = today;
  if (rows.length > 0) {
    count = rows[0].count_today;
    date = rows[0].count_date;
  }

  // New Kolkata day: reset counter and history.
  if (date !== today) {
    await query(
      `INSERT INTO ai_daily_counts (telegram_id, count_today, count_date, history)
       VALUES ($1, $2, $3, $4)
       ON CONFLICT (telegram_id) DO UPDATE
        SET count_today = $2, count_date = $3, history = $4, updated_at = NOW()`,
      [telegramId, 1, today, '[]']
    );
    return { allowed: true, remaining: DAILY_LIMIT - 1 };
  }

  if (count >= DAILY_LIMIT) {
    return { allowed: false, remaining: 0 };
  }

  if (rows.length === 0) {
    await query(
      `INSERT INTO ai_daily_counts (telegram_id, count_today, count_date, history)
       VALUES ($1, $2, $3, $4)`,
      [telegramId, 1, today, '[]']
    );
  } else {
    await query(
      'UPDATE ai_daily_counts SET count_today = count_today + 1, updated_at = NOW() WHERE telegram_id = $1',
      [telegramId]
    );
  }
  return { allowed: true, remaining: DAILY_LIMIT - count - 1 };
}

export async function getHistory(
  telegramId: bigint
): Promise<Array<{ role: string; content: string }>> {
  const rows = (await query(
    'SELECT history FROM ai_daily_counts WHERE telegram_id = $1',
    [telegramId]
  )) as Array<{ history: string }>;
  if (rows.length === 0) return [];
  try {
    return JSON.parse(rows[0].history);
  } catch {
    return [];
  }
}

export async function saveHistory(
  telegramId: bigint,
  history: Array<{ role: string; content: string }>
): Promise<void> {
  const existing = await query(
    'SELECT 1 FROM ai_daily_counts WHERE telegram_id = $1',
    [telegramId]
  );
  const payload = JSON.stringify(history);
  if ((existing as unknown[]).length === 0) {
    await query(
      `INSERT INTO ai_daily_counts (telegram_id, count_today, count_date, history)
       VALUES ($1, $2, $3, $4)`,
      [telegramId, 0, todayKolkata(), payload]
    );
  } else {
    await query(
      'UPDATE ai_daily_counts SET history = $2, updated_at = NOW() WHERE telegram_id = $1',
      [telegramId, payload]
    );
  }
}

export async function callLLM(
  messages: Array<{ role: string; content: string }>,
  fetchFn: typeof fetch = fetch
): Promise<string> {
  const baseUrl = process.env.LLM_BASE_URL;
  const apiKey = process.env.LLM_API_KEY;
  const model = process.env.LLM_MODEL;
  if (!baseUrl || !apiKey || !model) {
    throw new Error('LLM_NOT_CONFIGURED');
  }

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);

  try {
    const res = await fetchFn(`${baseUrl}/chat/completions`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${apiKey}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        model,
        messages,
        max_tokens: MAX_TOKENS,
        temperature: 0.3,
      }),
      signal: controller.signal,
    });

    if (res.status === 429) {
      throw new Error('RATE_LIMITED');
    }
    if (!res.ok) {
      throw new Error(`LLM_ERROR:${res.status}`);
    }

    const data = (await res.json()) as {
      choices?: Array<{ message?: { content?: string } }>;
    };
    return (
      data.choices?.[0]?.message?.content ?? 'I could not generate a reply.'
    );
  } catch (err) {
    if (err instanceof Error && err.name === 'AbortError') {
      throw new Error('TIMEOUT');
    }
    throw err;
  } finally {
    clearTimeout(timeout);
  }
}

export function aiTooManyMessages(): string {
  return (
    'You have used your 10 AI messages for today. ' +
    'Come back tomorrow, or use /agent to talk to a live human.'
  );
}

export function aiRateLimited(): string {
  return 'The AI assistant is busy right now. Please try again in a moment.';
}

export function aiTimeout(): string {
  return 'The AI assistant took too long to respond. Please try again.';
}

export function registerAI(bot: Bot): void {
  bot.on('message:text', async (ctx) => {
    const text = ctx.message.text;
    if (text.startsWith('/')) return; // commands are handled by bot.command

    const id = BigInt(ctx.from!.id);
    if (!(await isStaff(id))) {
      await ctx.reply(
        'AI chat is for registered staff only. Ask an admin for an invite, or use /support.'
      );
      return;
    }

    const { allowed } = await checkAndIncrement(id);
    if (!allowed) {
      await ctx.reply(aiTooManyMessages());
      return;
    }

    const history = await getHistory(id);
    const messages = [
      { role: 'system', content: SYSTEM_PROMPT },
      ...history,
      { role: 'user', content: text },
    ];

    let reply: string;
    try {
      reply = await callLLM(messages);
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      if (message === 'RATE_LIMITED') {
        await ctx.reply(aiRateLimited());
        return;
      }
      if (message === 'TIMEOUT') {
        await ctx.reply(aiTimeout());
        return;
      }
      await ctx.reply('Sorry, something went wrong. Please try again later.');
      return;
    }

    const nextHistory = [
      ...history,
      { role: 'user', content: text },
      { role: 'assistant', content: reply },
    ];
    await saveHistory(id, nextHistory.slice(-MAX_TURNS * 2));

    await ctx.reply(reply);
  });
}
