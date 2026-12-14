import type { User } from 'firebase/auth';
import { describe, expect, it } from 'vitest';
import { createFirmRepository } from '../src/client/lib/firestoreRepository.ts';
import {
  createInvoiceAndSchedule,
  executeSandboxGatewayPayment,
  recordManualPayment,
  recordRefund,
  type InvoiceDoc,
  type InvoiceInstallmentDoc,
  type LedgerEntryDoc,
  type PaymentRecordDoc,
} from '../src/client/modules/finance/financeService.ts';
import type { FirmDoc, FirmMembershipDoc } from '../src/client/modules/identity/identityService.ts';
import { SimulatedFirestoreAdapter } from './helpers/simulatedFirestoreAdapter.ts';

function setupFinanceFixture() {
  const adapter = new SimulatedFirestoreAdapter();
  const repo = createFirmRepository(adapter, { throwRawDomainErrors: true });

  const firm: FirmDoc = {
    firmId: 'firm_inst',
    name: 'موسسه حقوقی میزان',
    slug: 'mizan',
    firmType: 'LAW_FIRM',
    currencyUnit: 'IRT',
    ownerUid: 'uid_owner_1',
    status: 'ACTIVE',
  };

  const memberships: FirmMembershipDoc[] = [
    {
      uid: 'uid_owner_1',
      firmId: 'firm_inst',
      firmOwnerUid: 'uid_owner_1',
      memberDisplayName: 'وکیل مالک',
      memberEmail: 'owner@mizan.ir',
      roles: ['FIRM_OWNER'],
      status: 'ACTIVE',
    },
    {
      uid: 'uid_finance_1',
      firmId: 'firm_inst',
      firmOwnerUid: 'uid_owner_1',
      memberDisplayName: 'مدیر مالی',
      memberEmail: 'finance@mizan.ir',
      roles: ['FINANCE_OFFICER'],
      status: 'ACTIVE',
    },
  ];

  adapter.seedDoc(['firms', firm.firmId], { ...firm });
  for (const m of memberships) {
    adapter.seedDoc(['firms', firm.firmId, 'memberships', m.uid], { ...m });
  }

  return { adapter, repo, firm, memberships };
}

