export type UserRole =
  | 'supreme_admin'
  | 'minister'
  | 'employee'
  | 'trainee'
  | 'admin_game'
  | 'merchant';

export const OFFICIAL_LAW_CATEGORIES = [
  'النظام الأساسي',
  'قانون الجمعيات',
  'مدونة الوظيفة والعمل',
  'القانون الجنائي',
  'قانون المالية والمنح',
] as const;

export type OfficialLawCategory = (typeof OFFICIAL_LAW_CATEGORIES)[number];

export const APPROVED_CENSUS_ORGANIZATIONS = [
  'الحكومة',
  'القوات المسلحة الملكية - الجيش',
  'مكتب التحقيقات الفيدرالي - FBI',
  'الشرطة',
  'الصحة - المستشفى المركزي',
  'منظمة الإعلام - الصحافة',
  'بدون منظمة / مستقل',
] as const;

export interface GovRank {
  rank_number: number;
  rank_name: string;
  updated_at?: string;
}

export interface AuthUser {
  id: number;
  game_id: string;
  full_name: string;
  role: UserRole;
  title: string;
  ministry_id: number | null;
  ministry_slug: string | null;
  ministry_name: string | null;
  rank_level: number;
  rank_name?: string | null;
  status: string;
  training_date: string | null;
  admin_notes: string;
  is_honored: number;
  honor_citation: string;
  is_blacklisted?: number;
  service_hours?: number;
  badge_tier?: string;
  failed_attempts?: number;
  locked_until?: string | null;
  last_seen_at?: string | null;
  is_preassigned?: number;
  ministry_verified?: 'unassigned' | 'pending' | 'approved' | 'rejected';
  pending_ministry_id?: number | null;
  pending_ministry_name?: string | null;
  first_login_completed?: number;
  parallel_title?: string;
  approval_status?: 'موافق عليه' | 'بانتظار موافقة Super Admin' | 'مرفوض' | string;
  custom_seal_url?: string;
  custom_signature_url?: string;
}

export interface SyncLogEntry {
  id: number;
  actor_name: string;
  action: string;
  game_id?: string;
  field?: string;
  new_value?: string;
  status: 'success' | 'failed';
  message: string;
  created_at: string;
}

export interface PendingMinisterApproval {
  id: number;
  user_id: number;
  full_name: string;
  game_id: string;
  minister_user_id: number;
  minister_name: string;
  ministry_id: number;
  ministry_name: string;
  proposed_rank?: number;
  proposed_title?: string;
  proposed_parallel_title?: string;
  proposed_status?: string;
  reason: string;
  status: 'pending' | 'approved' | 'rejected';
  super_admin_note?: string;
  created_at: string;
  reviewed_at?: string;
}

export interface MinistryVerificationRequest {
  id: number;
  user_id: number;
  full_name: string;
  game_id: string;
  rank_level: number;
  rank_name?: string;
  requested_ministry_id: number;
  requested_ministry_name?: string;
  requested_ministry_slug?: string;
  relationship_type?: 'leader' | 'member';
  status: 'pending' | 'approved' | 'rejected';
  reviewer_name?: string;
  reviewer_note: string;
  created_at: string;
  reviewed_at: string | null;
}

export interface MinistryJoinRequest {
  id: number;
  user_id: number;
  full_name: string;
  game_id: string;
  rank_level: number;
  rank_name?: string;
  requested_rank?: number;
  target_ministry_id: number;
  target_ministry_name?: string;
  target_ministry_slug?: string;
  reason: string;
  deputy_recommendation: '' | 'suggested_approve';
  deputy_note?: string;
  recommended_by_name?: string;
  status: 'pending' | 'approved' | 'rejected';
  reviewed_by_name?: string;
  reviewer_note: string;
  created_at: string;
  reviewed_at: string | null;
}

export interface Decree {
  id: number;
  decree_number: string;
  title: string;
  category: 'تعيين' | 'ترقية' | 'إعفاء' | 'مرسوم';
  issuing_authority: string;
  summary: string;
  content: string;
  is_urgent: number;
  is_royal?: number;
  is_valid?: number;
  target_game_id?: string;
  new_rank?: number | null;
  new_title?: string;
  published_at: string;
}

