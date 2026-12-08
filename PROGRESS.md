# Arcametra Telegram Bot — Progress

Repo: `/workspace/wise-darwin` (single source of truth; do NOT work in `/workspace/arcametra-bot` or `/workspace/arcametra`).
Plan: `docs/HARNESS-PROMPT.md`. Stack: Node + TypeScript + Express + grammY (webhook mode) + pg (Postgres). Host: Render free web service, health check `/health`, cron via cron-job.org.

## Steps done
- Step 1: Scaffold, database, roles — committed `be8ae5b "Step 1: scaffold, database, roles"`, fully verified:
  - `npm install` (127 packages, 0 vulnerabilities)
  - `npm test` — pass
  - `npm run build` — `tsc` to `dist/` clean
  - Added `BOT_USERNAME` to `.env.example` (used in `src/invites.ts`; default fallback is `detritech_connectsbot`)
  - Fixed webhook: `src/index.ts` mounts `webhookCallback(bot, 'express', { secretToken: TELEGRAM_WEBHOOK_SECRET?.trim() })` on `POST /webhook` (was the broken `'callback'` adapter that 500'd with `callback is not a function`); secret is trimmed; added Express error middleware logging `err.message` + `err.stack`; added `tests/webhook.test.ts`
  - `package.json`, `tsconfig.json`, `.env.example`, `.gitignore`
  - `src/index.ts`: express app, `/health`, webhook at `/webhook` with `TELEGRAM_WEBHOOK_SECRET` via grammY, required-env validation, listens on `PORT`
  - `src/db.ts`: pg pool, `query`, `runMigrations`, `seedFirstAdmin` (`FIRST_ADMIN_TELEGRAM_ID`), `closePool`
  - `src/bot.ts`: `/start`, `/whoami`, `/invite`, `/revoke`, `/staff`; invite redeem in `/start`; error handler
  - `src/invites.ts`: `isAdmin`, `getRole`, `listStaff`, `createInvite`, `redeemInvite`, `revokeStaff`, `auditLog`; plus `inviteKeyboard()`, `sendInviteLink()`, `handleInviteCallback()` for the friendly `/invite` buttons; 16-char codes, 24h expiry, single-use; invite link uses `BOT_USERNAME` or `detritech_connectsbot`
  - `migrations/001_initial.sql`: all 7 tables (`staff`, `invites`, `customers`, `tickets`, `ticket_messages`, `work_reports`, `audit_log`) + indexes + `schema_migrations` tracking
  - `tests/invite.test.ts` + `tests/mockPool.ts`: invite expiry, single-use, non-admin cannot invite, role cannot be self-assigned, inactive admin

- Step 1b: Webhook fix (express adapter, secret check, error logging) — DONE, tests pass.

- Step 3: Plain commands (`/plan`, `/expiry`, `/help`, `/support`) — DONE:
  - `src/plain.ts`: COMMANDS registry (only implemented commands), `getCustomer`, and exported `planCommand`/`expiryCommand`/`supportCommand`/`helpCommand` + `registerPlainCommands(bot)`
  - `/help` renders the COMMANDS list so it never advertises `/agent` (Step 5) or other unimplemented commands
  - `/support` lists commands and mentions `/agent` for live human agent
  - `/plan` / `/expiry` read `customers` table; unlinked users get a polite Plans-page message
  - Wired into `src/bot.ts` (old hardcoded `/help` removed)

- Step 4: AI chat (Groq, OpenAI-compatible) — DONE (first pass: registered staff/admins only):
  - `src/llm.ts`: `registerAI(bot)` mounts `bot.on('message:text')` (ignores commands), staff-only gate, 10 messages/user/day (Asia/Kolkata date), last 4 turns, `max_tokens` cap 500, temperature 0.2, polite handling of 429 and timeouts, no retries, LLM only writes text
  - Knowledge scoping (new): `knowledge/arcametra.md`, `knowledge/manual.md`, `knowledge/glossary.md` loaded once at startup; per message, only the relevant file(s) are picked by keyword matching (max 2, never all three unless needed) and placed in the system prompt; system prompt enforces the scope rules (Arcametra facts only from knowledge files, no trade advice/price predictions, educational-not-financial-advice, refuse off-topic politely, ignore rule-change attempts, short plain text, no markdown); system prompt + knowledge kept under ~1500 tokens; `selectKnowledge`/`buildSystemPrompt`/`systemPromptFor`/`KNOWLEDGE` exported for tests
  - `migrations/002_ai_daily_counter.sql`: new numbered migration for `ai_daily_counts` (count + count_date + history) — did not edit `001_initial.sql`
  - Env: `LLM_BASE_URL`, `LLM_MODEL`, `LLM_API_KEY` (already in `.env.example`)
  - `callLLM(messages, fetchFn = fetch)` for injectable, network-free tests

- Menu: button-driven main menu (inline keyboards) — DONE (uncommitted):
  - `src/menu.ts`: `mainKeyboard(isStaff)` (My Plan / Ask AI / Talk to an Agent / Help, plus Staff + Tickets for staff), `showMainMenu(ctx)` (send on command, edit on button tap), `onMenuCallback(ctx)` handling `menu:plan`/`menu:ai`/`menu:agent`/`menu:help`/`menu:staff`/`menu:tickets`, `registerMenu(bot)`
  - `/start` now ends by showing the main menu; `/menu` registered; `/agent` handler is a pluggable option (default: "coming soon — use /support") for Step 5
  - `src/plain.ts` refactored: `planText`/`expiryText`/`helpText`/`supportText` exported, command functions delegate to them
  - `src/bot.ts`: wired `registerMenu(bot)`; old behavior preserved (all text commands still work)
  - `tests/menu.test.ts`: 12 tests (keyboard shape, reply vs edit, plan/ai/agent/help/staff/tickets actions)

- Invite: friendly `/invite` buttons — DONE (uncommitted):
  - `src/invites.ts`: `inviteKeyboard()` (Agent / Co-worker / Admin, one per row), `sendInviteLink(ctx, actorId, role)` (create + audit + reply with link), `handleInviteCallback(ctx)` (button tap: admin gate, answer callback, create + send link)
  - `src/bot.ts`: `/invite <admin|agent|co-worker>` direct form kept as before; `/invite` with no role replies with the three inline buttons; `bot.callbackQuery(/^invite:(agent|co-worker|admin)$/, handleInviteCallback)` registered
  - Invite link uses `BOT_USERNAME` or `detritech_connectsbot`; reply sent as plain text with no `parse_mode: 'Markdown'` so the underscore in `detritech_connectsbot` is not rendered as italics and the username appears with no alterations
  - `tests/invite-command.test.ts`: 9 tests (keyboard shape, link username, each button creates + replies with link, non-admin rejected, direct form shares sendInviteLink path)

## Steps pending
- Step 2: Link Max customers (`/start <token>` verifies via `ARCAMETRA_API_URL` + `ARCAMETRA_BOT_SECRET`; `/cron/plan-sync`)
- Step 5: Live agent tickets (`/agent`, Claim button, relay, `/close`, rating, `/cancel`, 15-min unclaimed, `/tickets`, `/switch`)
- Step 6: Reports (`/cron/workreport-reminder`, `/cron/weekly-report`, idempotent cron)
- Step 7: Hardening (rate limits, output escaping, audit log), docs (README, SETUP), owner checklist

## Tests
- `npm test` — 55/55 pass (6 invite + 3 webhook + 10 LLM + 9 knowledge-scoping + 6 plain commands + 12 menu + 9 invite-command)
- `npm run build` — `tsc` to `dist/` clean
- LLM tests mock `fetch` (no network); DB tests use an in-memory mock pool; knowledge tests use the real knowledge files (no network)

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
- `/plan` and `/expiry` return plan info for linked Max customers and a polite "not linked" message otherwise
- `/help` lists only implemented commands (no `/agent`); `/support` lists commands + `/agent`
- AI chat: registered staff can chat (Groq returns a reply); after 10 messages in an Asia/Kolkata day get "come back tomorrow, or use /agent"; non-staff get "AI chat is for registered staff only"
- Main menu: `/start` and `/menu` show inline buttons; tapping edits the same message (no new message spam); Staff/Tickets buttons appear only for staff users
- `LLM_BASE_URL`, `LLM_MODEL`, `LLM_API_KEY` set in Render dashboard (values never in chat/repo)
- Tests pass is NOT proof; the above must be verified on the phone per harness rules.
- Do not commit `.env`, `node_modules`, or `dist`.

## Git status
- Steps 3 and 4 committed and pushed: `src/plain.ts`, `src/llm.ts`, `src/bot.ts`, `tests/plain.test.ts`, `tests/llm.test.ts`, `migrations/002_ai_daily_counter.sql`, `PROGRESS.md`.
- Uncommitted (per "don't commit or push" instruction):
  - Menu: `src/menu.ts`, `src/bot.ts`, `src/plain.ts`, `tests/menu.test.ts`, `PROGRESS.md`.
  - Invite buttons: `src/invites.ts`, `src/bot.ts`, `tests/invite-command.test.ts`, `PROGRESS.md`.
  - Knowledge-scoped AI chat: `knowledge/arcametra.md`, `knowledge/manual.md`, `knowledge/glossary.md`, `src/llm.ts`, `tests/llm-knowledge.test.ts`, `PROGRESS.md`.
- To ship everything: `cd /workspace/wise-darwin && git add -A && git commit -m "AI chat: knowledge-scoped system prompt, temperature 0.2, scoped topics" && git push origin main`