describe('Block 05 Part A2 — Installment Payment Allocation, Sandbox Sync & Refund Consistency', () => {
  it('supports partial installment payments without clamping, then transitions to PAID on exact remainder settlement', async () => {
    const { adapter, repo, firm, memberships } = setupFinanceFixture();

    const { invoiceId } = await createInvoiceAndSchedule(
      firm,
      memberships,
      'uid_finance_1',
      'مدیر مالی',
      ['FINANCE_OFFICER'],
      {
        title: 'قرارداد حق‌الوکاله تجدیدنظر',
        invoiceType: 'RETAINER',
        currencyUnit: 'IRT',
        clientName: 'آقای شریفی',
        linkedClientPortalUid: 'uid_client_1',
        dueDateGregorian: '2026-08-15',
        discountAmount: 0,
        taxPercent: 0,
        issueImmediately: true,
        installmentCount: 2,
        lineItems: [{ title: 'حق‌الوکاله', quantity: 1, unitPrice: 10_000_000 }],
      },
      repo,
    );

    const invoice = adapter.readRaw<InvoiceDoc>(['firms', firm.firmId, 'invoices', invoiceId])!;
    const installments = adapter
      .listCollectionDocs<InvoiceInstallmentDoc>(['firms', firm.firmId, 'installments'])
      .map((d) => d.data)
      .filter((i) => i.invoiceId === invoiceId)
      .sort((a, b) => a.installmentNumber - b.installmentNumber);

    expect(installments).toHaveLength(2);
    const inst1 = installments[0]!;
    expect(inst1.amount).toBe(5_000_000);
    expect(inst1.paidAmount).toBe(0);
    expect(inst1.status).toBe('PENDING');

    // Partial payment 2,000,000 on 5,000,000 installment -> stays PENDING, paidAmount = 2,000,000
    await recordManualPayment(
      firm,
      memberships,
      'uid_finance_1',
      'مدیر مالی',
      ['FINANCE_OFFICER'],
      invoice,
      inst1,
      { amount: 2_000_000, paymentMethod: 'BANK_TRANSFER', trackingRef: 'INST-PART-1' },
      repo,
    );

    const instAfterPart = adapter.readRaw<InvoiceInstallmentDoc>([
      'firms',
      firm.firmId,
      'installments',
      inst1.installmentId,
    ])!;
    expect(instAfterPart.paidAmount).toBe(2_000_000);
    expect(instAfterPart.status).toBe('PENDING');

    const invAfterPart = adapter.readRaw<InvoiceDoc>(['firms', firm.firmId, 'invoices', invoiceId])!;
    expect(invAfterPart.paidAmount).toBe(2_000_000);
    expect(invAfterPart.status).toBe('PARTIALLY_PAID');

    // Overpayment beyond remaining 3,000,000 MUST be rejected (never clamped!)
    await expect(
      recordManualPayment(
        firm,
        memberships,
        'uid_finance_1',
        'مدیر مالی',
        ['FINANCE_OFFICER'],
        invAfterPart,
        instAfterPart,
        { amount: 3_500_000, paymentMethod: 'CARD_POS', trackingRef: 'INST-OVER-1' },
        repo,
      ),
    ).rejects.toMatchObject({ code: 'VALIDATION_FAILED' });

    // State unchanged after rejected overpayment
    expect(
      adapter.readRaw<InvoiceInstallmentDoc>(['firms', firm.firmId, 'installments', inst1.installmentId])?.paidAmount,
    ).toBe(2_000_000);

    // Exact remainder 3,000,000 transitions installment to PAID (invoice stays PARTIALLY_PAID)
    await recordManualPayment(
      firm,
      memberships,
      'uid_finance_1',
      'مدیر مالی',
      ['FINANCE_OFFICER'],
      invAfterPart,
      instAfterPart,
      { amount: 3_000_000, paymentMethod: 'CASH', trackingRef: 'INST-SETTLE-1' },
      repo,
    );

    const instSettled = adapter.readRaw<InvoiceInstallmentDoc>([
      'firms',
      firm.firmId,
      'installments',
      inst1.installmentId,
    ])!;
    expect(instSettled.paidAmount).toBe(5_000_000);
    expect(instSettled.status).toBe('PAID');

    // Paying an already PAID installment is rejected
    const invMid = adapter.readRaw<InvoiceDoc>(['firms', firm.firmId, 'invoices', invoiceId])!;
    await expect(
      recordManualPayment(
        firm,
        memberships,
        'uid_finance_1',
        'مدیر مالی',
        ['FINANCE_OFFICER'],
        invMid,
        instSettled,
        { amount: 500_000, paymentMethod: 'CASH', trackingRef: 'INST-AGAIN' },
        repo,
      ),
    ).rejects.toMatchObject({ code: 'INVALID_STATE_TRANSITION' });
  });

  it('rejects cross-invoice installments, WAIVED installments, and excessive/cross-invoice installment refunds', async () => {
    const { adapter, repo, firm, memberships } = setupFinanceFixture();

    const { invoiceId: invAId } = await createInvoiceAndSchedule(
      firm,
      memberships,
      'uid_owner_1',
      'وکیل مالک',
      ['FIRM_OWNER'],
      {
        title: 'صورتحساب الف',
        invoiceType: 'RETAINER',
        currencyUnit: 'IRT',
        clientName: 'موکل الف',
        dueDateGregorian: '2026-08-20',
        discountAmount: 0,
        taxPercent: 0,
        issueImmediately: true,
        installmentCount: 2,
        lineItems: [{ title: 'حق‌الوکاله الف', quantity: 1, unitPrice: 6_000_000 }],
      },
      repo,
    );
    const { invoiceId: invBId } = await createInvoiceAndSchedule(
      firm,
      memberships,
      'uid_owner_1',
      'وکیل مالک',
      ['FIRM_OWNER'],
      {
        title: 'صورتحساب ب',
        invoiceType: 'RETAINER',
        currencyUnit: 'IRT',
        clientName: 'موکل ب',
        dueDateGregorian: '2026-08-25',
        discountAmount: 0,
        taxPercent: 0,
        issueImmediately: true,
        installmentCount: 1,
        lineItems: [{ title: 'حق‌الوکاله ب', quantity: 1, unitPrice: 4_000_000 }],
      },
      repo,
    );

    const invA = adapter.readRaw<InvoiceDoc>(['firms', firm.firmId, 'invoices', invAId])!;
    const instA = adapter
      .listCollectionDocs<InvoiceInstallmentDoc>(['firms', firm.firmId, 'installments'])
      .map((d) => d.data)
      .filter((i) => i.invoiceId === invAId);
    const instB = adapter
      .listCollectionDocs<InvoiceInstallmentDoc>(['firms', firm.firmId, 'installments'])
      .map((d) => d.data)
      .find((i) => i.invoiceId === invBId)!;

    // Installment belonging to Invoice B cannot be paid against Invoice A
    await expect(
      recordManualPayment(
        firm,
        memberships,
        'uid_owner_1',
        'وکیل مالک',
        ['FIRM_OWNER'],
        invA,
        instB,
        { amount: 1_000_000, paymentMethod: 'BANK_TRANSFER', trackingRef: 'CROSS-INV-PAY' },
        repo,
      ),
    ).rejects.toMatchObject({ code: 'TENANT_ISOLATION_VIOLATION' });

    // WAIVED installment cannot be paid
    adapter.seedDoc(['firms', firm.firmId, 'installments', instA[1]!.installmentId], {
      ...instA[1]!,
      status: 'WAIVED',
    });
    await expect(
      recordManualPayment(
        firm,
        memberships,
        'uid_owner_1',
        'وکیل مالک',
        ['FIRM_OWNER'],
        invA,
        instA[1]!,
        { amount: 1_000_000, paymentMethod: 'CASH', trackingRef: 'WAIVED-PAY' },
        repo,
      ),
    ).rejects.toMatchObject({ code: 'INVALID_STATE_TRANSITION' });

    // Pay instA[0] (3,000,000), then test refund validation
    await recordManualPayment(
      firm,
      memberships,
      'uid_owner_1',
      'وکیل مالک',
      ['FIRM_OWNER'],
      invA,
      instA[0]!,
      { amount: 3_000_000, paymentMethod: 'BANK_TRANSFER', trackingRef: 'PAID-A0' },
      repo,
    );
    const invAAfterPay = adapter.readRaw<InvoiceDoc>(['firms', firm.firmId, 'invoices', invAId])!;

    // Refund referencing instB against invA is rejected
    await expect(
      recordRefund(
        firm,
        memberships,
        'uid_owner_1',
        'وکیل مالک',
        ['FIRM_OWNER'],
        invAAfterPay,
        {
          amount: 500_000,
          trackingRef: 'RFD-CROSS',
          reason: 'تلاش نامعتبر قسط دیگر',
          installmentId: instB.installmentId,
        },
        repo,
      ),
    ).rejects.toMatchObject({ code: 'TENANT_ISOLATION_VIOLATION' });

    // Refund referencing instA[1] (paidAmount = 0) is rejected
    await expect(
      recordRefund(
        firm,
        memberships,
        'uid_owner_1',
        'وکیل مالک',
        ['FIRM_OWNER'],
        invAAfterPay,
        {
          amount: 500_000,
          trackingRef: 'RFD-UNPAID-INST',
          reason: 'استرداد قسط پرداخت‌نشده',
          installmentId: instA[1]!.installmentId,
        },
        repo,
      ),
    ).rejects.toMatchObject({ code: 'VALIDATION_FAILED' });

    // Valid full refund against instA[0] transitions invoice to REFUNDED and blocks further installment payment
    await recordRefund(
      firm,
      memberships,
      'uid_owner_1',
      'وکیل مالک',
      ['FIRM_OWNER'],
      invAAfterPay,
      {
        amount: 3_000_000,
        trackingRef: 'RFD-VALID-A0',
        reason: 'استرداد کامل مبلغ قسط اول',
        installmentId: instA[0]!.installmentId,
      },
      repo,
    );
    const refundedInvA = adapter.readRaw<InvoiceDoc>(['firms', firm.firmId, 'invoices', invAId])!;
    expect(refundedInvA.status).toBe('REFUNDED');
    expect(refundedInvA.refundedAmount).toBe(3_000_000);
  });

  it('executeSandboxGatewayPayment keeps partial/full installment allocation, invoice totals, and ledger entries strictly in sync', async () => {
    const { adapter, repo, firm, memberships } = setupFinanceFixture();

    const { invoiceId } = await createInvoiceAndSchedule(
      firm,
      memberships,
      'uid_owner_1',
      'وکیل مالک',
      ['FIRM_OWNER'],
      {
        title: 'صورتحساب درگاه آنلاین',
        invoiceType: 'RETAINER',
        currencyUnit: 'IRT',
        clientName: 'موکل پورتال',
        linkedClientPortalUid: 'uid_client_portal',
        dueDateGregorian: '2026-09-01',
        discountAmount: 0,
        taxPercent: 0,
        issueImmediately: true,
        installmentCount: 2,
        lineItems: [{ title: 'مشاوره و تنظیم قرارداد', quantity: 1, unitPrice: 8_000_000 }],
      },
      repo,
    );

    const invoice = adapter.readRaw<InvoiceDoc>(['firms', firm.firmId, 'invoices', invoiceId])!;
    const inst = adapter
      .listCollectionDocs<InvoiceInstallmentDoc>(['firms', firm.firmId, 'installments'])
      .map((d) => d.data)
      .filter((i) => i.invoiceId === invoiceId)
      .sort((a, b) => a.installmentNumber - b.installmentNumber)[0]!; // 4,000,000

    const mockClientUser = {
      uid: 'uid_client_portal',
      getIdToken: async () => 'tok_portal_1',
    } as unknown as User;

    let sessionSeq = 1;
    const mockGatewayFetch: typeof fetch = async (input) => {
      const u = String(input);
      if (u.endsWith('/checkout')) {
        return new Response(
          JSON.stringify({
            sessionId: `SBX_${sessionSeq++}`,
            sessionToken: 'signed.sandbox.token',
            amount: 1_500_000,
            currencyUnit: 'IRT',
            invoiceId,
            installmentId: inst.installmentId,
            expiresAtIso: new Date(Date.now() + 600_000).toISOString(),
          }),
          { status: 200 },
        );
      }
      return new Response(
        JSON.stringify({
          sessionId: 'SBX_1',
          status: 'VERIFIED_SANDBOX',
          invoiceId,
          installmentId: inst.installmentId,
          amount: 1_500_000,
          currencyUnit: 'IRT',
          gatewayName: 'Sandbox Gateway',
          trackingRef: 'TRK-SBX-OK-1',
          verifiedAtIso: new Date().toISOString(),
        }),
        { status: 200 },
      );
    };

    // Overpayment > installment balance rejected before calling checkout fetch
    await expect(
      executeSandboxGatewayPayment(
        mockClientUser,
        firm,
        memberships,
        'موکل پورتال',
        ['CLIENT'],
        invoice,
        inst,
        4_500_000,
        'SUCCEED',
        repo,
        mockGatewayFetch,
      ),
    ).rejects.toMatchObject({ code: 'VALIDATION_FAILED' });

    // Malformed gateway response missing numeric amount must fail closed without writing NaN
    const badVerifyFetch: typeof fetch = async (input) => {
      const u = String(input);
      if (u.endsWith('/checkout')) {
        return new Response(
          JSON.stringify({
            sessionId: 'SBX_BAD',
            sessionToken: 'signed.sandbox.token',
            amount: 1_500_000,
            currencyUnit: 'IRT',
            invoiceId,
            installmentId: inst.installmentId,
            expiresAtIso: new Date(Date.now() + 600_000).toISOString(),
          }),
          { status: 200 },
        );
      }
      return new Response(
        JSON.stringify({
          sessionId: 'SBX_BAD',
          status: 'VERIFIED_SANDBOX',
          trackingRef: 'TRK-BAD',
        }),
        { status: 200 },
      );
    };
    await expect(
      executeSandboxGatewayPayment(
        mockClientUser,
        firm,
        memberships,
        'موکل پورتال',
        ['CLIENT'],
        invoice,
        inst,
        1_500_000,
        'SUCCEED',
        repo,
        badVerifyFetch,
      ),
    ).rejects.toMatchObject({ code: 'VALIDATION_FAILED' });
    expect(adapter.readRaw<InvoiceDoc>(['firms', firm.firmId, 'invoices', invoiceId])?.paidAmount).toBe(0);

    // Partial sandbox payment 1,500,000 on 4,000,000 installment
    const res1 = await executeSandboxGatewayPayment(
      mockClientUser,
      firm,
      memberships,
      'موکل پورتال',
      ['CLIENT'],
      invoice,
      inst,
      1_500_000,
      'SUCCEED',
      repo,
      mockGatewayFetch,
    );
    expect(res1.status).toBe('VERIFIED_SANDBOX');

    const invAfter = adapter.readRaw<InvoiceDoc>(['firms', firm.firmId, 'invoices', invoiceId])!;
    const instAfter = adapter.readRaw<InvoiceInstallmentDoc>([
      'firms',
      firm.firmId,
      'installments',
      inst.installmentId,
    ])!;
    expect(invAfter.paidAmount).toBe(1_500_000);
    expect(invAfter.status).toBe('PARTIALLY_PAID');
    expect(instAfter.paidAmount).toBe(1_500_000);
    expect(instAfter.status).toBe('PENDING');

    const payments = adapter
      .listCollectionDocs<PaymentRecordDoc>(['firms', firm.firmId, 'payments'])
      .map((d) => d.data);
    expect(payments).toHaveLength(1);
    expect(payments[0]?.installmentId).toBe(inst.installmentId);
    expect(payments[0]?.amount).toBe(1_500_000);

    const ledgerEntries = adapter
      .listCollectionDocs<LedgerEntryDoc>(['firms', firm.firmId, 'ledger'])
      .map((d) => d.data);
    const paymentCredits = ledgerEntries.filter((l) => l.entryType === 'PAYMENT_RECEIVED');
    expect(paymentCredits).toHaveLength(1);
    expect(paymentCredits[0]?.amount).toBe(1_500_000);
  });

  it('prevents double payment or overpayment under concurrent payment attempts on the same installment', async () => {
    const { adapter, repo, firm, memberships } = setupFinanceFixture();

    const { invoiceId } = await createInvoiceAndSchedule(
      firm,
      memberships,
      'uid_finance_1',
      'مدیر مالی',
      ['FINANCE_OFFICER'],
      {
        title: 'قرارداد تست همزمانی',
        invoiceType: 'RETAINER',
        currencyUnit: 'IRT',
        clientName: 'آقای رضایی',
        dueDateGregorian: '2026-09-10',
        discountAmount: 0,
        taxPercent: 0,
        issueImmediately: true,
        installmentCount: 1,
        lineItems: [{ title: 'حق‌الوکاله', quantity: 1, unitPrice: 5_000_000 }],
      },
      repo,
    );

    const invoice = adapter.readRaw<InvoiceDoc>(['firms', firm.firmId, 'invoices', invoiceId])!;
    const inst = adapter
      .listCollectionDocs<InvoiceInstallmentDoc>(['firms', firm.firmId, 'installments'])
      .map((d) => d.data)
      .find((i) => i.invoiceId === invoiceId)!;

    await recordManualPayment(
      firm,
      memberships,
      'uid_finance_1',
      'مدیر مالی',
      ['FINANCE_OFFICER'],
      invoice,
      inst,
      { amount: 2_000_000, paymentMethod: 'BANK_TRANSFER', trackingRef: 'CONC-BASE' },
      repo,
    );

    const refreshedInv = adapter.readRaw<InvoiceDoc>(['firms', firm.firmId, 'invoices', invoiceId])!;
    const refreshedInst = adapter.readRaw<InvoiceInstallmentDoc>([
      'firms',
      firm.firmId,
      'installments',
      inst.installmentId,
    ])!;

    // Remaining balance is 3,000,000; fire two concurrent 2,000,000 payments
    const settled = await Promise.allSettled([
      recordManualPayment(
        firm,
        memberships,
        'uid_finance_1',
        'مدیر مالی',
        ['FINANCE_OFFICER'],
        refreshedInv,
        refreshedInst,
        { amount: 2_000_000, paymentMethod: 'CARD_POS', trackingRef: 'CONC-1' },
        repo,
      ),
      recordManualPayment(
        firm,
        memberships,
        'uid_finance_1',
        'مدیر مالی',
        ['FINANCE_OFFICER'],
        refreshedInv,
        refreshedInst,
        { amount: 2_000_000, paymentMethod: 'CASH', trackingRef: 'CONC-2' },
        repo,
      ),
    ]);

    const fulfilled = settled.filter((r) => r.status === 'fulfilled');
    const rejected = settled.filter((r) => r.status === 'rejected');
    expect(fulfilled).toHaveLength(1);
    expect(rejected).toHaveLength(1);
    expect(rejected[0]?.reason).toMatchObject({ code: 'VALIDATION_FAILED' });

    const finalInv = adapter.readRaw<InvoiceDoc>(['firms', firm.firmId, 'invoices', invoiceId])!;
    const finalInst = adapter.readRaw<InvoiceInstallmentDoc>([
      'firms',
      firm.firmId,
      'installments',
      inst.installmentId,
    ])!;
    expect(finalInv.paidAmount).toBe(4_000_000);
    expect(finalInst.paidAmount).toBe(4_000_000);
    expect(finalInv.status).toBe('PARTIALLY_PAID');

    const payments = adapter
      .listCollectionDocs<PaymentRecordDoc>(['firms', firm.firmId, 'payments'])
      .map((d) => d.data);
    expect(payments).toHaveLength(2);
    expect(payments.reduce((sum, p) => sum + p.amount, 0)).toBe(4_000_000);
  });

  it('fails closed when invoice or installment numeric fields (totalAmount, paidAmount, refundedAmount) are missing or corrupt', async () => {
    const { adapter, repo, firm, memberships } = setupFinanceFixture();

    const { invoiceId } = await createInvoiceAndSchedule(
      firm,
      memberships,
      'uid_owner_1',
      'وکیل مالک',
      ['FIRM_OWNER'],
      {
        title: 'صورتحساب فیلد ناقص',
        invoiceType: 'RETAINER',
        currencyUnit: 'IRT',
        clientName: 'موکل آزمون',
        linkedClientPortalUid: 'uid_client_missing_num',
        dueDateGregorian: '2026-09-15',
        discountAmount: 0,
        taxPercent: 0,
        issueImmediately: true,
        installmentCount: 1,
        lineItems: [{ title: 'حق‌الوکاله', quantity: 1, unitPrice: 3_000_000 }],
      },
      repo,
    );

    const invoice = adapter.readRaw<InvoiceDoc>(['firms', firm.firmId, 'invoices', invoiceId])!;
    const inst = adapter
      .listCollectionDocs<InvoiceInstallmentDoc>(['firms', firm.firmId, 'installments'])
      .map((d) => d.data)
      .find((i) => i.invoiceId === invoiceId)!;

    // Corrupt live invoice by removing refundedAmount
    const corruptInvoice: Record<string, unknown> = { ...invoice };
    delete corruptInvoice.refundedAmount;
    adapter.seedDoc(['firms', firm.firmId, 'invoices', invoiceId], corruptInvoice);

    await expect(
      recordManualPayment(
        firm,
        memberships,
        'uid_owner_1',
        'وکیل مالک',
        ['FIRM_OWNER'],
        invoice,
        inst,
        { amount: 1_000_000, paymentMethod: 'CASH', trackingRef: 'MISS-NUM-1' },
        repo,
      ),
    ).rejects.toMatchObject({ code: 'VALIDATION_FAILED' });

    await expect(
      recordRefund(
        firm,
        memberships,
        'uid_owner_1',
        'وکیل مالک',
        ['FIRM_OWNER'],
        invoice,
        { amount: 500_000, trackingRef: 'MISS-RFD-1', reason: 'فیلد نامعتبر' },
        repo,
      ),
    ).rejects.toMatchObject({ code: 'VALIDATION_FAILED' });

    // Restore valid invoice, corrupt installment by setting paidAmount undefined/missing
    adapter.seedDoc(['firms', firm.firmId, 'invoices', invoiceId], { ...invoice });
    const corruptInst: Record<string, unknown> = { ...inst };
    delete corruptInst.paidAmount;
    adapter.seedDoc(['firms', firm.firmId, 'installments', inst.installmentId], corruptInst);

    await expect(
      recordManualPayment(
        firm,
        memberships,
        'uid_owner_1',
        'وکیل مالک',
        ['FIRM_OWNER'],
        invoice,
        inst,
        { amount: 1_000_000, paymentMethod: 'CASH', trackingRef: 'MISS-INST-NUM' },
        repo,
      ),
    ).rejects.toMatchObject({ code: 'VALIDATION_FAILED' });

    const mockClientUser = {
      uid: 'uid_client_missing_num',
      getIdToken: async () => 'tok_miss_num',
    } as unknown as User;
    const validGatewayFetch: typeof fetch = async (input) => {
      if (String(input).endsWith('/checkout')) {
        return new Response(
          JSON.stringify({
            sessionId: 'SBX_MISS_NUM',
            sessionToken: 'signed.token',
            amount: 1_000_000,
            currencyUnit: 'IRT',
            invoiceId,
            installmentId: inst.installmentId,
            expiresAtIso: new Date(Date.now() + 600_000).toISOString(),
          }),
          { status: 200 },
        );
      }
      return new Response(
        JSON.stringify({
          sessionId: 'SBX_MISS_NUM',
          status: 'VERIFIED_SANDBOX',
          invoiceId,
          installmentId: inst.installmentId,
          amount: 1_000_000,
          currencyUnit: 'IRT',
          gatewayName: 'Sandbox',
          trackingRef: 'TRK-MISS-NUM',
          verifiedAtIso: new Date().toISOString(),
        }),
        { status: 200 },
      );
    };

    await expect(
      executeSandboxGatewayPayment(
        mockClientUser,
        firm,
        memberships,
        'موکل آزمون',
        ['CLIENT'],
        invoice,
        inst,
        1_000_000,
        'SUCCEED',
        repo,
        validGatewayFetch,
      ),
    ).rejects.toMatchObject({ code: 'VALIDATION_FAILED' });
  });
});
