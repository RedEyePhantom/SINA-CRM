import crypto from 'node:crypto';
import type { NextFunction, Request, Response } from 'express';

export interface TracedRequest extends Request {
  traceId?: string;
}

export function traceIdMiddleware(req: TracedRequest, res: Response, next: NextFunction): void {
  const incoming = req.header('x-trace-id');
  const traceId = incoming && /^[a-zA-Z0-9_-]{8,64}$/.test(incoming)
    ? incoming
    : `req_${crypto.randomUUID().replace(/-/g, '').slice(0, 16)}`;

  req.traceId = traceId;
  res.setHeader('X-Trace-Id', traceId);
  next();
}
