import { useState, type FormEvent } from 'react';
import {
  ArrowLeft,
  Award,
  BookOpen,
  Building2,
  Check,
  CheckCircle2,
  Copy,
  Crown,
  FileDown,
  FileText,
  Megaphone,
  MessageSquare,
  Pin,
  Scale,
  Search,
  Shield,
  ShieldAlert,
  ShieldCheck,
  X,
} from 'lucide-react';
import { apiRequest } from '../api.ts';
import {
  type AdminAnnouncement,
  type Association,
  type AuthUser,
  type CustomRequestType,
  type Decree,
  type GovRank,
  type HonorMember,
  type Law,
  type Ministry,
  OFFICIAL_LAW_CATEGORIES,
  type Suggestion,
  formatDateAr,
  resolveRankName,
} from '../types.ts';
import { ExportMenu } from './ExportMenu.tsx';
import {
  BUILDING_FRONT_SRC,
  BUILDING_REAR_SRC,
  BUILDING_SUNSET_SRC,
  GOV_EMBLEM_SRC,
} from './Header.tsx';
import { MarketSpace } from './MarketSpace.tsx';

interface PublicPortalProps {
  decrees: Decree[];
  laws: Law[];
  ministries: Ministry[];
  ranks: GovRank[];
  honorRoll: HonorMember[];
  associations: Association[];
  adminAnnouncements: AdminAnnouncement[];
  customRequestTypes: CustomRequestType[];
  authUser: AuthUser | null;
  portalBannerTitle?: string;
  heroBuildingImage?: string;
  onOpenAuth: () => void;
}

const ASSOCIATION_STATUS_LABELS: Record<Association['status'], string> = {
  pending_pm: 'بانتظار مراجعة رئيس الحكومة (المرحلة 1)',
  pending: 'قيد المراجعة الأولية',
  legal_review: 'في المراجعة القانونية لدى وسيط المملكة (المرحلة 2)',
  temp_receipt: 'تم إصدار الوصل المؤقت',
  final_receipt: 'تم إصدار الوصل النهائي (جمعية معتمدة)',
  rejected: 'مرفوض لعدم استيفاء الضوابط',
};

const SUGGESTION_STATUS_LABELS: Record<Suggestion['status'], string> = {
  received: 'مستلم — بانتظار المراجعة',
  under_review: 'قيد الدراسة لدى الجهة المختصة',
  resolved: 'تمت المعالجة والرد الرسمي',
  closed: 'ملف مغلق',
};

const CATEGORY_LABELS: Record<Ministry['category'], string> = {
  sovereign: 'جهة سيادية',
  independent: 'مؤسسة مستقلة',
  service: 'وزارة خدمية',
};

interface VerifyDocResult {
  found: boolean;
  valid: boolean;
  statusLabel: string;
  docType?: string;
  code: string;
  title?: string;
  issuedBy?: string;
  issuedAt?: string;
}

