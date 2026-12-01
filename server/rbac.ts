import { db } from './db.ts';
import type { AppRole } from './auth.ts';

export interface GovRankRow {
  rank_number: number;
  rank_name: string;
}

export function getAllRanksMap(): GovRankRow[] {
  return db
    .prepare('SELECT rank_number, rank_name FROM gov_ranks ORDER BY rank_number ASC')
    .all() as GovRankRow[];
}

/**
 * Bidirectional Rank <-> Title resolution.
 * - If syncMode === 'by_title' (or title matches a rank while rankLevel didn't change),
 *   title drives rank_number and canonical rank_name.
 * - If syncMode === 'by_rank' (or rankLevel is explicitly specified),
 *   rank_number drives title to that rank's official name.
 */
export function resolveBidirectionalRankTitle(params: {
  rankLevel?: unknown;
  title?: unknown;
  syncMode?: 'by_rank' | 'by_title' | 'auto';
  currentRankLevel?: number;
  currentTitle?: string;
}): { rank_level: number; rank_name: string; title: string } {
  const ranks = getAllRanksMap();
  const byNum = new Map<number, string>(ranks.map((r) => [r.rank_number, r.rank_name]));
  const byName = new Map<string, number>(
    ranks.map((r) => [r.rank_name.trim(), r.rank_number]),
  );
  if (!byName.has('وزير الدولة') && byNum.has(26)) {
    byName.set('وزير الدولة', 26);
  }

  const rawRank = Number(params.rankLevel);
  const hasValidRank = Number.isInteger(rawRank) && rawRank >= 1 && rawRank <= 30;
  const rawTitle = typeof params.title === 'string' ? params.title.trim() : '';
  const mode = params.syncMode || 'auto';

  if (mode === 'by_title' && rawTitle) {
    const matchedRank = byName.get(rawTitle);
    if (matchedRank) {
      const canonicalTitle = byNum.get(matchedRank) || rawTitle;
      return { rank_level: matchedRank, rank_name: canonicalTitle, title: canonicalTitle };
    }
  }

  if (mode === 'by_rank' && hasValidRank) {
    const rankName = byNum.get(rawRank) || `رتبة ${rawRank}`;
    return { rank_level: rawRank, rank_name: rankName, title: rankName };
  }

  // Auto mode: detect which one changed relative to current values
  if (
    rawTitle &&
    params.currentTitle !== undefined &&
    rawTitle !== params.currentTitle &&
    (!hasValidRank || rawRank === params.currentRankLevel)
  ) {
    const matchedRank = byName.get(rawTitle);
    if (matchedRank) {
      const canonicalTitle = byNum.get(matchedRank) || rawTitle;
      return { rank_level: matchedRank, rank_name: canonicalTitle, title: canonicalTitle };
    }
  }

  if (hasValidRank) {
    const rankName = byNum.get(rawRank) || `رتبة ${rawRank}`;
    const preserveCustomLeaderTitle =
      rawTitle &&
      (rawTitle.includes('وسيط المملكة') || rawTitle.includes('ملك الدولة')) &&
      rawRank >= 26;
    return {
      rank_level: rawRank,
      rank_name: rankName,
      title: preserveCustomLeaderTitle ? rawTitle : rankName,
    };
  }

  if (rawTitle) {
    const matchedRank = byName.get(rawTitle);
    if (matchedRank) {
      const canonicalTitle = byNum.get(matchedRank) || rawTitle;
      return { rank_level: matchedRank, rank_name: canonicalTitle, title: canonicalTitle };
    }
  }

  const fallbackRank = Math.max(1, Math.min(30, params.currentRankLevel || 1));
  const fallbackName = byNum.get(fallbackRank) || `رتبة ${fallbackRank}`;
  return { rank_level: fallbackRank, rank_name: fallbackName, title: fallbackName };
}

/**
 * Strict Single-Rank Role Replacement:
 * An employee ALWAYS holds ONLY the role corresponding to their current rank.
 * Never carries permissions from a previous rank after promotion/demotion/transfer.
 */
export function deriveSingleRankRole(
  rankLevel: number,
  options?: { preserveSpecialRole?: AppRole; explicitRole?: AppRole },
): AppRole {
  if (
    options?.explicitRole &&
    ['supreme_admin', 'admin_game', 'merchant'].includes(options.explicitRole)
  ) {
    return options.explicitRole;
  }
  if (
    options?.preserveSpecialRole &&
    ['supreme_admin', 'admin_game', 'merchant'].includes(options.preserveSpecialRole)
  ) {
    return options.preserveSpecialRole;
  }

  if (rankLevel === 3) return 'trainee';
  if (rankLevel >= 25 || rankLevel === 21 || rankLevel === 23) return 'minister';
  return 'employee';
}

