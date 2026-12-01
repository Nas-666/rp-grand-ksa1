import Database from 'better-sqlite3';
import fs from 'fs';
import path from 'path';
import { INITIAL_173_EMPLOYEES } from './employeesSeed.ts';
import { deriveSingleRankRole } from './rbac.ts';
import { deriveParallelTitle } from '../src/utils/ministerPositions.ts';

const dataDir = path.resolve(process.cwd(), 'data');
if (!fs.existsSync(dataDir)) {
  fs.mkdirSync(dataDir, { recursive: true });
}

export const lawsPdfDir = path.join(dataDir, 'laws_pdfs');
if (!fs.existsSync(lawsPdfDir)) {
  fs.mkdirSync(lawsPdfDir, { recursive: true });
}

export const entityDocsDir = path.join(dataDir, 'entity_docs');
if (!fs.existsSync(entityDocsDir)) {
  fs.mkdirSync(entityDocsDir, { recursive: true });
}

const dbPath = path.join(dataDir, 'rp_gov_ksa1.db');
export const db = new Database(dbPath);

db.pragma('journal_mode = WAL');
db.pragma('foreign_keys = ON');

function ensureColumn(table: string, column: string, definition: string) {
  const cols = db.prepare(`PRAGMA table_info(${table})`).all() as Array<{ name: string }>;
  if (!cols.some((c) => c.name === column)) {
    db.exec(`ALTER TABLE ${table} ADD COLUMN ${column} ${definition}`);
  }
}

export const OFFICIAL_RANKS_SEED: Array<[number, string]> = [
  [1, 'موظف مستجد'],
  [2, 'موقوف'],
  [3, 'متدرب حكومي'],
  [4, 'طالب قانون'],
  [5, 'موظف استقبال'],
  [6, 'مجند حرس ملكي'],
  [7, 'موظف حكومي'],
  [8, 'محامي'],
  [9, 'رقيب'],
  [10, 'ضابط'],
  [11, 'ضابط أول'],
  [12, 'حارس شخصي'],
  [13, 'مشرف الموظفين'],
  [14, 'رئيس نقابة المحامين'],
  [15, 'عضو برلماني'],
  [16, 'قاضي مساعد'],
  [17, 'وكيل نيابة عامة'],
  [18, 'قاضي المحكمة الجزائية'],
  [19, 'نائب مدير إدارة'],
  [20, 'مدير إدارة'],
  [21, 'قائد الحرس الملكي'],
  [22, 'رئيس مجلس البرلمان'],
  [23, 'النائب العام'],
  [24, 'قاضي المحكمة العليا'],
  [25, 'نائب وزير'],
  [26, 'وزير دولة'],
  [27, 'نائب رئيس الحكومة'],
  [28, 'رئيس الحكومة'],
  [29, 'مستشار الملك'],
  [30, 'ملك الدولة'],
];

export const OFFICIAL_LAW_CATEGORIES = [
  'النظام الأساسي',
  'قانون الجمعيات',
  'مدونة الوظيفة والعمل',
  'القانون الجنائي',
  'قانون المالية والمنح',
] as const;

export const APPROVED_CENSUS_ORGANIZATIONS = [
  'الحكومة',
  'القوات المسلحة الملكية - الجيش',
  'مكتب التحقيقات الفيدرالي - FBI',
  'الشرطة',
  'الصحة - المستشفى المركزي',
  'منظمة الإعلام - الصحافة',
  'بدون منظمة / مستقل',
] as const;

export const OFFICIAL_NINE_PORTALS: Array<
  [string, string, 'sovereign' | 'service' | 'independent', string, string, number, number]
> = [
  [
    'royal-court',
    'الديوان الملكي',
    'sovereign',
    'ملك الدولة',
    'المرجعية السيادية العليا للدولة — الدخول حصري لملك الدولة لإصدار المراسيم الملكية والقرارات الكبرى والاعتماد السيادي.',
    0,
    1,
  ],
  [
    'king-advisor',
    'ديوان مستشار الملك',
    'sovereign',
    'مستشار الملك',
    'ديوان مستشار الملك ومستشاري الملك للشؤون التشريعية والقانونية — الدخول محصور بالملك ومستشاري الملك.',
    0,
    2,
  ],
  [
    'government-cabinet',
    'المجلس الحكومي',
    'sovereign',
    'رئيس الحكومة',
    'رئاسة الحكومة والمجلس الحكومي التشريعي — الدخول لرئيس الحكومة ونائبه ووزراء الدولة ووسيط المملكة للمراقبة والوساطة.',
    0,
    3,
  ],
  [
    'ministry-interior',
    'وزارة الداخلية',
    'sovereign',
    'وزير الداخلية',
    'الوزارة المختصة بالشؤون الإدارية الداخلية وتنظيم المرافق الحكومية — الدخول لوزير الداخلية وموظفيها فقط.',
    1,
    4,
  ],
  [
    'ministry-finance',
    'وزارة المالية والاقتصاد',
    'service',
    'وزير المالية والاقتصاد',
    'إدارة الموارد المالية، الإشراف على السوق، تسقيف هامش الربح، واعتماد لوائح الأسعار — الدخول لوزير المالية وموظفيها فقط.',
    1,
    5,
  ],
  [
    'ministry-culture',
    'وزارة الثقافة والإعلام',
    'service',
    'وزير الثقافة والإعلام',
    'رعاية الأنشطة الثقافية والفعاليات المدنية والإعلامية — الدخول لوزير الثقافة والإعلام وموظفي الوزارة فقط.',
    1,
    6,
  ],
  [
    'royal-guard',
    'وزارة الحرس الملكي',
    'sovereign',
    'وزير الحرس الملكي',
    'حماية المقار الملكية والحكومية وتأمين المواكب الرسمية — الدخول لوزير الحرس الملكي وموظفي الحرس فقط.',
    1,
    7,
  ],
  [
    'ministry-employment',
    'وزارة التشغيل والوظيفة العمومية',
    'service',
    'وزير التشغيل والوظيفة العمومية',
    'الجهة المسؤولة عن تسجيل المتدربين الجدد وإصدار رموز التفعيل ومتابعة الموارد البشرية — الدخول لوزير التشغيل وموظفيها فقط.',
    0,
    8,
  ],
  [
    'ombudsman',
    'مؤسسة وسيط المملكة والحكامة الإدارية',
    'independent',
    'وسيط المملكة',
    'مؤسسة مستقلة في التسيير والحكامة الإدارية وتلقي التظلمات والمصادقة القانونية على الجمعيات.',
    1,
    9,
  ],
  [
    'ministry-justice',
    'وزارة العدل',
    'sovereign',
    'وزير العدل',
    'السلطة القضائية والقانونية: القضاء، النيابة العامة، نقابة المحامين، والمحامون — الدخول لمنسوبي وزارة العدل فقط.',
    1,
    10,
  ],
  [
    'parliament',
    'البرلمان',
    'sovereign',
    'رئيس مجلس البرلمان',
    'السلطة التشريعية — الجلسات، القوانين المقترحة، التصويت الداخلي، محاضر الجلسات، وأعضاء البرلمان.',
    1,
    11,
  ],
];

export const OFFICIAL_ELEVEN_PORTALS = OFFICIAL_NINE_PORTALS;

export const OFFICIAL_FIVE_ORGS: Array<
  [string, string, 'sovereign' | 'service' | 'independent', string, string, number, number]
> = [
  [
    'org-army',
    'القوات المسلحة الملكية - الجيش',
    'sovereign',
    'القائد',
    'القوات المسلحة الملكية — الحماية، الذخيرة، الدوريات، الحماية الملكية، والتداريب.',
    1,
    11,
  ],
  [
    'org-fbi',
    'مكتب التحقيقات الفيدرالي - FBI',
    'sovereign',
    'القائد',
    'مكتب التحقيقات الفيدرالي - FBI — التحقيقات، الاعتقالات، الدوريات، المداهمات، وملفات التحقيق.',
    1,
    12,
  ],
  [
    'org-police',
    'الشرطة',
    'sovereign',
    'القائد',
    'الشرطة — الدوريات، الشكايات، التظلمات، المخالفات، والبلاغات.',
    1,
    13,
  ],
  [
    'org-health',
    'الصحة - المستشفى المركزي',
    'service',
    'القائد',
    'الصحة - المستشفى المركزي — المرضى، الأدوية، أعداد الأدوية، المواعيد، والتقارير الطبية.',
    1,
    14,
  ],
  [
    'org-press',
    'منظمة الإعلام - الصحافة',
    'service',
    'القائد',
    'منظمة الإعلام - الصحافة — الأخبار، التقارير الإعلامية، التصريحات، والصور والفيديوهات الإعلامية.',
    1,
    15,
  ],
];

