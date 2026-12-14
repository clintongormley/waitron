import { codeMessage, codeOf } from "../i18n/codes.js";
import type { StringKey } from "../i18n/strings.js";
import { t } from "../i18n/t.js";
import type { DashboardApi } from "../api/client.js";
import type { BoxHealth } from "../api/servers-api.js";
import { identityChangeBlocked, type PartRow } from "./box-status-rows.js";

/** The server's margin for an administrator's device agreeing with the box. */
const AGREE_WITHIN_MS = 60_000;

/** How far the box's time may be from the Clock row's, carried forward, when "The date and time
 * are right" is pressed: the row shows the box's time to the minute. */
export const STILL_SHOWN_WITHIN_MS = 60_000;

/** Refused sets a second press could only meet again, so the question goes. */
export const SET_ENDS_THE_QUESTION: ReadonlySet<string> = new Set([
  "same_machine",
  "not_stopped",
  "stale",
]);

/** LOCAL copy of `IDLE_TIMEOUT_MS` (`packages/identity/src/management-session.ts`): a step
 * past it either way ends the dashboard session that asked for it. */
export const SESSION_IDLE_MS = 30 * 60_000;

export interface ClockReading {
  boxAt: number;
  deviceAt: number;
  agrees: boolean;
}

/** Asks the box for its time, with the round trip's half as the reading's uncertainty. */
export async function readBoxTime(
  api: Pick<DashboardApi, "clockChallenge">,
): Promise<{ challengeId: string; reading: ClockReading }> {
  const sentAt = Date.now();
  const { challengeId, boxAt } = await api.clockChallenge();
  const halfMs = (Date.now() - sentAt) / 2;
  const deviceAt = sentAt + halfMs;
  const box = Date.parse(boxAt);
  // The box refuses a set within the same margin (`agrees`); a confirmation trusts this one.
  const agrees = Math.abs(deviceAt - box) + halfMs <= AGREE_WITHIN_MS;
  return { challengeId, reading: { boxAt: box, deviceAt, agrees } };
}

/** The reasons a refused set names that have their own sentence. */
const SET_REFUSALS = {
  same_machine: "box_status.clock.admin.set.refused.same_machine",
  not_stopped: "box_status.clock.admin.set.refused.not_stopped",
  synchronised: "box_status.clock.admin.set.refused.synchronised",
  stopped: "box_status.clock.admin.set.refused.stopped",
  stale: "box_status.clock.admin.set.refused.stale",
  host_unavailable: "box_status.clock.admin.set.refused.host_unavailable",
  target_invalid: "box_status.clock.admin.set.refused.target_invalid",
  pending_step: "box_status.clock.admin.set.refused.pending_step",
} as const satisfies Record<string, StringKey>;

const SET_FAILURES = {
  refused: "box_status.clock.admin.set.failed.refused",
  unverified: "box_status.clock.admin.set.failed.unverified",
} as const satisfies Record<string, StringKey>;

export function clockDoneWords(done: "set" | "set-sign-in" | "confirmed"): string {
  if (done === "confirmed") return t("box_status.clock.admin.confirmed");
  const set = t("box_status.clock.admin.set.done");
  return done === "set" ? set : `${set} ${t("box_status.clock.admin.set.sign_in_again")}`;
}

function reasonOf(error: unknown, code: string): string | null {
  if (codeOf(error) !== code) return null;
  const reason = (error as { params?: { reason?: unknown } } | null)?.params?.reason;
  return typeof reason === "string" ? reason : null;
}

export function setRefusalReason(error: unknown): string | null {
  return reasonOf(error, "clock.set_refused");
}

export function setRefusal(error: unknown): string {
  const code = codeOf(error);
  if (code === "clock.set_failed") {
    const failure = reasonOf(error, code);
    return failure !== null && Object.hasOwn(SET_FAILURES, failure)
      ? t(SET_FAILURES[failure as keyof typeof SET_FAILURES])
      : codeMessage(code);
  }
  if (code !== "clock.set_refused") return codeMessage(code);
  const reason = setRefusalReason(error);
  return reason !== null && Object.hasOwn(SET_REFUSALS, reason)
    ? t(SET_REFUSALS[reason as keyof typeof SET_REFUSALS])
    : codeMessage(code);
}

/** A waiting start's time as it stands, which the box refuses before 28-10-2024; a blocked row
 * does not show it. */
export function offersConfirm(health: BoxHealth, row: PartRow): boolean {
  return (
    health.clock.waiting !== undefined &&
    !clockUnusable(health) &&
    identityChangeBlocked(row.alerts) === undefined
  );
}

/** A clock before 28-10-2024. */
export function clockUnusable(health: BoxHealth): boolean {
  return health.notices.some((notice) => notice.code === "clock.unusable");
}
