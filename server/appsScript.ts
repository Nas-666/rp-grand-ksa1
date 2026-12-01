import { db } from './db.ts';
import {
  deriveSingleRankRole,
  normalizeStatusCode,
  resolveBidirectionalRankTitle,
  STATUS_AR_MAP,
} from './rbac.ts';

export interface AppsScriptSyncResult {
  configured: boolean;
  ok: boolean;
  message: string;
  syncedAt?: string;
}

export interface AppsScriptChangeHint {
  field?: string;
  value?: string | number;
  fields?: Record<string, string | number>;
}

function getSetting(key: string): string {
  const row = db
    .prepare('SELECT setting_value FROM system_settings WHERE setting_key = ?')
    .get(key) as { setting_value: string } | undefined;
  return row?.setting_value?.trim() || '';
}

function setSetting(key: string, value: string) {
  db.prepare(
    `INSERT INTO system_settings (setting_key, setting_value, updated_at)
     VALUES (?, ?, datetime('now'))
     ON CONFLICT(setting_key) DO UPDATE SET setting_value = excluded.setting_value, updated_at = datetime('now')`
  ).run(key, value);
}

export function validateAppsScriptUrl(rawUrl: string): string | null {
  const trimmed = rawUrl.trim();
  if (!trimmed) return null;
  try {
    const parsed = new URL(trimmed);
    const host = parsed.hostname.toLowerCase();
    if (
      parsed.protocol !== 'https:' ||
      (host !== 'script.google.com' && host !== 'script.googleusercontent.com')
    ) {
      return null;
    }
    return parsed.toString();
  } catch {
    return null;
  }
}

export function getConfiguredAppsScriptUrl(): string | null {
  const envUrl = process.env.APPS_SCRIPT_URL?.trim() || '';
  if (envUrl) return validateAppsScriptUrl(envUrl);
  const storedUrl = getSetting('apps_script_url');
  if (storedUrl) return validateAppsScriptUrl(storedUrl);
  return null;
}

export function getConfiguredAppsScriptKey(): string {
  return process.env.APPS_SCRIPT_KEY?.trim() || getSetting('apps_script_key') || '666';
}

export function getAppsScriptStatus() {
  const url = getConfiguredAppsScriptUrl();
  return {
    configured: Boolean(url),
    source: process.env.APPS_SCRIPT_URL?.trim() ? 'env' : url ? 'settings' : 'none',
    lastSync: getSetting('apps_script_last_sync') || null,
    lastError: getSetting('apps_script_last_error') || null,
  };
}

