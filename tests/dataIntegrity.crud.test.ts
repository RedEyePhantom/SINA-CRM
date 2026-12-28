import type { User } from 'firebase/auth';
import { describe, expect, it, vi } from 'vitest';
import { createFirmRepository } from '../src/client/lib/firestoreRepository.ts';
import {
  saveAiGovernancePolicy,
  type AiGovernancePolicyDoc,
} from '../src/client/modules/ai/aiService.ts';
import {
  reviewOrFinalizeAiDraft,
  saveManualDraftRevision,
  type AiDraftDoc,
} from '../src/client/modules/ai/draftingService.ts';
import {
  convertConsultationToClient,
  createClientRecord,
  scheduleConsultation,
  type ConsultationDoc,
} from '../src/client/modules/crm/crmService.ts';
import {
  addDocumentVersion,
  createFirmDocumentWithUpload,
  fetchVersionPayload,
  type FirmDocumentDoc,
} from '../src/client/modules/documents/documentService.ts';
import {
  createInvoiceAndSchedule,
  issueDraftInvoice,
  recordManualPayment,
  recordRefund,
  voidInvoice,
  type InvoiceDoc,
} from '../src/client/modules/finance/financeService.ts';
import {
  acceptFirmInvitation,
  sendFirmInvitation,
  type FirmDoc,
  type FirmMembershipDoc,
  type InvitationDoc,
} from '../src/client/modules/identity/identityService.ts';
import {
  createMatterInternalNote,
  createMatterWorkspace,
  toggleMatterInternalNotePin,
  transitionMatterStatus,
  type MatterDoc,
  type MatterInternalNoteDoc,
} from '../src/client/modules/matters/matterService.ts';
import {
  createMessageThread,
  sendThreadReply,
  type MessageThreadDoc,
} from '../src/client/modules/messaging/messagingService.ts';
import {
  createMatterTask,
  updateMatterTaskStatus,
  type MatterTaskDoc,
} from '../src/client/modules/schedule/scheduleService.ts';
import { SimulatedFirestoreAdapter } from './helpers/simulatedFirestoreAdapter.ts';

function buildFixture() {
  const adapter = new SimulatedFirestoreAdapter();
  const repo = createFirmRepository(adapter, { throwRawDomainErrors: true });

  const firm: FirmDoc = {
    firmId: 'firm_a',
    name: 'موسسه حقوقی دادآفرین',
    slug: 'dadafarin',
    firmType: 'LAW_FIRM',
    currencyUnit: 'IRT',
    ownerUid: 'uid_owner_a',
    status: 'ACTIVE',
  };

  const memberships: FirmMembershipDoc[] = [
    {
      uid: 'uid_owner_a',
      firmId: 'firm_a',
      firmOwnerUid: 'uid_owner_a',
      memberDisplayName: 'وکیل مالک',
      memberEmail: 'owner@dadafarin.ir',
      roles: ['FIRM_OWNER'],
      status: 'ACTIVE',
    },
    {
      uid: 'uid_lawyer_a',
      firmId: 'firm_a',
      firmOwnerUid: 'uid_owner_a',
      memberDisplayName: 'وکیل همکار',
      memberEmail: 'lawyer@dadafarin.ir',
      roles: ['LAWYER'],
      status: 'ACTIVE',
    },
    {
      uid: 'uid_finance_a',
      firmId: 'firm_a',
      firmOwnerUid: 'uid_owner_a',
      memberDisplayName: 'مسئول مالی',
      memberEmail: 'finance@dadafarin.ir',
      roles: ['FINANCE_OFFICER'],
      status: 'ACTIVE',
    },
  ];

  adapter.seedDoc(['firms', 'firm_a'], { ...firm });
  for (const m of memberships) {
    adapter.seedDoc(['firms', 'firm_a', 'memberships', m.uid], { ...m });
  }

  return { adapter, repo, firm, memberships };
}

