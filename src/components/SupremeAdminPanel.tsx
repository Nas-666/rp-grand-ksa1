import { useCallback, useEffect, useState, type ChangeEvent, type FormEvent } from 'react';
import {
  Activity,
  Award,
  BookOpen,
  Building2,
  CheckCircle2,
  Clock,
  Database,
  DatabaseBackup,
  Download,
  FileSpreadsheet,
  FileText,
  LockOpen,
  Megaphone,
  Plus,
  Scale,
  Settings2,
  Sliders,
  Trash2,
  Upload,
  UserPlus,
  Users,
  XCircle,
} from 'lucide-react';
import { apiRequest, getAuthToken } from '../api.ts';
import {
  type Association,
  type AuditLogEntry,
  type AuthUser,
  type CitizenDocumentRequest,
  type CitizenRecord,
  type DailyUpdateItem,
  type Decree,
  type EmployeeArchiveRecord,
  type GovRank,
  type Law,
  type Ministry,
  OFFICIAL_LAW_CATEGORIES,
  type Suggestion,
  type UserRole,
  formatDateAr,
  getRoleLabel,
  isEnglishFullName,
  isUserOnline,
  isValidNumericGameId,
  resolveRankName,
} from '../types.ts';
import { ExportMenu } from './ExportMenu.tsx';
import { AssociationAdminCard, OmbudsmanItemCard } from './MinisterWorkspace.tsx';

interface SupremeAdminPanelProps {
  ministries: Ministry[];
  ranks: GovRank[];
  decrees: Decree[];
  onRefreshPublic: () => void;
}

type ExportTableKey =
  | 'users'
  | 'gov_ranks'
  | 'ministries'
  | 'decrees'
  | 'laws'
  | 'associations'
  | 'suggestions'
  | 'market_products'
  | 'merchants'
  | 'ministry_verification_requests'
  | 'ministry_join_requests'
  | 'audit_logs';

function parseCsvText(raw: string): Array<Record<string, string>> {
  const clean = raw.replace(/^\uFEFF/, '').trim();
  if (!clean) return [];
  const firstLine = clean.split(/\r?\n/)[0] || '';
  const delimiter = firstLine.includes('\t') ? '\t' : firstLine.includes(';') && !firstLine.includes(',') ? ';' : ',';
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = '';
  let inQuotes = false;

  for (let i = 0; i < clean.length; i++) {
    const ch = clean[i];
    const next = clean[i + 1];
    if (inQuotes) {
      if (ch === '"' && next === '"') {
        cell += '"';
        i++;
      } else if (ch === '"') {
        inQuotes = false;
      } else {
        cell += ch;
      }
    } else if (ch === '"') {
      inQuotes = true;
    } else if (ch === delimiter) {
      row.push(cell.trim());
      cell = '';
    } else if (ch === '\n' || (ch === '\r' && next === '\n')) {
      if (ch === '\r') i++;
      row.push(cell.trim());
      if (row.some((c) => c !== '')) rows.push(row);
      row = [];
      cell = '';
    } else if (ch !== '\r') {
      cell += ch;
    }
  }
  row.push(cell.trim());
  if (row.some((c) => c !== '')) rows.push(row);

  if (rows.length < 2) return [];
  const headers = rows[0].map((h) => h.trim());
  return rows.slice(1).map((r) => {
    const obj: Record<string, string> = {};
    headers.forEach((h, idx) => {
      if (h) obj[h] = (r[idx] ?? '').trim();
    });
    return obj;
  });
}

function deriveClientRoleFromRank(rankLevel: number, currentRole: UserRole): UserRole {
  if (currentRole === 'admin_game' || currentRole === 'merchant' || currentRole === 'supreme_admin') {
    return currentRole;
  }
  if (rankLevel === 3) return 'trainee';
  if (rankLevel >= 25 || rankLevel === 23 || rankLevel === 21) return 'minister';
  return 'employee';
}