export interface Law {
  id: number;
  code_number: string;
  title: string;
  category: string;
  version: string;
  summary: string;
  content: string;
  review_stage?:
    | 'مسودة'
    | 'قيد المراجعة'
    | 'بانتظار موافقة الملك'
    | 'بانتظار مراجعة الإدارة'
    | 'مرفوض - مرجع للوزير'
    | 'رسمي - منشور في الجريدة'
    | 'داخلي - يطبق بين الحكومة والمنظمات'
    | 'مصادق عليه';
  reviewer_note?: string;
  is_internal_applied?: number;
  internal_applied_by?: string;
  internal_applied_at?: string | null;
  created_by_ministry_id?: number | null;
  created_by_name?: string;
  king_approved_at?: string | null;
  admin_reviewed_at?: string | null;
  pdf_filename?: string;
  has_pdf?: boolean;
  published_at: string;
}

export interface FamilyParty {
  id: number;
  tracking_code: string;
  family_name: string;
  party_name: string;
  leader_name: string;
  leader_game_id?: string;
  is_family_head?: number;
  member_count: number;
  program: string;
  logo_url?: string;
  status: 'pending_king' | 'pending_admin' | 'approved' | 'rejected';
  status_label: string;
  rejection_reason?: string;
  reviewed_by?: string;
  king_reviewed_at?: string | null;
  admin_reviewed_at?: string | null;
  created_at: string;
  updated_at: string;
}

export interface Ministry {
  id: number;
  slug: string;
  name: string;
  category: 'sovereign' | 'service' | 'independent';
  leader_title: string;
  leader_name: string;
  deputy_name?: string;
  icon_url?: string;
  description: string;
  accepting_trainees: number;
  display_order: number;
}

export interface CensusEntry {
  id: number;
  full_name: string;
  game_id: string;
  occupation: string;
  age?: number | null;
  is_org_member?: string;
  affiliation_type?: string;
  organization_name?: string;
  created_at: string;
}

export interface CitizenRecord {
  id: number;
  game_id: string;
  full_name: string;
  age: number | null;
  is_org_member: string;
  affiliation_type: string;
  organization_name: string;
  status: string;
  last_ministry_name: string;
  notes: string;
  created_at: string;
  updated_at: string;
}

export interface EmployeeArchiveRecord {
  id: number;
  game_id: string;
  full_name: string;
  action_type: 'added' | 'departed' | 'dismissed' | 'resigned' | 'promoted' | 'returned';
  ministry_id: number | null;
  ministry_name: string;
  rank_level: number | null;
  title: string;
  reason: string;
  recorded_by: string;
  effective_date: string;
  created_at: string;
}

export interface DailyUpdateItem {
  id: number;
  ministry_id: number | null;
  ministry_name: string;
  submitted_by_user_id: number | null;
  submitted_by_name: string;
  action_type: 'added' | 'departed' | 'dismissed' | 'resigned' | 'promoted';
  target_game_id: string;
  target_full_name: string;
  new_rank: number | null;
  new_title: string;
  notes: string;
  status: 'pending' | 'applied' | 'rejected';
  applied_at: string | null;
  created_at: string;
}

export interface CitizenDocumentRequest {
  id: number;
  tracking_code: string;
  citizen_name: string;
  citizen_game_id: string;
  document_type: string;
  target_ministry_name: string;
  details: string;
  status: 'pending' | 'under_review' | 'approved' | 'rejected' | 'issued';
  official_note: string;
  created_at: string;
  updated_at: string;
}

export interface HonorMember {
  id: number;
  full_name: string;
  title: string;
  rank_level: number;
  rank_name?: string | null;
  honor_citation: string;
  service_hours?: number;
  badge_tier?: string;
  ministry_name: string | null;
  ministry_slug: string | null;
}

export interface Association {
  id: number;
  tracking_code: string;
  name: string;
  activity_type: string;
  founder_name: string;
  founder_game_id?: string;
  objectives: string;
  status: 'pending_pm' | 'pending' | 'legal_review' | 'temp_receipt' | 'final_receipt' | 'rejected';
  temp_receipt_no: string;
  final_receipt_no: string;
  admin_note?: string;
  created_at: string;
  updated_at: string;
}