export function initDatabase() {
  db.exec(`
    CREATE TABLE IF NOT EXISTS gov_ranks (
      rank_number INTEGER PRIMARY KEY CHECK(rank_number >= 1 AND rank_number <= 30),
      rank_name TEXT NOT NULL,
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS system_settings (
      setting_key TEXT PRIMARY KEY,
      setting_value TEXT NOT NULL,
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS ministries (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      slug TEXT NOT NULL UNIQUE,
      name TEXT NOT NULL,
      category TEXT NOT NULL CHECK(category IN ('sovereign', 'service', 'independent')),
      leader_title TEXT NOT NULL,
      leader_name TEXT NOT NULL DEFAULT '',
      description TEXT NOT NULL,
      accepting_trainees INTEGER NOT NULL DEFAULT 1,
      display_order INTEGER NOT NULL DEFAULT 0
    );

    CREATE TABLE IF NOT EXISTS users (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      game_id TEXT NOT NULL UNIQUE,
      full_name TEXT NOT NULL,
      role TEXT NOT NULL,
      title TEXT NOT NULL,
      ministry_id INTEGER REFERENCES ministries(id) ON DELETE SET NULL,
      rank_level INTEGER NOT NULL DEFAULT 1 CHECK(rank_level >= 1 AND rank_level <= 30),
      password_hash TEXT,
      status TEXT NOT NULL DEFAULT 'active',
      training_date TEXT,
      admin_notes TEXT DEFAULT '',
      is_honored INTEGER NOT NULL DEFAULT 0,
      honor_citation TEXT DEFAULT '',
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS whitelist_entries (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      game_id TEXT NOT NULL UNIQUE,
      full_name TEXT NOT NULL,
      training_date TEXT NOT NULL,
      target_role TEXT NOT NULL,
      target_ministry_id INTEGER REFERENCES ministries(id) ON DELETE SET NULL,
      target_rank INTEGER NOT NULL DEFAULT 1 CHECK(target_rank >= 1 AND target_rank <= 30),
      target_title TEXT NOT NULL,
      activation_code_hash TEXT NOT NULL,
      created_by_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
      used_at TEXT,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS ministry_verification_requests (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      requested_ministry_id INTEGER NOT NULL REFERENCES ministries(id) ON DELETE CASCADE,
      relationship_type TEXT NOT NULL CHECK(relationship_type IN ('leader', 'member')),
      approver_scope TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'pending' CHECK(status IN ('pending', 'approved', 'rejected')),
      reviewer_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
      reviewer_note TEXT DEFAULT '',
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      reviewed_at TEXT
    );

    CREATE TABLE IF NOT EXISTS ministry_join_requests (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      target_ministry_id INTEGER NOT NULL REFERENCES ministries(id) ON DELETE CASCADE,
      requested_rank INTEGER,
      reason TEXT NOT NULL DEFAULT '',
      deputy_recommendation TEXT NOT NULL DEFAULT 'none' CHECK(deputy_recommendation IN ('none', 'suggested_approve')),
      deputy_note TEXT DEFAULT '',
      recommended_by_name TEXT DEFAULT '',
      status TEXT NOT NULL DEFAULT 'pending' CHECK(status IN ('pending', 'approved', 'rejected')),
      reviewer_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
      reviewer_note TEXT DEFAULT '',
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      reviewed_at TEXT
    );

    CREATE TABLE IF NOT EXISTS decrees (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      decree_number TEXT NOT NULL UNIQUE,
      title TEXT NOT NULL,
      category TEXT NOT NULL CHECK(category IN ('تعيين', 'ترقية', 'إعفاء', 'مرسوم')),
      issuing_authority TEXT NOT NULL,
      summary TEXT NOT NULL,
      content TEXT NOT NULL,
      is_urgent INTEGER NOT NULL DEFAULT 0,
      published_at TEXT NOT NULL DEFAULT (datetime('now')),
      created_by_id INTEGER REFERENCES users(id) ON DELETE SET NULL
    );

    CREATE TABLE IF NOT EXISTS laws (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      code_number TEXT NOT NULL UNIQUE,
      title TEXT NOT NULL,
      category TEXT NOT NULL,
      version TEXT NOT NULL DEFAULT '1.0',
      summary TEXT NOT NULL DEFAULT '',
      content TEXT NOT NULL DEFAULT '',
      published_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS associations (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      tracking_code TEXT NOT NULL UNIQUE,
      name TEXT NOT NULL,
      activity_type TEXT NOT NULL,
      founder_name TEXT NOT NULL,
      founder_game_id TEXT NOT NULL,
      objectives TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'pending_pm',
      temp_receipt_no TEXT DEFAULT '',
      final_receipt_no TEXT DEFAULT '',
      admin_note TEXT DEFAULT '',
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS suggestions (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      tracking_code TEXT NOT NULL UNIQUE,
      type TEXT NOT NULL,
      citizen_name TEXT NOT NULL,
      citizen_game_id TEXT NOT NULL,
      target_entity TEXT NOT NULL,
      subject TEXT NOT NULL,
      details TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'received',
      official_response TEXT DEFAULT '',
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS exams (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      ministry_id INTEGER NOT NULL UNIQUE REFERENCES ministries(id) ON DELETE CASCADE,
      title TEXT NOT NULL,
      description TEXT NOT NULL,
      duration_minutes INTEGER NOT NULL DEFAULT 10,
      passing_score INTEGER NOT NULL DEFAULT 60,
      is_active INTEGER NOT NULL DEFAULT 1,
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS exam_questions (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      exam_id INTEGER NOT NULL REFERENCES exams(id) ON DELETE CASCADE,
      question_text TEXT NOT NULL,
      option_a TEXT NOT NULL,
      option_b TEXT NOT NULL,
      option_c TEXT NOT NULL,
      option_d TEXT NOT NULL,
      correct_option TEXT NOT NULL CHECK(correct_option IN ('A', 'B', 'C', 'D')),
      points INTEGER NOT NULL DEFAULT 10
    );

    CREATE TABLE IF NOT EXISTS exam_submissions (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      exam_id INTEGER NOT NULL REFERENCES exams(id) ON DELETE CASCADE,
      ministry_id INTEGER NOT NULL REFERENCES ministries(id) ON DELETE CASCADE,
      trainee_user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      answers_json TEXT NOT NULL,
      score_percent INTEGER NOT NULL,
      earned_points INTEGER NOT NULL,
      total_points INTEGER NOT NULL,
      status TEXT NOT NULL DEFAULT 'pending' CHECK(status IN ('pending', 'approved', 'rejected')),
      reviewer_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
      reviewer_note TEXT DEFAULT '',
      submitted_at TEXT NOT NULL DEFAULT (datetime('now')),
      reviewed_at TEXT
    );

    CREATE TABLE IF NOT EXISTS circulars (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      ministry_id INTEGER REFERENCES ministries(id) ON DELETE CASCADE,
      title TEXT NOT NULL,
      content TEXT NOT NULL,
      priority TEXT NOT NULL DEFAULT 'عادي' CHECK(priority IN ('عادي', 'عاجل')),
      author_name TEXT NOT NULL,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS hr_requests (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      request_type TEXT NOT NULL CHECK(request_type IN ('resignation', 'transfer')),
      target_ministry_id INTEGER REFERENCES ministries(id) ON DELETE SET NULL,
      target_rank INTEGER,
      target_title TEXT DEFAULT '',
      reason TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'pending' CHECK(status IN ('pending', 'pending_super_admin', 'approved', 'rejected')),
      minister_status TEXT NOT NULL DEFAULT 'pending' CHECK(minister_status IN ('pending', 'approved', 'rejected')),
      minister_reviewer_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
      minister_reviewed_at TEXT,
      super_admin_status TEXT NOT NULL DEFAULT 'pending' CHECK(super_admin_status IN ('pending', 'approved', 'rejected')),
      super_admin_reviewed_at TEXT,
      reviewer_note TEXT DEFAULT '',
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      reviewed_at TEXT
    );

    CREATE TABLE IF NOT EXISTS notifications (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      title TEXT NOT NULL,
      message TEXT NOT NULL,
      is_read INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS admin_announcements (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      title TEXT NOT NULL,
      category TEXT NOT NULL DEFAULT 'قوانين اللعبة',
      content TEXT NOT NULL,
      is_pinned INTEGER NOT NULL DEFAULT 1,
      author_name TEXT NOT NULL,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS market_categories (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL UNIQUE,
      max_margin_percent INTEGER NOT NULL DEFAULT 25
    );

    CREATE TABLE IF NOT EXISTS market_products (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      category_id INTEGER NOT NULL REFERENCES market_categories(id) ON DELETE CASCADE,
      name TEXT NOT NULL,
      supplier_buy_price INTEGER NOT NULL,
      min_sell_price INTEGER NOT NULL,
      max_sell_price INTEGER NOT NULL,
      reference_price INTEGER NOT NULL,
      current_avg_sell_price INTEGER NOT NULL DEFAULT 0,
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS merchants (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      game_id TEXT NOT NULL UNIQUE,
      owner_name TEXT NOT NULL,
      store_name TEXT NOT NULL,
      products_summary TEXT NOT NULL DEFAULT '',
      status TEXT NOT NULL DEFAULT 'pending' CHECK(status IN ('pending', 'approved', 'warned', 'suspended')),
      violations_count INTEGER NOT NULL DEFAULT 0,
      compliance_note TEXT DEFAULT '',
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS market_requests (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      request_kind TEXT NOT NULL CHECK(request_kind IN ('store_registration', 'price_change', 'violation_report')),
      requester_name TEXT NOT NULL,
      requester_game_id TEXT NOT NULL,
      store_name TEXT DEFAULT '',
      product_name TEXT DEFAULT '',
      proposed_price INTEGER DEFAULT 0,
      details TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'pending' CHECK(status IN ('pending', 'approved', 'rejected', 'resolved')),
      finance_note TEXT DEFAULT '',
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS market_news (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      kind TEXT NOT NULL CHECK(kind IN ('merchant_offer', 'gov_decision')),
      title TEXT NOT NULL,
      author_name TEXT NOT NULL,
      content TEXT NOT NULL,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS audit_logs (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      actor_name TEXT NOT NULL,
      actor_game_id TEXT NOT NULL,
      actor_role TEXT NOT NULL,
      action TEXT NOT NULL,
      target TEXT NOT NULL,
      old_value TEXT DEFAULT '',
      new_value TEXT DEFAULT '',
      reason TEXT DEFAULT '',
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS custom_request_types (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      code TEXT NOT NULL UNIQUE,
      label TEXT NOT NULL,
      target_portal TEXT NOT NULL,
      description TEXT NOT NULL DEFAULT ''
    );

    CREATE TABLE IF NOT EXISTS entity_documents (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      serial_number TEXT NOT NULL UNIQUE,
      ministry_id INTEGER REFERENCES ministries(id) ON DELETE SET NULL,
      entity_code TEXT NOT NULL DEFAULT 'GOV',
      entity_name TEXT NOT NULL DEFAULT 'الحكومة',
      specialization_scope TEXT NOT NULL DEFAULT 'all',
      title TEXT NOT NULL,
      doc_type TEXT NOT NULL DEFAULT 'مستند رسمي',
      notes TEXT DEFAULT '',
      filename TEXT NOT NULL,
      stored_filename TEXT NOT NULL,
      mime_type TEXT NOT NULL,
      file_size INTEGER NOT NULL DEFAULT 0,
      uploaded_by_user_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
      uploaded_by_name TEXT NOT NULL,
      drive_folder TEXT NOT NULL DEFAULT 'GOV-RP-KSA1-DRIVE',
      drive_sync_status TEXT NOT NULL DEFAULT 'archived_locally',
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS specialization_records (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      ministry_id INTEGER REFERENCES ministries(id) ON DELETE CASCADE,
      specialization_key TEXT NOT NULL,
      record_type TEXT NOT NULL,
      reference_code TEXT NOT NULL UNIQUE,
      title TEXT NOT NULL,
      details TEXT NOT NULL DEFAULT '',
      status TEXT NOT NULL DEFAULT 'open' CHECK(status IN ('open', 'in_progress', 'completed', 'archived')),
      priority TEXT NOT NULL DEFAULT 'عادي' CHECK(priority IN ('عادي', 'مهم', 'عاجل')),
      assigned_user_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
      created_by_user_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
      created_by_name TEXT NOT NULL,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS sync_logs (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      actor_name TEXT NOT NULL DEFAULT 'Super Admin',
      action TEXT NOT NULL,
      game_id TEXT,
      field TEXT,
      new_value TEXT,
      status TEXT NOT NULL,
      message TEXT NOT NULL,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS pending_minister_changes (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      minister_user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      ministry_id INTEGER NOT NULL REFERENCES ministries(id) ON DELETE CASCADE,
      proposed_rank INTEGER,
      proposed_title TEXT,
      proposed_parallel_title TEXT,
      proposed_status TEXT,
      reason TEXT NOT NULL DEFAULT '',
      status TEXT NOT NULL DEFAULT 'pending' CHECK(status IN ('pending', 'approved', 'rejected')),
      super_admin_note TEXT DEFAULT '',
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      reviewed_at TEXT
    );

    CREATE TABLE IF NOT EXISTS census_entries (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      full_name TEXT NOT NULL,
      game_id TEXT NOT NULL UNIQUE,
      occupation TEXT NOT NULL DEFAULT '',
      age INTEGER,
      is_org_member TEXT NOT NULL DEFAULT 'لا',
      affiliation_type TEXT NOT NULL DEFAULT 'مدني مستقل',
      organization_name TEXT NOT NULL DEFAULT 'بدون منظمة / مستقل',
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS citizens (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      game_id TEXT NOT NULL UNIQUE,
      full_name TEXT NOT NULL,
      age INTEGER,
      is_org_member TEXT NOT NULL DEFAULT 'لا',
      affiliation_type TEXT NOT NULL DEFAULT 'مدني مستقل',
      organization_name TEXT NOT NULL DEFAULT 'بدون منظمة / مستقل',
      status TEXT NOT NULL DEFAULT 'citizen',
      last_ministry_name TEXT DEFAULT '',
      notes TEXT DEFAULT '',
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS employee_archive (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      game_id TEXT NOT NULL,
      full_name TEXT NOT NULL,
      action_type TEXT NOT NULL CHECK(action_type IN ('added', 'departed', 'dismissed', 'resigned', 'promoted', 'returned')),
      ministry_id INTEGER REFERENCES ministries(id) ON DELETE SET NULL,
      ministry_name TEXT NOT NULL DEFAULT '',
      rank_level INTEGER,
      title TEXT NOT NULL DEFAULT '',
      reason TEXT NOT NULL DEFAULT '',
      recorded_by TEXT NOT NULL DEFAULT '',
      effective_date TEXT NOT NULL DEFAULT (date('now')),
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS daily_updates (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      ministry_id INTEGER REFERENCES ministries(id) ON DELETE SET NULL,
      ministry_name TEXT NOT NULL DEFAULT '',
      submitted_by_user_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
      submitted_by_name TEXT NOT NULL,
      action_type TEXT NOT NULL CHECK(action_type IN ('added', 'departed', 'dismissed', 'resigned', 'promoted')),
      target_game_id TEXT NOT NULL,
      target_full_name TEXT NOT NULL,
      new_rank INTEGER,
      new_title TEXT DEFAULT '',
      notes TEXT DEFAULT '',
      status TEXT NOT NULL DEFAULT 'pending' CHECK(status IN ('pending', 'applied', 'rejected')),
      applied_at TEXT,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS citizen_document_requests (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      tracking_code TEXT NOT NULL UNIQUE,
      citizen_name TEXT NOT NULL,
      citizen_game_id TEXT NOT NULL,
      document_type TEXT NOT NULL,
      target_ministry_name TEXT NOT NULL DEFAULT 'السلطة التشريعية - الحكومة',
      details TEXT NOT NULL DEFAULT '',
      status TEXT NOT NULL DEFAULT 'pending' CHECK(status IN ('pending', 'under_review', 'approved', 'rejected', 'issued')),
      official_note TEXT DEFAULT '',
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS family_parties (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      tracking_code TEXT NOT NULL UNIQUE,
      family_name TEXT NOT NULL,
      party_name TEXT NOT NULL,
      leader_name TEXT NOT NULL,
      leader_game_id TEXT NOT NULL,
      is_family_head INTEGER NOT NULL DEFAULT 1,
      member_count INTEGER NOT NULL DEFAULT 0,
      program TEXT NOT NULL,
      logo_url TEXT DEFAULT '',
      status TEXT NOT NULL DEFAULT 'pending_king' CHECK(status IN ('pending_king', 'pending_admin', 'approved', 'rejected')),
      status_label TEXT NOT NULL DEFAULT 'بانتظار مراجعة الملك',
      rejection_reason TEXT DEFAULT '',
      reviewed_by TEXT DEFAULT '',
      king_reviewed_at TEXT,
      admin_reviewed_at TEXT,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );
  `);

  // Safe column migrations
  ensureColumn('users', 'failed_attempts', 'INTEGER NOT NULL DEFAULT 0');
  ensureColumn('users', 'locked_until', 'TEXT');
  ensureColumn('users', 'is_blacklisted', 'INTEGER NOT NULL DEFAULT 0');
  ensureColumn('users', 'service_hours', 'INTEGER NOT NULL DEFAULT 0');
  ensureColumn('users', 'badge_tier', "TEXT NOT NULL DEFAULT 'مبتدئ'");
  ensureColumn('users', 'last_seen_at', 'TEXT');
  ensureColumn('users', 'is_preassigned', 'INTEGER NOT NULL DEFAULT 0');
  ensureColumn('users', 'ministry_verified', "TEXT NOT NULL DEFAULT 'approved'");
  ensureColumn('users', 'pending_ministry_id', 'INTEGER');
  ensureColumn('users', 'first_login_completed', 'INTEGER NOT NULL DEFAULT 0');
  ensureColumn('users', 'parallel_title', "TEXT DEFAULT ''");
  ensureColumn('users', 'approval_status', "TEXT NOT NULL DEFAULT 'موافق عليه'");
  ensureColumn('users', 'custom_seal_url', "TEXT DEFAULT ''");
  ensureColumn('users', 'custom_signature_url', "TEXT DEFAULT ''");

  ensureColumn('decrees', 'is_royal', 'INTEGER NOT NULL DEFAULT 0');
  ensureColumn('decrees', 'is_valid', 'INTEGER NOT NULL DEFAULT 1');
  ensureColumn('decrees', 'target_game_id', "TEXT DEFAULT ''");
  ensureColumn('decrees', 'new_rank', 'INTEGER');
  ensureColumn('decrees', 'new_title', "TEXT DEFAULT ''");

  ensureColumn('laws', 'review_stage', "TEXT NOT NULL DEFAULT 'رسمي - منشور في الجريدة'");
  ensureColumn('laws', 'reviewer_note', "TEXT DEFAULT ''");
  ensureColumn('laws', 'is_internal_applied', 'INTEGER NOT NULL DEFAULT 0');
  ensureColumn('laws', 'internal_applied_by', "TEXT DEFAULT ''");
  ensureColumn('laws', 'internal_applied_at', 'TEXT');
  ensureColumn('laws', 'pdf_filename', "TEXT DEFAULT ''");
  ensureColumn('laws', 'pdf_stored_name', "TEXT DEFAULT ''");
  ensureColumn('laws', 'created_by_ministry_id', 'INTEGER');
  ensureColumn('laws', 'created_by_user_id', 'INTEGER');
  ensureColumn('laws', 'created_by_name', "TEXT DEFAULT ''");
  ensureColumn('laws', 'king_approved_at', 'TEXT');
  ensureColumn('laws', 'admin_reviewed_at', 'TEXT');

  ensureColumn('census_entries', 'age', 'INTEGER');
  ensureColumn('census_entries', 'is_org_member', "TEXT NOT NULL DEFAULT 'لا'");
  ensureColumn('census_entries', 'affiliation_type', "TEXT NOT NULL DEFAULT 'مدني مستقل'");
  ensureColumn('census_entries', 'organization_name', "TEXT NOT NULL DEFAULT 'بدون منظمة / مستقل'");

  ensureColumn('associations', 'pm_approved_at', 'TEXT');
  ensureColumn('associations', 'advisor_reviewed_at', 'TEXT');

  ensureColumn('suggestions', 'is_anonymous', 'INTEGER NOT NULL DEFAULT 0');
  ensureColumn('suggestions', 'pseudonym', "TEXT DEFAULT ''");
  ensureColumn('suggestions', 'routed_portal', "TEXT DEFAULT 'ombudsman'");
  ensureColumn('suggestions', 'police_forward_target', "TEXT DEFAULT ''");
  ensureColumn('ministries', 'icon_url', "TEXT DEFAULT ''");
  ensureColumn('specialization_records', 'media_url', "TEXT DEFAULT ''");
  ensureColumn('specialization_records', 'section_name', "TEXT NOT NULL DEFAULT ''");
  ensureColumn('specialization_records', 'meta_json', "TEXT NOT NULL DEFAULT '{}'");

  // Upgrade hr_requests CHECK constraint & columns if created under legacy schema
  const hrTableMeta = db
    .prepare("SELECT sql FROM sqlite_master WHERE type = 'table' AND name = 'hr_requests'")
    .get() as { sql?: string } | undefined;
  if (hrTableMeta?.sql && !hrTableMeta.sql.includes('pending_super_admin')) {
    const migrateHrTx = db.transaction(() => {
      db.exec(`
        ALTER TABLE hr_requests RENAME TO hr_requests_legacy;
        CREATE TABLE hr_requests (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
          request_type TEXT NOT NULL CHECK(request_type IN ('resignation', 'transfer')),
          target_ministry_id INTEGER REFERENCES ministries(id) ON DELETE SET NULL,
          target_rank INTEGER,
          target_title TEXT DEFAULT '',
          reason TEXT NOT NULL,
          status TEXT NOT NULL DEFAULT 'pending' CHECK(status IN ('pending', 'pending_super_admin', 'approved', 'rejected')),
          minister_status TEXT NOT NULL DEFAULT 'pending' CHECK(minister_status IN ('pending', 'approved', 'rejected')),
          minister_reviewer_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
          minister_reviewed_at TEXT,
          super_admin_status TEXT NOT NULL DEFAULT 'pending' CHECK(super_admin_status IN ('pending', 'approved', 'rejected')),
          super_admin_reviewed_at TEXT,
          reviewer_note TEXT DEFAULT '',
          created_at TEXT NOT NULL DEFAULT (datetime('now')),
          reviewed_at TEXT
        );
        INSERT INTO hr_requests (
          id, user_id, request_type, target_ministry_id, reason, status,
          minister_status, super_admin_status, reviewer_note, created_at, reviewed_at
        )
        SELECT
          id, user_id, request_type, target_ministry_id, reason, status,
          CASE WHEN status IN ('approved', 'rejected') THEN status ELSE 'pending' END,
          CASE WHEN status IN ('approved', 'rejected') THEN status ELSE 'pending' END,
          reviewer_note, created_at, reviewed_at
        FROM hr_requests_legacy;
        DROP TABLE hr_requests_legacy;
      `);
    });
    migrateHrTx();
  }

  // Upgrade users table if created under legacy CHECK constraints on status or role
  const usersTableMeta = db
    .prepare("SELECT sql FROM sqlite_master WHERE type = 'table' AND name = 'users'")
    .get() as { sql?: string } | undefined;
  if (
    usersTableMeta?.sql &&
    (usersTableMeta.sql.includes("CHECK(status IN ('active'") ||
      usersTableMeta.sql.includes("CHECK(role IN ('supreme_admin'"))
  ) {
    db.pragma('foreign_keys = OFF');
    try {
      const migrateUsersTx = db.transaction(() => {
        const existingCols = (db.prepare('PRAGMA table_info(users)').all() as Array<{ name: string }>).map(
          (c) => c.name
        );
        db.exec(`
          CREATE TABLE users_new (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            game_id TEXT NOT NULL UNIQUE,
            full_name TEXT NOT NULL,
            role TEXT NOT NULL,
            title TEXT NOT NULL,
            ministry_id INTEGER REFERENCES ministries(id) ON DELETE SET NULL,
            rank_level INTEGER NOT NULL DEFAULT 1 CHECK(rank_level >= 1 AND rank_level <= 30),
            password_hash TEXT,
            status TEXT NOT NULL DEFAULT 'active',
            training_date TEXT,
            admin_notes TEXT DEFAULT '',
            is_honored INTEGER NOT NULL DEFAULT 0,
            honor_citation TEXT DEFAULT '',
            created_at TEXT NOT NULL DEFAULT (datetime('now')),
            failed_attempts INTEGER NOT NULL DEFAULT 0,
            locked_until TEXT,
            is_blacklisted INTEGER NOT NULL DEFAULT 0,
            service_hours INTEGER NOT NULL DEFAULT 0,
            badge_tier TEXT NOT NULL DEFAULT 'مبتدئ',
            last_seen_at TEXT,
            org_id INTEGER,
            org_role TEXT,
            is_preassigned INTEGER NOT NULL DEFAULT 0,
            ministry_verified TEXT NOT NULL DEFAULT 'approved',
            pending_ministry_id INTEGER,
            first_login_completed INTEGER NOT NULL DEFAULT 0
          );
        `);
        const newCols = (db.prepare('PRAGMA table_info(users_new)').all() as Array<{ name: string }>).map(
          (c) => c.name
        );
        const sharedCols = newCols.filter((c) => existingCols.includes(c));
        const colList = sharedCols.join(', ');
        db.exec(`INSERT INTO users_new (${colList}) SELECT ${colList} FROM users;`);
        db.exec('DROP TABLE users;');
        db.exec('ALTER TABLE users_new RENAME TO users;');
      });
      migrateUsersTx();
    } finally {
      db.pragma('foreign_keys = ON');
    }
  }

  seedCoreStructureAndNinePortals();
  seedMinisterCorrectionsAndParallelTitles();
}

