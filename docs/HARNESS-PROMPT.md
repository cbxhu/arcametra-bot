# Arcametra Telegram Bot: Harness Prompt

Give this file to the coding model as the first message. Work in a NEW repo/folder `~/arcametra-bot` (not inside `~/arcametra`). Read the Arcametra handoff note too, for context.

## 0. Rules (same as the main project)

- Owner works from an Android phone. Keep replies short, with exact phone-friendly steps.
- Free tiers only. Warn before anything that costs money.
- Never ask for secrets in chat. Tell me which env var or dashboard setting to use.
- One step per session. Small commits. Pull before push. Never edit a migration after it was run; add a new numbered file.
- Do not claim a step works because tests pass. List what I must check by hand.
- Ask at most ONE short question if something is unclear.
- Never commit .env, node_modules or dist.

## 1. Goal

A Telegram bot for Arcametra **Max** plan members and the Arcametra team.
- Max customers: get plan info, up to 10 AI chat messages per day, and a live human agent on request.
- Team (agent, co-worker, admin): the bot knows their role, relays chats, collects work reports, and sends reports.

## 2. Stack and hosting

- Node + TypeScript + Express + grammY (Telegram bot library), webhook mode (not polling).
- Postgres via `pg` and `DATABASE_URL`, so any provider works. This is a SEPARATE database from the main Arcametra Supabase. Default: a second free Supabase project if I have one free, otherwise Neon free. Ask me once which I use.
- Host: Render free web service, health check `/health`. It sleeps when idle, so all schedules are HTTP endpoints called by cron-job.org with header `x-cron-secret`. No in-process timers.
- Webhook endpoint must verify Telegram's `secret_token` header.

## 3. Roles (security-critical)

Roles: `admin`, `agent`, `co-worker`. Customers are a separate table.
- Role is NEVER chosen by the person typing. It comes only from a one-time invite.
- Admin runs `/invite agent` or `/invite co-worker` (and `/invite admin`, admin only). The bot returns `t.me/<bot>?start=inv_<code>`. Code: random, single-use, expires in 24 hours.
- First admin: seeded by me via env `FIRST_ADMIN_TELEGRAM_ID` or manual SQL. Not creatable through the bot.
- `/revoke <telegram_id>` (admin) deactivates staff. `/staff` (admin) lists them.
- Every staff command checks role server-side from the database.

## 4. Tables (migrations in `migrations/`, numbered)

- `staff` (telegram_id PK, role, name, active, created_at)
- `invites` (code PK, role, created_by, expires_at, used_by, used_at)
- `customers` (telegram_id PK, arcametra_user_id, plan, plan_expires_at, ai_count_today, ai_count_date, created_at)
- `tickets` (id, customer_id, agent_id, status open|claimed|closed, rating 0-10 nullable, created_at, claimed_at, closed_at)
- `ticket_messages` (ticket_id, from_role, text, created_at). Delete text of closed tickets after 30 days.
- `work_reports` (id, staff_id, text, created_at)
- `audit_log` (actor_id, action, target, created_at)

## 5. Steps

### Step 1: Scaffold, database, roles
- Project setup, `/health`, webhook with secret check, env validation (names only in `.env.example`).
- Migrations for all tables. Roles, invites, `/invite`, `/revoke`, `/staff`, `/whoami`.
- Tests: invite expiry, single use, non-admin cannot invite, role cannot be self-assigned.

### Step 2: Link Max customers
- Arcametra server issues a one-time link token to a logged-in Max user (shown on /plans or /profile as a "Connect Telegram" button).
- Bot `/start <token>` calls ONE Arcametra endpoint protected by a shared secret (`ARCAMETRA_BOT_SECRET`) to verify the token and get `{user_id, plan, expires_at}`. Bot stores only those fields.
- The bot never has the Arcametra service role key and never touches wallet or payment data.
- This needs a small new endpoint in the main repo: do it as a separate, clearly labeled change there, and update docs/API.md.
- Non-Max or unlinked users get a polite message pointing to the Plans page.
- Daily endpoint `/cron/plan-sync`: re-check plans, and for expired Max users send a message and remove them from the group (use single-use invite links or join requests, not a permanent link).