function stripHtmlSummary(raw: string): string {
  const titleMatch = raw.match(/<title[^>]*>([\s\S]*?)<\/title>/i);
  const errDivMatch = raw.match(/class=["'][^"']*errorMessage[^"']*["'][^>]*>([\s\S]*?)<\/div>/i);
  const candidate = (errDivMatch?.[1] || titleMatch?.[1] || raw)
    .replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<script[\s\S]*?<\/script>/gi, ' ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  return candidate.slice(0, 260);
}

async function parseAppsScriptResponse(
  response: Response,
  mode: 'GET' | 'POST'
): Promise<{ ok: true; data: unknown } | { ok: false; error: string }> {
  const rawText = await response.text();
  const trimmed = rawText.trim();

  const looksHtml =
    trimmed.startsWith('<') ||
    /<!doctype\s+html|<html|<head|<body/i.test(trimmed);

  if (looksHtml) {
    if (/Script function not found:\s*doPost/i.test(trimmed)) {
      return {
        ok: false,
        error:
          'خطأ من Apps Script: دالة doPost غير موجودة في النشر الحالي (Script function not found: doPost). أضف doPost وأعد النشر (Deploy -> New version).',
      };
    }
    if (/Script function not found:\s*doGet/i.test(trimmed)) {
      return {
        ok: false,
        error:
          'خطأ من Apps Script: دالة doGet غير موجودة في النشر الحالي (Script function not found: doGet).',
      };
    }
    if (/accounts\.google\.com|ServiceLogin/i.test(trimmed)) {
      return {
        ok: false,
        error:
          'رفض Google Apps Script الطلب: تأكد من ضبط النشر على Execute as: Me و Who has access: Anyone.',
      };
    }
    const summary = stripHtmlSummary(trimmed);
    return {
      ok: false,
      error: `خطأ من Google Apps Script (HTTP ${response.status}): ${summary || 'استجابة HTML بدلاً من JSON'}`,
    };
  }

  if (!trimmed) {
    return {
      ok: false,
      error: `استجابة فارغة من Google Apps Script (HTTP ${response.status}).`,
    };
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(trimmed);
  } catch {
    return {
      ok: false,
      error: `استجابة غير صالحة من Apps Script (HTTP ${response.status}): ${trimmed.slice(0, 240)}`,
    };
  }

  if (!response.ok) {
    const errMsg =
      parsed && typeof parsed === 'object'
        ? String(
            (parsed as Record<string, unknown>).error ||
              (parsed as Record<string, unknown>).message ||
              `HTTP ${response.status}`
          )
        : `HTTP ${response.status}`;
    return { ok: false, error: `رفض Apps Script الطلب: ${errMsg}` };
  }

  if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
    const obj = parsed as Record<string, unknown>;
    if (
      obj.ok === false ||
      obj.success === false ||
      obj.updated === false ||
      obj.found === false ||
      obj.status === 'error' ||
      typeof obj.error === 'string'
    ) {
      const msg = String(obj.error || obj.message || 'فشلت العملية في Google Apps Script.');
      return { ok: false, error: msg };
    }

    if (mode === 'POST') {
      const hasUpdateAck =
        obj.ok === true ||
        obj.success === true ||
        obj.updated === true ||
        obj.status === 'success' ||
        obj.status === 'ok' ||
        obj.result === 'updated' ||
        obj.result === 'ok';
      if (!hasUpdateAck) {
        return {
          ok: false,
          error: `استجاب Apps Script بدون تأكيد التحديث (تحقق من دعم doPost على action=update): ${trimmed.slice(0, 220)}`,
        };
      }
    }
  } else if (mode === 'POST') {
    return {
      ok: false,
      error: `استجاب Apps Script ببيانات قراءة فقط بدلاً من تأكيد التحديث عبر doPost: ${trimmed.slice(0, 180)}`,
    };
  }

  return { ok: true, data: parsed };
}

export async function pushEmployeeToAppsScript(
  userId: number,
  changeHint?: AppsScriptChangeHint,
  actorName = 'Super Admin'
): Promise<AppsScriptSyncResult> {
  const endpoint = getConfiguredAppsScriptUrl();
  if (!endpoint) {
    const msg = 'لم يتم ضبط رابط Apps Script API بعد (APPS_SCRIPT_URL). تم الحفظ في السجل المحلي.';
    logSyncOperation({
      actorName,
      action: 'تحديث موظف',
      field: changeHint?.field,
      newValue: String(changeHint?.value ?? ''),
      status: 'failed',
      message: msg,
    });
    return {
      configured: false,
      ok: false,
      message: msg,
    };
  }

  const row = db
    .prepare(
      `SELECT u.id, u.game_id, u.full_name, u.role, u.title, u.rank_level, r.rank_name,
              u.status, u.parallel_title, u.approval_status,
              u.ministry_id, m.slug AS ministry_slug, m.name AS ministry_name
       FROM users u
       LEFT JOIN gov_ranks r ON r.rank_number = u.rank_level
       LEFT JOIN ministries m ON m.id = u.ministry_id
       WHERE u.id = ?`
    )
    .get(userId) as
    | {
        id: number;
        game_id: string;
        full_name: string;
        role: string;
        title: string;
        rank_level: number;
        rank_name: string | null;
        status: string;
        parallel_title: string | null;
        approval_status: string | null;
        ministry_id: number | null;
        ministry_slug: string | null;
        ministry_name: string | null;
      }
    | undefined;

  if (!row) {
    return { configured: true, ok: false, message: 'السجل غير موجود.' };
  }

  const apiKey = getConfiguredAppsScriptKey();
  const statusArabic = STATUS_AR_MAP[row.status] || 'نشيط';
  const ministryDisplay = row.ministry_name || 'غير محدد (للتوزيع)';
  const parallelTitle = row.parallel_title || row.title;
  const approvalStatus = row.approval_status || 'موافق عليه';

  const postUrl = new URL(endpoint);
  postUrl.searchParams.set('action', 'update');
  postUrl.searchParams.set('KEY', apiKey);
  postUrl.searchParams.set('key', apiKey);
  postUrl.searchParams.set('apiKey', apiKey);
  postUrl.searchParams.set('passcode', apiKey);
  postUrl.searchParams.set('game_id', row.game_id);
  postUrl.searchParams.set('Game ID', row.game_id);
  postUrl.searchParams.set('field', changeHint?.field || 'full_update');
  postUrl.searchParams.set('value', String(changeHint?.value ?? statusArabic));

  const payload = {
    action: 'update',
    KEY: apiKey,
    key: apiKey,
    apiKey,
    passcode: apiKey,
    code: apiKey,
    APPS_SCRIPT_KEY: apiKey,
    database: 'GOV-RP-KSA1-DATABASE',
    game_id: row.game_id,
    gameId: row.game_id,
    'Game ID': row.game_id,
    full_name: row.full_name,
    'الاسم الكامل': row.full_name,
    status: statusArabic,
    status_code: row.status,
    'الحالة': statusArabic,
    ministry: ministryDisplay,
    'الوزارة': ministryDisplay,
    rank_level: row.rank_level,
    'الرتبة': row.rank_level,
    title: row.title,
    'الصفة الأصلية': row.title,
    'المنصب': row.title,
    parallel_title: parallelTitle,
    'الصفة الموازية': parallelTitle,
    approval_status: approvalStatus,
    'حالة الموافقة': approvalStatus,
    field: changeHint?.field || 'full_update',
    value: changeHint?.value ?? statusArabic,
    updates: {
      ...(changeHint?.fields || {}),
      full_name: row.full_name,
      'الاسم': row.full_name,
      'الاسم الكامل': row.full_name,
      rank_level: row.rank_level,
      'رقم الرتبة': row.rank_level,
      rank_name: row.rank_name || row.title,
      'الرتبة': row.rank_level,
      title: row.title,
      'المسمى الوظيفي': row.title,
      'الصفة الأصلية': row.title,
      'المنصب': row.title,
      parallel_title: parallelTitle,
      'الصفة الموازية': parallelTitle,
      approval_status: approvalStatus,
      'حالة الموافقة': approvalStatus,
      ministry: ministryDisplay,
      'الوزارة': ministryDisplay,
      ministry_slug: row.ministry_slug || '',
      status: statusArabic,
      'الحالة': statusArabic,
      status_code: row.status,
      role: row.role,
    },
    employee: {
      game_id: row.game_id,
      'Game ID': row.game_id,
      full_name: row.full_name,
      'الاسم': row.full_name,
      'الاسم الكامل': row.full_name,
      rank_level: row.rank_level,
      rank_name: row.rank_name || row.title,
      'الرتبة': row.rank_level,
      title: row.title,
      'الصفة الأصلية': row.title,
      'المسمى الوظيفي': row.title,
      'المنصب': row.title,
      parallel_title: parallelTitle,
      'الصفة الموازية': parallelTitle,
      approval_status: approvalStatus,
      'حالة الموافقة': approvalStatus,
      ministry: ministryDisplay,
      'الوزارة': ministryDisplay,
      ministry_slug: row.ministry_slug || '',
      status: statusArabic,
      'الحالة': statusArabic,
      status_code: row.status,
      role: row.role,
    },
  };

  try {
    let response = await fetch(postUrl.toString(), {
      method: 'POST',
      redirect: 'follow',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
      signal: AbortSignal.timeout(18000),
    });

    let parsed = await parseAppsScriptResponse(response, 'POST');
    if (!parsed.ok && parsed.error.includes('عملية غير معروفة')) {
      const compatUrl = new URL(endpoint);
      compatUrl.searchParams.set('action', 'updateEmployee');
      compatUrl.searchParams.set('KEY', apiKey);
      compatUrl.searchParams.set('key', apiKey);
      compatUrl.searchParams.set('apiKey', apiKey);
      compatUrl.searchParams.set('passcode', apiKey);

      response = await fetch(compatUrl.toString(), {
        method: 'POST',
        redirect: 'follow',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ...payload, action: 'updateEmployee' }),
        signal: AbortSignal.timeout(18000),
      });
      parsed = await parseAppsScriptResponse(response, 'POST');
    }

    if (!parsed.ok) {
      setSetting('apps_script_last_error', parsed.error);
      logSyncOperation({
        actorName,
        action: `تعديل ${row.full_name}`,
        gameId: row.game_id,
        field: changeHint?.field || 'تعديل',
        newValue: String(changeHint?.value ?? ''),
        status: 'failed',
        message: parsed.error,
      });
      return { configured: true, ok: false, message: parsed.error };
    }

    const syncedAt = new Date().toISOString();
    setSetting('apps_script_last_sync', syncedAt);
    setSetting('apps_script_last_error', '');
    const remoteMsg =
      parsed.data && typeof parsed.data === 'object' && !Array.isArray(parsed.data)
        ? String((parsed.data as Record<string, unknown>).message || '')
        : '';
    const successMsg = remoteMsg || 'تم الحفظ في Sheets بنجاح.';

    logSyncOperation({
      actorName,
      action: `تعديل ${row.full_name}`,
      gameId: row.game_id,
      field: changeHint?.field || 'تعديل',
      newValue: String(changeHint?.value ?? ''),
      status: 'success',
      message: successMsg,
    });

    return {
      configured: true,
      ok: true,
      message: successMsg,
      syncedAt,
    };
  } catch (err) {
    const msg =
      err instanceof Error
        ? `فشل الاتصال بـ Apps Script: ${err.message}`
        : 'تعذر الاتصال بخادم Apps Script.';
    setSetting('apps_script_last_error', msg);
    logSyncOperation({
      actorName,
      action: `تعديل ${row.full_name}`,
      gameId: row.game_id,
      field: changeHint?.field,
      newValue: String(changeHint?.value ?? ''),
      status: 'failed',
      message: msg,
    });
    return { configured: true, ok: false, message: msg };
  }
}

