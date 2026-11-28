import Database from 'better-sqlite3';
import fs from 'fs';
import path from 'path';

const dataDir = path.resolve(process.cwd(), 'data');
if (!fs.existsSync(dataDir)) {
  fs.mkdirSync(dataDir, { recursive: true });
}

export const lawsPdfDir = path.join(dataDir, 'laws_pdfs');
if (!fs.existsSync(lawsPdfDir)) {
  fs.mkdirSync(lawsPdfDir, { recursive: true });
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
    'رئاسة الحكومة والمجلس الحكومي التنفيذي — الدخول لرئيس الحكومة ونائبه ووزراء الدولة ووسيط المملكة للمراقبة والوساطة.',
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
    'وزارة الثقافة والإعلام والتواصل',
    'service',
    'وزير الثقافة والإعلام والتواصل',
    'رعاية الأنشطة الثقافية والفعاليات المدنية والتواصل المؤسسي — الدخول لوزير الثقافة والإعلام وموظفي الوزارة فقط.',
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
    'مؤسسة مستقلة في التسيير والوساطة الإدارية وتلقي التظلمات والمصادقة القانونية على الجمعيات — الدخول لوسيط المملكة وموظفي المؤسسة فقط.',
    1,
    9,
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
      reason TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'pending' CHECK(status IN ('pending', 'approved', 'rejected')),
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

  ensureColumn('decrees', 'is_royal', 'INTEGER NOT NULL DEFAULT 0');
  ensureColumn('decrees', 'is_valid', 'INTEGER NOT NULL DEFAULT 1');
  ensureColumn('decrees', 'target_game_id', "TEXT DEFAULT ''");
  ensureColumn('decrees', 'new_rank', 'INTEGER');
  ensureColumn('decrees', 'new_title', "TEXT DEFAULT ''");

  ensureColumn('laws', 'review_stage', "TEXT NOT NULL DEFAULT 'مصادق عليه'");
  ensureColumn('laws', 'reviewer_note', "TEXT DEFAULT ''");
  ensureColumn('laws', 'pdf_filename', "TEXT DEFAULT ''");
  ensureColumn('laws', 'pdf_stored_name', "TEXT DEFAULT ''");

  ensureColumn('associations', 'pm_approved_at', 'TEXT');
  ensureColumn('associations', 'advisor_reviewed_at', 'TEXT');

  ensureColumn('suggestions', 'is_anonymous', 'INTEGER NOT NULL DEFAULT 0');
  ensureColumn('suggestions', 'pseudonym', "TEXT DEFAULT ''");
  ensureColumn('suggestions', 'routed_portal', "TEXT DEFAULT 'ombudsman'");

  seedCoreStructureAndNinePortals();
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

      db.prepare("UPDATE ministries SET leader_name = 'SaulGoodman FakhiR · Rifi Boss' WHERE slug = 'king-advisor'").run();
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

      upsertAdvisor.run('355483', 'SaulGoodman FakhiR', advisorMinId);
      upsertAdvisor.run('403056', 'Rifi Boss', advisorMinId);

      db.prepare(
        `INSERT INTO system_settings (setting_key, setting_value, updated_at)
         VALUES ('official_leaders_seed_v2', '1', datetime('now'))
         ON CONFLICT(setting_key) DO UPDATE SET setting_value = '1', updated_at = datetime('now')`
      ).run();
    });
    tx();
  }
}
