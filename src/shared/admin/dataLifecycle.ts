import { z } from 'zod';
import type { LocaleMode } from '../localization/locale.ts';

export const TEST_DATA_ID_PREFIX = 'td_' as const;
export const FACTORY_RESET_KEYWORD = 'RESET' as const;
export const BACKUP_FORMAT_VERSION = 1 as const;
export const MAX_BACKUP_CHUNK_CHARS = 380_000;

export function isTestDataId(id?: string | null): boolean {
  return typeof id === 'string' && id.startsWith(TEST_DATA_ID_PREFIX);
}

export function validateFactoryResetConfirmation(input: string): boolean {
  return input.trim() === FACTORY_RESET_KEYWORD;
}

export type TrashResourceType =
  | 'DEPARTMENT'
  | 'HOLIDAY'
  | 'CLIENT'
  | 'INQUIRY'
  | 'OPPOSING_PARTY'
  | 'CONFLICT_CHECK'
  | 'CONSULTATION'
  | 'MATTER'
  | 'MATTER_PROCEEDING'
  | 'CASE_REFERENCE'
  | 'MATTER_PARTY'
  | 'MATTER_NOTE'
  | 'TASK'
  | 'DEADLINE'
  | 'CALENDAR_EVENT'
  | 'DOCUMENT'
  | 'THREAD'
  | 'NOTIFICATION'
  | 'INVOICE'
  | 'EXPENSE'
  | 'KNOWLEDGE_SOURCE'
  | 'AI_SESSION'
  | 'AI_DRAFT'
  | 'INVITATION';

export const TRASH_RESOURCE_LABELS_FA: Record<TrashResourceType, string> = {
  DEPARTMENT: 'دپارتمان تخصصی',
  HOLIDAY: 'روز تعطیل دفتر',
  CLIENT: 'موکل',
  INQUIRY: 'استعلام پذیرش',
  OPPOSING_PARTY: 'طرف مقابل / ذی‌نفع',
  CONFLICT_CHECK: 'بررسی تعارض منافع',
  CONSULTATION: 'نوبت مشاوره',
  MATTER: 'پرونده حقوقی',
  MATTER_PROCEEDING: 'مرحله رسیدگی پرونده',
  CASE_REFERENCE: 'شماره پرونده دادگستری',
  MATTER_PARTY: 'شخص مرتبط در پرونده',
  MATTER_NOTE: 'یادداشت داخلی پرونده',
  TASK: 'وظیفه و اقدام',
  DEADLINE: 'مهلت و موعد قانونی',
  CALENDAR_EVENT: 'رویداد تقویم',
  DOCUMENT: 'سند و فایل پرونده',
  THREAD: 'رشته پیام',
  NOTIFICATION: 'اعلان',
  INVOICE: 'صورت‌حساب مالی',
  EXPENSE: 'هزینه پرونده',
  KNOWLEDGE_SOURCE: 'منبع دانش حقوقی',
  AI_SESSION: 'نشست دستیار هوشمند',
  AI_DRAFT: 'پیش‌نویس هوشمند',
  INVITATION: 'دعوت‌نامه همکاری',
};

export const TRASH_RESOURCE_LABELS_EN: Record<TrashResourceType, string> = {
  DEPARTMENT: 'Practice Department',
  HOLIDAY: 'Firm Holiday',
  CLIENT: 'Client Record',
  INQUIRY: 'Intake Inquiry',
  OPPOSING_PARTY: 'Opposing Party',
  CONFLICT_CHECK: 'Conflict Check',
  CONSULTATION: 'Consultation Appointment',
  MATTER: 'Legal Matter',
  MATTER_PROCEEDING: 'Court Proceeding',
  CASE_REFERENCE: 'Official Case Reference',
  MATTER_PARTY: 'Matter Party',
  MATTER_NOTE: 'Internal Matter Note',
  TASK: 'Task',
  DEADLINE: 'Statutory Deadline',
  CALENDAR_EVENT: 'Calendar Event',
  DOCUMENT: 'Vault Document',
  THREAD: 'Message Thread',
  NOTIFICATION: 'Notification',
  INVOICE: 'Invoice',
  EXPENSE: 'Case Expense',
  KNOWLEDGE_SOURCE: 'Knowledge Source',
  AI_SESSION: 'AI Assistant Session',
  AI_DRAFT: 'AI Legal Draft',
  INVITATION: 'Team Invitation',
};