export interface Suggestion {
  id: number;
  tracking_code: string;
  type: 'suggestion' | 'grievance' | 'complaint';
  citizen_name?: string;
  citizen_game_id?: string;
  target_entity: string;
  subject: string;
  details: string;
  status: 'received' | 'under_review' | 'resolved' | 'closed';
  official_response: string;
  routed_portal?: string;
  is_anonymous?: number;
  pseudonym?: string;
  police_forward_target?: string;
  created_at: string;
  updated_at: string;
}

export interface AdminAnnouncement {
  id: number;
  title: string;
  category: string;
  content: string;
  is_pinned: number;
  author_name: string;
  created_at: string;
}

export interface MarketCategory {
  id: number;
  name: string;
  max_margin_percent: number;
}

export interface MarketProduct {
  id: number;
  category_id: number;
  category_name: string;
  max_margin_percent: number;
  name: string;
  supplier_buy_price: number;
  min_sell_price: number;
  max_sell_price: number;
  reference_price: number;
  current_avg_sell_price: number;
  updated_at: string;
}

export interface MerchantProfile {
  id: number;
  game_id?: string;
  owner_name: string;
  store_name: string;
  products_summary: string;
  status: 'pending' | 'approved' | 'warned' | 'suspended';
  violations_count: number;
  compliance_note: string;
  created_at: string;
}

export interface MarketRequest {
  id: number;
  request_kind: 'store_registration' | 'price_change' | 'violation_report';
  requester_name: string;
  requester_game_id: string;
  store_name: string;
  product_name: string;
  proposed_price: number;
  details: string;
  status: 'pending' | 'approved' | 'rejected' | 'resolved';
  finance_note: string;
  created_at: string;
}

export interface MarketNewsItem {
  id: number;
  kind: 'merchant_offer' | 'gov_decision';
  title: string;
  author_name: string;
  content: string;
  created_at: string;
}

export interface AuditLogEntry {
  id: number;
  actor_name: string;
  actor_game_id: string;
  actor_role: string;
  action: string;
  target: string;
  old_value: string;
  new_value: string;
  reason: string;
  created_at: string;
}

export interface CustomRequestType {
  id: number;
  code: string;
  label: string;
  target_portal: string;
  description: string;
}

export interface WhitelistEntry {
  id: number;
  game_id: string;
  full_name: string;
  training_date: string;
  target_role: UserRole;
  target_ministry_id: number | null;
  target_ministry_name: string | null;
  target_rank: number;
  target_title: string;
  created_by_name?: string | null;
  used_at: string | null;
  created_at: string;
}

export interface ExamInfo {
  id: number;
  ministry_id: number;
  title: string;
  description: string;
  duration_minutes: number;
  passing_score: number;
  is_active: number;
  ministry_name: string;
  ministry_slug?: string;
  ministry_category?: string;
  leader_name?: string;
  question_count?: number;
}

export interface ExamQuestion {
  id: number;
  exam_id?: number;
  question_text: string;
  option_a: string;
  option_b: string;
  option_c: string;
  option_d: string;
  correct_option?: 'A' | 'B' | 'C' | 'D';
  points: number;
}

export interface ExamSubmission {
  id: number;
  exam_id: number;
  ministry_id: number;
  trainee_user_id: number;
  trainee_name?: string;
  trainee_game_id?: string;
  training_date?: string;
  ministry_name?: string;
  exam_title?: string;
  answers_json: string;
  score_percent: number;
  earned_points: number;
  total_points: number;
  status: 'pending' | 'approved' | 'rejected';
  reviewer_note: string;
  submitted_at: string;
  reviewed_at: string | null;
}

export interface Circular {
  id: number;
  ministry_id: number | null;
  ministry_name?: string | null;
  title: string;
  content: string;
  priority: 'عادي' | 'عاجل';
  author_name: string;
  created_at: string;
}

