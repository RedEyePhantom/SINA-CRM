import type { User } from 'firebase/auth';
import { Timestamp } from 'firebase/firestore';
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
import { fetchApiWithTimeout } from '../../lib/apiClient.ts';
import {
  assertFirmScopeContext,
  assertValidResourceId,
  ClientRepositoryError,
  defaultFirmRepository,
  type FirmRepository,
  type FirmScopeContext,
} from '../../lib/firestoreRepository.ts';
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

const INVOICE_UPDATE_ALLOWED_KEYS = new Set<string>([
  'status',
  'clientVisible',
  'paidAmount',
  'refundedAmount',
  'lastPaymentId',
  'staffAccessUids',
]);

const INSTALLMENT_UPDATE_ALLOWED_KEYS = new Set<string>([
  'status',
  'clientVisible',
  'paidAmount',
  'paidAtIso',
  'lastPaymentId',
  'staffAccessUids',
]);

const EXPENSE_UPDATE_ALLOWED_KEYS = new Set<string>([
  'status',
  'billedInvoiceId',
  'staffAccessUids',
]);

function buildFinanceScope(firm: FirmDoc, actorUid: string): FirmScopeContext {
  const ctx: FirmScopeContext = { firmId: firm.firmId, ownerUid: firm.ownerUid, actorUid };
  assertFirmScopeContext(ctx);
  return ctx;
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
  repo: FirmRepository = defaultFirmRepository,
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

  const firmCtx = buildFinanceScope(firm, actorUid);
  const linkedClientPortalUid = parsed.linkedClientPortalUid;
  if (input.matter) {
    assertValidResourceId(input.matter.matterId, 'شناسه پرونده');
  }
  if (input.sourceExpenseId) {
    assertValidResourceId(input.sourceExpenseId, 'شناسه هزینه');
  }
  if (parsed.clientId) {
    assertValidResourceId(parsed.clientId, 'شناسه موکل');
  }
  if (parsed.consultationId) {
    assertValidResourceId(parsed.consultationId, 'شناسه مشاوره');
  }
  if (linkedClientPortalUid) {
    assertValidResourceId(linkedClientPortalUid, 'شناسه پورتال موکل');
  }

  const issuedParts = getJalaliPartsFromGregorian(getTodayTehranGregorianYmd());
  const dueParts = getJalaliPartsFromGregorian(parsed.dueDateGregorian);
  const invoiceId = generateId('inv');
  const invoiceNumber = buildInvoiceNumber(issuedParts.year);
  const status: InvoiceStatus = parsed.issueImmediately ? 'ISSUED' : 'DRAFT';
  const clientVisible = Boolean(linkedClientPortalUid) && parsed.issueImmediately;
  const staffAccessUids = buildFinanceStaffAccessUids(firm, memberships, actorUid);

  const nowTs = repo.adapter.serverTimestamp();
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
    createdAt: nowTs,
    updatedAt: nowTs,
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

  await repo.runFirmTransaction(
    firmCtx,
    async (tx) => {
      if (input.sourceExpenseId) {
        const liveExpense = await tx.getScoped<CaseExpenseDoc>(['expenses', input.sourceExpenseId]);
        if (liveExpense.status === 'BILLED') {
          throw new ClientRepositoryError(
            'INVALID_STATE_TRANSITION',
            'این هزینه پیش‌تر به یک صورتحساب متصل و فاکتور شده است.',
          );
        }
      }

      tx.setScoped(['invoices', invoiceId], invoicePayload);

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
            createdAt: nowTs,
            updatedAt: nowTs,
          };
          if (input.matter) {
            instPayload.matterId = input.matter.matterId;
          }
          if (linkedClientPortalUid) {
            instPayload.linkedClientPortalUid = linkedClientPortalUid;
          }
          tx.setScoped(['installments', installmentId], instPayload);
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
          createdAt: nowTs,
        };
        if (input.matter) {
          ledgerPayload.matterId = input.matter.matterId;
          ledgerPayload.matterInternalRef = input.matter.internalRef;
        }
        if (linkedClientPortalUid) {
          ledgerPayload.linkedClientPortalUid = linkedClientPortalUid;
        }
        tx.setScoped(['ledger', ledgerId], ledgerPayload);
      }

      if (input.sourceExpenseId) {
        tx.updateScoped(
          ['expenses', input.sourceExpenseId],
          {
            status: 'BILLED',
            billedInvoiceId: invoiceId,
            staffAccessUids,
          },
          { allowedKeys: EXPENSE_UPDATE_ALLOWED_KEYS },
        );
      }

      if (clientVisible && linkedClientPortalUid && linkedClientPortalUid !== actorUid) {
        const notifId = generateId('ntf');
        tx.setScoped(['notifications', notifId], {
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
          createdAt: nowTs,
        });
      }

      const auditId = generateId('aud');
      tx.setScoped(['auditLogs', auditId], {
        logId: auditId,
        firmId: firm.firmId,
        firmOwnerUid: firm.ownerUid,
        actorUid,
        action: parsed.issueImmediately ? 'INVOICE_ISSUED' : 'INVOICE_DRAFT_CREATED',
        resourceType: 'INVOICE',
        resourceId: invoiceId,
        outcome: 'SUCCESS',
        summary: `${parsed.issueImmediately ? 'صدور' : 'ایجاد پیش‌نویس'} صورتحساب ${invoiceNumber} به نام ${parsed.clientName}`,
        createdAt: nowTs,
      });
    },
    `firms/${firm.firmId}/invoices/${invoiceId}`,
  );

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
  repo: FirmRepository = defaultFirmRepository,
): Promise<void> {
  if (!hasPermission(actorRoles, 'finance.manage')) {
    throw new Error('مجوز نهایی‌سازی صورتحساب را ندارید.');
  }
  const firmCtx = buildFinanceScope(firm, actorUid);
  assertValidResourceId(invoice.invoiceId, 'شناسه صورتحساب');

  const staffAccessUids = buildFinanceStaffAccessUids(firm, memberships, actorUid);
  const todayJalali = getJalaliPartsFromGregorian(getTodayTehranGregorianYmd()).jalaliYmd;
  const nowTs = repo.adapter.serverTimestamp();

  await repo.runFirmTransaction(
    firmCtx,
    async (tx) => {
      const liveInvoice = await tx.getScoped<InvoiceDoc>(['invoices', invoice.invoiceId]);
      if (liveInvoice.status !== 'DRAFT') {
        throw new Error('تنها صورتحساب‌های پیش‌نویس قابل صدور هستند.');
      }
      const clientVisible = Boolean(liveInvoice.linkedClientPortalUid);

      tx.updateScoped(
        ['invoices', invoice.invoiceId],
        {
          status: 'ISSUED',
          clientVisible,
          staffAccessUids,
        },
        { allowedKeys: INVOICE_UPDATE_ALLOWED_KEYS },
      );

      for (const inst of invoiceInstallments) {
        assertValidResourceId(inst.installmentId, 'شناسه قسط');
        tx.updateScoped(
          ['installments', inst.installmentId],
          {
            clientVisible,
            staffAccessUids,
          },
          { allowedKeys: INSTALLMENT_UPDATE_ALLOWED_KEYS },
        );
      }

      const ledgerId = generateId('led');
      const ledgerPayload: Record<string, unknown> = {
        entryId: ledgerId,
        firmId: firm.firmId,
        firmOwnerUid: firm.ownerUid,
        entryType: 'INVOICE_ISSUED',
        direction: 'DEBIT',
        amount: liveInvoice.totalAmount,
        currencyUnit: firm.currencyUnit,
        invoiceId: liveInvoice.invoiceId,
        clientName: liveInvoice.clientName,
        clientVisible,
        gatewayMode: 'NONE',
        occurredDateJalali: todayJalali,
        summary: `صدور نهایی پیش‌نویس صورتحساب ${liveInvoice.invoiceNumber}`.slice(0, 240),
        actorUid,
        actorName: actorName.trim(),
        staffAccessUids,
        createdByUid: actorUid,
        createdAt: nowTs,
      };
      if (liveInvoice.matterId) ledgerPayload.matterId = liveInvoice.matterId;
      if (liveInvoice.matterInternalRef) ledgerPayload.matterInternalRef = liveInvoice.matterInternalRef;
      if (liveInvoice.linkedClientPortalUid) ledgerPayload.linkedClientPortalUid = liveInvoice.linkedClientPortalUid;
      tx.setScoped(['ledger', ledgerId], ledgerPayload);

      if (clientVisible && liveInvoice.linkedClientPortalUid && liveInvoice.linkedClientPortalUid !== actorUid) {
        const notifId = generateId('ntf');
        tx.setScoped(['notifications', notifId], {
          notificationId: notifId,
          firmId: firm.firmId,
          firmOwnerUid: firm.ownerUid,
          recipientUid: liveInvoice.linkedClientPortalUid,
          category: 'SYSTEM_ALERT',
          title: `صورتحساب صادر شد: ${liveInvoice.title}`.slice(0, 180),
          body: `صورتحساب شماره ${liveInvoice.invoiceNumber} در پورتال مالی شما قابل مشاهده و پرداخت است.`,
          targetSection: 'portal-invoices',
          ...(liveInvoice.matterId ? { matterId: liveInvoice.matterId } : {}),
          isRead: false,
          createdByUid: actorUid,
          createdAt: nowTs,
        });
      }

      const auditId = generateId('aud');
      tx.setScoped(['auditLogs', auditId], {
        logId: auditId,
        firmId: firm.firmId,
        firmOwnerUid: firm.ownerUid,
        actorUid,
        action: 'INVOICE_DRAFT_ISSUED',
        resourceType: 'INVOICE',
        resourceId: liveInvoice.invoiceId,
        outcome: 'SUCCESS',
        summary: `نهایی‌سازی و صدور صورتحساب ${liveInvoice.invoiceNumber}`,
        createdAt: nowTs,
      });
    },
    `firms/${firm.firmId}/invoices/${invoice.invoiceId}`,
  );
}

