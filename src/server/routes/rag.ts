import { Router } from 'express';
import {
  ragEmbedRequestSchema,
  ragQueryEmbedRequestSchema,
} from '../../shared/rag/ragTypes.ts';
import {
  classifyGeminiRouteError,
  embedKnowledgeTextWithGemini,
  embedRagQueryWithGemini,
  type RagEmbedder,
  type RagQueryEmbedder,
} from '../lib/gemini.ts';
import {
  createFirestoreRestAuthorizationStore,
  verifyFirmKnowledgeSourceAccess,
  verifyFirmMatterAccess,
  type TrustedAuthorizationStore,
} from '../lib/serverAuthorization.ts';
import { type SessionRevocationStore } from '../lib/sessionRevocation.ts';
import {
  asyncRouteHandler,
  authorizeFirmRequest,
  type FirmAuthorizedRequest,
} from '../middleware/authorizeFirmOperation.ts';
import {
  createRequireFirebaseAuth,
  type TokenVerifier,
} from '../middleware/requireFirebaseAuth.ts';

export function createRagRouter(
  verifyToken?: TokenVerifier,
  ragEmbedder: RagEmbedder = embedKnowledgeTextWithGemini,
  ragQueryEmbedder: RagQueryEmbedder = embedRagQueryWithGemini,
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
    '/rag/embed',
    requireFirebaseAuth,
    asyncRouteHandler<FirmAuthorizedRequest>(async (req, res) => {
      const parsed = ragEmbedRequestSchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({
          error: {
            code: 'INVALID_RAG_EMBED_REQUEST',
            message: parsed.error.issues[0]?.message ?? 'ورودی درخواست نمایه‌سازی پایگاه دانش نامعتبر است.',
            traceId: req.traceId ?? 'unknown',
          },
        });
        return;
      }

      const authCtx = await authorizeFirmRequest({
        req,
        store: authorizationStore,
        firmId: parsed.data.firmId,
        requiredAnyPermissions: ['ai.knowledge.write'],
        requireStaff: true,
      });

      const secondaryChecks: Promise<unknown>[] = [];
      if (parsed.data.matterId) {
        secondaryChecks.push(verifyFirmMatterAccess(authorizationStore, authCtx, parsed.data.matterId));
      }
      if (parsed.data.sourceId) {
        secondaryChecks.push(
          verifyFirmKnowledgeSourceAccess(authorizationStore, authCtx, parsed.data.sourceId),
        );
      }
      if (secondaryChecks.length > 0) {
        const outcomes = await Promise.allSettled(secondaryChecks);
        for (const item of outcomes) {
          if (item.status === 'rejected') {
            throw item.reason;
          }
        }
      }

      try {
        const result = await ragEmbedder({
          title: parsed.data.title,
          rawText: parsed.data.rawText,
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
          'RAG_EMBED_FAILED',
          'خطا در تولید بردار معنایی قطعات پایگاه دانش.',
        );
        if (!mapped.isMissingKey) {
          console.error(
            `[${traceId}] RAG embed error (${mapped.code}):`,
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
    '/rag/query-embed',
    requireFirebaseAuth,
    asyncRouteHandler<FirmAuthorizedRequest>(async (req, res) => {
      const parsed = ragQueryEmbedRequestSchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({
          error: {
            code: 'INVALID_RAG_QUERY_REQUEST',
            message: parsed.error.issues[0]?.message ?? 'ورودی درخواست جستجوی معنایی نامعتبر است.',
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

      if (parsed.data.activeMatterId) {
        await verifyFirmMatterAccess(authorizationStore, authCtx, parsed.data.activeMatterId);
      }

      try {
        const result = await ragQueryEmbedder({
          queryText: parsed.data.queryText,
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
          'RAG_QUERY_EMBED_FAILED',
          'خطا در تولید بردار معنایی پرسش حقوقی.',
        );
        if (!mapped.isMissingKey) {
          console.error(
            `[${traceId}] RAG query embed error (${mapped.code}):`,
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
