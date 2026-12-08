import type { User } from 'firebase/auth';
import {
  doc,
  serverTimestamp,
  Timestamp,
  writeBatch,
} from 'firebase/firestore';
import { hasPermission } from '../../../shared/auth/roles.ts';
import {
  assertSafeIntegerAmount,
  assertSameCurrencyUnit,
  computeInvoiceTotals,
  createExpenseSchema,
  createInvoiceSchema,
  generateInstallmentSchedule,
  recordPaymentSchema,
  recordRefundSchema,
  type ExpenseCategory,
  type ExpenseStatus,
  type InstallmentStatus,
  type InvoiceLineItem,
  type InvoiceStatus,
  type InvoiceType,
  type LedgerDirection,
  type LedgerEntryType,
  type PaymentEntryKind,
  type PaymentMethod,
  type PaymentStatus,
} from '../../../shared/finance/financeTypes.ts';
import type { CurrencyUnit } from '../../../shared/localization/currency.ts';
import { toPersianDigits } from '../../../shared/localization/jalali.ts';
import {
  getJalaliPartsFromGregorian,
  getTodayTehranGregorianYmd,
} from '../../../shared/schedule/deadlineCalculator.ts';
import { db } from '../../lib/firebase.ts';
import { handleFirestoreError, OperationType } from '../../lib/firestoreErrors.ts';
import type { FirmDoc, FirmMembershipDoc } from '../identity/identityService.ts';
import type { MatterDoc } from '../matters/matterService.ts';

export interface InvoiceDoc {
  invoiceId: string;
  firmId: string;
  firmOwnerUid: string;
  invoiceNumber: string;
  title: string;
  invoiceType: InvoiceType;
  status: InvoiceStatus;
  currencyUnit: CurrencyUnit;
  subtotalAmount: number;
  discountAmount: number;
  taxAmount: number;
  totalAmount: number;
  paidAmount: number;
  refundedAmount: number;
  lineItems: InvoiceLineItem[];
  matterId?: string;
  matterInternalRef?: string;
  matterTitle?: string;
  consultationId?: string;
  clientId?: string;
  clientName: string;
  linkedClientPortalUid?: string;
  clientVisible: boolean;
  issuedDateJalali: string;
  dueDateGregorian: string;
  dueDateJalali: string;
  notes?: string;
  lastPaymentId?: string;
  staffAccessUids: string[];
  createdByUid: string;
  createdByName: string;
  createdAt?: Timestamp;
  updatedAt?: Timestamp;
}

export interface InvoiceInstallmentDoc {
  installmentId: string;
  firmId: string;
  firmOwnerUid: string;
  invoiceId: string;
  invoiceNumber: string;
  installmentNumber: number;
  title: string;
  amount: number;
  paidAmount: number;
  currencyUnit: CurrencyUnit;
  dueDateGregorian: string;
  dueDateJalali: string;
  status: InstallmentStatus;
  matterId?: string;
  linkedClientPortalUid?: string;
  clientVisible: boolean;
  paidAtIso?: string;
  lastPaymentId?: string;
  staffAccessUids: string[];
  createdByUid: string;
  createdAt?: Timestamp;
  updatedAt?: Timestamp;
}

export interface PaymentRecordDoc {
  paymentId: string;
  firmId: string;
  firmOwnerUid: string;
  invoiceId: string;
  invoiceNumber: string;
  installmentId?: string;
  matterId?: string;
  entryKind: PaymentEntryKind;
  paymentMethod: PaymentMethod;
  gatewayMode: 'SANDBOX' | 'MANUAL';
  gatewayName: string;
  status: PaymentStatus;
  amount: number;
  currencyUnit: CurrencyUnit;
  clientName: string;
  linkedClientPortalUid?: string;
  clientVisible: boolean;
  trackingRef: string;
  paidDateJalali: string;
  notes?: string;
  staffAccessUids: string[];
  createdByUid: string;
  createdByName: string;
  createdAt?: Timestamp;
}

export interface CaseExpenseDoc {
  expenseId: string;
  firmId: string;
  firmOwnerUid: string;
  matterId?: string;
  matterInternalRef?: string;
  matterTitle?: string;
  title: string;
  category: ExpenseCategory;
  amount: number;
  currencyUnit: CurrencyUnit;
  isBillableToClient: boolean;
  billedInvoiceId?: string;
  expenseDateGregorian: string;
  expenseDateJalali: string;
  status: ExpenseStatus;
  notes?: string;
  staffAccessUids: string[];
  createdByUid: string;
  createdByName: string;
  createdAt?: Timestamp;
  updatedAt?: Timestamp;
}

export interface LedgerEntryDoc {
  entryId: string;
  firmId: string;
  firmOwnerUid: string;
  entryType: LedgerEntryType;
  direction: LedgerDirection;
  amount: number;
  currencyUnit: CurrencyUnit;
  invoiceId?: string;
  paymentId?: string;
  expenseId?: string;
  matterId?: string;
  matterInternalRef?: string;
  clientName?: string;
  linkedClientPortalUid?: string;
  clientVisible: boolean;
  gatewayMode: 'SANDBOX' | 'MANUAL' | 'NONE';
  occurredDateJalali: string;
  summary: string;
  actorUid: string;
  actorName: string;
  staffAccessUids: string[];
  createdByUid: string;
  createdAt?: Timestamp;
}

export interface SandboxCheckoutResponse {
  gatewayMode: 'SANDBOX';
  gatewayName: string;
  livePspConfigured: boolean;
  sessionId: string;
  sessionToken: string;
  expiresAtIso: string;
  detailFa: string;
  traceId?: string | null;
}

export interface SandboxVerifyResponse {
  status: 'VERIFIED_SANDBOX' | 'FAILED_SANDBOX';
  gatewayMode: 'SANDBOX';
  gatewayName: string;
  firmId: string;
  invoiceId: string;
  installmentId?: string;
  amount: number;
  currencyUnit: CurrencyUnit;
  trackingRef?: string;
  verifiedAtIso: string;
  detailFa: string;
  traceId?: string | null;
}

function generateId(prefix: string): string {
  const rand =
    typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
      ? crypto.randomUUID().replace(/-/g, '').slice(0, 18)
      : `${Date.now()}_${Math.random().toString(36).slice(2, 10)}`;
  return `${prefix}_${rand}`;
}

function buildInvoiceNumber(jalaliYear: number): string {
  const randomCode = Math.floor(1000 + Math.random() * 9000);
  return `INV-${jalaliYear}-${randomCode}`;
}