export function getTrashResourceLabel(type: TrashResourceType, locale: LocaleMode = 'fa'): string {
  return (locale === 'en' ? TRASH_RESOURCE_LABELS_EN : TRASH_RESOURCE_LABELS_FA)[type] ?? type;
}

export interface TrashEntryRecord {
  trashId: string;
  firmId: string;
  firmOwnerUid: string;
  resourceType: TrashResourceType;
  collectionPath: string;
  originalId: string;
  title: string;
  subtitle?: string;
  isTestData: boolean;
  payloadJson: string;
  deletedByUid: string;
  deletedByName: string;
  staffAccessUids: string[];
  createdByUid: string;
  deletedAtIso?: string;
}

export interface BackupMetadataRecord {
  backupId: string;
  firmId: string;
  firmOwnerUid: string;
  label: string;
  backupKind: 'MANUAL' | 'PRE_RESET' | 'PRE_RESTORE' | 'EXPORT_ONLY';
  storageTarget: 'CLOUD_VAULT' | 'LOCAL_AND_CLOUD';
  includeTestData: boolean;
  totalRecords: number;
  totalChunks: number;
  totalBytes: number;
  checksumSha256: string;
  collectionCountsJson: string;
  createdAtJalali: string;
  createdByUid: string;
  createdByName: string;
  staffAccessUids: string[];
  createdAtIso?: string;
}

export interface DependencyCheckResult {
  allowed: boolean;
  blockingReasons: string[];
  warningNotes: string[];
}

export interface DependencyContext {
  matters?: Array<{
    matterId: string;
    title: string;
    primaryClientId?: string;
    departmentName?: string;
    status: string;
  }>;
  consultations?: Array<{
    consultationId: string;
    clientId?: string;
    clientName: string;
  }>;
  invoices?: Array<{
    invoiceId: string;
    invoiceNumber: string;
    clientId?: string;
    matterId?: string;
    status: string;
    paidAmount: number;
  }>;
  tasks?: Array<{
    taskId: string;
    matterId?: string;
    status: string;
  }>;
  deadlines?: Array<{
    deadlineId: string;
    matterId: string;
    status: string;
  }>;
  documents?: Array<{
    docId: string;
    matterId?: string;
    title: string;
  }>;
  proceedings?: Array<{
    proceedingId: string;
    matterId: string;
    title: string;
  }>;
  caseReferences?: Array<{
    referenceId: string;
    proceedingId: string;
    officialCaseNumber: string;
  }>;
  payments?: Array<{
    paymentId: string;
    invoiceId: string;
  }>;
}

