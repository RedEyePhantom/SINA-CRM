import { Router } from 'express';
import { aiAssistantRequestSchema } from '../../shared/ai/aiTypes.ts';
import {
  aiDocumentAnalysisRequestSchema,
  aiDraftGenerateRequestSchema,
} from '../../shared/ai/draftingTypes.ts';
import {
  analyzeDocumentWithGemini,
  generateLegalDraftWithGemini,
  runLegalAssistantWithGemini,
  type LegalAssistantRunner,
  type LegalDocAnalysisRunner,
  type LegalDraftGeneratorRunner,
} from '../lib/gemini.ts';
import {
  createRequireFirebaseAuth,
  type AuthenticatedRequest,
  type TokenVerifier,
} from '../middleware/requireFirebaseAuth.ts';

export function createAiRouter(
  verifyToken?: TokenVerifier,
  aiAssistantRunner: LegalAssistantRunner = runLegalAssistantWithGemini,
  docAnalysisRunner: LegalDocAnalysisRunner = analyzeDocumentWithGemini,
  draftRunner: LegalDraftGeneratorRunner = generateLegalDraftWithGemini,
): Router {
  const router = Router();
  const requireFirebaseAuth = createRequireFirebaseAuth(verifyToken);

  router.post('/ai/assistant', requireFirebaseAuth, async (req: AuthenticatedRequest, res) => {
    const parsed = aiAssistantRequestSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({
        error: {
          code: 'INVALID_AI_REQUEST',
          message: parsed.error.issues[0]?.message ?? 'ورودی درخواست دستیار هوشمند نامعتبر است.',
          traceId: req.traceId ?? 'unknown',
        },
      });
      return;
    }

    try {
      const result = await aiAssistantRunner({
        taskMode: parsed.data.taskMode,
        prompt: parsed.data.prompt,
        enabledSources: parsed.data.enabledSources,
        matterTitle: parsed.data.matterTitle,
        matterInternalRef: parsed.data.matterInternalRef,
        contextSnippets: parsed.data.contextSnippets,
      });

      res.json({
        ...result,
        requestedByUid: req.authUser?.uid ?? null,
        traceId: req.traceId ?? null,
      });
    } catch (err) {
      const traceId = req.traceId ?? 'unknown';
      const isMissingKey = (err as Error & { code?: string })?.code === 'GEMINI_API_KEY_MISSING';
      if (!isMissingKey) {
        console.error(
          `[${traceId}] AI assistant error:`,
          err instanceof Error ? err.message : 'Unknown error',
        );
      }

      res.status(isMissingKey ? 503 : 502).json({
        error: {
          code: isMissingKey ? 'GEMINI_API_KEY_MISSING' : 'AI_ASSISTANT_FAILED',
          message: isMissingKey
            ? 'کلید سرویس هوش مصنوعی (GEMINI_API_KEY) در تنظیمات سرور تعریف نشده است.'
            : 'خطا در برقراری ارتباط با سرویس دستیار هوشمند حقوقی.',
          traceId,
        },
      });
    }
  });

  router.post('/ai/analyze-document', requireFirebaseAuth, async (req: AuthenticatedRequest, res) => {
    const parsed = aiDocumentAnalysisRequestSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({
        error: {
          code: 'INVALID_DOCUMENT_ANALYSIS_REQUEST',
          message: parsed.error.issues[0]?.message ?? 'ورودی درخواست تحلیل عمیق سند نامعتبر است.',
          traceId: req.traceId ?? 'unknown',
        },
      });
      return;
    }

    try {
      const result = await docAnalysisRunner({
        documentTitle: parsed.data.documentTitle,
        documentText: parsed.data.documentText,
        focusMode: parsed.data.focusMode,
        enabledSources: parsed.data.enabledSources,
        matterTitle: parsed.data.matterTitle,
        matterInternalRef: parsed.data.matterInternalRef,
        contextSnippets: parsed.data.contextSnippets,
      });

      res.json({
        ...result,
        requestedByUid: req.authUser?.uid ?? null,
        traceId: req.traceId ?? null,
      });
    } catch (err) {
      const traceId = req.traceId ?? 'unknown';
      const isMissingKey = (err as Error & { code?: string })?.code === 'GEMINI_API_KEY_MISSING';
      if (!isMissingKey) {
        console.error(
          `[${traceId}] AI document analysis error:`,
          err instanceof Error ? err.message : 'Unknown error',
        );
      }

      res.status(isMissingKey ? 503 : 502).json({
        error: {
          code: isMissingKey ? 'GEMINI_API_KEY_MISSING' : 'AI_DOCUMENT_ANALYSIS_FAILED',
          message: isMissingKey
            ? 'کلید سرویس هوش مصنوعی (GEMINI_API_KEY) در تنظیمات سرور تعریف نشده است.'
            : 'خطا در تحلیل هوشمند متن سند حقوقی.',
          traceId,
        },
      });
    }
  });

  router.post('/ai/draft', requireFirebaseAuth, async (req: AuthenticatedRequest, res) => {
    const parsed = aiDraftGenerateRequestSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({
        error: {
          code: 'INVALID_DRAFT_REQUEST',
          message: parsed.error.issues[0]?.message ?? 'ورودی درخواست پیش‌نویس‌سازی حقوقی نامعتبر است.',
          traceId: req.traceId ?? 'unknown',
        },
      });
      return;
    }

    try {
      const result = await draftRunner({
        title: parsed.data.title,
        documentType: parsed.data.documentType,
        instructions: parsed.data.instructions,
        enabledSources: parsed.data.enabledSources,
        matterTitle: parsed.data.matterTitle,
        matterInternalRef: parsed.data.matterInternalRef,
        existingDraftContent: parsed.data.existingDraftContent,
        contextSnippets: parsed.data.contextSnippets,
      });

      res.json({
        ...result,
        requestedByUid: req.authUser?.uid ?? null,
        traceId: req.traceId ?? null,
      });
    } catch (err) {
      const traceId = req.traceId ?? 'unknown';
      const isMissingKey = (err as Error & { code?: string })?.code === 'GEMINI_API_KEY_MISSING';
      if (!isMissingKey) {
        console.error(
          `[${traceId}] AI draft generation error:`,
          err instanceof Error ? err.message : 'Unknown error',
        );
      }

      res.status(isMissingKey ? 503 : 502).json({
        error: {
          code: isMissingKey ? 'GEMINI_API_KEY_MISSING' : 'AI_DRAFT_GENERATION_FAILED',
          message: isMissingKey
            ? 'کلید سرویس هوش مصنوعی (GEMINI_API_KEY) در تنظیمات سرور تعریف نشده است.'
            : 'خطا در تولید پیش‌نویس حقوقی توسط سرویس هوش مصنوعی.',
          traceId,
        },
      });
    }
  });

  return router;
}

