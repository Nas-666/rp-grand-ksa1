process.env.DISABLE_HMR = 'true';
import express from 'express';
import crypto from 'crypto';
import path from 'path';
import fs from 'fs';
import dotenv from 'dotenv';
import { createServer as createViteServer } from 'vite';
import {
  APPROVED_CENSUS_ORGANIZATIONS,
  db,
  entityDocsDir,
  initDatabase,
  lawsPdfDir,
  OFFICIAL_LAW_CATEGORIES,
} from './server/db.ts';
import {
  type AppRole,
  type AuthedRequest,
  type AuthenticatedUser,
  generateActivationCode,
  getUserById,
  hashActivationCode,
  hashPassword,
  isEnglishFullName,
  isValidNumericGameId,
  logAudit,
  requireAuth,
  requireRoles,
  requireVerifiedMinistry,
  sendDiscordWebhook,
  signSessionToken,
  timingSafeStringMatch,
  verifyActivationCode,
  verifyPassword,
} from './server/auth.ts';
import {
  deriveSingleRankRole,
  deriveSpecialization,
  getEntityDocMeta,
  normalizeStatusCode,
  resolveBidirectionalRankTitle,
  STATUS_AR_MAP,
} from './server/rbac.ts';
import {
  type AppsScriptChangeHint,
  getAppsScriptStatus,
  getConfiguredAppsScriptUrl,
  getRecentSyncLogs,
  pullEmployeesFromAppsScript,
  pullEmployeesIfStale,
  pushDocumentToAppsScript,
  pushEmployeeToAppsScript,
  pushNewEmployeeToAppsScript,
  syncAllEmployeesToAppsScript,
  validateAppsScriptUrl,
} from './server/appsScript.ts';

import { deriveParallelTitle } from './src/utils/ministerPositions.ts';

dotenv.config();
initDatabase();

const app = express();
const PORT = 3000;

app.use(express.json({ limit: '16mb' }));

function cleanStr(val: unknown, maxLen = 500): string {
  if (typeof val !== 'string') return '';
  return val.trim().slice(0, maxLen);
}

function safeActorId(uid: number): number | null {
  return uid > 0 ? uid : null;
}

function makeTrackingCode(prefix: string): string {
  const num = crypto.randomInt(1000, 9999);
  const suffix = crypto.randomBytes(2).toString('hex').toUpperCase();
  return `${prefix}-2026-${num}${suffix}`;
}

function createNotification(userId: number, title: string, message: string) {
  if (!userId || userId <= 0) return;
  db.prepare('INSERT INTO notifications (user_id, title, message) VALUES (?, ?, ?)').run(
    userId,
    title,
    message
  );
}

function getSetting(key: string, fallback = ''): string {
  const row = db
    .prepare('SELECT setting_value FROM system_settings WHERE setting_key = ?')
    .get(key) as { setting_value: string } | undefined;
  return row?.setting_value ?? fallback;
}

function setSetting(key: string, val: string) {
  db.prepare(
    `INSERT INTO system_settings (setting_key, setting_value, updated_at)
     VALUES (?, ?, datetime('now'))
     ON CONFLICT(setting_key) DO UPDATE SET setting_value = excluded.setting_value, updated_at = datetime('now')`
  ).run(key, val);
}

