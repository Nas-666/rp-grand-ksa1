// ============================================================================
// Ministry Positions & Parallel Titles (الصفة الأصلية والصفة الموازية)
// RP GRAND KSA1 Government Portal
// ============================================================================

export interface MinistryPositionConfig {
  rank: number;
  originalTitle: string; // الصفة الأصلية (الرتبة)
  parallelTitle: string; // الصفة الموازية (المنصب الوظيفي حسب الوزارة)
}

export const STATUS_OPTIONS = [
  { value: 'active', label: 'نشيط' },
  { value: 'inactive', label: 'غير نشيط' },
  { value: 'suspended', label: 'موقوف' },
  { value: 'dismissed', label: 'مفصول' },
  { value: 'resigned', label: 'مستقل / استقالة مقبولة' },
] as const;

export const APPROVAL_STATUS_OPTIONS = [
  { value: 'موافق عليه', label: 'موافق عليه' },
  { value: 'بانتظار موافقة Super Admin', label: 'بانتظار موافقة Super Admin' },
  { value: 'مرفوض', label: 'مرفوض' },
] as const;

// Positions catalog per ministry slug
export const MINISTRY_POSITIONS_MAP: Record<string, MinistryPositionConfig[]> = {
  'royal-court': [
    { rank: 30, originalTitle: 'ملك الدولة', parallelTitle: 'ملك الدولة — قائد منظمة الحكومة' },
    { rank: 26, originalTitle: 'وزير دولة', parallelTitle: 'رئيس الديوان الملكي' },
    { rank: 20, originalTitle: 'مدير إدارة', parallelTitle: 'مدير التشريفات والمراسيم الملكية' },
    { rank: 12, originalTitle: 'حارس شخصي', parallelTitle: 'حارس ملكي خاص' },
    { rank: 7, originalTitle: 'موظف حكومي', parallelTitle: 'موظف بالديوان الملكي' },
    { rank: 5, originalTitle: 'موظف استقبال', parallelTitle: 'موظف استقبال بالديوان الملكي' },
    { rank: 1, originalTitle: 'موظف مستجد', parallelTitle: 'موظف مستجد بالديوان الملكي' },
  ],
  'king-advisor': [
    { rank: 29, originalTitle: 'مستشار الملك', parallelTitle: 'مستشار الملك للشؤون التشريعية والدستورية' },
    { rank: 26, originalTitle: 'وزير دولة', parallelTitle: 'نائب مستشار الملك' },
    { rank: 20, originalTitle: 'مدير إدارة', parallelTitle: 'أمين عام ديوان المستشارين' },
    { rank: 13, originalTitle: 'مشرف الموظفين', parallelTitle: 'مشرف الدراسات التشريعية' },
    { rank: 7, originalTitle: 'موظف حكومي', parallelTitle: 'باحث قانوني بديوان المستشار' },
    { rank: 4, originalTitle: 'طالب قانون', parallelTitle: 'باحث متدرب بديوان المستشار' },
  ],
  'government-cabinet': [
    { rank: 28, originalTitle: 'رئيس الحكومة', parallelTitle: 'رئيس الحكومة' },
    { rank: 27, originalTitle: 'نائب رئيس الحكومة', parallelTitle: 'نائب رئيس الحكومة' },
    { rank: 26, originalTitle: 'وزير دولة', parallelTitle: 'وزير دولة مكلف بالتنسيق الحكومي' },
    { rank: 20, originalTitle: 'مدير إدارة', parallelTitle: 'الأمين العام للمجلس الحكومي' },
    { rank: 13, originalTitle: 'مشرف الموظفين', parallelTitle: 'منسق الشؤون التنفيذية' },
    { rank: 7, originalTitle: 'موظف حكومي', parallelTitle: 'مقرر المجلس الحكومي' },
  ],
  'ministry-justice': [
    { rank: 26, originalTitle: 'وزير دولة', parallelTitle: 'وزير العدل' },
    { rank: 24, originalTitle: 'قاضي المحكمة العليا', parallelTitle: 'رئيس الغرفة بالمحكمة العليا' },
    { rank: 23, originalTitle: 'النائب العام', parallelTitle: 'النائب العام للمملكة' },
    { rank: 22, originalTitle: 'رئيس مجلس البرلمان', parallelTitle: 'رئيس مجلس البرلمان التشريعي' },
    { rank: 18, originalTitle: 'قاضي المحكمة الجزائية', parallelTitle: 'قاضي بمحكمة الجنايات' },
    { rank: 17, originalTitle: 'وكيل نيابة عامة', parallelTitle: 'وكيل الملك لدى المحكمة' },
    { rank: 16, originalTitle: 'قاضي مساعد', parallelTitle: 'قاضي التحقيق المساعد' },
    { rank: 14, originalTitle: 'رئيس نقابة المحامين', parallelTitle: 'نقيب هيئة المحامين' },
    { rank: 8, originalTitle: 'محامي', parallelTitle: 'محامي مقبول لدى المحاكم' },
    { rank: 7, originalTitle: 'موظف حكومي', parallelTitle: 'رئيس مصلحة كتابة الضبط' },
    { rank: 4, originalTitle: 'طالب قانون', parallelTitle: 'متدرب بالمعهد القضائي' },
  ],
  'ombudsman': [
    { rank: 26, originalTitle: 'وزير دولة', parallelTitle: 'وسيط المملكة' },
    { rank: 25, originalTitle: 'نائب وزير', parallelTitle: 'نائب وسيط المملكة' },
    { rank: 20, originalTitle: 'مدير إدارة', parallelTitle: 'المفتش العام للحكامة والوساطة الإدارية' },
    { rank: 13, originalTitle: 'مشرف الموظفين', parallelTitle: 'مفوض الوساطة والمتابعة' },
    { rank: 7, originalTitle: 'موظف حكومي', parallelTitle: 'باحث معالجة الشكايات والتظلمات' },
    { rank: 5, originalTitle: 'موظف استقبال', parallelTitle: 'موظف استقبال الشكايات' },
  ],
  'ministry-interior': [
    { rank: 26, originalTitle: 'وزير دولة', parallelTitle: 'وزير الداخلية' },
    { rank: 25, originalTitle: 'نائب وزير', parallelTitle: 'كاتب عام وزارة الداخلية' },
    { rank: 20, originalTitle: 'مدير إدارة', parallelTitle: 'والي أمن / مدير الشؤون العامة' },
    { rank: 13, originalTitle: 'مشرف الموظفين', parallelTitle: 'مشرف التنسيق الميداني' },
    { rank: 11, originalTitle: 'ضابط أول', parallelTitle: 'ضابط أول بالشرطة الإدارية' },
    { rank: 10, originalTitle: 'ضابط', parallelTitle: 'ضابط أمن داخلي' },
    { rank: 9, originalTitle: 'رقيب', parallelTitle: 'رقيب بالداخلية' },
    { rank: 7, originalTitle: 'موظف حكومي', parallelTitle: 'متصرف إداري بالداخلية' },
  ],
  'royal-guard': [
    { rank: 26, originalTitle: 'وزير دولة', parallelTitle: 'وزير الحرس الملكي' },
    { rank: 21, originalTitle: 'قائد الحرس الملكي', parallelTitle: 'القائد العام للواء الحرس الملكي' },
    { rank: 20, originalTitle: 'مدير إدارة', parallelTitle: 'رئيس أركان الحرس الملكي' },
    { rank: 12, originalTitle: 'حارس شخصي', parallelTitle: 'حارس أمن المواكب الرسمية' },
    { rank: 11, originalTitle: 'ضابط أول', parallelTitle: 'ضابط أول بالحرس الملكي' },
    { rank: 9, originalTitle: 'رقيب', parallelTitle: 'رقيب بالحرس الملكي' },
    { rank: 6, originalTitle: 'مجند حرس ملكي', parallelTitle: 'مجند لواء الحرس الملكي' },
  ],
  'ministry-employment': [
    { rank: 26, originalTitle: 'وزير دولة', parallelTitle: 'وزير التشغيل' },
    { rank: 25, originalTitle: 'نائب وزير', parallelTitle: 'كاتب عام وزارة التشغيل' },
    { rank: 20, originalTitle: 'مدير إدارة', parallelTitle: 'مدير الموارد البشرية والتوظيف (08-EMPLOYMENT)' },
    { rank: 13, originalTitle: 'مشرف الموظفين', parallelTitle: 'مشرف الامتحانات والتكوين المهني' },
    { rank: 7, originalTitle: 'موظف حكومي', parallelTitle: 'متصرف شؤون الموظفين' },
    { rank: 5, originalTitle: 'موظف استقبال', parallelTitle: 'موظف استقبال وتسجيل المتدربين' },
    { rank: 3, originalTitle: 'متدرب حكومي', parallelTitle: 'متدرب مؤهل للوظيفة العمومية' },
    { rank: 1, originalTitle: 'موظف مستجد', parallelTitle: 'موظف مستجد بوزارة التشغيل' },
  ],
  'ministry-finance': [
    { rank: 26, originalTitle: 'وزير دولة', parallelTitle: 'وزير المالية والاقتصاد' },
    { rank: 25, originalTitle: 'نائب وزير', parallelTitle: 'المدير العام للميزانية العامة' },
    { rank: 20, originalTitle: 'مدير إدارة', parallelTitle: 'مدير مراقبة الأسعار وحماية المستهلك' },
    { rank: 13, originalTitle: 'مشرف الموظفين', parallelTitle: 'مشرف التدقيق المحاسبي' },
    { rank: 10, originalTitle: 'ضابط', parallelTitle: 'مراقب مالي معتمد' },
    { rank: 7, originalTitle: 'موظف حكومي', parallelTitle: 'محاسب مالي بالخزينة' },
  ],
  'ministry-culture': [
    { rank: 26, originalTitle: 'وزير دولة', parallelTitle: 'وزير الثقافة والإعلام' },
    { rank: 25, originalTitle: 'نائب وزير', parallelTitle: 'كاتب عام وزارة الثقافة والإعلام' },
    { rank: 20, originalTitle: 'مدير إدارة', parallelTitle: 'مدير الاتصال المؤسسي والإعلام' },
    { rank: 13, originalTitle: 'مشرف الموظفين', parallelTitle: 'مشرف تنظيم الفعاليات الكبرى' },
    { rank: 7, originalTitle: 'موظف حكومي', parallelTitle: 'ملحق صحفي وتواصلي' },
  ],
};