export function buildFinanceStaffAccessUids(
  firm: FirmDoc,
  memberships: readonly FirmMembershipDoc[],
  actorUid: string,
): string[] {
  const uidSet = new Set<string>([firm.ownerUid]);
  for (const member of memberships) {
    if (member.status === 'ACTIVE' && hasPermission(member.roles, 'finance.read')) {
      uidSet.add(member.uid);
    }
  }
  uidSet.add(actorUid);
  return Array.from(uidSet).slice(0, 25);
}

export async function createInvoiceAndSchedule(
  firm: FirmDoc,
  memberships: readonly FirmMembershipDoc[],
  actorUid: string,
  actorName: string,
  actorRoles: readonly string[],
  input: {
    title: string;
    invoiceType: InvoiceType;
    currencyUnit: CurrencyUnit;
    clientName: string;
    clientId?: string;
    linkedClientPortalUid?: string;
    matter?: MatterDoc | null;
    consultationId?: string;
    dueDateGregorian: string;
    discountAmount: number;
    taxPercent: number;
    issueImmediately: boolean;
    installmentCount: number;
    notes?: string;
    lineItems: Array<{ title: string; quantity: number; unitPrice: number }>;
    sourceExpenseId?: string;
  },
): Promise<{ invoiceId: string; invoiceNumber: string }> {
  if (!hasPermission(actorRoles, 'finance.manage')) {
    throw new Error('نقش کاربری شما مجوز صدور یا مدیریت صورتحساب‌ها را ندارد.');
  }
  assertSameCurrencyUnit(firm.currencyUnit, input.currencyUnit);

  const parsed = createInvoiceSchema.parse({
    title: input.title,
    invoiceType: input.invoiceType,
    currencyUnit: input.currencyUnit,
    clientName: input.clientName,
    clientId: input.clientId?.trim() || undefined,
    linkedClientPortalUid:
      input.linkedClientPortalUid?.trim() || input.matter?.linkedClientPortalUid || undefined,
    matterId: input.matter?.matterId,
    consultationId: input.consultationId?.trim() || undefined,
    dueDateGregorian: input.dueDateGregorian,
    discountAmount: input.discountAmount,
    taxPercent: input.taxPercent,
    issueImmediately: input.issueImmediately,
    installmentCount: input.installmentCount,
    notes: input.notes?.trim() || undefined,
    lineItems: input.lineItems,
  });

  const totals = computeInvoiceTotals(
    parsed.lineItems,
    parsed.discountAmount,
    parsed.taxPercent,
  );

  const todayGregorian = getTodayTehranGregorianYmd();
  const issuedParts = getJalaliPartsFromGregorian(todayGregorian);
  const dueParts = getJalaliPartsFromGregorian(parsed.dueDateGregorian);
  const invoiceId = generateId('inv');
  const invoiceNumber = buildInvoiceNumber(issuedParts.year);
  const status: InvoiceStatus = parsed.issueImmediately ? 'ISSUED' : 'DRAFT';
  const linkedClientPortalUid = parsed.linkedClientPortalUid;
  const clientVisible = status !== 'DRAFT' && Boolean(linkedClientPortalUid);
  const staffAccessUids = buildFinanceStaffAccessUids(firm, memberships, actorUid);

  const invoicePayload: Record<string, unknown> = {
    invoiceId,
    firmId: firm.firmId,
    firmOwnerUid: firm.ownerUid,
    invoiceNumber,
    title: parsed.title,
    invoiceType: parsed.invoiceType,
    status,
    currencyUnit: firm.currencyUnit,
    subtotalAmount: totals.subtotalAmount,
    discountAmount: totals.discountAmount,
    taxAmount: totals.taxAmount,
    totalAmount: totals.totalAmount,
    paidAmount: 0,
    refundedAmount: 0,
    lineItems: totals.lineItems,
    clientName: parsed.clientName,
    clientVisible,
    issuedDateJalali: issuedParts.jalaliYmd,
    dueDateGregorian: parsed.dueDateGregorian,
    dueDateJalali: dueParts.jalaliYmd,
    staffAccessUids,
    createdByUid: actorUid,
    createdByName: actorName.trim(),
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  };

  if (input.matter) {
    invoicePayload.matterId = input.matter.matterId;
    invoicePayload.matterInternalRef = input.matter.internalRef;
    invoicePayload.matterTitle = input.matter.title;
  }
  if (parsed.consultationId) {
    invoicePayload.consultationId = parsed.consultationId;
  }
  if (parsed.clientId) {
    invoicePayload.clientId = parsed.clientId;
  }
  if (linkedClientPortalUid) {
    invoicePayload.linkedClientPortalUid = linkedClientPortalUid;
  }
  if (parsed.notes) {
    invoicePayload.notes = parsed.notes;
  }

  const batch = writeBatch(db);
  batch.set(doc(db, 'firms', firm.firmId, 'invoices', invoiceId), invoicePayload);

  if (parsed.installmentCount > 0) {
    const schedule = generateInstallmentSchedule(
      totals.totalAmount,
      parsed.installmentCount,
      parsed.dueDateGregorian,
    );
    for (const item of schedule) {
      const installmentId = generateId('inst');
      const instPayload: Record<string, unknown> = {
        installmentId,
        firmId: firm.firmId,
        firmOwnerUid: firm.ownerUid,
        invoiceId,
        invoiceNumber,
        installmentNumber: item.installmentNumber,
        title: `قسط ${toPersianDigits(item.installmentNumber)} از ${toPersianDigits(schedule.length)}`,
        amount: item.amount,
        paidAmount: 0,
        currencyUnit: firm.currencyUnit,
        dueDateGregorian: item.dueDateGregorian,
        dueDateJalali: item.dueDateJalali,
        status: 'PENDING',
        clientVisible,
        staffAccessUids,
        createdByUid: actorUid,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      };
      if (input.matter) {
        instPayload.matterId = input.matter.matterId;
      }
      if (linkedClientPortalUid) {
        instPayload.linkedClientPortalUid = linkedClientPortalUid;
      }
      batch.set(doc(db, 'firms', firm.firmId, 'installments', installmentId), instPayload);
    }
  }

  if (parsed.issueImmediately) {
    const ledgerId = generateId('led');
    const ledgerPayload: Record<string, unknown> = {
      entryId: ledgerId,
      firmId: firm.firmId,
      firmOwnerUid: firm.ownerUid,
      entryType: 'INVOICE_ISSUED',
      direction: 'DEBIT',
      amount: totals.totalAmount,
      currencyUnit: firm.currencyUnit,
      invoiceId,
      clientName: parsed.clientName,
      clientVisible,
      gatewayMode: 'NONE',
      occurredDateJalali: issuedParts.jalaliYmd,
      summary: `صدور صورتحساب ${invoiceNumber} برای ${parsed.clientName}`.slice(0, 240),
      actorUid,
      actorName: actorName.trim(),
      staffAccessUids,
      createdByUid: actorUid,
      createdAt: serverTimestamp(),
    };
    if (input.matter) {
      ledgerPayload.matterId = input.matter.matterId;
      ledgerPayload.matterInternalRef = input.matter.internalRef;
    }
    if (linkedClientPortalUid) {
      ledgerPayload.linkedClientPortalUid = linkedClientPortalUid;
    }
    batch.set(doc(db, 'firms', firm.firmId, 'ledger', ledgerId), ledgerPayload);
  }

  if (input.sourceExpenseId) {
    batch.update(doc(db, 'firms', firm.firmId, 'expenses', input.sourceExpenseId), {
      status: 'BILLED',
      billedInvoiceId: invoiceId,
      staffAccessUids,
      updatedAt: serverTimestamp(),
    });
  }

  if (clientVisible && linkedClientPortalUid && linkedClientPortalUid !== actorUid) {
    const notifId = generateId('ntf');
    batch.set(doc(db, 'firms', firm.firmId, 'notifications', notifId), {
      notificationId: notifId,
      firmId: firm.firmId,
      firmOwnerUid: firm.ownerUid,
      recipientUid: linkedClientPortalUid,
      category: 'SYSTEM_ALERT',
      title: `صورتحساب جدید: ${parsed.title}`.slice(0, 180),
      body: `صورتحساب شماره ${invoiceNumber} صادر و در بخش امور مالی پورتال شما فعال شد.`,
      targetSection: 'portal-invoices',
      ...(input.matter ? { matterId: input.matter.matterId } : {}),
      isRead: false,
      createdByUid: actorUid,
      createdAt: serverTimestamp(),
    });
  }

  const auditId = generateId('aud');
  batch.set(doc(db, 'firms', firm.firmId, 'auditLogs', auditId), {
    logId: auditId,
    firmId: firm.firmId,
    firmOwnerUid: firm.ownerUid,
    actorUid,
    action: parsed.issueImmediately ? 'INVOICE_ISSUED' : 'INVOICE_DRAFT_CREATED',
    resourceType: 'INVOICE',
    resourceId: invoiceId,
    outcome: 'SUCCESS',
    summary: `${parsed.issueImmediately ? 'صدور' : 'ایجاد پیش‌نویس'} صورتحساب ${invoiceNumber} به نام ${parsed.clientName}`,
    createdAt: serverTimestamp(),
  });

  try {
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, `firms/${firm.firmId}/invoices/${invoiceId}`);
  }

  return { invoiceId, invoiceNumber };
}