export function logSyncOperation(params: {
  actorName?: string;
  action: string;
  gameId?: string;
  field?: string;
  newValue?: string;
  status: 'success' | 'failed';
  message: string;
}) {
  try {
    db.prepare(`
      INSERT INTO sync_logs (actor_name, action, game_id, field, new_value, status, message, created_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, datetime('now'))
    `).run(
      params.actorName || 'Super Admin',
      params.action,
      params.gameId || null,
      params.field || null,
      params.newValue || null,
      params.status,
      params.message
    );
  } catch {
    // Non-blocking log
  }
}

export function getRecentSyncLogs(limit = 20) {
  try {
    return db
      .prepare('SELECT * FROM sync_logs ORDER BY id DESC LIMIT ?')
      .all(limit) as Array<{
        id: number;
        actor_name: string;
        action: string;
        game_id: string | null;
        field: string | null;
        new_value: string | null;
        status: string;
        message: string;
        created_at: string;
      }>;
  } catch {
    return [];
  }
}

export async function syncAllEmployeesToAppsScript(actorName = 'Super Admin'): Promise<{
  configured: boolean;
  ok: boolean;
  syncedCount: number;
  totalCount: number;
  message: string;
  details: Array<{ game_id: string; full_name: string; ok: boolean; message: string }>;
}> {
  const endpoint = getConfiguredAppsScriptUrl();
  if (!endpoint) {
    const msg = 'لم يتم ضبط رابط Apps Script API بعد (APPS_SCRIPT_URL).';
    logSyncOperation({
      actorName,
      action: 'مزامنة الكل',
      status: 'failed',
      message: msg,
    });
    return {
      configured: false,
      ok: false,
      syncedCount: 0,
      totalCount: 173,
      message: msg,
      details: [],
    };
  }

  const employees = db.prepare(`
    SELECT u.id, u.game_id, u.full_name, u.role, u.title, u.rank_level, r.rank_name,
           u.status, u.parallel_title, u.approval_status,
           u.ministry_id, m.slug AS ministry_slug, m.name AS ministry_name
    FROM users u
    LEFT JOIN gov_ranks r ON r.rank_number = u.rank_level
    LEFT JOIN ministries m ON m.id = u.ministry_id
    ORDER BY u.id ASC
  `).all() as Array<{
    id: number;
    game_id: string;
    full_name: string;
    role: string;
    title: string;
    rank_level: number;
    rank_name: string | null;
    status: string;
    parallel_title: string | null;
    approval_status: string | null;
    ministry_id: number | null;
    ministry_slug: string | null;
    ministry_name: string | null;
  }>;

  const apiKey = getConfiguredAppsScriptKey();
  const postUrl = new URL(endpoint);
  postUrl.searchParams.set('action', 'sync_all');
  postUrl.searchParams.set('KEY', apiKey);
  postUrl.searchParams.set('key', apiKey);
  postUrl.searchParams.set('passcode', apiKey);

  const formattedRows = employees.map((row) => ({
    game_id: row.game_id,
    'Game ID': row.game_id,
    full_name: row.full_name,
    'الاسم الكامل': row.full_name,
    rank_level: row.rank_level,
    'الرتبة': row.rank_level,
    title: row.title,
    'الصفة الأصلية': row.title,
    ministry: row.ministry_name || 'غير محدد (للتوزيع)',
    'الوزارة': row.ministry_name || 'غير محدد (للتوزيع)',
    status: STATUS_AR_MAP[row.status] || row.status,
    'الحالة': STATUS_AR_MAP[row.status] || row.status,
    role: row.role,
    parallel_title: row.parallel_title || row.title,
    'الصفة الموازية': row.parallel_title || row.title,
    approval_status: row.approval_status || 'موافق عليه',
    'حالة الموافقة': row.approval_status || 'موافق عليه',
  }));

  try {
    const res = await fetch(postUrl.toString(), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        action: 'sync_all',
        KEY: apiKey,
        key: apiKey,
        passcode: apiKey,
        database: 'GOV-RP-KSA1-DATABASE',
        total: employees.length,
        employees: formattedRows,
      }),
      signal: AbortSignal.timeout(30000),
    });

    const parsed = await parseAppsScriptResponse(res, 'POST');
    if (parsed.ok) {
      const msg = `تمت مزامنة جميع الموظفين الـ ${employees.length} مع Sheets بنجاح.`;
      setSetting('apps_script_last_sync', new Date().toISOString());
      setSetting('apps_script_last_error', '');
      logSyncOperation({
        actorName,
        action: 'مزامنة الكل (sync_all)',
        status: 'success',
        message: msg,
      });
      return {
        configured: true,
        ok: true,
        syncedCount: employees.length,
        totalCount: employees.length,
        message: msg,
        details: employees.map((e) => ({
          game_id: e.game_id,
          full_name: e.full_name,
          ok: true,
          message: 'تمت المزامنة بنجاح',
        })),
      };
    }

    // Fallback: iterate through employees if batch sync_all not handled in custom doPost
    const results: Array<{ game_id: string; full_name: string; ok: boolean; message: string }> = [];
    let successCount = 0;
    for (const emp of employees) {
      const singleRes = await pushEmployeeToAppsScript(emp.id, { field: 'full_update', value: emp.title }, actorName);
      if (singleRes.ok) successCount++;
      results.push({
        game_id: emp.game_id,
        full_name: emp.full_name,
        ok: singleRes.ok,
        message: singleRes.message,
      });
    }

    const overallOk = successCount > 0;
    const msg = overallOk
      ? `تمت مزامنة ${successCount} من ${employees.length} موظف مع Sheets.`
      : `فشلت مزامنة الموظفين مع Sheets: ${parsed.error}`;
    logSyncOperation({
      actorName,
      action: 'مزامنة الكل (فردي)',
      status: overallOk ? 'success' : 'failed',
      message: msg,
    });
    return {
      configured: true,
      ok: overallOk,
      syncedCount: successCount,
      totalCount: employees.length,
      message: msg,
      details: results,
    };
  } catch (err) {
    const errorMsg = err instanceof Error ? err.message : 'تعذر الاتصال بخادم Sheets.';
    logSyncOperation({
      actorName,
      action: 'مزامنة الكل',
      status: 'failed',
      message: errorMsg,
    });
    return {
      configured: true,
      ok: false,
      syncedCount: 0,
      totalCount: employees.length,
      message: `فشل الاتصال بـ Apps Script: ${errorMsg}`,
      details: [],
    };
  }
}

