# Arcametra — bot facts

What this bot is
- Telegram bot for Arcametra Max plan members and the Arcametra team (agent, co-worker, admin).
- Max customers: plan info, up to 10 AI chat messages per day, and a live human agent on request (/agent).
- Team: the bot knows your role, relays chats, collects work reports, and sends reports.

Roles
- admin, agent, co-worker. A role comes ONLY from a one-time invite — never from what a person types.
- Admin runs /invite <agent|co-worker|admin> to create a single-use link that expires in 24 hours.
- Invite link: t.me/<bot>?start=inv_<code>. Only admins can create admin invites.
- The first admin is seeded from FIRST_ADMIN_TELEGRAM_ID, not through the bot.

Commands
- /start — welcome, or redeem an invite link (/start inv_<code>), then shows the main menu.
- /whoami — your staff role.
- /invite [role] — admin: create an invite; with no role, shows role buttons (Agent, Co-worker, Admin).
- /revoke <telegram_id> — admin: deactivate staff.
- /staff — admin: list all staff.
- /plan — your Arcametra plan (requires a linked Max account).
- /expiry — when your plan expires (requires a linked Max account).
- /support — help and live agent.
- /help — list all commands.
- /menu — main menu buttons: My Plan, Ask AI, Talk to an Agent, Help (plus Staff and Tickets for staff).

Linking a Max account (Step 2 — pending in the main Arcametra repo)
- On the Plans page, "Connect Telegram" issues a one-time link token.
- Use /start <token> to verify the token and link your account.
- Non-Max or unlinked users get a polite message pointing to the Plans page.

AI chat
- Registered staff/admins only (this build). Up to 10 AI messages per user per day (Asia/Kolkata date).
- After the daily limit: "Come back tomorrow, or use /agent."
- Non-staff users: "AI chat is for registered staff only."

Hosting and operations
- Webhook mode: Telegram posts to POST /webhook, verified with TELEGRAM_WEBHOOK_SECRET. Health check: /health.
- LLM: Groq, OpenAI-compatible (env LLM_BASE_URL, LLM_MODEL, LLM_API_KEY).

TODO
- The /workspace/arcametra main site (README, docs, pages, analysis rules) was not available in this workspace, so Arcametra web-app facts (login, Plans page, Analysis page, Screenshot Analysis, News) could not be verified here. Fill them in from the Arcametra repo when accessible. Do not invent prices, features, or promises.
