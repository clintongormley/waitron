import type { SetupApi } from "../api/client.js";

/** The waiting app's answer; its `confirmed` says whether it holds a confirmation the start has not refused. */
export function waitingForClock(error: unknown): { confirmed: boolean } | undefined {
  if (typeof error !== "object" || error === null || !("code" in error)) return undefined;
  if (error.code !== "server.waiting_for_clock") return undefined;
  const params =
    "params" in error ? (error.params as { confirmed?: unknown } | undefined) : undefined;
  return { confirmed: params?.confirmed === true };
}

/** The JSON the page of a box whose start failed answers (`recovery-surface.ts`). */
export function isRecoveryAnswer(answer: unknown): boolean {
  if (typeof answer !== "object" || answer === null) return false;
  const { failures, level } = answer as { failures?: unknown; level?: unknown };
  return typeof failures === "number" && typeof level === "string";
}

/**
 * A rejection that carries an HTTP status, or a body that would not parse, means something answered
 * at this address.
 */
export function boxAnswered(error: unknown): boolean {
  if (error instanceof SyntaxError) return true;
  return typeof error === "object" && error !== null && "status" in error;
}

export function isServerError(error: unknown): boolean {
  if (typeof error !== "object" || error === null || !("status" in error)) return false;
  return typeof error.status === "number" && error.status >= 500;
}

export type ClockAnswer = {
  result?: string;
  status?: string;
  deviceMs?: number;
  serverMs?: number;
};
export type ClockNote =
  | "done.clock.on_box"
  | "done.clock.set_refused"
  | "done.clock.key_refused"
  | "done.clock.unanswered";
/** No answer to show: the key was refused, the request failed, or the page dropped its clock work. */
export type ClockMiss = "key_refused" | "failed" | "gone";

/**
 * This device's time against a fresh challenge. Confirm and set act on the box, so they are sent
 * without a `signal`: abandoning one would leave its outcome unknown.
 */
export async function askClock(
  api: SetupApi,
  route: "compare" | "confirm" | "set",
  key: string | undefined,
  current: () => boolean,
  signal?: AbortSignal,
): Promise<ClockAnswer | ClockMiss> {
  try {
    const { id } = await api.restoreClock<{ id: string }>("challenge", { key }, signal);
    if (!current()) return "gone";
    const body = { key, challengeId: id, instantMs: Date.now() };
    const answer = await api.restoreClock<ClockAnswer>(route, body, signal);
    return current() ? answer : "gone";
  } catch (error) {
    if (!current()) return "gone";
    const refused =
      typeof error === "object" && error !== null && "status" in error && error.status === 403;
    return refused ? "key_refused" : "failed";
  }
}
