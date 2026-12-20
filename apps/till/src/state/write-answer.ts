import { isNetworkFailure } from "../api/client.js";
import { limited, pause } from "./draft-sync.js";

/** The box answered with a refusal, so nothing was saved. No answer, or `server.internal`, may
 * follow a write the box made. */
export function definitelyRefused(error: unknown): boolean {
  const code = (error as { code?: unknown } | null | undefined)?.code;
  return !isNetworkFailure(error) && typeof code === "string" && code !== "server.internal";
}

/** `work`'s answer, or undefined once `ms` pass without one. */
export async function withinLimit<T>(
  work: (signal: AbortSignal) => Promise<T>,
  ms: number,
  stop?: AbortSignal,
): Promise<T | undefined> {
  const limit = limited(ms, stop);
  try {
    return await Promise.race([work(limit.signal), pause(limit.signal).then(() => undefined)]);
  } finally {
    limit.done();
  }
}
