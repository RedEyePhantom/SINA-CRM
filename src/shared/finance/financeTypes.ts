import { z } from 'zod';
import type { CurrencyUnit } from '../localization/currency.ts';
import { toLatinDigits } from '../localization/jalali.ts';
import type { LocaleMode } from '../localization/locale.ts';
import { addJalaliMonths, getJalaliPartsFromGregorian } from '../schedule/deadlineCalculator.ts';
import { nonEmptyPersianTextSchema } from '../validation/primitives.ts';

const gregorianYmdSchema = z
  .string()
  .trim()
  .transform((v) => toLatinDigits(v))
  .refine((v) => /^\d{4}-\d{2}-\d{2}$/.test(v), 'تاریخ میلادی معتبر نیست (YYYY-MM-DD).');

export const INVOICE_TYPES = [
  'CONSULTATION_FEE',
  'RETAINER',
  'LEGAL_FEES',
  'INSTALLMENT_PLAN',
  'CASE_EXPENSE',
] as const;

export type InvoiceType = (typeof INVOICE_TYPES)[number];

export const INVOICE_TYPE_LABELS_FA: Record<InvoiceType, string> = {
  CONSULTATION_FEE: 'حق‌المشاوره',
  RETAINER: 'پیش‌پرداخت / علی‌الحساب',
  LEGAL_FEES: 'حق‌الوکاله پرونده',
  INSTALLMENT_PLAN: 'قرارداد مالی اقساطی',
  CASE_EXPENSE: 'بازپرداخت هزینه پرونده',
};

export const INVOICE_TYPE_LABELS_EN: Record<InvoiceType, string> = {
  CONSULTATION_FEE: 'Consultation Fee',
  RETAINER: 'Retainer / Advance',
  LEGAL_FEES: 'Legal Representation Fee',
  INSTALLMENT_PLAN: 'Installment Fee Plan',
  CASE_EXPENSE: 'Case Expense Reimbursement',
};

export function getInvoiceTypeLabel(type: InvoiceType, locale: LocaleMode = 'fa'): string {
  return (locale === 'en' ? INVOICE_TYPE_LABELS_EN : INVOICE_TYPE_LABELS_FA)[type] ?? type;
}

export const INVOICE_STATUSES = [
  'DRAFT',
  'ISSUED',
  'PARTIALLY_PAID',
  'PAID',
  'OVERDUE',
  'VOID',
  'REFUNDED',
] as const;

export type InvoiceStatus = (typeof INVOICE_STATUSES)[number];

export const INVOICE_STATUS_LABELS_FA: Record<InvoiceStatus, string> = {
  DRAFT: 'پیش‌نویس',
  ISSUED: 'صادرشده',
  PARTIALLY_PAID: 'پرداخت جزئی',
  PAID: 'تسویه‌شده',
  OVERDUE: 'سررسید گذشته',
  VOID: 'ابطال‌شده',
  REFUNDED: 'مستردشده',
};

export const INVOICE_STATUS_LABELS_EN: Record<InvoiceStatus, string> = {
  DRAFT: 'Draft',
  ISSUED: 'Issued',
  PARTIALLY_PAID: 'Partially Paid',
  PAID: 'Paid in Full',
  OVERDUE: 'Overdue',
  VOID: 'Voided',
  REFUNDED: 'Refunded',
};

export function getInvoiceStatusLabel(status: InvoiceStatus, locale: LocaleMode = 'fa'): string {
  return (locale === 'en' ? INVOICE_STATUS_LABELS_EN : INVOICE_STATUS_LABELS_FA)[status] ?? status;
}

export const INSTALLMENT_STATUSES = ['PENDING', 'PAID', 'OVERDUE', 'WAIVED'] as const;

export type InstallmentStatus = (typeof INSTALLMENT_STATUSES)[number];

export const INSTALLMENT_STATUS_LABELS_FA: Record<InstallmentStatus, string> = {
  PENDING: 'در انتظار سررسید',
  PAID: 'پرداخت‌شده',
  OVERDUE: 'معوق',
  WAIVED: 'بخشیده‌شده',
};

export const INSTALLMENT_STATUS_LABELS_EN: Record<InstallmentStatus, string> = {
  PENDING: 'Pending Due Date',
  PAID: 'Paid',
  OVERDUE: 'Overdue',
  WAIVED: 'Waived',
};

export function getInstallmentStatusLabel(status: InstallmentStatus, locale: LocaleMode = 'fa'): string {
  return (locale === 'en' ? INSTALLMENT_STATUS_LABELS_EN : INSTALLMENT_STATUS_LABELS_FA)[status] ?? status;
}