// Default parallel titles for unassigned or general roles
export const GENERAL_POSITIONS: MinistryPositionConfig[] = [
  { rank: 30, originalTitle: 'ملك الدولة', parallelTitle: 'ملك الدولة — قائد منظمة الحكومة' },
  { rank: 29, originalTitle: 'مستشار الملك', parallelTitle: 'مستشار الملك' },
  { rank: 28, originalTitle: 'رئيس الحكومة', parallelTitle: 'رئيس الحكومة' },
  { rank: 27, originalTitle: 'نائب رئيس الحكومة', parallelTitle: 'نائب رئيس الحكومة' },
  { rank: 26, originalTitle: 'وزير دولة', parallelTitle: 'وزير دولة' },
  { rank: 25, originalTitle: 'نائب وزير', parallelTitle: 'نائب وزير' },
  { rank: 24, originalTitle: 'قاضي المحكمة العليا', parallelTitle: 'قاضي المحكمة العليا' },
  { rank: 23, originalTitle: 'النائب العام', parallelTitle: 'النائب العام' },
  { rank: 22, originalTitle: 'رئيس مجلس البرلمان', parallelTitle: 'رئيس مجلس البرلمان' },
  { rank: 21, originalTitle: 'قائد الحرس الملكي', parallelTitle: 'قائد الحرس الملكي' },
  { rank: 20, originalTitle: 'مدير إدارة', parallelTitle: 'مدير إدارة' },
  { rank: 19, originalTitle: 'نائب مدير إدارة', parallelTitle: 'نائب مدير إدارة' },
  { rank: 18, originalTitle: 'قاضي المحكمة الجزائية', parallelTitle: 'قاضي المحكمة الجزائية' },
  { rank: 17, originalTitle: 'وكيل نيابة عامة', parallelTitle: 'وكيل نيابة عامة' },
  { rank: 16, originalTitle: 'قاضي مساعد', parallelTitle: 'قاضي مساعد' },
  { rank: 15, originalTitle: 'عضو برلماني', parallelTitle: 'عضو برلماني' },
  { rank: 14, originalTitle: 'رئيس نقابة المحامين', parallelTitle: 'رئيس نقابة المحامين' },
  { rank: 13, originalTitle: 'مشرف الموظفين', parallelTitle: 'مشرف الموظفين' },
  { rank: 12, originalTitle: 'حارس شخصي', parallelTitle: 'حارس شخصي' },
  { rank: 11, originalTitle: 'ضابط أول', parallelTitle: 'ضابط أول' },
  { rank: 10, originalTitle: 'ضابط', parallelTitle: 'ضابط' },
  { rank: 9, originalTitle: 'رقيب', parallelTitle: 'رقيب' },
  { rank: 8, originalTitle: 'محامي', parallelTitle: 'محامي' },
  { rank: 7, originalTitle: 'موظف حكومي', parallelTitle: 'موظف حكومي' },
  { rank: 6, originalTitle: 'مجند حرس ملكي', parallelTitle: 'مجند حرس ملكي' },
  { rank: 5, originalTitle: 'موظف استقبال', parallelTitle: 'موظف استقبال' },
  { rank: 4, originalTitle: 'طالب قانون', parallelTitle: 'طالب قانون' },
  { rank: 3, originalTitle: 'متدرب حكومي', parallelTitle: 'متدرب حكومي' },
  { rank: 2, originalTitle: 'موقوف', parallelTitle: 'موقوف' },
  { rank: 1, originalTitle: 'موظف مستجد', parallelTitle: 'موظف مستجد' },
];

