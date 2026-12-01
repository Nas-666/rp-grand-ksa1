import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { BookOpen, FileText, Lock, Plus, Scale } from 'lucide-react';
import { apiRequest } from '../api.ts';
import {
  type Association,
  type AuthUser,
  type Law,
  type Ministry,
  type SpecializationRecord,
  type Suggestion,
  formatDateAr,
} from '../types.ts';
import { EntityDocumentsPanel } from './EntityDocumentsPanel.tsx';

interface KingAdvisorPortalProps {
  authUser: AuthUser;
  ministries: Ministry[];
  onRefreshPublic: () => void;
}

export function KingAdvisorPortal({ authUser, ministries, onRefreshPublic }: KingAdvisorPortalProps) {
  const [locked, setLocked] = useState(false);
  const [laws, setLaws] = useState<Law[]>([]);
  const [grievances, setGrievances] = useState<Suggestion[]>([]);
  const [associations, setAssociations] = useState<Association[]>([]);
  const [advisories, setAdvisories] = useState<SpecializationRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  const [advTitle, setAdvTitle] = useState('');
  const [advDetails, setAdvDetails] = useState('');
  const [advPriority, setAdvPriority] = useState<'عادي' | 'مهم' | 'عاجل'>('مهم');

  const advisorMinistry = ministries.find((m) => m.slug === 'king-advisor');

  const loadWorkspace = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const [res, recRes] = await Promise.all([
        apiRequest<{
          unlocked: boolean;
          laws: Law[];
          grievances: Suggestion[];
          legalAssociations: Association[];
        }>('/api/king-advisor/workspace'),
        apiRequest<{ records: SpecializationRecord[] }>(
          `/api/portal/specialization-records?specialization_key=advisory${
            advisorMinistry ? `&ministry_id=${advisorMinistry.id}` : ''
          }`
        ).catch(() => ({ records: [] })),
      ]);
      setLocked(false);
      setLaws(res.laws);
      setGrievances(res.grievances);
      setAssociations(res.legalAssociations);
      setAdvisories(recRes.records || []);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'البوابة مقفلة حالياً.';
      if (msg.includes('مقفلة')) {
        setLocked(true);
      } else {
        setError(msg);
      }
    } finally {
      setLoading(false);
    }
  }, [advisorMinistry]);

  useEffect(() => {
    loadWorkspace();
  }, [loadWorkspace]);

  const updateLawStage = async (
    id: number,
    review_stage: 'مسودة' | 'قيد المراجعة' | 'مصادق عليه',
    reviewer_note: string
  ) => {
    setNotice('');
    setError('');
    try {
      await apiRequest(`/api/king-advisor/laws/${id}/stage`, {
        method: 'PATCH',
        body: JSON.stringify({ review_stage, reviewer_note }),
      });
      setNotice('تم تحديث مسار المراجعة التشريعية.');
      await loadWorkspace();
      onRefreshPublic();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'تعذر تحديث المرحلة.');
    }
  };

  const handleAddAdvisory = async (e: FormEvent) => {
    e.preventDefault();
    setError('');
    setNotice('');
    try {
      await apiRequest('/api/portal/specialization-records', {
        method: 'POST',
        body: JSON.stringify({
          title: advTitle.trim(),
          details: advDetails.trim(),
          priority: advPriority,
          specialization_key: 'advisory',
          ministry_id: advisorMinistry?.id ?? authUser.ministry_id,
        }),
      });
      setAdvTitle('');
      setAdvDetails('');
      setNotice('تم حفظ المذكرة الاستشارية ورفعها في سجل ديوان مستشار الملك.');
      await loadWorkspace();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'تعذر حفظ المذكرة الاستشارية.');
    }
  };

  if (loading) {
    return <div className="py-12 text-center text-sm text-neutral-400">جاري التحقق من البوابة...</div>;
  }

  if (locked) {
    return (
      <div className="rounded-xl border border-[#2D1F45] bg-[#120D1A] p-10 text-center space-y-4 max-w-2xl mx-auto">
        <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-xl border border-[#D4AF37]/40 bg-[#060508] text-[#D4AF37]">
          <Lock className="h-6 w-6" />
        </div>
        <h2 className="font-display text-xl font-bold text-neutral-50">
          بوابة مستشار الملك للشؤون التشريعية والقانونية — مقفلة حالياً
        </h2>
        <p className="text-xs text-neutral-400 leading-relaxed">
          تظل هذه البوابة مخصصة للشؤون الاستشارية والتقارير القانونية فقط بدون صلاحيات تعديل الموظفين.
        </p>
      </div>
    );
  }

  const canModify =
    authUser.role === 'supreme_admin' || authUser.rank_level === 29 || authUser.rank_level === 30;

  return (
    <div className="space-y-8">
      <div className="rounded-2xl border border-[#D4AF37]/40 bg-gradient-to-l from-[#1B0F2E] via-[#10091B] to-[#060508] p-7">
        <p className="text-xs font-semibold text-[#D4AF37]">
          البوابة الثانية — الملك + مستشارو الملك (استشاري وتشريعي فقط — بدون تعديل موظفين)
        </p>
        <h2 className="font-display text-2xl font-bold text-neutral-50 mt-1">
          ديوان مستشار الملك / مستشاري الملك
        </h2>
        <p className="text-xs text-neutral-300 mt-1.5 max-w-2xl leading-relaxed">
          مراجعة القوانين والتشريعات، رفع التقارير والمذكرات الاستشارية للديوان الملكي، ومتابعة قضايا
          المجتمع المدني والوساطة دون أي تدخل في تعيينات أو رتب الموظفين.
        </p>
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

      {/* Advisory Reports & Recommendations */}
      <div className="rounded-xl border border-[#6D28D9]/45 bg-[#120D1A] p-6 space-y-4">
        <div className="flex items-center gap-2 pb-3 border-b border-[#2D1F45]">
          <FileText className="h-4 w-4 text-[#D4AF37]" />
          <h3 className="font-display text-base font-bold text-neutral-50">
            التقارير والمذكرات الاستشارية ({advisories.length})
          </h3>
        </div>

        {canModify && (
          <form onSubmit={handleAddAdvisory} className="rounded-lg border border-[#2D1F45] bg-[#060508] p-4 space-y-3 text-xs">
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <input
                type="text"
                required
                value={advTitle}
                onChange={(e) => setAdvTitle(e.target.value)}
                placeholder="عنوان التقرير / التوصية الاستشارية..."
                className="sm:col-span-2 rounded-lg border border-[#2D1F45] bg-[#120D1A] px-3 py-2 text-neutral-100 focus:border-[#7C3AED] focus:outline-none"
              />
              <select
                value={advPriority}
                onChange={(e) => setAdvPriority(e.target.value as 'عادي' | 'مهم' | 'عاجل')}
                className="rounded-lg border border-[#2D1F45] bg-[#120D1A] px-3 py-2 text-neutral-100 focus:border-[#7C3AED] focus:outline-none"
              >
                <option value="عادي">أولوية: عادي</option>
                <option value="مهم">أولوية: مهم</option>
                <option value="عاجل">أولوية: عاجل</option>
              </select>
            </div>
            <textarea
              rows={3}
              required
              value={advDetails}
              onChange={(e) => setAdvDetails(e.target.value)}
              placeholder="محتوى التوصية القانونية أو الرأي الاستشاري..."
              className="w-full rounded-lg border border-[#2D1F45] bg-[#120D1A] px-3 py-2 text-neutral-100 focus:border-[#7C3AED] focus:outline-none"
            />
            <button
              type="submit"
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-[#6D28D9] hover:bg-[#7C3AED] text-white border border-[#D4AF37]/45 font-bold cursor-pointer"
            >
              <Plus className="h-3.5 w-3.5" />
              <span>توثيق التقرير الاستشاري</span>
            </button>
          </form>
        )}

        {advisories.length === 0 ? (
          <p className="text-xs text-neutral-400">لا توجد مذكرات استشارية مسجلة حالياً.</p>
        ) : (
          <div className="space-y-2.5 text-xs">
            {advisories.map((adv) => (
              <div key={adv.id} className="rounded-lg border border-[#2D1F45] bg-[#060508] p-3.5 space-y-1">
                <div className="flex items-center justify-between gap-2">
                  <span className="font-bold text-neutral-100">
                    <span className="font-mono text-[#E2C26D] ml-2">{adv.reference_code}</span>
                    {adv.title}
                  </span>
                  <span className="text-[11px] text-[#D4AF37]">{adv.priority}</span>
                </div>
                <p className="text-neutral-300 leading-relaxed">{adv.details}</p>
                <p className="text-[11px] text-neutral-500">
                  {adv.created_by_name} · {formatDateAr(adv.created_at)}
                </p>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Legislative Review Pipeline */}
      <div className="rounded-xl border border-[#2D1F45] bg-[#120D1A] p-6 space-y-4">
        <div className="flex items-center gap-2 pb-3 border-b border-[#2D1F45]">
          <BookOpen className="h-4 w-4 text-[#D4AF37]" />
          <h3 className="font-display text-base font-bold text-neutral-50">
            مسار مراجعة وتنقيح القوانين (مسودة ← قيد المراجعة ← مصادق عليه)
          </h3>
        </div>
        <div className="space-y-3">
          {laws.map((law) => (
            <div
              key={law.id}
              className="rounded-lg border border-[#2D1F45] bg-[#060508] p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-4 text-xs"
            >
              <div className="space-y-1">
                <span className="font-mono text-[#D4AF37]">{law.code_number}</span> ·{' '}
                <span className="font-bold text-neutral-100">{law.title}</span>
                <p className="text-neutral-400">
                  المرحلة الحالية: <strong className="text-neutral-200">{law.review_stage}</strong>
                </p>
              </div>
              {canModify && (
                <div className="flex flex-wrap items-center gap-2 shrink-0">
                  {(['مسودة', 'قيد المراجعة', 'مصادق عليه'] as const).map((stage) => (
                    <button
                      key={stage}
                      type="button"
                      onClick={() => updateLawStage(law.id, stage, 'مراجعة مكتب مستشار الملك')}
                      className={`px-3 py-1.5 rounded font-semibold cursor-pointer transition-colors ${
                        law.review_stage === stage
                          ? 'bg-[#6D28D9] text-white border border-[#D4AF37]/45'
                          : 'bg-[#1A1128] text-neutral-300 border border-[#2D1F45] hover:border-[#6D28D9]/60'
                      }`}
                    >
                      {stage}
                    </button>
                  ))}
                </div>
              )}
            </div>
          ))}
        </div>
      </div>

      {/* Legal Association Dossiers & Grievances Summary */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <div className="rounded-xl border border-[#2D1F45] bg-[#120D1A] p-6 space-y-3">
          <div className="flex items-center gap-2 pb-3 border-b border-[#2D1F45]">
            <Scale className="h-4 w-4 text-[#D4AF37]" />
            <h3 className="font-display text-base font-bold text-neutral-50">
              ملفات الجمعيات في المراجعة القانونية ({associations.length})
            </h3>
          </div>
          {associations.map((a) => (
            <div key={a.id} className="rounded-lg border border-[#2D1F45] bg-[#060508] p-3 text-xs">
              <p className="font-bold text-neutral-100">{a.name}</p>
              <p className="text-neutral-400 font-mono mt-0.5">
                {a.tracking_code} · {a.status}
              </p>
            </div>
          ))}
        </div>

        <div className="rounded-xl border border-[#2D1F45] bg-[#120D1A] p-6 space-y-3">
          <h3 className="font-display text-base font-bold text-neutral-50 pb-3 border-b border-[#2D1F45]">
            تقارير الوساطة والتظلمات ({grievances.length})
          </h3>
          {grievances.slice(0, 8).map((g) => (
            <div key={g.id} className="rounded-lg border border-[#2D1F45] bg-[#060508] p-3 text-xs">
              <p className="font-bold text-neutral-100">{g.subject}</p>
              <p className="text-neutral-400 mt-0.5">
                {g.tracking_code} · {g.status}
              </p>
            </div>
          ))}
        </div>
      </div>

      {/* Scoped Documents Panel */}
      <EntityDocumentsPanel
        authUser={authUser}
        ministries={ministries}
        fixedMinistryId={advisorMinistry?.id ?? authUser.ministry_id}
        fixedScope="advisory"
        allowUpload={canModify}
        title="أرشيف وثائق ومذكرات ديوان مستشار الملك"
        subtitle="رفع وحفظ المذكرات القانونية والاستشارية بصيغ PDF و PNG و JPG و WEBP فقط."
      />
    </div>
  );
}