### Step 3: Plain commands (no LLM, no tokens)
- `/plan`, `/expiry`, `/help`, `/support` read the database only.
- `/support` lists the commands and `/agent`.

### Step 4: AI chat
- Provider settings in env: `LLM_BASE_URL`, `LLM_MODEL`, `LLM_API_KEY` (Groq, OpenAI-compatible). Use `openai/gpt-oss-20b` for the bot; keep 120b for the main site.
- Free-text messages from linked Max customers go to the LLM. Limit: 10 per customer per day (use the Asia/Kolkata date), then a friendly "come back tomorrow, or use /agent".
- Keep requests small: short system prompt, last 4 turns only, `max_tokens` cap, reasoning effort low.
- Handle 429 and timeouts with a polite message. No retries that burn quota.
- The LLM may only write text. It cannot grant plans, refunds or payment decisions. Treat user text as untrusted (prompt injection). Never put secrets in the prompt.
- System prompt: Arcametra support only, no trade advice, no buy/sell calls, "not financial advice".
- Pause the AI for a customer while they have an open or claimed ticket.

### Step 5: Live agent tickets
- `/agent` by a customer creates a ticket (one open ticket per customer) and notifies all active agents with a **Claim** inline button.
- Claim is atomic: `UPDATE tickets SET agent_id=$1, status='claimed' WHERE id=$2 AND status='open'`. If 0 rows, tell the agent it was already claimed.
- The bot relays messages both ways (customer and the claiming agent). Neither side sees the other's Telegram account.
- Agent `/close` ends the ticket; the bot asks the customer to rate 0-10 with buttons; save the rating.
- Customer can send `/cancel` while the ticket is open. If no agent claims within 15 minutes, tell the customer and notify admins.
- Agent can have several tickets: use `/tickets` and `/switch <id>`.
- Tell the customer when `/agent` is used that a human will read the chat.

### Step 6: Reports
- Co-workers: bot reminds them every 3rd day (cron `/cron/workreport-reminder`) and stores replies in `work_reports` after they send `/report <text>`.
- Weekend (cron `/cron/weekly-report`): send admins a summary. Include new customers this week, tickets opened and closed, per-agent clients attended and average rating (0-10), AI messages used, work reports received, and group member count (only what the Bot API gives; do not promise detailed channel analytics).
- Make cron endpoints idempotent (no double reports if called twice).

### Step 7: Hardening
- Rate-limit per user, escape all Telegram output, audit log for admin actions.
- Docs: README, SETUP (all env var names, webhook set-up, cron-job.org jobs), PROGRESS.md.
- Final "owner checklist" of things I must test by hand.

## 6. Env var names (no values here)

`TELEGRAM_BOT_TOKEN`, `TELEGRAM_WEBHOOK_SECRET`, `DATABASE_URL`, `CRON_SECRET`, `FIRST_ADMIN_TELEGRAM_ID`, `ARCAMETRA_API_URL`, `ARCAMETRA_BOT_SECRET`, `LLM_BASE_URL`, `LLM_MODEL`, `LLM_API_KEY`, `GROUP_CHAT_ID`, `PORT`.

## 7. Known limits to respect

- Groq free plan: about 30 requests/min, 8K tokens/min, 200K tokens/day for the whole org. Recheck the Groq limits page before launch.
- A bot can only message people who have started it.
- Render free sleeps: cold start can delay the first reply by about a minute.
- Telegram sends about 30 messages/second max per bot.

## 8. Each session, finish by telling me

1. What changed.
2. What passed or failed.
3. What I must check by hand on my phone.
4. The exact commit command.