export async function toggleInvoicePortalVisibility(
  firm: FirmDoc,
  memberships: readonly FirmMembershipDoc[],
  actorUid: string,
  actorRoles: readonly string[],
  invoice: InvoiceDoc,
  invoiceInstallments: readonly InvoiceInstallmentDoc[],
  nextVisible: boolean,
  repo: FirmRepository = defaultFirmRepository,
): Promise<void> {
  if (!hasPermission(actorRoles, 'finance.manage')) {
    throw new Error('مجوز تغییر وضعیت نمایش پورتال موکل را ندارید.');
  }
  const firmCtx = buildFinanceScope(firm, actorUid);
  assertValidResourceId(invoice.invoiceId, 'شناسه صورتحساب');

  const staffAccessUids = buildFinanceStaffAccessUids(firm, memberships, actorUid);
  const nowTs = repo.adapter.serverTimestamp();

  await repo.runFirmTransaction(
    firmCtx,
    async (tx) => {
      const liveInvoice = await tx.getScoped<InvoiceDoc>(['invoices', invoice.invoiceId]);
      if (liveInvoice.status === 'DRAFT' || liveInvoice.status === 'VOID') {
        throw new Error('صورتحساب پیش‌نویس یا باطل‌شده امکان انتشار در پورتال موکل را ندارد.');
      }
      if (nextVisible && !liveInvoice.linkedClientPortalUid) {
        throw new Error('برای انتشار در پورتال موکل، اتصال صورتحساب به حساب کاربری موکل (UID) الزامی است.');
      }

      tx.updateScoped(
        ['invoices', liveInvoice.invoiceId],
        {
          clientVisible: nextVisible,
          staffAccessUids,
        },
        { allowedKeys: INVOICE_UPDATE_ALLOWED_KEYS },
      );

      for (const inst of invoiceInstallments) {
        assertValidResourceId(inst.installmentId, 'شناسه قسط');
        tx.updateScoped(
          ['installments', inst.installmentId],
          {
            clientVisible: nextVisible,
            staffAccessUids,
          },
          { allowedKeys: INSTALLMENT_UPDATE_ALLOWED_KEYS },
        );
      }

      const auditId = generateId('aud');
      tx.setScoped(['auditLogs', auditId], {
        logId: auditId,
        firmId: firm.firmId,
        firmOwnerUid: firm.ownerUid,
        actorUid,
        action: nextVisible ? 'INVOICE_PUBLISHED_TO_PORTAL' : 'INVOICE_HIDDEN_FROM_PORTAL',
        resourceType: 'INVOICE',
        resourceId: liveInvoice.invoiceId,
        outcome: 'SUCCESS',
        summary: `${nextVisible ? 'فعال‌سازی' : 'غیرفعال‌سازی'} نمایش صورتحساب ${liveInvoice.invoiceNumber} در پورتال موکل`,
        createdAt: nowTs,
      });
    },
    `firms/${firm.firmId}/invoices/${invoice.invoiceId}`,
  );
}

