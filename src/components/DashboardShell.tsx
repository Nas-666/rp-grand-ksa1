import { useCallback, useEffect, useState, type FormEvent } from 'react';
import {
  Bell,
  Briefcase,
  Building,
  ClipboardList,
  Crown,
  Eye,
  FileText,
  Home,
  Landmark,
  LogOut,
  RefreshCw,
  Scale,
  Shield,
  ShieldAlert,
  ShoppingBag,
  UserCheck,
  UserPlus,
} from 'lucide-react';
import { apiRequest } from '../api.ts';
import {
  type AuthUser,
  type Circular,
  type Decree,
  type GovRank,
  type HrRequest,
  type Law,
  type Ministry,
  type MinistryJoinRequest,
  type NotificationItem,
  formatDateAr,
  getRoleLabel,
  resolveRankName,
} from '../types.ts';
import { CabinetPortal } from './CabinetPortal.tsx';
import { EmploymentHrPanel } from './EmploymentHrPanel.tsx';
import { ExportMenu } from './ExportMenu.tsx';
import { GameAdminPortal } from './GameAdminPortal.tsx';
import { KingAdvisorPortal } from './KingAdvisorPortal.tsx';
import { MarketSpace } from './MarketSpace.tsx';
import { MinisterWorkspace } from './MinisterWorkspace.tsx';
import { RoyalCourtPortal } from './RoyalCourtPortal.tsx';
import { SpecializationWorkspace } from './SpecializationWorkspace.tsx';
import { SupremeAdminPanel } from './SupremeAdminPanel.tsx';
import { TraineeExamView } from './TraineeExamView.tsx';

interface DashboardShellProps {
  authUser: AuthUser;
  ministries: Ministry[];
  ranks: GovRank[];
  decrees: Decree[];
  laws: Law[];
  kingAdvisorUnlocked: boolean;
  onRefreshPublic: () => void;
  onRefreshMe: () => void;
  onLogout: () => void;
  onBackPublic: () => void;
}

type NavKey =
  | 'profile'
  | 'ministry_portal'
  | 'trainee_exams'
  | 'hr_requests_tab'
  | 'circulars_tab'
  | 'employment_hr'
  | 'minister_console'
  | 'cabinet'
  | 'royal_court'
  | 'king_advisor'
  | 'market'
  | 'game_admin'
  | 'supreme_admin';

