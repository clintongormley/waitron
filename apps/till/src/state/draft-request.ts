import { isNetworkFailure } from "../api/client.js";

/**
 * How long the till waits on a request it bounds, its automatic resends included, before cancelling
 * it. It is above the server watchdog's kill bound (`WATCHDOG_KILL_MS` plus
 * `STACK_CAPTURE_MS`, `packages/store/src/venue-liveness.ts`), so a server whose main thread had
 * stopped when the wait began is killed before the till gives up.
 */
export const TABLE_REQUEST_LIMIT_MS = 150_000;

export interface DraftReadBounds {
  /** Instead of a request's limit: the read and its waits for any save that is out, together. */
  limitMs?: number;
  /** Each wait for a save, alone: past it the read answers false with nothing sent. */
  waitLimitMs?: number;
  /** Ends the waits and the read early. */
  stop?: AbortSignal;
}

/** A signal that aborts after `ms`, or with `also`; `done` clears the timer. */
export function limited(ms: number, also?: AbortSignal): { signal: AbortSignal; done: () => void } {
  const own = new AbortController();
  const timer = setTimeout(() => own.abort(), ms);
  return {
    signal: also === undefined ? own.signal : AbortSignal.any([own.signal, also]),
    done: () => clearTimeout(timer),
  };
}

/** Settles when `signal` aborts, or after `ms` when given. */
export function pause(signal: AbortSignal, ms?: number): Promise<void> {
  return new Promise((resolve) => {
    if (signal.aborted) {
      resolve();
      return;
    }
    const timer = ms === undefined ? undefined : setTimeout(resolve, ms);
    signal.addEventListener(
      "abort",
      () => {
        clearTimeout(timer);
        resolve();
      },
      { once: true },
    );
  });
}

/** Resolves when `work` settles or `ms` passes, whichever is first. */
export async function settledWithin(work: Promise<unknown>, ms: number): Promise<void> {
  const limit = limited(ms);
  await Promise.race([work, pause(limit.signal)]);
  limit.done();
}

/** How many times a submission that got no answer is sent again under the same submission id,
 * within the wait its caller's signal bounds; the server answers a repeat as it answered the first
 * (D8). A send cut off by that signal is not sent again. */
export const SUBMIT_RETRIES = 2;

/** The wait before a submission that got no answer is sent again. */
export const SUBMIT_RETRY_PAUSE_MS = 500;

/** A request that got no answer is sent again unchanged after a pause, until `signal` ends the wait
 * or `live` turns false: the operator's session may have ended and the next person signed in.
 * `onUnanswered` is called after each attempt that got no answer, before the pause or the rethrow,
 * since only the last attempt's error is thrown and an earlier attempt may have been recorded. */
export async function resendUnanswered<T>(
  send: (signal: AbortSignal) => Promise<T>,
  signal: AbortSignal,
  live: () => boolean,
  onUnanswered?: () => void,
): Promise<T> {
  for (let attempt = 0; ; attempt += 1) {
    try {
      return await send(signal);
    } catch (error) {
      if (!isNetworkFailure(error)) throw error;
      onUnanswered?.();
      if (signal.aborted || attempt === SUBMIT_RETRIES) throw error;
      await pause(signal, SUBMIT_RETRY_PAUSE_MS);
      if (signal.aborted || !live()) throw error;
    }
  }
}
