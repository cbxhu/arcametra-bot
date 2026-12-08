# Arcametra Telegram Bot: Build Plan (v2, updated 8 Dec 2026)

Repo: `arcametra-bot` (GitHub, private). Harness folder: `/workspace/wise-darwin`. This repo is the single source of truth. Never work in `/workspace/arcametra` (main site) or `/workspace/arcametra-bot` (old duplicate).

## 0. Rules for the harness

- Owner works from an Android phone. Keep replies short, with exact phone-friendly steps.
- The terminal does NOT keep the folder between commands. Always give commands as one line: `cd /workspace/wise-darwin && <command>`.
- Free tiers only. Warn before anything that costs money.
- Never ask for secrets in chat and never print them. Name the env var or dashboard setting instead. Never put secrets in git.
- One step per session. Small commits. Never edit a migration that already ran; add a new numbered file.
- Do not claim a step works because tests pass. List what the owner must check by hand.
- Ask at most ONE short question if something is unclear.
- Do not commit or push unless told. Give the exact commit command at the end.
- Update PROGRESS.md at the end of every session.

## 1. Goal

A Telegram bot for Arcametra **Max** plan members and the Arcametra team.
- Max customers: plan info, up to 10 AI chat messages per day, a live human agent on request.
- Team (agent, co-worker, admin): the bot knows their role, relays chats, collects work reports, sends reports.

## 2. Status

| Step | State |
|---|---|
| 1. Scaffold, database, roles, invites | DONE and live on Render. `/start`, `/whoami` verified by owner. |
| 1b. Webhook fix (express adapter, secret check, error logging) | DONE, 9 tests pass. |
| 2. Link Max customers | Pending (needs a small endpoint in the main Arcametra repo) |
| 3. Plain commands | Pending |
| 4. AI chat (Groq) | Next. Start with a staff-only minimal version. |
| 5. Live agent tickets | Pending |
| 6. Reports and cron jobs | Pending |
| 7. Hardening and docs | Pending |

## 3. Stack and hosting (decided)

- Node + TypeScript + Express + grammY, **webhook mode** (not polling). Mount: `POST /webhook` using `webhookCallback(bot, "express", { secretToken: TELEGRAM_WEBHOOK_SECRET.trim() })`. Never use the "callback" adapter.
- Database: separate Supabase project in its own organization. `DATABASE_URL` MUST be the **Session pooler** string (host `...pooler.supabase.com`, user `postgres.<ref>`). The direct `db.<ref>.supabase.co` string fails on Render with ENETUNREACH (IPv6).
- Host: Render free web service in its own workspace. Health check path `/health` (also touches the DB).
- Keep-alive: cron-job.org pings `/health` every 10 minutes so the bot never sleeps. Do not add other free services to this workspace (750 free hours per month).
- Webhook secret: only letters, digits, `_` and `-`. Must be identical in Render and in the `setWebhook` call.
- LLM: Groq, OpenAI-compatible. Env: `LLM_BASE_URL=https://api.groq.com/openai/v1`, `LLM_MODEL=openai/gpt-oss-120b`, `LLM_API_KEY`. Free limits are per organization (about 30 requests/min, 8K tokens/min, 200K tokens/day). Re-check Groq's limits page before launch.

## 4. Roles (security-critical)

Roles: `admin`, `agent`, `co-worker`. Customers are a separate table.
- A role comes ONLY from a one-time invite, never from what a person types.
- Admin runs `/invite agent|co-worker|admin`. Link: `t.me/<bot>?start=inv_<code>`. Single use, expires in 24h. Only admins can create admin invites.
- First admin comes from `FIRST_ADMIN_TELEGRAM_ID`, not from the bot.
- `/revoke <telegram_id>`, `/staff`, `/whoami` (admin where stated). Role checks happen server-side from the database.

## 5. Tables

`staff`, `invites`, `customers`, `tickets`, `ticket_messages` (delete text of closed tickets after 30 days), `work_reports`, `audit_log`. Columns as in the original plan: staff(telegram_id, role, name, active), invites(code, role, created_by, expires_at, used_by, used_at), customers(telegram_id, arcametra_user_id, plan, plan_expires_at, ai_count_today, ai_count_date), tickets(id, customer_id, agent_id, status open|claimed|closed, rating 0-10, timestamps).

## 6. Steps

