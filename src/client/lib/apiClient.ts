export class ClientApiTimeoutError extends Error {
  public readonly timeoutMs: number;

  constructor(timeoutMs: number, message?: string) {
    super(
      message ?? 'پاسخ سرویس در مهلت مجاز دریافت نشد. لطفاً اتصال شبکه را بررسی کرده و دوباره تلاش کنید.',
    );
    this.name = 'ClientApiTimeoutError';
    this.timeoutMs = timeoutMs;
  }
}

export interface FetchApiTimeoutOptions {
  timeoutMs?: number;
  maxGetRetries?: number;
  baseDelayMs?: number;
  retryOnGetOnly?: boolean;
}

const DEFAULT_API_TIMEOUT_MS = 30_000;

function computeClientJitterBackoffMs(attempt: number, baseMs: number): number {
  if (baseMs <= 0) return 0;
  const exp = Math.min(2_000, baseMs * Math.pow(2, attempt));
  return Math.max(1, Math.round(exp * (0.5 + Math.random() * 0.5)));
}

function isRetryableHttpStatus(status: number): boolean {
  return status === 429 || status >= 500;
}

export async function fetchApiWithTimeout(
  fetchImpl: typeof fetch,
  input: RequestInfo | URL,
  init: RequestInit = {},
  options: FetchApiTimeoutOptions = {},
): Promise<Response> {
  const method = (init.method ?? 'GET').trim().toUpperCase();
  const isGet = method === 'GET' || method === 'HEAD';
  const allowGetRetry = (options.retryOnGetOnly ?? true) && isGet;
  const maxRetries = allowGetRetry ? Math.max(0, options.maxGetRetries ?? 1) : 0;
  const timeoutMs = Math.max(50, options.timeoutMs ?? DEFAULT_API_TIMEOUT_MS);
  const baseDelayMs = Math.max(0, options.baseDelayMs ?? 120);

  let lastError: unknown;

  for (let attempt = 0; attempt <= maxRetries; attempt += 1) {
    const controller = new AbortController();
    const externalSignal = init.signal;
    let timedOut = false;

    const onExternalAbort = () => {
      controller.abort();
    };
    if (externalSignal) {
      if (externalSignal.aborted) {
        controller.abort();
      } else {
        externalSignal.addEventListener('abort', onExternalAbort, { once: true });
      }
    }

    const timer = setTimeout(() => {
      timedOut = true;
      controller.abort();
    }, timeoutMs);

    try {
      const response = await fetchImpl(input, {
        ...init,
        signal: controller.signal,
      });

      if (allowGetRetry && attempt < maxRetries && isRetryableHttpStatus(response.status)) {
        await response.body?.cancel?.().catch(() => {});
        await new Promise((resolve) =>
          setTimeout(resolve, computeClientJitterBackoffMs(attempt, baseDelayMs)),
        );
        continue;
      }

      return response;
    } catch (error) {
      if (externalSignal?.aborted) {
        throw error;
      }
      const mappedError = timedOut ? new ClientApiTimeoutError(timeoutMs) : error;
      lastError = mappedError;

      if (allowGetRetry && attempt < maxRetries) {
        await new Promise((resolve) =>
          setTimeout(resolve, computeClientJitterBackoffMs(attempt, baseDelayMs)),
        );
        continue;
      }
      throw mappedError;
    } finally {
      clearTimeout(timer);
      if (externalSignal) {
        externalSignal.removeEventListener('abort', onExternalAbort);
      }
    }
  }

  throw lastError instanceof Error ? lastError : new ClientApiTimeoutError(timeoutMs);
}
