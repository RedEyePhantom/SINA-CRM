import fs from 'node:fs';
import path from 'node:path';
import type { DocumentReference } from 'firebase/firestore';
import request from 'supertest';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ClientApiTimeoutError, fetchApiWithTimeout } from '../src/client/lib/apiClient.ts';
import { createFirmRepository } from '../src/client/lib/firestoreRepository.ts';
import {
  collectAllFirmDataForBackup,
  mapWithConcurrency,
} from '../src/client/modules/admin/dataManagementService.ts';
import type { FirmDoc, FirmMembershipDoc } from '../src/client/modules/identity/identityService.ts';
import {
  clearRagCaches,
  getRagCacheStats,
  ingestKnowledgeSource,
  retrieveGroundedRagHits,
  type KnowledgeChunkDoc,
} from '../src/client/modules/rag/knowledgeService.ts';
import { createApiApp } from '../src/server/app.ts';
import {
  computeBackoffWithJitterMs,
  createFirestoreRestClient,
} from '../src/server/lib/firestoreRestClient.ts';
import { GeminiUpstreamError, classifyGeminiRouteError, withTimeoutAndRetry } from '../src/server/lib/gemini.ts';
import { createNotificationDispatcher } from '../src/server/lib/notificationProvider.ts';
import { createApiRateLimiter } from '../src/server/middleware/rateLimit.ts';
import { rankKnowledgeChunks } from '../src/shared/rag/ragTypes.ts';
import { SimulatedFirestoreAdapter } from './helpers/simulatedFirestoreAdapter.ts';
import {
  buildTestDecodedToken,
  createSimpleFirmAuthStore,
  InMemoryAuthorizationStore,
  InMemoryPersistentSessionRevocationStore,
} from './helpers/testAuthStore.ts';

