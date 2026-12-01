import { useCallback, useEffect, useMemo, useState, type ChangeEvent, type FormEvent } from 'react';
import {
  Download,
  Eye,
  FileCheck2,
  FileImage,
  FileText,
  Film,
  FolderArchive,
  Search,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import { apiRequest, getAuthToken } from '../api.ts';
import {
  type AuthUser,
  type EntityDocument,
  type Ministry,
  formatDateAr,
} from '../types.ts';
import { ExportMenu } from './ExportMenu.tsx';

interface EntityDocumentsPanelProps {
  authUser: AuthUser;
  ministries?: Ministry[];
  fixedMinistryId?: number | null;
  fixedScope?: string;
  allowUpload: boolean;
  canDelete?: boolean;
  title?: string;
  subtitle?: string;
}

const SCOPE_LABELS: Array<{ key: string; label: string }> = [
  { key: 'all', label: 'عام للجهة (كل منسوبي الجهة)' },
  { key: 'law_justice', label: 'القضاء والقضايا فقط' },
  { key: 'guard_security', label: 'الحرس الملكي والعمليات فقط' },
  { key: 'advisory', label: 'التقارير الاستشارية فقط' },
  { key: 'executive', label: 'المجلس الحكومي فقط' },
  { key: 'oversight', label: 'الوساطة والحكامة فقط' },
  { key: 'finance_market', label: 'المالية والأسواق فقط' },
  { key: 'hr_employment', label: 'التشغيل والتأهيل فقط' },
  { key: 'culture_media', label: 'الثقافة والإعلام فقط' },
  { key: 'interior_admin', label: 'الشؤون الداخلية فقط' },
  { key: 'parliament', label: 'المداولات البرلمانية فقط' },
];

const DOC_TYPES = [
  'تقرير رسمي',
  'محضر ضبط / قضية',
  'مهمة حراسة',
  'قرار وزاري',
  'مذكرة استشارية',
  'تعميم / مرفق إداري',
  'مستند رسمي',
];

function formatBytes(bytes: number): string {
  if (!bytes || bytes < 1024) return `${bytes || 0} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export function EntityDocumentsPanel({
  authUser,
  ministries = [],
  fixedMinistryId,
  fixedScope,
  allowUpload,
  canDelete = false,
  title = 'مركز الوثائق والمذكرات والوسائط',
  subtitle = 'رفع وحفظ المذكرات والصور والفيديوهات والوثائق بصيغ PDF و PNG و JPG و WEBP و MP4 و WEBM.',
}: EntityDocumentsPanelProps) {
  const isSupreme = authUser.role === 'supreme_admin';
  const [docs, setDocs] = useState<EntityDocument[]>([]);
  const [loading, setLoading] = useState(true);
  const [uploading, setUploading] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  const [searchQuery, setSearchQuery] = useState('');
  const [entityFilter, setEntityFilter] = useState<string>(
    fixedMinistryId ? String(fixedMinistryId) : 'all'
  );

  // Upload form
  const [docTitle, setDocTitle] = useState('');
  const [docType, setDocType] = useState(DOC_TYPES[0]);
  const [docNotes, setDocNotes] = useState('');
  const [targetMinistryId, setTargetMinistryId] = useState<string>(
    fixedMinistryId ? String(fixedMinistryId) : authUser.ministry_id ? String(authUser.ministry_id) : ''
  );
  const [docScope, setDocScope] = useState<string>(fixedScope || 'all');
  const [selectedFile, setSelectedFile] = useState<{
    name: string;
    size: number;
    base64: string;
  } | null>(null);

  // Authenticated Preview Modal
  const [previewDoc, setPreviewDoc] = useState<{
    doc: EntityDocument;
    objectUrl: string;
  } | null>(null);
  const [previewLoadingId, setPreviewLoadingId] = useState<number | null>(null);

  useEffect(() => {
    return () => {
      if (previewDoc?.objectUrl) {
        URL.revokeObjectURL(previewDoc.objectUrl);
      }
    };
  }, [previewDoc]);

  const loadDocuments = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const qs = fixedMinistryId ? `?ministry_id=${fixedMinistryId}` : '';
      const res = await apiRequest<{ documents: EntityDocument[] }>(`/api/documents${qs}`);
      setDocs(res.documents || []);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'تعذر تحميل أرشيف الوثائق.');
    } finally {
      setLoading(false);
    }
  }, [fixedMinistryId]);

  useEffect(() => {
    loadDocuments();
  }, [loadDocuments]);

  const handleFileChange = (e: ChangeEvent<HTMLInputElement>) => {
    setError('');
    const file = e.target.files?.[0];
    if (!file) {
      setSelectedFile(null);
      return;
    }

    const lower = file.name.toLowerCase();
    const validExt =
      lower.endsWith('.pdf') ||
      lower.endsWith('.png') ||
      lower.endsWith('.jpg') ||
      lower.endsWith('.jpeg') ||
      lower.endsWith('.webp') ||
      lower.endsWith('.mp4') ||
      lower.endsWith('.webm');

    if (!validExt) {
      setError('الصيغ المسموحة فقط هي: PDF, PNG, JPG, WEBP, MP4, WEBM.');
      e.target.value = '';
      setSelectedFile(null);
      return;
    }

    if (file.size > 10 * 1024 * 1024) {
      setError('حجم الملف يتجاوز الحد الأقصى المسموح (10 ميجابايت).');
      e.target.value = '';
      setSelectedFile(null);
      return;
    }

    const reader = new FileReader();
    reader.onload = () => {
      const result = typeof reader.result === 'string' ? reader.result : '';
      setSelectedFile({ name: file.name, size: file.size, base64: result });
    };
    reader.onerror = () => {
      setError('تعذر قراءة الملف المختار.');
    };
    reader.readAsDataURL(file);
  };

  const handleUpload = async (e: FormEvent) => {
    e.preventDefault();
    if (!selectedFile) {
      setError('يرجى اختيار ملف بصيغة PDF أو صورة أو فيديو (MP4/WEBM).');
      return;
    }
    setUploading(true);
    setError('');
    setNotice('');
    try {
      const effectiveMinId = fixedMinistryId
        ? fixedMinistryId
        : isSupreme
        ? targetMinistryId
          ? Number(targetMinistryId)
          : null
        : authUser.ministry_id;

      const res = await apiRequest<{ document: EntityDocument; driveMessage?: string }>('/api/documents', {
        method: 'POST',
        body: JSON.stringify({
          title: docTitle.trim(),
          doc_type: docType,
          notes: docNotes.trim(),
          ministry_id: effectiveMinId,
          specialization_scope: fixedScope || docScope,
          filename: selectedFile.name,
          fileBase64: selectedFile.base64,
        }),
      });

      setNotice(
        `تم حفظ وتوثيق المستند برقم تسلسلي: ${res.document.serial_number} (${res.document.drive_folder})`
      );
      setDocTitle('');
      setDocNotes('');
      setSelectedFile(null);
      await loadDocuments();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'تعذر رفع المستند.');
    } finally {
      setUploading(false);
    }
  };

  const fetchAuthorizedBlob = async (doc: EntityDocument, download: boolean) => {
    const token = getAuthToken();
    const headers: Record<string, string> = {};
    if (token) {
      headers.Authorization = `Bearer ${token}`;
    }
    const url = `/api/documents/${doc.id}/file${download ? '?download=1' : ''}`;
    const res = await fetch(url, { headers });
    if (!res.ok) {
      let msg = 'تعذر الوصول إلى الملف.';
      try {
        const data = (await res.json()) as { error?: string };
        if (data.error) msg = data.error;
      } catch {
        // ignore
      }
      throw new Error(msg);
    }
    return await res.blob();
  };

  const handleOpenPreview = async (doc: EntityDocument) => {
    setPreviewLoadingId(doc.id);
    setError('');
    try {
      const blob = await fetchAuthorizedBlob(doc, false);
      if (previewDoc?.objectUrl) {
        URL.revokeObjectURL(previewDoc.objectUrl);
      }
      const objectUrl = URL.createObjectURL(blob);
      setPreviewDoc({ doc, objectUrl });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'تعذر معاينة الملف.');
    } finally {
      setPreviewLoadingId(null);
    }
  };

  const handleDownload = async (doc: EntityDocument) => {
    setPreviewLoadingId(doc.id);
    setError('');
    try {
      const blob = await fetchAuthorizedBlob(doc, true);
      const objectUrl = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = objectUrl;
      a.download = `${doc.serial_number}-${doc.filename}`;
      a.click();
      setTimeout(() => URL.revokeObjectURL(objectUrl), 2000);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'تعذر تحميل الملف.');
    } finally {
      setPreviewLoadingId(null);
    }
  };

  const handleDelete = async (doc: EntityDocument) => {
    setError('');
    setNotice('');
    try {
      await apiRequest(`/api/documents/${doc.id}`, { method: 'DELETE' });
      setNotice(`تم حذف الوثيقة ${doc.serial_number} من الأرشيف.`);
      await loadDocuments();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'تعذر حذف الوثيقة.');
    }
  };

  const filteredDocs = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return docs.filter((d) => {
      if (!fixedMinistryId && entityFilter !== 'all') {
        if (entityFilter === 'gov_general') {
          if (d.ministry_id !== null) return false;
        } else if (String(d.ministry_id) !== entityFilter) {
          return false;
        }
      }
      if (!q) return true;
      return (
        d.serial_number.toLowerCase().includes(q) ||
        d.title.toLowerCase().includes(q) ||
        d.entity_name.toLowerCase().includes(q) ||
        d.uploaded_by_name.toLowerCase().includes(q) ||
        d.doc_type.toLowerCase().includes(q)
      );
    });
  }, [docs, searchQuery, entityFilter, fixedMinistryId]);

  const canActDelete = canDelete || isSupreme || (authUser.role === 'minister' && authUser.rank_level !== 25);

  return (
    <div className="rounded-xl border border-[#6D28D9]/45 bg-[#120D1A] p-6 space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-4 pb-3 border-b border-[#2D1F45]">
        <div className="space-y-1">
          <div className="flex items-center gap-2">
            <FolderArchive className="h-4 w-4 text-[#D4AF37]" />
            <h3 className="font-display text-base font-bold text-neutral-50">{title}</h3>
          </div>
          <p className="text-[11px] text-neutral-400">{subtitle}</p>
        </div>

        <div className="flex items-center gap-3">
          <span className="font-mono tabular-nums text-xs text-[#E2C26D] border border-[#D4AF37]/35 bg-[#060508] px-3 py-1.5 rounded-lg">
            {filteredDocs.length} وثيقة
          </span>
          {filteredDocs.length > 0 && (
            <ExportMenu
              label="تصدير فهرس الوثائق"
              payload={{
                docType: 'سجل الأرشيف الإلكتروني الموثق',
                subjectName: fixedMinistryId
                  ? ministries.find((m) => m.id === fixedMinistryId)?.name || 'الجهة'
                  : 'الحكومة',
                docNumber: `ARC-${new Date().toISOString().slice(0, 10)}`,
                title,
                issuedBy: authUser.full_name,
                fields: [
                  { label: 'عدد الوثائق', value: String(filteredDocs.length) },
                  { label: 'الصيغ المعتمدة', value: 'PDF / PNG / JPG / WEBP / MP4 / WEBM' },
                ],
                bodyText: filteredDocs
                  .slice(0, 25)
                  .map(
                    (d, i) =>
                      `${i + 1}. [${d.serial_number}] ${d.title} — ${d.entity_name} (${d.doc_type}) · ${d.uploaded_by_name}`
                  )
                  .join('\n'),
              }}
            />
          )}
        </div>
      </div>

      {error && (
        <div className="rounded-lg border border-red-500/35 bg-red-950/30 px-4 py-2.5 text-xs text-red-300 flex items-center justify-between gap-2">
          <span>{error}</span>
          <button type="button" onClick={() => setError('')} className="cursor-pointer">
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      )}
      {notice && (
        <div className="rounded-lg border border-emerald-500/35 bg-emerald-950/30 px-4 py-2.5 text-xs text-emerald-300 flex items-center justify-between gap-2">
          <span>{notice}</span>
          <button type="button" onClick={() => setNotice('')} className="cursor-pointer">
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      )}

      {/* Upload Form */}
      {allowUpload && (
        <form
          onSubmit={handleUpload}
          className="rounded-xl border border-[#2D1F45] bg-[#060508] p-4 space-y-3 text-xs"
        >
          <div className="flex items-center justify-between gap-2">
            <span className="font-bold text-[#E2C26D] flex items-center gap-1.5">
              <Upload className="h-3.5 w-3.5" />
              <span>رفع وتوثيق ملف جديد (PDF / صور / فيديو MP4-WEBM)</span>
            </span>
            <span className="text-[11px] text-neutral-500">الحد الأقصى 10 ميجابايت</span>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
            <input
              type="text"
              required
              value={docTitle}
              onChange={(e) => setDocTitle(e.target.value)}
              placeholder="عنوان المستند الرسمي..."
              className="rounded-lg border border-[#2D1F45] bg-[#120D1A] px-3 py-2 text-neutral-100 focus:border-[#7C3AED] focus:outline-none"
            />
            <select
              value={docType}
              onChange={(e) => setDocType(e.target.value)}
              className="rounded-lg border border-[#2D1F45] bg-[#120D1A] px-3 py-2 text-neutral-100 focus:border-[#7C3AED] focus:outline-none"
            >
              {DOC_TYPES.map((t) => (
                <option key={t} value={t}>
                  {t}
                </option>
              ))}
            </select>

            {isSupreme && !fixedMinistryId ? (
              <select
                value={targetMinistryId}
                onChange={(e) => setTargetMinistryId(e.target.value)}
                className="rounded-lg border border-[#2D1F45] bg-[#120D1A] px-3 py-2 text-neutral-100 focus:border-[#7C3AED] focus:outline-none"
              >
                <option value="">الأرشيف الحكومي العام (GOV)</option>
                {ministries.map((m) => (
                  <option key={m.id} value={m.id}>
                    {m.name}
                  </option>
                ))}
              </select>
            ) : !fixedScope && (isSupreme || (authUser.role === 'minister' && authUser.rank_level !== 25)) ? (
              <select
                value={docScope}
                onChange={(e) => setDocScope(e.target.value)}
                className="rounded-lg border border-[#2D1F45] bg-[#120D1A] px-3 py-2 text-neutral-100 focus:border-[#7C3AED] focus:outline-none"
              >
                {SCOPE_LABELS.map((sc) => (
                  <option key={sc.key} value={sc.key}>
                    نطاق الرؤية: {sc.label}
                  </option>
                ))}
              </select>
            ) : (
              <input
                type="text"
                value={docNotes}
                onChange={(e) => setDocNotes(e.target.value)}
                placeholder="ملاحظات مختصرة (اختياري)..."
                className="rounded-lg border border-[#2D1F45] bg-[#120D1A] px-3 py-2 text-neutral-100 focus:border-[#7C3AED] focus:outline-none"
              />
            )}
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-3 items-center">
            <label className="md:col-span-2 flex items-center justify-between gap-3 rounded-lg border border-dashed border-[#6D28D9]/55 bg-[#120D1A] px-3.5 py-2.5 cursor-pointer hover:border-[#D4AF37]/60">
              <span className="truncate text-neutral-300">
                {selectedFile
                  ? `${selectedFile.name} (${formatBytes(selectedFile.size)})`
                  : 'اضغط لاختيار ملف (PDF / PNG / JPG / WEBP / MP4 / WEBM)...'}
              </span>
              <input
                type="file"
                accept=".pdf,.png,.jpg,.jpeg,.webp,.mp4,.webm,application/pdf,image/png,image/jpeg,image/webp,video/mp4,video/webm"
                onChange={handleFileChange}
                className="sr-only"
              />
              <span className="px-2.5 py-1 rounded bg-[#1B0F2E] text-[#E2C26D] border border-[#D4AF37]/35 shrink-0">
                اختيار ملف
              </span>
            </label>

            <button
              type="submit"
              disabled={uploading || !selectedFile}
              className="py-2.5 px-4 rounded-lg bg-[#6D28D9] hover:bg-[#7C3AED] text-white border border-[#D4AF37]/45 font-bold cursor-pointer transition-colors disabled:opacity-50"
            >
              {uploading ? 'جاري التوثيق والرفع...' : 'توثيق وحفظ المستند'}
            </button>
          </div>
        </form>
      )}

      {/* Search & Filter */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-3 text-xs">
        <div className="md:col-span-2 relative">
          <Search className="h-3.5 w-3.5 text-neutral-400 absolute right-3 top-2.5 pointer-events-none" />
          <input
            type="search"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="بحث بالرقم التسلسلي (GOV-...) أو العنوان أو الرافع..."
            className="w-full rounded-lg border border-[#2D1F45] bg-[#060508] pr-9 pl-3 py-2 text-neutral-100 focus:border-[#7C3AED] focus:outline-none"
          />
        </div>
        {!fixedMinistryId && ministries.length > 0 && (isSupreme || authUser.rank_level === 30) && (
          <select
            value={entityFilter}
            onChange={(e) => setEntityFilter(e.target.value)}
            className="rounded-lg border border-[#2D1F45] bg-[#060508] px-3 py-2 text-neutral-100 focus:border-[#7C3AED] focus:outline-none"
          >
            <option value="all">كل الجهات والوزارات</option>
            <option value="gov_general">الحكومة العامة (GOV)</option>
            {ministries.map((m) => (
              <option key={m.id} value={m.id}>
                {m.name}
              </option>
            ))}
          </select>
        )}
      </div>

      {/* Documents List */}
      {loading ? (
        <p className="py-6 text-center text-xs text-neutral-400">جاري تحميل الوثائق الموثقة...</p>
      ) : filteredDocs.length === 0 ? (
        <div className="rounded-lg border border-[#2D1F45] bg-[#060508] p-6 text-center text-xs text-neutral-400">
          لا توجد وثائق مرفوعة ضمن هذا النطاق بعد.
        </div>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full text-right text-xs">
            <thead>
              <tr className="border-b border-[#2D1F45] bg-[#0B0810] text-neutral-400">
                <th className="py-2.5 px-3">الرقم التسلسلي</th>
                <th className="py-2.5 px-3">العنوان والنوع</th>
                <th className="py-2.5 px-3">الجهة ومجلد الحفظ</th>
                <th className="py-2.5 px-3">الرافع</th>
                <th className="py-2.5 px-3">التاريخ</th>
                <th className="py-2.5 px-3">إجراءات</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#2D1F45]/70">
              {filteredDocs.map((d) => {
                const isPdf = d.mime_type === 'application/pdf';
                const isVideo = d.mime_type.startsWith('video/');
                return (
                  <tr key={d.id} className="hover:bg-[#1A1128]/40">
                    <td className="py-2.5 px-3 font-mono tabular-nums text-[#E2C26D] whitespace-nowrap">
                      {d.serial_number}
                    </td>
                    <td className="py-2.5 px-3">
                      <div className="flex items-center gap-2">
                        {isPdf ? (
                          <FileText className="h-4 w-4 text-[#D4AF37] shrink-0" />
                        ) : isVideo ? (
                          <Film className="h-4 w-4 text-emerald-400 shrink-0" />
                        ) : (
                          <FileImage className="h-4 w-4 text-[#A78BFA] shrink-0" />
                        )}
                        <div>
                          <p className="font-semibold text-neutral-100">{d.title}</p>
                          <p className="text-[11px] text-neutral-400">
                            {d.doc_type} · {formatBytes(d.file_size)}
                          </p>
                        </div>
                      </div>
                    </td>
                    <td className="py-2.5 px-3">
                      <p className="text-neutral-200">{d.entity_name}</p>
                      <p className="text-[10px] font-mono text-neutral-500" dir="ltr">
                        {d.drive_folder}
                      </p>
                      <p className="text-[10px] text-emerald-300 flex items-center gap-1 mt-0.5">
                        <FileCheck2 className="h-3 w-3" />
                        <span>
                          {d.drive_sync_status === 'synced_to_drive'
                            ? 'مؤرشف محلياً + Drive'
                            : 'موثق ومؤرشف بالخادم'}
                        </span>
                      </p>
                    </td>
                    <td className="py-2.5 px-3 text-neutral-300 whitespace-nowrap">
                      {d.uploaded_by_name}
                    </td>
                    <td className="py-2.5 px-3 text-neutral-400 whitespace-nowrap tabular-nums">
                      {formatDateAr(d.created_at)}
                    </td>
                    <td className="py-2.5 px-3 whitespace-nowrap">
                      <div className="flex items-center gap-1.5">
                        <button
                          type="button"
                          disabled={previewLoadingId === d.id}
                          onClick={() => handleOpenPreview(d)}
                          className="inline-flex items-center gap-1 px-2.5 py-1 rounded border border-[#6D28D9]/50 bg-[#1B0F2E] hover:bg-[#6D28D9] text-neutral-100 cursor-pointer"
                        >
                          <Eye className="h-3 w-3" />
                          <span>عرض</span>
                        </button>
                        <button
                          type="button"
                          disabled={previewLoadingId === d.id}
                          onClick={() => handleDownload(d)}
                          className="inline-flex items-center gap-1 px-2.5 py-1 rounded border border-[#D4AF37]/40 bg-[#060508] hover:bg-[#1A1128] text-[#E2C26D] cursor-pointer"
                        >
                          <Download className="h-3 w-3" />
                          <span>تحميل</span>
                        </button>
                        {canActDelete && (
                          <button
                            type="button"
                            onClick={() => handleDelete(d)}
                            title="حذف الوثيقة"
                            className="p-1.5 rounded text-neutral-400 hover:text-red-400 cursor-pointer"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}

      {/* Authenticated Preview Modal */}
      {previewDoc && (
        <div className="fixed inset-0 z-50 bg-black/80 flex items-center justify-center p-4">
          <div className="w-full max-w-4xl rounded-2xl border border-[#D4AF37]/50 bg-[#0B0810] overflow-hidden shadow-2xl">
            <div className="flex items-center justify-between gap-3 px-5 py-3.5 border-b border-[#2D1F45] bg-[#120D1A]">
              <div className="text-xs">
                <span className="font-mono text-[#E2C26D] ml-2">{previewDoc.doc.serial_number}</span>
                <span className="font-bold text-neutral-100">{previewDoc.doc.title}</span>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => handleDownload(previewDoc.doc)}
                  className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-[#6D28D9] hover:bg-[#7C3AED] text-white text-xs font-semibold cursor-pointer"
                >
                  <Download className="h-3.5 w-3.5" />
                  <span>تنزيل</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    URL.revokeObjectURL(previewDoc.objectUrl);
                    setPreviewDoc(null);
                  }}
                  className="p-1.5 rounded-lg border border-[#2D1F45] text-neutral-300 hover:text-white cursor-pointer"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>
            </div>
            <div className="p-4 bg-[#060508] max-h-[78vh] overflow-auto flex items-center justify-center">
              {previewDoc.doc.mime_type === 'application/pdf' ? (
                <iframe
                  title={previewDoc.doc.serial_number}
                  src={previewDoc.objectUrl}
                  className="w-full h-[70vh] rounded border border-[#2D1F45] bg-white"
                />
              ) : previewDoc.doc.mime_type.startsWith('video/') ? (
                <video
                  src={previewDoc.objectUrl}
                  controls
                  className="max-h-[70vh] w-full max-w-3xl rounded border border-[#2D1F45] bg-black"
                />
              ) : (
                <img
                  src={previewDoc.objectUrl}
                  alt={previewDoc.doc.title}
                  className="max-h-[70vh] w-auto object-contain rounded border border-[#2D1F45]"
                />
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
