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
  work: Promise<T> | ((signal: AbortSignal) => Promise<T>),
  ms: number,
): Promise<T | undefined> {
  const limit = limited(ms);
  try {
    const answer = typeof work === "function" ? work(limit.signal) : work;
    return await Promise.race([answer, pause(limit.signal).then(() => undefined)]);
  } finally {
    limit.done();
  }
}
