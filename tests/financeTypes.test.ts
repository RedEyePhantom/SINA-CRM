import { describe, expect, it } from 'vitest';
import {
  assertSameCurrencyUnit,
  computeInvoiceTotals,
  createExpenseSchema,
  createInvoiceSchema,
  generateInstallmentSchedule,
  recordPaymentSchema,
  recordRefundSchema,
  sandboxCheckoutSchema,
  sandboxVerifySchema,
  summarizeFirmFinance,
} from '../src/shared/finance/financeTypes.ts';

describe('Phase 8 finance calculations, integer currency safety & Zod schemas', () => {
  it('computes invoice totals strictly in integer minor units without floating-point drift', () => {
    const res = computeInvoiceTotals(
      [
        { title: 'حق‌الوکاله مرحله بدوی', quantity: 1, unitPrice: 25_000_000 },
        { title: 'تنظیم لایحه دفاعیه', quantity: 2, unitPrice: 3_500_000 },
      ],
      2_000_000,
      10,
    );

    expect(res.subtotalAmount).toBe(32_000_000);
    expect(res.discountAmount).toBe(2_000_000);
    expect(res.taxAmount).toBe(3_000_000);
    expect(res.totalAmount).toBe(33_000_000);

    expect(() =>
      computeInvoiceTotals(
        [{ title: 'ردیف نامعتبر', quantity: 1, unitPrice: 1_000_000 }],
        1_000_000,
        0,
      ),
    ).toThrow();
    expect(() =>
      computeInvoiceTotals(
        [{ title: 'مالیات نامعتبر', quantity: 1, unitPrice: 1_000_000 }],
        0,
        30,
      ),
    ).toThrow();
  });

  it('rejects mixed IRR and IRT currencies within the same firm ledger', () => {
    expect(() => assertSameCurrencyUnit('IRT', 'IRT')).not.toThrow();
    expect(() => assertSameCurrencyUnit('IRT', 'IRR')).toThrow();
  });

  it('splits installment schedules cleanly with integer remainder on the first installment', () => {
    const schedule = generateInstallmentSchedule(10_000_001, 3, '2026-04-01');
    expect(schedule).toHaveLength(3);
    expect(schedule[0].amount).toBe(3_333_335);
    expect(schedule[1].amount).toBe(3_333_333);
    expect(schedule[2].amount).toBe(3_333_333);
    expect(schedule.reduce((acc, row) => acc + row.amount, 0)).toBe(10_000_001);
    expect(schedule[0].dueDateGregorian).toBe('2026-04-01');
    expect(schedule[1].dueDateGregorian).toBe('2026-05-02');
    expect(schedule[2].dueDateGregorian).toBe('2026-06-02');
    expect(schedule[0].dueDateJalali).toBe('1405/01/12');
    expect(schedule[1].dueDateJalali).toBe('1405/02/12');

    // End of 31-day Shahrivar clamps cleanly to day 30 in Mehr and Aban
    const clampedSchedule = generateInstallmentSchedule(3_000_000, 3, '2026-09-22');
    expect(clampedSchedule.map((row) => row.dueDateJalali)).toEqual([
      '1405/06/31',
      '1405/07/30',
      '1405/08/30',
    ]);
  });

  it('summarizes invoiced, collected, refunded, outstanding, expenses and overdue counts accurately', () => {
    const summary = summarizeFirmFinance({
      invoices: [
        { status: 'DRAFT', totalAmount: 9_000_000, paidAmount: 0, refundedAmount: 0 },
        { status: 'VOID', totalAmount: 5_000_000, paidAmount: 0, refundedAmount: 0 },
        { status: 'PARTIALLY_PAID', totalAmount: 10_000_000, paidAmount: 4_000_000, refundedAmount: 0 },
        { status: 'PAID', totalAmount: 6_000_000, paidAmount: 6_000_000, refundedAmount: 1_000_000 },
      ],
      expenses: [
        { status: 'RECORDED', amount: 1_200_000 },
        { status: 'VOID', amount: 800_000 },
      ],
      installments: [{ status: 'OVERDUE' }, { status: 'PAID' }, { status: 'OVERDUE' }],
    });

    expect(summary).toEqual({
      totalInvoiced: 16_000_000,
      totalCollected: 10_000_000,
      totalRefunded: 1_000_000,
      totalOutstanding: 6_000_000,
      totalExpenses: 1_200_000,
      overdueInstallmentsCount: 2,
    });
  });

  it('validates invoice, payment, refund, expense, and sandbox checkout schemas', () => {
    expect(
      createInvoiceSchema.safeParse({
        title: 'قرارداد حق‌الوکاله پرونده مطالبه وجه',
        invoiceType: 'LEGAL_FEES',
        currencyUnit: 'IRT',
        clientName: 'بهرام کاظمی',
        dueDateGregorian: '۲۰۲۶-۰۵-۰۱',
        discountAmount: 0,
        taxPercent: 9,
        issueImmediately: true,
        installmentCount: 2,
        lineItems: [{ title: 'مرحله بدوی', quantity: 1, unitPrice: 15_000_000 }],
      }).success,
    ).toBe(true);

    expect(
      recordPaymentSchema.safeParse({
        invoiceId: 'inv_123',
        amount: 0,
        currencyUnit: 'IRT',
        paymentMethod: 'BANK_TRANSFER',
        trackingRef: 'AB',
      }).success,
    ).toBe(false);

    expect(
      recordRefundSchema.safeParse({
        invoiceId: 'inv_123',
        amount: 500_000,
        currencyUnit: 'IRT',
        trackingRef: 'REF-9910',
        reason: 'استرداد توافقی بخشی از علی‌الحساب',
      }).success,
    ).toBe(true);

    expect(
      createExpenseSchema.safeParse({
        title: 'هزینه تمبر دادرسی شعبه دوم',
        category: 'COURT_FEE',
        amount: 450_000,
        currencyUnit: 'IRT',
        expenseDateGregorian: '2026-04-02',
        isBillableToClient: true,
      }).success,
    ).toBe(true);

    expect(
      sandboxCheckoutSchema.safeParse({
        firmId: 'firm_1',
        invoiceId: 'inv_1',
        amount: 2_500_000,
        currencyUnit: 'IRT',
        invoiceTitle: 'پیش‌پرداخت پرونده',
      }).success,
    ).toBe(true);

    expect(
      sandboxVerifySchema.safeParse({
        sessionToken: 'short',
        simulateOutcome: 'SUCCEED',
      }).success,
    ).toBe(false);
  });
});
