import { GOV_EMBLEM_SRC } from '../components/Header.tsx';

export type ExportFormat = 'pdf' | 'png' | 'jpg' | 'webp';

export interface ExportDocumentPayload {
  docType: string;
  subjectName: string;
  docNumber: string;
  title: string;
  issuedBy: string;
  dateLabel?: string;
  fields: Array<{ label: string; value: string }>;
  bodyText: string;
}

function wrapArabicLines(
  ctx: CanvasRenderingContext2D,
  text: string,
  maxWidth: number
): string[] {
  const paragraphs = text.split('\n');
  const lines: string[] = [];

  for (const para of paragraphs) {
    const trimmed = para.trim();
    if (!trimmed) {
      lines.push('');
      continue;
    }
    const words = trimmed.split(/\s+/);
    let current = '';
    for (const word of words) {
      const test = current ? `${current} ${word}` : word;
      if (ctx.measureText(test).width > maxWidth && current) {
        lines.push(current);
        current = word;
      } else {
        current = test;
      }
    }
    if (current) lines.push(current);
  }
  return lines;
}

function loadEmblemImage(): Promise<HTMLImageElement | null> {
  return new Promise((resolve) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => resolve(img);
    img.onerror = () => resolve(null);
    img.src = GOV_EMBLEM_SRC;
  });
}

function buildRasterPdfFromJpeg(jpegBytes: Uint8Array, imgW: number, imgH: number): Blob {
  // Single-page read-only image PDF (non-editable, non-copyable text)
  const pageW = 595;
  const pageH = Math.round((imgH / imgW) * pageW);

  const encoder = new TextEncoder();
  const chunks: Uint8Array[] = [];
  const offsets: number[] = [0];
  let byteLen = 0;

  const pushStr = (s: string) => {
    const b = encoder.encode(s);
    chunks.push(b);
    byteLen += b.length;
  };
  const pushBytes = (b: Uint8Array) => {
    chunks.push(b);
    byteLen += b.length;
  };

  pushStr('%PDF-1.4\n%\xFF\xFF\xFF\xFF\n');

  offsets.push(byteLen);
  pushStr('1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n');

  offsets.push(byteLen);
  pushStr('2 0 obj\n<< /Type /Pages /Kids [3 0 R] /Count 1 >>\nendobj\n');

  offsets.push(byteLen);
  pushStr(
    `3 0 obj\n<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${pageW} ${pageH}] /Resources << /XObject << /Im0 4 0 R >> >> /Contents 5 0 R >>\nendobj\n`
  );

  offsets.push(byteLen);
  pushStr(
    `4 0 obj\n<< /Type /XObject /Subtype /Image /Width ${imgW} /Height ${imgH} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${jpegBytes.length} >>\nstream\n`
  );
  pushBytes(jpegBytes);
  pushStr('\nendstream\nendobj\n');

  const contentStream = `q\n${pageW} 0 0 ${pageH} 0 0 cm\n/Im0 Do\nQ\n`;
  offsets.push(byteLen);
  pushStr(`5 0 obj\n<< /Length ${contentStream.length} >>\nstream\n${contentStream}endstream\nendobj\n`);

  const xrefPos = byteLen;
  pushStr(`xref\n0 6\n0000000000 65535 f \n`);
  for (let i = 1; i <= 5; i++) {
    pushStr(`${String(offsets[i]).padStart(10, '0')} 00000 n \n`);
  }
  pushStr(`trailer\n<< /Size 6 /Root 1 0 R >>\nstartxref\n${xrefPos}\n%%EOF`);

  const combined = new Uint8Array(byteLen);
  let cursor = 0;
  for (const c of chunks) {
    combined.set(c, cursor);
    cursor += c.length;
  }
  return new Blob([combined], { type: 'application/pdf' });
}

