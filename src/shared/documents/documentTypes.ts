import { z } from 'zod';
import type { LocaleMode } from '../localization/locale.ts';
import { nonEmptyPersianTextSchema } from '../validation/primitives.ts';

export const DOCUMENT_CATEGORIES = [
  'PLEADING',
  'COURT_ORDER',
  'CONTRACT',
  'EVIDENCE',
  'IDENTITY_KYC',
  'POWER_OF_ATTORNEY',
  'INVOICE_RECEIPT',
  'CLIENT_UPLOAD',
  'OTHER',
] as const;
export type DocumentCategory = (typeof DOCUMENT_CATEGORIES)[number];

export const DOCUMENT_CATEGORY_LABELS_FA: Record<DocumentCategory, string> = {
  PLEADING: 'دادخواست / شکواییه / لایحه',
  COURT_ORDER: 'دادنامه / قرار / ابلاغیه قضایی',
  CONTRACT: 'قرارداد و توافق‌نامه',
  EVIDENCE: 'ادله، اسناد مثبته و استعلامات',
  IDENTITY_KYC: 'مدارک هویتی و احراز هویت',
  POWER_OF_ATTORNEY: 'وکالت‌نامه و قرارداد وکالت',
  INVOICE_RECEIPT: 'فیش پرداخت / هزینه دادرسی / رسید',
  CLIENT_UPLOAD: 'مدارک بارگذاری‌شده توسط موکل',
  OTHER: 'سایر اسناد',
};

export const DOCUMENT_CATEGORY_LABELS_EN: Record<DocumentCategory, string> = {
  PLEADING: 'Petition / Complaint / Brief',
  COURT_ORDER: 'Court Judgment / Order / Notice',
  CONTRACT: 'Contract & Agreement',
  EVIDENCE: 'Evidence & Official Inquiries',
  IDENTITY_KYC: 'Identity & KYC Records',
  POWER_OF_ATTORNEY: 'Power of Attorney & Retainer',
  INVOICE_RECEIPT: 'Payment Slip / Court Fee Receipt',
  CLIENT_UPLOAD: 'Client-Uploaded Document',
  OTHER: 'Other Documents',
};

export function getDocumentCategoryLabel(category: DocumentCategory, locale: LocaleMode = 'fa'): string {
  return (locale === 'en' ? DOCUMENT_CATEGORY_LABELS_EN : DOCUMENT_CATEGORY_LABELS_FA)[category] ?? category;
}

export const DOCUMENT_CONFIDENTIALITY_LEVELS = [
  'INTERNAL_ONLY',
  'LAWYER_ONLY',
  'CLIENT_PORTAL',
] as const;
export type DocumentConfidentiality = (typeof DOCUMENT_CONFIDENTIALITY_LEVELS)[number];

export const DOCUMENT_CONFIDENTIALITY_LABELS_FA: Record<DocumentConfidentiality, string> = {
  INTERNAL_ONLY: 'محرمانه داخلی موسسه',
  LAWYER_ONLY: 'محدود به وکلای پرونده',
  CLIENT_PORTAL: 'قابل مشاهده در پورتال موکل',
};

export const DOCUMENT_CONFIDENTIALITY_LABELS_EN: Record<DocumentConfidentiality, string> = {
  INTERNAL_ONLY: 'Internal Firm Confidential',
  LAWYER_ONLY: 'Assigned Counsel Only',
  CLIENT_PORTAL: 'Visible in Client Portal',
};

export function getDocumentConfidentialityLabel(
  level: DocumentConfidentiality,
  locale: LocaleMode = 'fa',
): string {
  return (locale === 'en' ? DOCUMENT_CONFIDENTIALITY_LABELS_EN : DOCUMENT_CONFIDENTIALITY_LABELS_FA)[level] ?? level;
}

export const OCR_STATUSES = [
  'NOT_STARTED',
  'PROCESSING',
  'COMPLETED',
  'FAILED',
] as const;
export type DocumentOcrStatus = (typeof OCR_STATUSES)[number];

export const OCR_STATUS_LABELS_FA: Record<DocumentOcrStatus, string> = {
  NOT_STARTED: 'استخراج متن انجام نشده',
  PROCESSING: 'در حال پردازش OCR',
  COMPLETED: 'متن استخراج‌شده آماده است',
  FAILED: 'خطا در استخراج متن',
};

export const OCR_STATUS_LABELS_EN: Record<DocumentOcrStatus, string> = {
  NOT_STARTED: 'Text Extraction Not Started',
  PROCESSING: 'Running OCR Extraction',
  COMPLETED: 'Extracted Text Ready',
  FAILED: 'OCR Extraction Failed',
};

export function getOcrStatusLabel(status: DocumentOcrStatus, locale: LocaleMode = 'fa'): string {
  return (locale === 'en' ? OCR_STATUS_LABELS_EN : OCR_STATUS_LABELS_FA)[status] ?? status;
}

export const PORTAL_REQUEST_STATUSES = [
  'NONE',
  'REQUESTED',
  'UPLOADED',
  'REVIEWED',
] as const;
export type PortalRequestStatus = (typeof PORTAL_REQUEST_STATUSES)[number];

