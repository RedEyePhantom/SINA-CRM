import request from 'supertest';
import type { DecodedIdToken } from 'firebase-admin/auth';
import { describe, expect, it } from 'vitest';
import { createApiApp } from '../src/server/app.ts';
import {
  createSimpleFirmAuthStore,
  InMemoryPersistentSessionRevocationStore,
} from './helpers/testAuthStore.ts';

function mockDecodedUser(overrides: Partial<DecodedIdToken> = {}): DecodedIdToken {
  return {
    aud: 'test-project',
    auth_time: 1700000000,
    exp: 1900000000,
    firebase: { identities: {}, sign_in_provider: 'google.com' },
    iat: 1700000000,
    iss: 'https://securetoken.google.com/test-project',
    sub: 'uid_lawyer_1',
    uid: 'uid_lawyer_1',
    email: 'lawyer@example.com',
    email_verified: true,
    ...overrides,
  };
}

describe('POST /api/v1/ai/assistant', () => {
  it('rejects unauthenticated requests and unverified email accounts', async () => {
    const app = createApiApp({
      verifyToken: async () => mockDecodedUser({ email_verified: false }),
      aiAssistantRunner: async () => {
        throw new Error('should not run');
      },
    });

    const unauth = await request(app).post('/api/v1/ai/assistant').send({});
    expect(unauth.status).toBe(401);

    const unverified = await request(app)
      .post('/api/v1/ai/assistant')
      .set('Authorization', 'Bearer token-unverified')
      .send({});
    expect(unverified.status).toBe(403);
    expect(unverified.body.error.code).toBe('EMAIL_NOT_VERIFIED');
  });

  it('rejects payloads missing explicit consent or enabled sources with 400', async () => {
    const app = createApiApp({
      verifyToken: async () => mockDecodedUser(),
      revocationStore: new InMemoryPersistentSessionRevocationStore(),
      authorizationStore: createSimpleFirmAuthStore({
        uid: 'uid_lawyer_1',
        firmId: 'firm_demo_1',
        roles: ['LAWYER'],
      }),
      aiAssistantRunner: async () => {
        throw new Error('should not run');
      },
    });

    const res = await request(app)
      .post('/api/v1/ai/assistant')
      .set('Authorization', 'Bearer valid-token')
      .send({
        firmId: 'firm_demo_1',
        taskMode: 'LEGAL_QNA',
        prompt: 'مهلت واخواهی در احکام غیابی چند روز است؟',
        enabledSources: ['OFFICIAL_LEGAL'],
        consentAcknowledged: false,
      });

    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe('INVALID_AI_REQUEST');
  });

  it('returns structured grounded citations and needsHumanReview=true when authenticated', async () => {
    const app = createApiApp({
      verifyToken: async () => mockDecodedUser(),
      revocationStore: new InMemoryPersistentSessionRevocationStore(),
      authorizationStore: createSimpleFirmAuthStore({
        uid: 'uid_lawyer_1',
        firmId: 'firm_demo_1',
        roles: ['LAWYER'],
      }),
      aiAssistantRunner: async (input) => ({
        modelName: 'gemini-4-hydrogen',
        answerFa: `تحلیل حقوقی برای حالت ${input.taskMode} با بررسی منابع انتخاب‌شده.`,
        citations: [
          {
            sourceCategory: 'PRIVATE_FIRM',
            title: 'سند قرارداد پیوست',
            referenceNote: 'مستند به بند ۴ قرارداد پیوستی',
            verifiedStatus: 'GROUNDED_FIRM',
          },
          {
            sourceCategory: 'OFFICIAL_LEGAL',
            title: 'قانون آیین دادرسی مدنی',
            referenceNote: 'نیازمند تطبیق شماره ماده توسط وکیل',
            verifiedStatus: 'UNVERIFIED_EXTERNAL',
          },
        ],
        riskCaveatsFa: ['نیازمند بازبینی تاریخ ابلاغ در سامانه ثنا توسط وکیل مسئول.'],
        recommendedNextStepsFa: ['بررسی ابلاغیه واقعی در پرونده.'],
        needsHumanReview: true,
        sanitizedSnippetsCount: input.contextSnippets?.length ?? 0,
      }),
    });

    const res = await request(app)
      .post('/api/v1/ai/assistant')
      .set('Authorization', 'Bearer valid-token')
      .send({
        firmId: 'firm_demo_1',
        taskMode: 'MATTER_SUMMARY',
        prompt: 'موضوع اصلی پرونده و مهلت‌های احتمالی را بررسی کن.',
        enabledSources: ['PRIVATE_FIRM', 'OFFICIAL_LEGAL'],
        consentAcknowledged: true,
        matterTitle: 'مطالبه وجه چک',
        matterInternalRef: 'MAT-1405-002',
        contextSnippets: [
          {
            sourceType: 'MATTER_INFO',
            label: 'خلاصه پرونده',
            content: 'خواهان دعوای مطالبه وجه چک به مبلغ ۵۰۰ میلیون ریال طرح کرده است.',
          },
        ],
      });

    expect(res.status).toBe(200);
    expect(res.body.modelName).toBe('gemini-4-hydrogen');
    expect(res.body.needsHumanReview).toBe(true);
    expect(res.body.sanitizedSnippetsCount).toBe(1);
    expect(res.body.citations).toHaveLength(2);
    expect(res.body.requestedByUid).toBe('uid_lawyer_1');
    expect(res.body.traceId).toBeTruthy();
  });

  it('returns 503 error instead of fake mock data when GEMINI_API_KEY is missing', async () => {
    const prevKey = process.env.GEMINI_API_KEY;
    delete process.env.GEMINI_API_KEY;
    try {
      const app = createApiApp({
        verifyToken: async () => mockDecodedUser(),
        revocationStore: new InMemoryPersistentSessionRevocationStore(),
        authorizationStore: createSimpleFirmAuthStore({
          uid: 'uid_lawyer_1',
          firmId: 'firm_demo_1',
          roles: ['LAWYER'],
        }),
      });

      const res = await request(app)
        .post('/api/v1/ai/assistant')
        .set('Authorization', 'Bearer valid-token')
        .send({
          firmId: 'firm_demo_1',
          taskMode: 'LEGAL_QNA',
          prompt: 'تفاوت خیار غبن و خیار تدلیس در معاملات ملکی چیست؟',
          enabledSources: ['OFFICIAL_LEGAL'],
          consentAcknowledged: true,
        });

      expect(res.status).toBe(503);
      expect(res.body.error.code).toBe('GEMINI_API_KEY_MISSING');
    } finally {
      if (prevKey !== undefined) {
        process.env.GEMINI_API_KEY = prevKey;
      }
    }
  });

  it('downgrades hallucinated GROUNDED_FIRM citations not backed by contextSnippets to UNVERIFIED_EXTERNAL', async () => {
    const { normalizeCitationsWithProvenance } = await import('../src/server/lib/gemini.ts');
    const normalized = normalizeCitationsWithProvenance(
      [
        {
          sourceCategory: 'PRIVATE_FIRM',
          title: 'قرارداد اجاره پلاک ۱۰۴',
          referenceNote: 'مستند به بند ۳ قرارداد اجاره پیوست',
          verifiedStatus: 'GROUNDED_FIRM',
        },
        {
          sourceCategory: 'PRIVATE_FIRM',
          title: 'رای وحدت رویه جعلی ۹۹۹۹',
          referenceNote: 'مستند ساختگی بدون وجود در پرونده',
          verifiedStatus: 'GROUNDED_FIRM',
        },
      ],
      ['PRIVATE_FIRM', 'OFFICIAL_LEGAL'],
      [
        {
          sourceType: 'DOCUMENT_OCR',
          label: 'قرارداد اجاره پلاک ۱۰۴',
          content: 'بند ۳ قرارداد اجاره پلاک ۱۰۴ مربوط به مبلغ ودیعه و اجاره بهاست.',
        },
      ],
    );

    expect(normalized).toHaveLength(2);
    expect(normalized[0].verifiedStatus).toBe('GROUNDED_FIRM');
    expect(normalized[1].verifiedStatus).toBe('UNVERIFIED_EXTERNAL');
  });
});
