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

describe('Phase 11 AI Document Analysis & Legal Drafting Endpoints', () => {
  it('rejects unauthenticated and unverified callers on both /ai/analyze-document and /ai/draft', async () => {
    const app = createApiApp({
      verifyToken: async () => mockDecodedUser({ email_verified: false }),
      aiDocAnalysisRunner: async () => {
        throw new Error('should not run');
      },
      aiDraftRunner: async () => {
        throw new Error('should not run');
      },
    });

    const unauthAnalysis = await request(app).post('/api/v1/ai/analyze-document').send({});
    expect(unauthAnalysis.status).toBe(401);

    const unauthDraft = await request(app).post('/api/v1/ai/draft').send({});
    expect(unauthDraft.status).toBe(401);

    const unverifiedDraft = await request(app)
      .post('/api/v1/ai/draft')
      .set('Authorization', 'Bearer token-unverified')
      .send({});
    expect(unverifiedDraft.status).toBe(403);
    expect(unverifiedDraft.body.error.code).toBe('EMAIL_NOT_VERIFIED');
  });

  it('validates payloads and returns 400 when consent or required text is invalid', async () => {
    const app = createApiApp({
      verifyToken: async () => mockDecodedUser(),
      revocationStore: new InMemoryPersistentSessionRevocationStore(),
      authorizationStore: createSimpleFirmAuthStore({
        uid: 'uid_lawyer_1',
        firmId: 'firm_1',
        roles: ['LAWYER'],
      }),
    });

    const badAnalysis = await request(app)
      .post('/api/v1/ai/analyze-document')
      .set('Authorization', 'Bearer valid')
      .send({
        firmId: 'firm_1',
        documentTitle: 'سند',
        documentText: 'متن خیلی کوتاه',
        focusMode: 'FULL_AUDIT',
        enabledSources: ['PRIVATE_FIRM'],
        consentAcknowledged: false,
      });
    expect(badAnalysis.status).toBe(400);
    expect(badAnalysis.body.error.code).toBe('INVALID_DOCUMENT_ANALYSIS_REQUEST');

    const badDraft = await request(app)
      .post('/api/v1/ai/draft')
      .set('Authorization', 'Bearer valid')
      .send({
        firmId: 'firm_1',
        title: 'لایحه دفاعیه',
        documentType: 'DEFENSE_BRIEF',
        instructions: 'کوتاه',
        enabledSources: ['OFFICIAL_LEGAL'],
        consentAcknowledged: true,
      });
    expect(badDraft.status).toBe(400);
    expect(badDraft.body.error.code).toBe('INVALID_DRAFT_REQUEST');
  });

  it('returns structured deep analysis and structured legal draft outputs when authenticated', async () => {
    const app = createApiApp({
      verifyToken: async () => mockDecodedUser(),
      revocationStore: new InMemoryPersistentSessionRevocationStore(),
      authorizationStore: createSimpleFirmAuthStore({
        uid: 'uid_lawyer_1',
        firmId: 'firm_demo_1',
        roles: ['LAWYER'],
      }),
      aiDocAnalysisRunner: async (input) => ({
        modelName: 'gemini-4-hydrogen',
        focusMode: input.focusMode,
        documentTitle: input.documentTitle,
        executiveSummaryFa: 'تحلیل بندهای قرارداد نشان‌دهنده ابهام در وجه التزام تاخیر است.',
        extractedFactsFa: ['مبلغ قرارداد یک میلیارد تومان است.'],
        timelineItems: [{ dateLabel: '۱۴۰۵/۰۲/۱۰', eventSummaryFa: 'موعد تحویل اولیه موضوع قرارداد' }],
        clauseRisks: [
          {
            clauseTitle: 'ماده ۷ - خسارت تاخیر',
            riskLevel: 'HIGH',
            analysisFa: 'سقف خسارت تعیین نشده و امکان اختلاف تفسیری دارد.',
          },
        ],
        inconsistenciesFa: ['مغایرت تاریخ ماده ۳ با پیوست شماره ۲.'],
        recommendedActionsFa: ['اصلاح تبصره ماده ۷ توسط وکیل.'],
        citations: [
          {
            sourceCategory: 'PRIVATE_FIRM',
            title: input.documentTitle,
            referenceNote: 'مستند به بند ۷ متن سند',
            verifiedStatus: 'GROUNDED_FIRM',
          },
        ],
        needsHumanReview: true,
        sanitizedSnippetsCount: 1,
      }),
      aiDraftRunner: async (input) => ({
        modelName: 'gemini-4-hydrogen',
        draftTitle: input.title,
        draftBodyFa:
          'ریاست محترم دادگاه عمومی حقوقی\nبا سلام و احترام، پیرو دادخواست مطروحه دفاعیات موکل به شرح زیر تقدیم می‌گردد...',
        citations: [
          {
            sourceCategory: 'OFFICIAL_LEGAL',
            title: 'ماده ۲۳۰ قانون مدنی',
            referenceNote: 'نیازمند تطبیق نهایی وکیل',
            verifiedStatus: 'UNVERIFIED_EXTERNAL',
          },
        ],
        riskCaveatsFa: ['نیازمند بررسی مستندات ابلاغی توسط وکیل مسئول پیش از امضا.'],
        changeSummaryFa: 'تولید نخستین نسخه لایحه دفاعیه',
        needsHumanReview: true,
        sanitizedSnippetsCount: 1,
      }),
    });

    const analysisRes = await request(app)
      .post('/api/v1/ai/analyze-document')
      .set('Authorization', 'Bearer valid')
      .send({
        firmId: 'firm_demo_1',
        documentTitle: 'قرارداد پیمانکاری نمونه',
        documentText: 'ماده ۱ موضوع قرارداد اجرای عملیات ساختمانی و ماده ۷ در خصوص خسارت تاخیر تادیه است.',
        focusMode: 'CLAUSE_RISK',
        enabledSources: ['PRIVATE_FIRM', 'OFFICIAL_LEGAL'],
        consentAcknowledged: true,
      });

    expect(analysisRes.status).toBe(200);
    expect(analysisRes.body.needsHumanReview).toBe(true);
    expect(analysisRes.body.clauseRisks[0].riskLevel).toBe('HIGH');

    const draftRes = await request(app)
      .post('/api/v1/ai/draft')
      .set('Authorization', 'Bearer valid')
      .send({
        firmId: 'firm_demo_1',
        title: 'لایحه دفاعیه مطالبه وجه التزام',
        documentType: 'DEFENSE_BRIEF',
        instructions: 'لایحه دفاعی بر اساس ماده ۲۳۰ قانون مدنی و تعدیل شرط نامتعارف تنظیم شود.',
        enabledSources: ['OFFICIAL_LEGAL'],
        consentAcknowledged: true,
      });

    expect(draftRes.status).toBe(200);
    expect(draftRes.body.needsHumanReview).toBe(true);
    expect(draftRes.body.modelName).toBe('gemini-4-hydrogen');
    expect(draftRes.body.requestedByUid).toBe('uid_lawyer_1');
  });

  it('returns 503 instead of synthetic fallbacks when GEMINI_API_KEY is absent', async () => {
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

      const resAnalysis = await request(app)
        .post('/api/v1/ai/analyze-document')
        .set('Authorization', 'Bearer valid')
        .send({
          firmId: 'firm_demo_1',
          documentTitle: 'قرارداد اجاره',
          documentText: 'ماده ۱ مدت اجاره یک سال شمسی تمام از تاریخ انعقاد قرارداد تعیین می‌گردد.',
          focusMode: 'FULL_AUDIT',
          enabledSources: ['OFFICIAL_LEGAL'],
          consentAcknowledged: true,
        });
      expect(resAnalysis.status).toBe(503);
      expect(resAnalysis.body.error.code).toBe('GEMINI_API_KEY_MISSING');

      const resDraft = await request(app)
        .post('/api/v1/ai/draft')
        .set('Authorization', 'Bearer valid')
        .send({
          firmId: 'firm_demo_1',
          title: 'اظهارنامه تخلیه',
          documentType: 'LEGAL_NOTICE',
          instructions: 'اظهارنامه رسمی خطاب به مستاجر بابت انقضای مدت اجاره تنظیم شود.',
          enabledSources: ['OFFICIAL_LEGAL'],
          consentAcknowledged: true,
        });
      expect(resDraft.status).toBe(503);
      expect(resDraft.body.error.code).toBe('GEMINI_API_KEY_MISSING');
    } finally {
      if (prevKey !== undefined) {
        process.env.GEMINI_API_KEY = prevKey;
      }
    }
  });
});
