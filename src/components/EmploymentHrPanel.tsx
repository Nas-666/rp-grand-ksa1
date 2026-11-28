import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { Check, Copy, KeyRound, RefreshCw, UserPlus } from 'lucide-react';
import { apiRequest } from '../api.ts';
import {
  type AuthUser,
  type GovRank,
  type Ministry,
  type UserRole,
  type WhitelistEntry,
  formatDateAr,
  getRoleLabel,
  isEnglishFullName,
  resolveRankName,
} from '../types.ts';

interface EmploymentHrPanelProps {
  authUser: AuthUser;
  ministries: Ministry[];
  ranks: GovRank[];
}

export function EmploymentHrPanel({ authUser, ministries, ranks }: EmploymentHrPanelProps) {
  const [entries, setEntries] = useState<WhitelistEntry[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [generatedBanner, setGeneratedBanner] = useState<{
    game_id: string;
    full_name: string;
    code: string;
  } | null>(null);
  const [copied, setCopied] = useState(false);

  const isSupreme = authUser.role === 'supreme_admin';

  const [form, setForm] = useState({
    full_name: '',
    game_id: '',
    training_date: new Date().toISOString().slice(0, 10),
    target_role: 'trainee' as UserRole,
    target_ministry_id: '',
    target_rank: 3,
    target_title: 'متدرب حكومي',
  });
  const [submitting, setSubmitting] = useState(false);

  const loadEntries = useCallback(async () => {
    setLoading(true);
    try {
      const res = await apiRequest<{ entries: WhitelistEntry[] }>('/api/hr/whitelist');
      setEntries(res.entries);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'تعذر تحميل سجل القائمة البيضاء.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadEntries();
  }, [loadEntries]);

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setError('');
    if (!isEnglishFullName(form.full_name)) {
      setError('يجب كتابة اسم الموظف بالإنجليزية بصيغة FirstName LastName مثال: Nasser NasFar');
      return;
    }
    setSubmitting(true);
    try {
      const payload = {
        full_name: form.full_name.trim(),
        game_id: form.game_id.trim(),
        training_date: form.training_date,
        target_role: isSupreme ? form.target_role : 'trainee',
        target_ministry_id:
          isSupreme && form.target_ministry_id ? Number(form.target_ministry_id) : null,
        target_rank: isSupreme ? Number(form.target_rank) : 3,
        target_title: isSupreme ? form.target_title : 'متدرب حكومي',
      };
      const res = await apiRequest<{ entry: WhitelistEntry; activationCode: string }>(
        '/api/hr/whitelist',
        {
          method: 'POST',
          body: JSON.stringify(payload),
        }
      );
      setGeneratedBanner({
        game_id: res.entry.game_id,
        full_name: res.entry.full_name,
        code: res.activationCode,
      });
      setForm({
        full_name: '',
        game_id: '',
        training_date: new Date().toISOString().slice(0, 10),
        target_role: 'trainee',
        target_ministry_id: '',
        target_rank: 3,
        target_title: 'متدرب حكومي',
      });
      await loadEntries();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'تعذر إضافة السجل.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleRegenerate = async (entry: WhitelistEntry) => {
    setError('');
    try {
      const res = await apiRequest<{ activationCode: string }>(
        `/api/hr/whitelist/${entry.id}/regenerate`,
        { method: 'POST' }
      );
      setGeneratedBanner({
        game_id: entry.game_id,
        full_name: entry.full_name,
        code: res.activationCode,
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'تعذر إعادة توليد الرمز.');
    }
  };

  const copyCode = (text: string) => {
    navigator.clipboard?.writeText(text);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  return (
    <div className="space-y-8">
      <div>
        <h2 className="font-display text-xl font-bold text-neutral-50">
          منصة وزارة التشغيل — القائمة البيضاء (Whitelist)
        </h2>
        <p className="text-xs text-neutral-400 mt-1">
          تسجيل المتدربين المجتازين للتدريب الأساسي وتوليد رموز التفعيل ذات الاستخدام الواحد، بأسماء إنجليزية مطابقة لداخل اللعبة (FirstName LastName).
        </p>
      </div>

      {generatedBanner && (
        <div className="rounded-xl border border-emerald-500/40 bg-emerald-950/30 p-5 space-y-3">
          <div className="flex items-center gap-2 text-emerald-300 text-sm font-bold">
            <KeyRound className="h-4 w-4" />
            <span>
              تم توليد رمز التفعيل لمرة واحدة للمرشح: {generatedBanner.full_name} (ID:{' '}
              {generatedBanner.game_id})
            </span>
          </div>
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg bg-[#060508] border border-emerald-500/25 px-4 py-3">
            <span className="font-mono text-base font-bold tracking-wider text-[#D4AF37]">
              {generatedBanner.code}
            </span>
            <button
              type="button"
              onClick={() => copyCode(generatedBanner.code)}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-emerald-200 bg-emerald-900/50 hover:bg-emerald-900 rounded-md cursor-pointer"
            >
              {copied ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
              <span>{copied ? 'تم النسخ' : 'نسخ رمز التفعيل'}</span>
            </button>
          </div>
          <p className="text-[11px] text-neutral-300">
            تنبيه أمني: احتفظ بهذا الرمز وسلمه لصاحب الهوية مباشرة؛ لا يتم عرض الرمز النصي مرة أخرى بعد مغادرة هذه الشاشة.
          </p>
        </div>
      )}

      {error && (
        <div className="rounded-lg border border-red-500/30 bg-red-950/30 px-4 py-3 text-xs text-red-300">
          {error}
        </div>
      )}

      {/* Add Whitelist Form */}
      <form
        onSubmit={handleSubmit}
        className="rounded-xl border border-[#2D1F45] bg-[#120D1A] p-6 space-y-4"
      >
        <div className="flex items-center gap-2 pb-3 border-b border-[#2D1F45]">
          <UserPlus className="h-4 w-4 text-[#D4AF37]" />
          <h3 className="font-display text-base font-bold text-neutral-50">
            إضافة مرشح إلى القائمة البيضاء
          </h3>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          <div>
            <label className="block text-xs text-neutral-300 mb-1">
              الاسم داخل اللعبة (FirstName LastName)
            </label>
            <input
              type="text"
              required
              dir="ltr"
              value={form.full_name}
              onChange={(e) => setForm({ ...form, full_name: e.target.value })}
              placeholder="Nasser NasFar"
              className="w-full rounded-lg border border-[#2D1F45] bg-[#060508] px-3 py-2 text-xs text-neutral-100 focus:border-[#7C3AED] focus:outline-none"
            />
          </div>
          <div>
            <label className="block text-xs text-neutral-300 mb-1">رقم الهوية (Game ID)</label>
            <input
              type="text"
              required
              value={form.game_id}
              onChange={(e) => setForm({ ...form, game_id: e.target.value })}
              placeholder="Game ID"
              className="w-full rounded-lg border border-[#2D1F45] bg-[#060508] px-3 py-2 text-xs font-mono text-neutral-100 focus:border-[#7C3AED] focus:outline-none"
            />
          </div>
          <div>
            <label className="block text-xs text-neutral-300 mb-1">تاريخ اجتياز التدريب</label>
            <input
              type="date"
              required
              value={form.training_date}
              onChange={(e) => setForm({ ...form, training_date: e.target.value })}
              className="w-full rounded-lg border border-[#2D1F45] bg-[#060508] px-3 py-2 text-xs font-mono text-neutral-100 focus:border-[#7C3AED] focus:outline-none"
            />
          </div>
        </div>

        {isSupreme && (
          <div className="grid grid-cols-1 md:grid-cols-4 gap-4 pt-2 border-t border-[#2D1F45]/70">
            <div>
              <label className="block text-xs text-neutral-300 mb-1">الدور / الصلاحية</label>
              <select
                value={form.target_role}
                onChange={(e) => setForm({ ...form, target_role: e.target.value as UserRole })}
                className="w-full rounded-lg border border-[#2D1F45] bg-[#060508] px-3 py-2 text-xs text-neutral-100 focus:border-[#7C3AED] focus:outline-none"
              >
                <option value="trainee">متدرب حكومي</option>
                <option value="employee">موظف حكومي</option>
                <option value="minister">وزير / مدير مؤسسة</option>
                <option value="supreme_admin">Super Admin / القيادة العليا</option>
                <option value="admin_game">إدارة المراقبة (Game Admin)</option>
                <option value="merchant">تاجر معتمد</option>
              </select>
            </div>
            <div>
              <label className="block text-xs text-neutral-300 mb-1">الوزارة / الجهة الحكومية</label>
              <select
                value={form.target_ministry_id}
                onChange={(e) => setForm({ ...form, target_ministry_id: e.target.value })}
                className="w-full rounded-lg border border-[#2D1F45] bg-[#060508] px-3 py-2 text-xs text-neutral-100 focus:border-[#7C3AED] focus:outline-none"
              >
                <option value="">غير محدد (متدرب / تاجر)</option>
                {ministries.map((m) => (
                  <option key={m.id} value={m.id}>
                    {m.name}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs text-neutral-300 mb-1">الرتبة الحكومية (1–30)</label>
              <select
                value={form.target_rank}
                onChange={(e) => setForm({ ...form, target_rank: Number(e.target.value) })}
                className="w-full rounded-lg border border-[#2D1F45] bg-[#060508] px-3 py-2 text-xs text-neutral-100 focus:border-[#7C3AED] focus:outline-none"
              >
                {ranks.map((r) => (
                  <option key={r.rank_number} value={r.rank_number}>
                    {r.rank_number} — {r.rank_name}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs text-neutral-300 mb-1">المنصب / المسمى الوظيفي</label>
              <input
                type="text"
                value={form.target_title}
                onChange={(e) => setForm({ ...form, target_title: e.target.value })}
                placeholder="مثال: نائب وزير المالية"
                className="w-full rounded-lg border border-[#2D1F45] bg-[#060508] px-3 py-2 text-xs text-neutral-100 focus:border-[#7C3AED] focus:outline-none"
              />
            </div>
          </div>
        )}

        <div className="flex justify-end">
          <button
            type="submit"
            disabled={submitting}
            className="px-5 py-2.5 text-xs font-bold text-white bg-[#6D28D9] hover:bg-[#7C3AED] border border-[#D4AF37]/45 rounded-lg transition-colors cursor-pointer disabled:opacity-60"
          >
            {submitting ? 'جاري التسجيل...' : 'إدراج في القائمة البيضاء وتوليد الرمز'}
          </button>
        </div>
      </form>

      {/* Whitelist Table */}
      <div className="rounded-xl border border-[#2D1F45] bg-[#120D1A] p-6 space-y-4">
        <h3 className="font-display text-base font-bold text-neutral-50">
          سجل القائمة البيضاء المعتمد ({entries.length})
        </h3>

        {loading ? (
          <p className="text-xs text-neutral-400">جاري التحميل...</p>
        ) : entries.length === 0 ? (
          <p className="text-xs text-neutral-400">لم يتم تسجيل أي مرشحين بعد.</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-right text-xs">
              <thead>
                <tr className="border-b border-[#2D1F45] text-neutral-400">
                  <th className="py-2.5 pl-4 font-medium">رقم الهوية</th>
                  <th className="py-2.5 px-4 font-medium">الاسم</th>
                  <th className="py-2.5 px-4 font-medium">الدور والجهة</th>
                  <th className="py-2.5 px-4 font-medium">الرتبة / المنصب</th>
                  <th className="py-2.5 px-4 font-medium">تاريخ التدريب</th>
                  <th className="py-2.5 px-4 font-medium">حالة التفعيل</th>
                  <th className="py-2.5 pr-4 font-medium">إجراء</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#2D1F45]/70">
                {entries.map((item) => (
                  <tr key={item.id} className="hover:bg-[#1A1128]/50">
                    <td className="py-3 pl-4 font-mono tabular-nums text-[#D4AF37] font-semibold">
                      {item.game_id}
                    </td>
                    <td className="py-3 px-4 font-medium text-neutral-100">{item.full_name}</td>
                    <td className="py-3 px-4 text-neutral-300">
                      {getRoleLabel(item.target_role)}
                      {item.target_ministry_name ? ` · ${item.target_ministry_name}` : ''}
                    </td>
                    <td className="py-3 px-4 text-neutral-300">
                      <span className="font-mono text-[#D4AF37]">{item.target_rank}</span>
                      {' — '}
                      {resolveRankName(item.target_rank, ranks)}
                      <span className="block text-[11px] text-neutral-400">{item.target_title}</span>
                    </td>
                    <td className="py-3 px-4 font-mono tabular-nums text-neutral-400">
                      {item.training_date}
                    </td>
                    <td className="py-3 px-4">
                      {item.used_at ? (
                        <span className="text-emerald-300">
                          مُفعّل ({formatDateAr(item.used_at)})
                        </span>
                      ) : (
                        <span className="text-amber-300">بانتظار التفعيل</span>
                      )}
                    </td>
                    <td className="py-3 pr-4">
                      {!item.used_at && (
                        <button
                          type="button"
                          onClick={() => handleRegenerate(item)}
                          className="inline-flex items-center gap-1 text-xs text-[#D4AF37] hover:underline cursor-pointer"
                        >
                          <RefreshCw className="h-3 w-3" />
                          <span>رمز جديد</span>
                        </button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}