export async function issueDraftInvoice(
  firm: FirmDoc,
  memberships: readonly FirmMembershipDoc[],
  actorUid: string,
  actorName: string,
  actorRoles: readonly string[],
  invoice: InvoiceDoc,
  invoiceInstallments: readonly InvoiceInstallmentDoc[],
): Promise<void> {
  if (!hasPermission(actorRoles, 'finance.manage')) {
    throw new Error('مجوز نهایی‌سازی صورتحساب را ندارید.');
  }
  if (invoice.status !== 'DRAFT') {
    throw new Error('تنها صورتحساب‌های پیش‌نویس قابل صدور هستند.');
  }

  const staffAccessUids = buildFinanceStaffAccessUids(firm, memberships, actorUid);
  const clientVisible = Boolean(invoice.linkedClientPortalUid);
  const todayJalali = getJalaliPartsFromGregorian(getTodayTehranGregorianYmd()).jalaliYmd;

  const batch = writeBatch(db);
  batch.update(doc(db, 'firms', firm.firmId, 'invoices', invoice.invoiceId), {
    status: 'ISSUED',
    clientVisible,
    staffAccessUids,
    updatedAt: serverTimestamp(),
  });

  for (const inst of invoiceInstallments) {
    batch.update(doc(db, 'firms', firm.firmId, 'installments', inst.installmentId), {
      clientVisible,
      staffAccessUids,
      updatedAt: serverTimestamp(),
    });
  }

  const ledgerId = generateId('led');
  const ledgerPayload: Record<string, unknown> = {
    entryId: ledgerId,
    firmId: firm.firmId,
    firmOwnerUid: firm.ownerUid,
    entryType: 'INVOICE_ISSUED',
    direction: 'DEBIT',
    amount: invoice.totalAmount,
    currencyUnit: firm.currencyUnit,
    invoiceId: invoice.invoiceId,
    clientName: invoice.clientName,
    clientVisible,
    gatewayMode: 'NONE',
    occurredDateJalali: todayJalali,
    summary: `صدور نهایی پیش‌نویس صورتحساب ${invoice.invoiceNumber}`.slice(0, 240),
    actorUid,
    actorName: actorName.trim(),
    staffAccessUids,
    createdByUid: actorUid,
    createdAt: serverTimestamp(),
  };
  if (invoice.matterId) ledgerPayload.matterId = invoice.matterId;
  if (invoice.matterInternalRef) ledgerPayload.matterInternalRef = invoice.matterInternalRef;
  if (invoice.linkedClientPortalUid) ledgerPayload.linkedClientPortalUid = invoice.linkedClientPortalUid;
  batch.set(doc(db, 'firms', firm.firmId, 'ledger', ledgerId), ledgerPayload);

  if (clientVisible && invoice.linkedClientPortalUid && invoice.linkedClientPortalUid !== actorUid) {
    const notifId = generateId('ntf');
    batch.set(doc(db, 'firms', firm.firmId, 'notifications', notifId), {
      notificationId: notifId,
      firmId: firm.firmId,
      firmOwnerUid: firm.ownerUid,
      recipientUid: invoice.linkedClientPortalUid,
      category: 'SYSTEM_ALERT',
      title: `صورتحساب صادر شد: ${invoice.title}`.slice(0, 180),
      body: `صورتحساب شماره ${invoice.invoiceNumber} در پورتال مالی شما قابل مشاهده و پرداخت است.`,
      targetSection: 'portal-invoices',
      ...(invoice.matterId ? { matterId: invoice.matterId } : {}),
      isRead: false,
      createdByUid: actorUid,
      createdAt: serverTimestamp(),
    });
  }

  const auditId = generateId('aud');
  batch.set(doc(db, 'firms', firm.firmId, 'auditLogs', auditId), {
    logId: auditId,
    firmId: firm.firmId,
    firmOwnerUid: firm.ownerUid,
    actorUid,
    action: 'INVOICE_DRAFT_ISSUED',
    resourceType: 'INVOICE',
    resourceId: invoice.invoiceId,
    outcome: 'SUCCESS',
    summary: `نهایی‌سازی و صدور صورتحساب ${invoice.invoiceNumber}`,
    createdAt: serverTimestamp(),
  });

  try {
    await batch.commit();
  } catch (error) {
    handleFirestoreError(
      error,
      OperationType.UPDATE,
      `firms/${firm.firmId}/invoices/${invoice.invoiceId}`,
    );
  }
}

