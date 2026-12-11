import type { DecodedIdToken } from 'firebase-admin/auth';
import request from 'supertest';
import { describe, expect, it, vi } from 'vitest';
import { createApiApp } from '../src/server/app.ts';
import { createPaymentGateway } from '../src/server/lib/paymentGateway.ts';
import {
  createFirestoreRestAuthorizationStore,
  decodeFirestoreFields,
} from '../src/server/lib/serverAuthorization.ts';
import {
  buildTestDecodedToken,
  InMemoryAtomicPaymentSessionStore,
  InMemoryAuthorizationStore,
  InMemoryPersistentSessionRevocationStore,
} from './helpers/testAuthStore.ts';

function setupMultiTenantHarness() {
  const tokenMap = new Map<string, DecodedIdToken>([
    ['tok_owner_a', buildTestDecodedToken('uid_owner_a', { email: 'owner-a@firm.ir' })],
    ['tok_lawyer_a', buildTestDecodedToken('uid_lawyer_a', { email: 'lawyer-a@firm.ir' })],
    ['tok_finance_a', buildTestDecodedToken('uid_finance_a', { email: 'finance-a@firm.ir' })],
    ['tok_secretary_a', buildTestDecodedToken('uid_secretary_a', { email: 'sec-a@firm.ir' })],
    ['tok_intern_a', buildTestDecodedToken('uid_intern_a', { email: 'intern-a@firm.ir' })],
    ['tok_client_a1', buildTestDecodedToken('uid_client_a1', { email: 'client-a1@firm.ir' })],
    ['tok_client_a2', buildTestDecodedToken('uid_client_a2', { email: 'client-a2@firm.ir' })],
    ['tok_suspended_member_a', buildTestDecodedToken('uid_suspended_a', { email: 'susp-m@firm.ir' })],
    ['tok_revoked_member_a', buildTestDecodedToken('uid_revoked_a', { email: 'rev-m@firm.ir' })],
    ['tok_invited_member_a', buildTestDecodedToken('uid_invited_a', { email: 'inv-m@firm.ir' })],
    ['tok_suspended_user_a', buildTestDecodedToken('uid_user_suspended', { email: 'susp-u@firm.ir' })],
    ['tok_nomember', buildTestDecodedToken('uid_nomember', { email: 'nomember@other.ir' })],
    ['tok_owner_b', buildTestDecodedToken('uid_owner_b', { email: 'owner-b@firm.ir' })],
    ['tok_unverified', buildTestDecodedToken('uid_unverified', { email_verified: false })],
  ]);

  const store = new InMemoryAuthorizationStore({
    users: [
      { uid: 'uid_owner_a', accountStatus: 'ACTIVE' },
      { uid: 'uid_lawyer_a', accountStatus: 'ACTIVE' },
      { uid: 'uid_finance_a', accountStatus: 'ACTIVE' },
      { uid: 'uid_secretary_a', accountStatus: 'ACTIVE' },
      { uid: 'uid_intern_a', accountStatus: 'ACTIVE' },
      { uid: 'uid_client_a1', accountStatus: 'ACTIVE' },
      { uid: 'uid_client_a2', accountStatus: 'ACTIVE' },
      { uid: 'uid_suspended_a', accountStatus: 'ACTIVE' },
      { uid: 'uid_revoked_a', accountStatus: 'ACTIVE' },
      { uid: 'uid_invited_a', accountStatus: 'ACTIVE' },
      { uid: 'uid_user_suspended', accountStatus: 'SUSPENDED' },
      { uid: 'uid_nomember', accountStatus: 'ACTIVE' },
      { uid: 'uid_owner_b', accountStatus: 'ACTIVE' },
    ],
    firms: [
      { firmId: 'firm_a', ownerUid: 'uid_owner_a', status: 'ACTIVE', currencyUnit: 'IRT' },
      { firmId: 'firm_b', ownerUid: 'uid_owner_b', status: 'ACTIVE', currencyUnit: 'IRR' },
    ],
    memberships: [
      { uid: 'uid_owner_a', firmId: 'firm_a', firmOwnerUid: 'uid_owner_a', roles: ['FIRM_OWNER'], status: 'ACTIVE' },
      { uid: 'uid_lawyer_a', firmId: 'firm_a', firmOwnerUid: 'uid_owner_a', roles: ['LAWYER'], status: 'ACTIVE' },
      { uid: 'uid_finance_a', firmId: 'firm_a', firmOwnerUid: 'uid_owner_a', roles: ['FINANCE_OFFICER'], status: 'ACTIVE' },
      { uid: 'uid_secretary_a', firmId: 'firm_a', firmOwnerUid: 'uid_owner_a', roles: ['SECRETARY'], status: 'ACTIVE' },
      { uid: 'uid_intern_a', firmId: 'firm_a', firmOwnerUid: 'uid_owner_a', roles: ['INTERN'], status: 'ACTIVE' },
      { uid: 'uid_client_a1', firmId: 'firm_a', firmOwnerUid: 'uid_owner_a', roles: ['CLIENT'], status: 'ACTIVE' },
      { uid: 'uid_client_a2', firmId: 'firm_a', firmOwnerUid: 'uid_owner_a', roles: ['CLIENT'], status: 'ACTIVE' },
      { uid: 'uid_suspended_a', firmId: 'firm_a', firmOwnerUid: 'uid_owner_a', roles: ['LAWYER'], status: 'SUSPENDED' },
      { uid: 'uid_revoked_a', firmId: 'firm_a', firmOwnerUid: 'uid_owner_a', roles: ['LAWYER'], status: 'REVOKED' },
      { uid: 'uid_invited_a', firmId: 'firm_a', firmOwnerUid: 'uid_owner_a', roles: ['LAWYER'], status: 'INVITED' },
      { uid: 'uid_user_suspended', firmId: 'firm_a', firmOwnerUid: 'uid_owner_a', roles: ['LAWYER'], status: 'ACTIVE' },
      { uid: 'uid_owner_b', firmId: 'firm_b', firmOwnerUid: 'uid_owner_b', roles: ['FIRM_OWNER'], status: 'ACTIVE' },
    ],
    matters: [
      { matterId: 'mat_a1', firmId: 'firm_a', firmOwnerUid: 'uid_owner_a', status: 'ACTIVE' },
      { matterId: 'mat_b1', firmId: 'firm_b', firmOwnerUid: 'uid_owner_b', status: 'ACTIVE' },
    ],
    documents: [
      { docId: 'doc_a1', firmId: 'firm_a', firmOwnerUid: 'uid_owner_a', matterId: 'mat_a1' },
      { docId: 'doc_b1', firmId: 'firm_b', firmOwnerUid: 'uid_owner_b', matterId: 'mat_b1' },
    ],
    knowledgeSources: [
      { sourceId: 'ksrc_a1', firmId: 'firm_a', firmOwnerUid: 'uid_owner_a', isActive: true },
      { sourceId: 'ksrc_b1', firmId: 'firm_b', firmOwnerUid: 'uid_owner_b', isActive: true },
    ],
    aiDrafts: [
      { draftId: 'drf_a1', firmId: 'firm_a', firmOwnerUid: 'uid_owner_a', status: 'PENDING_LAWYER_REVIEW' },
      { draftId: 'drf_a_final', firmId: 'firm_a', firmOwnerUid: 'uid_owner_a', status: 'FINALIZED' },
      { draftId: 'drf_b1', firmId: 'firm_b', firmOwnerUid: 'uid_owner_b', status: 'PENDING_LAWYER_REVIEW' },
    ],
    invoices: [
      {
        invoiceId: 'inv_a1',
        firmId: 'firm_a',
        firmOwnerUid: 'uid_owner_a',
        status: 'ISSUED',
        currencyUnit: 'IRT',
        totalAmount: 5_000_000,
        paidAmount: 0,
        refundedAmount: 0,
        clientVisible: true,
        linkedClientPortalUid: 'uid_client_a1',
      },
      {
        invoiceId: 'inv_b1',
        firmId: 'firm_b',
        firmOwnerUid: 'uid_owner_b',
        status: 'ISSUED',
        currencyUnit: 'IRR',
        totalAmount: 50_000_000,
        paidAmount: 0,
        refundedAmount: 0,
        clientVisible: true,
        linkedClientPortalUid: 'uid_owner_b',
      },
    ],
    installments: [
      {
        installmentId: 'inst_a1',
        invoiceId: 'inv_a1',
        firmId: 'firm_a',
        firmOwnerUid: 'uid_owner_a',
        status: 'PENDING',
        currencyUnit: 'IRT',
        amount: 2_500_000,
        paidAmount: 0,
        clientVisible: true,
        linkedClientPortalUid: 'uid_client_a1',
      },
      {
        installmentId: 'inst_b1',
        invoiceId: 'inv_b1',
        firmId: 'firm_b',
        firmOwnerUid: 'uid_owner_b',
        status: 'PENDING',
        currencyUnit: 'IRR',
        amount: 25_000_000,
        paidAmount: 0,
        clientVisible: true,
        linkedClientPortalUid: 'uid_owner_b',
      },
    ],
  });

  const paymentSessionStore = new InMemoryAtomicPaymentSessionStore();
  const paymentGateway = createPaymentGateway({ sessionStore: paymentSessionStore });

  const revocationStore = new InMemoryPersistentSessionRevocationStore();

  const app = createApiApp({
    revocationStore,
    authorizationStore: store,
    paymentGateway,
    verifyToken: async (tok) => {
      const user = tokenMap.get(tok);
      if (!user) throw new Error('Invalid token');
      return user;
    },
    aiAssistantRunner: async (input) => ({
      modelName: 'gemini-4-hydrogen',
      answerFa: `پاسخ برای ${input.taskMode}`,
      citations: [],
      riskCaveatsFa: ['نیازمند بررسی وکیل'],
      recommendedNextStepsFa: ['بازبینی مستندات'],
      needsHumanReview: true,
      sanitizedSnippetsCount: 0,
    }),
    aiDocAnalysisRunner: async (input) => ({
      modelName: 'gemini-4-hydrogen',
      focusMode: input.focusMode,
      documentTitle: input.documentTitle,
      executiveSummaryFa: 'خلاصه تحلیل',
      extractedFactsFa: [],
      timelineItems: [],
      clauseRisks: [],
      inconsistenciesFa: [],
      recommendedActionsFa: [],
      citations: [],
      needsHumanReview: true,
      sanitizedSnippetsCount: 1,
    }),
    aiDraftRunner: async (input) => ({
      modelName: 'gemini-4-hydrogen',
      draftTitle: input.title,
      draftBodyFa: 'متن پیش‌نویس حقوقی رسمی',
      citations: [],
      riskCaveatsFa: [],
      changeSummaryFa: 'نسخه نخست',
      needsHumanReview: true,
      sanitizedSnippetsCount: 0,
    }),
    ocrExtractor: async () => ({
      modelName: 'gemini-4-hydrogen',
      confidenceLevel: 'HIGH',
      summaryFa: 'خلاصه OCR',
      extractedText: 'متن استخراج شده از سند',
      detectedDates: [],
      detectedParties: [],
    }),
    ragEmbedder: async (input) => ({
      modelName: 'gemini-embedding-2',
      dimensions: 3,
      charCount: input.rawText.length,
      chunks: [
        {
          chunkIndex: 0,
          textContent: input.rawText,
          normalizedKeywords: ['قانون'],
          tokenEstimate: 10,
          embeddingVector: [0.1, 0.2, 0.3],
        },
      ],
    }),
    ragQueryEmbedder: async () => ({
      modelName: 'gemini-embedding-2',
      dimensions: 3,
      embeddingVector: [0.1, 0.2, 0.3],
    }),
    notificationDispatcher: async (input) => ({
      status: 'NOT_CONFIGURED_SANDBOX',
      channel: input.channel,
      providerName: 'Sandbox',
      dispatchedAtIso: new Date().toISOString(),
      detailFa: 'ثبت آزمایشی',
    }),
  });

  return { app, store };
}

