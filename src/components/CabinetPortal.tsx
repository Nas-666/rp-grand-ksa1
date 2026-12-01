import { useCallback, useEffect, useState } from 'react';
import { Building2, CheckCircle2, Eye, ShieldCheck, XCircle } from 'lucide-react';
import { apiRequest } from '../api.ts';
import {
  type AuthUser,
  type GovRank,
  type Ministry,
  type MinistryVerificationRequest,
  formatDateAr,
  resolveRankName,
} from '../types.ts';
import { EntityDocumentsPanel } from './EntityDocumentsPanel.tsx';

interface CabinetPortalProps {
  authUser: AuthUser;
  ministries: Ministry[];
  ranks: GovRank[];
  onRefreshPublic: () => void;
  onInspectMinistry?: (ministryId: number) => void;
}

interface OversightPortalSummary {
  id: number;
  slug: string;
  name: string;
  category: string;
  leader_title: string;
  leader_name: string;
  display_order: number;
  staff_count: number;
  pending_join_requests: number;
  pending_verifications: number;
  open_hr_requests: number;
  circulars_count: number;
}

export function CabinetPortal({
  authUser,
  ministries,
  ranks,
  onRefreshPublic,
  onInspectMinistry,
}: CabinetPortalProps) {
  const [portals, setPortals] = useState<OversightPortalSummary[]>([]);
  const [verifications, setVerifications] = useState<MinistryVerificationRequest[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  const canDecideVerification =
    authUser.rank_level !== 25 &&
    authUser.rank_level !== 29 &&
    (authUser.role === 'supreme_admin' ||
      authUser.rank_level === 30 ||
      authUser.rank_level === 28 ||
      authUser.rank_level === 27 ||
      authUser.ministry_slug === 'ombudsman');

  const loadData = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const [oversightRes, verRes] = await Promise.all([
        apiRequest<{ portals: OversightPortalSummary[] }>('/api/cabinet/oversight'),
        apiRequest<{ requests: MinistryVerificationRequest[] }>('/api/portal/ministry-verifications'),
      ]);
      setPortals(oversightRes.portals || []);
      setVerifications(verRes.requests || []);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'تعذر تحميل بيانات المجلس الحكومي.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadData();
  }, [loadData]);

  const handleDecision = async (id: number, decision: 'approved' | 'rejected') => {
    setError('');
    setNotice('');
    try {
      await apiRequest(`/api/portal/ministry-verifications/${id}`, {
        method: 'PATCH',
        body: JSON.stringify({
          decision,
          reviewer_note: decision === 'approved' ? 'تم التحقق والاعتماد رسمياً' : 'الوزارة المختارة لا تطابق التكليف الرسمي',
        }),
      });
      setNotice(
        decision === 'approved'
          ? 'تم تأكيد ارتباط الموظف/المسؤول بالوزارة وفتح بوابتها له.'
          : 'تم رفض طلب الارتباط وتجميد دخوله حتى يختار وزارته الصحيحة.',
      );
      await loadData();
      onRefreshPublic();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'تعذر معالجة طلب التحقق.');
    }
  };

  if (loading) {
    return <div className="py-12 text-center text-sm text-neutral-400">جاري تحميل المجلس الحكومي والمراقبة...</div>;
  }

  const pendingVerifications = verifications.filter((v) => v.status === 'pending');

  return (
    <div className="space-y-8">
      <div className="rounded-2xl border border-[#D4AF37]/40 bg-gradient-to-l from-[#1B0F2E] via-[#10091B] to-[#060508] p-7">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div className="space-y-1.5">
            <p className="text-xs font-semibold text-[#D4AF37]">البوابة الثالثة — السلطة التشريعية والمراقبة</p>
            <h2 className="font-display text-2xl font-bold text-neutral-50">
              المجلس الحكومي ومراقبة الوزارات والهيئات
            </h2>
            <p className="text-xs text-neutral-300 max-w-2xl leading-relaxed">
              منصة رئاسة الحكومة ونائب رئيس الحكومة ومؤسسة وسيط المملكة والحكامة الإدارية للمراقبة الشاملة عبر جميع الوزارات والهيئات،
              والبت في طلبات التحقق من ارتباط الرتبة بالوزارة عند الدخول الأول.
            </p>
          </div>
          <span className="text-xs font-mono text-[#E2C26D] border border-[#D4AF37]/40 bg-[#060508] px-3 py-1.5 rounded-lg">
            {portals.length} بوابات معتمدة
          </span>
        </div>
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

      {/* Pending Rank-to-Ministry Verification Requests */}
      <div className="rounded-xl border border-[#6D28D9]/45 bg-[#120D1A] p-6 space-y-4">
        <div className="flex items-center justify-between gap-3 pb-3 border-b border-[#2D1F45]">
          <div className="flex items-center gap-2">
            <ShieldCheck className="h-4 w-4 text-[#D4AF37]" />
            <h3 className="font-display text-base font-bold text-neutral-50">
              طلبات التحقق من ربط الرتبة بالوزارة ({pendingVerifications.length} معلق)
            </h3>
          </div>
          <span className="text-[11px] text-neutral-400">تأكيد الصلاحية قبل فتح البوابة</span>
        </div>

        {pendingVerifications.length === 0 ? (
          <p className="text-xs text-neutral-400">لا توجد طلبات تحقق معلقة حالياً.</p>
        ) : (
          <div className="space-y-3">
            {pendingVerifications.map((req) => (
              <div
                key={req.id}
                className="rounded-lg border border-[#2D1F45] bg-[#060508] p-4 flex flex-col lg:flex-row lg:items-center justify-between gap-4 text-xs"
              >
                <div className="space-y-1">
                  <p className="font-bold text-neutral-100">
                    {req.full_name} —{' '}
                    <span className="font-mono text-[#D4AF37]">
                      {req.rank_level === 30 ? 'سري' : req.game_id}
                    </span>
                  </p>
                  <p className="text-neutral-300">
                    الرتبة: <strong className="text-[#D4AF37]">{resolveRankName(req.rank_level, ranks, req.rank_name)} ({req.rank_level})</strong> ·
                    الوزارة المختارة: <strong className="text-neutral-100">{req.requested_ministry_name}</strong>
                  </p>
                  <p className="text-amber-300 font-medium">
                    {req.full_name} + {req.rank_level === 30 ? 'سري' : req.game_id} + {resolveRankName(req.rank_level, ranks, req.rank_name)} + {req.requested_ministry_name} — هل هو فعلاً المسؤول على تلك الوزارة أو التابع لها؟
                  </p>
                  <p className="text-[11px] text-neutral-500">{formatDateAr(req.created_at)}</p>
                </div>

                {canDecideVerification && (
                  <div className="flex items-center gap-2 shrink-0">
                    <button
                      type="button"
                      onClick={() => handleDecision(req.id, 'approved')}
                      className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white font-semibold cursor-pointer"
                    >
                      <CheckCircle2 className="h-3.5 w-3.5" />
                      <span>اعتماد وفتح البوابة</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => handleDecision(req.id, 'rejected')}
                      className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg border border-red-500/40 bg-red-950/30 hover:bg-red-900/40 text-red-200 font-semibold cursor-pointer"
                    >
                      <XCircle className="h-3.5 w-3.5" />
                      <span>رفض ومنع الدخول</span>
                    </button>
                  </div>
                )}
              </div>
            ))}
          </div>
        )}
      </div>

      {/* 9-Portal Oversight Grid */}
      <div className="rounded-xl border border-[#2D1F45] bg-[#120D1A] p-6 space-y-4">
        <div className="flex items-center gap-2 pb-3 border-b border-[#2D1F45]">
          <Building2 className="h-4 w-4 text-[#D4AF37]" />
          <h3 className="font-display text-base font-bold text-neutral-50">
            مراقبة البوابات الرسمية المعتمدة ({portals.length})
          </h3>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
          {portals.map((p) => (
            <div
              key={p.id}
              className="rounded-lg border border-[#2D1F45] bg-[#060508] p-4 flex flex-col justify-between gap-3 text-xs"
            >
              <div className="space-y-1.5">
                <div className="flex items-center justify-between gap-2">
                  <span className="font-mono text-[#D4AF37]">#{p.display_order}</span>
                  <span className="text-[11px] text-neutral-400">{p.leader_title}</span>
                </div>
                <h4 className="font-display text-sm font-bold text-neutral-50">{p.name}</h4>
                <p className="text-neutral-400">
                  المسؤول: <span className="text-neutral-200">{p.leader_name || 'شاغر'}</span>
                </p>
              </div>

              <div className="grid grid-cols-2 gap-2 pt-2 border-t border-[#2D1F45] text-[11px]">
                <div className="rounded bg-[#120D1A] px-2.5 py-1.5 border border-[#2D1F45]/70">
                  <span className="text-neutral-400 block">الموظفون</span>
                  <span className="font-mono font-bold text-neutral-100">{p.staff_count}</span>
                </div>
                <div className="rounded bg-[#120D1A] px-2.5 py-1.5 border border-[#2D1F45]/70">
                  <span className="text-neutral-400 block">طلبات انضمام</span>
                  <span className="font-mono font-bold text-[#D4AF37]">{p.pending_join_requests}</span>
                </div>
              </div>

              {onInspectMinistry && (
                <button
                  type="button"
                  onClick={() => onInspectMinistry(p.id)}
                  className="inline-flex items-center justify-center gap-1.5 w-full py-2 rounded-lg border border-[#6D28D9]/45 bg-[#1A1128] hover:bg-[#6D28D9] text-neutral-100 hover:text-white font-semibold cursor-pointer transition-colors"
                >
                  <Eye className="h-3.5 w-3.5" />
                  <span>مراقبة تفاصيل الوزارة</span>
                </button>
              )}
            </div>
          ))}
        </div>
      </div>

      <EntityDocumentsPanel
        authUser={authUser}
        ministries={ministries}
        fixedMinistryId={
          ministries.find((m) => m.slug === 'government-cabinet')?.id ?? authUser.ministry_id
        }
        allowUpload={
          authUser.role === 'supreme_admin' ||
          [27, 28, 30].includes(authUser.rank_level) ||
          authUser.ministry_slug === 'government-cabinet'
        }
        canDelete={
          authUser.role === 'supreme_admin' || [28, 30].includes(authUser.rank_level)
        }
        title="أرشيف وثائق ومحاضر المجلس الحكومي"
        subtitle="رفع وحفظ محاضر وقرارات المجلس الحكومي (PDF / PNG / JPG / WEBP فقط)."
      />
    </div>
  );
}
