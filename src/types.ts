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
  review_stage?: 'مسودة' | 'قيد المراجعة' | 'مصادق عليه';
  reviewer_note?: string;
  pdf_filename?: string;
  has_pdf?: boolean;
  published_at: string;
}

export interface Ministry {
  id: number;
  slug: string;
  name: string;
  category: 'sovereign' | 'service' | 'independent';
  leader_title: string;
  leader_name: string;
  description: string;
  accepting_trainees: number;
  display_order: number;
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
  request_type: 'resignation' | 'transfer';
  current_ministry_name?: string | null;
  target_ministry_id: number | null;
  target_ministry_name?: string | null;
  reason: string;
  status: 'pending' | 'approved' | 'rejected';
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
  return /^[A-Za-z]{2,}(?:\s+[A-Za-z]{2,})+$/.test(name.trim());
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