export async function toggleInvoicePortalVisibility(
  firm: FirmDoc,
  memberships: readonly FirmMembershipDoc[],
  actorUid: string,
  actorRoles: readonly string[],
  invoice: InvoiceDoc,
  invoiceInstallments: readonly InvoiceInstallmentDoc[],
  nextVisible: boolean,
): Promise<void> {
  if (!hasPermission(actorRoles, 'finance.manage')) {
    throw new Error('مجوز تغییر وضعیت نمایش پورتال موکل را ندارید.');
  }
  if (invoice.status === 'DRAFT' || invoice.status === 'VOID') {
    throw new Error('صورتحساب پیش‌نویس یا باطل‌شده امکان انتشار در پورتال موکل را ندارد.');
  }
  if (nextVisible && !invoice.linkedClientPortalUid) {
    throw new Error('برای انتشار در پورتال موکل، اتصال صورتحساب به حساب کاربری موکل (UID) الزامی است.');
  }

  const staffAccessUids = buildFinanceStaffAccessUids(firm, memberships, actorUid);
  const batch = writeBatch(db);
  batch.update(doc(db, 'firms', firm.firmId, 'invoices', invoice.invoiceId), {
    clientVisible: nextVisible,
    staffAccessUids,
    updatedAt: serverTimestamp(),
  });
  for (const inst of invoiceInstallments) {
    batch.update(doc(db, 'firms', firm.firmId, 'installments', inst.installmentId), {
      clientVisible: nextVisible,
      staffAccessUids,
      updatedAt: serverTimestamp(),
    });
  }

  const auditId = generateId('aud');
  batch.set(doc(db, 'firms', firm.firmId, 'auditLogs', auditId), {
    logId: auditId,
    firmId: firm.firmId,
    firmOwnerUid: firm.ownerUid,
    actorUid,
    action: nextVisible ? 'INVOICE_PUBLISHED_TO_PORTAL' : 'INVOICE_HIDDEN_FROM_PORTAL',
    resourceType: 'INVOICE',
    resourceId: invoice.invoiceId,
    outcome: 'SUCCESS',
    summary: `${nextVisible ? 'فعال‌سازی' : 'غیرفعال‌سازی'} نمایش صورتحساب ${invoice.invoiceNumber} در پورتال موکل`,
    createdAt: serverTimestamp(),
  });

  try {
    await batch.commit();
  } catch (error) {
    handleFirestoreError(
      error,
      OperationType.UPDATE,
      `firms/${firm.firmId}/invoices/${invoice.invoiceId}`,
    );
  }
}

export async function voidInvoice(
  firm: FirmDoc,
  memberships: readonly FirmMembershipDoc[],
  actorUid: string,
  actorName: string,
  actorRoles: readonly string[],
  invoice: InvoiceDoc,
  invoiceInstallments: readonly InvoiceInstallmentDoc[],
): Promise<void> {
  if (!hasPermission(actorRoles, 'finance.manage')) {
    throw new Error('مجوز ابطال صورتحساب را ندارید.');
  }
  if (invoice.status === 'VOID') {
    throw new Error('این صورتحساب قبلاً ابطال شده است.');
  }
  if (invoice.paidAmount > 0) {
    throw new Error('برای صورتحسابی که پرداخت ثبت‌شده دارد، ابتدا باید استرداد وجه ثبت شود.');
  }

  const staffAccessUids = buildFinanceStaffAccessUids(firm, memberships, actorUid);
  const todayJalali = getJalaliPartsFromGregorian(getTodayTehranGregorianYmd()).jalaliYmd;
  const batch = writeBatch(db);

  batch.update(doc(db, 'firms', firm.firmId, 'invoices', invoice.invoiceId), {
    status: 'VOID',
    clientVisible: false,
    staffAccessUids,
    updatedAt: serverTimestamp(),
  });

  for (const inst of invoiceInstallments) {
    if (inst.status !== 'PAID') {
      batch.update(doc(db, 'firms', firm.firmId, 'installments', inst.installmentId), {
        status: 'WAIVED',
        clientVisible: false,
        staffAccessUids,
        updatedAt: serverTimestamp(),
      });
    }
  }

  if (invoice.status !== 'DRAFT') {
    const ledgerId = generateId('led');
    const ledgerPayload: Record<string, unknown> = {
      entryId: ledgerId,
      firmId: firm.firmId,
      firmOwnerUid: firm.ownerUid,
      entryType: 'INVOICE_VOIDED',
      direction: 'CREDIT',
      amount: invoice.totalAmount,
      currencyUnit: firm.currencyUnit,
      invoiceId: invoice.invoiceId,
      clientName: invoice.clientName,
      clientVisible: false,
      gatewayMode: 'NONE',
      occurredDateJalali: todayJalali,
      summary: `ابطال صورتحساب ${invoice.invoiceNumber}`.slice(0, 240),
      actorUid,
      actorName: actorName.trim(),
      staffAccessUids,
      createdByUid: actorUid,
      createdAt: serverTimestamp(),
    };
    if (invoice.matterId) ledgerPayload.matterId = invoice.matterId;
    if (invoice.matterInternalRef) ledgerPayload.matterInternalRef = invoice.matterInternalRef;
    batch.set(doc(db, 'firms', firm.firmId, 'ledger', ledgerId), ledgerPayload);
  }

  const auditId = generateId('aud');
  batch.set(doc(db, 'firms', firm.firmId, 'auditLogs', auditId), {
    logId: auditId,
    firmId: firm.firmId,
    firmOwnerUid: firm.ownerUid,
    actorUid,
    action: 'INVOICE_VOIDED',
    resourceType: 'INVOICE',
    resourceId: invoice.invoiceId,
    outcome: 'SUCCESS',
    summary: `ابطال صورتحساب ${invoice.invoiceNumber}`,
    createdAt: serverTimestamp(),
  });

  try {
    await batch.commit();
  } catch (error) {
    handleFirestoreError(
      error,
      OperationType.UPDATE,
      `firms/${firm.firmId}/invoices/${invoice.invoiceId}`,
    );
  }
}