export async function pushNewEmployeeToAppsScript(userId: number): Promise<AppsScriptSyncResult> {
  const endpoint = getConfiguredAppsScriptUrl();
  if (!endpoint) {
    return {
      configured: false,
      ok: false,
      message: 'تم الحفظ في القاعدة المحلية (APPS_SCRIPT_URL غير مضبوط).',
    };
  }
  const row = db
    .prepare(
      `SELECT u.id, u.game_id, u.full_name, u.role, u.title, u.rank_level, r.rank_name,
              u.status, u.ministry_id, m.slug AS ministry_slug, m.name AS ministry_name
       FROM users u
       LEFT JOIN gov_ranks r ON r.rank_number = u.rank_level
       LEFT JOIN ministries m ON m.id = u.ministry_id
       WHERE u.id = ?`
    )
    .get(userId) as
    | {
        id: number;
        game_id: string;
        full_name: string;
        role: string;
        title: string;
        rank_level: number;
        rank_name: string | null;
        status: string;
        ministry_id: number | null;
        ministry_slug: string | null;
        ministry_name: string | null;
      }
    | undefined;

  if (!row) {
    return { configured: true, ok: false, message: 'السجل غير موجود.' };
  }

  const apiKey = getConfiguredAppsScriptKey();
  const statusArabic = STATUS_AR_MAP[row.status] || 'نشيط';
  const ministryDisplay = row.ministry_name || 'غير محدد (للتوزيع)';
  const postUrl = new URL(endpoint);
  postUrl.searchParams.set('action', 'addEmployee');
  postUrl.searchParams.set('key', apiKey);
  postUrl.searchParams.set('passcode', apiKey);

  try {
    const res = await fetch(postUrl.toString(), {
      method: 'POST',
      redirect: 'follow',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        action: 'addEmployee',
        passcode: apiKey,
        key: apiKey,
        database: 'GOV-RP-KSA1-DATABASE',
        game_id: row.game_id,
        'Game ID': row.game_id,
        full_name: row.full_name,
        'الاسم الكامل': row.full_name,
        rank_level: row.rank_level,
        'الرتبة': row.rank_level,
        title: row.title,
        'المنصب': row.title,
        ministry: ministryDisplay,
        'الوزارة': ministryDisplay,
        status: statusArabic,
        'الحالة': statusArabic,
      }),
      signal: AbortSignal.timeout(15000),
    });
    const parsed = await parseAppsScriptResponse(res, 'POST');
    if (parsed.ok) {
      return {
        configured: true,
        ok: true,
        message: 'تمت إضافة الموظف في Google Sheets (GOV-RP-KSA1-DATABASE) بنجاح.',
        syncedAt: new Date().toISOString(),
      };
    }
    return {
      configured: true,
      ok: false,
      message: `تم حفظ الموظف في القاعدة المحلية (${parsed.error})`,
    };
  } catch (err) {
    return {
      configured: true,
      ok: false,
      message: err instanceof Error ? err.message : 'تعذر مزامنة الموظف الجديد مع الشيت.',
    };
  }
}