const VALID_BODIES = {
  aiAssistant: (firmId: string, extra: Record<string, unknown> = {}) => ({
    firmId,
    taskMode: 'LEGAL_QNA',
    prompt: 'مهلت واخواهی در احکام غیابی چند روز است؟',
    enabledSources: ['OFFICIAL_LEGAL'],
    consentAcknowledged: true,
    ...extra,
  }),
  aiAnalyze: (firmId: string, extra: Record<string, unknown> = {}) => ({
    firmId,
    documentTitle: 'قرارداد نمونه',
    documentText: 'ماده ۱ موضوع قرارداد اجرای تعهدات مالی و حقوقی در مهلت قانونی مقرر است.',
    focusMode: 'FULL_AUDIT',
    enabledSources: ['PRIVATE_FIRM'],
    consentAcknowledged: true,
    ...extra,
  }),
  aiDraft: (firmId: string, extra: Record<string, unknown> = {}) => ({
    firmId,
    title: 'پیش‌نویس لایحه دفاعیه',
    documentType: 'DEFENSE_BRIEF',
    instructions: 'لایحه دفاعیه مستند به قرارداد و ادله پرونده تنظیم گردد.',
    enabledSources: ['OFFICIAL_LEGAL'],
    consentAcknowledged: true,
    ...extra,
  }),
  ocr: (firmId: string, extra: Record<string, unknown> = {}) => ({
    firmId,
    fileName: 'doc.pdf',
    mimeType: 'application/pdf',
    base64Data: Buffer.from('%PDF-1.4 sample').toString('base64'),
    docTitle: 'دادنامه',
    ...extra,
  }),
  ragEmbed: (firmId: string, extra: Record<string, unknown> = {}) => ({
    firmId,
    title: 'قانون مدنی ماده ۲۳۰',
    rawText: 'اگر در ضمن معامله شرط شده باشد که در صورت تخلف متخلف مبلغی به عنوان خسارت تادیه نماید.',
    ...extra,
  }),
  ragQuery: (firmId: string, extra: Record<string, unknown> = {}) => ({
    firmId,
    queryText: 'شرایط مطالبه خسارت قراردادی چیست؟',
    ...extra,
  }),
  checkout: (firmId: string, invoiceId: string, extra: Record<string, unknown> = {}) => ({
    firmId,
    invoiceId,
    amount: 2_500_000,
    currencyUnit: 'IRT',
    invoiceTitle: 'حق‌الوکاله مرحله بدوی',
    ...extra,
  }),
  notify: (firmId: string, extra: Record<string, unknown> = {}) => ({
    firmId,
    channel: 'SMS',
    recipientLabel: 'موکل گرامی',
    subject: 'یادآور جلسه رسیدگی',
    messageBody: 'جلسه دادگاه در تاریخ مقرر تشکیل می‌شود.',
    ...extra,
  }),
};