export const PAYMENT_METHODS = [
  'SANDBOX_GATEWAY',
  'BANK_TRANSFER',
  'CARD_POS',
  'CASH',
] as const;

export type PaymentMethod = (typeof PAYMENT_METHODS)[number];

export const PAYMENT_METHOD_LABELS_FA: Record<PaymentMethod, string> = {
  SANDBOX_GATEWAY: 'درگاه آزمایشی آنلاین (Sandbox)',
  BANK_TRANSFER: 'انتقال بانکی / شبا',
  CARD_POS: 'کارت‌خوان دفتر',
  CASH: 'نقدی با رسید رسمی',
};

export const PAYMENT_METHOD_LABELS_EN: Record<PaymentMethod, string> = {
  SANDBOX_GATEWAY: 'Online Sandbox Gateway',
  BANK_TRANSFER: 'Bank Transfer / IBAN',
  CARD_POS: 'Office Card Terminal',
  CASH: 'Cash (Official Receipt)',
};

export function getPaymentMethodLabel(method: PaymentMethod, locale: LocaleMode = 'fa'): string {
  return (locale === 'en' ? PAYMENT_METHOD_LABELS_EN : PAYMENT_METHOD_LABELS_FA)[method] ?? method;
}

export const PAYMENT_ENTRY_KINDS = ['PAYMENT', 'REFUND'] as const;

export type PaymentEntryKind = (typeof PAYMENT_ENTRY_KINDS)[number];

export const PAYMENT_ENTRY_KIND_LABELS_FA: Record<PaymentEntryKind, string> = {
  PAYMENT: 'دریافت وجه',
  REFUND: 'استرداد وجه',
};

export const PAYMENT_ENTRY_KIND_LABELS_EN: Record<PaymentEntryKind, string> = {
  PAYMENT: 'Payment Received',
  REFUND: 'Refund Issued',
};

export function getPaymentEntryKindLabel(kind: PaymentEntryKind, locale: LocaleMode = 'fa'): string {
  return (locale === 'en' ? PAYMENT_ENTRY_KIND_LABELS_EN : PAYMENT_ENTRY_KIND_LABELS_FA)[kind] ?? kind;
}

export const PAYMENT_STATUSES = ['VERIFIED', 'REFUNDED', 'FAILED'] as const;

export type PaymentStatus = (typeof PAYMENT_STATUSES)[number];

export const EXPENSE_CATEGORIES = [
  'COURT_FEE',
  'EXPERT_FEE',
  'TRANSLATION',
  'TRAVEL',
  'ADMINISTRATIVE',
  'OTHER',
] as const;

export type ExpenseCategory = (typeof EXPENSE_CATEGORIES)[number];

export const EXPENSE_CATEGORY_LABELS_FA: Record<ExpenseCategory, string> = {
  COURT_FEE: 'هزینه دادرسی / تمبر قضایی',
  EXPERT_FEE: 'دستمزد کارشناس رسمی',
  TRANSLATION: 'ترجمه رسمی و تصدیق',
  TRAVEL: 'ایاب و ذهاب و ماموریت',
  ADMINISTRATIVE: 'هزینه اداری و ثبتی',
  OTHER: 'سایر هزینه‌های پرونده',
};

export const EXPENSE_CATEGORY_LABELS_EN: Record<ExpenseCategory, string> = {
  COURT_FEE: 'Court Filing & Stamp Fee',
  EXPERT_FEE: 'Court-Appointed Expert Fee',
  TRANSLATION: 'Certified Translation',
  TRAVEL: 'Travel & Dispatch',
  ADMINISTRATIVE: 'Administrative & Registry Fee',
  OTHER: 'Other Case Expense',
};

export function getExpenseCategoryLabel(category: ExpenseCategory, locale: LocaleMode = 'fa'): string {
  return (locale === 'en' ? EXPENSE_CATEGORY_LABELS_EN : EXPENSE_CATEGORY_LABELS_FA)[category] ?? category;
}

export const EXPENSE_STATUSES = ['RECORDED', 'BILLED', 'REIMBURSED', 'VOID'] as const;

export type ExpenseStatus = (typeof EXPENSE_STATUSES)[number];

export const EXPENSE_STATUS_LABELS_FA: Record<ExpenseStatus, string> = {
  RECORDED: 'ثبت‌شده',
  BILLED: 'منظورشده در صورتحساب',
  REIMBURSED: 'تسویه‌شده',
  VOID: 'لغوشده',
};

