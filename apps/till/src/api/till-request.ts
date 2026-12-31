export const READ_LIMIT_MS = 25_000;

/**
 * How long the till waits on a request it bounds, its automatic resends included, before cancelling
 * it. It is above the server watchdog's kill bound (`WATCHDOG_KILL_MS` plus
 * `STACK_CAPTURE_MS`, `packages/store/src/venue-liveness.ts`), so a server whose main thread had
 * stopped when the wait began is killed before the till gives up.
 */
export const TABLE_REQUEST_LIMIT_MS = 150_000;

// A table read can deliberately wait through a box restart. A cancellation signal alone
// says nothing about whether the caller has set a deadline.
const timed = new WeakSet<AbortSignal>();

// AbortSignal.any forwards the winning reason through nested deadlines.
const expired = new WeakSet<DOMException>();

export function requestExpired(signal: AbortSignal): boolean {
  return (
    signal.reason instanceof DOMException &&
    (signal.reason.name === "TimeoutError" || expired.has(signal.reason))
  );
}

export function limited(ms: number, also?: AbortSignal): { signal: AbortSignal; done: () => void } {
  const own = new AbortController();
  const signal = also === undefined ? own.signal : AbortSignal.any([own.signal, also]);
  const timer = setTimeout(() => {
    if (!signal.aborted) {
      const reason = new DOMException("The operation was aborted.", "AbortError");
      expired.add(reason);
      own.abort(reason);
    }
  }, ms);
  timed.add(signal);
  return {
    signal,
    done() {
      timed.delete(signal);
      clearTimeout(timer);
    },
  };
}

export function requestLimit(signal?: AbortSignal, ms = READ_LIMIT_MS) {
  return signal && timed.has(signal) ? undefined : limited(ms, signal);
}

/** Pass the signal from `limited(ms, stop)` directly to keep a longer deadline.
 * Wrapping it in another signal loses the deadline marker. */
export interface ReadOptions {
  signal?: AbortSignal;
}
export type TillRequest = <T>(
  path: string,
  method: string,
  body?: unknown,
  signal?: AbortSignal,
  options?: RequestOptions,
) => Promise<T>;

export interface RequestOptions {
  headers?: Record<string, string>;
  namesPerson?: boolean;
  limitMs?: number;
}

export function requestInit(method: string, body: unknown): RequestInit {
  return body === undefined
    ? { method, credentials: "include" }
    : {
        method,
        credentials: "include",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(body),
      };
}
