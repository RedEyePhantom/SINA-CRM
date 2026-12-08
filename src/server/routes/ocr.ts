import express, { Router } from 'express';
import { ocrExtractRequestSchema } from '../../shared/documents/documentTypes.ts';
import {
  extractDocumentOcrWithGemini,
  type OcrExtractor,
} from '../lib/gemini.ts';
import {
  createRequireFirebaseAuth,
  type AuthenticatedRequest,
  type TokenVerifier,
} from '../middleware/requireFirebaseAuth.ts';

export function createOcrRouter(
  verifyToken?: TokenVerifier,
  ocrExtractor: OcrExtractor = extractDocumentOcrWithGemini,
): Router {
  const router = Router();
  const requireFirebaseAuth = createRequireFirebaseAuth(verifyToken);

  router.post(
    '/ocr/extract',
    requireFirebaseAuth,
    express.json({ limit: '8mb' }),
    async (req: AuthenticatedRequest, res) => {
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

      try {
        const result = await ocrExtractor({
          fileName: parsed.data.fileName,
          mimeType: parsed.data.mimeType,
          base64Data: parsed.data.base64Data,
          docTitle: parsed.data.docTitle,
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
            `[${traceId}] OCR extraction error:`,
            err instanceof Error ? err.message : 'Unknown error',
          );
        }

        res.status(isMissingKey ? 503 : 502).json({
          error: {
            code: isMissingKey ? 'GEMINI_API_KEY_MISSING' : 'OCR_EXTRACTION_FAILED',
            message: isMissingKey
              ? 'کلید سرویس هوش مصنوعی (GEMINI_API_KEY) در تنظیمات سرور تعریف نشده است.'
              : 'خطا در برقراری ارتباط با سرویس استخراج متن اسناد.',
            traceId,
          },
        });
      }
    },
  );

  return router;
}