export const EXPENSE_STATUS_LABELS_EN: Record<ExpenseStatus, string> = {
  RECORDED: 'Recorded',
  BILLED: 'Billed on Invoice',
  REIMBURSED: 'Reimbursed',
  VOID: 'Voided',
};

export function getExpenseStatusLabel(status: ExpenseStatus, locale: LocaleMode = 'fa'): string {
  return (locale === 'en' ? EXPENSE_STATUS_LABELS_EN : EXPENSE_STATUS_LABELS_FA)[status] ?? status;
}

export const LEDGER_ENTRY_TYPES = [
  'INVOICE_ISSUED',
  'PAYMENT_RECEIVED',
  'REFUND_ISSUED',
  'EXPENSE_RECORDED',
  'INVOICE_VOIDED',
] as const;

export type LedgerEntryType = (typeof LEDGER_ENTRY_TYPES)[number];

export const LEDGER_ENTRY_TYPE_LABELS_FA: Record<LedgerEntryType, string> = {
  INVOICE_ISSUED: 'صدور صورتحساب',
  PAYMENT_RECEIVED: 'وصول پرداخت',
  REFUND_ISSUED: 'ثبت استرداد وجه',
  EXPENSE_RECORDED: 'ثبت هزینه',
  INVOICE_VOIDED: 'ابطال صورتحساب',
};

export const LEDGER_ENTRY_TYPE_LABELS_EN: Record<LedgerEntryType, string> = {
  INVOICE_ISSUED: 'Invoice Issued',
  PAYMENT_RECEIVED: 'Payment Collected',
  REFUND_ISSUED: 'Refund Recorded',
  EXPENSE_RECORDED: 'Expense Recorded',
  INVOICE_VOIDED: 'Invoice Voided',
};

export function getLedgerEntryTypeLabel(entryType: LedgerEntryType, locale: LocaleMode = 'fa'): string {
  return (locale === 'en' ? LEDGER_ENTRY_TYPE_LABELS_EN : LEDGER_ENTRY_TYPE_LABELS_FA)[entryType] ?? entryType;
}

export type LedgerDirection = 'DEBIT' | 'CREDIT';

export interface InvoiceLineItem {
  title: string;
  quantity: number;
  unitPrice: number;
  lineTotal: number;
}

export interface ComputedInvoiceTotals {
  lineItems: InvoiceLineItem[];
  subtotalAmount: number;
  discountAmount: number;
  taxAmount: number;
  totalAmount: number;
}

export const MAX_FINANCE_AMOUNT = 1_000_000_000_000;

export function assertSafeIntegerAmount(
  value: number,
  fieldLabel = 'مبلغ',
  locale: LocaleMode = 'fa',
): number {
  if (!Number.isSafeInteger(value) || value < 0 || value > MAX_FINANCE_AMOUNT) {
    throw new RangeError(
      locale === 'en'
        ? `${fieldLabel} must be a non-negative integer within the permitted range.`
        : `${fieldLabel} باید عدد صحیح نامنفی در محدوده مجاز باشد.`,
    );
  }
  return value;
}

export function assertSameCurrencyUnit(
  firmUnit: CurrencyUnit,
  recordUnit: CurrencyUnit,
  locale: LocaleMode = 'fa',
): void {
  if (firmUnit !== recordUnit) {
    throw new Error(
      locale === 'en'
        ? `Currency mismatch: this firm's ledger operates exclusively in "${firmUnit}" and cannot mix IRR and IRT.`
        : `عدم تطابق واحد پولی: دفترکل این موسسه صرفاً با واحد «${firmUnit}» کار می‌کند و ترکیب ریال و تومان مجاز نیست.`,
    );
  }
}

