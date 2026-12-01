import crypto from 'crypto';
import type { NextFunction, Request, Response } from 'express';
import { db } from './db.ts';

let cachedDbSigningSecret: string | null = null;

function getSigningSecret(): string {
  const envSecret = process.env.SESSION_SECRET?.trim();
  if (envSecret && envSecret.length >= 16) {
    return envSecret;
  }
  if (cachedDbSigningSecret) {
    return cachedDbSigningSecret;
  }
  try {
    const row = db
      .prepare("SELECT setting_value FROM system_settings WHERE setting_key = 'session_signing_secret'")
      .get() as { setting_value: string } | undefined;
    if (row?.setting_value && row.setting_value.length >= 32) {
      cachedDbSigningSecret = row.setting_value;
      return cachedDbSigningSecret;
    }
    const generated = crypto.randomBytes(32).toString('hex');
    db.prepare(
      `INSERT INTO system_settings (setting_key, setting_value, updated_at)
       VALUES ('session_signing_secret', ?, datetime('now'))
       ON CONFLICT(setting_key) DO UPDATE SET setting_value = excluded.setting_value, updated_at = datetime('now')`
    ).run(generated);
    cachedDbSigningSecret = generated;
    return generated;
  } catch {
    cachedDbSigningSecret = crypto.randomBytes(32).toString('hex');
    return cachedDbSigningSecret;
  }
}

export type AppRole =
  | 'supreme_admin'
  | 'minister'
  | 'employee'
  | 'trainee'
  | 'admin_game'
  | 'merchant';

export function isEnglishFullName(name: string): boolean {
  return /^[A-Za-z][A-Za-z'\-]{1,}(?:\s+[A-Za-z][A-Za-z'\-]{1,})+$/.test(name.trim());
}

export function isValidNumericGameId(gameId: string): boolean {
  const trimmed = gameId.trim();
  if (!trimmed || trimmed === '001' || trimmed === '000' || trimmed === '0') return false;
  if (/^(GID-|Demo)/i.test(trimmed)) return false;
  return /^[1-9]\d{1,11}$/.test(trimmed);
}

export function hashPassword(password: string): string {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(password, salt, 64).toString('hex');
  return `${salt}:${derived}`;
}

export function verifyPassword(password: string, stored: string): boolean {
  const parts = stored.split(':');
  if (parts.length !== 2) return false;
  const [salt, originalHex] = parts;
  if (!salt || !originalHex) return false;
  try {
    const derived = crypto.scryptSync(password, salt, 64);
    const original = Buffer.from(originalHex, 'hex');
    if (derived.length !== original.length) return false;
    return crypto.timingSafeEqual(derived, original);
  } catch {
    return false;
  }
}

export function generateActivationCode(): string {
  const raw = crypto.randomBytes(4).toString('hex').toUpperCase();
  return `KSA1-${raw.slice(0, 4)}-${raw.slice(4, 8)}`;
}

export function hashActivationCode(code: string): string {
  const normalized = code.trim().toUpperCase();
  const salt = crypto.randomBytes(12).toString('hex');
  const derived = crypto.scryptSync(normalized, salt, 32).toString('hex');
  return `${salt}:${derived}`;
}

export function verifyActivationCode(code: string, stored: string): boolean {
  return verifyPassword(code.trim().toUpperCase(), stored);
}