describe('End-to-End CRUD Integrity & Concurrency Tests (Refactored Client Services)', () => {
  it('finance: concurrent partial payments accumulate accurately without lost update, and concurrent full-balance payments allow only one', async () => {
    const { adapter, repo, firm, memberships } = buildFixture();

    const { invoiceId } = await createInvoiceAndSchedule(
      firm,
      memberships,
      'uid_finance_a',
      'مسئول مالی',
      ['FINANCE_OFFICER'],
      {
        title: 'حق‌الوکاله مرحله بدوی',
        invoiceType: 'RETAINER',
        currencyUnit: 'IRT',
        clientName: 'شرکت بهارستان',
        dueDateGregorian: '2026-06-15',
        discountAmount: 0,
        taxPercent: 0,
        issueImmediately: true,
        installmentCount: 2,
        lineItems: [{ title: 'حق‌الوکاله', quantity: 1, unitPrice: 10_000_000 }],
      },
      repo,
    );

    const createdInvoice = await repo.getFirmDoc<InvoiceDoc>(
      { firmId: firm.firmId, ownerUid: firm.ownerUid },
      ['invoices', invoiceId],
    );
    expect(createdInvoice.totalAmount).toBe(10_000_000);
    expect(createdInvoice.paidAmount).toBe(0);
    expect(createdInvoice.status).toBe('ISSUED');

    // Concurrent partial payments of 3,000,000 + 2,000,000 -> total paid must equal 5,000,000
    await Promise.all([
      recordManualPayment(
        firm,
        memberships,
        'uid_finance_a',
        'مسئول مالی',
        ['FINANCE_OFFICER'],
        createdInvoice,
        null,
        { amount: 3_000_000, paymentMethod: 'BANK_TRANSFER', trackingRef: 'REF-101' },
        repo,
      ),
      recordManualPayment(
        firm,
        memberships,
        'uid_finance_a',
        'مسئول مالی',
        ['FINANCE_OFFICER'],
        createdInvoice,
        null,
        { amount: 2_000_000, paymentMethod: 'CARD_POS', trackingRef: 'REF-102' },
        repo,
      ),
    ]);

    const afterPartials = adapter.readRaw<InvoiceDoc>(['firms', 'firm_a', 'invoices', invoiceId])!;
    expect(afterPartials.paidAmount).toBe(5_000_000);
    expect(afterPartials.status).toBe('PARTIALLY_PAID');

    // Concurrent full remaining payments of 5,000,000 -> exactly ONE succeeds, ONE fails!
    const fullResults = await Promise.allSettled([
      recordManualPayment(
        firm,
        memberships,
        'uid_finance_a',
        'مسئول مالی',
        ['FINANCE_OFFICER'],
        afterPartials,
        null,
        { amount: 5_000_000, paymentMethod: 'BANK_TRANSFER', trackingRef: 'REF-FULL-1' },
        repo,
      ),
      recordManualPayment(
        firm,
        memberships,
        'uid_finance_a',
        'مسئول مالی',
        ['FINANCE_OFFICER'],
        afterPartials,
        null,
        { amount: 5_000_000, paymentMethod: 'BANK_TRANSFER', trackingRef: 'REF-FULL-2' },
        repo,
      ),
    ]);

    expect(fullResults.filter((r) => r.status === 'fulfilled')).toHaveLength(1);
    expect(fullResults.filter((r) => r.status === 'rejected')).toHaveLength(1);

    const settledInvoice = adapter.readRaw<InvoiceDoc>(['firms', 'firm_a', 'invoices', invoiceId])!;
    expect(settledInvoice.paidAmount).toBe(10_000_000);
    expect(settledInvoice.status).toBe('PAID');

    // Concurrent refunds of 6,000,000 each -> net paidAmount is 10,000,000, so ONLY ONE refund succeeds!
    const refundResults = await Promise.allSettled([
      recordRefund(
        firm,
        memberships,
        'uid_owner_a',
        'وکیل مالک',
        ['FIRM_OWNER'],
        settledInvoice,
        { amount: 6_000_000, trackingRef: 'RFD-1', reason: 'توافق اصلاح مبلغ قرارداد' },
        repo,
      ),
      recordRefund(
        firm,
        memberships,
        'uid_owner_a',
        'وکیل مالک',
        ['FIRM_OWNER'],
        settledInvoice,
        { amount: 6_000_000, trackingRef: 'RFD-2', reason: 'توافق اصلاح مبلغ قرارداد ۲' },
        repo,
      ),
    ]);

    expect(refundResults.filter((r) => r.status === 'fulfilled')).toHaveLength(1);
    expect(refundResults.filter((r) => r.status === 'rejected')).toHaveLength(1);
    const afterRefund = adapter.readRaw<InvoiceDoc>(['firms', 'firm_a', 'invoices', invoiceId])!;
    expect(afterRefund.refundedAmount).toBe(6_000_000);
  });

  it('finance: concurrent draft issuance allows only one, void vs payment race stays consistent, and commit failure rolls back', async () => {
    const { adapter, repo, firm, memberships } = buildFixture();

    const { invoiceId } = await createInvoiceAndSchedule(
      firm,
      memberships,
      'uid_owner_a',
      'وکیل مالک',
      ['FIRM_OWNER'],
      {
        title: 'پیش‌نویس دادخواست',
        invoiceType: 'CONSULTATION_FEE',
        currencyUnit: 'IRT',
        clientName: 'آقای رضایی',
        dueDateGregorian: '2026-07-01',
        discountAmount: 0,
        taxPercent: 0,
        issueImmediately: false,
        installmentCount: 0,
        lineItems: [{ title: 'مشاوره', quantity: 1, unitPrice: 4_000_000 }],
      },
      repo,
    );

    const draftInv = adapter.readRaw<InvoiceDoc>(['firms', 'firm_a', 'invoices', invoiceId])!;
    const issueRace = await Promise.allSettled([
      issueDraftInvoice(firm, memberships, 'uid_owner_a', 'وکیل مالک', ['FIRM_OWNER'], draftInv, [], repo),
      issueDraftInvoice(firm, memberships, 'uid_owner_a', 'وکیل مالک', ['FIRM_OWNER'], draftInv, [], repo),
    ]);
    expect(issueRace.filter((r) => r.status === 'fulfilled')).toHaveLength(1);
    expect(issueRace.filter((r) => r.status === 'rejected')).toHaveLength(1);

    const issuedInv = adapter.readRaw<InvoiceDoc>(['firms', 'firm_a', 'invoices', invoiceId])!;
    const ledgerBefore = adapter.listCollectionDocs(['firms', 'firm_a', 'ledger']).length;

    // Commit failure inside recordManualPayment rolls back payment + invoice update + ledger
    adapter.injectCommitFailure(new Error('Simulated mid-commit outage'));
    await expect(
      recordManualPayment(
        firm,
        memberships,
        'uid_owner_a',
        'وکیل مالک',
        ['FIRM_OWNER'],
        issuedInv,
        null,
        { amount: 2_000_000, paymentMethod: 'CASH', trackingRef: 'CASH-ROLLBACK' },
        repo,
      ),
    ).rejects.toThrow('Simulated mid-commit outage');

    expect(adapter.readRaw<InvoiceDoc>(['firms', 'firm_a', 'invoices', invoiceId])?.paidAmount).toBe(0);
    expect(adapter.listCollectionDocs(['firms', 'firm_a', 'payments'])).toHaveLength(0);
    expect(adapter.listCollectionDocs(['firms', 'firm_a', 'ledger'])).toHaveLength(ledgerBefore);

    // Concurrent voidInvoice vs payment: if void finishes first payment rejects, or if payment finishes first void rejects!
    const voidVsPay = await Promise.allSettled([
      voidInvoice(firm, memberships, 'uid_owner_a', 'وکیل مالک', ['FIRM_OWNER'], issuedInv, [], repo),
      recordManualPayment(
        firm,
        memberships,
        'uid_owner_a',
        'وکیل مالک',
        ['FIRM_OWNER'],
        issuedInv,
        null,
        { amount: 1_000_000, paymentMethod: 'CASH', trackingRef: 'CASH-RACE' },
        repo,
      ),
    ]);

    expect(voidVsPay.filter((r) => r.status === 'fulfilled')).toHaveLength(1);
    expect(voidVsPay.filter((r) => r.status === 'rejected')).toHaveLength(1);
  });

  it('drafting & AI: sequential unique revisions under concurrency, post-finalization lock, and policy upsert', async () => {
    const { adapter, repo, firm, memberships } = buildFixture();

    await Promise.all([
      saveAiGovernancePolicy({
        firm,
        memberships,
        actorUid: 'uid_owner_a',
        actorRoles: ['FIRM_OWNER'],
        existingPolicy: null,
        input: {
          aiEnabled: true,
          requireMatterConsent: true,
          requireLawyerApproval: true,
          allowPrivateFirmContext: true,
          allowOfficialLegalSources: true,
          allowInternetSources: false,
          retentionPolicy: 'ZERO_DATA_RETENTION',
          consentNoticeFa: 'متن پیش‌نویس با تایید وکیل در سامانه ثبت می‌شود.',
        },
        repo,
      }),
      saveAiGovernancePolicy({
        firm,
        memberships,
        actorUid: 'uid_owner_a',
        actorRoles: ['FIRM_OWNER'],
        existingPolicy: null,
        input: {
          aiEnabled: true,
          requireMatterConsent: true,
          requireLawyerApproval: true,
          allowPrivateFirmContext: true,
          allowOfficialLegalSources: true,
          allowInternetSources: false,
          retentionPolicy: 'ZERO_DATA_RETENTION',
          consentNoticeFa: 'سیاست حاکمیتی به‌روزرسانی شده برای تیم حقوقی.',
        },
        repo,
      }),
    ]);

    const policy = adapter.readRaw<AiGovernancePolicyDoc>(['firms', 'firm_a', 'aiPolicies', 'default'])!;
    expect(policy.aiEnabled).toBe(true);

    const draft: AiDraftDoc = {
      draftId: 'drf_1',
      firmId: 'firm_a',
      firmOwnerUid: 'uid_owner_a',
      title: 'لایحه دفاعیه',
      documentType: 'DEFENSE_BRIEF',
      currentVersionNumber: 1,
      currentVersionId: 'ver_1',
      currentContent: 'متن اولیه لایحه دفاعیه به استناد قرارداد منعقده.',
      enabledSources: ['PRIVATE_FIRM'],
      modelName: 'gemini-2.5-pro',
      status: 'PENDING_LAWYER_REVIEW',
      needsHumanReview: true,
      staffAccessUids: ['uid_owner_a', 'uid_lawyer_a'],
      createdByUid: 'uid_lawyer_a',
      createdByName: 'وکیل همکار',
    };
    adapter.seedDoc(['firms', 'firm_a', 'aiDrafts', 'drf_1'], { ...draft });

    // Two concurrent manual revisions -> unique version numbers 2 and 3 (never colliding!)
    const revResults = await Promise.all([
      saveManualDraftRevision({
        firm,
        memberships,
        policy,
        actorUid: 'uid_lawyer_a',
        actorName: 'وکیل همکار',
        actorRoles: ['LAWYER'],
        existingDraft: draft,
        content: 'متن ویرایش اول با استناد به ماده ۲۱۹ قانون مدنی و مدارک پیوست.',
        changeSummaryFa: 'اصلاح بند اول',
        repo,
      }),
      saveManualDraftRevision({
        firm,
        memberships,
        policy,
        actorUid: 'uid_owner_a',
        actorName: 'وکیل مالک',
        actorRoles: ['FIRM_OWNER'],
        existingDraft: draft,
        content: 'متن ویرایش دوم با تکمیل دلایل و مستندات پرونده حقوقی.',
        changeSummaryFa: 'افزودن مستندات جدید',
        repo,
      }),
    ]);

    const versionNums = revResults.map((r) => r.versionNumber).sort((a, b) => a - b);
    expect(versionNums).toEqual([2, 3]);
    expect(adapter.readRaw<AiDraftDoc>(['firms', 'firm_a', 'aiDrafts', 'drf_1'])?.currentVersionNumber).toBe(3);

    // Approve & Finalize, then reject subsequent edit
    const latestDraft = adapter.readRaw<AiDraftDoc>(['firms', 'firm_a', 'aiDrafts', 'drf_1'])!;
    await reviewOrFinalizeAiDraft({
      firm,
      actorUid: 'uid_owner_a',
      actorName: 'وکیل مالک',
      actorRoles: ['FIRM_OWNER'],
      draft: latestDraft,
      decision: 'APPROVED',
      repo,
    });
    const approvedDraft = adapter.readRaw<AiDraftDoc>(['firms', 'firm_a', 'aiDrafts', 'drf_1'])!;
    await reviewOrFinalizeAiDraft({
      firm,
      actorUid: 'uid_owner_a',
      actorName: 'وکیل مالک',
      actorRoles: ['FIRM_OWNER'],
      draft: approvedDraft,
      decision: 'FINALIZED',
      repo,
    });

    await expect(
      saveManualDraftRevision({
        firm,
        memberships,
        policy,
        actorUid: 'uid_lawyer_a',
        actorName: 'وکیل همکار',
        actorRoles: ['LAWYER'],
        existingDraft: approvedDraft,
        content: 'تلاش برای ویرایش پیش‌نویس نهایی‌شده و قفل.',
        changeSummaryFa: 'تغییر غیرمجاز',
        repo,
      }),
    ).rejects.toThrow('قفل');
  });

  it('schedule, matters & messaging: idempotent recurring task completion, status race, note pin race, and exact messageCount', async () => {
    const { adapter, repo, firm, memberships } = buildFixture();

    adapter.seedDoc(['firms', 'firm_a', 'clients', 'cli_matter_ok'], {
      clientId: 'cli_matter_ok',
      firmId: 'firm_a',
      firmOwnerUid: 'uid_owner_a',
      fullName: 'شرکت پارس',
      clientType: 'LEGAL_ENTITY',
      category: 'تجاری',
      lifecycleStage: 'ACTIVE_CLIENT',
      conflictCheckId: 'cnf_matter_ok',
      conflictCheckStatus: 'CLEARED',
      onboardingIdentityVerified: true,
      onboardingConflictCleared: true,
      onboardingContactConfirmed: true,
      onboardingEngagementSigned: true,
      staffAccessUids: ['uid_owner_a'],
      createdByUid: 'uid_owner_a',
    });
    adapter.seedDoc(['firms', 'firm_a', 'conflictChecks', 'cnf_matter_ok'], {
      checkId: 'cnf_matter_ok',
      firmId: 'firm_a',
      firmOwnerUid: 'uid_owner_a',
      linkedClientId: 'cli_matter_ok',
      subjectName: 'شرکت پارس',
      thresholdPercent: 65,
      highestScore: 0,
      matches: [],
      reviewStatus: 'CLEARED',
      reviewedByUid: 'uid_owner_a',
      reviewedAt: '2026-06-10T08:00:00.000Z',
      reviewNotes: 'بررسی عدم تعارض شرکت پارس تکمیل و تایید شد.',
      staffAccessUids: ['uid_owner_a'],
      createdByUid: 'uid_owner_a',
    });

    await expect(
      createMatterWorkspace(
        firm,
        memberships,
        'uid_owner_a',
        'وکیل مالک',
        {
          internalRef: 'CASE-BLOCKED-01',
          isTemporary: false,
          title: 'پرونده بدون موکل و بررسی تعارض',
          category: 'CIVIL',
          initialStatus: 'INTAKE',
          priority: 'NORMAL',
          primaryClientName: 'شرکت نامشخص',
          leadLawyerUid: 'uid_owner_a',
          leadLawyerName: 'وکیل مالک',
          assignedLawyerUids: ['uid_owner_a'],
          assignedLawyerNames: ['وکیل مالک'],
          clientPortalVisible: false,
        },
        repo,
      ),
    ).rejects.toMatchObject({ code: 'VALIDATION_FAILED' });

    const matterId = await createMatterWorkspace(
      firm,
      memberships,
      'uid_owner_a',
      'وکیل مالک',
      {
        internalRef: 'CASE-1405-01',
        isTemporary: false,
        title: 'دعوای مطالبه وجه قرارداد',
        category: 'CIVIL',
        initialStatus: 'INTAKE',
        priority: 'HIGH',
        primaryClientId: 'cli_matter_ok',
        conflictCheckId: 'cnf_matter_ok',
        primaryClientName: 'شرکت پارس',
        leadLawyerUid: 'uid_owner_a',
        leadLawyerName: 'وکیل مالک',
        assignedLawyerUids: ['uid_owner_a'],
        assignedLawyerNames: ['وکیل مالک'],
        clientPortalVisible: false,
      },
      repo,
    );
    const matter = adapter.readRaw<MatterDoc>(['firms', 'firm_a', 'matters', matterId])!;

    // Concurrent status transition race to ACTIVE -> only 1 succeeds because second sees ACTIVE -> ACTIVE invalid!
    const statusRace = await Promise.allSettled([
      transitionMatterStatus(
        firm,
        memberships,
        'uid_owner_a',
        'وکیل مالک',
        ['FIRM_OWNER'],
        matter,
        'ACTIVE',
        'ثبت دادخواست رسمی در دادگاه',
        false,
        repo,
      ),
      transitionMatterStatus(
        firm,
        memberships,
        'uid_owner_a',
        'وکیل مالک',
        ['FIRM_OWNER'],
        matter,
        'ACTIVE',
        'ثبت مجدد دادخواست هم‌زمان',
        false,
        repo,
      ),
    ]);
    expect(statusRace.filter((r) => r.status === 'fulfilled')).toHaveLength(1);
    expect(statusRace.filter((r) => r.status === 'rejected')).toHaveLength(1);

    // Note pin toggle concurrency: 2 concurrent toggles on false -> final state must remain false!
    const noteId = await createMatterInternalNote(
      firm,
      memberships,
      'uid_owner_a',
      'وکیل مالک',
      matter,
      { title: 'نکته کلیدی جلسه', content: 'بررسی اصل رسید بانکی در جلسه اول.', isPinned: false },
      repo,
    );
    const noteDoc = adapter.readRaw<MatterInternalNoteDoc>([
      'firms',
      'firm_a',
      'matters',
      matterId,
      'notes',
      noteId,
    ])!;
    await Promise.all([
      toggleMatterInternalNotePin(firm, matterId, noteDoc, repo),
      toggleMatterInternalNotePin(firm, matterId, noteDoc, repo),
    ]);
    expect(
      adapter.readRaw<MatterInternalNoteDoc>([
        'firms',
        'firm_a',
        'matters',
        matterId,
        'notes',
        noteId,
      ])?.isPinned,
    ).toBe(false);

    // Concurrent DONE on WEEKLY recurring task spawns ONLY ONE successor task!
    const taskId = await createMatterTask(
      firm,
      memberships,
      'uid_owner_a',
      {
        matter,
        title: 'پیگیری هفتگی دفتر دادگاه',
        priority: 'NORMAL',
        recurrence: 'WEEKLY',
        dueDateGregorian: '2026-06-10',
        assigneeUid: 'uid_lawyer_a',
        assigneeName: 'وکیل همکار',
      },
      repo,
    );
    const taskDoc = adapter.readRaw<MatterTaskDoc>(['firms', 'firm_a', 'tasks', taskId])!;
    const taskResults = await Promise.all([
      updateMatterTaskStatus(firm, memberships, 'uid_owner_a', taskDoc, 'DONE', repo),
      updateMatterTaskStatus(firm, memberships, 'uid_lawyer_a', taskDoc, 'DONE', repo),
    ]);
    const spawnedIds = taskResults
      .map((r) => r.nextRecurrenceTaskId)
      .filter((id): id is string => Boolean(id));
    expect(spawnedIds).toHaveLength(1);
    expect(adapter.listCollectionDocs(['firms', 'firm_a', 'tasks'])).toHaveLength(2);

    // Concurrent replies preserve exact messageCount = 1 + 2 = 3
    const { threadId } = await createMessageThread(
      firm,
      memberships,
      'uid_owner_a',
      'وکیل مالک',
      ['FIRM_OWNER'],
      {
        matter,
        channelType: 'INTERNAL_STAFF',
        subject: 'هماهنگی لایحه',
        initialBody: 'لطفاً بند دوم بررسی شود.',
      },
      repo,
    );
    const threadDoc = adapter.readRaw<MessageThreadDoc>(['firms', 'firm_a', 'threads', threadId])!;

    await Promise.all([
      sendThreadReply(
        firm,
        memberships,
        'uid_owner_a',
        'وکیل مالک',
        ['FIRM_OWNER'],
        threadDoc,
        { body: 'پاسخ اول هماهنگی' },
        repo,
      ),
      sendThreadReply(
        firm,
        memberships,
        'uid_lawyer_a',
        'وکیل همکار',
        ['LAWYER'],
        threadDoc,
        { body: 'پاسخ دوم همکار' },
        repo,
      ),
    ]);

    const updatedThread = adapter.readRaw<MessageThreadDoc>(['firms', 'firm_a', 'threads', threadId])!;
    expect(updatedThread.messageCount).toBe(3);
    expect(adapter.listCollectionDocs(['firms', 'firm_a', 'threads', threadId, 'messages'])).toHaveLength(3);
  });

  it('identity, crm & documents: blocks double invitation accept, double consultation conversion, and cross-firm version read', async () => {
    const { adapter, repo, firm, memberships } = buildFixture();

    const invitationId = await sendFirmInvitation(
      firm,
      'uid_owner_a',
      { inviteeEmail: 'new.lawyer@dadafarin.ir', role: 'LAWYER' },
      repo,
    );
    const invDoc = adapter.readRaw<InvitationDoc>(['invitations', invitationId])!;
    const mockUser = {
      uid: 'uid_new_lawyer',
      email: 'new.lawyer@dadafarin.ir',
      displayName: 'وکیل جدید',
    } as unknown as User;

    const acceptRace = await Promise.allSettled([
      acceptFirmInvitation(mockUser, 'وکیل جدید', invDoc, repo),
      acceptFirmInvitation(mockUser, 'وکیل جدید', invDoc, repo),
    ]);
    expect(acceptRace.filter((r) => r.status === 'fulfilled')).toHaveLength(1);
    expect(acceptRace.filter((r) => r.status === 'rejected')).toHaveLength(1);
    expect(adapter.readRaw<InvitationDoc>(['invitations', invitationId])?.status).toBe('ACCEPTED');

    // CRM consultation conflict-check gate + double conversion guard
    const linkedInquiry = {
      inquiryId: 'inq_cleared_race',
      firmId: 'firm_a',
      firmOwnerUid: 'uid_owner_a',
      applicantName: 'سرکار خانم کریمی',
      applicantMobile: '09121112233',
      subject: 'مشاوره قرارداد',
      summary: 'بررسی پیش‌نویس قرارداد مشارکت',
      status: 'CONSULTATION_SCHEDULED' as const,
      conflictCheckId: 'cnf_cleared_race',
      staffAccessUids: ['uid_owner_a'],
      createdByUid: 'uid_owner_a',
    };
    adapter.seedDoc(['firms', 'firm_a', 'inquiries', 'inq_cleared_race'], linkedInquiry);

    const consultationId = await scheduleConsultation(
      firm,
      memberships,
      'uid_owner_a',
      {
        inquiryId: 'inq_cleared_race',
        clientName: 'سرکار خانم کریمی',
        consultationType: 'IN_PERSON',
        consultationStage: 'INITIAL',
        scheduledAtIso: '2026-06-20T07:30:00.000Z',
        durationMinutes: 45,
        feeAmount: 2_000_000,
        paymentStatus: 'PAID',
        assignedLawyerUid: 'uid_owner_a',
        assignedLawyerName: 'وکیل مالک',
      },
      repo,
    );
    const consultDoc = adapter.readRaw<ConsultationDoc>([
      'firms',
      'firm_a',
      'consultations',
      consultationId,
    ])!;

    // Must block conversion when no cleared conflict check exists
    await expect(
      convertConsultationToClient(firm, memberships, 'uid_owner_a', consultDoc, undefined, 'CONVERTED_TO_CLIENT', repo),
    ).rejects.toMatchObject({ code: 'INVALID_STATE_TRANSITION' });

    // Seed a legitimately bound, complete, authorized CLEARED conflictCheck doc
    adapter.seedDoc(['firms', 'firm_a', 'conflictChecks', 'cnf_cleared_race'], {
      checkId: 'cnf_cleared_race',
      firmId: 'firm_a',
      firmOwnerUid: 'uid_owner_a',
      linkedInquiryId: 'inq_cleared_race',
      subjectName: 'سرکار خانم کریمی',
      subjectMobile: '09121112233',
      thresholdPercent: 65,
      highestScore: 0,
      matches: [],
      reviewStatus: 'CLEARED',
      reviewedByUid: 'uid_owner_a',
      reviewedAt: '2026-06-20T07:00:00.000Z',
      reviewNotes: 'بررسی عدم تعارض خانم کریمی توسط مالک موسسه تایید شد.',
      staffAccessUids: ['uid_owner_a'],
      createdByUid: 'uid_owner_a',
    });
    const convRace = await Promise.allSettled([
      convertConsultationToClient(firm, memberships, 'uid_owner_a', consultDoc, linkedInquiry, 'CONVERTED_TO_CLIENT', repo),
      convertConsultationToClient(firm, memberships, 'uid_owner_a', consultDoc, linkedInquiry, 'CONVERTED_TO_CLIENT', repo),
    ]);
    expect(convRace.filter((r) => r.status === 'fulfilled')).toHaveLength(1);
    expect(convRace.filter((r) => r.status === 'rejected')).toHaveLength(1);

    // Document create + version chunk round-trip & cross-firm payload rejection
    const { docId, versionId } = await createFirmDocumentWithUpload(
      firm,
      memberships,
      'uid_owner_a',
      'وکیل مالک',
      ['FIRM_OWNER'],
      {
        title: 'قرارداد وکالت',
        category: 'CONTRACT',
        confidentiality: 'INTERNAL_ONLY',
        encodedFile: {
          fileName: 'contract.txt',
          mimeType: 'text/plain',
          sizeBytes: 12,
          base64Data: Buffer.from('SinaLegalDoc').toString('base64'),
          sha256: 'a'.repeat(64),
        },
      },
      repo,
    );

    const fetched = await fetchVersionPayload(firm.firmId, docId, versionId, repo);
    expect(Buffer.from(fetched.base64Data, 'base64').toString('utf8')).toBe('SinaLegalDoc');

    // Tampered cross-firm version record rejected by fetchVersionPayload
    adapter.seedDoc(['firms', 'firm_a', 'documents', docId, 'versions', 'ver_tampered'], {
      versionId: 'ver_tampered',
      docId,
      firmId: 'firm_b',
      firmOwnerUid: 'uid_owner_b',
      versionNumber: 9,
      fileName: 'leak.txt',
      mimeType: 'text/plain',
      sizeBytes: 4,
      sha256: 'b'.repeat(64),
      totalChunks: 1,
      clientVisible: false,
      staffAccessUids: ['uid_owner_b'],
      uploadedByUid: 'uid_owner_b',
      uploadedByName: 'attacker',
      createdByUid: 'uid_owner_b',
    });

    await expect(
      fetchVersionPayload(firm.firmId, docId, 'ver_tampered', repo, firm.ownerUid),
    ).rejects.toMatchObject({ code: 'TENANT_ISOLATION_VIOLATION' });

    // Version with matching firmId but missing/mismatched firmOwnerUid also rejected
    adapter.seedDoc(['firms', 'firm_a', 'documents', docId, 'versions', 'ver_bad_owner'], {
      versionId: 'ver_bad_owner',
      docId,
      firmId: 'firm_a',
      firmOwnerUid: 'uid_owner_b',
      versionNumber: 8,
      fileName: 'bad-owner.txt',
      mimeType: 'text/plain',
      sizeBytes: 4,
      sha256: 'd'.repeat(64),
      totalChunks: 1,
      clientVisible: false,
      staffAccessUids: ['uid_owner_a'],
      uploadedByUid: 'uid_owner_a',
      uploadedByName: 'attacker',
      createdByUid: 'uid_owner_a',
    });
    await expect(
      fetchVersionPayload(firm.firmId, docId, 'ver_bad_owner', repo, firm.ownerUid),
    ).rejects.toMatchObject({ code: 'TENANT_ISOLATION_VIOLATION' });

    // Confirm createClientRecord + addDocumentVersion round-trip works cleanly
    const docRecord = adapter.readRaw<FirmDocumentDoc>(['firms', 'firm_a', 'documents', docId])!;
    const v2Id = await addDocumentVersion(
      firm,
      memberships,
      'uid_owner_a',
      'وکیل مالک',
      docRecord,
      {
        fileName: 'contract-v2.txt',
        mimeType: 'text/plain',
        sizeBytes: 14,
        base64Data: Buffer.from('SinaLegalDocV2').toString('base64'),
        sha256: 'c'.repeat(64),
      },
      repo,
    );
    const v2Fetched = await fetchVersionPayload(firm.firmId, docId, v2Id, repo);
    expect(v2Fetched.version.versionNumber).toBe(2);

    const cliId = await createClientRecord(
      firm,
      memberships,
      'uid_owner_a',
      {
        fullName: 'شرکت فناوری البرز',
        clientType: 'LEGAL_ENTITY',
        category: 'قراردادها',
        lifecycleStage: 'LEAD',
      },
      repo,
    );
    expect(adapter.readRaw(['firms', 'firm_a', 'clients', cliId])).toBeDefined();
  });
});

// Keep vi referenced in case needed for clean fake timer / spy compatibility
void vi;
