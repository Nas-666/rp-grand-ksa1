import { useCallback, useEffect, useState, type FormEvent } from 'react';
import {
  AlertTriangle,
  BookOpen,
  Briefcase,
  ClipboardCheck,
  Plus,
  Scale,
  Shield,
  Users,
} from 'lucide-react';
import { apiRequest } from '../api.ts';
import {
  type AuthUser,
  type Law,
  type Ministry,
  ORG_OPERATION_SECTIONS,
  type SpecializationProfile,
  type SpecializationRecord,
  deriveSpecialization,
  formatDateAr,
} from '../types.ts';
import { EntityDocumentsPanel } from './EntityDocumentsPanel.tsx';
import { OrgOperationsPanel } from './OrgOperationsPanel.tsx';

interface SpecializationWorkspaceProps {
  authUser: AuthUser;
  onOpenExams?: () => void;
  onOpenCirculars?: () => void;
  onOpenHrRequests?: () => void;
}

interface ColleagueRow {
  id: number;
  full_name: string;
  title: string;
  rank_level: number;
  rank_name: string | null;
  status: string;
  badge_tier: string;
}

const RECORD_STATUS_MAP: Record<
  SpecializationRecord['status'],
  { label: string; cls: string }
> = {
  open: { label: 'مفتوح', cls: 'border-[#D4AF37]/40 bg-[#1B0F2E] text-[#E2C26D]' },
  in_progress: { label: 'قيد التنفيذ', cls: 'border-[#7C3AED]/50 bg-[#6D28D9]/25 text-neutral-100' },
  completed: { label: 'مكتمل', cls: 'border-emerald-500/40 bg-emerald-950/35 text-emerald-300' },
  archived: { label: 'مؤرشف', cls: 'border-neutral-600/40 bg-neutral-900/60 text-neutral-400' },
};

