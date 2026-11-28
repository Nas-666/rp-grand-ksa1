import { useCallback, useEffect, useState, type FormEvent } from 'react';
import {
  Activity,
  Database,
  Eye,
  Megaphone,
  Pin,
  ShieldCheck,
  Trash2,
} from 'lucide-react';
import { apiRequest } from '../api.ts';
import {
  type AdminAnnouncement,
  type Association,
  type AuditLogEntry,
  type AuthUser,
  type Decree,
  type GovRank,
  type HrRequest,
  type Law,
  type MarketProduct,
  type MerchantProfile,
  type Ministry,
  type MinistryJoinRequest,
  type MinistryVerificationRequest,
  type Suggestion,
  formatDateAr,
  getRoleLabel,
  isUserOnline,
} from '../types.ts';

interface GameAdminPortalProps {
  onRefreshPublic: () => void;
}

type MonitorPayload = {
  auditLogs: AuditLogEntry[];
  users: AuthUser[];
  ministries: Ministry[];
  ranks: GovRank[];
  decrees: Decree[];
  laws: Law[];
  associations: Association[];
  suggestions: Suggestion[];
  marketProducts: MarketProduct[];
  merchants: MerchantProfile[];
  hrRequests: HrRequest[];
  ministryVerificationRequests: MinistryVerificationRequest[];
  ministryJoinRequests: MinistryJoinRequest[];
  announcements: AdminAnnouncement[];
};

type TableKey =
  | 'users'
  | 'ministries'
  | 'ranks'
  | 'decrees'
  | 'laws'
  | 'associations'
  | 'suggestions'
  | 'marketProducts'
  | 'merchants'
  | 'hrRequests'
  | 'ministryVerificationRequests'
  | 'ministryJoinRequests';