export function checkDeletionDependencies(
  resourceType: TrashResourceType,
  record: Record<string, unknown>,
  ctx: DependencyContext,
  locale: LocaleMode = 'fa',
): DependencyCheckResult {
  const isEn = locale === 'en';
  const blockingReasons: string[] = [];
  const warningNotes: string[] = [];

  if (resourceType === 'DEPARTMENT') {
    const deptName = String(record.name ?? '').trim();
    const linkedMatters = (ctx.matters ?? []).filter(
      (m) => m.departmentName && deptName && m.departmentName === deptName && m.status !== 'ARCHIVED',
    );
    if (linkedMatters.length > 0) {
      blockingReasons.push(
        isEn
          ? `This department is assigned to ${linkedMatters.length} active/open matter(s); reassign those matters first.`
          : `این دپارتمان در ${linkedMatters.length} پرونده فعال/باز استفاده شده است؛ ابتدا دپارتمان پرونده‌ها را تغییر دهید.`,
      );
    }
  } else if (resourceType === 'CLIENT') {
    const clientId = String(record.clientId ?? '');
    const linkedMatters = (ctx.matters ?? []).filter((m) => m.primaryClientId === clientId);
    const linkedInvoices = (ctx.invoices ?? []).filter((i) => i.clientId === clientId && i.status !== 'VOID');
    const linkedConsultations = (ctx.consultations ?? []).filter((c) => c.clientId === clientId);
    if (linkedMatters.length > 0) {
      blockingReasons.push(
        isEn
          ? `${linkedMatters.length} legal matter(s) are linked to this client.`
          : `${linkedMatters.length} پرونده حقوقی به این موکل متصل است.`,
      );
    }
    if (linkedInvoices.length > 0) {
      blockingReasons.push(
        isEn
          ? `${linkedInvoices.length} non-void invoice(s) are linked to this client.`
          : `${linkedInvoices.length} صورت‌حساب مالی (غیرابطال‌شده) به این موکل متصل است.`,
      );
    }
    if (linkedConsultations.length > 0) {
      warningNotes.push(
        isEn
          ? `${linkedConsultations.length} consultation record(s) exist for this client.`
          : `${linkedConsultations.length} نوبت مشاوره با نام این موکل ثبت شده است.`,
      );
    }
  } else if (resourceType === 'MATTER') {
    const matterId = String(record.matterId ?? '');
    const activeInvoices = (ctx.invoices ?? []).filter(
      (i) => i.matterId === matterId && (i.paidAmount > 0 || i.status !== 'VOID'),
    );
    const openTasks = (ctx.tasks ?? []).filter(
      (t) => t.matterId === matterId && t.status !== 'DONE' && t.status !== 'CANCELLED',
    );
    const openDeadlines = (ctx.deadlines ?? []).filter(
      (d) => d.matterId === matterId && d.status === 'OPEN',
    );
    const linkedDocs = (ctx.documents ?? []).filter((d) => d.matterId === matterId);
    if (activeInvoices.length > 0) {
      blockingReasons.push(
        isEn
          ? `${activeInvoices.length} active invoice(s) are linked to this matter.`
          : `${activeInvoices.length} صورت‌حساب مالی فعال به این پرونده متصل است.`,
      );
    }
    if (openTasks.length > 0) {
      blockingReasons.push(
        isEn
          ? `${openTasks.length} open task(s) are linked to this matter.`
          : `${openTasks.length} وظیفه باز به این پرونده متصل است.`,
      );
    }
    if (openDeadlines.length > 0) {
      blockingReasons.push(
        isEn
          ? `${openDeadlines.length} open statutory deadline(s) are linked to this matter.`
          : `${openDeadlines.length} مهلت قانونی باز در این پرونده ثبت شده است.`,
      );
    }
    if (linkedDocs.length > 0) {
      blockingReasons.push(
        isEn
          ? `${linkedDocs.length} vault document(s) are linked to this matter; remove or reassign them first.`
          : `${linkedDocs.length} سند در خزانه به این پرونده متصل است؛ ابتدا اسناد وابسته را حذف یا منتقل کنید.`,
      );
    }
  } else if (resourceType === 'MATTER_PROCEEDING') {
    const proceedingId = String(record.proceedingId ?? '');
    const refs = (ctx.caseReferences ?? []).filter((r) => r.proceedingId === proceedingId);
    if (refs.length > 0) {
      blockingReasons.push(
        isEn
          ? `${refs.length} official case reference(s) are linked to this proceeding.`
          : `${refs.length} شماره پرونده دادگستری به این مرحله رسیدگی متصل است.`,
      );
    }
  } else if (resourceType === 'INVOICE') {
    const invoiceId = String(record.invoiceId ?? '');
    const paidAmount = Number(record.paidAmount ?? 0);
    const linkedPayments = (ctx.payments ?? []).filter((p) => p.invoiceId === invoiceId);
    if (paidAmount > 0 || linkedPayments.length > 0) {
      blockingReasons.push(
        isEn
          ? 'To preserve financial ledger integrity, invoices with recorded payments cannot be deleted directly (void or refund instead).'
          : 'برای حفظ یکپارچگی دفتر کل مالی، صورت‌حساب دارای پرداخت ثبت‌شده قابل حذف مستقیم نیست (می‌توانید باطل/مسترد کنید).',
      );
    }
  } else if (resourceType === 'EXPENSE') {
    const status = String(record.status ?? '');
    if (status === 'BILLED' || status === 'REIMBURSED') {
      blockingReasons.push(
        isEn
          ? 'Billed or reimbursed expenses cannot be deleted.'
          : 'هزینه فاکتور‌شده یا تسویه‌شده قابل حذف نیست.',
      );
    }
  } else if (resourceType === 'AI_DRAFT') {
    const status = String(record.status ?? '');
    if (status === 'FINALIZED') {
      blockingReasons.push(
        isEn
          ? 'Finalized AI drafts (FINALIZED) are legally locked and cannot be deleted.'
          : 'پیش‌نویس نهایی‌شده (FINALIZED) قفل حقوقی دارد و نباید حذف شود.',
      );
    }
  }

  return {
    allowed: blockingReasons.length === 0,
    blockingReasons,
    warningNotes,
  };
}

