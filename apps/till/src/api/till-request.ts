export const READ_LIMIT_MS = 25_000;

// A table read can deliberately wait through a box restart. A cancellation signal alone
// says nothing about whether the caller has set a deadline.
const timed = new WeakSet<AbortSignal>();

export function limited(ms: number, also?: AbortSignal): { signal: AbortSignal; done: () => void } {
  const own = new AbortController();
  const timer = setTimeout(() => own.abort(), ms);
  const signal = also === undefined ? own.signal : AbortSignal.any([own.signal, also]);
  timed.add(signal);
  return {
    signal,
    done() {
      timed.delete(signal);
      clearTimeout(timer);
    },
  };
}

export function readLimit(signal?: AbortSignal) {
  return signal && timed.has(signal) ? undefined : limited(READ_LIMIT_MS, signal);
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
  options?: { headers?: Record<string, string>; namesPerson?: boolean },
) => Promise<T>;
