import { useState } from 'react';
import { ChevronDown, Download } from 'lucide-react';
import {
  exportProtectedDocument,
  type ExportDocumentPayload,
  type ExportFormat,
} from '../utils/exportDocument.ts';

interface ExportMenuProps {
  payload: ExportDocumentPayload;
  label?: string;
}

const FORMATS: Array<{ ext: ExportFormat; label: string }> = [
  { ext: 'pdf', label: 'PDF (وثيقة محمية)' },
  { ext: 'png', label: 'PNG (صورة عالية الدقة)' },
  { ext: 'jpg', label: 'JPG (مناسبة للنشر)' },
  { ext: 'webp', label: 'WEBP (صورة مضغوطة)' },
];

export function ExportMenu({ payload, label = 'تصدير' }: ExportMenuProps) {
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);

  const handleSelect = async (ext: ExportFormat) => {
    setBusy(true);
    setOpen(false);
    try {
      await exportProtectedDocument(payload, ext);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="relative inline-block">
      <button
        type="button"
        disabled={busy}
        onClick={() => setOpen((v) => !v)}
        className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-[#D4AF37] border border-[#D4AF37]/45 hover:bg-[#D4AF37]/10 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-60"
      >
        <Download className="h-3.5 w-3.5" />
        <span>{busy ? 'جاري التصدير...' : label}</span>
        <ChevronDown className="h-3.5 w-3.5" />
      </button>

      {open && (
        <div
          className="absolute left-0 mt-1.5 w-48 rounded-lg border border-[#6D28D9]/50 bg-[#0B0810] py-1 shadow-xl z-50"
          onMouseLeave={() => setOpen(false)}
        >
          {FORMATS.map((fmt) => (
            <button
              key={fmt.ext}
              type="button"
              onClick={() => handleSelect(fmt.ext)}
              className="w-full text-right px-3.5 py-2 text-xs text-neutral-200 hover:bg-[#6D28D9] hover:text-white transition-colors cursor-pointer"
            >
              {fmt.label}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
