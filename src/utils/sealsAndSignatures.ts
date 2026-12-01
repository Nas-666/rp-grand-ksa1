// ============================================================================
// Official Seals, Signatures & Ministry Emblems Resolver
// RP GRAND KSA1 Government Portal
// ============================================================================

export interface SealSignatureMeta {
  hasSealAndSignature: boolean;
  sealBlueUrl: string;
  sealBlackUrl: string;
  signatureUrl: string;
  emblemUrl: string;
  authorityName: string;
  sealTextTop: string;
  sealTextBottom: string;
  signatureCalligraphyText: string;
  isFieldOrNonAdmin: boolean;
}

export const OFFICIAL_ASSETS = {
  kingSealBlue: '',
  kingSignature: '',
  kingEmblem: '',
  ombudsmanSealBlue: '',
  ombudsmanSignature: '',
  ombudsmanEmblem: '',
  cabinetEmblem: '',
} as const;

const FIELD_AND_NON_ADMIN_RANKS = new Set<number>([1, 2, 3, 4, 5, 6, 9, 10, 11, 12]);
const FIELD_AND_NON_ADMIN_TITLES = [
  'طالب قانون',
  'متدرب حكومي',
  'موظف مستجد',
  'موقوف',
  'مجند حرس ملكي',
  'حارس شخصي',
  'ضابط أول',
  'ضابط',
  'رقيب',
  'موظف استقبال',
  'جندي',
  'حارس',
];

export function isFieldRankOrNonAdmin(rankLevel: number, title?: string): boolean {
  if (FIELD_AND_NON_ADMIN_RANKS.has(rankLevel)) return true;
  if (!title) return false;
  const clean = title.trim();
  return FIELD_AND_NON_ADMIN_TITLES.some((t) => clean.includes(t));
}

export function getMinistrySealConfig(ministrySlug?: string | null): {
  symbol: 'scales' | 'shield' | 'swords' | 'document' | 'coin' | 'book' | 'building' | 'handshake' | 'crown';
  authorityName: string;
  subTitle: string;
  emblemUrl: string;
} {
  switch (ministrySlug) {
    case 'royal-court':
      return {
        symbol: 'crown',
        authorityName: 'الديوان الملكي',
        subTitle: 'ملك الدولة · RP GRAND KSA1',
        emblemUrl: '',
      };
    case 'king-advisor':
      return {
        symbol: 'book',
        authorityName: 'ديوان مستشار الملك للشؤون التشريعية',
        subTitle: 'الاستشارة الملكية المعتمدة',
        emblemUrl: '',
      };
    case 'government-cabinet':
      return {
        symbol: 'building',
        authorityName: 'السلطة التشريعية - الحكومة',
        subTitle: 'رئاسة الحكومة والمجلس التشريعي',
        emblemUrl: '',
      };
    case 'ministry-justice':
      return {
        symbol: 'scales',
        authorityName: 'وزارة العدل والسلطة القضائية',
        subTitle: 'العدل أساس الملك',
        emblemUrl: '',
      };
    case 'ombudsman':
      return {
        symbol: 'handshake',
        authorityName: 'مؤسسة وسيط المملكة والحكامة الإدارية',
        subTitle: 'الحكامة الإدارية والوساطة',
        emblemUrl: '',
      };
    case 'ministry-interior':
      return {
        symbol: 'shield',
        authorityName: 'وزارة الداخلية والشؤون العامة',
        subTitle: 'التنظيم الإداري',
        emblemUrl: '',
      };
    case 'royal-guard':
      return {
        symbol: 'swords',
        authorityName: 'وزارة الحرس الملكي',
        subTitle: 'حماية المقار والمواكب الرسمية',
        emblemUrl: '',
      };
    case 'ministry-employment':
      return {
        symbol: 'document',
        authorityName: 'وزارة التشغيل والوظيفة العمومية',
        subTitle: 'التعيينات والامتحانات',
        emblemUrl: '',
      };
    case 'ministry-finance':
      return {
        symbol: 'coin',
        authorityName: 'وزارة المالية والاقتصاد',
        subTitle: 'الرقابة المالية وتأطير الأسواق',
        emblemUrl: '',
      };
    case 'ministry-culture':
      return {
        symbol: 'book',
        authorityName: 'وزارة الثقافة والإعلام',
        subTitle: 'الفعاليات والتواصل المؤسسي',
        emblemUrl: '',
      };
    default:
      return {
        symbol: 'building',
        authorityName: 'السلطة التشريعية - الحكومة',
        subTitle: 'الوثائق الرسمية المعتمدة',
        emblemUrl: '',
      };
  }
}

export function resolveOfficialSealAndSignature(user: {
  game_id: string;
  full_name: string;
  rank_level: number;
  title: string;
  parallel_title?: string;
  ministry_slug?: string | null;
  ministry_name?: string | null;
  custom_seal_url?: string | null;
  custom_signature_url?: string | null;
}): SealSignatureMeta {
  const isField = isFieldRankOrNonAdmin(user.rank_level, user.title);
  const config = getMinistrySealConfig(user.ministry_slug);

  if (isField) {
    return {
      hasSealAndSignature: false,
      sealBlueUrl: '',
      sealBlackUrl: '',
      signatureUrl: '',
      emblemUrl: '',
      authorityName: user.ministry_name || 'الحكومة',
      sealTextTop: '',
      sealTextBottom: '',
      signatureCalligraphyText: '',
      isFieldOrNonAdmin: true,
    };
  }

  const customSeal = (user.custom_seal_url || '').trim();
  const customSignature = (user.custom_signature_url || '').trim();

  return {
    hasSealAndSignature: Boolean(customSeal || customSignature),
    sealBlueUrl: customSeal,
    sealBlackUrl: customSeal,
    signatureUrl: customSignature,
    emblemUrl: '',
    authorityName: user.ministry_name || config.authorityName,
    sealTextTop: 'الختم هنا',
    sealTextBottom: 'التوقيع هنا',
    signatureCalligraphyText: user.full_name,
    isFieldOrNonAdmin: false,
  };
}