export function PublicPortal({
  decrees,
  laws,
  ministries,
  ranks,
  honorRoll,
  associations,
  adminAnnouncements,
  customRequestTypes,
  authUser,
  portalBannerTitle,
  heroBuildingImage,
  onOpenAuth,
}: PublicPortalProps) {
  // Decrees state
  const [decreeFilter, setDecreeFilter] = useState<string>('الكل');
  const [decreeSearch, setDecreeSearch] = useState('');
  const [selectedDecree, setSelectedDecree] = useState<Decree | null>(null);

  // Document Verification state
  const [verifyCode, setVerifyCode] = useState('');
  const [verifyLoading, setVerifyLoading] = useState(false);
  const [verifyResult, setVerifyResult] = useState<VerifyDocResult | null>(null);
  const [verifyError, setVerifyError] = useState('');

  // Laws & Associations state
  const [lawCategoryFilter, setLawCategoryFilter] = useState<string>('الكل');
  const [selectedLaw, setSelectedLaw] = useState<Law | null>(null);
  const [assocTab, setAssocTab] = useState<'apply' | 'track' | 'list'>('apply');
  const [assocForm, setAssocForm] = useState({
    name: '',
    activity_type: '',
    founder_name: '',
    founder_game_id: '',
    objectives: '',
  });
  const [assocSubmitting, setAssocSubmitting] = useState(false);
  const [assocError, setAssocError] = useState('');
  const [createdAssoc, setCreatedAssoc] = useState<Association | null>(null);

  const [assocTrackCode, setAssocTrackCode] = useState('');
  const [assocTrackResult, setAssocTrackResult] = useState<Association | null>(null);
  const [assocTrackError, setAssocTrackError] = useState('');
  const [assocTrackLoading, setAssocTrackLoading] = useState(false);

  // Ministries filter
  const [ministryFilter, setMinistryFilter] = useState<'all' | Ministry['category']>('all');

  // Suggestions & Grievances state
  const [sugTab, setSugTab] = useState<'submit' | 'track'>('submit');
  const [sugForm, setSugForm] = useState({
    type: 'grievance' as 'suggestion' | 'grievance' | 'complaint',
    topic: 'إداري عام',
    citizen_name: '',
    citizen_game_id: '',
    is_anonymous: false,
    pseudonym: '',
    target_entity: 'مؤسسة وسيط المملكة',
    subject: '',
    details: '',
  });
  const [sugSubmitting, setSugSubmitting] = useState(false);
  const [sugError, setSugError] = useState('');
  const [createdSuggestion, setCreatedSuggestion] = useState<Suggestion | null>(null);

  const [sugTrackCode, setSugTrackCode] = useState('');
  const [sugTrackResult, setSugTrackResult] = useState<Suggestion | null>(null);
  const [sugTrackError, setSugTrackError] = useState('');
  const [sugTrackLoading, setSugTrackLoading] = useState(false);

  const [copiedCode, setCopiedCode] = useState<string | null>(null);
  const [heroPhotoAngle, setHeroPhotoAngle] = useState<'sunset' | 'front' | 'rear'>('sunset');

  const activeHeroBuildingSrc =
    heroBuildingImage ||
    (heroPhotoAngle === 'sunset'
      ? BUILDING_SUNSET_SRC
      : heroPhotoAngle === 'front'
      ? BUILDING_FRONT_SRC
      : BUILDING_REAR_SRC);

  const urgentDecrees = decrees.filter((d) => d.is_urgent === 1);
  const tickerItems = urgentDecrees.length > 0 ? urgentDecrees : decrees.slice(0, 6);

  const filteredDecrees = decrees.filter((d) => {
    const matchCategory = decreeFilter === 'الكل' || d.category === decreeFilter;
    const q = decreeSearch.trim().toLowerCase();
    const matchSearch =
      !q ||
      d.title.toLowerCase().includes(q) ||
      d.decree_number.toLowerCase().includes(q) ||
      d.issuing_authority.toLowerCase().includes(q) ||
      d.summary.toLowerCase().includes(q);
    return matchCategory && matchSearch;
  });

  const filteredMinistries = ministries.filter((m) =>
    ministryFilter === 'all' ? true : m.category === ministryFilter
  );

  const visibleLawCategories =
    lawCategoryFilter === 'الكل'
      ? [...OFFICIAL_LAW_CATEGORIES]
      : OFFICIAL_LAW_CATEGORIES.filter((c) => c === lawCategoryFilter);

  const handleCopy = (code: string) => {
    navigator.clipboard?.writeText(code);
    setCopiedCode(code);
    setTimeout(() => setCopiedCode(null), 2000);
  };

  const handleVerifyDocument = async () => {
    const code = verifyCode.trim();
    if (!code) return;
    setVerifyError('');
    setVerifyLoading(true);
    try {
      const res = await apiRequest<VerifyDocResult>(
        `/api/public/verify-document?code=${encodeURIComponent(code)}`
      );
      setVerifyResult(res);
    } catch (err) {
      setVerifyResult(null);
      setVerifyError(err instanceof Error ? err.message : 'تعذر التحقق من الوثيقة.');
    } finally {
      setVerifyLoading(false);
    }
  };

  const handleAssocSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setAssocError('');
    setAssocSubmitting(true);
    try {
      const res = await apiRequest<{ association: Association }>('/api/public/associations', {
        method: 'POST',
        body: JSON.stringify(assocForm),
      });
      setCreatedAssoc(res.association);
      setAssocForm({
        name: '',
        activity_type: '',
        founder_name: '',
        founder_game_id: '',
        objectives: '',
      });
    } catch (err) {
      setAssocError(err instanceof Error ? err.message : 'تعذر إرسال الطلب.');
    } finally {
      setAssocSubmitting(false);
    }
  };

  const handleTrackAssoc = async () => {
    const code = assocTrackCode.trim();
    if (!code) return;
    setAssocTrackError('');
    setAssocTrackLoading(true);
    try {
      const res = await apiRequest<{ association: Association }>(
        `/api/public/associations/track?code=${encodeURIComponent(code)}`
      );
      setAssocTrackResult(res.association);
    } catch (err) {
      setAssocTrackResult(null);
      setAssocTrackError(err instanceof Error ? err.message : 'لم يتم العثور على الطلب.');
    } finally {
      setAssocTrackLoading(false);
    }
  };

  const handleSugSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setSugError('');
    setSugSubmitting(true);
    try {
      const res = await apiRequest<{ suggestion: Suggestion }>('/api/public/suggestions', {
        method: 'POST',
        body: JSON.stringify(sugForm),
      });
      setCreatedSuggestion(res.suggestion);
      setSugForm({
        type: 'grievance',
        topic: 'إداري عام',
        citizen_name: '',
        citizen_game_id: '',
        is_anonymous: false,
        pseudonym: '',
        target_entity: 'مؤسسة وسيط المملكة',
        subject: '',
        details: '',
      });
    } catch (err) {
      setSugError(err instanceof Error ? err.message : 'تعذر تسجيل الطلب.');
    } finally {
      setSugSubmitting(false);
    }
  };

  const handleTrackSuggestion = async () => {
    const code = sugTrackCode.trim();
    if (!code) return;
    setSugTrackError('');
    setSugTrackLoading(true);
    try {
      const res = await apiRequest<{ suggestion: Suggestion }>(
        `/api/public/suggestions/track?code=${encodeURIComponent(code)}`
      );
      setSugTrackResult(res.suggestion);
    } catch (err) {
      setSugTrackResult(null);
      setSugTrackError(err instanceof Error ? err.message : 'لم يتم العثور على الطلب.');
    } finally {
      setSugTrackLoading(false);
    }
  };

  return (
    <main className="min-h-screen bg-[#060508] text-neutral-100">
      {/* Top Band: Pinned Announcements (rendered ONLY when announcements exist) */}
      {adminAnnouncements.length > 0 && (
        <div className="border-b border-[#D4AF37]/35 bg-[#120D1A]">
          <div className="mx-auto max-w-[1280px] px-6 py-3 space-y-2">
            <div className="flex items-center justify-between gap-4">
              <div className="flex items-center gap-2 text-xs font-bold text-[#D4AF37]">
                <Megaphone className="h-4 w-4 shrink-0" />
                <span>إعلانات الإدارة</span>
              </div>
              <span className="text-[11px] text-neutral-400">RP GRAND KSA1</span>
            </div>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              {adminAnnouncements.slice(0, 4).map((ann) => (
                <div
                  key={ann.id}
                  className="rounded-lg border border-[#2D1F45] bg-[#060508]/90 px-4 py-3 text-xs space-y-1"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-bold text-neutral-100 inline-flex items-center gap-1.5">
                      {ann.is_pinned === 1 && <Pin className="h-3.5 w-3.5 text-[#D4AF37]" />}
                      <span>{ann.title}</span>
                    </span>
                    <span className="text-[11px] text-[#D4AF37] whitespace-nowrap">
                      {ann.category} · {formatDateAr(ann.created_at)}
                    </span>
                  </div>
                  <p className="text-neutral-300 leading-relaxed">{ann.content}</p>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* Breaking News Bar for Royal & Government Decrees */}
      <div className="border-b border-[#2D1F45] bg-[#0B0810]">
        <div className="mx-auto flex max-w-[1280px] items-center gap-4 px-6 py-2.5 overflow-hidden">
          <span className="shrink-0 text-xs font-bold tracking-wide text-[#D4AF37] border-l border-[#2D1F45] pl-4">
            أخبار ومراسيم عاجلة
          </span>
          {tickerItems.length === 0 ? (
            <p className="text-xs text-neutral-400 truncate">
              لا توجد مراسيم أو قرارات عاجلة منشورة حالياً — السجل مرتبط مباشرة بالقاعدة المركزية.
            </p>
          ) : (
            <div className="relative flex-1 overflow-hidden">
              <div className="animate-news-scroll gap-10 text-xs text-neutral-300">
                {tickerItems.map((item) => (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => setSelectedDecree(item)}
                    className="inline-flex items-center gap-2 hover:text-[#E2C26D] transition-colors cursor-pointer mx-6"
                  >
                    <span className="font-mono tabular-nums text-[#D4AF37]">{item.decree_number}</span>
                    <span aria-hidden="true">·</span>
                    <span>{item.title}</span>
                  </button>
                ))}
              </div>
            </div>
          )}
        </div>
      </div>

      {/* Section 1: Institutional Hero */}
      <section id="hero" className="relative border-b border-[#2D1F45] bg-gradient-to-b from-[#160D26]/65 via-[#060508] to-[#060508] overflow-hidden">
        <div className="mx-auto max-w-[1280px] px-6 py-14 lg:py-20">
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-10 items-stretch">
            <div className="lg:col-span-6 flex flex-col justify-between space-y-8">
              <div className="space-y-6">
                {/* Dual Institutional Seals: Government + Organization Leader + Ombudsman */}
                <div className="flex flex-wrap items-center gap-5 pb-4 border-b border-[#2D1F45]">
                  <div className="flex items-center gap-3">
                    <img
                      src={GOV_EMBLEM_SRC}
                      alt="الشعار الرسمي لمنظمة الحكومة RP GRAND KSA1"
                      className="h-14 w-14 object-contain bg-transparent shrink-0"
                    />
                    <div>
                      <p className="text-xs font-semibold text-[#D4AF37]">منظمة الحكومة — السلطة العليا</p>
                      <p className="text-xs text-neutral-300">حكومة RP GRAND KSA1</p>
                    </div>
                  </div>

                  <span className="h-9 w-px bg-[#2D1F45]" aria-hidden="true" />

                  <div className="flex items-center gap-3">
                    <div className="flex h-12 w-12 items-center justify-center rounded-lg border border-[#6D28D9]/50 bg-[#1A1128] text-[#D4AF37]">
                      <Scale className="h-6 w-6" />
                    </div>
                    <div>
                      <p className="text-xs font-semibold text-neutral-100">مؤسسة وسيط المملكة</p>
                      <p className="text-xs text-neutral-400">الوساطة الإدارية وحماية الحقوق</p>
                    </div>
                  </div>
                </div>

                {/* Official Organization Leader Attribution */}
                <div className="rounded-xl border border-[#6D28D9]/50 bg-[#120D1A] px-4 py-3.5 flex flex-wrap items-center justify-between gap-3">
                  <div className="flex items-center gap-3">
                    <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-[#6D28D9]/30 border border-[#D4AF37]/40 text-[#E2C26D] shrink-0">
                      <Crown className="h-4 w-4" />
                    </div>
                    <div>
                      <p className="text-[11px] font-semibold text-[#D4AF37]">قائد منظمة الحكومة</p>
                      <p className="font-display text-sm font-bold text-neutral-50">
                        جلالة الملك Moutaki TOPO
                      </p>
                    </div>
                  </div>
                  <div className="text-left">
                    <p className="text-[11px] text-neutral-400">المقام السيادي</p>
                    <p className="text-xs font-bold text-[#E2C26D]">ملك الدولة — الديوان الملكي</p>
                  </div>
                </div>

                <h1 className="font-display text-3xl sm:text-4xl lg:text-5xl font-extrabold leading-[1.22] text-[#E2C26D] [text-wrap:balance]">
                  {portalBannerTitle || 'البوابة الرقمية الرسمية لحكومة RP GRAND KSA1'}
                </h1>

                <p className="text-base leading-relaxed text-neutral-300 max-w-2xl">
                  المرجع السيادي الموحد للاطلاع على المراسيم والقرارات الحكومية، التحقق من الوثائق
                  والقوانين المصادق عليها، متابعة السوق والأسعار الرسمية، تقديم طلبات الجمعيات
                  المدنية والتظلمات، والدخول الآمن للوزارات والهيئات الحكومية.
                </p>
              </div>

              <div className="flex flex-wrap items-center gap-4 pt-2">
                <button
                  type="button"
                  onClick={onOpenAuth}
                  className="inline-flex items-center gap-2.5 px-6 py-3 text-sm font-bold text-white bg-[#6D28D9] hover:bg-[#7C3AED] border border-[#D4AF37]/50 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                >
                  <span>{authUser ? 'الدخول إلى لوحة التحكم' : 'الدخول إلى البوابة الحكومية'}</span>
                  <ArrowLeft className="h-4 w-4 text-[#E2C26D]" />
                </button>
                <a
                  href="#suggestions"
                  className="inline-flex items-center gap-2 px-5 py-3 text-sm font-medium text-neutral-200 border border-[#2D1F45] hover:border-[#7C3AED] hover:text-[#E2C26D] rounded-lg transition-colors whitespace-nowrap shrink-0"
                >
                  تقديم تظلم أو مقترح
                </a>
                <a
                  href="#verify-doc"
                  className="inline-flex items-center gap-2 px-5 py-3 text-sm font-medium text-[#E2C26D] border border-[#D4AF37]/40 hover:bg-[#6D28D9]/20 rounded-lg transition-colors whitespace-nowrap shrink-0"
                >
                  التحقق من وثيقة
                </a>
              </div>
            </div>

            <div className="lg:col-span-6 flex flex-col gap-3">
              <div className="relative h-72 sm:h-96 lg:flex-1 min-h-[340px] w-full overflow-hidden rounded-xl border border-[#6D28D9]/50 bg-[#120D1A]">
                <img
                  src={activeHeroBuildingSrc}
                  alt="صورة المبنى الحكومي الرسمي — RP GRAND KSA1"
                  className="h-full w-full object-cover"
                />
                <div className="absolute inset-0 bg-gradient-to-t from-[#060508]/90 via-[#060508]/20 to-transparent pointer-events-none" />
                <div className="absolute bottom-0 right-0 left-0 p-6 flex items-end justify-between gap-4 pointer-events-none">
                  <div>
                    <p className="text-xs font-semibold text-[#D4AF37]">
                      المقر الرئيسي لمنظمة الحكومة —{' '}
                      {heroPhotoAngle === 'sunset'
                        ? 'إطلالة الغروب الرسمية'
                        : heroPhotoAngle === 'front'
                        ? 'الواجهة الأمامية'
                        : 'الواجهة الخلفية والعلوية'}
                    </p>
                    <p className="text-sm font-semibold text-neutral-100 mt-1">
                      منظومة البوابات التسع الرسمية المعتمدة لحكومة RP GRAND KSA1
                    </p>
                  </div>
                </div>
              </div>

              {!heroBuildingImage && (
                <div className="grid grid-cols-3 gap-2">
                  {(
                    [
                      ['sunset', 'إطلالة الغروب', BUILDING_SUNSET_SRC],
                      ['front', 'الواجهة الأمامية', BUILDING_FRONT_SRC],
                      ['rear', 'الواجهة الخلفية', BUILDING_REAR_SRC],
                    ] as const
                  ).map(([angle, label, src]) => (
                    <button
                      key={angle}
                      type="button"
                      onClick={() => setHeroPhotoAngle(angle)}
                      className={`group relative h-16 overflow-hidden rounded-lg border transition-colors cursor-pointer ${
                        heroPhotoAngle === angle
                          ? 'border-[#D4AF37] ring-1 ring-[#7C3AED]'
                          : 'border-[#2D1F45] opacity-75 hover:opacity-100'
                      }`}
                    >
                      <img src={src} alt={label} className="h-full w-full object-cover" />
                      <span className="absolute inset-x-0 bottom-0 bg-[#060508]/80 px-2 py-0.5 text-[11px] font-medium text-neutral-100">
                        {label}
                      </span>
                    </button>
                  ))}
                </div>
              )}
            </div>
          </div>

          {/* 4-column Institutional Overview Strip (Real DB Counts Only) */}
          <div className="mt-12 pt-8 border-t border-[#2D1F45] grid grid-cols-2 lg:grid-cols-4 gap-6">
            <div>
              <p className="text-xs text-neutral-400">القرارات والمراسيم المنشورة</p>
              <p className="font-mono tabular-nums text-2xl font-bold text-neutral-50 mt-1">
                {decrees.length}
              </p>
            </div>
            <div>
              <p className="text-xs text-neutral-400">الوزارات والهيئات الحكومية</p>
              <p className="font-mono tabular-nums text-2xl font-bold text-neutral-50 mt-1">
                {ministries.length}
              </p>
            </div>
            <div>
              <p className="text-xs text-neutral-400">التشريعات المصادق عليها</p>
              <p className="font-mono tabular-nums text-2xl font-bold text-neutral-50 mt-1">
                {laws.length}
              </p>
            </div>
            <div>
              <p className="text-xs text-neutral-400">المكرمون في لوحة الشرف</p>
              <p className="font-mono tabular-nums text-2xl font-bold text-[#D4AF37] mt-1">
                {honorRoll.length}
              </p>
            </div>
          </div>
        </div>
      </section>

      {/* Document Verification Strip */}
      <section id="verify-doc" className="border-b border-[#2D1F45] bg-[#0B0810] py-8">
        <div className="mx-auto max-w-[1280px] px-6">
          <div className="rounded-xl border border-[#6D28D9]/40 bg-[#120D1A] p-6 flex flex-col lg:flex-row lg:items-center justify-between gap-6">
            <div className="space-y-1">
              <div className="flex items-center gap-2 text-xs font-semibold text-[#D4AF37]">
                <ShieldCheck className="h-4 w-4" />
                <span>خدمة التحقق الرقمي من الوثائق</span>
              </div>
              <h2 className="font-display text-lg font-bold text-[#E2C26D]">
                تحقق من سريان القرار، القانون، أو وصل الجمعية برقمها المرجعي
              </h2>
              <p className="text-xs text-neutral-400 pt-1">
                تستعلم الخدمة مباشرة من السجل المركزي للوثائق السارية والمعتمدة.
              </p>
            </div>

            <div className="flex-1 max-w-xl space-y-3">
              <div className="flex gap-2">
                <input
                  type="text"
                  value={verifyCode}
                  onChange={(e) => setVerifyCode(e.target.value)}
                  placeholder="أدخل الرقم المرجعي للوثيقة أو الوصل"
                  className="flex-1 rounded-lg border border-[#2D1F45] bg-[#060508] px-3.5 py-2.5 text-xs font-mono text-neutral-100 focus:border-[#7C3AED] focus:outline-none"
                />
                <button
                  type="button"
                  onClick={handleVerifyDocument}
                  disabled={verifyLoading}
                  className="px-5 py-2.5 text-xs font-bold text-white bg-[#6D28D9] hover:bg-[#7C3AED] border border-[#D4AF37]/45 rounded-lg whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-60"
                >
                  {verifyLoading ? 'جاري الفحص...' : 'التحقق من الوثيقة'}
                </button>
              </div>

              {verifyError && <p className="text-xs text-red-300">{verifyError}</p>}

              {verifyResult && (
                <div
                  className={`rounded-lg border px-4 py-3 text-xs space-y-1 ${
                    verifyResult.found && verifyResult.valid
                      ? 'border-emerald-500/35 bg-emerald-950/30 text-emerald-200'
                      : 'border-red-500/35 bg-red-950/30 text-red-200'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2 font-bold">
                    <span className="inline-flex items-center gap-1.5">
                      {verifyResult.found && verifyResult.valid ? (
                        <CheckCircle2 className="h-4 w-4 text-emerald-300" />
                      ) : (
                        <ShieldAlert className="h-4 w-4 text-red-300" />
                      )}
                      <span>{verifyResult.statusLabel}</span>
                    </span>
                    <span className="font-mono text-[#D4AF37]">{verifyResult.code}</span>
                  </div>
                  {verifyResult.found && (
                    <p className="text-neutral-300">
                      {verifyResult.docType} · {verifyResult.title} · {verifyResult.issuedBy}
                    </p>
                  )}
                </div>
              )}
            </div>
          </div>
        </div>
      </section>

      {/* Section 2: Decrees & Official Announcements */}
      <section id="decrees" className="border-b border-[#2D1F45] py-16">
        <div className="mx-auto max-w-[1280px] px-6">
          <div className="flex flex-col md:flex-row md:items-end justify-between gap-6 mb-8">
            <div>
              <p className="text-xs font-semibold text-[#D4AF37] mb-2">السجل الرسمي للقرارات</p>
              <h2 className="font-display text-2xl sm:text-3xl font-bold text-[#E2C26D]">
                الإعلانات والقرارات الحكومية والملكية
              </h2>
            </div>

            <div className="flex flex-wrap items-center gap-3">
              <div className="relative">
                <Search className="h-4 w-4 text-neutral-400 absolute right-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  type="text"
                  value={decreeSearch}
                  onChange={(e) => setDecreeSearch(e.target.value)}
                  placeholder="بحث برقم القرار أو الجهة..."
                  className="w-64 rounded-lg border border-[#2D1F45] bg-[#120D1A] pr-9 pl-3 py-2 text-xs text-neutral-100 placeholder:text-neutral-500 focus:border-[#7C3AED] focus:outline-none"
                />
              </div>

              <div className="flex items-center gap-1 p-1 rounded-lg bg-[#120D1A] border border-[#2D1F45]">
                {['الكل', 'مرسوم', 'تعيين', 'ترقية', 'إعفاء'].map((cat) => (
                  <button
                    key={cat}
                    type="button"
                    onClick={() => setDecreeFilter(cat)}
                    className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                      decreeFilter === cat
                        ? 'bg-[#6D28D9] text-white font-semibold border border-[#D4AF37]/40'
                        : 'text-neutral-300 hover:text-neutral-100'
                    }`}
                  >
                    {cat}
                  </button>
                ))}
              </div>
            </div>
          </div>

          {decrees.length === 0 ? (
            <div className="rounded-xl border border-[#2D1F45] bg-[#120D1A]/60 p-10 text-center text-sm text-neutral-400">
              لا توجد قرارات أو مراسيم منشورة حالياً.
            </div>
          ) : filteredDecrees.length === 0 ? (
            <div className="rounded-xl border border-[#2D1F45] bg-[#120D1A]/60 p-10 text-center text-sm text-neutral-400">
              لا توجد قرارات مطابقة لمعايير البحث الحالية.
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
              {filteredDecrees.map((decree) => (
                <article
                  key={decree.id}
                  className="flex flex-col justify-between rounded-xl border border-[#2D1F45] bg-[#120D1A] p-6 hover:border-[#7C3AED]/60 transition-colors"
                >
                  <div>
                    <div className="flex flex-wrap items-center gap-2 text-xs text-neutral-400 mb-3">
                      <span className="font-mono tabular-nums text-[#D4AF37] font-medium">
                        {decree.decree_number}
                      </span>
                      <span aria-hidden="true">·</span>
                      <span className="text-neutral-200 font-medium">{decree.category}</span>
                      <span aria-hidden="true">·</span>
                      <span className="tabular-nums">{formatDateAr(decree.published_at)}</span>
                      {decree.is_valid === 0 && (
                        <>
                          <span aria-hidden="true">·</span>
                          <span className="text-red-300 font-semibold">ملغى</span>
                        </>
                      )}
                    </div>

                    <h3 className="font-display text-lg font-bold text-[#E2C26D] leading-snug mb-2.5">
                      {decree.title}
                    </h3>

                    <p className="text-sm text-neutral-300 leading-relaxed mb-4">{decree.summary}</p>
                  </div>

                  <div className="pt-4 border-t border-[#2D1F45]/80 flex items-center justify-between gap-3">
                    <span className="text-xs text-neutral-400 leading-snug">{decree.issuing_authority}</span>
                    <button
                      type="button"
                      onClick={() => setSelectedDecree(decree)}
                      className="text-xs font-semibold text-[#D4AF37] hover:text-[#E2C26D] whitespace-nowrap shrink-0 cursor-pointer"
                    >
                      قراءة وتصدير
                    </button>
                  </div>
                </article>
              ))}
            </div>
          )}
        </div>
      </section>

      {/* Section 3: Legislative Library (5 Categories) & Civil Associations Portal */}
      <section id="legislation" className="border-b border-[#2D1F45] py-16 bg-[#0B0810]">
        <div className="mx-auto max-w-[1280px] px-6">
          <div className="flex flex-col md:flex-row md:items-end justify-between gap-6 mb-10">
            <div>
              <p className="text-xs font-semibold text-[#D4AF37] mb-2">التشريعات والخدمات المدنية</p>
              <h2 className="font-display text-2xl sm:text-3xl font-bold text-[#E2C26D]">
                المكتبة التشريعية وبوابة الجمعيات المدنية
              </h2>
            </div>

            <div className="flex flex-wrap items-center gap-1 p-1 rounded-lg bg-[#120D1A] border border-[#2D1F45]">
              {['الكل', ...OFFICIAL_LAW_CATEGORIES].map((cat) => (
                <button
                  key={cat}
                  type="button"
                  onClick={() => setLawCategoryFilter(cat)}
                  className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                    lawCategoryFilter === cat
                      ? 'bg-[#6D28D9] text-white font-semibold border border-[#D4AF37]/40'
                      : 'text-neutral-300 hover:text-neutral-100'
                  }`}
                >
                  {cat}
                </button>
              ))}
            </div>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-start">
            {/* Approved Laws by 5 Official Categories (7 cols) */}
            <div className="lg:col-span-7 space-y-5">
              {visibleLawCategories.map((catName) => {
                const catLaws = laws.filter((l) => l.category === catName);
                return (
                  <div
                    key={catName}
                    className="rounded-xl border border-[#2D1F45] bg-[#120D1A]/85 p-5 space-y-4"
                  >
                    <div className="flex items-center justify-between gap-3 pb-3 border-b border-[#2D1F45]">
                      <h3 className="font-display text-base font-bold text-[#D4AF37]">{catName}</h3>
                      <span className="text-xs font-mono tabular-nums text-neutral-400">
                        {catLaws.length} {catLaws.length === 1 ? 'وثيقة' : 'وثائق'}
                      </span>
                    </div>

                    {catLaws.length === 0 ? (
                      <p className="text-xs text-neutral-400 py-2">
                        لا توجد قوانين منشورة في هذا القسم حالياً.
                      </p>
                    ) : (
                      <div className="space-y-3">
                        {catLaws.map((law) => (
                          <div
                            key={law.id}
                            className="rounded-lg border border-[#2D1F45] bg-[#060508] p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4"
                          >
                            <div className="space-y-1.5">
                              <div className="flex flex-wrap items-center gap-2 text-xs text-neutral-400">
                                <span className="font-mono tabular-nums text-[#D4AF37]">
                                  {law.code_number}
                                </span>
                                <span aria-hidden="true">·</span>
                                <span className="tabular-nums">الإصدار {law.version}</span>
                                <span aria-hidden="true">·</span>
                                <span className="tabular-nums">{formatDateAr(law.published_at)}</span>
                              </div>
                              <h4 className="font-display text-base font-bold text-neutral-50">
                                {law.title}
                              </h4>
                              <p className="text-xs text-neutral-400 leading-relaxed max-w-xl">
                                {law.summary}
                              </p>
                            </div>

                            <div className="flex sm:flex-col gap-2 shrink-0">
                              <button
                                type="button"
                                onClick={() => setSelectedLaw(law)}
                                className="inline-flex items-center justify-center gap-2 px-3.5 py-2 text-xs font-semibold text-neutral-100 bg-[#1A1128] border border-[#6D28D9]/40 hover:bg-[#6D28D9] hover:text-white rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                              >
                                <BookOpen className="h-3.5 w-3.5 text-[#D4AF37]" />
                                <span>قراءة القانون</span>
                              </button>
                              {law.has_pdf && (
                                <a
                                  href={`/api/public/laws/${law.id}/pdf`}
                                  target="_blank"
                                  rel="noopener noreferrer"
                                  className="inline-flex items-center justify-center gap-2 px-3.5 py-2 text-xs font-semibold text-white bg-[#6D28D9] hover:bg-[#7C3AED] border border-[#D4AF37]/40 rounded-lg transition-colors whitespace-nowrap shrink-0"
                                >
                                  <FileDown className="h-3.5 w-3.5 text-[#E2C26D]" />
                                  <span>فتح / تحميل PDF</span>
                                </a>
                              )}
                              <ExportMenu
                                label="تصدير الوثيقة"
                                payload={{
                                  docType: 'قانون تشريعي معتمد',
                                  subjectName: law.title,
                                  docNumber: law.code_number,
                                  title: law.title,
                                  issuedBy: 'الديوان التشريعي — حكومة RP GRAND KSA1',
                                  dateLabel: formatDateAr(law.published_at),
                                  fields: [
                                    { label: 'التصنيف', value: law.category },
                                    { label: 'الإصدار', value: law.version },
                                    { label: 'المرحلة', value: law.review_stage || 'مصادق عليه' },
                                  ],
                                  bodyText: `${law.summary}\n\n${law.content}`,
                                }}
                              />
                            </div>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>

            {/* Association Founding, Receipt Tracker & Approved List (5 cols) */}
            <div className="lg:col-span-5 rounded-xl border border-[#2D1F45] bg-[#120D1A] p-6">
              <div className="flex items-center justify-between gap-4 pb-4 border-b border-[#2D1F45] mb-5">
                <div>
                  <h3 className="font-display text-lg font-bold text-[#E2C26D]">
                    المجتمع المدني والجمعيات
                  </h3>
                  <p className="text-xs text-neutral-400 mt-0.5">
                    مسار الاعتماد: رئيس الحكومة أولاً، ثم المراجعة القانونية وإصدار الوصل لدى وسيط المملكة
                  </p>
                </div>
                <FileText className="h-5 w-5 text-[#D4AF37] shrink-0" />
              </div>

              <div className="grid grid-cols-3 gap-1 p-1 rounded-lg bg-[#060508] border border-[#2D1F45] mb-5">
                <button
                  type="button"
                  onClick={() => setAssocTab('apply')}
                  className={`py-2 px-1.5 text-xs font-semibold rounded-md transition-colors whitespace-nowrap cursor-pointer ${
                    assocTab === 'apply'
                      ? 'bg-[#6D28D9] text-white border border-[#D4AF37]/40'
                      : 'text-neutral-300 hover:text-neutral-100'
                  }`}
                >
                  طلب تأسيس
                </button>
                <button
                  type="button"
                  onClick={() => setAssocTab('track')}
                  className={`py-2 px-1.5 text-xs font-semibold rounded-md transition-colors whitespace-nowrap cursor-pointer ${
                    assocTab === 'track'
                      ? 'bg-[#6D28D9] text-white border border-[#D4AF37]/40'
                      : 'text-neutral-300 hover:text-neutral-100'
                  }`}
                >
                  حالة الوصل
                </button>
                <button
                  type="button"
                  onClick={() => setAssocTab('list')}
                  className={`py-2 px-1.5 text-xs font-semibold rounded-md transition-colors whitespace-nowrap cursor-pointer ${
                    assocTab === 'list'
                      ? 'bg-[#6D28D9] text-white border border-[#D4AF37]/40'
                      : 'text-neutral-300 hover:text-neutral-100'
                  }`}
                >
                  قائمة الجمعيات ({associations.length})
                </button>
              </div>

              {assocTab === 'apply' && (
                <form onSubmit={handleAssocSubmit} className="space-y-3.5">
                  {createdAssoc && (
                    <div className="rounded-lg border border-emerald-500/30 bg-emerald-950/30 p-3.5 text-xs space-y-1.5">
                      <p className="font-semibold text-emerald-300">
                        تم تسجيل طلب التأسيس وإحالته أولاً إلى مكتب رئيس الحكومة للموافقة المبدئية.
                      </p>
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-neutral-300">
                          رمز التتبع:{' '}
                          <strong className="font-mono text-[#D4AF37]">
                            {createdAssoc.tracking_code}
                          </strong>
                        </span>
                        <button
                          type="button"
                          onClick={() => handleCopy(createdAssoc.tracking_code)}
                          className="inline-flex items-center gap-1 text-emerald-300 hover:text-emerald-200 cursor-pointer"
                        >
                          {copiedCode === createdAssoc.tracking_code ? (
                            <Check className="h-3.5 w-3.5" />
                          ) : (
                            <Copy className="h-3.5 w-3.5" />
                          )}
                          <span>نسخ</span>
                        </button>
                      </div>
                    </div>
                  )}

                  {assocError && (
                    <p className="rounded-lg border border-red-500/30 bg-red-950/30 px-3 py-2 text-xs text-red-300">
                      {assocError}
                    </p>
                  )}

                  <div>
                    <label className="block text-xs text-neutral-300 mb-1">اسم الجمعية المقترح</label>
                    <input
                      type="text"
                      required
                      value={assocForm.name}
                      onChange={(e) => setAssocForm({ ...assocForm, name: e.target.value })}
                      placeholder="اسم الجمعية الرسمية"
                      className="w-full rounded-lg border border-[#2D1F45] bg-[#060508] px-3 py-2 text-xs text-neutral-100 focus:border-[#7C3AED] focus:outline-none"
                    />
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <label className="block text-xs text-neutral-300 mb-1">مجال النشاط</label>
                      <input
                        type="text"
                        required
                        value={assocForm.activity_type}
                        onChange={(e) =>
                          setAssocForm({ ...assocForm, activity_type: e.target.value })
                        }
                        placeholder="ثقافي / رياضي / مهني"
                        className="w-full rounded-lg border border-[#2D1F45] bg-[#060508] px-3 py-2 text-xs text-neutral-100 focus:border-[#7C3AED] focus:outline-none"
                      />
                    </div>
                    <div>
                      <label className="block text-xs text-neutral-300 mb-1">رقم الهوية (Game ID)</label>
                      <input
                        type="text"
                        required
                        value={assocForm.founder_game_id}
                        onChange={(e) =>
                          setAssocForm({ ...assocForm, founder_game_id: e.target.value })
                        }
                        placeholder="أدخل رقم الهوية"
                        className="w-full rounded-lg border border-[#2D1F45] bg-[#060508] px-3 py-2 text-xs font-mono text-neutral-100 focus:border-[#7C3AED] focus:outline-none"
                      />
                    </div>
                  </div>

                  <div>
                    <label className="block text-xs text-neutral-300 mb-1">اسم المؤسس داخل اللعبة</label>
                    <input
                      type="text"
                      required
                      value={assocForm.founder_name}
                      onChange={(e) =>
                        setAssocForm({ ...assocForm, founder_name: e.target.value })
                      }
                      placeholder="الاسم الكامل داخل اللعبة"
                      className="w-full rounded-lg border border-[#2D1F45] bg-[#060508] px-3 py-2 text-xs text-neutral-100 focus:border-[#7C3AED] focus:outline-none"
                    />
                  </div>

                  <div>
                    <label className="block text-xs text-neutral-300 mb-1">أهداف الجمعية ونطاق عملها</label>
                    <textarea
                      required
                      rows={3}
                      value={assocForm.objectives}
                      onChange={(e) => setAssocForm({ ...assocForm, objectives: e.target.value })}
                      placeholder="وصف مختصر للأهداف المدنية والتنظيمية..."
                      className="w-full rounded-lg border border-[#2D1F45] bg-[#060508] px-3 py-2 text-xs text-neutral-100 focus:border-[#7C3AED] focus:outline-none"
                    />
                  </div>

                  <button
                    type="submit"
                    disabled={assocSubmitting}
                    className="w-full py-2.5 text-xs font-bold text-white bg-[#6D28D9] hover:bg-[#7C3AED] border border-[#D4AF37]/45 rounded-lg transition-colors disabled:opacity-60 cursor-pointer"
                  >
                    {assocSubmitting ? 'جاري تسجيل الطلب...' : 'إيداع طلب تأسيس الجمعية'}
                  </button>
                </form>
              )}

              {assocTab === 'track' && (
                <div className="space-y-4">
                  <div className="flex gap-2">
                    <input
                      type="text"
                      value={assocTrackCode}
                      onChange={(e) => setAssocTrackCode(e.target.value)}
                      placeholder="أدخل رمز التتبع"
                      className="flex-1 rounded-lg border border-[#2D1F45] bg-[#060508] px-3 py-2 text-xs font-mono text-neutral-100 focus:border-[#7C3AED] focus:outline-none"
                    />
                    <button
                      type="button"
                      onClick={handleTrackAssoc}
                      disabled={assocTrackLoading}
                      className="px-4 py-2 text-xs font-bold text-white bg-[#6D28D9] hover:bg-[#7C3AED] border border-[#D4AF37]/40 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                    >
                      تحقق
                    </button>
                  </div>

                  {assocTrackError && (
                    <p className="rounded-lg border border-red-500/30 bg-red-950/30 px-3 py-2 text-xs text-red-300">
                      {assocTrackError}
                    </p>
                  )}

                  {assocTrackResult && (
                    <div className="rounded-lg border border-[#2D1F45] bg-[#060508] p-4 space-y-2.5 text-xs">
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-bold text-neutral-100 text-sm">{assocTrackResult.name}</span>
                        <span className="font-mono text-[#D4AF37]">{assocTrackResult.tracking_code}</span>
                      </div>
                      <p className="text-neutral-300">
                        الحالة الحالية:{' '}
                        <strong className="text-emerald-300">
                          {ASSOCIATION_STATUS_LABELS[assocTrackResult.status] || assocTrackResult.status}
                        </strong>
                      </p>
                      <div className="grid grid-cols-2 gap-2 pt-2 border-t border-[#2D1F45] text-neutral-400">
                        <div>
                          الوصل المؤقت:{' '}
                          <span className="font-mono text-neutral-200">
                            {assocTrackResult.temp_receipt_no || 'لم يصدر بعد'}
                          </span>
                        </div>
                        <div>
                          الوصل النهائي:{' '}
                          <span className="font-mono text-neutral-200">
                            {assocTrackResult.final_receipt_no || 'لم يصدر بعد'}
                          </span>
                        </div>
                      </div>
                      {assocTrackResult.admin_note && (
                        <p className="text-neutral-400 pt-1">ملاحظة الجهة: {assocTrackResult.admin_note}</p>
                      )}
                      {(assocTrackResult.temp_receipt_no || assocTrackResult.final_receipt_no) && (
                        <div className="pt-2 border-t border-[#2D1F45] flex justify-end">
                          <ExportMenu
                            label="تصدير الوصل الرسمي"
                            payload={{
                              docType: 'وصل تأسيس جمعية مدنية',
                              subjectName: assocTrackResult.name,
                              docNumber:
                                assocTrackResult.final_receipt_no ||
                                assocTrackResult.temp_receipt_no ||
                                assocTrackResult.tracking_code,
                              title: assocTrackResult.name,
                              issuedBy: 'مؤسسة وسيط المملكة — رئاسة الحكومة',
                              dateLabel: formatDateAr(assocTrackResult.updated_at),
                              fields: [
                                { label: 'رقم التتبع', value: assocTrackResult.tracking_code },
                                { label: 'مجال النشاط', value: assocTrackResult.activity_type },
                                { label: 'المؤسس', value: assocTrackResult.founder_name },
                                {
                                  label: 'حالة الملف',
                                  value:
                                    ASSOCIATION_STATUS_LABELS[assocTrackResult.status] ||
                                    assocTrackResult.status,
                                },
                                { label: 'الوصل المؤقت', value: assocTrackResult.temp_receipt_no || '—' },
                                { label: 'الوصل النهائي', value: assocTrackResult.final_receipt_no || '—' },
                              ],
                              bodyText: `أهداف الجمعية ونطاق عملها:\n${assocTrackResult.objectives}`,
                            }}
                          />
                        </div>
                      )}
                    </div>
                  )}
                </div>
              )}

              {assocTab === 'list' && (
                <div className="space-y-3 max-h-[380px] overflow-y-auto">
                  {associations.length === 0 ? (
                    <p className="text-xs text-neutral-400 py-6 text-center">
                      لا توجد جمعيات معتمدة مسجلة حالياً.
                    </p>
                  ) : (
                    associations.map((a) => (
                      <div
                        key={a.id}
                        className="rounded-lg border border-[#2D1F45] bg-[#060508] p-4 text-xs space-y-1.5"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="font-bold text-neutral-100">{a.name}</span>
                          <span className="font-mono text-[#D4AF37]">
                            {a.final_receipt_no || a.temp_receipt_no || a.tracking_code}
                          </span>
                        </div>
                        <p className="text-neutral-400">
                          النشاط: {a.activity_type} · المؤسس: {a.founder_name}
                        </p>
                        <p className="text-emerald-300 font-medium">
                          {ASSOCIATION_STATUS_LABELS[a.status] || a.status}
                        </p>
                      </div>
                    ))
                  )}
                </div>
              )}
            </div>
          </div>
        </div>
      </section>

      {/* Section 4: Ministries Directory, Real Government Building Showcase, Ranks (1-30) & Honor Roll */}
      <section id="ministries" className="border-b border-[#2D1F45] py-16">
        <div className="mx-auto max-w-[1280px] px-6">
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-center mb-12">
            <div className="lg:col-span-6 space-y-3">
              <p className="text-xs font-semibold text-[#D4AF37]">الهيكلة المؤسسية الحكومية</p>
              <h2 className="font-display text-2xl sm:text-3xl font-bold text-[#E2C26D]">
                دليل الوزارات والهيئات الحكومية
              </h2>
              <p className="text-sm text-neutral-300 leading-relaxed max-w-2xl">
                تضم المنظومة الحكومية البوابات التسع الرسمية المعتمدة: الديوان الملكي، ديوان مستشار
                الملك، المجلس الحكومي، الوزارات الخمس (الداخلية، المالية والاقتصاد، الثقافة والإعلام
                والتواصل، الحرس الملكي، التشغيل والوظيفة العمومية)، ومؤسسة وسيط المملكة والحكامة الإدارية.
              </p>

              <div className="pt-2 flex flex-wrap items-center gap-1 p-1 rounded-lg bg-[#120D1A] border border-[#2D1F45] w-fit">
                {(
                  [
                    ['all', 'جميع الجهات'],
                    ['sovereign', 'الجهات السيادية'],
                    ['independent', 'المؤسسات المستقلة'],
                    ['service', 'الوزارات الخدمية'],
                  ] as const
                ).map(([val, label]) => (
                  <button
                    key={val}
                    type="button"
                    onClick={() => setMinistryFilter(val)}
                    className={`px-3.5 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                      ministryFilter === val
                        ? 'bg-[#6D28D9] text-white font-semibold border border-[#D4AF37]/40'
                        : 'text-neutral-300 hover:text-neutral-100'
                    }`}
                  >
                    {label}
                  </button>
                ))}
              </div>
            </div>

            {/* Real Government Building: Front & Rear Official Photos */}
            <div className="lg:col-span-6 grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div className="relative h-48 w-full overflow-hidden rounded-xl border border-[#6D28D9]/45 bg-[#120D1A]">
                <img
                  src={BUILDING_FRONT_SRC}
                  alt="المبنى الحكومي الرسمي من الأمام"
                  className="h-full w-full object-cover"
                />
                <div className="absolute inset-0 bg-gradient-to-t from-[#060508]/85 via-transparent to-transparent" />
                <p className="absolute bottom-3 right-3 text-xs font-semibold text-[#E2C26D]">
                  المبنى الحكومي — الواجهة الأمامية
                </p>
              </div>
              <div className="relative h-48 w-full overflow-hidden rounded-xl border border-[#6D28D9]/45 bg-[#120D1A]">
                <img
                  src={BUILDING_REAR_SRC}
                  alt="المبنى الحكومي الرسمي من الخلف"
                  className="h-full w-full object-cover"
                />
                <div className="absolute inset-0 bg-gradient-to-t from-[#060508]/85 via-transparent to-transparent" />
                <p className="absolute bottom-3 right-3 text-xs font-semibold text-[#E2C26D]">
                  المبنى الحكومي — الإطلالة الخلفية
                </p>
              </div>
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6 mb-14">
            {filteredMinistries.map((m) => (
              <div
                key={m.id}
                className="rounded-xl border border-[#2D1F45] bg-[#120D1A] p-6 flex flex-col justify-between gap-4 hover:border-[#7C3AED]/60 transition-colors"
              >
                <div className="space-y-3">
                  <div className="flex items-start gap-3">
                    <div className="flex h-10 w-10 items-center justify-center rounded-lg border border-[#6D28D9]/45 bg-[#060508] text-[#D4AF37] shrink-0 mt-0.5">
                      <Building2 className="h-5 w-5" />
                    </div>
                    <div className="flex-1 space-y-1">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="text-[11px] text-[#D4AF37] font-medium">
                          {CATEGORY_LABELS[m.category]}
                        </span>
                        {m.accepting_trainees === 1 && (
                          <span className="text-[11px] text-emerald-400 shrink-0">اختبار القبول متاح</span>
                        )}
                      </div>
                      <h3 className="font-display text-base font-bold text-neutral-50 leading-snug">
                        {m.name}
                      </h3>
                    </div>
                  </div>
                  <p className="text-sm text-neutral-400 leading-relaxed">{m.description}</p>
                </div>

                <div className="pt-3 border-t border-[#2D1F45]/80 flex items-center justify-between text-xs">
                  <span className="text-neutral-400">{m.leader_title}</span>
                  <span className="font-semibold text-neutral-200">
                    {m.leader_name?.trim() || 'شاغر — بانتظار التكليف'}
                  </span>
                </div>
              </div>
            ))}
          </div>

          {/* Official Government Ranks Ladder (1 - 30) */}
          <div className="mb-14 rounded-xl border border-[#2D1F45] bg-[#0B0810] p-7 space-y-5">
            <div className="flex flex-wrap items-center justify-between gap-4 pb-4 border-b border-[#2D1F45]">
              <div>
                <p className="text-xs font-semibold text-[#D4AF37]">المرجع الموحد داخل الحكومة</p>
                <h3 className="font-display text-xl font-bold text-[#E2C26D] mt-1">
                  سلم الرتب الحكومية الرسمية (1 إلى 30)
                </h3>
              </div>
              <span className="text-xs font-mono tabular-nums text-neutral-400">
                {ranks.length} رتبة معتمدة
              </span>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5 text-xs">
              {ranks.map((r) => (
                <div
                  key={r.rank_number}
                  className="flex items-center justify-between gap-3 rounded-lg border border-[#2D1F45] bg-[#120D1A] px-3.5 py-2.5"
                >
                  <span className="font-mono tabular-nums font-bold text-[#D4AF37]">
                    {r.rank_number}
                  </span>
                  <span className="flex-1 font-medium text-neutral-100">{r.rank_name}</span>
                </div>
              ))}
            </div>
          </div>

          {/* Weekly Honor Roll of Distinguished Employees */}
          <div className="rounded-xl border border-[#6D28D9]/45 bg-[#0B0810] p-8">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-6 border-b border-[#2D1F45] mb-6">
              <div>
                <p className="text-xs font-semibold text-[#D4AF37] mb-1">التكريم الوظيفي الأسبوعي الرسمي</p>
                <h3 className="font-display text-2xl font-bold text-[#E2C26D]">
                  لوحة شرف الموظفين المميزين
                </h3>
              </div>
              <Award className="h-7 w-7 text-[#D4AF37] shrink-0" />
            </div>

            {honorRoll.length === 0 ? (
              <p className="text-sm text-neutral-400">لا توجد أسماء مدرجة حالياً في لوحة الشرف.</p>
            ) : (
              <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
                {honorRoll.map((member) => (
                  <div
                    key={member.id}
                    className="rounded-lg border border-[#2D1F45] bg-[#120D1A] p-5 flex items-start gap-4"
                  >
                    <div className="flex h-12 w-12 shrink-0 flex-col items-center justify-center rounded-lg border border-[#D4AF37]/40 bg-[#060508] font-mono tabular-nums text-[#D4AF37]">
                      <span className="text-sm font-bold">{member.rank_level}</span>
                      <span className="text-[10px] text-neutral-400">رتبة</span>
                    </div>
                    <div className="space-y-1.5 min-w-0 flex-1">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <h4 className="font-display text-base font-bold text-neutral-50">
                          {member.full_name}
                        </h4>
                        <span className="text-xs font-semibold text-[#D4AF37]">
                          وسام {member.badge_tier || 'مميز'} · {member.service_hours || 0} ساعة خدمة
                        </span>
                      </div>
                      <p className="text-xs text-neutral-200">
                        الرتبة: {resolveRankName(member.rank_level, ranks, member.rank_name)} ({member.rank_level})
                      </p>
                      <p className="text-xs text-[#D4AF37]">
                        المنصب: {member.title}
                        {member.ministry_name ? ` · ${member.ministry_name}` : ''}
                      </p>
                      {member.honor_citation && (
                        <p className="text-xs text-neutral-300 leading-relaxed pt-1">
                          {member.honor_citation}
                        </p>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      </section>

      {/* Section 5: Merchant & Popular Market Space */}
      <MarketSpace authUser={authUser} />

      {/* Section 6: Citizen Suggestions, Complaints & Ombudsman Grievances */}
      <section id="suggestions" className="py-16 bg-[#0B0810]">
        <div className="mx-auto max-w-[1280px] px-6">
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-10 items-start">
            <div className="lg:col-span-5 space-y-4">
              <div className="flex items-center gap-3">
                <Shield className="h-5 w-5 text-[#D4AF37]" />
                <p className="text-xs font-semibold text-[#D4AF37]">نظام التوجيه الذكي والوساطة</p>
              </div>
              <h2 className="font-display text-2xl sm:text-3xl font-bold text-[#E2C26D]">
                بوابة المقترحات والتظلمات والشكاوى
              </h2>
              <p className="text-sm text-neutral-300 leading-relaxed">
                يُوجَّه كل طلب تلقائياً حسب تصنيفه ومجاله إلى الجهة الحكومية المختصة أو مؤسسة
                وسيط المملكة، مع دعم التقديم باسم مستعار في التظلمات الحساسة بحيث تبقى الهوية
                الحقيقية محجوبة ولا يطّلع عليها إلا مؤسسة وسيط المملكة والجهة الرقابية المخولة.
              </p>

              <div className="pt-4 space-y-2.5 border-t border-[#2D1F45] text-xs text-neutral-400">
                <p>· طلبات التظلم والوساطة تُحال مباشرة إلى مؤسسة وسيط المملكة.</p>
                <p>· المقترحات تُوجَّه تلقائياً حسب الموضوع (ثقافي / اقتصادي / تشريعي / أمني).</p>
                <p>· الشكاوى تُحال مباشرة إلى الوزارة أو الهيئة الحكومية المعنية أو وسيط المملكة.</p>
              </div>

              {customRequestTypes.length > 0 && (
                <div className="rounded-lg border border-[#2D1F45] bg-[#120D1A] p-4 space-y-2 text-xs">
                  <p className="font-semibold text-[#D4AF37]">تصنيفات إضافية متاحة:</p>
                  {customRequestTypes.map((ct) => (
                    <p key={ct.id} className="text-neutral-300">
                      · {ct.label} — <span className="text-neutral-400">{ct.description}</span>
                    </p>
                  ))}
                </div>
              )}
            </div>

            <div className="lg:col-span-7 rounded-xl border border-[#2D1F45] bg-[#120D1A] p-6 sm:p-8">
              <div className="grid grid-cols-2 gap-1 p-1 rounded-lg bg-[#060508] border border-[#2D1F45] mb-6">
                <button
                  type="button"
                  onClick={() => setSugTab('submit')}
                  className={`py-2 text-xs font-semibold rounded-md transition-colors cursor-pointer ${
                    sugTab === 'submit'
                      ? 'bg-[#6D28D9] text-white border border-[#D4AF37]/40'
                      : 'text-neutral-300 hover:text-neutral-100'
                  }`}
                >
                  تقديم طلب أو تظلم
                </button>
                <button
                  type="button"
                  onClick={() => setSugTab('track')}
                  className={`py-2 text-xs font-semibold rounded-md transition-colors cursor-pointer ${
                    sugTab === 'track'
                      ? 'bg-[#6D28D9] text-white border border-[#D4AF37]/40'
                      : 'text-neutral-300 hover:text-neutral-100'
                  }`}
                >
                  تتبع حالة الطلب
                </button>
              </div>

              {sugTab === 'submit' ? (
                <form onSubmit={handleSugSubmit} className="space-y-4">
                  {createdSuggestion && (
                    <div className="rounded-lg border border-emerald-500/30 bg-emerald-950/30 p-4 text-xs space-y-2">
                      <p className="font-semibold text-emerald-300">
                        تم استلام طلبك وتوجيهه تلقائياً إلى: {createdSuggestion.target_entity}
                      </p>
                      <div className="flex items-center justify-between gap-2 bg-[#060508] px-3 py-2 rounded border border-emerald-500/20">
                        <span className="font-mono text-sm font-bold text-[#D4AF37]">
                          {createdSuggestion.tracking_code}
                        </span>
                        <button
                          type="button"
                          onClick={() => handleCopy(createdSuggestion.tracking_code)}
                          className="inline-flex items-center gap-1.5 text-emerald-300 hover:text-emerald-200 cursor-pointer"
                        >
                          {copiedCode === createdSuggestion.tracking_code ? (
                            <Check className="h-3.5 w-3.5" />
                          ) : (
                            <Copy className="h-3.5 w-3.5" />
                          )}
                          <span>نسخ الرقم</span>
                        </button>
                      </div>
                    </div>
                  )}

                  {sugError && (
                    <p className="rounded-lg border border-red-500/30 bg-red-950/30 px-3 py-2 text-xs text-red-300">
                      {sugError}
                    </p>
                  )}

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                    <div>
                      <label className="block text-xs text-neutral-300 mb-1">نوع الطلب</label>
                      <select
                        value={sugForm.type}
                        onChange={(e) =>
                          setSugForm({
                            ...sugForm,
                            type: e.target.value as 'suggestion' | 'grievance' | 'complaint',
                          })
                        }
                        className="w-full rounded-lg border border-[#2D1F45] bg-[#060508] px-3 py-2 text-xs text-neutral-100 focus:border-[#7C3AED] focus:outline-none"
                      >
                        <option value="grievance">طلب وساطة / تظلم (إلى وسيط المملكة)</option>
                        <option value="suggestion">مقترح تطويري (توجيه تلقائي)</option>
                        <option value="complaint">شكوى ضد جهة حكومية</option>
                      </select>
                    </div>

                    {sugForm.type === 'suggestion' ? (
                      <div>
                        <label className="block text-xs text-neutral-300 mb-1">المجال (للتوجيه الذكي)</label>
                        <select
                          value={sugForm.topic}
                          onChange={(e) => setSugForm({ ...sugForm, topic: e.target.value })}
                          className="w-full rounded-lg border border-[#2D1F45] bg-[#060508] px-3 py-2 text-xs text-neutral-100 focus:border-[#7C3AED] focus:outline-none"
                        >
                          <option value="إداري عام">إداري عام (رئاسة الحكومة)</option>
                          <option value="ثقافي">ثقافي وجمعيات (وزارة الثقافة)</option>
                          <option value="اقتصادي">اقتصادي والأسعار (وزارة المالية)</option>
                          <option value="تشريعي">تشريعي وحقوقي (وسيط المملكة)</option>
                          <option value="أمني">أمني ومجتمعي (وزارة الداخلية)</option>
                        </select>
                      </div>
                    ) : (
                      <div>
                        <label className="block text-xs text-neutral-300 mb-1">الجهة المعنية</label>
                        <select
                          value={sugForm.target_entity}
                          onChange={(e) =>
                            setSugForm({ ...sugForm, target_entity: e.target.value })
                          }
                          className="w-full rounded-lg border border-[#2D1F45] bg-[#060508] px-3 py-2 text-xs text-neutral-100 focus:border-[#7C3AED] focus:outline-none"
                        >
                          <option value="مؤسسة وسيط المملكة">مؤسسة وسيط المملكة</option>
                          {ministries.map((m) => (
                            <option key={m.id} value={m.name}>
                              {m.name}
                            </option>
                          ))}
                        </select>
                      </div>
                    )}
                  </div>

                  {/* Anonymous / Pseudonym option */}
                  <div className="rounded-lg border border-[#2D1F45] bg-[#060508] p-3.5 space-y-3 text-xs">
                    <label className="flex items-center gap-2 text-neutral-200 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={sugForm.is_anonymous}
                        onChange={(e) =>
                          setSugForm({ ...sugForm, is_anonymous: e.target.checked })
                        }
                        className="accent-[#7C3AED]"
                      />
                      <span>
                        إرسال بتظلم سري / اسم مستعار (الهوية الحقيقية محجوبة عن الموظفين العاديين)
                      </span>
                    </label>
                    {sugForm.is_anonymous && (
                      <input
                        type="text"
                        value={sugForm.pseudonym}
                        onChange={(e) => setSugForm({ ...sugForm, pseudonym: e.target.value })}
                        placeholder="الاسم المستعار الظاهر بالملف"
                        className="w-full rounded-lg border border-[#2D1F45] bg-[#120D1A] px-3 py-2 text-xs text-neutral-100"
                      />
                    )}
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                    <div>
                      <label className="block text-xs text-neutral-300 mb-1">
                        الاسم داخل اللعبة {sugForm.is_anonymous ? '(اختياري)' : ''}
                      </label>
                      <input
                        type="text"
                        required={!sugForm.is_anonymous}
                        value={sugForm.citizen_name}
                        onChange={(e) =>
                          setSugForm({ ...sugForm, citizen_name: e.target.value })
                        }
                        placeholder="الاسم الكامل"
                        className="w-full rounded-lg border border-[#2D1F45] bg-[#060508] px-3 py-2 text-xs text-neutral-100 focus:border-[#7C3AED] focus:outline-none"
                      />
                    </div>
                    <div>
                      <label className="block text-xs text-neutral-300 mb-1">
                        رقم الهوية (Game ID) {sugForm.is_anonymous ? '(اختياري)' : ''}
                      </label>
                      <input
                        type="text"
                        required={!sugForm.is_anonymous}
                        value={sugForm.citizen_game_id}
                        onChange={(e) =>
                          setSugForm({ ...sugForm, citizen_game_id: e.target.value })
                        }
                        placeholder="أدخل رقم الهوية"
                        className="w-full rounded-lg border border-[#2D1F45] bg-[#060508] px-3 py-2 text-xs font-mono text-neutral-100 focus:border-[#7C3AED] focus:outline-none"
                      />
                    </div>
                  </div>

                  <div>
                    <label className="block text-xs text-neutral-300 mb-1">عنوان الموضوع</label>
                    <input
                      type="text"
                      required
                      value={sugForm.subject}
                      onChange={(e) => setSugForm({ ...sugForm, subject: e.target.value })}
                      placeholder="ملخص موجز للطلب"
                      className="w-full rounded-lg border border-[#2D1F45] bg-[#060508] px-3 py-2 text-xs text-neutral-100 focus:border-[#7C3AED] focus:outline-none"
                    />
                  </div>

                  <div>
                    <label className="block text-xs text-neutral-300 mb-1">التفاصيل والوقائع</label>
                    <textarea
                      required
                      rows={4}
                      value={sugForm.details}
                      onChange={(e) => setSugForm({ ...sugForm, details: e.target.value })}
                      placeholder="اشرح تفاصيل المقترح أو التظلم بوضوح..."
                      className="w-full rounded-lg border border-[#2D1F45] bg-[#060508] px-3 py-2 text-xs text-neutral-100 focus:border-[#7C3AED] focus:outline-none"
                    />
                  </div>

                  <button
                    type="submit"
                    disabled={sugSubmitting}
                    className="inline-flex items-center justify-center gap-2 w-full py-2.5 text-xs font-bold text-white bg-[#6D28D9] hover:bg-[#7C3AED] border border-[#D4AF37]/45 rounded-lg transition-colors disabled:opacity-60 cursor-pointer"
                  >
                    <MessageSquare className="h-4 w-4 text-[#E2C26D]" />
                    <span>{sugSubmitting ? 'جاري الإرسال...' : 'إرسال الطلب وإصدار رقم التتبع'}</span>
                  </button>
                </form>
              ) : (
                <div className="space-y-4">
                  <div className="flex gap-2">
                    <input
                      type="text"
                      value={sugTrackCode}
                      onChange={(e) => setSugTrackCode(e.target.value)}
                      placeholder="أدخل رقم التتبع"
                      className="flex-1 rounded-lg border border-[#2D1F45] bg-[#060508] px-3 py-2 text-xs font-mono text-neutral-100 focus:border-[#7C3AED] focus:outline-none"
                    />
                    <button
                      type="button"
                      onClick={handleTrackSuggestion}
                      disabled={sugTrackLoading}
                      className="px-5 py-2 text-xs font-bold text-white bg-[#6D28D9] hover:bg-[#7C3AED] border border-[#D4AF37]/40 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                    >
                      استعلام
                    </button>
                  </div>

                  {sugTrackError && (
                    <p className="rounded-lg border border-red-500/30 bg-red-950/30 px-3 py-2 text-xs text-red-300">
                      {sugTrackError}
                    </p>
                  )}

                  {sugTrackResult && (
                    <div className="rounded-lg border border-[#2D1F45] bg-[#060508] p-5 space-y-3 text-xs">
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-display text-sm font-bold text-neutral-100">
                          {sugTrackResult.subject}
                        </span>
                        <span className="font-mono text-[#D4AF37]">{sugTrackResult.tracking_code}</span>
                      </div>
                      <div className="flex flex-wrap gap-2 text-neutral-400">
                        <span>
                          {sugTrackResult.type === 'grievance'
                            ? 'طلب وساطة / تظلم'
                            : sugTrackResult.type === 'complaint'
                            ? 'شكوى'
                            : 'مقترح'}
                        </span>
                        <span aria-hidden="true">·</span>
                        <span>{sugTrackResult.target_entity}</span>
                        <span aria-hidden="true">·</span>
                        <span className="text-emerald-300 font-semibold">
                          {SUGGESTION_STATUS_LABELS[sugTrackResult.status] || sugTrackResult.status}
                        </span>
                      </div>
                      <p className="text-neutral-300 leading-relaxed">{sugTrackResult.details}</p>
                      <div className="pt-3 border-t border-[#2D1F45]">
                        <p className="text-neutral-400 mb-1">الرد الرسمي:</p>
                        <p className="text-neutral-100 leading-relaxed">
                          {sugTrackResult.official_response ||
                            'لم يصدر رد رسمي بعد؛ الطلب قيد المتابعة من الجهة المختصة.'}
                        </p>
                      </div>
                    </div>
                  )}
                </div>
              )}
            </div>
          </div>
        </div>
      </section>

      {/* Footer */}
      <footer className="border-t border-[#2D1F45] bg-[#060508] py-8">
        <div className="mx-auto max-w-[1280px] px-6 flex flex-col sm:flex-row items-center justify-between gap-4 text-xs text-neutral-400">
          <p>
            البوابة الرقمية الرسمية لحكومة RP GRAND KSA1 · قائد منظمة الحكومة: جلالة الملك Moutaki TOPO
          </p>
          <div className="flex flex-wrap items-center gap-6">
            <a href="#decrees" className="hover:text-[#E2C26D] transition-colors">
              القرارات والمراسيم
            </a>
            <a href="#legislation" className="hover:text-[#E2C26D] transition-colors">
              المكتبة التشريعية
            </a>
            <a href="#market" className="hover:text-[#E2C26D] transition-colors">
              السوق والأسعار
            </a>
            <button
              type="button"
              onClick={onOpenAuth}
              className="text-[#D4AF37] hover:text-[#E2C26D] transition-colors cursor-pointer"
            >
              الدخول الحكومي
            </button>
          </div>
        </div>
      </footer>

      {/* Decree Reader Modal */}
      {selectedDecree && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-4"
          onClick={() => setSelectedDecree(null)}
        >
          <div
            className="w-full max-w-2xl rounded-xl border border-[#6D28D9]/50 bg-[#120D1A] p-6 sm:p-8 space-y-4 max-h-[85vh] overflow-y-auto"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start justify-between gap-4 pb-4 border-b border-[#2D1F45]">
              <div className="space-y-1.5">
                <div className="flex flex-wrap items-center gap-2 text-xs text-neutral-400">
                  <span className="font-mono text-[#D4AF37]">{selectedDecree.decree_number}</span>
                  <span aria-hidden="true">·</span>
                  <span>{selectedDecree.category}</span>
                  <span aria-hidden="true">·</span>
                  <span>{selectedDecree.issuing_authority}</span>
                  <span aria-hidden="true">·</span>
                  <span className="tabular-nums">{formatDateAr(selectedDecree.published_at)}</span>
                </div>
                <h3 className="font-display text-xl font-bold text-[#E2C26D]">
                  {selectedDecree.title}
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setSelectedDecree(null)}
                className="rounded-lg p-1.5 text-neutral-400 hover:bg-[#1A1128] hover:text-neutral-100 cursor-pointer"
                aria-label="إغلاق"
              >
                <X className="h-5 w-5" />
              </button>
            </div>
            <p className="text-sm text-neutral-200 leading-loose whitespace-pre-line">
              {selectedDecree.content}
            </p>
            <div className="pt-4 border-t border-[#2D1F45] flex justify-end">
              <ExportMenu
                label="تصدير القرار الرسمي"
                payload={{
                  docType: `قرار حكومي — ${selectedDecree.category}`,
                  subjectName: selectedDecree.title,
                  docNumber: selectedDecree.decree_number,
                  title: selectedDecree.title,
                  issuedBy: selectedDecree.issuing_authority,
                  dateLabel: formatDateAr(selectedDecree.published_at),
                  fields: [
                    { label: 'التصنيف', value: selectedDecree.category },
                    { label: 'جهة الإصدار', value: selectedDecree.issuing_authority },
                    { label: 'السريان', value: selectedDecree.is_valid === 0 ? 'ملغى' : 'ساري ومعتمد' },
                  ],
                  bodyText: `${selectedDecree.summary}\n\n${selectedDecree.content}`,
                }}
              />
            </div>
          </div>
        </div>
      )}

      {/* Law Reader Modal */}
      {selectedLaw && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-4"
          onClick={() => setSelectedLaw(null)}
        >
          <div
            className="w-full max-w-3xl rounded-xl border border-[#6D28D9]/50 bg-[#120D1A] p-6 sm:p-8 space-y-5 max-h-[85vh] overflow-y-auto"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start justify-between gap-4 pb-4 border-b border-[#2D1F45]">
              <div className="space-y-1.5">
                <div className="flex flex-wrap items-center gap-2 text-xs text-neutral-400">
                  <span className="font-mono text-[#D4AF37]">{selectedLaw.code_number}</span>
                  <span aria-hidden="true">·</span>
                  <span>{selectedLaw.category}</span>
                  <span aria-hidden="true">·</span>
                  <span>الإصدار {selectedLaw.version}</span>
                  <span aria-hidden="true">·</span>
                  <span className="tabular-nums">{formatDateAr(selectedLaw.published_at)}</span>
                </div>
                <h3 className="font-display text-xl font-bold text-[#E2C26D]">{selectedLaw.title}</h3>
              </div>
              <button
                type="button"
                onClick={() => setSelectedLaw(null)}
                className="rounded-lg p-1.5 text-neutral-400 hover:bg-[#1A1128] hover:text-neutral-100 cursor-pointer"
                aria-label="إغلاق"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <div className="text-sm text-neutral-200 leading-loose whitespace-pre-line max-w-prose">
              {selectedLaw.content || selectedLaw.summary}
            </div>

            <div className="pt-4 border-t border-[#2D1F45] flex flex-wrap items-center justify-end gap-3">
              {selectedLaw.has_pdf && (
                <a
                  href={`/api/public/laws/${selectedLaw.id}/pdf`}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-2 px-4 py-2 text-xs font-bold text-white bg-[#6D28D9] hover:bg-[#7C3AED] border border-[#D4AF37]/45 rounded-lg"
                >
                  <FileDown className="h-4 w-4 text-[#E2C26D]" />
                  <span>فتح / تحميل ملف PDF الرسمي</span>
                </a>
              )}
              <ExportMenu
                label="تصدير الوثيقة المحمية"
                payload={{
                  docType: 'تشريع حكومي معتمد',
                  subjectName: selectedLaw.title,
                  docNumber: selectedLaw.code_number,
                  title: selectedLaw.title,
                  issuedBy: 'المكتبة التشريعية — حكومة RP GRAND KSA1',
                  dateLabel: formatDateAr(selectedLaw.published_at),
                  fields: [
                    { label: 'التصنيف', value: selectedLaw.category },
                    { label: 'الإصدار', value: selectedLaw.version },
                    { label: 'المرحلة', value: selectedLaw.review_stage || 'مصادق عليه' },
                  ],
                  bodyText: `${selectedLaw.summary}\n\n${selectedLaw.content}`,
                }}
              />
            </div>
          </div>
        </div>
      )}
    </main>
  );
}