export function computeInvoiceTotals(
  rawItems: ReadonlyArray<{ title: string; quantity: number; unitPrice: number }>,
  discountAmount: number,
  taxPercent: number,
  locale: LocaleMode = 'fa',
): ComputedInvoiceTotals {
  const isEn = locale === 'en';
  if (rawItems.length === 0 || rawItems.length > 20) {
    throw new Error(
      isEn
        ? 'An invoice must contain between 1 and 20 line items.'
        : 'صورتحساب باید بین ۱ تا ۲۰ ردیف داشته باشد.',
    );
  }
  const cleanDiscount = assertSafeIntegerAmount(
    discountAmount,
    isEn ? 'Discount' : 'تخفیف',
    locale,
  );
  if (!Number.isInteger(taxPercent) || taxPercent < 0 || taxPercent > 25) {
    throw new RangeError(
      isEn
        ? 'Tax percentage must be an integer between 0 and 25.'
        : 'درصد مالیات باید عدد صحیح بین ۰ تا ۲۵ باشد.',
    );
  }

  let subtotalAmount = 0;
  const lineItems: InvoiceLineItem[] = rawItems.map((item) => {
    const qty = Math.trunc(item.quantity);
    const unitPrice = assertSafeIntegerAmount(
      Math.trunc(item.unitPrice),
      isEn ? 'Unit price' : 'مبلغ واحد',
      locale,
    );
    if (!Number.isInteger(qty) || qty < 1 || qty > 1000) {
      throw new RangeError(
        isEn
          ? 'Line item quantity must be between 1 and 1000.'
          : 'تعداد ردیف صورتحساب باید بین ۱ تا ۱۰۰۰ باشد.',
      );
    }
    if (unitPrice < 1) {
      throw new RangeError(
        isEn
          ? 'Line item unit price must be greater than zero.'
          : 'مبلغ واحد ردیف صورتحساب باید بزرگتر از صفر باشد.',
      );
    }
    const lineTotal = qty * unitPrice;
    assertSafeIntegerAmount(lineTotal, isEn ? 'Line total' : 'جمع ردیف', locale);
    subtotalAmount += lineTotal;
    return {
      title: item.title.trim(),
      quantity: qty,
      unitPrice,
      lineTotal,
    };
  });

  if (cleanDiscount >= subtotalAmount) {
    throw new Error(
      isEn
        ? 'Discount cannot equal or exceed the line-item subtotal.'
        : 'مبلغ تخفیف نمی‌تواند برابر یا بیشتر از جمع کل ردیف‌ها باشد.',
    );
  }

  const taxableBase = subtotalAmount - cleanDiscount;
  const taxAmount = Math.trunc((taxableBase * taxPercent) / 100);
  const totalAmount = taxableBase + taxAmount;
  assertSafeIntegerAmount(totalAmount, isEn ? 'Invoice total' : 'مبلغ نهایی صورتحساب', locale);

  return {
    lineItems,
    subtotalAmount,
    discountAmount: cleanDiscount,
    taxAmount,
    totalAmount,
  };
}

export function generateInstallmentSchedule(
  totalAmount: number,
  count: number,
  firstDueGregorian: string,
  locale: LocaleMode = 'fa',
): Array<{
  installmentNumber: number;
  amount: number;
  dueDateJalali: string;
  dueDateGregorian: string;
}> {
  const isEn = locale === 'en';
  const safeTotal = assertSafeIntegerAmount(totalAmount, isEn ? 'Total amount' : 'مبلغ کل', locale);
  if (safeTotal < count || count < 1 || count > 24) {
    throw new RangeError(
      isEn
        ? 'Installment count must be between 1 and 24 and fit within the total amount.'
        : 'تعداد اقساط باید بین ۱ تا ۲۴ و متناسب با مبلغ کل باشد.',
    );
  }

  const parsedDue = gregorianYmdSchema.safeParse(firstDueGregorian);
  if (!parsedDue.success) {
    throw new Error(
      isEn
        ? 'First installment due date is invalid (YYYY-MM-DD).'
        : 'تاریخ اولین سررسید معتبر نیست (YYYY-MM-DD).',
    );
  }

  const baseShare = Math.trunc(safeTotal / count);
  const remainder = safeTotal - baseShare * count;

  const schedule: Array<{
    installmentNumber: number;
    amount: number;
    dueDateJalali: string;
    dueDateGregorian: string;
  }> = [];

  for (let i = 0; i < count; i += 1) {
    const gStr = addJalaliMonths(parsedDue.data, i);
    const jParts = getJalaliPartsFromGregorian(gStr);
    schedule.push({
      installmentNumber: i + 1,
      amount: i === 0 ? baseShare + remainder : baseShare,
      dueDateJalali: jParts.jalaliYmd,
      dueDateGregorian: gStr,
    });
  }

  return schedule;
}

export interface FinanceSummaryMetrics {
  totalInvoiced: number;
  totalCollected: number;
  totalRefunded: number;
  totalOutstanding: number;
  totalExpenses: number;
  overdueInstallmentsCount: number;
}