function seedCoreStructureAndNinePortals() {
  // 1. Seed 30 Official Ranks (Government ONLY)
  const rankCount = (db.prepare('SELECT COUNT(*) as c FROM gov_ranks').get() as { c: number }).c;
  if (rankCount === 0) {
    const insRank = db.prepare('INSERT INTO gov_ranks (rank_number, rank_name) VALUES (?, ?)');
    for (const [num, name] of OFFICIAL_RANKS_SEED) {
      insRank.run(num, name);
    }
  }

  // 2. Seed Default System Settings
  const insSetting = db.prepare(
    'INSERT OR IGNORE INTO system_settings (setting_key, setting_value) VALUES (?, ?)'
  );
  insSetting.run('king_advisor_unlocked', '1');
  insSetting.run('discord_webhook_url', '');
  insSetting.run('portal_banner_title', 'البوابة الرقمية الرسمية لحكومة RP GRAND KSA1');
  insSetting.run('hero_building_image', '');

  // 3. Enforce EXACTLY the 9 Final Portals in exact order 1..9
  const migrateNinePortals = db.prepare(
    "SELECT setting_value FROM system_settings WHERE setting_key = 'gov_9_portals_v3'"
  ).get() as { setting_value: string } | undefined;

  if (!migrateNinePortals) {
    const tx = db.transaction(() => {
      // Remove legacy organization tables if any remain
      db.exec(`
        DROP TABLE IF EXISTS organization_items;
        DROP TABLE IF EXISTS organization_members;
        DROP TABLE IF EXISTS organizations;
      `);

      const allowedSlugs = OFFICIAL_NINE_PORTALS.map((p) => p[0]);
      const placeholders = allowedSlugs.map(() => '?').join(',');

      // Detach users/whitelist from removed slugs before cleanup
      db.prepare(
        `UPDATE users SET ministry_id = NULL WHERE ministry_id IN (SELECT id FROM ministries WHERE slug NOT IN (${placeholders}))`
      ).run(...allowedSlugs);
      db.prepare(
        `UPDATE whitelist_entries SET target_ministry_id = NULL WHERE target_ministry_id IN (SELECT id FROM ministries WHERE slug NOT IN (${placeholders}))`
      ).run(...allowedSlugs);
      db.prepare(`DELETE FROM ministries WHERE slug NOT IN (${placeholders})`).run(...allowedSlugs);

      // Upsert the exact 9 portals in exact order 1..9
      const upsertStmt = db.prepare(`
        INSERT INTO ministries (slug, name, category, leader_title, leader_name, description, accepting_trainees, display_order)
        VALUES (?, ?, ?, ?, '', ?, ?, ?)
        ON CONFLICT(slug) DO UPDATE SET
          name = excluded.name,
          category = excluded.category,
          leader_title = excluded.leader_title,
          description = excluded.description,
          accepting_trainees = excluded.accepting_trainees,
          display_order = excluded.display_order
      `);

      for (const [slug, name, category, leaderTitle, desc, accepting, order] of OFFICIAL_NINE_PORTALS) {
        upsertStmt.run(slug, name, category, leaderTitle, desc, accepting, order);
      }

      // Ensure King's Advisor portal is open for Rank 29 & 30
      db.prepare(
        `INSERT INTO system_settings (setting_key, setting_value, updated_at)
         VALUES ('king_advisor_unlocked', '1', datetime('now'))
         ON CONFLICT(setting_key) DO UPDATE SET setting_value = '1', updated_at = datetime('now')`
      ).run();

      db.prepare(
        `INSERT INTO system_settings (setting_key, setting_value, updated_at)
         VALUES ('gov_9_portals_v3', '1', datetime('now'))
         ON CONFLICT(setting_key) DO UPDATE SET setting_value = '1', updated_at = datetime('now')`
      ).run();
    });
    tx();
  } else {
    // On subsequent boots, ensure all 9 slugs exist if deleted accidentally
    const insMissing = db.prepare(`
      INSERT OR IGNORE INTO ministries (slug, name, category, leader_title, leader_name, description, accepting_trainees, display_order)
      VALUES (?, ?, ?, ?, '', ?, ?, ?)
    `);
    for (const [slug, name, category, leaderTitle, desc, accepting, order] of OFFICIAL_NINE_PORTALS) {
      insMissing.run(slug, name, category, leaderTitle, desc, accepting, order);
    }
  }

  const migrateGovNamesV4 = db
    .prepare("SELECT setting_value FROM system_settings WHERE setting_key = 'gov_10_names_v4'")
    .get() as { setting_value: string } | undefined;

  if (!migrateGovNamesV4) {
    db.transaction(() => {
      db.prepare(
        "UPDATE ministries SET name = 'وزارة الثقافة والإعلام', leader_title = 'وزير الثقافة والإعلام' WHERE slug = 'ministry-culture'"
      ).run();
      db.prepare(
        "UPDATE ministries SET name = 'مؤسسة وسيط المملكة والحكامة الإدارية' WHERE slug = 'ombudsman'"
      ).run();
      db.prepare(
        `INSERT INTO system_settings (setting_key, setting_value, updated_at)
         VALUES ('gov_10_names_v4', '1', datetime('now'))
         ON CONFLICT(setting_key) DO UPDATE SET setting_value = '1', updated_at = datetime('now')`
      ).run();
    })();
  }

  const migrateLegislativeV5 = db
    .prepare("SELECT setting_value FROM system_settings WHERE setting_key = 'gov_legislative_fix_v5'")
    .get() as { setting_value: string } | undefined;

  if (!migrateLegislativeV5) {
    db.transaction(() => {
      db.prepare(
        "UPDATE ministries SET description = 'رئاسة الحكومة والمجلس الحكومي التشريعي — الدخول لرئيس الحكومة ونائبه ووزراء الدولة ووسيط المملكة للمراقبة والوساطة.' WHERE slug = 'government-cabinet'"
      ).run();
      db.prepare(
        "UPDATE ministries SET leader_title = 'ملك الدولة', leader_name = 'Moutaki TOPO' WHERE slug = 'royal-court'"
      ).run();
      db.prepare(
        "UPDATE ministries SET leader_title = 'مستشار الملك', leader_name = 'SaulGoodman FakhIR · Rifi Boss' WHERE slug = 'king-advisor'"
      ).run();
      db.prepare(
        `INSERT INTO system_settings (setting_key, setting_value, updated_at)
         VALUES ('gov_legislative_fix_v5', '1', datetime('now'))
         ON CONFLICT(setting_key) DO UPDATE SET setting_value = '1', updated_at = datetime('now')`
      ).run();
    })();
  }

  // 4. Seed the 4 Known Official Appointments (King hidden ID 352861, PM 41640, Deputy PM 661, Ombudsman 311302)
  const officialLeadersSeed = db
    .prepare("SELECT setting_value FROM system_settings WHERE setting_key = 'official_leaders_seed_v1'")
    .get() as { setting_value: string } | undefined;

  if (!officialLeadersSeed) {
    const tx = db.transaction(() => {
      // Remove leftover test/dummy users from earlier builds (90001..90005)
      db.prepare("DELETE FROM users WHERE game_id IN ('90001', '90002', '90003', '90004', '90005')").run();
      db.prepare("DELETE FROM audit_logs WHERE actor_game_id IN ('90001', '90002', '90003', '90004', '90005')").run();

      // Set known leaders only; keep all other ministries vacant ('')
      const setLeaderStmt = db.prepare('UPDATE ministries SET leader_name = ? WHERE slug = ?');
      for (const [slug] of OFFICIAL_NINE_PORTALS) {
        setLeaderStmt.run('', slug);
      }
      setLeaderStmt.run('Moutaki TOPO', 'royal-court');
      setLeaderStmt.run('MarcoVito AQ', 'government-cabinet');
      setLeaderStmt.run('Nasser Nasfar', 'ombudsman');

      const getMinId = (slug: string) =>
        (db.prepare('SELECT id FROM ministries WHERE slug = ?').get(slug) as { id: number } | undefined)?.id ?? null;

      const upsertOfficial = db.prepare(`
        INSERT INTO users (
          game_id, full_name, role, title, ministry_id, rank_level,
          password_hash, status, badge_tier, is_preassigned, ministry_verified, first_login_completed
        )
        VALUES (?, ?, 'minister', ?, ?, ?, NULL, 'active', 'نخبة', 1, 'approved', 0)
        ON CONFLICT(game_id) DO UPDATE SET
          full_name = excluded.full_name,
          role = excluded.role,
          title = excluded.title,
          ministry_id = excluded.ministry_id,
          rank_level = excluded.rank_level,
          status = 'active',
          is_preassigned = 1,
          ministry_verified = 'approved'
      `);

      // King (Game ID stored secretly in central DB only)
      upsertOfficial.run('352861', 'Moutaki TOPO', 'ملك الدولة — قائد منظمة الحكومة', getMinId('royal-court'), 30);
      // Prime Minister
      upsertOfficial.run('41640', 'MarcoVito AQ', 'رئيس الحكومة', getMinId('government-cabinet'), 28);
      // Deputy Prime Minister
      upsertOfficial.run('661', 'Logia Moon', 'نائب رئيس الحكومة', getMinId('government-cabinet'), 27);
      // Kingdom Ombudsman
      upsertOfficial.run('311302', 'Nasser Nasfar', 'وسيط المملكة', getMinId('ombudsman'), 26);

      db.prepare(
        `INSERT INTO system_settings (setting_key, setting_value, updated_at)
         VALUES ('official_leaders_seed_v1', '1', datetime('now'))
         ON CONFLICT(setting_key) DO UPDATE SET setting_value = '1', updated_at = datetime('now')`
      ).run();
    });
    tx();
  }

  // 5. Seed the 2 Known King Advisors (SaulGoodman FakhiR 355483, Rifi Boss 403056)
  const advisorsSeed = db
    .prepare("SELECT setting_value FROM system_settings WHERE setting_key = 'official_leaders_seed_v2'")
    .get() as { setting_value: string } | undefined;

  if (!advisorsSeed) {
    const tx = db.transaction(() => {
      const advisorMinId =
        (db.prepare("SELECT id FROM ministries WHERE slug = 'king-advisor'").get() as { id: number } | undefined)
          ?.id ?? null;

      db.prepare("UPDATE ministries SET leader_name = 'SaulGoodman FakhIR · Rifi Boss' WHERE slug = 'king-advisor'").run();
      db.prepare(
        `INSERT INTO system_settings (setting_key, setting_value, updated_at)
         VALUES ('king_advisor_unlocked', '1', datetime('now'))
         ON CONFLICT(setting_key) DO UPDATE SET setting_value = '1', updated_at = datetime('now')`
      ).run();

      const upsertAdvisor = db.prepare(`
        INSERT INTO users (
          game_id, full_name, role, title, ministry_id, rank_level,
          password_hash, status, badge_tier, is_preassigned, ministry_verified, first_login_completed
        )
        VALUES (?, ?, 'minister', 'مستشار الملك', ?, 29, NULL, 'active', 'نخبة', 1, 'approved', 0)
        ON CONFLICT(game_id) DO UPDATE SET
          full_name = excluded.full_name,
          role = excluded.role,
          title = excluded.title,
          ministry_id = excluded.ministry_id,
          rank_level = excluded.rank_level,
          status = 'active',
          is_preassigned = 1,
          ministry_verified = 'approved'
      `);

      upsertAdvisor.run('355483', 'SaulGoodman FakhIR', advisorMinId);
      upsertAdvisor.run('403056', 'Rifi Boss', advisorMinId);

      db.prepare(
        `INSERT INTO system_settings (setting_key, setting_value, updated_at)
         VALUES ('official_leaders_seed_v2', '1', datetime('now'))
         ON CONFLICT(setting_key) DO UPDATE SET setting_value = '1', updated_at = datetime('now')`
      ).run();
    });
    tx();
  }

  // 6. Seed all 173 Real Employees (GOV-RP-KSA1-DATABASE exact distribution)
  const employees173Seed = db
    .prepare("SELECT setting_value FROM system_settings WHERE setting_key = 'employees_173_seed_v1'")
    .get() as { setting_value: string } | undefined;

  if (!employees173Seed) {
    const tx = db.transaction(() => {
      // Ensure ministry-justice exists even if gov_9_portals_v3 ran before
      const justicePortal = OFFICIAL_NINE_PORTALS.find((p) => p[0] === 'ministry-justice');
      if (justicePortal) {
        db.prepare(
          `INSERT INTO ministries (slug, name, category, leader_title, leader_name, description, accepting_trainees, display_order)
           VALUES (?, ?, ?, ?, 'ABDE EL', ?, ?, ?)
           ON CONFLICT(slug) DO UPDATE SET
             name = excluded.name,
             leader_title = excluded.leader_title,
             description = excluded.description,
             display_order = excluded.display_order`
        ).run(
          justicePortal[0],
          justicePortal[1],
          justicePortal[2],
          justicePortal[3],
          justicePortal[4],
          justicePortal[5],
          justicePortal[6],
        );
      }

      db.prepare("UPDATE ministries SET leader_name = 'Darren Marshxwc' WHERE slug = 'royal-guard' AND (leader_name = '' OR leader_name IS NULL)").run();
      db.prepare("UPDATE ministries SET leader_name = 'ABDE EL' WHERE slug = 'ministry-justice' AND (leader_name = '' OR leader_name IS NULL)").run();

      const allRanks = db.prepare('SELECT rank_number, rank_name FROM gov_ranks').all() as Array<{
        rank_number: number;
        rank_name: string;
      }>;
      const rankByName = new Map<string, number>(allRanks.map((r) => [r.rank_name.trim(), r.rank_number]));
      rankByName.set('وزير الدولة', 26);

      const allMinistries = db.prepare('SELECT id, slug FROM ministries').all() as Array<{
        id: number;
        slug: string;
      }>;
      const minBySlug = new Map<string, number>(allMinistries.map((m) => [m.slug, m.id]));

      const upsertEmp = db.prepare(`
        INSERT INTO users (
          game_id, full_name, role, title, ministry_id, rank_level,
          password_hash, status, badge_tier, is_preassigned, ministry_verified, first_login_completed
        )
        VALUES (?, ?, ?, ?, ?, ?, NULL, 'active', ?, ?, ?, 0)
        ON CONFLICT(game_id) DO UPDATE SET
          full_name = excluded.full_name,
          role = CASE WHEN users.role IN ('supreme_admin', 'admin_game') THEN users.role ELSE excluded.role END,
          title = excluded.title,
          ministry_id = excluded.ministry_id,
          rank_level = excluded.rank_level,
          status = 'active',
          is_preassigned = excluded.is_preassigned,
          ministry_verified = excluded.ministry_verified
      `);

      for (const emp of INITIAL_173_EMPLOYEES) {
        const rankNum = rankByName.get(emp.rankName.trim()) ?? 1;
        const ministryId = emp.ministrySlug ? (minBySlug.get(emp.ministrySlug) ?? null) : null;
        const role = deriveSingleRankRole(rankNum);
        const canonicalRankName =
          allRanks.find((r) => r.rank_number === rankNum)?.rank_name || emp.rankName;
        const title = emp.titleOverride || canonicalRankName;
        const badgeTier = rankNum >= 25 ? 'نخبة' : rankNum >= 14 ? 'مميز' : rankNum >= 6 ? 'نشيط' : 'مبتدئ';
        const isPre = ministryId ? 1 : 0;
        const verified = ministryId ? 'approved' : 'unassigned';

        upsertEmp.run(
          emp.gameId,
          emp.fullName,
          role,
          title,
          ministryId,
          rankNum,
          badgeTier,
          isPre,
          verified,
        );
      }

      db.prepare(
        `INSERT INTO system_settings (setting_key, setting_value, updated_at)
         VALUES ('employees_173_seed_v1', '1', datetime('now'))
         ON CONFLICT(setting_key) DO UPDATE SET setting_value = '1', updated_at = datetime('now')`
      ).run();
    });
    tx();
  }

  // 7. Prompt 6 Sync: Migrate census_entries & departed/non-active users into citizens table without deleting IDs
  const prompt6Sync = db
    .prepare("SELECT setting_value FROM system_settings WHERE setting_key = 'prompt6_sync_v6'")
    .get() as { setting_value: string } | undefined;

  if (!prompt6Sync) {
    db.transaction(() => {
      db.prepare(`
        INSERT OR IGNORE INTO citizens (game_id, full_name, age, is_org_member, affiliation_type, organization_name, status)
        SELECT game_id, full_name, age, COALESCE(is_org_member, 'لا'), COALESCE(affiliation_type, 'مدني مستقل'),
               COALESCE(NULLIF(organization_name, ''), NULLIF(occupation, ''), 'بدون منظمة / مستقل'), 'citizen'
        FROM census_entries
      `).run();

      db.prepare(`
        INSERT OR IGNORE INTO citizens (game_id, full_name, is_org_member, affiliation_type, organization_name, status, last_ministry_name)
        SELECT u.game_id, u.full_name, 'لا', 'مدني مستقل', 'بدون منظمة / مستقل', 'citizen', COALESCE(m.name, '')
        FROM users u
        LEFT JOIN ministries m ON m.id = u.ministry_id
        WHERE u.status != 'active'
      `).run();

      db.prepare(
        `INSERT INTO system_settings (setting_key, setting_value, updated_at)
         VALUES ('prompt6_sync_v6', '1', datetime('now'))
         ON CONFLICT(setting_key) DO UPDATE SET setting_value = '1', updated_at = datetime('now')`
      ).run();
    })();
  }

  // 8. Prompt 7+8 Sync: Ombudsman name fix, 5 Org portals, Two-track law status, Grievance routing fix
  const prompt78Sync = db
    .prepare("SELECT setting_value FROM system_settings WHERE setting_key = 'prompt78_sync_v7'")
    .get() as { setting_value: string } | undefined;

  if (!prompt78Sync) {
    db.transaction(() => {
      const insOrg = db.prepare(`
        INSERT OR IGNORE INTO ministries (slug, name, category, leader_title, leader_name, description, accepting_trainees, display_order)
        VALUES (?, ?, ?, ?, '', ?, ?, ?)
      `);
      for (const [slug, name, category, leaderTitle, desc, accepting, order] of OFFICIAL_FIVE_ORGS) {
        insOrg.run(slug, name, category, leaderTitle, desc, accepting, order);
      }

      db.prepare(
        "UPDATE ministries SET name = 'مؤسسة وسيط المملكة والحكامة الإدارية' WHERE slug = 'ombudsman'"
      ).run();
      db.prepare(
        "UPDATE suggestions SET target_entity = 'مؤسسة وسيط المملكة والحكامة الإدارية' WHERE target_entity LIKE '%ولي العهد%'"
      ).run();
      db.prepare(
        "UPDATE suggestions SET police_forward_target = 'مؤسسة وسيط المملكة والحكامة الإدارية' WHERE police_forward_target LIKE '%ولي العهد%'"
      ).run();
      db.prepare(
        "UPDATE suggestions SET routed_portal = 'ombudsman', target_entity = 'مؤسسة وسيط المملكة والحكامة الإدارية' WHERE type = 'grievance' AND (police_forward_target IS NULL OR police_forward_target = '')"
      ).run();
      db.prepare(
        "UPDATE laws SET review_stage = 'رسمي - منشور في الجريدة' WHERE review_stage = 'مصادق عليه'"
      ).run();

      db.prepare(
        `INSERT INTO system_settings (setting_key, setting_value, updated_at)
         VALUES ('prompt78_sync_v7', '1', datetime('now'))
         ON CONFLICT(setting_key) DO UPDATE SET setting_value = '1', updated_at = datetime('now')`
      ).run();
    })();
  }

  // 9. Prompt 9 Sync: 11 Portals inside Government (Adding Parliament), Top 6 separate orgs, Ombudsman leader Nasser Nasfar with zero deputy
  const prompt9Sync = db
    .prepare("SELECT setting_value FROM system_settings WHERE setting_key = 'prompt9_sync_v9'")
    .get() as { setting_value: string } | undefined;

  if (!prompt9Sync) {
    db.transaction(() => {
      // Upsert parliament
      db.prepare(`
        INSERT INTO ministries (slug, name, category, leader_title, leader_name, description, accepting_trainees, display_order)
        VALUES ('parliament', 'البرلمان', 'sovereign', 'رئيس مجلس البرلمان', '', 'السلطة التشريعية — الجلسات، القوانين المقترحة، التصويت الداخلي، محاضر الجلسات، وأعضاء البرلمان.', 1, 11)
        ON CONFLICT(slug) DO UPDATE SET
          name = 'البرلمان',
          category = 'sovereign',
          leader_title = 'رئيس مجلس البرلمان',
          description = 'السلطة التشريعية — الجلسات، القوانين المقترحة، التصويت الداخلي، محاضر الجلسات، وأعضاء البرلمان.',
          display_order = 11
      `).run();

      // Ensure 11 ministries have display_orders 1..11
      const orderMap: Record<string, number> = {
        'royal-court': 1,
        'king-advisor': 2,
        'government-cabinet': 3,
        'ministry-interior': 4,
        'ministry-finance': 5,
        'ministry-culture': 6,
        'royal-guard': 7,
        'ministry-employment': 8,
        'ombudsman': 9,
        'ministry-justice': 10,
        'parliament': 11,
      };
      const updateOrderStmt = db.prepare('UPDATE ministries SET display_order = ? WHERE slug = ?');
      for (const [slug, ord] of Object.entries(orderMap)) {
        updateOrderStmt.run(ord, slug);
      }

      // Ensure 5 top orgs have display_order 21..25
      const orgOrderMap: Record<string, number> = {
        'org-army': 21,
        'org-fbi': 22,
        'org-police': 23,
        'org-health': 24,
        'org-press': 25,
      };
      for (const [slug, ord] of Object.entries(orgOrderMap)) {
        updateOrderStmt.run(ord, slug);
      }

      // Ensure ombudsman leader is Nasser Nasfar
      db.prepare("UPDATE ministries SET leader_name = 'Nasser Nasfar', leader_title = 'وسيط المملكة' WHERE slug = 'ombudsman'").run();

      // Ensure royal court is Moutaki TOPO
      db.prepare("UPDATE ministries SET leader_name = 'Moutaki TOPO', leader_title = 'ملك الدولة' WHERE slug = 'royal-court'").run();

      // Ensure king-advisor advisors
      db.prepare("UPDATE ministries SET leader_name = 'SaulGoodman FakhIR · Rifi Boss', leader_title = 'مستشار الملك' WHERE slug = 'king-advisor'").run();

      db.prepare(
        `INSERT INTO system_settings (setting_key, setting_value, updated_at)
         VALUES ('prompt9_sync_v9', '1', datetime('now'))
         ON CONFLICT(setting_key) DO UPDATE SET setting_value = '1', updated_at = datetime('now')`
      ).run();
    })();
  }

  // 10. Prompt 10 Sync: single source of truth for titles, 11 portals, no Crown Prince entity,
  //     Government = legislative authority.
  const prompt10Sync = db
    .prepare("SELECT setting_value FROM system_settings WHERE setting_key = 'prompt10_sync_v10'")
    .get() as { setting_value: string } | undefined;

  if (!prompt10Sync) {
    db.transaction(() => {
      // Restore ranks that were wrongly downgraded by sheet pulls (seed is site master)
      const rank26 = db.prepare(
        "UPDATE users SET rank_level = 26, title = 'وزير دولة', role = 'minister' WHERE game_id = ? AND rank_level < 26 AND status = 'active'"
      );
      for (const emp of INITIAL_173_EMPLOYEES) {
        if (emp.rankName === 'وزير الدولة') rank26.run(emp.gameId);
      }

      // No Crown Prince institution anywhere
      db.prepare("UPDATE users SET ministry_id = NULL WHERE ministry_id IN (SELECT id FROM ministries WHERE name LIKE '%ولي العهد%' OR slug LIKE '%crown%')").run();
      db.prepare("DELETE FROM ministries WHERE name LIKE '%ولي العهد%' OR slug LIKE '%crown%'").run();

      // Government is the legislative authority
      db.prepare(
        "UPDATE ministries SET description = 'الحكومة هي السلطة التشريعية — رئيس الحكومة ونائبه ووزراء الدولة ووسيط المملكة للمراقبة والوساطة.' WHERE slug = 'government-cabinet'"
      ).run();
    })();

    seedMinisterCorrectionsAndParallelTitles();

    db.transaction(() => {
      // One truth: parallel_title always derives from (ministry, rank) unless an acting marker exists
      const rows = db
        .prepare(
          `SELECT u.id, u.rank_level, m.slug AS slug FROM users u
           LEFT JOIN ministries m ON m.id = u.ministry_id
           WHERE COALESCE(u.admin_notes, '') NOT LIKE 'ACTING_FOR:%'`
        )
        .all() as Array<{ id: number; rank_level: number; slug: string | null }>;
      const upd = db.prepare('UPDATE users SET parallel_title = ? WHERE id = ?');
      for (const r of rows) upd.run(deriveParallelTitle(r.slug, r.rank_level), r.id);

      db.prepare(
        `INSERT INTO system_settings (setting_key, setting_value, updated_at)
         VALUES ('prompt10_sync_v10', '1', datetime('now'))
         ON CONFLICT(setting_key) DO UPDATE SET setting_value = '1', updated_at = datetime('now')`
      ).run();
    })();
  }
}