export const PORTAL_REQUEST_STATUS_LABELS_FA: Record<PortalRequestStatus, string> = {
  NONE: 'ثبت داخلی',
  REQUESTED: 'در انتظار بارگذاری موکل',
  UPLOADED: 'ارسال‌شده توسط موکل',
  REVIEWED: 'بررسی و تاییدشده',
};

export const PORTAL_REQUEST_STATUS_LABELS_EN: Record<PortalRequestStatus, string> = {
  NONE: 'Internal Upload',
  REQUESTED: 'Awaiting Client Upload',
  UPLOADED: 'Uploaded by Client',
  REVIEWED: 'Reviewed & Verified',
};

export function getPortalRequestStatusLabel(
  status: PortalRequestStatus,
  locale: LocaleMode = 'fa',
): string {
  return (locale === 'en' ? PORTAL_REQUEST_STATUS_LABELS_EN : PORTAL_REQUEST_STATUS_LABELS_FA)[status] ?? status;
}

export const ALLOWED_DOCUMENT_MIME_TYPES = [
  'application/pdf',
  'image/png',
  'image/jpeg',
  'image/webp',
  'text/plain',
] as const;
export type AllowedDocumentMimeType = (typeof ALLOWED_DOCUMENT_MIME_TYPES)[number];

export const MAX_DOCUMENT_SIZE_BYTES = 5 * 1024 * 1024; // 5 MiB
export const DOCUMENT_CHUNK_CHAR_LIMIT = 450_000; // < 500 KB per Firestore doc (1 MiB safe)

export function isAllowedDocumentMimeType(mime: string): mime is AllowedDocumentMimeType {
  return (ALLOWED_DOCUMENT_MIME_TYPES as readonly string[]).includes(mime);
}

export function sanitizeFileName(name: string): string {
  const cleaned = name
    .replace(/[/\\?%*:|"<>]/g, '_')
    .replace(/\.\.+/g, '.')
    .trim();
  return cleaned.slice(0, 180) || 'document.bin';
}

export function splitBase64IntoChunks(
  base64Content: string,
  chunkLimit: number = DOCUMENT_CHUNK_CHAR_LIMIT,
): string[] {
  if (!base64Content) return [''];
  const chunks: string[] = [];
  for (let i = 0; i < base64Content.length; i += chunkLimit) {
    chunks.push(base64Content.slice(i, i + chunkLimit));
  }
  return chunks;
}

export function formatFileSizeFa(bytes: number, locale: LocaleMode = 'fa'): string {
  if (locale === 'en') {
    if (bytes < 1024) return `${bytes} B`;
    if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
    return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
  }
  if (bytes < 1024) return `${bytes} بایت`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} کیلوبایت`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} مگابایت`;
}

export const createDocumentUploadSchema = z.object({
  matterId: z.string().trim().max(128).optional(),
  title: nonEmptyPersianTextSchema(3, 180),
  category: z.enum(DOCUMENT_CATEGORIES),
  confidentiality: z.enum(DOCUMENT_CONFIDENTIALITY_LEVELS),
  fileName: z.string().trim().min(1, 'نام فایل معتبر نیست.').max(180),
  mimeType: z.enum(ALLOWED_DOCUMENT_MIME_TYPES, {
    message: 'تنها قالب‌های PDF، PNG، JPG، WEBP و TXT مجاز هستند.',
  }),
  sizeBytes: z
    .number()
    .int()
    .min(1, 'فایل نمی‌تواند خالی باشد.')
    .max(MAX_DOCUMENT_SIZE_BYTES, 'حداکثر حجم مجاز هر نسخه سند ۵ مگابایت است.'),
  description: z.string().trim().max(1000).optional(),
});

export const createPortalDocumentRequestSchema = z.object({
  matterId: z.string().trim().min(1, 'انتخاب پرونده دارای موکل متصل الزامی است.').max(128),
  title: nonEmptyPersianTextSchema(3, 180),
  category: z.enum(DOCUMENT_CATEGORIES),
  description: z.string().trim().max(1000).optional(),
});

export const ocrExtractRequestSchema = z.object({
  firmId: z
    .string()
    .trim()
    .regex(/^[a-zA-Z0-9_-]{3,128}$/, 'شناسه موسسه حقوقی نامعتبر است.'),
  docId: z
    .string()
    .trim()
    .regex(/^[a-zA-Z0-9_-]{1,128}$/, 'شناسه سند نامعتبر است.')
    .optional(),
  fileName: z.string().trim().min(1).max(180),
  mimeType: z.enum(ALLOWED_DOCUMENT_MIME_TYPES, {
    message: 'نوع فایل برای پردازش OCR پشتیبانی نمی‌شود.',
  }),
  base64Data: z
    .string()
    .min(1, 'محتوای فایل برای استخراج متن خالی است.')
    .max(7_200_000, 'حجم داده بیش از حد مجاز است (حداکثر ۵ مگابایت).'),
  docTitle: z.string().trim().min(1).max(180).optional(),
});