export async function recordManualPayment(
  firm: FirmDoc,
  memberships: readonly FirmMembershipDoc[],
  actorUid: string,
  actorName: string,
  actorRoles: readonly string[],
  invoice: InvoiceDoc,
  installment: InvoiceInstallmentDoc | null,
  input: {
    amount: number;
    paymentMethod: Exclude<PaymentMethod, 'SANDBOX_GATEWAY'>;
    trackingRef: string;
    notes?: string;
  },
): Promise<string> {
  if (!hasPermission(actorRoles, 'finance.manage')) {
    throw new Error('مجوز ثبت دریافت وجه را ندارید.');
  }
  assertSameCurrencyUnit(firm.currencyUnit, invoice.currencyUnit);
  if (invoice.status === 'DRAFT' || invoice.status === 'VOID' || invoice.status === 'REFUNDED') {
    throw new Error('برای صورتحساب پیش‌نویس، باطل‌شده یا مستردشده امکان ثبت پرداخت وجود ندارد.');
  }

  const remaining = invoice.totalAmount - invoice.paidAmount;
  if (remaining <= 0) {
    throw new Error('این صورتحساب پیش‌تر به‌طور کامل تسویه شده است.');
  }

  const parsed = recordPaymentSchema.parse({
    invoiceId: invoice.invoiceId,
    installmentId: installment?.installmentId,
    amount: input.amount,
    currencyUnit: firm.currencyUnit,
    paymentMethod: input.paymentMethod,
    trackingRef: input.trackingRef,
    notes: input.notes?.trim() || undefined,
  });

  if (parsed.amount > remaining) {
    throw new Error('مبلغ پرداخت از مانده قابل پرداخت صورتحساب بیشتر است.');
  }

  const paymentId = generateId('pay');
  const todayJalali = getJalaliPartsFromGregorian(getTodayTehranGregorianYmd()).jalaliYmd;
  const newPaid = invoice.paidAmount + parsed.amount;
  const newStatus: InvoiceStatus = newPaid === invoice.totalAmount ? 'PAID' : 'PARTIALLY_PAID';
  const staffAccessUids = buildFinanceStaffAccessUids(firm, memberships, actorUid);

  const gatewayLabelMap: Record<Exclude<PaymentMethod, 'SANDBOX_GATEWAY'>, string> = {
    BANK_TRANSFER: 'ثبت دستی - انتقال بانکی / شبا',
    CARD_POS: 'ثبت دستی - کارت‌خوان دفتر',
    CASH: 'ثبت دستی - رسید نقدی دفتر',
  };

  const paymentPayload: Record<string, unknown> = {
    paymentId,
    firmId: firm.firmId,
    firmOwnerUid: firm.ownerUid,
    invoiceId: invoice.invoiceId,
    invoiceNumber: invoice.invoiceNumber,
    entryKind: 'PAYMENT',
    paymentMethod: parsed.paymentMethod,
    gatewayMode: 'MANUAL',
    gatewayName: gatewayLabelMap[input.paymentMethod],
    status: 'VERIFIED',
    amount: parsed.amount,
    currencyUnit: firm.currencyUnit,
    clientName: invoice.clientName,
    clientVisible: invoice.clientVisible,
    trackingRef: parsed.trackingRef,
    paidDateJalali: todayJalali,
    staffAccessUids,
    createdByUid: actorUid,
    createdByName: actorName.trim(),
    createdAt: serverTimestamp(),
  };
  if (installment) paymentPayload.installmentId = installment.installmentId;
  if (invoice.matterId) paymentPayload.matterId = invoice.matterId;
  if (invoice.linkedClientPortalUid) paymentPayload.linkedClientPortalUid = invoice.linkedClientPortalUid;
  if (parsed.notes) paymentPayload.notes = parsed.notes;

  const batch = writeBatch(db);
  batch.set(doc(db, 'firms', firm.firmId, 'payments', paymentId), paymentPayload);
  batch.update(doc(db, 'firms', firm.firmId, 'invoices', invoice.invoiceId), {
    paidAmount: newPaid,
    status: newStatus,
    lastPaymentId: paymentId,
    staffAccessUids,
    updatedAt: serverTimestamp(),
  });

  if (installment) {
    const instNewPaid = Math.min(installment.amount, installment.paidAmount + parsed.amount);
    const instDone = instNewPaid >= installment.amount;
    batch.update(doc(db, 'firms', firm.firmId, 'installments', installment.installmentId), {
      paidAmount: instNewPaid,
      status: instDone ? 'PAID' : installment.status,
      ...(instDone ? { paidAtIso: new Date().toISOString() } : {}),
      lastPaymentId: paymentId,
      staffAccessUids,
      updatedAt: serverTimestamp(),
    });
  }

  const ledgerId = generateId('led');
  const ledgerPayload: Record<string, unknown> = {
    entryId: ledgerId,
    firmId: firm.firmId,
    firmOwnerUid: firm.ownerUid,
    entryType: 'PAYMENT_RECEIVED',
    direction: 'CREDIT',
    amount: parsed.amount,
    currencyUnit: firm.currencyUnit,
    invoiceId: invoice.invoiceId,
    paymentId,
    clientName: invoice.clientName,
    clientVisible: invoice.clientVisible,
    gatewayMode: 'MANUAL',
    occurredDateJalali: todayJalali,
    summary: `وصول دستی صورتحساب ${invoice.invoiceNumber} (${parsed.trackingRef})`.slice(0, 240),
    actorUid,
    actorName: actorName.trim(),
    staffAccessUids,
    createdByUid: actorUid,
    createdAt: serverTimestamp(),
  };
  if (invoice.matterId) ledgerPayload.matterId = invoice.matterId;
  if (invoice.matterInternalRef) ledgerPayload.matterInternalRef = invoice.matterInternalRef;
  if (invoice.linkedClientPortalUid) ledgerPayload.linkedClientPortalUid = invoice.linkedClientPortalUid;
  batch.set(doc(db, 'firms', firm.firmId, 'ledger', ledgerId), ledgerPayload);

  if (invoice.clientVisible && invoice.linkedClientPortalUid && invoice.linkedClientPortalUid !== actorUid) {
    const notifId = generateId('ntf');
    batch.set(doc(db, 'firms', firm.firmId, 'notifications', notifId), {
      notificationId: notifId,
      firmId: firm.firmId,
      firmOwnerUid: firm.ownerUid,
      recipientUid: invoice.linkedClientPortalUid,
      category: 'SYSTEM_ALERT',
      title: `تایید پرداخت صورتحساب ${invoice.invoiceNumber}`,
      body: `پرداخت با کد پیگیری ${parsed.trackingRef} در سیستم مالی ثبت شد.`,
      targetSection: 'portal-invoices',
      ...(invoice.matterId ? { matterId: invoice.matterId } : {}),
      isRead: false,
      createdByUid: actorUid,
      createdAt: serverTimestamp(),
    });
  }

  const auditId = generateId('aud');
  batch.set(doc(db, 'firms', firm.firmId, 'auditLogs', auditId), {
    logId: auditId,
    firmId: firm.firmId,
    firmOwnerUid: firm.ownerUid,
    actorUid,
    action: 'MANUAL_PAYMENT_RECORDED',
    resourceType: 'PAYMENT',
    resourceId: paymentId,
    outcome: 'SUCCESS',
    summary: `ثبت پرداخت دستی برای صورتحساب ${invoice.invoiceNumber} (${parsed.trackingRef})`,
    createdAt: serverTimestamp(),
  });

  try {
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, `firms/${firm.firmId}/payments/${paymentId}`);
  }

  return paymentId;
}