export async function pushDocumentToAppsScript(doc: {
  serial_number: string;
  entity_code: string;
  entity_name: string;
  specialization_scope: string;
  title: string;
  doc_type: string;
  filename: string;
  mime_type: string;
  uploaded_by_name: string;
  drive_folder: string;
  base64Data?: string;
}): Promise<{ ok: boolean; status: string; message: string }> {
  const endpoint = getConfiguredAppsScriptUrl();
  if (!endpoint) {
    return {
      ok: false,
      status: 'archived_locally',
      message: 'تم الأرشفة محلياً داخل خزينة الجهة (لم يضبط رابط Drive Apps Script).',
    };
  }

  const apiKey = getConfiguredAppsScriptKey();
  const postUrl = new URL(endpoint);
  postUrl.searchParams.set('action', 'uploadDocument');
  postUrl.searchParams.set('passcode', apiKey);
  postUrl.searchParams.set('key', apiKey);

  try {
    const res = await fetch(postUrl.toString(), {
      method: 'POST',
      redirect: 'follow',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        action: 'uploadDocument',
        passcode: apiKey,
        key: apiKey,
        database: 'GOV-RP-KSA1-DATABASE',
        serial_number: doc.serial_number,
        entity_code: doc.entity_code,
        entity_name: doc.entity_name,
        specialization_scope: doc.specialization_scope,
        title: doc.title,
        doc_type: doc.doc_type,
        filename: doc.filename,
        mime_type: doc.mime_type,
        uploaded_by_name: doc.uploaded_by_name,
        drive_folder: doc.drive_folder,
        base64Data: doc.base64Data || '',
      }),
      signal: AbortSignal.timeout(18000),
    });
    const parsed = await parseAppsScriptResponse(res, 'POST');
    if (parsed.ok) {
      return {
        ok: true,
        status: 'synced_to_drive',
        message: 'تمت مزامنة المستند مع مجلد Google Drive عبر Apps Script.',
      };
    }
    return {
      ok: false,
      status: 'archived_locally',
      message: 'تم الحفظ في أرشيف الخادم الرسمي (مجلد Drive يتطلب تفعيل uploadDocument في Apps Script).',
    };
  } catch {
    return {
      ok: false,
      status: 'archived_locally',
      message: 'تم الحفظ في أرشيف الخادم الرسمي بنجاح.',
    };
  }
}

