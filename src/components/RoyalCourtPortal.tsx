import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { CheckCircle2, Crown, ScrollText, Shield, ShieldCheck, XCircle } from 'lucide-react';
import { apiRequest } from '../api.ts';
import {
  type AuthUser,
  type Decree,
  type GovRank,
  type Law,
  type MinistryVerificationRequest,
  formatDateAr,
  resolveRankName,
} from '../types.ts';
import { ExportMenu } from './ExportMenu.tsx';

interface RoyalCourtPortalProps {
  authUser: AuthUser;
  ranks: GovRank[];
  onRefreshPublic: () => void;
}

export function RoyalCourtPortal({ authUser, ranks, onRefreshPublic }: RoyalCourtPortalProps) {
  const [royalDecrees, setRoyalDecrees] = useState<Decree[]>([]);
  const [leadership, setLeadership] = useState<AuthUser[]>([]);
  const [approvedLaws, setApprovedLaws] = useState<Law[]>([]);
  const [verifications, setVerifications] = useState<MinistryVerificationRequest[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  const [form, setForm] = useState({
    title: '',
    category: 'مرسوم' as Decree['category'],
    summary: '',
    content: '',
    is_urgent: true,
  });

  const canIssue = authUser.role === 'supreme_admin' || authUser.rank_level === 30;

  const loadData = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const [res, verRes] = await Promise.all([
        apiRequest<{
          royalDecrees: Decree[];
          supremeLeadership: AuthUser[];
          approvedLaws: Law[];
        }>('/api/royal-court/overview'),
        apiRequest<{ requests: MinistryVerificationRequest[] }>('/api/portal/ministry-verifications').catch(
          () => ({ requests: [] }),
        ),
      ]);
      setRoyalDecrees(res.royalDecrees);
      setLeadership(res.supremeLeadership);
      setApprovedLaws(res.approvedLaws);
      setVerifications(verRes.requests || []);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'تعذر الوصول إلى الديوان الملكي.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadData();
  }, [loadData]);

  const handleVerificationDecision = async (id: number, decision: 'approved' | 'rejected') => {
    setNotice('');
    setError('');
    try {
      await apiRequest(`/api/portal/ministry-verifications/${id}`, {
        method: 'PATCH',
        body: JSON.stringify({
          decision,
          reviewer_note: decision === 'approved' ? 'اعتماد الديوان الملكي' : 'رفض من الديوان الملكي',
        }),
      });
      setNotice(decision === 'approved' ? 'تم اعتماد ارتباط الوزارة بنجاح.' : 'تم رفض طلب الارتباط.');
      await loadData();
      onRefreshPublic();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'تعذر تنفيذ القرار.');
    }
  };

  const handleIssue = async (e: FormEvent) => {
    e.preventDefault();
    setNotice('');
    setError('');
    try {
      await apiRequest('/api/royal-court/decrees', {
        method: 'POST',
        body: JSON.stringify(form),
      });
      setForm({ title: '', category: 'مرسوم', summary: '', content: '', is_urgent: true });
      setNotice('تم إصدار المرسوم الملكي ونشره رسمياً.');
      await loadData();
      onRefreshPublic();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'تعذر إصدار المرسوم.');
    }
  };

  if (loading) {
    return <div className="py-12 text-center text-sm text-neutral-400">جاري تحميل الديوان الملكي...</div>;
  }

  return (
    <div className="space-y-8">
      <div className="rounded-2xl border border-[#D4AF37]/45 bg-gradient-to-l from-[#1B0F2E] via-[#10091B] to-[#060508] p-8 flex flex-wrap items-center justify-between gap-6">
        <div className="space-y-2">
          <div className="inline-flex items-center gap-2 text-xs font-bold text-[#D4AF37]">
            <Crown className="h-4 w-4" />
            <span>المرجعية السيادية العليا — قائد منظمة الحكومة</span>
          </div>
          <h2 className="font-display text-2xl sm:text-3xl font-extrabold text-neutral-50">
            بوابة الديوان الملكي — Royal Court
          </h2>
          <p className="text-xs text-neutral-300 max-w-2xl leading-relaxed">
            المقر الأعلى لإصدار المراسيم الملكية، التعيينات والترقيات الكبرى، واعتماد لائحة القيادة
            العليا للدولة.
          </p>
        </div>

        <div className="rounded-xl border border-[#D4AF37]/40 bg-[#060508]/90 px-5 py-3.5 text-xs space-y-1">
          <p className="text-[11px] font-semibold text-[#D4AF37]">قائد منظمة الحكومة</p>
          <p className="font-display text-base font-extrabold text-[#E2C26D]" dir="rtl">
            جلالة الملك <span dir="ltr">Moutaki TOPO</span>
          </p>
          <p className="text-[11px] text-neutral-400">المقام السيادي الأعلى — الديوان الملكي</p>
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

      {/* Ministry Verification Approvals for King */}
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
                      {req.full_name} + {req.rank_level === 30 ? 'سري' : req.game_id} + {resolveRankName(req.rank_level, ranks, req.rank_name)} ({req.rank_level}) + {req.requested_ministry_name} — هل هو فعلاً المسؤول على تلك الوزارة أو التابع لها؟
                    </p>
                  </div>
                  {canIssue && (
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

      {/* Supreme Leadership Roster (King, Prime Minister, Ombudsman as Minister of State) */}
      <div className="rounded-xl border border-[#2D1F45] bg-[#120D1A] p-6 space-y-4">
        <div className="flex items-center gap-2 pb-3 border-b border-[#2D1F45]">
          <Shield className="h-4 w-4 text-[#D4AF37]" />
          <h3 className="font-display text-base font-bold text-neutral-50">
            لائحة القيادة العليا المعتمدة
          </h3>
        </div>
        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          {leadership.map((leader) => (
            <div
              key={leader.id}
              className="rounded-lg border border-[#D4AF37]/30 bg-[#060508] p-4 space-y-1.5 text-xs"
            >
              <p className="font-display text-sm font-bold text-neutral-50">{leader.full_name}</p>
              <p className="text-[#D4AF37]">
                الرتبة: {resolveRankName(leader.rank_level, ranks, leader.rank_name)} ({leader.rank_level})
              </p>
              <p className="text-neutral-300">المنصب: {leader.title}</p>
            </div>
          ))}
        </div>
      </div>

      {canIssue && (
        <form
          onSubmit={handleIssue}
          className="rounded-xl border border-[#6D28D9]/45 bg-[#120D1A] p-6 space-y-4"
        >
          <div className="flex items-center gap-2 pb-3 border-b border-[#2D1F45]">
            <ScrollText className="h-4 w-4 text-[#D4AF37]" />
            <h3 className="font-display text-base font-bold text-neutral-50">
              إصدار مرسوم أو قرار ملكي سامٍ
            </h3>
          </div>
          <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
            <input
              type="text"
              required
              placeholder="عنوان المرسوم الملكي"
              value={form.title}
              onChange={(e) => setForm({ ...form, title: e.target.value })}
              className="md:col-span-2 rounded-lg border border-[#2D1F45] bg-[#060508] px-3 py-2 text-xs text-neutral-100 focus:border-[#7C3AED] focus:outline-none"
            />
            <select
              value={form.category}
              onChange={(e) =>
                setForm({ ...form, category: e.target.value as Decree['category'] })
              }
              className="rounded-lg border border-[#2D1F45] bg-[#060508] px-3 py-2 text-xs text-neutral-100 focus:border-[#7C3AED] focus:outline-none"
            >
              <option value="مرسوم">مرسوم ملكي</option>
              <option value="تعيين">تعيين ملكي</option>
              <option value="ترقية">ترقية كبرى</option>
              <option value="إعفاء">إعفاء ملكي</option>
            </select>
          </div>
          <input
            type="text"
            required
            placeholder="ملخص المرسوم"
            value={form.summary}
            onChange={(e) => setForm({ ...form, summary: e.target.value })}
            className="w-full rounded-lg border border-[#2D1F45] bg-[#060508] px-3 py-2 text-xs text-neutral-100 focus:border-[#7C3AED] focus:outline-none"
          />
          <textarea
            rows={4}
            required
            placeholder="النص الرسمي للمرسوم الملكي..."
            value={form.content}
            onChange={(e) => setForm({ ...form, content: e.target.value })}
            className="w-full rounded-lg border border-[#2D1F45] bg-[#060508] px-3 py-2 text-xs text-neutral-100 focus:border-[#7C3AED] focus:outline-none"
          />
          <div className="flex items-center justify-between gap-4">
            <label className="inline-flex items-center gap-2 text-xs text-neutral-300 cursor-pointer">
              <input
                type="checkbox"
                checked={form.is_urgent}
                onChange={(e) => setForm({ ...form, is_urgent: e.target.checked })}
                className="accent-[#6D28D9]"
              />
              <span>إدراج في الشريط العاجل</span>
            </label>
            <button
              type="submit"
              className="px-5 py-2 text-xs font-bold text-white bg-[#6D28D9] hover:bg-[#7C3AED] border border-[#D4AF37]/45 rounded-lg cursor-pointer transition-colors"
            >
              إصدار ومصادقة ملكية
            </button>
          </div>
        </form>
      )}

      {/* Royal Archive */}
      <div className="rounded-xl border border-[#2D1F45] bg-[#120D1A] p-6 space-y-4">
        <h3 className="font-display text-base font-bold text-neutral-50">
          أرشيف المراسيم الملكية المصادق عليها ({royalDecrees.length})
        </h3>
        <div className="space-y-3">
          {royalDecrees.map((d) => (
            <div
              key={d.id}
              className="rounded-lg border border-[#2D1F45] bg-[#060508] p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-4 text-xs"
            >
              <div className="space-y-1">
                <div className="flex items-center gap-2 text-neutral-400">
                  <span className="font-mono text-[#D4AF37]">{d.decree_number}</span>
                  <span aria-hidden="true">·</span>
                  <span>{d.category}</span>
                  <span aria-hidden="true">·</span>
                  <span className="tabular-nums">{formatDateAr(d.published_at)}</span>
                </div>
                <p className="font-bold text-neutral-100 text-sm">{d.title}</p>
                <p className="text-neutral-300">{d.summary}</p>
              </div>
              <ExportMenu
                payload={{
                  docType: `مرسوم ملكي — ${d.category}`,
                  subjectName: d.decree_number,
                  docNumber: d.decree_number,
                  title: d.title,
                  issuedBy: d.issuing_authority,
                  dateLabel: d.published_at.slice(0, 10),
                  fields: [
                    { label: 'التصنيف', value: d.category },
                    { label: 'الجهة المصدرة', value: d.issuing_authority },
                  ],
                  bodyText: d.content,
                }}
              />
            </div>
          ))}
        </div>
      </div>

      {/* Approved Laws Reference */}
      <div className="rounded-xl border border-[#2D1F45] bg-[#120D1A] p-6 space-y-3">
        <h3 className="font-display text-base font-bold text-neutral-50">
          القوانين المصادق عليها ({approvedLaws.length})
        </h3>
        <div className="grid grid-cols-1 md:grid-cols-2 gap-3 text-xs">
          {approvedLaws.map((l) => (
            <div key={l.id} className="rounded-lg border border-[#2D1F45] bg-[#060508] p-3.5">
              <span className="font-mono text-[#D4AF37]">{l.code_number}</span> ·{' '}
              <span className="font-bold text-neutral-100">{l.title}</span>
              <p className="text-neutral-400 mt-1">{l.summary}</p>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
