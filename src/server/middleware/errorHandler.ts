import type { NextFunction, Request, Response } from 'express';
import { FirestoreRestRepositoryError } from '../lib/firestoreRestClient.ts';
import type { TracedRequest } from './traceId.ts';

export class AppHttpError extends Error {
  public readonly statusCode: number;
  public readonly code: string;

  constructor(statusCode: number, code: string, message: string) {
    super(message);
    this.statusCode = statusCode;
    this.code = code;
  }
}

export function notFoundApiHandler(req: TracedRequest, res: Response): void {
  res.status(404).json({
    error: {
      code: 'ENDPOINT_NOT_FOUND',
      message: 'مسیر درخواستی در سامانه یافت نشد.',
      traceId: req.traceId ?? 'unknown',
    },
  });
}

export function errorHandler(
  err: unknown,
  req: TracedRequest,
  res: Response,
  _next: NextFunction,
): void {
  const traceId = req.traceId ?? 'unknown';

  if (err instanceof AppHttpError) {
    res.status(err.statusCode).json({
      error: {
        code: err.code,
        message: err.message,
        traceId,
      },
    });
    return;
  }

  if (err instanceof FirestoreRestRepositoryError) {
    res.status(err.httpStatus).json({
      error: {
        code: err.code,
        message: err.message,
        traceId,
      },
    });
    return;
  }

  const bodyParserType =
    typeof err === 'object' && err !== null && 'type' in err
      ? String((err as { type?: unknown }).type)
      : '';
  const errStatus =
    typeof err === 'object' && err !== null && 'status' in err
      ? Number((err as { status?: unknown }).status)
      : 0;

  if (bodyParserType === 'entity.too.large' || errStatus === 413) {
    res.status(413).json({
      error: {
        code: 'PAYLOAD_TOO_LARGE',
        message: 'حجم بدنه درخواست بیش از حد مجاز است.',
        traceId,
      },
    });
    return;
  }

  if (
    bodyParserType === 'entity.parse.failed' ||
    (err instanceof SyntaxError && errStatus === 400 && 'body' in err)
  ) {
    res.status(400).json({
      error: {
        code: 'INVALID_JSON_BODY',
        message: 'ساختار JSON بدنه درخواست معتبر نیست.',
        traceId,
      },
    });
    return;
  }

  console.error(`[${traceId}] Unhandled server error:`, err instanceof Error ? err.message : 'Unknown error');

  res.status(500).json({
    error: {
      code: 'INTERNAL_SERVER_ERROR',
      message: 'خطای داخلی سرور رخ داد. لطفاً دوباره تلاش کنید.',
      traceId,
    },
  });
}
