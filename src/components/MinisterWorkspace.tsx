import { useCallback, useEffect, useState, type FormEvent } from 'react';
import {
  BookOpen,
  Check,
  CheckCircle2,
  ChevronDown,
  ClipboardCheck,
  Clock,
  FolderArchive,
  Megaphone,
  Plus,
  ScrollText,
  ShieldCheck,
  Stamp,
  ThumbsUp,
  Trash2,
  UserPlus,
  Users,
  X,
} from 'lucide-react';
import { apiRequest } from '../api.ts';
import {
  type Association,
  type AuthUser,
  type DailyUpdateItem,
  type ExamInfo,
  type ExamQuestion,
  type ExamSubmission,
  type GovRank,
  type HrRequest,
  type Law,
  type Ministry,
  type MinistryJoinRequest,
  type MinistryVerificationRequest,
  OFFICIAL_LAW_CATEGORIES,
  type Suggestion,
  formatDateAr,
  isEnglishFullName,
  isUserOnline,
  isValidNumericGameId,
  resolveRankName,
} from '../types.ts';
import { EntityDocumentsPanel } from './EntityDocumentsPanel.tsx';
import { ExportMenu } from './ExportMenu.tsx';

const STAFF_STATUS_CHOICES = [
  { code: 'active', label: 'نشيط', cls: 'text-emerald-300 border-emerald-500/40 bg-emerald-950/35' },
  { code: 'inactive', label: 'غير نشيط', cls: 'text-neutral-300 border-neutral-500/40 bg-neutral-900/70' },
  { code: 'suspended', label: 'موقوف', cls: 'text-amber-300 border-amber-500/40 bg-amber-950/35' },
  { code: 'dismissed', label: 'مفصول', cls: 'text-red-300 border-red-500/40 bg-red-950/35' },
] as const;

function getStaffStatusMeta(code: string) {
  if (code === 'resigned') return STAFF_STATUS_CHOICES[3];
  return STAFF_STATUS_CHOICES.find((s) => s.code === code) || STAFF_STATUS_CHOICES[0];
}

interface MinisterWorkspaceProps {
  authUser: AuthUser;
  ministries: Ministry[];
  ranks: GovRank[];
  hrRequests: HrRequest[];
  initialMinistryId?: number | null;
  onRefreshAll: () => void;
}

