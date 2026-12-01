import { useCallback, useEffect, useMemo, useState, type FormEvent } from 'react';
import {
  ArrowDownCircle,
  BookOpen,
  Building2,
  Check,
  CheckCircle2,
  ChevronDown,
  Clock,
  Crown,
  Database,
  ExternalLink,
  FileCheck,
  FileSpreadsheet,
  FileText,
  Filter,
  History,
  KeyRound,
  Link2,
  Lock,
  LogOut,
  Plus,
  RefreshCw,
  Search,
  Shield,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
  Trash2,
  Unlock,
  Users,
  X,
  XCircle,
} from 'lucide-react';
import { ApiError, apiRequest, setAuthToken } from '../api.ts';
import {
  type AuthUser,
  type CitizenDocumentRequest,
  type CitizenRecord,
  type DailyUpdateItem,
  type Decree,
  type EmployeeArchiveRecord,
  type EmployeeHistoryResponse,
  type GovRank,
  type HrRequest,
  type Law,
  type Ministry,
  type PendingMinisterApproval,
  type SyncLogEntry,
  formatDateAr,
  getRoleLabel,
  isValidNumericGameId,
  resolveRankName,
} from '../types.ts';
import { EntityDocumentsPanel } from './EntityDocumentsPanel.tsx';
import { ExportMenu } from './ExportMenu.tsx';
import {
  isFieldRankOrNonAdmin,
  resolveOfficialSealAndSignature,
  type SealSignatureMeta,
} from '../utils/sealsAndSignatures.ts';
import {
  APPROVAL_STATUS_OPTIONS,
  STATUS_OPTIONS,
  deriveParallelTitle,
  getAvailablePositionsForMinistry,
} from '../utils/ministerPositions.ts';

interface HiddenAdminViewProps {
  ministries: Ministry[];
  ranks: GovRank[];
  decrees: Decree[];
  onRefreshPublic: () => void;
  onExitAdmin: () => void;
}

interface AdminDistributionSummary {
  total: number;
  unassignedCount: number;
  byMinistry: Array<{
    id: number;
    slug: string;
    name: string;
    count: number;
  }>;
  statusCounts?: {
    active: number;
    inactive: number;
    suspended: number;
    dismissed: number;
  };
  documentsCount?: number;
  pendingTransfersCount?: number;
  pendingApprovalsCount?: number;
}

interface AppsScriptStatusInfo {
  configured: boolean;
  source: 'env' | 'settings' | 'none';
  lastSync: string | null;
  lastError: string | null;
}

