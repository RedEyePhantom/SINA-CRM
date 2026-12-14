import crypto from 'node:crypto';
import type { NextFunction, Response } from 'express';
import type { TracedRequest } from './traceId.ts';

export interface ApiRateLimitOptions {
  windowMs?: number;
  maxRequests?: number;
  skipPathPrefixes?: string[];
}

interface RateBucket {
  timestamps: number[];
}

export function createApiRateLimiter(options: ApiRateLimitOptions = {}) {
  const windowMs = options.windowMs ?? 60_000;
  const maxRequests =
    options.maxRequests ??
    Math.max(0, Number(process.env.RATE_LIMIT_MAX_PER_MINUTE ?? 120) || 120);
  const skipPathPrefixes = options.skipPathPrefixes ?? [
    '/health',
    '/api/v1/health',
  ];
  const buckets = new Map<string, RateBucket>();

  return (req: TracedRequest, res: Response, next: NextFunction): void => {
    if (maxRequests <= 0) {
      next();
      return;
    }

    const reqPath = req.path || '';
    if (skipPathPrefixes.some((prefix) => reqPath === prefix || reqPath.startsWith(`${prefix}/`))) {
      next();
      return;
    }

    const authHeader = req.headers.authorization?.trim();
    const tokenKey =
      authHeader && authHeader.startsWith('Bearer ') && authHeader.length > 10
        ? `tok:${crypto.createHash('sha256').update(authHeader.slice(7).trim()).digest('hex').slice(0, 16)}`
        : null;
    const key = tokenKey ?? `ip:${req.ip || 'unknown'}`;

    const now = Date.now();
    const cutoff = now - windowMs;
    const bucket = buckets.get(key) ?? { timestamps: [] };
    bucket.timestamps = bucket.timestamps.filter((ts) => ts > cutoff);

    if (bucket.timestamps.length >= maxRequests) {
      const oldest = bucket.timestamps[0] ?? now;
      const retryAfterSec = Math.max(1, Math.ceil((oldest + windowMs - now) / 1000));
      res.setHeader('Retry-After', String(retryAfterSec));
      res.status(429).json({
        error: {
          code: 'RATE_LIMIT_EXCEEDED',
          message: 'تعداد درخواست‌های ارسالی بیش از حد مجاز است. لطفاً کمی بعد دوباره تلاش کنید.',
          traceId: req.traceId ?? 'unknown',
        },
      });
      return;
    }

    bucket.timestamps.push(now);
    buckets.set(key, bucket);

    if (buckets.size > 5_000) {
      for (const [bucketKey, entry] of buckets.entries()) {
        if (entry.timestamps.every((ts) => ts <= cutoff)) {
          buckets.delete(bucketKey);
        }
      }
      while (buckets.size > 5_000) {
        const oldestKey = buckets.keys().next().value;
        if (oldestKey === undefined) break;
        buckets.delete(oldestKey);
      }
    }

    next();
  };
}