export async function exportProtectedDocument(
  payload: ExportDocumentPayload,
  format: ExportFormat
): Promise<void> {
  const width = 1240;
  const padding = 72;
  const contentWidth = width - padding * 2;
  const today = new Date().toISOString().slice(0, 10);
  const dateLabel = payload.dateLabel || today;

  // Measure lines first to compute exact height
  const measureCanvas = document.createElement('canvas');
  const mCtx = measureCanvas.getContext('2d')!;
  mCtx.font = '24px "IBM Plex Sans Arabic", "Cairo", sans-serif';
  const bodyLines = wrapArabicLines(mCtx, payload.bodyText || '', contentWidth - 40);

  const fieldsHeight = payload.fields.length * 46 + (payload.fields.length > 0 ? 32 : 0);
  const bodyHeight = Math.max(160, bodyLines.length * 38 + 48);
  const height = Math.max(1150, 420 + fieldsHeight + bodyHeight + 210);

  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d')!;

  // Background
  ctx.fillStyle = '#060508';
  ctx.fillRect(0, 0, width, height);

  // Subtle decorative purple & gold double border
  ctx.strokeStyle = 'rgba(212, 175, 55, 0.5)';
  ctx.lineWidth = 3;
  ctx.strokeRect(28, 28, width - 56, height - 56);
  ctx.strokeStyle = 'rgba(124, 58, 237, 0.35)';
  ctx.lineWidth = 1.5;
  ctx.strokeRect(40, 40, width - 80, height - 80);

  // Header container
  ctx.fillStyle = '#120D1A';
  ctx.fillRect(42, 42, width - 84, 170);

  const emblem = await loadEmblemImage();
  if (emblem) {
    ctx.drawImage(emblem, width - padding - 108, 72, 108, 108);
  }

  ctx.direction = 'rtl';
  ctx.textAlign = 'right';

  // Official Header Title
  ctx.fillStyle = '#D4AF37';
  ctx.font = 'bold 20px "Cairo", sans-serif';
  ctx.fillText('حكومة RP GRAND KSA1 — الوثائق الرسمية المعتمدة', width - padding - 132, 104);

  ctx.fillStyle = '#F5F3F7';
  ctx.font = 'bold 34px "Cairo", sans-serif';
  ctx.fillText(payload.docType, width - padding - 132, 152);

  ctx.fillStyle = '#B8B0C4';
  ctx.font = '18px "IBM Plex Sans Arabic", sans-serif';
  ctx.fillText(`الجهة المصدرة: ${payload.issuedBy}`, width - padding - 132, 190);

  // Left-aligned serial number & date with proper RTL isolation
  ctx.textAlign = 'left';
  ctx.fillStyle = '#D4AF37';
  ctx.font = 'bold 20px "IBM Plex Mono", monospace';
  ctx.fillText(payload.docNumber, padding, 114);
  ctx.fillStyle = '#D4CFE0';
  ctx.font = '18px "IBM Plex Sans Arabic", "Cairo", sans-serif';
  ctx.fillText(`\u200Fالتاريخ: ${dateLabel}`, padding, 148);

  // Document Main Title
  let y = 270;
  ctx.textAlign = 'right';
  ctx.fillStyle = '#F5F3F7';
  ctx.font = 'bold 30px "Cairo", sans-serif';
  const titleLines = wrapArabicLines(ctx, payload.title, contentWidth);
  for (const tl of titleLines) {
    ctx.fillText(tl, width - padding, y);
    y += 42;
  }

  // Divider
  y += 10;
  ctx.strokeStyle = 'rgba(124, 58, 237, 0.35)';
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.moveTo(padding, y);
  ctx.lineTo(width - padding, y);
  ctx.stroke();
  y += 38;

  // Structured Fields
  if (payload.fields.length > 0) {
    ctx.fillStyle = '#120D1A';
    ctx.fillRect(padding, y - 24, contentWidth, payload.fields.length * 46 + 22);
    ctx.strokeStyle = 'rgba(212, 175, 55, 0.25)';
    ctx.strokeRect(padding, y - 24, contentWidth, payload.fields.length * 46 + 22);

    for (const f of payload.fields) {
      ctx.textAlign = 'right';
      ctx.fillStyle = '#D4AF37';
      ctx.font = 'bold 20px "IBM Plex Sans Arabic", sans-serif';
      ctx.fillText(`${f.label}:`, width - padding - 20, y + 8);

      ctx.fillStyle = '#F5F3F7';
      ctx.font = '20px "IBM Plex Sans Arabic", sans-serif';
      ctx.fillText(f.value, width - padding - 240, y + 8);
      y += 46;
    }
    y += 28;
  }

  // Body Text
  ctx.textAlign = 'right';
  ctx.fillStyle = '#E5E1EC';
  ctx.font = '24px "IBM Plex Sans Arabic", sans-serif';
  for (const line of bodyLines) {
    if (line === '') {
      y += 20;
    } else {
      ctx.fillText(line, width - padding, y);
      y += 38;
    }
  }

  // Footer Signature & Official Seal Placeholder Block
  const footerY = height - 165;
  ctx.strokeStyle = 'rgba(212, 175, 55, 0.35)';
  ctx.beginPath();
  ctx.moveTo(padding, footerY);
  ctx.lineTo(width - padding, footerY);
  ctx.stroke();

  ctx.save();
  ctx.setLineDash([6, 6]);
  ctx.strokeStyle = 'rgba(212, 175, 55, 0.55)';
  ctx.strokeRect(width - padding - 320, footerY + 22, 320, 82);
  ctx.restore();

  ctx.textAlign = 'center';
  ctx.fillStyle = '#D4AF37';
  ctx.font = 'bold 20px "Cairo", sans-serif';
  ctx.fillText('الختم هنا - التوقيع هنا', width - padding - 160, footerY + 58);
  ctx.fillStyle = '#B8B0C4';
  ctx.font = '15px "IBM Plex Sans Arabic", sans-serif';
  ctx.fillText(`${payload.issuedBy} — حكومة RP GRAND KSA1`, width - padding - 160, footerY + 86);

  ctx.textAlign = 'left';
  ctx.fillStyle = '#B8B0C4';
  ctx.font = '16px "IBM Plex Mono", monospace';
  ctx.fillText(`REF: ${payload.docNumber} | ${dateLabel}`, padding, footerY + 42);
  ctx.fillStyle = '#8F859E';
  ctx.font = '15px "IBM Plex Sans Arabic", "Cairo", sans-serif';
  ctx.fillText('\u200Fوثيقة محمية للقراءة فقط — غير قابلة للتعديل', padding, footerY + 74);

  // Subtle Diagonal Watermark across page
  ctx.save();
  ctx.translate(width / 2, height / 2);
  ctx.rotate(-0.45);
  ctx.textAlign = 'center';
  ctx.fillStyle = 'rgba(212, 175, 55, 0.065)';
  ctx.font = 'bold 54px "Cairo", sans-serif';
  ctx.fillText('حكومة RP GRAND KSA1 · وثيقة رسمية', 0, -140);
  ctx.fillText(`رقم التحقق: ${payload.docNumber}`, 0, 40);
  ctx.fillText('للقراءة فقط — محمية من التعديل', 0, 220);
  ctx.restore();

  const safeType = payload.docType.replace(/\s+/g, '-');
  const safeName = payload.subjectName.replace(/\s+/g, '-').slice(0, 35);
  const filename = `${safeType}-${safeName}-${today}.${format}`;

  if (format === 'pdf') {
    const jpegDataUrl = canvas.toDataURL('image/jpeg', 0.92);
    const base64 = jpegDataUrl.split(',')[1];
    const raw = atob(base64);
    const jpegBytes = new Uint8Array(raw.length);
    for (let i = 0; i < raw.length; i++) {
      jpegBytes[i] = raw.charCodeAt(i);
    }
    const pdfBlob = buildRasterPdfFromJpeg(jpegBytes, width, height);
    const url = URL.createObjectURL(pdfBlob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 2000);
    return;
  }

  const mime =
    format === 'png' ? 'image/png' : format === 'webp' ? 'image/webp' : 'image/jpeg';
  const dataUrl = canvas.toDataURL(mime, 0.94);
  const a = document.createElement('a');
  a.href = dataUrl;
  a.download = filename;
  a.click();
}
