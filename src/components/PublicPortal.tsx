import { useEffect, useState, type FormEvent } from 'react';
import {
  ArrowLeft,
  Award,
  BookOpen,
  Building2,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Clock,
  Copy,
  Crown,
  FileDown,
  FileText,
  HeartPulse,
  HelpCircle,
  Landmark,
  Megaphone,
  MessageSquare,
  Pin,
  Radio,
  Scale,
  Search,
  Shield,
  ShieldAlert,
  ShieldCheck,
  Siren,
  TrendingUp,
  Users,
  Vote,
  X,
} from 'lucide-react';
import { apiRequest } from '../api.ts';
import {
  type AdminAnnouncement,
  APPROVED_CENSUS_ORGANIZATIONS,
  type Association,
  type AuthUser,
  type CitizenDocumentRequest,
  type CustomRequestType,
  type Decree,
  type FamilyParty,
  type GovRank,
  type HonorMember,
  type Law,
  type MarketProduct,
  type Ministry,
  OFFICIAL_LAW_CATEGORIES,
  type Suggestion,
  formatDateAr,
  isEnglishFullName,
  isValidNumericGameId,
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
  initialCensusCount?: number;
  onOpenAuth: () => void;
}

const ASSOCIATION_STATUS_LABELS: Record<Association['status'], string> = {
  pending_pm: 'بانتظار مراجعة رئيس الحكومة (المرحلة 1)',
  pending: 'قيد المراجعة الأولية',
  legal_review: 'في المراجعة القانونية لدى مؤسسة وسيط المملكة والحكامة الإدارية (المرحلة 2)',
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

export interface GovOrgDisplay {
  id: string;
  name: string;
  leaderTitle: string;
  leaderName: string;
  deputyTitle: string;
  deputyName: string;
  category: string;
  iconType: 'cabinet' | 'army' | 'fbi' | 'police' | 'health' | 'press';
  hasLeader: boolean;
}

export function getKingTermCountdown() {
  const endDate = new Date('2026-12-27T00:00:00');
  const now = new Date();
  const diffMs = endDate.getTime() - now.getTime();
  const remainingDays = Math.max(0, Math.ceil(diffMs / (1000 * 60 * 60 * 24)));
  return {
    start: '27/11/2026',
    durationDays: 30,
    end: '27/12/2026',
    remainingDays,
  };
}

export const GOV_ORGANIZATIONS_LIST: GovOrgDisplay[] = [
  {
    id: 'gov-cabinet',
    name: 'الحكومة - السلطة التشريعية',
    leaderTitle: 'رئيس الحكومة',
    leaderName: 'MarcoVito AQ',
    deputyTitle: 'نائب رئيس الحكومة',
    deputyName: 'Logia Moon',
    category: 'السلطة التشريعية',
    iconType: 'cabinet',
    hasLeader: true,
  },
  {
    id: 'royal-army',
    name: 'القوات المسلحة الملكية - الجيش',
    leaderTitle: 'القائد',
    leaderName: 'لا يوجد قائد بعد',
    deputyTitle: 'النائب',
    deputyName: 'لا يوجد نائب بعد',
    category: 'القيادة العسكرية والأمنية',
    iconType: 'army',
    hasLeader: false,
  },
  {
    id: 'fbi',
    name: 'مكتب التحقيقات الفيدرالي - FBI',
    leaderTitle: 'القائد',
    leaderName: 'لا يوجد قائد بعد',
    deputyTitle: 'النائب',
    deputyName: 'لا يوجد نائب بعد',
    category: 'المباحث الفيدرالية',
    iconType: 'fbi',
    hasLeader: false,
  },
  {
    id: 'police',
    name: 'الشرطة',
    leaderTitle: 'القائد',
    leaderName: 'لا يوجد قائد بعد',
    deputyTitle: 'النائب',
    deputyName: 'لا يوجد نائب بعد',
    category: 'الأمن العام والشرطة',
    iconType: 'police',
    hasLeader: false,
  },
  {
    id: 'health',
    name: 'الصحة - المستشفى المركزي',
    leaderTitle: 'القائد',
    leaderName: 'لا يوجد قائد بعد',
    deputyTitle: 'النائب',
    deputyName: 'لا يوجد نائب بعد',
    category: 'الخدمات الصحية والطبية',
    iconType: 'health',
    hasLeader: false,
  },
  {
    id: 'press',
    name: 'منظمة الإعلام - الصحافة',
    leaderTitle: 'القائد',
    leaderName: 'لا يوجد قائد بعد',
    deputyTitle: 'النائب',
    deputyName: 'لا يوجد نائب بعد',
    category: 'التواصل والإعلام الرسمي',
    iconType: 'press',
    hasLeader: false,
  },
];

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
  initialCensusCount = 0,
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

  // Ministries filter & Gov Directory toggle inside الحكومة card
  const [ministryFilter, setMinistryFilter] = useState<'all' | Ministry['category']>('all');
  const [showGovDirectory, setShowGovDirectory] = useState(false);

  // Suggestions & Grievances state
  const [sugTab, setSugTab] = useState<'submit' | 'track'>('submit');
  const [sugForm, setSugForm] = useState({
    type: 'complaint' as 'suggestion' | 'grievance' | 'complaint',
    topic: 'أمني',
    citizen_name: '',
    citizen_game_id: '',
    is_anonymous: false,
    pseudonym: '',
    target_entity: 'الشرطة - جهاز الأمن والتحقيق',
    police_forward_target: 'بانتظار قرار وتدقيق جهاز الشرطة',
    subject: '',
    details: '',
  });
  const [sugSubmitting, setSugSubmitting] = useState(false);
  const [sugError, setSugError] = useState('');
  const [createdSuggestion, setCreatedSuggestion] = useState<Suggestion | null>(null);

  // Citizen Space Tab & Real DB-backed Census / Laws / Docs / Prices state
  const [citizenTab, setCitizenTab] = useState<'census' | 'laws' | 'docs' | 'prices' | 'vote'>('census');
  const [liveCensusCount, setLiveCensusCount] = useState<number>(initialCensusCount);
  const [censusSubmitting, setCensusSubmitting] = useState(false);
  const [censusError, setCensusError] = useState('');
  const [censusSubmitted, setCensusSubmitted] = useState(false);
  const [censusForm, setCensusForm] = useState({
    fullName: '',
    gameId: '',
    age: '22',
    isOrgMember: 'لا' as 'نعم' | 'لا',
    affiliationType: 'مدني مستقل' as 'حكومي' | 'إجرامي' | 'مدني مستقل',
    organizationName: 'بدون منظمة / مستقل',
    occupation: '',
  });
  const [citizenLawSearch, setCitizenLawSearch] = useState('');
  const [docForm, setDocForm] = useState({
    citizen_name: '',
    citizen_game_id: '',
    document_type: 'بطاقة هوية وطنية',
    details: '',
  });
  const [docSubmitting, setDocSubmitting] = useState(false);
  const [docError, setDocError] = useState('');
  const [createdDocReq, setCreatedDocReq] = useState<CitizenDocumentRequest | null>(null);
  const [docTrackCode, setDocTrackCode] = useState('');
  const [docTrackResult, setDocTrackResult] = useState<CitizenDocumentRequest | null>(null);
  const [docTrackError, setDocTrackError] = useState('');
  const [docTrackLoading, setDocTrackLoading] = useState(false);

  const [marketProducts, setMarketProducts] = useState<MarketProduct[]>([]);
  const [priceDate, setPriceDate] = useState<string>('');
  const [marketLoading, setMarketLoading] = useState(true);
  const [midnightTick, setMidnightTick] = useState(0);
  const kingCountdown = getKingTermCountdown();
  void midnightTick;

  useEffect(() => {
    setLiveCensusCount(initialCensusCount);
  }, [initialCensusCount]);

  useEffect(() => {
    const scheduleNextMidnight = () => {
      const now = new Date();
      const nextMidnight = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1, 0, 0, 2);
      const delay = Math.max(1000, nextMidnight.getTime() - now.getTime());
      return window.setTimeout(() => {
        setMidnightTick((t) => t + 1);
      }, delay);
    };
    const timer = scheduleNextMidnight();
    return () => window.clearTimeout(timer);
  }, [midnightTick]);

  const [familyParties, setFamilyParties] = useState<FamilyParty[]>([]);
  const [partySubTab, setPartySubTab] = useState<'list' | 'apply' | 'track'>('list');
  const [partyForm, setPartyForm] = useState({
    is_family_head: false,
    family_name: '',
    party_name: '',
    leader_name: '',
    leader_game_id: '',
    member_count: 5,
    program: '',
    logo_url: '',
  });
  const [partySubmitting, setPartySubmitting] = useState(false);
  const [partyError, setPartyError] = useState('');
  const [partyNotice, setPartyNotice] = useState('');
  const [createdParty, setCreatedParty] = useState<FamilyParty | null>(null);

  const [partyTrackCode, setPartyTrackCode] = useState('');
  const [partyTrackResult, setPartyTrackResult] = useState<FamilyParty | null>(null);
  const [partyTrackError, setPartyTrackError] = useState('');
  const [partyTrackLoading, setPartyTrackLoading] = useState(false);

  const [editPartyForm, setEditPartyForm] = useState({
    is_family_head: true,
    family_name: '',
    party_name: '',
    leader_name: '',
    leader_game_id: '',
    member_count: 5,
    program: '',
    logo_url: '',
  });
  const [partyEditing, setPartyEditing] = useState(false);

  useEffect(() => {
    let active = true;
    Promise.all([
      apiRequest<{ count: number }>('/api/public/census').catch(() => null),
      apiRequest<{ products: MarketProduct[]; priceDate?: string }>('/api/public/market').catch(() => null),
      apiRequest<{ parties: FamilyParty[] }>('/api/public/family-parties').catch(() => null),
    ]).then(([cRes, mRes, pRes]) => {
      if (!active) return;
      if (cRes && typeof cRes.count === 'number') {
        setLiveCensusCount(cRes.count);
      }
      if (mRes && Array.isArray(mRes.products)) {
        setMarketProducts(mRes.products);
        setPriceDate(mRes.priceDate || '');
      }
      if (pRes && Array.isArray(pRes.parties)) {
        setFamilyParties(pRes.parties);
      }
      setMarketLoading(false);
    });
    return () => {
      active = false;
    };
  }, []);

  const handlePartySubmit = async (e: FormEvent) => {
    e.preventDefault();
    setPartyError('');
    setPartyNotice('');
    if (!partyForm.is_family_head) {
      setPartyError('تأسيس حزب باسم العائلة محصور برئيس / قائد / صاحب العائلة فقط.');
      return;
    }
    if (!isEnglishFullName(partyForm.leader_name)) {
      setPartyError('يجب كتابة اسم رئيس العائلة بالإنجليزية فقط (مثل: MarcoVito AQ).');
      return;
    }
    if (!isValidNumericGameId(partyForm.leader_game_id)) {
      setPartyError('رقم الهوية (Game ID) يجب أن يكون رقماً صحيحاً فقط.');
      return;
    }
    if (partyForm.member_count < 5) {
      setPartyError('الحد الأدنى لعدد أعضاء العائلة لتأسيس حزب هو 5 أعضاء.');
      return;
    }
    setPartySubmitting(true);
    try {
      const res = await apiRequest<{ party: FamilyParty }>('/api/public/family-parties', {
        method: 'POST',
        body: JSON.stringify(partyForm),
      });
      setCreatedParty(res.party);
      setPartyForm({
        is_family_head: false,
        family_name: '',
        party_name: '',
        leader_name: '',
        leader_game_id: '',
        member_count: 5,
        program: '',
        logo_url: '',
      });
      const refetch = await apiRequest<{ parties: FamilyParty[] }>('/api/public/family-parties').catch(() => null);
      if (refetch && Array.isArray(refetch.parties)) setFamilyParties(refetch.parties);
    } catch (err) {
      setPartyError(err instanceof Error ? err.message : 'تعذر إرسال طلب تأسيس الحزب.');
    } finally {
      setPartySubmitting(false);
    }
  };

  const handleTrackParty = async () => {
    const code = partyTrackCode.trim();
    if (!code) return;
    setPartyTrackError('');
    setPartyTrackLoading(true);
    try {
      const res = await apiRequest<{ party: FamilyParty }>(
        `/api/public/family-parties/track?code=${encodeURIComponent(code)}`
      );
      setPartyTrackResult(res.party);
      if (res.party) {
        setEditPartyForm({
          is_family_head: Boolean(res.party.is_family_head ?? 1),
          family_name: res.party.family_name,
          party_name: res.party.party_name,
          leader_name: res.party.leader_name,
          leader_game_id: res.party.leader_game_id || '',
          member_count: res.party.member_count,
          program: res.party.program,
          logo_url: res.party.logo_url || '',
        });
      }
    } catch (err) {
      setPartyTrackResult(null);
      setPartyTrackError(err instanceof Error ? err.message : 'لم يتم العثور على طلب الحزب.');
    } finally {
      setPartyTrackLoading(false);
    }
  };

  const handleUpdateParty = async (id: number) => {
    setPartyTrackError('');
    setPartyEditing(true);
    try {
      const res = await apiRequest<{ party: FamilyParty }>(`/api/public/family-parties/${id}`, {
        method: 'PUT',
        body: JSON.stringify({
          ...editPartyForm,
          tracking_code: partyTrackResult?.tracking_code,
          leader_game_id: editPartyForm.leader_game_id,
        }),
      });
      setPartyTrackResult(res.party);
      setPartyNotice('تم تعديل طلب الحزب وإعادة إرساله لمراجعة الملك بنجاح.');
    } catch (err) {
      setPartyTrackError(err instanceof Error ? err.message : 'تعذر تعديل الطلب.');
    } finally {
      setPartyEditing(false);
    }
  };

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
        type: 'complaint',
        topic: 'أمني',
        citizen_name: '',
        citizen_game_id: '',
        is_anonymous: false,
        pseudonym: '',
        target_entity: 'الشرطة - جهاز الأمن والتحقيق',
        police_forward_target: 'بانتظار قرار وتدقيق جهاز الشرطة',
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
                      alt="RP GRAND KSA1"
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
                      <p className="text-xs font-semibold text-neutral-100">مؤسسة وسيط المملكة والحكامة الإدارية</p>
                      <p className="text-xs text-neutral-400">الوساطة الإدارية وحماية الحقوق</p>
                    </div>
                  </div>
                </div>

                {/* Royal Diwan (King Moutaki TOPO + Term Countdown) & Advisor Diwan Display Cards */}
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5 select-none">
                  {/* Royal Diwan Card */}
                  <div className="rounded-xl border border-[#6D28D9]/50 bg-[#120D1A] p-4 flex flex-col justify-between gap-3">
                    <div className="flex items-center gap-3">
                      <div className="flex h-10 w-10 items-center justify-center rounded-lg bg-[#6D28D9]/30 border border-[#D4AF37]/50 text-[#E2C26D] shrink-0">
                        <Crown className="h-5 w-5" />
                      </div>
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-[10px] font-bold text-[#D4AF37] bg-[#060508] px-2 py-0.5 rounded border border-[#2D1F45]">
                            الديوان الملكي
                          </span>
                          <span className="text-[10px] font-bold text-emerald-300 bg-emerald-950/50 px-2 py-0.5 rounded border border-emerald-500/30">
                            الولاية الثانية
                          </span>
                        </div>
                        <p className="font-display text-sm font-extrabold text-neutral-50 mt-1 truncate">
                          <span className="text-neutral-400 font-semibold">ملك الدولة: </span>
                          <span>Moutaki TOPO</span>
                        </p>
                        <p className="text-[10px] text-[#E2C26D] mt-0.5">
                          شعار الولاية: عهد الإنجاز وصناعة المستقبل
                        </p>
                      </div>
                    </div>

                    {/* King Term Countdown */}
                    <div className="rounded-lg border border-[#2D1F45] bg-[#060508]/90 p-2.5 space-y-1 text-xs">
                      <div className="flex items-center justify-between text-[11px]">
                        <span className="inline-flex items-center gap-1 text-[#D4AF37]">
                          <Clock className="h-3 w-3" />
                          <span>الولاية الثانية (30 يوماً)</span>
                        </span>
                        <span className="font-mono text-emerald-400 font-bold">
                          متبقي: {kingCountdown.remainingDays} يوم
                        </span>
                      </div>
                      <div className="flex items-center justify-between text-[10px] font-mono text-neutral-400 border-t border-[#2D1F45]/60 pt-1">
                        <span>البداية: 27/11/2026</span>
                        <span>النهاية: 27/12/2026</span>
                      </div>
                      <p className="text-[9px] text-neutral-500 text-center">
                        * يتحدث العداد تلقائياً عند الساعة 12 منتصف الليل
                      </p>
                    </div>
                  </div>

                  {/* Advisor Diwan Card */}
                  <div className="rounded-xl border border-[#6D28D9]/50 bg-[#120D1A] p-4 flex flex-col justify-between gap-3">
                    <div className="flex items-center gap-3">
                      <div className="flex h-10 w-10 items-center justify-center rounded-lg bg-[#6D28D9]/30 border border-[#D4AF37]/50 text-[#E2C26D] shrink-0">
                        <Scale className="h-5 w-5" />
                      </div>
                      <div className="min-w-0 flex-1">
                        <span className="text-[10px] font-bold text-[#D4AF37] bg-[#060508] px-2 py-0.5 rounded border border-[#2D1F45]">
                          ديوان مستشار الملك
                        </span>
                        <p className="text-xs text-neutral-300 font-semibold mt-1">المستشارون المعينون بالأمر السامي:</p>
                      </div>
                    </div>

                    <div className="rounded-lg border border-[#2D1F45] bg-[#060508]/90 p-2.5 space-y-1.5 text-xs">
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-neutral-400 shrink-0">مستشار الملك:</span>
                        <strong className="text-neutral-100 font-bold text-left" dir="ltr">
                          SaulGoodman FakhIR
                        </strong>
                      </div>
                      <div className="flex items-center justify-between gap-2 border-t border-[#2D1F45]/60 pt-1.5">
                        <span className="text-neutral-400 shrink-0">مستشار الملك:</span>
                        <strong className="text-neutral-100 font-bold text-left" dir="ltr">
                          Rifi Boss
                        </strong>
                      </div>
                    </div>
                  </div>
                </div>

                <h1 className="font-display text-3xl sm:text-4xl lg:text-5xl font-extrabold leading-[1.22] text-[#E2C26D] [text-wrap:balance]">
                  {portalBannerTitle || 'البوابة الرقمية الرسمية لحكومة RP GRAND KSA1'}
                </h1>

                <p className="text-base leading-relaxed text-neutral-300 max-w-2xl">
                  المرجع السيادي الموحد للاطلاع على المراسيم والقرارات الحكومية، التحقق من الوثائق
                  والقوانين المصادق عليها، متابعة سوق التجار وأسعار اليوم الرسمية، تقديم طلبات الجمعيات
                  المدنية والتظلمات، والدخول الآمن للوزارات والهيئات الحكومية.
                </p>
              </div>

              <div className="flex flex-wrap items-center gap-4 pt-2">
                <button
                  type="button"
                  onClick={onOpenAuth}
                  className="inline-flex items-center gap-2.5 px-6 py-3 text-sm font-bold text-white bg-[#6D28D9] hover:bg-[#7C3AED] border border-[#D4AF37]/50 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                >
                  <span>{authUser ? 'الدخول إلى لوحة التحكم' : 'بوابة دخول الحكومة'}</span>
                  <ArrowLeft className="h-4 w-4 text-[#E2C26D]" />
                </button>
                <a
                  href="#organizations"
                  className="inline-flex items-center gap-2 px-5 py-3 text-sm font-medium text-neutral-200 border border-[#2D1F45] hover:border-[#7C3AED] hover:text-[#E2C26D] rounded-lg transition-colors whitespace-nowrap shrink-0"
                >
                  منظمات وهيئات الدولة
                </a>
                <a
                  href="#citizen-space"
                  className="inline-flex items-center gap-2 px-5 py-3 text-sm font-medium text-[#E2C26D] border border-[#D4AF37]/40 hover:bg-[#6D28D9]/20 rounded-lg transition-colors whitespace-nowrap shrink-0"
                >
                  فضاء المواطن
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
                      منظومة البوابات الرسمية المعتمدة لحكومة RP GRAND KSA1 ({ministries.length} بوابات)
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

      {/* Section: Government Organizations */}
      <section id="organizations" className="border-b border-[#2D1F45] bg-[#0A0710] py-14">
        <div className="mx-auto max-w-[1280px] px-6 space-y-6">
          <div>
            <div className="flex items-center gap-2 text-xs font-semibold text-[#D4AF37] mb-1.5">
              <Shield className="h-4 w-4" />
              <span>الهيكل التنظيمي للمنظمات الرسمية</span>
            </div>
            <h2 className="font-display text-2xl sm:text-3xl font-bold text-[#E2C26D]">
              منظمات وهيئات الدولة الرسمية
            </h2>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5">
            {GOV_ORGANIZATIONS_LIST.map((org) => {
              const isGov = org.id === 'gov-cabinet';
              return (
                <div
                  key={org.id}
                  onClick={isGov ? () => setShowGovDirectory((prev) => !prev) : onOpenAuth}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' || e.key === ' ') {
                      e.preventDefault();
                      if (isGov) setShowGovDirectory((prev) => !prev);
                      else onOpenAuth();
                    }
                  }}
                  role="button"
                  tabIndex={0}
                  aria-expanded={isGov ? showGovDirectory : undefined}
                  className={`rounded-xl border bg-[#120D1A] p-5 flex flex-col justify-between gap-4 transition-colors cursor-pointer ${
                    isGov
                      ? 'border-[#D4AF37]/50 hover:border-[#E2C26D]'
                      : 'border-[#6D28D9]/40 hover:border-[#D4AF37]'
                  }`}
                >
                  <div className="space-y-3.5">
                    <div className="flex items-center gap-3 pb-3 border-b border-[#2D1F45]">
                      <div className="flex h-11 w-11 items-center justify-center rounded-lg bg-[#6D28D9]/30 border border-[#D4AF37]/40 text-[#E2C26D] shrink-0">
                        {org.iconType === 'cabinet' && <Landmark className="h-5 w-5" />}
                        {org.iconType === 'army' && <Shield className="h-5 w-5" />}
                        {org.iconType === 'fbi' && <ShieldAlert className="h-5 w-5" />}
                        {org.iconType === 'police' && <Siren className="h-5 w-5" />}
                        {org.iconType === 'health' && <HeartPulse className="h-5 w-5" />}
                        {org.iconType === 'press' && <Radio className="h-5 w-5" />}
                      </div>
                      <div>
                        <span className="text-[10px] text-[#D4AF37] font-semibold">{org.category}</span>
                        <h3 className="font-display text-base font-bold text-neutral-100">{org.name}</h3>
                      </div>
                    </div>

                    <div className="rounded-lg border border-[#2D1F45] bg-[#060508]/80 p-3 space-y-2 text-xs">
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-neutral-400">{org.leaderTitle}:</span>
                        <span
                          className={
                            org.leaderName.includes('لا يوجد')
                              ? 'text-amber-400 font-medium'
                              : 'font-bold text-neutral-100'
                          }
                        >
                          {org.leaderName}
                        </span>
                      </div>
                      <div className="flex items-center justify-between gap-2 border-t border-[#2D1F45]/60 pt-2">
                        <span className="text-neutral-400">{org.deputyTitle}:</span>
                        <span
                          className={
                            org.deputyName.includes('لا يوجد')
                              ? 'text-neutral-500 font-medium'
                              : 'font-bold text-neutral-100'
                          }
                        >
                          {org.deputyName}
                        </span>
                      </div>
                    </div>
                  </div>

                  {isGov ? (
                    <div className="pt-2.5 border-t border-[#2D1F45]/80 flex items-center justify-between text-xs text-[#E2C26D] font-semibold">
                      <span>مؤسسات ووزارات الحكومة ({ministries.length})</span>
                      {showGovDirectory ? (
                        <ChevronUp className="h-4 w-4" />
                      ) : (
                        <ChevronDown className="h-4 w-4" />
                      )}
                    </div>
                  ) : (
                    <div className="pt-2.5 border-t border-[#2D1F45]/80 flex items-center justify-between text-xs text-[#E2C26D] font-semibold">
                      <span>بوابة دخول {org.name}</span>
                      <ArrowLeft className="h-4 w-4 text-[#D4AF37]" />
                    </div>
                  )}
                </div>
              );
            })}
          </div>

          {/* Government Institutions Directory inside الحكومة card */}
          {showGovDirectory && (
            <div className="rounded-xl border border-[#D4AF37]/40 bg-[#120D1A] p-6 space-y-6">
              <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 pb-4 border-b border-[#2D1F45]">
                <div>
                  <p className="text-xs font-semibold text-[#D4AF37]">السلطة التشريعية - الحكومة</p>
                  <h3 className="font-display text-xl font-bold text-[#E2C26D] mt-0.5">
                    مؤسسات ووزارات الحكومة ({ministries.length})
                  </h3>
                </div>

                <div className="flex flex-wrap items-center gap-1 p-1 rounded-lg bg-[#060508] border border-[#2D1F45] w-fit">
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

              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5">
                {filteredMinistries.map((m) => (
                  <div
                    key={m.id}
                    className="rounded-xl border border-[#2D1F45] bg-[#060508] p-5 flex flex-col justify-between gap-4"
                  >
                    <div className="space-y-3">
                      <div className="flex items-start gap-3">
                        <div className="flex h-10 w-10 items-center justify-center rounded-lg border border-[#6D28D9]/45 bg-[#120D1A] shrink-0 mt-0.5 overflow-hidden p-1">
                          {m.icon_url?.trim() ? (
                            <img
                              src={m.icon_url.trim()}
                              alt={m.name}
                              className="h-full w-full object-contain"
                            />
                          ) : m.slug === 'parliament' ? (
                            <Vote className="h-5 w-5 text-[#D4AF37]" />
                          ) : (
                            <Building2 className="h-5 w-5 text-[#D4AF37]" />
                          )}
                        </div>
                        <div className="flex-1 space-y-1">
                          <span className="text-[11px] text-[#D4AF37] font-medium block">
                            {CATEGORY_LABELS[m.category]}
                          </span>
                          <h4 className="font-display text-base font-bold text-neutral-50 leading-snug">
                            {m.name}
                          </h4>
                        </div>
                      </div>
                      <p className="text-xs text-neutral-400 leading-relaxed">{m.description}</p>
                    </div>

                    <div className="pt-3 border-t border-[#2D1F45]/80 space-y-1.5 text-xs">
                      {m.slug === 'royal-court' ? (
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-neutral-400">ملك الدولة:</span>
                          <span className="font-semibold text-neutral-200">
                            {m.leader_name?.trim() || 'Moutaki TOPO'}
                          </span>
                        </div>
                      ) : m.slug === 'king-advisor' ? (
                        <>
                          <div className="flex items-center justify-between gap-2">
                            <span className="text-neutral-400 shrink-0">مستشار الملك:</span>
                            <span className="font-semibold text-neutral-200 text-left" dir="ltr">
                              SaulGoodman FakhIR
                            </span>
                          </div>
                          <div className="flex items-center justify-between gap-2">
                            <span className="text-neutral-400 shrink-0">مستشار الملك:</span>
                            <span className="font-semibold text-neutral-200 text-left" dir="ltr">
                              Rifi Boss
                            </span>
                          </div>
                        </>
                      ) : m.slug === 'ombudsman' ? (
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-neutral-400">وسيط المملكة:</span>
                          <span className="font-semibold text-neutral-200 text-left" dir="ltr">
                            {m.leader_name?.trim() || 'Nasser Nasfar'}
                          </span>
                        </div>
                      ) : (
                        <>
                          <div className="flex items-center justify-between gap-2">
                            <span className="text-neutral-400">{m.leader_title}:</span>
                            <span className={m.leader_name?.trim() ? 'font-semibold text-neutral-200' : 'text-amber-400'}>
                              {m.leader_name?.trim() || 'لا يوجد قائد بعد'}
                            </span>
                          </div>
                          <div className="flex items-center justify-between gap-2">
                            <span className="text-neutral-400">النائب:</span>
                            <span className={m.deputy_name?.trim() ? 'font-semibold text-neutral-200' : 'text-neutral-500'}>
                              {m.deputy_name?.trim() || 'لا يوجد نائب بعد'}
                            </span>
                          </div>
                        </>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      </section>

      {/* Section: Citizen Space */}
      <section id="citizen-space" className="border-b border-[#2D1F45] bg-[#0B0810] py-14">
        <div className="mx-auto max-w-[1280px] px-6">
          <div className="mb-8">
            <div className="flex items-center gap-2 text-xs font-semibold text-[#D4AF37] mb-1.5">
              <Users className="h-4 w-4" />
              <span>فضاء المواطن والخدمات العامة</span>
            </div>
            <h2 className="font-display text-2xl sm:text-3xl font-bold text-[#E2C26D]">
              فضاء المواطن — الاستعلام والمشاركة المدنية
            </h2>
          </div>

          <div className="rounded-xl border border-[#2D1F45] bg-[#120D1A] p-6">
            {/* 5 Citizen Tabs */}
            <div className="grid grid-cols-2 sm:grid-cols-5 gap-2 p-1 rounded-lg bg-[#060508] border border-[#2D1F45] mb-6 max-w-4xl">
              <button
                type="button"
                onClick={() => setCitizenTab('census')}
                className={`py-2 px-2 text-xs font-semibold rounded-md transition-colors cursor-pointer flex items-center justify-center gap-1.5 ${
                  citizenTab === 'census'
                    ? 'bg-[#6D28D9] text-white border border-[#D4AF37]/40'
                    : 'text-neutral-300 hover:text-neutral-100'
                }`}
              >
                <Users className="h-3.5 w-3.5 text-[#E2C26D]" />
                <span>الإحصاء السكاني</span>
              </button>
              <button
                type="button"
                onClick={() => setCitizenTab('laws')}
                className={`py-2 px-2 text-xs font-semibold rounded-md transition-colors cursor-pointer flex items-center justify-center gap-1.5 ${
                  citizenTab === 'laws'
                    ? 'bg-[#6D28D9] text-white border border-[#D4AF37]/40'
                    : 'text-neutral-300 hover:text-neutral-100'
                }`}
              >
                <BookOpen className="h-3.5 w-3.5 text-[#E2C26D]" />
                <span>عرض القوانين</span>
              </button>
              <button
                type="button"
                onClick={() => setCitizenTab('docs')}
                className={`py-2 px-2 text-xs font-semibold rounded-md transition-colors cursor-pointer flex items-center justify-center gap-1.5 ${
                  citizenTab === 'docs'
                    ? 'bg-[#6D28D9] text-white border border-[#D4AF37]/40'
                    : 'text-neutral-300 hover:text-neutral-100'
                }`}
              >
                <FileText className="h-3.5 w-3.5 text-[#E2C26D]" />
                <span>طلب الوثائق</span>
              </button>
              <button
                type="button"
                onClick={() => setCitizenTab('prices')}
                className={`py-2 px-2 text-xs font-semibold rounded-md transition-colors cursor-pointer flex items-center justify-center gap-1.5 ${
                  citizenTab === 'prices'
                    ? 'bg-[#6D28D9] text-white border border-[#D4AF37]/40'
                    : 'text-neutral-300 hover:text-neutral-100'
                }`}
              >
                <TrendingUp className="h-3.5 w-3.5 text-[#E2C26D]" />
                <span>أسعار اليوم</span>
              </button>
              <button
                type="button"
                onClick={() => setCitizenTab('vote')}
                className={`py-2 px-2 text-xs font-semibold rounded-md transition-colors cursor-pointer flex items-center justify-center gap-1.5 ${
                  citizenTab === 'vote'
                    ? 'bg-[#6D28D9] text-white border border-[#D4AF37]/40'
                    : 'text-neutral-300 hover:text-neutral-100'
                }`}
              >
                <Vote className="h-3.5 w-3.5 text-[#E2C26D]" />
                <span>التصويت</span>
              </button>
            </div>

            {/* Tab 1: Census (5 Required Fields) */}
            {citizenTab === 'census' && (
              <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-start">
                <div className="lg:col-span-5 space-y-4">
                  <div className="rounded-xl border border-[#6D28D9]/40 bg-[#060508] p-5 space-y-3">
                    <p className="text-xs text-[#D4AF37] font-semibold">نتائج الإحصاء السكاني</p>
                    {liveCensusCount === 0 ? (
                      <p className="text-sm font-semibold text-neutral-400 py-2">
                        لا توجد معلومات حاليا
                      </p>
                    ) : (
                      <p className="font-mono tabular-nums text-4xl font-extrabold text-neutral-50">
                        {liveCensusCount}{' '}
                        <span className="text-sm font-normal text-neutral-400">مواطن مسجل</span>
                      </p>
                    )}
                  </div>

                  <div className="rounded-lg border border-[#2D1F45] bg-[#060508]/80 p-4 text-xs space-y-2 text-neutral-300">
                    <p className="font-bold text-[#E2C26D]">ضوابط تسجيل الإحصاء السكاني:</p>
                    <p>1. الاسم الكامل داخل اللعبة بالإنجليزية فقط.</p>
                    <p>2. رقم الهوية (Game ID) بالأرقام الصحيحة فقط.</p>
                    <p>3. العمر داخل المدينة (15 إلى 100 سنة).</p>
                    <p>4. تحديد الانتماء (حكومي / إجرامي / مدني مستقل) واسم المنظمة المعتمدة.</p>
                  </div>
                </div>

                <div className="lg:col-span-7 rounded-xl border border-[#2D1F45] bg-[#060508] p-6 space-y-4">
                  <div className="border-b border-[#2D1F45] pb-3">
                    <h3 className="font-display text-base font-bold text-neutral-100">
                      استمارة الإحصاء السكاني الموحد
                    </h3>
                    <p className="text-xs text-neutral-400 mt-0.5">
                      سجل بياناتك في قاعدة المواطنين الرسمية لحكومة RP GRAND KSA1
                    </p>
                  </div>

                  {censusError && (
                    <p className="rounded-lg border border-red-500/30 bg-red-950/30 px-3 py-2 text-xs text-red-300">
                      {censusError}
                    </p>
                  )}

                  {censusSubmitted ? (
                    <div className="rounded-lg border border-emerald-500/30 bg-emerald-950/30 p-4 text-xs space-y-2">
                      <p className="font-bold text-emerald-300 inline-flex items-center gap-1.5">
                        <CheckCircle2 className="h-4 w-4" />
                        <span>تم تسجيل بياناتك في قاعدة المواطنين بنجاح</span>
                      </p>
                      <p className="text-neutral-300">
                        الاسم: <span dir="ltr">{censusForm.fullName}</span> · Game ID:{' '}
                        <span className="font-mono">{censusForm.gameId}</span> · العمر: {censusForm.age} ·
                        الانتماء: {censusForm.affiliationType} ({censusForm.organizationName})
                      </p>
                      <button
                        type="button"
                        onClick={() => {
                          setCensusSubmitted(false);
                          setCensusForm({
                            fullName: '',
                            gameId: '',
                            age: '22',
                            isOrgMember: 'لا',
                            affiliationType: 'مدني مستقل',
                            organizationName: 'بدون منظمة / مستقل',
                            occupation: '',
                          });
                        }}
                        className="text-xs text-emerald-400 hover:underline pt-1 cursor-pointer"
                      >
                        تسجيل مشاركة أخرى
                      </button>
                    </div>
                  ) : (
                    <form
                      onSubmit={async (e) => {
                        e.preventDefault();
                        setCensusError('');
                        setCensusSubmitting(true);
                        try {
                          const res = await apiRequest<{ ok: boolean; count: number }>('/api/public/census', {
                            method: 'POST',
                            body: JSON.stringify({
                              full_name: censusForm.fullName.trim(),
                              game_id: censusForm.gameId.trim(),
                              age: Number(censusForm.age),
                              is_org_member: censusForm.isOrgMember,
                              affiliation_type: censusForm.affiliationType,
                              organization_name:
                                censusForm.isOrgMember === 'لا'
                                  ? 'بدون منظمة / مستقل'
                                  : censusForm.organizationName,
                              occupation: censusForm.occupation.trim() || censusForm.affiliationType,
                            }),
                          });
                          setLiveCensusCount(res.count);
                          setCensusSubmitted(true);
                        } catch (err) {
                          setCensusError(err instanceof Error ? err.message : 'تعذر تسجيل المشاركة.');
                        } finally {
                          setCensusSubmitting(false);
                        }
                      }}
                      className="space-y-3.5 text-xs"
                    >
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                        <div>
                          <label className="block text-neutral-300 mb-1">1. الاسم الكامل (بالإنجليزية)</label>
                          <input
                            type="text"
                            required
                            dir="ltr"
                            value={censusForm.fullName}
                            onChange={(e) => setCensusForm({ ...censusForm, fullName: e.target.value })}
                            placeholder="e.g. Ahmad AlQahtani"
                            className="w-full rounded-lg border border-[#2D1F45] bg-[#120D1A] px-3 py-2 text-neutral-100 focus:border-[#7C3AED] focus:outline-none"
                          />
                        </div>
                        <div>
                          <label className="block text-neutral-300 mb-1">2. رقم الهوية (Game ID - أرقام فقط)</label>
                          <input
                            type="text"
                            required
                            inputMode="numeric"
                            pattern="[1-9][0-9]{1,11}"
                            value={censusForm.gameId}
                            onChange={(e) => setCensusForm({ ...censusForm, gameId: e.target.value.replace(/\s+/g, '') })}
                            placeholder="مثال: 352861"
                            className="w-full rounded-lg border border-[#2D1F45] bg-[#120D1A] px-3 py-2 font-mono text-neutral-100 focus:border-[#7C3AED] focus:outline-none"
                          />
                        </div>
                      </div>

                      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                        <div>
                          <label className="block text-neutral-300 mb-1">3. العمر (15 - 100)</label>
                          <input
                            type="number"
                            required
                            min={15}
                            max={100}
                            value={censusForm.age}
                            onChange={(e) => setCensusForm({ ...censusForm, age: e.target.value })}
                            className="w-full rounded-lg border border-[#2D1F45] bg-[#120D1A] px-3 py-2 font-mono text-neutral-100 focus:border-[#7C3AED] focus:outline-none"
                          />
                        </div>
                        <div>
                          <label className="block text-neutral-300 mb-1">4. هل أنت عضو في منظمة؟</label>
                          <select
                            value={censusForm.isOrgMember}
                            onChange={(e) => {
                              const val = e.target.value as 'نعم' | 'لا';
                              setCensusForm({
                                ...censusForm,
                                isOrgMember: val,
                                affiliationType: val === 'لا' ? 'مدني مستقل' : censusForm.affiliationType,
                                organizationName:
                                  val === 'لا' ? 'بدون منظمة / مستقل' : censusForm.organizationName,
                              });
                            }}
                            className="w-full rounded-lg border border-[#2D1F45] bg-[#120D1A] px-3 py-2 text-neutral-100 focus:border-[#7C3AED] focus:outline-none"
                          >
                            <option value="نعم">نعم</option>
                            <option value="لا">لا</option>
                          </select>
                        </div>
                        <div>
                          <label className="block text-neutral-300 mb-1">5. نوع الانتماء</label>
                          <select
                            value={censusForm.affiliationType}
                            onChange={(e) =>
                              setCensusForm({
                                ...censusForm,
                                affiliationType: e.target.value as 'حكومي' | 'إجرامي' | 'مدني مستقل',
                              })
                            }
                            className="w-full rounded-lg border border-[#2D1F45] bg-[#120D1A] px-3 py-2 text-neutral-100 focus:border-[#7C3AED] focus:outline-none"
                          >
                            <option value="حكومي">حكومي</option>
                            <option value="إجرامي">إجرامي</option>
                            <option value="مدني مستقل">مدني مستقل</option>
                          </select>
                        </div>
                      </div>

                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                        <div>
                          <label className="block text-neutral-300 mb-1">اسم المنظمة المعتمدة</label>
                          <select
                            value={
                              censusForm.isOrgMember === 'لا'
                                ? 'بدون منظمة / مستقل'
                                : censusForm.organizationName
                            }
                            disabled={censusForm.isOrgMember === 'لا'}
                            onChange={(e) => setCensusForm({ ...censusForm, organizationName: e.target.value })}
                            className="w-full rounded-lg border border-[#2D1F45] bg-[#120D1A] px-3 py-2 text-neutral-100 disabled:opacity-60 focus:border-[#7C3AED] focus:outline-none"
                          >
                            {APPROVED_CENSUS_ORGANIZATIONS.map((org) => (
                              <option key={org} value={org}>
                                {org}
                              </option>
                            ))}
                          </select>
                        </div>
                        <div>
                          <label className="block text-neutral-300 mb-1">المهنة أو النشاط (اختياري)</label>
                          <input
                            type="text"
                            value={censusForm.occupation}
                            onChange={(e) => setCensusForm({ ...censusForm, occupation: e.target.value })}
                            placeholder="مثال: تاجر / موظف / مواطن"
                            className="w-full rounded-lg border border-[#2D1F45] bg-[#120D1A] px-3 py-2 text-neutral-100 focus:border-[#7C3AED] focus:outline-none"
                          />
                        </div>
                      </div>

                      <button
                        type="submit"
                        disabled={censusSubmitting}
                        className="w-full py-2.5 text-xs font-bold text-white bg-[#6D28D9] hover:bg-[#7C3AED] border border-[#D4AF37]/45 rounded-lg transition-colors cursor-pointer disabled:opacity-60"
                      >
                        {censusSubmitting ? 'جاري التسجيل...' : 'تسجيل وتأكيد المشاركة في الإحصاء'}
                      </button>
                    </form>
                  )}
                </div>
              </div>
            )}

            {/* Tab 2: Approved Laws */}
            {citizenTab === 'laws' && (
              <div className="space-y-4">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-3 border-b border-[#2D1F45]">
                  <div>
                    <h3 className="font-display text-base font-bold text-[#E2C26D]">
                      القوانين المعتمدة والمنشورة للمواطنين ({laws.length})
                    </h3>
                    <p className="text-xs text-neutral-400 mt-0.5">
                      جميع القوانين السارية بعد موافقة الملك والإدارة العليا
                    </p>
                  </div>
                  <input
                    type="text"
                    value={citizenLawSearch}
                    onChange={(e) => setCitizenLawSearch(e.target.value)}
                    placeholder="ابحث برقم القانون أو العنوان..."
                    className="w-full sm:w-64 rounded-lg border border-[#2D1F45] bg-[#060508] px-3 py-2 text-xs text-neutral-100 focus:border-[#7C3AED] focus:outline-none"
                  />
                </div>
                {laws.length === 0 ? (
                  <div className="rounded-lg border border-[#2D1F45] bg-[#060508] p-8 text-center text-sm text-neutral-400">
                    لا توجد معلومات حاليا
                  </div>
                ) : (
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-4 text-xs">
                    {laws
                      .filter((l) => {
                        const q = citizenLawSearch.trim().toLowerCase();
                        return (
                          !q ||
                          l.title.toLowerCase().includes(q) ||
                          l.code_number.toLowerCase().includes(q) ||
                          l.category.toLowerCase().includes(q)
                        );
                      })
                      .map((law) => (
                        <div
                          key={law.id}
                          className="rounded-lg border border-[#2D1F45] bg-[#060508] p-4 flex flex-col justify-between gap-3"
                        >
                          <div className="space-y-1">
                            <div className="flex items-center justify-between gap-2 text-neutral-400">
                              <span className="font-mono text-[#D4AF37]">{law.code_number}</span>
                              <span>{law.category}</span>
                            </div>
                            <h4 className="font-display text-sm font-bold text-neutral-100">{law.title}</h4>
                            <p className="text-neutral-400 leading-relaxed">{law.summary}</p>
                          </div>
                          <div className="flex items-center gap-2 pt-2 border-t border-[#2D1F45]/60">
                            <button
                              type="button"
                              onClick={() => setSelectedLaw(law)}
                              className="inline-flex items-center gap-1.5 px-3 py-1.5 font-semibold text-neutral-100 bg-[#1A1128] border border-[#6D28D9]/40 hover:bg-[#6D28D9] rounded cursor-pointer"
                            >
                              <BookOpen className="h-3.5 w-3.5 text-[#D4AF37]" />
                              <span>قراءة القانون</span>
                            </button>
                            {law.has_pdf && (
                              <a
                                href={`/api/public/laws/${law.id}/pdf`}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="inline-flex items-center gap-1.5 px-3 py-1.5 font-semibold text-white bg-[#6D28D9] hover:bg-[#7C3AED] rounded"
                              >
                                <FileDown className="h-3.5 w-3.5 text-[#E2C26D]" />
                                <span>تحميل PDF</span>
                              </a>
                            )}
                          </div>
                        </div>
                      ))}
                  </div>
                )}
              </div>
            )}

            {/* Tab 3: Document Requests & Tracking */}
            {citizenTab === 'docs' && (
              <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start text-xs">
                <div className="lg:col-span-7 rounded-xl border border-[#2D1F45] bg-[#060508] p-5 space-y-4">
                  <h3 className="font-display text-base font-bold text-[#E2C26D]">
                    تقديم طلب استخراج وثيقة رسمية
                  </h3>
                  {docError && (
                    <p className="rounded-lg border border-red-500/30 bg-red-950/30 px-3 py-2 text-red-300">
                      {docError}
                    </p>
                  )}
                  {createdDocReq ? (
                    <div className="rounded-lg border border-emerald-500/30 bg-emerald-950/30 p-4 space-y-2">
                      <p className="font-bold text-emerald-300">تم تسجيل طلب الوثيقة بنجاح</p>
                      <p className="text-neutral-200">
                        رمز التتبع: <span className="font-mono text-[#D4AF37] font-bold">{createdDocReq.tracking_code}</span>
                      </p>
                      <button
                        type="button"
                        onClick={() => {
                          setCreatedDocReq(null);
                          setDocForm({
                            citizen_name: '',
                            citizen_game_id: '',
                            document_type: 'بطاقة هوية وطنية',
                            details: '',
                          });
                        }}
                        className="text-emerald-400 hover:underline cursor-pointer"
                      >
                        تقديم طلب آخر
                      </button>
                    </div>
                  ) : (
                    <form
                      onSubmit={async (e) => {
                        e.preventDefault();
                        setDocError('');
                        setDocSubmitting(true);
                        try {
                          const res = await apiRequest<{ request: CitizenDocumentRequest }>(
                            '/api/public/citizen-documents',
                            {
                              method: 'POST',
                              body: JSON.stringify(docForm),
                            },
                          );
                          setCreatedDocReq(res.request);
                          setDocTrackCode(res.request.tracking_code);
                        } catch (err) {
                          setDocError(err instanceof Error ? err.message : 'تعذر تقديم الطلب.');
                        } finally {
                          setDocSubmitting(false);
                        }
                      }}
                      className="space-y-3"
                    >
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                        <div>
                          <label className="block text-neutral-300 mb-1">الاسم داخل اللعبة (بالإنجليزية)</label>
                          <input
                            type="text"
                            required
                            dir="ltr"
                            value={docForm.citizen_name}
                            onChange={(e) => setDocForm({ ...docForm, citizen_name: e.target.value })}
                            placeholder="e.g. Khalid Noor"
                            className="w-full rounded-lg border border-[#2D1F45] bg-[#120D1A] px-3 py-2 text-neutral-100 focus:border-[#7C3AED] focus:outline-none"
                          />
                        </div>
                        <div>
                          <label className="block text-neutral-300 mb-1">رقم الهوية (Game ID)</label>
                          <input
                            type="text"
                            required
                            inputMode="numeric"
                            pattern="[1-9][0-9]{1,11}"
                            value={docForm.citizen_game_id}
                            onChange={(e) =>
                              setDocForm({ ...docForm, citizen_game_id: e.target.value.replace(/\s+/g, '') })
                            }
                            placeholder="مثال: 352861"
                            className="w-full rounded-lg border border-[#2D1F45] bg-[#120D1A] px-3 py-2 font-mono text-neutral-100 focus:border-[#7C3AED] focus:outline-none"
                          />
                        </div>
                      </div>
                      <div>
                        <label className="block text-neutral-300 mb-1">نوع الوثيقة المطلوبة</label>
                        <select
                          value={docForm.document_type}
                          onChange={(e) => setDocForm({ ...docForm, document_type: e.target.value })}
                          className="w-full rounded-lg border border-[#2D1F45] bg-[#120D1A] px-3 py-2 text-neutral-100 focus:border-[#7C3AED] focus:outline-none"
                        >
                          <option value="بطاقة هوية وطنية">بطاقة هوية وطنية</option>
                          <option value="شهادة حسن سيرة وسلوك">شهادة حسن سيرة وسلوك</option>
                          <option value="رخصة ممارسة نشاط">رخصة ممارسة نشاط</option>
                          <option value="إفادة قيد وظيفي أو مدني">إفادة قيد وظيفي أو مدني</option>
                        </select>
                      </div>
                      <div>
                        <label className="block text-neutral-300 mb-1">تفاصيل الطلب</label>
                        <textarea
                          rows={3}
                          value={docForm.details}
                          onChange={(e) => setDocForm({ ...docForm, details: e.target.value })}
                          placeholder="اذكر سبب أو تفاصيل الوثيقة المطلوبة..."
                          className="w-full rounded-lg border border-[#2D1F45] bg-[#120D1A] px-3 py-2 text-neutral-100 focus:border-[#7C3AED] focus:outline-none"
                        />
                      </div>
                      <button
                        type="submit"
                        disabled={docSubmitting}
                        className="w-full py-2.5 font-bold text-white bg-[#6D28D9] hover:bg-[#7C3AED] border border-[#D4AF37]/45 rounded-lg cursor-pointer disabled:opacity-60"
                      >
                        {docSubmitting ? 'جاري الإرسال...' : 'إرسال طلب الوثيقة'}
                      </button>
                    </form>
                  )}
                </div>

                <div className="lg:col-span-5 rounded-xl border border-[#2D1F45] bg-[#060508] p-5 space-y-3">
                  <h3 className="font-display text-base font-bold text-neutral-100">تتبع حالة طلب الوثيقة</h3>
                  <div className="flex gap-2">
                    <input
                      type="text"
                      value={docTrackCode}
                      onChange={(e) => setDocTrackCode(e.target.value)}
                      placeholder="DOC-KSA-..."
                      className="flex-1 rounded-lg border border-[#2D1F45] bg-[#120D1A] px-3 py-2 font-mono text-neutral-100 focus:border-[#7C3AED] focus:outline-none"
                    />
                    <button
                      type="button"
                      disabled={docTrackLoading}
                      onClick={async () => {
                        if (!docTrackCode.trim()) return;
                        setDocTrackLoading(true);
                        setDocTrackError('');
                        try {
                          const res = await apiRequest<{ request: CitizenDocumentRequest }>(
                            `/api/public/citizen-documents/track?code=${encodeURIComponent(docTrackCode.trim())}`,
                          );
                          setDocTrackResult(res.request);
                        } catch (err) {
                          setDocTrackResult(null);
                          setDocTrackError(err instanceof Error ? err.message : 'لم يتم العثور على الطلب.');
                        } finally {
                          setDocTrackLoading(false);
                        }
                      }}
                      className="px-4 py-2 font-bold text-white bg-[#6D28D9] hover:bg-[#7C3AED] rounded-lg cursor-pointer"
                    >
                      بحث
                    </button>
                  </div>
                  {docTrackError && <p className="text-red-300">{docTrackError}</p>}
                  {docTrackResult && (
                    <div className="rounded-lg border border-[#2D1F45] bg-[#120D1A] p-3.5 space-y-1.5">
                      <p className="font-bold text-[#E2C26D]">{docTrackResult.document_type}</p>
                      <p className="text-neutral-300">
                        الحالة:{' '}
                        <span className="font-bold text-emerald-300">
                          {docTrackResult.status === 'issued'
                            ? 'جاهز للاستلام'
                            : docTrackResult.status === 'approved'
                            ? 'معتمد'
                            : docTrackResult.status === 'under_review'
                            ? 'قيد المعالجة'
                            : docTrackResult.status === 'rejected'
                            ? 'مرفوض'
                            : 'قيد الانتظار'}
                        </span>
                      </p>
                      {docTrackResult.official_note && (
                        <p className="text-neutral-400">ملاحظة الإدارة: {docTrackResult.official_note}</p>
                      )}
                    </div>
                  )}
                </div>
              </div>
            )}

            {/* Tab 4: Today's Prices (from Finance Ministry DB only) */}
            {citizenTab === 'prices' && (
              <div className="space-y-4">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-3 border-b border-[#2D1F45]">
                  <div>
                    <h3 className="font-display text-base font-bold text-[#E2C26D]">
                      أسعار اليوم المعتمدة {priceDate ? `(${priceDate})` : ''}
                    </h3>
                    <p className="text-xs text-neutral-400 mt-0.5">
                      تُحدد وتُحدث من وزارة المالية والاقتصاد
                    </p>
                  </div>
                  <span className="text-xs text-emerald-400 bg-emerald-950/40 border border-emerald-500/30 px-3 py-1 rounded-lg w-fit">
                    وزارة المالية والاقتصاد
                  </span>
                </div>

                {marketLoading ? (
                  <p className="py-8 text-center text-xs text-neutral-400">جاري التحميل...</p>
                ) : marketProducts.length === 0 ? (
                  <div className="rounded-lg border border-[#2D1F45] bg-[#060508] p-8 text-center text-sm text-neutral-400">
                    لا توجد معلومات حاليا
                  </div>
                ) : (
                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3.5 text-xs">
                    {marketProducts.map((p) => (
                      <div
                        key={p.id}
                        className="rounded-lg border border-[#2D1F45] bg-[#060508] p-4 space-y-2 select-none"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="font-bold text-neutral-100">{p.name}</span>
                          <span className="font-mono text-[#D4AF37] font-bold">
                            {p.reference_price.toLocaleString()} ر.س
                          </span>
                        </div>
                        <div className="flex items-center justify-between text-[11px] text-neutral-400 border-t border-[#2D1F45]/60 pt-1.5">
                          <span>الفئة: {p.category_name}</span>
                          <span>
                            النطاق: {p.min_sell_price} - {p.max_sell_price}
                          </span>
                        </div>
                        <p className="text-[10px] text-neutral-400">
                          تاريخ التحديد: {formatDateAr(p.updated_at)}
                        </p>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}

            {/* Tab 5: Voting & Family Parties */}
            {citizenTab === 'vote' && (
              <div className="space-y-6">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-4 border-b border-[#2D1F45]">
                  <div>
                    <h3 className="font-display text-lg font-bold text-[#E2C26D]">
                      التصويت والانتخابات وتأسيس أحزاب العائلات
                    </h3>
                    <p className="text-xs text-neutral-400 mt-0.5">
                      مسار تأسيس الحزب: رئيس / قائد العائلة يقدم الطلب (يستوفي الشروط) ← مراجعة الملك (الديوان الملكي) ← مراجعة الإدارة النهائية ← النشر.
                    </p>
                  </div>
                  <div className="flex flex-wrap gap-1 p-1 rounded-lg bg-[#060508] border border-[#2D1F45]">
                    <button
                      type="button"
                      onClick={() => setPartySubTab('list')}
                      className={`px-3 py-1.5 text-xs font-semibold rounded-md cursor-pointer ${
                        partySubTab === 'list'
                          ? 'bg-[#6D28D9] text-white border border-[#D4AF37]/40'
                          : 'text-neutral-300 hover:text-neutral-100'
                      }`}
                    >
                      الأحزاب المعتمدة ({familyParties.length})
                    </button>
                    <button
                      type="button"
                      onClick={() => setPartySubTab('apply')}
                      className={`px-3 py-1.5 text-xs font-semibold rounded-md cursor-pointer ${
                        partySubTab === 'apply'
                          ? 'bg-[#6D28D9] text-white border border-[#D4AF37]/40'
                          : 'text-neutral-300 hover:text-neutral-100'
                      }`}
                    >
                      طلب تأسيس حزب باسم العائلة
                    </button>
                    <button
                      type="button"
                      onClick={() => setPartySubTab('track')}
                      className={`px-3 py-1.5 text-xs font-semibold rounded-md cursor-pointer ${
                        partySubTab === 'track'
                          ? 'bg-[#6D28D9] text-white border border-[#D4AF37]/40'
                          : 'text-neutral-300 hover:text-neutral-100'
                      }`}
                    >
                      تتبع طلب الحزب وتعديله
                    </button>
                  </div>
                </div>

                {partySubTab === 'list' && (
                  <div>
                    {familyParties.length === 0 ? (
                      <div className="rounded-xl border border-[#2D1F45] bg-[#060508] p-10 text-center space-y-2">
                        <Vote className="h-8 w-8 text-[#D4AF37] mx-auto opacity-75" />
                        <h4 className="font-display text-base font-bold text-neutral-200">لا توجد معلومات حاليا</h4>
                        <p className="text-xs text-neutral-400">لم يتم اعتماد أي حزب عائلي بعد.</p>
                      </div>
                    ) : (
                      <div className="grid grid-cols-1 md:grid-cols-2 gap-4 text-xs">
                        {familyParties.map((party) => (
                          <div key={party.id} className="rounded-xl border border-[#D4AF37]/40 bg-[#060508] p-5 space-y-3">
                            <div className="flex items-center justify-between gap-2">
                              <span className="font-mono text-[#D4AF37]">{party.tracking_code}</span>
                              <span className="px-2 py-0.5 rounded bg-emerald-950/50 text-emerald-300 border border-emerald-500/30 font-semibold">
                                {party.status_label || 'معتمد'}
                              </span>
                            </div>
                            <h4 className="font-display text-base font-bold text-[#E2C26D]">{party.party_name}</h4>
                            <p className="text-neutral-300">
                              عائلة <strong className="text-neutral-100">{party.family_name}</strong> · رئيس العائلة: <span dir="ltr">{party.leader_name}</span>
                            </p>
                            <p className="text-neutral-400">عدد الأعضاء: {party.member_count} عضواً</p>
                            <p className="text-neutral-200 leading-relaxed pt-2 border-t border-[#2D1F45]">{party.program}</p>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                )}

                {partySubTab === 'apply' && (
                  <form onSubmit={handlePartySubmit} className="max-w-2xl mx-auto rounded-xl border border-[#6D28D9]/45 bg-[#060508] p-6 space-y-4 text-xs">
                    <h4 className="font-display text-base font-bold text-[#E2C26D] pb-3 border-b border-[#2D1F45]">
                      استمارة طلب تأسيس حزب سياسي باسم العائلة
                    </h4>

                    {createdParty && (
                      <div className="rounded-lg border border-emerald-500/40 bg-emerald-950/30 p-4 space-y-2">
                        <p className="font-bold text-emerald-300">
                          تم تقديم طلب تأسيس الحزب بنجاح وهو الآن (بانتظار مراجعة الملك). احتفظ برمز التتبع:
                        </p>
                        <div className="flex items-center justify-between bg-[#060508] px-3 py-2 rounded border border-emerald-500/30 font-mono text-[#D4AF37] text-sm font-bold">
                          <span>{createdParty.tracking_code}</span>
                          <button type="button" onClick={() => handleCopy(createdParty.tracking_code)} className="text-emerald-300 hover:text-white cursor-pointer text-xs">
                            نسخ الرمز
                          </button>
                        </div>
                      </div>
                    )}

                    {partyError && (
                      <p className="rounded-lg border border-red-500/30 bg-red-950/30 px-3 py-2 text-red-300">{partyError}</p>
                    )}

                    <label className="flex items-center gap-2.5 rounded-lg border border-[#D4AF37]/40 bg-[#120D1A] p-3 text-neutral-200 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={partyForm.is_family_head}
                        onChange={(e) => setPartyForm({ ...partyForm, is_family_head: e.target.checked })}
                        className="accent-[#6D28D9] h-4 w-4"
                        required
                      />
                      <span className="font-semibold text-[#E2C26D]">
                        أؤكد أنني رئيس / قائد / صاحب العائلة المخول بتقديم هذا الطلب رسمياً
                      </span>
                    </label>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                      <div>
                        <label className="block text-neutral-300 mb-1">اسم العائلة</label>
                        <input
                          type="text"
                          required
                          value={partyForm.family_name}
                          onChange={(e) => setPartyForm({ ...partyForm, family_name: e.target.value })}
                          placeholder="مثال: Al-Harbi"
                          className="w-full rounded-lg border border-[#2D1F45] bg-[#120D1A] px-3 py-2 text-neutral-100"
                        />
                      </div>
                      <div>
                        <label className="block text-neutral-300 mb-1">اسم الحزب باسم العائلة</label>
                        <input
                          type="text"
                          required
                          value={partyForm.party_name}
                          onChange={(e) => setPartyForm({ ...partyForm, party_name: e.target.value })}
                          placeholder="مثال: حزب عائلة الحربي الوطني"
                          className="w-full rounded-lg border border-[#2D1F45] bg-[#120D1A] px-3 py-2 text-neutral-100"
                        />
                      </div>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                      <div className="sm:col-span-2">
                        <label className="block text-neutral-300 mb-1">اسم رئيس العائلة (بالإنجليزية تماماً كما في Sheets)</label>
                        <input
                          type="text"
                          required
                          dir="ltr"
                          value={partyForm.leader_name}
                          onChange={(e) => setPartyForm({ ...partyForm, leader_name: e.target.value })}
                          placeholder="FirstName LastName"
                          className="w-full rounded-lg border border-[#2D1F45] bg-[#120D1A] px-3 py-2 text-neutral-100"
                        />
                      </div>
                      <div>
                        <label className="block text-neutral-300 mb-1">Game ID لرئيس العائلة</label>
                        <input
                          type="text"
                          required
                          value={partyForm.leader_game_id}
                          onChange={(e) => setPartyForm({ ...partyForm, leader_game_id: e.target.value })}
                          placeholder="مثال: 412590"
                          className="w-full rounded-lg border border-[#2D1F45] bg-[#120D1A] px-3 py-2 font-mono text-neutral-100"
                        />
                      </div>
                    </div>

                    <div>
                      <label className="block text-neutral-300 mb-1">عدد أعضاء العائلة (الحد الأدنى 5)</label>
                      <input
                        type="number"
                        required
                        min={5}
                        value={partyForm.member_count}
                        onChange={(e) => setPartyForm({ ...partyForm, member_count: Number(e.target.value) })}
                        className="w-full rounded-lg border border-[#2D1F45] bg-[#120D1A] px-3 py-2 font-mono text-neutral-100"
                      />
                    </div>

                    <div>
                      <label className="block text-neutral-300 mb-1">برنامج الحزب وأهدافه</label>
                      <textarea
                        rows={4}
                        required
                        value={partyForm.program}
                        onChange={(e) => setPartyForm({ ...partyForm, program: e.target.value })}
                        placeholder="اشرح برنامج وأهداف الحزب السياسي باسم العائلة..."
                        className="w-full rounded-lg border border-[#2D1F45] bg-[#120D1A] px-3 py-2 text-neutral-100"
                      />
                    </div>

                    <div>
                      <label className="block text-neutral-300 mb-1">شعار الحزب (رابط صورة اختياري https://...)</label>
                      <input
                        type="url"
                        dir="ltr"
                        value={partyForm.logo_url}
                        onChange={(e) => setPartyForm({ ...partyForm, logo_url: e.target.value })}
                        placeholder="https://..."
                        className="w-full rounded-lg border border-[#2D1F45] bg-[#120D1A] px-3 py-2 font-mono text-neutral-100"
                      />
                    </div>

                    <button
                      type="submit"
                      disabled={partySubmitting}
                      className="w-full py-2.5 font-bold text-white bg-[#6D28D9] hover:bg-[#7C3AED] border border-[#D4AF37]/45 rounded-lg cursor-pointer disabled:opacity-60"
                    >
                      {partySubmitting ? 'جاري الإرسال...' : 'إرسال طلب تأسيس الحزب للديوان الملكي'}
                    </button>
                  </form>
                )}

                {partySubTab === 'track' && (
                  <div className="max-w-xl mx-auto space-y-4">
                    <div className="flex gap-2">
                      <input
                        type="text"
                        value={partyTrackCode}
                        onChange={(e) => setPartyTrackCode(e.target.value)}
                        placeholder="أدخل رمز تتبع طلب الحزب (مثال: PTY-XXXX)"
                        className="flex-1 rounded-lg border border-[#2D1F45] bg-[#060508] px-3.5 py-2 font-mono text-xs text-neutral-100"
                      />
                      <button
                        type="button"
                        onClick={handleTrackParty}
                        disabled={partyTrackLoading}
                        className="px-5 py-2 text-xs font-bold text-white bg-[#6D28D9] hover:bg-[#7C3AED] border border-[#D4AF37]/40 rounded-lg cursor-pointer"
                      >
                        استعلام
                      </button>
                    </div>

                    {partyTrackError && <p className="text-xs text-red-300">{partyTrackError}</p>}
                    {partyNotice && <p className="text-xs text-emerald-300">{partyNotice}</p>}

                    {partyTrackResult && (
                      <div className="rounded-xl border border-[#2D1F45] bg-[#060508] p-6 space-y-4 text-xs">
                        <div className="flex items-center justify-between">
                          <h4 className="font-display text-base font-bold text-[#E2C26D]">{partyTrackResult.party_name}</h4>
                          <span className="font-mono text-[#D4AF37]">{partyTrackResult.tracking_code}</span>
                        </div>
                        <p className="text-neutral-300">
                          حالة الطلب: <strong className="text-amber-300">{partyTrackResult.status_label}</strong>
                        </p>
                        {partyTrackResult.rejection_reason && (
                          <div className="rounded-lg border border-red-500/40 bg-red-950/30 p-3 space-y-1 text-red-200">
                            <p className="font-bold">سبب الرفض من الديوان الملكي / الإدارة:</p>
                            <p>{partyTrackResult.rejection_reason}</p>
                          </div>
                        )}

                        {partyTrackResult.status === 'rejected' && (
                          <div className="space-y-3 pt-4 border-t border-[#2D1F45]">
                            <p className="font-bold text-[#D4AF37]">تعديل وإعادة إرسال طلب التأسيس:</p>
                            <input
                              type="text"
                              value={editPartyForm.party_name}
                              onChange={(e) => setEditPartyForm({ ...editPartyForm, party_name: e.target.value })}
                              placeholder="اسم الحزب المعدل"
                              className="w-full rounded border border-[#2D1F45] bg-[#120D1A] px-3 py-2 text-neutral-100"
                            />
                            <textarea
                              rows={3}
                              value={editPartyForm.program}
                              onChange={(e) => setEditPartyForm({ ...editPartyForm, program: e.target.value })}
                              placeholder="البرنامج المعدل..."
                              className="w-full rounded border border-[#2D1F45] bg-[#120D1A] px-3 py-2 text-neutral-100"
                            />
                            <button
                              type="button"
                              disabled={partyEditing}
                              onClick={() => handleUpdateParty(partyTrackResult.id)}
                              className="w-full py-2 bg-emerald-600 hover:bg-emerald-500 text-white font-bold rounded cursor-pointer"
                            >
                              {partyEditing ? 'جاري التعديل...' : 'حفظ التعديلات وإعادة الإرسال للملك'}
                            </button>
                          </div>
                        )}
                      </div>
                    )}
                  </div>
                )}
              </div>
            )}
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
                    مسار الاعتماد: رئيس الحكومة أولاً، ثم المراجعة القانونية وإصدار الوصل لدى مؤسسة وسيط المملكة والحكامة الإدارية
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
                      placeholder="أدخل الاسم داخل اللعبة (بالإنجليزية)"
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
                              issuedBy: 'مؤسسة وسيط المملكة والحكامة الإدارية — رئاسة الحكومة',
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

      {/* Section 4: Government Building Showcase, Ranks (1-30) & Honor Roll */}
      <section id="ranks" className="border-b border-[#2D1F45] py-16">
        <div className="mx-auto max-w-[1280px] px-6">
          {/* Real Government Building: Front & Rear Official Photos */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 mb-12">
            <div className="relative h-56 w-full overflow-hidden rounded-xl border border-[#6D28D9]/45 bg-[#120D1A]">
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
            <div className="relative h-56 w-full overflow-hidden rounded-xl border border-[#6D28D9]/45 bg-[#120D1A]">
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
                تصل الشكاوى والتظلمات أولاً إلى جهاز الشرطة للتحقق والتدقيق، ويمكن تحويلها لاحقاً إلى
                مكتب التحقيقات الفيدرالي - FBI أو الجهة الحكومية المختصة، مع دعم التقديم باسم مستعار
                عند الحاجة.
              </p>

              <div className="pt-4 space-y-2.5 border-t border-[#2D1F45] text-xs text-neutral-400">
                <p>· تصل الشكاوى والتظلمات إلى الشرطة أولاً، ثم تُحال لاحقاً إلى مكتب التحقيقات الفيدرالي - FBI أو الجهة المختصة.</p>
                <p>· المقترحات تُوجَّه حسب الموضوع إلى الجهة الحكومية المعنية.</p>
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
                        onChange={(e) => {
                          const val = e.target.value as 'suggestion' | 'grievance' | 'complaint';
                          setSugForm({
                            ...sugForm,
                            type: val,
                            target_entity:
                              val === 'suggestion'
                                ? 'المجلس الحكومي'
                                : val === 'grievance'
                                ? 'مؤسسة وسيط المملكة والحكامة الإدارية'
                                : 'الشرطة - جهاز الأمن والتحقيق',
                          });
                        }}
                        className="w-full rounded-lg border border-[#2D1F45] bg-[#060508] px-3 py-2 text-xs text-neutral-100 focus:border-[#7C3AED] focus:outline-none"
                      >
                        <option value="complaint">شكوى رسمية (إحالة أولية إلى جهاز الشرطة)</option>
                        <option value="grievance">طلب تظلم (يتوجه مباشرة إلى مؤسسة وسيط المملكة والحكامة الإدارية)</option>
                        <option value="suggestion">مقترح تطويري (توجيه عام)</option>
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
                          <option value="إداري عام">إداري عام (المجلس الحكومي)</option>
                          <option value="ثقافي">ثقافي وجمعيات (وزارة الثقافة والإعلام)</option>
                          <option value="اقتصادي">اقتصادي والأسعار (وزارة المالية)</option>
                          <option value="تشريعي">تشريعي وحقوقي (مؤسسة وسيط المملكة والحكامة الإدارية)</option>
                          <option value="أمني">أمني ومجتمعي (الشرطة - وزارة الداخلية)</option>
                        </select>
                      </div>
                    ) : (
                      <div className="flex items-center text-xs text-neutral-300">
                        <p className="leading-relaxed">
                          {sugForm.type === 'grievance'
                            ? '· تظلم رسمي يوجه مباشرة إلى مؤسسة وسيط المملكة والحكامة الإدارية بدون وسيط أو شرطة.'
                            : '· شكوى رسمية توجه إلى جهاز الشرطة أولاً للتحقيق والتدقيق.'}
                        </p>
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
                        placeholder="أدخل الاسم داخل اللعبة (بالإنجليزية)"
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
                      {sugTrackResult.police_forward_target && (
                        <div className="rounded-lg border border-[#6D28D9]/40 bg-[#120D1A] p-2.5 text-xs text-[#E2C26D] flex items-center justify-between">
                          <span>مسار الإحالة الأمني:</span>
                          <span className="font-bold">تحويل من الشرطة إلى: {sugTrackResult.police_forward_target}</span>
                        </div>
                      )}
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
            البوابة الرقمية الرسمية لحكومة RP GRAND KSA1 · ملك الدولة: Moutaki TOPO
          </p>
          <div className="flex flex-wrap items-center gap-6">
            <a href="#decrees" className="hover:text-[#E2C26D] transition-colors">
              القرارات والمراسيم
            </a>
            <a href="#legislation" className="hover:text-[#E2C26D] transition-colors">
              المكتبة التشريعية
            </a>
            <a href="#market" className="hover:text-[#E2C26D] transition-colors">
              سوق التجار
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