let inFlightPullPromise: Promise<{
  configured: boolean;
  ok: boolean;
  syncedCount: number;
  message: string;
}> | null = null;
let lastPullAtMs = 0;

export async function pullEmployeesIfStale(maxAgeMs = 15000) {
  if (!getConfiguredAppsScriptUrl()) {
    return {
      configured: false,
      ok: false,
      syncedCount: 0,
      message: 'Apps Script غير مضبوط.',
    };
  }
  if (Date.now() - lastPullAtMs < maxAgeMs) {
    return {
      configured: true,
      ok: true,
      syncedCount: 0,
      message: 'مُحدّث مؤخراً.',
    };
  }
  return pullEmployeesFromAppsScript();
}

export async function pullEmployeesFromAppsScript(): Promise<{
  configured: boolean;
  ok: boolean;
  syncedCount: number;
  message: string;
}> {
  if (inFlightPullPromise) {
    return inFlightPullPromise;
  }

  inFlightPullPromise = runPullEmployeesFromAppsScript();
  try {
    const res = await inFlightPullPromise;
    if (res.ok) {
      lastPullAtMs = Date.now();
    }
    return res;
  } finally {
    inFlightPullPromise = null;
  }
}

async function runPullEmployeesFromAppsScript(): Promise<{
  configured: boolean;
  ok: boolean;
  syncedCount: number;
  message: string;
}> {
  const endpoint = getConfiguredAppsScriptUrl();
  if (!endpoint) {
    return {
      configured: false,
      ok: false,
      syncedCount: 0,
      message: 'يرجى ضبط رابط Apps Script API (APPS_SCRIPT_URL) أولاً للمزامنة الحية مع GOV-RP-KSA1-DATABASE.',
    };
  }

  try {
    const apiKey = getConfiguredAppsScriptKey();
    const candidateActions: Array<string | null> = ['get_all', 'getAll', null, 'list', 'read', 'employees', 'get'];
    let parsed: { ok: true; data: unknown } | { ok: false; error: string } = {
      ok: false,
      error: 'تعذر جلب البيانات من Apps Script.',
    };

    for (const act of candidateActions) {
      const url = new URL(endpoint);
      if (act !== null) {
        url.searchParams.set('action', act);
      } else {
        url.searchParams.delete('action');
      }
      if (apiKey) {
        url.searchParams.set('KEY', apiKey);
        url.searchParams.set('key', apiKey);
        url.searchParams.set('apiKey', apiKey);
        url.searchParams.set('passcode', apiKey);
      }

      const res = await fetch(url.toString(), {
        method: 'GET',
        redirect: 'follow',
        signal: AbortSignal.timeout(18000),
      });

      parsed = await parseAppsScriptResponse(res, 'GET');
      if (parsed.ok) break;
      if (!parsed.error.includes('طلب غير معروف')) break;
    }

    if (!parsed.ok) {
      setSetting('apps_script_last_error', parsed.error);
      return { configured: true, ok: false, syncedCount: 0, message: parsed.error };
    }

    const json = parsed.data;
    const obj = json && typeof json === 'object' && !Array.isArray(json)
      ? (json as Record<string, unknown>)
      : null;

    const rawContainer: unknown[] = Array.isArray(json)
      ? json
      : Array.isArray(obj?.employees)
      ? (obj!.employees as unknown[])
      : Array.isArray(obj?.data)
      ? (obj!.data as unknown[])
      : Array.isArray(obj?.rows)
      ? (obj!.rows as unknown[])
      : Array.isArray(obj?.users)
      ? (obj!.users as unknown[])
      : Array.isArray(obj?.records)
      ? (obj!.records as unknown[])
      : Array.isArray(obj?.values)
      ? (obj!.values as unknown[])
      : [];

    // Convert 2D sheet values ([headerRow, ...dataRows]) into record objects if needed
    let rawList: Array<Record<string, unknown>> = [];
    if (rawContainer.length > 0 && Array.isArray(rawContainer[0])) {
      const headers = (rawContainer[0] as unknown[]).map((h) => String(h ?? '').trim());
      rawList = rawContainer.slice(1).map((arr) => {
        const rec: Record<string, unknown> = {};
        if (Array.isArray(arr)) {
          headers.forEach((h, i) => {
            if (h) rec[h] = arr[i];
          });
        }
        return rec;
      });
    } else {
      rawList = rawContainer.filter(
        (item): item is Record<string, unknown> => Boolean(item && typeof item === 'object' && !Array.isArray(item))
      );
    }

    if (rawList.length === 0) {
      const keysInfo = obj ? ` (الحقول المستلمة: ${Object.keys(obj).join(', ') || 'فارغ'})` : '';
      const msg = `اتصل الموقع بـ Apps Script بنجاح، لكن الاستجابة لم تتضمن صفوف موظفين${keysInfo}.`;
      setSetting('apps_script_last_error', msg);
      return {
        configured: true,
        ok: false,
        syncedCount: 0,
        message: msg,
      };
    }

    const pickField = (row: Record<string, unknown>, candidates: string[]): unknown => {
      const entries = Object.entries(row);
      for (const c of candidates) {
        if (row[c] !== undefined && row[c] !== null && String(row[c]).trim() !== '') {
          return row[c];
        }
        const normC = c.toLowerCase().replace(/[\s_-]+/g, '');
        const found = entries.find(
          ([k, v]) =>
            k.trim().toLowerCase().replace(/[\s_-]+/g, '') === normC &&
            v !== undefined &&
            v !== null &&
            String(v).trim() !== ''
        );
        if (found) return found[1];
      }
      return '';
    };

    const ministries = db
      .prepare('SELECT id, slug, name FROM ministries')
      .all() as Array<{ id: number; slug: string; name: string }>;

    const findMinistryId = (hint: string): number | null => {
      const clean = hint.trim();
      if (!clean || clean.includes('غير محدد') || clean === '-') return null;
      const normalized = clean.replace(/^ال/, '').replace(/\s+/g, ' ');
      const aliasSlugMap: Array<[RegExp, string]> = [
        [/الديوان الملكي|ديوان ملكي/, 'royal-court'],
        [/مستشار الملك|ديوان المستشار|مستشاري الملك/, 'king-advisor'],
        [/مجلس الحكومة|المجلس الحكومي|رئاسة الحكومة/, 'government-cabinet'],
        [/الداخلية/, 'ministry-interior'],
        [/المالية|الاقتصاد/, 'ministry-finance'],
        [/الثقافة|الإعلام|التواصل/, 'ministry-culture'],
        [/الحرس الملكي/, 'royal-guard'],
        [/التشغيل|الوظيفة العمومية/, 'ministry-employment'],
        [/وسيط المملكة|الحكامة/, 'ombudsman'],
        [/العدل/, 'ministry-justice'],
      ];
      for (const [pattern, targetSlug] of aliasSlugMap) {
        if (pattern.test(clean)) {
          const matched = ministries.find((m) => m.slug === targetSlug);
          if (matched) return matched.id;
        }
      }
      const exact = ministries.find((m) => m.slug === clean || m.name === clean);
      if (exact) return exact.id;
      const partial = ministries.find(
        (m) =>
          clean.includes(m.name) ||
          m.name.includes(clean) ||
          m.name.replace(/^ال/, '').includes(normalized)
      );
      return partial ? partial.id : null;
    };

    let syncedCount = 0;
    const findUserByNameStmt = db.prepare(
      'SELECT id, game_id, role FROM users WHERE LOWER(TRIM(full_name)) = LOWER(TRIM(?)) LIMIT 1'
    );
    const findUserByGidStmt = db.prepare('SELECT id, game_id, role FROM users WHERE game_id = ?');

    const tx = db.transaction(() => {
      for (const row of rawList) {
        let gameId = String(
          pickField(row, ['game_id', 'gameId', 'Game ID', 'رقم الهوية', 'id', 'المعرف'])
        ).trim();
        const fullName = String(
          pickField(row, ['full_name', 'fullName', 'name', 'الاسم', 'الاسم الكامل', 'اسم الموظف'])
        ).trim();
        if (!fullName) continue;

        let existing = gameId
          ? (findUserByGidStmt.get(gameId) as { id: number; game_id: string; role: string } | undefined)
          : undefined;
        if (!gameId) {
          existing = findUserByNameStmt.get(fullName) as
            | { id: number; game_id: string; role: string }
            | undefined;
          if (existing) {
            gameId = existing.game_id;
          }
        }
        if (!gameId) continue;

        const rawRankCol = pickField(row, ['الرتبة', 'rank']);
        const numericRankFromCol =
          rawRankCol !== undefined && rawRankCol !== null && /^\d+$/.test(String(rawRankCol).trim())
            ? Number(String(rawRankCol).trim())
            : undefined;

        const explicitRankNum = pickField(row, ['rank_level', 'rankLevel', 'rank_number', 'رقم الرتبة']);
        const rankInput =
          explicitRankNum !== undefined && explicitRankNum !== ''
            ? explicitRankNum
            : numericRankFromCol;

        const titleInput = String(
          pickField(row, ['title', 'المسمى الوظيفي', 'rank_name', 'rankName', 'المنصب']) ||
            (numericRankFromCol === undefined ? rawRankCol : '') ||
            ''
        ).trim();

        const resolved = resolveBidirectionalRankTitle({
          rankLevel: rankInput,
          title: titleInput,
          syncMode: rankInput !== undefined && rankInput !== '' ? 'by_rank' : 'by_title',
        });

        const minHint = String(
          pickField(row, ['ministry_slug', 'ministry', 'ministry_name', 'الوزارة', 'الوزارة / الجهة', 'الجهة'])
        ).trim();
        const ministryId = findMinistryId(minHint);
        const statusCode =
          normalizeStatusCode(
            pickField(row, ['status_code', 'status', 'الحالة'])
          ) || 'active';

        const derivedRole = deriveSingleRankRole(resolved.rank_level, {
          preserveSpecialRole:
            existing?.role === 'supreme_admin' || existing?.role === 'admin_game'
              ? (existing.role as 'supreme_admin' | 'admin_game')
              : undefined,
        });

        const verified = ministryId ? 'approved' : 'unassigned';
        const isPre = ministryId ? 1 : 0;

        const rawParallel = String(
          pickField(row, ['الصفة الموازية', 'parallel_title', 'parallelTitle', 'المنصب']) || ''
        ).trim();
        const parallelTitle =
          rawParallel || (gameId === '311302' && resolved.rank_level === 26 ? 'وسيط المملكة' : resolved.title);

        const rawApproval = String(
          pickField(row, ['حالة الموافقة', 'approval_status', 'approvalStatus']) || 'موافق عليه'
        ).trim();
        const approvalStatus = rawApproval.includes('بانتظار')
          ? 'بانتظار موافقة Super Admin'
          : rawApproval.includes('مرفوض')
          ? 'مرفوض'
          : 'موافق عليه';

        db.prepare(
          `INSERT INTO users (game_id, full_name, role, title, ministry_id, rank_level, status, is_preassigned, ministry_verified, parallel_title, approval_status)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
           ON CONFLICT(game_id) DO UPDATE SET
             full_name = excluded.full_name,
             role = CASE WHEN users.role IN ('supreme_admin', 'admin_game') THEN users.role ELSE excluded.role END,
             title = excluded.title,
             ministry_id = excluded.ministry_id,
             rank_level = excluded.rank_level,
             status = excluded.status,
             is_preassigned = excluded.is_preassigned,
             ministry_verified = excluded.ministry_verified,
             parallel_title = excluded.parallel_title,
             approval_status = excluded.approval_status`
        ).run(
          gameId,
          fullName,
          derivedRole,
          gameId === '311302' && resolved.rank_level === 26 ? 'وسيط المملكة' : resolved.title,
          ministryId,
          resolved.rank_level,
          statusCode,
          isPre,
          verified,
          parallelTitle,
          approvalStatus,
        );
        syncedCount++;
      }
    });
    tx();

    if (syncedCount === 0) {
      const sampleKeys = Object.keys(rawList[0] || {}).join(', ');
      const msg = `تم استلام ${rawList.length} صف من Apps Script لكن لم يتطابق عمود Game ID أو الاسم (الأعمدة: ${sampleKeys || 'غير معروفة'}).`;
      setSetting('apps_script_last_error', msg);
      return {
        configured: true,
        ok: false,
        syncedCount: 0,
        message: msg,
      };
    }

    const syncedAt = new Date().toISOString();
    setSetting('apps_script_last_sync', syncedAt);
    setSetting('apps_script_last_error', '');

    return {
      configured: true,
      ok: true,
      syncedCount,
      message: `تم سحب ومزامنة ${syncedCount} سجل من قاعدة GOV-RP-KSA1-DATABASE بنجاح.`,
    };
  } catch (err) {
    const msg =
      err instanceof Error
        ? `فشل جلب البيانات من Apps Script: ${err.message}`
        : 'تعذر جلب البيانات من Apps Script API.';
    setSetting('apps_script_last_error', msg);
    return { configured: true, ok: false, syncedCount: 0, message: msg };
  }
}