export type SerializedFirestoreValue =
  | null
  | boolean
  | number
  | string
  | { __type: 'Timestamp'; seconds: number; nanoseconds: number }
  | SerializedFirestoreValue[]
  | { [key: string]: SerializedFirestoreValue };

function isTimestampLike(val: unknown): val is { seconds: number; nanoseconds: number; toDate?: () => Date } {
  return (
    typeof val === 'object' &&
    val !== null &&
    typeof (val as { seconds?: unknown }).seconds === 'number' &&
    typeof (val as { nanoseconds?: unknown }).nanoseconds === 'number' &&
    Object.keys(val as Record<string, unknown>).every((k) => k === 'seconds' || k === 'nanoseconds' || typeof (val as Record<string, unknown>)[k] === 'function')
  );
}

export function serializeBackupValue(val: unknown): SerializedFirestoreValue {
  if (val === null || val === undefined) return null;
  if (typeof val === 'boolean' || typeof val === 'number' || typeof val === 'string') return val;
  if (val instanceof Date) {
    const ms = val.getTime();
    return {
      __type: 'Timestamp',
      seconds: Math.floor(ms / 1000),
      nanoseconds: (ms % 1000) * 1_000_000,
    };
  }
  if (isTimestampLike(val)) {
    return {
      __type: 'Timestamp',
      seconds: val.seconds,
      nanoseconds: val.nanoseconds,
    };
  }
  if (Array.isArray(val)) {
    return val.map((item) => serializeBackupValue(item));
  }
  if (typeof val === 'object') {
    const out: { [key: string]: SerializedFirestoreValue } = {};
    for (const [key, entry] of Object.entries(val as Record<string, unknown>)) {
      if (entry !== undefined && typeof entry !== 'function') {
        out[key] = serializeBackupValue(entry);
      }
    }
    return out;
  }
  return String(val);
}

export function serializeBackupRecord(record: Record<string, unknown>): Record<string, SerializedFirestoreValue> {
  const out: Record<string, SerializedFirestoreValue> = {};
  for (const [k, v] of Object.entries(record)) {
    if (v !== undefined && typeof v !== 'function') {
      out[k] = serializeBackupValue(v);
    }
  }
  return out;
}

export function deserializeBackupValue(
  val: unknown,
  timestampFactory?: (seconds: number, nanoseconds: number) => unknown,
): unknown {
  if (val === null || val === undefined) return val;
  if (Array.isArray(val)) {
    return val.map((item) => deserializeBackupValue(item, timestampFactory));
  }
  if (typeof val === 'object') {
    const obj = val as Record<string, unknown>;
    if (obj.__type === 'Timestamp' && typeof obj.seconds === 'number' && typeof obj.nanoseconds === 'number') {
      if (timestampFactory) {
        return timestampFactory(obj.seconds, obj.nanoseconds);
      }
      return new Date(obj.seconds * 1000 + Math.floor(obj.nanoseconds / 1_000_000));
    }
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(obj)) {
      out[k] = deserializeBackupValue(v, timestampFactory);
    }
    return out;
  }
  return val;
}

export function splitStringIntoChunks(text: string, maxChars = MAX_BACKUP_CHUNK_CHARS): string[] {
  if (maxChars <= 0) {
    throw new Error('maxChars must be positive');
  }
  if (text.length === 0) return [''];
  const chunks: string[] = [];
  for (let offset = 0; offset < text.length; offset += maxChars) {
    chunks.push(text.slice(offset, offset + maxChars));
  }
  return chunks;
}

