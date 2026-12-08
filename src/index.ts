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
app.use(
  '/webhook',
  express.json(),
  webhookCallback(
    bot,
    'callback',
    'throw',
    undefined,
    process.env.TELEGRAM_WEBHOOK_SECRET
  )
);

app.listen(port, () => {
  console.log(`Arcametra bot listening on ${port}`);
});

process.on('SIGTERM', async () => {
  await closePool();
  process.exit(0);
});
