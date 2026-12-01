import { useCallback, useEffect, useState, type FormEvent } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  FileText,
  Plus,
  Send,
  Shield,
  Trash2,
} from 'lucide-react';
import { apiRequest } from '../api.ts';
import {
  type AuthUser,
  type Law,
  ORG_OPERATION_SECTIONS,
  type SpecializationRecord,
  type Suggestion,
  formatDateAr,
} from '../types.ts';

interface OrgOperationsPanelProps {
  authUser: AuthUser;
  ministrySlug: string;
  ministryId: number;
  internalLaws?: Law[];
}

export function OrgOperationsPanel({
  authUser,
  ministrySlug,
  ministryId,
  internalLaws = [],
}: OrgOperationsPanelProps) {
  const orgConfig = ORG_OPERATION_SECTIONS[ministrySlug];
  const [customSections, setCustomSections] = useState<string[]>([]);
  const [newSectionInput, setNewSectionInput] = useState('');
  const [showAddSection, setShowAddSection] = useState(false);

  const allSections = Array.from(
    new Set([...(orgConfig?.sections || []), ...customSections])
  );

  const [activeSection, setActiveSection] = useState<string>(
    allSections[0] || 'العمليات'
  );

  const handleAddCustomSection = () => {
    const trimmed = newSectionInput.trim();
    if (!trimmed) return;
    if (!allSections.includes(trimmed)) {
      setCustomSections((prev) => [...prev, trimmed]);
    }
    setActiveSection(trimmed);
    setNewSectionInput('');
    setShowAddSection(false);
  };

  const [records, setRecords] = useState<SpecializationRecord[]>([]);
  const [suggestions, setSuggestions] = useState<Suggestion[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  // New Record Form
  const [title, setTitle] = useState('');
  const [details, setDetails] = useState('');
  const [quantity, setQuantity] = useState('');
  const [mediaUrl, setMediaUrl] = useState('');
  const [priority, setPriority] = useState<'عادي' | 'مهم' | 'عاجل'>('عادي');
  const [saving, setSaving] = useState(false);

  // Suggestion response / forward state
  const [respText, setRespText] = useState<Record<number, string>>({});
  const [forwardTarget, setForwardTarget] = useState<Record<number, 'fbi' | 'ombudsman'>>({});

  const loadData = useCallback(async () => {
    if (!orgConfig) return;
    setLoading(true);
    setError('');
    try {
      const [recRes, sugRes] = await Promise.all([
        apiRequest<{ records: SpecializationRecord[] }>(
          `/api/portal/specialization-records?specialization_key=${orgConfig.specKey}&ministry_id=${ministryId}`
        ).catch(() => ({ records: [] })),
        orgConfig.hasSuggestionsInbox ||
        ministrySlug === 'org-police' ||
        ministrySlug === 'org-fbi'
          ? apiRequest<{ suggestions: Suggestion[] }>('/api/admin/suggestions').catch(() => ({
              suggestions: [],
            }))
          : Promise.resolve({ suggestions: [] }),
      ]);
      setRecords(recRes.records || []);
      setSuggestions(sugRes.suggestions || []);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'تعذر تحميل بيانات العمليات.');
    } finally {
      setLoading(false);
    }
  }, [orgConfig, ministryId, ministrySlug]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  const handleCreateRecord = async (e: FormEvent) => {
    e.preventDefault();
    if (!orgConfig) return;
    setSaving(true);
    setError('');
    setNotice('');
    try {
      const metaObj: Record<string, string> = {};
      if (orgConfig.hasQuantityField && quantity.trim()) {
        metaObj.quantity = quantity.trim();
      }
      await apiRequest('/api/portal/specialization-records', {
        method: 'POST',
        body: JSON.stringify({
          title: title.trim(),
          details: details.trim(),
          media_url: mediaUrl.trim(),
          priority,
          specialization_key: orgConfig.specKey,
          ministry_id: ministryId,
          section_name: activeSection,
          meta_json: JSON.stringify(metaObj),
        }),
      });
      setTitle('');
      setDetails('');
      setQuantity('');
      setMediaUrl('');
      setPriority('عادي');
      setNotice(`تم حفظ سجل "${activeSection}" بنجاح.`);
      await loadData();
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
      setRecords((prev) =>
        prev.map((r) => (r.id === id ? { ...r, status: nextStatus } : r))
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'تعذر تحديث الحالة.');
    }
  };

  const handleDeleteRecord = async (id: number) => {
    setError('');
    try {
      await apiRequest(`/api/portal/specialization-records/${id}`, { method: 'DELETE' });
      setRecords((prev) => prev.filter((r) => r.id !== id));
      setNotice('تم حذف السجل بنجاح.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'تعذر حذف السجل.');
    }
  };

  const handleForwardSuggestion = async (sugId: number) => {
    const target = forwardTarget[sugId] || 'fbi';
    setError('');
    try {
      await apiRequest(`/api/portal/police/suggestions/${sugId}/forward`, {
        method: 'POST',
        body: JSON.stringify({ target, note: 'إحالة رسمية من غرفة عمليات الشرطة' }),
      });
      setNotice(`تمت إحالة الطلب بنجاح إلى ${target === 'ombudsman' ? 'مؤسسة وسيط المملكة والحكامة الإدارية' : 'مكتب التحقيقات الفيدرالي - FBI'}`);
      await loadData();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'تعذر إحالة الطلب.');
    }
  };

  const handleUpdateSuggestionResponse = async (sugId: number, status: Suggestion['status']) => {
    const text = (respText[sugId] || '').trim();
    setError('');
    try {
      await apiRequest(`/api/admin/suggestions/${sugId}`, {
        method: 'PATCH',
        body: JSON.stringify({ status, official_response: text }),
      });
      setNotice('تم تحديث الرد وحالة البلاغ بنجاح.');
      await loadData();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'تعذر تحديث البلاغ.');
    }
  };

  if (!orgConfig) return null;

  const filteredRecords = records.filter(
    (r) => !r.section_name || r.section_name === activeSection
  );

  const isPolice = ministrySlug === 'org-police';
  const isFbi = ministrySlug === 'org-fbi';

  const relevantSuggestions = suggestions.filter((s) => {
    if (isPolice) {
      if (activeSection === 'الشكايات') return s.type === 'complaint' && s.routed_portal !== 'fbi' && s.routed_portal !== 'ombudsman';
      if (activeSection === 'التظلمات') return s.type === 'grievance' && s.police_forward_target?.includes('وسيط');
      if (activeSection === 'البلاغات') return s.type === 'complaint' || s.type === 'grievance';
    }
    if (isFbi) {
      if (activeSection === 'التحقيقات' || activeSection === 'ملفات التحقيق') {
        return s.routed_portal === 'fbi' || s.target_entity?.includes('FBI');
      }
    }
    return false;
  });

  return (
    <div className="space-y-6">
      {/* Internal Applied Laws Strip (Track 2) */}
      {internalLaws.length > 0 && (
        <div className="rounded-xl border border-[#D4AF37]/45 bg-[#120D1A] p-5 space-y-3">
          <div className="flex items-center gap-2 text-xs font-bold text-[#E2C26D]">
            <Shield className="h-4 w-4 text-[#D4AF37]" />
            <span>القرارات الداخلية المطبقة (داخلي - يطبق بين الحكومة والمنظمات)</span>
          </div>
          <div className="space-y-2">
            {internalLaws.map((law) => (
              <div key={law.id} className="rounded-lg border border-[#2D1F45] bg-[#060508] p-3 text-xs space-y-1">
                <div className="flex items-center justify-between">
                  <span className="font-mono text-[#D4AF37]">{law.code_number} · {law.title}</span>
                  <span className="text-emerald-300">مطبيّق داخلياً</span>
                </div>
                <p className="text-neutral-300">{law.summary || law.content}</p>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* 1-Click Operation Sections Tabs */}
      <div className="flex flex-wrap items-center gap-2 p-1.5 rounded-xl border border-[#2D1F45] bg-[#120D1A]">
        {allSections.map((sec) => (
          <button
            key={sec}
            type="button"
            onClick={() => setActiveSection(sec)}
            className={`px-4 py-2 rounded-lg text-xs font-bold transition-colors cursor-pointer ${
              activeSection === sec
                ? 'bg-[#6D28D9] text-white border border-[#D4AF37]/45'
                : 'bg-[#060508] text-neutral-300 hover:text-white border border-[#2D1F45]'
            }`}
          >
            {sec}
          </button>
        ))}

        {showAddSection ? (
          <div className="flex items-center gap-1.5 mr-auto">
            <input
              type="text"
              value={newSectionInput}
              onChange={(e) => setNewSectionInput(e.target.value)}
              placeholder="اسم القسم الجديد..."
              className="px-2.5 py-1.5 text-xs rounded-lg border border-[#6D28D9] bg-[#060508] text-neutral-100 focus:outline-none"
            />
            <button
              type="button"
              onClick={handleAddCustomSection}
              className="px-3 py-1.5 text-xs font-bold text-white bg-[#6D28D9] hover:bg-[#7C3AED] rounded-lg cursor-pointer"
            >
              حفظ القسم
            </button>
            <button
              type="button"
              onClick={() => {
                setShowAddSection(false);
                setNewSectionInput('');
              }}
              className="px-2 py-1.5 text-xs text-neutral-400 hover:text-neutral-200 cursor-pointer"
            >
              إلغاء
            </button>
          </div>
        ) : (
          <button
            type="button"
            onClick={() => setShowAddSection(true)}
            className="px-3 py-2 rounded-lg text-xs font-semibold bg-[#1A1128] text-[#E2C26D] hover:bg-[#25173B] border border-[#D4AF37]/35 inline-flex items-center gap-1 cursor-pointer mr-auto"
          >
            <Plus className="h-3.5 w-3.5" />
            <span>إضافة قسم</span>
          </button>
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

      {/* New Record Form */}
      <form
        onSubmit={handleCreateRecord}
        className="rounded-xl border border-[#2D1F45] bg-[#120D1A] p-5 space-y-3 text-xs"
      >
        <div className="flex items-center gap-2 pb-2 border-b border-[#2D1F45]">
          <Plus className="h-4 w-4 text-[#D4AF37]" />
          <h3 className="font-display text-sm font-bold text-neutral-50">
            إضافة سجل جديد في قسم: {activeSection}
          </h3>
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
          <input
            type="text"
            required
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            placeholder={`عنوان أو رقم في ${activeSection}...`}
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
        {orgConfig.hasQuantityField && (
          <input
            type="text"
            value={quantity}
            onChange={(e) => setQuantity(e.target.value)}
            placeholder={
              orgConfig.slug === 'org-army'
                ? 'كمية الذخيرة المتاحة (مثال: 5000 طلقة)'
                : 'عدد وحدات الأدوية المتاحة (مثال: 1200 علبة)'
            }
            className="w-full rounded-lg border border-[#2D1F45] bg-[#060508] px-3 py-2 font-mono text-neutral-100 focus:border-[#7C3AED] focus:outline-none"
          />
        )}
        <textarea
          rows={3}
          required
          value={details}
          onChange={(e) => setDetails(e.target.value)}
          placeholder="تفاصيل التقرير، الحالة أو الإجراء..."
          className="w-full rounded-lg border border-[#2D1F45] bg-[#060508] px-3 py-2 text-neutral-100 focus:border-[#7C3AED] focus:outline-none"
        />
        <input
          type="url"
          dir="ltr"
          value={mediaUrl}
          onChange={(e) => setMediaUrl(e.target.value)}
          placeholder="رابط صورة أو فيديو توثيقي (اختياري https://...)"
          className="w-full rounded-lg border border-[#2D1F45] bg-[#060508] px-3 py-2 font-mono text-neutral-100 focus:border-[#7C3AED] focus:outline-none"
        />
        <button
          type="submit"
          disabled={saving}
          className="px-4 py-2 rounded-lg bg-[#6D28D9] hover:bg-[#7C3AED] text-white border border-[#D4AF37]/45 font-bold cursor-pointer disabled:opacity-60"
        >
          {saving ? 'جاري الحفظ...' : `حفظ في ${activeSection}`}
        </button>
      </form>

      {/* Relevant Suggestions / Complaints Forwarding Section for Police / FBI */}
      {relevantSuggestions.length > 0 && (
        <div className="rounded-xl border border-[#D4AF37]/40 bg-[#120D1A] p-5 space-y-4 text-xs">
          <div className="flex items-center gap-2 pb-2 border-b border-[#2D1F45]">
            <AlertCircle className="h-4 w-4 text-[#D4AF37]" />
            <h3 className="font-display text-base font-bold text-[#E2C26D]">
              البلاغات والشكاوى الواردة ({relevantSuggestions.length})
            </h3>
          </div>
          <div className="space-y-3">
            {relevantSuggestions.map((sug) => (
              <div key={sug.id} className="rounded-lg border border-[#2D1F45] bg-[#060508] p-4 space-y-3">
                <div className="flex items-center justify-between">
                  <span className="font-bold text-neutral-100">{sug.subject}</span>
                  <span className="font-mono text-[#D4AF37]">{sug.tracking_code}</span>
                </div>
                <p className="text-neutral-300">{sug.details}</p>
                <div className="flex flex-wrap items-center gap-2 pt-2 border-t border-[#2D1F45]/60">
                  {isPolice && (
                    <div className="flex items-center gap-2">
                      <select
                        value={forwardTarget[sug.id] || 'fbi'}
                        onChange={(e) =>
                          setForwardTarget({
                            ...forwardTarget,
                            [sug.id]: e.target.value as 'fbi' | 'ombudsman',
                          })
                        }
                        className="rounded border border-[#2D1F45] bg-[#120D1A] px-2.5 py-1.5 text-neutral-100"
                      >
                        <option value="fbi">إحالة إلى مكتب التحقيقات الفيدرالي - FBI</option>
                        <option value="ombudsman">إحالة إلى مؤسسة وسيط المملكة — إذا كان فيها تظلم</option>
                      </select>
                      <button
                        type="button"
                        onClick={() => handleForwardSuggestion(sug.id)}
                        className="inline-flex items-center gap-1 px-3 py-1.5 rounded bg-[#6D28D9] hover:bg-[#7C3AED] text-white font-bold cursor-pointer"
                      >
                        <Send className="h-3.5 w-3.5" />
                        <span>إحالة رسمية</span>
                      </button>
                    </div>
                  )}
                  <input
                    type="text"
                    value={respText[sug.id] ?? (sug.official_response || '')}
                    onChange={(e) => setRespText({ ...respText, [sug.id]: e.target.value })}
                    placeholder="الرد الرسمي..."
                    className="flex-1 rounded border border-[#2D1F45] bg-[#120D1A] px-3 py-1.5 text-neutral-100"
                  />
                  <button
                    type="button"
                    onClick={() => handleUpdateSuggestionResponse(sug.id, 'resolved')}
                    className="inline-flex items-center gap-1 px-3 py-1.5 rounded bg-emerald-600 hover:bg-emerald-500 text-white font-bold cursor-pointer"
                  >
                    <CheckCircle2 className="h-3.5 w-3.5" />
                    <span>حفظ الرد</span>
                  </button>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Records List for Active Section */}
      <div className="rounded-xl border border-[#2D1F45] bg-[#120D1A] p-5 space-y-3">
        <div className="flex items-center justify-between pb-2 border-b border-[#2D1F45]">
          <h3 className="font-display text-sm font-bold text-neutral-50">
            سجلات {activeSection} ({filteredRecords.length})
          </h3>
        </div>

        {loading ? (
          <p className="py-6 text-center text-xs text-neutral-400">جاري تحميل السجلات...</p>
        ) : filteredRecords.length === 0 ? (
          <p className="py-6 text-center text-xs text-neutral-400">لا توجد سجلات في هذا القسم حالياً.</p>
        ) : (
          <div className="space-y-3">
            {filteredRecords.map((rec) => {
              let parsedMeta: { quantity?: string } = {};
              try {
                parsedMeta = rec.meta_json ? JSON.parse(rec.meta_json) : {};
              } catch {
                parsedMeta = {};
              }

              return (
                <div key={rec.id} className="rounded-lg border border-[#2D1F45] bg-[#060508] p-4 space-y-2 text-xs">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <span className="font-mono text-[#E2C26D]">{rec.reference_code}</span>
                      <span className="font-bold text-neutral-100">{rec.title}</span>
                    </div>
                    <div className="flex items-center gap-2">
                      {parsedMeta.quantity && (
                        <span className="px-2.5 py-0.5 rounded border border-[#D4AF37]/45 bg-[#1B0F2E] text-[#D4AF37] font-mono">
                          الكمية: {parsedMeta.quantity}
                        </span>
                      )}
                      <span className="px-2.5 py-0.5 rounded border border-[#6D28D9]/40 bg-[#120D1A] text-neutral-300">
                        {rec.priority}
                      </span>
                    </div>
                  </div>
                  <p className="text-neutral-300 leading-relaxed whitespace-pre-line">{rec.details}</p>
                  {rec.media_url && (
                    <div className="pt-1">
                      {/\.(mp4|webm)(\?.*)?$/i.test(rec.media_url) ? (
                        <video src={rec.media_url} controls className="max-h-48 w-full max-w-sm rounded border border-[#2D1F45]" />
                      ) : (
                        <img src={rec.media_url} alt={rec.title} className="max-h-48 w-auto rounded border border-[#2D1F45] object-contain" />
                      )}
                    </div>
                  )}
                  <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-[#2D1F45]/60 text-[11px] text-neutral-400">
                    <span>بواسطة: {rec.created_by_name} · {formatDateAr(rec.created_at)}</span>
                    <div className="flex items-center gap-2">
                      <select
                        value={rec.status}
                        onChange={(e) =>
                          handleStatusChange(rec.id, e.target.value as SpecializationRecord['status'])
                        }
                        className="rounded border border-[#2D1F45] bg-[#120D1A] px-2 py-1 text-neutral-200"
                      >
                        <option value="open">مفتوح</option>
                        <option value="in_progress">قيد التنفيذ</option>
                        <option value="completed">مكتمل</option>
                        <option value="archived">مؤرشف</option>
                      </select>
                      <button
                        type="button"
                        onClick={() => handleDeleteRecord(rec.id)}
                        className="p-1 text-neutral-400 hover:text-red-400 cursor-pointer"
                        title="حذف"
                      >
                        <Trash2 className="h-4 w-4" />
                      </button>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}