function sanitizeSafeMediaUrl(raw: unknown): string {
  if (typeof raw !== 'string') return '';
  const trimmed = raw.trim();
  if (!trimmed) return '';
  if (trimmed.length > 2_000_000) return '';
  if (trimmed.startsWith('/assets/')) return trimmed.slice(0, 500);
  if (/^https?:\/\/[^\s<>"]+$/i.test(trimmed)) return trimmed.slice(0, 600);
  if (/^data:image\/(png|jpeg|jpg|webp|svg\+xml);base64,[A-Za-z0-9+/=]+$/.test(trimmed)) {
    return trimmed;
  }
  return '';
}

function recordEmployeeArchiveAndSyncCitizen(params: {
  gameId: string;
  fullName: string;
  actionType: 'added' | 'departed' | 'dismissed' | 'resigned' | 'promoted' | 'returned';
  ministryId?: number | null;
  ministryName?: string;
  rankLevel?: number | null;
  title?: string;
  reason?: string;
  recordedBy?: string;
  moveToCitizen?: boolean;
  moveToEmployee?: boolean;
}) {
  db.prepare(
    `INSERT INTO employee_archive (game_id, full_name, action_type, ministry_id, ministry_name, rank_level, title, reason, recorded_by, effective_date)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, date('now'))`
  ).run(
    params.gameId,
    params.fullName,
    params.actionType,
    params.ministryId ?? null,
    params.ministryName ?? '',
    params.rankLevel ?? null,
    params.title ?? '',
    params.reason ?? '',
    params.recordedBy ?? 'النظام'
  );

  if (params.moveToCitizen) {
    db.prepare(
      `INSERT INTO citizens (game_id, full_name, is_org_member, affiliation_type, organization_name, status, last_ministry_name, notes, updated_at)
       VALUES (?, ?, 'لا', 'مدني مستقل', 'بدون منظمة / مستقل', 'citizen', ?, ?, datetime('now'))
       ON CONFLICT(game_id) DO UPDATE SET
         full_name = excluded.full_name,
         is_org_member = 'لا',
         affiliation_type = 'مدني مستقل',
         organization_name = 'بدون منظمة / مستقل',
         status = 'citizen',
         last_ministry_name = COALESCE(NULLIF(excluded.last_ministry_name, ''), citizens.last_ministry_name),
         notes = excluded.notes,
         updated_at = datetime('now')`
    ).run(params.gameId, params.fullName, params.ministryName ?? '', params.reason ?? '');
  } else if (params.moveToEmployee) {
    db.prepare('DELETE FROM citizens WHERE game_id = ?').run(params.gameId);
  }

  // Succession: leader leaves -> deputy becomes acting; leader (re)appointed -> acting ends.
  if (params.ministryId) {
    const exitAction = ['departed', 'dismissed', 'resigned'].includes(params.actionType);
    if (exitAction && (params.rankLevel ?? 0) >= 26) {
      applyDeputySuccession(params.ministryId, params.gameId);
    } else if (!exitAction && (params.rankLevel ?? 0) >= 26) {
      endActingSuccession(params.ministryId, params.gameId);
    }
  }
}

const NO_DEPUTY_SLUGS = new Set(['royal-court', 'king-advisor', 'ombudsman']);

function applyDeputySuccession(ministryId: number, leaverGameId: string) {
  const min = db.prepare('SELECT slug, leader_title FROM ministries WHERE id = ?').get(ministryId) as
    | { slug: string; leader_title: string }
    | undefined;
  if (!min || NO_DEPUTY_SLUGS.has(min.slug)) return;
  const deputyRank = min.slug === 'government-cabinet' ? 27 : 25;
  const deputy = db
    .prepare(
      `SELECT id, full_name FROM users
       WHERE ministry_id = ? AND rank_level = ? AND status = 'active' AND game_id != ?
       ORDER BY id ASC LIMIT 1`
    )
    .get(ministryId, deputyRank, leaverGameId) as { id: number; full_name: string } | undefined;
  if (!deputy) return;
  const leaderTitle = deriveParallelTitle(min.slug, deputyRank + 1) || min.leader_title;
  db.prepare(
    `UPDATE users SET parallel_title = ?, admin_notes = 'ACTING_FOR:' || ? WHERE id = ?`
  ).run(`قائم بأعمال ${leaderTitle} (مؤقت)`, leaverGameId, deputy.id);
  db.prepare('UPDATE ministries SET leader_name = ? WHERE id = ?').run(deputy.full_name, ministryId);
}

function endActingSuccession(ministryId: number, newLeaderGameId: string) {
  const min = db.prepare('SELECT slug FROM ministries WHERE id = ?').get(ministryId) as { slug: string } | undefined;
  if (!min || NO_DEPUTY_SLUGS.has(min.slug)) return;
  const rows = db
    .prepare("SELECT id, rank_level FROM users WHERE ministry_id = ? AND admin_notes LIKE 'ACTING_FOR:%'")
    .all(ministryId) as Array<{ id: number; rank_level: number }>;
  for (const r of rows) {
    db.prepare("UPDATE users SET parallel_title = ?, admin_notes = '' WHERE id = ?").run(
      deriveParallelTitle(min.slug, r.rank_level),
      r.id
    );
  }
  const leader = db.prepare('SELECT full_name FROM users WHERE game_id = ?').get(newLeaderGameId) as
    | { full_name: string }
    | undefined;
  if (leader) db.prepare('UPDATE ministries SET leader_name = ? WHERE id = ?').run(leader.full_name, ministryId);
}

function applyPendingDailyUpdates(actorName: string): { appliedCount: number; errors: string[] } {
  const pending = db
    .prepare("SELECT * FROM daily_updates WHERE status = 'pending' ORDER BY id ASC")
    .all() as Array<{
    id: number;
    ministry_id: number | null;
    ministry_name: string;
    submitted_by_name: string;
    action_type: 'added' | 'departed' | 'dismissed' | 'resigned' | 'promoted';
    target_game_id: string;
    target_full_name: string;
    new_rank: number | null;
    new_title: string;
    notes: string;
  }>;

  if (pending.length === 0) return { appliedCount: 0, errors: [] };

  let appliedCount = 0;
  const errors: string[] = [];

  const tx = db.transaction(() => {
    for (const item of pending) {
      const existing = db
        .prepare(
          `SELECT u.id, u.game_id, u.full_name, u.status, u.rank_level, u.title, u.ministry_id, m.name AS ministry_name
           FROM users u
           LEFT JOIN ministries m ON m.id = u.ministry_id
           WHERE u.game_id = ?`
        )
        .get(item.target_game_id) as
        | {
            id: number;
            game_id: string;
            full_name: string;
            status: string;
            rank_level: number;
            title: string;
            ministry_id: number | null;
            ministry_name: string | null;
          }
        | undefined;

      if (item.action_type === 'added') {
        const resolved = resolveBidirectionalRankTitle({
          rankLevel: item.new_rank ?? 7,
          title: item.new_title || undefined,
          syncMode: item.new_rank ? 'by_rank' : 'by_title',
        });
        const nextRole = deriveSingleRankRole(resolved.rank_level);
        const wasNonActive = existing && existing.status !== 'active';

        if (existing) {
          db.prepare(
            `UPDATE users
             SET full_name = ?, role = ?, title = ?, rank_level = ?, ministry_id = COALESCE(?, ministry_id),
                 status = 'active', is_preassigned = 1, ministry_verified = 'approved'
             WHERE id = ?`
          ).run(item.target_full_name, nextRole, resolved.title, resolved.rank_level, item.ministry_id, existing.id);
        } else {
          db.prepare(
            `INSERT INTO users (game_id, full_name, role, title, ministry_id, rank_level, status, is_preassigned, ministry_verified, approval_status)
             VALUES (?, ?, ?, ?, ?, ?, 'active', 1, 'approved', 'موافق عليه')`
          ).run(item.target_game_id, item.target_full_name, nextRole, resolved.title, item.ministry_id, resolved.rank_level);
        }

        recordEmployeeArchiveAndSyncCitizen({
          gameId: item.target_game_id,
          fullName: item.target_full_name,
          actionType: wasNonActive ? 'returned' : 'added',
          ministryId: item.ministry_id,
          ministryName: item.ministry_name,
          rankLevel: resolved.rank_level,
          title: resolved.title,
          reason: item.notes || `اعتماد التحديث اليومي (${item.submitted_by_name})`,
          recordedBy: actorName,
          moveToEmployee: true,
        });
        appliedCount++;
      } else if (item.action_type === 'departed' || item.action_type === 'dismissed' || item.action_type === 'resigned') {
        const nextUserStatus = item.action_type === 'dismissed' ? 'dismissed' : item.action_type === 'resigned' ? 'resigned' : 'inactive';
        if (existing) {
          db.prepare(
            "UPDATE users SET status = ?, ministry_id = NULL, is_preassigned = 0, ministry_verified = 'unassigned' WHERE id = ?"
          ).run(nextUserStatus, existing.id);
        }
        recordEmployeeArchiveAndSyncCitizen({
          gameId: item.target_game_id,
          fullName: existing?.full_name || item.target_full_name,
          actionType: item.action_type,
          ministryId: item.ministry_id || existing?.ministry_id || null,
          ministryName: item.ministry_name || existing?.ministry_name || '',
          rankLevel: existing?.rank_level ?? null,
          title: existing?.title ?? '',
          reason: item.notes || `اعتماد التحديث اليومي (${item.submitted_by_name})`,
          recordedBy: actorName,
          moveToCitizen: true,
        });
        appliedCount++;
      } else if (item.action_type === 'promoted') {
        if (!existing) {
          errors.push(`لم يتم العثور على الموظف ${item.target_game_id} للترقية.`);
          db.prepare("UPDATE daily_updates SET status = 'rejected', applied_at = datetime('now') WHERE id = ?").run(item.id);
          continue;
        }
        const resolved = resolveBidirectionalRankTitle({
          rankLevel: item.new_rank ?? existing.rank_level,
          title: item.new_title || undefined,
          syncMode: item.new_rank ? 'by_rank' : 'by_title',
          currentRankLevel: existing.rank_level,
          currentTitle: existing.title,
        });
        const nextRole = deriveSingleRankRole(resolved.rank_level);
        db.prepare('UPDATE users SET rank_level = ?, title = ?, role = ?, status = \'active\' WHERE id = ?').run(
          resolved.rank_level,
          resolved.title,
          nextRole,
          existing.id
        );
        recordEmployeeArchiveAndSyncCitizen({
          gameId: item.target_game_id,
          fullName: existing.full_name,
          actionType: 'promoted',
          ministryId: item.ministry_id || existing.ministry_id,
          ministryName: item.ministry_name || existing.ministry_name || '',
          rankLevel: resolved.rank_level,
          title: resolved.title,
          reason: item.notes || `ترقية من التحديث اليومي (${item.submitted_by_name})`,
          recordedBy: actorName,
          moveToEmployee: true,
        });
        appliedCount++;
      }

      db.prepare("UPDATE daily_updates SET status = 'applied', applied_at = datetime('now') WHERE id = ?").run(item.id);
    }
  });

  tx();
  if (appliedCount > 0) {
    logAudit({
      actorName,
      actorGameId: 'HIDDEN',
      actorRole: 'supreme_admin',
      action: 'اعتماد التحديثات اليومية للوزارات',
      target: `${appliedCount} تحديث`,
      reason: 'تطبيق دفعة التحديث اليومي وتحديث الأرشيف والمواطنين',
    });
  }
  return { appliedCount, errors };
}

// ============================================================================
// PUBLIC CITIZEN PORTAL & VERIFICATION ENDPOINTS
// ============================================================================

app.get('/api/public/overview', async (_req, res) => {
  // Never block a public request on the external sheet (caused upstream request timeout).
  void pullEmployeesIfStale(60000).catch(() => undefined);
  const decrees = db
    .prepare(
      `SELECT id, decree_number, title, category, issuing_authority, summary, content,
              is_urgent, is_royal, is_valid, new_rank, new_title, published_at
       FROM decrees
       ORDER BY published_at DESC, id DESC`
    )
    .all();

  const lawsRaw = db
    .prepare(
      `SELECT id, code_number, title, category, version, summary, content,
              CASE WHEN review_stage IN ('مصادق عليه', 'رسمي - منشور في الجريدة') THEN 'رسمي - منشور في الجريدة' ELSE review_stage END AS review_stage,
              pdf_filename, pdf_stored_name, published_at
       FROM laws
       WHERE review_stage IN ('رسمي - منشور في الجريدة', 'مصادق عليه')
       ORDER BY id DESC`
    )
    .all() as Array<Record<string, unknown>>;

  const laws = lawsRaw.map(({ pdf_stored_name, ...rest }) => ({
    ...rest,
    has_pdf: Boolean(pdf_stored_name),
  }));

  const rawMinistries = db
    .prepare(
      `SELECT id, slug, name, category, leader_title, leader_name, COALESCE(icon_url, '') AS icon_url, description, accepting_trainees, display_order
       FROM ministries
       WHERE slug NOT LIKE 'org-%'
       ORDER BY display_order ASC, id ASC`
    )
    .all() as Array<{
    id: number;
    slug: string;
    name: string;
    category: string;
    leader_title: string;
    leader_name: string;
    icon_url: string;
    description: string;
    accepting_trainees: number;
    display_order: number;
  }>;

  const deputyRows = db
    .prepare(
      `SELECT ministry_id, full_name
       FROM users
       WHERE ministry_id IS NOT NULL AND status = 'active' AND rank_level IN (25, 27)
       ORDER BY rank_level DESC, id ASC`
    )
    .all() as Array<{ ministry_id: number; full_name: string }>;

  const deputyMap = new Map<number, string>();
  for (const d of deputyRows) {
    if (!deputyMap.has(d.ministry_id)) {
      deputyMap.set(d.ministry_id, d.full_name);
    }
  }

  const ministries = rawMinistries.map((m) => {
    if (NO_DEPUTY_SLUGS.has(m.slug)) return m; // no deputy field for King, Advisors, Ombudsman
    return { ...m, deputy_name: deputyMap.get(m.id) || '' };
  });

  const ranks = db
    .prepare('SELECT rank_number, rank_name, updated_at FROM gov_ranks ORDER BY rank_number ASC')
    .all();

  const honorRoll = db
    .prepare(
      `SELECT u.id, u.full_name, u.title, u.rank_level, r.rank_name, u.honor_citation,
              u.service_hours, u.badge_tier, m.name AS ministry_name, m.slug AS ministry_slug
       FROM users u
       LEFT JOIN ministries m ON m.id = u.ministry_id
       LEFT JOIN gov_ranks r ON r.rank_number = u.rank_level
       WHERE u.is_honored = 1 AND u.status = 'active'
       ORDER BY u.service_hours DESC, u.rank_level DESC, u.id ASC`
    )
    .all();

  const associations = db
    .prepare(
      `SELECT id, tracking_code, name, activity_type, founder_name, objectives,
              status, temp_receipt_no, final_receipt_no, created_at, updated_at
       FROM associations
       WHERE status IN ('temp_receipt', 'final_receipt')
       ORDER BY id DESC`
    )
    .all();

  const adminAnnouncements = db
    .prepare(
      `SELECT id, title, category, content, is_pinned, author_name, created_at
       FROM admin_announcements
       ORDER BY is_pinned DESC, id DESC`
    )
    .all();

  const customRequestTypes = db
    .prepare('SELECT id, code, label, target_portal, description FROM custom_request_types ORDER BY id ASC')
    .all();

  const censusCountRow = db.prepare('SELECT COUNT(*) as c FROM census_entries').get() as { c: number };

  res.json({
    decrees,
    laws,
    ministries,
    ranks,
    honorRoll,
    associations,
    adminAnnouncements,
    customRequestTypes,
    censusCount: censusCountRow?.c || 0,
    settings: {
      king_advisor_unlocked: getSetting('king_advisor_unlocked', '1') === '1',
      portal_banner_title: getSetting(
        'portal_banner_title',
        'البوابة الرقمية الرسمية لحكومة RP GRAND KSA1'
      ),
      hero_building_image: getSetting('hero_building_image', ''),
    },
  });
});

// Serve Uploaded Real PDF Law File
app.get('/api/public/laws/:id/pdf', (req, res) => {
  const id = Number(req.params.id);
  if (!Number.isInteger(id)) {
    res.status(400).json({ error: 'معرف القانون غير صالح.' });
    return;
  }
  const law = db
    .prepare(
      "SELECT title, pdf_filename, pdf_stored_name FROM laws WHERE id = ? AND review_stage IN ('رسمي - منشور في الجريدة', 'مصادق عليه')"
    )
    .get(id) as { title: string; pdf_filename: string; pdf_stored_name: string } | undefined;

  if (!law || !law.pdf_stored_name) {
    res.status(404).json({ error: 'ملف PDF غير متاح لهذا القانون.' });
    return;
  }

  const safeBase = path.basename(law.pdf_stored_name);
  const resolved = path.resolve(lawsPdfDir, safeBase);
  if (!resolved.startsWith(lawsPdfDir + path.sep) || !fs.existsSync(resolved)) {
    res.status(404).json({ error: 'الملف غير موجود على الخادم.' });
    return;
  }

  const downloadName = law.pdf_filename || `${law.title}.pdf`;
  res.setHeader('Content-Type', 'application/pdf');
  res.setHeader(
    'Content-Disposition',
    `inline; filename="law-${id}.pdf"; filename*=UTF-8''${encodeURIComponent(downloadName)}`
  );
  res.sendFile(resolved);
});

// Document Verification (Citizen Portal)
app.get('/api/public/verify-document', (req, res) => {
  const code = cleanStr(req.query.code, 60).toUpperCase();
  if (!code) {
    res.status(400).json({ error: 'يرجى إدخال رقم القرار أو رقم الوصل للتحقق.' });
    return;
  }

  const decree = db
    .prepare(
      `SELECT decree_number, title, category, issuing_authority, is_valid, published_at
       FROM decrees WHERE UPPER(decree_number) = ?`
    )
    .get(code) as
    | {
        decree_number: string;
        title: string;
        category: string;
        issuing_authority: string;
        is_valid: number;
        published_at: string;
      }
    | undefined;

  if (decree) {
    res.json({
      found: true,
      valid: decree.is_valid === 1,
      statusLabel: decree.is_valid === 1 ? 'وثيقة سارية ومعتمدة' : 'وثيقة موقوفة / ملغاة',
      docType: decree.category,
      code: decree.decree_number,
      title: decree.title,
      issuedBy: decree.issuing_authority,
      issuedAt: decree.published_at,
    });
    return;
  }

  const assoc = db
    .prepare(
      `SELECT tracking_code, name, status, temp_receipt_no, final_receipt_no, updated_at
       FROM associations
       WHERE UPPER(tracking_code) = ? OR UPPER(temp_receipt_no) = ? OR UPPER(final_receipt_no) = ?`
    )
    .get(code, code, code) as
    | {
        tracking_code: string;
        name: string;
        status: string;
        temp_receipt_no: string;
        final_receipt_no: string;
        updated_at: string;
      }
    | undefined;

  if (assoc) {
    const isRejected = assoc.status === 'rejected';
    res.json({
      found: true,
      valid: !isRejected && (assoc.status === 'temp_receipt' || assoc.status === 'final_receipt'),
      statusLabel: isRejected
        ? 'طلب مرفوض / غير ساري'
        : assoc.status === 'final_receipt'
        ? 'وصل نهائي ساري ومعتمد'
        : assoc.status === 'temp_receipt'
        ? 'وصل مؤقت ساري'
        : 'ملف قيد المراجعة (لم يصدر الوصل بعد)',
      docType: 'وصل جمعية مدنية',
      code,
      title: assoc.name,
      issuedBy: 'رئاسة الحكومة ومؤسسة وسيط المملكة',
      issuedAt: assoc.updated_at,
    });
    return;
  }

  const law = db
    .prepare(
      `SELECT code_number, title, category, review_stage, published_at
       FROM laws WHERE UPPER(code_number) = ?`
    )
    .get(code) as
    | {
        code_number: string;
        title: string;
        category: string;
        review_stage: string;
        published_at: string;
      }
    | undefined;

  if (law) {
    const isOfficialGazette = ['رسمي - منشور في الجريدة', 'مصادق عليه'].includes(law.review_stage);
    res.json({
      found: true,
      valid: isOfficialGazette,
      statusLabel: isOfficialGazette
        ? 'قانون رسمي - منشور في الجريدة'
        : 'بانتظار الاعتماد الرسمي للنشر في الجريدة',
      docType: 'وثيقة تشريعية',
      code: law.code_number,
      title: law.title,
      issuedBy: 'المكتبة التشريعية لحكومة RP GRAND KSA1',
      issuedAt: law.published_at,
    });
    return;
  }

  const entityDoc = db
    .prepare(
      `SELECT serial_number, title, doc_type, entity_name, created_at
       FROM entity_documents
       WHERE UPPER(serial_number) = ?`
    )
    .get(code) as
    | {
        serial_number: string;
        title: string;
        doc_type: string;
        entity_name: string;
        created_at: string;
      }
    | undefined;

  if (entityDoc) {
    res.json({
      found: true,
      valid: true,
      statusLabel: 'مستند جهوي رسمي مسجل وموثق برقم تسلسلي',
      docType: entityDoc.doc_type,
      code: entityDoc.serial_number,
      title: entityDoc.title,
      issuedBy: entityDoc.entity_name,
      issuedAt: entityDoc.created_at,
    });
    return;
  }

  res.json({
    found: false,
    valid: false,
    statusLabel: 'وثيقة غير مسجلة في السجل الرسمي أو مزورة',
    code,
  });
});

// Associations Public Submission (Routes to Prime Minister FIRST, then Ombudsman)
app.post('/api/public/associations', (req, res) => {
  const name = cleanStr(req.body?.name, 140);
  const activity_type = cleanStr(req.body?.activity_type, 120);
  const founder_name = cleanStr(req.body?.founder_name, 100);
  const founder_game_id = cleanStr(req.body?.founder_game_id, 30);
  const objectives = cleanStr(req.body?.objectives, 1200);

  if (!name || !activity_type || !founder_name || !founder_game_id || !objectives) {
    res.status(400).json({ error: 'يرجى استيفاء جميع الحقول المطلوبة لتقديم طلب تأسيس الجمعية.' });
    return;
  }

  const tracking_code = makeTrackingCode('ASS');
  const info = db
    .prepare(
      `INSERT INTO associations (tracking_code, name, activity_type, founder_name, founder_game_id, objectives, status)
       VALUES (?, ?, ?, ?, ?, ?, 'pending_pm')`
    )
    .run(tracking_code, name, activity_type, founder_name, founder_game_id, objectives);

  const created = db
    .prepare(
      `SELECT id, tracking_code, name, activity_type, founder_name, objectives,
              status, temp_receipt_no, final_receipt_no, admin_note, created_at, updated_at
       FROM associations WHERE id = ?`
    )
    .get(Number(info.lastInsertRowid));

  res.status(201).json({ association: created });
});

app.get('/api/public/associations/track', (req, res) => {
  const code = cleanStr(req.query.code, 40).toUpperCase();
  if (!code) {
    res.status(400).json({ error: 'يرجى إدخال رمز تتبع طلب الجمعية.' });
    return;
  }
  const row = db
    .prepare(
      `SELECT id, tracking_code, name, activity_type, founder_name, objectives,
              status, temp_receipt_no, final_receipt_no, admin_note, created_at, updated_at
       FROM associations WHERE UPPER(tracking_code) = ?`
    )
    .get(code);

  if (!row) {
    res.status(404).json({ error: 'لم يتم العثور على طلب جمعية بهذا الرمز.' });
    return;
  }
  res.json({ association: row });
});

// Unified Citizen Request Submission with Smart Auto-Routing & Pseudonym Support
app.post('/api/public/suggestions', (req, res) => {
  const rawType = cleanStr(req.body?.type, 40);
  const type = ['suggestion', 'grievance', 'complaint'].includes(rawType) ? rawType : 'suggestion';
  const is_anonymous = req.body?.is_anonymous ? 1 : 0;
  const pseudonym = cleanStr(req.body?.pseudonym, 80);
  const citizen_name = cleanStr(req.body?.citizen_name, 100) || (is_anonymous ? pseudonym || 'مواطن (سري)' : '');
  const citizen_game_id = cleanStr(req.body?.citizen_game_id, 30) || (is_anonymous ? 'HIDDEN' : '');
  const topic = cleanStr(req.body?.topic, 80);
  const explicitTarget = cleanStr(req.body?.target_entity, 120);
  const subject = cleanStr(req.body?.subject, 160);
  const details = cleanStr(req.body?.details, 2000);

  if (!subject || !details || (!is_anonymous && (!citizen_name || !citizen_game_id))) {
    res.status(400).json({ error: 'يرجى تعبئة البيانات المطلوبة للموضوع والتفاصيل.' });
    return;
  }

  // Strict Routing Engine:
  // 1. Grievance ('تظلم') -> DIRECT to مؤسسة وسيط المملكة والحكامة الإدارية (NO Police)
  // 2. Complaint ('شكوى') & Suggestion ('مقترح') -> FIRST to الشرطة (citizen does not pick Ombudsman)
  let target_entity = 'الشرطة';
  let routed_portal = 'police';
  const police_forward_target = '';

  if (type === 'grievance') {
    target_entity = 'مؤسسة وسيط المملكة والحكامة الإدارية';
    routed_portal = 'ombudsman';
  } else if (type === 'complaint') {
    target_entity = 'الشرطة';
    routed_portal = 'police';
  } else {
    if (topic === 'ثقافي' || explicitTarget.includes('الثقافة')) {
      target_entity = 'وزارة الثقافة والإعلام';
      routed_portal = 'ministry-culture';
    } else if (topic === 'اقتصادي' || topic === 'الأسعار' || explicitTarget.includes('المالية')) {
      target_entity = 'وزارة المالية والاقتصاد';
      routed_portal = 'ministry-finance';
    } else if (topic === 'أمني' || topic === 'إداري عام' || !topic) {
      target_entity = 'الشرطة';
      routed_portal = 'police';
    } else {
      target_entity = 'الشرطة';
      routed_portal = 'police';
    }
  }

  const prefix = type === 'grievance' ? 'GRV' : type === 'complaint' ? 'POL' : 'SUG';
  const tracking_code = makeTrackingCode(prefix);

  const info = db
    .prepare(
      `INSERT INTO suggestions (tracking_code, type, citizen_name, citizen_game_id, target_entity, subject, details, status, is_anonymous, pseudonym, routed_portal, police_forward_target)
       VALUES (?, ?, ?, ?, ?, ?, ?, 'received', ?, ?, ?, ?)`
    )
    .run(
      tracking_code,
      type,
      citizen_name,
      citizen_game_id,
      target_entity,
      subject,
      details,
      is_anonymous,
      pseudonym,
      routed_portal,
      police_forward_target
    );

  const created = db
    .prepare(
      `SELECT id, tracking_code, type, target_entity, subject, details, status, official_response, routed_portal, is_anonymous, police_forward_target, created_at
       FROM suggestions WHERE id = ?`
    )
    .get(Number(info.lastInsertRowid));

  res.status(201).json({ suggestion: created });
});

app.get('/api/public/suggestions/track', (req, res) => {
  const code = cleanStr(req.query.code, 40).toUpperCase();
  if (!code) {
    res.status(400).json({ error: 'يرجى إدخال رقم التتبع.' });
    return;
  }
  const row = db
    .prepare(
      `SELECT id, tracking_code, type, target_entity, subject, details,
              status, official_response, routed_portal, is_anonymous, pseudonym, police_forward_target, created_at, updated_at
       FROM suggestions WHERE UPPER(tracking_code) = ?`
    )
    .get(code);

  if (!row) {
    res.status(404).json({ error: 'لم يتم العثور على طلب بهذا الرقم.' });
    return;
  }
  res.json({ suggestion: row });
});

// ============================================================================
// PUBLIC FAMILY-NAMED POLITICAL PARTIES & ELECTIONS
// ============================================================================

app.get('/api/public/family-parties', (_req, res) => {
  const parties = db
    .prepare(
      `SELECT id, tracking_code, family_name, party_name, leader_name, member_count,
              program, logo_url, status, status_label, created_at, updated_at
       FROM family_parties
       WHERE status = 'approved'
       ORDER BY id DESC`
    )
    .all();
  res.json({ parties });
});

app.post('/api/public/family-parties', (req, res) => {
  const is_family_head = Boolean(req.body?.is_family_head);
  const family_name = cleanStr(req.body?.family_name, 100);
  const party_name = cleanStr(req.body?.party_name, 120);
  const leader_name = cleanStr(req.body?.leader_name, 100);
  const leader_game_id = cleanStr(req.body?.leader_game_id, 30);
  const member_count = Math.floor(Number(req.body?.member_count) || 0);
  const program = cleanStr(req.body?.program, 2500);
  const logo_url = req.body?.logo_url ? sanitizeSafeMediaUrl(req.body.logo_url) : '';

  if (!is_family_head) {
    res.status(403).json({
      error: 'تم رفض الطلب: تأسيس حزب باسم العائلة محصور برئيس / قائد / صاحب العائلة فقط.',
    });
    return;
  }
  if (!family_name || !party_name || !leader_name || !leader_game_id || !program) {
    res.status(400).json({ error: 'يرجى استيفاء جميع الحقول الإلزامية لتأسيس الحزب.' });
    return;
  }
  if (!isEnglishFullName(leader_name)) {
    res.status(400).json({
      error: 'يجب كتابة اسم رئيس العائلة بالإنجليزية فقط (مثال: MarcoVito AQ) دون ترجمة عربية.',
    });
    return;
  }
  if (!isValidNumericGameId(leader_game_id)) {
    res.status(400).json({ error: 'رقم الهوية (Game ID) يجب أن يكون رقماً صحيحاً فقط.' });
    return;
  }
  if (member_count < 5) {
    res.status(400).json({
      error: 'تم رفض الطلب: عدد أعضاء العائلة غير كافٍ لتأسيس حزب (الحد الأدنى المطلوب 5 أعضاء).',
    });
    return;
  }

  const dupFamily = db
    .prepare(
      "SELECT id FROM family_parties WHERE LOWER(TRIM(family_name)) = LOWER(?) AND status != 'rejected'"
    )
    .get(family_name);
  if (dupFamily) {
    res.status(409).json({
      error: 'تم رفض الطلب: اسم العائلة مستخدم مسبقاً في حزب أو طلب تأسيس قائم.',
    });
    return;
  }

  const dupParty = db
    .prepare(
      "SELECT id FROM family_parties WHERE LOWER(TRIM(party_name)) = LOWER(?) AND status != 'rejected'"
    )
    .get(party_name);
  if (dupParty) {
    res.status(409).json({ error: 'تم رفض الطلب: اسم الحزب مستخدم مسبقاً.' });
    return;
  }

  const tracking_code = makeTrackingCode('PTY');
  const info = db
    .prepare(
      `INSERT INTO family_parties
         (tracking_code, family_name, party_name, leader_name, leader_game_id, is_family_head, member_count, program, logo_url, status, status_label)
       VALUES (?, ?, ?, ?, ?, 1, ?, ?, ?, 'pending_king', 'بانتظار مراجعة الملك')`
    )
    .run(tracking_code, family_name, party_name, leader_name, leader_game_id, member_count, program, logo_url);

  const created = db
    .prepare(
      `SELECT id, tracking_code, family_name, party_name, leader_name, member_count, program, logo_url, status, status_label, created_at, updated_at
       FROM family_parties WHERE id = ?`
    )
    .get(Number(info.lastInsertRowid));

  res.status(201).json({ party: created });
});

app.get('/api/public/family-parties/track', (req, res) => {
  const code = cleanStr(req.query.code, 40).toUpperCase();
  if (!code) {
    res.status(400).json({ error: 'يرجى إدخال رمز تتبع طلب الحزب.' });
    return;
  }
  const row = db
    .prepare(
      `SELECT id, tracking_code, family_name, party_name, leader_name, member_count, program, logo_url,
              status, status_label, rejection_reason, created_at, updated_at
       FROM family_parties WHERE UPPER(tracking_code) = ?`
    )
    .get(code);
  if (!row) {
    res.status(404).json({ error: 'لم يتم العثور على طلب حزب بهذا الرمز.' });
    return;
  }
  res.json({ party: row });
});

app.put('/api/public/family-parties/:id', (req, res) => {
  const id = Number(req.params.id);
  const tracking_code = cleanStr(req.body?.tracking_code, 40).toUpperCase();
  const leader_game_id = cleanStr(req.body?.leader_game_id, 30);
  const is_family_head = Boolean(req.body?.is_family_head);
  const family_name = cleanStr(req.body?.family_name, 100);
  const party_name = cleanStr(req.body?.party_name, 120);
  const leader_name = cleanStr(req.body?.leader_name, 100);
  const member_count = Math.floor(Number(req.body?.member_count) || 0);
  const program = cleanStr(req.body?.program, 2500);
  const logo_url = req.body?.logo_url ? sanitizeSafeMediaUrl(req.body.logo_url) : '';

  const existing = db.prepare('SELECT * FROM family_parties WHERE id = ?').get(id) as
    | { id: number; tracking_code: string; leader_game_id: string; status: string }
    | undefined;

  if (!existing) {
    res.status(404).json({ error: 'الطلب غير موجود.' });
    return;
  }
  if (
    existing.tracking_code.toUpperCase() !== tracking_code ||
    existing.leader_game_id !== leader_game_id
  ) {
    res.status(403).json({ error: 'رمز التتبع أو رقم Game ID لا يطابق مقدم الطلب الأصلي.' });
    return;
  }
  if (existing.status !== 'rejected') {
    res.status(400).json({ error: 'يمكن تعديل وإعادة إرسال الطلبات المرفوضة فقط.' });
    return;
  }
  if (!is_family_head || !family_name || !party_name || !program) {
    res.status(400).json({ error: 'يرجى استيفاء جميع البيانات المطلوبة.' });
    return;
  }
  if (!isEnglishFullName(leader_name)) {
    res.status(400).json({ error: 'يجب كتابة اسم رئيس العائلة بالإنجليزية فقط.' });
    return;
  }
  if (member_count < 5) {
    res.status(400).json({ error: 'الحد الأدنى لعدد أعضاء العائلة لتأسيس حزب هو 5 أعضاء.' });
    return;
  }

  const dupFamily = db
    .prepare(
      "SELECT id FROM family_parties WHERE LOWER(TRIM(family_name)) = LOWER(?) AND id != ? AND status != 'rejected'"
    )
    .get(family_name, id);
  if (dupFamily) {
    res.status(409).json({ error: 'اسم العائلة مستخدم مسبقاً.' });
    return;
  }

  db.prepare(
    `UPDATE family_parties
     SET family_name = ?, party_name = ?, leader_name = ?, member_count = ?, program = ?, logo_url = ?,
         status = 'pending_king', status_label = 'بانتظار مراجعة الملك', rejection_reason = '', updated_at = datetime('now')
     WHERE id = ?`
  ).run(family_name, party_name, leader_name, member_count, program, logo_url, id);

  const updated = db
    .prepare(
      `SELECT id, tracking_code, family_name, party_name, leader_name, member_count, program, logo_url,
              status, status_label, rejection_reason, created_at, updated_at
       FROM family_parties WHERE id = ?`
    )
    .get(id);

  res.json({ party: updated });
});

// ============================================================================
// PUBLIC & MERCHANT MARKET SPACE ENDPOINTS
// ============================================================================

app.get('/api/public/market', (_req, res) => {
  const categories = db.prepare('SELECT * FROM market_categories ORDER BY id ASC').all();
  const products = db
    .prepare(
      `SELECT p.*, c.name AS category_name, c.max_margin_percent
       FROM market_products p
       JOIN market_categories c ON c.id = p.category_id
       ORDER BY p.category_id ASC, p.id ASC`
    )
    .all();

  // Privacy: Public market hides raw Game IDs of merchants
  const merchants = db
    .prepare(
      `SELECT id, owner_name, store_name, products_summary, status, violations_count, compliance_note, created_at
       FROM merchants
       ORDER BY id DESC`
    )
    .all();

  const news = db.prepare('SELECT * FROM market_news ORDER BY id DESC LIMIT 20').all();
  const todayDate = new Date().toISOString().slice(0, 10);

  res.json({ categories, products, merchants, news, priceDate: todayDate });
});

app.post('/api/public/market/requests', (req, res) => {
  const request_kind = cleanStr(req.body?.request_kind, 40);
  if (!['store_registration', 'violation_report'].includes(request_kind)) {
    res.status(400).json({ error: 'تحديد الأسعار حصري لوزارة المالية والاقتصاد؛ يمكن للتجار تسجيل المتاجر أو التبليغ فقط.' });
    return;
  }
  const requester_name = cleanStr(req.body?.requester_name, 100);
  const requester_game_id = cleanStr(req.body?.requester_game_id, 30);
  const store_name = cleanStr(req.body?.store_name, 120);
  const product_name = cleanStr(req.body?.product_name, 120);
  const proposed_price = Number(req.body?.proposed_price) || 0;
  const details = cleanStr(req.body?.details, 1000);

  if (!requester_name || !requester_game_id || !details) {
    res.status(400).json({ error: 'يرجى استيفاء الاسم ورقم الهوية والتفاصيل.' });
    return;
  }
  if (!isValidNumericGameId(requester_game_id)) {
    res.status(400).json({ error: 'رقم الهوية يجب أن يكون رقماً صحيحاً بدون حروف أو بادئات وهمية.' });
    return;
  }

  const info = db
    .prepare(
      `INSERT INTO market_requests (request_kind, requester_name, requester_game_id, store_name, product_name, proposed_price, details)
       VALUES (?, ?, ?, ?, ?, ?, ?)`
    )
    .run(request_kind, requester_name, requester_game_id, store_name, product_name, proposed_price, details);

  res.status(201).json({ id: Number(info.lastInsertRowid), ok: true });
});

app.get('/api/public/census', (_req, res) => {
  const row = db.prepare('SELECT COUNT(*) as c FROM census_entries').get() as { c: number };
  res.json({ count: row?.c || 0, approvedOrganizations: APPROVED_CENSUS_ORGANIZATIONS });
});

app.post('/api/public/census', (req, res) => {
  const full_name = cleanStr(req.body?.full_name, 100);
  const game_id = cleanStr(req.body?.game_id, 30);
  const ageNum = Number(req.body?.age);
  const is_org_member = req.body?.is_org_member === 'نعم' ? 'نعم' : 'لا';
  const rawAff = cleanStr(req.body?.affiliation_type, 40);
  const affiliation_type = ['حكومي', 'إجرامي', 'مدني مستقل'].includes(rawAff) ? rawAff : 'مدني مستقل';
  const rawOrg = cleanStr(req.body?.organization_name || req.body?.occupation, 120);
  const organization_name = (APPROVED_CENSUS_ORGANIZATIONS as readonly string[]).includes(rawOrg)
    ? rawOrg
    : '';

  if (!full_name || !isEnglishFullName(full_name)) {
    res.status(400).json({ error: 'يرجى كتابة الاسم الكامل بالإنجليزية بصيغة FirstName LastName مثال: Nasser Nasfar.' });
    return;
  }
  if (!isValidNumericGameId(game_id)) {
    res.status(400).json({ error: 'رقم الهوية (ID) يجب أن يكون رقماً صحيحاً وحقيقياً داخل اللعبة.' });
    return;
  }
  if (!Number.isInteger(ageNum) || ageNum < 15 || ageNum > 100) {
    res.status(400).json({ error: 'يرجى إدخال عمر صحيح بين 15 و 100 سنة.' });
    return;
  }
  if (!organization_name) {
    res.status(400).json({ error: 'يرجى اختيار المنظمة من القائمة المعتمدة فقط.' });
    return;
  }

  db.prepare(
    `INSERT INTO census_entries (full_name, game_id, occupation, age, is_org_member, affiliation_type, organization_name)
     VALUES (?, ?, ?, ?, ?, ?, ?)
     ON CONFLICT(game_id) DO UPDATE SET
       full_name = excluded.full_name,
       occupation = excluded.occupation,
       age = excluded.age,
       is_org_member = excluded.is_org_member,
       affiliation_type = excluded.affiliation_type,
       organization_name = excluded.organization_name`
  ).run(full_name, game_id, organization_name, ageNum, is_org_member, affiliation_type, organization_name);

  // Sync into citizens table if not currently an active government employee
  const activeEmp = db
    .prepare("SELECT id FROM users WHERE game_id = ? AND status = 'active'")
    .get(game_id);
  if (!activeEmp) {
    db.prepare(
      `INSERT INTO citizens (game_id, full_name, age, is_org_member, affiliation_type, organization_name, status, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, 'citizen', datetime('now'))
       ON CONFLICT(game_id) DO UPDATE SET
         full_name = excluded.full_name,
         age = excluded.age,
         is_org_member = excluded.is_org_member,
         affiliation_type = excluded.affiliation_type,
         organization_name = excluded.organization_name,
         updated_at = datetime('now')`
    ).run(game_id, full_name, ageNum, is_org_member, affiliation_type, organization_name);
  }

  const row = db.prepare('SELECT COUNT(*) as c FROM census_entries').get() as { c: number };
  res.status(201).json({ ok: true, count: row?.c || 0 });
});

app.post('/api/public/citizen-documents', (req, res) => {
  const citizen_name = cleanStr(req.body?.citizen_name, 100);
  const citizen_game_id = cleanStr(req.body?.citizen_game_id, 30);
  const document_type = cleanStr(req.body?.document_type, 100);
  const target_ministry_name = cleanStr(req.body?.target_ministry_name, 120) || 'السلطة التشريعية - الحكومة';
  const details = cleanStr(req.body?.details, 1500);

  if (!citizen_name || !isEnglishFullName(citizen_name)) {
    res.status(400).json({ error: 'يرجى كتابة الاسم بالإنجليزية بصيغة FirstName LastName.' });
    return;
  }
  if (!isValidNumericGameId(citizen_game_id)) {
    res.status(400).json({ error: 'رقم الهوية (ID) يجب أن يكون رقماً صحيحاً.' });
    return;
  }
  if (!document_type) {
    res.status(400).json({ error: 'يرجى تحديد نوع الوثيقة المطلوبة.' });
    return;
  }

  const tracking_code = makeTrackingCode('DOC');
  const info = db
    .prepare(
      `INSERT INTO citizen_document_requests (tracking_code, citizen_name, citizen_game_id, document_type, target_ministry_name, details)
       VALUES (?, ?, ?, ?, ?, ?)`
    )
    .run(tracking_code, citizen_name, citizen_game_id, document_type, target_ministry_name, details);

  const created = db.prepare('SELECT * FROM citizen_document_requests WHERE id = ?').get(Number(info.lastInsertRowid));
  res.status(201).json({ request: created });
});

app.get('/api/public/citizen-documents/track', (req, res) => {
  const code = cleanStr(req.query.code, 40).toUpperCase();
  const gameId = cleanStr(req.query.game_id, 30);
  if (code) {
    const row = db
      .prepare('SELECT * FROM citizen_document_requests WHERE UPPER(tracking_code) = ?')
      .get(code);
    if (!row) {
      res.status(404).json({ error: 'لم يتم العثور على طلب وثيقة بهذا الرمز.' });
      return;
    }
    res.json({ request: row });
    return;
  }
  if (gameId && isValidNumericGameId(gameId)) {
    const rows = db
      .prepare('SELECT * FROM citizen_document_requests WHERE citizen_game_id = ? ORDER BY id DESC LIMIT 20')
      .all(gameId);
    res.json({ requests: rows });
    return;
  }
  res.status(400).json({ error: 'يرجى إدخال رمز التتبع أو رقم الهوية.' });
});

// ============================================================================
// AUTHENTICATION, 3-ATTEMPT LOCKOUT & WHITELIST ACTIVATION
// ============================================================================

app.get('/api/auth/bootstrap-status', (_req, res) => {
  const envPasscode = process.env.ADMIN_PASSCODE?.trim();
  const hasLeadersOrAdmin = Boolean(
    db
      .prepare("SELECT id FROM users WHERE role = 'supreme_admin' OR rank_level >= 26 LIMIT 1")
      .get()
  );
  res.json({
    needsFirstRunSetup: !hasLeadersOrAdmin && !envPasscode,
    hasEnvPasscode: Boolean(envPasscode),
  });
});

app.post('/api/auth/bootstrap-admin', (req, res) => {
  const envPasscode = process.env.ADMIN_PASSCODE?.trim();
  const existing = db
    .prepare("SELECT id FROM users WHERE role = 'supreme_admin' OR rank_level >= 26 LIMIT 1")
    .get();

  if (existing || envPasscode) {
    res.status(403).json({ error: 'تم تفعيل حساب الإدارة العليا مسبقاً. يرجى تسجيل الدخول.' });
    return;
  }

  const game_id = cleanStr(req.body?.game_id, 30);
  const full_name = cleanStr(req.body?.full_name, 100);
  const title = cleanStr(req.body?.title, 100) || 'وسيط المملكة — رئيس مؤسسة وسيط المملكة';
  const password = typeof req.body?.password === 'string' ? req.body.password : '';

  if (!game_id || !full_name || password.length < 6) {
    res.status(400).json({ error: 'يرجى إدخال رقم الهوية والاسم وكلمة مرور لا تقل عن 6 أحرف.' });
    return;
  }

  const ombudsman = db.prepare("SELECT id FROM ministries WHERE slug = 'ombudsman'").get() as
    | { id: number }
    | undefined;

  const passwordHash = hashPassword(password);
  const info = db
    .prepare(
      `INSERT INTO users (game_id, full_name, role, title, ministry_id, rank_level, password_hash, status, badge_tier)
       VALUES (?, ?, 'supreme_admin', ?, ?, 26, ?, 'active', 'نخبة')`
    )
    .run(game_id, full_name, title, ombudsman?.id ?? null, passwordHash);

  const user = getUserById(Number(info.lastInsertRowid))!;
  logAudit({
    actorName: user.full_name,
    actorGameId: user.game_id,
    actorRole: user.role,
    action: 'تأسيس حساب Super Admin الأول',
    target: `${user.full_name} (${user.game_id})`,
    newValue: 'رتبة 26 — وسيط المملكة / Super Admin',
  });

  const token = signSessionToken({ uid: user.id, gid: user.game_id, role: user.role });
  res.status(201).json({ token, user });
});

app.post('/api/auth/login', async (req, res) => {
  const game_id = cleanStr(req.body?.game_id, 30);
  const password = typeof req.body?.password === 'string' ? req.body.password : '';

  if (!game_id || !password) {
    res.status(400).json({ error: 'يرجى إدخال رقم الهوية داخل اللعبة وكلمة المرور.' });
    return;
  }

  const envPasscode = process.env.ADMIN_PASSCODE?.trim();
  const row = db
    .prepare(
      'SELECT id, game_id, full_name, role, password_hash, status, failed_attempts, locked_until, is_preassigned FROM users WHERE game_id = ?'
    )
    .get(game_id) as
    | {
        id: number;
        game_id: string;
        full_name: string;
        role: AppRole;
        password_hash: string | null;
        status: string;
        failed_attempts: number;
        locked_until: string | null;
        is_preassigned: number;
      }
    | undefined;

  if (envPasscode && timingSafeStringMatch(password, envPasscode)) {
    if (row && row.role === 'supreme_admin' && row.status === 'active') {
      db.prepare("UPDATE users SET failed_attempts = 0, locked_until = NULL, last_seen_at = datetime('now') WHERE id = ?").run(row.id);
      const user = getUserById(row.id)!;
      const token = signSessionToken({ uid: user.id, gid: user.game_id, role: user.role });
      res.json({ token, user });
      return;
    }
    if (!row) {
      const ombudsman = db.prepare("SELECT id FROM ministries WHERE slug = 'ombudsman'").get() as
        | { id: number }
        | undefined;
      const info = db
        .prepare(
          `INSERT INTO users (game_id, full_name, role, title, ministry_id, rank_level, password_hash, status, badge_tier)
           VALUES (?, 'وسيط المملكة', 'supreme_admin', 'وسيط المملكة — رئيس مؤسسة وسيط المملكة', ?, 26, ?, 'active', 'نخبة')`
        )
        .run(game_id, ombudsman?.id ?? null, hashPassword(envPasscode));
      const user = getUserById(Number(info.lastInsertRowid))!;
      const token = signSessionToken({ uid: user.id, gid: user.game_id, role: user.role });
      res.json({ token, user });
      return;
    }
  }

  if (row && !row.password_hash && row.is_preassigned === 1) {
    res.status(409).json({
      needsFirstEntry: true,
      error: 'حسابك مسجل ومعتمد مسبقاً — يرجى استخدام تبويب "أول دخول للموظف" لتعيين كلمة مرورك والدخول مباشرة.',
    });
    return;
  }

  if (!row || !row.password_hash) {
    res.status(401).json({
      error: 'رقم الهوية غير مفعل أو بيانات الدخول غير صحيحة. يرجى تفعيل حسابك برمز القائمة البيضاء.',
    });
    return;
  }

  if (row.locked_until && new Date(row.locked_until).getTime() > Date.now()) {
    res.status(423).json({
      error: 'تم قفل الحساب مؤقتاً بعد 3 محاولات دخول خاطئة. يرجى مراجعة Super Admin لإلغاء القفل أو الانتظار.',
    });
    return;
  }

  if (row.status !== 'active') {
    const arStatus = STATUS_AR_MAP[row.status] || row.status;
    res.status(403).json({ error: `حالة الحساب الحالية: ${arStatus}. تم إيقاف الدخول للبوابات.` });
    return;
  }

  if (!verifyPassword(password, row.password_hash)) {
    const nextAttempts = (row.failed_attempts || 0) + 1;
    if (nextAttempts >= 3) {
      const lockUntil = new Date(Date.now() + 15 * 60 * 1000).toISOString();
      db.prepare('UPDATE users SET failed_attempts = ?, locked_until = ? WHERE id = ?').run(
        nextAttempts,
        lockUntil,
        row.id
      );
      logAudit({
        actorName: row.full_name,
        actorGameId: row.game_id,
        actorRole: row.role,
        action: 'قفل تلقائي للحساب',
        target: `${row.full_name} (${row.game_id})`,
        reason: 'تجاوز 3 محاولات كلمة مرور خاطئة',
      });
      res.status(423).json({
        error: 'تم قفل الحساب تلقائياً بعد 3 محاولات خاطئة لحماية المنظومة.',
      });
      return;
    }
    db.prepare('UPDATE users SET failed_attempts = ? WHERE id = ?').run(nextAttempts, row.id);
    res.status(401).json({
      error: `كلمة المرور غير صحيحة (المحاولة ${nextAttempts} من 3).`,
    });
    return;
  }

  db.prepare(
    "UPDATE users SET failed_attempts = 0, locked_until = NULL, last_seen_at = datetime('now') WHERE id = ?"
  ).run(row.id);

  const user = getUserById(row.id)!;
  logAudit({
    actorName: user.full_name,
    actorGameId: user.game_id,
    actorRole: user.role,
    action: 'تسجيل دخول ناجح',
    target: user.ministry_name || 'البوابة الحكومية',
  });

  const token = signSessionToken({ uid: user.id, gid: user.game_id, role: user.role });
  res.json({ token, user });
});

app.post('/api/auth/activate', (req, res) => {
  const game_id = cleanStr(req.body?.game_id, 30);
  const activation_code = cleanStr(req.body?.activation_code, 40);
  const password = typeof req.body?.password === 'string' ? req.body.password : '';

  if (!game_id || !activation_code || password.length < 6) {
    res.status(400).json({ error: 'يرجى إدخال رقم الهوية، رمز التفعيل الصالح، وكلمة مرور (6 أحرف فأكثر).' });
    return;
  }

  const whitelist = db.prepare('SELECT * FROM whitelist_entries WHERE game_id = ?').get(game_id) as
    | {
        id: number;
        game_id: string;
        full_name: string;
        training_date: string;
        target_role: AppRole;
        target_ministry_id: number | null;
        target_rank: number;
        target_title: string;
        activation_code_hash: string;
        used_at: string | null;
      }
    | undefined;

  if (!whitelist) {
    res.status(403).json({
      error: 'التسجيل مغلق (Whitelist): رقم الهوية هذا غير مسجل مسبقاً لدى وزارة التشغيل أو الإدارة العليا.',
    });
    return;
  }

  if (whitelist.used_at) {
    res.status(403).json({ error: 'تم استخدام رمز التفعيل لهذا الحساب مسبقاً. يرجى تسجيل الدخول.' });
    return;
  }

  if (!verifyActivationCode(activation_code, whitelist.activation_code_hash)) {
    res.status(401).json({ error: 'رمز التفعيل غير مطابق للبيانات المسجلة.' });
    return;
  }

  const existingUser = db
    .prepare('SELECT id, password_hash, is_blacklisted FROM users WHERE game_id = ?')
    .get(game_id) as { id: number; password_hash: string | null; is_blacklisted: number } | undefined;

  if (existingUser?.is_blacklisted === 1) {
    res.status(403).json({ error: 'هذا الحساب مدرج في القائمة السوداء ويتطلب مراجعة Super Admin ووسيط المملكة.' });
    return;
  }

  if (existingUser && existingUser.password_hash) {
    res.status(409).json({ error: 'هذا الحساب مفعل مسبقاً.' });
    return;
  }

  const passwordHash = hashPassword(password);

  const tx = db.transaction(() => {
    let userId: number;
    if (existingUser) {
      db.prepare(
        `UPDATE users
         SET full_name = ?, role = ?, title = ?, ministry_id = ?, rank_level = ?, password_hash = ?, status = 'active', training_date = ?
         WHERE id = ?`
      ).run(
        whitelist.full_name,
        whitelist.target_role,
        whitelist.target_title,
        whitelist.target_ministry_id,
        whitelist.target_rank,
        passwordHash,
        whitelist.training_date,
        existingUser.id
      );
      userId = existingUser.id;
    } else {
      const info = db
        .prepare(
          `INSERT INTO users (game_id, full_name, role, title, ministry_id, rank_level, password_hash, status, training_date)
           VALUES (?, ?, ?, ?, ?, ?, ?, 'active', ?)`
        )
        .run(
          whitelist.game_id,
          whitelist.full_name,
          whitelist.target_role,
          whitelist.target_title,
          whitelist.target_ministry_id,
          whitelist.target_rank,
          passwordHash,
          whitelist.training_date
        );
      userId = Number(info.lastInsertRowid);
    }

    db.prepare("UPDATE whitelist_entries SET used_at = datetime('now') WHERE id = ?").run(whitelist.id);
    createNotification(
      userId,
      'مرحباً بك في البوابة الرقمية الحكومية',
      'تم تفعيل حسابك بنجاح عبر القائمة البيضاء باستخدام رمز التفعيل لمرة واحدة.'
    );
    return userId;
  });

  const userId = tx();
  const user = getUserById(userId)!;
  logAudit({
    actorName: user.full_name,
    actorGameId: user.game_id,
    actorRole: user.role,
    action: 'تفعيل حساب من القائمة البيضاء',
    target: `${user.full_name} (${user.game_id})`,
    newValue: `${user.role} · رتبة ${user.rank_level}`,
  });

  const token = signSessionToken({ uid: user.id, gid: user.game_id, role: user.role });
  res.status(201).json({ token, user });
});

// First-Entry / Pre-Assigned Onboarding Login
app.post('/api/auth/first-entry', async (req, res) => {
  const full_name = cleanStr(req.body?.full_name, 100);
  const game_id = cleanStr(req.body?.game_id, 30);
  const password = typeof req.body?.password === 'string' ? req.body.password : '';

  if (!game_id || !full_name || password.length < 6) {
    res.status(400).json({ error: 'يرجى إدخال الاسم بالإنجليزية، رقم الهوية (Game ID)، وكلمة مرور لا تقل عن 6 أحرف.' });
    return;
  }
  if (!isEnglishFullName(full_name)) {
    res.status(400).json({
      error: 'يجب كتابة الاسم بالإنجليزية فقط بصيغة FirstName LastName مثال: Nasser NasFar',
    });
    return;
  }

  const existing = db
    .prepare(
      `SELECT id, game_id, full_name, role, password_hash, status, failed_attempts, locked_until,
              is_blacklisted, is_preassigned, ministry_id, ministry_verified
       FROM users WHERE game_id = ?`
    )
    .get(game_id) as
    | {
        id: number;
        game_id: string;
        full_name: string;
        role: AppRole;
        password_hash: string | null;
        status: string;
        failed_attempts: number;
        locked_until: string | null;
        is_blacklisted: number;
        is_preassigned: number;
        ministry_id: number | null;
        ministry_verified: string;
      }
    | undefined;

  if (existing) {
    if (existing.is_blacklisted === 1 || existing.status !== 'active') {
      res.status(403).json({ error: 'هذا الحساب موقوف أو غير نشط إدارياً.' });
      return;
    }
    if (existing.locked_until && new Date(existing.locked_until).getTime() > Date.now()) {
      res.status(423).json({
        error: 'تم قفل الحساب مؤقتاً بعد 3 محاولات خاطئة. يرجى مراجعة Super Admin.',
      });
      return;
    }

    if (existing.password_hash) {
      if (!verifyPassword(password, existing.password_hash)) {
        const nextAttempts = (existing.failed_attempts || 0) + 1;
        if (nextAttempts >= 3) {
          const lockUntil = new Date(Date.now() + 15 * 60 * 1000).toISOString();
          db.prepare('UPDATE users SET failed_attempts = ?, locked_until = ? WHERE id = ?').run(
            nextAttempts,
            lockUntil,
            existing.id
          );
          res.status(423).json({ error: 'تم قفل الحساب تلقائياً بعد 3 محاولات خاطئة.' });
          return;
        }
        db.prepare('UPDATE users SET failed_attempts = ? WHERE id = ?').run(nextAttempts, existing.id);
        res.status(401).json({ error: `كلمة المرور غير صحيحة (المحاولة ${nextAttempts} من 3).` });
        return;
      }
      db.prepare(
        "UPDATE users SET failed_attempts = 0, locked_until = NULL, first_login_completed = 1, last_seen_at = datetime('now') WHERE id = ?"
      ).run(existing.id);
    } else {
      if (existing.full_name.trim().toLowerCase() !== full_name.trim().toLowerCase()) {
        res.status(403).json({
          error: 'الاسم المدخل لا يطابق الاسم المسجل مسبقاً لرقم الهوية هذا.',
        });
        return;
      }
      const nextVerified =
        existing.is_preassigned === 1 && existing.ministry_id ? 'approved' : existing.ministry_verified || 'unassigned';
      db.prepare(
        `UPDATE users
         SET password_hash = ?, first_login_completed = 1, ministry_verified = ?, failed_attempts = 0, locked_until = NULL, last_seen_at = datetime('now')
         WHERE id = ?`
      ).run(hashPassword(password), nextVerified, existing.id);
    }

    const user = getUserById(existing.id)!;
    const token = signSessionToken({ uid: user.id, gid: user.game_id, role: user.role });
    res.json({
      token,
      user,
      requiresMinistrySelection:
        user.role !== 'supreme_admin' &&
        user.role !== 'admin_game' &&
        user.role !== 'merchant' &&
        user.ministry_verified !== 'approved',
    });
    return;
  }

  // Check whitelist fallback if not yet in users table
  const whitelist = db
    .prepare('SELECT * FROM whitelist_entries WHERE game_id = ? AND used_at IS NULL')
    .get(game_id) as
    | {
        id: number;
        game_id: string;
        full_name: string;
        training_date: string;
        target_role: AppRole;
        target_ministry_id: number | null;
        target_rank: number;
        target_title: string;
      }
    | undefined;

  if (whitelist) {
    if (whitelist.full_name.trim().toLowerCase() !== full_name.trim().toLowerCase()) {
      res.status(403).json({ error: 'الاسم المدخل لا يطابق الاسم المسجل في القائمة البيضاء.' });
      return;
    }
    const isPreassigned = whitelist.target_ministry_id ? 1 : 0;
    const verifiedStatus = whitelist.target_ministry_id ? 'approved' : 'unassigned';
    const passwordHash = hashPassword(password);
    const tx = db.transaction(() => {
      const info = db
        .prepare(
          `INSERT INTO users (game_id, full_name, role, title, ministry_id, rank_level, password_hash, status, training_date, is_preassigned, ministry_verified, first_login_completed)
           VALUES (?, ?, ?, ?, ?, ?, ?, 'active', ?, ?, ?, 1)`
        )
        .run(
          whitelist.game_id,
          whitelist.full_name,
          whitelist.target_role,
          whitelist.target_title,
          whitelist.target_ministry_id,
          whitelist.target_rank,
          passwordHash,
          whitelist.training_date,
          isPreassigned,
          verifiedStatus
        );
      db.prepare("UPDATE whitelist_entries SET used_at = datetime('now') WHERE id = ?").run(whitelist.id);
      return Number(info.lastInsertRowid);
    });
    const newId = tx();
    const user = getUserById(newId)!;
    const token = signSessionToken({ uid: user.id, gid: user.game_id, role: user.role });
    res.status(201).json({
      token,
      user,
      requiresMinistrySelection: user.ministry_verified !== 'approved',
    });
    return;
  }

  // New unlinked entrant: starts at rank 1 and must choose ministry & await approval
  const passwordHash = hashPassword(password);
  const info = db
    .prepare(
      `INSERT INTO users (game_id, full_name, role, title, ministry_id, rank_level, password_hash, status, is_preassigned, ministry_verified, first_login_completed)
       VALUES (?, ?, 'employee', 'موظف مستجد', NULL, 1, ?, 'active', 0, 'unassigned', 1)`
    )
    .run(game_id, full_name, passwordHash);

  const user = getUserById(Number(info.lastInsertRowid))!;
  logAudit({
    actorName: user.full_name,
    actorGameId: user.game_id,
    actorRole: user.role,
    action: 'أول دخول للموظف (بانتظار تحديد الوزارة)',
    target: `${user.full_name} (${user.game_id})`,
  });

  const token = signSessionToken({ uid: user.id, gid: user.game_id, role: user.role });
  res.status(201).json({
    token,
    user,
    requiresMinistrySelection: true,
  });
});

app.get('/api/auth/me', requireAuth, (req: AuthedRequest, res) => {
  const user = req.authUser!;
  res.json({
    user,
    specialization: deriveSpecialization(user),
  });
});

// ============================================================================
// HIDDEN /admin PASSCODE GATE (666 ONLY) & GRAPHICAL DATABASE MANAGEMENT APIs
// ============================================================================

const adminLoginAttempts = new Map<string, { count: number; resetAt: number }>();

app.post('/api/admin/passcode-login', (req, res) => {
  const ip = req.ip || req.socket.remoteAddress || 'unknown';
  const now = Date.now();
  const attempt = adminLoginAttempts.get(ip);
  if (attempt && attempt.resetAt > now && attempt.count >= 12) {
    res.status(429).json({ error: 'تم تجاوز الحد المسموح لمحاولات الدخول السري. يرجى المحاولة لاحقاً.' });
    return;
  }

  const passcode = cleanStr(req.body?.passcode, 40);
  const expectedPasscode = process.env.ADMIN_PASSCODE?.trim() || '666';

  if (!passcode || !timingSafeStringMatch(passcode, expectedPasscode)) {
    const nextCount = attempt && attempt.resetAt > now ? attempt.count + 1 : 1;
    adminLoginAttempts.set(ip, { count: nextCount, resetAt: now + 15 * 60 * 1000 });
    res.status(401).json({ error: 'رمز الدخول غير صحيح.' });
    return;
  }

  adminLoginAttempts.delete(ip);
  const virtualAdmin: AuthenticatedUser = {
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

  logAudit({
    actorName: 'Super Admin',
    actorGameId: 'HIDDEN',
    actorRole: 'supreme_admin',
    action: 'دخول سري للوحة Super Admin',
    target: '/admin',
  });

  const token = signSessionToken({ uid: -1, gid: 'SYS-ADMIN-PORTAL', role: 'supreme_admin' });
  res.json({ token, user: virtualAdmin });
});

app.get('/api/admin/employees', requireAuth, requireRoles(['supreme_admin']), async (req: AuthedRequest, res) => {
  let pullSyncResult: { configured: boolean; ok: boolean; syncedCount: number; message: string } | null = null;
  // Pull from Sheets only when explicitly requested (?sync=1 or ?force_pull=1) to prevent overwriting site master
  if (getConfiguredAppsScriptUrl() && (req.query.sync === '1' || req.query.force_pull === '1')) {
    pullSyncResult = await pullEmployeesFromAppsScript();
  }

  const employees = db
    .prepare(
      `SELECT u.id, u.game_id, u.full_name, u.role, u.title, u.ministry_id,
              m.name AS ministry_name, m.slug AS ministry_slug,
              u.rank_level, r.rank_name, u.status, u.is_preassigned, u.ministry_verified,
              u.service_hours, u.badge_tier, u.is_honored, u.is_blacklisted, u.last_seen_at, u.created_at,
              COALESCE(u.parallel_title, u.title) AS parallel_title,
              COALESCE(u.approval_status, 'موافق عليه') AS approval_status,
              COALESCE(u.custom_seal_url, '') AS custom_seal_url,
              COALESCE(u.custom_signature_url, '') AS custom_signature_url
       FROM users u
       LEFT JOIN ministries m ON m.id = u.ministry_id
       LEFT JOIN gov_ranks r ON r.rank_number = u.rank_level
       ORDER BY u.rank_level DESC, u.id ASC`
    )
    .all() as Array<{
    id: number;
    game_id: string;
    full_name: string;
    role: AppRole;
    title: string;
    ministry_id: number | null;
    ministry_name: string | null;
    ministry_slug: string | null;
    rank_level: number;
    rank_name: string | null;
    status: string;
    is_preassigned: number;
    ministry_verified: string;
    service_hours: number;
    badge_tier: string;
    is_honored: number;
    is_blacklisted: number;
    last_seen_at: string | null;
    created_at: string;
    parallel_title: string;
    approval_status: string;
    custom_seal_url: string;
    custom_signature_url: string;
  }>;

  const ministries = db
    .prepare(
      'SELECT id, slug, name, category, leader_title, leader_name, COALESCE(icon_url, \'\') AS icon_url, display_order FROM ministries ORDER BY display_order ASC, id ASC'
    )
    .all() as Array<{ id: number; slug: string; name: string; category: string; leader_title: string; leader_name: string; icon_url: string; display_order: number }>;

  const ranks = db
    .prepare('SELECT rank_number, rank_name FROM gov_ranks ORDER BY rank_number ASC')
    .all() as Array<{ rank_number: number; rank_name: string }>;

  const countsByMinistry = ministries.map((m) => ({
    id: m.id,
    slug: m.slug,
    name: m.name,
    count: employees.filter((e) => e.ministry_id === m.id).length,
  }));
  const unassignedCount = employees.filter((e) => e.ministry_id === null).length;

  const statusCounts = {
    active: employees.filter((e) => e.status === 'active').length,
    inactive: employees.filter((e) => e.status === 'inactive').length,
    suspended: employees.filter((e) => e.status === 'suspended').length,
    dismissed: employees.filter((e) => e.status === 'dismissed' || e.status === 'resigned').length,
  };
  const docsCountRow = db.prepare('SELECT COUNT(*) as c FROM entity_documents').get() as { c: number };
  const pendingTransfersRow = db
    .prepare("SELECT COUNT(*) as c FROM hr_requests WHERE request_type = 'transfer' AND status IN ('pending', 'pending_super_admin')")
    .get() as { c: number };

  const pendingApprovals = db
    .prepare(`
      SELECT p.*, u.full_name, u.game_id, u.rank_level AS current_rank_level, u.title AS current_title,
             u.parallel_title AS current_parallel_title, u.status AS current_status,
             m.name AS ministry_name, mu.full_name AS minister_name
      FROM pending_minister_changes p
      JOIN users u ON u.id = p.user_id
      JOIN ministries m ON m.id = p.ministry_id
      JOIN users mu ON mu.id = p.minister_user_id
      WHERE p.status = 'pending'
      ORDER BY p.id DESC
    `)
    .all();

  const syncLogs = getRecentSyncLogs(20);

  res.json({
    employees,
    ministries,
    ranks,
    distribution: {
      total: employees.length,
      unassignedCount,
      byMinistry: countsByMinistry,
      statusCounts,
      documentsCount: docsCountRow.c,
      pendingTransfersCount: pendingTransfersRow.c,
      pendingApprovalsCount: pendingApprovals.length,
    },
    pendingApprovals,
    syncLogs,
    appsScriptStatus: getAppsScriptStatus(),
    pullSyncResult,
    databaseName: 'GOV-RP-KSA1-DATABASE',
  });
});

app.post('/api/admin/employees', requireAuth, requireRoles(['supreme_admin']), async (req: AuthedRequest, res) => {
  const full_name = cleanStr(req.body?.full_name, 100);
  const game_id = cleanStr(req.body?.game_id, 30);
  const statusInput = normalizeStatusCode(req.body?.status) || 'active';

  if (!full_name || !game_id) {
    res.status(400).json({ error: 'الاسم الكامل و Game ID مطلوبان.' });
    return;
  }
  if (!isValidNumericGameId(game_id)) {
    res.status(400).json({ error: 'رقم الهوية (Game ID) يجب أن يكون رقماً صحيحاً بدون حروف أو بادئات وهمية.' });
    return;
  }
  if (!isEnglishFullName(full_name)) {
    res.status(400).json({
      error: 'يجب كتابة اسم الموظف بالإنجليزية بصيغة FirstName LastName مثال: Nasser NasFar',
    });
    return;
  }

  const existing = db.prepare('SELECT id FROM users WHERE game_id = ?').get(game_id);
  if (existing) {
    res.status(409).json({ error: `يوجد موظف مسجل مسبقاً برقم الهوية (${game_id}).` });
    return;
  }

  let ministryId: number | null = null;
  let ministryName = 'غير محدد (للتوزيع)';
  if (
    req.body?.ministry_id !== undefined &&
    req.body.ministry_id !== null &&
    req.body.ministry_id !== '' &&
    req.body.ministry_id !== 'unassigned'
  ) {
    const mId = Number(req.body.ministry_id);
    const minRow = db.prepare('SELECT id, name FROM ministries WHERE id = ?').get(mId) as
      | { id: number; name: string }
      | undefined;
    if (!minRow) {
      res.status(404).json({ error: 'الوزارة المختارة غير موجودة.' });
      return;
    }
    ministryId = minRow.id;
    ministryName = minRow.name;
  }

  const resolved = resolveBidirectionalRankTitle({
    rankLevel: req.body?.rank_level,
    title: req.body?.title,
    syncMode: req.body?.syncMode === 'by_title' ? 'by_title' : 'by_rank',
  });

  const nextRole = deriveSingleRankRole(resolved.rank_level);
  const isPre = ministryId ? 1 : 0;
  const verified = ministryId ? 'approved' : 'unassigned';
  const badgeTier =
    resolved.rank_level >= 25 ? 'نخبة' : resolved.rank_level >= 14 ? 'مميز' : resolved.rank_level >= 6 ? 'نشيط' : 'مبتدئ';

  const info = db
    .prepare(
      `INSERT INTO users (
         game_id, full_name, role, title, ministry_id, rank_level,
         status, badge_tier, is_preassigned, ministry_verified, first_login_completed
       )
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0)`
    )
    .run(
      game_id,
      full_name,
      nextRole,
      resolved.title,
      ministryId,
      resolved.rank_level,
      statusInput,
      badgeTier,
      isPre,
      verified
    );

  const newUserId = Number(info.lastInsertRowid);
  const syncResult = await pushNewEmployeeToAppsScript(newUserId);

  logAudit({
    actorName: req.authUser!.full_name,
    actorGameId: 'HIDDEN',
    actorRole: req.authUser!.role,
    action: 'إضافة موظف جديد (/admin)',
    target: `${full_name} (${game_id})`,
    newValue: `رتبة ${resolved.rank_level} | ${resolved.title} | ${ministryName} | ${STATUS_AR_MAP[statusInput] || statusInput}`,
  });

  res.status(201).json({
    user: getUserById(newUserId),
    syncResult,
  });
});

app.get('/api/admin/employees/:id/history', requireAuth, requireRoles(['supreme_admin']), (req, res) => {
  const id = Number(req.params.id);
  if (!Number.isInteger(id) || id <= 0) {
    res.status(400).json({ error: 'معرف الموظف غير صالح.' });
    return;
  }

  const employee = getUserById(id);
  if (!employee) {
    res.status(404).json({ error: 'الموظف غير موجود.' });
    return;
  }

  const gidPattern = `%(${employee.game_id})%`;
  const namePattern = `%${employee.full_name}%`;

  const auditLogs = db
    .prepare(
      `SELECT id, actor_name, actor_role, action, target, old_value, new_value, reason, created_at
       FROM audit_logs
       WHERE actor_game_id = ? OR target LIKE ? OR target LIKE ?
       ORDER BY id DESC
       LIMIT 80`
    )
    .all(employee.game_id, gidPattern, namePattern);

  const hrHistory = db
    .prepare(
      `SELECT r.id, r.request_type, r.target_rank, r.target_title, r.reason, r.status,
              r.minister_status, r.super_admin_status, r.reviewer_note, r.created_at, r.reviewed_at,
              tm.name AS target_ministry_name
       FROM hr_requests r
       LEFT JOIN ministries tm ON tm.id = r.target_ministry_id
       WHERE r.user_id = ?
       ORDER BY r.id DESC
       LIMIT 30`
    )
    .all(id);

  const verifications = db
    .prepare(
      `SELECT v.id, v.relationship_type, v.status, v.reviewer_note, v.created_at, v.reviewed_at,
              m.name AS requested_ministry_name
       FROM ministry_verification_requests v
       JOIN ministries m ON m.id = v.requested_ministry_id
       WHERE v.user_id = ?
       ORDER BY v.id DESC
       LIMIT 20`
    )
    .all(id);

  res.json({ employee, auditLogs, hrHistory, verifications });
});

app.patch('/api/admin/employees/:id', requireAuth, requireRoles(['supreme_admin']), async (req: AuthedRequest, res) => {
  const id = Number(req.params.id);
  const existing = db.prepare('SELECT * FROM users WHERE id = ?').get(id) as
    | {
        id: number;
        game_id: string;
        full_name: string;
        role: AppRole;
        title: string;
        ministry_id: number | null;
        rank_level: number;
        status: string;
        is_preassigned: number;
        ministry_verified: string;
        pending_ministry_id: number | null;
        failed_attempts: number;
        locked_until: string | null;
        parallel_title?: string | null;
        approval_status?: string | null;
      }
    | undefined;

  if (!existing) {
    res.status(404).json({ error: 'الموظف غير موجود.' });
    return;
  }

  let nextStatus = existing.status;
  if (req.body?.status !== undefined) {
    const normalized = normalizeStatusCode(req.body.status);
    if (!normalized) {
      res.status(400).json({ error: 'الحالة غير صالحة (المتاح: نشيط، غير نشيط، موقوف، مفصول).' });
      return;
    }
    nextStatus = normalized;
  }

  if (
    nextStatus !== 'active' &&
    (existing.id === req.authUser!.id ||
      existing.game_id === req.authUser!.game_id ||
      existing.role === 'supreme_admin')
  ) {
    res.status(400).json({ error: 'لا يمكنك تعطيل حسابك' });
    return;
  }

  let nextMinistryId = existing.ministry_id;
  let nextMinistryName: string | null = null;
  if (req.body?.ministry_id !== undefined) {
    if (req.body.ministry_id === null || req.body.ministry_id === '' || req.body.ministry_id === 'unassigned') {
      nextMinistryId = null;
    } else {
      const mId = Number(req.body.ministry_id);
      const minRow = db.prepare('SELECT id, name FROM ministries WHERE id = ?').get(mId) as
        | { id: number; name: string }
        | undefined;
      if (!minRow) {
        res.status(404).json({ error: 'الوزارة المختارة غير موجودة.' });
        return;
      }
      nextMinistryId = minRow.id;
      nextMinistryName = minRow.name;
    }
  } else if (existing.ministry_id) {
    const minRow = db.prepare('SELECT name FROM ministries WHERE id = ?').get(existing.ministry_id) as
      | { name: string }
      | undefined;
    nextMinistryName = minRow?.name || null;
  }

  const syncMode =
    req.body?.syncMode === 'by_title' || req.body?.syncMode === 'by_rank'
      ? req.body.syncMode
      : 'auto';

  const hasRankOrTitleChange = req.body?.rank_level !== undefined || req.body?.title !== undefined;
  const resolved = hasRankOrTitleChange
    ? resolveBidirectionalRankTitle({
        rankLevel: req.body?.rank_level,
        title: req.body?.title,
        syncMode,
        currentRankLevel: existing.rank_level,
        currentTitle: existing.title,
      })
    : {
        rank_level: existing.rank_level,
        rank_name: existing.title,
        title: existing.title,
      };

  const finalTitle =
    existing.game_id === '311302' && resolved.rank_level === 26 ? 'وسيط المملكة' : resolved.title;

  // Strict Single-Rank Dynamic Permissions: replace previous role completely based on current rank
  const nextRole = deriveSingleRankRole(resolved.rank_level, {
    preserveSpecialRole:
      existing.role === 'supreme_admin' || existing.role === 'admin_game' || existing.role === 'merchant'
        ? existing.role
        : undefined,
  });

  const nextVerified = nextMinistryId ? 'approved' : 'unassigned';
  const nextPreassigned = nextMinistryId ? 1 : 0;
  const unlock = Boolean(req.body?.unlock);

  const nextParallelTitle =
    req.body?.parallel_title !== undefined
      ? cleanStr(req.body.parallel_title, 120)
      : existing.parallel_title || finalTitle;

  const nextApprovalStatus =
    req.body?.approval_status !== undefined
      ? cleanStr(req.body.approval_status, 50) || 'موافق عليه'
      : existing.approval_status || 'موافق عليه';

  db.prepare(
    `UPDATE users
     SET status = ?,
         ministry_id = ?,
         rank_level = ?,
         title = ?,
         role = ?,
         ministry_verified = ?,
         is_preassigned = ?,
         parallel_title = ?,
         approval_status = ?,
         pending_ministry_id = NULL,
         failed_attempts = CASE WHEN ? = 1 THEN 0 ELSE failed_attempts END,
         locked_until = CASE WHEN ? = 1 THEN NULL ELSE locked_until END
     WHERE id = ?`
  ).run(
    nextStatus,
    nextMinistryId,
    resolved.rank_level,
    finalTitle,
    nextRole,
    nextVerified,
    nextPreassigned,
    nextParallelTitle,
    nextApprovalStatus,
    unlock ? 1 : 0,
    unlock ? 1 : 0,
    id
  );

  // Sync Ministry Leader if appointed as Minister (Rank 26)
  if (resolved.rank_level === 26 && nextMinistryId) {
    db.prepare('UPDATE ministries SET leader_name = ?, leader_title = ? WHERE id = ?').run(
      existing.full_name,
      nextParallelTitle || finalTitle,
      nextMinistryId
    );
  }

  // Archive transitions between active employee and citizen without deleting IDs
  if (existing.status === 'active' && nextStatus !== 'active') {
    recordEmployeeArchiveAndSyncCitizen({
      gameId: existing.game_id,
      fullName: existing.full_name,
      actionType: nextStatus === 'resigned' ? 'resigned' : nextStatus === 'dismissed' ? 'dismissed' : 'departed',
      ministryId: existing.ministry_id,
      ministryName: nextMinistryName || '',
      rankLevel: resolved.rank_level,
      title: finalTitle,
      reason: `تغيير الحالة الإدارية إلى ${STATUS_AR_MAP[nextStatus] || nextStatus}`,
      recordedBy: req.authUser!.full_name,
      moveToCitizen: true,
    });
  } else if (existing.status !== 'active' && nextStatus === 'active') {
    recordEmployeeArchiveAndSyncCitizen({
      gameId: existing.game_id,
      fullName: existing.full_name,
      actionType: 'returned',
      ministryId: nextMinistryId,
      ministryName: nextMinistryName || '',
      rankLevel: resolved.rank_level,
      title: finalTitle,
      reason: 'عودة الموظف للخدمة النشطة',
      recordedBy: req.authUser!.full_name,
      moveToEmployee: true,
    });
  }

  const changeHint: AppsScriptChangeHint =
    req.body?.status !== undefined && !hasRankOrTitleChange && req.body?.ministry_id === undefined && req.body?.parallel_title === undefined
      ? { field: 'الحالة', value: STATUS_AR_MAP[nextStatus] || nextStatus }
      : req.body?.ministry_id !== undefined && !hasRankOrTitleChange && req.body?.status === undefined
      ? { field: 'الوزارة', value: nextMinistryName || 'غير محدد (للتوزيع)' }
      : req.body?.parallel_title !== undefined && !hasRankOrTitleChange
      ? { field: 'الصفة الموازية', value: nextParallelTitle }
      : hasRankOrTitleChange
      ? {
          field: 'الرتبة',
          value: resolved.rank_level,
          fields: {
            'الرتبة': resolved.rank_level,
            'المسمى الوظيفي': finalTitle,
            'الصفة الأصلية': finalTitle,
            'الصفة الموازية': nextParallelTitle,
          },
        }
      : { field: 'full_update', value: STATUS_AR_MAP[nextStatus] || nextStatus };

  const syncResult = await pushEmployeeToAppsScript(id, changeHint, req.authUser!.full_name);

  if (resolved.rank_level !== existing.rank_level || nextMinistryId !== existing.ministry_id) {
    createNotification(
      id,
      'تحديث التعيين والصلاحيات الإدارية',
      `تم تحديث ملفك الإداري: الرتبة (${resolved.rank_level}) — ${finalTitle} (${nextParallelTitle})، الحالة: ${STATUS_AR_MAP[nextStatus] || nextStatus}.`
    );
  }

  logAudit({
    actorName: req.authUser!.full_name,
    actorGameId: 'HIDDEN',
    actorRole: req.authUser!.role,
    action: 'تحديث مباشر للموظف (/admin)',
    target: `${existing.full_name} (${existing.game_id})`,
    oldValue: `رتبة ${existing.rank_level} | ${existing.title} | ${STATUS_AR_MAP[existing.status] || existing.status}`,
    newValue: `رتبة ${resolved.rank_level} | ${finalTitle} (${nextParallelTitle}) | ${STATUS_AR_MAP[nextStatus] || nextStatus}`,
  });

  res.json({ user: getUserById(id), syncResult });
});

// Sync All Employees to Google Sheets (action=sync_all)
app.post('/api/admin/apps-script/sync-all', requireAuth, requireRoles(['supreme_admin']), async (req: AuthedRequest, res) => {
  const result = await syncAllEmployeesToAppsScript(req.authUser?.full_name || 'Super Admin');
  res.json(result);
});

// Get Sync Audit Logs (Last 20 operations)
app.get('/api/admin/sync-logs', requireAuth, requireRoles(['supreme_admin']), (_req, res) => {
  res.json({ logs: getRecentSyncLogs(20) });
});

// Get Pending Minister Changes for Super Admin Approval
app.get('/api/admin/pending-approvals', requireAuth, requireRoles(['supreme_admin']), (_req, res) => {
  const rows = db
    .prepare(`
      SELECT p.*, u.full_name, u.game_id, u.rank_level AS current_rank_level, u.title AS current_title,
             u.parallel_title AS current_parallel_title, u.status AS current_status,
             m.name AS ministry_name, mu.full_name AS minister_name
      FROM pending_minister_changes p
      JOIN users u ON u.id = p.user_id
      JOIN ministries m ON m.id = p.ministry_id
      JOIN users mu ON mu.id = p.minister_user_id
      WHERE p.status = 'pending'
      ORDER BY p.id DESC
    `)
    .all();
  res.json({ pendingApprovals: rows });
});

// Super Admin Decides on Pending Minister Change
app.post('/api/admin/pending-approvals/:id/decide', requireAuth, requireRoles(['supreme_admin']), async (req: AuthedRequest, res) => {
  const id = Number(req.params.id);
  const decision = req.body?.decision === 'approved' ? 'approved' : 'rejected';
  const note = cleanStr(req.body?.note, 400);

  const item = db.prepare('SELECT * FROM pending_minister_changes WHERE id = ?').get(id) as {
    id: number;
    user_id: number;
    minister_user_id: number;
    ministry_id: number;
    proposed_rank: number | null;
    proposed_title: string | null;
    proposed_parallel_title: string | null;
    proposed_status: string | null;
    status: string;
  } | undefined;

  if (!item || item.status !== 'pending') {
    res.status(404).json({ error: 'الطلب غير موجود أو تمت معالجته مسبقاً.' });
    return;
  }

  if (decision === 'rejected') {
    db.prepare("UPDATE pending_minister_changes SET status = 'rejected', super_admin_note = ?, reviewed_at = datetime('now') WHERE id = ?").run(note, id);
    logAudit({
      actorName: req.authUser!.full_name,
      actorGameId: 'HIDDEN',
      actorRole: 'supreme_admin',
      action: 'رفض طلب تعديل وزاري',
      target: `طلب #${id}`,
      reason: note,
    });
    res.json({ ok: true, message: 'تم رفض التعديل الوزاري دون تغيير بيانات الموظف.' });
    return;
  }

  // Approved: apply change to users table
  db.prepare(`
    UPDATE users
    SET rank_level = COALESCE(?, rank_level),
        title = COALESCE(?, title),
        parallel_title = COALESCE(?, parallel_title),
        status = COALESCE(?, status),
        ministry_id = COALESCE(?, ministry_id),
        approval_status = 'موافق عليه'
    WHERE id = ?`
  ).run(
    item.proposed_rank,
    item.proposed_title,
    item.proposed_parallel_title,
    item.proposed_status,
    item.ministry_id,
    item.user_id
  );

  db.prepare("UPDATE pending_minister_changes SET status = 'approved', super_admin_note = ?, reviewed_at = datetime('now') WHERE id = ?").run(note, id);

  const syncResult = await pushEmployeeToAppsScript(item.user_id, { field: 'full_update' }, req.authUser?.full_name);

  logAudit({
    actorName: req.authUser!.full_name,
    actorGameId: 'HIDDEN',
    actorRole: 'supreme_admin',
    action: 'موافقة Super Admin على تعديل وزاري',
    target: `الموظف #${item.user_id}`,
    newValue: `رتبة ${item.proposed_rank || '—'} · ${item.proposed_title || '—'} · ${item.proposed_parallel_title || '—'}`,
  });

  res.json({ ok: true, message: 'تمت الموافقة وتطبيق التعديل في الموقع والمزامنة مع Sheets بنجاح.', syncResult });
});

app.get('/api/admin/apps-script', requireAuth, requireRoles(['supreme_admin']), (_req, res) => {
  res.json({
    ...getAppsScriptStatus(),
    hasStoredUrl: Boolean(getConfiguredAppsScriptUrl()),
    databaseName: 'GOV-RP-KSA1-DATABASE',
  });
});

app.put('/api/admin/apps-script', requireAuth, requireRoles(['supreme_admin']), (req: AuthedRequest, res) => {
  const rawUrl = cleanStr(req.body?.apps_script_url, 600);
  if (rawUrl) {
    const validated = validateAppsScriptUrl(rawUrl);
    if (!validated) {
      res.status(400).json({
        error: 'الرابط غير صالح. يجب أن يكون رابط نشر Google Apps Script بصيغة https://script.google.com/...',
      });
      return;
    }
    setSetting('apps_script_url', validated);
  } else if (req.body?.apps_script_url === '') {
    setSetting('apps_script_url', '');
  }

  if (typeof req.body?.apps_script_key === 'string') {
    setSetting('apps_script_key', cleanStr(req.body.apps_script_key, 200));
  }

  logAudit({
    actorName: req.authUser!.full_name,
    actorGameId: 'HIDDEN',
    actorRole: req.authUser!.role,
    action: 'تحديث إعدادات Apps Script API',
    target: 'GOV-RP-KSA1-DATABASE',
  });

  res.json({ ok: true, status: getAppsScriptStatus() });
});

app.post('/api/admin/apps-script/sync', requireAuth, requireRoles(['supreme_admin']), async (req: AuthedRequest, res) => {
  const result = await pullEmployeesFromAppsScript();
  if (result.ok) {
    logAudit({
      actorName: req.authUser!.full_name,
      actorGameId: 'HIDDEN',
      actorRole: req.authUser!.role,
      action: 'مزامنة وسحب قاعدة GOV-RP-KSA1-DATABASE',
      target: `${result.syncedCount} موظف`,
    });
  }
  res.json({ ...result, status: getAppsScriptStatus() });
});

// ============================================================================
// MINISTRY-RANK BINDING, VERIFICATION APPROVALS & JOIN REQUESTS
// ============================================================================

function getUserRankName(rankLevel: number): string {
  const row = db.prepare('SELECT rank_name FROM gov_ranks WHERE rank_number = ?').get(rankLevel) as
    | { rank_name: string }
    | undefined;
  return row?.rank_name || `رتبة ${rankLevel}`;
}

function canApproveMinistryVerification(
  actor: AuthenticatedUser,
  reqRow: { requested_ministry_id: number; relationship_type: string; approver_scope: string }
): boolean {
  if (actor.rank_level === 25 && actor.role !== 'supreme_admin') return false;
  // King Advisor (rank 29) is strictly advisory and NEVER modifies employee assignments
  if (actor.rank_level === 29 && actor.role !== 'supreme_admin') return false;
  if (actor.role === 'supreme_admin') return true;
  if (actor.rank_level === 30 || actor.rank_level === 28 || actor.rank_level === 27) return true;
  if (actor.ministry_slug === 'ombudsman' && actor.ministry_verified === 'approved') return true;
  if (
    actor.role === 'minister' &&
    actor.ministry_verified === 'approved' &&
    actor.ministry_id === reqRow.requested_ministry_id &&
    reqRow.relationship_type === 'member'
  ) {
    return true;
  }
  return false;
}

app.post('/api/portal/select-ministry', requireAuth, (req: AuthedRequest, res) => {
  const user = req.authUser!;
  if (user.role === 'supreme_admin' || user.role === 'admin_game' || user.role === 'merchant') {
    res.status(400).json({ error: 'هذا الحساب لا يخضع لإجراء ربط الوزارة.' });
    return;
  }
  if (user.is_preassigned === 1 && user.ministry_verified === 'approved' && user.ministry_id) {
    res.status(400).json({ error: 'حسابك معيّن مسبقاً ومعتمد على وزارتك بالفعل.' });
    return;
  }

  const ministryId = Number(req.body?.ministry_id);
  const ministry = db.prepare('SELECT id, slug, name FROM ministries WHERE id = ?').get(ministryId) as
    | { id: number; slug: string; name: string }
    | undefined;
  if (!ministry) {
    res.status(404).json({ error: 'الوزارة المختارة غير موجودة ضمن البوابات المعتمدة.' });
    return;
  }

  const relationship_type: 'leader' | 'member' = user.rank_level >= 19 ? 'leader' : 'member';
  const highPortalSlugs = ['royal-court', 'king-advisor', 'government-cabinet'];
  const approver_scope =
    highPortalSlugs.includes(ministry.slug) || user.rank_level >= 25 || relationship_type === 'leader'
      ? 'king_advisor_pm'
      : 'ministry_leader_and_oversight';

  const rankName = user.rank_name || getUserRankName(user.rank_level);
  const notifTitle = 'طلب التحقق من ارتباط الرتبة بالوزارة';
  const notifMessage = `${user.full_name} + Game ID: ${user.game_id} + الرتبة: ${rankName} (${user.rank_level}) + الوزارة المختارة: ${ministry.name} — هل هو فعلاً المسؤول على تلك الوزارة أو التابع لها؟`;

  const tx = db.transaction(() => {
    db.prepare(
      "UPDATE ministry_verification_requests SET status = 'rejected', reviewer_note = 'تم استبدال الطلب باختيار جديد', reviewed_at = datetime('now') WHERE user_id = ? AND status = 'pending'"
    ).run(user.id);

    const info = db
      .prepare(
        `INSERT INTO ministry_verification_requests (user_id, requested_ministry_id, relationship_type, approver_scope, status)
         VALUES (?, ?, ?, ?, 'pending')`
      )
      .run(user.id, ministry.id, relationship_type, approver_scope);

    db.prepare(
      "UPDATE users SET ministry_id = NULL, pending_ministry_id = ?, ministry_verified = 'pending' WHERE id = ?"
    ).run(ministry.id, user.id);

    // Notify King (30), King's Advisor (29), Prime Minister (28), Deputy PM (27), Ombudsman, and Supreme Admin
    const seniorApprovers = db
      .prepare(
        `SELECT u.id FROM users u
         LEFT JOIN ministries m ON m.id = u.ministry_id
         WHERE u.status = 'active' AND (u.role = 'supreme_admin' OR u.rank_level IN (27, 28, 29, 30) OR m.slug = 'ombudsman')`
      )
      .all() as Array<{ id: number }>;

    const notifiedIds = new Set<number>();
    for (const a of seniorApprovers) {
      if (a.id !== user.id) {
        notifiedIds.add(a.id);
      }
    }

    if (approver_scope === 'ministry_leader_and_oversight') {
      const targetMinisters = db
        .prepare(
          "SELECT id FROM users WHERE status = 'active' AND ministry_id = ? AND role = 'minister' AND rank_level != 25 AND ministry_verified = 'approved'"
        )
        .all(ministry.id) as Array<{ id: number }>;
      for (const m of targetMinisters) {
        if (m.id !== user.id) {
          notifiedIds.add(m.id);
        }
      }
    }

    for (const targetUid of notifiedIds) {
      createNotification(targetUid, notifTitle, notifMessage);
    }

    return Number(info.lastInsertRowid);
  });

  const reqId = tx();
  logAudit({
    actorName: user.full_name,
    actorGameId: user.game_id,
    actorRole: user.role,
    action: 'تقديم طلب ارتباط بالوزارة',
    target: ministry.name,
    newValue: `${rankName} (${user.rank_level})`,
  });

  res.status(201).json({ requestId: reqId, user: getUserById(user.id) });
});

app.get('/api/portal/ministry-verifications', requireAuth, (req: AuthedRequest, res) => {
  const user = req.authUser!;
  if ((user.rank_level === 25 || user.rank_level === 29) && user.role !== 'supreme_admin') {
    res.json({ requests: [] });
    return;
  }

  const isGlobalApprover =
    user.role === 'supreme_admin' ||
    user.role === 'admin_game' ||
    user.rank_level === 30 ||
    user.rank_level === 28 ||
    user.rank_level === 27 ||
    (user.ministry_slug === 'ombudsman' && user.ministry_verified === 'approved');

  if (isGlobalApprover) {
    const rows = db
      .prepare(
        `SELECT v.*, u.full_name,
                CASE WHEN u.rank_level = 30 THEN 'سري' WHEN ? = 'supreme_admin' THEN u.game_id ELSE 'محمي' END AS game_id,
                u.rank_level, r.rank_name, u.title,
                m.name AS requested_ministry_name, m.slug AS requested_ministry_slug
         FROM ministry_verification_requests v
         JOIN users u ON u.id = v.user_id
         LEFT JOIN gov_ranks r ON r.rank_number = u.rank_level
         JOIN ministries m ON m.id = v.requested_ministry_id
         ORDER BY CASE WHEN v.status = 'pending' THEN 0 ELSE 1 END, v.id DESC`
      )
      .all(user.role);
    res.json({ requests: rows });
    return;
  }

  if (user.role === 'minister' && user.ministry_verified === 'approved' && user.ministry_id) {
    const rows = db
      .prepare(
        `SELECT v.*, u.full_name,
                CASE WHEN u.rank_level = 30 THEN 'سري' ELSE 'محمي' END AS game_id,
                u.rank_level, r.rank_name, u.title,
                m.name AS requested_ministry_name, m.slug AS requested_ministry_slug
         FROM ministry_verification_requests v
         JOIN users u ON u.id = v.user_id
         LEFT JOIN gov_ranks r ON r.rank_number = u.rank_level
         JOIN ministries m ON m.id = v.requested_ministry_id
         WHERE v.requested_ministry_id = ? AND v.relationship_type = 'member'
         ORDER BY CASE WHEN v.status = 'pending' THEN 0 ELSE 1 END, v.id DESC`
      )
      .all(user.ministry_id);
    res.json({ requests: rows });
    return;
  }

  res.status(403).json({ error: 'ليست لديك صلاحية مراجعة طلبات التحقق من الوزارات.' });
});

app.patch('/api/portal/ministry-verifications/:id', requireAuth, async (req: AuthedRequest, res) => {
  const actor = req.authUser!;
  if (actor.rank_level === 25 && actor.role !== 'supreme_admin') {
    res.status(403).json({ error: 'نائب الوزير لا يملك صلاحية اعتماد أو رفض ارتباط الموظفين بالوزارات.' });
    return;
  }
  if (actor.rank_level === 29 && actor.role !== 'supreme_admin') {
    res.status(403).json({ error: 'ديوان مستشار الملك استشاري فقط ولا يملك صلاحية تعديل شؤون الموظفين.' });
    return;
  }

  const id = Number(req.params.id);
  const decision = req.body?.decision === 'approved' ? 'approved' : req.body?.decision === 'rejected' ? 'rejected' : null;
  const reviewer_note = cleanStr(req.body?.reviewer_note, 400);

  if (!Number.isInteger(id) || !decision) {
    res.status(400).json({ error: 'بيانات القرار غير صالحة.' });
    return;
  }

  const reqRow = db
    .prepare(
      `SELECT v.*, u.full_name, u.game_id, u.rank_level, u.role AS target_role, m.name AS ministry_name
       FROM ministry_verification_requests v
       JOIN users u ON u.id = v.user_id
       JOIN ministries m ON m.id = v.requested_ministry_id
       WHERE v.id = ?`
    )
    .get(id) as
    | {
        id: number;
        user_id: number;
        requested_ministry_id: number;
        relationship_type: string;
        approver_scope: string;
        status: string;
        full_name: string;
        game_id: string;
        rank_level: number;
        target_role: AppRole;
        ministry_name: string;
      }
    | undefined;

  if (!reqRow) {
    res.status(404).json({ error: 'طلب التحقق غير موجود.' });
    return;
  }
  if (!canApproveMinistryVerification(actor, reqRow)) {
    res.status(403).json({ error: 'ليست لديك الصلاحية لاعتماد هذا الطلب.' });
    return;
  }

  const tx = db.transaction(() => {
    db.prepare(
      "UPDATE ministry_verification_requests SET status = ?, reviewer_id = ?, reviewer_note = ?, reviewed_at = datetime('now') WHERE id = ?"
    ).run(decision, safeActorId(actor.id), reviewer_note, id);

    if (decision === 'approved') {
      const nextRole = deriveSingleRankRole(reqRow.rank_level, {
        preserveSpecialRole:
          reqRow.target_role === 'supreme_admin' || reqRow.target_role === 'admin_game'
            ? reqRow.target_role
            : undefined,
      });
      db.prepare(
        `UPDATE users
         SET ministry_id = ?, pending_ministry_id = NULL, ministry_verified = 'approved', is_preassigned = 1, role = ?
         WHERE id = ?`
      ).run(reqRow.requested_ministry_id, nextRole, reqRow.user_id);

      createNotification(
        reqRow.user_id,
        `تم تأكيد ارتباطك بـ ${reqRow.ministry_name}`,
        `تمت الموافقة على ارتباط رتبتك بـ (${reqRow.ministry_name}). يمكنك الآن الدخول إلى بوابتك.`
      );
    } else {
      db.prepare(
        "UPDATE users SET ministry_id = NULL, pending_ministry_id = NULL, ministry_verified = 'rejected' WHERE id = ?"
      ).run(reqRow.user_id);

      createNotification(
        reqRow.user_id,
        'تم رفض ارتباطك بالوزارة المختارة',
        `تم رفض طلب التحقق للالتحاق بـ (${reqRow.ministry_name}). توقفت صلاحيات الدخول حتى تختار الوزارة الصحيحة وتتم الموافقة عليها. ${reviewer_note}`
      );
    }
  });
  tx();

  if (decision === 'approved') {
    await pushEmployeeToAppsScript(reqRow.user_id);
  }

  logAudit({
    actorName: actor.full_name,
    actorGameId: actor.game_id,
    actorRole: actor.role,
    action: decision === 'approved' ? 'اعتماد ربط رتبة بوزارة' : 'رفض ربط رتبة بوزارة',
    target: `${reqRow.full_name} (${reqRow.game_id}) ← ${reqRow.ministry_name}`,
    reason: reviewer_note,
  });

  res.json({ ok: true });
});

app.get('/api/portal/my-join-requests', requireAuth, (req: AuthedRequest, res) => {
  const rows = db
    .prepare(
      `SELECT j.*, m.name AS target_ministry_name, m.slug AS target_ministry_slug
       FROM ministry_join_requests j
       JOIN ministries m ON m.id = j.target_ministry_id
       WHERE j.user_id = ?
       ORDER BY j.id DESC`
    )
    .all(req.authUser!.id);
  res.json({ requests: rows });
});

app.post('/api/portal/join-requests', requireAuth, (req: AuthedRequest, res) => {
  const user = req.authUser!;
  if (user.role === 'admin_game' || user.role === 'merchant') {
    res.status(403).json({ error: 'هذا الحساب غير مخصص لطلبات الانضمام الوزارية.' });
    return;
  }
  const target_ministry_id = Number(req.body?.target_ministry_id);
  const reason = cleanStr(req.body?.reason, 800);
  if (!Number.isInteger(target_ministry_id) || !reason) {
    res.status(400).json({ error: 'يرجى تحديد الوزارة المطلوبة وتوضيح سبب طلب الانضمام.' });
    return;
  }

  const ministry = db.prepare('SELECT id, slug, name FROM ministries WHERE id = ?').get(target_ministry_id) as
    | { id: number; slug: string; name: string }
    | undefined;
  if (!ministry) {
    res.status(404).json({ error: 'الوزارة المختارة غير موجودة.' });
    return;
  }
  if (['royal-court', 'king-advisor', 'government-cabinet'].includes(ministry.slug)) {
    res.status(400).json({ error: 'البوابات السيادية العليا لا تقبل طلبات انضمام مفتوحة.' });
    return;
  }

  const dup = db
    .prepare(
      "SELECT id FROM ministry_join_requests WHERE user_id = ? AND target_ministry_id = ? AND status = 'pending'"
    )
    .get(user.id, target_ministry_id);
  if (dup) {
    res.status(409).json({ error: 'لديك طلب انضمام قيد المراجعة بالفعل لهذه الوزارة.' });
    return;
  }

  const info = db
    .prepare(
      `INSERT INTO ministry_join_requests (user_id, target_ministry_id, requested_rank, reason, status)
       VALUES (?, ?, ?, ?, 'pending')`
    )
    .run(user.id, target_ministry_id, user.rank_level, reason);

  // Reaches ONLY target ministry's Minister (and Deputy for suggestion view)
  const targetLeaders = db
    .prepare(
      "SELECT id FROM users WHERE status = 'active' AND ministry_id = ? AND ministry_verified = 'approved' AND (role = 'minister' OR rank_level = 25)"
    )
    .all(target_ministry_id) as Array<{ id: number }>;

  for (const leader of targetLeaders) {
    createNotification(
      leader.id,
      `طلب انضمام جديد إلى ${ministry.name}`,
      `تقدم ${user.full_name} (ID: ${user.game_id}) بطلب انضمام إلى ${ministry.name}.`
    );
  }

  logAudit({
    actorName: user.full_name,
    actorGameId: user.game_id,
    actorRole: user.role,
    action: 'تقديم طلب انضمام لوزارة',
    target: ministry.name,
    reason,
  });

  const created = db.prepare('SELECT * FROM ministry_join_requests WHERE id = ?').get(Number(info.lastInsertRowid));
  res.status(201).json({ request: created });
});

// ============================================================================
// PORTAL NOTIFICATIONS, CIRCULARS & HR REQUESTS (RESIGN / TRANSFER)
// ============================================================================

app.get('/api/portal/notifications', requireAuth, (req: AuthedRequest, res) => {
  const rows = db
    .prepare('SELECT id, title, message, is_read, created_at FROM notifications WHERE user_id = ? ORDER BY id DESC LIMIT 30')
    .all(req.authUser!.id);
  res.json({ notifications: rows });
});

app.post('/api/portal/notifications/read-all', requireAuth, (req: AuthedRequest, res) => {
  db.prepare('UPDATE notifications SET is_read = 1 WHERE user_id = ?').run(req.authUser!.id);
  res.json({ ok: true });
});

app.get('/api/portal/circulars', requireAuth, (req: AuthedRequest, res) => {
  const user = req.authUser!;
  const rows =
    user.role === 'supreme_admin' || user.role === 'admin_game' || user.rank_level === 30
      ? db
          .prepare(
            `SELECT c.*, m.name AS ministry_name
             FROM circulars c
             LEFT JOIN ministries m ON m.id = c.ministry_id
             ORDER BY c.id DESC`
          )
          .all()
      : user.ministry_id
      ? db
          .prepare(
            `SELECT c.*, m.name AS ministry_name
             FROM circulars c
             LEFT JOIN ministries m ON m.id = c.ministry_id
             WHERE c.ministry_id = ? OR c.ministry_id IS NULL
             ORDER BY c.id DESC`
          )
          .all(user.ministry_id)
      : db
          .prepare(
            `SELECT c.*, m.name AS ministry_name
             FROM circulars c
             LEFT JOIN ministries m ON m.id = c.ministry_id
             WHERE c.ministry_id IS NULL
             ORDER BY c.id DESC`
          )
          .all();

  res.json({ circulars: rows });
});

// ============================================================================
// ENTITY PRIVATE WORKSPACE, ROLE SPECIALIZATION & SCOPED DOCUMENTS VAULT
// ============================================================================

app.get('/api/portal/my-entity-workspace', requireAuth, requireVerifiedMinistry, (req: AuthedRequest, res) => {
  const user = req.authUser!;
  const specialization = deriveSpecialization(user);

  const ministry = user.ministry_id
    ? db
        .prepare(
          'SELECT id, slug, name, category, leader_title, leader_name, COALESCE(icon_url, \'\') AS icon_url, description, display_order FROM ministries WHERE id = ?'
        )
        .get(user.ministry_id)
    : null;

  // Strictly only colleagues inside the same entity (NEVER expose another entity, NEVER expose King Game ID)
  const entityColleagues = user.ministry_id
    ? db
        .prepare(
          `SELECT u.id, u.full_name, u.title, u.rank_level, r.rank_name, u.status, u.badge_tier
           FROM users u
           LEFT JOIN gov_ranks r ON r.rank_number = u.rank_level
           WHERE u.ministry_id = ? AND u.status = 'active' AND u.ministry_verified = 'approved'
           ORDER BY u.rank_level DESC, u.id ASC`
        )
        .all(user.ministry_id)
    : [];

  const records =
    specialization.key === 'suspended'
      ? []
      : user.ministry_id
      ? db
          .prepare(
            `SELECT r.*, m.name AS ministry_name
             FROM specialization_records r
             LEFT JOIN ministries m ON m.id = r.ministry_id
             WHERE r.ministry_id = ? AND r.specialization_key = ?
             ORDER BY r.id DESC
             LIMIT 100`
          )
          .all(user.ministry_id, specialization.key)
      : db
          .prepare(
            `SELECT r.*, m.name AS ministry_name
             FROM specialization_records r
             LEFT JOIN ministries m ON m.id = r.ministry_id
             WHERE r.ministry_id IS NULL AND r.specialization_key = ? AND (r.created_by_user_id = ? OR r.assigned_user_id = ?)
             ORDER BY r.id DESC
             LIMIT 100`
          )
          .all(specialization.key, user.id, user.id);

  // Law student study curriculum (published approved laws only) + Internal Gov/Org Decisions
  const approvedLaws =
    specialization.key === 'law_student' || specialization.key === 'law_justice' || specialization.key === 'parliament'
      ? db
          .prepare(
            "SELECT id, code_number, title, category, version, summary, content, review_stage, published_at FROM laws WHERE review_stage IN ('رسمي - منشور في الجريدة', 'مصادق عليه') ORDER BY id ASC"
          )
          .all()
      : [];

  const internalLaws = db
    .prepare(
      `SELECT id, code_number, title, category, version, summary, content,
              'داخلي - يطبق بين الحكومة والمنظمات' AS review_stage,
              is_internal_applied, internal_applied_by, internal_applied_at, published_at
       FROM laws
       WHERE is_internal_applied = 1 AND review_stage NOT IN ('رسمي - منشور في الجريدة', 'مصادق عليه')
       ORDER BY id DESC`
    )
    .all();

  res.json({
    specialization,
    ministry,
    entityColleagues,
    records,
    approvedLaws,
    internalLaws,
  });
});

app.get('/api/portal/specialization-records', requireAuth, requireVerifiedMinistry, (req: AuthedRequest, res) => {
  const user = req.authUser!;
  const spec = deriveSpecialization(user);
  if (spec.key === 'suspended') {
    res.status(403).json({ error: 'حسابك موقوف إدارياً ولا يمكنك الوصول إلى سجلات الاختصاص.' });
    return;
  }

  const requestedMinId = req.query.ministry_id ? Number(req.query.ministry_id) : user.ministry_id;
  const requestedSpecKey = cleanStr(req.query.specialization_key, 40) || spec.key;

  if (user.role !== 'supreme_admin' && !isOversightMonitor(user)) {
    if (requestedMinId && user.ministry_id && requestedMinId !== user.ministry_id) {
      res.status(403).json({ error: 'لا يمكنك الاطلاع على ملفات جهة أخرى.' });
      return;
    }
    if (requestedSpecKey !== spec.key && !(user.role === 'minister' && user.ministry_id)) {
      res.status(403).json({ error: 'هذا القسم لا يطابق اختصاص رتبتك الحالية.' });
      return;
    }
  }

  const targetMinId =
    user.role === 'supreme_admin' || isOversightMonitor(user) ? requestedMinId : user.ministry_id;
  const rows = targetMinId
    ? db
        .prepare(
          `SELECT * FROM specialization_records
           WHERE ministry_id = ? AND specialization_key = ?
           ORDER BY id DESC LIMIT 120`
        )
        .all(targetMinId, requestedSpecKey)
    : db
        .prepare(
          `SELECT * FROM specialization_records
           WHERE ministry_id IS NULL AND specialization_key = ? AND created_by_user_id = ?
           ORDER BY id DESC LIMIT 120`
        )
        .all(requestedSpecKey, user.id);

  res.json({ records: rows, specialization: spec });
});

app.post('/api/portal/specialization-records', requireAuth, requireVerifiedMinistry, (req: AuthedRequest, res) => {
  const user = req.authUser!;
  const spec = deriveSpecialization(user);

  if (!spec.canManageRecords || spec.key === 'suspended') {
    res.status(403).json({ error: 'رتبتك أو وضعك الإداري الحالي لا يسمح بإنشاء ملفات في هذا الاختصاص.' });
    return;
  }

  const title = cleanStr(req.body?.title, 180);
  const details = cleanStr(req.body?.details, 2000);
  const media_url = sanitizeSafeMediaUrl(req.body?.media_url);
  const section_name = cleanStr(req.body?.section_name, 80);
  const meta_json = cleanStr(req.body?.meta_json, 1000) || '{}';
  const priority = ['عادي', 'مهم', 'عاجل'].includes(String(req.body?.priority))
    ? String(req.body.priority)
    : 'عادي';

  if (!title || !details) {
    res.status(400).json({ error: 'يرجى إدخال عنوان الملف وتفاصيله.' });
    return;
  }

  // Strictly enforce target specialization & ministry isolation
  const requestedSpec = cleanStr(req.body?.specialization_key, 40) || spec.key;
  if (user.role !== 'supreme_admin' && requestedSpec !== spec.key) {
    const isEntityLeader = (user.role === 'minister' || user.rank_level === 25) && Boolean(user.ministry_id);
    if (!isEntityLeader) {
      res.status(403).json({ error: 'لا يمكنك إنشاء سجل خارج اختصاص رتبتك الحالية.' });
      return;
    }
  }

  const targetMinistryId =
    user.role === 'supreme_admin' && req.body?.ministry_id ? Number(req.body.ministry_id) : user.ministry_id;

  if (
    user.role !== 'supreme_admin' &&
    req.body?.ministry_id !== undefined &&
    Number(req.body.ministry_id) !== user.ministry_id
  ) {
    res.status(403).json({ error: 'لا يمكنك إضافة سجلات لجهة أخرى.' });
    return;
  }

  const minRow = targetMinistryId
    ? (db.prepare('SELECT slug FROM ministries WHERE id = ?').get(targetMinistryId) as { slug: string } | undefined)
    : undefined;
  const meta = getEntityDocMeta(minRow?.slug || user.ministry_slug);
  const refCode = `${meta.code}-${crypto.randomInt(1000, 9999)}`;

  const info = db
    .prepare(
      `INSERT INTO specialization_records
         (ministry_id, specialization_key, section_name, meta_json, record_type, reference_code, title, details, status, priority, media_url, created_by_user_id, created_by_name)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'open', ?, ?, ?, ?)`
    )
    .run(
      targetMinistryId ?? null,
      requestedSpec,
      section_name,
      meta_json,
      spec.recordType,
      refCode,
      title,
      details,
      priority,
      media_url,
      safeActorId(user.id),
      user.full_name
    );

  logAudit({
    actorName: user.full_name,
    actorGameId: user.role === 'supreme_admin' ? 'HIDDEN' : user.game_id,
    actorRole: user.role,
    action: `إضافة ${spec.recordLabel}${section_name ? ` (${section_name})` : ''}`,
    target: `${refCode} — ${title}`,
    newValue: requestedSpec,
  });

  const created = db.prepare('SELECT * FROM specialization_records WHERE id = ?').get(Number(info.lastInsertRowid));
  res.status(201).json({ record: created });
});

app.patch('/api/portal/specialization-records/:id', requireAuth, requireVerifiedMinistry, (req: AuthedRequest, res) => {
  const user = req.authUser!;
  const spec = deriveSpecialization(user);
  if (!spec.canManageRecords || spec.key === 'suspended') {
    res.status(403).json({ error: 'لا تملك صلاحية تعديل هذه الملفات في وضعك الحالي.' });
    return;
  }

  const id = Number(req.params.id);
  const existing = db.prepare('SELECT * FROM specialization_records WHERE id = ?').get(id) as
    | {
        id: number;
        ministry_id: number | null;
        specialization_key: string;
        created_by_user_id: number | null;
      }
    | undefined;

  if (!existing) {
    res.status(404).json({ error: 'الملف غير موجود.' });
    return;
  }

  if (user.role !== 'supreme_admin') {
    if (existing.ministry_id !== user.ministry_id) {
      res.status(403).json({ error: 'لا يمكنك تعديل ملفات جهة أخرى.' });
      return;
    }
    if (existing.specialization_key !== spec.key && user.role !== 'minister' && user.rank_level !== 25) {
      res.status(403).json({ error: 'لا يمكنك تعديل ملف لا يتبع اختصاص رتبتك الحالية.' });
      return;
    }
  }

  const nextStatus = cleanStr(req.body?.status, 30);
  if (!['open', 'in_progress', 'completed', 'archived'].includes(nextStatus)) {
    res.status(400).json({ error: 'الحالة غير صالحة.' });
    return;
  }

  db.prepare("UPDATE specialization_records SET status = ?, updated_at = datetime('now') WHERE id = ?").run(
    nextStatus,
    id
  );
  const updated = db.prepare('SELECT * FROM specialization_records WHERE id = ?').get(id);
  res.json({ record: updated });
});

app.delete('/api/portal/specialization-records/:id', requireAuth, requireVerifiedMinistry, (req: AuthedRequest, res) => {
  const user = req.authUser!;
  const id = Number(req.params.id);
  const existing = db.prepare('SELECT id, ministry_id, created_by_user_id FROM specialization_records WHERE id = ?').get(id) as
    | { id: number; ministry_id: number | null; created_by_user_id: number | null }
    | undefined;
  if (!existing) {
    res.status(404).json({ error: 'الملف غير موجود.' });
    return;
  }
  const canDelete =
    user.role === 'supreme_admin' ||
    ((user.role === 'minister' || user.rank_level === 25) && existing.ministry_id === user.ministry_id) ||
    existing.created_by_user_id === user.id;
  if (!canDelete) {
    res.status(403).json({ error: 'لا يمكنك حذف هذا السجل.' });
    return;
  }
  db.prepare('DELETE FROM specialization_records WHERE id = ?').run(id);
  res.json({ ok: true });
});

function canUserSeeDocument(
  user: AuthenticatedUser,
  doc: { ministry_id: number | null; specialization_scope: string; uploaded_by_user_id: number | null }
): boolean {
  if (user.role === 'supreme_admin') return true;
  if (user.status !== 'active' || user.rank_level === 2) return false;
  if (user.rank_level === 30 && user.ministry_verified === 'approved') return true;

  if (user.ministry_verified !== 'approved' || !user.ministry_id) return false;
  if (doc.ministry_id !== user.ministry_id) return false;

  if (user.role === 'minister') return true;
  const spec = deriveSpecialization(user);
  return (
    doc.specialization_scope === 'all' ||
    doc.specialization_scope === spec.key ||
    doc.uploaded_by_user_id === user.id
  );
}

app.get('/api/documents', requireAuth, requireVerifiedMinistry, (req: AuthedRequest, res) => {
  const user = req.authUser!;
  if (user.status !== 'active' || user.rank_level === 2) {
    res.status(403).json({ error: 'حسابك موقوف إدارياً.' });
    return;
  }

  const allDocs = db
    .prepare(
      `SELECT id, serial_number, ministry_id, entity_code, entity_name, specialization_scope,
              title, doc_type, notes, filename, mime_type, file_size,
              uploaded_by_user_id, uploaded_by_name, drive_folder, drive_sync_status, created_at
       FROM entity_documents
       ORDER BY id DESC`
    )
    .all() as Array<{
    id: number;
    serial_number: string;
    ministry_id: number | null;
    entity_code: string;
    entity_name: string;
    specialization_scope: string;
    title: string;
    doc_type: string;
    notes: string;
    filename: string;
    mime_type: string;
    file_size: number;
    uploaded_by_user_id: number | null;
    uploaded_by_name: string;
    drive_folder: string;
    drive_sync_status: string;
    created_at: string;
  }>;

  const filterMinId = req.query.ministry_id ? Number(req.query.ministry_id) : null;
  const visible = allDocs.filter((doc) => {
    if (!canUserSeeDocument(user, doc)) return false;
    if (filterMinId && doc.ministry_id !== filterMinId) return false;
    return true;
  });

  res.json({
    documents: visible,
    specialization: deriveSpecialization(user),
  });
});

app.post('/api/documents', requireAuth, requireVerifiedMinistry, async (req: AuthedRequest, res) => {
  const user = req.authUser!;
  const spec = deriveSpecialization(user);

  const canUpload =
    user.role === 'supreme_admin' ||
    (user.ministry_verified === 'approved' &&
      user.status === 'active' &&
      user.rank_level !== 2 &&
      ((user.role === 'minister' && user.rank_level !== 25) || spec.canUploadDocs));

  if (!canUpload) {
    res.status(403).json({ error: 'صلاحيتك الحالية لا تسمح برفع مستندات جهوية.' });
    return;
  }

  let targetMinistryId: number | null = user.ministry_id;
  if (user.role === 'supreme_admin') {
    targetMinistryId =
      req.body?.ministry_id !== undefined && req.body.ministry_id !== null && req.body.ministry_id !== ''
        ? Number(req.body.ministry_id)
        : null;
  } else if (
    req.body?.ministry_id !== undefined &&
    req.body.ministry_id !== null &&
    Number(req.body.ministry_id) !== user.ministry_id
  ) {
    res.status(403).json({ error: 'لا يمكنك رفع مستندات خارج نطاق جهتك أو وزارتك.' });
    return;
  }

  if (!targetMinistryId && user.role !== 'supreme_admin') {
    res.status(403).json({ error: 'يجب أن تكون معيناً في جهة معتمدة لرفع المستندات.' });
    return;
  }

  const minRow = targetMinistryId
    ? (db.prepare('SELECT id, slug, name FROM ministries WHERE id = ?').get(targetMinistryId) as
        | { id: number; slug: string; name: string }
        | undefined)
    : undefined;
  if (targetMinistryId && !minRow) {
    res.status(404).json({ error: 'الجهة المختارة غير موجودة.' });
    return;
  }

  const title = cleanStr(req.body?.title, 180);
  const doc_type = cleanStr(req.body?.doc_type, 80) || 'مستند رسمي';
  const notes = cleanStr(req.body?.notes, 600);
  const rawFilename = cleanStr(req.body?.filename, 180);
  const fileBase64 = typeof req.body?.fileBase64 === 'string' ? req.body.fileBase64.trim() : '';

  if (!title || !rawFilename || !fileBase64) {
    res.status(400).json({ error: 'يرجى إدخال عنوان المستند وإرفاق ملف بصيغة PDF أو PNG أو JPG أو WEBP.' });
    return;
  }

  const allowedExt = new Map<string, string>([
    ['.pdf', 'application/pdf'],
    ['.png', 'image/png'],
    ['.jpg', 'image/jpeg'],
    ['.jpeg', 'image/jpeg'],
    ['.webp', 'image/webp'],
    ['.mp4', 'video/mp4'],
    ['.webm', 'video/webm'],
  ]);

  const ext = path.extname(rawFilename).toLowerCase();
  const mimeFromExt = allowedExt.get(ext);
  if (!mimeFromExt) {
    res.status(400).json({ error: 'الصيغ المسموحة فقط هي: PDF, PNG, JPG, WEBP, MP4, WEBM.' });
    return;
  }

  const strippedBase64 = fileBase64.replace(/^data:[^;]+;base64,/, '');
  const buffer = Buffer.from(strippedBase64, 'base64');
  if (buffer.length === 0 || buffer.length > 10 * 1024 * 1024) {
    res.status(400).json({ error: 'حجم الملف يجب ألا يتجاوز 10 ميجابايت.' });
    return;
  }

  // Validate magic bytes for PDF/PNG/JPG/WEBP/MP4/WEBM
  const isPdf = ext === '.pdf' && buffer.subarray(0, 4).toString('ascii') === '%PDF';
  const isPng = ext === '.png' && buffer[0] === 0x89 && buffer[1] === 0x50 && buffer[2] === 0x4e && buffer[3] === 0x47;
  const isJpg = (ext === '.jpg' || ext === '.jpeg') && buffer[0] === 0xff && buffer[1] === 0xd8;
  const isWebp =
    ext === '.webp' &&
    buffer.subarray(0, 4).toString('ascii') === 'RIFF' &&
    buffer.subarray(8, 12).toString('ascii') === 'WEBP';
  const isMp4 = ext === '.mp4' && buffer.length >= 12 && buffer.subarray(4, 8).toString('ascii') === 'ftyp';
  const isWebm =
    ext === '.webm' &&
    buffer.length >= 4 &&
    buffer[0] === 0x1a &&
    buffer[1] === 0x45 &&
    buffer[2] === 0xdf &&
    buffer[3] === 0xa3;

  if (!isPdf && !isPng && !isJpg && !isWebp && !isMp4 && !isWebm) {
    res.status(400).json({ error: 'محتوى الملف لا يطابق الصيغة المحددة (PDF/PNG/JPG/WEBP/MP4/WEBM).' });
    return;
  }

  const entityMeta = getEntityDocMeta(minRow?.slug, minRow?.name);
  const requestedScope = cleanStr(req.body?.specialization_scope, 40);
  const specialization_scope =
    user.role === 'supreme_admin' || (user.role === 'minister' && user.rank_level !== 25)
      ? requestedScope || 'all'
      : spec.key;

  const today = new Date().toISOString().slice(0, 10);
  const storedFilename = `${entityMeta.code}-${Date.now()}-${crypto.randomBytes(6).toString('hex')}${ext}`;
  const targetPath = path.resolve(entityDocsDir, storedFilename);
  if (!targetPath.startsWith(entityDocsDir + path.sep)) {
    res.status(400).json({ error: 'مسار الملف غير صالح.' });
    return;
  }
  fs.writeFileSync(targetPath, buffer);

  const driveFolder = `GOV-RP-KSA1-DRIVE/${entityMeta.folderName}`;

  const inserted = db.transaction(() => {
    const existingCountRow = db
      .prepare("SELECT COUNT(*) as c FROM entity_documents WHERE entity_code = ? AND serial_number LIKE ?")
      .get(entityMeta.code, `GOV-${entityMeta.code}-%-${today}`) as { c: number };

    let seq = existingCountRow.c + 1;
    let serialNumber = `GOV-${entityMeta.code}-${String(seq).padStart(3, '0')}-${today}`;
    while (db.prepare('SELECT id FROM entity_documents WHERE serial_number = ?').get(serialNumber)) {
      seq++;
      serialNumber = `GOV-${entityMeta.code}-${String(seq).padStart(3, '0')}-${today}`;
    }

    const info = db
      .prepare(
        `INSERT INTO entity_documents (
           serial_number, ministry_id, entity_code, entity_name, specialization_scope,
           title, doc_type, notes, filename, stored_filename, mime_type, file_size,
           uploaded_by_user_id, uploaded_by_name, drive_folder, drive_sync_status
         )
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'archived_locally')`
      )
      .run(
        serialNumber,
        minRow?.id ?? null,
        entityMeta.code,
        entityMeta.entityName,
        specialization_scope,
        title,
        doc_type,
        notes,
        path.basename(rawFilename),
        storedFilename,
        mimeFromExt,
        buffer.length,
        safeActorId(user.id),
        user.full_name,
        driveFolder
      );

    return {
      id: Number(info.lastInsertRowid),
      serialNumber,
    };
  })();

  const driveRes = await pushDocumentToAppsScript({
    serial_number: inserted.serialNumber,
    entity_code: entityMeta.code,
    entity_name: entityMeta.entityName,
    specialization_scope,
    title,
    doc_type,
    filename: path.basename(rawFilename),
    mime_type: mimeFromExt,
    uploaded_by_name: user.full_name,
    drive_folder: driveFolder,
    base64Data: buffer.length <= 2 * 1024 * 1024 ? strippedBase64 : undefined,
  });

  if (driveRes.ok) {
    db.prepare("UPDATE entity_documents SET drive_sync_status = 'synced_to_drive' WHERE id = ?").run(inserted.id);
  }

  logAudit({
    actorName: user.full_name,
    actorGameId: user.role === 'supreme_admin' ? 'HIDDEN' : user.game_id,
    actorRole: user.role,
    action: 'رفع مستند جهوي موثق',
    target: `${inserted.serialNumber} (${entityMeta.entityName})`,
    newValue: title,
  });

  const docRecord = db.prepare('SELECT * FROM entity_documents WHERE id = ?').get(inserted.id);
  res.status(201).json({ document: docRecord, driveMessage: driveRes.message });
});

app.get('/api/documents/:id/file', requireAuth, requireVerifiedMinistry, (req: AuthedRequest, res) => {
  const user = req.authUser!;
  const id = Number(req.params.id);
  if (!Number.isInteger(id) || id <= 0) {
    res.status(400).json({ error: 'معرف المستند غير صالح.' });
    return;
  }

  const doc = db.prepare('SELECT * FROM entity_documents WHERE id = ?').get(id) as
    | {
        id: number;
        serial_number: string;
        ministry_id: number | null;
        specialization_scope: string;
        uploaded_by_user_id: number | null;
        filename: string;
        stored_filename: string;
        mime_type: string;
      }
    | undefined;

  if (!doc) {
    res.status(404).json({ error: 'المستند غير موجود.' });
    return;
  }

  if (!canUserSeeDocument(user, doc)) {
    res.status(403).json({ error: 'غير مصرح لك بعرض هذا المستند.' });
    return;
  }

  const safeBase = path.basename(doc.stored_filename);
  const resolved = path.resolve(entityDocsDir, safeBase);
  if (!resolved.startsWith(entityDocsDir + path.sep) || !fs.existsSync(resolved)) {
    res.status(404).json({ error: 'ملف المستند غير موجود على الخادم.' });
    return;
  }

  const disposition = req.query.download === '1' ? 'attachment' : 'inline';
  res.setHeader('Content-Type', doc.mime_type);
  res.setHeader(
    'Content-Disposition',
    `${disposition}; filename="${doc.serial_number}${path.extname(safeBase)}"; filename*=UTF-8''${encodeURIComponent(doc.filename)}`
  );
  res.sendFile(resolved);
});

app.delete('/api/documents/:id', requireAuth, requireVerifiedMinistry, (req: AuthedRequest, res) => {
  const user = req.authUser!;
  const id = Number(req.params.id);
  const doc = db.prepare('SELECT * FROM entity_documents WHERE id = ?').get(id) as
    | {
        id: number;
        serial_number: string;
        ministry_id: number | null;
        stored_filename: string;
      }
    | undefined;
  if (!doc) {
    res.status(404).json({ error: 'المستند غير موجود.' });
    return;
  }

  const canDelete =
    user.role === 'supreme_admin' ||
    (user.role === 'minister' &&
      user.rank_level !== 25 &&
      user.ministry_verified === 'approved' &&
      doc.ministry_id === user.ministry_id);

  if (!canDelete) {
    res.status(403).json({ error: 'حذف المستند محصور بوزير الجهة المعنية أو Super Admin فقط.' });
    return;
  }

  const resolved = path.resolve(entityDocsDir, path.basename(doc.stored_filename));
  if (resolved.startsWith(entityDocsDir + path.sep) && fs.existsSync(resolved)) {
    try {
      fs.unlinkSync(resolved);
    } catch {
      // continue metadata deletion
    }
  }
  db.prepare('DELETE FROM entity_documents WHERE id = ?').run(id);
  res.json({ ok: true });
});

app.get('/api/portal/hr-requests', requireAuth, (req: AuthedRequest, res) => {
  const user = req.authUser!;
  if (user.role === 'supreme_admin' || user.role === 'admin_game') {
    const rows = db
      .prepare(
        `SELECT r.*, u.full_name, u.game_id, u.ministry_id AS current_ministry_id,
                u.rank_level AS current_rank_level, u.title AS current_title,
                cm.name AS current_ministry_name, tm.name AS target_ministry_name
         FROM hr_requests r
         JOIN users u ON u.id = r.user_id
         LEFT JOIN ministries cm ON cm.id = u.ministry_id
         LEFT JOIN ministries tm ON tm.id = r.target_ministry_id
         ORDER BY CASE WHEN r.status IN ('pending', 'pending_super_admin') THEN 0 ELSE 1 END, r.id DESC`
      )
      .all();
    res.json({ requests: rows });
    return;
  }

  if (user.role === 'minister' && user.ministry_id) {
    const rows = db
      .prepare(
        `SELECT r.*, u.full_name, u.ministry_id AS current_ministry_id,
                u.rank_level AS current_rank_level, u.title AS current_title,
                cm.name AS current_ministry_name, tm.name AS target_ministry_name
         FROM hr_requests r
         JOIN users u ON u.id = r.user_id
         LEFT JOIN ministries cm ON cm.id = u.ministry_id
         LEFT JOIN ministries tm ON tm.id = r.target_ministry_id
         WHERE u.ministry_id = ? OR r.target_ministry_id = ? OR r.user_id = ?
         ORDER BY CASE WHEN r.status IN ('pending', 'pending_super_admin') THEN 0 ELSE 1 END, r.id DESC`
      )
      .all(user.ministry_id, user.ministry_id, user.id);
    res.json({ requests: rows });
    return;
  }

  const rows = db
    .prepare(
      `SELECT r.*, u.full_name, u.ministry_id AS current_ministry_id,
              u.rank_level AS current_rank_level, u.title AS current_title,
              cm.name AS current_ministry_name, tm.name AS target_ministry_name
       FROM hr_requests r
       JOIN users u ON u.id = r.user_id
       LEFT JOIN ministries cm ON cm.id = u.ministry_id
       LEFT JOIN ministries tm ON tm.id = r.target_ministry_id
       WHERE r.user_id = ?
       ORDER BY r.id DESC`
    )
    .all(user.id);
  res.json({ requests: rows });
});

app.post('/api/portal/hr-requests', requireAuth, requireVerifiedMinistry, requireRoles(['employee', 'minister']), (req: AuthedRequest, res) => {
  const request_type = req.body?.request_type === 'transfer' ? 'transfer' : 'resignation';
  const reason = cleanStr(req.body?.reason, 1000);
  const target_ministry_id =
    request_type === 'transfer' && Number.isInteger(Number(req.body?.target_ministry_id))
      ? Number(req.body.target_ministry_id)
      : null;

  if (!reason) {
    res.status(400).json({ error: 'يرجى توضيح مبررات الطلب.' });
    return;
  }
  if (request_type === 'transfer' && !target_ministry_id) {
    res.status(400).json({ error: 'يرجى تحديد الجهة المطلوب النقل إليها.' });
    return;
  }

  let target_rank: number | null = null;
  let target_title: string | null = null;

  if (request_type === 'transfer' && target_ministry_id) {
    const minExists = db.prepare('SELECT id, name FROM ministries WHERE id = ?').get(target_ministry_id) as
      | { id: number; name: string }
      | undefined;
    if (!minExists) {
      res.status(404).json({ error: 'الوزارة الهدف غير موجودة.' });
      return;
    }

    const resolvedTarget = resolveBidirectionalRankTitle({
      rankLevel: req.body?.target_rank ?? req.authUser!.rank_level,
      title: req.body?.target_title ?? req.authUser!.title,
      syncMode: req.body?.syncMode === 'by_title' || req.body?.syncMode === 'by_rank' ? req.body.syncMode : 'auto',
      currentRankLevel: req.authUser!.rank_level,
      currentTitle: req.authUser!.title,
    });
    target_rank = resolvedTarget.rank_level;
    target_title = resolvedTarget.title;
  }

  const info = db
    .prepare(
      `INSERT INTO hr_requests
         (user_id, request_type, target_ministry_id, target_rank, target_title, reason, status, minister_status, super_admin_status)
       VALUES (?, ?, ?, ?, ?, ?, 'pending', 'pending', 'pending')`
    )
    .run(req.authUser!.id, request_type, target_ministry_id, target_rank, target_title, reason);

  // Notify relevant Minister(s) + Super Admin
  const notifyUserIds = new Set<number>();
  const ministryIdsToNotify = [req.authUser!.ministry_id, target_ministry_id].filter((x): x is number => Boolean(x));
  for (const minId of ministryIdsToNotify) {
    const ministers = db
      .prepare("SELECT id FROM users WHERE status = 'active' AND ministry_id = ? AND role = 'minister' AND rank_level != 25")
      .all(minId) as Array<{ id: number }>;
    for (const m of ministers) {
      if (m.id !== req.authUser!.id) notifyUserIds.add(m.id);
    }
  }
  const admins = db.prepare("SELECT id FROM users WHERE status = 'active' AND role = 'supreme_admin'").all() as Array<{ id: number }>;
  for (const a of admins) {
    if (a.id !== req.authUser!.id) notifyUserIds.add(a.id);
  }
  for (const uid of notifyUserIds) {
    createNotification(
      uid,
      request_type === 'transfer' ? 'طلب نقل إداري جديد (موافقة مزدوجة)' : 'طلب استقالة جديد',
      `تقدم ${req.authUser!.full_name} بطلب ${request_type === 'transfer' ? `نقل إلى الرتبة ${target_rank} (${target_title})` : 'استقالة'}.`
    );
  }

  logAudit({
    actorName: req.authUser!.full_name,
    actorGameId: req.authUser!.game_id,
    actorRole: req.authUser!.role,
    action: request_type === 'resignation' ? 'رفع طلب استقالة' : 'رفع طلب نقل',
    target: req.authUser!.ministry_name || 'الحكومة',
    newValue: target_rank ? `رتبة ${target_rank} — ${target_title}` : undefined,
    reason,
  });

  const created = db.prepare('SELECT * FROM hr_requests WHERE id = ?').get(Number(info.lastInsertRowid));
  res.status(201).json({ request: created });
});

app.patch('/api/portal/hr-requests/:id', requireAuth, requireVerifiedMinistry, requireRoles(['supreme_admin', 'minister']), async (req: AuthedRequest, res) => {
  const actor = req.authUser!;
  if (actor.rank_level === 25 && actor.role !== 'supreme_admin') {
    res.status(403).json({ error: 'البت في طلبات النقل والاستقالة حصري للوزير فقط.' });
    return;
  }
  const id = Number(req.params.id);
  const decision = req.body?.status === 'approved' ? 'approved' : req.body?.status === 'rejected' ? 'rejected' : null;
  const reviewer_note = cleanStr(req.body?.reviewer_note, 500);

  if (!Number.isInteger(id) || !decision) {
    res.status(400).json({ error: 'بيانات المراجعة غير صالحة.' });
    return;
  }

  const reqRow = db
    .prepare(
      `SELECT r.*, u.ministry_id AS user_ministry_id, u.full_name, u.game_id,
              u.role AS user_role, u.rank_level AS user_rank_level, u.title AS user_title,
              m.slug AS user_ministry_slug, tm.name AS target_ministry_name
       FROM hr_requests r
       JOIN users u ON u.id = r.user_id
       LEFT JOIN ministries m ON m.id = u.ministry_id
       LEFT JOIN ministries tm ON tm.id = r.target_ministry_id
       WHERE r.id = ?`
    )
    .get(id) as
    | {
        id: number;
        user_id: number;
        full_name: string;
        game_id: string;
        user_role: AppRole;
        user_rank_level: number;
        user_title: string;
        request_type: 'resignation' | 'transfer';
        target_ministry_id: number | null;
        target_rank: number | null;
        target_title: string | null;
        status: string;
        minister_status: string | null;
        super_admin_status: string | null;
        user_ministry_id: number | null;
        user_ministry_slug: string | null;
        target_ministry_name: string | null;
      }
    | undefined;

  if (!reqRow) {
    res.status(404).json({ error: 'الطلب غير موجود.' });
    return;
  }
  if (reqRow.status === 'approved' || reqRow.status === 'rejected') {
    res.status(400).json({ error: 'تم البت النهائي في هذا الطلب مسبقاً.' });
    return;
  }

  const isMinisterInvolved =
    actor.role === 'minister' &&
    Boolean(actor.ministry_id) &&
    (reqRow.user_ministry_id === actor.ministry_id || reqRow.target_ministry_id === actor.ministry_id);

  if (actor.role === 'minister' && !isMinisterInvolved) {
    res.status(403).json({ error: 'لا يمكنك البت في طلبات موظفي جهة أخرى.' });
    return;
  }

  let finalizedTransfer = false;
  let finalizedResignation = false;
  let responseMessage = 'تم تسجيل القرار الإداري.';

  const finalizeTransfer = () => {
    if (!reqRow.target_ministry_id) return;
    const resolved = resolveBidirectionalRankTitle({
      rankLevel: reqRow.target_rank ?? reqRow.user_rank_level,
      title: reqRow.target_title ?? reqRow.user_title,
      syncMode: 'by_rank',
      currentRankLevel: reqRow.user_rank_level,
      currentTitle: reqRow.user_title,
    });
    const nextRole = deriveSingleRankRole(resolved.rank_level, {
      preserveSpecialRole:
        reqRow.user_role === 'supreme_admin' || reqRow.user_role === 'admin_game'
          ? reqRow.user_role
          : undefined,
    });

    db.prepare(
      "UPDATE hr_requests SET status = 'approved', minister_status = 'approved', super_admin_status = 'approved', reviewer_note = ?, reviewed_at = datetime('now') WHERE id = ?"
    ).run(reviewer_note, id);

    db.prepare(
      `UPDATE users
       SET ministry_id = ?, rank_level = ?, title = ?, role = ?,
           ministry_verified = 'approved', is_preassigned = 1, pending_ministry_id = NULL
       WHERE id = ?`
    ).run(reqRow.target_ministry_id, resolved.rank_level, resolved.title, nextRole, reqRow.user_id);

    createNotification(
      reqRow.user_id,
      'اعتماد النقل النهائي وتحديث الصلاحيات',
      `تمت الموافقة المزدوجة (الوزير + Super Admin) على نقلك إلى ${reqRow.target_ministry_name || 'الجهة الجديدة'} برتبة (${resolved.rank_level}) ${resolved.title}. ${reviewer_note}`
    );
    finalizedTransfer = true;
    responseMessage = 'تمت الموافقة النهائية على النقل وتحديث الرتبة والوزارة والصلاحيات والمزامنة مع القاعدة.';
  };

  const tx = db.transaction(() => {
    if (decision === 'rejected') {
      if (actor.role === 'minister') {
        db.prepare(
          "UPDATE hr_requests SET status = 'rejected', minister_status = 'rejected', minister_reviewer_id = ?, minister_reviewed_at = datetime('now'), reviewer_note = ?, reviewed_at = datetime('now') WHERE id = ?"
        ).run(safeActorId(actor.id), reviewer_note, id);
      } else {
        db.prepare(
          "UPDATE hr_requests SET status = 'rejected', super_admin_status = 'rejected', super_admin_reviewed_at = datetime('now'), reviewer_note = ?, reviewed_at = datetime('now') WHERE id = ?"
        ).run(reviewer_note, id);
      }
      createNotification(reqRow.user_id, 'رفض الطلب الإداري', `تم رفض الطلب الإداري دون تغيير بياناتك الحالية. ${reviewer_note}`);
      responseMessage = 'تم رفض الطلب مع بقاء بيانات الموظف كما هي.';
      return;
    }

    if (reqRow.request_type === 'resignation') {
      db.prepare(
        "UPDATE hr_requests SET status = 'approved', reviewer_note = ?, reviewed_at = datetime('now') WHERE id = ?"
      ).run(reviewer_note, id);
      db.prepare(
        "UPDATE users SET status = 'resigned', ministry_id = NULL, is_preassigned = 0, ministry_verified = 'unassigned' WHERE id = ?"
      ).run(reqRow.user_id);
      recordEmployeeArchiveAndSyncCitizen({
        gameId: reqRow.game_id,
        fullName: reqRow.full_name,
        actionType: 'resigned',
        ministryId: reqRow.user_ministry_id,
        ministryName: reqRow.user_ministry_slug || '',
        rankLevel: reqRow.user_rank_level,
        title: reqRow.user_title,
        reason: reviewer_note || 'اعتماد الاستقالة',
        recordedBy: actor.full_name,
        moveToCitizen: true,
      });
      createNotification(reqRow.user_id, 'اعتماد الاستقالة', `تم قبول طلب الاستقالة وأرشفة الخدمة. ${reviewer_note}`);
      finalizedResignation = true;
      responseMessage = 'تم اعتماد الاستقالة وأرشفة الموظف ونقله إلى سجل المواطنين.';
      return;
    }

    // Dual-approval external transfer workflow: requires BOTH Minister AND Super Admin
    if (actor.role === 'minister') {
      db.prepare(
        "UPDATE hr_requests SET minister_status = 'approved', minister_reviewer_id = ?, minister_reviewed_at = datetime('now'), reviewer_note = CASE WHEN ? != '' THEN ? ELSE reviewer_note END WHERE id = ?"
      ).run(safeActorId(actor.id), reviewer_note, reviewer_note, id);

      if (reqRow.super_admin_status === 'approved') {
        finalizeTransfer();
      } else {
        db.prepare("UPDATE hr_requests SET status = 'pending_super_admin' WHERE id = ?").run(id);
        createNotification(
          reqRow.user_id,
          'موافقة الوزير على طلب النقل',
          `وافق معالي الوزير على طلب نقلك إلى ${reqRow.target_ministry_name || 'الجهة المطلوبة'}، والطلب الآن بانتظار موافقة Super Admin النهائية.`
        );
        responseMessage = 'تمت موافقة الوزير — الطلب الآن بانتظار الاعتماد النهائي من Super Admin (/admin).';
      }
    } else {
      // actor.role === 'supreme_admin'
      db.prepare(
        "UPDATE hr_requests SET super_admin_status = 'approved', super_admin_reviewed_at = datetime('now'), reviewer_note = CASE WHEN ? != '' THEN ? ELSE reviewer_note END WHERE id = ?"
      ).run(reviewer_note, reviewer_note, id);

      if (reqRow.minister_status === 'approved') {
        finalizeTransfer();
      } else {
        db.prepare("UPDATE hr_requests SET status = 'pending' WHERE id = ?").run(id);
        responseMessage = 'تم تسجيل موافقة Super Admin — لا يتم تنفيذ النقل إلا بعد موافقة الوزير المختص أيضاً.';
      }
    }
  });
  tx();

  let syncResult = null;
  if (finalizedTransfer || finalizedResignation) {
    syncResult = await pushEmployeeToAppsScript(reqRow.user_id);
  }

  logAudit({
    actorName: actor.full_name,
    actorGameId: actor.role === 'supreme_admin' && actor.id <= 0 ? 'HIDDEN' : actor.game_id,
    actorRole: actor.role,
    action: `${decision === 'approved' ? 'موافقة' : 'رفض'} ${reqRow.request_type === 'resignation' ? 'استقالة' : 'نقل مزدوج الاعتماد'}`,
    target: reqRow.full_name,
    newValue: finalizedTransfer ? `نقل معتمد إلى ${reqRow.target_ministry_name || ''}` : responseMessage,
    reason: reviewer_note,
  });

  res.json({ ok: true, finalized: finalizedTransfer || finalizedResignation, message: responseMessage, syncResult });
});

// ============================================================================
// TRAINEE EXAMS FLOW
// ============================================================================

app.get('/api/exams/available', requireAuth, requireVerifiedMinistry, (req: AuthedRequest, res) => {
  const exams = db
    .prepare(
      `SELECT e.id, e.ministry_id, e.title, e.description, e.duration_minutes, e.passing_score, e.is_active,
              m.name AS ministry_name, m.slug AS ministry_slug, m.category AS ministry_category, m.leader_name,
              (SELECT COUNT(*) FROM exam_questions q WHERE q.exam_id = e.id) AS question_count
       FROM exams e
       JOIN ministries m ON m.id = e.ministry_id
       WHERE e.is_active = 1 AND m.accepting_trainees = 1
       ORDER BY m.display_order ASC`
    )
    .all();

  const mySubmissions = db
    .prepare(
      `SELECT s.id, s.exam_id, s.ministry_id, s.score_percent, s.earned_points, s.total_points, s.status, s.reviewer_note, s.submitted_at, s.reviewed_at,
              m.name AS ministry_name, e.title AS exam_title
       FROM exam_submissions s
       JOIN ministries m ON m.id = s.ministry_id
       JOIN exams e ON e.id = s.exam_id
       WHERE s.trainee_user_id = ?
       ORDER BY s.id DESC`
    )
    .all(req.authUser!.id);

  res.json({ exams, mySubmissions });
});

app.get('/api/exams/:examId/start', requireAuth, requireVerifiedMinistry, requireRoles(['trainee', 'employee', 'supreme_admin']), (req: AuthedRequest, res) => {
  const examId = Number(req.params.examId);
  const exam = db
    .prepare(
      `SELECT e.id, e.ministry_id, e.title, e.description, e.duration_minutes, e.passing_score, e.is_active,
              m.name AS ministry_name
       FROM exams e JOIN ministries m ON m.id = e.ministry_id
       WHERE e.id = ? AND e.is_active = 1`
    )
    .get(examId);

  if (!exam) {
    res.status(404).json({ error: 'الاختبار غير متاح حالياً.' });
    return;
  }

  const questions = db
    .prepare(
      `SELECT id, question_text, option_a, option_b, option_c, option_d, points
       FROM exam_questions WHERE exam_id = ? ORDER BY id ASC`
    )
    .all(examId);

  res.json({ exam, questions });
});

app.post('/api/exams/:examId/submit', requireAuth, requireVerifiedMinistry, requireRoles(['trainee', 'employee', 'supreme_admin']), (req: AuthedRequest, res) => {
  const examId = Number(req.params.examId);
  const answers = req.body?.answers as Record<string, string> | undefined;
  if (!answers || typeof answers !== 'object') {
    res.status(400).json({ error: 'صيغة الإجابات غير صالحة.' });
    return;
  }

  const exam = db
    .prepare('SELECT id, ministry_id, title FROM exams WHERE id = ? AND is_active = 1')
    .get(examId) as { id: number; ministry_id: number; title: string } | undefined;

  if (!exam) {
    res.status(404).json({ error: 'الاختبار غير موجود.' });
    return;
  }

  const existingPending = db
    .prepare("SELECT id FROM exam_submissions WHERE exam_id = ? AND trainee_user_id = ? AND status = 'pending'")
    .get(examId, req.authUser!.id);
  if (existingPending) {
    res.status(409).json({ error: 'لديك طلب تقديم قيد المراجعة بالفعل لهذه الجهة.' });
    return;
  }

  const questions = db
    .prepare('SELECT id, correct_option, points FROM exam_questions WHERE exam_id = ?')
    .all(examId) as Array<{ id: number; correct_option: string; points: number }>;

  if (questions.length === 0) {
    res.status(400).json({ error: 'لا توجد أسئلة مسجلة في هذا الاختبار حالياً.' });
    return;
  }

  let earned_points = 0;
  let total_points = 0;
  const sanitizedAnswers: Record<string, string> = {};

  for (const q of questions) {
    total_points += q.points;
    const chosen = typeof answers[String(q.id)] === 'string' ? answers[String(q.id)].toUpperCase() : '';
    if (['A', 'B', 'C', 'D'].includes(chosen)) {
      sanitizedAnswers[String(q.id)] = chosen;
      if (chosen === q.correct_option) {
        earned_points += q.points;
      }
    }
  }

  const score_percent = total_points > 0 ? Math.round((earned_points / total_points) * 100) : 0;

  const info = db
    .prepare(
      `INSERT INTO exam_submissions (exam_id, ministry_id, trainee_user_id, answers_json, score_percent, earned_points, total_points, status)
       VALUES (?, ?, ?, ?, ?, ?, ?, 'pending')`
    )
    .run(
      exam.id,
      exam.ministry_id,
      req.authUser!.id,
      JSON.stringify(sanitizedAnswers),
      score_percent,
      earned_points,
      total_points
    );

  createNotification(
    req.authUser!.id,
    'تم استلام إجابات الاختبار الوزاري',
    `أتممت ${exam.title} بنسبة ${score_percent}%. ملفك الآن لدى معالي الوزير المختص للاعتماد.`
  );

  const submission = db.prepare('SELECT * FROM exam_submissions WHERE id = ?').get(Number(info.lastInsertRowid));
  res.status(201).json({ submission });
});

// ============================================================================
// MINISTRY OF EMPLOYMENT (WHITELIST) & MINISTER WORKSPACES (WITH STRICT OMBUDSMAN SEPARATION)
// ============================================================================

function canAccessEmploymentHR(user: AuthedRequest['authUser']): boolean {
  if (!user) return false;
  if (user.role === 'supreme_admin') return true;
  return (
    user.role === 'minister' &&
    user.rank_level !== 25 &&
    user.ministry_verified === 'approved' &&
    user.ministry_slug === 'ministry-employment'
  );
}

app.get('/api/hr/whitelist', requireAuth, requireVerifiedMinistry, (req: AuthedRequest, res) => {
  if (!canAccessEmploymentHR(req.authUser) && req.authUser!.rank_level !== 30) {
    res.status(403).json({ error: 'صلاحية حصرية لوزارة التشغيل و Super Admin والديوان الملكي.' });
    return;
  }

  const entries = db
    .prepare(
      `SELECT w.id, w.game_id, w.full_name, w.training_date, w.target_role, w.target_ministry_id,
              w.target_rank, w.target_title, w.used_at, w.created_at,
              m.name AS target_ministry_name, creator.full_name AS created_by_name
       FROM whitelist_entries w
       LEFT JOIN ministries m ON m.id = w.target_ministry_id
       LEFT JOIN users creator ON creator.id = w.created_by_id
       ORDER BY w.id DESC`
    )
    .all();

  res.json({ entries });
});

app.post('/api/hr/whitelist', requireAuth, requireVerifiedMinistry, (req: AuthedRequest, res) => {
  if (!canAccessEmploymentHR(req.authUser)) {
    res.status(403).json({ error: 'صلاحية حصرية لوزارة التشغيل و Super Admin.' });
    return;
  }

  const game_id = cleanStr(req.body?.game_id, 30);
  const full_name = cleanStr(req.body?.full_name, 100);
  const training_date = cleanStr(req.body?.training_date, 30) || new Date().toISOString().slice(0, 10);
  let target_role = cleanStr(req.body?.target_role, 30) as AppRole;
  const target_ministry_id = req.body?.target_ministry_id ? Number(req.body.target_ministry_id) : null;
  let target_rank = Number(req.body?.target_rank) || 3;
  const target_title = cleanStr(req.body?.target_title, 80) || 'متدرب حكومي';

  const allowedRoles: AppRole[] = ['supreme_admin', 'minister', 'employee', 'trainee', 'admin_game', 'merchant'];
  if (req.authUser!.role !== 'supreme_admin') {
    target_role = 'trainee';
    target_rank = 3;
  } else {
    if (!allowedRoles.includes(target_role)) {
      target_role = 'trainee';
    }
    target_rank = Math.max(1, Math.min(30, target_rank));
  }

  if (!game_id || !full_name) {
    res.status(400).json({ error: 'يرجى إدخال الاسم داخل اللعبة ورقم الهوية.' });
    return;
  }
  if (!isEnglishFullName(full_name)) {
    res.status(400).json({ error: 'يجب كتابة اسم الموظف بالإنجليزية فقط بصيغة FirstName LastName مثال: Nasser NasFar' });
    return;
  }

  const existingWhitelist = db.prepare('SELECT id FROM whitelist_entries WHERE game_id = ?').get(game_id);
  const existingActiveUser = db
    .prepare('SELECT id FROM users WHERE game_id = ? AND password_hash IS NOT NULL')
    .get(game_id);

  if (existingWhitelist || existingActiveUser) {
    res.status(409).json({ error: 'رقم الهوية مسجل مسبقاً في القائمة البيضاء أو الحسابات المفعلة.' });
    return;
  }

  const plainCode = generateActivationCode();
  const codeHash = hashActivationCode(plainCode);

  const info = db
    .prepare(
      `INSERT INTO whitelist_entries (game_id, full_name, training_date, target_role, target_ministry_id, target_rank, target_title, activation_code_hash, created_by_id)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
    )
    .run(
      game_id,
      full_name,
      training_date,
      target_role,
      target_ministry_id,
      target_rank,
      target_title,
      codeHash,
      safeActorId(req.authUser!.id)
    );

  logAudit({
    actorName: req.authUser!.full_name,
    actorGameId: req.authUser!.game_id,
    actorRole: req.authUser!.role,
    action: 'إدراج في القائمة البيضاء',
    target: `${full_name} (${game_id})`,
    newValue: `${target_role} · رتبة ${target_rank}`,
  });

  const created = db
    .prepare(
      `SELECT w.id, w.game_id, w.full_name, w.training_date, w.target_role, w.target_ministry_id,
              w.target_rank, w.target_title, w.used_at, w.created_at, m.name AS target_ministry_name
       FROM whitelist_entries w
       LEFT JOIN ministries m ON m.id = w.target_ministry_id
       WHERE w.id = ?`
    )
    .get(Number(info.lastInsertRowid));

  res.status(201).json({ entry: created, activationCode: plainCode });
});

app.post('/api/hr/whitelist/:id/regenerate', requireAuth, requireVerifiedMinistry, (req: AuthedRequest, res) => {
  if (!canAccessEmploymentHR(req.authUser)) {
    res.status(403).json({ error: 'صلاحية حصرية لوزارة التشغيل و Super Admin.' });
    return;
  }
  const id = Number(req.params.id);
  const row = db.prepare('SELECT id, used_at FROM whitelist_entries WHERE id = ?').get(id) as
    | { id: number; used_at: string | null }
    | undefined;
  if (!row || row.used_at) {
    res.status(400).json({ error: 'السجل غير موجود أو تم تفعيله مسبقاً.' });
    return;
  }
  const plainCode = generateActivationCode();
  db.prepare('UPDATE whitelist_entries SET activation_code_hash = ? WHERE id = ?').run(
    hashActivationCode(plainCode),
    id
  );
  res.json({ activationCode: plainCode });
});

function isOversightMonitor(user: AuthenticatedUser): boolean {
  return (
    user.role === 'supreme_admin' ||
    user.role === 'admin_game' ||
    user.rank_level === 30 ||
    user.rank_level === 28 ||
    user.rank_level === 27 ||
    (user.ministry_slug === 'ombudsman' && user.ministry_verified === 'approved')
  );
}

function isTargetMinistryActualMinister(user: AuthenticatedUser, targetMinistryId: number): boolean {
  if (user.role === 'supreme_admin') return true;
  if (user.rank_level === 25) return false;
  return user.role === 'minister' && user.ministry_verified === 'approved' && user.ministry_id === targetMinistryId;
}

// Minister Workspace (Strict ministry isolation, Deputy 25 read+suggest only, PM/Ombudsman cross-ministry oversight read-only)
app.get('/api/ministry-admin/workspace', requireAuth, requireVerifiedMinistry, (req: AuthedRequest, res) => {
  const user = req.authUser!;
  const isDeputy = user.rank_level === 25 && user.role !== 'supreme_admin';
  const isOwnLeader =
    (user.role === 'minister' || user.rank_level === 25) &&
    user.ministry_verified === 'approved' &&
    Boolean(user.ministry_id);
  const hasOversight = isOversightMonitor(user);

  if (user.role !== 'supreme_admin' && !isOwnLeader && !hasOversight) {
    res.status(403).json({ error: 'هذه البوابة محصورة بوزير الجهة ونائبه أو جهات الرقابة الحكومية.' });
    return;
  }

  const requestedMinId = req.query.ministry_id ? Number(req.query.ministry_id) : user.ministry_id;
  if (
    user.role !== 'supreme_admin' &&
    !hasOversight &&
    requestedMinId &&
    user.ministry_id &&
    requestedMinId !== user.ministry_id
  ) {
    res.status(403).json({ error: 'لا يمكنك الاطلاع على بيانات وزارة أخرى.' });
    return;
  }

  const targetMinistryId =
    user.role === 'supreme_admin' || hasOversight
      ? requestedMinId || user.ministry_id
      : user.ministry_id;

  if (!targetMinistryId) {
    res.status(400).json({ error: 'لم يتم تحديد الوزارة المطلوبة.' });
    return;
  }

  const ministry = db.prepare('SELECT * FROM ministries WHERE id = ?').get(targetMinistryId) as
    | { id: number; slug: string; name: string }
    | undefined;

  if (!ministry) {
    res.status(404).json({ error: 'الجهة غير موجودة.' });
    return;
  }

  const isOversightReadOnly =
    user.role !== 'supreme_admin' && (isDeputy || user.ministry_id !== targetMinistryId || user.role !== 'minister');

  let exam = db.prepare('SELECT * FROM exams WHERE ministry_id = ?').get(targetMinistryId) as
    | { id: number; ministry_id: number; title: string; description: string; duration_minutes: number; passing_score: number; is_active: number }
    | undefined;

  if (!exam) {
    const info = db
      .prepare(
        `INSERT INTO exams (ministry_id, title, description, duration_minutes, passing_score, is_active)
         VALUES (?, ?, ?, 10, 60, 0)`
      )
      .run(targetMinistryId, `اختبار القبول — ${ministry.name}`, `اختبار القبول التخصصي للالتحاق بـ ${ministry.name}`);
    exam = db.prepare('SELECT * FROM exams WHERE id = ?').get(Number(info.lastInsertRowid)) as typeof exam;
  }

  const questions = exam
    ? db.prepare('SELECT * FROM exam_questions WHERE exam_id = ? ORDER BY id ASC').all(exam.id)
    : [];

  const submissions = db
    .prepare(
      `SELECT s.*, u.full_name AS trainee_name,
              CASE WHEN u.rank_level = 30 THEN 'سري' WHEN ? = 'supreme_admin' THEN u.game_id WHEN u.id = ? THEN u.game_id ELSE 'محمي' END AS trainee_game_id,
              u.training_date
       FROM exam_submissions s
       JOIN users u ON u.id = s.trainee_user_id
       WHERE s.ministry_id = ?
       ORDER BY s.id DESC`
    )
    .all(user.role, user.id, targetMinistryId);

  const staff = db
    .prepare(
      `SELECT u.id,
              CASE WHEN u.rank_level = 30 THEN 'سري' WHEN ? = 'supreme_admin' THEN u.game_id WHEN u.id = ? THEN u.game_id ELSE 'محمي' END AS game_id,
              u.full_name, u.role, u.title, u.rank_level, r.rank_name,
              u.status, u.is_honored, u.honor_citation, u.service_hours, u.badge_tier, u.is_preassigned, u.ministry_verified, u.last_seen_at, u.created_at
       FROM users u
       LEFT JOIN gov_ranks r ON r.rank_number = u.rank_level
       WHERE u.ministry_id = ? AND u.status != 'directory_only'
       ORDER BY u.rank_level DESC, u.id ASC`
    )
    .all(user.role, user.id, targetMinistryId);

  const joinRequests = db
    .prepare(
      `SELECT j.*, u.full_name, u.game_id, u.rank_level, r.rank_name, u.title,
              m.name AS target_ministry_name
       FROM ministry_join_requests j
       JOIN users u ON u.id = j.user_id
       LEFT JOIN gov_ranks r ON r.rank_number = u.rank_level
       JOIN ministries m ON m.id = j.target_ministry_id
       WHERE j.target_ministry_id = ?
       ORDER BY CASE WHEN j.status = 'pending' THEN 0 ELSE 1 END, j.id DESC`
    )
    .all(targetMinistryId);

  res.json({
    ministry,
    exam,
    questions,
    submissions,
    staff,
    joinRequests,
    isDeputy,
    isOversightReadOnly,
  });
});

app.put('/api/ministry-admin/exam', requireAuth, requireVerifiedMinistry, requireRoles(['minister', 'supreme_admin']), (req: AuthedRequest, res) => {
  const user = req.authUser!;
  if (user.rank_level === 25 && user.role !== 'supreme_admin') {
    res.status(403).json({ error: 'تعديل إعدادات الاختبار حصري للوزير فقط.' });
    return;
  }
  const ministryId = user.role === 'supreme_admin' && req.body?.ministry_id ? Number(req.body.ministry_id) : user.ministry_id;
  if (!ministryId || !isTargetMinistryActualMinister(user, ministryId)) {
    res.status(403).json({ error: 'صلاحية حصرية لوزير هذه الجهة فقط.' });
    return;
  }

  const title = cleanStr(req.body?.title, 160);
  const description = cleanStr(req.body?.description, 500);
  const duration_minutes = Math.max(2, Math.min(60, Number(req.body?.duration_minutes) || 10));
  const passing_score = Math.max(10, Math.min(100, Number(req.body?.passing_score) || 60));
  const is_active = req.body?.is_active ? 1 : 0;

  if (!title) {
    res.status(400).json({ error: 'عنوان الاختبار مطلوب.' });
    return;
  }

  db.prepare(
    `UPDATE exams
     SET title = ?, description = ?, duration_minutes = ?, passing_score = ?, is_active = ?, updated_at = datetime('now')
     WHERE ministry_id = ?`
  ).run(title, description, duration_minutes, passing_score, is_active, ministryId);

  const updated = db.prepare('SELECT * FROM exams WHERE ministry_id = ?').get(ministryId);
  res.json({ exam: updated });
});

app.post('/api/ministry-admin/questions', requireAuth, requireVerifiedMinistry, requireRoles(['minister', 'supreme_admin']), (req: AuthedRequest, res) => {
  const user = req.authUser!;
  if (user.rank_level === 25 && user.role !== 'supreme_admin') {
    res.status(403).json({ error: 'إضافة أسئلة الاختبار حصرية للوزير فقط.' });
    return;
  }
  const ministryId = user.role === 'supreme_admin' && req.body?.ministry_id ? Number(req.body.ministry_id) : user.ministry_id;
  if (!ministryId || !isTargetMinistryActualMinister(user, ministryId)) {
    res.status(403).json({ error: 'صلاحية حصرية لوزير هذه الجهة فقط.' });
    return;
  }

  const exam = db.prepare('SELECT id FROM exams WHERE ministry_id = ?').get(ministryId) as { id: number } | undefined;
  if (!exam) {
    res.status(404).json({ error: 'الاختبار غير موجود.' });
    return;
  }

  const question_text = cleanStr(req.body?.question_text, 400);
  const option_a = cleanStr(req.body?.option_a, 200);
  const option_b = cleanStr(req.body?.option_b, 200);
  const option_c = cleanStr(req.body?.option_c, 200);
  const option_d = cleanStr(req.body?.option_d, 200);
  const correct_option = cleanStr(req.body?.correct_option, 2).toUpperCase();
  const points = Math.max(1, Math.min(100, Number(req.body?.points) || 25));

  if (!question_text || !option_a || !option_b || !option_c || !option_d || !['A', 'B', 'C', 'D'].includes(correct_option)) {
    res.status(400).json({ error: 'يرجى استيفاء نص السؤال والخيارات الأربعة والإجابة الصحيحة.' });
    return;
  }

  const info = db
    .prepare(
      `INSERT INTO exam_questions (exam_id, question_text, option_a, option_b, option_c, option_d, correct_option, points)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
    )
    .run(exam.id, question_text, option_a, option_b, option_c, option_d, correct_option, points);

  const created = db.prepare('SELECT * FROM exam_questions WHERE id = ?').get(Number(info.lastInsertRowid));
  res.status(201).json({ question: created });
});

app.delete('/api/ministry-admin/questions/:id', requireAuth, requireVerifiedMinistry, requireRoles(['minister', 'supreme_admin']), (req: AuthedRequest, res) => {
  if (req.authUser!.rank_level === 25 && req.authUser!.role !== 'supreme_admin') {
    res.status(403).json({ error: 'حذف الأسئلة حصري للوزير فقط.' });
    return;
  }
  const qId = Number(req.params.id);
  const row = db
    .prepare(
      `SELECT q.id, e.ministry_id
       FROM exam_questions q JOIN exams e ON e.id = q.exam_id
       WHERE q.id = ?`
    )
    .get(qId) as { id: number; ministry_id: number } | undefined;

  if (!row) {
    res.status(404).json({ error: 'السؤال غير موجود.' });
    return;
  }
  if (!isTargetMinistryActualMinister(req.authUser!, row.ministry_id)) {
    res.status(403).json({ error: 'غير مصرح بحذف أسئلة جهة أخرى.' });
    return;
  }
  db.prepare('DELETE FROM exam_questions WHERE id = ?').run(qId);
  res.json({ ok: true });
});

app.post('/api/ministry-admin/submissions/:id/review', requireAuth, requireVerifiedMinistry, requireRoles(['minister', 'supreme_admin']), async (req: AuthedRequest, res) => {
  if (req.authUser!.rank_level === 25 && req.authUser!.role !== 'supreme_admin') {
    res.status(403).json({ error: 'الاعتماد النهائي ورفض المترشحين حصريان للوزير فقط.' });
    return;
  }
  const subId = Number(req.params.id);
  const decision = req.body?.decision === 'approved' ? 'approved' : req.body?.decision === 'rejected' ? 'rejected' : null;
  const reviewer_note = cleanStr(req.body?.reviewer_note, 500);
  const initial_title = cleanStr(req.body?.initial_title, 80) || 'موظف حكومي';
  const initial_rank = Math.max(1, Math.min(10, Number(req.body?.initial_rank) || 7));

  if (!decision) {
    res.status(400).json({ error: 'القرار يجب أن يكون قبولاً أو رفضاً.' });
    return;
  }

  const sub = db
    .prepare(
      `SELECT s.*, m.name AS ministry_name, u.full_name AS trainee_name
       FROM exam_submissions s
       JOIN ministries m ON m.id = s.ministry_id
       JOIN users u ON u.id = s.trainee_user_id
       WHERE s.id = ?`
    )
    .get(subId) as
    | { id: number; ministry_id: number; trainee_user_id: number; trainee_name: string; status: string; ministry_name: string }
    | undefined;

  if (!sub) {
    res.status(404).json({ error: 'ملف الاختبار غير موجود.' });
    return;
  }
  if (!isTargetMinistryActualMinister(req.authUser!, sub.ministry_id)) {
    res.status(403).json({ error: 'لا يمكنك اعتماد مترشحي جهة أخرى.' });
    return;
  }

  const tx = db.transaction(() => {
    db.prepare(
      `UPDATE exam_submissions
       SET status = ?, reviewer_id = ?, reviewer_note = ?, reviewed_at = datetime('now')
       WHERE id = ?`
    ).run(decision, safeActorId(req.authUser!.id), reviewer_note, subId);

    if (decision === 'approved') {
      const resolvedInit = resolveBidirectionalRankTitle({
        rankLevel: initial_rank,
        title: initial_title,
        syncMode: 'by_rank',
      });
      const derivedRole = deriveSingleRankRole(resolvedInit.rank_level);
      db.prepare(
        `UPDATE users
         SET role = ?, ministry_id = ?, ministry_verified = 'approved', is_preassigned = 1, rank_level = ?, title = ?
         WHERE id = ? AND role = 'trainee'`
      ).run(derivedRole, sub.ministry_id, resolvedInit.rank_level, resolvedInit.title, sub.trainee_user_id);

      createNotification(
        sub.trainee_user_id,
        `تهانينا: تم اعتماد قبولك في ${sub.ministry_name}`,
        `صدر قرار الاعتماد وتعيينك في منصب (${initial_title}) برتبة (${initial_rank}). ${reviewer_note}`
      );
    } else {
      createNotification(
        sub.trainee_user_id,
        `نتيجة الترشح في ${sub.ministry_name}`,
        `نعتذر، لم يتم اعتماد طلب الالتحاق هذه المرة. ${reviewer_note}`
      );
    }
  });
  tx();

  logAudit({
    actorName: req.authUser!.full_name,
    actorGameId: req.authUser!.game_id,
    actorRole: req.authUser!.role,
    action: decision === 'approved' ? 'اعتماد مترشح باختبار القبول' : 'رفض مترشح باختبار القبول',
    target: `${sub.trainee_name} — ${sub.ministry_name}`,
    newValue: decision === 'approved' ? `${initial_title} (رتبة ${initial_rank})` : 'مرفوض',
    reason: reviewer_note,
  });

  if (decision === 'approved') {
    await pushEmployeeToAppsScript(sub.trainee_user_id);
    await sendDiscordWebhook(
      `قرار قبول وتعيين في ${sub.ministry_name}`,
      `تم اعتماد الموظف **${sub.trainee_name}** في منصب **${initial_title}** برتبة **${initial_rank}**.`
    );
  }

  res.json({ ok: true });
});

// Deputy Suggest-Only on Join Request
app.post('/api/ministry-admin/join-requests/:id/suggest', requireAuth, requireVerifiedMinistry, (req: AuthedRequest, res) => {
  const actor = req.authUser!;
  const id = Number(req.params.id);
  const joinReq = db.prepare('SELECT * FROM ministry_join_requests WHERE id = ?').get(id) as
    | { id: number; target_ministry_id: number; status: string }
    | undefined;
  if (!joinReq) {
    res.status(404).json({ error: 'طلب الانضمام غير موجود.' });
    return;
  }
  const allowed =
    actor.role === 'supreme_admin' ||
    ((actor.role === 'minister' || actor.rank_level === 25) && actor.ministry_id === joinReq.target_ministry_id);
  if (!allowed) {
    res.status(403).json({ error: 'لا تملك صلاحية اقتراح القبول لهذه الوزارة.' });
    return;
  }
  if (joinReq.status !== 'pending') {
    res.status(400).json({ error: 'تم البت في هذا الطلب مسبقاً.' });
    return;
  }

  const deputy_note = cleanStr(req.body?.deputy_note, 400) || 'توصية بالموافقة على الانضمام';
  db.prepare(
    "UPDATE ministry_join_requests SET deputy_recommendation = 'suggested_approve', deputy_note = ?, recommended_by_name = ? WHERE id = ?"
  ).run(deputy_note, actor.full_name, id);

  logAudit({
    actorName: actor.full_name,
    actorGameId: actor.game_id,
    actorRole: actor.role,
    action: 'اقتراح قبول طلب انضمام (نائب الوزير)',
    target: `طلب #${id}`,
    reason: deputy_note,
  });

  res.json({ ok: true });
});

// Minister-Only Final Accept / Reject on Join Request (Deputy Rank 25 STRICTLY BLOCKED 403)
app.post('/api/ministry-admin/join-requests/:id/decide', requireAuth, requireVerifiedMinistry, requireRoles(['minister', 'supreme_admin']), async (req: AuthedRequest, res) => {
  const actor = req.authUser!;
  if (actor.rank_level === 25 && actor.role !== 'supreme_admin') {
    res.status(403).json({
      error: 'نائب الوزير يمتلك صلاحية اقتراح القبول فقط؛ القبول النهائي والرفض حصريان للوزير.',
    });
    return;
  }

  const id = Number(req.params.id);
  const decision = req.body?.decision === 'approved' ? 'approved' : req.body?.decision === 'rejected' ? 'rejected' : null;
  const reviewer_note = cleanStr(req.body?.reviewer_note, 400);
  if (!Number.isInteger(id) || !decision) {
    res.status(400).json({ error: 'القرار غير صالح.' });
    return;
  }

  const joinReq = db
    .prepare(
      `SELECT j.*, u.full_name, u.game_id, u.role AS user_role, u.rank_level AS user_rank, m.name AS ministry_name
       FROM ministry_join_requests j
       JOIN users u ON u.id = j.user_id
       JOIN ministries m ON m.id = j.target_ministry_id
       WHERE j.id = ?`
    )
    .get(id) as
    | {
        id: number;
        user_id: number;
        target_ministry_id: number;
        status: string;
        full_name: string;
        game_id: string;
        user_role: AppRole;
        user_rank: number;
        ministry_name: string;
      }
    | undefined;

  if (!joinReq) {
    res.status(404).json({ error: 'طلب الانضمام غير موجود.' });
    return;
  }
  if (!isTargetMinistryActualMinister(actor, joinReq.target_ministry_id)) {
    res.status(403).json({ error: 'القرار محصور بوزير هذه الوزارة فقط.' });
    return;
  }

  const tx = db.transaction(() => {
    db.prepare(
      "UPDATE ministry_join_requests SET status = ?, reviewer_id = ?, reviewer_note = ?, reviewed_at = datetime('now') WHERE id = ?"
    ).run(decision, safeActorId(actor.id), reviewer_note, id);

    if (decision === 'approved') {
      const nextRank = joinReq.user_rank < 3 ? 7 : joinReq.user_rank;
      const resolved = resolveBidirectionalRankTitle({ rankLevel: nextRank, syncMode: 'by_rank' });
      const nextRole = deriveSingleRankRole(resolved.rank_level, {
        preserveSpecialRole:
          joinReq.user_role === 'supreme_admin' || joinReq.user_role === 'admin_game'
            ? joinReq.user_role
            : undefined,
      });
      db.prepare(
        `UPDATE users
         SET ministry_id = ?, pending_ministry_id = NULL, ministry_verified = 'approved', is_preassigned = 1, role = ?, rank_level = ?, title = ?
         WHERE id = ?`
      ).run(joinReq.target_ministry_id, nextRole, resolved.rank_level, resolved.title, joinReq.user_id);

      createNotification(
        joinReq.user_id,
        `تم قبول انضمامك إلى ${joinReq.ministry_name}`,
        `وافق معالي الوزير على طلب انضمامك وتم ربطك بـ (${joinReq.ministry_name}) في القاعدة المركزية. ${reviewer_note}`
      );
    } else {
      createNotification(
        joinReq.user_id,
        `نتيجة طلب الانضمام إلى ${joinReq.ministry_name}`,
        `تم رفض طلب الانضمام من طرف معالي الوزير. ${reviewer_note}`
      );
    }
  });
  tx();

  if (decision === 'approved') {
    await pushEmployeeToAppsScript(joinReq.user_id);
  }

  logAudit({
    actorName: actor.full_name,
    actorGameId: actor.game_id,
    actorRole: actor.role,
    action: decision === 'approved' ? 'قبول نهائي لطلب انضمام' : 'رفض طلب انضمام',
    target: `${joinReq.full_name} (${joinReq.game_id}) ← ${joinReq.ministry_name}`,
    reason: reviewer_note,
  });

  res.json({ ok: true });
});

// Minister-Only Direct Add Employee to Ministry (Deputy Rank 25 STRICTLY BLOCKED 403)
app.post('/api/ministry-admin/staff/direct-add', requireAuth, requireVerifiedMinistry, requireRoles(['minister', 'supreme_admin']), async (req: AuthedRequest, res) => {
  const actor = req.authUser!;
  if (actor.rank_level === 25 && actor.role !== 'supreme_admin') {
    res.status(403).json({ error: 'الإضافة المباشرة للموظفين حصرية للوزير فقط.' });
    return;
  }

  const targetMinistryId =
    actor.role === 'supreme_admin' && req.body?.ministry_id ? Number(req.body.ministry_id) : actor.ministry_id;
  if (!targetMinistryId || !isTargetMinistryActualMinister(actor, targetMinistryId)) {
    res.status(403).json({ error: 'لا تملك صلاحية إضافة موظفين لهذه الوزارة.' });
    return;
  }

  const full_name = cleanStr(req.body?.full_name, 100);
  const game_id = cleanStr(req.body?.game_id, 30);
  const maxAllowedRank = actor.role === 'supreme_admin' ? 30 : 25;
  const resolved = resolveBidirectionalRankTitle({
    rankLevel: Math.max(1, Math.min(maxAllowedRank, Number(req.body?.rank_level) || 7)),
    title: cleanStr(req.body?.title, 100),
    syncMode: req.body?.syncMode === 'by_title' ? 'by_title' : 'by_rank',
  });
  const rank_level = Math.max(1, Math.min(maxAllowedRank, resolved.rank_level));
  const title = resolved.title;

  if (!full_name || !game_id) {
    res.status(400).json({ error: 'الاسم و Game ID والرتبة مطلوبة.' });
    return;
  }
  if (!isEnglishFullName(full_name)) {
    res.status(400).json({ error: 'يجب كتابة الاسم بالإنجليزية فقط بصيغة FirstName LastName مثال: Nasser NasFar' });
    return;
  }

  const ministry = db.prepare('SELECT id, name FROM ministries WHERE id = ?').get(targetMinistryId) as
    | { id: number; name: string }
    | undefined;
  if (!ministry) {
    res.status(404).json({ error: 'الوزارة غير موجودة.' });
    return;
  }

  const existing = db.prepare('SELECT id, role FROM users WHERE game_id = ?').get(game_id) as
    | { id: number; role: AppRole }
    | undefined;
  if (existing && existing.role === 'supreme_admin' && actor.role !== 'supreme_admin') {
    res.status(403).json({ error: 'لا يمكن تعديل حساب القيادة العليا.' });
    return;
  }

  const nextRole = deriveSingleRankRole(rank_level, {
    preserveSpecialRole: existing?.role === 'supreme_admin' ? 'supreme_admin' : undefined,
  });

  const approvalStatus = actor.role === 'supreme_admin' ? 'موافق عليه' : 'بانتظار موافقة Super Admin';

  let userId: number;
  if (existing) {
    db.prepare(
      `UPDATE users
       SET full_name = ?, role = ?, title = ?, ministry_id = ?, rank_level = ?,
           is_preassigned = 1, ministry_verified = 'approved', pending_ministry_id = NULL, status = 'active',
           approval_status = ?
       WHERE id = ?`
    ).run(full_name, nextRole, title, targetMinistryId, rank_level, approvalStatus, existing.id);
    userId = existing.id;
  } else {
    const info = db
      .prepare(
        `INSERT INTO users (game_id, full_name, role, title, ministry_id, rank_level, status, is_preassigned, ministry_verified, approval_status)
         VALUES (?, ?, ?, ?, ?, ?, 'active', 1, 'approved', ?)`
      )
      .run(game_id, full_name, nextRole, title, targetMinistryId, rank_level, approvalStatus);
    userId = Number(info.lastInsertRowid);
  }

  if (actor.role !== 'supreme_admin') {
    db.prepare(`
      INSERT INTO pending_minister_changes (
        user_id, minister_user_id, ministry_id,
        proposed_rank, proposed_title, proposed_parallel_title, proposed_status,
        reason, status
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'pending')
    `).run(
      userId,
      actor.id,
      targetMinistryId,
      rank_level,
      title,
      title,
      'active',
      'طلب إضافة وتعيين موظف جديد من معالي الوزير'
    );
  }

  createNotification(
    userId,
    `طلب تعيين في ${ministry.name}`,
    `تم تسجيل طلب تعيينك بواسطة معالي الوزير في ${ministry.name} برتبة ${title} (${rank_level}) بانتظار اعتماد Super Admin.`
  );

  logAudit({
    actorName: actor.full_name,
    actorGameId: actor.game_id,
    actorRole: actor.role,
    action: 'طلب إضافة موظف جديد للوزارة',
    target: `${full_name} (${game_id}) ← ${ministry.name}`,
    newValue: `رتبة ${rank_level} — ${title} (${approvalStatus})`,
  });

  const syncResult = actor.role === 'supreme_admin' ? await pushEmployeeToAppsScript(userId, { field: 'full_update' }, actor.full_name) : { configured: false, ok: true, message: 'بانتظار موافقة Super Admin قبل المزامنة' };
  res.status(201).json({ staffMember: getUserById(userId), syncResult, pendingApproval: actor.role !== 'supreme_admin' });
});

// Minister-Only Inline Staff Status / Rank / Title Editor (Strictly Scoped to Own Ministry)
app.patch('/api/ministry-admin/staff/:userId', requireAuth, requireVerifiedMinistry, requireRoles(['minister', 'supreme_admin']), async (req: AuthedRequest, res) => {
  const actor = req.authUser!;
  if (actor.rank_level === 25 && actor.role !== 'supreme_admin') {
    res.status(403).json({ error: 'تعديل أوضاع أو رتب الموظفين حصري للوزير فقط.' });
    return;
  }

  const targetUid = Number(req.params.userId);
  if (!Number.isInteger(targetUid) || targetUid <= 0) {
    res.status(400).json({ error: 'معرف الموظف غير صالح.' });
    return;
  }
  if (actor.id > 0 && targetUid === actor.id) {
    res.status(400).json({ error: 'لا يمكنك تعديل رتبتك أو حالتك من هذا المسار.' });
    return;
  }

  const target = db
    .prepare('SELECT id, full_name, game_id, role, title, rank_level, status, ministry_id FROM users WHERE id = ?')
    .get(targetUid) as
    | {
        id: number;
        full_name: string;
        game_id: string;
        role: AppRole;
        title: string;
        rank_level: number;
        status: string;
        ministry_id: number | null;
      }
    | undefined;

  if (!target || !target.ministry_id) {
    res.status(404).json({ error: 'الموظف غير مسجل في هذه الوزارة.' });
    return;
  }
  if (target.role === 'supreme_admin' && actor.role !== 'supreme_admin') {
    res.status(403).json({ error: 'لا يمكن تعديل حساب القيادة العليا.' });
    return;
  }
  if (!isTargetMinistryActualMinister(actor, target.ministry_id)) {
    res.status(403).json({ error: 'لا يمكنك تعديل موظفي وزارة أخرى.' });
    return;
  }

  let nextStatus = target.status;
  if (req.body?.status !== undefined) {
    const normalized = normalizeStatusCode(req.body.status);
    if (!normalized) {
      res.status(400).json({ error: 'الحالة غير صالحة.' });
      return;
    }
    nextStatus = normalized;
  }

  const maxAllowedRank = actor.role === 'supreme_admin' ? 30 : 25;
  const hasRankOrTitle = req.body?.rank_level !== undefined || req.body?.title !== undefined;
  const resolved = hasRankOrTitle
    ? resolveBidirectionalRankTitle({
        rankLevel: req.body?.rank_level !== undefined ? Math.max(1, Math.min(maxAllowedRank, Number(req.body.rank_level) || 1)) : undefined,
        title: req.body?.title,
        syncMode: req.body?.syncMode === 'by_title' || req.body?.syncMode === 'by_rank' ? req.body.syncMode : 'auto',
        currentRankLevel: target.rank_level,
        currentTitle: target.title,
      })
    : { rank_level: target.rank_level, rank_name: target.title, title: target.title };

  if (resolved.rank_level > maxAllowedRank) {
    res.status(403).json({ error: 'لا يمكن للوزير منح رتبة أعلى من رتبة نائب وزير (25).' });
    return;
  }

  // Non-SuperAdmin ministers propose changes which go to Super Admin approval queue
  if (actor.role !== 'supreme_admin') {
    db.prepare(`
      INSERT INTO pending_minister_changes (
        user_id, minister_user_id, ministry_id,
        proposed_rank, proposed_title, proposed_parallel_title, proposed_status,
        reason, status
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'pending')
    `).run(
      target.id,
      actor.id,
      target.ministry_id,
      resolved.rank_level,
      resolved.title,
      req.body?.parallel_title || resolved.title,
      nextStatus,
      cleanStr(req.body?.reason, 200) || 'تعديل مقترح من معالي الوزير بانتظار اعتماد Super Admin'
    );
    res.json({
      pendingApproval: true,
      message: 'تم رفع مقترح التعديل بنجاح إلى Super Admin بانتظار الاعتماد النهائي.',
      staffMember: getUserById(target.id),
    });
    return;
  }

  const nextRole = deriveSingleRankRole(resolved.rank_level, {
    preserveSpecialRole: target.role === 'supreme_admin' || target.role === 'admin_game' ? target.role : undefined,
  });

  db.prepare(
    `UPDATE users
     SET status = ?, rank_level = ?, title = ?, role = ?
     WHERE id = ?`
  ).run(nextStatus, resolved.rank_level, resolved.title, nextRole, target.id);

  const syncResult = await pushEmployeeToAppsScript(target.id, {
    field: nextStatus !== target.status && resolved.rank_level === target.rank_level ? 'الحالة' : 'الرتبة',
    value:
      nextStatus !== target.status && resolved.rank_level === target.rank_level
        ? STATUS_AR_MAP[nextStatus] || nextStatus
        : resolved.rank_level,
  }, actor.full_name);

  if (resolved.rank_level !== target.rank_level || nextStatus !== target.status) {
    createNotification(
      target.id,
      'تحديث إداري من معالي الوزير',
      `تم تحديث ملفك: الرتبة (${resolved.rank_level}) ${resolved.title} — الحالة: ${STATUS_AR_MAP[nextStatus] || nextStatus}.`
    );
  }

  logAudit({
    actorName: actor.full_name,
    actorGameId: actor.game_id,
    actorRole: actor.role,
    action: 'تعديل مباشر لموظف الوزارة',
    target: `${target.full_name} (${target.game_id})`,
    oldValue: `رتبة ${target.rank_level} | ${STATUS_AR_MAP[target.status] || target.status}`,
    newValue: `رتبة ${resolved.rank_level} | ${resolved.title} | ${STATUS_AR_MAP[nextStatus] || nextStatus}`,
  });

  res.json({ staffMember: getUserById(target.id), syncResult });
});

// Minister-Only Remove Staff from Ministry (Deputy Rank 25 STRICTLY BLOCKED 403)
app.delete('/api/ministry-admin/staff/:userId', requireAuth, requireVerifiedMinistry, requireRoles(['minister', 'supreme_admin']), async (req: AuthedRequest, res) => {
  const actor = req.authUser!;
  if (actor.rank_level === 25 && actor.role !== 'supreme_admin') {
    res.status(403).json({ error: 'حذف الموظف من الوزارة حصري للوزير فقط.' });
    return;
  }

  const targetUid = Number(req.params.userId);
  if (actor.id > 0 && targetUid === actor.id) {
    res.status(400).json({ error: 'لا يمكنك إزالة نفسك من الوزارة.' });
    return;
  }

  const target = db.prepare('SELECT id, full_name, game_id, role, ministry_id FROM users WHERE id = ?').get(targetUid) as
    | { id: number; full_name: string; game_id: string; role: AppRole; ministry_id: number | null }
    | undefined;
  if (!target || !target.ministry_id) {
    res.status(404).json({ error: 'الموظف غير مسجل في وزارة.' });
    return;
  }
  if (target.role === 'supreme_admin') {
    res.status(403).json({ error: 'غير مسموح بإزالة حساب Super Admin.' });
    return;
  }
  if (!isTargetMinistryActualMinister(actor, target.ministry_id)) {
    res.status(403).json({ error: 'لا يمكنك إزالة موظف من وزارة أخرى.' });
    return;
  }

  db.prepare(
    "UPDATE users SET ministry_id = NULL, is_preassigned = 0, ministry_verified = 'unassigned' WHERE id = ?"
  ).run(target.id);

  createNotification(
    target.id,
    'إعفاء / فك ارتباط من الوزارة',
    `تم فك ارتباطك من الوزارة من قبل القيادة الوزارية.`
  );

  logAudit({
    actorName: actor.full_name,
    actorGameId: actor.game_id,
    actorRole: actor.role,
    action: 'إزالة موظف من الوزارة',
    target: `${target.full_name} (${target.game_id})`,
  });

  await pushEmployeeToAppsScript(target.id);
  res.json({ ok: true });
});

app.post('/api/ministry-admin/circulars', requireAuth, requireVerifiedMinistry, requireRoles(['minister', 'supreme_admin']), (req: AuthedRequest, res) => {
  if (req.authUser!.rank_level === 25 && req.authUser!.role !== 'supreme_admin') {
    res.status(403).json({ error: 'إصدار التعاميم الرسمية حصري للوزير فقط.' });
    return;
  }
  const title = cleanStr(req.body?.title, 160);
  const content = cleanStr(req.body?.content, 1500);
  const priority = req.body?.priority === 'عاجل' ? 'عاجل' : 'عادي';
  const isAllGov = req.authUser!.role === 'supreme_admin' && Boolean(req.body?.all_government);
  const ministry_id = isAllGov ? null : req.authUser!.ministry_id;

  if (!title || !content) {
    res.status(400).json({ error: 'يرجى كتابة عنوان التعميم ونصه.' });
    return;
  }

  const info = db
    .prepare(
      `INSERT INTO circulars (ministry_id, title, content, priority, author_name)
       VALUES (?, ?, ?, ?, ?)`
    )
    .run(ministry_id, title, content, priority, `${req.authUser!.title} — ${req.authUser!.full_name}`);

  const created = db.prepare('SELECT * FROM circulars WHERE id = ?').get(Number(info.lastInsertRowid));
  res.status(201).json({ circular: created });
});

// ============================================================================
// GOVERNMENT CABINET & OVERSIGHT (PORTAL #3 + CROSS-MINISTRY MONITORING)
// ============================================================================

app.get('/api/cabinet/oversight', requireAuth, requireVerifiedMinistry, (req: AuthedRequest, res) => {
  const user = req.authUser!;
  const allowed =
    user.role === 'supreme_admin' ||
    user.role === 'admin_game' ||
    [30, 28, 27].includes(user.rank_level) ||
    user.ministry_slug === 'ombudsman' ||
    user.ministry_slug === 'government-cabinet';

  if (!allowed) {
    res.status(403).json({ error: 'الدخول إلى المجلس الحكومي محصور برئيس الحكومة ونائبه ووسيط المملكة والملك.' });
    return;
  }

  const portals = db.prepare('SELECT * FROM ministries ORDER BY display_order ASC, id ASC').all() as Array<{
    id: number;
    slug: string;
    name: string;
    category: string;
    leader_title: string;
    leader_name: string;
    display_order: number;
  }>;

  const staffAll = db
    .prepare(
      `SELECT u.id, CASE WHEN u.rank_level = 30 THEN 'سري' ELSE u.game_id END AS game_id,
              u.full_name, u.role, u.title, u.ministry_id, u.rank_level, r.rank_name,
              u.status, u.ministry_verified, u.service_hours, u.badge_tier
       FROM users u
       LEFT JOIN gov_ranks r ON r.rank_number = u.rank_level
       WHERE u.ministry_id IS NOT NULL AND u.status = 'active' AND u.ministry_verified = 'approved'
       ORDER BY u.rank_level DESC, u.id ASC`
    )
    .all() as Array<Record<string, unknown>>;

  const pendingJoinCounts = db
    .prepare(
      "SELECT target_ministry_id, COUNT(*) as c FROM ministry_join_requests WHERE status = 'pending' GROUP BY target_ministry_id"
    )
    .all() as Array<{ target_ministry_id: number; c: number }>;

  const countMap = new Map(pendingJoinCounts.map((x) => [x.target_ministry_id, x.c]));

  const overview = portals.map((p) => {
    const members = staffAll.filter((s) => s.ministry_id === p.id);
    const pendingCount = countMap.get(p.id) || 0;
    return {
      ...p,
      staffCount: members.length,
      staff_count: members.length,
      pendingJoinCount: pendingCount,
      pending_join_requests: pendingCount,
      staff: members,
    };
  });

  const canMonitorAllMinistries =
    user.role === 'supreme_admin' ||
    user.role === 'admin_game' ||
    user.rank_level === 28 ||
    user.rank_level === 27 ||
    user.ministry_slug === 'ombudsman';

  const cabinetLaws = db
    .prepare(
      `SELECT id, code_number, title, category, version, summary, content, review_stage, reviewer_note,
              is_internal_applied, internal_applied_by, internal_applied_at, created_by_name, published_at
       FROM laws
       WHERE review_stage IN ('بانتظار مراجعة الإدارة', 'مرفوض - مرجع للوزير', 'بانتظار موافقة الملك')
          OR is_internal_applied = 1
       ORDER BY id DESC`
    )
    .all();

  res.json({ overview, portals: overview, canMonitorAllMinistries, cabinetLaws });
});

// ============================================================================
// OMBUDSMAN, PRIME MINISTER & ASSOCIATIONS WORKFLOW
// ============================================================================

function canHandleOmbudsman(user: AuthedRequest['authUser']): boolean {
  if (!user) return false;
  if (user.role === 'supreme_admin') return true;
  return (
    (user.role === 'minister' || user.rank_level === 25) &&
    user.ministry_verified === 'approved' &&
    user.ministry_slug === 'ombudsman'
  );
}

function canHandlePrimeMinisterAssoc(user: AuthedRequest['authUser']): boolean {
  if (!user) return false;
  if (user.role === 'supreme_admin') return true;
  if (user.ministry_verified !== 'approved') return false;
  return (
    (user.role === 'minister' && user.rank_level !== 25 && user.ministry_slug === 'government-cabinet') ||
    user.rank_level === 28 ||
    user.rank_level === 27
  );
}

app.get('/api/admin/suggestions', requireAuth, requireVerifiedMinistry, (req: AuthedRequest, res) => {
  const user = req.authUser!;
  if (user.role === 'supreme_admin') {
    const filterPortal = cleanStr(req.query.routed_portal, 40);
    const rows = filterPortal
      ? db.prepare('SELECT * FROM suggestions WHERE routed_portal = ? ORDER BY id DESC').all(filterPortal)
      : db.prepare('SELECT * FROM suggestions ORDER BY id DESC').all();
    res.json({ suggestions: rows });
    return;
  }
  if (canHandleOmbudsman(user)) {
    // Ombudsman sees ONLY direct grievances OR Police complaints explicitly forwarded to Ombudsman!
    const rows = db
      .prepare(
        "SELECT * FROM suggestions WHERE type = 'grievance' OR routed_portal = 'ombudsman' ORDER BY id DESC"
      )
      .all();
    res.json({ suggestions: rows });
    return;
  }
  if (user.ministry_slug === 'org-police' || user.ministry_slug === 'ministry-interior') {
    const rows = db
      .prepare(
        `SELECT id, tracking_code, type,
                CASE WHEN is_anonymous = 1 THEN 'مواطن (سري)' ELSE citizen_name END AS citizen_name,
                CASE WHEN is_anonymous = 1 THEN 'HIDDEN' ELSE citizen_game_id END AS citizen_game_id,
                target_entity, subject, details, status, official_response, routed_portal, is_anonymous, pseudonym, police_forward_target, created_at, updated_at
         FROM suggestions
         WHERE routed_portal = 'police' OR (police_forward_target IS NOT NULL AND police_forward_target != '')
         ORDER BY id DESC`
      )
      .all();
    res.json({ suggestions: rows });
    return;
  }
  if (user.ministry_slug === 'org-fbi') {
    const rows = db
      .prepare(
        `SELECT id, tracking_code, type,
                CASE WHEN is_anonymous = 1 THEN 'مواطن (سري)' ELSE citizen_name END AS citizen_name,
                CASE WHEN is_anonymous = 1 THEN 'HIDDEN' ELSE citizen_game_id END AS citizen_game_id,
                target_entity, subject, details, status, official_response, routed_portal, is_anonymous, pseudonym, police_forward_target, created_at, updated_at
         FROM suggestions
         WHERE routed_portal = 'fbi'
         ORDER BY id DESC`
      )
      .all();
    res.json({ suggestions: rows });
    return;
  }
  if ((user.role === 'minister' || user.rank_level === 25) && user.ministry_slug) {
    const rows = db
      .prepare(
        `SELECT id, tracking_code, type,
                CASE WHEN is_anonymous = 1 THEN 'مواطن (سري)' ELSE citizen_name END AS citizen_name,
                CASE WHEN is_anonymous = 1 THEN 'HIDDEN' ELSE '***' END AS citizen_game_id,
                target_entity, subject, details, status, official_response, routed_portal, is_anonymous, pseudonym, police_forward_target, created_at, updated_at
         FROM suggestions
         WHERE routed_portal = ?
         ORDER BY id DESC`
      )
      .all(user.ministry_slug);
    res.json({ suggestions: rows });
    return;
  }
  res.status(403).json({ error: 'صلاحية حصرية للجهة المختصة بالطلبات.' });
});

app.patch('/api/admin/suggestions/:id', requireAuth, requireVerifiedMinistry, (req: AuthedRequest, res) => {
  const user = req.authUser!;
  const id = Number(req.params.id);
  const existing = db.prepare('SELECT * FROM suggestions WHERE id = ?').get(id) as
    | { id: number; type: string; routed_portal: string; tracking_code: string }
    | undefined;

  if (!existing) {
    res.status(404).json({ error: 'الطلب غير موجود.' });
    return;
  }

  const isOmbScope = existing.type === 'grievance' || existing.routed_portal === 'ombudsman';
  const isPoliceStaff =
    (user.ministry_slug === 'org-police' || user.ministry_slug === 'ministry-interior') &&
    existing.routed_portal === 'police';
  const isFbiStaff = user.ministry_slug === 'org-fbi' && existing.routed_portal === 'fbi';

  const allowed =
    user.role === 'supreme_admin' ||
    (canHandleOmbudsman(user) && isOmbScope) ||
    isPoliceStaff ||
    isFbiStaff ||
    ((user.role === 'minister' || user.rank_level === 25) && user.ministry_slug === existing.routed_portal);

  if (!allowed) {
    res.status(403).json({ error: 'غير مصرح بتعديل هذا الطلب.' });
    return;
  }

  const status = cleanStr(req.body?.status, 30);
  const official_response = cleanStr(req.body?.official_response, 1000);
  if (!['received', 'under_review', 'resolved', 'closed'].includes(status)) {
    res.status(400).json({ error: 'حالة غير صالحة.' });
    return;
  }
  db.prepare(
    "UPDATE suggestions SET status = ?, official_response = ?, updated_at = datetime('now') WHERE id = ?"
  ).run(status, official_response, id);

  logAudit({
    actorName: user.full_name,
    actorGameId: user.game_id,
    actorRole: user.role,
    action: 'تحديث طلب مواطن / تظلم',
    target: existing.tracking_code,
    newValue: status,
  });

  res.json({ ok: true });
});

// Exclusive Police Action: Forward complaint to Ombudsman (if grievance) OR FBI
app.post('/api/portal/police/suggestions/:id/forward', requireAuth, requireVerifiedMinistry, (req: AuthedRequest, res) => {
  const user = req.authUser!;
  const isPolice =
    user.role === 'supreme_admin' ||
    user.ministry_slug === 'org-police' ||
    user.ministry_slug === 'ministry-interior';

  if (!isPolice) {
    res.status(403).json({ error: 'إحالة الشكايات من هذه البوابة حصرية لجهاز الشرطة فقط.' });
    return;
  }

  const id = Number(req.params.id);
  const target = req.body?.target === 'ombudsman' ? 'ombudsman' : req.body?.target === 'fbi' ? 'fbi' : null;
  const note = cleanStr(req.body?.note, 400);

  if (!Number.isInteger(id) || !target) {
    res.status(400).json({ error: 'وجهة الإحالة غير صالحة.' });
    return;
  }

  const existing = db.prepare('SELECT id, tracking_code, routed_portal, official_response FROM suggestions WHERE id = ?').get(id) as
    | { id: number; tracking_code: string; routed_portal: string; official_response: string }
    | undefined;

  if (!existing) {
    res.status(404).json({ error: 'الشكوى غير موجودة.' });
    return;
  }

  const nextPortal = target === 'ombudsman' ? 'ombudsman' : 'fbi';
  const forwardName =
    target === 'ombudsman' ? 'مؤسسة وسيط المملكة والحكامة الإدارية' : 'مكتب التحقيقات الفيدرالي - FBI';
  const nextResp = note || existing.official_response || `تمت الإحالة من الشرطة إلى ${forwardName}.`;

  db.prepare(
    `UPDATE suggestions
     SET routed_portal = ?, target_entity = ?, police_forward_target = ?, status = 'under_review', official_response = ?, updated_at = datetime('now')
     WHERE id = ?`
  ).run(nextPortal, forwardName, forwardName, nextResp, id);

  logAudit({
    actorName: user.full_name,
    actorGameId: user.role === 'supreme_admin' ? 'HIDDEN' : user.game_id,
    actorRole: user.role,
    action: `إحالة شكوى من الشرطة إلى ${forwardName}`,
    target: existing.tracking_code,
    newValue: nextPortal,
    reason: note,
  });

  res.json({ ok: true, forwardTarget: forwardName });
});

// Associations: Prime Minister initial review + Ombudsman legal review & temp/final receipts ONLY
app.get('/api/admin/associations', requireAuth, (req: AuthedRequest, res) => {
  const user = req.authUser!;
  if (!canHandleOmbudsman(user) && !canHandlePrimeMinisterAssoc(user)) {
    // Ministry of Culture only sees post-founding (final_receipt) associations for follow-up!
    if (user.role === 'minister' && user.ministry_slug === 'ministry-culture') {
      const approvedOnly = db
        .prepare("SELECT * FROM associations WHERE status = 'final_receipt' ORDER BY id DESC")
        .all();
      res.json({ associations: approvedOnly, readOnlyCultureFollowUp: true });
      return;
    }
    res.status(403).json({
      error: 'الإشراف على طلبات الجمعيات حصري لرئيس الحكومة ومؤسسة وسيط المملكة فقط.',
    });
    return;
  }
  const rows = db.prepare('SELECT * FROM associations ORDER BY id DESC').all();
  res.json({ associations: rows });
});

app.patch('/api/admin/associations/:id', requireAuth, (req: AuthedRequest, res) => {
  const user = req.authUser!;
  if (!canHandleOmbudsman(user) && !canHandlePrimeMinisterAssoc(user)) {
    res.status(403).json({
      error: 'اعتماد الجمعيات وإصدار الوصولات حصري لرئيس الحكومة ومؤسسة وسيط المملكة فقط.',
    });
    return;
  }
  const id = Number(req.params.id);
  const status = cleanStr(req.body?.status, 30);
  const temp_receipt_no = cleanStr(req.body?.temp_receipt_no, 50);
  const final_receipt_no = cleanStr(req.body?.final_receipt_no, 50);
  const admin_note = cleanStr(req.body?.admin_note, 500);

  if (!['pending_pm', 'pending', 'legal_review', 'temp_receipt', 'final_receipt', 'rejected'].includes(status)) {
    res.status(400).json({ error: 'حالة غير صالحة.' });
    return;
  }

  // Only Ombudsman / Super Admin can issue Temp or Final Receipts
  if ((status === 'temp_receipt' || status === 'final_receipt') && !canHandleOmbudsman(user)) {
    res.status(403).json({ error: 'إصدار الوصل المؤقت والنهائي من اختصاص مؤسسة وسيط المملكة فقط.' });
    return;
  }

  const assoc = db.prepare('SELECT tracking_code, name FROM associations WHERE id = ?').get(id) as
    | { tracking_code: string; name: string }
    | undefined;
  if (!assoc) {
    res.status(404).json({ error: 'الطلب غير موجود.' });
    return;
  }

  db.prepare(
    `UPDATE associations
     SET status = ?, temp_receipt_no = ?, final_receipt_no = ?, admin_note = ?,
         pm_approved_at = CASE WHEN ? = 'legal_review' THEN datetime('now') ELSE pm_approved_at END,
         advisor_reviewed_at = CASE WHEN ? IN ('temp_receipt','final_receipt') THEN datetime('now') ELSE advisor_reviewed_at END,
         updated_at = datetime('now')
     WHERE id = ?`
  ).run(status, temp_receipt_no, final_receipt_no, admin_note, status, status, id);

  logAudit({
    actorName: user.full_name,
    actorGameId: user.game_id,
    actorRole: user.role,
    action: 'تحديث ملف جمعية مدنية',
    target: `${assoc.name} (${assoc.tracking_code})`,
    newValue: `${status} ${final_receipt_no || temp_receipt_no}`.trim(),
    reason: admin_note,
  });

  res.json({ ok: true });
});

// ============================================================================
// ROYAL COURT PORTAL (EXCLUSIVE TO KING 30 & SUPER ADMIN; GAME ADMIN READ-ONLY)
// ============================================================================

app.get('/api/royal-court/overview', requireAuth, requireVerifiedMinistry, (req: AuthedRequest, res) => {
  const user = req.authUser!;
  if (user.role !== 'supreme_admin' && user.rank_level !== 30 && user.role !== 'admin_game') {
    res.status(403).json({ error: 'بوابة الديوان الملكي محصورة بالملك فقط.' });
    return;
  }

  const royalDecrees = db
    .prepare('SELECT * FROM decrees WHERE is_royal = 1 ORDER BY published_at DESC, id DESC')
    .all();

  const supremeLeadership = db
    .prepare(
      `SELECT u.id, CASE WHEN u.rank_level = 30 THEN 'سري' ELSE u.game_id END AS game_id,
              u.full_name, u.title, u.rank_level, r.rank_name, m.name AS ministry_name
       FROM users u
       LEFT JOIN gov_ranks r ON r.rank_number = u.rank_level
       LEFT JOIN ministries m ON m.id = u.ministry_id
       WHERE u.rank_level >= 26 AND u.status IN ('active', 'directory_only')
       ORDER BY u.rank_level DESC, u.id ASC`
    )
    .all();

  const approvedLaws = db
    .prepare("SELECT * FROM laws WHERE review_stage IN ('رسمي - منشور في الجريدة', 'مصادق عليه') ORDER BY id ASC")
    .all();

  const pendingKingLawsRaw = db
    .prepare("SELECT * FROM laws WHERE review_stage = 'بانتظار موافقة الملك' ORDER BY id DESC")
    .all() as Array<Record<string, unknown>>;
  const pendingKingLaws = pendingKingLawsRaw.map(({ pdf_stored_name, ...rest }) => ({
    ...rest,
    has_pdf: Boolean(pdf_stored_name),
  }));

  const internalTrackLawsRaw = db
    .prepare(
      `SELECT * FROM laws
       WHERE review_stage IN ('بانتظار مراجعة الإدارة', 'مرفوض - مرجع للوزير') OR is_internal_applied = 1
       ORDER BY id DESC`
    )
    .all() as Array<Record<string, unknown>>;
  const internalTrackLaws = internalTrackLawsRaw.map(({ pdf_stored_name, ...rest }) => ({
    ...rest,
    has_pdf: Boolean(pdf_stored_name),
  }));

  const pendingFamilyParties = db
    .prepare("SELECT * FROM family_parties WHERE status = 'pending_king' ORDER BY id DESC")
    .all();

  res.json({
    royalDecrees,
    supremeLeadership,
    approvedLaws,
    pendingKingLaws,
    internalTrackLaws,
    pendingFamilyParties,
  });
});

app.patch('/api/royal-court/laws/:id/decision', requireAuth, requireVerifiedMinistry, (req: AuthedRequest, res) => {
  const user = req.authUser!;
  if (user.role !== 'supreme_admin' && user.rank_level !== 30) {
    res.status(403).json({ error: 'اعتماد مشاريع القوانين في هذه المرحلة حصري للملك فقط.' });
    return;
  }
  const id = Number(req.params.id);
  const decision = req.body?.decision === 'approve' ? 'approve' : req.body?.decision === 'reject' ? 'reject' : null;
  const note = cleanStr(req.body?.note, 500);
  if (!Number.isInteger(id) || !decision) {
    res.status(400).json({ error: 'بيانات القرار غير صالحة.' });
    return;
  }
  const law = db.prepare('SELECT id, title, created_by_user_id FROM laws WHERE id = ?').get(id) as
    | { id: number; title: string; created_by_user_id: number | null }
    | undefined;
  if (!law) {
    res.status(404).json({ error: 'مشروع القانون غير موجود.' });
    return;
  }

  if (decision === 'approve') {
    db.prepare(
      "UPDATE laws SET review_stage = 'بانتظار مراجعة الإدارة', reviewer_note = ?, king_approved_at = datetime('now') WHERE id = ?"
    ).run(note, id);
  } else {
    if (!note) {
      res.status(400).json({ error: 'يرجى كتابة سبب الإرجاع للوزير.' });
      return;
    }
    db.prepare(
      "UPDATE laws SET review_stage = 'مرفوض - مرجع للوزير', reviewer_note = ? WHERE id = ?"
    ).run(note, id);
    if (law.created_by_user_id) {
      createNotification(law.created_by_user_id, 'إرجاع مشروع قانون من الديوان الملكي', `تم إرجاع "${law.title}": ${note}`);
    }
  }

  logAudit({
    actorName: user.full_name,
    actorGameId: user.role === 'supreme_admin' ? 'HIDDEN' : user.game_id,
    actorRole: user.role,
    action: decision === 'approve' ? 'موافقة الملك على مشروع قانون وإحالته للإدارة' : 'إرجاع مشروع قانون للوزير',
    target: law.title,
    reason: note,
  });

  res.json({ ok: true });
});

// Track 2: King + Government apply a delayed or Admin-rejected law/decision INTERNALLY (NOT Official Gazette)
app.patch('/api/laws/:id/internal-apply', requireAuth, requireVerifiedMinistry, (req: AuthedRequest, res) => {
  const user = req.authUser!;
  const allowed =
    user.role === 'supreme_admin' || [30, 28, 27].includes(user.rank_level);
  if (!allowed) {
    res.status(403).json({
      error: 'تطبيق القرار داخلياً بين الحكومة والمنظمات حصري للملك ورئيس الحكومة ونائبه فقط.',
    });
    return;
  }
  const id = Number(req.params.id);
  const enable = req.body?.enable !== false;
  const law = db.prepare('SELECT id, title, review_stage FROM laws WHERE id = ?').get(id) as
    | { id: number; title: string; review_stage: string }
    | undefined;
  if (!law) {
    res.status(404).json({ error: 'القانون غير موجود.' });
    return;
  }
  if (['رسمي - منشور في الجريدة', 'مصادق عليه'].includes(law.review_stage)) {
    res.status(400).json({ error: 'هذا القانون معتمد ومنشور رسمياً بالفعل في الجريدة الرسمية.' });
    return;
  }

  db.prepare(
    `UPDATE laws
     SET is_internal_applied = ?, internal_applied_by = ?, internal_applied_at = CASE WHEN ? = 1 THEN datetime('now') ELSE NULL END
     WHERE id = ?`
  ).run(enable ? 1 : 0, enable ? user.full_name : '', enable ? 1 : 0, id);

  logAudit({
    actorName: user.full_name,
    actorGameId: user.role === 'supreme_admin' ? 'HIDDEN' : user.game_id,
    actorRole: user.role,
    action: enable
      ? 'تفعيل القرار داخلياً (داخلي - يطبق بين الحكومة والمنظمات)'
      : 'إيقاف التطبيق الداخلي للقرار',
    target: law.title,
    newValue: enable ? 'داخلي - يطبق بين الحكومة والمنظمات' : law.review_stage,
  });

  res.json({ ok: true, is_internal_applied: enable ? 1 : 0 });
});

// King reviews Family Party Founding Request (Step 1: pending_king -> pending_admin or rejected)
app.patch('/api/royal-court/family-parties/:id/decision', requireAuth, requireVerifiedMinistry, (req: AuthedRequest, res) => {
  const user = req.authUser!;
  if (user.role !== 'supreme_admin' && user.rank_level !== 30) {
    res.status(403).json({ error: 'مراجعة طلبات تأسيس الأحزاب في هذه المرحلة حصرية للملك.' });
    return;
  }
  const id = Number(req.params.id);
  const decision = req.body?.decision === 'approve' ? 'approve' : req.body?.decision === 'reject' ? 'reject' : null;
  const reason = cleanStr(req.body?.reason, 400);

  if (!Number.isInteger(id) || !decision) {
    res.status(400).json({ error: 'القرار غير صالح.' });
    return;
  }
  const party = db.prepare('SELECT id, party_name, family_name, tracking_code FROM family_parties WHERE id = ?').get(id) as
    | { id: number; party_name: string; family_name: string; tracking_code: string }
    | undefined;
  if (!party) {
    res.status(404).json({ error: 'طلب الحزب غير موجود.' });
    return;
  }

  if (decision === 'approve') {
    db.prepare(
      `UPDATE family_parties
       SET status = 'pending_admin', status_label = 'بانتظار مراجعة الإدارة', rejection_reason = '',
           reviewed_by = ?, king_reviewed_at = datetime('now'), updated_at = datetime('now')
       WHERE id = ?`
    ).run(user.full_name, id);
  } else {
    if (!reason) {
      res.status(400).json({ error: 'يرجى كتابة سبب الرفض لمقدم الطلب.' });
      return;
    }
    db.prepare(
      `UPDATE family_parties
       SET status = 'rejected', status_label = 'مرفوض', rejection_reason = ?,
           reviewed_by = ?, king_reviewed_at = datetime('now'), updated_at = datetime('now')
       WHERE id = ?`
    ).run(reason, user.full_name, id);
  }

  logAudit({
    actorName: user.full_name,
    actorGameId: user.role === 'supreme_admin' ? 'HIDDEN' : user.game_id,
    actorRole: user.role,
    action: decision === 'approve' ? 'موافقة الملك على حزب وإحالته للإدارة' : 'رفض الملك طلب تأسيس حزب',
    target: `${party.tracking_code} — ${party.party_name} (${party.family_name})`,
    reason,
  });

  res.json({ ok: true });
});

app.post('/api/royal-court/decrees', requireAuth, requireVerifiedMinistry, async (req: AuthedRequest, res) => {
  const user = req.authUser!;
  if (user.role !== 'supreme_admin' && user.rank_level !== 30) {
    res.status(403).json({ error: 'إصدار المراسيم الملكية حصري للملك و Super Admin.' });
    return;
  }

  const title = cleanStr(req.body?.title, 180);
  const category = cleanStr(req.body?.category, 30);
  const summary = cleanStr(req.body?.summary, 400);
  const content = cleanStr(req.body?.content, 3000);
  const is_urgent = req.body?.is_urgent ? 1 : 0;

  if (!title || !['تعيين', 'ترقية', 'إعفاء', 'مرسوم'].includes(category) || !summary || !content) {
    res.status(400).json({ error: 'يرجى استيفاء كافة بيانات المرسوم الملكي.' });
    return;
  }

  const decree_number = makeTrackingCode('ROY');
  const info = db
    .prepare(
      `INSERT INTO decrees (decree_number, title, category, issuing_authority, summary, content, is_urgent, is_royal, is_valid, created_by_id)
       VALUES (?, ?, ?, 'الديوان الملكي', ?, ?, ?, 1, 1, ?)`
    )
    .run(decree_number, title, category, summary, content, is_urgent, user.id);

  logAudit({
    actorName: user.full_name,
    actorGameId: user.game_id,
    actorRole: user.role,
    action: 'إصدار مرسوم ملكي',
    target: decree_number,
    newValue: title,
  });

  await sendDiscordWebhook(`مرسوم ملكي جديد (${decree_number})`, `**${title}**\n${summary}`);

  const created = db.prepare('SELECT * FROM decrees WHERE id = ?').get(Number(info.lastInsertRowid));
  res.status(201).json({ decree: created });
});

// ============================================================================
// KING'S ADVISOR PORTAL (KING 30 + KING'S ADVISORS 29 ONLY; GAME ADMIN READ-ONLY)
// ============================================================================

app.get('/api/king-advisor/workspace', requireAuth, requireVerifiedMinistry, (req: AuthedRequest, res) => {
  const unlocked = getSetting('king_advisor_unlocked', '1') === '1';
  const user = req.authUser!;
  if (!unlocked && user.role !== 'supreme_admin') {
    res.status(423).json({
      locked: true,
      error: 'بوابة مستشار الملك للشؤون التشريعية والوساطة مقفلة حالياً بانتظار قرار التعيين الملكي (رتبة 29).',
    });
    return;
  }

  const isAdvisorAuthorized =
    user.role === 'supreme_admin' ||
    user.rank_level === 30 ||
    user.rank_level === 29 ||
    user.role === 'admin_game';

  if (!isAdvisorAuthorized) {
    res.status(403).json({ error: 'الدخول إلى ديوان مستشار الملك محصور بالملك ومستشاري الملك فقط.' });
    return;
  }

  const laws = db.prepare('SELECT * FROM laws ORDER BY id DESC').all();
  const grievances = db
    .prepare("SELECT * FROM suggestions WHERE type = 'grievance' ORDER BY id DESC")
    .all();
  const legalAssociations = db
    .prepare("SELECT * FROM associations WHERE status IN ('legal_review', 'temp_receipt', 'final_receipt') ORDER BY id DESC")
    .all();

  res.json({ unlocked: true, laws, grievances, legalAssociations });
});

app.patch('/api/king-advisor/laws/:id/stage', requireAuth, requireVerifiedMinistry, (req: AuthedRequest, res) => {
  const unlocked = getSetting('king_advisor_unlocked', '1') === '1';
  const user = req.authUser!;
  if ((!unlocked && user.role !== 'supreme_admin') || (user.role !== 'supreme_admin' && user.rank_level !== 29 && user.rank_level !== 30)) {
    res.status(403).json({ error: 'صلاحية حصرية للملك ومستشاري الملك.' });
    return;
  }
  const id = Number(req.params.id);
  const review_stage = cleanStr(req.body?.review_stage, 60);
  const reviewer_note = cleanStr(req.body?.reviewer_note, 500);
  if (!['مسودة', 'قيد المراجعة', 'بانتظار موافقة الملك', 'بانتظار مراجعة الإدارة', 'رسمي - منشور في الجريدة', 'مصادق عليه'].includes(review_stage)) {
    res.status(400).json({ error: 'مرحلة المراجعة غير صالحة.' });
    return;
  }
  const canonicalStage = review_stage === 'مصادق عليه' ? 'رسمي - منشور في الجريدة' : review_stage;
  db.prepare('UPDATE laws SET review_stage = ?, reviewer_note = ? WHERE id = ?').run(
    canonicalStage,
    reviewer_note,
    id
  );
  logAudit({
    actorName: user.full_name,
    actorGameId: user.game_id,
    actorRole: user.role,
    action: 'تحديث مسار مراجعة قانون',
    target: `قانون #${id}`,
    newValue: review_stage,
    reason: reviewer_note,
  });
  res.json({ ok: true });
});

// ============================================================================
// FINANCE & MARKET MANAGEMENT (MINISTRY OF FINANCE + SUPER ADMIN)
// ============================================================================

function canManageMarket(user: AuthedRequest['authUser']): boolean {
  if (!user) return false;
  if (user.role === 'supreme_admin') return true;
  return (
    user.role === 'minister' &&
    user.rank_level !== 25 &&
    user.ministry_verified === 'approved' &&
    user.ministry_slug === 'ministry-finance'
  );
}

app.get('/api/market/admin', requireAuth, (req: AuthedRequest, res) => {
  if (!canManageMarket(req.authUser) && req.authUser!.role !== 'admin_game' && req.authUser!.rank_level !== 30) {
    res.status(403).json({ error: 'صلاحية إدارة السوق محصورة بوزارة المالية و Super Admin.' });
    return;
  }
  const categories = db.prepare('SELECT * FROM market_categories ORDER BY id ASC').all();
  const products = db
    .prepare(
      `SELECT p.*, c.name AS category_name, c.max_margin_percent
       FROM market_products p JOIN market_categories c ON c.id = p.category_id ORDER BY p.id ASC`
    )
    .all();
  const merchants = db.prepare('SELECT * FROM merchants ORDER BY id DESC').all();
  const requests = db.prepare('SELECT * FROM market_requests ORDER BY id DESC').all();
  res.json({ categories, products, merchants, requests });
});

app.post('/api/market/categories', requireAuth, (req: AuthedRequest, res) => {
  if (!canManageMarket(req.authUser)) {
    res.status(403).json({ error: 'غير مصرح.' });
    return;
  }
  const name = cleanStr(req.body?.name, 100);
  const max_margin_percent = Math.max(1, Math.min(100, Number(req.body?.max_margin_percent) || 25));
  if (!name) {
    res.status(400).json({ error: 'اسم الفئة مطلوب.' });
    return;
  }
  db.prepare('INSERT INTO market_categories (name, max_margin_percent) VALUES (?, ?)').run(name, max_margin_percent);
  res.status(201).json({ ok: true });
});

app.post('/api/market/products', requireAuth, (req: AuthedRequest, res) => {
  if (!canManageMarket(req.authUser)) {
    res.status(403).json({ error: 'غير مصرح.' });
    return;
  }
  const category_id = Number(req.body?.category_id);
  const name = cleanStr(req.body?.name, 120);
  const supplier_buy_price = Math.max(1, Number(req.body?.supplier_buy_price) || 1);
  const min_sell_price = Math.max(1, Number(req.body?.min_sell_price) || 1);
  const max_sell_price = Math.max(min_sell_price, Number(req.body?.max_sell_price) || min_sell_price);
  const reference_price = Number(req.body?.reference_price) || Math.round((min_sell_price + max_sell_price) / 2);
  const current_avg_sell_price = Number(req.body?.current_avg_sell_price) || reference_price;

  if (!category_id || !name) {
    res.status(400).json({ error: 'الفئة واسم المنتج مطلوبان.' });
    return;
  }

  db.prepare(
    `INSERT INTO market_products (category_id, name, supplier_buy_price, min_sell_price, max_sell_price, reference_price, current_avg_sell_price)
     VALUES (?, ?, ?, ?, ?, ?, ?)`
  ).run(category_id, name, supplier_buy_price, min_sell_price, max_sell_price, reference_price, current_avg_sell_price);

  logAudit({
    actorName: req.authUser!.full_name,
    actorGameId: req.authUser!.game_id,
    actorRole: req.authUser!.role,
    action: 'إضافة منتج في تسعيرة السوق',
    target: name,
    newValue: `${min_sell_price} - ${max_sell_price}`,
  });

  res.status(201).json({ ok: true });
});

app.patch('/api/market/products/:id', requireAuth, (req: AuthedRequest, res) => {
  if (!canManageMarket(req.authUser)) {
    res.status(403).json({ error: 'غير مصرح.' });
    return;
  }
  const id = Number(req.params.id);
  const supplier_buy_price = Math.max(1, Number(req.body?.supplier_buy_price) || 1);
  const min_sell_price = Math.max(1, Number(req.body?.min_sell_price) || 1);
  const max_sell_price = Math.max(min_sell_price, Number(req.body?.max_sell_price) || min_sell_price);
  const reference_price = Number(req.body?.reference_price) || Math.round((min_sell_price + max_sell_price) / 2);
  const current_avg_sell_price = Number(req.body?.current_avg_sell_price) || reference_price;

  db.prepare(
    `UPDATE market_products
     SET supplier_buy_price = ?, min_sell_price = ?, max_sell_price = ?, reference_price = ?, current_avg_sell_price = ?, updated_at = datetime('now')
     WHERE id = ?`
  ).run(supplier_buy_price, min_sell_price, max_sell_price, reference_price, current_avg_sell_price, id);

  res.json({ ok: true });
});

app.patch('/api/market/merchants/:id/violation', requireAuth, (req: AuthedRequest, res) => {
  if (!canManageMarket(req.authUser)) {
    res.status(403).json({ error: 'غير مصرح.' });
    return;
  }
  const id = Number(req.params.id);
  const action = cleanStr(req.body?.action, 30);
  const note = cleanStr(req.body?.note, 300);
  const merchant = db.prepare('SELECT * FROM merchants WHERE id = ?').get(id) as
    | { id: number; store_name: string; violations_count: number }
    | undefined;
  if (!merchant) {
    res.status(404).json({ error: 'التاجر غير موجود.' });
    return;
  }

  if (action === 'add_violation') {
    const count = merchant.violations_count + 1;
    const status = count >= 3 ? 'suspended' : 'warned';
    const autoNote =
      count === 1
        ? 'مخالفة أولى: تنبيه رسمي'
        : count === 2
        ? 'مخالفة ثانية: إنذار نهائي'
        : 'مخالفة ثالثة: إيقاف مؤقت للمتجر';
    db.prepare('UPDATE merchants SET violations_count = ?, status = ?, compliance_note = ? WHERE id = ?').run(
      count,
      status,
      note || autoNote,
      id
    );
  } else if (action === 'approve') {
    db.prepare("UPDATE merchants SET status = 'approved', compliance_note = ? WHERE id = ?").run(
      note || 'متجر معتمد وملتزم بالأسعار',
      id
    );
  } else {
    db.prepare("UPDATE merchants SET violations_count = 0, status = 'approved', compliance_note = 'تمت تسوية السجل' WHERE id = ?").run(id);
  }

  res.json({ ok: true });
});

app.patch('/api/market/requests/:id', requireAuth, (req: AuthedRequest, res) => {
  if (!canManageMarket(req.authUser)) {
    res.status(403).json({ error: 'غير مصرح.' });
    return;
  }
  const id = Number(req.params.id);
  const status = cleanStr(req.body?.status, 30);
  const finance_note = cleanStr(req.body?.finance_note, 400);
  if (!['approved', 'rejected', 'resolved'].includes(status)) {
    res.status(400).json({ error: 'حالة غير صالحة.' });
    return;
  }
  const reqRow = db.prepare('SELECT * FROM market_requests WHERE id = ?').get(id) as
    | { id: number; request_kind: string; requester_name: string; requester_game_id: string; store_name: string; details: string }
    | undefined;
  if (!reqRow) {
    res.status(404).json({ error: 'الطلب غير موجود.' });
    return;
  }

  db.prepare('UPDATE market_requests SET status = ?, finance_note = ? WHERE id = ?').run(status, finance_note, id);

  if (status === 'approved' && reqRow.request_kind === 'store_registration' && reqRow.store_name) {
    db.prepare(
      `INSERT INTO merchants (game_id, owner_name, store_name, products_summary, status, compliance_note)
       VALUES (?, ?, ?, ?, 'approved', 'معتمد من وزارة المالية')
       ON CONFLICT(game_id) DO UPDATE SET store_name = excluded.store_name, status = 'approved'`
    ).run(reqRow.requester_game_id, reqRow.requester_name, reqRow.store_name, reqRow.details);
  }

  res.json({ ok: true });
});

app.post('/api/market/news', requireAuth, (req: AuthedRequest, res) => {
  const kind = req.body?.kind === 'gov_decision' && canManageMarket(req.authUser) ? 'gov_decision' : 'merchant_offer';
  const title = cleanStr(req.body?.title, 160);
  const content = cleanStr(req.body?.content, 1000);
  if (!title || !content) {
    res.status(400).json({ error: 'العنوان والمحتوى مطلوبان.' });
    return;
  }
  db.prepare('INSERT INTO market_news (kind, title, author_name, content) VALUES (?, ?, ?, ?)').run(
    kind,
    title,
    req.authUser!.full_name,
    content
  );
  res.status(201).json({ ok: true });
});

// ============================================================================
// GAME ADMIN MONITORING (READ-ONLY ALL TABLES) & PINNED ANNOUNCEMENTS
// ============================================================================

app.get('/api/game-admin/monitor', requireAuth, (req: AuthedRequest, res) => {
  const actor = req.authUser!;
  if (!['admin_game', 'supreme_admin'].includes(actor.role) && actor.rank_level !== 30) {
    res.status(403).json({ error: 'ليست لديك الصلاحية لعرض لوحة المراقبة.' });
    return;
  }
  const isSup = actor.role === 'supreme_admin';
  const auditLogs = db
    .prepare(
      `SELECT id, actor_name,
              CASE WHEN actor_game_id = '352861' THEN 'سري' WHEN ? = 1 THEN actor_game_id ELSE 'محمي' END AS actor_game_id,
              actor_role, action, target, old_value, new_value, reason, created_at
       FROM audit_logs ORDER BY id DESC LIMIT 200`
    )
    .all(isSup ? 1 : 0);
  const users = db
    .prepare(
      `SELECT u.id,
              CASE WHEN u.rank_level = 30 THEN 'سري' WHEN ? = 1 THEN u.game_id ELSE 'محمي' END AS game_id,
              u.full_name, u.role, u.title, u.rank_level, r.rank_name,
              m.name AS ministry_name, u.status, u.is_blacklisted, u.service_hours, u.badge_tier,
              u.failed_attempts, u.locked_until, u.last_seen_at
       FROM users u
       LEFT JOIN gov_ranks r ON r.rank_number = u.rank_level
       LEFT JOIN ministries m ON m.id = u.ministry_id
       ORDER BY u.last_seen_at DESC, u.id DESC`
    )
    .all(isSup ? 1 : 0);
  const ministries = db.prepare('SELECT * FROM ministries ORDER BY display_order ASC').all();
  const ranks = db.prepare('SELECT * FROM gov_ranks ORDER BY rank_number ASC').all();
  const decrees = db.prepare('SELECT * FROM decrees ORDER BY id DESC').all();
  const laws = db
    .prepare('SELECT id, code_number, title, category, version, summary, review_stage, pdf_filename, published_at FROM laws ORDER BY id DESC')
    .all();
  const associations = db.prepare('SELECT * FROM associations ORDER BY id DESC').all();
  const suggestions = db.prepare('SELECT * FROM suggestions ORDER BY id DESC').all();
  const marketCategories = db.prepare('SELECT * FROM market_categories ORDER BY id ASC').all();
  const marketProducts = db
    .prepare(
      `SELECT p.*, c.name AS category_name, c.max_margin_percent
       FROM market_products p LEFT JOIN market_categories c ON c.id = p.category_id ORDER BY p.id DESC`
    )
    .all();
  const merchants = db.prepare('SELECT * FROM merchants ORDER BY id DESC').all();
  const marketRequests = db.prepare('SELECT * FROM market_requests ORDER BY id DESC').all();
  const hrRequests = db
    .prepare(
      `SELECT r.*, u.full_name,
              CASE WHEN u.rank_level = 30 THEN 'سري' WHEN ? = 1 THEN u.game_id ELSE 'محمي' END AS game_id,
              tm.name AS target_ministry_name
       FROM hr_requests r
       JOIN users u ON u.id = r.user_id
       LEFT JOIN ministries tm ON tm.id = r.target_ministry_id
       ORDER BY r.id DESC`
    )
    .all(isSup ? 1 : 0);
  const announcements = db.prepare('SELECT * FROM admin_announcements ORDER BY is_pinned DESC, id DESC').all();
  const ministryVerificationRequests = db
    .prepare(
      `SELECT v.*, u.full_name,
              CASE WHEN u.rank_level = 30 THEN 'سري' WHEN ? = 1 THEN u.game_id ELSE 'محمي' END AS game_id,
              u.rank_level, m.name AS requested_ministry_name
       FROM ministry_verification_requests v
       JOIN users u ON u.id = v.user_id
       JOIN ministries m ON m.id = v.requested_ministry_id
       ORDER BY v.id DESC`
    )
    .all(isSup ? 1 : 0);
  const ministryJoinRequests = db
    .prepare(
      `SELECT j.*, u.full_name,
              CASE WHEN u.rank_level = 30 THEN 'سري' WHEN ? = 1 THEN u.game_id ELSE 'محمي' END AS game_id,
              u.rank_level, m.name AS target_ministry_name
       FROM ministry_join_requests j
       JOIN users u ON u.id = j.user_id
       JOIN ministries m ON m.id = j.target_ministry_id
       ORDER BY j.id DESC`
    )
    .all(isSup ? 1 : 0);

  const citizens = db.prepare('SELECT * FROM citizens ORDER BY id DESC LIMIT 300').all();
  const employeeArchive = db.prepare('SELECT * FROM employee_archive ORDER BY id DESC LIMIT 300').all();
  const dailyUpdates = db.prepare('SELECT * FROM daily_updates ORDER BY id DESC LIMIT 200').all();
  const citizenDocumentRequests = db.prepare('SELECT * FROM citizen_document_requests ORDER BY id DESC LIMIT 200').all();

  res.json({
    auditLogs,
    users,
    ministries,
    ranks,
    decrees,
    laws,
    associations,
    suggestions,
    marketCategories,
    marketProducts,
    merchants,
    marketRequests,
    hrRequests,
    announcements,
    ministryVerificationRequests,
    ministryJoinRequests,
    citizens,
    employeeArchive,
    dailyUpdates,
    citizenDocumentRequests,
  });
});

app.post('/api/game-admin/announcements', requireAuth, requireRoles(['admin_game', 'supreme_admin']), (req: AuthedRequest, res) => {
  const title = cleanStr(req.body?.title, 180);
  const category = cleanStr(req.body?.category, 60) || 'إعلان الإدارة';
  const content = cleanStr(req.body?.content, 2000);
  const is_pinned = req.body?.is_pinned ? 1 : 0;

  if (!title || !content) {
    res.status(400).json({ error: 'العنوان والمحتوى مطلوبان.' });
    return;
  }

  const info = db
    .prepare(
      'INSERT INTO admin_announcements (title, category, content, is_pinned, author_name) VALUES (?, ?, ?, ?, ?)'
    )
    .run(title, category, content, is_pinned, req.authUser!.full_name);

  logAudit({
    actorName: req.authUser!.full_name,
    actorGameId: req.authUser!.game_id,
    actorRole: req.authUser!.role,
    action: 'نشر إعلان إدارة اللعبة',
    target: title,
  });

  const created = db.prepare('SELECT * FROM admin_announcements WHERE id = ?').get(Number(info.lastInsertRowid));
  res.status(201).json({ announcement: created });
});

app.patch('/api/game-admin/announcements/:id/pin', requireAuth, requireRoles(['admin_game', 'supreme_admin']), (req, res) => {
  const id = Number(req.params.id);
  const is_pinned = req.body?.is_pinned ? 1 : 0;
  db.prepare('UPDATE admin_announcements SET is_pinned = ? WHERE id = ?').run(is_pinned, id);
  res.json({ ok: true });
});

app.delete('/api/game-admin/announcements/:id', requireAuth, requireRoles(['admin_game', 'supreme_admin']), (req, res) => {
  db.prepare('DELETE FROM admin_announcements WHERE id = ?').run(Number(req.params.id));
  res.json({ ok: true });
});

// ============================================================================
// SUPER ADMIN ABSOLUTE CONTROL (HIDDEN PORTAL - EXCLUSIVE TO SUPREME ADMIN)
// ============================================================================

app.get('/api/supreme/users', requireAuth, requireRoles(['supreme_admin']), (_req, res) => {
  const users = db
    .prepare(
      `SELECT u.id, u.game_id, u.full_name, u.role, u.title, u.ministry_id, m.name AS ministry_name,
              u.rank_level, r.rank_name, u.status, u.training_date, u.admin_notes,
              u.is_honored, u.honor_citation, u.is_blacklisted, u.service_hours, u.badge_tier,
              u.is_preassigned, u.ministry_verified, u.pending_ministry_id,
              u.failed_attempts, u.locked_until, u.last_seen_at, u.created_at,
              m.slug AS ministry_slug, COALESCE(u.parallel_title, u.title) AS parallel_title
       FROM users u
       LEFT JOIN ministries m ON m.id = u.ministry_id
       LEFT JOIN gov_ranks r ON r.rank_number = u.rank_level
       ORDER BY u.rank_level DESC, u.id ASC`
    )
    .all() as Array<Record<string, unknown> & { ministry_slug: string | null; rank_level: number; parallel_title: string }>;
  // Single truth: display_title is the one title used by UI and search
  const withDisplay = users.map((u) => ({
    ...u,
    display_title: u.parallel_title?.startsWith('قائم بأعمال')
      ? u.parallel_title
      : deriveParallelTitle(u.ministry_slug, u.rank_level),
  }));
  res.json({ users: withDisplay });
});

app.post('/api/supreme/users', requireAuth, requireRoles(['supreme_admin']), async (req: AuthedRequest, res) => {
  const game_id = cleanStr(req.body?.game_id, 30);
  const full_name = cleanStr(req.body?.full_name, 100);
  const requestedRole = cleanStr(req.body?.role, 30) as AppRole;
  const ministry_id = req.body?.ministry_id ? Number(req.body.ministry_id) : null;
  const resolved = resolveBidirectionalRankTitle({
    rankLevel: req.body?.rank_level ?? 1,
    title: cleanStr(req.body?.title, 100),
    syncMode: req.body?.syncMode === 'by_title' ? 'by_title' : 'by_rank',
  });
  const rank_level = resolved.rank_level;
  const title = resolved.title;
  const password = typeof req.body?.password === 'string' ? req.body.password : '';
  const service_hours = Math.max(0, Number(req.body?.service_hours) || 0);
  const badge_tier = cleanStr(req.body?.badge_tier, 30) || 'مبتدئ';
  const is_preassigned = req.body?.is_preassigned !== false && ministry_id ? 1 : 0;
  const ministry_verified = is_preassigned && ministry_id ? 'approved' : 'unassigned';

  if (!game_id || !full_name) {
    res.status(400).json({ error: 'رقم الهوية والاسم مطلوبان.' });
    return;
  }
  if (!isValidNumericGameId(game_id)) {
    res.status(400).json({ error: 'رقم الهوية (Game ID) يجب أن يكون رقماً صحيحاً بدون حروف أو بادئات وهمية.' });
    return;
  }
  if (!isEnglishFullName(full_name)) {
    res.status(400).json({
      error: 'يجب كتابة اسم الموظف بالإنجليزية بصيغة FirstName LastName مثال: Nasser NasFar',
    });
    return;
  }
  if (requestedRole && !['supreme_admin', 'minister', 'employee', 'trainee', 'admin_game', 'merchant'].includes(requestedRole)) {
    res.status(400).json({ error: 'الدور الوظيفي غير صالح.' });
    return;
  }
  if (password && password.length < 6) {
    res.status(400).json({ error: 'كلمة المرور يجب أن لا تقل عن 6 أحرف عند تعيينها مباشرة.' });
    return;
  }

  const role = deriveSingleRankRole(rank_level, {
    explicitRole:
      requestedRole === 'supreme_admin' || requestedRole === 'admin_game' || requestedRole === 'merchant'
        ? requestedRole
        : undefined,
  });

  const dup = db.prepare('SELECT id FROM users WHERE game_id = ?').get(game_id);
  if (dup) {
    res.status(409).json({ error: 'رقم الهوية مسجل مسبقاً في قاعدة البيانات.' });
    return;
  }

  const passwordHash = password ? hashPassword(password) : null;
  const info = db
    .prepare(
      `INSERT INTO users (game_id, full_name, role, title, ministry_id, rank_level, password_hash, status, service_hours, badge_tier, is_preassigned, ministry_verified)
       VALUES (?, ?, ?, ?, ?, ?, ?, 'active', ?, ?, ?, ?)`
    )
    .run(game_id, full_name, role, title, ministry_id, rank_level, passwordHash, service_hours, badge_tier, is_preassigned, ministry_verified);

  const newUserId = Number(info.lastInsertRowid);
  const minRow = ministry_id
    ? (db.prepare('SELECT name FROM ministries WHERE id = ?').get(ministry_id) as { name: string } | undefined)
    : undefined;
  recordEmployeeArchiveAndSyncCitizen({
    gameId: game_id,
    fullName: full_name,
    actionType: 'added',
    ministryId: ministry_id,
    ministryName: minRow?.name || '',
    rankLevel: rank_level,
    title,
    reason: 'إضافة موظف عبر لوحة Super Admin',
    recordedBy: req.authUser!.full_name,
    moveToEmployee: true,
  });

  logAudit({
    actorName: req.authUser!.full_name,
    actorGameId: req.authUser!.id > 0 ? req.authUser!.game_id : 'HIDDEN',
    actorRole: req.authUser!.role,
    action: is_preassigned ? 'تعيين مسبق مباشر لموظف' : 'إضافة موظف مباشر',
    target: `${full_name} (${game_id})`,
    newValue: `${role} · رتبة ${rank_level} · ${title}`,
  });

  await pushEmployeeToAppsScript(newUserId);
  res.status(201).json({ user: getUserById(newUserId) });
});

app.delete('/api/supreme/users/:id', requireAuth, requireRoles(['supreme_admin']), (req: AuthedRequest, res) => {
  const id = Number(req.params.id);
  if (req.authUser!.id > 0 && id === req.authUser!.id) {
    res.status(400).json({ error: 'لا يمكنك إنهاء خدمة حسابك النشط الحالي.' });
    return;
  }
  const existing = db
    .prepare(
      `SELECT u.full_name, u.game_id, u.ministry_id, u.rank_level, u.title, m.name AS ministry_name
       FROM users u LEFT JOIN ministries m ON m.id = u.ministry_id WHERE u.id = ?`
    )
    .get(id) as
    | { full_name: string; game_id: string; ministry_id: number | null; rank_level: number; title: string; ministry_name: string | null }
    | undefined;
  if (!existing) {
    res.status(404).json({ error: 'الموظف غير موجود.' });
    return;
  }

  // Never permanently delete any ID: archive dismissal and move to citizens table
  db.prepare(
    "UPDATE users SET status = 'dismissed', ministry_id = NULL, is_preassigned = 0, ministry_verified = 'unassigned' WHERE id = ?"
  ).run(id);
  recordEmployeeArchiveAndSyncCitizen({
    gameId: existing.game_id,
    fullName: existing.full_name,
    actionType: 'dismissed',
    ministryId: existing.ministry_id,
    ministryName: existing.ministry_name || '',
    rankLevel: existing.rank_level,
    title: existing.title,
    reason: 'إعفاء / نقل إلى سجل المواطنين مع حفظ رقم الهوية والأرشيف',
    recordedBy: req.authUser!.full_name,
    moveToCitizen: true,
  });

  logAudit({
    actorName: req.authUser!.full_name,
    actorGameId: req.authUser!.id > 0 ? req.authUser!.game_id : 'HIDDEN',
    actorRole: req.authUser!.role,
    action: 'أرشفة موظف ونقله لسجل المواطنين (دون حذف الهوية)',
    target: `${existing.full_name} (${existing.game_id})`,
  });

  res.json({ ok: true, archived: true, message: 'تم أرشفة السجل ونقله إلى جدول المواطنين دون حذف رقم الهوية.' });
});

app.patch('/api/supreme/users/:id', requireAuth, requireRoles(['supreme_admin']), async (req: AuthedRequest, res) => {
  const id = Number(req.params.id);
  const existing = db.prepare('SELECT * FROM users WHERE id = ?').get(id) as
    | {
        id: number;
        full_name: string;
        game_id: string;
        role: AppRole;
        ministry_id: number | null;
        rank_level: number;
        title: string;
        status: string;
        admin_notes: string;
        is_honored: number;
        honor_citation: string;
        is_blacklisted: number;
        service_hours: number;
        badge_tier: string;
        is_preassigned: number;
        ministry_verified: string;
        pending_ministry_id: number | null;
        failed_attempts: number;
        locked_until: string | null;
      }
    | undefined;
  if (!existing) {
    res.status(404).json({ error: 'المستخدم غير موجود.' });
    return;
  }

  const full_name = cleanStr(req.body?.full_name, 100) || existing.full_name;
  if (!isEnglishFullName(full_name)) {
    res.status(400).json({
      error: 'يجب كتابة اسم الموظف بالإنجليزية بصيغة FirstName LastName مثال: Nasser NasFar',
    });
    return;
  }
  const requestedRole = cleanStr(req.body?.role, 30) as AppRole;
  const ministry_id = req.body?.ministry_id ? Number(req.body.ministry_id) : null;
  const resolved = resolveBidirectionalRankTitle({
    rankLevel: req.body?.rank_level,
    title: cleanStr(req.body?.title, 100),
    syncMode: req.body?.syncMode === 'by_title' || req.body?.syncMode === 'by_rank' ? req.body.syncMode : 'auto',
    currentRankLevel: existing.rank_level,
    currentTitle: existing.title,
  });
  const rank_level = resolved.rank_level;
  const status = normalizeStatusCode(req.body?.status) || cleanStr(req.body?.status, 30);
  const admin_notes = cleanStr(req.body?.admin_notes, 500);
  const is_honored = req.body?.is_honored ? 1 : 0;
  const honor_citation = cleanStr(req.body?.honor_citation, 400);
  const is_blacklisted = req.body?.is_blacklisted ? 1 : 0;
  const service_hours = Math.max(0, Number(req.body?.service_hours) || 0);
  const badge_tier = cleanStr(req.body?.badge_tier, 30) || 'مبتدئ';
  const unlock = Boolean(req.body?.unlock);
  const is_preassigned = ministry_id ? (typeof req.body?.is_preassigned === 'boolean' ? (req.body.is_preassigned ? 1 : 0) : 1) : 0;
  const ministry_verified =
    typeof req.body?.ministry_verified === 'string' &&
    ['unassigned', 'pending', 'approved', 'rejected'].includes(req.body.ministry_verified)
      ? ministry_id ? req.body.ministry_verified : 'unassigned'
      : is_preassigned && ministry_id
      ? 'approved'
      : 'unassigned';
  const reason = cleanStr(req.body?.reason, 300) || 'تحديث إداري من لوحة Super Admin';

  if (requestedRole && !['supreme_admin', 'minister', 'employee', 'trainee', 'admin_game', 'merchant'].includes(requestedRole)) {
    res.status(400).json({ error: 'الدور الوظيفي غير صالح.' });
    return;
  }
  if (!['active', 'inactive', 'suspended', 'resigned', 'dismissed'].includes(status)) {
    res.status(400).json({ error: 'حالة الحساب غير صالحة.' });
    return;
  }

  if (
    status !== 'active' &&
    (existing.id === req.authUser!.id ||
      existing.game_id === req.authUser!.game_id ||
      existing.role === 'supreme_admin')
  ) {
    res.status(400).json({ error: 'لا يمكنك تعطيل حسابك' });
    return;
  }

  const role = deriveSingleRankRole(rank_level, {
    explicitRole:
      requestedRole === 'supreme_admin' || requestedRole === 'admin_game' || requestedRole === 'merchant'
        ? requestedRole
        : undefined,
  });

  let finalTitle = existing.game_id === '311302' && rank_level === 26 ? 'وسيط المملكة' : resolved.title;
  if (rank_level === 29 && existing.rank_level !== 29) {
    setSetting('king_advisor_unlocked', '1');
  }

  db.prepare(
    `UPDATE users
     SET full_name = ?, role = ?, title = ?, ministry_id = ?, rank_level = ?, status = ?, admin_notes = ?,
         is_honored = ?, honor_citation = ?, is_blacklisted = ?, service_hours = ?, badge_tier = ?,
         is_preassigned = ?, ministry_verified = ?,
         pending_ministry_id = CASE WHEN ? = 'approved' THEN NULL ELSE pending_ministry_id END,
         failed_attempts = CASE WHEN ? = 1 THEN 0 ELSE failed_attempts END,
         locked_until = CASE WHEN ? = 1 THEN NULL ELSE locked_until END
     WHERE id = ?`
  ).run(
    full_name,
    role,
    finalTitle,
    ministry_id,
    rank_level,
    status,
    admin_notes,
    is_honored,
    honor_citation,
    is_blacklisted,
    service_hours,
    badge_tier,
    is_preassigned,
    ministry_verified,
    ministry_verified,
    unlock ? 1 : 0,
    unlock ? 1 : 0,
    id
  );

  const syncResult = await pushEmployeeToAppsScript(id, {
    field: 'full_update',
    value: STATUS_AR_MAP[status] || status,
  });
  if (syncResult.configured && !syncResult.ok) {
    db.prepare(
      `UPDATE users
       SET full_name = ?, role = ?, title = ?, ministry_id = ?, rank_level = ?, status = ?, admin_notes = ?,
           is_honored = ?, honor_citation = ?, is_blacklisted = ?, service_hours = ?, badge_tier = ?,
           is_preassigned = ?, ministry_verified = ?, pending_ministry_id = ?, failed_attempts = ?, locked_until = ?
       WHERE id = ?`
    ).run(
      existing.full_name,
      existing.role,
      existing.title,
      existing.ministry_id,
      existing.rank_level,
      existing.status,
      existing.admin_notes,
      existing.is_honored,
      existing.honor_citation,
      existing.is_blacklisted,
      existing.service_hours,
      existing.badge_tier,
      existing.is_preassigned,
      existing.ministry_verified,
      existing.pending_ministry_id,
      existing.failed_attempts,
      existing.locked_until,
      id
    );
    res.status(502).json({ error: syncResult.message, syncResult });
    return;
  }

  if (existing.status === 'active' && status !== 'active') {
    const minRow = existing.ministry_id
      ? (db.prepare('SELECT name FROM ministries WHERE id = ?').get(existing.ministry_id) as { name: string } | undefined)
      : undefined;
    recordEmployeeArchiveAndSyncCitizen({
      gameId: existing.game_id,
      fullName: full_name,
      actionType: status === 'resigned' ? 'resigned' : status === 'dismissed' ? 'dismissed' : 'departed',
      ministryId: existing.ministry_id,
      ministryName: minRow?.name || '',
      rankLevel: rank_level,
      title: finalTitle,
      reason,
      recordedBy: req.authUser!.full_name,
      moveToCitizen: true,
    });
  } else if (existing.status !== 'active' && status === 'active') {
    const minRow = ministry_id
      ? (db.prepare('SELECT name FROM ministries WHERE id = ?').get(ministry_id) as { name: string } | undefined)
      : undefined;
    recordEmployeeArchiveAndSyncCitizen({
      gameId: existing.game_id,
      fullName: full_name,
      actionType: 'returned',
      ministryId: ministry_id,
      ministryName: minRow?.name || '',
      rankLevel: rank_level,
      title: finalTitle,
      reason: reason || 'عودة للخدمة النشطة',
      recordedBy: req.authUser!.full_name,
      moveToEmployee: true,
    });
  }

  logAudit({
    actorName: req.authUser!.full_name,
    actorGameId: req.authUser!.id > 0 ? req.authUser!.game_id : 'HIDDEN',
    actorRole: req.authUser!.role,
    action: 'تعديل صلاحيات / رتبة / ملف موظف',
    target: `${full_name} (${existing.game_id})`,
    oldValue: `${existing.role} | رتبة ${existing.rank_level} | ${existing.title} | ${existing.status}`,
    newValue: `${role} | رتبة ${rank_level} | ${finalTitle} | ${status}`,
    reason,
  });

  if (rank_level !== existing.rank_level) {
    createNotification(
      id,
      rank_level > existing.rank_level ? 'قرار ترقية وتحديث منصب' : 'قرار تعديل الرتبة والصلاحيات',
      `تم تحديث رتبتك إلى الرتبة ${rank_level} وتكليفك بمنصب (${finalTitle}).`
    );
    if (rank_level > existing.rank_level) {
      await sendDiscordWebhook(
        'قرار ترقية حكومي جديد',
        `يرقى **${full_name}** من الرتبة **${existing.rank_level}** إلى الرتبة **${rank_level}** بمنصب **${finalTitle}**.`
      );
    }
  }

  res.json({ user: getUserById(id), syncResult });
});

app.get('/api/supreme/all-tables', requireAuth, requireRoles(['supreme_admin']), (_req, res) => {
  res.json({
    users: db
      .prepare(
        `SELECT u.id, u.game_id, u.full_name, u.role, u.title, u.rank_level, r.rank_name,
                m.name AS ministry_name, u.is_preassigned, u.ministry_verified, u.status, u.service_hours, u.badge_tier, u.is_honored, u.is_blacklisted, u.created_at
         FROM users u
         LEFT JOIN gov_ranks r ON r.rank_number = u.rank_level
         LEFT JOIN ministries m ON m.id = u.ministry_id
         ORDER BY u.id DESC`
      )
      .all(),
    whitelist_entries: db
      .prepare(
        `SELECT w.id, w.game_id, w.full_name, w.training_date, w.target_role, w.target_rank, w.target_title, w.used_at, w.created_at
         FROM whitelist_entries w ORDER BY w.id DESC`
      )
      .all(),
    ministry_verification_requests: db
      .prepare(
        `SELECT v.id, u.full_name, u.game_id, u.rank_level, m.name AS requested_ministry, v.relationship_type, v.status, v.created_at
         FROM ministry_verification_requests v
         JOIN users u ON u.id = v.user_id
         JOIN ministries m ON m.id = v.requested_ministry_id
         ORDER BY v.id DESC`
      )
      .all(),
    ministry_join_requests: db
      .prepare(
        `SELECT j.id, u.full_name, u.game_id, u.rank_level, m.name AS target_ministry, j.deputy_recommendation, j.status, j.created_at
         FROM ministry_join_requests j
         JOIN users u ON u.id = j.user_id
         JOIN ministries m ON m.id = j.target_ministry_id
         ORDER BY j.id DESC`
      )
      .all(),
    gov_ranks: db.prepare('SELECT * FROM gov_ranks ORDER BY rank_number ASC').all(),
    ministries: db.prepare('SELECT * FROM ministries ORDER BY display_order ASC').all(),
    decrees: db.prepare('SELECT * FROM decrees ORDER BY id DESC').all(),
    laws: db
      .prepare('SELECT id, code_number, title, category, version, summary, review_stage, pdf_filename, published_at FROM laws ORDER BY id DESC')
      .all(),
    associations: db.prepare('SELECT * FROM associations ORDER BY id DESC').all(),
    suggestions: db.prepare('SELECT * FROM suggestions ORDER BY id DESC').all(),
    market_categories: db.prepare('SELECT * FROM market_categories ORDER BY id ASC').all(),
    market_products: db
      .prepare(
        `SELECT p.*, c.name AS category_name FROM market_products p LEFT JOIN market_categories c ON c.id = p.category_id ORDER BY p.id DESC`
      )
      .all(),
    merchants: db.prepare('SELECT * FROM merchants ORDER BY id DESC').all(),
    market_requests: db.prepare('SELECT * FROM market_requests ORDER BY id DESC').all(),
    hr_requests: db
      .prepare(
        `SELECT r.*, u.full_name, u.game_id FROM hr_requests r JOIN users u ON u.id = r.user_id ORDER BY r.id DESC`
      )
      .all(),
    admin_announcements: db.prepare('SELECT * FROM admin_announcements ORDER BY id DESC').all(),
    audit_logs: db.prepare('SELECT * FROM audit_logs ORDER BY id DESC LIMIT 300').all(),
  });
});

// Edit Official Government Ranks (1-30) in One Place
app.put('/api/supreme/ranks/:rankNumber', requireAuth, requireRoles(['supreme_admin']), (req: AuthedRequest, res) => {
  const rankNumber = Number(req.params.rankNumber);
  const rankName = cleanStr(req.body?.rank_name, 80);
  if (!Number.isInteger(rankNumber) || rankNumber < 1 || rankNumber > 30 || !rankName) {
    res.status(400).json({ error: 'بيانات الرتبة غير صالحة.' });
    return;
  }

  const prev = db.prepare('SELECT rank_name FROM gov_ranks WHERE rank_number = ?').get(rankNumber) as
    | { rank_name: string }
    | undefined;

  db.prepare("UPDATE gov_ranks SET rank_name = ?, updated_at = datetime('now') WHERE rank_number = ?").run(
    rankName,
    rankNumber
  );

  logAudit({
    actorName: req.authUser!.full_name,
    actorGameId: req.authUser!.game_id,
    actorRole: req.authUser!.role,
    action: 'تعديل اسم رتبة حكومية',
    target: `رتبة ${rankNumber}`,
    oldValue: prev?.rank_name || '',
    newValue: rankName,
  });

  res.json({ ok: true });
});

// Add / Update / Delete Ministries without Code
app.post('/api/supreme/ministries', requireAuth, requireRoles(['supreme_admin']), (req: AuthedRequest, res) => {
  const name = cleanStr(req.body?.name, 120);
  const slug =
    cleanStr(req.body?.slug, 60)
      .toLowerCase()
      .replace(/[^a-z0-9-]/g, '-') || `min-${crypto.randomBytes(3).toString('hex')}`;
  const category = ['sovereign', 'service', 'independent'].includes(req.body?.category)
    ? req.body.category
    : 'service';
  const leader_title = cleanStr(req.body?.leader_title, 80) || 'وزير';
  const leader_name = cleanStr(req.body?.leader_name, 100);
  const icon_url = sanitizeSafeMediaUrl(req.body?.icon_url);
  const description = cleanStr(req.body?.description, 500);
  const accepting_trainees = req.body?.accepting_trainees ? 1 : 0;

  if (!name || !description) {
    res.status(400).json({ error: 'اسم الوزارة والوصف مطلوبان.' });
    return;
  }
  if (leader_name && !isEnglishFullName(leader_name)) {
    res.status(400).json({ error: 'اسم المسؤول يجب أن يكون بالإنجليزية بصيغة FirstName LastName مثال: Nasser NasFar' });
    return;
  }

  const info = db
    .prepare(
      `INSERT INTO ministries (slug, name, category, leader_title, leader_name, icon_url, description, accepting_trainees, display_order)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, 50)`
    )
    .run(slug, name, category, leader_title, leader_name, icon_url, description, accepting_trainees);

  const minId = Number(info.lastInsertRowid);
  db.prepare(
    `INSERT OR IGNORE INTO exams (ministry_id, title, description, duration_minutes, passing_score, is_active)
     VALUES (?, ?, ?, 10, 60, ?)`
  ).run(minId, `اختبار القبول — ${name}`, description, accepting_trainees);

  logAudit({
    actorName: req.authUser!.full_name,
    actorGameId: req.authUser!.game_id,
    actorRole: req.authUser!.role,
    action: 'إنشاء وزارة / مؤسسة جديدة',
    target: name,
    newValue: slug,
  });

  res.status(201).json({ id: minId });
});

app.patch('/api/supreme/ministries/:id', requireAuth, requireRoles(['supreme_admin']), (req: AuthedRequest, res) => {
  const id = Number(req.params.id);
  const existing = db.prepare('SELECT * FROM ministries WHERE id = ?').get(id) as
    | { id: number; name: string; category: string; leader_title: string; leader_name: string; icon_url?: string; description: string; accepting_trainees: number }
    | undefined;
  if (!existing) {
    res.status(404).json({ error: 'الوزارة غير موجودة.' });
    return;
  }
  const name = cleanStr(req.body?.name, 120) || existing.name;
  const leader_title = cleanStr(req.body?.leader_title, 80) || existing.leader_title;
  const leader_name = typeof req.body?.leader_name === 'string' ? cleanStr(req.body.leader_name, 100) : existing.leader_name;
  const icon_url = typeof req.body?.icon_url === 'string' ? sanitizeSafeMediaUrl(req.body.icon_url) : existing.icon_url || '';
  const description = cleanStr(req.body?.description, 500) || existing.description;
  const accepting_trainees = typeof req.body?.accepting_trainees === 'boolean' ? (req.body.accepting_trainees ? 1 : 0) : existing.accepting_trainees;

  if (leader_name && !isEnglishFullName(leader_name)) {
    res.status(400).json({ error: 'اسم المسؤول يجب أن يكون بالإنجليزية بصيغة FirstName LastName مثال: Nasser NasFar' });
    return;
  }

  db.prepare(
    'UPDATE ministries SET name = ?, leader_title = ?, leader_name = ?, icon_url = ?, description = ?, accepting_trainees = ? WHERE id = ?'
  ).run(name, leader_title, leader_name, icon_url, description, accepting_trainees, id);

  logAudit({
    actorName: req.authUser!.full_name,
    actorGameId: req.authUser!.game_id,
    actorRole: req.authUser!.role,
    action: 'تعديل بيانات وزارة',
    target: name,
    newValue: leader_name || 'شاغر',
  });

  res.json({ ok: true });
});

app.delete('/api/supreme/ministries/:id', requireAuth, requireRoles(['supreme_admin']), (req: AuthedRequest, res) => {
  const id = Number(req.params.id);
  db.prepare('DELETE FROM ministries WHERE id = ?').run(id);
  logAudit({
    actorName: req.authUser!.full_name,
    actorGameId: req.authUser!.game_id,
    actorRole: req.authUser!.role,
    action: 'حذف وزارة / مؤسسة',
    target: `#${id}`,
  });
  res.json({ ok: true });
});

// System Settings (Advisor Unlock, Discord Webhook, Banner Title, Custom Request Types)
app.get('/api/supreme/settings', requireAuth, requireRoles(['supreme_admin']), (_req, res) => {
  res.json({
    king_advisor_unlocked: getSetting('king_advisor_unlocked', '1') === '1',
    discord_webhook_url: getSetting('discord_webhook_url', ''),
    portal_banner_title: getSetting('portal_banner_title', 'البوابة الرقمية الرسمية لحكومة RP GRAND KSA1'),
    hero_building_image: getSetting('hero_building_image', ''),
  });
});

app.put('/api/supreme/settings', requireAuth, requireRoles(['supreme_admin']), (req: AuthedRequest, res) => {
  if (typeof req.body?.king_advisor_unlocked === 'boolean') {
    setSetting('king_advisor_unlocked', req.body.king_advisor_unlocked ? '1' : '0');
  }
  if (typeof req.body?.discord_webhook_url === 'string') {
    setSetting('discord_webhook_url', cleanStr(req.body.discord_webhook_url, 400));
  }
  if (typeof req.body?.portal_banner_title === 'string' && req.body.portal_banner_title.trim()) {
    setSetting('portal_banner_title', cleanStr(req.body.portal_banner_title, 180));
  }
  if (typeof req.body?.hero_building_image === 'string') {
    const img = req.body.hero_building_image.trim();
    if (img === '') {
      setSetting('hero_building_image', '');
    } else if (/^data:image\/(png|jpeg|jpg|webp);base64,[A-Za-z0-9+/=]+$/.test(img) && img.length <= 5_500_000) {
      setSetting('hero_building_image', img);
    } else {
      res.status(400).json({ error: 'صيغة صورة المبنى الحكومي غير صالحة أو حجمها يتجاوز 4 ميجابايت.' });
      return;
    }
  }

  logAudit({
    actorName: req.authUser!.full_name,
    actorGameId: req.authUser!.game_id,
    actorRole: req.authUser!.role,
    action: 'تحديث إعدادات المنظومة',
    target: 'system_settings',
  });

  res.json({ ok: true });
});

app.post('/api/supreme/custom-request-types', requireAuth, requireRoles(['supreme_admin']), (req, res) => {
  const label = cleanStr(req.body?.label, 80);
  const target_portal = cleanStr(req.body?.target_portal, 60) || 'ombudsman';
  const description = cleanStr(req.body?.description, 200);
  if (!label) {
    res.status(400).json({ error: 'اسم نوع الطلب مطلوب.' });
    return;
  }
  const code = `REQ-${crypto.randomBytes(3).toString('hex').toUpperCase()}`;
  db.prepare('INSERT INTO custom_request_types (code, label, target_portal, description) VALUES (?, ?, ?, ?)').run(
    code,
    label,
    target_portal,
    description
  );
  res.status(201).json({ ok: true });
});

// Decrees & Laws CRUD (with Real PDF Upload for Laws)
app.post('/api/supreme/decrees', requireAuth, requireRoles(['supreme_admin']), async (req: AuthedRequest, res) => {
  const title = cleanStr(req.body?.title, 180);
  const category = cleanStr(req.body?.category, 30);
  const issuing_authority = cleanStr(req.body?.issuing_authority, 120) || 'الديوان الملكي ورئاسة الحكومة';
  const summary = cleanStr(req.body?.summary, 400);
  const content = cleanStr(req.body?.content, 3000);
  const is_urgent = req.body?.is_urgent ? 1 : 0;
  const is_royal = req.body?.is_royal ? 1 : 0;

  if (!title || !['تعيين', 'ترقية', 'إعفاء', 'مرسوم'].includes(category) || !summary || !content) {
    res.status(400).json({ error: 'يرجى استيفاء جميع بيانات المرسوم أو القرار.' });
    return;
  }

  const decree_number = makeTrackingCode(is_royal ? 'ROY' : 'DEC');
  const info = db
    .prepare(
      `INSERT INTO decrees (decree_number, title, category, issuing_authority, summary, content, is_urgent, is_royal, is_valid, created_by_id)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, 1, ?)`
    )
    .run(decree_number, title, category, issuing_authority, summary, content, is_urgent, is_royal, safeActorId(req.authUser!.id));

  logAudit({
    actorName: req.authUser!.full_name,
    actorGameId: req.authUser!.game_id,
    actorRole: req.authUser!.role,
    action: `نشر قرار (${category})`,
    target: decree_number,
    newValue: title,
  });

  await sendDiscordWebhook(`${category} رسمي جديد (${decree_number})`, `**${title}**\n${summary}`);

  const created = db.prepare('SELECT * FROM decrees WHERE id = ?').get(Number(info.lastInsertRowid));
  res.status(201).json({ decree: created });
});

app.patch('/api/supreme/decrees/:id/validity', requireAuth, requireRoles(['supreme_admin']), (req: AuthedRequest, res) => {
  const id = Number(req.params.id);
  const is_valid = req.body?.is_valid ? 1 : 0;
  db.prepare('UPDATE decrees SET is_valid = ? WHERE id = ?').run(is_valid, id);
  logAudit({
    actorName: req.authUser!.full_name,
    actorGameId: req.authUser!.game_id,
    actorRole: req.authUser!.role,
    action: is_valid ? 'إعادة تفعيل وثيقة قرار' : 'إيقاف سريان وثيقة قرار',
    target: `قرار #${id}`,
  });
  res.json({ ok: true });
});

app.delete('/api/supreme/decrees/:id', requireAuth, requireRoles(['supreme_admin']), (req: AuthedRequest, res) => {
  const id = Number(req.params.id);
  db.prepare('DELETE FROM decrees WHERE id = ?').run(id);
  logAudit({
    actorName: req.authUser!.full_name,
    actorGameId: req.authUser!.game_id,
    actorRole: req.authUser!.role,
    action: 'حذف قرار من السجل',
    target: `قرار #${id}`,
  });
  res.json({ ok: true });
});

app.get('/api/supreme/laws', requireAuth, requireRoles(['supreme_admin']), (_req, res) => {
  const rows = db.prepare('SELECT * FROM laws ORDER BY id DESC').all() as Array<Record<string, unknown>>;
  res.json({
    laws: rows.map(({ pdf_stored_name, ...rest }) => ({
      ...rest,
      has_pdf: Boolean(pdf_stored_name),
    })),
  });
});

app.post('/api/supreme/laws', requireAuth, requireRoles(['supreme_admin']), (req: AuthedRequest, res) => {
  const code_number = cleanStr(req.body?.code_number, 40).toUpperCase() || makeTrackingCode('LAW');
  const title = cleanStr(req.body?.title, 180);
  const rawCat = cleanStr(req.body?.category, 80);
  const category = (OFFICIAL_LAW_CATEGORIES as readonly string[]).includes(rawCat)
    ? rawCat
    : OFFICIAL_LAW_CATEGORIES[0];
  const version = cleanStr(req.body?.version, 20) || '1.0';
  const summary = cleanStr(req.body?.summary, 400);
  const content = cleanStr(req.body?.content, 12000);
  const published_at = cleanStr(req.body?.published_at, 30) || new Date().toISOString().slice(0, 10);
  const review_stageRaw = cleanStr(req.body?.review_stage, 60);
  const review_stage = [
    'مسودة',
    'قيد المراجعة',
    'بانتظار موافقة الملك',
    'بانتظار مراجعة الإدارة',
    'مرفوض - مرجع للوزير',
    'رسمي - منشور في الجريدة',
    'مصادق عليه',
  ].includes(review_stageRaw)
    ? review_stageRaw === 'مصادق عليه'
      ? 'رسمي - منشور في الجريدة'
      : review_stageRaw
    : 'رسمي - منشور في الجريدة';

  const pdfBase64 = typeof req.body?.pdfBase64 === 'string' ? req.body.pdfBase64.trim() : '';
  const pdfFilename = cleanStr(req.body?.pdfFilename, 140) || `${code_number}.pdf`;

  if (!title || (!content && !pdfBase64)) {
    res.status(400).json({ error: 'يرجى إدخال اسم القانون وإرفاق ملف PDF أو كتابة بنود القانون.' });
    return;
  }

  let pdf_stored_name = '';
  let storedFilenameOut = '';
  if (pdfBase64) {
    const cleanB64 = pdfBase64.replace(/^data:application\/pdf;base64,/, '');
    const buf = Buffer.from(cleanB64, 'base64');
    if (buf.length < 8 || buf.subarray(0, 5).toString('ascii') !== '%PDF-') {
      res.status(400).json({ error: 'الملف المرفوع ليس ملف PDF صالحاً.' });
      return;
    }
    if (buf.length > 10 * 1024 * 1024) {
      res.status(400).json({ error: 'حجم ملف PDF يتجاوز الحد الأقصى المسموح (10 ميجابايت).' });
      return;
    }
    pdf_stored_name = `${crypto.randomUUID()}.pdf`;
    storedFilenameOut = pdfFilename.endsWith('.pdf') ? pdfFilename : `${pdfFilename}.pdf`;
    const dest = path.resolve(lawsPdfDir, pdf_stored_name);
    if (!dest.startsWith(lawsPdfDir + path.sep)) {
      res.status(400).json({ error: 'مسار الملف غير صالح.' });
      return;
    }
    fs.writeFileSync(dest, buf);
  }

  const info = db
    .prepare(
      `INSERT INTO laws (code_number, title, category, version, summary, content, review_stage, pdf_filename, pdf_stored_name, published_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    )
    .run(
      code_number,
      title,
      category,
      version,
      summary || title,
      content || 'مرفق في ملف PDF الرسمي',
      review_stage,
      storedFilenameOut,
      pdf_stored_name,
      published_at
    );

  logAudit({
    actorName: req.authUser!.full_name,
    actorGameId: req.authUser!.game_id,
    actorRole: req.authUser!.role,
    action: 'رفع ونشر قانون رسمي',
    target: `${code_number} — ${title}`,
    newValue: `${category} (${pdf_stored_name ? 'مرفق PDF' : 'نصي'})`,
  });

  const created = db.prepare('SELECT * FROM laws WHERE id = ?').get(Number(info.lastInsertRowid)) as Record<string, unknown>;
  res.status(201).json({
    law: { ...created, has_pdf: Boolean(created.pdf_stored_name) },
  });
});

app.delete('/api/supreme/laws/:id', requireAuth, requireRoles(['supreme_admin']), (req: AuthedRequest, res) => {
  const id = Number(req.params.id);
  const existing = db.prepare('SELECT pdf_stored_name, title FROM laws WHERE id = ?').get(id) as
    | { pdf_stored_name: string; title: string }
    | undefined;
  if (existing?.pdf_stored_name) {
    const resolved = path.resolve(lawsPdfDir, path.basename(existing.pdf_stored_name));
    if (resolved.startsWith(lawsPdfDir + path.sep) && fs.existsSync(resolved)) {
      fs.unlinkSync(resolved);
    }
  }
  db.prepare('DELETE FROM laws WHERE id = ?').run(id);
  logAudit({
    actorName: req.authUser!.full_name,
    actorGameId: req.authUser!.game_id,
    actorRole: req.authUser!.role,
    action: 'حذف قانون من المكتبة التشريعية',
    target: existing?.title || `#${id}`,
  });
  res.json({ ok: true });
});

app.delete('/api/supreme/associations/:id', requireAuth, requireRoles(['supreme_admin']), (req, res) => {
  db.prepare('DELETE FROM associations WHERE id = ?').run(Number(req.params.id));
  res.json({ ok: true });
});

app.delete('/api/supreme/suggestions/:id', requireAuth, requireRoles(['supreme_admin']), (req, res) => {
  db.prepare('DELETE FROM suggestions WHERE id = ?').run(Number(req.params.id));
  res.json({ ok: true });
});

app.delete('/api/supreme/market-products/:id', requireAuth, requireRoles(['supreme_admin']), (req, res) => {
  db.prepare('DELETE FROM market_products WHERE id = ?').run(Number(req.params.id));
  res.json({ ok: true });
});

app.delete('/api/supreme/merchants/:id', requireAuth, requireRoles(['supreme_admin']), (req, res) => {
  db.prepare('DELETE FROM merchants WHERE id = ?').run(Number(req.params.id));
  res.json({ ok: true });
});

// Excel / CSV Export & Import for Super Admin
function sanitizeCsvCell(val: unknown): string {
  const s = String(val ?? '');
  const safe = /^[=+\-@\t\r]/.test(s) ? `'${s}` : s;
  return `"${safe.replace(/"/g, '""')}"`;
}

function escapeXml(val: unknown): string {
  return String(val ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

app.get('/api/supreme/export/:table', requireAuth, requireRoles(['supreme_admin']), (req, res) => {
  const table = cleanStr(req.params.table, 40);
  const format = cleanStr(req.query.format, 10) === 'excel' ? 'excel' : 'csv';

  const queries: Record<string, string> = {
    users: `SELECT u.id, u.game_id, u.full_name, u.role, u.rank_level, r.rank_name, u.title, m.slug AS ministry_slug, u.status, u.service_hours, u.badge_tier, u.created_at FROM users u LEFT JOIN gov_ranks r ON r.rank_number = u.rank_level LEFT JOIN ministries m ON m.id = u.ministry_id ORDER BY u.id ASC`,
    gov_ranks: 'SELECT rank_number, rank_name, updated_at FROM gov_ranks ORDER BY rank_number ASC',
    ministries: 'SELECT id, slug, name, category, leader_title, leader_name, accepting_trainees FROM ministries ORDER BY id ASC',
    decrees: 'SELECT id, decree_number, title, category, issuing_authority, summary, is_valid, published_at FROM decrees ORDER BY id DESC',
    laws: 'SELECT id, code_number, title, category, version, summary, review_stage, pdf_filename, published_at FROM laws ORDER BY id DESC',
    associations: 'SELECT id, tracking_code, name, activity_type, founder_name, status, temp_receipt_no, final_receipt_no, created_at FROM associations ORDER BY id DESC',
    suggestions: 'SELECT id, tracking_code, type, target_entity, subject, status, official_response, created_at FROM suggestions ORDER BY id DESC',
    market_products: 'SELECT p.id, c.name AS category_name, p.name, p.supplier_buy_price, p.min_sell_price, p.max_sell_price, p.reference_price, p.current_avg_sell_price FROM market_products p LEFT JOIN market_categories c ON c.id = p.category_id ORDER BY p.id ASC',
    merchants: 'SELECT id, game_id, owner_name, store_name, status, violations_count, compliance_note, created_at FROM merchants ORDER BY id DESC',
    audit_logs: 'SELECT id, actor_name, actor_game_id, actor_role, action, target, old_value, new_value, reason, created_at FROM audit_logs ORDER BY id DESC LIMIT 1000',
  };

  const sql = queries[table];
  if (!sql) {
    res.status(400).json({ error: 'الجدول المطلوب غير صالح للتصدير.' });
    return;
  }

  const rows = db.prepare(sql).all() as Array<Record<string, unknown>>;
  const headers = rows.length > 0 ? Object.keys(rows[0]) : ['no_records'];
  const today = new Date().toISOString().slice(0, 10);

  if (format === 'excel') {
    const xmlRows = [
      `<Row>${headers.map((h) => `<Cell><Data ss:Type="String">${escapeXml(h)}</Data></Cell>`).join('')}</Row>`,
      ...rows.map(
        (r) =>
          `<Row>${headers
            .map((h) => {
              const v = r[h] ?? '';
              const isNum = typeof v === 'number';
              return `<Cell><Data ss:Type="${isNum ? 'Number' : 'String'}">${escapeXml(v)}</Data></Cell>`;
            })
            .join('')}</Row>`
      ),
    ].join('');

    const workbookXml = `<?xml version="1.0" encoding="UTF-8"?>
<?mso-application progid="Excel.Sheet"?>
<Workbook xmlns="urn:schemas-microsoft-com:office:spreadsheet"
 xmlns:ss="urn:schemas-microsoft-com:office:spreadsheet">
 <Worksheet ss:Name="${escapeXml(table)}">
  <Table>${xmlRows}</Table>
 </Worksheet>
</Workbook>`;
    res.setHeader('Content-Type', 'application/vnd.ms-excel; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="ksa1-${table}-${today}.xls"`);
    res.send('\uFEFF' + workbookXml);
    return;
  }

  const csvLines = [
    headers.map(sanitizeCsvCell).join(','),
    ...rows.map((r) => headers.map((h) => sanitizeCsvCell(r[h])).join(',')),
  ].join('\r\n');

  res.setHeader('Content-Type', 'text/csv; charset=utf-8');
  res.setHeader('Content-Disposition', `attachment; filename="ksa1-${table}-${today}.csv"`);
  res.send('\uFEFF' + csvLines);
});

app.post('/api/supreme/import-csv', requireAuth, requireRoles(['supreme_admin']), (req: AuthedRequest, res) => {
  const table = cleanStr(req.body?.table, 40);
  const rows = Array.isArray(req.body?.rows) ? (req.body.rows as Array<Record<string, string>>) : [];

  if (!rows.length || rows.length > 2000) {
    res.status(400).json({ error: 'يرجى تزويد ملف يحتوي على صفوف صالحة (بحد أقصى 2000 صف).' });
    return;
  }

  let processed = 0;
  const skipped: string[] = [];

  const allMinistries = db.prepare('SELECT id, slug, name FROM ministries').all() as Array<{
    id: number;
    slug: string;
    name: string;
  }>;
  const allRanks = db.prepare('SELECT rank_number, rank_name FROM gov_ranks').all() as Array<{
    rank_number: number;
    rank_name: string;
  }>;

  const tx = db.transaction(() => {
    if (table === 'users') {
      for (const r of rows) {
        const game_id = cleanStr(r.game_id || r['رقم الهوية'] || r['Game ID'] || '', 30);
        const full_name = cleanStr(r.full_name || r['الاسم'] || r['Name'] || '', 100);
        const role = cleanStr(r.role || r['الدور'] || 'employee', 30);

        let rank_level = Number(r.rank_level || r['رقم الرتبة'] || 0);
        if (!rank_level || Number.isNaN(rank_level)) {
          const rankNameStr = cleanStr(r.rank_name || r['الرتبة'] || '', 80);
          const matchedRank = allRanks.find((rk) => rk.rank_name.trim() === rankNameStr);
          rank_level = matchedRank ? matchedRank.rank_number : 7;
        }
        rank_level = Math.max(1, Math.min(30, rank_level));

        const title = cleanStr(r.title || r['المنصب'] || 'موظف حكومي', 100);
        const ministryHint = cleanStr(r.ministry_slug || r.ministry_name || r['الوزارة'] || '', 120);
        const mRow = ministryHint
          ? allMinistries.find((m) => m.slug === ministryHint || m.name.trim() === ministryHint)
          : undefined;
        const status = normalizeStatusCode(r.status) || (['active', 'inactive', 'suspended', 'resigned', 'dismissed'].includes(r.status) ? r.status : 'active');
        const isPreassigned = r.is_preassigned === '0' ? 0 : 1;
        const verifiedState = mRow ? 'approved' : 'unassigned';

        if (!game_id || !full_name || !isEnglishFullName(full_name)) {
          skipped.push(game_id || full_name || 'صف غير مكتمل');
          continue;
        }

        const safeRole = ['supreme_admin', 'minister', 'employee', 'trainee', 'admin_game', 'merchant'].includes(role)
          ? role
          : rank_level >= 25
          ? 'minister'
          : 'employee';

        db.prepare(
          `INSERT INTO users (game_id, full_name, role, title, ministry_id, rank_level, status, is_preassigned, ministry_verified)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
           ON CONFLICT(game_id) DO UPDATE SET
             full_name = excluded.full_name,
             role = excluded.role,
             title = excluded.title,
             ministry_id = COALESCE(excluded.ministry_id, users.ministry_id),
             rank_level = excluded.rank_level,
             status = excluded.status,
             is_preassigned = excluded.is_preassigned,
             ministry_verified = CASE
               WHEN excluded.ministry_id IS NOT NULL THEN 'approved'
               ELSE users.ministry_verified
             END`
        ).run(game_id, full_name, safeRole, title, mRow?.id ?? null, rank_level, status, isPreassigned, verifiedState);
        processed++;
      }
    } else if (table === 'gov_ranks') {
      for (const r of rows) {
        const rank_number = Number(r.rank_number);
        const rank_name = cleanStr(r.rank_name, 80);
        if (!Number.isInteger(rank_number) || rank_number < 1 || rank_number > 30 || !rank_name) {
          skipped.push(String(r.rank_number || 'صف'));
          continue;
        }
        db.prepare("UPDATE gov_ranks SET rank_name = ?, updated_at = datetime('now') WHERE rank_number = ?").run(
          rank_name,
          rank_number
        );
        processed++;
      }
    } else if (table === 'market_products') {
      for (const r of rows) {
        const catName = cleanStr(r.category_name || 'سلع عامة', 100);
        const prodName = cleanStr(r.name, 120);
        const buy = Math.max(1, Number(r.supplier_buy_price) || 1);
        const minP = Math.max(1, Number(r.min_sell_price) || buy);
        const maxP = Math.max(minP, Number(r.max_sell_price) || minP);
        const refP = Number(r.reference_price) || Math.round((minP + maxP) / 2);
        if (!prodName) {
          skipped.push('منتج بدون اسم');
          continue;
        }
        db.prepare('INSERT OR IGNORE INTO market_categories (name, max_margin_percent) VALUES (?, 25)').run(catName);
        const cat = db.prepare('SELECT id FROM market_categories WHERE name = ?').get(catName) as { id: number };
        db.prepare(
          `INSERT INTO market_products (category_id, name, supplier_buy_price, min_sell_price, max_sell_price, reference_price, current_avg_sell_price)
           VALUES (?, ?, ?, ?, ?, ?, ?)`
        ).run(cat.id, prodName, buy, minP, maxP, refP, refP);
        processed++;
      }
    } else {
      throw new Error('الاستيراد متاح لجداول: users, gov_ranks, market_products');
    }
  });

  try {
    tx();
  } catch (err) {
    res.status(400).json({ error: err instanceof Error ? err.message : 'فشل الاستيراد.' });
    return;
  }

  logAudit({
    actorName: req.authUser!.full_name,
    actorGameId: req.authUser!.game_id,
    actorRole: req.authUser!.role,
    action: `استيراد بيانات CSV/Excel إلى (${table})`,
    target: `${processed} صف`,
    reason: skipped.length ? `تم تخطي ${skipped.length} صف` : 'استيراد ناجح',
  });

  res.json({ processed, skippedCount: skipped.length, skipped });
});

// Database Backup Snapshot Download (JSON for Super Admin)
app.get('/api/supreme/backup', requireAuth, requireRoles(['supreme_admin']), (_req, res) => {
  const backup = {
    exportedAt: new Date().toISOString(),
    gov_ranks: db.prepare('SELECT * FROM gov_ranks').all(),
    ministries: db.prepare('SELECT * FROM ministries').all(),
    users: db
      .prepare(
        'SELECT id, game_id, full_name, role, title, ministry_id, rank_level, status, is_blacklisted, service_hours, badge_tier, created_at FROM users'
      )
      .all(),
    decrees: db.prepare('SELECT * FROM decrees').all(),
    laws: db.prepare('SELECT id, code_number, title, category, version, summary, content, review_stage, pdf_filename, published_at FROM laws').all(),
    associations: db.prepare('SELECT * FROM associations').all(),
    suggestions: db.prepare('SELECT * FROM suggestions').all(),
    market_categories: db.prepare('SELECT * FROM market_categories').all(),
    market_products: db.prepare('SELECT * FROM market_products').all(),
    merchants: db.prepare('SELECT * FROM merchants').all(),
    audit_logs: db.prepare('SELECT * FROM audit_logs ORDER BY id DESC LIMIT 500').all(),
  };

  const today = new Date().toISOString().slice(0, 10);
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.setHeader('Content-Disposition', `attachment; filename="rp-grand-ksa1-backup-${today}.json"`);
  res.send(JSON.stringify(backup, null, 2));
});

// ============================================================================
// PROMPT 6 WORKFLOWS: MINISTER SEAL/SIGNATURE, MINISTER LAWS, ADMIN LAW REVIEW,
// DAILY MINISTRY UPDATES, 3-TABLE ARCHIVE & CITIZEN DOCUMENTS
// ============================================================================

app.post('/api/minister/seal-signature', requireAuth, requireVerifiedMinistry, (req: AuthedRequest, res) => {
  const user = req.authUser!;
  if (user.role !== 'minister' && user.role !== 'supreme_admin' && user.rank_level < 25) {
    res.status(403).json({ error: 'رفع الختم والتوقيع الرسمي متاح للوزراء والقادة المعتمدين فقط.' });
    return;
  }
  const custom_seal_url =
    typeof req.body?.custom_seal_url === 'string'
      ? req.body.custom_seal_url.trim() === ''
        ? ''
        : sanitizeSafeMediaUrl(req.body.custom_seal_url)
      : user.custom_seal_url || '';
  const custom_signature_url =
    typeof req.body?.custom_signature_url === 'string'
      ? req.body.custom_signature_url.trim() === ''
        ? ''
        : sanitizeSafeMediaUrl(req.body.custom_signature_url)
      : user.custom_signature_url || '';

  if (user.id > 0) {
    db.prepare('UPDATE users SET custom_seal_url = ?, custom_signature_url = ? WHERE id = ?').run(
      custom_seal_url,
      custom_signature_url,
      user.id
    );
  }
  res.json({ ok: true, user: user.id > 0 ? getUserById(user.id) : user });
});

app.get('/api/minister/laws', requireAuth, requireVerifiedMinistry, requireRoles(['minister', 'supreme_admin']), (req: AuthedRequest, res) => {
  const user = req.authUser!;
  const rows = (
    user.role === 'supreme_admin'
      ? db.prepare('SELECT * FROM laws ORDER BY id DESC').all()
      : db
          .prepare('SELECT * FROM laws WHERE created_by_ministry_id = ? OR created_by_user_id = ? ORDER BY id DESC')
          .all(user.ministry_id ?? -1, user.id)
  ) as Array<Record<string, unknown>>;

  res.json({
    laws: rows.map(({ pdf_stored_name, ...rest }) => ({
      ...rest,
      has_pdf: Boolean(pdf_stored_name),
    })),
  });
});

app.post('/api/minister/laws', requireAuth, requireVerifiedMinistry, requireRoles(['minister', 'supreme_admin']), (req: AuthedRequest, res) => {
  const user = req.authUser!;
  if (user.rank_level === 25 && user.role !== 'supreme_admin') {
    res.status(403).json({ error: 'إصدار مشاريع القوانين حصري للوزير.' });
    return;
  }
  const title = cleanStr(req.body?.title, 180);
  const rawCat = cleanStr(req.body?.category, 80);
  const category = (OFFICIAL_LAW_CATEGORIES as readonly string[]).includes(rawCat)
    ? rawCat
    : OFFICIAL_LAW_CATEGORIES[0];
  const version = cleanStr(req.body?.version, 20) || '1.0';
  const summary = cleanStr(req.body?.summary, 400) || title;
  const content = cleanStr(req.body?.content, 12000);
  if (!title || !content) {
    res.status(400).json({ error: 'عنوان القانون ونصه مطلوبان.' });
    return;
  }
  const code_number = makeTrackingCode('LAW');
  const published_at = new Date().toISOString().slice(0, 10);
  const info = db
    .prepare(
      `INSERT INTO laws (code_number, title, category, version, summary, content, review_stage, created_by_ministry_id, created_by_user_id, created_by_name, published_at)
       VALUES (?, ?, ?, ?, ?, ?, 'بانتظار موافقة الملك', ?, ?, ?, ?)`
    )
    .run(code_number, title, category, version, summary, content, user.ministry_id, safeActorId(user.id), user.full_name, published_at);

  logAudit({
    actorName: user.full_name,
    actorGameId: user.game_id,
    actorRole: user.role,
    action: 'إصدار مشروع قانون وإحالته للملك',
    target: `${code_number} — ${title}`,
  });

  const created = db.prepare('SELECT * FROM laws WHERE id = ?').get(Number(info.lastInsertRowid)) as Record<string, unknown>;
  res.status(201).json({ law: created });
});

app.put('/api/minister/laws/:id', requireAuth, requireVerifiedMinistry, requireRoles(['minister', 'supreme_admin']), (req: AuthedRequest, res) => {
  const user = req.authUser!;
  const id = Number(req.params.id);
  const existing = db.prepare('SELECT * FROM laws WHERE id = ?').get(id) as
    | { id: number; created_by_ministry_id: number | null; created_by_user_id: number | null; title: string; summary: string; content: string; category: string }
    | undefined;
  if (!existing) {
    res.status(404).json({ error: 'مشروع القانون غير موجود.' });
    return;
  }
  if (
    user.role !== 'supreme_admin' &&
    existing.created_by_ministry_id !== user.ministry_id &&
    existing.created_by_user_id !== user.id
  ) {
    res.status(403).json({ error: 'غير مصرح لك بتعديل مشروع قانون لجهة أخرى.' });
    return;
  }
  const title = cleanStr(req.body?.title, 180) || existing.title;
  const summary = cleanStr(req.body?.summary, 400) || existing.summary;
  const content = cleanStr(req.body?.content, 12000) || existing.content;
  const rawCat = cleanStr(req.body?.category, 80);
  const category = (OFFICIAL_LAW_CATEGORIES as readonly string[]).includes(rawCat) ? rawCat : existing.category;

  db.prepare(
    "UPDATE laws SET title = ?, category = ?, summary = ?, content = ?, review_stage = 'بانتظار موافقة الملك', reviewer_note = '' WHERE id = ?"
  ).run(title, category, summary, content, id);

  logAudit({
    actorName: user.full_name,
    actorGameId: user.game_id,
    actorRole: user.role,
    action: 'تعديل وإعادة رفع مشروع قانون للملك',
    target: title,
  });

  res.json({ ok: true });
});

app.patch('/api/supreme/laws/:id/decision', requireAuth, requireRoles(['supreme_admin']), (req: AuthedRequest, res) => {
  const id = Number(req.params.id);
  const decision = req.body?.decision === 'approve' ? 'approve' : req.body?.decision === 'reject' ? 'reject' : null;
  const note = cleanStr(req.body?.note, 500);
  if (!Number.isInteger(id) || !decision) {
    res.status(400).json({ error: 'قرار المراجعة غير صالح.' });
    return;
  }
  const law = db.prepare('SELECT id, title, created_by_user_id FROM laws WHERE id = ?').get(id) as
    | { id: number; title: string; created_by_user_id: number | null }
    | undefined;
  if (!law) {
    res.status(404).json({ error: 'القانون غير موجود.' });
    return;
  }
  if (decision === 'approve') {
    db.prepare(
      "UPDATE laws SET review_stage = 'رسمي - منشور في الجريدة', is_internal_applied = 0, reviewer_note = ?, admin_reviewed_at = datetime('now'), published_at = date('now') WHERE id = ?"
    ).run(note, id);
    if (law.created_by_user_id) {
      createNotification(law.created_by_user_id, 'اعتماد ونشر القانون في الجريدة الرسمية', `تمت الموافقة النهائية ونشر "${law.title}" (رسمي - منشور في الجريدة).`);
    }
  } else {
    if (!note) {
      res.status(400).json({ error: 'يرجى كتابة سبب الرفض ليُعاد القانون إلى الوزير.' });
      return;
    }
    db.prepare(
      "UPDATE laws SET review_stage = 'مرفوض - مرجع للوزير', reviewer_note = ?, admin_reviewed_at = datetime('now') WHERE id = ?"
    ).run(note, id);
    if (law.created_by_user_id) {
      createNotification(law.created_by_user_id, 'إرجاع مشروع قانون من الإدارة', `تم إرجاع "${law.title}" مع السبب: ${note}`);
    }
  }

  logAudit({
    actorName: req.authUser!.full_name,
    actorGameId: 'HIDDEN',
    actorRole: 'supreme_admin',
    action: decision === 'approve' ? 'موافقة الإدارة ونشر قانون في الجريدة الرسمية' : 'رفض الإدارة وإرجاع القانون للوزير',
    target: law.title,
    reason: note,
  });

  res.json({ ok: true });
});

// Administration Review for Family Parties (Step 2: pending_admin -> approved or rejected)
app.get('/api/supreme/family-parties', requireAuth, requireRoles(['supreme_admin']), (_req, res) => {
  const parties = db.prepare('SELECT * FROM family_parties ORDER BY id DESC').all();
  res.json({ parties });
});

app.patch('/api/supreme/family-parties/:id/decision', requireAuth, requireRoles(['supreme_admin']), (req: AuthedRequest, res) => {
  const id = Number(req.params.id);
  const decision = req.body?.decision === 'approve' ? 'approve' : req.body?.decision === 'reject' ? 'reject' : null;
  const reason = cleanStr(req.body?.reason, 400);

  if (!Number.isInteger(id) || !decision) {
    res.status(400).json({ error: 'قرار غير صالح.' });
    return;
  }
  const party = db.prepare('SELECT id, party_name, family_name, tracking_code FROM family_parties WHERE id = ?').get(id) as
    | { id: number; party_name: string; family_name: string; tracking_code: string }
    | undefined;
  if (!party) {
    res.status(404).json({ error: 'الطلب غير موجود.' });
    return;
  }

  if (decision === 'approve') {
    db.prepare(
      `UPDATE family_parties
       SET status = 'approved', status_label = 'معتمد', rejection_reason = '',
           reviewed_by = ?, admin_reviewed_at = datetime('now'), updated_at = datetime('now')
       WHERE id = ?`
    ).run(req.authUser!.full_name, id);
  } else {
    if (!reason) {
      res.status(400).json({ error: 'يرجى كتابة سبب الرفض ليظهر للمواطن عند التتبع.' });
      return;
    }
    db.prepare(
      `UPDATE family_parties
       SET status = 'rejected', status_label = 'مرفوض', rejection_reason = ?,
           reviewed_by = ?, admin_reviewed_at = datetime('now'), updated_at = datetime('now')
       WHERE id = ?`
    ).run(reason, req.authUser!.full_name, id);
  }

  logAudit({
    actorName: req.authUser!.full_name,
    actorGameId: 'HIDDEN',
    actorRole: 'supreme_admin',
    action: decision === 'approve' ? 'اعتماد الإدارة النهائي لحزب العائلة' : 'رفض الإدارة طلب تأسيس حزب',
    target: `${party.tracking_code} — ${party.party_name} (${party.family_name})`,
    reason,
  });

  res.json({ ok: true });
});

app.get('/api/ministry/daily-updates', requireAuth, requireVerifiedMinistry, requireRoles(['minister', 'supreme_admin']), (req: AuthedRequest, res) => {
  const user = req.authUser!;
  const updates =
    user.role === 'supreme_admin'
      ? db.prepare('SELECT * FROM daily_updates ORDER BY id DESC LIMIT 100').all()
      : db.prepare('SELECT * FROM daily_updates WHERE ministry_id = ? ORDER BY id DESC LIMIT 100').all(user.ministry_id ?? -1);
  const archive =
    user.role === 'supreme_admin'
      ? db.prepare('SELECT * FROM employee_archive ORDER BY id DESC LIMIT 100').all()
      : db.prepare('SELECT * FROM employee_archive WHERE ministry_id = ? ORDER BY id DESC LIMIT 100').all(user.ministry_id ?? -1);
  res.json({ updates, archive });
});

app.post('/api/ministry/daily-updates', requireAuth, requireVerifiedMinistry, requireRoles(['minister', 'supreme_admin']), (req: AuthedRequest, res) => {
  const user = req.authUser!;
  const action_type = cleanStr(req.body?.action_type, 30);
  if (!['added', 'departed', 'dismissed', 'resigned', 'promoted'].includes(action_type)) {
    res.status(400).json({ error: 'نوع التحديث اليومي غير صالح.' });
    return;
  }
  const target_game_id = cleanStr(req.body?.target_game_id, 30);
  const target_full_name = cleanStr(req.body?.target_full_name, 100);
  const new_rank = req.body?.new_rank ? Math.max(1, Math.min(25, Number(req.body.new_rank))) : null;
  const new_title = cleanStr(req.body?.new_title, 100);
  const notes = cleanStr(req.body?.notes, 400);
  const ministryId = user.role === 'supreme_admin' && req.body?.ministry_id ? Number(req.body.ministry_id) : user.ministry_id;

  if (!isValidNumericGameId(target_game_id)) {
    res.status(400).json({ error: 'رقم الهوية (ID) يجب أن يكون رقماً صحيحاً بدون حروف أو أصفار بادئة.' });
    return;
  }
  if (!target_full_name || !isEnglishFullName(target_full_name)) {
    res.status(400).json({ error: 'يجب كتابة الاسم بالإنجليزية بصيغة FirstName LastName.' });
    return;
  }

  const minRow = ministryId
    ? (db.prepare('SELECT id, name FROM ministries WHERE id = ?').get(ministryId) as { id: number; name: string } | undefined)
    : undefined;

  const info = db
    .prepare(
      `INSERT INTO daily_updates (ministry_id, ministry_name, submitted_by_user_id, submitted_by_name, action_type, target_game_id, target_full_name, new_rank, new_title, notes)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    )
    .run(
      minRow?.id ?? null,
      minRow?.name ?? (user.ministry_name || 'الحكومة'),
      safeActorId(user.id),
      user.full_name,
      action_type,
      target_game_id,
      target_full_name,
      new_rank,
      new_title,
      notes
    );

  logAudit({
    actorName: user.full_name,
    actorGameId: user.game_id,
    actorRole: user.role,
    action: `رفع تحديث يومي (${action_type})`,
    target: `${target_full_name} (${target_game_id})`,
    reason: notes,
  });

  const created = db.prepare('SELECT * FROM daily_updates WHERE id = ?').get(Number(info.lastInsertRowid));
  res.status(201).json({ update: created });
});

app.get('/api/admin/daily-archive', requireAuth, requireRoles(['supreme_admin']), (_req, res) => {
  const pendingUpdates = db
    .prepare("SELECT * FROM daily_updates WHERE status = 'pending' ORDER BY id ASC")
    .all();
  const recentAppliedUpdates = db
    .prepare("SELECT * FROM daily_updates WHERE status != 'pending' ORDER BY id DESC LIMIT 100")
    .all();
  const citizens = db.prepare('SELECT * FROM citizens ORDER BY id DESC LIMIT 400').all();
  const archive = db.prepare('SELECT * FROM employee_archive ORDER BY id DESC LIMIT 400').all();
  const citizenDocumentRequests = db.prepare('SELECT * FROM citizen_document_requests ORDER BY id DESC LIMIT 200').all();
  res.json({ pendingUpdates, recentAppliedUpdates, citizens, archive, citizenDocumentRequests });
});

app.post('/api/admin/daily-updates/apply-midnight', requireAuth, requireRoles(['supreme_admin']), (req: AuthedRequest, res) => {
  const result = applyPendingDailyUpdates(req.authUser!.full_name);
  setSetting('last_midnight_apply_date', new Date().toISOString().slice(0, 10));
  res.json({ ok: true, ...result });
});

app.patch('/api/portal/citizen-documents/:id', requireAuth, requireRoles(['supreme_admin', 'minister']), (req: AuthedRequest, res) => {
  const id = Number(req.params.id);
  const status = cleanStr(req.body?.status, 30);
  const official_note = cleanStr(req.body?.official_note, 500);
  if (!['pending', 'under_review', 'approved', 'rejected', 'issued'].includes(status)) {
    res.status(400).json({ error: 'حالة الطلب غير صالحة.' });
    return;
  }
  db.prepare("UPDATE citizen_document_requests SET status = ?, official_note = ?, updated_at = datetime('now') WHERE id = ?").run(
    status,
    official_note,
    id
  );
  res.json({ ok: true });
});

app.use('/api', (err: unknown, _req: express.Request, res: express.Response, _next: express.NextFunction) => {
  const message = err instanceof Error ? err.message : 'خطأ داخلي في الخادم.';
  if (!res.headersSent) {
    res.status(500).json({ error: message });
  }
});

// ============================================================================
// VITE DEV MIDDLEWARE / PRODUCTION STATIC SERVING
// ============================================================================

async function startServer() {
  if (process.env.NODE_ENV !== 'production') {
    const vite = await createViteServer({
      server: { middlewareMode: true, hmr: false },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    if (fs.existsSync(distDir)) {
      app.use(express.static(distDir));
      app.get('*', (_req, res) => {
        res.sendFile(path.join(distDir, 'index.html'));
      });
    }
  }

  // Automatic midnight daily updates processor (checks every 60 seconds at 00:00-00:05)
  setInterval(() => {
    try {
      const now = new Date();
      if (now.getHours() === 0 && now.getMinutes() < 5) {
        const todayStr = now.toISOString().slice(0, 10);
        if (getSetting('last_midnight_apply_date', '') !== todayStr) {
          applyPendingDailyUpdates('النظام الآلي (منتصف الليل 12:00)');
          setSetting('last_midnight_apply_date', todayStr);
        }
      }
    } catch {
      // non-blocking midnight sweep
    }
  }, 60_000);

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`RP GRAND KSA1 Government Portal running on port ${PORT}`);
  });
}

startServer();