export function timingSafeStringMatch(a: string, b: string): boolean {
  const bufA = Buffer.from(a, 'utf8');
  const bufB = Buffer.from(b, 'utf8');
  if (bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
}

export interface SessionPayload {
  uid: number;
  gid: string;
  role: AppRole;
  exp: number;
}

export function signSessionToken(payload: Omit<SessionPayload, 'exp'>): string {
  const fullPayload: SessionPayload = {
    ...payload,
    exp: Date.now() + 1000 * 60 * 60 * 12,
  };
  const encoded = Buffer.from(JSON.stringify(fullPayload), 'utf8').toString('base64url');
  const signature = crypto
    .createHmac('sha256', getSigningSecret())
    .update(encoded)
    .digest('base64url');
  return `${encoded}.${signature}`;
}

export function verifySessionToken(token: string): SessionPayload | null {
  const parts = token.split('.');
  if (parts.length !== 2) return null;
  const [encoded, signature] = parts;
  if (!encoded || !signature) return null;
  const expectedSig = crypto
    .createHmac('sha256', getSigningSecret())
    .update(encoded)
    .digest('base64url');
  if (!timingSafeStringMatch(signature, expectedSig)) return null;
  try {
    const parsed = JSON.parse(Buffer.from(encoded, 'base64url').toString('utf8')) as SessionPayload;
    if (!parsed.uid || !parsed.exp || parsed.exp < Date.now()) return null;
    return parsed;
  } catch {
    return null;
  }
}

export interface AuthenticatedUser {
  id: number;
  game_id: string;
  full_name: string;
  role: AppRole;
  title: string;
  ministry_id: number | null;
  ministry_slug: string | null;
  ministry_name: string | null;
  rank_level: number;
  rank_name: string | null;
  status: string;
  training_date: string | null;
  admin_notes: string;
  is_honored: number;
  honor_citation: string;
  is_blacklisted: number;
  service_hours: number;
  badge_tier: string;
  last_seen_at: string | null;
  is_preassigned: number;
  ministry_verified: 'unassigned' | 'pending' | 'approved' | 'rejected';
  pending_ministry_id: number | null;
  pending_ministry_name?: string | null;
  first_login_completed: number;
  parallel_title?: string;
  approval_status?: string;
  custom_seal_url?: string;
  custom_signature_url?: string;
}

export interface AuthedRequest extends Request {
  authUser?: AuthenticatedUser;
}

export function getUserById(uid: number): AuthenticatedUser | null {
  const row = db
    .prepare(
      `SELECT u.id, u.game_id, u.full_name, u.role, u.title, u.ministry_id,
              m.slug AS ministry_slug, m.name AS ministry_name,
              u.rank_level, r.rank_name,
              u.status, u.training_date, u.admin_notes, u.is_honored, u.honor_citation,
              u.is_blacklisted, u.service_hours, u.badge_tier,
              u.last_seen_at,
              u.is_preassigned, u.ministry_verified, u.pending_ministry_id,
              pm.name AS pending_ministry_name,
              u.first_login_completed,
              COALESCE(u.parallel_title, '') AS parallel_title,
              COALESCE(u.approval_status, 'موافق عليه') AS approval_status,
              COALESCE(u.custom_seal_url, '') AS custom_seal_url,
              COALESCE(u.custom_signature_url, '') AS custom_signature_url
       FROM users u
       LEFT JOIN ministries m ON m.id = u.ministry_id
       LEFT JOIN ministries pm ON pm.id = u.pending_ministry_id
       LEFT JOIN gov_ranks r ON r.rank_number = u.rank_level
       WHERE u.id = ?`
    )
    .get(uid) as AuthenticatedUser | undefined;
  return row ?? null;
}

export function logAudit(params: {
  actorName: string;
  actorGameId: string;
  actorRole: string;
  action: string;
  target: string;
  oldValue?: string;
  newValue?: string;
  reason?: string;
}) {
  db.prepare(
    `INSERT INTO audit_logs (actor_name, actor_game_id, actor_role, action, target, old_value, new_value, reason)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
  ).run(
    params.actorName,
    params.actorGameId,
    params.actorRole,
    params.action,
    params.target,
    params.oldValue ?? '',
    params.newValue ?? '',
    params.reason ?? ''
  );
}

export async function sendDiscordWebhook(title: string, description: string) {
  try {
    const setting = db
      .prepare("SELECT setting_value FROM system_settings WHERE setting_key = 'discord_webhook_url'")
      .get() as { setting_value: string } | undefined;
    const rawUrl = (setting?.setting_value || process.env.DISCORD_WEBHOOK_URL || '').trim();
    if (!rawUrl) return;
    const parsed = new URL(rawUrl);
    const allowedHosts = ['discord.com', 'discordapp.com', 'ptb.discord.com', 'canary.discord.com'];
    if (
      parsed.protocol !== 'https:' ||
      !allowedHosts.includes(parsed.hostname.toLowerCase()) ||
      !parsed.pathname.startsWith('/api/webhooks/')
    ) {
      return;
    }
    await fetch(parsed.toString(), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        embeds: [
          {
            title,
            description,
            color: 13938487,
            timestamp: new Date().toISOString(),
            footer: { text: 'البوابة الرقمية الرسمية لحكومة RP GRAND KSA1' },
          },
        ],
      }),
    });
  } catch {
    // non-blocking webhook
  }
}

export function requireAuth(req: AuthedRequest, res: Response, next: NextFunction) {
  const header = req.headers.authorization;
  if (!header || !header.startsWith('Bearer ')) {
    res.status(401).json({ error: 'يلزم تسجيل الدخول للوصول إلى هذا المورد.' });
    return;
  }
  const token = header.slice('Bearer '.length).trim();
  const payload = verifySessionToken(token);
  if (!payload) {
    res.status(401).json({ error: 'انتهت صلاحية الجلسة أو الرمز غير صالح.' });
    return;
  }
  if (payload.uid === -1 && payload.role === 'supreme_admin' && payload.gid === 'SYS-ADMIN-PORTAL') {
    req.authUser = {
      id: -1,
      game_id: 'SYS-ADMIN-PORTAL',
      full_name: 'Super Admin',
      role: 'supreme_admin',
      title: 'القيادة العليا السرية',
      ministry_id: null,
      ministry_slug: null,
      ministry_name: null,
      rank_level: 30,
      rank_name: 'Super Admin',
      status: 'active',
      training_date: null,
      admin_notes: '',
      is_honored: 0,
      honor_citation: '',
      is_blacklisted: 0,
      service_hours: 0,
      badge_tier: 'نخبة',
      last_seen_at: new Date().toISOString(),
      is_preassigned: 1,
      ministry_verified: 'approved',
      pending_ministry_id: null,
      pending_ministry_name: null,
      first_login_completed: 1,
    };
    next();
    return;
  }
  const user = getUserById(payload.uid);
  if (!user || user.status !== 'active') {
    res.status(403).json({ error: 'الحساب مجمد أو منتهي الخدمة إدارياً.' });
    return;
  }
  db.prepare("UPDATE users SET last_seen_at = datetime('now') WHERE id = ?").run(user.id);
  req.authUser = user;
  next();
}

export function requireVerifiedMinistry(req: AuthedRequest, res: Response, next: NextFunction) {
  const user = req.authUser;
  if (!user) {
    res.status(401).json({ error: 'غير مصرح.' });
    return;
  }
  if (user.role === 'supreme_admin' || user.role === 'admin_game' || user.role === 'merchant') {
    next();
    return;
  }
  if (user.ministry_verified !== 'approved' || !user.ministry_id) {
    res.status(403).json({
      error:
        user.ministry_verified === 'rejected'
          ? 'تم رفض ارتباطك بالوزارة المختارة — تتوقف صلاحياتك حتى تختار الوزارة الصحيحة وتتم الموافقة عليها.'
          : 'حسابك بانتظار تأكيد الارتباط بالوزارة والموافقة عليه قبل الدخول إلى البوابة.',
    });
    return;
  }
  next();
}

export function requireRoles(roles: AppRole[]) {
  return (req: AuthedRequest, res: Response, next: NextFunction) => {
    if (!req.authUser) {
      res.status(401).json({ error: 'غير مصرح.' });
      return;
    }
    if (!roles.includes(req.authUser.role)) {
      res.status(403).json({ error: 'ليست لديك الصلاحية الإدارية لتنفيذ هذا الإجراء.' });
      return;
    }
    next();
  };
}
