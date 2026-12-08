import { Bot, type Context } from 'grammy';
import { query } from './db.js';

export interface BotCommand {
  command: string;
  description: string;
}

// Commands that exist in this build. /help renders this list so it never
// advertises a command that is not implemented.
export const COMMANDS: BotCommand[] = [
  { command: 'start', description: 'welcome (or redeem an invite link)' },
  { command: 'whoami', description: 'your staff role' },
  { command: 'invite', description: 'admin: create a single-use invite link' },
  { command: 'revoke', description: 'admin: deactivate staff' },
  { command: 'staff', description: 'admin: list all staff' },
  { command: 'plan', description: 'your Arcametra plan' },
  { command: 'expiry', description: 'when your plan expires' },
  { command: 'support', description: 'help and live agent' },
  { command: 'help', description: 'list all commands' },
];

function listLines(): string {
  return COMMANDS.map((c) => `/${c.command} — ${c.description}`).join('\n');
}

export async function getCustomer(telegramId: bigint) {
  const rows = await query(
    'SELECT plan, plan_expires_at FROM customers WHERE telegram_id = $1',
    [telegramId]
  );
  if (rows.length === 0) return null;
  return rows[0] as { plan: string; plan_expires_at: Date };
}

// ---- /plan ----
export async function planText(telegramId: bigint): Promise<string> {
  const customer = await getCustomer(telegramId);
  if (!customer) {
    return (
      'You are not linked to a Max account. Connect your Arcametra account on the Plans page, then use /start <token>.'
    );
  }
  return `Your plan: *${customer.plan}*.`;
}

export async function planCommand(ctx: Context): Promise<void> {
  await ctx.reply(await planText(BigInt(ctx.from!.id)));
}

// ---- /expiry ----
export async function expiryText(telegramId: bigint): Promise<string> {
  const customer = await getCustomer(telegramId);
  if (!customer) {
    return (
      'You are not linked to a Max account. Connect your Arcametra account on the Plans page, then use /start <token>.'
    );
  }
  const expiry = customer.plan_expires_at
    ? new Date(customer.plan_expires_at).toLocaleDateString('en-IN', {
        timeZone: 'Asia/Kolkata',
      })
    : 'unknown';
  return `Your plan expires on: *${expiry}*.`;
}

export async function expiryCommand(ctx: Context): Promise<void> {
  await ctx.reply(await expiryText(BigInt(ctx.from!.id)));
}

// ---- /support ----
export function supportText(): string {
  return `*Arcametra support*\n\n${listLines()}\n\nTalk to a live human agent: /agent\n\nThis bot is not a financial adviser and gives no trade advice.`;
}

export async function supportCommand(ctx: Context): Promise<void> {
  await ctx.reply(supportText());
}

// ---- /help ----
export function helpText(): string {
  return `*Available commands:*\n${listLines()}`;
}

export async function helpCommand(ctx: Context): Promise<void> {
  await ctx.reply(helpText(), { parse_mode: 'Markdown' });
}

export function registerPlainCommands(bot: Bot): void {
  bot.command('plan', planCommand);
  bot.command('expiry', expiryCommand);
  bot.command('support', supportCommand);
  bot.command('help', helpCommand);
}