export function DashboardShell({
  authUser,
  ministries,
  ranks,
  decrees,
  kingAdvisorUnlocked,
  onRefreshPublic,
  onRefreshMe,
  onLogout,
  onBackPublic,
}: DashboardShellProps) {
  const isSupreme = authUser.role === 'supreme_admin';
  const isAdminGame = authUser.role === 'admin_game';
  const isMerchant = authUser.role === 'merchant';
  const isSuspended = !isSupreme && (authUser.status !== 'active' || authUser.rank_level === 2);
  const isTrainee = !isSupreme && (authUser.role === 'trainee' || authUser.rank_level === 3);
  const isEmployee = authUser.role === 'employee';

  const isVerifiedMember =
    isSupreme || isAdminGame || isMerchant || authUser.ministry_verified === 'approved';

  const isKing = authUser.rank_level === 30 && isVerifiedMember && !isSuspended;

  const canUseEmploymentHR =
    isSupreme ||
    isKing ||
    (!isSuspended &&
      authUser.role === 'minister' &&
      authUser.ministry_slug === 'ministry-employment' &&
      authUser.rank_level !== 25 &&
      isVerifiedMember);
  const canUseMinisterConsole =
    isSupreme ||
    isKing ||
    (!isSuspended &&
      (((authUser.role === 'minister' || authUser.rank_level === 25) && isVerifiedMember) ||
        ((authUser.rank_level === 28 || authUser.rank_level === 27) && isVerifiedMember) ||
        (authUser.ministry_slug === 'ombudsman' && isVerifiedMember)));
  const canUseCabinet =
    isSupreme ||
    (!isSuspended &&
      !isAdminGame &&
      isVerifiedMember &&
      ([27, 28, 30].includes(authUser.rank_level) ||
        authUser.ministry_slug === 'ombudsman' ||
        authUser.ministry_slug === 'government-cabinet'));
  const canTakeTraineeExams =
    !isSuspended && !isAdminGame && (isSupreme || ((isTrainee || isEmployee) && isVerifiedMember));
  const canUseRoyalCourt = isSupreme || isKing;
  const canUseKingAdvisor =
    isSupreme ||
    (!isSuspended &&
      !isAdminGame &&
      kingAdvisorUnlocked &&
      isVerifiedMember &&
      (authUser.rank_level === 29 || authUser.rank_level === 30));
  const canUseMarket =
    isSupreme ||
    isKing ||
    isMerchant ||
    (!isSuspended &&
      !isAdminGame &&
      authUser.role === 'minister' &&
      authUser.ministry_slug === 'ministry-finance' &&
      authUser.rank_level !== 25 &&
      isVerifiedMember);
  const canUseGameAdmin = isSupreme || isAdminGame || isKing;

  const defaultTab: NavKey = isSupreme
    ? 'supreme_admin'
    : isSuspended
    ? 'ministry_portal'
    : isAdminGame
    ? 'game_admin'
    : isMerchant
    ? 'market'
    : authUser.rank_level === 30
    ? 'royal_court'
    : authUser.rank_level === 29
    ? 'king_advisor'
    : authUser.ministry_slug === 'ombudsman'
    ? 'minister_console'
    : [27, 28].includes(authUser.rank_level) || authUser.ministry_slug === 'government-cabinet'
    ? 'cabinet'
    : isTrainee
    ? 'trainee_exams'
    : authUser.role === 'minister' || authUser.rank_level === 25
    ? 'minister_console'
    : authUser.ministry_id
    ? 'ministry_portal'
    : 'profile';

  const [activeNav, setActiveNav] = useState<NavKey>(defaultTab);
  const [inspectMinistryId, setInspectMinistryId] = useState<number | null>(null);
  const [notifications, setNotifications] = useState<NotificationItem[]>([]);
  const [circulars, setCirculars] = useState<Circular[]>([]);
  const [hrRequests, setHrRequests] = useState<HrRequest[]>([]);
  const [myJoinRequests, setMyJoinRequests] = useState<MinistryJoinRequest[]>([]);

  // Enforce strict single-rank dynamic UI permissions whenever role, rank, or ministry changes
  useEffect(() => {
    if (isSuspended) {
      if (activeNav !== 'ministry_portal' && activeNav !== 'profile') {
        setActiveNav('ministry_portal');
      }
      return;
    }

    const allowedKeys = new Set<NavKey>(['profile', 'circulars_tab', 'hr_requests_tab']);
    if (isEmployee) allowedKeys.add('ministry_portal');
    if (canTakeTraineeExams) allowedKeys.add('trainee_exams');
    if (canUseEmploymentHR) allowedKeys.add('employment_hr');
    if (canUseMinisterConsole) allowedKeys.add('minister_console');
    if (canUseCabinet) allowedKeys.add('cabinet');
    if (canUseRoyalCourt) allowedKeys.add('royal_court');
    if (canUseKingAdvisor) allowedKeys.add('king_advisor');
    if (canUseMarket) allowedKeys.add('market');
    if (canUseGameAdmin) allowedKeys.add('game_admin');
    if (isSupreme) allowedKeys.add('supreme_admin');

    if (
      !allowedKeys.has(activeNav) ||
      (!isEmployee &&
        !isTrainee &&
        (activeNav === 'circulars_tab' || activeNav === 'hr_requests_tab' || activeNav === 'ministry_portal'))
    ) {
      setActiveNav(defaultTab);
    }
  }, [
    activeNav,
    authUser.ministry_id,
    authUser.ministry_slug,
    authUser.rank_level,
    authUser.role,
    canTakeTraineeExams,
    canUseCabinet,
    canUseEmploymentHR,
    canUseGameAdmin,
    canUseKingAdvisor,
    canUseMarket,
    canUseMinisterConsole,
    canUseRoyalCourt,
    defaultTab,
    isEmployee,
    isSupreme,
    isSuspended,
    isTrainee,
  ]);

  // Onboarding Ministry Verification State
  const [selectMinId, setSelectMinId] = useState('');
  const [selectSubmitting, setSelectSubmitting] = useState(false);
  const [selectMsg, setSelectMsg] = useState('');
  const [selectErr, setSelectErr] = useState('');

  // Join Ministry Request Form State (for employees/trainees)
  const [joinMinId, setJoinMinId] = useState('');
  const [joinReason, setJoinReason] = useState('');
  const [joinMsg, setJoinMsg] = useState('');
  const [joinErr, setJoinErr] = useState('');

  // 3-step Employee/Minister HR Request Flow (with bidirectional Target Rank <-> Title)
  const [reqType, setReqType] = useState<'transfer' | 'resignation'>('transfer');
  const [targetMinId, setTargetMinId] = useState('');
  const [targetRank, setTargetRank] = useState<number>(authUser.rank_level);
  const [targetTitle, setTargetTitle] = useState<string>(
    resolveRankName(authUser.rank_level, ranks, authUser.title)
  );
  const [transferSyncMode, setTransferSyncMode] = useState<'by_rank' | 'by_title'>('by_rank');
  const [reqReason, setReqReason] = useState('');
  const [reqConfirmStep, setReqConfirmStep] = useState(false);
  const [reqNotice, setReqNotice] = useState('');
  const [reqError, setReqError] = useState('');

  const loadPortalData = useCallback(async () => {
    try {
      const [nRes, cRes, hRes, jRes] = await Promise.all([
        apiRequest<{ notifications: NotificationItem[] }>('/api/portal/notifications'),
        apiRequest<{ circulars: Circular[] }>('/api/portal/circulars'),
        apiRequest<{ requests: HrRequest[] }>('/api/portal/hr-requests'),
        apiRequest<{ requests: MinistryJoinRequest[] }>('/api/portal/my-join-requests').catch(() => ({
          requests: [],
        })),
      ]);
      setNotifications(nRes.notifications);
      setCirculars(cRes.circulars);
      setHrRequests(hRes.requests);
      setMyJoinRequests(jRes.requests || []);
    } catch {
      // ignore transient
    }
  }, []);

  useEffect(() => {
    loadPortalData();
  }, [loadPortalData]);

  const markAllRead = async () => {
    await apiRequest('/api/portal/notifications/read-all', { method: 'POST' });
    await loadPortalData();
  };

  const handleSelectMinistryVerification = async (e: FormEvent) => {
    e.preventDefault();
    setSelectErr('');
    setSelectMsg('');
    setSelectSubmitting(true);
    try {
      await apiRequest('/api/portal/select-ministry', {
        method: 'POST',
        body: JSON.stringify({ ministry_id: Number(selectMinId) }),
      });
      setSelectMsg('تم إرسال طلب التحقق إلى القيادة المختصة للموافقة.');
      await onRefreshMe();
    } catch (err) {
      setSelectErr(err instanceof Error ? err.message : 'تعذر إرسال طلب التحقق.');
    } finally {
      setSelectSubmitting(false);
    }
  };

  const handleSubmitJoinRequest = async (e: FormEvent) => {
    e.preventDefault();
    setJoinErr('');
    setJoinMsg('');
    try {
      await apiRequest('/api/portal/join-requests', {
        method: 'POST',
        body: JSON.stringify({
          target_ministry_id: Number(joinMinId),
          reason: joinReason,
        }),
      });
      setJoinMinId('');
      setJoinReason('');
      setJoinMsg('تم إرسال طلب الانضمام مباشرة إلى وزير الوزارة المختارة.');
      await loadPortalData();
    } catch (err) {
      setJoinErr(err instanceof Error ? err.message : 'تعذر إرسال طلب الانضمام.');
    }
  };

  const handleSubmitHrRequest = async (e: FormEvent) => {
    e.preventDefault();
    if (!reqConfirmStep) {
      setReqConfirmStep(true);
      return;
    }
    setReqError('');
    setReqNotice('');
    try {
      await apiRequest('/api/portal/hr-requests', {
        method: 'POST',
        body: JSON.stringify({
          request_type: reqType,
          target_ministry_id: reqType === 'transfer' && targetMinId ? Number(targetMinId) : null,
          target_rank: reqType === 'transfer' ? targetRank : null,
          target_title: reqType === 'transfer' ? targetTitle : null,
          syncMode: reqType === 'transfer' ? transferSyncMode : undefined,
          reason: reqReason,
        }),
      });
      setReqReason('');
      setReqConfirmStep(false);
      setReqNotice(
        reqType === 'transfer'
          ? 'تم رفع طلب النقل المزدوج بنجاح (يتطلب موافقة الوزير + Super Admin معاً).'
          : 'تم رفع طلب الاستقالة بنجاح للمراجعة من قيادة الجهة.'
      );
      await loadPortalData();
    } catch (err) {
      setReqError(err instanceof Error ? err.message : 'تعذر إرسال الطلب.');
    }
  };

  const unreadCount = notifications.filter((n) => n.is_read === 0).length;
  const userRankName = resolveRankName(authUser.rank_level, ranks, authUser.rank_name);

  if (!isVerifiedMember) {
    const ministrySelectLabel =
      authUser.rank_level >= 19 ? 'الوزارة التي أسيرها' : 'الوزارة التي أنتمي إليها';

    return (
      <div className="min-h-[calc(100vh-65px)] bg-[#060508] flex items-center justify-center px-6 py-12">
        <div className="w-full max-w-2xl rounded-2xl border border-[#D4AF37]/40 bg-[#120D1A] p-8 space-y-6">
          <div className="flex items-start justify-between gap-4 pb-4 border-b border-[#2D1F45]">
            <div className="space-y-1">
              <div className="inline-flex items-center gap-2 text-xs font-bold text-[#D4AF37]">
                <Landmark className="h-4 w-4" />
                <span>بوابة التحقق وربط الرتبة بالوزارة</span>
              </div>
              <h2 className="font-display text-2xl font-bold text-neutral-50">{authUser.full_name}</h2>
              <p className="text-xs text-neutral-300">
                <span className="font-mono text-[#D4AF37]">ID: {authUser.game_id}</span> · الرتبة:{' '}
                <strong className="text-[#D4AF37]">
                  {authUser.rank_level} — {userRankName}
                </strong>
              </p>
            </div>
            <button
              type="button"
              onClick={onLogout}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-[#2D1F45] text-xs text-red-300 hover:bg-red-950/30 cursor-pointer"
            >
              <LogOut className="h-3.5 w-3.5" />
              <span>خروج</span>
            </button>
          </div>

          {authUser.ministry_verified === 'rejected' && (
            <div className="rounded-lg border border-red-500/40 bg-red-950/30 p-4 flex items-start gap-3 text-xs text-red-200">
              <ShieldAlert className="h-5 w-5 text-red-400 shrink-0" />
              <div>
                <p className="font-bold">تم رفض اختيارك السابق للوزارة</p>
                <p className="mt-1 text-red-300">
                  تم تجميد صلاحيات الدخول لبوابات الوزارات حتى تختار الوزارة الصحيحة التي تتبع لها أو
                  تسيرها وتتم الموافقة عليها من القيادة المختصة.
                </p>
              </div>
            </div>
          )}

          {authUser.ministry_verified === 'pending' ? (
            <div className="rounded-xl border border-amber-500/30 bg-[#060508] p-6 space-y-4 text-xs">
              <p className="font-display text-base font-bold text-amber-300">
                طلبك قيد التحقق والمراجعة حالياً
              </p>
              <p className="text-neutral-300 leading-relaxed">
                تم إرسال إشعار تحقق يتضمن اسمك ورقمك ورتبتك إلى الملك / مستشار الملك / رئيس الحكومة
                (والوزير المختص) بخصوص:{' '}
                <strong className="text-[#D4AF37]">
                  {authUser.pending_ministry_name || 'البوابة المختارة'}
                </strong>
                . لن يتم فتح البوابة حتى تأكيد الارتباط.
              </p>
              <div className="flex flex-wrap items-center gap-3">
                <button
                  type="button"
                  onClick={onRefreshMe}
                  className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-[#6D28D9] hover:bg-[#7C3AED] text-white border border-[#D4AF37]/45 font-bold cursor-pointer"
                >
                  <RefreshCw className="h-3.5 w-3.5" />
                  <span>تحديث حالة التحقق</span>
                </button>
                <button
                  type="button"
                  onClick={onBackPublic}
                  className="px-4 py-2 rounded-lg border border-[#2D1F45] text-neutral-300 hover:border-[#6D28D9]/60 cursor-pointer"
                >
                  العودة للبوابة العامة
                </button>
              </div>
            </div>
          ) : (
            <form onSubmit={handleSelectMinistryVerification} className="space-y-4 text-xs">
              <p className="text-neutral-300 leading-relaxed">
                لم يتم تعيينك مسبقاً في وزارة محددة. يرجى اختيار وزارة واحدة فقط لإرسال إشعار التحقق
                والبت في صلاحية دخولك:
              </p>

              {selectErr && (
                <div className="rounded-lg border border-red-500/30 bg-red-950/30 px-3.5 py-2.5 text-red-300">
                  {selectErr}
                </div>
              )}
              {selectMsg && (
                <div className="rounded-lg border border-emerald-500/30 bg-emerald-950/30 px-3.5 py-2.5 text-emerald-300">
                  {selectMsg}
                </div>
              )}

              <div>
                <label className="block text-neutral-200 font-semibold mb-1.5">
                  {ministrySelectLabel} (اختر وزارة واحدة)
                </label>
                <select
                  required
                  value={selectMinId}
                  onChange={(e) => setSelectMinId(e.target.value)}
                  className="w-full rounded-lg border border-[#2D1F45] bg-[#060508] px-3.5 py-2.5 text-neutral-100 focus:border-[#7C3AED] focus:outline-none"
                >
                  <option value="">-- اختر البوابة / الوزارة --</option>
                  {ministries.map((m) => (
                    <option key={m.id} value={m.id}>
                      {m.display_order}. {m.name}
                    </option>
                  ))}
                </select>
              </div>

              <button
                type="submit"
                disabled={selectSubmitting}
                className="w-full py-3 rounded-lg bg-[#6D28D9] hover:bg-[#7C3AED] text-white border border-[#D4AF37]/45 font-bold cursor-pointer disabled:opacity-60 transition-colors"
              >
                {selectSubmitting ? 'جاري إرسال طلب التحقق...' : 'إرسال طلب التحقق من الارتباط بالوزارة'}
              </button>
            </form>
          )}
        </div>
      </div>
    );
  }

  // Streamlined navigation for Suspended / Trainee / Government Employee (strictly single-rank scoped)
  const employeeNavItems: Array<{ key: NavKey; label: string; icon: typeof Briefcase }> = isSuspended
    ? [
        { key: 'ministry_portal', label: 'حالة الإيقاف الإداري', icon: ShieldAlert },
        { key: 'profile', label: 'ملفي', icon: Briefcase },
      ]
    : isTrainee
    ? [
        { key: 'trainee_exams', label: 'الاختبارات الوزارية (المتدرب)', icon: ClipboardList },
        { key: 'profile', label: 'ملفي', icon: Briefcase },
        { key: 'circulars_tab', label: 'الإشعارات', icon: Bell },
      ]
    : [
        {
          key: 'ministry_portal',
          label: authUser.ministry_name ? `مساحة ${authUser.ministry_name}` : 'مساحة الاختصاص',
          icon: Building,
        },
        { key: 'profile', label: 'ملفي', icon: Briefcase },
        { key: 'trainee_exams', label: 'الاختبارات', icon: ClipboardList },
        { key: 'hr_requests_tab', label: 'طلباتي والانضمام', icon: FileText },
        { key: 'circulars_tab', label: 'الإعلانات', icon: Bell },
      ];

  // Dynamic navigation strictly gated by authenticated user role & single-rank rules
  const fullNavItems: Array<{ key: NavKey; label: string; icon: typeof Briefcase; visible: boolean }> = [
    { key: 'supreme_admin', label: 'لوحة Super Admin', icon: Crown, visible: isSupreme },
    { key: 'game_admin', label: 'مراقبة الإدارة والإعلانات', icon: Eye, visible: canUseGameAdmin },
    { key: 'royal_court', label: '1. الديوان الملكي', icon: Shield, visible: canUseRoyalCourt },
    { key: 'king_advisor', label: '2. ديوان مستشار الملك', icon: Scale, visible: canUseKingAdvisor },
    { key: 'cabinet', label: '3. المجلس الحكومي والمراقبة', icon: Landmark, visible: canUseCabinet },
    {
      key: 'minister_console',
      label:
        authUser.ministry_slug &&
        !['royal-court', 'king-advisor', 'government-cabinet'].includes(authUser.ministry_slug) &&
        authUser.ministry_name
          ? authUser.ministry_name
          : 'إدارة الوزارة والموظفين',
      icon: Building,
      visible: canUseMinisterConsole,
    },
    { key: 'employment_hr', label: 'وزارة التشغيل (Whitelist)', icon: UserCheck, visible: canUseEmploymentHR },
    { key: 'market', label: 'سوق التجار', icon: ShoppingBag, visible: canUseMarket },
    { key: 'trainee_exams', label: 'الاختبارات الوزارية', icon: ClipboardList, visible: canTakeTraineeExams },
    { key: 'profile', label: 'الملف الوظيفي والتعاميم', icon: Briefcase, visible: true },
  ];

  const portalSwitcherButtons = isSupreme
    ? [
        { key: 'supreme_admin' as NavKey, label: 'Super Admin' },
        { key: 'royal_court' as NavKey, label: 'الديوان الملكي' },
        {
          key: 'king_advisor' as NavKey,
          label: kingAdvisorUnlocked ? 'ديوان مستشار الملك' : 'مستشار الملك (مقفلة)',
        },
        { key: 'cabinet' as NavKey, label: 'المجلس الحكومي' },
        { key: 'minister_console' as NavKey, label: 'إدارة الوزارات والبوابات' },
        { key: 'employment_hr' as NavKey, label: 'وزارة التشغيل' },
        { key: 'market' as NavKey, label: 'سوق التجار' },
        { key: 'game_admin' as NavKey, label: 'بوابة المراقبة' },
      ]
    : [];

  return (
    <div className="min-h-[calc(100vh-65px)] bg-[#060508] flex flex-col lg:flex-row">
      {/* Right Sidebar (RTL Workspace Navigation) */}
      <aside className="lg:w-[270px] shrink-0 border-b lg:border-b-0 lg:border-l border-[#2D1F45] bg-[#0B0810] p-6 flex flex-col justify-between gap-6">
        <div className="space-y-6">
          <div className="pb-4 border-b border-[#2D1F45] space-y-1.5">
            <p className="text-xs font-semibold text-[#D4AF37]">{getRoleLabel(authUser.role)}</p>
            <p className="font-display text-base font-bold text-neutral-50">{authUser.full_name}</p>
            {authUser.rank_level !== 30 && (
              <p className="text-xs font-mono tabular-nums text-neutral-400">ID: {authUser.game_id}</p>
            )}
            {authUser.role !== 'merchant' && (
              <div className="text-xs text-neutral-300 space-y-0.5 pt-1">
                <p>
                  الرتبة: <span className="text-[#D4AF37] font-semibold">{userRankName}</span> ({authUser.rank_level})
                </p>
                <p>المنصب: {authUser.title}</p>
              </div>
            )}
            {authUser.ministry_name && (
              <p className="text-xs text-neutral-400 leading-snug">{authUser.ministry_name}</p>
            )}
          </div>

          <nav className="space-y-1.5">
            {isEmployee
              ? employeeNavItems.map((item) => {
                  const Icon = item.icon;
                  const active = activeNav === item.key;
                  return (
                    <button
                      key={item.key}
                      type="button"
                      onClick={() => setActiveNav(item.key)}
                      className={`w-full flex items-center gap-3 px-3.5 py-2.5 rounded-lg text-xs font-semibold text-right leading-snug transition-colors cursor-pointer ${
                        active
                          ? 'bg-[#6D28D9] text-white border border-[#D4AF37]/45'
                          : 'text-neutral-300 hover:bg-[#1A1128] hover:text-neutral-100'
                      }`}
                    >
                      <Icon className="h-4 w-4 shrink-0" />
                      <span>{item.label}</span>
                    </button>
                  );
                })
              : fullNavItems
                  .filter((item) => item.visible)
                  .map((item) => {
                    const Icon = item.icon;
                    const active = activeNav === item.key;
                    return (
                      <button
                        key={item.key}
                        type="button"
                        onClick={() => setActiveNav(item.key)}
                        className={`w-full flex items-center gap-3 px-3.5 py-2.5 rounded-lg text-xs font-semibold text-right leading-snug transition-colors cursor-pointer ${
                          active
                            ? 'bg-[#6D28D9] text-white border border-[#D4AF37]/45'
                            : 'text-neutral-300 hover:bg-[#1A1128] hover:text-neutral-100'
                        }`}
                      >
                        <Icon className="h-4 w-4 shrink-0" />
                        <span>{item.label}</span>
                      </button>
                    );
                  })}
          </nav>
        </div>

        <div className="pt-4 border-t border-[#2D1F45] space-y-2">
          <button
            type="button"
            onClick={onBackPublic}
            className="w-full flex items-center gap-2.5 px-3.5 py-2 rounded-lg text-xs text-neutral-300 hover:bg-[#1A1128] cursor-pointer"
          >
            <Home className="h-4 w-4" />
            <span>البوابة العامة للمواطنين</span>
          </button>
          <button
            type="button"
            onClick={onLogout}
            className="w-full flex items-center gap-2.5 px-3.5 py-2 rounded-lg text-xs text-red-300 hover:bg-red-950/30 cursor-pointer"
          >
            <LogOut className="h-4 w-4" />
            <span>تسجيل الخروج</span>
          </button>
        </div>
      </aside>

      {/* Main Content Area */}
      <div className="flex-1 min-w-0 p-6 lg:p-10">
        <div className="mx-auto max-w-6xl space-y-8">
          {/* Portal Switcher Strip (Super Admin / Admin Game only) */}
          {portalSwitcherButtons.length > 0 && (
            <div className="rounded-xl border border-[#6D28D9]/45 bg-[#120D1A] p-3 flex flex-wrap items-center gap-2">
              <span className="text-[11px] font-bold text-[#D4AF37] px-2">مبدل البوابات:</span>
              {portalSwitcherButtons.map((btn) => (
                <button
                  key={btn.key}
                  type="button"
                  onClick={() => setActiveNav(btn.key)}
                  className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                    activeNav === btn.key
                      ? 'bg-[#6D28D9] text-white border border-[#D4AF37]/45'
                      : 'bg-[#060508] text-neutral-300 border border-[#2D1F45] hover:border-[#6D28D9]/60'
                  }`}
                >
                  {btn.label}
                </button>
              ))}
            </div>
          )}

          {/* Top Breadcrumb + Notifications Bar */}
          <div className="flex flex-wrap items-center justify-between gap-4 pb-5 border-b border-[#2D1F45]">
            <div className="text-xs text-neutral-400">
              <span>المنظومة الإدارية</span>
              <span className="mx-2">/</span>
              <span className="text-neutral-100 font-semibold">
                {(isEmployee
                  ? employeeNavItems.find((i) => i.key === activeNav)?.label
                  : fullNavItems.find((i) => i.key === activeNav)?.label) || 'لوحة العمل'}
              </span>
            </div>

            <div className="flex items-center gap-4 text-xs">
              <button
                type="button"
                onClick={() => {
                  setActiveNav(isEmployee ? 'circulars_tab' : 'profile');
                  onRefreshMe();
                  loadPortalData();
                }}
                className="inline-flex items-center gap-2 text-neutral-300 hover:text-[#D4AF37] cursor-pointer"
              >
                <Bell className="h-4 w-4 text-[#D4AF37]" />
                <span>الإشعارات ({unreadCount} غير مقروءة)</span>
              </button>
            </div>
          </div>

          {/* Profile View */}
          {activeNav === 'profile' && (
            <div className="space-y-8">
              <div className="rounded-xl border border-[#2D1F45] bg-[#120D1A] p-6 space-y-5">
                <div className="flex flex-wrap items-start justify-between gap-4 pb-4 border-b border-[#2D1F45]">
                  <div className="space-y-1.5">
                    <p className="text-xs font-semibold text-[#D4AF37]">البطاقة الوظيفية المعتمدة</p>
                    <h2 className="font-display text-2xl font-bold text-neutral-50">
                      {authUser.full_name}
                    </h2>
                    <div className="text-xs text-neutral-200 space-y-1 pt-1">
                      <p>
                        <span className="text-neutral-400">الرتبة الحكومية:</span>{' '}
                        <strong className="text-[#D4AF37]">
                          {authUser.rank_level} — {userRankName}
                        </strong>
                      </p>
                      <p>
                        <span className="text-neutral-400">المنصب / المسمى الوظيفي:</span>{' '}
                        <strong>{authUser.title}</strong>
                        {authUser.ministry_name ? ` · ${authUser.ministry_name}` : ''}
                      </p>
                    </div>
                  </div>
                  <div className="flex flex-col items-end gap-3">
                    <div className="text-left">
                      <p className="text-xs text-neutral-400">ساعات الخدمة والوسام</p>
                      <p className="font-mono tabular-nums text-xl font-bold text-[#D4AF37]">
                        {authUser.service_hours || 0} ساعة · {authUser.badge_tier || 'مبتدئ'}
                      </p>
                    </div>
                    <ExportMenu
                      label="تصدير الملف الوظيفي"
                      payload={{
                        docType: 'بطاقة ملف وظيفي رسمي',
                        subjectName: authUser.full_name,
                        docNumber: authUser.rank_level === 30 ? 'ROYAL-COURT' : `EMP-${authUser.game_id}`,
                        title: `الملف الوظيفي — ${authUser.full_name}`,
                        issuedBy: authUser.ministry_name || 'حكومة RP GRAND KSA1',
                        dateLabel: formatDateAr(new Date().toISOString()),
                        fields: [
                          {
                            label: 'رقم الهوية (Game ID)',
                            value: authUser.rank_level === 30 ? 'سري' : authUser.game_id,
                          },
                          { label: 'الرتبة الحكومية', value: `${authUser.rank_level} — ${userRankName}` },
                          { label: 'المنصب الوظيفي', value: authUser.title },
                          { label: 'الجهة / الوزارة', value: authUser.ministry_name || 'الحكومة' },
                          {
                            label: 'ساعات الخدمة والوسام',
                            value: `${authUser.service_hours || 0} ساعة · وسام ${authUser.badge_tier || 'مبتدئ'}`,
                          },
                          {
                            label: 'تاريخ التدريب الأساسي',
                            value: authUser.training_date || 'مسجل بالمنظومة',
                          },
                        ],
                        bodyText: `السجل الإداري والملاحظات:\n${authUser.admin_notes || 'سجل منضبط ومعتمد في المنظومة الحكومية.'}`,
                      }}
                    />
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 text-xs">
                  <div>
                    <span className="text-neutral-400">رقم الهوية (Game ID):</span>{' '}
                    <span className="font-mono text-neutral-100">
                      {authUser.rank_level === 30 ? 'سري' : authUser.game_id}
                    </span>
                  </div>
                  <div>
                    <span className="text-neutral-400">تاريخ التدريب الأساسي:</span>{' '}
                    <span className="font-mono text-neutral-100">
                      {authUser.training_date || 'مسجل بالمنظومة'}
                    </span>
                  </div>
                  <div>
                    <span className="text-neutral-400">ملاحظات السجل الإداري:</span>{' '}
                    <span className="text-neutral-200">{authUser.admin_notes || 'سجل منضبط'}</span>
                  </div>
                </div>
              </div>

              {!isEmployee && (
                <>
                  <div className="rounded-xl border border-[#2D1F45] bg-[#120D1A] p-6 space-y-4">
                    <div className="flex items-center justify-between gap-4 pb-3 border-b border-[#2D1F45]">
                      <div className="flex items-center gap-2">
                        <Bell className="h-4 w-4 text-[#D4AF37]" />
                        <h3 className="font-display text-base font-bold text-neutral-50">
                          الإشعارات الرسمية
                        </h3>
                      </div>
                      {unreadCount > 0 && (
                        <button
                          type="button"
                          onClick={markAllRead}
                          className="text-xs text-[#D4AF37] hover:underline cursor-pointer"
                        >
                          تعيين الكل كمقروء
                        </button>
                      )}
                    </div>
                    {notifications.length === 0 ? (
                      <p className="text-xs text-neutral-400">لا توجد إشعارات حالياً.</p>
                    ) : (
                      <div className="space-y-2.5">
                        {notifications.map((n) => (
                          <div
                            key={n.id}
                            className={`rounded-lg border p-3.5 text-xs space-y-1 ${
                              n.is_read === 0
                                ? 'border-[#D4AF37]/45 bg-[#1A1128]'
                                : 'border-[#2D1F45] bg-[#060508]'
                            }`}
                          >
                            <div className="flex items-center justify-between gap-2">
                              <span className="font-bold text-neutral-100">{n.title}</span>
                              <span className="tabular-nums text-neutral-400">
                                {formatDateAr(n.created_at)}
                              </span>
                            </div>
                            <p className="text-neutral-300">{n.message}</p>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>

                  <div className="rounded-xl border border-[#2D1F45] bg-[#120D1A] p-6 space-y-4">
                    <div className="flex items-center gap-2 pb-3 border-b border-[#2D1F45]">
                      <FileText className="h-4 w-4 text-[#D4AF37]" />
                      <h3 className="font-display text-base font-bold text-neutral-50">
                        التعاميم الداخلية
                      </h3>
                    </div>
                    {circulars.length === 0 ? (
                      <p className="text-xs text-neutral-400">لا توجد تعاميم صادرة لجهتك.</p>
                    ) : (
                      <div className="space-y-3">
                        {circulars.map((c) => (
                          <div
                            key={c.id}
                            className="rounded-lg border border-[#2D1F45] bg-[#060508] p-4 space-y-1.5 text-xs"
                          >
                            <div className="flex flex-wrap items-center justify-between gap-2">
                              <span className="font-bold text-neutral-100">{c.title}</span>
                              <span className="text-[#D4AF37]">
                                {c.priority} · {c.ministry_name || 'تعميم حكومي شامل'}
                              </span>
                            </div>
                            <p className="text-neutral-300 leading-relaxed">{c.content}</p>
                            <p className="text-[11px] text-neutral-500">
                              صادر عن: {c.author_name} · {formatDateAr(c.created_at)}
                            </p>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                </>
              )}
            </div>
          )}

          {/* Employee Streamlined Tab: Circulars & Notifications */}
          {activeNav === 'circulars_tab' && (
            <div className="space-y-6">
              <div className="rounded-xl border border-[#2D1F45] bg-[#120D1A] p-6 space-y-4">
                <div className="flex items-center justify-between gap-4 pb-3 border-b border-[#2D1F45]">
                  <h3 className="font-display text-base font-bold text-neutral-50">الإشعارات الرسمية</h3>
                  {unreadCount > 0 && (
                    <button
                      type="button"
                      onClick={markAllRead}
                      className="text-xs text-[#D4AF37] hover:underline cursor-pointer"
                    >
                      تعيين الكل كمقروء
                    </button>
                  )}
                </div>
                {notifications.length === 0 ? (
                  <p className="text-xs text-neutral-400">لا توجد إشعارات حالياً.</p>
                ) : (
                  <div className="space-y-2.5">
                    {notifications.map((n) => (
                      <div
                        key={n.id}
                        className="rounded-lg border border-[#2D1F45] bg-[#060508] p-3.5 text-xs space-y-1"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="font-bold text-neutral-100">{n.title}</span>
                          <span className="text-neutral-400">{formatDateAr(n.created_at)}</span>
                        </div>
                        <p className="text-neutral-300">{n.message}</p>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              <div className="rounded-xl border border-[#2D1F45] bg-[#120D1A] p-6 space-y-4">
                <h3 className="font-display text-base font-bold text-neutral-50 pb-3 border-b border-[#2D1F45]">
                  التعاميم والقرارات الداخلية
                </h3>
                {circulars.length === 0 ? (
                  <p className="text-xs text-neutral-400">لا توجد تعاميم صادرة لجهتك.</p>
                ) : (
                  <div className="space-y-3">
                    {circulars.map((c) => (
                      <div
                        key={c.id}
                        className="rounded-lg border border-[#2D1F45] bg-[#060508] p-4 space-y-1.5 text-xs"
                      >
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <span className="font-bold text-neutral-100">{c.title}</span>
                          <span className="text-[#D4AF37]">
                            {c.priority} · {c.ministry_name || 'تعميم حكومي شامل'}
                          </span>
                        </div>
                        <p className="text-neutral-300 leading-relaxed">{c.content}</p>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          )}

          {/* Employee / Minister HR Requests + Ministry Join Requests */}
          {(activeNav === 'hr_requests_tab' ||
            (activeNav === 'profile' && authUser.role === 'minister')) && (
            <div className="space-y-6">
              {/* Ministry Join Request Box */}
              <div className="rounded-xl border border-[#6D28D9]/45 bg-[#120D1A] p-6 space-y-4">
                <div className="flex items-center gap-2 pb-3 border-b border-[#2D1F45]">
                  <UserPlus className="h-4 w-4 text-[#D4AF37]" />
                  <h3 className="font-display text-base font-bold text-neutral-50">
                    تقديم طلب انضمام لوزارة (يصل لوزير تلك الوزارة فقط)
                  </h3>
                </div>

                {joinErr && (
                  <p className="rounded-lg border border-red-500/30 bg-red-950/30 px-3 py-2 text-xs text-red-300">
                    {joinErr}
                  </p>
                )}
                {joinMsg && (
                  <p className="rounded-lg border border-emerald-500/30 bg-emerald-950/30 px-3 py-2 text-xs text-emerald-300">
                    {joinMsg}
                  </p>
                )}

                <form onSubmit={handleSubmitJoinRequest} className="space-y-3 text-xs">
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <select
                      required
                      value={joinMinId}
                      onChange={(e) => setJoinMinId(e.target.value)}
                      className="rounded-lg border border-[#2D1F45] bg-[#060508] px-3 py-2 text-neutral-100 focus:border-[#7C3AED] focus:outline-none"
                    >
                      <option value="">اختر الوزارة المطلوبة...</option>
                      {ministries
                        .filter(
                          (m) =>
                            !['royal-court', 'king-advisor', 'government-cabinet'].includes(m.slug),
                        )
                        .map((m) => (
                          <option key={m.id} value={m.id}>
                            {m.name}
                          </option>
                        ))}
                    </select>
                    <input
                      type="text"
                      required
                      value={joinReason}
                      onChange={(e) => setJoinReason(e.target.value)}
                      placeholder="سبب / نبذة عن طلب الانضمام..."
                      className="rounded-lg border border-[#2D1F45] bg-[#060508] px-3 py-2 text-neutral-100 focus:border-[#7C3AED] focus:outline-none"
                    />
                  </div>
                  <button
                    type="submit"
                    className="px-4 py-2 font-bold text-white bg-[#6D28D9] hover:bg-[#7C3AED] border border-[#D4AF37]/45 rounded-lg cursor-pointer transition-colors"
                  >
                    إرسال طلب الانضمام للوزير
                  </button>
                </form>

                {myJoinRequests.length > 0 && (
                  <div className="pt-3 border-t border-[#2D1F45] space-y-2 text-xs">
                    <p className="font-semibold text-neutral-300">حالة طلبات الانضمام الخاصة بك:</p>
                    {myJoinRequests.map((jr) => (
                      <div
                        key={jr.id}
                        className="flex flex-wrap items-center justify-between gap-2 rounded bg-[#060508] border border-[#2D1F45] px-3 py-2"
                      >
                        <span>
                          {jr.target_ministry_name} — <span className="text-neutral-400">{jr.reason}</span>
                        </span>
                        <span
                          className={
                            jr.status === 'approved'
                              ? 'text-emerald-300'
                              : jr.status === 'rejected'
                              ? 'text-red-300'
                              : 'text-amber-300'
                          }
                        >
                          {jr.status === 'approved'
                            ? 'تم القبول النهائي'
                            : jr.status === 'rejected'
                            ? 'مرفوض'
                            : jr.deputy_recommendation === 'suggested_approve'
                            ? 'توصية نائب الوزير بالقبول — بانتظار الوزير'
                            : 'بانتظار مراجعة الوزير'}
                        </span>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              <div className="rounded-xl border border-[#2D1F45] bg-[#120D1A] p-6 space-y-5">
                <h3 className="font-display text-base font-bold text-neutral-50 pb-3 border-b border-[#2D1F45]">
                  تقديم طلب نقل أو استقالة (3 خطوات)
                </h3>

                {reqError && (
                  <p className="rounded-lg border border-red-500/30 bg-red-950/30 px-3 py-2 text-xs text-red-300">
                    {reqError}
                  </p>
                )}
                {reqNotice && (
                  <p className="rounded-lg border border-emerald-500/30 bg-emerald-950/30 px-3 py-2 text-xs text-emerald-300">
                    {reqNotice}
                  </p>
                )}

                <form onSubmit={handleSubmitHrRequest} className="space-y-3 text-xs">
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <select
                      value={reqType}
                      onChange={(e) => {
                        setReqType(e.target.value as 'transfer' | 'resignation');
                        setReqConfirmStep(false);
                      }}
                      className="rounded-lg border border-[#2D1F45] bg-[#060508] px-3 py-2 text-neutral-100 focus:border-[#7C3AED] focus:outline-none"
                    >
                      <option value="transfer">طلب نقل إلى وزارة / هيئة حكومية أخرى</option>
                      <option value="resignation">طلب استقالة رسمي</option>
                    </select>

                    {reqType === 'transfer' && (
                      <select
                        required
                        value={targetMinId}
                        onChange={(e) => {
                          setTargetMinId(e.target.value);
                          setReqConfirmStep(false);
                        }}
                        className="rounded-lg border border-[#2D1F45] bg-[#060508] px-3 py-2 text-neutral-100 focus:border-[#7C3AED] focus:outline-none"
                      >
                        <option value="">اختر الجهة المطلوبة...</option>
                        {ministries.map((m) => (
                          <option key={m.id} value={m.id}>
                            {m.name}
                          </option>
                        ))}
                      </select>
                    )}
                  </div>

                  {reqType === 'transfer' && (
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 rounded-lg border border-[#6D28D9]/35 bg-[#060508] p-3">
                      <div>
                        <label className="block text-[11px] text-neutral-400 mb-1">
                          الرتبة المطلوبة في الجهة الهدف (1–30)
                        </label>
                        <select
                          value={targetRank}
                          onChange={(e) => {
                            const nextRank = Number(e.target.value);
                            setTargetRank(nextRank);
                            setTargetTitle(resolveRankName(nextRank, ranks));
                            setTransferSyncMode('by_rank');
                            setReqConfirmStep(false);
                          }}
                          className="w-full rounded-lg border border-[#2D1F45] bg-[#120D1A] px-3 py-2 text-neutral-100 focus:border-[#7C3AED] focus:outline-none"
                        >
                          {ranks.map((r) => (
                            <option key={r.rank_number} value={r.rank_number}>
                              {r.rank_number} — {r.rank_name}
                            </option>
                          ))}
                        </select>
                      </div>
                      <div>
                        <label className="block text-[11px] text-neutral-400 mb-1">
                          المسمى / المنصب المطلوب (ترابط تلقائي بالرتبة)
                        </label>
                        <select
                          value={targetTitle}
                          onChange={(e) => {
                            const nextTitle = e.target.value;
                            setTargetTitle(nextTitle);
                            setTransferSyncMode('by_title');
                            const matched = ranks.find(
                              (r) => r.rank_name.trim() === nextTitle.trim()
                            );
                            if (matched) {
                              setTargetRank(matched.rank_number);
                            } else if (nextTitle.trim() === 'وزير الدولة') {
                              setTargetRank(26);
                            }
                            setReqConfirmStep(false);
                          }}
                          className="w-full rounded-lg border border-[#2D1F45] bg-[#120D1A] px-3 py-2 text-neutral-100 focus:border-[#7C3AED] focus:outline-none"
                        >
                          {ranks.map((r) => (
                            <option key={r.rank_number} value={r.rank_name}>
                              {r.rank_name} (رتبة {r.rank_number})
                            </option>
                          ))}
                        </select>
                      </div>
                      <p className="sm:col-span-2 text-[11px] text-amber-300">
                        ملاحظة: طلب النقل الخارجي يتطلب موافقة مزدوجة من معالي الوزير و Super Admin قبل تحديث رتبتك وصلاحياتك.
                      </p>
                    </div>
                  )}

                  <textarea
                    rows={3}
                    required
                    value={reqReason}
                    onChange={(e) => {
                      setReqReason(e.target.value);
                      setReqConfirmStep(false);
                    }}
                    placeholder="الخطوة 2: أدخل الأسباب والمبررات الإدارية..."
                    className="w-full rounded-lg border border-[#2D1F45] bg-[#060508] px-3 py-2 text-neutral-100 focus:border-[#7C3AED] focus:outline-none"
                  />

                  {reqConfirmStep ? (
                    <div className="rounded-lg border border-amber-500/40 bg-amber-950/25 p-3 flex flex-wrap items-center justify-between gap-3">
                      <span className="text-amber-200 font-semibold">
                        الخطوة 3 (التأكيد النهائي): هل أنت متأكد من رفع{' '}
                        {reqType === 'resignation'
                          ? 'طلب الاستقالة'
                          : `طلب النقل برتبة ${targetRank} (${targetTitle})`}
                        ؟
                      </span>
                      <div className="flex gap-2">
                        <button
                          type="submit"
                          className="px-4 py-2 font-bold text-white bg-[#6D28D9] hover:bg-[#7C3AED] border border-[#D4AF37]/45 rounded-lg cursor-pointer transition-colors"
                        >
                          تأكيد وإرسال الآن
                        </button>
                        <button
                          type="button"
                          onClick={() => setReqConfirmStep(false)}
                          className="px-3 py-2 text-neutral-300 border border-[#2D1F45] rounded-lg hover:bg-[#1A1128] cursor-pointer"
                        >
                          إلغاء
                        </button>
                      </div>
                    </div>
                  ) : (
                    <button
                      type="submit"
                      className="px-4 py-2 font-bold text-white bg-[#6D28D9] hover:bg-[#7C3AED] border border-[#D4AF37]/45 rounded-lg cursor-pointer transition-colors"
                    >
                      الخطوة التالية: مراجعة وتأكيد الطلب
                    </button>
                  )}
                </form>

                {hrRequests.filter((r) => r.user_id === authUser.id).length > 0 && (
                  <div className="pt-4 border-t border-[#2D1F45] space-y-2 text-xs">
                    <p className="font-semibold text-neutral-300">طلباتك السابقة:</p>
                    {hrRequests
                      .filter((r) => r.user_id === authUser.id)
                      .map((r) => (
                        <div
                          key={r.id}
                          className="flex flex-wrap items-center justify-between gap-2 rounded bg-[#060508] border border-[#2D1F45] px-3 py-2"
                        >
                          <span>
                            {r.request_type === 'transfer'
                              ? `نقل إلى ${r.target_ministry_name}${
                                  r.target_rank
                                    ? ` · الرتبة (${r.target_rank}) ${r.target_title || ''}`
                                    : ''
                                }`
                              : 'طلب استقالة'}
                          </span>
                          <span
                            className={
                              r.status === 'approved'
                                ? 'text-emerald-300 font-semibold'
                                : r.status === 'rejected'
                                ? 'text-red-300 font-semibold'
                                : r.status === 'pending_super_admin'
                                ? 'text-[#D4AF37] font-semibold'
                                : 'text-amber-300'
                            }
                          >
                            {r.status === 'approved'
                              ? 'معتمد نهائياً (تم التنفيذ)'
                              : r.status === 'rejected'
                              ? 'مرفوض'
                              : r.status === 'pending_super_admin'
                              ? 'وافق الوزير — بانتظار موافقة Super Admin'
                              : r.request_type === 'transfer'
                              ? `بانتظار موافقة مزدوجة (الوزير: ${
                                  r.minister_status === 'approved' ? 'تم ✓' : 'معلق'
                                } · Super Admin: ${
                                  r.super_admin_status === 'approved' ? 'تم ✓' : 'معلق'
                                })`
                              : 'قيد المراجعة'}
                          </span>
                        </div>
                      ))}
                  </div>
                )}
              </div>
            </div>
          )}

          {activeNav === 'ministry_portal' && (isEmployee || isSuspended) && (
            <SpecializationWorkspace
              authUser={authUser}
              onOpenExams={canTakeTraineeExams ? () => setActiveNav('trainee_exams') : undefined}
              onOpenCirculars={!isSuspended ? () => setActiveNav('circulars_tab') : undefined}
              onOpenHrRequests={!isSuspended ? () => setActiveNav('hr_requests_tab') : undefined}
            />
          )}

          {activeNav === 'trainee_exams' && canTakeTraineeExams && (
            <TraineeExamView onRefreshNotifications={loadPortalData} />
          )}

          {activeNav === 'employment_hr' && canUseEmploymentHR && (
            <EmploymentHrPanel authUser={authUser} ministries={ministries} ranks={ranks} />
          )}

          {activeNav === 'cabinet' && canUseCabinet && (
            <CabinetPortal
              authUser={authUser}
              ministries={ministries}
              ranks={ranks}
              onRefreshPublic={onRefreshPublic}
              onInspectMinistry={(mId) => {
                setInspectMinistryId(mId);
                setActiveNav('minister_console');
              }}
            />
          )}

          {activeNav === 'minister_console' && canUseMinisterConsole && (
            <MinisterWorkspace
              authUser={authUser}
              ministries={ministries}
              ranks={ranks}
              hrRequests={hrRequests}
              initialMinistryId={inspectMinistryId}
              onRefreshAll={loadPortalData}
            />
          )}

          {activeNav === 'royal_court' && canUseRoyalCourt && (
            <RoyalCourtPortal
              authUser={authUser}
              ministries={ministries}
              ranks={ranks}
              onRefreshPublic={onRefreshPublic}
            />
          )}

          {activeNav === 'king_advisor' && canUseKingAdvisor && (
            <KingAdvisorPortal
              authUser={authUser}
              ministries={ministries}
              onRefreshPublic={onRefreshPublic}
            />
          )}

          {activeNav === 'market' && canUseMarket && <MarketSpace authUser={authUser} />}

          {activeNav === 'game_admin' && canUseGameAdmin && (
            <GameAdminPortal onRefreshPublic={onRefreshPublic} />
          )}

          {activeNav === 'supreme_admin' && isSupreme && (
            <SupremeAdminPanel
              ministries={ministries}
              ranks={ranks}
              decrees={decrees}
              onRefreshPublic={onRefreshPublic}
            />
          )}
        </div>
      </div>
    </div>
  );
}
