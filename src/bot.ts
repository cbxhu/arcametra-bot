import { Bot, Context } from 'grammy';
import {
  isAdmin,
  getRole,
  listStaff,
  redeemInvite,
  revokeStaff,
  auditLog,
  inviteKeyboard,
  sendInviteLink,
  handleInviteCallback,
} from './invites.js';
import { registerPlainCommands } from './plain.js';
import { registerAI } from './llm.js';
import { registerMenu, showMainMenu } from './menu.js';

export const bot = new Bot(process.env.TELEGRAM_BOT_TOKEN!);

function userId(ctx: Context): bigint {
  return BigInt(ctx.from!.id);
}

// ---- /start ----
bot.command('start', async (ctx) => {
  const id = userId(ctx);
  const payload = ctx.match; // text after /start

  if (payload && payload.startsWith('inv_')) {
    const code = payload.slice(4);
    const result = await redeemInvite(code, id);
    if ('error' in result) {
      await ctx.reply(result.error);
    } else {
      await auditLog(id, 'redeem_invite', `role=${result.role}`);
      await ctx.reply(
        `✅ You're registered as *${result.role}*. Use /whoami to check your role.`,
        { parse_mode: 'Markdown' }
      );
    }
  }

  const role = await getRole(id);
  const firstName = ctx.from?.first_name ?? 'there';
  if (role) {
    await ctx.reply(
      `Welcome back, *${firstName}* — you're registered as *${role}*.\nUse /help for commands.`,
      { parse_mode: 'Markdown' }
    );
  } else {
    await ctx.reply(
      `Welcome, *${firstName}*!\n\nI'm the Arcametra support bot.\n\n*Staff:* ask an admin for an invite link to join as agent or co-worker.\n*Max customers:* connect your Arcametra account on the Plans page, then use /start <token> to link.\n\nUse /help to see all commands.`,
      { parse_mode: 'Markdown' }
    );
  }

  await showMainMenu(ctx);
});

// ---- /whoami ----
bot.command('whoami', async (ctx) => {
  const id = userId(ctx);
  const role = await getRole(id);
  if (!role) {
    await ctx.reply('You are not registered as staff. Ask an admin for an invite.');
    return;
  }
  await ctx.reply(`Your role: *${role}*.`, { parse_mode: 'Markdown' });
});

// ---- /invite [role] (admin only) ----
bot.command('invite', async (ctx) => {
  const actorId = userId(ctx);
  if (!(await isAdmin(actorId))) {
    await ctx.reply('Admin only.');
    return;
  }

  const role = (ctx.match || '').trim() as
    | 'admin'
    | 'agent'
    | 'co-worker';

  if (role) {
    // Direct form: /invite <admin|agent|co-worker> — works as before.
    if (!['admin', 'agent', 'co-worker'].includes(role)) {
      await ctx.reply('Usage: /invite <admin|agent|co-worker>');
      return;
    }
    await sendInviteLink(ctx, actorId, role);
    return;
  }

  // No role: show friendly role buttons.
  await ctx.reply('Choose a role for the invite:', {
    reply_markup: inviteKeyboard(),
  });
});

// Invite role button taps: create the invite and send the link.
bot.callbackQuery(/^invite:(agent|co-worker|admin)$/, handleInviteCallback);

// ---- /revoke <telegram_id> (admin only) ----
bot.command('revoke', async (ctx) => {
  const actorId = userId(ctx);
  if (!(await isAdmin(actorId))) {
    await ctx.reply('Admin only.');
    return;
  }

  const targetId = BigInt((ctx.match || '').trim());
  if (!targetId) {
    await ctx.reply('Usage: /revoke <telegram_id>');
    return;
  }

  const result = await revokeStaff(actorId, targetId);
  if (!result.ok) {
    await ctx.reply(result.error!);
    return;
  }

  await auditLog(actorId, 'revoke_staff', String(targetId));
  await ctx.reply(`✅ Staff member ${targetId} deactivated.`);
});

// ---- /staff (admin only) ----
bot.command('staff', async (ctx) => {
  const actorId = userId(ctx);
  if (!(await isAdmin(actorId))) {
    await ctx.reply('Admin only.');
    return;
  }

  const rows = await listStaff();
  if (rows.length === 0) {
    await ctx.reply('No staff members.');
    return;
  }

  const lines = rows.map(
    (r) =>
      `• ${r.telegram_id} — ${r.role} — ${r.active ? 'active' : 'inactive'}`
  );
  await ctx.reply(`*Staff:*\n${lines.join('\n')}`, { parse_mode: 'Markdown' });
});

// Register plain database commands (/plan, /expiry, /support, /help), AI chat,
// and the inline-keyboard main menu (/start and /menu).
registerPlainCommands(bot);
registerAI(bot);
registerMenu(bot);

// Error handler
bot.catch((err) => {
  console.error('Bot error:', err);
});