export function seedMinisterCorrectionsAndParallelTitles() {
  const tx = db.transaction(() => {
    // 1. Correct Ministry Leaders
    db.prepare(`
      UPDATE ministries
      SET leader_title = 'وزير العدل', leader_name = 'islaam AB'
      WHERE slug = 'ministry-justice'
    `).run();

    db.prepare(`
      UPDATE ministries
      SET leader_title = 'وزير الحرس الملكي', leader_name = ''
      WHERE slug = 'royal-guard'
    `).run();

    db.prepare(`
      UPDATE ministries
      SET leader_title = 'وزير التشغيل والوظيفة العمومية', leader_name = 'Oskar Oskar'
      WHERE slug = 'ministry-employment'
    `).run();

    // 2. Correct Key Officials & Parallel Titles
    const justiceMin = db.prepare("SELECT id FROM ministries WHERE slug = 'ministry-justice'").get() as { id: number } | undefined;
    const empMin = db.prepare("SELECT id FROM ministries WHERE slug = 'ministry-employment'").get() as { id: number } | undefined;

    // islaam AB (668990) -> Ministry of Justice, Rank 26 (وزير دولة), Parallel title: وزير العدل
    if (justiceMin) {
      db.prepare(`
        UPDATE users
        SET ministry_id = ?, rank_level = 26, title = 'وزير دولة', parallel_title = 'وزير العدل',
            role = 'minister', status = 'active', is_preassigned = 1, ministry_verified = 'approved'
        WHERE game_id = '668990'
      `).run(justiceMin.id);
    }

    // Oskar Oskar (101567) -> Ministry of Employment, Rank 26 (وزير دولة), Parallel title: وزير التشغيل
    if (empMin) {
      db.prepare(`
        UPDATE users
        SET ministry_id = ?, rank_level = 26, title = 'وزير دولة', parallel_title = 'وزير التشغيل',
            role = 'minister', status = 'active', is_preassigned = 1, ministry_verified = 'approved'
        WHERE game_id = '101567'
      `).run(empMin.id);
    }

    // Nasser Nasfar (311302) -> Parallel title: وسيط المملكة
    db.prepare(`
      UPDATE users
      SET parallel_title = 'وسيط المملكة'
      WHERE game_id = '311302'
    `).run();

    // Moutaki TOPO (352861) -> Parallel title: ملك الدولة — قائد منظمة الحكومة
    db.prepare(`
      UPDATE users
      SET parallel_title = 'ملك الدولة — قائد منظمة الحكومة'
      WHERE game_id = '352861'
    `).run();

    // MarcoVito AQ (41640) -> Parallel title: رئيس الحكومة
    db.prepare(`
      UPDATE users
      SET parallel_title = 'رئيس الحكومة'
      WHERE game_id = '41640'
    `).run();

    // Logia Moon (661) -> Parallel title: نائب رئيس الحكومة
    db.prepare(`
      UPDATE users
      SET parallel_title = 'نائب رئيس الحكومة'
      WHERE game_id = '661'
    `).run();

    // Advisors (English names only)
    db.prepare(`
      UPDATE ministries
      SET leader_title = 'مستشار الملك', leader_name = 'SaulGoodman FakhIR · Rifi Boss'
      WHERE slug = 'king-advisor'
    `).run();

    db.prepare(`
      UPDATE users
      SET full_name = 'SaulGoodman FakhIR'
      WHERE game_id = '355483'
    `).run();

    db.prepare(`
      UPDATE users
      SET parallel_title = 'مستشار الملك'
      WHERE game_id IN ('355483', '403056')
    `).run();

    // Fill in default parallel_title for all other users where empty
    db.prepare(`
      UPDATE users
      SET parallel_title = title
      WHERE parallel_title IS NULL OR parallel_title = ''
    `).run();

    // Fill in default approval_status
    db.prepare(`
      UPDATE users
      SET approval_status = 'موافق عليه'
      WHERE approval_status IS NULL OR approval_status = ''
    `).run();
  });
  tx();
}