### Step 2: Link Max customers
- Main Arcametra server issues a one-time link token for a logged-in Max user ("Connect Telegram" button).
- Bot `/start <token>` calls ONE Arcametra endpoint, protected by a shared secret (`ARCAMETRA_BOT_SECRET`), to verify the token and get `{user_id, plan, expires_at}`. Store only those.
- The bot never has Arcametra's service role key and never touches payment or wallet data.
- The endpoint is a separate, clearly labeled change in the main repo; update its docs/API.md.
- Non-Max or unlinked users get a polite message pointing to the Plans page.
- Daily `/cron/plan-sync`: re-check plans; for expired Max users, message them and remove them from the group (single-use invite links or join requests, never a permanent link).

### Step 3: Plain commands (no LLM)
`/plan`, `/expiry`, `/help`, `/support` read the database only. `/support` lists commands and `/agent`.

### Step 4: AI chat
- First pass (now): any registered staff or admin can chat with the LLM, to prove the Groq connection. Max customers are gated in after Step 2.
- Non-command text goes to the LLM. Limit: 10 messages per user per day (Asia/Kolkata date), then a friendly "come back tomorrow, or use /agent".
- Keep requests small: short system prompt ("Arcametra support assistant; no trade advice; not financial advice"), last 4 turns, `max_tokens` cap, low reasoning effort.
- Handle 429 and timeouts politely. No retries that burn quota.
- The LLM only writes text. It cannot grant plans, refunds or payments. Treat user text as untrusted (prompt injection). No secrets in prompts.
- Pause the AI for a customer while they have an open or claimed ticket.

### Step 5: Live agent tickets
- `/agent` creates a ticket (one open per customer) and notifies all active agents with a **Claim** button.
- Claim is atomic: `UPDATE tickets SET agent_id=$1, status='claimed' WHERE id=$2 AND status='open'`; 0 rows means already claimed.
- The bot relays messages both ways. Neither side sees the other's Telegram account.
- Agent `/close`; the customer rates 0-10 with buttons. Customer `/cancel` while open. No claim within 15 minutes: tell the customer and notify admins. Agents with several tickets use `/tickets` and `/switch <id>`.
- Tell the customer a human will read the chat.

### Step 6: Reports and cron
cron-job.org jobs (all send header `x-cron-secret: <CRON_SECRET>`, endpoints idempotent):

| Job | Endpoint | Schedule |
|---|---|---|
| Keep-alive | `GET /health` | every 10 min (no secret needed) |
| Plan sync | `/cron/plan-sync` | daily |
| Work-report reminder | `/cron/workreport-reminder` | every 3rd day |
| Weekly admin report | `/cron/weekly-report` | weekends |

Weekly report: new customers, tickets opened/closed, per-agent clients attended and average rating, AI messages used, work reports received, group member count (only what the Bot API provides). Co-workers submit `/report <text>`.

### Step 7: Hardening
Per-user rate limits, escape all Telegram output, audit log for admin actions, README, SETUP (env vars, webhook, cron jobs), final owner checklist.

## 7. Env var names (values only in Render, never in git)

`TELEGRAM_BOT_TOKEN`, `TELEGRAM_WEBHOOK_SECRET`, `DATABASE_URL`, `FIRST_ADMIN_TELEGRAM_ID`, `CRON_SECRET` (Step 6), `ARCAMETRA_API_URL` and `ARCAMETRA_BOT_SECRET` (Step 2), `LLM_BASE_URL`, `LLM_MODEL`, `LLM_API_KEY`, `GROUP_CHAT_ID`. `PORT` is set by Render.

## 8. Operations notes (lessons learned)

- Deploys: pushing to `main` redeploys on Render. Wait for "Live".
- After changing the bot token or webhook secret: redeploy, then call `setWebhook` again with `drop_pending_updates=true`. Open that link from the browser address bar only; never paste it in a chat (it contains the token).
- If the bot is silent: check `getWebhookInfo` (`last_error_message`), then Render logs. 401 = secret mismatch, 500 = bot crash, timeout = service asleep.
- A leaked token, key or password gets replaced immediately: BotFather `/revoke`, a new Groq key, a reset database password.
- Do not run `npm start` in the phone terminal; it has no env vars. Use `npm test` and `npm run build` there.

## 9. Each session, finish by telling the owner

1. What changed. 2. What passed or failed. 3. What to check by hand on the phone. 4. The exact commit command (one line, full path). Then update PROGRESS.md.
