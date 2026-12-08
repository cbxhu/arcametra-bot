import { InlineKeyboard, type Context } from 'grammy';
import { query } from './db.js';

type InviteRow = {
  code: string;
  role: string;
  created_by: bigint;
  expires_at: Date;
  used_by: bigint | null;
  used_at: Date | null;
};

type StaffRow = {
  telegram_id: bigint;
  role: string;
  name: string | null;
  active: boolean;
  created_at: Date;
};

const CODE_LENGTH = 16;

function randomCode(): string {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let code = '';
  for (let i = 0; i < CODE_LENGTH; i++) {
    code += chars[Math.floor(Math.random() * chars.length)];
  }
  return code;
}

export async function isAdmin(telegramId: bigint): Promise<boolean> {
  const rows = (await query(
    'SELECT role FROM staff WHERE telegram_id = $1 AND active = true',
    [telegramId]
  )) as StaffRow[];
  return rows.length > 0 && rows[0].role === 'admin';
}

export async function getRole(telegramId: bigint): Promise<string | null> {
  const rows = (await query(
    'SELECT role FROM staff WHERE telegram_id = $1 AND active = true',
    [telegramId]
  )) as StaffRow[];
  return rows.length > 0 ? rows[0].role : null;
}

export async function listStaff(): Promise<StaffRow[]> {
  return (await query(
    'SELECT telegram_id, role, name, active, created_at FROM staff ORDER BY created_at'
  )) as StaffRow[];
}

export async function createInvite(
  actorId: bigint,
  role: 'admin' | 'agent' | 'co-worker'
): Promise<{ code: string; role: string; link: string } | null> {
  if (!(await isAdmin(actorId))) return null;

  const code = randomCode();
  const expiresAt = new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString();

  await query(
    `INSERT INTO invites (code, role, created_by, expires_at)
     VALUES ($1, $2, $3, $4)`,
    [code, role, actorId, expiresAt]
  );

  const botUsername = process.env.BOT_USERNAME || 'detritech_connectsbot';
  return {
    code,
    role,
    link: `https://t.me/${botUsername}?start=inv_${code}`,
  };
}

export async function redeemInvite(
  code: string,
  userId: bigint
): Promise<{ role: string } | { error: string }> {
  const now = new Date().toISOString();
  const invite = (await query(
    'SELECT role, expires_at, used_by FROM invites WHERE code = $1',
    [code]
  )) as InviteRow[];

  if (invite.length === 0) return { error: 'Invite code not found.' };
  if (invite[0].used_by) return { error: 'Invite code already used.' };
  if (new Date(invite[0].expires_at) < new Date(now))
    return { error: 'Invite code expired.' };

  // Mark invite used first (single-use)
  await query(
    'UPDATE invites SET used_by = $1, used_at = NOW() WHERE code = $2',
    [userId, code]
  );

  // Insert staff row — role cannot be self-assigned; it comes only from the invite
  await query(
    `INSERT INTO staff (telegram_id, role, name, active)
     VALUES ($1, $2, 'Staff member', true)
     ON CONFLICT (telegram_id) DO NOTHING`,
    [userId, invite[0].role]
  );

  return { role: invite[0].role };
}

export async function revokeStaff(
  actorId: bigint,
  targetId: bigint
): Promise<{ ok: boolean; error?: string }> {
  if (!(await isAdmin(actorId))) {
    return { ok: false, error: 'Admin only.' };
  }
  await query('UPDATE staff SET active = false WHERE telegram_id = $1', [
    targetId,
  ]);
  return { ok: true };
}

export async function auditLog(
  actorId: bigint | null,
  action: string,
  target?: string
): Promise<void> {
  await query(
    'INSERT INTO audit_log (actor_id, action, target) VALUES ($1, $2, $3)',
    [actorId ?? null, action, target ?? null]
  );
}

/** Three inline buttons: Agent, Co-worker, Admin. One button per row. */
export function inviteKeyboard(): InlineKeyboard {
  return new InlineKeyboard()
    .text('Agent', 'invite:agent')
    .row()
    .text('Co-worker', 'invite:co-worker')
    .row()
    .text('Admin', 'invite:admin');
}

/** Create a single-use invite and send the link as a reply. */
export async function sendInviteLink(
  ctx: Context,
  actorId: bigint,
  role: 'admin' | 'agent' | 'co-worker'
): Promise<void> {
  const result = await createInvite(actorId, role);
  if (!result) {
    await ctx.reply('Failed to create invite.');
    return;
  }
  await auditLog(actorId, 'create_invite', `role=${result.role}`);
  await ctx.reply(
    `✅ Invite created for *${result.role}*:\n${result.link}\n\nSingle-use, expires in 24 hours.`,
    { parse_mode: 'Markdown' }
  );
}

/** Handles taps on the /invite role buttons, creating the invite and sending the link. */
export async function handleInviteCallback(ctx: Context): Promise<void> {
  await ctx.answerCallbackQuery();
  const actorId = BigInt(ctx.from!.id);
  if (!(await isAdmin(actorId))) {
    await ctx.reply('Admin only.');
    return;
  }
  const data = ctx.callbackQuery!.data!;
  const role = data.slice('invite:'.length) as
    | 'admin'
    | 'agent'
    | 'co-worker';
  await sendInviteLink(ctx, actorId, role);
}
