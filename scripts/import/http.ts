import type { ImportRequestLog } from './proposal.ts';

const DEFAULT_MAX_ATTEMPTS = 3;
const HARD_MAX_ATTEMPTS = 5;
const DEFAULT_TIMEOUT_MS = 10_000;
const DEFAULT_MAX_ELAPSED_MS = 20_000;
const DEFAULT_MAX_RETRY_AFTER_MS = 15_000;
const BASE_BACKOFF_MS = 100;
const MAX_BACKOFF_MS = 2_000;

export interface RetryOptions {
  maxAttempts?: number;
  requestTimeoutMs?: number;
  timeoutMs?: number;
  maxElapsedMs?: number;
  maxRetryAfterMs?: number;
  fetchImpl?: typeof fetch;
  sleep?: (milliseconds: number) => Promise<void>;
  nowMs?: () => number;
  headers?: Record<string, string>;
}

export type JsonFetchResult =
  | { ok: true; value: unknown; requests: ImportRequestLog[] }
  | { ok: false; reason: string; requests: ImportRequestLog[]; status?: number };

export function normalizeMaxAttempts(value: number | undefined): number {
  if (value === undefined || !Number.isFinite(value)) return DEFAULT_MAX_ATTEMPTS;
  return Math.min(Math.max(Math.trunc(value), 1), HARD_MAX_ATTEMPTS);
}

function sleepDefault(milliseconds: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, milliseconds));
}

function backoffMs(attempt: number): number {
  return Math.min(BASE_BACKOFF_MS * 2 ** (attempt - 1), MAX_BACKOFF_MS);
}

export function parseRetryAfter(header: string | null, nowMs: number): number | null {
  if (!header) return null;
  const value = header.trim();
  if (value.length === 0) return null;
  if (/^\d+$/.test(value)) {
    const seconds = Number(value);
    if (!Number.isFinite(seconds)) return null;
    return Math.max(seconds * 1000, 0);
  }
  if (!/^[A-Za-z]{3}, \d{1,2} [A-Za-z]{3} \d{4} \d{2}:\d{2}:\d{2} GMT$/.test(value)) {
    return null;
  }
  const dateMs = Date.parse(value);
  if (!Number.isFinite(dateMs)) return null;
  return Math.max(dateMs - nowMs, 0);
}

function isAbortError(error: unknown): boolean {
  return (
    typeof error === 'object' &&
    error !== null &&
    'name' in error &&
    ((error as { name?: unknown }).name === 'AbortError' ||
      (error as { name?: unknown }).name === 'TimeoutError')
  );
}

/**
 * Fetch JSON with a bounded attempt count and overall time budget.
 * Authentication failures stop immediately; Retry-After is honored or bounded.
 */