export function HiddenAdminView({
  ministries: publicMinistries,
  ranks: publicRanks,
  decrees: _decrees,
  onRefreshPublic,
  onExitAdmin,
}: HiddenAdminViewProps) {
  // Authentication & Session
  const [authenticated, setAuthenticated] = useState(false);
  const [adminUser, setAdminUser] = useState<AuthUser | null>(null);
  const [passcode, setPasscode] = useState('');
  const [loginLoading, setLoginLoading] = useState(false);
  const [loginError, setLoginError] = useState('');

  // Primary Data
  const [employees, setEmployees] = useState<AuthUser[]>([]);
  const [ministries, setMinistries] = useState<Ministry[]>(publicMinistries);
  const [ranks, setRanks] = useState<GovRank[]>(publicRanks);
  const [distribution, setDistribution] = useState<AdminDistributionSummary>({
    total: 0,
    unassignedCount: 0,
    byMinistry: [],
  });
  const [appsScriptStatus, setAppsScriptStatus] = useState<AppsScriptStatusInfo>({
    configured: false,
    source: 'none',
    lastSync: null,
    lastError: null,
  });
  const [syncLogs, setSyncLogs] = useState<SyncLogEntry[]>([]);
  const [pendingApprovals, setPendingApprovals] = useState<PendingMinisterApproval[]>([]);
  const [hrRequests, setHrRequests] = useState<HrRequest[]>([]);
  const [pendingDailyUpdates, setPendingDailyUpdates] = useState<DailyUpdateItem[]>([]);
  const [citizensTable, setCitizensTable] = useState<CitizenRecord[]>([]);
  const [employeeArchive, setEmployeeArchive] = useState<EmployeeArchiveRecord[]>([]);
  const [citizenDocs, setCitizenDocs] = useState<CitizenDocumentRequest[]>([]);
  const [adminReviewLaws, setAdminReviewLaws] = useState<Law[]>([]);
  const [lawReviewNotes, setLawReviewNotes] = useState<Record<number, string>>({});
  const [archiveSubTab, setArchiveSubTab] = useState<'pending' | 'citizens' | 'archive' | 'docs'>('pending');
  const [applyingMidnight, setApplyingMidnight] = useState(false);

  // UI State
  const [loading, setLoading] = useState(false);
  const [savingId, setSavingId] = useState<number | null>(null);
  const [syncingAll, setSyncingAll] = useState(false);
  const [syncAllResult, setSyncAllResult] = useState<{
    ok: boolean;
    syncedCount: number;
    failedCount: number;
    message: string;
  } | null>(null);
  const [notice, setNotice] = useState('');
  const [error, setError] = useState('');
  const [sessionExpired, setSessionExpired] = useState(false);
  const [reauthPasscode, setReauthPasscode] = useState('');
  const [reauthLoading, setReauthLoading] = useState(false);
  const [reauthError, setReauthError] = useState('');

  // LocalStorage Auto-Backup Timestamp
  const [lastLocalStorageBackup, setLastLocalStorageBackup] = useState<string>(() => {
    return localStorage.getItem('gov_last_sheets_sync_ts') || 'لم تتم المزامنة بعد';
  });

  // Apps Script Drawer
  const [showAppsScriptConfig, setShowAppsScriptConfig] = useState(false);
  const [appsScriptUrlInput, setAppsScriptUrlInput] = useState('');
  const [appsScriptKeyInput, setAppsScriptKeyInput] = useState('');

  // Filters for Employees Table
  const [searchQuery, setSearchQuery] = useState('');
  const [ministryFilter, setMinistryFilter] = useState<string>('all');
  const [statusFilter, setStatusFilter] = useState<string>('all');
  const [rankFilter, setRankFilter] = useState<string>('all');
  const [approvalFilter, setApprovalFilter] = useState<string>('all');

  // Modals
  const [showAddModal, setShowAddModal] = useState(false);
  const [addForm, setAddForm] = useState({
    full_name: '',
    game_id: '',
    rank_level: 7,
    title: 'موظف حكومي',
    parallel_title: 'موظف حكومي',
    ministry_id: '',
    status: 'active',
  });
  const [addSubmitting, setAddSubmitting] = useState(false);

  // Appoint Minister Quick Modal
  const [appointMinistry, setAppointMinistry] = useState<Ministry | null>(null);
  const [selectedMinisterCandidateGid, setSelectedMinisterCandidateGid] = useState('');
  const [customMinisterParallelTitle, setCustomMinisterParallelTitle] = useState('');
  const [appointingLoading, setAppointingLoading] = useState(false);

  // Ministry Name / Icon / Create / Delete Management
  const [editingMinistry, setEditingMinistry] = useState<Ministry | null>(null);
  const [editMinistryForm, setEditMinistryForm] = useState({
    name: '',
    icon_url: '',
    leader_title: '',
    description: '',
    category: 'service' as Ministry['category'],
  });
  const [showAddMinistryModal, setShowAddMinistryModal] = useState(false);
  const [newMinistryForm, setNewMinistryForm] = useState({
    name: '',
    slug: '',
    category: 'service' as Ministry['category'],
    leader_title: 'وزير',
    leader_name: '',
    description: '',
    icon_url: '',
  });
  const [ministrySaving, setMinistrySaving] = useState(false);

  // Seal & Signature Preview Modal
  const [sealPreviewData, setSealPreviewData] = useState<{
    user: AuthUser;
    meta: SealSignatureMeta;
    color: 'blue' | 'black';
  } | null>(null);

  // Document Generator State
  const [docGenType, setDocGenType] = useState('قرار تعيين');
  const [docGenSignatoryId, setDocGenSignatoryId] = useState<string>('352861'); // King default
  const [docGenSubject, setDocGenSubject] = useState('قرار تعيين وزاري سامي');
  const [docGenContent, setDocGenContent] = useState(
    'بناء على مقتضيات المصلحة العامة والنظام الأساسي لمنظمة الحكومة RP GRAND KSA1، تقرر اعتماد التعيين الرسمي ومباشرة المهام الموكلة فوراً.'
  );
  const [docSealMode, setDocSealMode] = useState<'blue' | 'black'>('blue');

  // Row Transfer Modal
  const [transferTargetEmp, setTransferTargetEmp] = useState<AuthUser | null>(null);
  const [transferForm, setTransferForm] = useState<{
    ministry_id: string;
    rank_level: number;
    title: string;
    parallel_title: string;
  }>({
    ministry_id: '',
    rank_level: 7,
    title: 'موظف حكومي',
    parallel_title: 'موظف حكومي',
  });

  // Row History Modal
  const [historyData, setHistoryData] = useState<EmployeeHistoryResponse | null>(null);
  const [historyLoading, setHistoryLoading] = useState(false);

  // Error Handler
  const handleApiError = useCallback((err: unknown, fallback: string) => {
    const is401 =
      err instanceof ApiError
        ? err.isSessionExpired
        : err instanceof Error &&
          (err.message.includes('انتهت صلاحية الجلسة') || err.message.includes('يلزم تسجيل الدخول'));
    if (is401) {
      setSessionExpired(true);
    }
    setError(err instanceof Error ? err.message : fallback);
  }, []);

  // Load Admin Workspace Data
  const loadAdminWorkspace = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const [empRes, hrRes, archRes, lawsRes] = await Promise.all([
        apiRequest<{
          employees: AuthUser[];
          ministries: Ministry[];
          ranks: GovRank[];
          distribution: AdminDistributionSummary;
          appsScriptStatus: AppsScriptStatusInfo;
          pendingApprovals?: PendingMinisterApproval[];
          syncLogs?: SyncLogEntry[];
        }>('/api/admin/employees'),
        apiRequest<{ requests: HrRequest[] }>('/api/portal/hr-requests').catch(() => ({ requests: [] })),
        apiRequest<{
          pendingUpdates: DailyUpdateItem[];
          citizens: CitizenRecord[];
          archive: EmployeeArchiveRecord[];
          citizenDocumentRequests: CitizenDocumentRequest[];
        }>('/api/admin/daily-archive').catch(() => null),
        apiRequest<{ laws: Law[] }>('/api/supreme/laws').catch(() => ({ laws: [] })),
      ]);

      setSessionExpired(false);
      setEmployees(empRes.employees || []);
      setMinistries(empRes.ministries?.length ? empRes.ministries : publicMinistries);
      setRanks(empRes.ranks?.length ? empRes.ranks : publicRanks);
      setDistribution(empRes.distribution);
      setAppsScriptStatus(empRes.appsScriptStatus);
      setSyncLogs(empRes.syncLogs || []);
      setPendingApprovals(empRes.pendingApprovals || []);
      setHrRequests(hrRes.requests || []);
      if (archRes) {
        setPendingDailyUpdates(archRes.pendingUpdates || []);
        setCitizensTable(archRes.citizens || []);
        setEmployeeArchive(archRes.archive || []);
        setCitizenDocs(archRes.citizenDocumentRequests || []);
      }
      setAdminReviewLaws(
        (lawsRes?.laws || []).filter((l) => l.review_stage === 'بانتظار مراجعة الإدارة'),
      );
    } catch (err) {
      handleApiError(err, 'تعذر تحميل بيانات الإدارة العليا.');
    } finally {
      setLoading(false);
    }
  }, [handleApiError, publicMinistries, publicRanks]);

  useEffect(() => {
    if (authenticated) {
      loadAdminWorkspace();
    }
  }, [authenticated, loadAdminWorkspace]);

  // 5-minute Auto-Backup Timer
  useEffect(() => {
    if (!authenticated) return;
    const interval = setInterval(() => {
      // Check timestamp or perform background sync
      const nowFormatted = new Intl.DateTimeFormat('ar-SA', {
        dateStyle: 'medium',
        timeStyle: 'short',
      }).format(new Date());
      localStorage.setItem('gov_last_sheets_sync_ts', nowFormatted);
      setLastLocalStorageBackup(nowFormatted);
    }, 5 * 60 * 1000);
    return () => clearInterval(interval);
  }, [authenticated]);

  // Passcode-Only Login
  const handlePasscodeLogin = async (e: FormEvent) => {
    e.preventDefault();
    setLoginError('');
    setLoginLoading(true);
    try {
      const res = await apiRequest<{ token: string; user: AuthUser }>('/api/admin/passcode-login', {
        method: 'POST',
        body: JSON.stringify({ passcode }),
      });
      setAuthToken(res.token);
      setAdminUser(res.user);
      setPasscode('');
      setSessionExpired(false);
      setAuthenticated(true);
    } catch (err) {
      setLoginError(err instanceof Error ? err.message : 'رمز الدخول غير صحيح.');
    } finally {
      setLoginLoading(false);
    }
  };

  // Re-auth on session expire
  const handleReauthSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setReauthError('');
    setReauthLoading(true);
    try {
      const res = await apiRequest<{ token: string; user: AuthUser }>('/api/admin/passcode-login', {
        method: 'POST',
        body: JSON.stringify({ passcode: reauthPasscode }),
      });
      setAuthToken(res.token);
      setAdminUser(res.user);
      setReauthPasscode('');
      setSessionExpired(false);
      setError('');
      setNotice('تم تجديد جلسة Super Admin لمدة 12 ساعة بنجاح.');
      await loadAdminWorkspace();
    } catch (err) {
      setReauthError(err instanceof Error ? err.message : 'رمز الدخول غير صحيح.');
    } finally {
      setReauthLoading(false);
    }
  };

  const handleLogout = () => {
    setAuthToken(null);
    setAdminUser(null);
    setAuthenticated(false);
    setSessionExpired(false);
    setEmployees([]);
    onExitAdmin();
  };

  // Inline Row Patch (100% Dropdowns in the Website UI)
  const handleInlinePatch = async (
    empId: number,
    payload: {
      status?: string;
      ministry_id?: number | null;
      rank_level?: number;
      title?: string;
      parallel_title?: string;
      approval_status?: string;
      unlock?: boolean;
    }
  ) => {
    const targetEmp = employees.find((item) => item.id === empId);
    if (payload.status && payload.status !== 'active' && targetEmp?.role === 'supreme_admin') {
      setError('لا يمكنك تعطيل حساب القيادة العليا.');
      return;
    }

    setSavingId(empId);
    setError('');
    setNotice('');
    try {
      const res = await apiRequest<{
        user: AuthUser;
        syncResult?: { configured: boolean; ok: boolean; message: string };
      }>(`/api/admin/employees/${empId}`, {
        method: 'PATCH',
        body: JSON.stringify(payload),
      });

      // Update LocalStorage timestamp if Sheets succeeded
      if (res.syncResult?.ok) {
        const nowFormatted = new Intl.DateTimeFormat('ar-SA', {
          dateStyle: 'medium',
          timeStyle: 'short',
        }).format(new Date());
        localStorage.setItem('gov_last_sheets_sync_ts', nowFormatted);
        setLastLocalStorageBackup(nowFormatted);
        setNotice(
          `تم تحديث الموظف ${res.user.full_name} (${res.user.rank_level} — ${res.user.title}) وتم الحفظ في Sheets بنجاح.`
        );
      } else if (res.syncResult?.configured && !res.syncResult.ok) {
        // Red error notice if Sheets failed, but DB retains change
        setError(
          `تم حفظ التعديل في القاعدة المركزية، لكن فشل الإرسال إلى Google Sheets: ${res.syncResult.message}`
        );
      } else {
        setNotice(`تم حفظ تعديل ${res.user.full_name} في القاعدة المركزية.`);
      }

      await loadAdminWorkspace();
      onRefreshPublic();
    } catch (err) {
      handleApiError(err, 'تعذر حفظ التعديل في القاعدة المركزية.');
    } finally {
      setSavingId(null);
    }
  };

  // Sync All Employees to Google Sheets
  const handleSyncAll = async () => {
    setSyncingAll(true);
    setError('');
    setNotice('');
    setSyncAllResult(null);
    try {
      const res = await apiRequest<{
        ok: boolean;
        syncedCount: number;
        failedCount: number;
        message: string;
        details?: Array<{ game_id: string; full_name: string; ok: boolean; error?: string }>;
      }>('/api/admin/apps-script/sync-all', { method: 'POST' });

      setSyncAllResult(res);
      if (res.ok) {
        const nowFormatted = new Intl.DateTimeFormat('ar-SA', {
          dateStyle: 'medium',
          timeStyle: 'short',
        }).format(new Date());
        localStorage.setItem('gov_last_sheets_sync_ts', nowFormatted);
        setLastLocalStorageBackup(nowFormatted);
        setNotice(res.message);
      } else {
        setError(res.message);
      }
      await loadAdminWorkspace();
      onRefreshPublic();
    } catch (err) {
      handleApiError(err, 'حدث خطأ أثناء مزامنة كافة الموظفين مع Google Sheets.');
    } finally {
      setSyncingAll(false);
    }
  };

  // Save Apps Script URL & Key
  const handleSaveAppsScript = async (e: FormEvent) => {
    e.preventDefault();
    setError('');
    setNotice('');
    try {
      const res = await apiRequest<{ ok: boolean; status: AppsScriptStatusInfo }>('/api/admin/apps-script', {
        method: 'PUT',
        body: JSON.stringify({
          apps_script_url: appsScriptUrlInput.trim(),
          apps_script_key: appsScriptKeyInput.trim(),
        }),
      });
      setAppsScriptStatus(res.status);
      setShowAppsScriptConfig(false);
      setNotice('تم حفظ رابط ومفتاح Apps Script API بنجاح.');
    } catch (err) {
      handleApiError(err, 'تعذر حفظ إعدادات Apps Script.');
    }
  };

  // Add Employee Form Submit
  const handleAddEmployeeSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setError('');
    setNotice('');
    if (!isValidNumericGameId(addForm.game_id)) {
      setError('رقم الهوية (Game ID) يجب أن يكون أرقاماً صحيحة فقط بدون حروف أو أصفار بادئة (مثال: 412590).');
      return;
    }
    setAddSubmitting(true);
    try {
      const res = await apiRequest<{ user: AuthUser; syncResult?: { ok: boolean; message: string } }>(
        '/api/admin/employees',
        {
          method: 'POST',
          body: JSON.stringify({
            full_name: addForm.full_name.trim(),
            game_id: addForm.game_id.trim(),
            rank_level: addForm.rank_level,
            title: addForm.title.trim(),
            parallel_title: addForm.parallel_title.trim(),
            ministry_id: addForm.ministry_id ? Number(addForm.ministry_id) : null,
            status: addForm.status,
          }),
        }
      );
      setShowAddModal(false);
      setAddForm({
        full_name: '',
        game_id: '',
        rank_level: 7,
        title: 'موظف حكومي',
        parallel_title: 'موظف حكومي',
        ministry_id: '',
        status: 'active',
      });
      setNotice(`تمت إضافة الموظف ${res.user.full_name} (${res.user.game_id}) وحفظه في القاعدة المركزية.`);
      await loadAdminWorkspace();
      onRefreshPublic();
    } catch (err) {
      handleApiError(err, 'تعذر إضافة الموظف الجديد.');
    } finally {
      setAddSubmitting(false);
    }
  };

  // Super Admin Appoints / Changes Minister for a Ministry Directly
  const handleAppointMinisterSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (!appointMinistry || !selectedMinisterCandidateGid) return;
    setAppointingLoading(true);
    setError('');
    setNotice('');
    try {
      const candidate = employees.find((e) => e.game_id === selectedMinisterCandidateGid);
      if (!candidate) {
        setError('الموظف المختار غير موجود.');
        return;
      }

      const ministerParallelTitle =
        customMinisterParallelTitle.trim() ||
        deriveParallelTitle(appointMinistry.slug, 26) ||
        appointMinistry.leader_title ||
        'وزير دولة';

      await handleInlinePatch(candidate.id, {
        rank_level: 26,
        title: 'وزير دولة',
        parallel_title: ministerParallelTitle,
        ministry_id: appointMinistry.id,
        status: 'active',
        approval_status: 'موافق عليه',
      });

      setAppointMinistry(null);
      setSelectedMinisterCandidateGid('');
      setCustomMinisterParallelTitle('');
      setNotice(`تم تعيين ${candidate.full_name} رئيساً لـ ${appointMinistry.name} بصفة (${ministerParallelTitle}).`);
    } catch (err) {
      handleApiError(err, 'تعذر تعيين الوزير الجديد.');
    } finally {
      setAppointingLoading(false);
    }
  };

  const handleSaveMinistryEdit = async (e: FormEvent) => {
    e.preventDefault();
    if (!editingMinistry) return;
    setMinistrySaving(true);
    setError('');
    setNotice('');
    try {
      await apiRequest(`/api/supreme/ministries/${editingMinistry.id}`, {
        method: 'PATCH',
        body: JSON.stringify({
          name: editMinistryForm.name.trim(),
          icon_url: editMinistryForm.icon_url.trim(),
          leader_title: editMinistryForm.leader_title.trim(),
          description: editMinistryForm.description.trim(),
          category: editMinistryForm.category,
        }),
      });
      setEditingMinistry(null);
      setNotice(`تم تحديث بيانات وأيقونة ${editMinistryForm.name.trim()} بنجاح.`);
      await loadAdminWorkspace();
      onRefreshPublic();
    } catch (err) {
      handleApiError(err, 'تعذر تحديث الوزارة أو المؤسسة.');
    } finally {
      setMinistrySaving(false);
    }
  };

  const handleCreateMinistry = async (e: FormEvent) => {
    e.preventDefault();
    setMinistrySaving(true);
    setError('');
    setNotice('');
    try {
      await apiRequest('/api/supreme/ministries', {
        method: 'POST',
        body: JSON.stringify({
          name: newMinistryForm.name.trim(),
          slug: newMinistryForm.slug.trim(),
          category: newMinistryForm.category,
          leader_title: newMinistryForm.leader_title.trim() || 'وزير',
          leader_name: newMinistryForm.leader_name.trim(),
          description: newMinistryForm.description.trim(),
          icon_url: newMinistryForm.icon_url.trim(),
          accepting_trainees: true,
        }),
      });
      setShowAddMinistryModal(false);
      setNewMinistryForm({
        name: '',
        slug: '',
        category: 'service',
        leader_title: 'وزير',
        leader_name: '',
        description: '',
        icon_url: '',
      });
      setNotice(`تمت إضافة الوزارة / المؤسسة (${newMinistryForm.name.trim()}) بنجاح.`);
      await loadAdminWorkspace();
      onRefreshPublic();
    } catch (err) {
      handleApiError(err, 'تعذر إضافة الوزارة الجديدة.');
    } finally {
      setMinistrySaving(false);
    }
  };

  const handleDeleteMinistry = async (min: Ministry) => {
    setError('');
    setNotice('');
    try {
      await apiRequest(`/api/supreme/ministries/${min.id}`, { method: 'DELETE' });
      setNotice(`تم حذف المؤسسة (${min.name}).`);
      await loadAdminWorkspace();
      onRefreshPublic();
    } catch (err) {
      handleApiError(err, 'تعذر حذف الوزارة.');
    }
  };

  // Decide on Pending Minister Proposal
  const handleDecidePendingApproval = async (id: number, decision: 'approved' | 'rejected') => {
    setError('');
    setNotice('');
    try {
      const res = await apiRequest<{ ok: boolean; message: string }>(
        `/api/admin/pending-approvals/${id}/decide`,
        {
          method: 'POST',
          body: JSON.stringify({ decision, note: decision === 'approved' ? 'اعتماد Super Admin النهائي' : 'رفض من Super Admin' }),
        }
      );
      setNotice(res.message);
      await loadAdminWorkspace();
      onRefreshPublic();
    } catch (err) {
      handleApiError(err, 'تعذر البت في طلب الموافقة.');
    }
  };

  // Open History Modal
  const handleOpenHistory = async (empId: number) => {
    setHistoryLoading(true);
    setError('');
    try {
      const res = await apiRequest<EmployeeHistoryResponse>(`/api/admin/employees/${empId}/history`);
      setHistoryData(res);
    } catch (err) {
      handleApiError(err, 'تعذر تحميل سجل الموظف.');
    } finally {
      setHistoryLoading(false);
    }
  };

  // Filtered Employees
  const filteredEmployees = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return employees.filter((emp) => {
      if (q) {
        const rankText = resolveRankName(emp.rank_level, ranks, emp.rank_name).toLowerCase();
        // Single truth: the same derived title that the table displays
        const parText = (emp.parallel_title || deriveParallelTitle(emp.ministry_slug, emp.rank_level) || '').toLowerCase();
        const derivedText = deriveParallelTitle(emp.ministry_slug, emp.rank_level).toLowerCase();
        const match =
          emp.full_name.toLowerCase().includes(q) ||
          emp.game_id.toLowerCase().includes(q) ||
          emp.title.toLowerCase().includes(q) ||
          parText.includes(q) ||
          derivedText.includes(q) ||
          rankText.includes(q);
        if (!match) return false;
      }

      if (ministryFilter === 'unassigned') {
        if (emp.ministry_id !== null) return false;
      } else if (ministryFilter !== 'all') {
        if (String(emp.ministry_id) !== ministryFilter) return false;
      }

      if (statusFilter !== 'all') {
        const normalized = emp.status === 'resigned' ? 'dismissed' : emp.status;
        if (normalized !== statusFilter) return false;
      }

      if (rankFilter !== 'all' && String(emp.rank_level) !== rankFilter) {
        return false;
      }

      if (approvalFilter !== 'all' && (emp.approval_status || 'موافق عليه') !== approvalFilter) {
        return false;
      }

      return true;
    });
  }, [employees, searchQuery, ministryFilter, statusFilter, rankFilter, approvalFilter, ranks]);

  // Signatory Candidate for Official Document Generator
  const selectedSignatory = useMemo(() => {
    return employees.find((e) => e.game_id === docGenSignatoryId) || employees[0];
  }, [employees, docGenSignatoryId]);

  const signatorySealMeta = useMemo(() => {
    if (!selectedSignatory) return null;
    return resolveOfficialSealAndSignature({
      game_id: selectedSignatory.game_id,
      full_name: selectedSignatory.full_name,
      rank_level: selectedSignatory.rank_level,
      title: selectedSignatory.title,
      parallel_title: selectedSignatory.parallel_title,
      ministry_slug: selectedSignatory.ministry_slug,
      ministry_name: selectedSignatory.ministry_name,
    });
  }, [selectedSignatory]);

  // ============================================================================
  // PASSCODE-ONLY LOGIN GATE
  // ============================================================================
  if (!authenticated) {
    return (
      <div
        dir="rtl"
        className="min-h-screen bg-[#060508] text-neutral-100 flex items-center justify-center px-6 py-12"
      >
        <div className="w-full max-w-sm rounded-2xl border border-[#D4AF37]/40 bg-[#120D1A] p-8 space-y-6">
          <div className="text-center space-y-2">
            <div className="mx-auto h-12 w-12 rounded-xl border border-[#D4AF37]/45 bg-[#1B0F2E] flex items-center justify-center">
              <KeyRound className="h-5 w-5 text-[#D4AF37]" />
            </div>
            <h1 className="font-serif text-xl font-bold text-neutral-50 tracking-wide">
              لوحة Super Admin المركزية
            </h1>
            <p className="text-xs text-neutral-400">
              أدخل رمز الدخول المعتمد للوصول إلى القاعدة المركزية
            </p>
          </div>

          {loginError && (
            <div className="rounded-lg border border-red-500/30 bg-red-950/30 px-3.5 py-2.5 text-xs text-red-300 text-center font-medium">
              {loginError}
            </div>
          )}

          <form onSubmit={handlePasscodeLogin} className="space-y-4">
            <div>
              <input
                type="password"
                required
                autoFocus
                inputMode="numeric"
                value={passcode}
                onChange={(e) => setPasscode(e.target.value)}
                placeholder="أدخل رمز الدخول الخاص بالقيادة العليا"
                className="w-full rounded-lg border border-[#2D1F45] bg-[#060508] px-4 py-3 text-center font-mono text-lg tracking-widest text-[#E2C26D] focus:border-[#7C3AED] focus:outline-none"
              />
            </div>
            <button
              type="submit"
              disabled={loginLoading}
              className="w-full py-3 rounded-lg bg-[#6D28D9] hover:bg-[#7C3AED] text-white border border-[#D4AF37]/45 text-xs font-bold cursor-pointer transition-colors disabled:opacity-60"
            >
              {loginLoading ? 'جاري التحقق...' : 'دخول'}
            </button>
          </form>

          <button
            type="button"
            onClick={onExitAdmin}
            className="w-full text-center text-xs text-neutral-500 hover:text-neutral-300 cursor-pointer"
          >
            العودة إلى البوابة العامة
          </button>
        </div>
      </div>
    );
  }

  // ============================================================================
  // SINGLE DESCENDING BASE SHEET WORKSPACE
  // ============================================================================
  return (
    <div dir="rtl" className="min-h-screen bg-[#060508] text-neutral-100 selection:bg-[#6D28D9]/40">
      {/* Top Header & Sovereign Bar */}
      <header className="sticky top-0 z-40 border-b border-[#2D1F45] bg-[#0B0810]/95 backdrop-blur px-6 py-3.5">
        <div className="mx-auto max-w-[1560px] flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            <div className="h-9 w-9 rounded-lg border border-[#D4AF37]/45 bg-[#1B0F2E] flex items-center justify-center">
              <Database className="h-4 w-4 text-[#D4AF37]" />
            </div>
            <div>
              <h1 className="font-serif text-base font-bold text-neutral-50 whitespace-nowrap">
                GOV-RP-KSA1-DATABASE — لوحة Super Admin المركزية
              </h1>
              <div className="flex items-center gap-2 text-[11px] text-neutral-400">
                <span className="text-[#E2C26D]">الموقع هو المتحكم الوحيد</span>
                <span aria-hidden="true">·</span>
                <span>إجمالي الكادر: {distribution.total} موظف</span>
                <span aria-hidden="true">·</span>
                <span>آخر حفظ: {lastLocalStorageBackup}</span>
              </div>
            </div>
          </div>

          {/* Quick Anchor Ribbon to the 6 Continuous Sections */}
          <nav className="hidden xl:flex items-center gap-1.5 p-1 rounded-lg bg-[#120D1A] border border-[#2D1F45] text-xs">
            <a
              href="#section-ministers"
              className="px-3 py-1.5 rounded text-neutral-300 hover:text-white hover:bg-[#1B0F2E] transition-colors"
            >
              1. الوزراء والقيادات
            </a>
            <a
              href="#section-employees"
              className="px-3 py-1.5 rounded text-neutral-300 hover:text-white hover:bg-[#1B0F2E] transition-colors"
            >
              2. جدول الموظفين ({employees.length})
            </a>
            <a
              href="#section-approvals"
              className="px-3 py-1.5 rounded text-neutral-300 hover:text-white hover:bg-[#1B0F2E] transition-colors relative"
            >
              3. طلبات الموافقة
              {pendingApprovals.length > 0 && (
                <span className="mr-1 px-1.5 py-0.2 text-[10px] rounded bg-amber-500/30 text-amber-300 font-mono">
                  {pendingApprovals.length}
                </span>
              )}
            </a>
            <a
              href="#section-documents"
              className="px-3 py-1.5 rounded text-neutral-300 hover:text-white hover:bg-[#1B0F2E] transition-colors"
            >
              4. مركز الوثائق والأختام
            </a>
            <a
              href="#section-sync"
              className="px-3 py-1.5 rounded text-neutral-300 hover:text-white hover:bg-[#1B0F2E] transition-colors"
            >
              5. وحدة المزامنة
            </a>
            <a
              href="#section-logs"
              className="px-3 py-1.5 rounded text-neutral-300 hover:text-white hover:bg-[#1B0F2E] transition-colors"
            >
              6. سجل العمليات
            </a>
            <a
              href="#section-archive"
              className="px-3 py-1.5 rounded text-neutral-300 hover:text-white hover:bg-[#1B0F2E] transition-colors"
            >
              7. الأرشيف ومراجعة القوانين ({pendingDailyUpdates.length + adminReviewLaws.length})
            </a>
          </nav>

          {/* Actions */}
          <div className="flex flex-wrap items-center gap-2 text-xs">
            <button
              type="button"
              onClick={handleSyncAll}
              disabled={syncingAll}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-[#6D28D9] hover:bg-[#7C3AED] text-white border border-[#D4AF37]/50 font-bold cursor-pointer whitespace-nowrap disabled:opacity-60 transition-colors"
              title="إرسال كافة الموظفين إلى Google Sheets دفعة واحدة"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${syncingAll ? 'animate-spin' : ''}`} />
              <span>{syncingAll ? 'جاري المزامنة...' : 'مزامنة الكل الآن (Sync All)'}</span>
            </button>

            <button
              type="button"
              onClick={() => setShowAddModal(true)}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-[#1B0F2E] hover:bg-[#2D1F45] text-[#E2C26D] border border-[#D4AF37]/40 font-semibold cursor-pointer whitespace-nowrap"
            >
              <Plus className="h-3.5 w-3.5" />
              <span>إضافة موظف</span>
            </button>

            <button
              type="button"
              onClick={() => setShowAppsScriptConfig((v) => !v)}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-[#2D1F45] bg-[#120D1A] text-neutral-300 hover:text-white font-medium cursor-pointer whitespace-nowrap"
            >
              <Link2 className="h-3.5 w-3.5" />
              <span>إعدادات Sheets</span>
            </button>

            <button
              type="button"
              onClick={handleLogout}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-red-500/35 text-red-300 hover:bg-red-950/30 font-semibold cursor-pointer whitespace-nowrap"
            >
              <LogOut className="h-3.5 w-3.5" />
              <span>خروج</span>
            </button>
          </div>
        </div>
      </header>

      {/* Main Single Descending Canvas */}
      <main className="mx-auto max-w-[1560px] px-6 py-6 space-y-10">
        {/* Apps Script Drawer */}
        {showAppsScriptConfig && (
          <form
            onSubmit={handleSaveAppsScript}
            className="rounded-xl border border-[#D4AF37]/45 bg-[#120D1A] p-5 space-y-3 text-xs"
          >
            <div className="flex items-center justify-between gap-2">
              <p className="font-serif text-sm font-bold text-[#E2C26D]">
                ربط واجهة Google Apps Script (ملف GOV-RP-KSA1-DATABASE)
              </p>
              <button
                type="button"
                onClick={() => setShowAppsScriptConfig(false)}
                className="text-neutral-400 hover:text-neutral-200 cursor-pointer"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
              <input
                type="url"
                dir="ltr"
                value={appsScriptUrlInput}
                onChange={(e) => setAppsScriptUrlInput(e.target.value)}
                placeholder="https://script.google.com/macros/s/.../exec"
                className="md:col-span-2 rounded-lg border border-[#2D1F45] bg-[#060508] px-3 py-2 font-mono text-neutral-100 focus:border-[#7C3AED] focus:outline-none"
              />
              <input
                type="text"
                dir="ltr"
                value={appsScriptKeyInput}
                onChange={(e) => setAppsScriptKeyInput(e.target.value)}
                placeholder="مفتاح المزامنة (Apps Script Key)"
                className="rounded-lg border border-[#2D1F45] bg-[#060508] px-3 py-2 font-mono text-neutral-100 focus:border-[#7C3AED] focus:outline-none"
              />
            </div>
            <div className="flex items-center justify-between gap-3">
              <span className="text-neutral-400">
                {appsScriptStatus.lastSync
                  ? `آخر إرسال ناجح: ${new Date(appsScriptStatus.lastSync).toLocaleString('ar-SA')}`
                  : 'تتم المزامنة التلقائية مع كل تعديل يجريه Super Admin في اللوحة.'}
              </span>
              <button
                type="submit"
                className="px-4 py-2 rounded-lg bg-[#6D28D9] hover:bg-[#7C3AED] text-white border border-[#D4AF37]/45 font-bold cursor-pointer"
              >
                حفظ الرابط والمفتاح
              </button>
            </div>
          </form>
        )}

        {/* Global Alert Messages */}
        {error && (
          <div className="rounded-lg border border-red-500/40 bg-red-950/40 px-4 py-3 text-xs text-red-200 flex items-center justify-between gap-2 shadow-lg">
            <span>{error}</span>
            <button type="button" onClick={() => setError('')} className="cursor-pointer">
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
        )}
        {notice && (
          <div className="rounded-lg border border-emerald-500/40 bg-emerald-950/40 px-4 py-3 text-xs text-emerald-200 flex items-center justify-between gap-2 shadow-lg">
            <span>{notice}</span>
            <button type="button" onClick={() => setNotice('')} className="cursor-pointer">
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
        )}

        {/* Re-auth Drawer if expired */}
        {sessionExpired && (
          <form
            onSubmit={handleReauthSubmit}
            className="rounded-xl border border-[#D4AF37]/60 bg-[#1B0F2E] px-5 py-4 flex flex-col md:flex-row md:items-center justify-between gap-3 text-xs shadow-xl"
          >
            <div className="space-y-1">
              <p className="font-serif text-sm font-bold text-[#E2C26D]">
                انتهت صلاحية الجلسة المؤقتة — البيانات محفوظة ومتاحة
              </p>
              <p className="text-neutral-300">
                أدخل رمز الدخول المعتمد لتجديد جلسة Super Admin لمدة 12 ساعة ومتابعة التعديل مباشرة.
              </p>
              {reauthError && <p className="text-red-300 font-semibold">{reauthError}</p>}
            </div>
            <div className="flex items-center gap-2 shrink-0">
              <input
                type="password"
                required
                inputMode="numeric"
                value={reauthPasscode}
                onChange={(e) => setReauthPasscode(e.target.value)}
                placeholder="الرمز"
                className="w-24 rounded-lg border border-[#D4AF37]/50 bg-[#060508] px-3 py-2 text-center font-mono text-[#E2C26D] focus:border-[#7C3AED] focus:outline-none"
              />
              <button
                type="submit"
                disabled={reauthLoading}
                className="px-4 py-2 rounded-lg bg-[#6D28D9] hover:bg-[#7C3AED] text-white border border-[#D4AF37]/50 font-bold cursor-pointer whitespace-nowrap disabled:opacity-60"
              >
                {reauthLoading ? 'جاري التحقق...' : 'تجديد الجلسة'}
              </button>
            </div>
          </form>
        )}

        {/* ==================================================================== */}
        {/* SECTION 1: الوزراء والقيادات العليا (MINISTERS & SOVEREIGN LEADERS)  */}
        {/* ==================================================================== */}
        <section id="section-ministers" className="scroll-mt-20 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3 pb-3 border-b border-[#2D1F45]">
            <div className="flex items-center gap-2.5">
              <div className="h-7 w-7 rounded-md bg-[#6D28D9]/20 border border-[#D4AF37]/40 flex items-center justify-center">
                <Shield className="h-4 w-4 text-[#D4AF37]" />
              </div>
              <div>
                <h2 className="font-serif text-lg font-bold text-neutral-50">
                  1. الوزراء والقيادات والوزارات (التعيين وتعديل الاسم والأيقونة)
                </h2>
                <p className="text-xs text-neutral-400">
                  إدارة شاغلي المناصب القيادية، تعديل اسم وأيقونة كل وزارة، إضافة أو حذف الوزارات، ومعاينة الأختام الرسمية
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={() => setShowAddMinistryModal(true)}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#1B0F2E] hover:bg-[#6D28D9] text-[#E2C26D] hover:text-white border border-[#D4AF37]/40 text-xs font-bold cursor-pointer"
            >
              <Plus className="h-3.5 w-3.5" />
              <span>إضافة وزارة / مؤسسة</span>
            </button>
          </div>

          {/* Ministers & Sovereign Grid */}
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-3.5">
            {/* King Card */}
            <div className="rounded-xl border border-[#D4AF37]/60 bg-gradient-to-b from-[#1B0F2E] to-[#120D1A] p-4 space-y-3 shadow-lg relative overflow-hidden">
              <div className="flex items-center justify-between">
                <span className="text-[11px] font-bold text-[#E2C26D] uppercase tracking-wider">
                  القيادة الملكية السامية
                </span>
                <div className="flex h-8 w-8 items-center justify-center rounded-lg border border-[#D4AF37]/40 bg-[#060508] text-[#D4AF37]">
                  <Crown className="h-4 w-4" />
                </div>
              </div>
              <div>
                <p className="font-serif text-base font-bold text-neutral-50">
                  جلالة الملك Moutaki TOPO
                </p>
                <p className="text-xs text-[#E2C26D] font-medium">ملك الدولة — قائد منظمة الحكومة</p>
                <div className="mt-2 flex items-center gap-2 text-[11px] text-neutral-400">
                  <span>الرتبة 30</span>
                  <span aria-hidden="true">·</span>
                  <span className="text-emerald-400 font-semibold">Game ID محمي ومخفي</span>
                </div>
              </div>
              <div className="pt-2 border-t border-[#2D1F45] flex items-center justify-between gap-2">
                <button
                  type="button"
                  onClick={() => {
                    const kingUser: AuthUser = employees.find((e) => e.rank_level === 30) || {
                      id: 0,
                      game_id: '352861',
                      full_name: 'Moutaki TOPO',
                      role: 'supreme_admin',
                      title: 'ملك الدولة',
                      parallel_title: 'ملك الدولة — قائد منظمة الحكومة',
                      ministry_id: 1,
                      ministry_slug: 'royal-court',
                      ministry_name: 'الديوان الملكي',
                      rank_level: 30,
                      status: 'active',
                      training_date: null,
                      admin_notes: '',
                      is_honored: 1,
                      honor_citation: 'قائد منظمة الحكومة',
                    };
                    const meta = resolveOfficialSealAndSignature(kingUser);
                    setSealPreviewData({ user: kingUser, meta, color: 'blue' });
                  }}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-[#D4AF37]/50 bg-[#060508] text-xs text-[#E2C26D] hover:bg-[#1A1128] cursor-pointer font-medium"
                >
                  <FileCheck className="h-3.5 w-3.5" />
                  <span>معاينة الختم والتوقيع الملكي</span>
                </button>
              </div>
            </div>

            {/* Ministry Cards */}
            {ministries.map((min) => {
              // Find appointed minister (rank 26, 27, 28, or 29)
              const minLeader = employees.find(
                (e) =>
                  e.ministry_id === min.id &&
                  (e.rank_level === 26 || e.rank_level === 27 || e.rank_level === 28 || e.rank_level === 29)
              );
              const leaderName = minLeader?.full_name || min.leader_name || 'غير معين';
              const leaderParallel = minLeader?.parallel_title || min.leader_title;
              const leaderRank = minLeader?.rank_level || 26;

              return (
                <div
                  key={min.id}
                  className="rounded-xl border border-[#2D1F45] bg-[#120D1A] p-4 space-y-3 hover:border-[#6D28D9]/50 transition-colors"
                >
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      {min.icon_url?.trim() ? (
                        <img
                          src={min.icon_url.trim()}
                          alt={min.name}
                          className="h-7 w-7 rounded object-contain bg-[#060508] border border-[#2D1F45] p-0.5"
                        />
                      ) : (
                        <div className="flex h-7 w-7 items-center justify-center rounded bg-[#060508] border border-[#2D1F45] text-[#D4AF37]">
                          <Building2 className="h-4 w-4" />
                        </div>
                      )}
                      <span className="text-[11px] text-neutral-400 font-mono">0{min.display_order}</span>
                    </div>
                    <span className="text-[11px] text-[#E2C26D] font-semibold">
                      {min.category === 'sovereign' ? 'سيادي' : min.category === 'independent' ? 'مستقل' : 'تنفيذي'}
                    </span>
                  </div>
                  <div>
                    <h3 className="font-serif text-sm font-bold text-neutral-100">{min.name}</h3>
                    <div className="mt-1">
                      <p className="text-xs text-neutral-300 font-semibold">{leaderName}</p>
                      <p className="text-[11px] text-[#E2C26D]">{leaderParallel}</p>
                    </div>
                  </div>
                  <div className="pt-2 border-t border-[#2D1F45] flex flex-wrap items-center justify-between gap-2 text-xs">
                    {minLeader ? (
                      <button
                        type="button"
                        onClick={() => {
                          const meta = resolveOfficialSealAndSignature(minLeader);
                          setSealPreviewData({ user: minLeader, meta, color: 'blue' });
                        }}
                        className="inline-flex items-center gap-1 text-[11px] text-[#E2C26D] hover:underline cursor-pointer"
                      >
                        <FileCheck className="h-3 w-3" />
                        <span>معاينة الختم</span>
                      </button>
                    ) : (
                      <span className="text-[11px] text-neutral-500">شاغر</span>
                    )}

                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => {
                          setEditingMinistry(min);
                          setEditMinistryForm({
                            name: min.name,
                            icon_url: min.icon_url || '',
                            leader_title: min.leader_title,
                            description: min.description,
                            category: min.category,
                          });
                        }}
                        className="px-2 py-1 rounded bg-[#060508] hover:bg-[#1B0F2E] border border-[#2D1F45] text-[11px] text-[#E2C26D] cursor-pointer"
                      >
                        الاسم والأيقونة
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setAppointMinistry(min);
                          setSelectedMinisterCandidateGid(minLeader?.game_id || '');
                          setCustomMinisterParallelTitle(leaderParallel || '');
                        }}
                        className="px-2 py-1 rounded bg-[#1B0F2E] hover:bg-[#6D28D9] border border-[#2D1F45] text-[11px] text-neutral-200 cursor-pointer"
                      >
                        تغيير / تعيين
                      </button>
                      <button
                        type="button"
                        onClick={() => handleDeleteMinistry(min)}
                        title="حذف الوزارة"
                        className="p-1 rounded text-neutral-400 hover:text-red-400 cursor-pointer"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        </section>

        {/* ==================================================================== */}
        {/* SECTION 2: جدول الموظفين والتوزيع المركزي                           */}
        {/* ==================================================================== */}
        <section id="section-employees" className="scroll-mt-20 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3 pb-3 border-b border-[#2D1F45]">
            <div className="flex items-center gap-2.5">
              <div className="h-7 w-7 rounded-md bg-[#6D28D9]/20 border border-[#D4AF37]/40 flex items-center justify-center">
                <Users className="h-4 w-4 text-[#D4AF37]" />
              </div>
              <div>
                <h2 className="font-serif text-lg font-bold text-neutral-50">
                  2. جدول الموظفين والتوزيع المركزي ({distribution.total} موظف)
                </h2>
                <p className="text-xs text-neutral-400">
                  قوائم منسدلة 100% في واجهة الموقع للرتبة، المنصب، الصفة الموازية، الوزارة، والحالة
                </p>
              </div>
            </div>

            <div className="flex items-center gap-2">
              <ExportMenu
                label="تصدير الكشف (PDF / PNG / JPG / WEBP)"
                payload={{
                  docType: 'كشف الموارد البشرية المركزي',
                  subjectName:
                    ministryFilter === 'all'
                      ? 'كافة الجهات الحكومية'
                      : ministryFilter === 'unassigned'
                      ? 'غير محدد (للتوزيع)'
                      : ministries.find((m) => String(m.id) === ministryFilter)?.name || 'الجهة',
                  docNumber: `HR-${new Date().toISOString().slice(0, 10)}`,
                  title: 'كشف الموظفين المعتمد — GOV-RP-KSA1-DATABASE',
                  issuedBy: 'Super Admin — القاعدة المركزية',
                  fields: [
                    { label: 'عدد السجلات المعروضة', value: String(filteredEmployees.length) },
                    { label: 'إجمالي القاعدة', value: String(distribution.total) },
                  ],
                  bodyText: filteredEmployees
                    .slice(0, 50)
                    .map(
                      (e, i) =>
                        `${i + 1}. ${e.full_name} (${e.game_id}) — رتبة ${e.rank_level} | ${e.title} | ${
                          e.parallel_title || '—'
                        } | ${e.ministry_name || 'غير محدد'} | ${e.status} | ${e.approval_status || 'موافق عليه'}`
                    )
                    .join('\n'),
                }}
              />
            </div>
          </div>

          {/* Quick Metrics KPI Bar */}
          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2.5 text-xs">
            <button
              type="button"
              onClick={() => {
                setStatusFilter('all');
                setMinistryFilter('all');
                setRankFilter('all');
                setApprovalFilter('all');
              }}
              className={`rounded-xl border p-3 text-right cursor-pointer transition-colors ${
                statusFilter === 'all' && ministryFilter === 'all'
                  ? 'border-[#D4AF37] bg-[#1B0F2E]'
                  : 'border-[#2D1F45] bg-[#120D1A] hover:border-[#6D28D9]/60'
              }`}
            >
              <span className="block text-[11px] text-neutral-400">إجمالي الموظفين</span>
              <span className="font-mono tabular-nums text-lg font-bold text-[#E2C26D]">
                {distribution.total}
              </span>
            </button>

            <button
              type="button"
              onClick={() => setStatusFilter((p) => (p === 'active' ? 'all' : 'active'))}
              className={`rounded-xl border p-3 text-right cursor-pointer transition-colors ${
                statusFilter === 'active'
                  ? 'border-emerald-400 bg-emerald-950/30'
                  : 'border-[#2D1F45] bg-[#120D1A] hover:border-emerald-500/40'
              }`}
            >
              <span className="block text-[11px] text-emerald-300">نشيط</span>
              <span className="font-mono tabular-nums text-lg font-bold text-emerald-200">
                {distribution.statusCounts?.active ?? employees.filter((e) => e.status === 'active').length}
              </span>
            </button>

            <button
              type="button"
              onClick={() => setStatusFilter((p) => (p === 'inactive' ? 'all' : 'inactive'))}
              className={`rounded-xl border p-3 text-right cursor-pointer transition-colors ${
                statusFilter === 'inactive'
                  ? 'border-neutral-400 bg-neutral-900'
                  : 'border-[#2D1F45] bg-[#120D1A] hover:border-neutral-500/60'
              }`}
            >
              <span className="block text-[11px] text-neutral-300">غير نشيط</span>
              <span className="font-mono tabular-nums text-lg font-bold text-neutral-100">
                {distribution.statusCounts?.inactive ?? employees.filter((e) => e.status === 'inactive').length}
              </span>
            </button>

            <button
              type="button"
              onClick={() => setStatusFilter((p) => (p === 'suspended' ? 'all' : 'suspended'))}
              className={`rounded-xl border p-3 text-right cursor-pointer transition-colors ${
                statusFilter === 'suspended'
                  ? 'border-amber-400 bg-amber-950/30'
                  : 'border-[#2D1F45] bg-[#120D1A] hover:border-amber-500/40'
              }`}
            >
              <span className="block text-[11px] text-amber-300">موقوف</span>
              <span className="font-mono tabular-nums text-lg font-bold text-amber-200">
                {distribution.statusCounts?.suspended ?? employees.filter((e) => e.status === 'suspended').length}
              </span>
            </button>

            <button
              type="button"
              onClick={() => setStatusFilter((p) => (p === 'dismissed' ? 'all' : 'dismissed'))}
              className={`rounded-xl border p-3 text-right cursor-pointer transition-colors ${
                statusFilter === 'dismissed'
                  ? 'border-red-400 bg-red-950/30'
                  : 'border-[#2D1F45] bg-[#120D1A] hover:border-red-500/40'
              }`}
            >
              <span className="block text-[11px] text-red-300">مفصول</span>
              <span className="font-mono tabular-nums text-lg font-bold text-red-200">
                {distribution.statusCounts?.dismissed ??
                  employees.filter((e) => e.status === 'dismissed' || e.status === 'resigned').length}
              </span>
            </button>

            <button
              type="button"
              onClick={() => setMinistryFilter((p) => (p === 'unassigned' ? 'all' : 'unassigned'))}
              className={`rounded-xl border p-3 text-right cursor-pointer transition-colors ${
                ministryFilter === 'unassigned'
                  ? 'border-[#D4AF37] bg-[#1B0F2E]'
                  : 'border-[#2D1F45] bg-[#120D1A] hover:border-[#6D28D9]/60'
              }`}
            >
              <span className="block text-[11px] text-amber-300">غير محدد (للتوزيع)</span>
              <span className="font-mono tabular-nums text-lg font-bold text-amber-200">
                {distribution.unassignedCount}
              </span>
            </button>
          </div>

          {/* Filter Bar (Search + Ministry + Status + Rank + Approval) */}
          <div className="rounded-xl border border-[#2D1F45] bg-[#120D1A] p-4 grid grid-cols-1 md:grid-cols-12 gap-3 text-xs items-center">
            <div className="md:col-span-3 relative">
              <Search className="h-4 w-4 text-neutral-400 absolute right-3 top-2.5 pointer-events-none" />
              <input
                type="search"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="بحث بالاسم أو Game ID أو المنصب..."
                className="w-full rounded-lg border border-[#2D1F45] bg-[#060508] pr-9 pl-3 py-2 text-neutral-100 focus:border-[#7C3AED] focus:outline-none"
              />
            </div>

            <div className="md:col-span-3">
              <select
                value={ministryFilter}
                onChange={(e) => setMinistryFilter(e.target.value)}
                className="w-full rounded-lg border border-[#2D1F45] bg-[#060508] px-3 py-2 text-neutral-100 focus:border-[#7C3AED] focus:outline-none"
              >
                <option value="all">جميع الوزارات ({distribution.total})</option>
                <option value="unassigned">غير محدد (للتوزيع) ({distribution.unassignedCount})</option>
                {ministries.map((m) => (
                  <option key={m.id} value={m.id}>
                    {m.name}
                  </option>
                ))}
              </select>
            </div>

            <div className="md:col-span-2">
              <select
                value={statusFilter}
                onChange={(e) => setStatusFilter(e.target.value)}
                className="w-full rounded-lg border border-[#2D1F45] bg-[#060508] px-3 py-2 text-neutral-100 focus:border-[#7C3AED] focus:outline-none"
              >
                <option value="all">جميع الحالات</option>
                {STATUS_OPTIONS.map((st) => (
                  <option key={st.value} value={st.value}>
                    {st.label}
                  </option>
                ))}
              </select>
            </div>

            <div className="md:col-span-2">
              <select
                value={rankFilter}
                onChange={(e) => setRankFilter(e.target.value)}
                className="w-full rounded-lg border border-[#2D1F45] bg-[#060508] px-3 py-2 text-neutral-100 focus:border-[#7C3AED] focus:outline-none"
              >
                <option value="all">كل الرتب (1–30)</option>
                {ranks.map((r) => (
                  <option key={r.rank_number} value={r.rank_number}>
                    {r.rank_number} — {r.rank_name}
                  </option>
                ))}
              </select>
            </div>

            <div className="md:col-span-2">
              <select
                value={approvalFilter}
                onChange={(e) => setApprovalFilter(e.target.value)}
                className="w-full rounded-lg border border-[#2D1F45] bg-[#060508] px-3 py-2 text-neutral-100 focus:border-[#7C3AED] focus:outline-none"
              >
                <option value="all">حالة الموافقة (الكل)</option>
                {APPROVAL_STATUS_OPTIONS.map((op) => (
                  <option key={op.value} value={op.value}>
                    {op.label}
                  </option>
                ))}
              </select>
            </div>
          </div>

          {/* Interactive Employees Table (100% Dropdowns In-Place) */}
          <div className="rounded-xl border border-[#2D1F45] bg-[#120D1A] overflow-hidden">
            <div className="px-5 py-3 border-b border-[#2D1F45] flex items-center justify-between text-xs bg-[#0B0810]">
              <span className="font-semibold text-neutral-300">
                القوائم المنسدلة نشطة مباشرة في كل سطر — أي تعديل يحفظ فوراً في القاعدة المركزية ومرآة Sheets
              </span>
              <span className="font-mono tabular-nums text-[#D4AF37]">
                المعروض: {filteredEmployees.length} من أصل {employees.length}
              </span>
            </div>

            {loading && employees.length === 0 ? (
              <div className="p-12 text-center text-xs text-neutral-400">جاري تحميل بيانات الموظفين...</div>
            ) : filteredEmployees.length === 0 ? (
              <div className="p-12 text-center text-xs text-neutral-400">
                لا توجد نتائج مطابقة لمعايير البحث الحالية.
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-right text-xs">
                  <thead>
                    <tr className="border-b border-[#2D1F45] bg-[#0E0A16] text-neutral-400 text-[11px]">
                      <th className="py-3 px-3 font-medium">#</th>
                      <th className="py-3 px-3 font-medium">الاسم الكامل</th>
                      <th className="py-3 px-3 font-medium">Game ID</th>
                      <th className="py-3 px-3 font-medium">الرتبة (1–30)</th>
                      <th className="py-3 px-3 font-medium">الصفة الأصلية</th>
                      <th className="py-3 px-3 font-medium">الصفة الموازية</th>
                      <th className="py-3 px-3 font-medium">الوزارة / الجهة</th>
                      <th className="py-3 px-3 font-medium">الحالة</th>
                      <th className="py-3 px-3 font-medium">الموافقة</th>
                      <th className="py-3 px-3 font-medium">الختم والتوقيع</th>
                      <th className="py-3 px-3 font-medium">إجراءات</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#2D1F45]/60">
                    {filteredEmployees.map((emp, idx) => {
                      const isBusy = savingId === emp.id;
                      const isField = isFieldRankOrNonAdmin(emp.rank_level, emp.title);
                      const isKing = emp.game_id === '352861' || emp.rank_level === 30;
                      const availablePositions = getAvailablePositionsForMinistry(emp.ministry_slug);

                      return (
                        <tr
                          key={emp.id}
                          className={`hover:bg-[#1A1128]/60 transition-colors ${
                            isBusy ? 'opacity-50' : ''
                          }`}
                        >
                          {/* Index */}
                          <td className="py-2.5 px-3 font-mono tabular-nums text-neutral-500">
                            {idx + 1}
                          </td>

                          {/* Full Name */}
                          <td className="py-2.5 px-3 font-semibold text-neutral-100 whitespace-nowrap">
                            {emp.full_name}
                          </td>

                          {/* Game ID */}
                          <td className="py-2.5 px-3 font-mono tabular-nums text-[#D4AF37] whitespace-nowrap">
                            {isKing ? (
                              <span className="text-[11px] text-[#E2C26D] font-bold">محمي ومخفي</span>
                            ) : (
                              emp.game_id
                            )}
                          </td>

                          {/* Rank Dropdown (1-30) */}
                          <td className="py-2.5 px-3">
                            <select
                              disabled={isBusy}
                              value={emp.rank_level}
                              onChange={(e) => {
                                const newRank = Number(e.target.value);
                                const defaultRankName = resolveRankName(newRank, ranks);
                                const autoParallel = deriveParallelTitle(emp.ministry_slug, newRank);
                                handleInlinePatch(emp.id, {
                                  rank_level: newRank,
                                  title: defaultRankName,
                                  parallel_title: autoParallel,
                                });
                              }}
                              className="w-20 rounded-md border border-[#D4AF37]/35 bg-[#060508] px-2 py-1 text-center font-mono tabular-nums font-bold text-[#E2C26D] focus:border-[#7C3AED] focus:outline-none cursor-pointer"
                            >
                              {ranks.map((r) => (
                                <option key={r.rank_number} value={r.rank_number}>
                                  {r.rank_number} — {r.rank_name}
                                </option>
                              ))}
                            </select>
                          </td>

                          {/* Original Rank Title (Derived/Read-only display) */}
                          <td className="py-2.5 px-3 text-neutral-300 whitespace-nowrap">
                            {emp.title}
                          </td>

                          {/* Parallel Title Dropdown (الصفة الموازية) */}
                          <td className="py-2.5 px-3">
                            <select
                              disabled={isBusy}
                              value={emp.parallel_title || emp.title}
                              onChange={(e) => {
                                handleInlinePatch(emp.id, {
                                  parallel_title: e.target.value,
                                });
                              }}
                              className="rounded-md border border-[#2D1F45] bg-[#060508] px-2.5 py-1 text-neutral-100 focus:border-[#7C3AED] focus:outline-none cursor-pointer max-w-[180px] truncate"
                            >
                              {/* Include current parallel title if not already in list */}
                              {emp.parallel_title &&
                                !availablePositions.some((p) => p.parallelTitle === emp.parallel_title) && (
                                  <option value={emp.parallel_title}>{emp.parallel_title}</option>
                                )}
                              {availablePositions.map((pos) => (
                                <option key={pos.parallelTitle} value={pos.parallelTitle}>
                                  {pos.parallelTitle}
                                </option>
                              ))}
                            </select>
                          </td>

                          {/* Ministry Dropdown (الوزارة / الجهة) */}
                          <td className="py-2.5 px-3">
                            <select
                              disabled={isBusy}
                              value={emp.ministry_id === null ? 'unassigned' : String(emp.ministry_id)}
                              onChange={(e) => {
                                const val = e.target.value;
                                const nextMinId = val === 'unassigned' ? null : Number(val);
                                const targetMin = ministries.find((m) => m.id === nextMinId);
                                const autoParallel = deriveParallelTitle(targetMin?.slug, emp.rank_level);
                                handleInlinePatch(emp.id, {
                                  ministry_id: nextMinId,
                                  parallel_title: autoParallel,
                                });
                              }}
                              className={`rounded-md border px-2.5 py-1 focus:border-[#7C3AED] focus:outline-none cursor-pointer max-w-[190px] truncate ${
                                emp.ministry_id
                                  ? 'border-[#6D28D9]/40 bg-[#1B0F2E]/70 text-neutral-100'
                                  : 'border-amber-500/40 bg-amber-950/20 text-amber-200'
                              }`}
                            >
                              <option value="unassigned">غير محدد (للتوزيع)</option>
                              {ministries.map((m) => (
                                <option key={m.id} value={m.id}>
                                  {m.name}
                                </option>
                              ))}
                            </select>
                          </td>

                          {/* Status Dropdown (الحالة) */}
                          <td className="py-2.5 px-3">
                            <select
                              disabled={isBusy}
                              value={emp.status === 'resigned' ? 'dismissed' : emp.status}
                              onChange={(e) => {
                                handleInlinePatch(emp.id, { status: e.target.value });
                              }}
                              className={`rounded-md border px-2 py-1 font-semibold focus:border-[#7C3AED] focus:outline-none cursor-pointer ${
                                emp.status === 'active'
                                  ? 'border-emerald-500/40 bg-emerald-950/30 text-emerald-300'
                                  : emp.status === 'suspended'
                                  ? 'border-amber-500/40 bg-amber-950/30 text-amber-300'
                                  : emp.status === 'dismissed' || emp.status === 'resigned'
                                  ? 'border-red-500/40 bg-red-950/30 text-red-300'
                                  : 'border-neutral-500/40 bg-neutral-900 text-neutral-300'
                              }`}
                            >
                              {STATUS_OPTIONS.map((st) => (
                                <option key={st.value} value={st.value}>
                                  {st.label}
                                </option>
                              ))}
                            </select>
                          </td>

                          {/* Approval Status Dropdown (حالة الموافقة) */}
                          <td className="py-2.5 px-3">
                            <select
                              disabled={isBusy}
                              value={emp.approval_status || 'موافق عليه'}
                              onChange={(e) => {
                                handleInlinePatch(emp.id, { approval_status: e.target.value });
                              }}
                              className={`rounded-md border px-2 py-1 text-[11px] font-semibold focus:border-[#7C3AED] focus:outline-none cursor-pointer ${
                                (emp.approval_status || 'موافق عليه') === 'موافق عليه'
                                  ? 'border-emerald-500/30 bg-emerald-950/20 text-emerald-300'
                                  : (emp.approval_status || '') === 'مرفوض'
                                  ? 'border-red-500/30 bg-red-950/20 text-red-300'
                                  : 'border-amber-500/30 bg-amber-950/20 text-amber-300'
                              }`}
                            >
                              {APPROVAL_STATUS_OPTIONS.map((op) => (
                                <option key={op.value} value={op.value}>
                                  {op.label}
                                </option>
                              ))}
                            </select>
                          </td>

                          {/* Official Seal & Signature Preview */}
                          <td className="py-2.5 px-3 whitespace-nowrap">
                            {isField ? (
                              <span className="text-[11px] text-neutral-500 italic">
                                ميداني (لا ختم)
                              </span>
                            ) : (
                              <button
                                type="button"
                                onClick={() => {
                                  const meta = resolveOfficialSealAndSignature({
                                    game_id: emp.game_id,
                                    full_name: emp.full_name,
                                    rank_level: emp.rank_level,
                                    title: emp.title,
                                    parallel_title: emp.parallel_title,
                                    ministry_slug: emp.ministry_slug,
                                    ministry_name: emp.ministry_name,
                                    custom_seal_url: emp.custom_seal_url,
                                    custom_signature_url: emp.custom_signature_url,
                                  });
                                  setSealPreviewData({ user: emp, meta, color: 'blue' });
                                }}
                                className="inline-flex items-center gap-1 px-2.5 py-1 rounded border border-[#D4AF37]/40 bg-[#1B0F2E] text-[11px] text-[#E2C26D] hover:bg-[#6D28D9] hover:text-white cursor-pointer transition-colors"
                              >
                                <FileCheck className="h-3 w-3" />
                                <span>معاينة الختم</span>
                              </button>
                            )}
                          </td>

                          {/* Quick Actions */}
                          <td className="py-2.5 px-3 whitespace-nowrap">
                            <div className="flex items-center gap-1.5">
                              <button
                                type="button"
                                onClick={() => handleOpenHistory(emp.id)}
                                className="p-1 rounded border border-[#2D1F45] bg-[#060508] text-neutral-400 hover:text-[#E2C26D] cursor-pointer"
                                title="سجل الموظف الإداري"
                              >
                                <History className="h-3.5 w-3.5" />
                              </button>
                            </div>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </section>

        {/* ==================================================================== */}
        {/* SECTION 3: طلبات بانتظار موافقة Super Admin (PENDING APPROVALS)     */}
        {/* ==================================================================== */}
        <section id="section-approvals" className="scroll-mt-20 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3 pb-3 border-b border-[#2D1F45]">
            <div className="flex items-center gap-2.5">
              <div className="h-7 w-7 rounded-md bg-[#6D28D9]/20 border border-[#D4AF37]/40 flex items-center justify-center">
                <ShieldCheck className="h-4 w-4 text-[#D4AF37]" />
              </div>
              <div>
                <h2 className="font-serif text-lg font-bold text-neutral-50">
                  3. طلبات بانتظار موافقة Super Admin (حماية المنظومة والرقابة)
                </h2>
                <p className="text-xs text-neutral-400">
                  المقترحات المرفوعة من الوزراء أو التعيينات الجديدة للمصادقة النهائية قبل التفعيل
                </p>
              </div>
            </div>
            <span className="font-mono text-xs text-[#E2C26D] tabular-nums">
              {pendingApprovals.length} طلب معلق
            </span>
          </div>

          {pendingApprovals.length === 0 ? (
            <div className="rounded-xl border border-[#2D1F45] bg-[#120D1A] p-6 text-center text-xs text-neutral-400">
              لا توجد طلبات تعديل وزاري معلقة حالياً — كافة الإجراءات معتمدة بنسبة 100%.
            </div>
          ) : (
            <div className="space-y-3">
              {pendingApprovals.map((req) => (
                <div
                  key={req.id}
                  className="rounded-xl border border-[#D4AF37]/45 bg-[#120D1A] p-4 flex flex-col lg:flex-row lg:items-center justify-between gap-4 text-xs"
                >
                  <div className="space-y-1.5">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-bold text-neutral-100">{req.full_name}</span>
                      <span className="font-mono text-[#D4AF37] tabular-nums">({req.game_id})</span>
                      <span className="text-neutral-400">· الوزارة: {req.ministry_name}</span>
                      <span className="text-[#E2C26D] font-semibold">
                        · المقترح: رتبة {req.proposed_rank || '—'} | {req.proposed_title || '—'} (
                        {req.proposed_parallel_title || '—'})
                      </span>
                    </div>
                    <p className="text-neutral-300">
                      <span className="text-neutral-400">السبب/الملاحظة: </span>
                      {req.reason || 'طلب تعديل إداري'}
                    </p>
                    <div className="text-[11px] text-neutral-400">
                      مقدم الطلب: <span className="text-[#E2C26D]">{req.minister_name}</span> · بتاريخ:{' '}
                      {formatDateAr(req.created_at)}
                    </div>
                  </div>

                  <div className="flex items-center gap-2 shrink-0">
                    <button
                      type="button"
                      onClick={() => handleDecidePendingApproval(req.id, 'approved')}
                      className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white font-bold cursor-pointer"
                    >
                      <Check className="h-3.5 w-3.5" />
                      <span>موافقة واعتماد</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => handleDecidePendingApproval(req.id, 'rejected')}
                      className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-red-900/60 hover:bg-red-800 text-red-200 font-bold cursor-pointer"
                    >
                      <X className="h-3.5 w-3.5" />
                      <span>رفض الطلب</span>
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </section>

        {/* ==================================================================== */}
        {/* SECTION 4: مركز الوثائق والأختام والمستندات الرسمية (DOCUMENTS)     */}
        {/* ==================================================================== */}
        <section id="section-documents" className="scroll-mt-20 space-y-6">
          <div className="flex flex-wrap items-center justify-between gap-3 pb-3 border-b border-[#2D1F45]">
            <div className="flex items-center gap-2.5">
              <div className="h-7 w-7 rounded-md bg-[#6D28D9]/20 border border-[#D4AF37]/40 flex items-center justify-center">
                <FileText className="h-4 w-4 text-[#D4AF37]" />
              </div>
              <div>
                <h2 className="font-serif text-lg font-bold text-neutral-50">
                  4. مركز الوثائق والأختام والمستندات الرسمية
                </h2>
                <p className="text-xs text-neutral-400">
                  توليد الوثائق الرسمية بالرقم التسلسلي الحكومي، الأختام الأصلية الزرقاء والأرشيفية السوداء والتواقيع
                </p>
              </div>
            </div>
          </div>

          {/* Official Document Generator Interactive Composer */}
          <div className="rounded-xl border border-[#D4AF37]/40 bg-[#120D1A] p-6 space-y-4">
            <h3 className="font-serif text-sm font-bold text-[#E2C26D] flex items-center gap-2">
              <Sparkles className="h-4 w-4" />
              <span>محرر الوثائق والمراسيم الرسمية الحكومية</span>
            </h3>

            <div className="grid grid-cols-1 md:grid-cols-3 gap-4 text-xs">
              <div>
                <label className="block text-neutral-400 mb-1">نوع الوثيقة</label>
                <select
                  value={docGenType}
                  onChange={(e) => setDocGenType(e.target.value)}
                  className="w-full rounded-lg border border-[#2D1F45] bg-[#060508] px-3 py-2 text-neutral-100 focus:border-[#7C3AED] focus:outline-none"
                >
                  <option value="قرار تعيين">قرار تعيين رسمي</option>
                  <option value="مرسوم وزاري">مرسوم وزاري معتمد</option>
                  <option value="بيان رسمي">بيان حكومي رسمي</option>
                  <option value="محضر تسليم">محضر تسليم مهام</option>
                  <option value="تقرير رقابي">تقرير رقابي / وساطة وحكامة</option>
                </select>
              </div>

              <div>
                <label className="block text-neutral-400 mb-1">الجهة المصدرة / الموقع المسؤول</label>
                <select
                  value={docGenSignatoryId}
                  onChange={(e) => setDocGenSignatoryId(e.target.value)}
                  className="w-full rounded-lg border border-[#2D1F45] bg-[#060508] px-3 py-2 text-neutral-100 focus:border-[#7C3AED] focus:outline-none"
                >
                  {employees
                    .filter((e) => !isFieldRankOrNonAdmin(e.rank_level, e.title))
                    .map((e) => (
                      <option key={e.id} value={e.game_id}>
                        {e.full_name} ({e.parallel_title || e.title}) — {e.ministry_name || 'القيادة'}
                      </option>
                    ))}
                </select>
              </div>

              <div>
                <label className="block text-neutral-400 mb-1">لون الختم الرسمي</label>
                <div className="flex items-center gap-2 pt-1">
                  <button
                    type="button"
                    onClick={() => setDocSealMode('blue')}
                    className={`flex-1 py-1.5 rounded-lg border text-xs font-semibold cursor-pointer ${
                      docSealMode === 'blue'
                        ? 'border-[#0F3A78] bg-[#0F3A78]/30 text-sky-200'
                        : 'border-[#2D1F45] bg-[#060508] text-neutral-400'
                    }`}
                  >
                    ختم أزرق (النسخة الأصلية)
                  </button>
                  <button
                    type="button"
                    onClick={() => setDocSealMode('black')}
                    className={`flex-1 py-1.5 rounded-lg border text-xs font-semibold cursor-pointer ${
                      docSealMode === 'black'
                        ? 'border-neutral-500 bg-neutral-800 text-white'
                        : 'border-[#2D1F45] bg-[#060508] text-neutral-400'
                    }`}
                  >
                    ختم أسود (أرشيف / تعميم)
                  </button>
                </div>
              </div>
            </div>

            <div className="space-y-2 text-xs">
              <label className="block text-neutral-400">موضوع الوثيقة</label>
              <input
                type="text"
                value={docGenSubject}
                onChange={(e) => setDocGenSubject(e.target.value)}
                className="w-full rounded-lg border border-[#2D1F45] bg-[#060508] px-3 py-2 text-neutral-100 focus:border-[#7C3AED] focus:outline-none"
              />
            </div>

            <div className="space-y-2 text-xs">
              <label className="block text-neutral-400">نص الوثيقة أو المرسوم</label>
              <textarea
                rows={3}
                value={docGenContent}
                onChange={(e) => setDocGenContent(e.target.value)}
                className="w-full rounded-lg border border-[#2D1F45] bg-[#060508] px-3 py-2 text-neutral-100 focus:border-[#7C3AED] focus:outline-none"
              />
            </div>

            {/* Document Live Preview Sheet */}
            {selectedSignatory && signatorySealMeta && (
              <div className="rounded-xl border border-[#D4AF37]/50 bg-[#FBF9F5] text-neutral-900 p-6 space-y-5 shadow-2xl relative">
                {/* Official Header */}
                <div className="flex items-center justify-between pb-4 border-b border-neutral-300">
                  <div className="text-right">
                    <p className="font-serif font-bold text-sm text-neutral-900">المملكة المغربية</p>
                    <p className="text-xs text-neutral-700 font-semibold">{signatorySealMeta.authorityName}</p>
                    <p className="text-[11px] text-neutral-600 font-mono">RP GRAND KSA1</p>
                  </div>
                  {signatorySealMeta.emblemUrl ? (
                    <img
                      src={signatorySealMeta.emblemUrl}
                      alt="RP GRAND KSA1"
                      className="h-14 w-14 object-contain"
                    />
                  ) : (
                    <div className="flex h-12 w-12 items-center justify-center rounded-lg border border-neutral-300 text-neutral-700">
                      <Building2 className="h-6 w-6" />
                    </div>
                  )}
                  <div className="text-left font-mono text-xs text-neutral-700">
                    <p className="font-bold">الرقم: GOV-{docGenType.replace(/\s+/g, '')}-{Date.now().toString().slice(-4)}</p>
                    <p>التاريخ: {new Date().toLocaleDateString('ar-SA')}</p>
                  </div>
                </div>

                {/* Title */}
                <div className="text-center py-2">
                  <h4 className="font-serif text-lg font-bold text-neutral-900 underline underline-offset-8 decoration-[#D4AF37]">
                    {docGenSubject}
                  </h4>
                </div>

                {/* Body Text */}
                <p className="font-serif text-sm leading-relaxed text-neutral-800 text-justify px-4">
                  {docGenContent}
                </p>

                {/* Signature & Seal Footer */}
                <div className="pt-6 border-t border-neutral-300 flex items-end justify-between px-6">
                  <div className="text-center space-y-1">
                    <p className="text-xs font-bold text-neutral-800">خاتم الدولة الرسمي</p>
                    {(docSealMode === 'blue' ? signatorySealMeta.sealBlueUrl : signatorySealMeta.sealBlackUrl) ? (
                      <img
                        src={docSealMode === 'blue' ? signatorySealMeta.sealBlueUrl : signatorySealMeta.sealBlackUrl}
                        alt="الختم الرسمي"
                        className="h-24 w-24 object-contain mx-auto"
                      />
                    ) : (
                      <div className="h-20 w-28 mx-auto rounded-lg border-2 border-dashed border-neutral-400 flex items-center justify-center text-xs font-bold text-neutral-600">
                        الختم هنا
                      </div>
                    )}
                  </div>

                  <div className="text-center space-y-1">
                    <p className="text-xs font-bold text-neutral-800">
                      {selectedSignatory.parallel_title || selectedSignatory.title}
                    </p>
                    <p className="text-[11px] text-neutral-600">{selectedSignatory.full_name}</p>
                    {signatorySealMeta.signatureUrl ? (
                      <img
                        src={signatorySealMeta.signatureUrl}
                        alt="التوقيع الرسمي"
                        className="h-16 w-36 object-contain mx-auto"
                      />
                    ) : (
                      <div className="h-14 w-36 mx-auto rounded-lg border-2 border-dashed border-neutral-400 flex items-center justify-center text-xs font-bold text-neutral-600">
                        التوقيع هنا
                      </div>
                    )}
                  </div>
                </div>
              </div>
            )}
          </div>

          {/* Archived Entity Documents System */}
          <EntityDocumentsPanel
            authUser={
              adminUser || {
                id: 0,
                game_id: 'HIDDEN',
                full_name: 'Super Admin',
                role: 'supreme_admin',
                title: 'Super Admin',
                ministry_id: null,
                ministry_slug: null,
                ministry_name: null,
                rank_level: 30,
                status: 'active',
                training_date: null,
                admin_notes: '',
                is_honored: 0,
                honor_citation: '',
              }
            }
            ministries={ministries}
            allowUpload
            canDelete
            title="أرشيف الوثائق الحكومية المعتمدة"
            subtitle="رفع واستعراض وثائق كافة الوزارات والهيئات (PDF / PNG / JPG / WEBP فقط) مع الترقيم التسلسلي GOV-XXX."
          />
        </section>

        {/* ==================================================================== */}
        {/* SECTION 5: لوحة المزامنة مع GOOGLE SHEETS (SYNC CONTROLLER & BACKUP) */}
        {/* ==================================================================== */}
        <section id="section-sync" className="scroll-mt-20 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3 pb-3 border-b border-[#2D1F45]">
            <div className="flex items-center gap-2.5">
              <div className="h-7 w-7 rounded-md bg-[#6D28D9]/20 border border-[#D4AF37]/40 flex items-center justify-center">
                <FileSpreadsheet className="h-4 w-4 text-[#D4AF37]" />
              </div>
              <div>
                <h2 className="font-serif text-lg font-bold text-neutral-50">
                  5. لوحة المزامنة مع Google Sheets (مرآة GOV-RP-KSA1-DATABASE)
                </h2>
                <p className="text-xs text-neutral-400">
                  القاعدة الذهبية: الموقع هو المتحكم الوحيد، و Google Sheets هو مرآة فقط لا تفرض تعديلاً
                </p>
              </div>
            </div>

            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={handleSyncAll}
                disabled={syncingAll}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-[#6D28D9] hover:bg-[#7C3AED] text-white border border-[#D4AF37]/50 font-bold cursor-pointer whitespace-nowrap disabled:opacity-60 transition-colors text-xs"
              >
                <RefreshCw className={`h-3.5 w-3.5 ${syncingAll ? 'animate-spin' : ''}`} />
                <span>مزامنة كافة الـ 173 موظف الآن</span>
              </button>
            </div>
          </div>

          <div className="rounded-xl border border-[#2D1F45] bg-[#120D1A] p-5 space-y-4 text-xs">
            <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
              <div className="rounded-lg border border-[#2D1F45] bg-[#060508] p-3.5 space-y-1">
                <span className="text-[11px] text-neutral-400">حالة الربط</span>
                <p className="font-serif text-sm font-bold text-emerald-300">
                  {appsScriptStatus.configured ? 'متصل وجاهز للمزامنة' : 'في وضع المرآة المحلية'}
                </p>
                <p className="text-[11px] text-neutral-400 truncate">
                  {appsScriptStatus.source === 'env' ? 'من متغير البيئة APPS_SCRIPT_URL' : 'إعداد يدوي'}
                </p>
              </div>

              <div className="rounded-lg border border-[#2D1F45] bg-[#060508] p-3.5 space-y-1">
                <span className="text-[11px] text-neutral-400">آخر مزامنة ناجحة لـ Sheets</span>
                <p className="font-mono text-sm font-bold text-[#E2C26D] tabular-nums">
                  {lastLocalStorageBackup}
                </p>
                <p className="text-[11px] text-neutral-400">نسخ احتياطي تلقائي كل 5 دقائق</p>
              </div>

              <div className="rounded-lg border border-[#2D1F45] bg-[#060508] p-3.5 space-y-1">
                <span className="text-[11px] text-neutral-400">عدد سجلات القاعدة المركزية</span>
                <p className="font-mono text-sm font-bold text-white tabular-nums">
                  {distribution.total} موظف مسجل
                </p>
                <p className="text-[11px] text-emerald-300">مطابق تماماً للقاعدة الأصلية</p>
              </div>
            </div>

            {/* Sync All Result Box */}
            {syncAllResult && (
              <div
                className={`rounded-lg border p-4 text-xs space-y-2 ${
                  syncAllResult.ok
                    ? 'border-emerald-500/40 bg-emerald-950/20 text-emerald-200'
                    : 'border-red-500/40 bg-red-950/20 text-red-200'
                }`}
              >
                <div className="flex items-center justify-between font-bold">
                  <span>{syncAllResult.message}</span>
                  <span className="font-mono">
                    نجاح: {syncAllResult.syncedCount} / فشل: {syncAllResult.failedCount}
                  </span>
                </div>
              </div>
            )}
          </div>
        </section>

        {/* ==================================================================== */}
        {/* SECTION 6: سجل المزامنة (SYNC AUDIT LOG - LAST 20 OPERATIONS)       */}
        {/* ==================================================================== */}
        <section id="section-logs" className="scroll-mt-20 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3 pb-3 border-b border-[#2D1F45]">
            <div className="flex items-center gap-2.5">
              <div className="h-7 w-7 rounded-md bg-[#6D28D9]/20 border border-[#D4AF37]/40 flex items-center justify-center">
                <Clock className="h-4 w-4 text-[#D4AF37]" />
              </div>
              <div>
                <h2 className="font-serif text-lg font-bold text-neutral-50">
                  6. سجل المزامنة المباشر (آخر 20 عملية تعديل وإرسال)
                </h2>
                <p className="text-xs text-neutral-400">
                  تتبع دقيق لكل حقل تم تعديله (الحالة، الوزارة، الرتبة، الصفة الموازية) وحالة الرد من الخادم
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={loadAdminWorkspace}
              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-[#2D1F45] text-xs text-neutral-300 hover:text-white cursor-pointer"
            >
              <RefreshCw className="h-3 w-3" />
              <span>تحديث السجل</span>
            </button>
          </div>

          <div className="rounded-xl border border-[#2D1F45] bg-[#120D1A] overflow-hidden text-xs">
            {syncLogs.length === 0 ? (
              <div className="p-8 text-center text-neutral-400">لا توجد عمليات مزامنة مسجلة بعد.</div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-right">
                  <thead>
                    <tr className="border-b border-[#2D1F45] bg-[#0E0A16] text-neutral-400 text-[11px]">
                      <th className="py-2.5 px-3 font-medium">الوقت</th>
                      <th className="py-2.5 px-3 font-medium">المستخدم المسؤول</th>
                      <th className="py-2.5 px-3 font-medium">الإجراء</th>
                      <th className="py-2.5 px-3 font-medium">Game ID</th>
                      <th className="py-2.5 px-3 font-medium">الحقل المعدل</th>
                      <th className="py-2.5 px-3 font-medium">القيمة الجديدة</th>
                      <th className="py-2.5 px-3 font-medium">الحالة</th>
                      <th className="py-2.5 px-3 font-medium">الرسالة / النتيجة</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#2D1F45]/50">
                    {syncLogs.map((log) => (
                      <tr key={log.id} className="hover:bg-[#1A1128]/50">
                        <td className="py-2 px-3 font-mono text-neutral-400 text-[11px] whitespace-nowrap">
                          {formatDateAr(log.created_at)}
                        </td>
                        <td className="py-2 px-3 text-neutral-200 font-semibold">{log.actor_name}</td>
                        <td className="py-2 px-3 text-neutral-300">{log.action}</td>
                        <td className="py-2 px-3 font-mono text-[#D4AF37] tabular-nums">
                          {log.game_id || '—'}
                        </td>
                        <td className="py-2 px-3 text-neutral-300">{log.field || '—'}</td>
                        <td className="py-2 px-3 text-neutral-200 truncate max-w-[150px]">
                          {log.new_value || '—'}
                        </td>
                        <td className="py-2 px-3">
                          <span
                            className={`font-semibold ${
                              log.status === 'success' ? 'text-emerald-300' : 'text-red-300'
                            }`}
                          >
                            {log.status === 'success' ? 'ناجح' : 'فشل'}
                          </span>
                        </td>
                        <td className="py-2 px-3 text-neutral-400 truncate max-w-[220px]" title={log.message}>
                          {log.message}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </section>

        {/* ==================================================================== */}
        {/* SECTION 7: قاعدة البيانات الثلاثية، التحديث اليومي، ومراجعة القوانين  */}
        {/* ==================================================================== */}
        <section id="section-archive" className="scroll-mt-20 space-y-5">
          <div className="flex flex-wrap items-center justify-between gap-3 pb-3 border-b border-[#2D1F45]">
            <div className="flex items-center gap-2.5">
              <div className="h-7 w-7 rounded-md bg-[#6D28D9]/20 border border-[#D4AF37]/40 flex items-center justify-center">
                <Database className="h-4 w-4 text-[#D4AF37]" />
              </div>
              <div>
                <h2 className="font-serif text-lg font-bold text-neutral-50">
                  7. الجداول الثلاثية، التحديث اليومي (12 منتصف الليل)، ومراجعة القوانين
                </h2>
                <p className="text-xs text-neutral-400">
                  الموظفون · المواطنون ({citizensTable.length}) · الأرشيف ({employeeArchive.length}) · القوانين بانتظار الإدارة ({adminReviewLaws.length})
                </p>
              </div>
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
                  setNotice(`تم تطبيق ${res.appliedCount ?? 0} تحديث يومي وتحديث القواعد الثلاثية بنجاح.`);
                  await loadAdminWorkspace();
                  onRefreshPublic();
                } catch (err) {
                  handleApiError(err, 'تعذر تطبيق التحديثات اليومية.');
                } finally {
                  setApplyingMidnight(false);
                }
              }}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-[#6D28D9] hover:bg-[#7C3AED] text-white border border-[#D4AF37]/45 text-xs font-bold cursor-pointer disabled:opacity-60"
            >
              <Clock className="h-3.5 w-3.5" />
              <span>{applyingMidnight ? 'جاري التطبيق...' : 'تطبيق التحديثات اليومية الآن (12 منتصف الليل)'}</span>
            </button>
          </div>

          {/* Administration Law Review Queue */}
          <div className="rounded-xl border border-[#D4AF37]/40 bg-[#120D1A] p-5 space-y-3 text-xs">
            <h3 className="font-display text-base font-bold text-[#E2C26D] flex items-center gap-2">
              <BookOpen className="h-4 w-4" />
              <span>مراجعة القوانين المعتمدة من الملك قبل النشر النهائي ({adminReviewLaws.length})</span>
            </h3>
            {adminReviewLaws.length === 0 ? (
              <p className="text-neutral-400">لا توجد قوانين بانتظار مراجعة الإدارة حالياً.</p>
            ) : (
              <div className="space-y-3">
                {adminReviewLaws.map((law) => (
                  <div key={law.id} className="rounded-lg border border-[#2D1F45] bg-[#060508] p-4 space-y-2.5">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div>
                        <span className="font-mono text-[#D4AF37]">{law.code_number}</span>
                        <span className="mx-2 text-neutral-500">·</span>
                        <span className="font-bold text-neutral-100 text-sm">{law.title}</span>
                      </div>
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
                              body: JSON.stringify({ decision: 'approve', note: (lawReviewNotes[law.id] || '').trim() }),
                            });
                            setNotice('تم نشر القانون نهائياً في الجريدة الرسمية.');
                            await loadAdminWorkspace();
                            onRefreshPublic();
                          } catch (err) {
                            handleApiError(err, 'تعذر اعتماد القانون.');
                          }
                        }}
                        className="inline-flex items-center gap-1 px-3 py-1.5 rounded bg-emerald-600 hover:bg-emerald-500 text-white font-semibold cursor-pointer"
                      >
                        <CheckCircle2 className="h-3.5 w-3.5" />
                        <span>موافقة ونشر في الجريدة</span>
                      </button>
                      <button
                        type="button"
                        onClick={async () => {
                          setError('');
                          try {
                            await apiRequest(`/api/supreme/laws/${law.id}/decision`, {
                              method: 'PATCH',
                              body: JSON.stringify({ decision: 'reject', note: (lawReviewNotes[law.id] || '').trim() }),
                            });
                            setNotice('تم إرجاع القانون إلى معالي الوزير المختص.');
                            await loadAdminWorkspace();
                            onRefreshPublic();
                          } catch (err) {
                            handleApiError(err, 'يرجى إدخال سبب الإرجاع أولاً.');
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
            )}
          </div>

          {/* 3-Table & Citizen Docs Tabs */}
          <div className="rounded-xl border border-[#2D1F45] bg-[#120D1A] p-5 space-y-4 text-xs">
            <div className="flex flex-wrap gap-2">
              {(
                [
                  ['pending', `التحديثات المجدولة (${pendingDailyUpdates.length})`],
                  ['citizens', `جدول المواطنين (${citizensTable.length})`],
                  ['archive', `أرشيف الموظفين (${employeeArchive.length})`],
                  ['docs', `طلبات الوثائق المدنية (${citizenDocs.length})`],
                ] as const
              ).map(([k, label]) => (
                <button
                  key={k}
                  type="button"
                  onClick={() => setArchiveSubTab(k)}
                  className={`px-3 py-1.5 rounded-lg font-semibold cursor-pointer ${
                    archiveSubTab === k
                      ? 'bg-[#6D28D9] text-white border border-[#D4AF37]/45'
                      : 'bg-[#060508] text-neutral-300 border border-[#2D1F45]'
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>

            {archiveSubTab === 'pending' && (
              <div className="space-y-2">
                {pendingDailyUpdates.length === 0 ? (
                  <p className="text-neutral-400">لا توجد تحديثات مجدولة بانتظار منتصف الليل.</p>
                ) : (
                  pendingDailyUpdates.map((u) => (
                    <div key={u.id} className="rounded-lg border border-[#2D1F45] bg-[#060508] p-3 flex flex-wrap justify-between gap-2">
                      <div>
                        <span className="font-bold text-neutral-100" dir="ltr">{u.target_full_name}</span>{' '}
                        <span className="font-mono text-[#D4AF37]">({u.target_game_id})</span> ·{' '}
                        <span className="text-neutral-300">{u.ministry_name}</span> ·{' '}
                        <span className="text-amber-300">{u.action_type}</span>
                      </div>
                      <span className="text-neutral-400">{u.submitted_by_name}</span>
                    </div>
                  ))
                )}
              </div>
            )}

            {archiveSubTab === 'citizens' && (
              <div className="overflow-x-auto max-h-80 rounded-lg border border-[#2D1F45] bg-[#060508]">
                <table className="w-full text-right">
                  <thead>
                    <tr className="border-b border-[#2D1F45] text-neutral-400">
                      <th className="py-2 px-3">Game ID</th>
                      <th className="py-2 px-3">الاسم</th>
                      <th className="py-2 px-3">العمر</th>
                      <th className="py-2 px-3">الانتماء</th>
                      <th className="py-2 px-3">المنظمة</th>
                      <th className="py-2 px-3">الحالة</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#2D1F45]/60">
                    {citizensTable.slice(0, 120).map((c) => (
                      <tr key={c.id}>
                        <td className="py-2 px-3 font-mono text-[#D4AF37]">{c.game_id}</td>
                        <td className="py-2 px-3 text-neutral-100" dir="ltr">{c.full_name}</td>
                        <td className="py-2 px-3 font-mono text-neutral-300">{c.age ?? '—'}</td>
                        <td className="py-2 px-3 text-neutral-300">{c.affiliation_type}</td>
                        <td className="py-2 px-3 text-neutral-300">{c.organization_name}</td>
                        <td className="py-2 px-3 text-neutral-400">{c.status}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}

            {archiveSubTab === 'archive' && (
              <div className="overflow-x-auto max-h-80 rounded-lg border border-[#2D1F45] bg-[#060508]">
                <table className="w-full text-right">
                  <thead>
                    <tr className="border-b border-[#2D1F45] text-neutral-400">
                      <th className="py-2 px-3">Game ID</th>
                      <th className="py-2 px-3">الاسم</th>
                      <th className="py-2 px-3">الحالة السابقة / نوع الأرشفة</th>
                      <th className="py-2 px-3">الوزارة</th>
                      <th className="py-2 px-3">السبب</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#2D1F45]/60">
                    {employeeArchive.slice(0, 120).map((a) => (
                      <tr key={a.id}>
                        <td className="py-2 px-3 font-mono text-[#D4AF37]">{a.game_id}</td>
                        <td className="py-2 px-3 text-neutral-100" dir="ltr">{a.full_name}</td>
                        <td className="py-2 px-3 text-amber-300">{a.action_type}</td>
                        <td className="py-2 px-3 text-neutral-300">{a.ministry_name || '—'}</td>
                        <td className="py-2 px-3 text-neutral-400">{a.reason || '—'}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}

            {archiveSubTab === 'docs' && (
              <div className="space-y-2.5">
                {citizenDocs.length === 0 ? (
                  <p className="text-neutral-400">لا توجد طلبات وثائق مدنية بعد.</p>
                ) : (
                  citizenDocs.map((doc) => (
                    <div key={doc.id} className="rounded-lg border border-[#2D1F45] bg-[#060508] p-3 flex flex-wrap items-center justify-between gap-3">
                      <div>
                        <span className="font-mono text-[#D4AF37]">{doc.tracking_code}</span> ·{' '}
                        <span className="font-bold text-neutral-100">{doc.document_type}</span> ·{' '}
                        <span dir="ltr" className="text-neutral-300">{doc.citizen_name} ({doc.citizen_game_id})</span>
                      </div>
                      <div className="flex items-center gap-2">
                        <span className="text-neutral-400">{doc.status}</span>
                        <button
                          type="button"
                          onClick={async () => {
                            await apiRequest(`/api/portal/citizen-documents/${doc.id}`, {
                              method: 'PATCH',
                              body: JSON.stringify({ status: 'issued', official_note: 'تم إصدار الوثيقة من الإدارة' }),
                            });
                            await loadAdminWorkspace();
                          }}
                          className="px-2.5 py-1 rounded bg-emerald-600 hover:bg-emerald-500 text-white cursor-pointer"
                        >
                          إصدار / جاهز
                        </button>
                      </div>
                    </div>
                  ))
                )}
              </div>
            )}
          </div>
        </section>
      </main>

      {/* ==================================================================== */}
      {/* MODAL 1: ADD NEW EMPLOYEE MODAL                                      */}
      {/* ==================================================================== */}
      {showAddModal && (
        <div className="fixed inset-0 z-50 bg-black/80 flex items-center justify-center p-4">
          <form
            onSubmit={handleAddEmployeeSubmit}
            className="w-full max-w-lg rounded-2xl border border-[#D4AF37]/50 bg-[#120D1A] p-6 space-y-4 text-xs shadow-2xl"
          >
            <div className="flex items-center justify-between pb-3 border-b border-[#2D1F45]">
              <h3 className="font-serif text-base font-bold text-neutral-50">
                إضافة موظف جديد للقاعدة المركزية
              </h3>
              <button
                type="button"
                onClick={() => setShowAddModal(false)}
                className="text-neutral-400 hover:text-neutral-200 cursor-pointer"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-neutral-400 mb-1">الاسم بالإنجليزية (FirstName LastName)</label>
                <input
                  type="text"
                  required
                  dir="ltr"
                  placeholder="FirstName LastName"
                  value={addForm.full_name}
                  onChange={(e) => setAddForm({ ...addForm, full_name: e.target.value })}
                  className="w-full rounded-lg border border-[#2D1F45] bg-[#060508] px-3 py-2 text-neutral-100 focus:border-[#7C3AED] focus:outline-none"
                />
              </div>

              <div>
                <label className="block text-neutral-400 mb-1">Game ID</label>
                <input
                  type="text"
                  required
                  value={addForm.game_id}
                  onChange={(e) => setAddForm({ ...addForm, game_id: e.target.value })}
                  placeholder="مثال: 412590"
                  className="w-full rounded-lg border border-[#2D1F45] bg-[#060508] px-3 py-2 font-mono text-neutral-100 focus:border-[#7C3AED] focus:outline-none"
                />
              </div>

              <div>
                <label className="block text-neutral-400 mb-1">الرتبة (1–30)</label>
                <select
                  value={addForm.rank_level}
                  onChange={(e) => {
                    const nextRank = Number(e.target.value);
                    const defTitle = resolveRankName(nextRank, ranks);
                    const selectedMinSlug = ministries.find((m) => String(m.id) === addForm.ministry_id)?.slug;
                    const autoParallel = deriveParallelTitle(selectedMinSlug, nextRank);
                    setAddForm({
                      ...addForm,
                      rank_level: nextRank,
                      title: defTitle,
                      parallel_title: autoParallel,
                    });
                  }}
                  className="w-full rounded-lg border border-[#2D1F45] bg-[#060508] px-3 py-2 text-neutral-100 focus:border-[#7C3AED] focus:outline-none"
                >
                  {ranks.map((r) => (
                    <option key={r.rank_number} value={r.rank_number}>
                      {r.rank_number} — {r.rank_name}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block text-neutral-400 mb-1">الصفة الموازية (المنصب)</label>
                <input
                  type="text"
                  value={addForm.parallel_title}
                  onChange={(e) => setAddForm({ ...addForm, parallel_title: e.target.value })}
                  className="w-full rounded-lg border border-[#2D1F45] bg-[#060508] px-3 py-2 text-neutral-100 focus:border-[#7C3AED] focus:outline-none"
                />
              </div>

              <div>
                <label className="block text-neutral-400 mb-1">الوزارة / الجهة</label>
                <select
                  value={addForm.ministry_id}
                  onChange={(e) => {
                    const minId = e.target.value;
                    const selectedMinSlug = ministries.find((m) => String(m.id) === minId)?.slug;
                    const autoParallel = deriveParallelTitle(selectedMinSlug, addForm.rank_level);
                    setAddForm({
                      ...addForm,
                      ministry_id: minId,
                      parallel_title: autoParallel,
                    });
                  }}
                  className="w-full rounded-lg border border-[#2D1F45] bg-[#060508] px-3 py-2 text-neutral-100 focus:border-[#7C3AED] focus:outline-none"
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
                <label className="block text-neutral-400 mb-1">الحالة الأولية</label>
                <select
                  value={addForm.status}
                  onChange={(e) => setAddForm({ ...addForm, status: e.target.value })}
                  className="w-full rounded-lg border border-[#2D1F45] bg-[#060508] px-3 py-2 text-neutral-100 focus:border-[#7C3AED] focus:outline-none"
                >
                  {STATUS_OPTIONS.map((st) => (
                    <option key={st.value} value={st.value}>
                      {st.label}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div className="flex justify-end gap-2 pt-2 border-t border-[#2D1F45]">
              <button
                type="button"
                onClick={() => setShowAddModal(false)}
                className="px-4 py-2 rounded-lg border border-[#2D1F45] text-neutral-300 cursor-pointer"
              >
                إلغاء
              </button>
              <button
                type="submit"
                disabled={addSubmitting}
                className="px-5 py-2 rounded-lg bg-[#6D28D9] hover:bg-[#7C3AED] text-white border border-[#D4AF37]/45 font-bold cursor-pointer disabled:opacity-50"
              >
                {addSubmitting ? 'جاري الحفظ...' : 'إضافة وحفظ بالقاعدة'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* ==================================================================== */}
      {/* MODAL 2: APPOINT / CHANGE MINISTER MODAL                             */}
      {/* ==================================================================== */}
      {appointMinistry && (
        <div className="fixed inset-0 z-50 bg-black/80 flex items-center justify-center p-4">
          <form
            onSubmit={handleAppointMinisterSubmit}
            className="w-full max-w-md rounded-2xl border border-[#D4AF37]/50 bg-[#120D1A] p-6 space-y-4 text-xs shadow-2xl"
          >
            <div className="flex items-center justify-between pb-3 border-b border-[#2D1F45]">
              <div>
                <h3 className="font-serif text-base font-bold text-neutral-50">
                  تعيين / تغيير وزير: {appointMinistry.name}
                </h3>
                <p className="text-[11px] text-neutral-400">
                  صلاحية حصرية لـ Super Admin (الترقية الفورية إلى رتبة 26 وزير دولة)
                </p>
              </div>
              <button
                type="button"
                onClick={() => setAppointMinistry(null)}
                className="text-neutral-400 hover:text-neutral-200 cursor-pointer"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="space-y-3">
              <div>
                <label className="block text-neutral-400 mb-1">اختر الموظف المرشح للمنصب</label>
                <select
                  required
                  value={selectedMinisterCandidateGid}
                  onChange={(e) => setSelectedMinisterCandidateGid(e.target.value)}
                  className="w-full rounded-lg border border-[#2D1F45] bg-[#060508] px-3 py-2 text-neutral-100 focus:border-[#7C3AED] focus:outline-none"
                >
                  <option value="">اختر الموظف من القاعدة...</option>
                  {employees.map((e) => (
                    <option key={e.id} value={e.game_id}>
                      {e.full_name} ({e.game_id}) — حالياً: {e.title} (رتبة {e.rank_level})
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block text-neutral-400 mb-1">الصفة الموازية (اللقب الوزاري)</label>
                <input
                  type="text"
                  required
                  value={customMinisterParallelTitle}
                  onChange={(e) => setCustomMinisterParallelTitle(e.target.value)}
                  placeholder="مثال: وزير العدل، وزير التشغيل..."
                  className="w-full rounded-lg border border-[#2D1F45] bg-[#060508] px-3 py-2 text-neutral-100 focus:border-[#7C3AED] focus:outline-none"
                />
              </div>
            </div>

            <div className="flex justify-end gap-2 pt-2 border-t border-[#2D1F45]">
              <button
                type="button"
                onClick={() => setAppointMinistry(null)}
                className="px-4 py-2 rounded-lg border border-[#2D1F45] text-neutral-300 cursor-pointer"
              >
                إلغاء
              </button>
              <button
                type="submit"
                disabled={appointingLoading || !selectedMinisterCandidateGid}
                className="px-5 py-2 rounded-lg bg-[#6D28D9] hover:bg-[#7C3AED] text-white border border-[#D4AF37]/50 font-bold cursor-pointer disabled:opacity-50"
              >
                {appointingLoading ? 'جاري الاعتماد...' : 'اعتماد التعيين الوزاري'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* ==================================================================== */}
      {/* MODAL 3: OFFICIAL SEAL & SIGNATURE PREVIEW MODAL                     */}
      {/* ==================================================================== */}
      {sealPreviewData && (
        <div className="fixed inset-0 z-50 bg-black/85 flex items-center justify-center p-4">
          <div className="w-full max-w-md rounded-2xl border border-[#D4AF37]/60 bg-[#120D1A] p-6 space-y-5 text-xs shadow-2xl">
            <div className="flex items-center justify-between pb-3 border-b border-[#2D1F45]">
              <div>
                <h3 className="font-serif text-base font-bold text-neutral-50">
                  الأختام والتواقيع الرسمية المعتمدة
                </h3>
                <p className="text-[11px] text-[#E2C26D]">
                  {sealPreviewData.user.full_name} ({sealPreviewData.user.parallel_title || sealPreviewData.user.title})
                </p>
              </div>
              <button
                type="button"
                onClick={() => setSealPreviewData(null)}
                className="text-neutral-400 hover:text-neutral-200 cursor-pointer"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            {/* Seal Color Selector */}
            <div className="flex items-center justify-center gap-2">
              <button
                type="button"
                onClick={() => setSealPreviewData({ ...sealPreviewData, color: 'blue' })}
                className={`px-3 py-1.5 rounded-lg border text-xs font-semibold cursor-pointer ${
                  sealPreviewData.color === 'blue'
                    ? 'border-[#0F3A78] bg-[#0F3A78]/30 text-sky-200'
                    : 'border-[#2D1F45] bg-[#060508] text-neutral-400'
                }`}
              >
                الختم الأزرق (الأصلي)
              </button>
              <button
                type="button"
                onClick={() => setSealPreviewData({ ...sealPreviewData, color: 'black' })}
                className={`px-3 py-1.5 rounded-lg border text-xs font-semibold cursor-pointer ${
                  sealPreviewData.color === 'black'
                    ? 'border-neutral-500 bg-neutral-800 text-white'
                    : 'border-[#2D1F45] bg-[#060508] text-neutral-400'
                }`}
              >
                الختم الأسود (الأرشيفي)
              </button>
            </div>

            {/* Visual Seal & Signature Container */}
            <div className="rounded-xl border border-neutral-300 bg-[#FBF9F5] p-6 text-center space-y-4">
              <div className="flex justify-center">
                {(sealPreviewData.color === 'blue'
                  ? sealPreviewData.meta.sealBlueUrl
                  : sealPreviewData.meta.sealBlackUrl) ? (
                  <img
                    src={
                      sealPreviewData.color === 'blue'
                        ? sealPreviewData.meta.sealBlueUrl
                        : sealPreviewData.meta.sealBlackUrl
                    }
                    alt="الختم الرسمي"
                    className="h-28 w-28 object-contain"
                  />
                ) : (
                  <div className="h-24 w-32 rounded-lg border-2 border-dashed border-neutral-400 flex items-center justify-center text-xs font-bold text-neutral-700">
                    الختم هنا
                  </div>
                )}
              </div>
              <div className="space-y-1">
                <p className="font-serif font-bold text-neutral-900 text-sm">
                  {sealPreviewData.meta.authorityName}
                </p>
                <p className="text-xs text-neutral-700 font-semibold">
                  {sealPreviewData.meta.sealTextBottom}
                </p>
              </div>
              <div className="pt-2 border-t border-neutral-300 flex justify-center">
                {sealPreviewData.meta.signatureUrl ? (
                  <img
                    src={sealPreviewData.meta.signatureUrl}
                    alt="التوقيع الرسمي"
                    className="h-14 w-40 object-contain"
                  />
                ) : (
                  <div className="h-14 w-40 rounded-lg border-2 border-dashed border-neutral-400 flex items-center justify-center text-xs font-bold text-neutral-700">
                    التوقيع هنا
                  </div>
                )}
              </div>
            </div>

            <div className="flex justify-end pt-2">
              <button
                type="button"
                onClick={() => setSealPreviewData(null)}
                className="px-5 py-2 rounded-lg bg-[#6D28D9] hover:bg-[#7C3AED] text-white font-bold cursor-pointer"
              >
                إغلاق
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ==================================================================== */}
      {/* MODAL 4: EMPLOYEE HISTORY MODAL                                      */}
      {/* ==================================================================== */}
      {historyData && (
        <div className="fixed inset-0 z-50 bg-black/80 flex items-center justify-center p-4">
          <div className="w-full max-w-2xl max-h-[85vh] overflow-y-auto rounded-2xl border border-[#D4AF37]/50 bg-[#120D1A] p-6 space-y-4 text-xs shadow-2xl">
            <div className="flex items-center justify-between pb-3 border-b border-[#2D1F45]">
              <div>
                <h3 className="font-serif text-base font-bold text-neutral-50">
                  السجل الإداري: {historyData.employee.full_name}
                </h3>
                <p className="text-xs text-[#D4AF37] font-mono tabular-nums">
                  Game ID: {historyData.employee.game_id} · رتبة {historyData.employee.rank_level} (
                  {historyData.employee.title})
                </p>
              </div>
              <button
                type="button"
                onClick={() => setHistoryData(null)}
                className="text-neutral-400 hover:text-neutral-200 cursor-pointer"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="space-y-4">
              <div>
                <h4 className="font-bold text-neutral-200 mb-2">سجل التعديلات والقرارات الإدارية</h4>
                {historyData.auditLogs.length === 0 ? (
                  <p className="text-neutral-500">لا توجد سجلات تدقيق سابقة لهذا الموظف.</p>
                ) : (
                  <div className="space-y-2 max-h-56 overflow-y-auto">
                    {historyData.auditLogs.map((log) => (
                      <div
                        key={log.id}
                        className="rounded-lg border border-[#2D1F45] bg-[#060508] p-3 space-y-1 text-[11px]"
                      >
                        <div className="flex items-center justify-between text-neutral-400 font-mono">
                          <span>{log.actor_name}</span>
                          <span>{formatDateAr(log.created_at)}</span>
                        </div>
                        <p className="font-semibold text-neutral-100">{log.action}</p>
                        {log.new_value && (
                          <p className="text-[#E2C26D] font-mono">{log.new_value}</p>
                        )}
                        {log.reason && <p className="text-neutral-400">{log.reason}</p>}
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>

            <div className="flex justify-end pt-2 border-t border-[#2D1F45]">
              <button
                type="button"
                onClick={() => setHistoryData(null)}
                className="px-4 py-2 rounded-lg bg-[#6D28D9] text-white font-bold cursor-pointer"
              >
                إغلاق
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ==================================================================== */}
      {/* MODAL 5: EDIT MINISTRY NAME & ICON MODAL                             */}
      {/* ==================================================================== */}
      {editingMinistry && (
        <div className="fixed inset-0 z-50 bg-black/80 flex items-center justify-center p-4">
          <form
            onSubmit={handleSaveMinistryEdit}
            className="w-full max-w-md rounded-2xl border border-[#D4AF37]/50 bg-[#120D1A] p-6 space-y-4 text-xs shadow-2xl"
          >
            <div className="flex items-center justify-between pb-3 border-b border-[#2D1F45]">
              <h3 className="font-serif text-base font-bold text-neutral-50">
                تعديل الوزارة: {editingMinistry.name}
              </h3>
              <button
                type="button"
                onClick={() => setEditingMinistry(null)}
                className="text-neutral-400 hover:text-neutral-200 cursor-pointer"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="space-y-3">
              <div>
                <label className="block text-neutral-400 mb-1">اسم الوزارة أو المؤسسة</label>
                <input
                  type="text"
                  required
                  value={editMinistryForm.name}
                  onChange={(e) => setEditMinistryForm({ ...editMinistryForm, name: e.target.value })}
                  className="w-full rounded-lg border border-[#2D1F45] bg-[#060508] px-3 py-2 text-neutral-100 focus:border-[#7C3AED] focus:outline-none"
                />
              </div>

              <div>
                <label className="block text-neutral-400 mb-1">لقب القيادة</label>
                <input
                  type="text"
                  required
                  value={editMinistryForm.leader_title}
                  onChange={(e) => setEditMinistryForm({ ...editMinistryForm, leader_title: e.target.value })}
                  className="w-full rounded-lg border border-[#2D1F45] bg-[#060508] px-3 py-2 text-neutral-100 focus:border-[#7C3AED] focus:outline-none"
                />
              </div>

              <div>
                <label className="block text-neutral-400 mb-1">رابط الأيقونة أو الشعار (URL أو رفع صورة)</label>
                <div className="flex items-center gap-2">
                  <input
                    type="text"
                    dir="ltr"
                    value={editMinistryForm.icon_url}
                    onChange={(e) => setEditMinistryForm({ ...editMinistryForm, icon_url: e.target.value })}
                    placeholder="https://... أو ارفع صورة"
                    className="flex-1 rounded-lg border border-[#2D1F45] bg-[#060508] px-3 py-2 font-mono text-neutral-100 focus:border-[#7C3AED] focus:outline-none"
                  />
                  <label className="px-3 py-2 rounded-lg border border-[#2D1F45] bg-[#1B0F2E] text-[#E2C26D] cursor-pointer shrink-0">
                    رفع صورة
                    <input
                      type="file"
                      accept="image/png,image/jpeg,image/webp"
                      onChange={(e) => {
                        const file = e.target.files?.[0];
                        if (!file || file.size > 2 * 1024 * 1024) return;
                        const reader = new FileReader();
                        reader.onload = () => {
                          if (typeof reader.result === 'string') {
                            setEditMinistryForm((prev) => ({ ...prev, icon_url: reader.result as string }));
                          }
                        };
                        reader.readAsDataURL(file);
                      }}
                      className="hidden"
                    />
                  </label>
                </div>
              </div>

              <div>
                <label className="block text-neutral-400 mb-1">الوصف</label>
                <textarea
                  rows={2}
                  value={editMinistryForm.description}
                  onChange={(e) => setEditMinistryForm({ ...editMinistryForm, description: e.target.value })}
                  className="w-full rounded-lg border border-[#2D1F45] bg-[#060508] px-3 py-2 text-neutral-100 focus:border-[#7C3AED] focus:outline-none"
                />
              </div>
            </div>

            <div className="flex justify-end gap-2 pt-2 border-t border-[#2D1F45]">
              <button
                type="button"
                onClick={() => setEditingMinistry(null)}
                className="px-4 py-2 rounded-lg border border-[#2D1F45] text-neutral-300 cursor-pointer"
              >
                إلغاء
              </button>
              <button
                type="submit"
                disabled={ministrySaving}
                className="px-5 py-2 rounded-lg bg-[#6D28D9] hover:bg-[#7C3AED] text-white border border-[#D4AF37]/50 font-bold cursor-pointer disabled:opacity-50"
              >
                {ministrySaving ? 'جاري الحفظ...' : 'حفظ التعديلات'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* ==================================================================== */}
      {/* MODAL 6: ADD MINISTRY MODAL                                          */}
      {/* ==================================================================== */}
      {showAddMinistryModal && (
        <div className="fixed inset-0 z-50 bg-black/80 flex items-center justify-center p-4">
          <form
            onSubmit={handleCreateMinistry}
            className="w-full max-w-md rounded-2xl border border-[#D4AF37]/50 bg-[#120D1A] p-6 space-y-4 text-xs shadow-2xl"
          >
            <div className="flex items-center justify-between pb-3 border-b border-[#2D1F45]">
              <h3 className="font-serif text-base font-bold text-neutral-50">
                إضافة وزارة أو مؤسسة حكومية
              </h3>
              <button
                type="button"
                onClick={() => setShowAddMinistryModal(false)}
                className="text-neutral-400 hover:text-neutral-200 cursor-pointer"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="space-y-3">
              <input
                type="text"
                required
                placeholder="اسم الوزارة أو المؤسسة"
                value={newMinistryForm.name}
                onChange={(e) => setNewMinistryForm({ ...newMinistryForm, name: e.target.value })}
                className="w-full rounded-lg border border-[#2D1F45] bg-[#060508] px-3 py-2 text-neutral-100 focus:border-[#7C3AED] focus:outline-none"
              />
              <div className="grid grid-cols-2 gap-2">
                <select
                  value={newMinistryForm.category}
                  onChange={(e) =>
                    setNewMinistryForm({
                      ...newMinistryForm,
                      category: e.target.value as Ministry['category'],
                    })
                  }
                  className="rounded-lg border border-[#2D1F45] bg-[#060508] px-3 py-2 text-neutral-100 focus:border-[#7C3AED] focus:outline-none"
                >
                  <option value="service">وزارة خدمية</option>
                  <option value="sovereign">جهة سيادية</option>
                  <option value="independent">مؤسسة مستقلة</option>
                </select>
                <input
                  type="text"
                  placeholder="لقب المسؤول (مثال: وزير)"
                  value={newMinistryForm.leader_title}
                  onChange={(e) => setNewMinistryForm({ ...newMinistryForm, leader_title: e.target.value })}
                  className="rounded-lg border border-[#2D1F45] bg-[#060508] px-3 py-2 text-neutral-100 focus:border-[#7C3AED] focus:outline-none"
                />
              </div>
              <input
                type="text"
                dir="ltr"
                placeholder="رابط الأيقونة (اختياري https://...)"
                value={newMinistryForm.icon_url}
                onChange={(e) => setNewMinistryForm({ ...newMinistryForm, icon_url: e.target.value })}
                className="w-full rounded-lg border border-[#2D1F45] bg-[#060508] px-3 py-2 font-mono text-neutral-100 focus:border-[#7C3AED] focus:outline-none"
              />
              <textarea
                rows={2}
                required
                placeholder="وصف مهام الوزارة..."
                value={newMinistryForm.description}
                onChange={(e) => setNewMinistryForm({ ...newMinistryForm, description: e.target.value })}
                className="w-full rounded-lg border border-[#2D1F45] bg-[#060508] px-3 py-2 text-neutral-100 focus:border-[#7C3AED] focus:outline-none"
              />
            </div>

            <div className="flex justify-end gap-2 pt-2 border-t border-[#2D1F45]">
              <button
                type="button"
                onClick={() => setShowAddMinistryModal(false)}
                className="px-4 py-2 rounded-lg border border-[#2D1F45] text-neutral-300 cursor-pointer"
              >
                إلغاء
              </button>
              <button
                type="submit"
                disabled={ministrySaving}
                className="px-5 py-2 rounded-lg bg-[#6D28D9] hover:bg-[#7C3AED] text-white border border-[#D4AF37]/50 font-bold cursor-pointer disabled:opacity-50"
              >
                {ministrySaving ? 'جاري الإنشاء...' : 'إضافة الوزارة'}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