describe('Backend Authorization & Tenant Isolation (Execution Block 01)', () => {
  it('1 & 2. Rejects unauthenticated requests and invalid/tampered tokens across all protected routes with 401', async () => {
    const { app } = setupMultiTenantHarness();
    const endpoints: Array<{ path: string; body: Record<string, unknown> }> = [
      { path: '/api/v1/ai/assistant', body: VALID_BODIES.aiAssistant('firm_a') },
      { path: '/api/v1/ai/analyze-document', body: VALID_BODIES.aiAnalyze('firm_a') },
      { path: '/api/v1/ai/draft', body: VALID_BODIES.aiDraft('firm_a') },
      { path: '/api/v1/ocr/extract', body: VALID_BODIES.ocr('firm_a') },
      { path: '/api/v1/rag/embed', body: VALID_BODIES.ragEmbed('firm_a') },
      { path: '/api/v1/rag/query-embed', body: VALID_BODIES.ragQuery('firm_a') },
      { path: '/api/v1/payments/sandbox/checkout', body: VALID_BODIES.checkout('firm_a', 'inv_a1') },
      { path: '/api/v1/payments/sandbox/verify', body: { sessionToken: 'a'.repeat(32), simulateOutcome: 'SUCCEED' } },
      { path: '/api/v1/notifications/dispatch', body: VALID_BODIES.notify('firm_a') },
    ];

    for (const ep of endpoints) {
      const noAuth = await request(app).post(ep.path).send(ep.body);
      expect(noAuth.status, `${ep.path} without auth`).toBe(401);
      expect(noAuth.body.error.code).toBe('UNAUTHORIZED_MISSING_TOKEN');
      expect(noAuth.body.error.traceId).toBeTruthy();

      const badTok = await request(app)
        .post(ep.path)
        .set('Authorization', 'Bearer forged_invalid_token')
        .send(ep.body);
      expect(badTok.status, `${ep.path} invalid token`).toBe(401);
      expect(badTok.body.error.code).toBe('UNAUTHORIZED_INVALID_TOKEN');
    }
  });

  it('3. Rejects valid verified user without firm membership across all routes with 403 FIRM_MEMBERSHIP_REQUIRED', async () => {
    const { app } = setupMultiTenantHarness();
    const endpoints = [
      { path: '/api/v1/ai/assistant', body: VALID_BODIES.aiAssistant('firm_a') },
      { path: '/api/v1/ai/analyze-document', body: VALID_BODIES.aiAnalyze('firm_a') },
      { path: '/api/v1/ai/draft', body: VALID_BODIES.aiDraft('firm_a') },
      { path: '/api/v1/ocr/extract', body: VALID_BODIES.ocr('firm_a') },
      { path: '/api/v1/rag/embed', body: VALID_BODIES.ragEmbed('firm_a') },
      { path: '/api/v1/rag/query-embed', body: VALID_BODIES.ragQuery('firm_a') },
      { path: '/api/v1/payments/sandbox/checkout', body: VALID_BODIES.checkout('firm_a', 'inv_a1') },
      { path: '/api/v1/notifications/dispatch', body: VALID_BODIES.notify('firm_a') },
    ];

    for (const ep of endpoints) {
      const res = await request(app)
        .post(ep.path)
        .set('Authorization', 'Bearer tok_nomember')
        .send(ep.body);
      expect(res.status, ep.path).toBe(403);
      expect(res.body.error.code).toBe('FIRM_MEMBERSHIP_REQUIRED');
    }
  });

  it('4. Rejects inactive memberships (SUSPENDED, REVOKED, INVITED) and suspended user accounts immediately', async () => {
    const { app, store } = setupMultiTenantHarness();

    for (const tok of ['tok_suspended_member_a', 'tok_revoked_member_a', 'tok_invited_member_a']) {
      const aiRes = await request(app)
        .post('/api/v1/ai/assistant')
        .set('Authorization', `Bearer ${tok}`)
        .send(VALID_BODIES.aiAssistant('firm_a'));
      expect(aiRes.status).toBe(403);
      expect(aiRes.body.error.code).toBe('FIRM_MEMBERSHIP_INACTIVE');

      const notifyRes = await request(app)
        .post('/api/v1/notifications/dispatch')
        .set('Authorization', `Bearer ${tok}`)
        .send(VALID_BODIES.notify('firm_a'));
      expect(notifyRes.status).toBe(403);
      expect(notifyRes.body.error.code).toBe('FIRM_MEMBERSHIP_INACTIVE');
    }

    const suspUserRes = await request(app)
      .post('/api/v1/ai/assistant')
      .set('Authorization', 'Bearer tok_suspended_user_a')
      .send(VALID_BODIES.aiAssistant('firm_a'));
    expect(suspUserRes.status).toBe(403);
    expect(suspUserRes.body.error.code).toBe('USER_ACCOUNT_INACTIVE');

    // Membership revoked mid-session between payment checkout and verify must block verify
    const checkoutRes = await request(app)
      .post('/api/v1/payments/sandbox/checkout')
      .set('Authorization', 'Bearer tok_finance_a')
      .send(VALID_BODIES.checkout('firm_a', 'inv_a1'));
    expect(checkoutRes.status).toBe(200);

    const financeMem = store.memberships.get('firm_a:uid_finance_a')!;
    store.memberships.set('firm_a:uid_finance_a', { ...financeMem, status: 'REVOKED' });
    store.userFirmLinks.set('uid_finance_a:firm_a', {
      uid: 'uid_finance_a',
      firmId: 'firm_a',
      roles: ['FINANCE_OFFICER'],
      status: 'REVOKED',
    });

    const verifyAfterRevoke = await request(app)
      .post('/api/v1/payments/sandbox/verify')
      .set('Authorization', 'Bearer tok_finance_a')
      .send({ sessionToken: checkoutRes.body.sessionToken, simulateOutcome: 'SUCCEED' });
    expect(verifyAfterRevoke.status).toBe(403);
    expect(verifyAfterRevoke.body.error.code).toBe('FIRM_MEMBERSHIP_INACTIVE');
  });

  it('5 & 11. Enforces RBAC role limits & blocks unauthorized staff/client/read-only write attempts even if client supplies fake roles', async () => {
    const { app } = setupMultiTenantHarness();

    // INTERN has no ai.assistant.use, no documents.ocr.run, no ai.knowledge.write, no messages.client.write, no finance.manage
    const internAi = await request(app)
      .post('/api/v1/ai/assistant')
      .set('Authorization', 'Bearer tok_intern_a')
      .send(VALID_BODIES.aiAssistant('firm_a', { roles: ['FIRM_OWNER'], ownerUid: 'uid_intern_a' }));
    expect(internAi.status).toBe(403);
    expect(internAi.body.error.code).toBe('INSUFFICIENT_ROLE_PERMISSION');

    const internOcr = await request(app)
      .post('/api/v1/ocr/extract')
      .set('Authorization', 'Bearer tok_intern_a')
      .send(VALID_BODIES.ocr('firm_a'));
    expect(internOcr.status).toBe(403);

    const internRagWrite = await request(app)
      .post('/api/v1/rag/embed')
      .set('Authorization', 'Bearer tok_intern_a')
      .send(VALID_BODIES.ragEmbed('firm_a'));
    expect(internRagWrite.status).toBe(403);

    const internNotify = await request(app)
      .post('/api/v1/notifications/dispatch')
      .set('Authorization', 'Bearer tok_intern_a')
      .send(VALID_BODIES.notify('firm_a'));
    expect(internNotify.status).toBe(403);

    // SECRETARY cannot call AI assistant, AI draft write, or RAG write, or initiate payment checkout
    expect(
      (await request(app).post('/api/v1/ai/draft').set('Authorization', 'Bearer tok_secretary_a').send(VALID_BODIES.aiDraft('firm_a'))).status,
    ).toBe(403);
    expect(
      (await request(app).post('/api/v1/rag/embed').set('Authorization', 'Bearer tok_secretary_a').send(VALID_BODIES.ragEmbed('firm_a'))).status,
    ).toBe(403);
    expect(
      (await request(app).post('/api/v1/payments/sandbox/checkout').set('Authorization', 'Bearer tok_secretary_a').send(VALID_BODIES.checkout('firm_a', 'inv_a1'))).status,
    ).toBe(403);

    // LAWYER has finance.read (read-only finance) but NOT finance.manage -> cannot execute payment checkout
    const lawyerCheckout = await request(app)
      .post('/api/v1/payments/sandbox/checkout')
      .set('Authorization', 'Bearer tok_lawyer_a')
      .send(VALID_BODIES.checkout('firm_a', 'inv_a1'));
    expect(lawyerCheckout.status).toBe(403);
    expect(lawyerCheckout.body.error.code).toBe('INSUFFICIENT_ROLE_PERMISSION');

    // CLIENT cannot invoke any staff-only AI/OCR/RAG/Notification endpoints
    for (const ep of [
      { path: '/api/v1/ai/assistant', body: VALID_BODIES.aiAssistant('firm_a') },
      { path: '/api/v1/ai/draft', body: VALID_BODIES.aiDraft('firm_a') },
      { path: '/api/v1/ocr/extract', body: VALID_BODIES.ocr('firm_a') },
      { path: '/api/v1/rag/embed', body: VALID_BODIES.ragEmbed('firm_a') },
      { path: '/api/v1/notifications/dispatch', body: VALID_BODIES.notify('firm_a') },
    ]) {
      const clientRes = await request(app)
        .post(ep.path)
        .set('Authorization', 'Bearer tok_client_a1')
        .send(ep.body);
      expect(clientRes.status, `CLIENT on ${ep.path}`).toBe(403);
      expect(clientRes.body.error.code).toBe('STAFF_ROLE_REQUIRED');
    }
  });

  it('6 & 7. Allows authorized firm owner and authorized staff members across permitted operations', async () => {
    const { app } = setupMultiTenantHarness();

    // Firm owner can access all firm operations
    expect(
      (await request(app).post('/api/v1/ai/assistant').set('Authorization', 'Bearer tok_owner_a').send(VALID_BODIES.aiAssistant('firm_a', { matterId: 'mat_a1' }))).status,
    ).toBe(200);
    expect(
      (await request(app).post('/api/v1/ai/analyze-document').set('Authorization', 'Bearer tok_owner_a').send(VALID_BODIES.aiAnalyze('firm_a', { docId: 'doc_a1', matterId: 'mat_a1' }))).status,
    ).toBe(200);
    expect(
      (await request(app).post('/api/v1/ai/draft').set('Authorization', 'Bearer tok_owner_a').send(VALID_BODIES.aiDraft('firm_a', { draftId: 'drf_a1', matterId: 'mat_a1', linkedDocumentId: 'doc_a1' }))).status,
    ).toBe(200);
    expect(
      (await request(app).post('/api/v1/ocr/extract').set('Authorization', 'Bearer tok_owner_a').send(VALID_BODIES.ocr('firm_a', { docId: 'doc_a1' }))).status,
    ).toBe(200);
    expect(
      (await request(app).post('/api/v1/rag/embed').set('Authorization', 'Bearer tok_owner_a').send(VALID_BODIES.ragEmbed('firm_a', { sourceId: 'ksrc_a1', matterId: 'mat_a1' }))).status,
    ).toBe(200);
    expect(
      (await request(app).post('/api/v1/rag/query-embed').set('Authorization', 'Bearer tok_owner_a').send(VALID_BODIES.ragQuery('firm_a', { activeMatterId: 'mat_a1' }))).status,
    ).toBe(200);
    expect(
      (await request(app).post('/api/v1/notifications/dispatch').set('Authorization', 'Bearer tok_owner_a').send(VALID_BODIES.notify('firm_a', { matterId: 'mat_a1' }))).status,
    ).toBe(200);

    // Authorized staff: LAWYER -> AI, OCR, RAG, Notify; SECRETARY -> OCR & Notify; FINANCE_OFFICER -> Payments & Notify; CLIENT -> own invoice payment
    expect(
      (await request(app).post('/api/v1/ai/assistant').set('Authorization', 'Bearer tok_lawyer_a').send(VALID_BODIES.aiAssistant('firm_a'))).status,
    ).toBe(200);
    expect(
      (await request(app).post('/api/v1/ocr/extract').set('Authorization', 'Bearer tok_secretary_a').send(VALID_BODIES.ocr('firm_a'))).status,
    ).toBe(200);
    expect(
      (await request(app).post('/api/v1/notifications/dispatch').set('Authorization', 'Bearer tok_secretary_a').send(VALID_BODIES.notify('firm_a'))).status,
    ).toBe(200);

    const clientCheckout = await request(app)
      .post('/api/v1/payments/sandbox/checkout')
      .set('Authorization', 'Bearer tok_client_a1')
      .send(VALID_BODIES.checkout('firm_a', 'inv_a1', { installmentId: 'inst_a1' }));
    expect(clientCheckout.status).toBe(200);

    const clientVerify = await request(app)
      .post('/api/v1/payments/sandbox/verify')
      .set('Authorization', 'Bearer tok_client_a1')
      .send({ sessionToken: clientCheckout.body.sessionToken, simulateOutcome: 'SUCCEED' });
    expect(clientVerify.status).toBe(200);
    expect(clientVerify.body.status).toBe('VERIFIED_SANDBOX');
  });

  it('8, 9 & 10. Blocks cross-firm access, manipulated firmId, and IDOR across documents/matters/invoices/drafts/sources', async () => {
    const { app, store } = setupMultiTenantHarness();

    // 8 & 9: Owner of Firm A supplies Firm B's firmId in body -> 403 FIRM_MEMBERSHIP_REQUIRED
    const crossFirmAi = await request(app)
      .post('/api/v1/ai/assistant')
      .set('Authorization', 'Bearer tok_owner_a')
      .send(VALID_BODIES.aiAssistant('firm_b'));
    expect(crossFirmAi.status).toBe(403);
    expect(crossFirmAi.body.error.code).toBe('FIRM_MEMBERSHIP_REQUIRED');

    const crossFirmPay = await request(app)
      .post('/api/v1/payments/sandbox/checkout')
      .set('Authorization', 'Bearer tok_owner_a')
      .send({
        firmId: 'firm_b',
        invoiceId: 'inv_b1',
        amount: 1_000_000,
        currencyUnit: 'IRR',
        invoiceTitle: 'فاکتور موسسه دیگر',
      });
    expect(crossFirmPay.status).toBe(403);
    expect(crossFirmPay.body.error.code).toBe('FIRM_MEMBERSHIP_REQUIRED');

    // Mismatched x-firm-id header or query firmId -> 403 TENANT_ISOLATION_VIOLATION
    const headerMismatch = await request(app)
      .post('/api/v1/ai/assistant')
      .set('Authorization', 'Bearer tok_owner_a')
      .set('x-firm-id', 'firm_b')
      .send(VALID_BODIES.aiAssistant('firm_a'));
    expect(headerMismatch.status).toBe(403);
    expect(headerMismatch.body.error.code).toBe('TENANT_ISOLATION_VIOLATION');

    // 10: Manipulated document/matter/invoice/source/draft IDs from Firm B while passing Firm A's firmId
    expect(
      (await request(app).post('/api/v1/ocr/extract').set('Authorization', 'Bearer tok_owner_a').send(VALID_BODIES.ocr('firm_a', { docId: 'doc_b1' }))).status,
    ).toBe(404);
    expect(
      (await request(app).post('/api/v1/ai/assistant').set('Authorization', 'Bearer tok_owner_a').send(VALID_BODIES.aiAssistant('firm_a', { matterId: 'mat_b1' }))).status,
    ).toBe(404);
    expect(
      (await request(app).post('/api/v1/rag/embed').set('Authorization', 'Bearer tok_owner_a').send(VALID_BODIES.ragEmbed('firm_a', { sourceId: 'ksrc_b1' }))).status,
    ).toBe(404);
    expect(
      (await request(app).post('/api/v1/ai/draft').set('Authorization', 'Bearer tok_owner_a').send(VALID_BODIES.aiDraft('firm_a', { draftId: 'drf_b1' }))).status,
    ).toBe(404);
    expect(
      (await request(app).post('/api/v1/payments/sandbox/checkout').set('Authorization', 'Bearer tok_owner_a').send(VALID_BODIES.checkout('firm_a', 'inv_b1'))).status,
    ).toBe(404);

    // Same-firm IDOR: Client A2 tries to pay Client A1's invoice -> 403 RESOURCE_OWNERSHIP_DENIED
    const otherClientPay = await request(app)
      .post('/api/v1/payments/sandbox/checkout')
      .set('Authorization', 'Bearer tok_client_a2')
      .send(VALID_BODIES.checkout('firm_a', 'inv_a1'));
    expect(otherClientPay.status).toBe(403);
    expect(otherClientPay.body.error.code).toBe('RESOURCE_OWNERSHIP_DENIED');

    // Tampered DB cross-tenant record where doc_corrupt inside firm_a carries firm_b ownership -> 403 TENANT_ISOLATION_VIOLATION
    store.documents.set('firm_a:doc_corrupt', {
      docId: 'doc_corrupt',
      firmId: 'firm_b',
      firmOwnerUid: 'uid_owner_b',
    });
    const corruptDocRes = await request(app)
      .post('/api/v1/ocr/extract')
      .set('Authorization', 'Bearer tok_owner_a')
      .send(VALID_BODIES.ocr('firm_a', { docId: 'doc_corrupt' }));
    expect(corruptDocRes.status).toBe(403);
    expect(corruptDocRes.body.error.code).toBe('TENANT_ISOLATION_VIOLATION');

    // Finalized draft cannot be overwritten via /ai/draft
    const finalizedDraftRes = await request(app)
      .post('/api/v1/ai/draft')
      .set('Authorization', 'Bearer tok_owner_a')
      .send(VALID_BODIES.aiDraft('firm_a', { draftId: 'drf_a_final' }));
    expect(finalizedDraftRes.status).toBe(403);
    expect(finalizedDraftRes.body.error.code).toBe('DRAFT_FINALIZED_IMMUTABLE');

    // Firm AI governance policy disables AI or blocks source category
    store.aiPolicies.set('firm_a', {
      policyId: 'default',
      firmId: 'firm_a',
      firmOwnerUid: 'uid_owner_a',
      aiEnabled: false,
      allowPrivateFirmContext: true,
      allowOfficialLegalSources: true,
      allowInternetSources: false,
    });
    const aiDisabledRes = await request(app)
      .post('/api/v1/ai/assistant')
      .set('Authorization', 'Bearer tok_owner_a')
      .send(VALID_BODIES.aiAssistant('firm_a'));
    expect(aiDisabledRes.status).toBe(403);
    expect(aiDisabledRes.body.error.code).toBe('AI_DISABLED_BY_FIRM_POLICY');
  });

  it('decodes Firestore REST v1 payloads and fails closed on 403/404/network errors', async () => {
    const decoded = decodeFirestoreFields({
      uid: { stringValue: 'uid_1' },
      roles: { arrayValue: { values: [{ stringValue: 'FIRM_OWNER' }, { stringValue: 'LAWYER' }] } },
      totalAmount: { integerValue: '5000000' },
      clientVisible: { booleanValue: true },
    });
    expect(decoded).toEqual({
      uid: 'uid_1',
      roles: ['FIRM_OWNER', 'LAWYER'],
      totalAmount: 5_000_000,
      clientVisible: true,
    });

    const fetchMock = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            fields: {
              uid: { stringValue: 'uid_rest_1' },
              accountStatus: { stringValue: 'ACTIVE' },
            },
          }),
          { status: 200 },
        ),
      )
      .mockResolvedValueOnce(new Response('Forbidden', { status: 403 }))
      .mockResolvedValueOnce(new Response('Not Found', { status: 404 }))
      .mockRejectedValueOnce(new Error('network failure'));

    const restStore = createFirestoreRestAuthorizationStore({
      projectId: 'proj-test',
      databaseId: 'db-test',
      fetchImpl: fetchMock,
    });

    const userRes = await restStore.getUser('id_tok_1', 'uid_rest_1');
    expect(userRes).toEqual({
      status: 'FOUND',
      data: { uid: 'uid_rest_1', accountStatus: 'ACTIVE' },
    });
    expect(fetchMock.mock.calls[0]?.[0]).toBe(
      'https://firestore.googleapis.com/v1/projects/proj-test/databases/db-test/documents/users/uid_rest_1',
    );
    expect((fetchMock.mock.calls[0]?.[1]?.headers as Record<string, string>)?.Authorization).toBe(
      'Bearer id_tok_1',
    );

    expect(await restStore.getFirm('id_tok_1', 'firm_x')).toEqual({ status: 'PERMISSION_DENIED' });
    expect(await restStore.getDocument('id_tok_1', 'firm_x', 'doc_missing')).toEqual({
      status: 'NOT_FOUND',
    });
    expect(await restStore.getInvoice('id_tok_1', 'firm_x', 'inv_1')).toEqual({
      status: 'UNAVAILABLE',
    });

    // Rejects path traversal attempts before issuing fetch
    expect(await restStore.getFirm('id_tok_1', '../evil')).toEqual({ status: 'PERMISSION_DENIED' });
    expect(fetchMock).toHaveBeenCalledTimes(4);
  });

  it('A3: fails closed with INVALID_DATA and 422 INVALID_DATABASE_RECORD when invoice or installment numeric fields are missing or corrupt', async () => {
    const { app, store } = setupMultiTenantHarness();

    // REST store rejects missing refundedAmount (no silent ?? 0 coercion) and non-integer paidAmount
    const restPayloads = new Map<string, Record<string, unknown>>([
      [
        'firms/firm_a/invoices/inv_missing_refund',
        {
          invoiceId: { stringValue: 'inv_missing_refund' },
          firmId: { stringValue: 'firm_a' },
          firmOwnerUid: { stringValue: 'uid_owner_a' },
          status: { stringValue: 'ISSUED' },
          currencyUnit: { stringValue: 'IRT' },
          totalAmount: { integerValue: '5000000' },
          paidAmount: { integerValue: '0' },
          clientVisible: { booleanValue: true },
          linkedClientPortalUid: { stringValue: 'uid_client_a1' },
        },
      ],
      [
        'firms/firm_a/installments/inst_bad_paid',
        {
          installmentId: { stringValue: 'inst_bad_paid' },
          invoiceId: { stringValue: 'inv_a1' },
          firmId: { stringValue: 'firm_a' },
          firmOwnerUid: { stringValue: 'uid_owner_a' },
          status: { stringValue: 'PENDING' },
          currencyUnit: { stringValue: 'IRT' },
          amount: { integerValue: '2500000' },
          paidAmount: { doubleValue: 100.5 },
          clientVisible: { booleanValue: true },
          linkedClientPortalUid: { stringValue: 'uid_client_a1' },
        },
      ],
    ]);

    const restStore = createFirestoreRestAuthorizationStore({
      projectId: 'proj-test',
      databaseId: 'db-test',
      fetchImpl: async (url) => {
        const u = String(url);
        const marker = '/documents/';
        const relPath = decodeURIComponent(u.slice(u.indexOf(marker) + marker.length).split('?')[0]);
        const fields = restPayloads.get(relPath);
        if (!fields) return new Response('{}', { status: 404 });
        return new Response(JSON.stringify({ fields }), { status: 200 });
      },
    });

    expect((await restStore.getInvoice('tok', 'firm_a', 'inv_missing_refund')).status).toBe('INVALID_DATA');
    expect((await restStore.getInstallment('tok', 'firm_a', 'inst_bad_paid')).status).toBe('INVALID_DATA');

    // Out-of-bounds paidAmount (> totalAmount) on stored invoice fails closed with 422 INVALID_DATABASE_RECORD
    const validInv = store.invoices.get('firm_a:inv_a1')!;
    store.invoices.set('firm_a:inv_a1', {
      ...validInv,
      paidAmount: 9_000_000, // exceeds totalAmount 5,000,000
    });
    const corruptCheckout = await request(app)
      .post('/api/v1/payments/sandbox/checkout')
      .set('Authorization', 'Bearer tok_client_a1')
      .send(VALID_BODIES.checkout('firm_a', 'inv_a1'));
    expect(corruptCheckout.status).toBe(422);
    expect(corruptCheckout.body.error.code).toBe('INVALID_DATABASE_RECORD');
  });
});