export async function recordRefund(
  firm: FirmDoc,
  memberships: readonly FirmMembershipDoc[],
  actorUid: string,
  actorName: string,
  actorRoles: readonly string[],
  invoice: InvoiceDoc,
  input: {
    amount: number;
    trackingRef: string;
    reason: string;
  },
): Promise<string> {
  if (!hasPermission(actorRoles, 'finance.manage')) {
    throw new Error('مجوز ثبت استرداد وجه را ندارید.');
  }
  assertSameCurrencyUnit(firm.currencyUnit, invoice.currencyUnit);

  const refundable = invoice.paidAmount - invoice.refundedAmount;
  if (refundable <= 0) {
    throw new Error('مبلغ قابل استرداد برای این صورتحساب وجود ندارد.');
  }

  const parsed = recordRefundSchema.parse({
    invoiceId: invoice.invoiceId,
    amount: input.amount,
    currencyUnit: firm.currencyUnit,
    trackingRef: input.trackingRef,
    reason: input.reason,
  });

  if (parsed.amount > refundable) {
    throw new Error('مبلغ استرداد نمی‌تواند بیشتر از خالص مبلغ دریافت‌شده باشد.');
  }

  const paymentId = generateId('ref');
  const todayJalali = getJalaliPartsFromGregorian(getTodayTehranGregorianYmd()).jalaliYmd;
  const newRefunded = invoice.refundedAmount + parsed.amount;
  const fullyRefunded = newRefunded >= invoice.paidAmount;
  const staffAccessUids = buildFinanceStaffAccessUids(firm, memberships, actorUid);

  const paymentPayload: Record<string, unknown> = {
    paymentId,
    firmId: firm.firmId,
    firmOwnerUid: firm.ownerUid,
    invoiceId: invoice.invoiceId,
    invoiceNumber: invoice.invoiceNumber,
    entryKind: 'REFUND',
    paymentMethod: 'BANK_TRANSFER',
    gatewayMode: 'MANUAL',
    gatewayName: 'استرداد وجه ثبت‌شده توسط واحد مالی',
    status: 'REFUNDED',
    amount: parsed.amount,
    currencyUnit: firm.currencyUnit,
    clientName: invoice.clientName,
    clientVisible: invoice.clientVisible,
    trackingRef: parsed.trackingRef,
    paidDateJalali: todayJalali,
    notes: parsed.reason,
    staffAccessUids,
    createdByUid: actorUid,
    createdByName: actorName.trim(),
    createdAt: serverTimestamp(),
  };
  if (invoice.matterId) paymentPayload.matterId = invoice.matterId;
  if (invoice.linkedClientPortalUid) paymentPayload.linkedClientPortalUid = invoice.linkedClientPortalUid;

  const batch = writeBatch(db);
  batch.set(doc(db, 'firms', firm.firmId, 'payments', paymentId), paymentPayload);
  batch.update(doc(db, 'firms', firm.firmId, 'invoices', invoice.invoiceId), {
    refundedAmount: newRefunded,
    status: fullyRefunded ? 'REFUNDED' : invoice.status,
    lastPaymentId: paymentId,
    staffAccessUids,
    updatedAt: serverTimestamp(),
  });

  const ledgerId = generateId('led');
  const ledgerPayload: Record<string, unknown> = {
    entryId: ledgerId,
    firmId: firm.firmId,
    firmOwnerUid: firm.ownerUid,
    entryType: 'REFUND_ISSUED',
    direction: 'DEBIT',
    amount: parsed.amount,
    currencyUnit: firm.currencyUnit,
    invoiceId: invoice.invoiceId,
    paymentId,
    clientName: invoice.clientName,
    clientVisible: invoice.clientVisible,
    gatewayMode: 'MANUAL',
    occurredDateJalali: todayJalali,
    summary: `استرداد وجه صورتحساب ${invoice.invoiceNumber}: ${parsed.reason}`.slice(0, 240),
    actorUid,
    actorName: actorName.trim(),
    staffAccessUids,
    createdByUid: actorUid,
    createdAt: serverTimestamp(),
  };
  if (invoice.matterId) ledgerPayload.matterId = invoice.matterId;
  if (invoice.matterInternalRef) ledgerPayload.matterInternalRef = invoice.matterInternalRef;
  if (invoice.linkedClientPortalUid) ledgerPayload.linkedClientPortalUid = invoice.linkedClientPortalUid;
  batch.set(doc(db, 'firms', firm.firmId, 'ledger', ledgerId), ledgerPayload);

  const auditId = generateId('aud');
  batch.set(doc(db, 'firms', firm.firmId, 'auditLogs', auditId), {
    logId: auditId,
    firmId: firm.firmId,
    firmOwnerUid: firm.ownerUid,
    actorUid,
    action: 'REFUND_RECORDED',
    resourceType: 'PAYMENT',
    resourceId: paymentId,
    outcome: 'SUCCESS',
    summary: `ثبت استرداد وجه برای صورتحساب ${invoice.invoiceNumber} (${parsed.trackingRef})`,
    createdAt: serverTimestamp(),
  });

  try {
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, `firms/${firm.firmId}/payments/${paymentId}`);
  }

  return paymentId;
}