export interface HrRequest {
  id: number;
  user_id: number;
  full_name?: string;
  game_id?: string;
  current_rank_level?: number;
  current_title?: string;
  request_type: 'resignation' | 'transfer';
  current_ministry_name?: string | null;
  target_ministry_id: number | null;
  target_ministry_name?: string | null;
  target_rank?: number | null;
  target_title?: string | null;
  reason: string;
  status: 'pending' | 'pending_super_admin' | 'approved' | 'rejected';
  minister_status?: 'pending' | 'approved' | 'rejected';
  super_admin_status?: 'pending' | 'approved' | 'rejected';
  reviewer_note: string;
  created_at: string;
  reviewed_at: string | null;
}

export interface NotificationItem {
  id: number;
  title: string;
  message: string;
  is_read: number;
  created_at: string;
}

export function isEnglishFullName(name: string): boolean {
  return /^[A-Za-z][A-Za-z'\-]{1,}(?:\s+[A-Za-z][A-Za-z'\-]{1,})+$/.test(name.trim());
}

export function getRoleLabel(role: UserRole): string {
  switch (role) {
    case 'supreme_admin':
      return 'Super Admin / القيادة العليا';
    case 'minister':
      return 'وزير / مدير مؤسسة';
    case 'employee':
      return 'موظف حكومي';
    case 'trainee':
      return 'متدرب حكومي';
    case 'admin_game':
      return 'مراقبة الإدارة';
    case 'merchant':
      return 'تاجر معتمد';
  }
}

export function resolveRankName(rankLevel: number, ranks: GovRank[], fallbackName?: string | null): string {
  const found = ranks.find((r) => r.rank_number === rankLevel);
  return found?.rank_name || fallbackName || `الرتبة ${rankLevel}`;
}

export function formatDateAr(iso: string | null | undefined): string {
  if (!iso) return '—';
  const normalized = iso.includes('T') ? iso : iso.replace(' ', 'T') + 'Z';
  const date = new Date(normalized);
  if (Number.isNaN(date.getTime())) return iso;
  return new Intl.DateTimeFormat('ar-SA-u-nu-latn', {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
  }).format(date);
}