export function SupremeAdminPanel({
  ministries,
  ranks,
  decrees,
  onRefreshPublic,
}: SupremeAdminPanelProps) {
  const [tab, setTab] = useState<
    | 'users'
    | 'tables'
    | 'daily_archive'
    | 'ranks'
    | 'entities'
    | 'decrees'
    | 'laws'
    | 'petitions'
    | 'audit'
    | 'settings'
  >('users');

  const [users, setUsers] = useState<AuthUser[]>([]);
  const [laws, setLaws] = useState<Law[]>([]);
  const [lawReviewNotes, setLawReviewNotes] = useState<Record<number, string>>({});
  const [pendingUpdates, setPendingUpdates] = useState<DailyUpdateItem[]>([]);
  const [citizens, setCitizens] = useState<CitizenRecord[]>([]);
  const [employeeArchive, setEmployeeArchive] = useState<EmployeeArchiveRecord[]>([]);
  const [citizenDocs, setCitizenDocs] = useState<CitizenDocumentRequest[]>([]);
  const [applyingMidnight, setApplyingMidnight] = useState(false);
  const [associations, setAssociations] = useState<Association[]>([]);
  const [suggestions, setSuggestions] = useState<Suggestion[]>([]);
  const [auditLogs, setAuditLogs] = useState<AuditLogEntry[]>([]);
  const [allTables, setAllTables] = useState<Record<string, Array<Record<string, unknown>>>>({});
  const [activeTableKey, setActiveTableKey] = useState<ExportTableKey>('users');
  const [importTargetTable, setImportTargetTable] = useState<'users' | 'gov_ranks' | 'market_products'>('users');
  const [importRowsPreview, setImportRowsPreview] = useState<Array<Record<string, string>>>([]);
  const [importFileName, setImportFileName] = useState('');
  const [importPasteText, setImportPasteText] = useState('');

  const [settings, setSettings] = useState({
    king_advisor_unlocked: true,
    discord_webhook_url: '',
    portal_banner_title: '',
    hero_building_image: '',
  });

  const [loading, setLoading] = useState(true);
  const [notice, setNotice] = useState('');
  const [error, setError] = useState('');
  const [userSearch, setUserSearch] = useState('');

  const [rankDrafts, setRankDrafts] = useState<Record<number, string>>({});

  const [newUserForm, setNewUserForm] = useState({
    game_id: '',
    full_name: '',
    role: 'employee' as UserRole,
    rank_level: 7,
    title: 'موظف حكومي',
    ministry_id: '',
    password: '',
    is_preassigned: true,
    syncMode: 'by_rank' as 'by_rank' | 'by_title',
  });

  const [decreeForm, setDecreeForm] = useState({
    title: '',
    category: 'مرسوم' as Decree['category'],
    issuing_authority: 'الديوان الملكي ورئاسة الحكومة',
    summary: '',
    content: '',
    is_urgent: false,
    is_royal: false,
  });

  const [lawForm, setLawForm] = useState({
    code_number: '',
    title: '',
    category: OFFICIAL_LAW_CATEGORIES[0] as string,
    version: '1.0',
    published_at: new Date().toISOString().slice(0, 10),
    summary: '',
    content: '',
    review_stage: 'مصادق عليه' as 'مسودة' | 'قيد المراجعة' | 'مصادق عليه',
    pdfBase64: '',
    pdfFilename: '',
  });

  const [newMinForm, setNewMinForm] = useState({
    name: '',
    slug: '',
    category: 'service' as Ministry['category'],
    leader_title: 'وزير',
    leader_name: '',
    description: '',
    icon_url: '',
    accepting_trainees: true,
  });

  const [newReqType, setNewReqType] = useState({
    label: '',
    target_portal: 'ombudsman',
    description: '',
  });

  const loadAdminData = useCallback(async () => {
    setLoading(true);
    try {
      const [uRes, lRes, aRes, sRes, tRes, stRes, archRes] = await Promise.all([
        apiRequest<{ users: AuthUser[] }>('/api/supreme/users'),
        apiRequest<{ laws: Law[] }>('/api/supreme/laws'),
        apiRequest<{ associations: Association[] }>('/api/admin/associations'),
        apiRequest<{ suggestions: Suggestion[] }>('/api/admin/suggestions'),
        apiRequest<Record<string, Array<Record<string, unknown>>>>('/api/supreme/all-tables'),
        apiRequest<{
          king_advisor_unlocked: boolean;
          discord_webhook_url: string;
          portal_banner_title: string;
          hero_building_image?: string;
        }>('/api/supreme/settings'),
        apiRequest<{
          pendingUpdates: DailyUpdateItem[];
          citizens: CitizenRecord[];
          archive: EmployeeArchiveRecord[];
          citizenDocumentRequests: CitizenDocumentRequest[];
        }>('/api/admin/daily-archive').catch(() => null),
      ]);
      setUsers(uRes.users || []);
      setLaws(lRes.laws || []);
      setAssociations(aRes.associations || []);
      setSuggestions(sRes.suggestions || []);
      setAllTables(tRes || {});
      setAuditLogs((tRes?.audit_logs as unknown as AuditLogEntry[]) || []);
      setSettings({
        king_advisor_unlocked: stRes.king_advisor_unlocked,
        discord_webhook_url: stRes.discord_webhook_url || '',
        portal_banner_title: stRes.portal_banner_title || '',
        hero_building_image: stRes.hero_building_image || '',
      });
      if (archRes) {
        setPendingUpdates(archRes.pendingUpdates || []);
        setCitizens(archRes.citizens || []);
        setEmployeeArchive(archRes.archive || []);
        setCitizenDocs(archRes.citizenDocumentRequests || []);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'تعذر تحميل بيانات لوحة Super Admin.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadAdminData();
  }, [loadAdminData]);

  useEffect(() => {
    const map: Record<number, string> = {};
    for (const r of ranks) {
      map[r.rank_number] = r.rank_name;
    }
    setRankDrafts(map);
  }, [ranks]);

  const triggerAuthenticatedDownload = async (url: string, fallbackName: string) => {
    setError('');
    try {
      const token = getAuthToken();
      const res = await fetch(url, {
        headers: token ? { Authorization: `Bearer ${token}` } : {},
      });
      if (!res.ok) {
        throw new Error('تعذر تحميل الملف المطلوب.');
      }
      const blob = await res.blob();
      const disp = res.headers.get('content-disposition') || '';
      const match = /filename="([^"]+)"/.exec(disp);
      const fileName = match?.[1] || fallbackName;
      const objUrl = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = objUrl;
      a.download = fileName;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(objUrl);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'تعذر التصدير.');
    }
  };

  const handleAddUser = async (e: FormEvent) => {
    e.preventDefault();
    setError('');
    setNotice('');
    if (!isValidNumericGameId(newUserForm.game_id)) {
      setError('رقم الهوية (Game ID) يجب أن يكون أرقاماً صحيحة فقط بدون حروف أو أصفار بادئة.');
      return;
    }
    if (!isEnglishFullName(newUserForm.full_name)) {
      setError('يجب كتابة اسم الموظف بالإنجليزية بصيغة FirstName LastName مثال: Nasser NasFar');
      return;
    }
    try {
      await apiRequest('/api/supreme/users', {
        method: 'POST',
        body: JSON.stringify({
          ...newUserForm,
          full_name: newUserForm.full_name.trim(),
          ministry_id: newUserForm.ministry_id ? Number(newUserForm.ministry_id) : null,
        }),
      });
      setNewUserForm({
        game_id: '',
        full_name: '',
        role: 'employee',
        rank_level: 7,
        title: 'موظف حكومي',
        ministry_id: '',
        password: '',
        is_preassigned: true,
        syncMode: 'by_rank',
      });
      setNotice('تمت إضافة الموظف إلى السجل الحكومي بنجاح.');
      await loadAdminData();
      onRefreshPublic();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'تعذر إضافة الموظف.');
    }
  };

  const handleDeleteUser = async (u: AuthUser) => {
    setError('');
    setNotice('');
    try {
      await apiRequest(`/api/supreme/users/${u.id}`, { method: 'DELETE' });
      setNotice(`تم فصل الموظف ${u.full_name} وأرشفته وتحويل ملفه إلى قاعدة المواطنين بنجاح.`);
      await loadAdminData();
      onRefreshPublic();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'تعذر فصل الموظف.');
    }
  };

  const handleSaveRank = async (rankNumber: number) => {
    setError('');
    setNotice('');
    try {
      await apiRequest(`/api/supreme/ranks/${rankNumber}`, {
        method: 'PUT',
        body: JSON.stringify({ rank_name: rankDrafts[rankNumber] }),
      });
      setNotice(`تم تحديث الرتبة (${rankNumber}) في كل الموقع فوراً.`);
      onRefreshPublic();
      await loadAdminData();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'تعذر تحديث الرتبة.');
    }
  };

  const handleUpdateUser = async (userId: number, updates: Record<string, unknown>) => {
    setError('');
    setNotice('');
    if (typeof updates.full_name === 'string' && !isEnglishFullName(updates.full_name)) {
      setError('يجب كتابة اسم الموظف بالإنجليزية بصيغة FirstName LastName مثال: Nasser NasFar');
      return;
    }
    try {
      await apiRequest(`/api/supreme/users/${userId}`, {
        method: 'PATCH',
        body: JSON.stringify(updates),
      });
      setNotice('تم حفظ التغييرات وتحديث الصلاحيات والرتبة فوراً.');
      await loadAdminData();
      onRefreshPublic();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'تعذر تحديث المستخدم.');
    }
  };

  const handleCreateDecree = async (e: FormEvent) => {
    e.preventDefault();
    setError('');
    setNotice('');
    try {
      await apiRequest('/api/supreme/decrees', {
        method: 'POST',
        body: JSON.stringify(decreeForm),
      });
      setDecreeForm({
        title: '',
        category: 'مرسوم',
        issuing_authority: 'الديوان الملكي ورئاسة الحكومة',
        summary: '',
        content: '',
        is_urgent: false,
        is_royal: false,
      });
      setNotice('تم نشر القرار في البوابة العامة.');
      await loadAdminData();
      onRefreshPublic();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'تعذر نشر القرار.');
    }
  };

  const handleLawPdfFile = (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (file.type !== 'application/pdf' && !file.name.toLowerCase().endsWith('.pdf')) {
      setError('يرجى اختيار ملف بصيغة PDF فقط.');
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      const result = typeof reader.result === 'string' ? reader.result : '';
      setLawForm((prev) => ({
        ...prev,
        pdfBase64: result,
        pdfFilename: file.name,
      }));
    };
    reader.readAsDataURL(file);
  };

  const handleCreateLaw = async (e: FormEvent) => {
    e.preventDefault();
    setError('');
    setNotice('');
    try {
      await apiRequest('/api/supreme/laws', {
        method: 'POST',
        body: JSON.stringify(lawForm),
      });
      setLawForm({
        code_number: '',
        title: '',
        category: OFFICIAL_LAW_CATEGORIES[0],
        version: '1.0',
        published_at: new Date().toISOString().slice(0, 10),
        summary: '',
        content: '',
        review_stage: 'مصادق عليه',
        pdfBase64: '',
        pdfFilename: '',
      });
      setNotice('تم رفع ونشر القانون الرسمي في المكتبة التشريعية.');
      await loadAdminData();
      onRefreshPublic();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'تعذر إضافة القانون.');
    }
  };

  const handleCreateMinistry = async (e: FormEvent) => {
    e.preventDefault();
    setError('');
    setNotice('');
    if (newMinForm.leader_name.trim() && !isEnglishFullName(newMinForm.leader_name)) {
      setError('اسم المسؤول يجب أن يكون بالإنجليزية بصيغة FirstName LastName مثال: Nasser NasFar');
      return;
    }
    try {
      await apiRequest('/api/supreme/ministries', {
        method: 'POST',
        body: JSON.stringify(newMinForm),
      });
      setNewMinForm({
        name: '',
        slug: '',
        category: 'service',
        leader_title: 'وزير',
        leader_name: '',
        description: '',
        icon_url: '',
        accepting_trainees: true,
      });
      setNotice('تم إنشاء الوزارة وبوابتها واختبار القبول تلقائياً.');
      await loadAdminData();
      onRefreshPublic();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'تعذر إنشاء الوزارة.');
    }
  };

  const handleSaveSettings = async (e: FormEvent) => {
    e.preventDefault();
    setError('');
    setNotice('');
    try {
      await apiRequest('/api/supreme/settings', {
        method: 'PUT',
        body: JSON.stringify(settings),
      });
      setNotice('تم حفظ إعدادات المنظومة بنجاح.');
      onRefreshPublic();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'تعذر حفظ الإعدادات.');
    }
  };

  const handleImportCsvFile = (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setImportFileName(file.name);
    const reader = new FileReader();
    reader.onload = () => {
      const text = typeof reader.result === 'string' ? reader.result : '';
      const parsed = parseCsvText(text);
      setImportRowsPreview(parsed);
    };
    reader.readAsText(file, 'utf-8');
  };

  const handleExecuteImport = async () => {
    if (!importRowsPreview.length) return;
    setError('');
    setNotice('');
    try {
      const res = await apiRequest<{ processed: number; skippedCount: number }>(
        '/api/supreme/import-csv',
        {
          method: 'POST',
          body: JSON.stringify({ table: importTargetTable, rows: importRowsPreview }),
        }
      );
      setNotice(
        `تم استيراد ${res.processed} صف بنجاح${res.skippedCount ? ` (تم تخطي ${res.skippedCount} صف)` : ''}.`
      );
      setImportRowsPreview([]);
      setImportFileName('');
      await loadAdminData();
      onRefreshPublic();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'فشل استيراد الملف.');
    }
  };

  const filteredUsers = users.filter((u) => {
    const q = userSearch.trim().toLowerCase();
    if (!q) return true;
    const rankName = resolveRankName(u.rank_level, ranks, u.rank_name).toLowerCase();
    return (
      u.full_name.toLowerCase().includes(q) ||
      u.game_id.toLowerCase().includes(q) ||
      u.title.toLowerCase().includes(q) ||
      ((u as { display_title?: string }).display_title || '').toLowerCase().includes(q) ||
      rankName.includes(q) ||
      String(u.rank_level) === q
    );
  });

  const exportTableMeta: Array<{ key: ExportTableKey; label: string }> = [
    { key: 'users', label: 'الموظفون والحسابات' },
    { key: 'gov_ranks', label: 'الرتب الحكومية (1–30)' },
    { key: 'ministries', label: 'الوزارات والمؤسسات' },
    { key: 'ministry_verification_requests', label: 'تحقق ارتباط الوزارات' },
    { key: 'ministry_join_requests', label: 'طلبات الانضمام للوزارات' },
    { key: 'decrees', label: 'القرارات والمراسيم' },
    { key: 'laws', label: 'القوانين التشريعية' },
    { key: 'associations', label: 'الجمعيات المدنية' },
    { key: 'suggestions', label: 'التظلمات والمقترحات' },
    { key: 'market_products', label: 'أسعار السوق' },
    { key: 'merchants', label: 'التجار' },
    { key: 'audit_logs', label: 'سجل التدقيق' },
  ];

  const activeTableRows = allTables[activeTableKey] || [];
  const activeTableCols = activeTableRows.length > 0 ? Object.keys(activeTableRows[0]) : [];

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <p className="text-xs font-semibold text-[#D4AF37]">القيادة العليا السرية — Super Admin</p>
          <h2 className="font-display text-2xl font-bold text-neutral-50">
            لوحة التحكم الشاملة وإدارة قاعدة البيانات
          </h2>
        </div>
        <button
          type="button"
          onClick={() =>
            triggerAuthenticatedDownload(
              '/api/supreme/backup',
              `rp-grand-ksa1-backup-${new Date().toISOString().slice(0, 10)}.json`
            )
          }
          className="inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold text-[#D4AF37] border border-[#D4AF37]/40 hover:bg-[#D4AF37]/10 rounded-lg cursor-pointer"
        >
          <DatabaseBackup className="h-4 w-4" />
          <span>نسخة احتياطية JSON</span>
        </button>
      </div>

      {/* Navigation Tabs */}
      <div className="flex flex-wrap items-center gap-1 p-1 rounded-lg bg-[#120D1A] border border-[#2D1F45]">
        {(
          [
            ['users', `الموظفون والصلاحيات (${users.length})`],
            ['tables', 'كل الجداول / Excel & CSV'],
            ['daily_archive', `التحديث اليومي والأرشيف (${pendingUpdates.length})`],
            ['ranks', 'الرتب (1–30)'],
            ['entities', `الوزارات والمحتوى (${ministries.length})`],
            ['decrees', `المراسيم والقرارات (${decrees.length})`],
            ['laws', `القوانين ومراجعتها (${laws.length})`],
            ['petitions', 'الجمعيات والتظلمات'],
            ['audit', `سجل الأنشطة (${auditLogs.length})`],
            ['settings', 'الإعدادات'],
          ] as const
        ).map(([key, label]) => (
          <button
            key={key}
            type="button"
            onClick={() => setTab(key)}
            className={`px-3 py-2 text-xs font-semibold rounded-md transition-colors cursor-pointer ${
              tab === key
                ? 'bg-[#6D28D9] text-white border border-[#D4AF37]/45'
                : 'text-neutral-300 hover:text-neutral-100 hover:bg-[#1A1128]'
            }`}
          >
            {label}
          </button>
        ))}
      </div>

      {error && (
        <div className="rounded-lg border border-red-500/30 bg-red-950/30 px-4 py-3 text-xs text-red-300">
          {error}
        </div>
      )}
      {notice && (
        <div className="rounded-lg border border-emerald-500/30 bg-emerald-950/30 px-4 py-3 text-xs text-emerald-300">
          {notice}
        </div>
      )}

      {/* TAB 1: USERS & RBAC (ADD, DELETE, PROMOTE, RESIGN, PERMISSIONS) */}
      {tab === 'users' && (
        <div className="space-y-6">
          <form
            onSubmit={handleAddUser}
            className="rounded-xl border border-[#6D28D9]/45 bg-[#120D1A] p-6 space-y-4 text-xs"
          >
            <div className="flex items-center gap-2 pb-3 border-b border-[#2D1F45]">
              <UserPlus className="h-4 w-4 text-[#D4AF37]" />
              <h3 className="font-display text-base font-bold text-neutral-50">
                إضافة موظف حكومي مباشرة (الاسم بالإنجليزية FirstName LastName)
              </h3>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-6 gap-3">
              <input
                type="text"
                required
                placeholder="Game ID"
                value={newUserForm.game_id}
                onChange={(e) => setNewUserForm({ ...newUserForm, game_id: e.target.value })}
                className="rounded border border-[#2D1F45] bg-[#060508] px-3 py-2 font-mono text-neutral-100 focus:border-[#7C3AED] focus:outline-none"
              />
              <input
                type="text"
                required
                dir="ltr"
                placeholder="Nasser NasFar"
                value={newUserForm.full_name}
                onChange={(e) => setNewUserForm({ ...newUserForm, full_name: e.target.value })}
                className="rounded border border-[#2D1F45] bg-[#060508] px-3 py-2 text-neutral-100 focus:border-[#7C3AED] focus:outline-none"
              />
              <select
                value={newUserForm.role}
                onChange={(e) => setNewUserForm({ ...newUserForm, role: e.target.value as UserRole })}
                className="rounded border border-[#2D1F45] bg-[#060508] px-3 py-2 text-neutral-100 focus:border-[#7C3AED] focus:outline-none"
              >
                <option value="employee">موظف حكومي</option>
                <option value="minister">وزير / مدير مؤسسة</option>
                <option value="trainee">متدرب حكومي</option>
                <option value="admin_game">إدارة المراقبة (Game Admin)</option>
                <option value="merchant">تاجر معتمد</option>
                <option value="supreme_admin">Super Admin</option>
              </select>
              <select
                value={newUserForm.rank_level}
                onChange={(e) => {
                  const nextRank = Number(e.target.value);
                  setNewUserForm({
                    ...newUserForm,
                    rank_level: nextRank,
                    title: resolveRankName(nextRank, ranks),
                    role: deriveClientRoleFromRank(nextRank, newUserForm.role),
                    syncMode: 'by_rank',
                  });
                }}
                className="rounded border border-[#2D1F45] bg-[#060508] px-3 py-2 text-neutral-100 focus:border-[#7C3AED] focus:outline-none"
              >
                {ranks.map((r) => (
                  <option key={r.rank_number} value={r.rank_number}>
                    {r.rank_number} — {r.rank_name}
                  </option>
                ))}
              </select>
              <select
                value={newUserForm.ministry_id}
                onChange={(e) => setNewUserForm({ ...newUserForm, ministry_id: e.target.value })}
                className="rounded border border-[#2D1F45] bg-[#060508] px-3 py-2 text-neutral-100 focus:border-[#7C3AED] focus:outline-none"
              >
                <option value="">غير محدد (للتوزيع)</option>
                {ministries.map((m) => (
                  <option key={m.id} value={m.id}>
                    {m.name}
                  </option>
                ))}
              </select>
              <>
                <input
                  type="text"
                  list="supreme-new-user-titles"
                  placeholder="المنصب الوظيفي (مرتبط بالرتبة)"
                  value={newUserForm.title}
                  onChange={(e) => {
                    const nextTitle = e.target.value;
                    const trimmed = nextTitle.trim();
                    const matched = ranks.find((r) => r.rank_name.trim() === trimmed);
                    const matchedRank = matched
                      ? matched.rank_number
                      : trimmed === 'وزير الدولة'
                      ? 26
                      : newUserForm.rank_level;
                    const didMatch = Boolean(matched) || trimmed === 'وزير الدولة';
                    setNewUserForm({
                      ...newUserForm,
                      title: nextTitle,
                      rank_level: matchedRank,
                      role: didMatch
                        ? deriveClientRoleFromRank(matchedRank, newUserForm.role)
                        : newUserForm.role,
                      syncMode: didMatch ? 'by_title' : newUserForm.syncMode,
                    });
                  }}
                  className="rounded border border-[#2D1F45] bg-[#060508] px-3 py-2 text-neutral-100 focus:border-[#7C3AED] focus:outline-none"
                />
                <datalist id="supreme-new-user-titles">
                  {ranks.map((r) => (
                    <option key={r.rank_number} value={r.rank_name} />
                  ))}
                  <option value="وزير الدولة" />
                </datalist>
              </>
            </div>
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex flex-wrap items-center gap-4">
                <input
                  type="password"
                  minLength={6}
                  placeholder="كلمة مرور مباشرة (اختياري — 6 أحرف فأكثر)"
                  value={newUserForm.password}
                  onChange={(e) => setNewUserForm({ ...newUserForm, password: e.target.value })}
                  className="w-full sm:w-80 rounded border border-[#2D1F45] bg-[#060508] px-3 py-2 text-neutral-100 focus:border-[#7C3AED] focus:outline-none"
                />
                <label className="inline-flex items-center gap-2 text-neutral-200 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={newUserForm.is_preassigned}
                    onChange={(e) =>
                      setNewUserForm({ ...newUserForm, is_preassigned: e.target.checked })
                    }
                    className="accent-[#6D28D9]"
                  />
                  <span>تعيين مسبق مباشر (يدخل لبوابته فوراً بدون انتظار موافقة)</span>
                </label>
              </div>
              <button
                type="submit"
                className="inline-flex items-center gap-1.5 px-5 py-2 font-bold text-white bg-[#6D28D9] hover:bg-[#7C3AED] border border-[#D4AF37]/45 rounded-lg cursor-pointer"
              >
                <Plus className="h-3.5 w-3.5" />
                <span>إضافة الموظف</span>
              </button>
            </div>
          </form>

          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="flex items-center gap-2 text-sm font-bold text-neutral-100">
              <Users className="h-4 w-4 text-[#D4AF37]" />
              <span>تعديل، ترقية، استقالة، منح/سحب صلاحية، أو حذف ({filteredUsers.length})</span>
            </div>
            <input
              type="text"
              value={userSearch}
              onChange={(e) => setUserSearch(e.target.value)}
              placeholder="بحث بالاسم، Game ID، الرتبة، أو المنصب..."
              className="w-72 rounded-lg border border-[#2D1F45] bg-[#120D1A] px-3 py-2 text-xs text-neutral-100 focus:border-[#7C3AED] focus:outline-none"
            />
          </div>

          {loading ? (
            <p className="text-xs text-neutral-400">جاري التحميل...</p>
          ) : filteredUsers.length === 0 ? (
            <p className="text-xs text-neutral-400">لا يوجد موظفون مطابقون.</p>
          ) : (
            <div className="space-y-4">
              {filteredUsers.map((u) => (
                <UserEditorRow
                  key={u.id}
                  user={u}
                  ministries={ministries}
                  ranks={ranks}
                  onSave={handleUpdateUser}
                  onDelete={() => handleDeleteUser(u)}
                />
              ))}
            </div>
          )}
        </div>
      )}

      {/* TAB 2: ALL TABLES + EXCEL / CSV EXPORT & IMPORT */}
      {tab === 'tables' && (
        <div className="space-y-6">
          {/* Import CSV / Excel Sheet */}
          <div className="rounded-xl border border-[#6D28D9]/45 bg-[#120D1A] p-6 space-y-4 text-xs">
            <div className="flex items-center gap-2 pb-3 border-b border-[#2D1F45]">
              <Upload className="h-4 w-4 text-[#D4AF37]" />
              <h3 className="font-display text-base font-bold text-neutral-50">
                استيراد بيانات جماعية من ملف CSV / Excel (.csv UTF-8)
              </h3>
            </div>
            <div className="flex flex-wrap items-center gap-3">
              <select
                value={importTargetTable}
                onChange={(e) =>
                  setImportTargetTable(
                    e.target.value as 'users' | 'gov_ranks' | 'market_products'
                  )
                }
                className="rounded border border-[#2D1F45] bg-[#060508] px-3 py-2 text-neutral-100 focus:border-[#7C3AED] focus:outline-none"
              >
                <option value="users">الموظفون (game_id, full_name, role, rank_level, title, ministry_slug)</option>
                <option value="gov_ranks">الرتب الحكومية (rank_number, rank_name)</option>
                <option value="market_products">منتجات السوق (category_name, name, supplier_buy_price, min_sell_price, max_sell_price)</option>
              </select>

              <label className="inline-flex items-center gap-2 px-4 py-2 rounded-lg border border-[#2D1F45] bg-[#060508] text-neutral-200 hover:border-[#D4AF37] cursor-pointer">
                <FileSpreadsheet className="h-4 w-4 text-[#D4AF37]" />
                <span>{importFileName || 'اختيار ملف CSV...'}</span>
                <input type="file" accept=".csv,text/csv" onChange={handleImportCsvFile} className="hidden" />
              </label>

              {importRowsPreview.length > 0 && (
                <button
                  type="button"
                  onClick={handleExecuteImport}
                  className="px-4 py-2 font-bold text-white bg-[#6D28D9] hover:bg-[#7C3AED] border border-[#D4AF37]/45 rounded-lg cursor-pointer"
                >
                  تنفيذ الاستيراد ({importRowsPreview.length} صف)
                </button>
              )}
            </div>
            <textarea
              rows={3}
              dir="ltr"
              placeholder={'أو الصق صفوف الجدول هنا (CSV أو Excel Tab):\ngame_id,full_name,rank_level,title,ministry_slug\n...'}
              value={importPasteText}
              onChange={(e) => {
                const val = e.target.value;
                setImportPasteText(val);
                setImportRowsPreview(parseCsvText(val));
              }}
              className="w-full rounded-lg border border-[#2D1F45] bg-[#060508] px-3 py-2 text-xs font-mono text-neutral-200 focus:border-[#7C3AED] focus:outline-none"
            />
            <p className="text-neutral-400">
              تنبيه: عند استيراد الموظفين يجب أن يكون العمود full_name بالإنجليزية فقط بصيغة FirstName LastName مثال: Nasser NasFar.
            </p>
          </div>

          {/* All Tables Viewer + Export */}
          <div className="rounded-xl border border-[#2D1F45] bg-[#120D1A] p-6 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-4 pb-3 border-b border-[#2D1F45]">
              <div className="flex items-center gap-2">
                <Database className="h-4 w-4 text-[#D4AF37]" />
                <h3 className="font-display text-base font-bold text-neutral-50">
                  جداول قاعدة البيانات المركزية ({activeTableRows.length} سجل)
                </h3>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() =>
                    triggerAuthenticatedDownload(
                      `/api/supreme/export/${activeTableKey}?format=excel`,
                      `ksa1-${activeTableKey}.xls`
                    )
                  }
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-bold text-white bg-[#6D28D9] hover:bg-[#7C3AED] border border-[#D4AF37]/45 rounded-lg cursor-pointer"
                >
                  <FileSpreadsheet className="h-3.5 w-3.5" />
                  <span>تصدير Excel</span>
                </button>
                <button
                  type="button"
                  onClick={() =>
                    triggerAuthenticatedDownload(
                      `/api/supreme/export/${activeTableKey}?format=csv`,
                      `ksa1-${activeTableKey}.csv`
                    )
                  }
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-neutral-200 border border-[#2D1F45] bg-[#060508] hover:border-[#D4AF37] rounded-lg cursor-pointer"
                >
                  <Download className="h-3.5 w-3.5" />
                  <span>تصدير CSV</span>
                </button>
              </div>
            </div>

            <div className="flex flex-wrap gap-1.5">
              {exportTableMeta.map((t) => (
                <button
                  key={t.key}
                  type="button"
                  onClick={() => setActiveTableKey(t.key)}
                  className={`px-3 py-1.5 rounded-lg text-xs font-medium cursor-pointer ${
                    activeTableKey === t.key
                      ? 'bg-[#6D28D9] text-white border border-[#D4AF37]/45 font-bold'
                      : 'bg-[#060508] text-neutral-300 border border-[#2D1F45] hover:border-[#6D28D9]/70'
                  }`}
                >
                  {t.label} ({(allTables[t.key] || []).length})
                </button>
              ))}
            </div>

            {activeTableRows.length === 0 ? (
              <p className="py-8 text-center text-xs text-neutral-400">
                لا توجد سجلات في هذا الجدول حالياً.
              </p>
            ) : (
              <div className="overflow-x-auto rounded-lg border border-[#2D1F45] bg-[#060508]">
                <table className="w-full text-right text-xs">
                  <thead>
                    <tr className="border-b border-[#2D1F45] text-neutral-400">
                      {activeTableCols.map((c) => (
                        <th key={c} className="py-2.5 px-3 font-mono whitespace-nowrap">
                          {c}
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#2D1F45]/70">
                    {activeTableRows.map((row, idx) => (
                      <tr key={idx} className="hover:bg-[#1A1128]/50">
                        {activeTableCols.map((c) => (
                          <td
                            key={c}
                            className="py-2 px-3 text-neutral-200 max-w-[240px] truncate"
                            title={String(row[c] ?? '')}
                          >
                            {String(row[c] ?? '—')}
                          </td>
                        ))}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>
      )}

      {/* TAB 2B: 3-TABLE ARCHIVE & MIDNIGHT DAILY UPDATES */}
      {tab === 'daily_archive' && (
        <div className="space-y-6 text-xs">
          <div className="rounded-xl border border-[#D4AF37]/40 bg-[#120D1A] p-6 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3 pb-3 border-b border-[#2D1F45]">
              <div>
                <h3 className="font-display text-base font-bold text-[#E2C26D]">
                  القاعدة الثلاثية والتحديث التلقائي الساعة 12 منتصف الليل
                </h3>
                <p className="text-neutral-400">
                  الموظفون ({users.length}) · المواطنون ({citizens.length}) · أرشيف الموظفين ({employeeArchive.length}) · التحديثات المجدولة ({pendingUpdates.length})
                </p>
              </div>
              <button
                type="button"
                disabled={applyingMidnight}
                onClick={async () => {
                  setApplyingMidnight(true);
                  setError('');
                  setNotice('');
                  try {
                    const res = await apiRequest<{ appliedCount?: number }>(
                      '/api/admin/daily-updates/apply-midnight',
                      { method: 'POST' },
                    );
                    setNotice(`تم تطبيق ${res.appliedCount ?? 0} تحديث يومي وتحديث القواعد الثلاثية.`);
                    await loadAdminData();
                    onRefreshPublic();
                  } catch (err) {
                    setError(err instanceof Error ? err.message : 'تعذر تطبيق التحديثات.');
                  } finally {
                    setApplyingMidnight(false);
                  }
                }}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-[#6D28D9] hover:bg-[#7C3AED] text-white border border-[#D4AF37]/45 font-bold cursor-pointer disabled:opacity-60"
              >
                <Clock className="h-3.5 w-3.5" />
                <span>{applyingMidnight ? 'جاري التطبيق...' : 'تطبيق التحديثات الآن (محاكاة منتصف الليل)'}</span>
              </button>
            </div>

            {pendingUpdates.length === 0 ? (
              <p className="text-neutral-400">لا توجد تحديثات مجدولة بانتظار التطبيق.</p>
            ) : (
              <div className="space-y-2">
                {pendingUpdates.map((u) => (
                  <div key={u.id} className="rounded-lg border border-[#2D1F45] bg-[#060508] p-3 flex flex-wrap justify-between gap-2">
                    <span>
                      <strong dir="ltr">{u.target_full_name}</strong> (<span className="font-mono text-[#D4AF37]">{u.target_game_id}</span>) · {u.ministry_name} · {u.action_type}
                    </span>
                    <span className="text-neutral-400">{u.submitted_by_name}</span>
                  </div>
                ))}
              </div>
            )}
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            <div className="rounded-xl border border-[#2D1F45] bg-[#120D1A] p-5 space-y-3">
              <h3 className="font-display text-base font-bold text-neutral-50">
                قاعدة المواطنين ({citizens.length})
              </h3>
              <div className="overflow-x-auto max-h-72 rounded border border-[#2D1F45] bg-[#060508]">
                <table className="w-full text-right">
                  <thead>
                    <tr className="border-b border-[#2D1F45] text-neutral-400">
                      <th className="py-2 px-3">ID</th>
                      <th className="py-2 px-3">الاسم</th>
                      <th className="py-2 px-3">الانتماء</th>
                      <th className="py-2 px-3">المنظمة</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#2D1F45]/60">
                    {citizens.slice(0, 100).map((c) => (
                      <tr key={c.id}>
                        <td className="py-2 px-3 font-mono text-[#D4AF37]">{c.game_id}</td>
                        <td className="py-2 px-3 text-neutral-100" dir="ltr">{c.full_name}</td>
                        <td className="py-2 px-3 text-neutral-300">{c.affiliation_type}</td>
                        <td className="py-2 px-3 text-neutral-400">{c.organization_name}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>

            <div className="rounded-xl border border-[#2D1F45] bg-[#120D1A] p-5 space-y-3">
              <h3 className="font-display text-base font-bold text-neutral-50">
                أرشيف الموظفين ({employeeArchive.length})
              </h3>
              <div className="overflow-x-auto max-h-72 rounded border border-[#2D1F45] bg-[#060508]">
                <table className="w-full text-right">
                  <thead>
                    <tr className="border-b border-[#2D1F45] text-neutral-400">
                      <th className="py-2 px-3">ID</th>
                      <th className="py-2 px-3">الاسم</th>
                      <th className="py-2 px-3">النوع</th>
                      <th className="py-2 px-3">الوزارة</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#2D1F45]/60">
                    {employeeArchive.slice(0, 100).map((a) => (
                      <tr key={a.id}>
                        <td className="py-2 px-3 font-mono text-[#D4AF37]">{a.game_id}</td>
                        <td className="py-2 px-3 text-neutral-100" dir="ltr">{a.full_name}</td>
                        <td className="py-2 px-3 text-amber-300">{a.action_type}</td>
                        <td className="py-2 px-3 text-neutral-400">{a.ministry_name || '—'}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          </div>

          <div className="rounded-xl border border-[#2D1F45] bg-[#120D1A] p-5 space-y-3">
            <h3 className="font-display text-base font-bold text-neutral-50">
              طلبات الوثائق المدنية ({citizenDocs.length})
            </h3>
            {citizenDocs.length === 0 ? (
              <p className="text-neutral-400">لا توجد طلبات وثائق مسجلة.</p>
            ) : (
              <div className="space-y-2">
                {citizenDocs.map((doc) => (
                  <div key={doc.id} className="rounded-lg border border-[#2D1F45] bg-[#060508] p-3 flex flex-wrap items-center justify-between gap-3">
                    <div>
                      <span className="font-mono text-[#D4AF37]">{doc.tracking_code}</span> ·{' '}
                      <span className="font-bold text-neutral-100">{doc.document_type}</span> ·{' '}
                      <span dir="ltr">{doc.citizen_name} ({doc.citizen_game_id})</span>
                    </div>
                    <div className="flex items-center gap-2">
                      <span className="text-neutral-400">{doc.status}</span>
                      <button
                        type="button"
                        onClick={async () => {
                          await apiRequest(`/api/portal/citizen-documents/${doc.id}`, {
                            method: 'PATCH',
                            body: JSON.stringify({ status: 'issued', official_note: 'تم الإصدار والاعتماد' }),
                          });
                          await loadAdminData();
                        }}
                        className="px-2.5 py-1 rounded bg-emerald-600 hover:bg-emerald-500 text-white cursor-pointer"
                      >
                        اعتماد وإصدار
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {/* TAB 3: RANKS 1-30 CENTRAL EDITOR */}
      {tab === 'ranks' && (
        <div className="rounded-xl border border-[#2D1F45] bg-[#120D1A] p-6 space-y-4">
          <div className="flex items-center gap-2 pb-3 border-b border-[#2D1F45]">
            <Sliders className="h-4 w-4 text-[#D4AF37]" />
            <div>
              <h3 className="font-display text-base font-bold text-neutral-50">
                إدارة الرتب الحكومية الرسمية (من 1 إلى 30)
              </h3>
              <p className="text-xs text-neutral-400">
                المرجع الوحيد للحكومة. أي تعديل هنا ينعكس تلقائياً في كل الموقع.
              </p>
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            {ranks.map((r) => (
              <div
                key={r.rank_number}
                className="flex items-center gap-2 rounded-lg border border-[#2D1F45] bg-[#060508] p-2.5 text-xs"
              >
                <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded bg-[#120D1A] font-mono font-bold text-[#D4AF37] border border-[#D4AF37]/30">
                  {r.rank_number}
                </span>
                <input
                  type="text"
                  value={rankDrafts[r.rank_number] ?? r.rank_name}
                  onChange={(e) =>
                    setRankDrafts({ ...rankDrafts, [r.rank_number]: e.target.value })
                  }
                  className="flex-1 rounded border border-[#2D1F45] bg-[#120D1A] px-2.5 py-1.5 text-neutral-100 focus:border-[#7C3AED] focus:outline-none"
                />
                <button
                  type="button"
                  onClick={() => handleSaveRank(r.rank_number)}
                  className="px-3 py-1.5 font-semibold text-white bg-[#6D28D9] hover:bg-[#7C3AED] border border-[#D4AF37]/45 rounded cursor-pointer shrink-0"
                >
                  حفظ
                </button>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* TAB 4: MINISTRIES & CONTENT EDITING */}
      {tab === 'entities' && (
        <div className="space-y-6">
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            <form
              onSubmit={handleCreateMinistry}
              className="rounded-xl border border-[#2D1F45] bg-[#120D1A] p-6 space-y-3 text-xs"
            >
              <div className="flex items-center gap-2 pb-2 border-b border-[#2D1F45]">
                <Building2 className="h-4 w-4 text-[#D4AF37]" />
                <h3 className="font-display text-base font-bold text-neutral-50">
                  إضافة وزارة / مؤسسة حكومية جديدة
                </h3>
              </div>
              <input
                type="text"
                required
                placeholder="اسم الوزارة أو المؤسسة"
                value={newMinForm.name}
                onChange={(e) => setNewMinForm({ ...newMinForm, name: e.target.value })}
                className="w-full rounded border border-[#2D1F45] bg-[#060508] px-3 py-2 text-neutral-100 focus:border-[#7C3AED] focus:outline-none"
              />
              <div className="grid grid-cols-2 gap-2">
                <input
                  type="text"
                  placeholder="Slug إنجليزي (اختياري)"
                  value={newMinForm.slug}
                  onChange={(e) => setNewMinForm({ ...newMinForm, slug: e.target.value })}
                  className="rounded border border-[#2D1F45] bg-[#060508] px-3 py-2 font-mono text-neutral-100 focus:border-[#7C3AED] focus:outline-none"
                />
                <select
                  value={newMinForm.category}
                  onChange={(e) =>
                    setNewMinForm({
                      ...newMinForm,
                      category: e.target.value as Ministry['category'],
                    })
                  }
                  className="rounded border border-[#2D1F45] bg-[#060508] px-3 py-2 text-neutral-100 focus:border-[#7C3AED] focus:outline-none"
                >
                  <option value="service">وزارة خدمية</option>
                  <option value="sovereign">جهة سيادية</option>
                  <option value="independent">مؤسسة مستقلة</option>
                </select>
              </div>
              <div className="grid grid-cols-2 gap-2">
                <input
                  type="text"
                  placeholder="لقب المسؤول (مثال: وزير)"
                  value={newMinForm.leader_title}
                  onChange={(e) => setNewMinForm({ ...newMinForm, leader_title: e.target.value })}
                  className="rounded border border-[#2D1F45] bg-[#060508] px-3 py-2 text-neutral-100 focus:border-[#7C3AED] focus:outline-none"
                />
                <input
                  type="text"
                  dir="ltr"
                  placeholder="Leader Name (FirstName LastName)"
                  value={newMinForm.leader_name}
                  onChange={(e) => setNewMinForm({ ...newMinForm, leader_name: e.target.value })}
                  className="rounded border border-[#2D1F45] bg-[#060508] px-3 py-2 text-neutral-100 focus:border-[#7C3AED] focus:outline-none"
                />
              </div>
              <input
                type="text"
                dir="ltr"
                placeholder="رابط أيقونة الوزارة (اختياري https://...)"
                value={newMinForm.icon_url}
                onChange={(e) => setNewMinForm({ ...newMinForm, icon_url: e.target.value })}
                className="w-full rounded border border-[#2D1F45] bg-[#060508] px-3 py-2 font-mono text-neutral-100 focus:border-[#7C3AED] focus:outline-none"
              />
              <textarea
                rows={2}
                required
                placeholder="وصف مهام الوزارة..."
                value={newMinForm.description}
                onChange={(e) => setNewMinForm({ ...newMinForm, description: e.target.value })}
                className="w-full rounded border border-[#2D1F45] bg-[#060508] px-3 py-2 text-neutral-100 focus:border-[#7C3AED] focus:outline-none"
              />
              <button
                type="submit"
                className="px-4 py-2 font-bold text-white bg-[#6D28D9] hover:bg-[#7C3AED] border border-[#D4AF37]/45 rounded cursor-pointer"
              >
                إنشاء الوزارة وبوابتها تلقائياً
              </button>
            </form>

            <form
              onSubmit={async (e) => {
                e.preventDefault();
                await apiRequest('/api/supreme/custom-request-types', {
                  method: 'POST',
                  body: JSON.stringify(newReqType),
                });
                setNewReqType({ label: '', target_portal: 'ombudsman', description: '' });
                setNotice('تمت إضافة نوع الطلب الجديد إلى بوابة المواطن.');
                onRefreshPublic();
              }}
              className="rounded-xl border border-[#2D1F45] bg-[#120D1A] p-6 space-y-3 text-xs"
            >
              <h3 className="font-display text-base font-bold text-neutral-50 pb-2 border-b border-[#2D1F45]">
                إضافة تصنيف طلب مواطن جديد
              </h3>
              <input
                type="text"
                required
                placeholder="اسم نوع الطلب"
                value={newReqType.label}
                onChange={(e) => setNewReqType({ ...newReqType, label: e.target.value })}
                className="w-full rounded border border-[#2D1F45] bg-[#060508] px-3 py-2 text-neutral-100 focus:border-[#7C3AED] focus:outline-none"
              />
              <select
                value={newReqType.target_portal}
                onChange={(e) => setNewReqType({ ...newReqType, target_portal: e.target.value })}
                className="w-full rounded border border-[#2D1F45] bg-[#060508] px-3 py-2 text-neutral-100 focus:border-[#7C3AED] focus:outline-none"
              >
                {ministries.map((m) => (
                  <option key={m.id} value={m.slug}>
                    {m.name}
                  </option>
                ))}
              </select>
              <input
                type="text"
                placeholder="وصف مختصر..."
                value={newReqType.description}
                onChange={(e) => setNewReqType({ ...newReqType, description: e.target.value })}
                className="w-full rounded border border-[#2D1F45] bg-[#060508] px-3 py-2 text-neutral-100 focus:border-[#7C3AED] focus:outline-none"
              />
              <button
                type="submit"
                className="px-4 py-2 font-bold text-white bg-[#6D28D9] hover:bg-[#7C3AED] border border-[#D4AF37]/45 rounded cursor-pointer"
              >
                إضافة نوع الطلب
              </button>
            </form>
          </div>

          <div className="rounded-xl border border-[#2D1F45] bg-[#120D1A] p-6 space-y-3 text-xs">
            <h3 className="font-display text-base font-bold text-neutral-50 mb-3">
              تعديل محتوى الوزارات والمؤسسات الحكومية ({ministries.length})
            </h3>
            <div className="space-y-3">
              {ministries.map((m) => (
                <MinistryEditorRow
                  key={m.id}
                  ministry={m}
                  onSave={async (id, payload) => {
                    setError('');
                    setNotice('');
                    try {
                      await apiRequest(`/api/supreme/ministries/${id}`, {
                        method: 'PATCH',
                        body: JSON.stringify(payload),
                      });
                      setNotice(`تم تحديث بيانات ${payload.name}.`);
                      await loadAdminData();
                      onRefreshPublic();
                    } catch (err) {
                      setError(err instanceof Error ? err.message : 'تعذر تعديل الوزارة.');
                    }
                  }}
                  onDelete={async (id) => {
                    await apiRequest(`/api/supreme/ministries/${id}`, { method: 'DELETE' });
                    await loadAdminData();
                    onRefreshPublic();
                  }}
                />
              ))}
            </div>
          </div>
        </div>
      )}

      {/* TAB 5: DECREES */}
      {tab === 'decrees' && (
        <div className="space-y-6">
          <form
            onSubmit={handleCreateDecree}
            className="rounded-xl border border-[#2D1F45] bg-[#120D1A] p-6 space-y-4"
          >
            <div className="flex items-center gap-2 pb-3 border-b border-[#2D1F45]">
              <Megaphone className="h-4 w-4 text-[#D4AF37]" />
              <h3 className="font-display text-base font-bold text-neutral-50">
                رفع ونشر قرار أو مرسوم رسمي جديد
              </h3>
            </div>
            <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
              <input
                type="text"
                required
                placeholder="عنوان القرار أو المرسوم"
                value={decreeForm.title}
                onChange={(e) => setDecreeForm({ ...decreeForm, title: e.target.value })}
                className="md:col-span-2 rounded-lg border border-[#2D1F45] bg-[#060508] px-3 py-2 text-xs text-neutral-100 focus:border-[#7C3AED] focus:outline-none"
              />
              <select
                value={decreeForm.category}
                onChange={(e) =>
                  setDecreeForm({ ...decreeForm, category: e.target.value as Decree['category'] })
                }
                className="rounded-lg border border-[#2D1F45] bg-[#060508] px-3 py-2 text-xs text-neutral-100 focus:border-[#7C3AED] focus:outline-none"
              >
                <option value="مرسوم">مرسوم</option>
                <option value="تعيين">تعيين</option>
                <option value="ترقية">ترقية</option>
                <option value="إعفاء">إعفاء</option>
              </select>
            </div>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <input
                type="text"
                required
                placeholder="الجهة المصدرة"
                value={decreeForm.issuing_authority}
                onChange={(e) =>
                  setDecreeForm({ ...decreeForm, issuing_authority: e.target.value })
                }
                className="rounded-lg border border-[#2D1F45] bg-[#060508] px-3 py-2 text-xs text-neutral-100 focus:border-[#7C3AED] focus:outline-none"
              />
              <input
                type="text"
                required
                placeholder="ملخص قصير للبطاقة"
                value={decreeForm.summary}
                onChange={(e) => setDecreeForm({ ...decreeForm, summary: e.target.value })}
                className="rounded-lg border border-[#2D1F45] bg-[#060508] px-3 py-2 text-xs text-neutral-100 focus:border-[#7C3AED] focus:outline-none"
              />
            </div>
            <textarea
              rows={4}
              required
              placeholder="النص الرسمي..."
              value={decreeForm.content}
              onChange={(e) => setDecreeForm({ ...decreeForm, content: e.target.value })}
              className="w-full rounded-lg border border-[#2D1F45] bg-[#060508] px-3 py-2 text-xs text-neutral-100 focus:border-[#7C3AED] focus:outline-none"
            />
            <div className="flex flex-wrap items-center justify-between gap-4">
              <div className="flex items-center gap-6">
                <label className="inline-flex items-center gap-2 text-xs text-neutral-300 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={decreeForm.is_urgent}
                    onChange={(e) => setDecreeForm({ ...decreeForm, is_urgent: e.target.checked })}
                    className="accent-[#6D28D9]"
                  />
                  <span>إظهار في الشريط العاجل</span>
                </label>
                <label className="inline-flex items-center gap-2 text-xs text-neutral-300 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={decreeForm.is_royal}
                    onChange={(e) => setDecreeForm({ ...decreeForm, is_royal: e.target.checked })}
                    className="accent-[#6D28D9]"
                  />
                  <span>مرسوم ديوان ملكي</span>
                </label>
              </div>
              <button
                type="submit"
                className="inline-flex items-center gap-1.5 px-5 py-2 text-xs font-bold text-white bg-[#6D28D9] hover:bg-[#7C3AED] border border-[#D4AF37]/45 rounded-lg cursor-pointer"
              >
                <Plus className="h-3.5 w-3.5" />
                <span>نشر القرار</span>
              </button>
            </div>
          </form>

          <div className="rounded-xl border border-[#2D1F45] bg-[#120D1A] p-6 space-y-3">
            <h3 className="font-display text-base font-bold text-neutral-50">الأرشيف والتحقق</h3>
            {decrees.length === 0 ? (
              <p className="text-xs text-neutral-400">لا توجد قرارات منشورة بعد.</p>
            ) : (
              decrees.map((d) => (
                <div
                  key={d.id}
                  className="rounded-lg border border-[#2D1F45] bg-[#060508] p-4 flex flex-wrap items-center justify-between gap-4 text-xs"
                >
                  <div>
                    <span className="font-mono text-[#D4AF37]">{d.decree_number}</span> ·{' '}
                    <span className="font-bold text-neutral-100">{d.title}</span>
                    <p className="text-neutral-400 mt-0.5">
                      {d.category} · {d.issuing_authority} ·{' '}
                      <span className={d.is_valid === 0 ? 'text-red-300' : 'text-emerald-300'}>
                        {d.is_valid === 0 ? 'موقوفة' : 'سارية'}
                      </span>
                    </p>
                  </div>
                  <div className="flex items-center gap-2">
                    <ExportMenu
                      payload={{
                        docType: `قرار ${d.category}`,
                        subjectName: d.decree_number,
                        docNumber: d.decree_number,
                        title: d.title,
                        issuedBy: d.issuing_authority,
                        dateLabel: d.published_at.slice(0, 10),
                        fields: [
                          { label: 'التصنيف', value: d.category },
                          { label: 'الحالة', value: d.is_valid === 0 ? 'موقوفة' : 'وثيقة سارية' },
                        ],
                        bodyText: d.content,
                      }}
                    />
                    <button
                      type="button"
                      onClick={async () => {
                        await apiRequest(`/api/supreme/decrees/${d.id}/validity`, {
                          method: 'PATCH',
                          body: JSON.stringify({ is_valid: d.is_valid === 0 }),
                        });
                        onRefreshPublic();
                      }}
                      className="px-2.5 py-1.5 rounded bg-[#1A1128] text-neutral-200 border border-[#2D1F45] hover:border-[#6D28D9] cursor-pointer"
                    >
                      {d.is_valid === 0 ? 'تفعيل' : 'إيقاف'}
                    </button>
                    <button
                      type="button"
                      onClick={async () => {
                        await apiRequest(`/api/supreme/decrees/${d.id}`, { method: 'DELETE' });
                        onRefreshPublic();
                      }}
                      className="p-1.5 text-neutral-400 hover:text-red-400 cursor-pointer"
                    >
                      <Trash2 className="h-4 w-4" />
                    </button>
                  </div>
                </div>
              ))
            )}
          </div>
        </div>
      )}

      {/* TAB 6: LAWS MANAGEMENT WITH REAL PDF UPLOAD & 5 OFFICIAL CATEGORIES */}
      {tab === 'laws' && (
        <div className="space-y-6">
          <form
            onSubmit={handleCreateLaw}
            className="rounded-xl border border-[#2D1F45] bg-[#120D1A] p-6 space-y-4"
          >
            <div className="flex items-center gap-2 pb-3 border-b border-[#2D1F45]">
              <BookOpen className="h-4 w-4 text-[#D4AF37]" />
              <h3 className="font-display text-base font-bold text-neutral-50">
                إدارة القوانين — رفع ملف PDF رسمي في أحد الأقسام الخمسة المعتمدة
              </h3>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-4 gap-3 text-xs">
              <select
                value={lawForm.category}
                onChange={(e) => setLawForm({ ...lawForm, category: e.target.value })}
                className="rounded-lg border border-[#2D1F45] bg-[#060508] px-3 py-2 text-neutral-100 focus:border-[#7C3AED] focus:outline-none"
              >
                {OFFICIAL_LAW_CATEGORIES.map((cat) => (
                  <option key={cat} value={cat}>
                    {cat}
                  </option>
                ))}
              </select>
              <input
                type="text"
                required
                placeholder="اسم القانون"
                value={lawForm.title}
                onChange={(e) => setLawForm({ ...lawForm, title: e.target.value })}
                className="md:col-span-2 rounded-lg border border-[#2D1F45] bg-[#060508] px-3 py-2 text-neutral-100 focus:border-[#7C3AED] focus:outline-none"
              />
              <input
                type="text"
                placeholder="رقم القانون (مثال: LAW-01)"
                value={lawForm.code_number}
                onChange={(e) => setLawForm({ ...lawForm, code_number: e.target.value })}
                className="rounded-lg border border-[#2D1F45] bg-[#060508] px-3 py-2 font-mono text-neutral-100 focus:border-[#7C3AED] focus:outline-none"
              />
            </div>

            <div className="grid grid-cols-1 md:grid-cols-4 gap-3 text-xs">
              <input
                type="date"
                value={lawForm.published_at}
                onChange={(e) => setLawForm({ ...lawForm, published_at: e.target.value })}
                className="rounded-lg border border-[#2D1F45] bg-[#060508] px-3 py-2 font-mono text-neutral-100 focus:border-[#7C3AED] focus:outline-none"
              />
              <input
                type="text"
                placeholder="الإصدار (1.0)"
                value={lawForm.version}
                onChange={(e) => setLawForm({ ...lawForm, version: e.target.value })}
                className="rounded-lg border border-[#2D1F45] bg-[#060508] px-3 py-2 font-mono text-neutral-100 focus:border-[#7C3AED] focus:outline-none"
              />
              <select
                value={lawForm.review_stage}
                onChange={(e) =>
                  setLawForm({
                    ...lawForm,
                    review_stage: e.target.value as 'مسودة' | 'قيد المراجعة' | 'مصادق عليه',
                  })
                }
                className="rounded-lg border border-[#2D1F45] bg-[#060508] px-3 py-2 text-neutral-100 focus:border-[#7C3AED] focus:outline-none"
              >
                <option value="مصادق عليه">مصادق عليه (منشور للعموم)</option>
                <option value="قيد المراجعة">قيد المراجعة</option>
                <option value="مسودة">مسودة</option>
              </select>
              <label className="flex items-center justify-center gap-2 rounded-lg border border-[#D4AF37]/40 bg-[#060508] px-3 py-2 text-[#D4AF37] hover:bg-[#D4AF37]/10 cursor-pointer truncate">
                <FileText className="h-3.5 w-3.5 shrink-0" />
                <span className="truncate">{lawForm.pdfFilename || 'رفع ملف PDF حقيقي...'}</span>
                <input
                  type="file"
                  accept="application/pdf"
                  onChange={handleLawPdfFile}
                  className="hidden"
                />
              </label>
            </div>

            <input
              type="text"
              placeholder="ملخص تشريعي (اختياري)"
              value={lawForm.summary}
              onChange={(e) => setLawForm({ ...lawForm, summary: e.target.value })}
              className="w-full rounded-lg border border-[#2D1F45] bg-[#060508] px-3 py-2 text-xs text-neutral-100 focus:border-[#7C3AED] focus:outline-none"
            />
            <textarea
              rows={4}
              placeholder="بنود القانون (اختياري في حال إرفاق ملف PDF)..."
              value={lawForm.content}
              onChange={(e) => setLawForm({ ...lawForm, content: e.target.value })}
              className="w-full rounded-lg border border-[#2D1F45] bg-[#060508] px-3 py-2 text-xs text-neutral-100 focus:border-[#7C3AED] focus:outline-none"
            />
            <button
              type="submit"
              className="px-5 py-2 text-xs font-bold text-white bg-[#6D28D9] hover:bg-[#7C3AED] border border-[#D4AF37]/45 rounded-lg cursor-pointer"
            >
              رفع ونشر القانون
            </button>
          </form>

          {/* Administration Review Queue (Laws approved by King awaiting Admin sign-off) */}
          {laws.filter((l) => l.review_stage === 'بانتظار مراجعة الإدارة').length > 0 && (
            <div className="rounded-xl border border-[#D4AF37]/45 bg-[#120D1A] p-6 space-y-4 text-xs">
              <h3 className="font-display text-base font-bold text-[#E2C26D]">
                مراجعة الإدارة للقوانين المعتمدة من الملك ({laws.filter((l) => l.review_stage === 'بانتظار مراجعة الإدارة').length})
              </h3>
              <div className="space-y-3">
                {laws
                  .filter((l) => l.review_stage === 'بانتظار مراجعة الإدارة')
                  .map((law) => (
                    <div key={law.id} className="rounded-lg border border-[#2D1F45] bg-[#060508] p-4 space-y-2.5">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <p className="font-bold text-neutral-100">
                          <span className="font-mono text-[#D4AF37]">{law.code_number}</span> · {law.title}
                        </p>
                        <span className="text-amber-300">{law.review_stage}</span>
                      </div>
                      <p className="text-neutral-300">{law.summary}</p>
                      <p className="text-neutral-400 whitespace-pre-line">{law.content}</p>
                      <div className="flex flex-col sm:flex-row gap-2 pt-2 border-t border-[#2D1F45]/60">
                        <input
                          type="text"
                          value={lawReviewNotes[law.id] || ''}
                          onChange={(e) => setLawReviewNotes({ ...lawReviewNotes, [law.id]: e.target.value })}
                          placeholder="ملاحظة الإدارة أو سبب الإرجاع للوزير..."
                          className="flex-1 rounded border border-[#2D1F45] bg-[#120D1A] px-3 py-1.5 text-neutral-100"
                        />
                        <button
                          type="button"
                          onClick={async () => {
                            setError('');
                            try {
                              await apiRequest(`/api/supreme/laws/${law.id}/decision`, {
                                method: 'PATCH',
                                body: JSON.stringify({
                                  decision: 'approve',
                                  note: (lawReviewNotes[law.id] || '').trim(),
                                }),
                              });
                              setNotice('تم نشر القانون نهائياً في الجريدة الرسمية.');
                              await loadAdminData();
                              onRefreshPublic();
                            } catch (err) {
                              setError(err instanceof Error ? err.message : 'تعذر اعتماد القانون.');
                            }
                          }}
                          className="inline-flex items-center gap-1 px-3 py-1.5 rounded bg-emerald-600 hover:bg-emerald-500 text-white font-semibold cursor-pointer"
                        >
                          <CheckCircle2 className="h-3.5 w-3.5" />
                          <span>موافقة ونشر نهائي</span>
                        </button>
                        <button
                          type="button"
                          onClick={async () => {
                            setError('');
                            try {
                              await apiRequest(`/api/supreme/laws/${law.id}/decision`, {
                                method: 'PATCH',
                                body: JSON.stringify({
                                  decision: 'reject',
                                  note: (lawReviewNotes[law.id] || '').trim(),
                                }),
                              });
                              setNotice('تم إرجاع مشروع القانون إلى الوزير مع السبب.');
                              await loadAdminData();
                              onRefreshPublic();
                            } catch (err) {
                              setError(err instanceof Error ? err.message : 'يرجى إدخال سبب الإرجاع.');
                            }
                          }}
                          className="inline-flex items-center gap-1 px-3 py-1.5 rounded border border-red-500/40 bg-red-950/40 text-red-200 font-semibold cursor-pointer"
                        >
                          <XCircle className="h-3.5 w-3.5" />
                          <span>إرجاع للوزير</span>
                        </button>
                      </div>
                    </div>
                  ))}
              </div>
            </div>
          )}

          <div className="rounded-xl border border-[#2D1F45] bg-[#120D1A] p-6 space-y-3">
            <h3 className="font-display text-base font-bold text-neutral-50">
              القوانين المسجلة ({laws.length})
            </h3>
            {laws.length === 0 ? (
              <p className="text-xs text-neutral-400">لا توجد قوانين مرفوعة بعد.</p>
            ) : (
              laws.map((l) => (
                <div
                  key={l.id}
                  className="rounded-lg border border-[#2D1F45] bg-[#060508] p-4 flex flex-wrap items-center justify-between gap-4 text-xs"
                >
                  <div>
                    <span className="font-mono text-[#D4AF37]">{l.code_number}</span> ·{' '}
                    <span className="font-bold text-neutral-100">{l.title}</span> ·{' '}
                    <span className="text-neutral-300">{l.category}</span> ·{' '}
                    <span className="text-neutral-400">{l.review_stage}</span>
                  </div>
                  <div className="flex items-center gap-3">
                    {l.has_pdf && (
                      <a
                        href={`/api/public/laws/${l.id}/pdf`}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1 text-[#D4AF37] hover:underline"
                      >
                        <FileText className="h-3.5 w-3.5" />
                        <span>{l.pdf_filename || 'ملف PDF'}</span>
                      </a>
                    )}
                    <button
                      type="button"
                      onClick={async () => {
                        await apiRequest(`/api/supreme/laws/${l.id}`, { method: 'DELETE' });
                        await loadAdminData();
                        onRefreshPublic();
                      }}
                      className="p-1.5 text-neutral-400 hover:text-red-400 cursor-pointer"
                    >
                      <Trash2 className="h-4 w-4" />
                    </button>
                  </div>
                </div>
              ))
            )}
          </div>
        </div>
      )}

      {/* TAB 7: ASSOCIATIONS & SUGGESTIONS */}
      {tab === 'petitions' && (
        <div className="space-y-6">
          <div className="rounded-xl border border-[#2D1F45] bg-[#120D1A] p-6 space-y-4">
            <div className="flex items-center gap-2 pb-3 border-b border-[#2D1F45]">
              <Scale className="h-4 w-4 text-[#D4AF37]" />
              <h3 className="font-display text-base font-bold text-neutral-50">
                طلبات الجمعيات المدنية ({associations.length})
              </h3>
            </div>
            {associations.length === 0 ? (
              <p className="text-xs text-neutral-400">لا توجد طلبات جمعيات مسجلة بعد.</p>
            ) : (
              associations.map((a) => (
                <div key={a.id} className="space-y-2">
                  <AssociationAdminCard
                    item={a}
                    canIssueReceipts
                    onSave={async (id, status, temp, finalNo, note) => {
                      await apiRequest(`/api/admin/associations/${id}`, {
                        method: 'PATCH',
                        body: JSON.stringify({
                          status,
                          temp_receipt_no: temp,
                          final_receipt_no: finalNo,
                          admin_note: note,
                        }),
                      });
                      setNotice('تم تحديث ملف الجمعية.');
                      await loadAdminData();
                      onRefreshPublic();
                    }}
                  />
                  <div className="flex justify-end">
                    <button
                      type="button"
                      onClick={async () => {
                        await apiRequest(`/api/supreme/associations/${a.id}`, { method: 'DELETE' });
                        await loadAdminData();
                        onRefreshPublic();
                      }}
                      className="text-xs text-red-300 hover:underline cursor-pointer"
                    >
                      حذف ملف الجمعية
                    </button>
                  </div>
                </div>
              ))
            )}
          </div>

          <div className="rounded-xl border border-[#2D1F45] bg-[#120D1A] p-6 space-y-4">
            <h3 className="font-display text-base font-bold text-neutral-50">
              التظلمات والشكاوى والمقترحات ({suggestions.length})
            </h3>
            {suggestions.length === 0 ? (
              <p className="text-xs text-neutral-400">لا توجد طلبات مسجلة بعد.</p>
            ) : (
              suggestions.map((s) => (
                <div key={s.id} className="space-y-2">
                  <OmbudsmanItemCard
                    item={s}
                    onSave={async (id, status, resp) => {
                      await apiRequest(`/api/admin/suggestions/${id}`, {
                        method: 'PATCH',
                        body: JSON.stringify({ status, official_response: resp }),
                      });
                      setNotice('تم تحديث الرد.');
                      await loadAdminData();
                    }}
                  />
                  <div className="flex justify-end">
                    <button
                      type="button"
                      onClick={async () => {
                        await apiRequest(`/api/supreme/suggestions/${s.id}`, { method: 'DELETE' });
                        await loadAdminData();
                      }}
                      className="text-xs text-red-300 hover:underline cursor-pointer"
                    >
                      حذف التظلم / المقترح
                    </button>
                  </div>
                </div>
              ))
            )}
          </div>
        </div>
      )}

      {/* TAB 8: AUDIT LOG */}
      {tab === 'audit' && (
        <div className="rounded-xl border border-[#2D1F45] bg-[#120D1A] p-6 space-y-4">
          <div className="flex items-center gap-2 pb-3 border-b border-[#2D1F45]">
            <Activity className="h-4 w-4 text-[#D4AF37]" />
            <h3 className="font-display text-base font-bold text-neutral-50">
              سجل التدقيق الشامل ({auditLogs.length})
            </h3>
          </div>
          {auditLogs.length === 0 ? (
            <p className="text-xs text-neutral-400">لا توجد سجلات أنشطة بعد.</p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-right text-xs">
                <thead>
                  <tr className="border-b border-[#2D1F45] text-neutral-400">
                    <th className="py-2 px-3">المنفذ</th>
                    <th className="py-2 px-3">الإجراء</th>
                    <th className="py-2 px-3">الهدف</th>
                    <th className="py-2 px-3">القيمة السابقة</th>
                    <th className="py-2 px-3">القيمة الجديدة</th>
                    <th className="py-2 px-3">التاريخ</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#2D1F45]/70">
                  {auditLogs.map((l) => (
                    <tr key={l.id} className="hover:bg-[#1A1128]/40">
                      <td className="py-2.5 px-3 text-neutral-100">
                        {l.actor_name} <span className="font-mono text-neutral-400">({l.actor_game_id})</span>
                      </td>
                      <td className="py-2.5 px-3 text-[#D4AF37] font-semibold">{l.action}</td>
                      <td className="py-2.5 px-3 text-neutral-200">{l.target}</td>
                      <td className="py-2.5 px-3 text-neutral-400">{l.old_value || '—'}</td>
                      <td className="py-2.5 px-3 text-emerald-300">{l.new_value || l.reason || '—'}</td>
                      <td className="py-2.5 px-3 tabular-nums text-neutral-400">
                        {formatDateAr(l.created_at)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {/* TAB 9: SYSTEM SETTINGS */}
      {tab === 'settings' && (
        <form
          onSubmit={handleSaveSettings}
          className="rounded-xl border border-[#2D1F45] bg-[#120D1A] p-6 space-y-5 text-xs max-w-2xl"
        >
          <div className="flex items-center gap-2 pb-3 border-b border-[#2D1F45]">
            <Settings2 className="h-4 w-4 text-[#D4AF37]" />
            <h3 className="font-display text-base font-bold text-neutral-50">
              إعدادات البوابة وتفعيل بوابة مستشار الملك و Discord Webhook
            </h3>
          </div>

          <label className="flex items-start gap-3 rounded-lg border border-[#2D1F45] bg-[#060508] p-4 cursor-pointer">
            <input
              type="checkbox"
              checked={settings.king_advisor_unlocked}
              onChange={(e) =>
                setSettings({ ...settings, king_advisor_unlocked: e.target.checked })
              }
              className="mt-0.5 accent-[#6D28D9]"
            />
            <div>
              <p className="font-bold text-neutral-100">
                تفعيل بوابة مستشار الملك للشؤون التشريعية والقانونية والوساطة (رتبة 29)
              </p>
              <p className="text-neutral-400 mt-1">
                تبقى مقفلة ومخفية حتى صدور القرار الملكي أو تفعيل هذا الخيار.
              </p>
            </div>
          </label>

          <div>
            <label className="block text-neutral-300 mb-1.5">عنوان البوابة الرئيسي</label>
            <input
              type="text"
              value={settings.portal_banner_title}
              onChange={(e) =>
                setSettings({ ...settings, portal_banner_title: e.target.value })
              }
              className="w-full rounded-lg border border-[#2D1F45] bg-[#060508] px-3 py-2 text-neutral-100 focus:border-[#7C3AED] focus:outline-none"
            />
          </div>

          <div>
            <label className="block text-neutral-300 mb-1.5">
              صورة المبنى الحكومي للواجهة الرئيسية (Public Portal Hero)
            </label>
            <div className="flex flex-wrap items-center gap-3">
              <label className="inline-flex items-center gap-2 px-4 py-2 rounded-lg border border-[#2D1F45] bg-[#060508] text-neutral-200 hover:border-[#D4AF37] cursor-pointer">
                <Upload className="h-4 w-4 text-[#D4AF37]" />
                <span>اختيار صورة (PNG / JPEG / WEBP)...</span>
                <input
                  type="file"
                  accept="image/png,image/jpeg,image/webp"
                  onChange={(e) => {
                    const file = e.target.files?.[0];
                    if (!file) return;
                    const reader = new FileReader();
                    reader.onload = () => {
                      const res = typeof reader.result === 'string' ? reader.result : '';
                      setSettings((prev) => ({ ...prev, hero_building_image: res }));
                    };
                    reader.readAsDataURL(file);
                  }}
                  className="hidden"
                />
              </label>
              {settings.hero_building_image && (
                <button
                  type="button"
                  onClick={() => setSettings((prev) => ({ ...prev, hero_building_image: '' }))}
                  className="px-3 py-2 rounded-lg border border-red-500/40 text-red-300 hover:bg-red-950/30 cursor-pointer"
                >
                  إزالة الصورة (إعادة المساحة الفارغة)
                </button>
              )}
            </div>
            {settings.hero_building_image && (
              <div className="mt-3 h-40 w-full max-w-md overflow-hidden rounded-lg border border-[#D4AF37]/30 bg-[#060508]">
                <img
                  src={settings.hero_building_image}
                  alt="معاينة صورة المبنى الحكومي"
                  className="h-full w-full object-cover"
                />
              </div>
            )}
          </div>

          <div>
            <label className="block text-neutral-300 mb-1.5">
              رابط إشعارات الديسكورد (Discord Webhook URL)
            </label>
            <input
              type="url"
              value={settings.discord_webhook_url}
              onChange={(e) =>
                setSettings({ ...settings, discord_webhook_url: e.target.value })
              }
              placeholder="https://discord.com/api/webhooks/..."
              className="w-full rounded-lg border border-[#2D1F45] bg-[#060508] px-3 py-2 font-mono text-neutral-100 focus:border-[#7C3AED] focus:outline-none"
            />
          </div>

          <button
            type="submit"
            className="px-5 py-2.5 font-bold text-white bg-[#6D28D9] hover:bg-[#7C3AED] border border-[#D4AF37]/45 rounded-lg cursor-pointer"
          >
            حفظ الإعدادات
          </button>
        </form>
      )}
    </div>
  );
}

function MinistryEditorRow({
  ministry,
  onSave,
  onDelete,
}: {
  ministry: Ministry;
  onSave: (id: number, payload: Record<string, unknown>) => void;
  onDelete: (id: number) => void;
}) {
  const [name, setName] = useState(ministry.name);
  const [leaderTitle, setLeaderTitle] = useState(ministry.leader_title);
  const [leaderName, setLeaderName] = useState(ministry.leader_name || '');
  const [description, setDescription] = useState(ministry.description);
  const [iconUrl, setIconUrl] = useState(ministry.icon_url || '');
  const [accepting, setAccepting] = useState(ministry.accepting_trainees === 1);

  return (
    <div className="rounded-lg border border-[#2D1F45] bg-[#060508] p-4 space-y-2.5">
      <div className="grid grid-cols-1 md:grid-cols-4 gap-2">
        <input
          type="text"
          value={name}
          onChange={(e) => setName(e.target.value)}
          className="rounded border border-[#2D1F45] bg-[#120D1A] px-2.5 py-1.5 text-neutral-100 focus:border-[#7C3AED] focus:outline-none"
        />
        <input
          type="text"
          value={leaderTitle}
          onChange={(e) => setLeaderTitle(e.target.value)}
          placeholder="لقب المسؤول"
          className="rounded border border-[#2D1F45] bg-[#120D1A] px-2.5 py-1.5 text-neutral-100 focus:border-[#7C3AED] focus:outline-none"
        />
        <input
          type="text"
          dir="ltr"
          value={leaderName}
          onChange={(e) => setLeaderName(e.target.value)}
          placeholder="FirstName LastName (أو فارغ)"
          className="rounded border border-[#2D1F45] bg-[#120D1A] px-2.5 py-1.5 text-neutral-100 focus:border-[#7C3AED] focus:outline-none"
        />
        <label className="inline-flex items-center gap-2 text-neutral-300 px-2 cursor-pointer">
          <input
            type="checkbox"
            checked={accepting}
            onChange={(e) => setAccepting(e.target.checked)}
            className="accent-[#6D28D9]"
          />
          <span>فتح اختبارات القبول</span>
        </label>
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <input
          type="text"
          value={description}
          onChange={(e) => setDescription(e.target.value)}
          placeholder="الوصف"
          className="flex-1 min-w-[200px] rounded border border-[#2D1F45] bg-[#120D1A] px-2.5 py-1.5 text-neutral-200 focus:border-[#7C3AED] focus:outline-none"
        />
        <input
          type="text"
          dir="ltr"
          value={iconUrl}
          onChange={(e) => setIconUrl(e.target.value)}
          placeholder="رابط الأيقونة (https://...)"
          className="w-48 rounded border border-[#2D1F45] bg-[#120D1A] px-2.5 py-1.5 font-mono text-neutral-200 focus:border-[#7C3AED] focus:outline-none"
        />
        <button
          type="button"
          onClick={() =>
            onSave(ministry.id, {
              name,
              leader_title: leaderTitle,
              leader_name: leaderName.trim(),
              description,
              icon_url: iconUrl.trim(),
              accepting_trainees: accepting,
            })
          }
          className="px-3.5 py-1.5 font-bold text-white bg-[#6D28D9] hover:bg-[#7C3AED] border border-[#D4AF37]/45 rounded cursor-pointer"
        >
          حفظ التعديل
        </button>
        <button
          type="button"
          onClick={() => onDelete(ministry.id)}
          className="p-1.5 text-neutral-400 hover:text-red-400 cursor-pointer"
          title="حذف"
        >
          <Trash2 className="h-4 w-4" />
        </button>
      </div>
    </div>
  );
}

function UserEditorRow({
  user,
  ministries,
  ranks,
  onSave,
  onDelete,
}: {
  user: AuthUser;
  ministries: Ministry[];
  ranks: GovRank[];
  onSave: (id: number, updates: Record<string, unknown>) => void;
  onDelete: () => void;
}) {
  const [fullName, setFullName] = useState(user.full_name);
  const [role, setRole] = useState<UserRole>(user.role);
  const [title, setTitle] = useState(user.title);
  const [ministryId, setMinistryId] = useState<string>(
    user.ministry_id ? String(user.ministry_id) : ''
  );
  const [rank, setRank] = useState(user.rank_level);
  const [status, setStatus] = useState(user.status);
  const [notes, setNotes] = useState(user.admin_notes || '');
  const [isHonored, setIsHonored] = useState(user.is_honored === 1);
  const [citation, setCitation] = useState(user.honor_citation || '');
  const [isBlacklisted, setIsBlacklisted] = useState(user.is_blacklisted === 1);
  const [hours, setHours] = useState(user.service_hours || 0);
  const [badge, setBadge] = useState(user.badge_tier || 'مبتدئ');
  const [isPreassigned, setIsPreassigned] = useState(user.is_preassigned === 1);
  const [ministryVerified, setMinistryVerified] = useState(user.ministry_verified || 'unassigned');
  const [syncMode, setSyncMode] = useState<'by_rank' | 'by_title'>('by_rank');

  useEffect(() => {
    setFullName(user.full_name);
    setRole(user.role);
    setTitle(user.title);
    setMinistryId(user.ministry_id ? String(user.ministry_id) : '');
    setRank(user.rank_level);
    setStatus(user.status);
    setNotes(user.admin_notes || '');
    setIsHonored(user.is_honored === 1);
    setCitation(user.honor_citation || '');
    setIsBlacklisted(user.is_blacklisted === 1);
    setHours(user.service_hours || 0);
    setBadge(user.badge_tier || 'مبتدئ');
    setIsPreassigned(user.is_preassigned === 1);
    setMinistryVerified(user.ministry_verified || 'unassigned');
    setSyncMode('by_rank');
  }, [user]);

  const isLocked = Boolean(user.locked_until && new Date(user.locked_until).getTime() > Date.now());

  const buildPayload = (unlock = false) => ({
    full_name: fullName.trim(),
    role,
    title,
    ministry_id: ministryId ? Number(ministryId) : null,
    rank_level: rank,
    syncMode,
    status,
    admin_notes: notes,
    is_honored: isHonored,
    honor_citation: citation,
    is_blacklisted: isBlacklisted,
    service_hours: hours,
    badge_tier: badge,
    is_preassigned: isPreassigned,
    ministry_verified: ministryVerified,
    ...(unlock ? { unlock: true } : {}),
  });

  return (
    <div className="rounded-xl border border-[#2D1F45] bg-[#120D1A] p-5 space-y-3 text-xs">
      <div className="flex flex-wrap items-center justify-between gap-3 pb-3 border-b border-[#2D1F45]">
        <div className="flex flex-wrap items-center gap-3">
          <span className="font-mono text-sm font-bold text-[#D4AF37]">ID: {user.game_id}</span>
          <span className="font-display text-sm font-bold text-neutral-50">{user.full_name}</span>
          <span className="text-[11px] font-semibold text-[#E2C26D]">
            {(user as { display_title?: string }).display_title || user.title}
          </span>
          <span className="text-neutral-400">{getRoleLabel(user.role)}</span>
          <span
            className={
              isUserOnline(user.last_seen_at)
                ? 'text-emerald-300 font-semibold'
                : 'text-neutral-500'
            }
          >
            · {isUserOnline(user.last_seen_at) ? 'متصل' : 'غير متصل'}
          </span>
          {user.is_blacklisted === 1 && <span className="text-red-300 font-bold">· قائمة سوداء</span>}
          {isLocked && <span className="text-amber-300 font-bold">· مقفل بعد 3 محاولات</span>}
        </div>
        <div className="flex items-center gap-3">
          <span className="text-neutral-300">
            الرتبة: {resolveRankName(user.rank_level, ranks, user.rank_name)} ({user.rank_level}) |
            المنصب: {user.title}
          </span>
          <ExportMenu
            label="تصدير الملف"
            payload={{
              docType: 'ملف موظف حكومي',
              subjectName: user.full_name,
              docNumber: `EMP-${user.game_id}`,
              title: `السجل الوظيفي المعتمد: ${user.full_name}`,
              issuedBy: 'إدارة الموارد البشرية — حكومة RP GRAND KSA1',
              fields: [
                {
                  label: 'الرتبة الحكومية',
                  value: `${resolveRankName(user.rank_level, ranks)} (${user.rank_level})`,
                },
                { label: 'المنصب / المسمى', value: user.title },
                { label: 'الجهة', value: user.ministry_name || 'الحكومة' },
                { label: 'حالة الخدمة', value: user.status },
                {
                  label: 'شارة التميز',
                  value: `${user.badge_tier || 'مبتدئ'} (${user.service_hours || 0} ساعة)`,
                },
              ],
              bodyText:
                user.admin_notes || 'ملف وظيفي معتمد ضمن البوابة الرقمية لحكومة RP GRAND KSA1.',
            }}
          />
          <button
            type="button"
            onClick={onDelete}
            title="حذف الموظف نهائياً"
            className="p-1.5 text-neutral-400 hover:text-red-400 cursor-pointer"
          >
            <Trash2 className="h-4 w-4" />
          </button>
        </div>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-6 gap-3">
        <div>
          <label className="block text-[11px] text-neutral-400 mb-1">الاسم (FirstName LastName)</label>
          <input
            type="text"
            dir="ltr"
            value={fullName}
            onChange={(e) => setFullName(e.target.value)}
            className="w-full rounded border border-[#2D1F45] bg-[#060508] px-2.5 py-1.5 text-neutral-100 focus:border-[#7C3AED] focus:outline-none"
          />
        </div>

        <div>
          <label className="block text-[11px] text-neutral-400 mb-1">الصلاحية (RBAC)</label>
          <select
            value={role}
            onChange={(e) => setRole(e.target.value as UserRole)}
            className="w-full rounded border border-[#2D1F45] bg-[#060508] px-2.5 py-1.5 text-neutral-100 focus:border-[#7C3AED] focus:outline-none"
          >
            <option value="supreme_admin">Super Admin</option>
            <option value="minister">وزير / مدير مؤسسة</option>
            <option value="employee">موظف حكومي</option>
            <option value="trainee">متدرب حكومي</option>
            <option value="admin_game">إدارة المراقبة</option>
            <option value="merchant">تاجر</option>
          </select>
        </div>

        <div>
          <label className="block text-[11px] text-neutral-400 mb-1">الرتبة (1–30)</label>
          <select
            value={rank}
            onChange={(e) => {
              const nextRank = Number(e.target.value);
              setRank(nextRank);
              setTitle(resolveRankName(nextRank, ranks));
              setRole((prev) => deriveClientRoleFromRank(nextRank, prev));
              setSyncMode('by_rank');
            }}
            className="w-full rounded border border-[#2D1F45] bg-[#060508] px-2.5 py-1.5 text-neutral-100 focus:border-[#7C3AED] focus:outline-none"
          >
            {ranks.map((r) => (
              <option key={r.rank_number} value={r.rank_number}>
                {r.rank_number} - {r.rank_name}
              </option>
            ))}
          </select>
        </div>

        <div>
          <label className="block text-[11px] text-neutral-400 mb-1">المنصب (ترابط ثنائي بالرتبة)</label>
          <input
            type="text"
            list={`user-rank-titles-${user.id}`}
            value={title}
            onChange={(e) => {
              const nextTitle = e.target.value;
              setTitle(nextTitle);
              const trimmed = nextTitle.trim();
              const matched = ranks.find((r) => r.rank_name.trim() === trimmed);
              if (matched) {
                setRank(matched.rank_number);
                setRole((prev) => deriveClientRoleFromRank(matched.rank_number, prev));
                setSyncMode('by_title');
              } else if (trimmed === 'وزير الدولة') {
                setRank(26);
                setRole((prev) => deriveClientRoleFromRank(26, prev));
                setSyncMode('by_title');
              }
            }}
            className="w-full rounded border border-[#2D1F45] bg-[#060508] px-2.5 py-1.5 text-neutral-100 focus:border-[#7C3AED] focus:outline-none"
          />
          <datalist id={`user-rank-titles-${user.id}`}>
            {ranks.map((r) => (
              <option key={r.rank_number} value={r.rank_name} />
            ))}
            <option value="وزير الدولة" />
          </datalist>
        </div>

        <div>
          <label className="block text-[11px] text-neutral-400 mb-1">الوزارة / الجهة</label>
          <select
            value={ministryId}
            onChange={(e) => setMinistryId(e.target.value)}
            className="w-full rounded border border-[#2D1F45] bg-[#060508] px-2.5 py-1.5 text-neutral-100 focus:border-[#7C3AED] focus:outline-none"
          >
            <option value="">غير محدد (للتوزيع)</option>
            {ministries.map((m) => (
              <option key={m.id} value={m.id}>
                {m.name}
              </option>
            ))}
          </select>
        </div>

        <div>
          <label className="block text-[11px] text-neutral-400 mb-1">الحالة الإدارية</label>
          <select
            value={status}
            onChange={(e) => setStatus(e.target.value)}
            className="w-full rounded border border-[#2D1F45] bg-[#060508] px-2.5 py-1.5 text-neutral-100 focus:border-[#7C3AED] focus:outline-none"
          >
            <option value="active">نشيط</option>
            <option value="inactive">غير نشيط</option>
            <option value="suspended">موقوف</option>
            <option value="dismissed">مفصول / مقال</option>
            <option value="resigned">مستقيل / مغادر</option>
          </select>
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-3 items-center pt-1">
        <div className="lg:col-span-3">
          <input
            type="text"
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
            placeholder="ملاحظات / إنذارات إدارية..."
            className="w-full rounded border border-[#2D1F45] bg-[#060508] px-2.5 py-1.5 text-neutral-100 focus:border-[#7C3AED] focus:outline-none"
          />
        </div>
        <div className="lg:col-span-2 flex items-center gap-2">
          <input
            type="number"
            min={0}
            value={hours}
            onChange={(e) => setHours(Number(e.target.value))}
            title="ساعات الخدمة"
            className="w-16 rounded border border-[#2D1F45] bg-[#060508] px-2 py-1.5 font-mono text-neutral-100 focus:border-[#7C3AED] focus:outline-none"
          />
          <select
            value={badge}
            onChange={(e) => setBadge(e.target.value)}
            className="flex-1 rounded border border-[#2D1F45] bg-[#060508] px-2 py-1.5 text-neutral-100 focus:border-[#7C3AED] focus:outline-none"
          >
            <option value="مبتدئ">مبتدئ</option>
            <option value="نشيط">نشيط</option>
            <option value="مميز">مميز</option>
            <option value="نخبة">نخبة</option>
          </select>
        </div>
        <div className="lg:col-span-3 flex flex-wrap items-center gap-3">
          <label className="inline-flex items-center gap-1.5 text-neutral-200 cursor-pointer">
            <input
              type="checkbox"
              checked={isHonored}
              onChange={(e) => setIsHonored(e.target.checked)}
              className="accent-[#6D28D9]"
            />
            <Award className="h-3.5 w-3.5 text-[#D4AF37]" />
            <span>لوحة الشرف</span>
          </label>
          <label className="inline-flex items-center gap-1.5 text-red-300 cursor-pointer">
            <input
              type="checkbox"
              checked={isBlacklisted}
              onChange={(e) => setIsBlacklisted(e.target.checked)}
              className="accent-red-500"
            />
            <span>قائمة سوداء</span>
          </label>
          <label className="inline-flex items-center gap-1.5 text-emerald-300 cursor-pointer">
            <input
              type="checkbox"
              checked={isPreassigned}
              onChange={(e) => {
                setIsPreassigned(e.target.checked);
                if (e.target.checked && ministryId) setMinistryVerified('approved');
              }}
              className="accent-emerald-500"
            />
            <span>تعيين مسبق</span>
          </label>
          <select
            value={ministryVerified}
            onChange={(e) =>
              setMinistryVerified(
                e.target.value as 'unassigned' | 'pending' | 'approved' | 'rejected',
              )
            }
            className="rounded border border-[#2D1F45] bg-[#060508] px-2 py-1 text-neutral-200 focus:border-[#7C3AED] focus:outline-none"
          >
            <option value="approved">متحقق ✓</option>
            <option value="pending">بانتظار التحقق</option>
            <option value="unassigned">غير مرتبط</option>
            <option value="rejected">مرفوض</option>
          </select>
        </div>
        <div className="lg:col-span-2">
          <input
            type="text"
            value={citation}
            onChange={(e) => setCitation(e.target.value)}
            placeholder="سبب التكريم..."
            className="w-full rounded border border-[#2D1F45] bg-[#060508] px-2.5 py-1.5 text-neutral-100 focus:border-[#7C3AED] focus:outline-none"
          />
        </div>
        <div className="lg:col-span-2 flex items-center gap-2 justify-end">
          {isLocked && (
            <button
              type="button"
              onClick={() => onSave(user.id, buildPayload(true))}
              title="فك القفل"
              className="p-1.5 bg-amber-900/50 text-amber-200 rounded cursor-pointer"
            >
              <LockOpen className="h-4 w-4" />
            </button>
          )}
          <button
            type="button"
            onClick={() => onSave(user.id, buildPayload(false))}
            className="flex-1 py-1.5 font-bold text-white bg-[#6D28D9] hover:bg-[#7C3AED] border border-[#D4AF37]/45 rounded cursor-pointer"
          >
            حفظ
          </button>
        </div>
      </div>
    </div>
  );
}
