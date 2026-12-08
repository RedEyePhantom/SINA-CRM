import { describe, expect, it } from 'vitest';
import {
  ALLOWED_DOCUMENT_MIME_TYPES,
  MAX_DOCUMENT_SIZE_BYTES,
  createDocumentUploadSchema,
  createPortalDocumentRequestSchema,
  formatFileSizeFa,
  isAllowedDocumentMimeType,
  ocrExtractRequestSchema,
  sanitizeFileName,
  splitBase64IntoChunks,
} from '../src/shared/documents/documentTypes.ts';

describe('Document vault validation and chunking helpers', () => {
  it('allows only strictly safe MIME types and rejects HTML/SVG/executables', () => {
    for (const mime of ALLOWED_DOCUMENT_MIME_TYPES) {
      expect(isAllowedDocumentMimeType(mime)).toBe(true);
    }
    expect(isAllowedDocumentMimeType('text/html')).toBe(false);
    expect(isAllowedDocumentMimeType('image/svg+xml')).toBe(false);
    expect(isAllowedDocumentMimeType('application/javascript')).toBe(false);
    expect(isAllowedDocumentMimeType('application/x-msdownload')).toBe(false);
  });

  it('sanitizes dangerous path traversal filenames', () => {
    expect(sanitizeFileName('../../etc/passwd')).not.toContain('/');
    expect(sanitizeFileName('../../etc/passwd')).not.toContain('..');
    expect(sanitizeFileName('  دادخواست<1>.pdf  ')).toBe('دادخواست_1_.pdf');
    expect(sanitizeFileName('')).toBe('document.bin');
  });

  it('splits base64 payloads into <500KB chunks and reassembles identically', () => {
    const sample = 'ABCD1234'.repeat(120_000); // 960,000 chars
    const chunks = splitBase64IntoChunks(sample, 450_000);
    expect(chunks.length).toBe(3);
    expect(chunks[0].length).toBe(450_000);
    expect(chunks[1].length).toBe(450_000);
    expect(chunks[2].length).toBe(60_000);
    expect(chunks.join('')).toBe(sample);
  });

  it('enforces 5 MiB limit and Zod bounds on document uploads, portal requests, and OCR payloads', () => {
    const validUpload = createDocumentUploadSchema.safeParse({
      title: 'دادخواست تجدیدنظرخواهی پرونده ملکی',
      category: 'PLEADING',
      confidentiality: 'INTERNAL_ONLY',
      fileName: 'appeal.pdf',
      mimeType: 'application/pdf',
      sizeBytes: 245_000,
    });
    expect(validUpload.success).toBe(true);

    const oversized = createDocumentUploadSchema.safeParse({
      title: 'فایل حجیم غیرمجاز',
      category: 'EVIDENCE',
      confidentiality: 'INTERNAL_ONLY',
      fileName: 'huge.pdf',
      mimeType: 'application/pdf',
      sizeBytes: MAX_DOCUMENT_SIZE_BYTES + 1,
    });
    expect(oversized.success).toBe(false);

    const badMimeOcr = ocrExtractRequestSchema.safeParse({
      fileName: 'payload.svg',
      mimeType: 'image/svg+xml',
      base64Data: 'PHN2Zz48L3N2Zz4=',
    });
    expect(badMimeOcr.success).toBe(false);

    const validPortalReq = createPortalDocumentRequestSchema.safeParse({
      matterId: 'mat_123',
      title: 'تصویر سند مالکیت شش‌دانگ',
      category: 'EVIDENCE',
    });
    expect(validPortalReq.success).toBe(true);

    expect(formatFileSizeFa(512)).toContain('بایت');
    expect(formatFileSizeFa(2048)).toContain('کیلوبایت');
    expect(formatFileSizeFa(2 * 1024 * 1024)).toContain('مگابایت');
  });
});
