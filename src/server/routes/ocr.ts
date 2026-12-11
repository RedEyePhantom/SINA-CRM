import express, { Router } from 'express';
import { ocrExtractRequestSchema } from '../../shared/documents/documentTypes.ts';
import {
  classifyGeminiRouteError,
  extractDocumentOcrWithGemini,
  type OcrExtractor,
} from '../lib/gemini.ts';
import {
  createFirestoreRestAuthorizationStore,
  verifyFirmDocumentAccess,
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

export function createOcrRouter(
  verifyToken?: TokenVerifier,
  ocrExtractor: OcrExtractor = extractDocumentOcrWithGemini,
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
    '/ocr/extract',
    requireFirebaseAuth,
    express.json({ limit: '8mb' }),
    asyncRouteHandler<FirmAuthorizedRequest>(async (req, res) => {
      const parsed = ocrExtractRequestSchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({
          error: {
            code: 'INVALID_OCR_PAYLOAD',
            message: parsed.error.issues[0]?.message ?? 'ورودی درخواست استخراج متن نامعتبر است.',
            traceId: req.traceId ?? 'unknown',
          },
        });
        return;
      }

      const authCtx = await authorizeFirmRequest({
        req,
        store: authorizationStore,
        firmId: parsed.data.firmId,
        requiredAnyPermissions: ['documents.ocr.run'],
        requireStaff: true,
      });

      if (parsed.data.docId) {
        await verifyFirmDocumentAccess(authorizationStore, authCtx, parsed.data.docId);
      }

      try {
        const result = await ocrExtractor({
          fileName: parsed.data.fileName,
          mimeType: parsed.data.mimeType,
          base64Data: parsed.data.base64Data,
          docTitle: parsed.data.docTitle,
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
          'OCR_EXTRACTION_FAILED',
          'خطا در برقراری ارتباط با سرویس استخراج متن اسناد.',
        );
        if (!mapped.isMissingKey) {
          console.error(
            `[${traceId}] OCR extraction error (${mapped.code}):`,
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