export async function voidInvoice(
  firm: FirmDoc,
  memberships: readonly FirmMembershipDoc[],
  actorUid: string,
  actorName: string,
  actorRoles: readonly string[],
  invoice: InvoiceDoc,
  invoiceInstallments: readonly InvoiceInstallmentDoc[],
  repo: FirmRepository = defaultFirmRepository,
): Promise<void> {
  if (!hasPermission(actorRoles, 'finance.manage')) {
    throw new Error('مجوز ابطال صورتحساب را ندارید.');
  }
  const firmCtx = buildFinanceScope(firm, actorUid);
  assertValidResourceId(invoice.invoiceId, 'شناسه صورتحساب');

  const staffAccessUids = buildFinanceStaffAccessUids(firm, memberships, actorUid);
  const todayJalali = getJalaliPartsFromGregorian(getTodayTehranGregorianYmd()).jalaliYmd;
  const nowTs = repo.adapter.serverTimestamp();

  await repo.runFirmTransaction(
    firmCtx,
    async (tx) => {
      const liveInvoice = await tx.getScoped<InvoiceDoc>(['invoices', invoice.invoiceId]);
      if (liveInvoice.status === 'VOID') {
        throw new Error('این صورتحساب قبلاً ابطال شده است.');
      }
      if (liveInvoice.paidAmount > 0) {
        throw new Error('برای صورتحسابی که پرداخت ثبت‌شده دارد، ابتدا باید استرداد وجه ثبت شود.');
      }

      tx.updateScoped(
        ['invoices', liveInvoice.invoiceId],
        {
          status: 'VOID',
          clientVisible: false,
          staffAccessUids,
        },
        { allowedKeys: INVOICE_UPDATE_ALLOWED_KEYS },
      );

      for (const inst of invoiceInstallments) {
        assertValidResourceId(inst.installmentId, 'شناسه قسط');
        const liveInst = await tx.getOptionalScoped<InvoiceInstallmentDoc>([
          'installments',
          inst.installmentId,
        ]);
        if (liveInst && liveInst.status !== 'PAID') {
          tx.updateScoped(
            ['installments', inst.installmentId],
            {
              status: 'WAIVED',
              clientVisible: false,
              staffAccessUids,
            },
            { allowedKeys: INSTALLMENT_UPDATE_ALLOWED_KEYS },
          );
        }
      }

      if (liveInvoice.status !== 'DRAFT') {
        const ledgerId = generateId('led');
        const ledgerPayload: Record<string, unknown> = {
          entryId: ledgerId,
          firmId: firm.firmId,
          firmOwnerUid: firm.ownerUid,
          entryType: 'INVOICE_VOIDED',
          direction: 'CREDIT',
          amount: liveInvoice.totalAmount,
          currencyUnit: firm.currencyUnit,
          invoiceId: liveInvoice.invoiceId,
          clientName: liveInvoice.clientName,
          clientVisible: false,
          gatewayMode: 'NONE',
          occurredDateJalali: todayJalali,
          summary: `ابطال صورتحساب ${liveInvoice.invoiceNumber}`.slice(0, 240),
          actorUid,
          actorName: actorName.trim(),
          staffAccessUids,
          createdByUid: actorUid,
          createdAt: nowTs,
        };
        if (liveInvoice.matterId) ledgerPayload.matterId = liveInvoice.matterId;
        if (liveInvoice.matterInternalRef) ledgerPayload.matterInternalRef = liveInvoice.matterInternalRef;
        tx.setScoped(['ledger', ledgerId], ledgerPayload);
      }

      const auditId = generateId('aud');
      tx.setScoped(['auditLogs', auditId], {
        logId: auditId,
        firmId: firm.firmId,
        firmOwnerUid: firm.ownerUid,
        actorUid,
        action: 'INVOICE_VOIDED',
        resourceType: 'INVOICE',
        resourceId: liveInvoice.invoiceId,
        outcome: 'SUCCESS',
        summary: `ابطال صورتحساب ${liveInvoice.invoiceNumber}`,
        createdAt: nowTs,
      });
    },
    `firms/${firm.firmId}/invoices/${invoice.invoiceId}`,
  );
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
  repo: FirmRepository = defaultFirmRepository,
): Promise<string> {
  if (!hasPermission(actorRoles, 'finance.manage')) {
    throw new Error('مجوز ثبت دریافت وجه را ندارید.');
  }
  const firmCtx = buildFinanceScope(firm, actorUid);
  assertValidResourceId(invoice.invoiceId, 'شناسه صورتحساب');
  if (installment) {
    assertValidResourceId(installment.installmentId, 'شناسه قسط');
  }
  assertSameCurrencyUnit(firm.currencyUnit, invoice.currencyUnit);

  const parsed = recordPaymentSchema.parse({
    invoiceId: invoice.invoiceId,
    installmentId: installment?.installmentId,
    amount: input.amount,
    currencyUnit: firm.currencyUnit,
    paymentMethod: input.paymentMethod,
    trackingRef: input.trackingRef,
    notes: input.notes?.trim() || undefined,
  });

  const paymentId = generateId('pay');
  const todayJalali = getJalaliPartsFromGregorian(getTodayTehranGregorianYmd()).jalaliYmd;
  const staffAccessUids = buildFinanceStaffAccessUids(firm, memberships, actorUid);
  const nowTs = repo.adapter.serverTimestamp();

  const gatewayLabelMap: Record<Exclude<PaymentMethod, 'SANDBOX_GATEWAY'>, string> = {
    BANK_TRANSFER: 'ثبت دستی - انتقال بانکی / شبا',
    CARD_POS: 'ثبت دستی - کارت‌خوان دفتر',
    CASH: 'ثبت دستی - رسید نقدی دفتر',
  };

  await repo.runFirmTransaction(
    firmCtx,
    async (tx) => {
      const liveInvoice = await tx.getScoped<InvoiceDoc>(['invoices', invoice.invoiceId]);
      assertSameCurrencyUnit(firm.currencyUnit, liveInvoice.currencyUnit);
      if (!['ISSUED', 'PARTIALLY_PAID', 'OVERDUE'].includes(liveInvoice.status)) {
        throw new ClientRepositoryError(
          'INVALID_STATE_TRANSITION',
          'برای صورتحساب پیش‌نویس، تسویه‌شده، باطل‌شده یا مستردشده امکان ثبت پرداخت وجود ندارد.',
        );
      }
      if (
        !Number.isSafeInteger(liveInvoice.totalAmount) ||
        !Number.isSafeInteger(liveInvoice.paidAmount) ||
        !Number.isSafeInteger(liveInvoice.refundedAmount) ||
        liveInvoice.totalAmount < 1 ||
        liveInvoice.paidAmount < 0 ||
        liveInvoice.paidAmount > liveInvoice.totalAmount ||
        liveInvoice.refundedAmount < 0 ||
        liveInvoice.refundedAmount > liveInvoice.paidAmount
      ) {
        throw new ClientRepositoryError(
          'VALIDATION_FAILED',
          'مقادیر مالی صورتحساب در پایگاه داده نامعتبر است.',
        );
      }

      const remaining = liveInvoice.totalAmount - liveInvoice.paidAmount;
      if (remaining <= 0) {
        throw new ClientRepositoryError(
          'INVALID_STATE_TRANSITION',
          'این صورتحساب پیش‌تر به‌طور کامل تسویه شده است.',
        );
      }
      if (parsed.amount > remaining) {
        throw new ClientRepositoryError(
          'VALIDATION_FAILED',
          'مبلغ پرداخت از مانده قابل پرداخت صورتحساب بیشتر است.',
        );
      }

      const liveInstallment = installment
        ? await tx.getScoped<InvoiceInstallmentDoc>(['installments', installment.installmentId])
        : null;
      if (liveInstallment) {
        if (liveInstallment.invoiceId !== liveInvoice.invoiceId) {
          throw new ClientRepositoryError(
            'TENANT_ISOLATION_VIOLATION',
            'قسط انتخاب‌شده متعلق به این صورتحساب نیست.',
          );
        }
        assertSameCurrencyUnit(liveInvoice.currencyUnit, liveInstallment.currencyUnit);
        if (!['PENDING', 'OVERDUE'].includes(liveInstallment.status)) {
          throw new ClientRepositoryError(
            'INVALID_STATE_TRANSITION',
            'وضعیت فعلی این قسط امکان ثبت پرداخت مجدد را ندارد.',
          );
        }
        if (
          !Number.isSafeInteger(liveInstallment.amount) ||
          !Number.isSafeInteger(liveInstallment.paidAmount) ||
          liveInstallment.amount < 1 ||
          liveInstallment.paidAmount < 0 ||
          liveInstallment.paidAmount > liveInstallment.amount
        ) {
          throw new ClientRepositoryError(
            'VALIDATION_FAILED',
            'مقادیر مالی قسط در پایگاه داده نامعتبر است.',
          );
        }
        const instRemaining = liveInstallment.amount - liveInstallment.paidAmount;
        if (instRemaining <= 0) {
          throw new ClientRepositoryError(
            'INVALID_STATE_TRANSITION',
            'این قسط پیش‌تر به‌طور کامل پرداخت شده است.',
          );
        }
        if (parsed.amount > instRemaining) {
          throw new ClientRepositoryError(
            'VALIDATION_FAILED',
            'مبلغ پرداخت از مانده قابل پرداخت این قسط بیشتر است.',
          );
        }
      }

      const newPaid = liveInvoice.paidAmount + parsed.amount;
      const newStatus: InvoiceStatus = newPaid === liveInvoice.totalAmount ? 'PAID' : 'PARTIALLY_PAID';

      const paymentPayload: Record<string, unknown> = {
        paymentId,
        firmId: firm.firmId,
        firmOwnerUid: firm.ownerUid,
        invoiceId: liveInvoice.invoiceId,
        invoiceNumber: liveInvoice.invoiceNumber,
        entryKind: 'PAYMENT',
        paymentMethod: parsed.paymentMethod,
        gatewayMode: 'MANUAL',
        gatewayName: gatewayLabelMap[input.paymentMethod],
        status: 'VERIFIED',
        amount: parsed.amount,
        currencyUnit: firm.currencyUnit,
        clientName: liveInvoice.clientName,
        clientVisible: liveInvoice.clientVisible,
        trackingRef: parsed.trackingRef,
        paidDateJalali: todayJalali,
        staffAccessUids,
        createdByUid: actorUid,
        createdByName: actorName.trim(),
        createdAt: nowTs,
      };
      if (liveInstallment) paymentPayload.installmentId = liveInstallment.installmentId;
      if (liveInvoice.matterId) paymentPayload.matterId = liveInvoice.matterId;
      if (liveInvoice.linkedClientPortalUid) {
        paymentPayload.linkedClientPortalUid = liveInvoice.linkedClientPortalUid;
      }
      if (parsed.notes) paymentPayload.notes = parsed.notes;

      tx.setScoped(['payments', paymentId], paymentPayload);
      tx.updateScoped(
        ['invoices', liveInvoice.invoiceId],
        {
          paidAmount: newPaid,
          status: newStatus,
          lastPaymentId: paymentId,
          staffAccessUids,
        },
        { allowedKeys: INVOICE_UPDATE_ALLOWED_KEYS },
      );

      if (liveInstallment) {
        const instNewPaid = liveInstallment.paidAmount + parsed.amount;
        const instDone = instNewPaid === liveInstallment.amount;
        tx.updateScoped(
          ['installments', liveInstallment.installmentId],
          {
            paidAmount: instNewPaid,
            status: instDone ? 'PAID' : liveInstallment.status,
            ...(instDone ? { paidAtIso: new Date().toISOString() } : {}),
            lastPaymentId: paymentId,
            staffAccessUids,
          },
          { allowedKeys: INSTALLMENT_UPDATE_ALLOWED_KEYS },
        );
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
        invoiceId: liveInvoice.invoiceId,
        paymentId,
        clientName: liveInvoice.clientName,
        clientVisible: liveInvoice.clientVisible,
        gatewayMode: 'MANUAL',
        occurredDateJalali: todayJalali,
        summary: `وصول دستی صورتحساب ${liveInvoice.invoiceNumber} (${parsed.trackingRef})`.slice(0, 240),
        actorUid,
        actorName: actorName.trim(),
        staffAccessUids,
        createdByUid: actorUid,
        createdAt: nowTs,
      };
      if (liveInvoice.matterId) ledgerPayload.matterId = liveInvoice.matterId;
      if (liveInvoice.matterInternalRef) ledgerPayload.matterInternalRef = liveInvoice.matterInternalRef;
      if (liveInvoice.linkedClientPortalUid) {
        ledgerPayload.linkedClientPortalUid = liveInvoice.linkedClientPortalUid;
      }
      tx.setScoped(['ledger', ledgerId], ledgerPayload);

      if (
        liveInvoice.clientVisible &&
        liveInvoice.linkedClientPortalUid &&
        liveInvoice.linkedClientPortalUid !== actorUid
      ) {
        const notifId = generateId('ntf');
        tx.setScoped(['notifications', notifId], {
          notificationId: notifId,
          firmId: firm.firmId,
          firmOwnerUid: firm.ownerUid,
          recipientUid: liveInvoice.linkedClientPortalUid,
          category: 'SYSTEM_ALERT',
          title: `تایید پرداخت صورتحساب ${liveInvoice.invoiceNumber}`,
          body: `پرداخت با کد پیگیری ${parsed.trackingRef} در سیستم مالی ثبت شد.`,
          targetSection: 'portal-invoices',
          ...(liveInvoice.matterId ? { matterId: liveInvoice.matterId } : {}),
          isRead: false,
          createdByUid: actorUid,
          createdAt: nowTs,
        });
      }

      const auditId = generateId('aud');
      tx.setScoped(['auditLogs', auditId], {
        logId: auditId,
        firmId: firm.firmId,
        firmOwnerUid: firm.ownerUid,
        actorUid,
        action: 'MANUAL_PAYMENT_RECORDED',
        resourceType: 'PAYMENT',
        resourceId: paymentId,
        outcome: 'SUCCESS',
        summary: `ثبت پرداخت دستی برای صورتحساب ${liveInvoice.invoiceNumber} (${parsed.trackingRef})`,
        createdAt: nowTs,
      });
    },
    `firms/${firm.firmId}/payments/${paymentId}`,
  );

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
    installmentId?: string;
  },
  repo: FirmRepository = defaultFirmRepository,
): Promise<string> {
  if (!hasPermission(actorRoles, 'finance.manage')) {
    throw new Error('مجوز ثبت استرداد وجه را ندارید.');
  }
  const firmCtx = buildFinanceScope(firm, actorUid);
  assertValidResourceId(invoice.invoiceId, 'شناسه صورتحساب');
  if (input.installmentId !== undefined) {
    assertValidResourceId(input.installmentId, 'شناسه قسط');
  }
  assertSameCurrencyUnit(firm.currencyUnit, invoice.currencyUnit);

  const parsed = recordRefundSchema.parse({
    invoiceId: invoice.invoiceId,
    ...(input.installmentId ? { installmentId: input.installmentId } : {}),
    amount: input.amount,
    currencyUnit: firm.currencyUnit,
    trackingRef: input.trackingRef,
    reason: input.reason,
  });

  const paymentId = generateId('ref');
  const todayJalali = getJalaliPartsFromGregorian(getTodayTehranGregorianYmd()).jalaliYmd;
  const staffAccessUids = buildFinanceStaffAccessUids(firm, memberships, actorUid);
  const nowTs = repo.adapter.serverTimestamp();

  await repo.runFirmTransaction(
    firmCtx,
    async (tx) => {
      const liveInvoice = await tx.getScoped<InvoiceDoc>(['invoices', invoice.invoiceId]);
      assertSameCurrencyUnit(firm.currencyUnit, liveInvoice.currencyUnit);

      if (liveInvoice.status === 'DRAFT' || liveInvoice.status === 'VOID' || liveInvoice.status === 'REFUNDED') {
        throw new ClientRepositoryError(
          'INVALID_STATE_TRANSITION',
          'امکان ثبت استرداد برای صورتحساب پیش‌نویس، باطل‌شده یا مستردشده وجود ندارد.',
        );
      }
      if (
        !Number.isSafeInteger(liveInvoice.totalAmount) ||
        !Number.isSafeInteger(liveInvoice.paidAmount) ||
        !Number.isSafeInteger(liveInvoice.refundedAmount) ||
        liveInvoice.paidAmount < 0 ||
        liveInvoice.refundedAmount < 0 ||
        liveInvoice.refundedAmount > liveInvoice.paidAmount
      ) {
        throw new ClientRepositoryError(
          'VALIDATION_FAILED',
          'مقادیر مالی صورتحساب در پایگاه داده نامعتبر است.',
        );
      }

      const refundable = liveInvoice.paidAmount - liveInvoice.refundedAmount;
      if (refundable <= 0) {
        throw new ClientRepositoryError(
          'INVALID_STATE_TRANSITION',
          'مبلغ قابل استرداد برای این صورتحساب وجود ندارد.',
        );
      }
      if (parsed.amount > refundable) {
        throw new ClientRepositoryError(
          'VALIDATION_FAILED',
          'مبلغ استرداد نمی‌تواند بیشتر از خالص مبلغ دریافت‌شده باشد.',
        );
      }

      const liveInstallment = parsed.installmentId
        ? await tx.getScoped<InvoiceInstallmentDoc>(['installments', parsed.installmentId])
        : null;
      if (liveInstallment) {
        if (liveInstallment.invoiceId !== liveInvoice.invoiceId) {
          throw new ClientRepositoryError(
            'TENANT_ISOLATION_VIOLATION',
            'قسط انتخاب‌شده برای استرداد متعلق به این صورتحساب نیست.',
          );
        }
        assertSameCurrencyUnit(liveInvoice.currencyUnit, liveInstallment.currencyUnit);
        if (!Number.isSafeInteger(liveInstallment.paidAmount) || parsed.amount > liveInstallment.paidAmount) {
          throw new ClientRepositoryError(
            'VALIDATION_FAILED',
            'مبلغ استرداد از مبلغ دریافت‌شده برای این قسط بیشتر است.',
          );
        }
      }

      const newRefunded = liveInvoice.refundedAmount + parsed.amount;
      const fullyRefunded = newRefunded === liveInvoice.paidAmount;

      const paymentPayload: Record<string, unknown> = {
        paymentId,
        firmId: firm.firmId,
        firmOwnerUid: firm.ownerUid,
        invoiceId: liveInvoice.invoiceId,
        invoiceNumber: liveInvoice.invoiceNumber,
        entryKind: 'REFUND',
        paymentMethod: 'BANK_TRANSFER',
        gatewayMode: 'MANUAL',
        gatewayName: 'استرداد وجه ثبت‌شده توسط واحد مالی',
        status: 'REFUNDED',
        amount: parsed.amount,
        currencyUnit: firm.currencyUnit,
        clientName: liveInvoice.clientName,
        clientVisible: liveInvoice.clientVisible,
        trackingRef: parsed.trackingRef,
        paidDateJalali: todayJalali,
        notes: parsed.reason,
        staffAccessUids,
        createdByUid: actorUid,
        createdByName: actorName.trim(),
        createdAt: nowTs,
      };
      if (liveInstallment) paymentPayload.installmentId = liveInstallment.installmentId;
      if (liveInvoice.matterId) paymentPayload.matterId = liveInvoice.matterId;
      if (liveInvoice.linkedClientPortalUid) {
        paymentPayload.linkedClientPortalUid = liveInvoice.linkedClientPortalUid;
      }

      tx.setScoped(['payments', paymentId], paymentPayload);
      tx.updateScoped(
        ['invoices', liveInvoice.invoiceId],
        {
          refundedAmount: newRefunded,
          status: fullyRefunded ? 'REFUNDED' : liveInvoice.status,
          lastPaymentId: paymentId,
          staffAccessUids,
        },
        { allowedKeys: INVOICE_UPDATE_ALLOWED_KEYS },
      );

      const ledgerId = generateId('led');
      const ledgerPayload: Record<string, unknown> = {
        entryId: ledgerId,
        firmId: firm.firmId,
        firmOwnerUid: firm.ownerUid,
        entryType: 'REFUND_ISSUED',
        direction: 'DEBIT',
        amount: parsed.amount,
        currencyUnit: firm.currencyUnit,
        invoiceId: liveInvoice.invoiceId,
        paymentId,
        clientName: liveInvoice.clientName,
        clientVisible: liveInvoice.clientVisible,
        gatewayMode: 'MANUAL',
        occurredDateJalali: todayJalali,
        summary: `استرداد وجه صورتحساب ${liveInvoice.invoiceNumber}: ${parsed.reason}`.slice(0, 240),
        actorUid,
        actorName: actorName.trim(),
        staffAccessUids,
        createdByUid: actorUid,
        createdAt: nowTs,
      };
      if (liveInvoice.matterId) ledgerPayload.matterId = liveInvoice.matterId;
      if (liveInvoice.matterInternalRef) ledgerPayload.matterInternalRef = liveInvoice.matterInternalRef;
      if (liveInvoice.linkedClientPortalUid) {
        ledgerPayload.linkedClientPortalUid = liveInvoice.linkedClientPortalUid;
      }
      tx.setScoped(['ledger', ledgerId], ledgerPayload);

      const auditId = generateId('aud');
      tx.setScoped(['auditLogs', auditId], {
        logId: auditId,
        firmId: firm.firmId,
        firmOwnerUid: firm.ownerUid,
        actorUid,
        action: 'REFUND_RECORDED',
        resourceType: 'PAYMENT',
        resourceId: paymentId,
        outcome: 'SUCCESS',
        summary: `ثبت استرداد وجه برای صورتحساب ${liveInvoice.invoiceNumber} (${parsed.trackingRef})`,
        createdAt: nowTs,
      });
    },
    `firms/${firm.firmId}/payments/${paymentId}`,
  );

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
  repo: FirmRepository = defaultFirmRepository,
): Promise<string> {
  if (!hasPermission(actorRoles, 'finance.manage')) {
    throw new Error('نقش کاربری شما مجوز ثبت هزینه‌های پرونده و موسسه را ندارد.');
  }
  const firmCtx = buildFinanceScope(firm, actorUid);
  if (input.matter) {
    assertValidResourceId(input.matter.matterId, 'شناسه پرونده');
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
  const nowTs = repo.adapter.serverTimestamp();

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
    createdAt: nowTs,
    updatedAt: nowTs,
  };

  if (input.matter) {
    expensePayload.matterId = input.matter.matterId;
    expensePayload.matterInternalRef = input.matter.internalRef;
    expensePayload.matterTitle = input.matter.title;
  }
  if (parsed.notes) {
    expensePayload.notes = parsed.notes;
  }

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
    createdAt: nowTs,
  };
  if (input.matter) {
    ledgerPayload.matterId = input.matter.matterId;
    ledgerPayload.matterInternalRef = input.matter.internalRef;
  }

  const auditId = generateId('aud');
  await repo.runFirmTransaction(
    firmCtx,
    async (tx) => {
      tx.setScoped(['expenses', expenseId], expensePayload);
      tx.setScoped(['ledger', ledgerId], ledgerPayload);
      tx.setScoped(['auditLogs', auditId], {
        logId: auditId,
        firmId: firm.firmId,
        firmOwnerUid: firm.ownerUid,
        actorUid,
        action: 'CASE_EXPENSE_CREATED',
        resourceType: 'CASE_EXPENSE',
        resourceId: expenseId,
        outcome: 'SUCCESS',
        summary: `ثبت هزینه «${parsed.title}»`,
        createdAt: nowTs,
      });
    },
    `firms/${firm.firmId}/expenses/${expenseId}`,
  );

  return expenseId;
}