export function SpecializationWorkspace({
  authUser,
  onOpenExams,
  onOpenCirculars,
  onOpenHrRequests,
}: SpecializationWorkspaceProps) {
  const [spec, setSpec] = useState<SpecializationProfile>(() => deriveSpecialization(authUser));
  const [ministry, setMinistry] = useState<Ministry | null>(null);
  const [colleagues, setColleagues] = useState<ColleagueRow[]>([]);
  const [records, setRecords] = useState<SpecializationRecord[]>([]);
  const [approvedLaws, setApprovedLaws] = useState<Law[]>([]);
  const [internalLaws, setInternalLaws] = useState<Law[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  const [title, setTitle] = useState('');
  const [details, setDetails] = useState('');
  const [mediaUrl, setMediaUrl] = useState('');
  const [priority, setPriority] = useState<'عادي' | 'مهم' | 'عاجل'>('عادي');
  const [saving, setSaving] = useState(false);

  const loadWorkspace = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const res = await apiRequest<{
        specialization: SpecializationProfile;
        ministry: Ministry | null;
        entityColleagues: ColleagueRow[];
        records: SpecializationRecord[];
        approvedLaws: Law[];
        internalLaws?: Law[];
      }>('/api/portal/my-entity-workspace');
      setSpec(res.specialization || deriveSpecialization(authUser));
      setMinistry(res.ministry || null);
      setColleagues(res.entityColleagues || []);
      setRecords(res.records || []);
      setApprovedLaws(res.approvedLaws || []);
      setInternalLaws(res.internalLaws || []);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'تعذر تحميل مساحة الاختصاص.');
    } finally {
      setLoading(false);
    }
  }, [authUser]);

  useEffect(() => {
    loadWorkspace();
  }, [loadWorkspace]);

  const handleCreateRecord = async (e: FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setError('');
    setNotice('');
    try {
      await apiRequest('/api/portal/specialization-records', {
        method: 'POST',
        body: JSON.stringify({
          title: title.trim(),
          details: details.trim(),
          media_url: mediaUrl.trim(),
          priority,
          specialization_key: spec.key,
          ministry_id: authUser.ministry_id,
        }),
      });
      setTitle('');
      setDetails('');
      setMediaUrl('');
      setPriority('عادي');
      setNotice(`تم إنشاء ${spec.recordLabel} بنجاح وحفظه في سجل جهتك.`);
      await loadWorkspace();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'تعذر حفظ السجل.');
    } finally {
      setSaving(false);
    }
  };

  const handleStatusChange = async (id: number, nextStatus: SpecializationRecord['status']) => {
    setError('');
    try {
      await apiRequest(`/api/portal/specialization-records/${id}`, {
        method: 'PATCH',
        body: JSON.stringify({ status: nextStatus }),
      });
      setRecords((prev) => prev.map((r) => (r.id === id ? { ...r, status: nextStatus } : r)));
    } catch (err) {
      setError(err instanceof Error ? err.message : 'تعذر تحديث الحالة.');
    }
  };

  if (loading) {
    return <div className="py-10 text-center text-xs text-neutral-400">جاري تهيئة مساحة العمل التخصصية...</div>;
  }

  if (spec.key === 'suspended') {
    return (
      <div className="rounded-2xl border border-amber-500/45 bg-[#120D1A] p-8 text-center space-y-4 max-w-2xl mx-auto">
        <div className="mx-auto h-12 w-12 rounded-xl border border-amber-500/45 bg-amber-950/30 flex items-center justify-center text-amber-300">
          <AlertTriangle className="h-6 w-6" />
        </div>
        <h2 className="font-display text-xl font-bold text-neutral-50">{spec.workspaceTitle}</h2>
        <p className="text-xs text-neutral-300 leading-relaxed">{spec.workspaceSubtitle}</p>
        <p className="text-[11px] text-neutral-400">
          الحالة الحالية: <strong className="text-amber-300">{authUser.status}</strong> · الرتبة: {authUser.rank_level}
        </p>
      </div>
    );
  }

  const fieldPlaceholders = (() => {
    switch (spec.key) {
      case 'law_student':
        return {
          title: 'عنوان الملخص أو المراجعة القانونية...',
          details: 'ملخص المواد القانونية والدروس المعتمدة...',
        };
      case 'reception':
        return {
          title: 'اسم المراجع أو موضوع الاستقبال...',
          details: 'الجهة الموجه إليها وتفاصيل المعاملة...',
        };
      case 'guard_security':
        return {
          title: 'عنوان مهمة الحراسة / الموكب / التأمين...',
          details: 'موقع التغطية، الطاقم المكلف، والتعليمات الأمنية...',
        };
      case 'law_justice':
        return {
          title: 'رقم أو عنوان القضية / المذكرة...',
          details: 'ملخص الوقائع، الدفوع القانونية، والقرار المقترح...',
        };
      case 'parliament':
        return {
          title: 'عنوان المقترح التشريعي / المداولة...',
          details: 'المواد المقترحة وأسباب التعديل...',
        };
      default:
        return {
          title: `عنوان ${spec.recordLabel}...`,
          details: 'التفاصيل التنفيذية وملاحظات المتابعة...',
        };
    }
  })();

  return (
    <div className="space-y-6">
      {/* Header Banner */}
      <div className="rounded-xl border border-[#D4AF37]/40 bg-gradient-to-l from-[#1B0F2E] via-[#120D1A] to-[#060508] p-6 space-y-4">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="space-y-1.5">
            <p className="text-xs font-semibold text-[#D4AF37]">{spec.label}</p>
            <h2 className="font-display text-2xl font-bold text-neutral-50">{spec.workspaceTitle}</h2>
            <p className="text-xs text-neutral-300 max-w-2xl leading-relaxed">{spec.workspaceSubtitle}</p>
          </div>
          <div className="text-left text-xs space-y-1">
            <span className="inline-block px-3 py-1 rounded-lg border border-[#6D28D9]/50 bg-[#060508] text-[#E2C26D] font-semibold">
              {ministry?.name || authUser.ministry_name || 'الحكومة'}
            </span>
            <p className="text-[11px] text-neutral-400">
              الرتبة {authUser.rank_level} · {authUser.title}
            </p>
          </div>
        </div>

        {(onOpenExams || onOpenCirculars || onOpenHrRequests) && (
          <div className="flex flex-wrap gap-2.5 pt-2 border-t border-[#2D1F45]/80 text-xs">
            {onOpenExams && (
              <button
                type="button"
                onClick={onOpenExams}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-[#6D28D9] hover:bg-[#7C3AED] text-white border border-[#D4AF37]/45 font-bold cursor-pointer"
              >
                <ClipboardCheck className="h-3.5 w-3.5" />
                <span>الاختبارات الوزارية</span>
              </button>
            )}
            {onOpenCirculars && (
              <button
                type="button"
                onClick={onOpenCirculars}
                className="px-3.5 py-2 rounded-lg border border-[#2D1F45] bg-[#060508] hover:border-[#6D28D9]/60 text-neutral-200 font-semibold cursor-pointer"
              >
                التعاميم والإعلانات الداخلية
              </button>
            )}
            {onOpenHrRequests && (
              <button
                type="button"
                onClick={onOpenHrRequests}
                className="px-3.5 py-2 rounded-lg border border-[#2D1F45] bg-[#060508] hover:border-[#6D28D9]/60 text-neutral-200 font-semibold cursor-pointer"
              >
                طلبات النقل أو الاستقالة
              </button>
            )}
          </div>
        )}
      </div>

      {error && (
        <div className="rounded-lg border border-red-500/35 bg-red-950/30 px-4 py-2.5 text-xs text-red-300">
          {error}
        </div>
      )}
      {notice && (
        <div className="rounded-lg border border-emerald-500/35 bg-emerald-950/30 px-4 py-2.5 text-xs text-emerald-300">
          {notice}
        </div>
      )}

      {ministry?.slug && ORG_OPERATION_SECTIONS[ministry.slug] ? (
        <OrgOperationsPanel
          authUser={authUser}
          ministrySlug={ministry.slug}
          ministryId={ministry.id}
          internalLaws={internalLaws}
        />
      ) : (
        <>
          {/* Trainee quick redirect card */}
          {spec.key === 'trainee' && (
        <div className="rounded-xl border border-[#6D28D9]/45 bg-[#120D1A] p-6 space-y-3 text-xs">
          <p className="font-display text-base font-bold text-neutral-50">
            مساحة المتدرب الحكومي — اختبارات القبول فقط
          </p>
          <p className="text-neutral-300 leading-relaxed">
            رتبتك الحالية (متدرب حكومي) مخصصة لاجتياز الاختبارات الوزارية المعتمدة فقط. بعد اعتماد نجاحك
            وترقيتك يتم فتح الأدوات التخصصية لرتبتك الجديدة تلقائياً.
          </p>
          {onOpenExams && (
            <button
              type="button"
              onClick={onOpenExams}
              className="px-4 py-2 rounded-lg bg-[#6D28D9] hover:bg-[#7C3AED] text-white border border-[#D4AF37]/45 font-bold cursor-pointer"
            >
              الدخول إلى اختبارات القبول الآن
            </button>
          )}
        </div>
      )}

      {/* Specialization Records (Tasks / Missions / Cases / Reception / Study Notes) */}
      {spec.key !== 'trainee' && (
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
          <div className="lg:col-span-2 space-y-5">
            {spec.canManageRecords && (
              <form
                onSubmit={handleCreateRecord}
                className="rounded-xl border border-[#2D1F45] bg-[#120D1A] p-5 space-y-3 text-xs"
              >
                <div className="flex items-center gap-2 pb-2 border-b border-[#2D1F45]">
                  <Plus className="h-4 w-4 text-[#D4AF37]" />
                  <h3 className="font-display text-sm font-bold text-neutral-50">
                    إضافة {spec.recordLabel} جديد
                  </h3>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  <input
                    type="text"
                    required
                    value={title}
                    onChange={(e) => setTitle(e.target.value)}
                    placeholder={fieldPlaceholders.title}
                    className="sm:col-span-2 rounded-lg border border-[#2D1F45] bg-[#060508] px-3 py-2 text-neutral-100 focus:border-[#7C3AED] focus:outline-none"
                  />
                  <select
                    value={priority}
                    onChange={(e) => setPriority(e.target.value as 'عادي' | 'مهم' | 'عاجل')}
                    className="rounded-lg border border-[#2D1F45] bg-[#060508] px-3 py-2 text-neutral-100 focus:border-[#7C3AED] focus:outline-none"
                  >
                    <option value="عادي">الأولوية: عادي</option>
                    <option value="مهم">الأولوية: مهم</option>
                    <option value="عاجل">الأولوية: عاجل</option>
                  </select>
                </div>
                <textarea
                  rows={3}
                  required
                  value={details}
                  onChange={(e) => setDetails(e.target.value)}
                  placeholder={fieldPlaceholders.details}
                  className="w-full rounded-lg border border-[#2D1F45] bg-[#060508] px-3 py-2 text-neutral-100 focus:border-[#7C3AED] focus:outline-none"
                />
                <input
                  type="url"
                  dir="ltr"
                  value={mediaUrl}
                  onChange={(e) => setMediaUrl(e.target.value)}
                  placeholder="رابط صورة أو فيديو للنشاط (اختياري https://...)"
                  className="w-full rounded-lg border border-[#2D1F45] bg-[#060508] px-3 py-2 font-mono text-neutral-100 focus:border-[#7C3AED] focus:outline-none"
                />
                <button
                  type="submit"
                  disabled={saving}
                  className="px-4 py-2 rounded-lg bg-[#6D28D9] hover:bg-[#7C3AED] text-white border border-[#D4AF37]/45 font-bold cursor-pointer disabled:opacity-60"
                >
                  {saving ? 'جاري الحفظ...' : `حفظ ${spec.recordLabel}`}
                </button>
              </form>
            )}

            <div className="rounded-xl border border-[#2D1F45] bg-[#120D1A] p-5 space-y-3">
              <div className="flex items-center justify-between gap-2 pb-2 border-b border-[#2D1F45]">
                <div className="flex items-center gap-2">
                  {spec.key === 'guard_security' ? (
                    <Shield className="h-4 w-4 text-[#D4AF37]" />
                  ) : spec.key === 'law_justice' ? (
                    <Scale className="h-4 w-4 text-[#D4AF37]" />
                  ) : (
                    <Briefcase className="h-4 w-4 text-[#D4AF37]" />
                  )}
                  <h3 className="font-display text-sm font-bold text-neutral-50">
                    سجلات {spec.workspaceTitle} ({records.length})
                  </h3>
                </div>
              </div>

              {records.length === 0 ? (
                <p className="py-4 text-center text-xs text-neutral-400">
                  لا توجد سجلات مضافة ضمن اختصاصك حالياً.
                </p>
              ) : (
                <div className="space-y-3">
                  {records.map((rec) => {
                    const st = RECORD_STATUS_MAP[rec.status] || RECORD_STATUS_MAP.open;
                    return (
                      <div
                        key={rec.id}
                        className="rounded-lg border border-[#2D1F45] bg-[#060508] p-4 space-y-2 text-xs"
                      >
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <div className="flex items-center gap-2">
                            <span className="font-mono text-[#E2C26D]">{rec.reference_code}</span>
                            <span className="font-bold text-neutral-100">{rec.title}</span>
                          </div>
                          <span className={`px-2.5 py-0.5 rounded border text-[11px] font-semibold ${st.cls}`}>
                            {st.label} · {rec.priority}
                          </span>
                        </div>
                        <p className="text-neutral-300 leading-relaxed whitespace-pre-line">{rec.details}</p>
                        {rec.media_url && (
                          <div className="pt-1">
                            {/\.(mp4|webm)(\?.*)?$/i.test(rec.media_url) ? (
                              <video
                                src={rec.media_url}
                                controls
                                className="max-h-56 w-full max-w-md rounded-lg border border-[#2D1F45] bg-black"
                              />
                            ) : (
                              <img
                                src={rec.media_url}
                                alt={rec.title}
                                className="max-h-56 w-auto rounded-lg border border-[#2D1F45] object-contain"
                              />
                            )}
                          </div>
                        )}
                        <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-[#2D1F45]/60 text-[11px] text-neutral-400">
                          <span>
                            بواسطة: {rec.created_by_name} · {formatDateAr(rec.created_at)}
                          </span>
                          {spec.canManageRecords && (
                            <select
                              value={rec.status}
                              onChange={(e) =>
                                handleStatusChange(rec.id, e.target.value as SpecializationRecord['status'])
                              }
                              className="rounded border border-[#2D1F45] bg-[#120D1A] px-2 py-1 text-neutral-200 focus:border-[#7C3AED] focus:outline-none"
                            >
                              <option value="open">مفتوح</option>
                              <option value="in_progress">قيد التنفيذ</option>
                              <option value="completed">مكتمل</option>
                              <option value="archived">مؤرشف</option>
                            </select>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          </div>

          {/* Right/Left Column: Entity Colleagues (Strictly isolated to same entity) + Approved Laws Study if legal/parliament */}
          <div className="space-y-5">
            {approvedLaws.length > 0 && (
              <div className="rounded-xl border border-[#2D1F45] bg-[#120D1A] p-5 space-y-3">
                <div className="flex items-center gap-2 pb-2 border-b border-[#2D1F45]">
                  <BookOpen className="h-4 w-4 text-[#D4AF37]" />
                  <h3 className="font-display text-sm font-bold text-neutral-50">
                    القوانين المعتمدة للمراجعة ({approvedLaws.length})
                  </h3>
                </div>
                <div className="space-y-2.5 max-h-96 overflow-y-auto pl-1">
                  {approvedLaws.map((law) => (
                    <div
                      key={law.id}
                      className="rounded-lg border border-[#2D1F45] bg-[#060508] p-3 text-xs space-y-1"
                    >
                      <p className="font-mono text-[#D4AF37] text-[11px]">
                        {law.code_number} · {law.category}
                      </p>
                      <p className="font-bold text-neutral-100">{law.title}</p>
                      <p className="text-neutral-400 leading-relaxed">{law.summary}</p>
                    </div>
                  ))}
                </div>
              </div>
            )}

            <div className="rounded-xl border border-[#2D1F45] bg-[#120D1A] p-5 space-y-3">
              <div className="flex items-center gap-2 pb-2 border-b border-[#2D1F45]">
                <Users className="h-4 w-4 text-[#D4AF37]" />
                <h3 className="font-display text-sm font-bold text-neutral-50">
                  فريق الجهة ({colleagues.length})
                </h3>
              </div>
              {colleagues.length === 0 ? (
                <p className="text-xs text-neutral-400">لا يوجد أعضاء معتمدون آخرون في هذه الجهة حالياً.</p>
              ) : (
                <div className="space-y-2 max-h-80 overflow-y-auto">
                  {colleagues.map((c) => (
                    <div
                      key={c.id}
                      className="rounded-lg border border-[#2D1F45] bg-[#060508] px-3 py-2 text-xs flex items-center justify-between gap-2"
                    >
                      <div>
                        <p className="font-semibold text-neutral-100">{c.full_name}</p>
                        <p className="text-[11px] text-neutral-400">{c.title}</p>
                      </div>
                      <span className="font-mono text-[11px] text-[#E2C26D] shrink-0">
                        رتبة {c.rank_level}
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        </div>
      )}
        </>
      )}

      {/* Scoped Documents Panel (when employee belongs to an entity & not suspended/trainee) */}
      {authUser.ministry_id && spec.key !== 'trainee' && (
        <EntityDocumentsPanel
          authUser={authUser}
          fixedMinistryId={authUser.ministry_id}
          fixedScope={spec.key}
          allowUpload={spec.canUploadDocs}
          title={`أرشيف المذكرات والوسائط — ${ministry?.name || authUser.ministry_name || 'الجهة'}`}
          subtitle="أنشطة ومذكرات وصور وفيديوهات ووثائق جهتك فقط (PDF / PNG / JPG / WEBP / MP4 / WEBM)."
        />
      )}
    </div>
  );
}
