import { useCallback, useEffect, useState } from 'react';
import { BookOpen, CheckCircle2, Lock, Scale, ShieldCheck, XCircle } from 'lucide-react';
import { apiRequest } from '../api.ts';
import type { Association, AuthUser, Law, MinistryVerificationRequest, Suggestion } from '../types.ts';

interface KingAdvisorPortalProps {
  authUser: AuthUser;
  onRefreshPublic: () => void;
}

export function KingAdvisorPortal({ authUser, onRefreshPublic }: KingAdvisorPortalProps) {
  const [locked, setLocked] = useState(false);
  const [laws, setLaws] = useState<Law[]>([]);
  const [grievances, setGrievances] = useState<Suggestion[]>([]);
  const [associations, setAssociations] = useState<Association[]>([]);
  const [verifications, setVerifications] = useState<MinistryVerificationRequest[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  const loadWorkspace = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const [res, verRes] = await Promise.all([
        apiRequest<{
          unlocked: boolean;
          laws: Law[];
          grievances: Suggestion[];
          legalAssociations: Association[];
        }>('/api/king-advisor/workspace'),
        apiRequest<{ requests: MinistryVerificationRequest[] }>('/api/portal/ministry-verifications').catch(
          () => ({ requests: [] }),
        ),
      ]);
      setLocked(false);
      setLaws(res.laws);
      setGrievances(res.grievances);
      setAssociations(res.legalAssociations);
      setVerifications(verRes.requests || []);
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
  }, []);

  useEffect(() => {
    loadWorkspace();
  }, [loadWorkspace]);

  const updateLawStage = async (
    id: number,
    review_stage: 'مسودة' | 'قيد المراجعة' | 'مصادق عليه',
    reviewer_note: string
  ) => {
    setNotice('');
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
          بوابة مستشار الملك للشؤون التشريعية والقانونية والوساطة — مقفلة حالياً
        </h2>
        <p className="text-xs text-neutral-400 leading-relaxed">
          تظل هذه البوابة مقفلة ومخفية حتى صدور القرار الملكي بتعديل الرتبة من 26 (وزير دولة) إلى
          29 (مستشار الملك) في لوحة إدارة الرتب الخاصة بـ Super Admin، وحينها تتفعل تلقائياً وتبقى
          مؤسسة وسيط المملكة كمهمة تابعة للمستشار دون الجمع بين رتبتين.
        </p>
      </div>
    );
  }

  const canModify =
    authUser.role === 'supreme_admin' || authUser.rank_level === 29 || authUser.rank_level === 30;

  const handleVerificationDecision = async (id: number, decision: 'approved' | 'rejected') => {
    setNotice('');
    setError('');
    try {
      await apiRequest(`/api/portal/ministry-verifications/${id}`, {
        method: 'PATCH',
        body: JSON.stringify({
          decision,
          reviewer_note: decision === 'approved' ? 'اعتماد ديوان مستشار الملك' : 'رفض من ديوان مستشار الملك',
        }),
      });
      setNotice(decision === 'approved' ? 'تم اعتماد ارتباط الوزارة.' : 'تم رفض طلب الارتباط.');
      await loadWorkspace();
      onRefreshPublic();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'تعذر تنفيذ القرار.');
    }
  };

  return (
    <div className="space-y-8">
      <div>
        <p className="text-xs font-semibold text-[#D4AF37]">البوابة الثانية — الملك + مستشارو الملك (29 / 30)</p>
        <h2 className="font-display text-2xl font-bold text-neutral-50">
          ديوان مستشار الملك / مستشاري الملك
        </h2>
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

      {verifications.filter((v) => v.status === 'pending').length > 0 && (
        <div className="rounded-xl border border-[#D4AF37]/40 bg-[#120D1A] p-6 space-y-4">
          <div className="flex items-center gap-2 pb-3 border-b border-[#2D1F45]">
            <ShieldCheck className="h-4 w-4 text-[#D4AF37]" />
            <h3 className="font-display text-base font-bold text-neutral-50">
              إشعارات التحقق من ارتباط الرتبة بالوزارة ({verifications.filter((v) => v.status === 'pending').length})
            </h3>
          </div>
          <div className="space-y-3">
            {verifications
              .filter((v) => v.status === 'pending')
              .map((req) => (
                <div
                  key={req.id}
                  className="rounded-lg border border-[#2D1F45] bg-[#060508] p-4 flex flex-col lg:flex-row lg:items-center justify-between gap-4 text-xs"
                >
                  <div className="space-y-1">
                    <p className="font-bold text-neutral-100">
                      {req.full_name} ·{' '}
                      <span className="font-mono text-[#D4AF37]">
                        {req.rank_level === 30 ? 'سري' : req.game_id}
                      </span>
                    </p>
                    <p className="text-amber-300">
                      {req.full_name} + {req.rank_level === 30 ? 'سري' : req.game_id} + {req.rank_name || `الرتبة ${req.rank_level}`} ({req.rank_level}) + {req.requested_ministry_name} — هل هو فعلاً المسؤول على تلك الوزارة أو التابع لها؟
                    </p>
                  </div>
                  {canModify && (
                    <div className="flex items-center gap-2 shrink-0">
                      <button
                        type="button"
                        onClick={() => handleVerificationDecision(req.id, 'approved')}
                        className="inline-flex items-center gap-1 px-3 py-1.5 rounded bg-emerald-600 hover:bg-emerald-500 text-white font-semibold cursor-pointer"
                      >
                        <CheckCircle2 className="h-3.5 w-3.5" />
                        <span>موافقة</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => handleVerificationDecision(req.id, 'rejected')}
                        className="inline-flex items-center gap-1 px-3 py-1.5 rounded border border-red-500/40 bg-red-950/30 text-red-200 font-semibold cursor-pointer"
                      >
                        <XCircle className="h-3.5 w-3.5" />
                        <span>رفض</span>
                      </button>
                    </div>
                  )}
                </div>
              ))}
          </div>
        </div>
      )}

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
    </div>
  );
}