export function summarizeFirmFinance(params: {
  invoices: ReadonlyArray<{
    status: InvoiceStatus;
    totalAmount: number;
    paidAmount: number;
    refundedAmount: number;
  }>;
  expenses: ReadonlyArray<{
    status: ExpenseStatus;
    amount: number;
  }>;
  installments: ReadonlyArray<{
    status: InstallmentStatus;
  }>;
}): FinanceSummaryMetrics {
  let totalInvoiced = 0;
  let totalCollected = 0;
  let totalRefunded = 0;
  let totalOutstanding = 0;
  let totalExpenses = 0;

  for (const inv of params.invoices) {
    if (inv.status !== 'DRAFT' && inv.status !== 'VOID') {
      totalInvoiced += inv.totalAmount;
      totalCollected += inv.paidAmount;
      totalRefunded += inv.refundedAmount;
      if (inv.status !== 'REFUNDED' && inv.status !== 'PAID') {
        totalOutstanding += Math.max(0, inv.totalAmount - inv.paidAmount);
      }
    }
  }

  for (const exp of params.expenses) {
    if (exp.status !== 'VOID') {
      totalExpenses += exp.amount;
    }
  }

  const overdueInstallmentsCount = params.installments.filter(
    (inst) => inst.status === 'OVERDUE',
  ).length;

  return {
    totalInvoiced,
    totalCollected,
    totalRefunded,
    totalOutstanding,
    totalExpenses,
    overdueInstallmentsCount,
  };
}

export const invoiceLineItemSchema = z.object({
  title: nonEmptyPersianTextSchema(2, 140),
  quantity: z.number().int().min(1).max(1000),
  unitPrice: z.number().int().min(1).max(MAX_FINANCE_AMOUNT),
});

export const createInvoiceSchema = z.object({
  title: nonEmptyPersianTextSchema(3, 180),
  invoiceType: z.enum(INVOICE_TYPES),
  currencyUnit: z.enum(['IRR', 'IRT']),
  clientName: nonEmptyPersianTextSchema(2, 140),
  clientId: z.string().trim().max(128).optional(),
  linkedClientPortalUid: z.string().trim().max(128).optional(),
  matterId: z.string().trim().max(128).optional(),
  consultationId: z.string().trim().max(128).optional(),
  dueDateGregorian: gregorianYmdSchema,
  discountAmount: z.number().int().min(0).max(MAX_FINANCE_AMOUNT).default(0),
  taxPercent: z.number().int().min(0).max(25).default(0),
  issueImmediately: z.boolean().default(true),
  installmentCount: z.number().int().min(0).max(24).default(0),
  notes: z.string().trim().max(1000).optional(),
  lineItems: z.array(invoiceLineItemSchema).min(1).max(20),
});

export const recordPaymentSchema = z.object({
  invoiceId: z.string().trim().min(1).max(128),
  installmentId: z.string().trim().max(128).optional(),
  amount: z.number().int().min(1).max(MAX_FINANCE_AMOUNT),
  currencyUnit: z.enum(['IRR', 'IRT']),
  paymentMethod: z.enum(PAYMENT_METHODS),
  trackingRef: z.string().trim().min(3).max(80),
  notes: z.string().trim().max(500).optional(),
});

export const recordRefundSchema = z.object({
  invoiceId: z.string().trim().min(1).max(128),
  installmentId: z.string().trim().min(1).max(128).optional(),
  amount: z.number().int().min(1).max(MAX_FINANCE_AMOUNT),
  currencyUnit: z.enum(['IRR', 'IRT']),
  trackingRef: z.string().trim().min(3).max(80),
  reason: nonEmptyPersianTextSchema(4, 300),
});

export const createExpenseSchema = z.object({
  title: nonEmptyPersianTextSchema(3, 160),
  category: z.enum(EXPENSE_CATEGORIES),
  amount: z.number().int().min(1).max(MAX_FINANCE_AMOUNT),
  currencyUnit: z.enum(['IRR', 'IRT']),
  matterId: z.string().trim().max(128).optional(),
  expenseDateGregorian: gregorianYmdSchema,
  isBillableToClient: z.boolean().default(true),
  notes: z.string().trim().max(600).optional(),
});

export const sandboxCheckoutSchema = z.object({
  firmId: z.string().trim().min(1).max(128).regex(/^[a-zA-Z0-9_-]+$/),
  invoiceId: z.string().trim().min(1).max(128).regex(/^[a-zA-Z0-9_-]+$/),
  installmentId: z.string().trim().max(128).regex(/^[a-zA-Z0-9_-]+$/).optional(),
  amount: z.number().int().min(1).max(MAX_FINANCE_AMOUNT),
  currencyUnit: z.enum(['IRR', 'IRT']),
  invoiceTitle: nonEmptyPersianTextSchema(2, 180),
});

export const sandboxVerifySchema = z.object({
  sessionToken: z.string().trim().min(16).max(1024),
  simulateOutcome: z.enum(['SUCCEED', 'FAIL']).default('SUCCEED'),
});