export async function fetchJsonWithRetry(
  url: string,
  options: RetryOptions = {},
): Promise<JsonFetchResult> {
  const attempts = normalizeMaxAttempts(options.maxAttempts);
  const timeoutMs = options.requestTimeoutMs ?? options.timeoutMs ?? DEFAULT_TIMEOUT_MS;
  const maxElapsedMs = options.maxElapsedMs ?? DEFAULT_MAX_ELAPSED_MS;
  const maxRetryAfterMs = options.maxRetryAfterMs ?? DEFAULT_MAX_RETRY_AFTER_MS;
  const fetchImpl = options.fetchImpl ?? fetch;
  const sleep = options.sleep ?? sleepDefault;
  const nowMs = options.nowMs ?? Date.now;
  const startedAt = nowMs();
  const requests: ImportRequestLog[] = [];
  let lastReason = 'provider request failed';

  const remaining = (): number => maxElapsedMs - (nowMs() - startedAt);
  const canWait = (delay: number): boolean => delay <= remaining() && delay <= maxRetryAfterMs;

  async function handleTransportFailure(
    attempt: number,
    outcome: 'timeout' | 'network_error',
    reason: string,
    status?: number,
  ): Promise<'retry' | JsonFetchResult> {
    lastReason = reason;
    const delay = backoffMs(attempt);
    if (attempt < attempts && canWait(delay)) {
      requests.push({
        url,
        attempt,
        ...(status !== undefined ? { status } : {}),
        outcome,
        waitedMs: delay,
      });
      await sleep(delay);
      return 'retry';
    }
    requests.push({
      url,
      attempt,
      ...(status !== undefined ? { status } : {}),
      outcome,
    });
    return { ok: false, reason, requests };
  }

  for (let attempt = 1; attempt <= attempts; attempt += 1) {
    if (attempt > 1 && remaining() <= 0) {
      return { ok: false, reason: 'provider retry budget exhausted', requests };
    }
    const controller = new AbortController();
    let timeoutHandle: ReturnType<typeof setTimeout> | undefined;
    let timeoutHandleTriggered = false;
    const timeoutPromise = new Promise<never>((_, reject) => {
      timeoutHandle = setTimeout(() => {
        timeoutHandleTriggered = true;
        const error = new DOMException('Provider request timed out', 'TimeoutError');
        controller.abort(error);
        reject(error);
      }, timeoutMs);
    });
    const clearTimeoutHandle = (): void => {
      if (timeoutHandle !== undefined) {
        clearTimeout(timeoutHandle);
        timeoutHandle = undefined;
      }
    };
    let response: Response;
    try {
      response = await Promise.race([
        fetchImpl(url, {
          headers: { Accept: 'application/json', ...(options.headers ?? {}) },
          signal: controller.signal,
        }),
        timeoutPromise,
      ]);
    } catch (error) {
      clearTimeoutHandle();
      const timedOut = timeoutHandleTriggered || isAbortError(error);
      const failure = await handleTransportFailure(
        attempt,
        timedOut ? 'timeout' : 'network_error',
        timedOut ? 'provider request timed out' : 'provider request failed',
      );
      if (failure === 'retry') continue;
      return failure;
    }

    if (!response.ok) clearTimeoutHandle();

    if (response.status === 401 || response.status === 403) {
      requests.push({
        url,
        attempt,
        status: response.status,
        outcome: 'authentication_failed',
      });
      return {
        ok: false,
        reason: 'provider authentication failed',
        status: response.status,
        requests,
      };
    }

    if (response.status === 429) {
      lastReason = 'provider rate limit reached';
      const retryAfterMs = parseRetryAfter(response.headers.get('retry-after'), nowMs());
      const delay = retryAfterMs ?? backoffMs(attempt);
      if (attempt < attempts) {
        if (!canWait(delay)) {
          requests.push({
            url,
            attempt,
            status: 429,
            ...(retryAfterMs !== null ? { retryAfterMs } : {}),
            outcome: 'rate_limited',
          });
          return {
            ok: false,
            reason:
              retryAfterMs !== null && delay > maxRetryAfterMs
                ? 'provider retry delay exceeds configured budget'
                : 'provider retry budget exhausted',
            status: 429,
            requests,
          };
        }
        requests.push({
          url,
          attempt,
          status: 429,
          ...(retryAfterMs !== null ? { retryAfterMs } : {}),
          waitedMs: delay,
          outcome: 'retry',
        });
        await sleep(delay);
        continue;
      }
      requests.push({
        url,
        attempt,
        status: 429,
        ...(retryAfterMs !== null ? { retryAfterMs } : {}),
        outcome: 'rate_limited',
      });
      return { ok: false, reason: lastReason, status: 429, requests };
    }

    if (response.status >= 500 || response.status === 408) {
      lastReason = 'provider unavailable';
      const delay = backoffMs(attempt);
      if (attempt < attempts && canWait(delay)) {
        requests.push({
          url,
          attempt,
          status: response.status,
          waitedMs: delay,
          outcome: 'retry',
        });
        await sleep(delay);
        continue;
      }
      requests.push({
        url,
        attempt,
        status: response.status,
        outcome: 'http_error',
      });
      return {
        ok: false,
        reason: lastReason,
        status: response.status,
        requests,
      };
    }

    if (!response.ok) {
      requests.push({
        url,
        attempt,
        status: response.status,
        outcome: 'http_error',
      });
      return {
        ok: false,
        reason: `provider returned HTTP ${response.status}`,
        status: response.status,
        requests,
      };
    }

    try {
      const value: unknown = await Promise.race([response.json(), timeoutPromise]);
      clearTimeoutHandle();
      requests.push({ url, attempt, status: response.status, outcome: 'success' });
      return { ok: true, value, requests };
    } catch (error) {
      clearTimeoutHandle();
      const timedOut = timeoutHandleTriggered || isAbortError(error);
      if (timedOut) {
        const failure = await handleTransportFailure(
          attempt,
          'timeout',
          'provider request timed out',
          response.status,
        );
        if (failure === 'retry') continue;
        return failure;
      }
      requests.push({
        url,
        attempt,
        status: response.status,
        outcome: 'malformed_json',
      });
      return { ok: false, reason: 'provider returned malformed JSON', requests };
    }
  }

  return { ok: false, reason: lastReason, requests };
}
