import { Router } from 'express';
import { aiAssistantRequestSchema } from '../../shared/ai/aiTypes.ts';
import {
  aiDocumentAnalysisRequestSchema,
  aiDraftGenerateRequestSchema,
} from '../../shared/ai/draftingTypes.ts';
import { hasPermission } from '../../shared/auth/roles.ts';
import {
  analyzeDocumentWithGemini,
  generateLegalDraftWithGemini,
  runLegalAssistantWithGemini,
  type LegalAssistantRunner,
  type LegalDocAnalysisRunner,
  type LegalDraftGeneratorRunner,
} from '../lib/gemini.ts';
import {
  createFirestoreRestAuthorizationStore,
  verifyAiFirmPolicyAndSources,
  verifyFirmAiDraftAccess,
  verifyFirmDocumentAccess,
  verifyFirmMatterAccess,
  type TrustedAuthorizationStore,
} from '../lib/serverAuthorization.ts';
import { type SessionRevocationStore } from '../lib/sessionRevocation.ts';
import {
  asyncRouteHandler,
  authorizeFirmRequest,
  type FirmAuthorizedRequest,
} from '../middleware/authorizeFirmOperation.ts';
import { AppHttpError } from '../middleware/errorHandler.ts';
import {
  createRequireFirebaseAuth,
  type TokenVerifier,
} from '../middleware/requireFirebaseAuth.ts';

export function createAiRouter(
  verifyToken?: TokenVerifier,
  aiAssistantRunner: LegalAssistantRunner = runLegalAssistantWithGemini,
  docAnalysisRunner: LegalDocAnalysisRunner = analyzeDocumentWithGemini,
  draftRunner: LegalDraftGeneratorRunner = generateLegalDraftWithGemini,
  revocationStore?: SessionRevocationStore,
  authorizationStore: TrustedAuthorizationStore = createFirestoreRestAuthorizationStore(),
): Router {
  const router = Router();
  const requireFirebaseAuth = createRequireFirebaseAuth(
    verifyToken,
    revocationStore,
    authorizationStore,
  );

  router.post(
    '/ai/assistant',
    requireFirebaseAuth,
    asyncRouteHandler<FirmAuthorizedRequest>(async (req, res) => {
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

      const authCtx = await authorizeFirmRequest({
        req,
        store: authorizationStore,
        firmId: parsed.data.firmId,
        requiredAnyPermissions: ['ai.assistant.use'],
        requireStaff: true,
      });

      await verifyAiFirmPolicyAndSources(authorizationStore, authCtx, parsed.data.enabledSources);

      if (parsed.data.matterId) {
        await verifyFirmMatterAccess(authorizationStore, authCtx, parsed.data.matterId);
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
          requestedByUid: authCtx.uid,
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
    }),
  );

  router.post(
    '/ai/analyze-document',
    requireFirebaseAuth,
    asyncRouteHandler<FirmAuthorizedRequest>(async (req, res) => {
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

      const authCtx = await authorizeFirmRequest({
        req,
        store: authorizationStore,
        firmId: parsed.data.firmId,
        requiredAnyPermissions: ['ai.assistant.use'],
        requireStaff: true,
      });

      await verifyAiFirmPolicyAndSources(authorizationStore, authCtx, parsed.data.enabledSources);

      if (parsed.data.docId) {
        if (!hasPermission(authCtx.roles, 'documents.read')) {
          throw new AppHttpError(
            403,
            'INSUFFICIENT_ROLE_PERMISSION',
            'نقش کاربری شما مجوز دسترسی به اسناد موسسه را ندارد.',
          );
        }
        await verifyFirmDocumentAccess(authorizationStore, authCtx, parsed.data.docId);
      }

      if (parsed.data.matterId) {
        await verifyFirmMatterAccess(authorizationStore, authCtx, parsed.data.matterId);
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
          requestedByUid: authCtx.uid,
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
    }),
  );

  router.post(
    '/ai/draft',
    requireFirebaseAuth,
    asyncRouteHandler<FirmAuthorizedRequest>(async (req, res) => {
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

      const authCtx = await authorizeFirmRequest({
        req,
        store: authorizationStore,
        firmId: parsed.data.firmId,
        requiredAnyPermissions: ['ai.assistant.use'],
        requireStaff: true,
      });

      await verifyAiFirmPolicyAndSources(authorizationStore, authCtx, parsed.data.enabledSources);

      if (parsed.data.draftId) {
        await verifyFirmAiDraftAccess(authorizationStore, authCtx, parsed.data.draftId);
      }
      if (parsed.data.matterId) {
        await verifyFirmMatterAccess(authorizationStore, authCtx, parsed.data.matterId);
      }
      if (parsed.data.linkedDocumentId) {
        await verifyFirmDocumentAccess(authorizationStore, authCtx, parsed.data.linkedDocumentId);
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
          requestedByUid: authCtx.uid,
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
    }),
  );

  return router;
}