export const STATUS_AR_MAP: Record<string, string> = {
  active: 'نشيط',
  inactive: 'غير نشيط',
  suspended: 'موقوف',
  dismissed: 'مفصول',
  resigned: 'مفصول',
};

export function normalizeStatusCode(input: unknown): 'active' | 'inactive' | 'suspended' | 'dismissed' | null {
  if (typeof input !== 'string') return null;
  const val = input.trim();
  if (val === 'active' || val === 'نشيط') return 'active';
  if (val === 'inactive' || val === 'غير نشيط') return 'inactive';
  if (val === 'suspended' || val === 'موقوف') return 'suspended';
  if (val === 'dismissed' || val === 'resigned' || val === 'مفصول' || val === 'مستقيل') return 'dismissed';
  return null;
}

export interface EntityDocMeta {
  code: string;
  folderName: string;
  entityName: string;
}

export function getEntityDocMeta(slug: string | null | undefined, name?: string | null): EntityDocMeta {
  switch (slug) {
    case 'ministry-justice':
      return { code: 'JUS', folderName: 'وزارة العدل', entityName: name || 'وزارة العدل' };
    case 'royal-guard':
      return { code: 'RGD', folderName: 'وزارة الحرس الملكي', entityName: name || 'وزارة الحرس الملكي' };
    case 'ministry-finance':
      return { code: 'FIN', folderName: 'وزارة المالية والاقتصاد', entityName: name || 'وزارة المالية والاقتصاد' };
    case 'ministry-interior':
      return { code: 'INT', folderName: 'وزارة الداخلية', entityName: name || 'وزارة الداخلية' };
    case 'ministry-culture':
      return { code: 'CUL', folderName: 'وزارة الثقافة والإعلام', entityName: name || 'وزارة الثقافة والإعلام' };
    case 'ministry-employment':
      return { code: 'EMP', folderName: 'وزارة التشغيل والوظيفة العمومية', entityName: name || 'وزارة التشغيل والوظيفة العمومية' };
    case 'ombudsman':
      return { code: 'OMB', folderName: 'مؤسسة وسيط المملكة والحكامة الإدارية', entityName: name || 'مؤسسة وسيط المملكة والحكامة الإدارية' };
    case 'org-fbi':
      return { code: 'FBI', folderName: 'مكتب التحقيقات الفيدرالي - FBI', entityName: name || 'مكتب التحقيقات الفيدرالي - FBI' };
    case 'org-police':
      return { code: 'POL', folderName: 'الشرطة', entityName: name || 'الشرطة' };
    case 'org-army':
      return { code: 'ARM', folderName: 'القوات المسلحة الملكية - الجيش', entityName: name || 'القوات المسلحة الملكية - الجيش' };
    case 'org-health':
      return { code: 'MED', folderName: 'الصحة - المستشفى المركزي', entityName: name || 'الصحة - المستشفى المركزي' };
    case 'org-press':
      return { code: 'PRS', folderName: 'منظمة الإعلام - الصحافة', entityName: name || 'منظمة الإعلام - الصحافة' };
    case 'government-cabinet':
      return { code: 'CAB', folderName: 'المجلس الحكومي', entityName: name || 'المجلس الحكومي' };
    case 'king-advisor':
      return { code: 'ADV', folderName: 'ديوان مستشار الملك', entityName: name || 'ديوان مستشار الملك' };
    case 'royal-court':
      return { code: 'ROY', folderName: 'الديوان الملكي', entityName: name || 'الديوان الملكي' };
    case 'parliament':
      return { code: 'PAR', folderName: 'البرلمان', entityName: name || 'البرلمان' };
    default:
      return { code: 'GOV', folderName: 'الحكومة العامة', entityName: name || 'الحكومة' };
  }
}

export type SpecializationKey =
  | 'supreme_admin'
  | 'suspended'
  | 'royal'
  | 'advisory'
  | 'executive'
  | 'oversight'
  | 'org_fbi'
  | 'org_police'
  | 'org_army'
  | 'org_health'
  | 'org_press'
  | 'trainee'
  | 'law_student'
  | 'reception'
  | 'guard_security'
  | 'law_justice'
  | 'parliament'
  | 'finance_market'
  | 'hr_employment'
  | 'culture_media'
  | 'interior_admin'
  | 'general_gov';