export function GameAdminPortal({ onRefreshPublic }: GameAdminPortalProps) {
  const [tab, setTab] = useState<'announcements' | 'tables' | 'audit' | 'users'>('announcements');
  const [selectedTable, setSelectedTable] = useState<TableKey>('users');
  const [data, setData] = useState<MonitorPayload>({
    auditLogs: [],
    users: [],
    ministries: [],
    ranks: [],
    decrees: [],
    laws: [],
    associations: [],
    suggestions: [],
    marketProducts: [],
    merchants: [],
    hrRequests: [],
    ministryVerificationRequests: [],
    ministryJoinRequests: [],
    announcements: [],
  });
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  const [form, setForm] = useState({
    title: '',
    category: 'قوانين اللعبة',
    content: '',
    is_pinned: true,
  });

  const loadMonitor = useCallback(async () => {
    setLoading(true);
    try {
      const res = await apiRequest<MonitorPayload>('/api/game-admin/monitor');
      setData({
        auditLogs: res.auditLogs || [],
        users: res.users || [],
        ministries: res.ministries || [],
        ranks: res.ranks || [],
        decrees: res.decrees || [],
        laws: res.laws || [],
        associations: res.associations || [],
        suggestions: res.suggestions || [],
        marketProducts: res.marketProducts || [],
        merchants: res.merchants || [],
        hrRequests: res.hrRequests || [],
        ministryVerificationRequests: res.ministryVerificationRequests || [],
        ministryJoinRequests: res.ministryJoinRequests || [],
        announcements: res.announcements || [],
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'تعذر تحميل لوحة مراقبة الإدارة.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadMonitor();
  }, [loadMonitor]);

  const handlePublish = async (e: FormEvent) => {
    e.preventDefault();
    setNotice('');
    setError('');
    try {
      await apiRequest('/api/game-admin/announcements', {
        method: 'POST',
        body: JSON.stringify(form),
      });
      setForm({ title: '', category: 'قوانين اللعبة', content: '', is_pinned: true });
      setNotice('تم نشر إعلان الإدارة في أعلى الصفحة الرئيسية.');
      await loadMonitor();
      onRefreshPublic();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'تعذر النشر.');
    }
  };

  const togglePin = async (ann: AdminAnnouncement) => {
    await apiRequest(`/api/game-admin/announcements/${ann.id}/pin`, {
      method: 'PATCH',
      body: JSON.stringify({ is_pinned: ann.is_pinned !== 1 }),
    });
    await loadMonitor();
    onRefreshPublic();
  };

  const deleteAnn = async (id: number) => {
    await apiRequest(`/api/game-admin/announcements/${id}`, { method: 'DELETE' });
    await loadMonitor();
    onRefreshPublic();
  };

  const tableOptions: Array<{ key: TableKey; label: string; count: number }> = [
    { key: 'users', label: 'الموظفون والحسابات', count: data.users.length },
    { key: 'ministries', label: 'الوزارات والمؤسسات', count: data.ministries.length },
    { key: 'ranks', label: 'سلم الرتب (1–30)', count: data.ranks.length },
    { key: 'decrees', label: 'القرارات والمراسيم', count: data.decrees.length },
    { key: 'laws', label: 'القوانين التشريعية', count: data.laws.length },
    { key: 'associations', label: 'الجمعيات المدنية', count: data.associations.length },
    { key: 'suggestions', label: 'التظلمات والمقترحات', count: data.suggestions.length },
    { key: 'marketProducts', label: 'منتجات السوق', count: data.marketProducts.length },
    { key: 'merchants', label: 'التجار والمتاجر', count: data.merchants.length },
    { key: 'hrRequests', label: 'طلبات النقل والاستقالة', count: data.hrRequests.length },
    {
      key: 'ministryVerificationRequests',
      label: 'تحقق ربط الوزارات',
      count: data.ministryVerificationRequests.length,
    },
    { key: 'ministryJoinRequests', label: 'طلبات الانضمام للوزارات', count: data.ministryJoinRequests.length },
  ];

  const activeRows = (data[selectedTable] || []) as unknown as Array<Record<string, unknown>>;
  const activeCols = activeRows.length > 0 ? Object.keys(activeRows[0]) : [];

  return (
    <div className="space-y-6">
      <div className="rounded-xl border border-[#D4AF37]/40 bg-gradient-to-l from-[#1B0F2E] via-[#10091B] to-[#060508] p-6 flex flex-wrap items-center justify-between gap-4">
        <div>
          <div className="inline-flex items-center gap-2 text-xs font-bold text-[#D4AF37]">
            <Eye className="h-4 w-4" />
            <span>حساب المراقبة والشفافية — للقراءة فقط</span>
          </div>
          <h2 className="font-display text-xl font-bold text-neutral-50 mt-1">
            بوابة مراقبة الإدارة وإعلانات الخادم
          </h2>
          <p className="text-xs text-neutral-400 mt-1">
            مراقبة شاملة للقراءة فقط على كافة الجداول والأنشطة الحكومية دون أي صلاحية للتعديل عليها، مع قسم إعلانات الإدارة الخاص في أعلى البوابة.
          </p>
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-1 p-1 rounded-lg bg-[#120D1A] border border-[#2D1F45] w-fit">
        <button
          type="button"
          onClick={() => setTab('announcements')}
          className={`px-4 py-2 text-xs font-semibold rounded-md cursor-pointer transition-colors ${
            tab === 'announcements'
              ? 'bg-[#6D28D9] text-white border border-[#D4AF37]/45'
              : 'text-neutral-300 hover:text-neutral-100'
          }`}
        >
          إعلانات الإدارة ({data.announcements.length})
        </button>
        <button
          type="button"
          onClick={() => setTab('tables')}
          className={`px-4 py-2 text-xs font-semibold rounded-md cursor-pointer transition-colors ${
            tab === 'tables'
              ? 'bg-[#6D28D9] text-white border border-[#D4AF37]/45'
              : 'text-neutral-300 hover:text-neutral-100'
          }`}
        >
          مراقبة كل الجداول (قراءة فقط)
        </button>
        <button
          type="button"
          onClick={() => setTab('audit')}
          className={`px-4 py-2 text-xs font-semibold rounded-md cursor-pointer transition-colors ${
            tab === 'audit'
              ? 'bg-[#6D28D9] text-white border border-[#D4AF37]/45'
              : 'text-neutral-300 hover:text-neutral-100'
          }`}
        >
          سجل الأنشطة والتدقيق ({data.auditLogs.length})
        </button>
        <button
          type="button"
          onClick={() => setTab('users')}
          className={`px-4 py-2 text-xs font-semibold rounded-md cursor-pointer transition-colors ${
            tab === 'users'
              ? 'bg-[#6D28D9] text-white border border-[#D4AF37]/45'
              : 'text-neutral-300 hover:text-neutral-100'
          }`}
        >
          الكادر الحكومي ({data.users.length})
        </button>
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

      {loading ? (
        <p className="text-xs text-neutral-400">جاري التحميل...</p>
      ) : tab === 'announcements' ? (
        <div className="space-y-6">
          <form
            onSubmit={handlePublish}
            className="rounded-xl border border-[#2D1F45] bg-[#120D1A] p-6 space-y-4 text-xs"
          >
            <div className="flex items-center gap-2 pb-3 border-b border-[#2D1F45]">
              <Megaphone className="h-4 w-4 text-[#D4AF37]" />
              <h3 className="font-display text-base font-bold text-neutral-50">
                نشر إعلان خاص بالإدارة (يظهر في أعلى البوابة)
              </h3>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <input
                type="text"
                required
                placeholder="عنوان الإعلان"
                value={form.title}
                onChange={(e) => setForm({ ...form, title: e.target.value })}
                className="sm:col-span-2 rounded border border-[#2D1F45] bg-[#060508] px-3 py-2 text-neutral-100 focus:border-[#7C3AED] focus:outline-none"
              />
              <select
                value={form.category}
                onChange={(e) => setForm({ ...form, category: e.target.value })}
                className="rounded border border-[#2D1F45] bg-[#060508] px-3 py-2 text-neutral-100 focus:border-[#7C3AED] focus:outline-none"
              >
                <option value="قوانين اللعبة">قوانين اللعبة</option>
                <option value="تنبيهات">تنبيهات</option>
                <option value="تحديثات">تحديثات</option>
                <option value="قرارات الإدارة">قرارات الإدارة</option>
              </select>
            </div>
            <textarea
              rows={3}
              required
              placeholder="محتوى إعلان الإدارة..."
              value={form.content}
              onChange={(e) => setForm({ ...form, content: e.target.value })}
              className="w-full rounded border border-[#2D1F45] bg-[#060508] px-3 py-2 text-neutral-100 focus:border-[#7C3AED] focus:outline-none"
            />
            <div className="flex items-center justify-between gap-4">
              <label className="inline-flex items-center gap-2 text-neutral-300 cursor-pointer">
                <input
                  type="checkbox"
                  checked={form.is_pinned}
                  onChange={(e) => setForm({ ...form, is_pinned: e.target.checked })}
                  className="accent-[#6D28D9]"
                />
                <span>تثبيت الإعلان في أعلى الصفحة الرئيسية</span>
              </label>
              <button
                type="submit"
                className="px-5 py-2 font-bold text-white bg-[#6D28D9] hover:bg-[#7C3AED] border border-[#D4AF37]/45 rounded-lg cursor-pointer transition-colors"
              >
                نشر إعلان الإدارة
              </button>
            </div>
          </form>

          {data.announcements.length === 0 ? (
            <p className="text-xs text-neutral-400">لا توجد إعلانات إدارة منشورة حالياً.</p>
          ) : (
            <div className="space-y-3">
              {data.announcements.map((a) => (
                <div
                  key={a.id}
                  className="rounded-xl border border-[#2D1F45] bg-[#120D1A] p-5 flex items-start justify-between gap-4 text-xs"
                >
                  <div className="space-y-1">
                    <div className="flex items-center gap-2 text-[#D4AF37] font-semibold">
                      <span>{a.category}</span>
                      {a.is_pinned === 1 && <span>· مثبت في الأعلى</span>}
                    </div>
                    <p className="font-display text-sm font-bold text-neutral-50">{a.title}</p>
                    <p className="text-neutral-300">{a.content}</p>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    <button
                      type="button"
                      onClick={() => togglePin(a)}
                      className="p-2 text-neutral-300 hover:text-[#D4AF37] cursor-pointer"
                      title="تثبيت / إلغاء التثبيت"
                    >
                      <Pin className="h-4 w-4" />
                    </button>
                    <button
                      type="button"
                      onClick={() => deleteAnn(a.id)}
                      className="p-2 text-neutral-400 hover:text-red-400 cursor-pointer"
                      title="حذف"
                    >
                      <Trash2 className="h-4 w-4" />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      ) : tab === 'tables' ? (
        <div className="rounded-xl border border-[#2D1F45] bg-[#120D1A] p-6 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3 pb-3 border-b border-[#2D1F45]">
            <div className="flex items-center gap-2">
              <Database className="h-4 w-4 text-[#D4AF37]" />
              <h3 className="font-display text-base font-bold text-neutral-50">
                استعراض جميع جداول النظام (قراءة فقط — دون تعديل)
              </h3>
            </div>
            <span className="text-xs text-neutral-400 tabular-nums">
              السجلات: {activeRows.length}
            </span>
          </div>

          <div className="flex flex-wrap gap-1.5">
            {tableOptions.map((opt) => (
              <button
                key={opt.key}
                type="button"
                onClick={() => setSelectedTable(opt.key)}
                className={`px-3 py-1.5 rounded-lg text-xs font-medium transition-colors cursor-pointer ${
                  selectedTable === opt.key
                    ? 'bg-[#6D28D9] text-white border border-[#D4AF37]/45 font-bold'
                    : 'bg-[#060508] text-neutral-300 border border-[#2D1F45] hover:border-[#6D28D9]/60'
                }`}
              >
                {opt.label} ({opt.count})
              </button>
            ))}
          </div>

          {activeRows.length === 0 ? (
            <p className="py-8 text-center text-xs text-neutral-400">
              هذا الجدول فارغ حالياً ولا يحتوي على بيانات مسجلة.
            </p>
          ) : (
            <div className="overflow-x-auto rounded-lg border border-[#2D1F45] bg-[#060508]">
              <table className="w-full text-right text-xs">
                <thead>
                  <tr className="border-b border-[#2D1F45] text-neutral-400">
                    {activeCols.map((col) => (
                      <th key={col} className="py-2.5 px-3 font-mono whitespace-nowrap">
                        {col}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#2D1F45]/70">
                  {activeRows.map((row, idx) => (
                    <tr key={idx} className="hover:bg-[#1A1128]/50">
                      {activeCols.map((col) => (
                        <td
                          key={col}
                          className="py-2 px-3 text-neutral-200 max-w-[260px] truncate"
                          title={String(row[col] ?? '')}
                        >
                          {String(row[col] ?? '—')}
                        </td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      ) : tab === 'audit' ? (
        <div className="rounded-xl border border-[#2D1F45] bg-[#120D1A] p-6 space-y-3">
          <div className="flex items-center gap-2 pb-2 border-b border-[#2D1F45]">
            <Activity className="h-4 w-4 text-[#D4AF37]" />
            <h3 className="font-display text-base font-bold text-neutral-50">
              سجل الأنشطة والتدقيق الشامل (للمراقبة فقط)
            </h3>
          </div>
          {data.auditLogs.length === 0 ? (
            <p className="text-xs text-neutral-400">لا توجد أنشطة مسجلة بعد.</p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-right text-xs">
                <thead>
                  <tr className="border-b border-[#2D1F45] text-neutral-400">
                    <th className="py-2 px-3">المنفذ</th>
                    <th className="py-2 px-3">الإجراء</th>
                    <th className="py-2 px-3">الهدف</th>
                    <th className="py-2 px-3">التغيير</th>
                    <th className="py-2 px-3">التاريخ</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#2D1F45]/70">
                  {data.auditLogs.map((log) => (
                    <tr key={log.id} className="hover:bg-[#1A1128]/40">
                      <td className="py-2.5 px-3 font-medium text-neutral-100">
                        {log.actor_name}{' '}
                        <span className="font-mono text-neutral-400">({log.actor_game_id})</span>
                      </td>
                      <td className="py-2.5 px-3 text-[#D4AF37]">{log.action}</td>
                      <td className="py-2.5 px-3 text-neutral-200">{log.target}</td>
                      <td className="py-2.5 px-3 text-neutral-400">
                        {log.new_value || log.reason || '—'}
                      </td>
                      <td className="py-2.5 px-3 tabular-nums text-neutral-400">
                        {formatDateAr(log.created_at)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      ) : (
        <div className="rounded-xl border border-[#2D1F45] bg-[#120D1A] p-6 space-y-3">
          <div className="flex items-center gap-2 pb-2 border-b border-[#2D1F45]">
            <ShieldCheck className="h-4 w-4 text-[#D4AF37]" />
            <h3 className="font-display text-base font-bold text-neutral-50">
              حالة النشاط والموظفين (للقراءة فقط)
            </h3>
          </div>
          {data.users.length === 0 ? (
            <p className="text-xs text-neutral-400">لا يوجد موظفون مسجلون حالياً.</p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-right text-xs">
                <thead>
                  <tr className="border-b border-[#2D1F45] text-neutral-400">
                    <th className="py-2 px-3">Game ID</th>
                    <th className="py-2 px-3">الاسم</th>
                    <th className="py-2 px-3">الصلاحية والجهة</th>
                    <th className="py-2 px-3">الرتبة / المنصب</th>
                    <th className="py-2 px-3">الحالة</th>
                    <th className="py-2 px-3">آخر نشاط</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#2D1F45]/70">
                  {data.users.map((u) => (
                    <tr key={u.id} className="hover:bg-[#1A1128]/40">
                      <td className="py-2.5 px-3 font-mono text-[#D4AF37]">
                        {u.rank_level === 30 ? 'سري' : u.game_id}
                      </td>
                      <td className="py-2.5 px-3 text-neutral-100 font-medium">{u.full_name}</td>
                      <td className="py-2.5 px-3 text-neutral-300">
                        {getRoleLabel(u.role)} · {u.ministry_name || 'الحكومة'}
                      </td>
                      <td className="py-2.5 px-3 text-neutral-300">
                        {u.rank_name || `رتبة ${u.rank_level}`} ({u.rank_level}) · {u.title}
                      </td>
                      <td className="py-2.5 px-3">
                        <span
                          className={
                            isUserOnline(u.last_seen_at)
                              ? 'text-emerald-300 font-semibold'
                              : 'text-neutral-400'
                          }
                        >
                          {isUserOnline(u.last_seen_at) ? 'متصل' : 'غير متصل'}
                        </span>
                      </td>
                      <td className="py-2.5 px-3 tabular-nums text-neutral-400">
                        {formatDateAr(u.last_seen_at)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
