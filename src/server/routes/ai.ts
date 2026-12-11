import { Router } from 'express';
import { aiAssistantRequestSchema } from '../../shared/ai/aiTypes.ts';
import {
  aiDocumentAnalysisRequestSchema,
  aiDraftGenerateRequestSchema,
} from '../../shared/ai/draftingTypes.ts';
import { hasPermission } from '../../shared/auth/roles.ts';
import {
  analyzeDocumentWithGemini,
  classifyGeminiRouteError,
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

async function runSequentialPriorityParallelChecks(checks: readonly Promise<unknown>[]): Promise<void> {
  const results = await Promise.allSettled(checks);
  for (const res of results) {
    if (res.status === 'rejected') {
      throw res.reason;
    }
  }
}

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

      await runSequentialPriorityParallelChecks([
        verifyAiFirmPolicyAndSources(authorizationStore, authCtx, parsed.data.enabledSources),
        ...(parsed.data.matterId
          ? [verifyFirmMatterAccess(authorizationStore, authCtx, parsed.data.matterId)]
          : []),
      ]);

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
        const mapped = classifyGeminiRouteError(
          err,
          'AI_ASSISTANT_FAILED',
          'خطا در برقراری ارتباط با سرویس دستیار هوشمند حقوقی.',
        );
        if (!mapped.isMissingKey) {
          console.error(
            `[${traceId}] AI assistant error (${mapped.code}):`,
            err instanceof Error ? err.message : 'Unknown error',
          );
        }

        res.status(mapped.httpStatus).json({
          error: {
            code: mapped.code,
            message: mapped.message,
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

      if (parsed.data.docId && !hasPermission(authCtx.roles, 'documents.read')) {
        throw new AppHttpError(
          403,
          'INSUFFICIENT_ROLE_PERMISSION',
          'نقش کاربری شما مجوز دسترسی به اسناد موسسه را ندارد.',
        );
      }

      await runSequentialPriorityParallelChecks([
        verifyAiFirmPolicyAndSources(authorizationStore, authCtx, parsed.data.enabledSources),
        ...(parsed.data.docId
          ? [verifyFirmDocumentAccess(authorizationStore, authCtx, parsed.data.docId)]
          : []),
        ...(parsed.data.matterId
          ? [verifyFirmMatterAccess(authorizationStore, authCtx, parsed.data.matterId)]
          : []),
      ]);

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
        const mapped = classifyGeminiRouteError(
          err,
          'AI_DOCUMENT_ANALYSIS_FAILED',
          'خطا در تحلیل هوشمند متن سند حقوقی.',
        );
        if (!mapped.isMissingKey) {
          console.error(
            `[${traceId}] AI document analysis error (${mapped.code}):`,
            err instanceof Error ? err.message : 'Unknown error',
          );
        }

        res.status(mapped.httpStatus).json({
          error: {
            code: mapped.code,
            message: mapped.message,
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

      await runSequentialPriorityParallelChecks([
        verifyAiFirmPolicyAndSources(authorizationStore, authCtx, parsed.data.enabledSources),
        ...(parsed.data.draftId
          ? [verifyFirmAiDraftAccess(authorizationStore, authCtx, parsed.data.draftId)]
          : []),
        ...(parsed.data.matterId
          ? [verifyFirmMatterAccess(authorizationStore, authCtx, parsed.data.matterId)]
          : []),
        ...(parsed.data.linkedDocumentId
          ? [verifyFirmDocumentAccess(authorizationStore, authCtx, parsed.data.linkedDocumentId)]
          : []),
      ]);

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
        const mapped = classifyGeminiRouteError(
          err,
          'AI_DRAFT_GENERATION_FAILED',
          'خطا در تولید پیش‌نویس حقوقی توسط سرویس هوش مصنوعی.',
        );
        if (!mapped.isMissingKey) {
          console.error(
            `[${traceId}] AI draft generation error (${mapped.code}):`,
            err instanceof Error ? err.message : 'Unknown error',
          );
        }

        res.status(mapped.httpStatus).json({
          error: {
            code: mapped.code,
            message: mapped.message,
            traceId,
          },
        });
      }
    }),
  );

  return router;
}