export interface SpecializationProfile {
  key: SpecializationKey;
  label: string;
  workspaceTitle: string;
  workspaceSubtitle: string;
  recordType: string;
  recordLabel: string;
  canManageRecords: boolean;
  canUploadDocs: boolean;
  visibleDocScopes: string[];
}

export function deriveSpecialization(user: {
  role: string;
  rank_level: number;
  ministry_slug?: string | null;
  status?: string;
}): SpecializationProfile {
  if (user.role === 'supreme_admin') {
    return {
      key: 'supreme_admin',
      label: 'القيادة المركزية (Super Admin)',
      workspaceTitle: 'إدارة القاعدة المركزية',
      workspaceSubtitle: 'صلاحيات شاملة على جميع الجهات والوثائق والرتب.',
      recordType: 'ministry_task',
      recordLabel: 'سجل إداري',
      canManageRecords: true,
      canUploadDocs: true,
      visibleDocScopes: ['all'],
    };
  }

  if (user.status !== 'active' || user.rank_level === 2) {
    return {
      key: 'suspended',
      label: 'موقوف إدارياً',
      workspaceTitle: 'إشعار الإيقاف الإداري',
      workspaceSubtitle: 'تم تعليق المهام التخصصية والصلاحيات التنفيذية مؤقتاً حتى مراجعة الإدارة.',
      recordType: 'none',
      recordLabel: 'موقوف',
      canManageRecords: false,
      canUploadDocs: false,
      visibleDocScopes: [],
    };
  }

  if (user.rank_level === 30) {
    return {
      key: 'royal',
      label: 'جلالة الملك — قائد منظمة الحكومة',
      workspaceTitle: 'الديوان الملكي والقيادة العليا',
      workspaceSubtitle: 'تقارير الجهات، المراسيم الملكية السامية، والاعتماد السيادي.',
      recordType: 'royal_directive',
      recordLabel: 'توجيه ملكي',
      canManageRecords: true,
      canUploadDocs: true,
      visibleDocScopes: ['all', 'royal'],
    };
  }

  if (user.rank_level === 29 || user.ministry_slug === 'king-advisor') {
    return {
      key: 'advisory',
      label: 'مستشار الملك — الشؤون التشريعية والاستشارية',
      workspaceTitle: 'ديوان مستشار الملك (تقارير ومشورات)',
      workspaceSubtitle: 'مراجعة القوانين والتقارير وتقديم النصائح الاستشارية بدون تعديل شؤون الموظفين.',
      recordType: 'advisory_brief',
      recordLabel: 'مذكرة استشارية',
      canManageRecords: true,
      canUploadDocs: true,
      visibleDocScopes: ['all', 'advisory'],
    };
  }

  if (user.rank_level === 28 || user.rank_level === 27 || user.ministry_slug === 'government-cabinet') {
    return {
      key: 'executive',
      label: user.rank_level === 28 ? 'رئيس الحكومة' : 'نائب رئيس الحكومة / المجلس الحكومي',
      workspaceTitle: 'المجلس الحكومي والتنسيق التشريعي',
      workspaceSubtitle: 'تنسيق عمل الوزارات واعتماد مسارات العمل التشريعي والحكومي.',
      recordType: 'cabinet_directive',
      recordLabel: 'قرار مجلس حكومي',
      canManageRecords: true,
      canUploadDocs: true,
      visibleDocScopes: ['all', 'executive'],
    };
  }

  if (user.ministry_slug === 'ombudsman') {
    return {
      key: 'oversight',
      label: 'مؤسسة وسيط المملكة والحكامة الإدارية',
      workspaceTitle: 'مكتب الوساطة والحكامة والتظلمات',
      workspaceSubtitle: 'معالجة التظلمات المباشرة، التحقق القانوني من الجمعيات، ومراقبة سير المرافق.',
      recordType: 'oversight_mediation',
      recordLabel: 'ملف وساطة وحكامة',
      canManageRecords: true,
      canUploadDocs: true,
      visibleDocScopes: ['all', 'oversight'],
    };
  }

  if (user.ministry_slug === 'org-fbi') {
    return {
      key: 'org_fbi',
      label: 'مكتب التحقيقات الفيدرالي - FBI',
      workspaceTitle: 'بوابة مكتب التحقيقات الفيدرالي - FBI',
      workspaceSubtitle: 'التحقيقات، الاعتقالات، الدوريات، المداهمات، وملفات التحقيق.',
      recordType: 'fbi_operation',
      recordLabel: 'ملف فيدرالي',
      canManageRecords: true,
      canUploadDocs: true,
      visibleDocScopes: ['all', 'org_fbi'],
    };
  }

  if (user.ministry_slug === 'org-police') {
    return {
      key: 'org_police',
      label: 'الشرطة',
      workspaceTitle: 'غرفة عمليات الشرطة',
      workspaceSubtitle: 'الدوريات، الشكايات، التظلمات، المخالفات، والبلاغات.',
      recordType: 'police_operation',
      recordLabel: 'سجل شرطة',
      canManageRecords: true,
      canUploadDocs: true,
      visibleDocScopes: ['all', 'org_police'],
    };
  }

  if (user.ministry_slug === 'org-army') {
    return {
      key: 'org_army',
      label: 'القوات المسلحة الملكية - الجيش',
      workspaceTitle: 'القيادة العسكرية — القوات المسلحة الملكية',
      workspaceSubtitle: 'الحماية، الذخيرة، الدوريات، الحماية الملكية، والتداريب.',
      recordType: 'army_operation',
      recordLabel: 'سجل عسكري',
      canManageRecords: true,
      canUploadDocs: true,
      visibleDocScopes: ['all', 'org_army'],
    };
  }

  if (user.ministry_slug === 'org-health') {
    return {
      key: 'org_health',
      label: 'الصحة - المستشفى المركزي',
      workspaceTitle: 'إدارة الصحة — المستشفى المركزي',
      workspaceSubtitle: 'المرضى، الأدوية، أعداد الأدوية، المواعيد، والتقارير الطبية.',
      recordType: 'health_record',
      recordLabel: 'ملف صحي',
      canManageRecords: true,
      canUploadDocs: true,
      visibleDocScopes: ['all', 'org_health'],
    };
  }

  if (user.ministry_slug === 'org-press') {
    return {
      key: 'org_press',
      label: 'منظمة الإعلام - الصحافة',
      workspaceTitle: 'منصة منظمة الإعلام - الصحافة',
      workspaceSubtitle: 'الأخبار، التقارير الإعلامية، التصريحات، والصور والفيديوهات الإعلامية.',
      recordType: 'press_release',
      recordLabel: 'مادة إعلامية',
      canManageRecords: true,
      canUploadDocs: true,
      visibleDocScopes: ['all', 'org_press'],
    };
  }

  if (user.rank_level === 3) {
    return {
      key: 'trainee',
      label: 'متدرب حكومي — الاختبارات فقط',
      workspaceTitle: 'بوابة المتدرب الحكومي والتأهيل',
      workspaceSubtitle: 'مخصصة حصرياً لاجتياز اختبارات القبول الوزارية ومتابعة نتائج الترشح.',
      recordType: 'trainee_note',
      recordLabel: 'مذكرة تأهيل',
      canManageRecords: false,
      canUploadDocs: false,
      visibleDocScopes: ['all', 'trainee'],
    };
  }

  if (user.rank_level === 4) {
    return {
      key: 'law_student',
      label: 'طالب قانون — التعليم والدراسات فقط',
      workspaceTitle: 'الأكاديمية القانونية — مساحة التعلم',
      workspaceSubtitle: 'مراجعة النصوص التشريعية، تلخيص الأنظمة، ومتابعة الدروس القانونية فقط.',
      recordType: 'study_dossier',
      recordLabel: 'ملخص قانوني دراسي',
      canManageRecords: true,
      canUploadDocs: false,
      visibleDocScopes: ['all', 'law_student'],
    };
  }

  if (user.rank_level === 5) {
    return {
      key: 'reception',
      label: 'موظف استقبال — الاستقبال والتوجيه فقط',
      workspaceTitle: 'مكتب الاستقبال الحكومي',
      workspaceSubtitle: 'تسجيل المراجعين وتوجيه الطلبات والاستفسارات إلى الإدارات المختصة فقط.',
      recordType: 'reception_log',
      recordLabel: 'سجل مراجع / توجيه',
      canManageRecords: true,
      canUploadDocs: false,
      visibleDocScopes: ['all', 'reception'],
    };
  }

  if ([6, 9, 10, 11, 12, 21].includes(user.rank_level) || user.ministry_slug === 'royal-guard') {
    return {
      key: 'guard_security',
      label: user.rank_level === 21 ? 'قائد الحرس الملكي' : 'منسوب الحرس الملكي — مهام الحرس فقط',
      workspaceTitle: 'غرفة عمليات ومهام الحرس الملكي',
      workspaceSubtitle: 'متابعة الدوريات، تأمين المقار السيادية، والمواكب الرسمية فقط.',
      recordType: 'guard_mission',
      recordLabel: 'مهمة حراسة وتأمين',
      canManageRecords: true,
      canUploadDocs: true,
      visibleDocScopes: ['all', 'guard_security'],
    };
  }

  if ([8, 14, 16, 17, 18, 23, 24].includes(user.rank_level) || user.ministry_slug === 'ministry-justice') {
    return {
      key: 'law_justice',
      label: user.rank_level >= 16 ? 'الهيئة القضائية والنيابة — القضايا فقط' : 'الهيئة القانونية والمحاماة — القضايا فقط',
      workspaceTitle: 'سجل القضايا والمذكرات العدلية',
      workspaceSubtitle: 'متابعة القضايا المحالة، المرافعات، والملفات القضائية الخاصة باختصاصك فقط.',
      recordType: 'case_file',
      recordLabel: 'ملف قضية',
      canManageRecords: true,
      canUploadDocs: true,
      visibleDocScopes: ['all', 'law_justice'],
    };
  }

  if ([15, 22].includes(user.rank_level) || user.ministry_slug === 'parliament') {
    return {
      key: 'parliament',
      label: user.rank_level === 22 ? 'رئيس مجلس البرلمان' : 'البرلمان — السلطة التشريعية',
      workspaceTitle: 'قاعة المداولات التشريعية والبرلمانية',
      workspaceSubtitle: 'الجلسات، القوانين المقترحة، التصويت الداخلي، محاضر الجلسات، وأعضاء البرلمان.',
      recordType: 'parliament_session',
      recordLabel: 'سجل برلماني',
      canManageRecords: true,
      canUploadDocs: true,
      visibleDocScopes: ['all', 'parliament'],
    };
  }

  if (user.ministry_slug === 'ministry-finance') {
    return {
      key: 'finance_market',
      label: 'منسوب وزارة المالية والاقتصاد',
      workspaceTitle: 'الرقابة المالية والسوق',
      workspaceSubtitle: 'متابعة تسقيف الأسعار، الامتثال التجاري، والتقارير المالية للوزارة.',
      recordType: 'finance_audit',
      recordLabel: 'تقرير مالي / رقابي',
      canManageRecords: true,
      canUploadDocs: user.rank_level >= 19,
      visibleDocScopes: ['all', 'finance_market'],
    };
  }

  if (user.ministry_slug === 'ministry-employment') {
    return {
      key: 'hr_employment',
      label: 'منسوب وزارة التشغيل والوظيفة العمومية',
      workspaceTitle: 'إدارة التأهيل والوظيفة العمومية',
      workspaceSubtitle: 'متابعة المتدربين والاختبارات وتوجيه الكفاءات.',
      recordType: 'hr_dossier',
      recordLabel: 'ملف توظيف وتأهيل',
      canManageRecords: true,
      canUploadDocs: user.rank_level >= 19,
      visibleDocScopes: ['all', 'hr_employment'],
    };
  }

  if (user.ministry_slug === 'ministry-culture') {
    return {
      key: 'culture_media',
      label: 'منسوب وزارة الثقافة والإعلام',
      workspaceTitle: 'مكتب التواصل والفعاليات الثقافية',
      workspaceSubtitle: 'تنظيم الفعاليات والبيانات الإعلامية ومتابعة الجمعيات المعتمدة.',
      recordType: 'culture_event',
      recordLabel: 'فعالية / بيان إعلامي',
      canManageRecords: true,
      canUploadDocs: user.rank_level >= 19,
      visibleDocScopes: ['all', 'culture_media'],
    };
  }

  if (user.ministry_slug === 'ministry-interior') {
    return {
      key: 'interior_admin',
      label: 'منسوب وزارة الداخلية',
      workspaceTitle: 'التنظيم الإداري والميداني للداخلية',
      workspaceSubtitle: 'إدارة المحاضر التنظيمية والشؤون الداخلية للوزارة.',
      recordType: 'interior_report',
      recordLabel: 'محضر تنظيمي',
      canManageRecords: true,
      canUploadDocs: user.rank_level >= 19,
      visibleDocScopes: ['all', 'interior_admin'],
    };
  }

  return {
    key: 'general_gov',
    label: 'موظف حكومي',
    workspaceTitle: 'مساحة العمل الإدارية',
    workspaceSubtitle: 'مهام الإدارة اليومية والتنسيق داخل الجهة المعينة.',
    recordType: 'ministry_task',
    recordLabel: 'مهمة إدارية',
    canManageRecords: user.rank_level >= 7,
    canUploadDocs: user.role === 'minister' && user.rank_level !== 25,
    visibleDocScopes: ['all', 'general_gov'],
  };
}