export function isUserOnline(lastSeenIso: string | null | undefined): boolean {
  if (!lastSeenIso) return false;
  const normalized = lastSeenIso.includes('T') ? lastSeenIso : lastSeenIso.replace(' ', 'T') + 'Z';
  const ts = new Date(normalized).getTime();
  if (Number.isNaN(ts)) return false;
  return Date.now() - ts <= 10 * 60 * 1000;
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

export interface OrgSectionConfig {
  slug: string;
  specKey: SpecializationKey;
  orgName: string;
  sections: readonly string[];
  hasQuantityField?: boolean;
  hasSuggestionsInbox?: boolean;
}

export const ORG_OPERATION_SECTIONS: Record<string, OrgSectionConfig> = {
  'org-fbi': {
    slug: 'org-fbi',
    specKey: 'org_fbi',
    orgName: 'مكتب التحقيقات الفيدرالي - FBI',
    sections: ['التحقيقات', 'الاعتقالات', 'الدوريات', 'المداهمات', 'ملفات التحقيق'],
    hasSuggestionsInbox: true,
  },
  'org-police': {
    slug: 'org-police',
    specKey: 'org_police',
    orgName: 'الشرطة',
    sections: ['الدوريات', 'الشكايات', 'التظلمات', 'المخالفات', 'البلاغات'],
    hasSuggestionsInbox: true,
  },
  'org-army': {
    slug: 'org-army',
    specKey: 'org_army',
    orgName: 'القوات المسلحة الملكية - الجيش',
    sections: ['الحماية', 'الذخيرة', 'الدوريات', 'الحماية الملكية', 'التداريب'],
    hasQuantityField: true,
  },
  'org-health': {
    slug: 'org-health',
    specKey: 'org_health',
    orgName: 'الصحة - المستشفى المركزي',
    sections: ['المرضى', 'الأدوية', 'أعداد الأدوية', 'المواعيد', 'التقارير الطبية'],
    hasQuantityField: true,
  },
  'org-press': {
    slug: 'org-press',
    specKey: 'org_press',
    orgName: 'منظمة الإعلام - الصحافة',
    sections: ['الأخبار', 'التقارير الإعلامية', 'التصريحات', 'الصور والفيديوهات الإعلامية'],
  },
  parliament: {
    slug: 'parliament',
    specKey: 'parliament',
    orgName: 'البرلمان',
    sections: ['الجلسات', 'القوانين المقترحة', 'التصويت الداخلي', 'محاضر الجلسات', 'أعضاء البرلمان'],
  },
  'royal-guard': {
    slug: 'royal-guard',
    specKey: 'guard_security',
    orgName: 'وزارة الحرس الملكي',
    sections: ['الدوريات', 'الحراسة الملكية', 'تأمين المواكب', 'حماية المقار', 'التداريب'],
  },
  'ministry-justice': {
    slug: 'ministry-justice',
    specKey: 'law_justice',
    orgName: 'وزارة العدل',
    sections: ['القضايا الجنائية', 'النيابة العامة', 'المحاكم', 'نقابة المحامين', 'المذكرات القانونية'],
  },
  'ministry-finance': {
    slug: 'ministry-finance',
    specKey: 'finance_market',
    orgName: 'وزارة المالية والاقتصاد',
    sections: ['الرقابة المالية', 'تسقيف الأسعار', 'سوق التجار', 'المخالفات التجارية', 'التقارير المالية'],
  },
  'ministry-interior': {
    slug: 'ministry-interior',
    specKey: 'interior_admin',
    orgName: 'وزارة الداخلية',
    sections: ['التنظيم الإداري', 'المرافق الحكومية', 'السجلات الإدارية', 'التنسيق الأمني', 'المذكرات الداخلية'],
  },
  'ministry-culture': {
    slug: 'ministry-culture',
    specKey: 'culture_media',
    orgName: 'وزارة الثقافة والإعلام',
    sections: ['الفعاليات الرسمية', 'الأنشطة الثقافية', 'النشر والتوزيع', 'التغطيات الإعلامية', 'البيانات الثقافية'],
  },
  'ministry-employment': {
    slug: 'ministry-employment',
    specKey: 'hr_employment',
    orgName: 'وزارة التشغيل والوظيفة العمومية',
    sections: ['الموارد البشرية', 'المتدربون الجدد', 'رموز التفعيل', 'طلبات النقل والاستقالة', 'ملفات الترقية'],
  },
  ombudsman: {
    slug: 'ombudsman',
    specKey: 'oversight',
    orgName: 'مؤسسة وسيط المملكة والحكامة الإدارية',
    sections: ['التظلمات الإدارية', 'المصادقة على الجمعيات', 'الحكامة والرقابة', 'الوساطة الحكومية', 'تقارير الإنصاف'],
    hasSuggestionsInbox: true,
  },
};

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

export interface EntityDocument {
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
}

export interface SpecializationRecord {
  id: number;
  ministry_id: number | null;
  ministry_name?: string | null;
  specialization_key: string;
  section_name?: string;
  meta_json?: string;
  record_type: string;
  reference_code: string;
  title: string;
  details: string;
  status: 'open' | 'in_progress' | 'completed' | 'archived';
  priority: 'عادي' | 'مهم' | 'عاجل';
  media_url?: string;
  created_by_user_id: number | null;
  created_by_name: string;
  assigned_user_id?: number | null;
  created_at: string;
  updated_at: string;
}

export interface EmployeeHistoryResponse {
  employee: AuthUser;
  auditLogs: Array<{
    id: number;
    actor_name: string;
    actor_role: string;
    action: string;
    target: string;
    old_value: string;
    new_value: string;
    reason: string;
    created_at: string;
  }>;
  hrHistory: Array<{
    id: number;
    request_type: 'transfer' | 'resignation';
    target_rank: number | null;
    target_title: string | null;
    reason: string;
    status: string;
    minister_status: string;
    super_admin_status: string;
    reviewer_note: string;
    created_at: string;
    reviewed_at: string | null;
    target_ministry_name: string | null;
  }>;
  verifications: Array<{
    id: number;
    relationship_type: string;
    status: string;
    reviewer_note: string;
    created_at: string;
    reviewed_at: string | null;
    requested_ministry_name: string;
  }>;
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
      workspaceTitle: 'مكتب التواصل والفعاليات الثقافية والإعلامية',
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

export function isValidNumericGameId(gameId: string): boolean {
  const clean = gameId.trim();
  return /^[1-9]\d{1,11}$/.test(clean);
}
