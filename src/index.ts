import express from 'express';
import { webhookCallback } from 'grammy';
import { bot } from './bot.js';
import { runMigrations, seedFirstAdmin, closePool } from './db.js';

const app = express();
const port = process.env.PORT || 8080;

// Validate required env
const required = [
  'TELEGRAM_BOT_TOKEN',
  'TELEGRAM_WEBHOOK_SECRET',
  'DATABASE_URL',
];
for (const name of required) {
  if (!process.env[name]) {
    console.error(`Missing required env var: ${name}`);
    process.exit(1);
  }
}

// Health check (Render calls this)
app.get('/health', async (_req, res) => {
  try {
    await runMigrations();
    await seedFirstAdmin();
    res.json({ ok: true });
  } catch (err) {
    console.error(err);
    res.status(500).json({ ok: false, error: String(err) });
  }
});

// Telegram webhook — verifies secret_token automatically via grammY
// Express adapter: wrong/missing secret -> 401, valid secret -> 200
app.post(
  '/webhook',
  express.json(),
  webhookCallback(bot, 'express', {
    secretToken: process.env.TELEGRAM_WEBHOOK_SECRET?.trim(),
  })
);

// Express error middleware — logs err.message and err.stack
app.use(
  (err: Error, _req: express.Request, res: express.Response, _next: express.NextFunction) => {
    console.error(err.message);
    console.error(err.stack);
    res.status(500).json({ ok: false, error: err.message || 'Internal Server Error' });
  }
);

app.listen(port, () => {
  console.log(`Arcametra bot listening on ${port}`);
});

process.on('SIGTERM', async () => {
  await closePool();
  process.exit(0);
});