export async function createCaseExpense(
  firm: FirmDoc,
  memberships: readonly FirmMembershipDoc[],
  actorUid: string,
  actorName: string,
  actorRoles: readonly string[],
  input: {
    title: string;
    category: ExpenseCategory;
    amount: number;
    currencyUnit: CurrencyUnit;
    matter?: MatterDoc | null;
    expenseDateGregorian: string;
    isBillableToClient: boolean;
    notes?: string;
  },
): Promise<string> {
  if (!hasPermission(actorRoles, 'finance.manage')) {
    throw new Error('نقش کاربری شما مجوز ثبت هزینه‌های پرونده و موسسه را ندارد.');
  }
  assertSameCurrencyUnit(firm.currencyUnit, input.currencyUnit);

  const parsed = createExpenseSchema.parse({
    title: input.title,
    category: input.category,
    amount: input.amount,
    currencyUnit: input.currencyUnit,
    matterId: input.matter?.matterId,
    expenseDateGregorian: input.expenseDateGregorian,
    isBillableToClient: input.isBillableToClient,
    notes: input.notes?.trim() || undefined,
  });

  const expenseId = generateId('exp');
  const expJalali = getJalaliPartsFromGregorian(parsed.expenseDateGregorian).jalaliYmd;
  const staffAccessUids = buildFinanceStaffAccessUids(firm, memberships, actorUid);

  const expensePayload: Record<string, unknown> = {
    expenseId,
    firmId: firm.firmId,
    firmOwnerUid: firm.ownerUid,
    title: parsed.title,
    category: parsed.category,
    amount: parsed.amount,
    currencyUnit: firm.currencyUnit,
    isBillableToClient: parsed.isBillableToClient,
    expenseDateGregorian: parsed.expenseDateGregorian,
    expenseDateJalali: expJalali,
    status: 'RECORDED',
    staffAccessUids,
    createdByUid: actorUid,
    createdByName: actorName.trim(),
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  };

  if (input.matter) {
    expensePayload.matterId = input.matter.matterId;
    expensePayload.matterInternalRef = input.matter.internalRef;
    expensePayload.matterTitle = input.matter.title;
  }
  if (parsed.notes) {
    expensePayload.notes = parsed.notes;
  }

  const batch = writeBatch(db);
  batch.set(doc(db, 'firms', firm.firmId, 'expenses', expenseId), expensePayload);

  const ledgerId = generateId('led');
  const ledgerPayload: Record<string, unknown> = {
    entryId: ledgerId,
    firmId: firm.firmId,
    firmOwnerUid: firm.ownerUid,
    entryType: 'EXPENSE_RECORDED',
    direction: 'DEBIT',
    amount: parsed.amount,
    currencyUnit: firm.currencyUnit,
    expenseId,
    clientVisible: false,
    gatewayMode: 'NONE',
    occurredDateJalali: expJalali,
    summary: `ثبت هزینه: ${parsed.title}`.slice(0, 240),
    actorUid,
    actorName: actorName.trim(),
    staffAccessUids,
    createdByUid: actorUid,
    createdAt: serverTimestamp(),
  };
  if (input.matter) {
    ledgerPayload.matterId = input.matter.matterId;
    ledgerPayload.matterInternalRef = input.matter.internalRef;
  }
  batch.set(doc(db, 'firms', firm.firmId, 'ledger', ledgerId), ledgerPayload);

  const auditId = generateId('aud');
  batch.set(doc(db, 'firms', firm.firmId, 'auditLogs', auditId), {
    logId: auditId,
    firmId: firm.firmId,
    firmOwnerUid: firm.ownerUid,
    actorUid,
    action: 'CASE_EXPENSE_CREATED',
    resourceType: 'CASE_EXPENSE',
    resourceId: expenseId,
    outcome: 'SUCCESS',
    summary: `ثبت هزینه «${parsed.title}»`,
    createdAt: serverTimestamp(),
  });

  try {
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, `firms/${firm.firmId}/expenses/${expenseId}`);
  }

  return expenseId;
}

export async function updateExpenseStatus(
  firm: FirmDoc,
  memberships: readonly FirmMembershipDoc[],
  actorUid: string,
  actorRoles: readonly string[],
  expense: CaseExpenseDoc,
  status: ExpenseStatus,
): Promise<void> {
  if (!hasPermission(actorRoles, 'finance.manage')) {
    throw new Error('مجوز تغییر وضعیت هزینه را ندارید.');
  }

  const staffAccessUids = buildFinanceStaffAccessUids(firm, memberships, actorUid);
  const batch = writeBatch(db);
  batch.update(doc(db, 'firms', firm.firmId, 'expenses', expense.expenseId), {
    status,
    staffAccessUids,
    updatedAt: serverTimestamp(),
  });

  const auditId = generateId('aud');
  batch.set(doc(db, 'firms', firm.firmId, 'auditLogs', auditId), {
    logId: auditId,
    firmId: firm.firmId,
    firmOwnerUid: firm.ownerUid,
    actorUid,
    action: 'CASE_EXPENSE_STATUS_UPDATED',
    resourceType: 'CASE_EXPENSE',
    resourceId: expense.expenseId,
    outcome: 'SUCCESS',
    summary: `تغییر وضعیت هزینه «${expense.title}» به ${status}`,
    createdAt: serverTimestamp(),
  });

  try {
    await batch.commit();
  } catch (error) {
    handleFirestoreError(
      error,
      OperationType.UPDATE,
      `firms/${firm.firmId}/expenses/${expense.expenseId}`,
    );
  }
}

export async function createSandboxCheckoutSession(
  user: User,
  payload: {
    firmId: string;
    invoiceId: string;
    installmentId?: string;
    amount: number;
    currencyUnit: CurrencyUnit;
    invoiceTitle: string;
  },
): Promise<SandboxCheckoutResponse> {
  const idToken = await user.getIdToken();
  const res = await fetch('/api/v1/payments/sandbox/checkout', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${idToken}`,
    },
    body: JSON.stringify(payload),
  });
  const json = (await res.json()) as SandboxCheckoutResponse & { error?: { message?: string } };
  if (!res.ok || !json.sessionToken) {
    throw new Error(json.error?.message ?? `خطا در ایجاد نشست درگاه آزمایشی (${res.status})`);
  }
  return json;
}

export async function verifySandboxCheckoutSession(
  user: User,
  payload: {
    sessionToken: string;
    simulateOutcome: 'SUCCEED' | 'FAIL';
  },
): Promise<SandboxVerifyResponse> {
  const idToken = await user.getIdToken();
  const res = await fetch('/api/v1/payments/sandbox/verify', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${idToken}`,
    },
    body: JSON.stringify(payload),
  });
  const json = (await res.json()) as SandboxVerifyResponse & { error?: { message?: string } };
  if (!res.ok || !json.status) {
    throw new Error(json.error?.message ?? `خطا در تایید تراکنش آزمایشی (${res.status})`);
  }
  return json;
}