export async function updateExpenseStatus(
  firm: FirmDoc,
  memberships: readonly FirmMembershipDoc[],
  actorUid: string,
  actorRoles: readonly string[],
  expense: CaseExpenseDoc,
  status: ExpenseStatus,
  repo: FirmRepository = defaultFirmRepository,
): Promise<void> {
  if (!hasPermission(actorRoles, 'finance.manage')) {
    throw new Error('مجوز تغییر وضعیت هزینه را ندارید.');
  }
  const firmCtx = buildFinanceScope(firm, actorUid);
  assertValidResourceId(expense.expenseId, 'شناسه هزینه');

  const staffAccessUids = buildFinanceStaffAccessUids(firm, memberships, actorUid);
  const nowTs = repo.adapter.serverTimestamp();

  await repo.runFirmTransaction(
    firmCtx,
    async (tx) => {
      const liveExpense = await tx.getScoped<CaseExpenseDoc>(['expenses', expense.expenseId]);
      tx.updateScoped(
        ['expenses', liveExpense.expenseId],
        {
          status,
          staffAccessUids,
        },
        { allowedKeys: EXPENSE_UPDATE_ALLOWED_KEYS },
      );

      const auditId = generateId('aud');
      tx.setScoped(['auditLogs', auditId], {
        logId: auditId,
        firmId: firm.firmId,
        firmOwnerUid: firm.ownerUid,
        actorUid,
        action: 'CASE_EXPENSE_STATUS_UPDATED',
        resourceType: 'CASE_EXPENSE',
        resourceId: liveExpense.expenseId,
        outcome: 'SUCCESS',
        summary: `تغییر وضعیت هزینه «${liveExpense.title}» به ${status}`,
        createdAt: nowTs,
      });
    },
    `firms/${firm.firmId}/expenses/${expense.expenseId}`,
  );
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
  fetchImpl: typeof fetch = fetch,
): Promise<SandboxCheckoutResponse> {
  const idToken = await user.getIdToken();
  const res = await fetchApiWithTimeout(
    fetchImpl,
    '/api/v1/payments/sandbox/checkout',
    {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${idToken}`,
      },
      body: JSON.stringify(payload),
    },
    { timeoutMs: 20_000, retryOnGetOnly: true, maxGetRetries: 0 },
  );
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
  fetchImpl: typeof fetch = fetch,
): Promise<SandboxVerifyResponse> {
  const idToken = await user.getIdToken();
  const res = await fetchApiWithTimeout(
    fetchImpl,
    '/api/v1/payments/sandbox/verify',
    {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${idToken}`,
      },
      body: JSON.stringify(payload),
    },
    { timeoutMs: 20_000, retryOnGetOnly: true, maxGetRetries: 0 },
  );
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
  repo: FirmRepository = defaultFirmRepository,
  fetchImpl: typeof fetch = fetch,
): Promise<SandboxVerifyResponse> {
  assertSafeIntegerAmount(amount, 'مبلغ پرداخت');
  assertSameCurrencyUnit(firm.currencyUnit, invoice.currencyUnit);
  const firmCtx = buildFinanceScope(firm, user.uid);
  assertValidResourceId(invoice.invoiceId, 'شناسه صورتحساب');
  if (installment) {
    assertValidResourceId(installment.installmentId, 'شناسه قسط');
  }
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
  if (installment) {
    if (
      installment.firmId !== firm.firmId ||
      installment.firmOwnerUid !== firm.ownerUid ||
      installment.invoiceId !== invoice.invoiceId
    ) {
      throw new ClientRepositoryError(
        'TENANT_ISOLATION_VIOLATION',
        'قسط انتخاب‌شده متعلق به این صورتحساب یا موسسه نیست.',
      );
    }
    assertSameCurrencyUnit(invoice.currencyUnit, installment.currencyUnit);
    if (!['PENDING', 'OVERDUE'].includes(installment.status)) {
      throw new ClientRepositoryError(
        'INVALID_STATE_TRANSITION',
        'وضعیت فعلی این قسط امکان پرداخت مجدد را ندارد.',
      );
    }
    const instRemaining = installment.amount - installment.paidAmount;
    if (instRemaining <= 0 || amount > instRemaining) {
      throw new ClientRepositoryError(
        'VALIDATION_FAILED',
        'مبلغ پرداخت از مانده قابل پرداخت این قسط بیشتر است.',
      );
    }
  }

  const checkout = await createSandboxCheckoutSession(
    user,
    {
      firmId: firm.firmId,
      invoiceId: invoice.invoiceId,
      installmentId: installment?.installmentId,
      amount,
      currencyUnit: firm.currencyUnit,
      invoiceTitle: invoice.title,
    },
    fetchImpl,
  );

  const verification = await verifySandboxCheckoutSession(
    user,
    {
      sessionToken: checkout.sessionToken,
      simulateOutcome,
    },
    fetchImpl,
  );

  if (verification.status !== 'VERIFIED_SANDBOX') {
    return verification;
  }
  if (
    !Number.isSafeInteger(verification.amount) ||
    verification.amount < 1 ||
    verification.amount !== amount
  ) {
    throw new ClientRepositoryError(
      'VALIDATION_FAILED',
      'مبلغ تاییدشده توسط درگاه پرداخت با مبلغ تراکنش همخوانی ندارد.',
    );
  }

  const trackingRef =
    verification.trackingRef?.trim() || `TRK-SBX-${generateId('ref').toUpperCase()}`;

  const paymentId = generateId('sbx');
  const todayJalali = getJalaliPartsFromGregorian(getTodayTehranGregorianYmd()).jalaliYmd;
  const nowTs = repo.adapter.serverTimestamp();

  await repo.runFirmTransaction(
    firmCtx,
    async (tx) => {
      const liveInvoice = await tx.getScoped<InvoiceDoc>(['invoices', invoice.invoiceId]);
      assertSameCurrencyUnit(firm.currencyUnit, liveInvoice.currencyUnit);
      if (!['ISSUED', 'PARTIALLY_PAID', 'OVERDUE'].includes(liveInvoice.status)) {
        throw new ClientRepositoryError(
          'INVALID_STATE_TRANSITION',
          'این صورتحساب در وضعیت قابل پرداخت قرار ندارد.',
        );
      }
      if (
        !Number.isSafeInteger(liveInvoice.totalAmount) ||
        !Number.isSafeInteger(liveInvoice.paidAmount) ||
        !Number.isSafeInteger(liveInvoice.refundedAmount) ||
        liveInvoice.totalAmount < 1 ||
        liveInvoice.paidAmount < 0 ||
        liveInvoice.paidAmount > liveInvoice.totalAmount ||
        liveInvoice.refundedAmount < 0 ||
        liveInvoice.refundedAmount > liveInvoice.paidAmount
      ) {
        throw new ClientRepositoryError(
          'VALIDATION_FAILED',
          'مقادیر مالی صورتحساب در پایگاه داده نامعتبر است.',
        );
      }
      const liveRemaining = liveInvoice.totalAmount - liveInvoice.paidAmount;
      if (verification.amount <= 0 || verification.amount > liveRemaining) {
        throw new ClientRepositoryError(
          'VALIDATION_FAILED',
          'مبلغ پرداخت از مانده صورتحساب بیشتر است.',
        );
      }

      const liveInst = installment
        ? await tx.getScoped<InvoiceInstallmentDoc>(['installments', installment.installmentId])
        : null;
      if (liveInst) {
        if (liveInst.invoiceId !== liveInvoice.invoiceId) {
          throw new ClientRepositoryError(
            'TENANT_ISOLATION_VIOLATION',
            'قسط انتخاب‌شده متعلق به این صورتحساب نیست.',
          );
        }
        assertSameCurrencyUnit(liveInvoice.currencyUnit, liveInst.currencyUnit);
        if (!['PENDING', 'OVERDUE'].includes(liveInst.status)) {
          throw new ClientRepositoryError(
            'INVALID_STATE_TRANSITION',
            'وضعیت فعلی این قسط امکان پرداخت مجدد را ندارد.',
          );
        }
        if (
          !Number.isSafeInteger(liveInst.amount) ||
          !Number.isSafeInteger(liveInst.paidAmount) ||
          liveInst.amount < 1 ||
          liveInst.paidAmount < 0 ||
          liveInst.paidAmount > liveInst.amount
        ) {
          throw new ClientRepositoryError(
            'VALIDATION_FAILED',
            'مقادیر مالی قسط در پایگاه داده نامعتبر است.',
          );
        }
        const liveInstRemaining = liveInst.amount - liveInst.paidAmount;
        if (liveInstRemaining <= 0 || verification.amount > liveInstRemaining) {
          throw new ClientRepositoryError(
            'VALIDATION_FAILED',
            'مبلغ پرداخت از مانده این قسط بیشتر است.',
          );
        }
      }

      const newPaid = liveInvoice.paidAmount + verification.amount;
      const newStatus: InvoiceStatus = newPaid === liveInvoice.totalAmount ? 'PAID' : 'PARTIALLY_PAID';
      const staffAccessUids = isManager
        ? buildFinanceStaffAccessUids(firm, memberships, user.uid)
        : liveInvoice.staffAccessUids;

      const clientVisible = true;
      const linkedClientPortalUid = liveInvoice.linkedClientPortalUid ?? user.uid;

      const paymentPayload: Record<string, unknown> = {
        paymentId,
        firmId: firm.firmId,
        firmOwnerUid: firm.ownerUid,
        invoiceId: liveInvoice.invoiceId,
        invoiceNumber: liveInvoice.invoiceNumber,
        entryKind: 'PAYMENT',
        paymentMethod: 'SANDBOX_GATEWAY',
        gatewayMode: 'SANDBOX',
        gatewayName: verification.gatewayName,
        status: 'VERIFIED',
        amount: verification.amount,
        currencyUnit: firm.currencyUnit,
        clientName: liveInvoice.clientName,
        linkedClientPortalUid,
        clientVisible,
        trackingRef,
        paidDateJalali: todayJalali,
        notes: 'تراکنش شبیه‌سازی‌شده در محیط Sandbox (بدون کسر وجه واقعی)',
        staffAccessUids,
        createdByUid: user.uid,
        createdByName: actorName.trim(),
        createdAt: nowTs,
      };
      if (liveInst) paymentPayload.installmentId = liveInst.installmentId;
      if (liveInvoice.matterId) paymentPayload.matterId = liveInvoice.matterId;

      tx.setScoped(['payments', paymentId], paymentPayload);
      tx.updateScoped(
        ['invoices', liveInvoice.invoiceId],
        {
          paidAmount: newPaid,
          status: newStatus,
          lastPaymentId: paymentId,
        },
        { allowedKeys: INVOICE_UPDATE_ALLOWED_KEYS },
      );

      if (liveInst) {
        const instNewPaid = liveInst.paidAmount + verification.amount;
        const instDone = instNewPaid === liveInst.amount;
        tx.updateScoped(
          ['installments', liveInst.installmentId],
          {
            paidAmount: instNewPaid,
            status: instDone ? 'PAID' : liveInst.status,
            ...(instDone ? { paidAtIso: verification.verifiedAtIso } : {}),
            lastPaymentId: paymentId,
            ...(isManager ? { staffAccessUids } : {}),
          },
          { allowedKeys: INSTALLMENT_UPDATE_ALLOWED_KEYS },
        );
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
        invoiceId: liveInvoice.invoiceId,
        paymentId,
        clientName: liveInvoice.clientName,
        linkedClientPortalUid,
        clientVisible: true,
        gatewayMode: 'SANDBOX',
        occurredDateJalali: todayJalali,
        summary: `پرداخت آزمایشی (Sandbox) صورتحساب ${liveInvoice.invoiceNumber} (${trackingRef})`.slice(
          0,
          240,
        ),
        actorUid: user.uid,
        actorName: actorName.trim(),
        staffAccessUids,
        createdByUid: user.uid,
        createdAt: nowTs,
      };
      if (liveInvoice.matterId) ledgerPayload.matterId = liveInvoice.matterId;
      if (liveInvoice.matterInternalRef) ledgerPayload.matterInternalRef = liveInvoice.matterInternalRef;
      tx.setScoped(['ledger', ledgerId], ledgerPayload);

      const recipientUid = isManager ? liveInvoice.linkedClientPortalUid : firm.ownerUid;
      if (recipientUid && recipientUid !== user.uid) {
        const notifId = generateId('ntf');
        tx.setScoped(['notifications', notifId], {
          notificationId: notifId,
          firmId: firm.firmId,
          firmOwnerUid: firm.ownerUid,
          recipientUid,
          category: 'SYSTEM_ALERT',
          title: `پرداخت آزمایشی ثبت شد (${liveInvoice.invoiceNumber})`,
          body: `تراکنش Sandbox با کد رهگیری ${trackingRef} ثبت و صورتحساب به‌روزرسانی شد.`,
          targetSection: isManager ? 'portal-invoices' : 'finance',
          ...(liveInvoice.matterId ? { matterId: liveInvoice.matterId } : {}),
          isRead: false,
          createdByUid: user.uid,
          createdAt: nowTs,
        });
      }

      const auditId = generateId('aud');
      tx.setScoped(['auditLogs', auditId], {
        logId: auditId,
        firmId: firm.firmId,
        firmOwnerUid: firm.ownerUid,
        actorUid: user.uid,
        action: 'SANDBOX_PAYMENT_VERIFIED',
        resourceType: 'PAYMENT',
        resourceId: paymentId,
        outcome: 'SUCCESS',
        summary: `پرداخت آزمایشی Sandbox برای صورتحساب ${liveInvoice.invoiceNumber} (${trackingRef})`,
        createdAt: nowTs,
      });
    },
    `firms/${firm.firmId}/payments/${paymentId}`,
  );

  return verification;
}