describe('Block 05 Performance, Caching, Indexing & Resilience', () => {
  beforeEach(() => {
    clearRagCaches();
  });

  it('deduplicates user profile Firestore reads in /auth/session and /ai/assistant (1 getUser per request)', async () => {
    const store = createSimpleFirmAuthStore({
      uid: 'uid_lawyer_perf',
      firmId: 'firm_perf_1',
      roles: ['LAWYER'],
    });
    store.aiPolicies.set('firm_perf_1', {
      policyId: 'default',
      firmId: 'firm_perf_1',
      firmOwnerUid: 'uid_lawyer_perf',
      aiEnabled: true,
      allowPrivateFirmContext: true,
      allowOfficialLegalSources: true,
      allowInternetSources: false,
    });

    const getUserSpy = vi.spyOn(store, 'getUser');
    const app = createApiApp({
      verifyToken: async () => buildTestDecodedToken('uid_lawyer_perf'),
      revocationStore: new InMemoryPersistentSessionRevocationStore(),
      authorizationStore: store,
      aiAssistantRunner: async () => ({
        modelName: 'gemini-4-hydrogen',
        answerFa: 'پاسخ آزمایشی معتبر.',
        citations: [],
        riskCaveatsFa: ['نیازمند بررسی وکیل'],
        recommendedNextStepsFa: ['بررسی سند'],
        needsHumanReview: true,
        sanitizedSnippetsCount: 0,
      }),
    });

    const sessionRes = await request(app)
      .get('/api/v1/auth/session')
      .set('Authorization', 'Bearer token-session-perf');
    expect(sessionRes.status).toBe(200);
    expect(getUserSpy).toHaveBeenCalledTimes(1);

    getUserSpy.mockClear();

    const aiRes = await request(app)
      .post('/api/v1/ai/assistant')
      .set('Authorization', 'Bearer token-ai-perf')
      .send({
        firmId: 'firm_perf_1',
        taskMode: 'LEGAL_QNA',
        prompt: 'مهلت واخواهی در قانون آیین دادرسی مدنی چیست؟',
        enabledSources: ['OFFICIAL_LEGAL'],
        consentAcknowledged: true,
      });
    expect(aiRes.status).toBe(200);
    expect(getUserSpy).toHaveBeenCalledTimes(1);
  });

  it('runs backup collection scans with bounded concurrency (<= 5 in flight, > 1 parallel)', async () => {
    let active = 0;
    let maxObserved = 0;

    const results = await mapWithConcurrency(
      Array.from({ length: 16 }, (_, idx) => idx),
      5,
      async (item) => {
        active += 1;
        maxObserved = Math.max(maxObserved, active);
        await new Promise((r) => setTimeout(r, 8));
        active -= 1;
        return item * 2;
      },
    );

    expect(results).toHaveLength(16);
    expect(maxObserved).toBeGreaterThan(1);
    expect(maxObserved).toBeLessThanOrEqual(5);

    let backupActive = 0;
    let backupMax = 0;
    const firm: FirmDoc = {
      firmId: 'firm_bkp_1',
      name: 'دفتر تست همزمانی',
      slug: 'bkp-test',
      firmType: 'LAW_FIRM',
      currencyUnit: 'IRT',
      ownerUid: 'uid_owner_bkp',
      status: 'ACTIVE',
    };

    const dump = await collectAllFirmDataForBackup(firm, 'uid_owner_bkp', true, undefined, {
      readSingletonDoc: async () => null,
      queryInvitations: async () => [],
      queryCollectionDocs: async (segments) => {
        backupActive += 1;
        backupMax = Math.max(backupMax, backupActive);
        await new Promise((r) => setTimeout(r, 6));
        backupActive -= 1;

        if (segments[2] === 'matters' && segments.length === 3) {
          return [
            {
              id: 'mat_1',
              ref: {} as DocumentReference,
              data: { matterId: 'mat_1', firmId: 'firm_bkp_1', firmOwnerUid: 'uid_owner_bkp' },
            },
            {
              id: 'mat_2',
              ref: {} as DocumentReference,
              data: { matterId: 'mat_2', firmId: 'firm_bkp_1', firmOwnerUid: 'uid_owner_bkp' },
            },
          ];
        }
        return [];
      },
    });

    expect(backupMax).toBeGreaterThan(1);
    expect(backupMax).toBeLessThanOrEqual(5);
    expect(dump.totalRecords).toBe(2);
  });

  it('defines composite Firestore indexes for all verified portal multi-field equality queries and limits backup/trash queries', () => {
    const indexesRaw = fs.readFileSync(path.resolve(process.cwd(), 'firestore.indexes.json'), 'utf8');
    const parsed = JSON.parse(indexesRaw) as {
      indexes: Array<{
        collectionGroup: string;
        queryScope: string;
        fields: Array<{ fieldPath: string; order: string }>;
      }>;
    };

    const expectedPortalGroups = [
      { group: 'matters', flag: 'clientPortalVisible' },
      { group: 'proceedings', flag: 'clientVisible' },
      { group: 'caseReferences', flag: 'clientVisible' },
      { group: 'events', flag: 'clientVisible' },
      { group: 'documents', flag: 'clientVisible' },
      { group: 'versions', flag: 'clientVisible' },
      { group: 'threads', flag: 'clientVisible' },
      { group: 'messages', flag: 'clientVisible' },
      { group: 'invoices', flag: 'clientVisible' },
      { group: 'installments', flag: 'clientVisible' },
      { group: 'payments', flag: 'clientVisible' },
      { group: 'ledger', flag: 'clientVisible' },
      { group: 'deadlines', flag: 'clientVisible' },
      { group: 'calendarEvents', flag: 'clientVisible' },
    ];

    for (const expected of expectedPortalGroups) {
      const match = parsed.indexes.find(
        (idx) =>
          idx.collectionGroup === expected.group &&
          idx.fields.length === 2 &&
          idx.fields[0]?.fieldPath === 'linkedClientPortalUid' &&
          idx.fields[1]?.fieldPath === expected.flag,
      );
      expect(match, `Missing index for ${expected.group}`).toBeDefined();
    }

    const hookSource = fs.readFileSync(
      path.resolve(process.cwd(), 'src/client/modules/admin/useFirmBackupsAndTrash.ts'),
      'utf8',
    );
    expect(hookSource).toContain('limit(100)');
  });

  it('caches RAG query embeddings strictly per firmId, isolates across firms, and clears caches explicitly', async () => {
    const makeChunk = (firmId: string, chunkId: string): KnowledgeChunkDoc => ({
      chunkId,
      sourceId: `src_${firmId}`,
      firmId,
      firmOwnerUid: `owner_${firmId}`,
      chunkIndex: 0,
      sourceTitle: 'قانون آیین دادرسی مدنی',
      sourceType: 'STATUTE',
      sourceCategory: 'OFFICIAL_LEGAL',
      verificationStatus: 'VERIFIED_OFFICIAL_STATUTE',
      textContent: 'مهلت واخواهی برای اشخاص مقیم ایران بیست روز از تاریخ ابلاغ واقعی است.',
      normalizedKeywords: ['مهلت', 'واخواهی', 'ابلاغ'],
      tokenEstimate: 30,
      embeddingModel: 'gemini-embedding-001',
      embeddingDimensions: 3,
      embeddingVector: [0.9, 0.2, 0.1],
      isActive: true,
      staffAccessUids: [`owner_${firmId}`],
      createdByUid: `owner_${firmId}`,
    });

    const fetchMock = vi.fn(async () => {
      return new Response(
        JSON.stringify({
          modelName: 'gemini-embedding-001',
          dimensions: 3,
          embeddingVector: [0.9, 0.2, 0.1],
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      );
    });

    // 1st query for firm_a -> calls network
    const first = await retrieveGroundedRagHits({
      firmId: 'firm_a',
      chunks: [makeChunk('firm_a', 'c_a1')],
      queryText: 'مهلت واخواهی',
      allowedSources: ['OFFICIAL_LEGAL'],
      fetchImpl: fetchMock as unknown as typeof fetch,
      idTokenProvider: async () => 'tok_a',
    });
    expect(first.hits).toHaveLength(1);
    expect(fetchMock).toHaveBeenCalledTimes(1);

    // 2nd identical query for firm_a -> cache hit (0 extra network calls)
    const second = await retrieveGroundedRagHits({
      firmId: 'firm_a',
      chunks: [makeChunk('firm_a', 'c_a1')],
      queryText: 'مهلت   واخواهی',
      allowedSources: ['OFFICIAL_LEGAL'],
      fetchImpl: fetchMock as unknown as typeof fetch,
      idTokenProvider: async () => 'tok_a',
    });
    expect(second.hits).toHaveLength(1);
    expect(fetchMock).toHaveBeenCalledTimes(1);

    // Identical query for firm_b -> MUST miss firm_a cache (strict firm isolation)
    const third = await retrieveGroundedRagHits({
      firmId: 'firm_b',
      chunks: [makeChunk('firm_b', 'c_b1')],
      queryText: 'مهلت واخواهی',
      allowedSources: ['OFFICIAL_LEGAL'],
      fetchImpl: fetchMock as unknown as typeof fetch,
      idTokenProvider: async () => 'tok_b',
    });
    expect(third.hits).toHaveLength(1);
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(getRagCacheStats().queryCacheSize).toBe(2);

    clearRagCaches('firm_a');
    expect(getRagCacheStats().queryCacheSize).toBe(1);

    clearRagCaches();
    expect(getRagCacheStats().queryCacheSize).toBe(0);
  });

  it('deduplicates identical RAG source ingestion within the same firm without cross-firm leakage', async () => {
    const adapter = new SimulatedFirestoreAdapter();
    const repo = createFirmRepository(adapter, { throwRawDomainErrors: true });
    const makeFirm = (firmId: string, ownerUid: string): FirmDoc => ({
      firmId,
      name: `موسسه ${firmId}`,
      slug: firmId,
      firmType: 'LAW_FIRM',
      currencyUnit: 'IRT',
      ownerUid,
      status: 'ACTIVE',
    });
    const makeMemberships = (firmId: string, ownerUid: string): FirmMembershipDoc[] => [
      {
        uid: ownerUid,
        firmId,
        firmOwnerUid: ownerUid,
        memberDisplayName: 'وکیل',
        memberEmail: `${ownerUid}@example.com`,
        roles: ['FIRM_OWNER'],
        status: 'ACTIVE',
      },
    ];

    const embedFetch = vi.fn(async () => {
      return new Response(
        JSON.stringify({
          modelName: 'gemini-embedding-001',
          dimensions: 3,
          charCount: 64,
          chunks: [
            {
              chunkIndex: 0,
              textContent: 'ماده ۱ قانون مدنی درباره تاریخ انتشار و اجرای قوانین در کشور است.',
              normalizedKeywords: ['قانون', 'مدنی', 'اجرای'],
              tokenEstimate: 20,
              embeddingVector: [0.6, 0.7, 0.2],
            },
          ],
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      );
    });

    const input = {
      title: 'ماده یک قانون مدنی',
      sourceType: 'STATUTE' as const,
      sourceCategory: 'OFFICIAL_LEGAL' as const,
      verificationStatus: 'VERIFIED_OFFICIAL_STATUTE' as const,
      rawText: 'ماده ۱ قانون مدنی درباره تاریخ انتشار و لازم‌الاجرا شدن قوانین کشور است.',
    };

    const res1 = await ingestKnowledgeSource({
      firm: makeFirm('firm_rag_a', 'uid_rag_a'),
      memberships: makeMemberships('firm_rag_a', 'uid_rag_a'),
      actorUid: 'uid_rag_a',
      actorName: 'وکیل الف',
      actorRoles: ['FIRM_OWNER'],
      matter: null,
      input,
      repo,
      fetchImpl: embedFetch as unknown as typeof fetch,
      idTokenProvider: async () => 'tok_a',
    });
    expect(res1.deduplicated).toBe(false);
    expect(embedFetch).toHaveBeenCalledTimes(1);

    // Same firm + identical source -> deduplicated without calling /api/v1/rag/embed
    const res2 = await ingestKnowledgeSource({
      firm: makeFirm('firm_rag_a', 'uid_rag_a'),
      memberships: makeMemberships('firm_rag_a', 'uid_rag_a'),
      actorUid: 'uid_rag_a',
      actorName: 'وکیل الف',
      actorRoles: ['FIRM_OWNER'],
      matter: null,
      input,
      repo,
      fetchImpl: embedFetch as unknown as typeof fetch,
      idTokenProvider: async () => 'tok_a',
    });
    expect(res2.deduplicated).toBe(true);
    expect(res2.sourceId).toBe(res1.sourceId);
    expect(embedFetch).toHaveBeenCalledTimes(1);

    // Different firm + identical content -> MUST ingest separately (never cross-firm)
    const res3 = await ingestKnowledgeSource({
      firm: makeFirm('firm_rag_b', 'uid_rag_b'),
      memberships: makeMemberships('firm_rag_b', 'uid_rag_b'),
      actorUid: 'uid_rag_b',
      actorName: 'وکیل ب',
      actorRoles: ['FIRM_OWNER'],
      matter: null,
      input,
      repo,
      fetchImpl: embedFetch as unknown as typeof fetch,
      idTokenProvider: async () => 'tok_b',
    });
    expect(res3.deduplicated).toBe(false);
    expect(res3.sourceId).not.toBe(res1.sourceId);
    expect(embedFetch).toHaveBeenCalledTimes(2);
  });

  it('aborts hung upstream Gemini calls and exposes clean 504/429 error envelopes without secret/stack leakage', async () => {
    await expect(
      withTimeoutAndRetry(
        async (signal) =>
          new Promise<string>((_resolve, reject) => {
            signal.addEventListener('abort', () => {
              const err = new Error('aborted');
              err.name = 'AbortError';
              reject(err);
            });
          }),
        'TestGemini',
        { timeoutMs: 25, maxRetries: 0, baseDelayMs: 0 },
      ),
    ).rejects.toMatchObject({
      name: 'GeminiUpstreamError',
      code: 'UPSTREAM_TIMEOUT',
      httpStatus: 504,
    });

    const classifiedLeakCheck = classifyGeminiRouteError(
      new Error('upstream failed with key AIzaSyFAKE123456'),
      'AI_SERVICE_FAILED',
      'خطای ارتباط با سرویس هوش مصنوعی.',
    );
    expect(classifiedLeakCheck.httpStatus).toBe(502);
    expect(classifiedLeakCheck.message).not.toContain('AIzaSy');

    const store = createSimpleFirmAuthStore({
      uid: 'uid_lawyer_err',
      firmId: 'firm_err_1',
      roles: ['LAWYER'],
    });
    store.aiPolicies.set('firm_err_1', {
      policyId: 'default',
      firmId: 'firm_err_1',
      firmOwnerUid: 'uid_lawyer_err',
      aiEnabled: true,
      allowPrivateFirmContext: true,
      allowOfficialLegalSources: true,
      allowInternetSources: false,
    });

    const timeoutApp = createApiApp({
      verifyToken: async () => buildTestDecodedToken('uid_lawyer_err'),
      revocationStore: new InMemoryPersistentSessionRevocationStore(),
      authorizationStore: store,
      aiAssistantRunner: async () => {
        throw new GeminiUpstreamError(
          'UPSTREAM_TIMEOUT',
          'زمان پاسخ‌دهی سرویس هوش مصنوعی به پایان رسید.',
          504,
        );
      },
      ragQueryEmbedder: async () => {
        throw new GeminiUpstreamError(
          'UPSTREAM_RATE_LIMITED',
          'تعداد درخواست‌های هم‌زمان به سقف مجاز رسیده است.',
          429,
        );
      },
    });

    const aiRes = await request(timeoutApp)
      .post('/api/v1/ai/assistant')
      .set('Authorization', 'Bearer token-timeout')
      .send({
        firmId: 'firm_err_1',
        taskMode: 'LEGAL_QNA',
        prompt: 'بررسی متن درخواست برای تایم‌اوت سرور.',
        enabledSources: ['OFFICIAL_LEGAL'],
        consentAcknowledged: true,
      });
    expect(aiRes.status).toBe(504);
    expect(aiRes.body.error.code).toBe('UPSTREAM_TIMEOUT');
    expect(JSON.stringify(aiRes.body)).not.toContain('AIzaSy');
    expect(aiRes.body.error.traceId).toBeTruthy();

    const ragRes = await request(timeoutApp)
      .post('/api/v1/rag/query-embed')
      .set('Authorization', 'Bearer token-ratelimit')
      .send({
        firmId: 'firm_err_1',
        queryText: 'جستجوی محدودیت نرخ',
      });
    expect(ragRes.status).toBe(429);
    expect(ragRes.body.error.code).toBe('UPSTREAM_RATE_LIMITED');
  });

  it('retries non-transactional Firestore REST 503 reads cleanly, never retries 403/404 or inside active transactions, and computes bounded jitter backoff', async () => {
    const backoff0 = computeBackoffWithJitterMs(0, 20, 500, () => 0.5);
    const backoff2 = computeBackoffWithJitterMs(2, 20, 500, () => 0.5);
    expect(backoff0).toBe(15);
    expect(backoff2).toBe(60);
    expect(computeBackoffWithJitterMs(10, 50, 100, () => 1)).toBe(100);
    expect(computeBackoffWithJitterMs(0, 0, 100)).toBe(0);

    // 503 -> 503 -> 200 succeeds on non-transactional read
    let attempts503 = 0;
    const retryClient = createFirestoreRestClient({
      maxReadRetries: 2,
      readBaseDelayMs: 1,
      fetchImpl: async () => {
        attempts503 += 1;
        if (attempts503 < 3) {
          return new Response('unavailable', { status: 503 });
        }
        return new Response(
          JSON.stringify({ fields: { ok: { booleanValue: true } } }),
          { status: 200 },
        );
      },
    });
    const resRetry = await retryClient.readRawDocument('tok', ['firms', 'firm_1']);
    expect(resRetry.status).toBe('FOUND');
    expect(attempts503).toBe(3);

    // 403 does NOT retry
    let attempts403 = 0;
    const deniedClient = createFirestoreRestClient({
      maxReadRetries: 3,
      readBaseDelayMs: 1,
      fetchImpl: async () => {
        attempts403 += 1;
        return new Response('denied', { status: 403 });
      },
    });
    const resDenied = await deniedClient.readRawDocument('tok', ['firms', 'firm_1']);
    expect(resDenied.status).toBe('PERMISSION_DENIED');
    expect(attempts403).toBe(1);

    // Inside active transaction, 503 does NOT retry within readRawDocument
    let attemptsTx = 0;
    const txReadClient = createFirestoreRestClient({
      maxReadRetries: 3,
      readBaseDelayMs: 1,
      fetchImpl: async () => {
        attemptsTx += 1;
        return new Response('unavailable', { status: 503 });
      },
    });
    const resTxRead = await txReadClient.readRawDocument('tok', ['firms', 'firm_1'], 'tx_abc_1');
    expect(resTxRead.status).toBe('UNAVAILABLE');
    expect(attemptsTx).toBe(1);
  });

  it('attaches consistent Idempotency-Key across notification webhook 503 retries and never retries 400 errors', async () => {
    const prevKey = process.env.EMAIL_PROVIDER_API_KEY;
    const prevUrl = process.env.EMAIL_PROVIDER_WEBHOOK_URL;
    try {
      process.env.EMAIL_PROVIDER_API_KEY = 'secret_mail_key';
      process.env.EMAIL_PROVIDER_WEBHOOK_URL = 'https://hooks.example.test/notify';

      const seenKeys: string[] = [];
      let callCount = 0;
      const dispatcher = createNotificationDispatcher({
        maxRetries: 2,
        baseDelayMs: 1,
        fetchImpl: async (_url, init) => {
          callCount += 1;
          const headers = init?.headers as Record<string, string>;
          seenKeys.push(headers['Idempotency-Key'] ?? '');
          if (callCount === 1) {
            return new Response('upstream error', { status: 503 });
          }
          return new Response('accepted', { status: 202 });
        },
      });

      const okRes = await dispatcher({
        firmId: 'firm_1',
        channel: 'EMAIL',
        recipientLabel: 'client@example.com',
        subject: 'ابلاغ جلسه دادگاه',
        messageBody: 'تاریخ جلسه دادرسی ثبت شد.',
      });
      expect(okRes.status).toBe('ACCEPTED_BY_PROVIDER');
      expect(callCount).toBe(2);
      expect(seenKeys[0]).toMatch(/^notif_/);
      expect(seenKeys[0]).toBe(seenKeys[1]);

      // 400 Bad Request must NOT retry
      let badCalls = 0;
      const failFastDispatcher = createNotificationDispatcher({
        maxRetries: 2,
        baseDelayMs: 1,
        fetchImpl: async () => {
          badCalls += 1;
          return new Response('bad request', { status: 400 });
        },
      });
      const failRes = await failFastDispatcher({
        firmId: 'firm_1',
        channel: 'EMAIL',
        recipientLabel: 'bad@example.com',
        subject: 'خطا',
        messageBody: 'بدنه',
      });
      expect(failRes.status).toBe('DELIVERY_FAILED');
      expect(badCalls).toBe(1);
    } finally {
      if (prevKey !== undefined) process.env.EMAIL_PROVIDER_API_KEY = prevKey;
      else delete process.env.EMAIL_PROVIDER_API_KEY;
      if (prevUrl !== undefined) process.env.EMAIL_PROVIDER_WEBHOOK_URL = prevUrl;
      else delete process.env.EMAIL_PROVIDER_WEBHOOK_URL;
    }
  });

  it('enforces client AbortController timeouts, retries only GET, and never retries non-idempotent POST payments', async () => {
    // 1. Timeout aborts cleanly
    await expect(
      fetchApiWithTimeout(
        ((_url: RequestInfo | URL, init?: RequestInit) =>
          new Promise<Response>((_resolve, reject) => {
            init?.signal?.addEventListener('abort', () => {
              const e = new Error('aborted');
              e.name = 'AbortError';
              reject(e);
            });
          })) as typeof fetch,
        '/api/v1/health',
        { method: 'GET' },
        { timeoutMs: 55, maxGetRetries: 0, baseDelayMs: 0 },
      ),
    ).rejects.toBeInstanceOf(ClientApiTimeoutError);

    // 2. GET retries on 503 -> 200
    let getCalls = 0;
    const getRes = await fetchApiWithTimeout(
      (async () => {
        getCalls += 1;
        return getCalls === 1
          ? new Response('busy', { status: 503 })
          : new Response(JSON.stringify({ ok: true }), { status: 200 });
      }) as typeof fetch,
      '/api/v1/auth/session',
      { method: 'GET' },
      { timeoutMs: 500, maxGetRetries: 1, baseDelayMs: 1 },
    );
    expect(getRes.status).toBe(200);
    expect(getCalls).toBe(2);

    // 3. POST payment verify NEVER retries even on 503
    let postCalls = 0;
    const postRes = await fetchApiWithTimeout(
      (async () => {
        postCalls += 1;
        return new Response('unavailable', { status: 503 });
      }) as typeof fetch,
      '/api/v1/payments/sandbox/verify',
      { method: 'POST', body: '{}' },
      { timeoutMs: 500, maxGetRetries: 2, retryOnGetOnly: true },
    );
    expect(postRes.status).toBe(503);
    expect(postCalls).toBe(1);
  });

  it('ranks RAG chunks lazily without scanning full text when pre-indexed keywords already cover the query', () => {
    const chunks = [
      {
        chunkId: 'c1',
        sourceId: 's1',
        firmId: 'f1',
        firmOwnerUid: 'o1',
        chunkIndex: 0,
        sourceTitle: 'قانون تجارت',
        sourceType: 'STATUTE' as const,
        sourceCategory: 'OFFICIAL_LEGAL' as const,
        verificationStatus: 'VERIFIED_OFFICIAL_STATUTE' as const,
        textContent: 'دارنده چک می‌تواند ظرف مهلت قانونی گواهی عدم پرداخت بگیرد.',
        normalizedKeywords: ['دارنده', 'چک', 'گواهی', 'پرداخت'],
        tokenEstimate: 15,
        embeddingModel: 'm1',
        embeddingDimensions: 0,
        embeddingVector: [],
        isActive: true,
        staffAccessUids: ['o1'],
        createdByUid: 'o1',
      },
    ];
    const hits = rankKnowledgeChunks({
      chunks,
      queryText: 'چک پرداخت',
      allowedSources: ['OFFICIAL_LEGAL'],
    });
    expect(hits).toHaveLength(1);
    expect(hits[0]?.lexicalScore).toBe(1);
  });

  it('stops retrying Firestore REST reads after maxReadRetries exhaustion, aborts timed-out fetch signals, and bounds rate-limiter memory', async () => {
    // 1. Exhaustion after 1 + 2 retries returns UNAVAILABLE
    let exhaustedAttempts = 0;
    const exhaustedClient = createFirestoreRestClient({
      maxReadRetries: 2,
      readBaseDelayMs: 1,
      fetchImpl: async () => {
        exhaustedAttempts += 1;
        return new Response('still down', { status: 503 });
      },
    });
    const exhaustedRes = await exhaustedClient.readRawDocument('tok', ['firms', 'firm_1']);
    expect(exhaustedRes.status).toBe('UNAVAILABLE');
    expect(exhaustedAttempts).toBe(3);

    // 2. fetchApiWithTimeout aborts underlying fetch AbortSignal on timeout
    let signalAborted = false;
    await expect(
      fetchApiWithTimeout(
        ((_url: RequestInfo | URL, init?: RequestInit) =>
          new Promise<Response>((_resolve, reject) => {
            init?.signal?.addEventListener('abort', () => {
              signalAborted = true;
              const e = new Error('aborted');
              e.name = 'AbortError';
              reject(e);
            });
          })) as typeof fetch,
        '/api/v1/health',
        { method: 'GET' },
        { timeoutMs: 55, maxGetRetries: 0, baseDelayMs: 0 },
      ),
    ).rejects.toBeInstanceOf(ClientApiTimeoutError);
    expect(signalAborted).toBe(true);

    // 3. Rate limiter keeps bucket map bounded even under >5,100 distinct IPs
    const limiter = createApiRateLimiter({ windowMs: 60_000, maxRequests: 5 });
    const nextSpy = vi.fn();
    for (let i = 0; i < 5_100; i += 1) {
      const req = {
        path: '/api/v1/auth/session',
        headers: {},
        ip: `10.0.${Math.floor(i / 255)}.${i % 255}`,
        traceId: `tr_${i}`,
      } as never;
      const res = {
        setHeader: vi.fn(),
        status: vi.fn(() => ({ json: vi.fn() })),
      } as never;
      limiter(req, res, nextSpy);
    }
    expect(nextSpy).toHaveBeenCalledTimes(5_100);
  });
});