export async function executeSandboxGatewayPayment(
  user: User,
  firm: FirmDoc,
  memberships: readonly FirmMembershipDoc[],
  actorName: string,
  actorRoles: readonly string[],
  invoice: InvoiceDoc,
  installment: InvoiceInstallmentDoc | null,
  amount: number,
  simulateOutcome: 'SUCCEED' | 'FAIL' = 'SUCCEED',
): Promise<SandboxVerifyResponse> {
  assertSafeIntegerAmount(amount, 'مبلغ پرداخت');
  assertSameCurrencyUnit(firm.currencyUnit, invoice.currencyUnit);
  if (amount < 1) {
    throw new Error('مبلغ پرداخت باید بزرگتر از صفر باشد.');
  }

  const isManager = hasPermission(actorRoles, 'finance.manage');
  const isPortalOwner =
    (hasPermission(actorRoles, 'finance.portal.own') || hasPermission(actorRoles, 'finance.read')) &&
    invoice.clientVisible &&
    invoice.linkedClientPortalUid === user.uid;

  if (!isManager && !isPortalOwner) {
    throw new Error('شما مجوز پرداخت این صورتحساب را ندارید.');
  }
  if (!['ISSUED', 'PARTIALLY_PAID', 'OVERDUE'].includes(invoice.status)) {
    throw new Error('این صورتحساب در وضعیت قابل پرداخت قرار ندارد.');
  }
  const remaining = invoice.totalAmount - invoice.paidAmount;
  if (amount > remaining) {
    throw new Error('مبلغ پرداخت از مانده صورتحساب بیشتر است.');
  }

  const checkout = await createSandboxCheckoutSession(user, {
    firmId: firm.firmId,
    invoiceId: invoice.invoiceId,
    installmentId: installment?.installmentId,
    amount,
    currencyUnit: firm.currencyUnit,
    invoiceTitle: invoice.title,
  });

  const verification = await verifySandboxCheckoutSession(user, {
    sessionToken: checkout.sessionToken,
    simulateOutcome,
  });

  if (verification.status !== 'VERIFIED_SANDBOX') {
    return verification;
  }

  const trackingRef =
    verification.trackingRef?.trim() || `TRK-SBX-${generateId('ref').toUpperCase()}`;

  const paymentId = generateId('sbx');
  const todayJalali = getJalaliPartsFromGregorian(getTodayTehranGregorianYmd()).jalaliYmd;
  const newPaid = invoice.paidAmount + verification.amount;
  const newStatus: InvoiceStatus = newPaid === invoice.totalAmount ? 'PAID' : 'PARTIALLY_PAID';
  const staffAccessUids = isManager
    ? buildFinanceStaffAccessUids(firm, memberships, user.uid)
    : invoice.staffAccessUids;

  const clientVisible = true;
  const linkedClientPortalUid = invoice.linkedClientPortalUid ?? user.uid;

  const paymentPayload: Record<string, unknown> = {
    paymentId,
    firmId: firm.firmId,
    firmOwnerUid: firm.ownerUid,
    invoiceId: invoice.invoiceId,
    invoiceNumber: invoice.invoiceNumber,
    entryKind: 'PAYMENT',
    paymentMethod: 'SANDBOX_GATEWAY',
    gatewayMode: 'SANDBOX',
    gatewayName: verification.gatewayName,
    status: 'VERIFIED',
    amount: verification.amount,
    currencyUnit: firm.currencyUnit,
    clientName: invoice.clientName,
    linkedClientPortalUid,
    clientVisible,
    trackingRef,
    paidDateJalali: todayJalali,
    notes: 'تراکنش شبیه‌سازی‌شده در محیط Sandbox (بدون کسر وجه واقعی)',
    staffAccessUids,
    createdByUid: user.uid,
    createdByName: actorName.trim(),
    createdAt: serverTimestamp(),
  };
  if (installment) paymentPayload.installmentId = installment.installmentId;
  if (invoice.matterId) paymentPayload.matterId = invoice.matterId;

  const batch = writeBatch(db);
  batch.set(doc(db, 'firms', firm.firmId, 'payments', paymentId), paymentPayload);

  batch.update(doc(db, 'firms', firm.firmId, 'invoices', invoice.invoiceId), {
    paidAmount: newPaid,
    status: newStatus,
    lastPaymentId: paymentId,
    updatedAt: serverTimestamp(),
  });

  if (
    installment &&
    ['PENDING', 'OVERDUE'].includes(installment.status) &&
    installment.amount === verification.amount
  ) {
    batch.update(doc(db, 'firms', firm.firmId, 'installments', installment.installmentId), {
      paidAmount: installment.amount,
      status: 'PAID',
      paidAtIso: verification.verifiedAtIso,
      lastPaymentId: paymentId,
      updatedAt: serverTimestamp(),
    });
  }

  const ledgerId = generateId('led');
  const ledgerPayload: Record<string, unknown> = {
    entryId: ledgerId,
    firmId: firm.firmId,
    firmOwnerUid: firm.ownerUid,
    entryType: 'PAYMENT_RECEIVED',
    direction: 'CREDIT',
    amount: verification.amount,
    currencyUnit: firm.currencyUnit,
    invoiceId: invoice.invoiceId,
    paymentId,
    clientName: invoice.clientName,
    linkedClientPortalUid,
    clientVisible: true,
    gatewayMode: 'SANDBOX',
    occurredDateJalali: todayJalali,
    summary: `پرداخت آزمایشی (Sandbox) صورتحساب ${invoice.invoiceNumber} (${trackingRef})`.slice(
      0,
      240,
    ),
    actorUid: user.uid,
    actorName: actorName.trim(),
    staffAccessUids,
    createdByUid: user.uid,
    createdAt: serverTimestamp(),
  };
  if (invoice.matterId) ledgerPayload.matterId = invoice.matterId;
  if (invoice.matterInternalRef) ledgerPayload.matterInternalRef = invoice.matterInternalRef;
  batch.set(doc(db, 'firms', firm.firmId, 'ledger', ledgerId), ledgerPayload);

  const recipientUid = isManager ? invoice.linkedClientPortalUid : firm.ownerUid;
  if (recipientUid && recipientUid !== user.uid) {
    const notifId = generateId('ntf');
    batch.set(doc(db, 'firms', firm.firmId, 'notifications', notifId), {
      notificationId: notifId,
      firmId: firm.firmId,
      firmOwnerUid: firm.ownerUid,
      recipientUid,
      category: 'SYSTEM_ALERT',
      title: `پرداخت آزمایشی ثبت شد (${invoice.invoiceNumber})`,
      body: `تراکنش Sandbox با کد رهگیری ${trackingRef} ثبت و صورتحساب به‌روزرسانی شد.`,
      targetSection: isManager ? 'portal-invoices' : 'finance',
      ...(invoice.matterId ? { matterId: invoice.matterId } : {}),
      isRead: false,
      createdByUid: user.uid,
      createdAt: serverTimestamp(),
    });
  }

  const auditId = generateId('aud');
  batch.set(doc(db, 'firms', firm.firmId, 'auditLogs', auditId), {
    logId: auditId,
    firmId: firm.firmId,
    firmOwnerUid: firm.ownerUid,
    actorUid: user.uid,
    action: 'SANDBOX_PAYMENT_VERIFIED',
    resourceType: 'PAYMENT',
    resourceId: paymentId,
    outcome: 'SUCCESS',
    summary: `پرداخت آزمایشی Sandbox برای صورتحساب ${invoice.invoiceNumber} (${trackingRef})`,
    createdAt: serverTimestamp(),
  });

  try {
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, `firms/${firm.firmId}/payments/${paymentId}`);
  }

  return verification;
}
