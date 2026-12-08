import { Bot, type Context, InlineKeyboard } from 'grammy';
import { getRole, listStaff } from './invites.js';
import { helpText, planText } from './plain.js';

const MENU_TEXT = '*Arcametra Main Menu*\nChoose an option:';

// One button per row, so the menu stays easy to tap on a phone.
// Staff (agent, co-worker, admin) also see Staff and Tickets.
export function mainKeyboard(isStaff: boolean): InlineKeyboard {
  const keyboard = new InlineKeyboard()
    .text('My Plan', 'menu:plan')
    .row()
    .text('Ask AI', 'menu:ai')
    .row()
    .text('Talk to an Agent', 'menu:agent')
    .row()
    .text('Help', 'menu:help');
  if (isStaff) {
    keyboard.row().text('Staff', 'menu:staff').text('Tickets', 'menu:tickets');
  }
  return keyboard;
}

/** Send (or edit, on a button tap) the main menu with the user's keyboard. */
export async function showMainMenu(ctx: Context): Promise<void> {
  const id = BigInt(ctx.from!.id);
  const role = await getRole(id);
  const keyboard = mainKeyboard(role !== null);
  const opts = { parse_mode: 'Markdown' as const, reply_markup: keyboard } as const;
  if (ctx.callbackQuery) {
    await ctx.answerCallbackQuery();
    await ctx.editMessageText(MENU_TEXT, opts);
  } else {
    await ctx.reply(MENU_TEXT, opts);
  }
}

interface MenuOptions {
  /** Step 5 will inject the real /agent handler here. */
  onAgent?: (ctx: Context) => Promise<void>;
}

/** Handles taps on the inline keyboard buttons, editing the same message. */
export async function onMenuCallback(
  ctx: Context,
  opts: MenuOptions = {}
): Promise<void> {
  await ctx.answerCallbackQuery();
  const data = ctx.callbackQuery!.data!;
  const action = data.slice('menu:'.length);
  const id = BigInt(ctx.from!.id);
  const role = await getRole(id);
  const isStaff = role !== null;
  const isAdmin = role === 'admin';
  const keyboard = mainKeyboard(isStaff);
  const optsBase = {
    parse_mode: 'Markdown' as const,
    reply_markup: keyboard,
  } as const;

  switch (action) {
    case 'plan': {
      const text = await planText(id);
      await ctx.editMessageText(`${text}`, optsBase);
      break;
    }
    case 'ai': {
      await ctx.editMessageText(
        'Type your question and I will ask the AI assistant for you.',
        optsBase
      );
      break;
    }
    case 'agent': {
      if (opts.onAgent) {
        await opts.onAgent(ctx);
        return;
      }
      // /agent doesn't exist yet (Step 5) — keep the button, be honest about it.
      await ctx.editMessageText(
        'Live agent chat is coming soon — use /support to reach help.',
        optsBase
      );
      break;
    }
    case 'help': {
      await ctx.editMessageText(helpText(), optsBase);
      break;
    }
    case 'staff': {
      if (!isAdmin) {
        await ctx.editMessageText(
          'The staff directory is admin only.',
          optsBase
        );
        break;
      }
      const rows = await listStaff();
      if (rows.length === 0) {
        await ctx.editMessageText('No staff members.', optsBase);
        break;
      }
      const lines = rows.map(
        (r) =>
          `• ${r.telegram_id} — ${r.role} — ${r.active ? 'active' : 'inactive'}`
      );
      await ctx.editMessageText(`*Staff:*\n${lines.join('\n')}`, optsBase);
      break;
    }
    case 'tickets': {
      await ctx.editMessageText(
        'The tickets view is coming soon — use /support.',
        optsBase
      );
      break;
    }
    default: {
      await showMainMenu(ctx);
    }
  }
}

/** Register `/menu` and the inline-keyboard button handlers on the bot. */
export function registerMenu(bot: Bot, opts: MenuOptions = {}): void {
  bot.command('menu', showMainMenu);
  bot.callbackQuery(/^menu:(.+)$/, (ctx) => onMenuCallback(ctx, opts));
}