// Returns available positions for a ministry
export function getAvailablePositionsForMinistry(ministrySlug?: string | null): MinistryPositionConfig[] {
  if (ministrySlug && MINISTRY_POSITIONS_MAP[ministrySlug]) {
    return MINISTRY_POSITIONS_MAP[ministrySlug];
  }
  return GENERAL_POSITIONS;
}

// Auto-derive parallel title from ministry slug and rank
export function deriveParallelTitle(ministrySlug: string | null | undefined, rankLevel: number): string {
  // Special fixed official leadership
  if (rankLevel === 30) return 'ملك الدولة — قائد منظمة الحكومة';
  if (ministrySlug === 'ombudsman' && rankLevel === 26) return 'وسيط المملكة';
  if (ministrySlug === 'ministry-justice' && rankLevel === 26) return 'وزير العدل';
  if (ministrySlug === 'ministry-employment' && rankLevel === 26) return 'وزير التشغيل';
  if (ministrySlug === 'ministry-interior' && rankLevel === 26) return 'وزير الداخلية';
  if (ministrySlug === 'royal-guard' && rankLevel === 26) return 'وزير الحرس الملكي';
  if (ministrySlug === 'ministry-finance' && rankLevel === 26) return 'وزير المالية والاقتصاد';
  if (ministrySlug === 'ministry-culture' && rankLevel === 26) return 'وزير الثقافة والإعلام';
  if (ministrySlug === 'government-cabinet' && rankLevel === 28) return 'رئيس الحكومة';
  if (ministrySlug === 'government-cabinet' && rankLevel === 27) return 'نائب رئيس الحكومة';
  if (ministrySlug === 'king-advisor' && rankLevel === 29) return 'مستشار الملك';

  const positions = getAvailablePositionsForMinistry(ministrySlug);
  const found = positions.find((p) => p.rank === rankLevel);
  if (found) return found.parallelTitle;

  const fallback = GENERAL_POSITIONS.find((p) => p.rank === rankLevel);
  return fallback?.parallelTitle || `رتبة ${rankLevel}`;
}