export function reassembleChunks(chunks: Array<{ chunkIndex: number; payloadPart: string }>): string {
  const sorted = [...chunks].sort((a, b) => a.chunkIndex - b.chunkIndex);
  for (let i = 0; i < sorted.length; i += 1) {
    if (sorted[i]?.chunkIndex !== i) {
      throw new Error(`Backup chunk sequence incomplete at index ${i}`);
    }
  }
  return sorted.map((c) => c.payloadPart).join('');
}

export async function computeSha256Hex(text: string): Promise<string> {
  const encoder = new TextEncoder();
  const bytes = encoder.encode(text);
  const subtle = globalThis.crypto?.subtle;
  if (subtle) {
    const digest = await subtle.digest('SHA-256', bytes);
    return Array.from(new Uint8Array(digest))
      .map((b) => b.toString(16).padStart(2, '0'))
      .join('');
  }
  const nodeCrypto = await import('node:crypto');
  return nodeCrypto.createHash('sha256').update(bytes).digest('hex');
}

export const backupCollectionDumpSchema = z.object({
  path: z.string().min(1),
  documents: z.array(
    z.object({
      id: z.string().min(1).max(128),
      data: z.record(z.string(), z.unknown()),
    }),
  ),
});

export const firmBackupBundleSchema = z.object({
  formatVersion: z.literal(BACKUP_FORMAT_VERSION),
  backupId: z.string().min(1).max(128),
  firmId: z.string().min(1).max(128),
  firmName: z.string().min(1).max(160),
  firmOwnerUid: z.string().min(1).max(128),
  currencyUnit: z.enum(['IRR', 'IRT']),
  label: z.string().min(1).max(180),
  createdAtIso: z.string().min(10),
  createdAtJalali: z.string().min(8).max(24),
  includeTestData: z.boolean(),
  totalRecords: z.number().int().min(0),
  checksumSha256: z.string().length(64).optional(),
  collections: z.array(backupCollectionDumpSchema),
});

export type BackupCollectionDump = z.infer<typeof backupCollectionDumpSchema>;
export type FirmBackupBundle = z.infer<typeof firmBackupBundleSchema>;

export async function buildVerifiedBackupEnvelope(
  bundleWithoutChecksum: Omit<FirmBackupBundle, 'checksumSha256'>,
): Promise<{ bundle: FirmBackupBundle; jsonText: string; checksumSha256: string }> {
  const canonicalPayload = JSON.stringify({
    ...bundleWithoutChecksum,
    checksumSha256: undefined,
  });
  const checksumSha256 = await computeSha256Hex(canonicalPayload);
  const bundle: FirmBackupBundle = {
    ...bundleWithoutChecksum,
    checksumSha256,
  };
  return {
    bundle,
    jsonText: JSON.stringify(bundle, null, 2),
    checksumSha256,
  };
}

export async function parseAndVerifyBackupEnvelope(
  rawJson: string,
  locale: LocaleMode = 'fa',
): Promise<{ valid: true; bundle: FirmBackupBundle } | { valid: false; error: string }> {
  const isEn = locale === 'en';
  let parsed: unknown;
  try {
    parsed = JSON.parse(rawJson);
  } catch {
    return {
      valid: false,
      error: isEn ? 'Backup file does not contain valid JSON.' : 'فایل پشتیبان ساختار JSON معتبری ندارد.',
    };
  }

  const schemaCheck = firmBackupBundleSchema.safeParse(parsed);
  if (!schemaCheck.success) {
    return {
      valid: false,
      error: isEn
        ? 'Backup structure does not match the platform archive specification.'
        : 'ساختار نسخه پشتیبان با فرمت استاندارد نرم‌افزار مطابقت ندارد.',
    };
  }

  const bundle = schemaCheck.data;
  if (bundle.checksumSha256) {
    const canonicalPayload = JSON.stringify({
      ...bundle,
      checksumSha256: undefined,
    });
    const expected = await computeSha256Hex(canonicalPayload);
    if (expected !== bundle.checksumSha256) {
      return {
        valid: false,
        error: isEn
          ? 'Backup integrity check (SHA-256) failed; the archive may be corrupted or modified.'
          : 'کنترل یکپارچگی (SHA-256) نسخه پشتیبان ناموفق بود؛ فایل ممکن است ناقص یا دستکاری شده باشد.',
      };
    }
  }

  return { valid: true, bundle };
}