export function MinisterWorkspace({
  authUser,
  ministries,
  ranks,
  hrRequests,
  initialMinistryId,
  onRefreshAll,
}: MinisterWorkspaceProps) {
  const [selectedMinistryId, setSelectedMinistryId] = useState<number>(
    initialMinistryId ?? authUser.ministry_id ?? ministries[0]?.id ?? 1,
  );
  const [subTab, setSubTab] = useState<
    'staff' | 'submissions' | 'exam' | 'documents' | 'daily_updates' | 'laws_seals' | 'special'
  >('staff');

  const [ministry, setMinistry] = useState<Ministry | null>(null);
  const [exam, setExam] = useState<ExamInfo | null>(null);
  const [questions, setQuestions] = useState<ExamQuestion[]>([]);
  const [submissions, setSubmissions] = useState<ExamSubmission[]>([]);
  const [staff, setStaff] = useState<AuthUser[]>([]);
  const [joinRequests, setJoinRequests] = useState<MinistryJoinRequest[]>([]);
  const [verifications, setVerifications] = useState<MinistryVerificationRequest[]>([]);
  const [isDeputy, setIsDeputy] = useState(authUser.rank_level === 25 && authUser.role !== 'supreme_admin');
  const [isOversightReadOnly, setIsOversightReadOnly] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  const [examForm, setExamForm] = useState({
    title: '',
    description: '',
    duration_minutes: 10,
    passing_score: 60,
    is_active: true,
  });

  const [qForm, setQForm] = useState({
    question_text: '',
    option_a: '',
    option_b: '',
    option_c: '',
    option_d: '',
    correct_option: 'A' as 'A' | 'B' | 'C' | 'D',
    points: 25,
  });

  const [circForm, setCircForm] = useState({
    title: '',
    content: '',
    priority: 'عادي' as 'عادي' | 'عاجل',
  });

  const [directAddForm, setDirectAddForm] = useState({
    full_name: '',
    game_id: '',
    rank_level: 7,
    title: 'موظف حكومي',
    syncMode: 'by_rank' as 'by_rank' | 'by_title',
  });
  const [activeStaffPopover, setActiveStaffPopover] = useState<{
    userId: number;
    field: 'status' | 'rank';
  } | null>(null);
  const [savingStaffId, setSavingStaffId] = useState<number | null>(null);

  const [ombSuggestions, setOmbSuggestions] = useState<Suggestion[]>([]);
  const [assocList, setAssocList] = useState<Association[]>([]);
  const [cultureReadOnly, setCultureReadOnly] = useState(false);

  const [dailyUpdates, setDailyUpdates] = useState<DailyUpdateItem[]>([]);
  const [dailyForm, setDailyForm] = useState({
    action_type: 'added' as DailyUpdateItem['action_type'],
    target_game_id: '',
    target_full_name: '',
    new_rank: 7,
    new_title: 'موظف حكومي',
    notes: '',
  });
  const [dailySubmitting, setDailySubmitting] = useState(false);

  const [ministerLaws, setMinisterLaws] = useState<Law[]>([]);
  const [lawForm, setLawForm] = useState({
    title: '',
    category: OFFICIAL_LAW_CATEGORIES[0] as string,
    version: '1.0',
    summary: '',
    content: '',
  });
  const [editingLawId, setEditingLawId] = useState<number | null>(null);
  const [lawSubmitting, setLawSubmitting] = useState(false);

  const [customSealUrl, setCustomSealUrl] = useState(authUser.custom_seal_url || '');
  const [customSignatureUrl, setCustomSignatureUrl] = useState(authUser.custom_signature_url || '');
  const [sealSaving, setSealSaving] = useState(false);

  const isOmbudsman =
    authUser.role === 'supreme_admin' || authUser.ministry_slug === 'ombudsman';
  const isPrimeMinister =
    authUser.role === 'supreme_admin' ||
    authUser.ministry_slug === 'government-cabinet' ||
    authUser.rank_level === 28 ||
    authUser.rank_level === 27;
  const isCulture = authUser.ministry_slug === 'ministry-culture';
  const canSwitchMinistries =
    authUser.role === 'supreme_admin' ||
    authUser.rank_level === 28 ||
    authUser.rank_level === 27 ||
    authUser.ministry_slug === 'ombudsman' ||
    authUser.rank_level === 13;

  useEffect(() => {
    if (initialMinistryId) {
      setSelectedMinistryId(initialMinistryId);
    }
  }, [initialMinistryId]);

  const loadWorkspace = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const qs = canSwitchMinistries ? `?ministry_id=${selectedMinistryId}` : '';
      const res = await apiRequest<{
        ministry: Ministry;
        exam: ExamInfo | null;
        questions: ExamQuestion[];
        submissions: ExamSubmission[];
        staff: AuthUser[];
        joinRequests?: MinistryJoinRequest[];
        isDeputy?: boolean;
        isOversightReadOnly?: boolean;
      }>(`/api/ministry-admin/workspace${qs}`);

      setMinistry(res.ministry);
      setExam(res.exam);
      setQuestions(res.questions);
      setSubmissions(res.submissions);
      setStaff(res.staff);
      setJoinRequests(res.joinRequests || []);
      setIsDeputy(Boolean(res.isDeputy));
      setIsOversightReadOnly(Boolean(res.isOversightReadOnly));
      if (res.exam) {
        setExamForm({
          title: res.exam.title,
          description: res.exam.description,
          duration_minutes: res.exam.duration_minutes,
          passing_score: res.exam.passing_score,
          is_active: res.exam.is_active === 1,
        });
      }

      if (!res.isDeputy && authUser.rank_level !== 25) {
        try {
          const vRes = await apiRequest<{ requests: MinistryVerificationRequest[] }>(
            '/api/portal/ministry-verifications',
          );
          setVerifications(
            (vRes.requests || []).filter(
              (v) => v.status === 'pending' && v.requested_ministry_id === res.ministry.id,
            ),
          );
        } catch {
          setVerifications([]);
        }
      } else {
        setVerifications([]);
      }

      try {
        const sRes = await apiRequest<{ suggestions: Suggestion[] }>('/api/admin/suggestions');
        setOmbSuggestions(sRes.suggestions);
      } catch {
        setOmbSuggestions([]);
      }

      if (isOmbudsman || isPrimeMinister || isCulture) {
        try {
          const aRes = await apiRequest<{
            associations: Association[];
            readOnlyCultureFollowUp?: boolean;
          }>('/api/admin/associations');
          setAssocList(aRes.associations);
          setCultureReadOnly(Boolean(aRes.readOnlyCultureFollowUp));
        } catch {
          setAssocList([]);
        }
      }

      try {
        const [dRes, lRes] = await Promise.all([
          apiRequest<{ updates: DailyUpdateItem[] }>('/api/ministry/daily-updates').catch(() => ({
            updates: [],
          })),
          apiRequest<{ laws: Law[] }>('/api/minister/laws').catch(() => ({ laws: [] })),
        ]);
        setDailyUpdates(dRes.updates || []);
        setMinisterLaws(lRes.laws || []);
      } catch {
        // optional
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'تعذر تحميل بيانات الجهة.');
    } finally {
      setLoading(false);
    }
  }, [authUser.rank_level, canSwitchMinistries, selectedMinistryId, isOmbudsman, isPrimeMinister, isCulture]);

  useEffect(() => {
    loadWorkspace();
  }, [loadWorkspace]);

  const handleSaveExam = async (e: FormEvent) => {
    e.preventDefault();
    setNotice('');
    setError('');
    try {
      await apiRequest('/api/ministry-admin/exam', {
        method: 'PUT',
        body: JSON.stringify({ ...examForm, ministry_id: selectedMinistryId }),
      });
      setNotice('تم حفظ إعدادات الاختبار الوزاري بنجاح.');
      await loadWorkspace();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'تعذر حفظ الإعدادات.');
    }
  };

  const handleAddQuestion = async (e: FormEvent) => {
    e.preventDefault();
    setNotice('');
    setError('');
    try {
      await apiRequest('/api/ministry-admin/questions', {
        method: 'POST',
        body: JSON.stringify({ ...qForm, ministry_id: selectedMinistryId }),
      });
      setQForm({
        question_text: '',
        option_a: '',
        option_b: '',
        option_c: '',
        option_d: '',
        correct_option: 'A',
        points: 25,
      });
      setNotice('تمت إضافة السؤال إلى بنك الاختبار.');
      await loadWorkspace();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'تعذر إضافة السؤال.');
    }
  };

  const handleDeleteQuestion = async (id: number) => {
    await apiRequest(`/api/ministry-admin/questions/${id}`, { method: 'DELETE' });
    await loadWorkspace();
  };

  const handleReviewSubmission = async (subId: number, decision: 'approved' | 'rejected') => {
    const isOmbTarget = ministry?.slug === 'ombudsman';
    const initialTitle = isOmbTarget ? 'مفوض الوساطة والمتابعة' : 'موظف حكومي';
    const note =
      decision === 'approved'
        ? 'تم اعتماد النتيجة ومباشرة العمل في الجهة.'
        : 'لم يستوفِ المترشح معايير القبول المطلوبة.';
    try {
      await apiRequest(`/api/ministry-admin/submissions/${subId}/review`, {
        method: 'POST',
        body: JSON.stringify({
          decision,
          reviewer_note: note,
          initial_rank: 7,
          initial_title: initialTitle,
        }),
      });
      setNotice(
        decision === 'approved'
          ? 'تم اعتماد قبول المترشح وترسيمه وإرسال إشعار فوري له.'
          : 'تم رفض الطلب وإرسال إشعار للمترشح.'
      );
      await loadWorkspace();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'تعذر تنفيذ القرار.');
    }
  };

  const handleCreateCircular = async (e: FormEvent) => {
    e.preventDefault();
    await apiRequest('/api/ministry-admin/circulars', {
      method: 'POST',
      body: JSON.stringify(circForm),
    });
    setCircForm({ title: '', content: '', priority: 'عادي' });
    setNotice('تم نشر التعميم الداخلي لموظفي الجهة.');
    onRefreshAll();
  };

  const handleDecideHrRequest = async (id: number, status: 'approved' | 'rejected') => {
    setError('');
    setNotice('');
    try {
      const res = await apiRequest<{ message?: string }>(`/api/portal/hr-requests/${id}`, {
        method: 'PATCH',
        body: JSON.stringify({
          status,
          reviewer_note: status === 'approved' ? 'معتمد من رئاسة الجهة.' : 'تم رفض الطلب.',
        }),
      });
      setNotice(res.message || 'تم تحديث حالة الطلب الإداري.');
      onRefreshAll();
      await loadWorkspace();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'تعذر معالجة الطلب.');
    }
  };

  const handleInlineStaffPatch = async (
    userId: number,
    payload: { status?: string; rank_level?: number; title?: string; syncMode?: 'by_rank' | 'by_title' }
  ) => {
    setActiveStaffPopover(null);
    setSavingStaffId(userId);
    setError('');
    setNotice('');
    try {
      const res = await apiRequest<{
        staffMember: AuthUser;
        syncResult?: { ok: boolean };
        pendingApproval?: boolean;
        message?: string;
      }>(`/api/ministry-admin/staff/${userId}`, {
        method: 'PATCH',
        body: JSON.stringify(payload),
      });
      if (res.pendingApproval) {
        setNotice(res.message || 'تم رفع مقترح التعديل بنجاح إلى Super Admin بانتظار الاعتماد النهائي.');
      } else {
        setNotice(
          `تم تحديث ${res.staffMember.full_name} (${res.staffMember.rank_level} — ${res.staffMember.title})${
            res.syncResult?.ok ? ' ومزامنته مع القاعدة المركزية.' : '.'
          }`
        );
      }
      await loadWorkspace();
      onRefreshAll();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'تعذر تحديث بيانات الموظف.');
    } finally {
      setSavingStaffId(null);
    }
  };

  const handleUpdateSuggestion = async (
    id: number,
    status: Suggestion['status'],
    official_response: string
  ) => {
    await apiRequest(`/api/admin/suggestions/${id}`, {
      method: 'PATCH',
      body: JSON.stringify({ status, official_response }),
    });
    setNotice('تم تحديث الرد الرسمي.');
    await loadWorkspace();
  };

  const handleUpdateAssoc = async (
    id: number,
    status: Association['status'],
    temp_receipt_no: string,
    final_receipt_no: string,
    admin_note: string
  ) => {
    setError('');
    try {
      await apiRequest(`/api/admin/associations/${id}`, {
        method: 'PATCH',
        body: JSON.stringify({ status, temp_receipt_no, final_receipt_no, admin_note }),
      });
      setNotice('تم تحديث مسار طلب الجمعية المدنية.');
      await loadWorkspace();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'تعذر تحديث الطلب.');
    }
  };

  const handleSuggestJoinRequest = async (id: number) => {
    setError('');
    setNotice('');
    try {
      await apiRequest(`/api/ministry-admin/join-requests/${id}/suggest`, {
        method: 'POST',
        body: JSON.stringify({ deputy_note: 'اقتراح القبول من نائب الوزير' }),
      });
      setNotice('تم تسجيل توصيتك (اقتراح القبول) ليرفع للوزير للقرار النهائي.');
      await loadWorkspace();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'تعذر تسجيل الاقتراح.');
    }
  };

  const handleDecideJoinRequest = async (id: number, decision: 'approved' | 'rejected') => {
    setError('');
    setNotice('');
    try {
      await apiRequest(`/api/ministry-admin/join-requests/${id}/decide`, {
        method: 'POST',
        body: JSON.stringify({
          decision,
          reviewer_note: decision === 'approved' ? 'معتمد من معالي الوزير' : 'مرفوض من معالي الوزير',
        }),
      });
      setNotice(
        decision === 'approved'
          ? 'تم القبول النهائي وربط الموظف بالوزارة في القاعدة المركزية.'
          : 'تم رفض طلب الانضمام وإشعار المتقدم.',
      );
      await loadWorkspace();
      onRefreshAll();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'تعذر البت في الطلب.');
    }
  };

  const handleDirectAddStaff = async (e: FormEvent) => {
    e.preventDefault();
    setError('');
    setNotice('');
    if (!isEnglishFullName(directAddForm.full_name)) {
      setError('يجب كتابة اسم الموظف بالإنجليزية بصيغة FirstName LastName مثال: Nasser NasFar');
      return;
    }
    try {
      const res = await apiRequest<{ pendingApproval?: boolean; message?: string }>('/api/ministry-admin/staff/direct-add', {
        method: 'POST',
        body: JSON.stringify({
          ...directAddForm,
          full_name: directAddForm.full_name.trim(),
          ministry_id: selectedMinistryId,
        }),
      });
      setDirectAddForm({ full_name: '', game_id: '', rank_level: 7, title: 'موظف حكومي', syncMode: 'by_rank' });
      if (res?.pendingApproval) {
        setNotice('تم تسجيل طلب إضافة الموظف بنجاح وهو بانتظار موافقة Super Admin في الإدارة المركزية.');
      } else {
        setNotice('تمت إضافة الموظف مباشرة للوزارة واعتماد دخوله التلقائي.');
      }
      await loadWorkspace();
      onRefreshAll();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'تعذر إضافة الموظف مباشرة.');
    }
  };

  const handleRemoveStaff = async (userId: number) => {
    setError('');
    setNotice('');
    try {
      await apiRequest(`/api/ministry-admin/staff/${userId}`, { method: 'DELETE' });
      setNotice('تمت إزالة الموظف من الوزارة بنجاح.');
      await loadWorkspace();
      onRefreshAll();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'تعذر إزالة الموظف.');
    }
  };

  const handleVerificationDecision = async (id: number, decision: 'approved' | 'rejected') => {
    setError('');
    setNotice('');
    try {
      await apiRequest(`/api/portal/ministry-verifications/${id}`, {
        method: 'PATCH',
        body: JSON.stringify({
          decision,
          reviewer_note: decision === 'approved' ? 'اعتماد معالي الوزير' : 'رفض من معالي الوزير',
        }),
      });
      setNotice(decision === 'approved' ? 'تم اعتماد انتماء الموظف للوزارة.' : 'تم رفض الطلب.');
      await loadWorkspace();
      onRefreshAll();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'تعذر معالجة التحقق.');
    }
  };

  const handleSubmitDailyUpdate = async (e: FormEvent) => {
    e.preventDefault();
    setError('');
    setNotice('');
    if (!isValidNumericGameId(dailyForm.target_game_id)) {
      setError('رقم الهوية (ID) يجب أن يكون أرقاماً صحيحة فقط بدون حروف أو أصفار بادئة.');
      return;
    }
    if (!isEnglishFullName(dailyForm.target_full_name)) {
      setError('يجب كتابة الاسم بالإنجليزية بصيغة FirstName LastName.');
      return;
    }
    setDailySubmitting(true);
    try {
      await apiRequest('/api/ministry/daily-updates', {
        method: 'POST',
        body: JSON.stringify({
          ...dailyForm,
          target_game_id: dailyForm.target_game_id.trim(),
          target_full_name: dailyForm.target_full_name.trim(),
          ministry_id: selectedMinistryId,
        }),
      });
      setDailyForm({
        action_type: 'added',
        target_game_id: '',
        target_full_name: '',
        new_rank: 7,
        new_title: 'موظف حكومي',
        notes: '',
      });
      setNotice('تم تسجيل التحديث اليومي وسيتم تطبيقه تلقائياً في قاعدة البيانات عند 12 منتصف الليل.');
      await loadWorkspace();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'تعذر حفظ التحديث اليومي.');
    } finally {
      setDailySubmitting(false);
    }
  };

  const handleSubmitMinisterLaw = async (e: FormEvent) => {
    e.preventDefault();
    setError('');
    setNotice('');
    setLawSubmitting(true);
    try {
      if (editingLawId) {
        await apiRequest(`/api/minister/laws/${editingLawId}`, {
          method: 'PUT',
          body: JSON.stringify(lawForm),
        });
        setNotice('تم تعديل مشروع القانون وإعادة رفعه لموافقة الملك.');
      } else {
        await apiRequest('/api/minister/laws', {
          method: 'POST',
          body: JSON.stringify(lawForm),
        });
        setNotice('تم رفع مشروع القانون وإحالته للديوان الملكي لموافقة الملك.');
      }
      setEditingLawId(null);
      setLawForm({
        title: '',
        category: OFFICIAL_LAW_CATEGORIES[0] as string,
        version: '1.0',
        summary: '',
        content: '',
      });
      await loadWorkspace();
      onRefreshAll();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'تعذر حفظ مشروع القانون.');
    } finally {
      setLawSubmitting(false);
    }
  };

  const handleSaveSealAndSignature = async (e: FormEvent) => {
    e.preventDefault();
    setError('');
    setNotice('');
    setSealSaving(true);
    try {
      await apiRequest('/api/minister/seal-signature', {
        method: 'POST',
        body: JSON.stringify({
          custom_seal_url: customSealUrl.trim(),
          custom_signature_url: customSignatureUrl.trim(),
        }),
      });
      setNotice('تم حفظ الختم والتوقيع الرسمي لحسابك بنجاح.');
      onRefreshAll();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'تعذر حفظ الختم والتوقيع.');
    } finally {
      setSealSaving(false);
    }
  };

  const ministryRequests = hrRequests.filter(
    (r) => r.status === 'pending' || r.status === 'pending_super_admin'
  );

  const availableMinistries =
    authUser.role === 'supreme_admin' ||
    authUser.rank_level === 28 ||
    authUser.rank_level === 27 ||
    authUser.ministry_slug === 'ombudsman'
      ? ministries
      : ministries.filter((m) => m.slug !== 'ombudsman');

  const canActAsMinister =
    authUser.role === 'supreme_admin' ||
    (!isDeputy && !isOversightReadOnly && authUser.role === 'minister');

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <p className="text-xs font-semibold text-[#D4AF37]">
            {isDeputy
              ? 'صلاحية نائب الوزير — معاينة واقتراح القبول فقط'
              : isOversightReadOnly
              ? 'وضع المراقبة الوزارية — للقراءة فقط'
              : ministry?.slug === 'ombudsman'
              ? 'مؤسسة وسيط المملكة والحكامة الإدارية'
              : 'إدارة الوزارة والمؤسسة الحكومية'}
          </p>
          <h2 className="font-display text-xl font-bold text-neutral-50">
            {ministry?.name || 'مكتب الوزير'}
          </h2>
        </div>

        {canSwitchMinistries && (
          <select
            value={selectedMinistryId}
            onChange={(e) => setSelectedMinistryId(Number(e.target.value))}
            className="rounded-lg border border-[#2D1F45] bg-[#120D1A] px-3 py-2 text-xs text-neutral-100 focus:border-[#7C3AED] focus:outline-none"
          >
            {availableMinistries.map((m) => (
              <option key={m.id} value={m.id}>
                {m.name}
              </option>
            ))}
          </select>
        )}
      </div>

      <div className="flex flex-wrap items-center gap-1 p-1 rounded-lg bg-[#120D1A] border border-[#2D1F45] w-fit">
        <button
          type="button"
          onClick={() => setSubTab('staff')}
          className={`px-3.5 py-2 text-xs font-semibold rounded-md transition-colors cursor-pointer ${
            subTab === 'staff'
              ? 'bg-[#6D28D9] text-white border border-[#D4AF37]/45'
              : 'text-neutral-300 hover:text-neutral-100'
          }`}
        >
          إدارة الموظفين والانضمام ({staff.length} / {joinRequests.filter((j) => j.status === 'pending').length})
        </button>
        <button
          type="button"
          onClick={() => setSubTab('submissions')}
          className={`px-3.5 py-2 text-xs font-semibold rounded-md transition-colors cursor-pointer ${
            subTab === 'submissions'
              ? 'bg-[#6D28D9] text-white border border-[#D4AF37]/45'
              : 'text-neutral-300 hover:text-neutral-100'
          }`}
        >
          نتائج الاختبارات ({submissions.filter((s) => s.status === 'pending').length})
        </button>
        <button
          type="button"
          onClick={() => setSubTab('exam')}
          className={`px-3.5 py-2 text-xs font-semibold rounded-md transition-colors cursor-pointer ${
            subTab === 'exam'
              ? 'bg-[#6D28D9] text-white border border-[#D4AF37]/45'
              : 'text-neutral-300 hover:text-neutral-100'
          }`}
        >
          الاختبار وبنك الأسئلة ({questions.length})
        </button>
        <button
          type="button"
          onClick={() => setSubTab('documents')}
          className={`inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold rounded-md transition-colors cursor-pointer ${
            subTab === 'documents'
              ? 'bg-[#6D28D9] text-white border border-[#D4AF37]/45'
              : 'text-neutral-300 hover:text-neutral-100'
          }`}
        >
          <FolderArchive className="h-3.5 w-3.5" />
          <span>الوثائق والأرشيف</span>
        </button>
        <button
          type="button"
          onClick={() => setSubTab('daily_updates')}
          className={`inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold rounded-md transition-colors cursor-pointer ${
            subTab === 'daily_updates'
              ? 'bg-[#6D28D9] text-white border border-[#D4AF37]/45'
              : 'text-neutral-300 hover:text-neutral-100'
          }`}
        >
          <Clock className="h-3.5 w-3.5" />
          <span>التحديث اليومي ({dailyUpdates.length})</span>
        </button>
        <button
          type="button"
          onClick={() => setSubTab('laws_seals')}
          className={`inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold rounded-md transition-colors cursor-pointer ${
            subTab === 'laws_seals'
              ? 'bg-[#6D28D9] text-white border border-[#D4AF37]/45'
              : 'text-neutral-300 hover:text-neutral-100'
          }`}
        >
          <Stamp className="h-3.5 w-3.5" />
          <span>مشاريع القوانين والختم</span>
        </button>
        {(isOmbudsman || isPrimeMinister || isCulture || ombSuggestions.length > 0) && (
          <button
            type="button"
            onClick={() => setSubTab('special')}
            className={`px-3.5 py-2 text-xs font-semibold rounded-md transition-colors cursor-pointer ${
              subTab === 'special'
                ? 'bg-[#6D28D9] text-white border border-[#D4AF37]/45'
                : 'text-neutral-300 hover:text-neutral-100'
            }`}
          >
            {isOmbudsman
              ? 'الوساطة والجمعيات'
              : isPrimeMinister
              ? 'اعتماد الجمعيات الأولي'
              : 'الطلبات المحالة والمتابعة'}
          </button>
        )}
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

      {loading ? (
        <p className="text-xs text-neutral-400">جاري تحميل بيانات الجهة...</p>
      ) : subTab === 'daily_updates' ? (
        <div className="space-y-6 text-xs">
          <form
            onSubmit={handleSubmitDailyUpdate}
            className="rounded-xl border border-[#2D1F45] bg-[#120D1A] p-6 space-y-4"
          >
            <div className="pb-3 border-b border-[#2D1F45]">
              <h3 className="font-display text-base font-bold text-[#E2C26D]">
                التحديث اليومي لحركة الموظفين (يُطبق تلقائياً الساعة 12 منتصف الليل)
              </h3>
              <p className="text-neutral-400 mt-0.5">
                سجل الإضافات، الترقيات، المغادرين، الاستقالات أو الفصل ليتم ترحيلها تلقائياً إلى قاعدة الموظفين أو المواطنين.
              </p>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
              <div>
                <label className="block text-neutral-300 mb-1">نوع التحديث</label>
                <select
                  value={dailyForm.action_type}
                  onChange={(e) =>
                    setDailyForm({
                      ...dailyForm,
                      action_type: e.target.value as DailyUpdateItem['action_type'],
                    })
                  }
                  className="w-full rounded-lg border border-[#2D1F45] bg-[#060508] px-3 py-2 text-neutral-100"
                >
                  <option value="added">إضافة موظف جديد</option>
                  <option value="promoted">ترقية موظف</option>
                  <option value="resigned">استقالة</option>
                  <option value="departed">مغادرة</option>
                  <option value="dismissed">فصل</option>
                </select>
              </div>
              <div>
                <label className="block text-neutral-300 mb-1">Game ID (أرقام فقط)</label>
                <input
                  type="text"
                  required
                  inputMode="numeric"
                  value={dailyForm.target_game_id}
                  onChange={(e) => setDailyForm({ ...dailyForm, target_game_id: e.target.value.replace(/\s+/g, '') })}
                  placeholder="مثال: 412590"
                  className="w-full rounded-lg border border-[#2D1F45] bg-[#060508] px-3 py-2 font-mono text-neutral-100"
                />
              </div>
              <div>
                <label className="block text-neutral-300 mb-1">الاسم بالإنجليزية (FirstName LastName)</label>
                <input
                  type="text"
                  required
                  dir="ltr"
                  value={dailyForm.target_full_name}
                  onChange={(e) => setDailyForm({ ...dailyForm, target_full_name: e.target.value })}
                  placeholder="e.g. Tariq AlHarbi"
                  className="w-full rounded-lg border border-[#2D1F45] bg-[#060508] px-3 py-2 text-neutral-100"
                />
              </div>
              <div>
                <label className="block text-neutral-300 mb-1">الرتبة الجديدة (عند الإضافة أو الترقية)</label>
                <select
                  value={dailyForm.new_rank}
                  onChange={(e) => {
                    const rk = Number(e.target.value);
                    setDailyForm({ ...dailyForm, new_rank: rk, new_title: resolveRankName(rk, ranks) });
                  }}
                  className="w-full rounded-lg border border-[#2D1F45] bg-[#060508] px-3 py-2 text-neutral-100"
                >
                  {ranks.filter((r) => r.rank_number <= 25).map((r) => (
                    <option key={r.rank_number} value={r.rank_number}>
                      {r.rank_number} — {r.rank_name}
                    </option>
                  ))}
                </select>
              </div>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <input
                type="text"
                value={dailyForm.new_title}
                onChange={(e) => setDailyForm({ ...dailyForm, new_title: e.target.value })}
                placeholder="المنصب / الصفة"
                className="rounded-lg border border-[#2D1F45] bg-[#060508] px-3 py-2 text-neutral-100"
              />
              <input
                type="text"
                value={dailyForm.notes}
                onChange={(e) => setDailyForm({ ...dailyForm, notes: e.target.value })}
                placeholder="سبب أو ملاحظات التحديث اليومي..."
                className="rounded-lg border border-[#2D1F45] bg-[#060508] px-3 py-2 text-neutral-100"
              />
            </div>
            <button
              type="submit"
              disabled={dailySubmitting}
              className="px-5 py-2 font-bold text-white bg-[#6D28D9] hover:bg-[#7C3AED] border border-[#D4AF37]/45 rounded-lg cursor-pointer disabled:opacity-60"
            >
              {dailySubmitting ? 'جاري التسجيل...' : 'تسجيل التحديث اليومي للجدولة'}
            </button>
          </form>

          <div className="rounded-xl border border-[#2D1F45] bg-[#120D1A] p-6 space-y-3">
            <h3 className="font-display text-base font-bold text-neutral-50">
              سجل التحديثات اليومية للوزارة ({dailyUpdates.length})
            </h3>
            {dailyUpdates.length === 0 ? (
              <p className="text-neutral-400">لا توجد تحديثات يومية مسجلة حتى الآن.</p>
            ) : (
              <div className="space-y-2">
                {dailyUpdates.map((u) => (
                  <div
                    key={u.id}
                    className="rounded-lg border border-[#2D1F45] bg-[#060508] p-3.5 flex flex-wrap items-center justify-between gap-3"
                  >
                    <div>
                      <span className="font-bold text-neutral-100" dir="ltr">
                        {u.target_full_name}
                      </span>{' '}
                      <span className="font-mono text-[#D4AF37]">({u.target_game_id})</span>
                      <span className="mx-2 text-neutral-500">·</span>
                      <span className="text-neutral-300">{u.action_type}</span>
                      {u.notes && <p className="text-neutral-400 mt-0.5">{u.notes}</p>}
                    </div>
                    <span
                      className={`px-2.5 py-1 rounded text-[11px] font-semibold ${
                        u.status === 'applied'
                          ? 'bg-emerald-950/50 text-emerald-300 border border-emerald-500/30'
                          : 'bg-amber-950/50 text-amber-300 border border-amber-500/30'
                      }`}
                    >
                      {u.status === 'applied' ? 'تم التطبيق في القاعدة' : 'مجدول لـ 12 منتصف الليل'}
                    </span>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      ) : subTab === 'laws_seals' ? (
        <div className="space-y-6 text-xs">
          {/* Custom Seal & Signature Upload */}
          <form
            onSubmit={handleSaveSealAndSignature}
            className="rounded-xl border border-[#2D1F45] bg-[#120D1A] p-6 space-y-4"
          >
            <div className="pb-3 border-b border-[#2D1F45]">
              <h3 className="font-display text-base font-bold text-[#E2C26D]">
                الختم الرسمي والتوقيع الشخصي للوزير
              </h3>
              <p className="text-neutral-400 mt-0.5">
                ارفع صورة الختم والتوقيع الرسمي لحسابك (PNG/JPG/WEBP)، أو يظهر موضع الختم والتوقيع كإطار إرشادي لحين الرفع.
              </p>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
              <div className="rounded-lg border border-[#2D1F45] bg-[#060508] p-4 space-y-3">
                <p className="font-bold text-neutral-200">1. الختم الرسمي</p>
                {customSealUrl ? (
                  <img
                    src={customSealUrl}
                    alt="الختم المرفوع"
                    className="h-24 w-24 object-contain mx-auto rounded bg-white/5 p-1"
                  />
                ) : (
                  <div className="h-24 w-36 mx-auto rounded-lg border-2 border-dashed border-[#D4AF37]/50 flex items-center justify-center text-[#D4AF37] font-bold">
                    الختم هنا
                  </div>
                )}
                <input
                  type="text"
                  value={customSealUrl}
                  onChange={(e) => setCustomSealUrl(e.target.value)}
                  placeholder="رابط صورة الختم أو اختر ملفاً بالأسفل"
                  className="w-full rounded border border-[#2D1F45] bg-[#120D1A] px-3 py-1.5 text-neutral-100"
                />
                <input
                  type="file"
                  accept="image/png,image/jpeg,image/webp"
                  onChange={(e) => {
                    const f = e.target.files?.[0];
                    if (!f) return;
                    const reader = new FileReader();
                    reader.onload = () => setCustomSealUrl(String(reader.result || ''));
                    reader.readAsDataURL(f);
                  }}
                  className="text-neutral-400"
                />
              </div>

              <div className="rounded-lg border border-[#2D1F45] bg-[#060508] p-4 space-y-3">
                <p className="font-bold text-neutral-200">2. التوقيع الشخصي</p>
                {customSignatureUrl ? (
                  <img
                    src={customSignatureUrl}
                    alt="التوقيع المرفوع"
                    className="h-24 w-44 object-contain mx-auto rounded bg-white/5 p-1"
                  />
                ) : (
                  <div className="h-24 w-44 mx-auto rounded-lg border-2 border-dashed border-[#D4AF37]/50 flex items-center justify-center text-[#D4AF37] font-bold">
                    التوقيع هنا
                  </div>
                )}
                <input
                  type="text"
                  value={customSignatureUrl}
                  onChange={(e) => setCustomSignatureUrl(e.target.value)}
                  placeholder="رابط صورة التوقيع أو اختر ملفاً بالأسفل"
                  className="w-full rounded border border-[#2D1F45] bg-[#120D1A] px-3 py-1.5 text-neutral-100"
                />
                <input
                  type="file"
                  accept="image/png,image/jpeg,image/webp"
                  onChange={(e) => {
                    const f = e.target.files?.[0];
                    if (!f) return;
                    const reader = new FileReader();
                    reader.onload = () => setCustomSignatureUrl(String(reader.result || ''));
                    reader.readAsDataURL(f);
                  }}
                  className="text-neutral-400"
                />
              </div>
            </div>

            <button
              type="submit"
              disabled={sealSaving}
              className="px-5 py-2 font-bold text-white bg-[#6D28D9] hover:bg-[#7C3AED] border border-[#D4AF37]/45 rounded-lg cursor-pointer disabled:opacity-60"
            >
              {sealSaving ? 'جاري الحفظ...' : 'حفظ الختم والتوقيع'}
            </button>
          </form>

          {/* Minister Laws Proposal & Resubmit */}
          {canActAsMinister && (
            <form
              onSubmit={handleSubmitMinisterLaw}
              className="rounded-xl border border-[#2D1F45] bg-[#120D1A] p-6 space-y-4"
            >
              <div className="flex items-center justify-between gap-3 pb-3 border-b border-[#2D1F45]">
                <div className="flex items-center gap-2">
                  <ScrollText className="h-4 w-4 text-[#D4AF37]" />
                  <h3 className="font-display text-base font-bold text-neutral-50">
                    {editingLawId ? 'تعديل وإعادة رفع مشروع القانون للملك' : 'اقتراح مشروع قانون جديد (يرفع للملك ثم الإدارة)'}
                  </h3>
                </div>
                {editingLawId && (
                  <button
                    type="button"
                    onClick={() => {
                      setEditingLawId(null);
                      setLawForm({
                        title: '',
                        category: OFFICIAL_LAW_CATEGORIES[0] as string,
                        version: '1.0',
                        summary: '',
                        content: '',
                      });
                    }}
                    className="text-neutral-400 hover:text-neutral-200 cursor-pointer"
                  >
                    إلغاء التعديل
                  </button>
                )}
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <input
                  type="text"
                  required
                  value={lawForm.title}
                  onChange={(e) => setLawForm({ ...lawForm, title: e.target.value })}
                  placeholder="عنوان مشروع القانون"
                  className="sm:col-span-2 rounded-lg border border-[#2D1F45] bg-[#060508] px-3 py-2 text-neutral-100"
                />
                <select
                  value={lawForm.category}
                  onChange={(e) => setLawForm({ ...lawForm, category: e.target.value })}
                  className="rounded-lg border border-[#2D1F45] bg-[#060508] px-3 py-2 text-neutral-100"
                >
                  {OFFICIAL_LAW_CATEGORIES.map((c) => (
                    <option key={c} value={c}>
                      {c}
                    </option>
                  ))}
                </select>
              </div>
              <input
                type="text"
                value={lawForm.summary}
                onChange={(e) => setLawForm({ ...lawForm, summary: e.target.value })}
                placeholder="ملخص تشريعي"
                className="w-full rounded-lg border border-[#2D1F45] bg-[#060508] px-3 py-2 text-neutral-100"
              />
              <textarea
                rows={4}
                required
                value={lawForm.content}
                onChange={(e) => setLawForm({ ...lawForm, content: e.target.value })}
                placeholder="بنود ونص مشروع القانون..."
                className="w-full rounded-lg border border-[#2D1F45] bg-[#060508] px-3 py-2 text-neutral-100"
              />
              <button
                type="submit"
                disabled={lawSubmitting}
                className="px-5 py-2 font-bold text-white bg-[#6D28D9] hover:bg-[#7C3AED] border border-[#D4AF37]/45 rounded-lg cursor-pointer disabled:opacity-60"
              >
                {lawSubmitting
                  ? 'جاري الرفع...'
                  : editingLawId
                  ? 'حفظ وإعادة الرفع لموافقة الملك'
                  : 'رفع المشروع لموافقة الملك'}
              </button>
            </form>
          )}

          <div className="rounded-xl border border-[#2D1F45] bg-[#120D1A] p-6 space-y-3">
            <h3 className="font-display text-base font-bold text-neutral-50 flex items-center gap-2">
              <BookOpen className="h-4 w-4 text-[#D4AF37]" />
              <span>مشاريع القوانين الخاصة بالوزارة ({ministerLaws.length})</span>
            </h3>
            {ministerLaws.length === 0 ? (
              <p className="text-neutral-400">لا توجد مشاريع قوانين مرفوعة من هذه الوزارة بعد.</p>
            ) : (
              <div className="space-y-2.5">
                {ministerLaws.map((l) => (
                  <div
                    key={l.id}
                    className="rounded-lg border border-[#2D1F45] bg-[#060508] p-4 flex flex-wrap items-center justify-between gap-3"
                  >
                    <div className="space-y-1">
                      <p className="font-bold text-neutral-100">
                        <span className="font-mono text-[#D4AF37]">{l.code_number}</span> · {l.title}
                      </p>
                      <p className="text-neutral-400">المرحلة: {l.review_stage}</p>
                      {l.reviewer_note && (
                        <p className="text-amber-300">سبب الإرجاع / ملاحظة المراجع: {l.reviewer_note}</p>
                      )}
                    </div>
                    {l.review_stage === 'مرفوض - مرجع للوزير' && canActAsMinister && (
                      <button
                        type="button"
                        onClick={() => {
                          setEditingLawId(l.id);
                          setLawForm({
                            title: l.title,
                            category: l.category,
                            version: l.version,
                            summary: l.summary,
                            content: l.content,
                          });
                        }}
                        className="px-3 py-1.5 rounded bg-[#6D28D9] hover:bg-[#7C3AED] text-white font-semibold cursor-pointer"
                      >
                        تعديل وإعادة الرفع
                      </button>
                    )}
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      ) : subTab === 'documents' ? (
        <EntityDocumentsPanel
          authUser={authUser}
          ministries={ministries}
          fixedMinistryId={ministry?.id ?? selectedMinistryId}
          allowUpload={canActAsMinister}
          canDelete={canActAsMinister}
          title={`وثائق وأرشيف ${ministry?.name || 'الوزارة'}`}
          subtitle="رفع وحفظ الوثائق الرسمية الخاصة بهذه الوزارة فقط (PDF / PNG / JPG / WEBP) مع رقم تسلسلي GOV-XXX."
        />
      ) : subTab === 'submissions' ? (
        <div className="rounded-xl border border-[#2D1F45] bg-[#120D1A] p-6 space-y-4">
          <div className="flex items-center gap-2 pb-3 border-b border-[#2D1F45]">
            <ClipboardCheck className="h-4 w-4 text-[#D4AF37]" />
            <h3 className="font-display text-base font-bold text-neutral-50">
              ملفات المترشحين لاختبار الجهة
            </h3>
          </div>

          {submissions.length === 0 ? (
            <p className="text-xs text-neutral-400">لا توجد طلبات اختبار مقدمة لهذه الجهة حتى الآن.</p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-right text-xs">
                <thead>
                  <tr className="border-b border-[#2D1F45] text-neutral-400">
                    <th className="py-2.5 pl-4 font-medium">المترشح</th>
                    <th className="py-2.5 px-4 font-medium">المعرف</th>
                    <th className="py-2.5 px-4 font-medium">الدرجة</th>
                    <th className="py-2.5 px-4 font-medium">التاريخ</th>
                    <th className="py-2.5 px-4 font-medium">الحالة</th>
                    <th className="py-2.5 pr-4 font-medium">القرار</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#2D1F45]/70">
                  {submissions.map((s) => (
                    <tr key={s.id} className="hover:bg-[#1A1128]/40">
                      <td className="py-3 pl-4 font-medium text-neutral-100">{s.trainee_name}</td>
                      <td className="py-3 px-4 font-mono tabular-nums text-neutral-400">
                        {s.trainee_game_id}
                      </td>
                      <td className="py-3 px-4 font-mono tabular-nums font-bold text-[#D4AF37]">
                        {s.score_percent}% ({s.earned_points}/{s.total_points})
                      </td>
                      <td className="py-3 px-4 tabular-nums text-neutral-400">
                        {formatDateAr(s.submitted_at)}
                      </td>
                      <td className="py-3 px-4">
                        <span
                          className={
                            s.status === 'approved'
                              ? 'text-emerald-300'
                              : s.status === 'rejected'
                              ? 'text-red-300'
                              : 'text-amber-300'
                          }
                        >
                          {s.status === 'approved'
                            ? 'مقبول'
                            : s.status === 'rejected'
                            ? 'مرفوض'
                            : 'قيد المراجعة'}
                        </span>
                      </td>
                      <td className="py-3 pr-4">
                        {s.status === 'pending' && canActAsMinister ? (
                          <div className="flex items-center gap-2">
                            <button
                              type="button"
                              onClick={() => handleReviewSubmission(s.id, 'approved')}
                              className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-semibold text-[#060508] bg-emerald-400 hover:bg-emerald-300 rounded cursor-pointer"
                            >
                              <Check className="h-3 w-3" />
                              <span>اعتماد</span>
                            </button>
                            <button
                              type="button"
                              onClick={() => handleReviewSubmission(s.id, 'rejected')}
                              className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-semibold text-red-200 bg-red-900/60 hover:bg-red-800 rounded cursor-pointer"
                            >
                              <X className="h-3 w-3" />
                              <span>رفض</span>
                            </button>
                          </div>
                        ) : (
                          <span className="text-neutral-500">
                            {s.status === 'pending' ? 'بانتظار قرار الوزير' : 'تم البت'}
                          </span>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      ) : subTab === 'exam' ? (
        <div className="space-y-6">
          <form
            onSubmit={handleSaveExam}
            className="rounded-xl border border-[#2D1F45] bg-[#120D1A] p-6 space-y-4"
          >
            <h3 className="font-display text-base font-bold text-neutral-50 pb-3 border-b border-[#2D1F45]">
              إعدادات الاختبار الإلكتروني
            </h3>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div>
                <label className="block text-xs text-neutral-300 mb-1">عنوان الاختبار</label>
                <input
                  type="text"
                  required
                  value={examForm.title}
                  onChange={(e) => setExamForm({ ...examForm, title: e.target.value })}
                  className="w-full rounded-lg border border-[#2D1F45] bg-[#060508] px-3 py-2 text-xs text-neutral-100 focus:border-[#7C3AED] focus:outline-none"
                />
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs text-neutral-300 mb-1">المدة (بالدقائق)</label>
                  <input
                    type="number"
                    min={2}
                    max={60}
                    value={examForm.duration_minutes}
                    onChange={(e) =>
                      setExamForm({ ...examForm, duration_minutes: Number(e.target.value) })
                    }
                    className="w-full rounded-lg border border-[#2D1F45] bg-[#060508] px-3 py-2 text-xs font-mono text-neutral-100 focus:border-[#7C3AED] focus:outline-none"
                  />
                </div>
                <div>
                  <label className="block text-xs text-neutral-300 mb-1">درجة النجاح (%)</label>
                  <input
                    type="number"
                    min={10}
                    max={100}
                    value={examForm.passing_score}
                    onChange={(e) =>
                      setExamForm({ ...examForm, passing_score: Number(e.target.value) })
                    }
                    className="w-full rounded-lg border border-[#2D1F45] bg-[#060508] px-3 py-2 text-xs font-mono text-neutral-100 focus:border-[#7C3AED] focus:outline-none"
                  />
                </div>
              </div>
            </div>
            <textarea
              rows={2}
              value={examForm.description}
              onChange={(e) => setExamForm({ ...examForm, description: e.target.value })}
              className="w-full rounded-lg border border-[#2D1F45] bg-[#060508] px-3 py-2 text-xs text-neutral-100 focus:border-[#7C3AED] focus:outline-none"
            />
            <div className="flex items-center justify-between gap-4">
              <label className="inline-flex items-center gap-2 text-xs text-neutral-300 cursor-pointer">
                <input
                  type="checkbox"
                  checked={examForm.is_active}
                  onChange={(e) => setExamForm({ ...examForm, is_active: e.target.checked })}
                  className="accent-[#6D28D9]"
                />
                <span>إتاحة الاختبار للمتدربين حالياً</span>
              </label>
              <button
                type="submit"
                className="px-4 py-2 text-xs font-bold text-white bg-[#6D28D9] hover:bg-[#7C3AED] border border-[#D4AF37]/45 rounded-lg cursor-pointer transition-colors"
              >
                حفظ الإعدادات
              </button>
            </div>
          </form>

          <form
            onSubmit={handleAddQuestion}
            className="rounded-xl border border-[#2D1F45] bg-[#120D1A] p-6 space-y-4"
          >
            <div className="flex items-center gap-2 pb-3 border-b border-[#2D1F45]">
              <Plus className="h-4 w-4 text-[#D4AF37]" />
              <h3 className="font-display text-base font-bold text-neutral-50">
                إضافة سؤال اختيار من متعدد جديد
              </h3>
            </div>
            <input
              type="text"
              required
              placeholder="نص السؤال"
              value={qForm.question_text}
              onChange={(e) => setQForm({ ...qForm, question_text: e.target.value })}
              className="w-full rounded-lg border border-[#2D1F45] bg-[#060508] px-3 py-2 text-xs text-neutral-100 focus:border-[#7C3AED] focus:outline-none"
            />
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <input
                type="text"
                required
                placeholder="الخيار A"
                value={qForm.option_a}
                onChange={(e) => setQForm({ ...qForm, option_a: e.target.value })}
                className="rounded-lg border border-[#2D1F45] bg-[#060508] px-3 py-2 text-xs text-neutral-100 focus:border-[#7C3AED] focus:outline-none"
              />
              <input
                type="text"
                required
                placeholder="الخيار B"
                value={qForm.option_b}
                onChange={(e) => setQForm({ ...qForm, option_b: e.target.value })}
                className="rounded-lg border border-[#2D1F45] bg-[#060508] px-3 py-2 text-xs text-neutral-100 focus:border-[#7C3AED] focus:outline-none"
              />
              <input
                type="text"
                required
                placeholder="الخيار C"
                value={qForm.option_c}
                onChange={(e) => setQForm({ ...qForm, option_c: e.target.value })}
                className="rounded-lg border border-[#2D1F45] bg-[#060508] px-3 py-2 text-xs text-neutral-100 focus:border-[#7C3AED] focus:outline-none"
              />
              <input
                type="text"
                required
                placeholder="الخيار D"
                value={qForm.option_d}
                onChange={(e) => setQForm({ ...qForm, option_d: e.target.value })}
                className="rounded-lg border border-[#2D1F45] bg-[#060508] px-3 py-2 text-xs text-neutral-100 focus:border-[#7C3AED] focus:outline-none"
              />
            </div>
            <div className="flex flex-wrap items-center justify-between gap-4">
              <div className="flex items-center gap-4">
                <select
                  value={qForm.correct_option}
                  onChange={(e) =>
                    setQForm({ ...qForm, correct_option: e.target.value as 'A' | 'B' | 'C' | 'D' })
                  }
                  className="rounded-lg border border-[#2D1F45] bg-[#060508] px-3 py-2 text-xs text-neutral-100 focus:border-[#7C3AED] focus:outline-none"
                >
                  <option value="A">الإجابة الصحيحة: A</option>
                  <option value="B">الإجابة الصحيحة: B</option>
                  <option value="C">الإجابة الصحيحة: C</option>
                  <option value="D">الإجابة الصحيحة: D</option>
                </select>
                <input
                  type="number"
                  min={1}
                  max={100}
                  value={qForm.points}
                  onChange={(e) => setQForm({ ...qForm, points: Number(e.target.value) })}
                  className="w-24 rounded-lg border border-[#2D1F45] bg-[#060508] px-3 py-2 text-xs font-mono text-neutral-100 focus:border-[#7C3AED] focus:outline-none"
                />
              </div>
              <button
                type="submit"
                className="px-4 py-2 text-xs font-bold text-white bg-[#6D28D9] hover:bg-[#7C3AED] border border-[#D4AF37]/45 rounded-lg cursor-pointer transition-colors"
              >
                إضافة السؤال
              </button>
            </div>
          </form>

          <div className="rounded-xl border border-[#2D1F45] bg-[#120D1A] p-6 space-y-3">
            <h3 className="font-display text-base font-bold text-neutral-50">
              الأسئلة المعتمدة ({questions.length})
            </h3>
            {questions.map((q, idx) => (
              <div
                key={q.id}
                className="rounded-lg border border-[#2D1F45] bg-[#060508] p-4 flex items-start justify-between gap-4"
              >
                <div className="space-y-1.5 text-xs">
                  <p className="font-bold text-neutral-100">
                    {idx + 1}. {q.question_text}
                  </p>
                  <p className="text-neutral-400">
                    A: {q.option_a} · B: {q.option_b} · C: {q.option_c} · D: {q.option_d}
                  </p>
                  <p className="text-[#D4AF37] font-mono">
                    الصحيح: {q.correct_option} · {q.points} نقطة
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => handleDeleteQuestion(q.id)}
                  className="p-1.5 text-neutral-400 hover:text-red-400 cursor-pointer"
                >
                  <Trash2 className="h-4 w-4" />
                </button>
              </div>
            ))}
          </div>
        </div>
      ) : subTab === 'staff' ? (
        <div className="space-y-6">
          {/* Verification Approvals for actual Minister */}
          {canActAsMinister && verifications.length > 0 && (
            <div className="rounded-xl border border-[#D4AF37]/40 bg-[#120D1A] p-6 space-y-4">
              <div className="flex items-center gap-2 pb-3 border-b border-[#2D1F45]">
                <ShieldCheck className="h-4 w-4 text-[#D4AF37]" />
                <h3 className="font-display text-base font-bold text-neutral-50">
                  طلبات تأكيد الارتباط بالوزارة ({verifications.length})
                </h3>
              </div>
              <div className="space-y-3">
                {verifications.map((req) => (
                  <div
                    key={req.id}
                    className="rounded-lg border border-[#2D1F45] bg-[#060508] p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-4 text-xs"
                  >
                    <div className="space-y-1">
                      <p className="font-bold text-neutral-100">
                        {req.full_name} · <span className="font-mono text-[#D4AF37]">{req.game_id}</span>
                      </p>
                      <p className="text-amber-300">
                        {req.full_name} + {req.game_id} + {resolveRankName(req.rank_level, ranks, req.rank_name)} ({req.rank_level}) + {req.requested_ministry_name} — هل هو فعلاً التابع لها؟
                      </p>
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
                      <button
                        type="button"
                        onClick={() => handleVerificationDecision(req.id, 'approved')}
                        className="inline-flex items-center gap-1 px-3 py-1.5 rounded bg-emerald-600 text-white font-semibold cursor-pointer"
                      >
                        <CheckCircle2 className="h-3.5 w-3.5" />
                        <span>موافقة</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => handleVerificationDecision(req.id, 'rejected')}
                        className="inline-flex items-center gap-1 px-3 py-1.5 rounded bg-red-900/60 text-red-200 font-semibold cursor-pointer"
                      >
                        <X className="h-3.5 w-3.5" />
                        <span>رفض</span>
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* Section 1: Join Requests (Deputy: Suggest Accept Only | Minister: Final Accept / Reject) */}
          <div className="rounded-xl border border-[#6D28D9]/45 bg-[#120D1A] p-6 space-y-4">
            <div className="flex items-center justify-between gap-3 pb-3 border-b border-[#2D1F45]">
              <div className="flex items-center gap-2">
                <UserPlus className="h-4 w-4 text-[#D4AF37]" />
                <h3 className="font-display text-base font-bold text-neutral-50">
                  القسم الأول: طلبات الانضمام للوزارة ({joinRequests.filter((j) => j.status === 'pending').length} معلق)
                </h3>
              </div>
              {isDeputy && (
                <span className="text-[11px] text-amber-300 font-semibold">
                  نائب الوزير: اقتراح القبول فقط
                </span>
              )}
            </div>

            {joinRequests.length === 0 ? (
              <p className="text-xs text-neutral-400">لا توجد طلبات انضمام واردة لهذه الوزارة حالياً.</p>
            ) : (
              <div className="space-y-3">
                {joinRequests.map((jr) => (
                  <div
                    key={jr.id}
                    className="rounded-lg border border-[#2D1F45] bg-[#060508] p-4 flex flex-col lg:flex-row lg:items-center justify-between gap-4 text-xs"
                  >
                    <div className="space-y-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-bold text-neutral-100">{jr.full_name}</span>
                        <span className="font-mono text-[#D4AF37]">({jr.game_id})</span>
                        <span className="text-neutral-400">
                          · {resolveRankName(jr.rank_level, ranks, jr.rank_name)} ({jr.rank_level})
                        </span>
                      </div>
                      <p className="text-neutral-300">{jr.reason}</p>
                      {jr.deputy_recommendation === 'suggested_approve' && (
                        <p className="text-emerald-300 font-semibold">
                          توصية نائب الوزير ({jr.recommended_by_name}): اقتراح القبول
                        </p>
                      )}
                    </div>

                    <div className="flex items-center gap-2 shrink-0">
                      {jr.status !== 'pending' ? (
                        <span
                          className={
                            jr.status === 'approved' ? 'text-emerald-300 font-bold' : 'text-red-300 font-bold'
                          }
                        >
                          {jr.status === 'approved' ? 'مقبول نهائياً' : 'مرفوض'}
                        </span>
                      ) : isDeputy ? (
                        <button
                          type="button"
                          disabled={jr.deputy_recommendation === 'suggested_approve'}
                          onClick={() => handleSuggestJoinRequest(jr.id)}
                          className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-[#6D28D9] hover:bg-[#7C3AED] text-white border border-[#D4AF37]/45 font-bold cursor-pointer disabled:opacity-50"
                        >
                          <ThumbsUp className="h-3.5 w-3.5" />
                          <span>
                            {jr.deputy_recommendation === 'suggested_approve'
                              ? 'تم اقتراح القبول'
                              : 'اقتراح القبول'}
                          </span>
                        </button>
                      ) : canActAsMinister ? (
                        <>
                          <button
                            type="button"
                            onClick={() => handleDecideJoinRequest(jr.id, 'approved')}
                            className="inline-flex items-center gap-1 px-3.5 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white font-bold cursor-pointer"
                          >
                            <Check className="h-3.5 w-3.5" />
                            <span>قبول نهائي</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => handleDecideJoinRequest(jr.id, 'rejected')}
                            className="inline-flex items-center gap-1 px-3.5 py-2 rounded-lg bg-red-900/60 hover:bg-red-800 text-red-200 font-bold cursor-pointer"
                          >
                            <X className="h-3.5 w-3.5" />
                            <span>رفض</span>
                          </button>
                        </>
                      ) : (
                        <span className="text-neutral-400">قيد مراجعة الوزير</span>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* Section 2: Minister Direct Add Staff (Strictly hidden for Deputy / Read-only Oversight) */}
          {canActAsMinister && (
            <form
              onSubmit={handleDirectAddStaff}
              className="rounded-xl border border-[#2D1F45] bg-[#120D1A] p-6 space-y-4 text-xs"
            >
              <div className="flex items-center gap-2 pb-3 border-b border-[#2D1F45]">
                <UserPlus className="h-4 w-4 text-[#D4AF37]" />
                <h3 className="font-display text-base font-bold text-neutral-50">
                  القسم الثاني: إضافة موظف مباشرة للوزارة (الاسم + Game ID + الرتبة)
                </h3>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
                <input
                  type="text"
                  required
                  dir="ltr"
                  placeholder="FirstName LastName"
                  value={directAddForm.full_name}
                  onChange={(e) => setDirectAddForm({ ...directAddForm, full_name: e.target.value })}
                  className="rounded-lg border border-[#2D1F45] bg-[#060508] px-3 py-2 text-neutral-100 focus:border-[#7C3AED] focus:outline-none"
                />
                <input
                  type="text"
                  required
                  placeholder="Game ID"
                  value={directAddForm.game_id}
                  onChange={(e) => setDirectAddForm({ ...directAddForm, game_id: e.target.value })}
                  className="rounded-lg border border-[#2D1F45] bg-[#060508] px-3 py-2 font-mono text-neutral-100 focus:border-[#7C3AED] focus:outline-none"
                />
                <select
                  value={directAddForm.rank_level}
                  onChange={(e) => {
                    const nextRank = Number(e.target.value);
                    setDirectAddForm({
                      ...directAddForm,
                      rank_level: nextRank,
                      title: resolveRankName(nextRank, ranks),
                      syncMode: 'by_rank',
                    });
                  }}
                  className="rounded-lg border border-[#2D1F45] bg-[#060508] px-3 py-2 text-neutral-100 focus:border-[#7C3AED] focus:outline-none"
                >
                  {ranks
                    .filter((r) => (authUser.role === 'supreme_admin' ? true : r.rank_number <= 25))
                    .map((r) => (
                      <option key={r.rank_number} value={r.rank_number}>
                        {r.rank_number} — {r.rank_name}
                      </option>
                    ))}
                </select>
                <>
                  <input
                    type="text"
                    list="minister-rank-titles-list"
                    placeholder="المنصب الوظيفي (مرتبط بالرتبة)"
                    value={directAddForm.title}
                    onChange={(e) => {
                      const nextTitle = e.target.value;
                      const maxRank = authUser.role === 'supreme_admin' ? 30 : 25;
                      const matched = ranks.find(
                        (r) => r.rank_number <= maxRank && r.rank_name.trim() === nextTitle.trim()
                      );
                      setDirectAddForm({
                        ...directAddForm,
                        title: nextTitle,
                        rank_level: matched ? matched.rank_number : directAddForm.rank_level,
                        syncMode: matched ? 'by_title' : directAddForm.syncMode,
                      });
                    }}
                    className="rounded-lg border border-[#2D1F45] bg-[#060508] px-3 py-2 text-neutral-100 focus:border-[#7C3AED] focus:outline-none"
                  />
                  <datalist id="minister-rank-titles-list">
                    {ranks
                      .filter((r) => (authUser.role === 'supreme_admin' ? true : r.rank_number <= 25))
                      .map((r) => (
                        <option key={r.rank_number} value={r.rank_name} />
                      ))}
                  </datalist>
                </>
              </div>
              <button
                type="submit"
                className="inline-flex items-center gap-1.5 px-4 py-2 font-bold text-white bg-[#6D28D9] hover:bg-[#7C3AED] border border-[#D4AF37]/45 rounded-lg cursor-pointer transition-colors"
              >
                <Plus className="h-3.5 w-3.5" />
                <span>إضافة وتفعيل فوري بالوزارة</span>
              </button>
            </form>
          )}

          {canActAsMinister && (
            <form
              onSubmit={handleCreateCircular}
              className="rounded-xl border border-[#2D1F45] bg-[#120D1A] p-6 space-y-4"
            >
              <div className="flex items-center gap-2 pb-3 border-b border-[#2D1F45]">
                <Megaphone className="h-4 w-4 text-[#D4AF37]" />
                <h3 className="font-display text-base font-bold text-neutral-50">
                  إصدار تعميم أو إعلان داخلي للجهة
                </h3>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <input
                  type="text"
                  required
                  placeholder="عنوان التعميم"
                  value={circForm.title}
                  onChange={(e) => setCircForm({ ...circForm, title: e.target.value })}
                  className="sm:col-span-2 rounded-lg border border-[#2D1F45] bg-[#060508] px-3 py-2 text-xs text-neutral-100 focus:border-[#7C3AED] focus:outline-none"
                />
                <select
                  value={circForm.priority}
                  onChange={(e) =>
                    setCircForm({ ...circForm, priority: e.target.value as 'عادي' | 'عاجل' })
                  }
                  className="rounded-lg border border-[#2D1F45] bg-[#060508] px-3 py-2 text-xs text-neutral-100 focus:border-[#7C3AED] focus:outline-none"
                >
                  <option value="عادي">أولوية: عادي</option>
                  <option value="عاجل">أولوية: عاجل</option>
                </select>
              </div>
              <textarea
                rows={2}
                required
                placeholder="نص التعميم..."
                value={circForm.content}
                onChange={(e) => setCircForm({ ...circForm, content: e.target.value })}
                className="w-full rounded-lg border border-[#2D1F45] bg-[#060508] px-3 py-2 text-xs text-neutral-100 focus:border-[#7C3AED] focus:outline-none"
              />
              <button
                type="submit"
                className="px-4 py-2 text-xs font-bold text-white bg-[#6D28D9] hover:bg-[#7C3AED] border border-[#D4AF37]/45 rounded-lg cursor-pointer transition-colors"
              >
                نشر التعميم
              </button>
            </form>
          )}

          {/* Staff Table: Click-Button Inline Status & Rank/Title Controls scoped to Ministry */}
          <div className="rounded-xl border border-[#2D1F45] bg-[#120D1A] p-6 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3 pb-3 border-b border-[#2D1F45]">
              <div className="flex items-center gap-2">
                <Users className="h-4 w-4 text-[#D4AF37]" />
                <h3 className="font-display text-base font-bold text-neutral-50">
                  لائحة موظفي {ministry?.name} (نطاق صلاحيات الوزارة فقط)
                </h3>
              </div>
              {canActAsMinister && (
                <span className="text-[11px] text-[#D4AF37]">
                  اضغط على الحالة أو الرتبة للتعديل المباشر بالأزرار (حتى رتبة 25)
                </span>
              )}
            </div>
            {staff.length === 0 ? (
              <p className="text-xs text-neutral-400">لا يوجد موظفون مسجلون في هذه الجهة حالياً.</p>
            ) : (
              <div className="overflow-x-auto pb-8">
                <table className="w-full text-right text-xs">
                  <thead>
                    <tr className="border-b border-[#2D1F45] text-neutral-400">
                      <th className="py-2 pl-4">الاسم</th>
                      <th className="py-2 px-4">Game ID</th>
                      <th className="py-2 px-4">الرتبة والمسمى</th>
                      <th className="py-2 px-4">الحالة الإدارية</th>
                      <th className="py-2 px-4">التواجد</th>
                      {canActAsMinister && <th className="py-2 pr-4">إزالة</th>}
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#2D1F45]/70">
                    {staff.map((st) => {
                      const canEditThisRow =
                        canActAsMinister && st.id !== authUser.id && st.role !== 'supreme_admin';
                      const statusMeta = getStaffStatusMeta(st.status);
                      const isStatusOpen =
                        activeStaffPopover?.userId === st.id && activeStaffPopover.field === 'status';
                      const isRankOpen =
                        activeStaffPopover?.userId === st.id && activeStaffPopover.field === 'rank';
                      const isBusy = savingStaffId === st.id;
                      const editableRanks = ranks.filter((r) =>
                        authUser.role === 'supreme_admin' ? true : r.rank_number <= 25
                      );

                      return (
                        <tr key={st.id} className="hover:bg-[#1A1128]/40 align-top">
                          <td className="py-3 pl-4 text-neutral-100 font-medium whitespace-nowrap">
                            {st.full_name}
                          </td>
                          <td className="py-3 px-4 font-mono text-neutral-400 whitespace-nowrap">
                            {st.rank_level === 30 ? 'سري' : st.game_id}
                          </td>

                          {/* Rank & Title Click-Button Control */}
                          <td className="py-2.5 px-4 relative">
                            {canEditThisRow ? (
                              <>
                                <button
                                  type="button"
                                  disabled={isBusy}
                                  onClick={() =>
                                    setActiveStaffPopover(
                                      isRankOpen ? null : { userId: st.id, field: 'rank' }
                                    )
                                  }
                                  className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border border-[#D4AF37]/35 bg-[#060508] hover:border-[#D4AF37] text-[#D4AF37] font-semibold cursor-pointer"
                                >
                                  <span>
                                    {st.rank_level} — {resolveRankName(st.rank_level, ranks, st.rank_name)}
                                  </span>
                                  <ChevronDown className="h-3 w-3 shrink-0" />
                                </button>
                                <p className="text-[11px] text-neutral-400 mt-1">{st.title}</p>
                                {isRankOpen && (
                                  <div className="mt-1.5 w-64 max-h-60 overflow-y-auto rounded-xl border border-[#D4AF37]/50 bg-[#060508] p-2 shadow-xl space-y-1">
                                    {editableRanks.map((r) => (
                                      <button
                                        key={r.rank_number}
                                        type="button"
                                        onClick={() =>
                                          handleInlineStaffPatch(st.id, {
                                            rank_level: r.rank_number,
                                            title: r.rank_name,
                                            syncMode: 'by_rank',
                                          })
                                        }
                                        className={`w-full flex items-center justify-between px-2.5 py-1.5 rounded-md text-xs text-right cursor-pointer ${
                                          st.rank_level === r.rank_number
                                            ? 'bg-[#6D28D9] text-white font-bold'
                                            : 'text-neutral-200 hover:bg-[#1A1128]'
                                        }`}
                                      >
                                        <span>
                                          {r.rank_number} — {r.rank_name}
                                        </span>
                                        {st.rank_level === r.rank_number && (
                                          <Check className="h-3.5 w-3.5 shrink-0" />
                                        )}
                                      </button>
                                    ))}
                                  </div>
                                )}
                              </>
                            ) : (
                              <div>
                                <p className="text-[#D4AF37] font-semibold">
                                  {resolveRankName(st.rank_level, ranks, st.rank_name)} ({st.rank_level})
                                </p>
                                <p className="text-[11px] text-neutral-400">{st.title}</p>
                              </div>
                            )}
                          </td>

                          {/* Administrative Status Click-Button Control */}
                          <td className="py-2.5 px-4 relative">
                            {canEditThisRow ? (
                              <>
                                <button
                                  type="button"
                                  disabled={isBusy}
                                  onClick={() =>
                                    setActiveStaffPopover(
                                      isStatusOpen ? null : { userId: st.id, field: 'status' }
                                    )
                                  }
                                  className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border text-xs font-semibold cursor-pointer ${statusMeta.cls}`}
                                >
                                  <span>{statusMeta.label}</span>
                                  <ChevronDown className="h-3 w-3 shrink-0" />
                                </button>
                                {isStatusOpen && (
                                  <div className="mt-1.5 w-44 rounded-xl border border-[#D4AF37]/50 bg-[#060508] p-2 shadow-xl space-y-1">
                                    {STAFF_STATUS_CHOICES.map((opt) => (
                                      <button
                                        key={opt.code}
                                        type="button"
                                        onClick={() =>
                                          handleInlineStaffPatch(st.id, { status: opt.code })
                                        }
                                        className={`w-full flex items-center justify-between px-2.5 py-1.5 rounded-md text-xs font-semibold cursor-pointer ${
                                          st.status === opt.code
                                            ? 'bg-[#6D28D9] text-white'
                                            : 'text-neutral-200 hover:bg-[#1A1128]'
                                        }`}
                                      >
                                        <span>{opt.label}</span>
                                        {st.status === opt.code && (
                                          <Check className="h-3.5 w-3.5 shrink-0" />
                                        )}
                                      </button>
                                    ))}
                                  </div>
                                )}
                              </>
                            ) : (
                              <span
                                className={`inline-flex px-2.5 py-1 rounded-lg border text-xs font-semibold ${statusMeta.cls}`}
                              >
                                {statusMeta.label}
                              </span>
                            )}
                          </td>

                          <td className="py-3 px-4 whitespace-nowrap">
                            <span
                              className={
                                isUserOnline(st.last_seen_at)
                                  ? 'text-emerald-300 font-semibold'
                                  : 'text-neutral-400'
                              }
                            >
                              {isUserOnline(st.last_seen_at) ? 'متصل' : 'غير متصل'}
                            </span>
                          </td>

                          {canActAsMinister && (
                            <td className="py-3 pr-4">
                              {canEditThisRow && (
                                <button
                                  type="button"
                                  onClick={() => handleRemoveStaff(st.id)}
                                  title="إزالة من الوزارة"
                                  className="p-1.5 text-neutral-400 hover:text-red-400 cursor-pointer"
                                >
                                  <Trash2 className="h-4 w-4" />
                                </button>
                              )}
                            </td>
                          )}
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </div>

          {canActAsMinister && ministryRequests.length > 0 && (
            <div className="rounded-xl border border-[#2D1F45] bg-[#120D1A] p-6 space-y-4">
              <h3 className="font-display text-base font-bold text-neutral-50">
                طلبات النقل والاستقالة الواردة ({ministryRequests.length})
              </h3>
              <div className="space-y-3">
                {ministryRequests.map((req) => (
                  <div
                    key={req.id}
                    className="rounded-lg border border-[#2D1F45] bg-[#060508] p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-4 text-xs"
                  >
                    <div className="space-y-1">
                      <p className="font-bold text-neutral-100">
                        {req.full_name} —{' '}
                        {req.request_type === 'transfer'
                          ? `طلب نقل إلى ${req.target_ministry_name}${
                              req.target_rank
                                ? ` · الرتبة المطلوبة (${req.target_rank}) ${req.target_title || ''}`
                                : ''
                            }`
                          : 'طلب استقالة'}
                      </p>
                      <p className="text-neutral-400">{req.reason}</p>
                      {req.request_type === 'transfer' && (
                        <p className="text-[11px] text-[#D4AF37]">
                          موافقة الوزير: {req.minister_status === 'approved' ? 'معتمد ✓' : 'معلق'} ·
                          موافقة Super Admin: {req.super_admin_status === 'approved' ? 'معتمد ✓' : 'معلق'}
                        </p>
                      )}
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
                      {req.request_type === 'transfer' &&
                      req.minister_status === 'approved' &&
                      authUser.role !== 'supreme_admin' ? (
                        <span className="px-3 py-1.5 rounded bg-[#1A1128] border border-[#D4AF37]/40 text-[#D4AF37] font-semibold">
                          تمت موافقتك — بانتظار Super Admin
                        </span>
                      ) : (
                        <>
                          <button
                            type="button"
                            onClick={() => handleDecideHrRequest(req.id, 'approved')}
                            className="px-3 py-1.5 font-semibold text-[#060508] bg-emerald-400 hover:bg-emerald-300 rounded cursor-pointer"
                          >
                            موافقة
                          </button>
                          <button
                            type="button"
                            onClick={() => handleDecideHrRequest(req.id, 'rejected')}
                            className="px-3 py-1.5 font-semibold text-red-200 bg-red-900/60 hover:bg-red-800 rounded cursor-pointer"
                          >
                            رفض
                          </button>
                        </>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      ) : (
        <div className="space-y-8">
          {(isOmbudsman || isPrimeMinister || isCulture) && (
            <div className="rounded-xl border border-[#2D1F45] bg-[#120D1A] p-6 space-y-4">
              <h3 className="font-display text-base font-bold text-neutral-50">
                {isCulture
                  ? 'الجمعيات المعتمدة للمتابعة الثقافية (للقراءة فقط)'
                  : isOmbudsman
                  ? 'المراجعة القانونية وإصدار الوصولات للجمعيات (مؤسسة وسيط المملكة والحكامة الإدارية)'
                  : 'المطابقة الأولية لطلبات الجمعيات (رئيس الحكومة)'}
              </h3>
              {assocList.length === 0 ? (
                <p className="text-xs text-neutral-400">لا توجد ملفات جمعيات في هذا المسار.</p>
              ) : (
                assocList.map((a) => (
                  <AssociationAdminCard
                    key={a.id}
                    item={a}
                    readOnly={cultureReadOnly}
                    canIssueReceipts={isOmbudsman}
                    onSave={handleUpdateAssoc}
                  />
                ))
              )}
            </div>
          )}

          {ombSuggestions.length > 0 && (
            <div className="rounded-xl border border-[#2D1F45] bg-[#120D1A] p-6 space-y-4">
              <h3 className="font-display text-base font-bold text-neutral-50">
                التظلمات والمقترحات المحالة
              </h3>
              {ombSuggestions.map((s) => (
                <OmbudsmanItemCard key={s.id} item={s} onSave={handleUpdateSuggestion} />
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
}

export function OmbudsmanItemCard({
  item,
  onSave,
}: {
  item: Suggestion;
  onSave: (id: number, status: Suggestion['status'], response: string) => void;
}) {
  const [status, setStatus] = useState<Suggestion['status']>(item.status);
  const [resp, setResp] = useState(item.official_response);

  return (
    <div className="rounded-lg border border-[#2D1F45] bg-[#060508] p-4 space-y-3 text-xs">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="font-bold text-neutral-100">{item.subject}</span>
        <span className="font-mono text-[#D4AF37]">{item.tracking_code}</span>
      </div>
      <p className="text-neutral-400">
        {item.is_anonymous ? `مقدم الطلب (اسم مستعار: ${item.pseudonym || 'سري'})` : item.citizen_name}{' '}
        · {item.target_entity}
      </p>
      <p className="text-neutral-300 leading-relaxed">{item.details}</p>
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 pt-2">
        <select
          value={status}
          onChange={(e) => setStatus(e.target.value as Suggestion['status'])}
          className="rounded border border-[#2D1F45] bg-[#120D1A] px-2.5 py-1.5 text-neutral-100 focus:border-[#7C3AED] focus:outline-none"
        >
          <option value="received">مستلم</option>
          <option value="under_review">قيد الدراسة</option>
          <option value="resolved">تمت المعالجة</option>
          <option value="closed">مغلق</option>
        </select>
        <input
          type="text"
          value={resp}
          onChange={(e) => setResp(e.target.value)}
          placeholder="الرد الرسمي للمواطن..."
          className="sm:col-span-2 rounded border border-[#2D1F45] bg-[#120D1A] px-2.5 py-1.5 text-neutral-100 focus:border-[#7C3AED] focus:outline-none"
        />
      </div>
      <button
        type="button"
        onClick={() => onSave(item.id, status, resp)}
        className="px-3.5 py-1.5 font-semibold text-white bg-[#6D28D9] hover:bg-[#7C3AED] border border-[#D4AF37]/45 rounded cursor-pointer transition-colors"
      >
        حفظ الرد والحالة
      </button>
    </div>
  );
}

export function AssociationAdminCard({
  item,
  readOnly = false,
  canIssueReceipts = true,
  onSave,
}: {
  item: Association;
  readOnly?: boolean;
  canIssueReceipts?: boolean;
  onSave: (
    id: number,
    status: Association['status'],
    temp: string,
    finalNo: string,
    note: string
  ) => void;
}) {
  const [status, setStatus] = useState<Association['status']>(item.status);
  const [tempNo, setTempNo] = useState(item.temp_receipt_no);
  const [finalNo, setFinalNo] = useState(item.final_receipt_no);
  const [note, setNote] = useState(item.admin_note || '');

  return (
    <div className="rounded-lg border border-[#2D1F45] bg-[#060508] p-4 space-y-3 text-xs">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="font-bold text-neutral-100">{item.name}</span>
        <div className="flex items-center gap-3">
          <span className="font-mono text-[#D4AF37]">{item.tracking_code}</span>
          {(item.temp_receipt_no || item.final_receipt_no) && (
            <ExportMenu
              label="تصدير الوصل"
              payload={{
                docType: item.final_receipt_no ? 'الوصل النهائي للجمعية' : 'الوصل المؤقت للجمعية',
                subjectName: item.name,
                docNumber: item.final_receipt_no || item.temp_receipt_no || item.tracking_code,
                title: `شهادة إيداع جمعية: ${item.name}`,
                issuedBy: 'رئاسة الحكومة ومؤسسة وسيط المملكة والحكامة الإدارية',
                fields: [
                  { label: 'رمز التتبع', value: item.tracking_code },
                  { label: 'المؤسس', value: item.founder_name },
                  { label: 'الوصل المؤقت', value: item.temp_receipt_no || '—' },
                  { label: 'الوصل النهائي', value: item.final_receipt_no || 'قيد الاستكمال' },
                ],
                bodyText: `الأهداف المعتمدة: ${item.objectives}\n\nملاحظة الجهة المصادقة: ${item.admin_note}`,
              }}
            />
          )}
        </div>
      </div>
      <p className="text-neutral-400">
        المؤسس: {item.founder_name} · {item.activity_type}
      </p>
      <p className="text-neutral-300">{item.objectives}</p>
      {!readOnly && (
        <>
          <div className="grid grid-cols-1 sm:grid-cols-4 gap-2">
            <select
              value={status}
              onChange={(e) => setStatus(e.target.value as Association['status'])}
              className="rounded border border-[#2D1F45] bg-[#120D1A] px-2.5 py-1.5 text-neutral-100 focus:border-[#7C3AED] focus:outline-none"
            >
              <option value="pending_pm">بانتظار رئيس الحكومة</option>
              <option value="legal_review">إحالة للمراجعة القانونية (مؤسسة وسيط المملكة والحكامة الإدارية)</option>
              {canIssueReceipts && <option value="temp_receipt">إصدار الوصل المؤقت</option>}
              {canIssueReceipts && <option value="final_receipt">إصدار الوصل النهائي</option>}
              <option value="rejected">مرفوض</option>
            </select>
            <input
              type="text"
              disabled={!canIssueReceipts}
              value={tempNo}
              onChange={(e) => setTempNo(e.target.value)}
              placeholder="رقم الوصل المؤقت"
              className="rounded border border-[#2D1F45] bg-[#120D1A] px-2.5 py-1.5 font-mono text-neutral-100 disabled:opacity-50 focus:border-[#7C3AED] focus:outline-none"
            />
            <input
              type="text"
              disabled={!canIssueReceipts}
              value={finalNo}
              onChange={(e) => setFinalNo(e.target.value)}
              placeholder="رقم الوصل النهائي"
              className="rounded border border-[#2D1F45] bg-[#120D1A] px-2.5 py-1.5 font-mono text-neutral-100 disabled:opacity-50 focus:border-[#7C3AED] focus:outline-none"
            />
            <input
              type="text"
              value={note}
              onChange={(e) => setNote(e.target.value)}
              placeholder="ملاحظة الاعتماد"
              className="rounded border border-[#2D1F45] bg-[#120D1A] px-2.5 py-1.5 text-neutral-100 focus:border-[#7C3AED] focus:outline-none"
            />
          </div>
          <button
            type="button"
            onClick={() => onSave(item.id, status, tempNo, finalNo, note)}
            className="px-3.5 py-1.5 font-semibold text-white bg-[#6D28D9] hover:bg-[#7C3AED] border border-[#D4AF37]/45 rounded cursor-pointer transition-colors"
          >
            اعتماد وتحديث المسار
          </button>
        </>
      )}
    </div>
  );
}
