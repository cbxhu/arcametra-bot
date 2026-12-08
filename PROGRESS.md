# Arcametra Telegram Bot — Progress

Repo: `/workspace/wise-darwin` (single source of truth; do NOT work in `/workspace/arcametra-bot` or `/workspace/arcametra`).
Plan: `docs/HARNESS-PROMPT.md`. Stack: Node + TypeScript + Express + grammY (webhook mode) + pg (Postgres). Host: Render free web service, health check `/health`, cron via cron-job.org.

## Steps done
- Step 1: Scaffold, database, roles — committed `be8ae5b "Step 1: scaffold, database, roles"`, fully verified this session:
  - `npm install` (127 packages, 0 vulnerabilities)
  - `npm test` — 9/9 pass (6 invite + 3 webhook: missing secret → 401, wrong secret → 401, correct secret → 200)
  - `npm run build` — `tsc` to `dist/` clean
  - Added `BOT_USERNAME` to `.env.example` (used in `src/invites.ts`)
  - Fixed webhook: `src/index.ts` mounts `webhookCallback(bot, 'express', { secretToken: TELEGRAM_WEBHOOK_SECRET?.trim() })` on `POST /webhook` (was the broken `'callback'` adapter that 500'd with `callback is not a function`); secret is trimmed; added Express error middleware logging `err.message` + `err.stack`; added `tests/webhook.test.ts`
  - `package.json`, `tsconfig.json`, `.env.example`, `.gitignore`
  - `src/index.ts`: express app, `/health`, webhook at `/webhook` with `TELEGRAM_WEBHOOK_SECRET` via grammY, required-env validation, listens on `PORT`
  - `src/db.ts`: pg pool, `query`, `runMigrations`, `seedFirstAdmin` (`FIRST_ADMIN_TELEGRAM_ID`), `closePool`
  - `src/bot.ts`: `/start`, `/whoami`, `/invite`, `/revoke`, `/staff`, `/help`; invite redeem in `/start`; error handler
  - `src/invites.ts`: `isAdmin`, `getRole`, `listStaff`, `createInvite`, `redeemInvite`, `revokeStaff`, `auditLog`; 16-char codes, 24h expiry, single-use
  - `migrations/001_initial.sql`: all 7 tables (`staff`, `invites`, `customers`, `tickets`, `ticket_messages`, `work_reports`, `audit_log`) + indexes + `schema_migrations` tracking
  - `tests/invite.test.ts` + `tests/mockPool.ts`: invite expiry, single-use, non-admin cannot invite, role cannot be self-assigned, inactive admin

## Steps pending
- Step 2: Link Max customers (`/start <token>` verifies via `ARCAMETRA_API_URL` + `ARCAMETRA_BOT_SECRET`; `/cron/plan-sync`)
- Step 3: Plain commands (`/plan`, `/expiry`, `/support`)
- Step 4: AI chat (`LLM_BASE_URL`, `LLM_MODEL`, `LLM_API_KEY`; 10 msgs/day Asia/Kolkata)
- Step 5: Live agent tickets (`/agent`, Claim button, relay, `/close`, rating, `/cancel`, 15-min unclaimed, `/tickets`, `/switch`)
- Step 6: Reports (`/cron/workreport-reminder`, `/cron/weekly-report`, idempotent cron)
- Step 7: Hardening (rate limits, output escaping, audit log), docs (README, SETUP), owner checklist

## Env var names (values set in Render dashboard / `.env`, never in chat)
`TELEGRAM_BOT_TOKEN`, `TELEGRAM_WEBHOOK_SECRET`, `DATABASE_URL`, `CRON_SECRET`, `FIRST_ADMIN_TELEGRAM_ID`, `ARCAMETRA_API_URL`, `ARCAMETRA_BOT_SECRET`, `LLM_BASE_URL`, `LLM_MODEL`, `LLM_API_KEY`, `GROUP_CHAT_ID`, `PORT`. (Code also reads `BOT_USERNAME`; added to `.env.example`.)

## Render commands
- Build: `cd /workspace/wise-darwin && npm install && npm run build` (runs `tsc` → `dist/`)
- Start: `cd /workspace/wise-darwin && npm start` (`node dist/index.js`)
- Render health check path: `/health`

## Owner must check by hand
- Telegram webhook delivery with `secret_token` header to the Render `/webhook` URL
- Render `/webhook` returns `401` for a wrong/missing `X-Telegram-Bot-Api-Secret-Token` and `200` for the correct secret (no more 500 `callback is not a function` crash); error middleware logs `err.message`/`err.stack` to Render logs
- `/health` returns `ok: true` after a Render cold start
- Real invite flow: admin `/invite agent` → link → user `t.me/<bot>?start=inv_<code>` → `/whoami` shows role
- First admin seeded via `FIRST_ADMIN_TELEGRAM_ID`; verify admin cannot be created through the bot
- `/revoke <id>` deactivates staff; `/staff` lists correctly
- Tests pass is NOT proof; the above must be verified on the phone per harness rules.
- Do not commit `.env`, `node_modules`, or `dist`.
