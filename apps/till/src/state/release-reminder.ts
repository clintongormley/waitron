import type { ReleaseReminder } from "../api/kitchen-api.js";
import { currentLocale, t } from "../i18n/t.js";
import type { StringKey } from "../i18n/strings.js";

export function fireWarningWords(
  reminder: ReleaseReminder | null | undefined,
  fallback: StringKey = "floor.fire_due",
): string {
  const course = reminder?.courseName;
  if (course === undefined) return t(fallback);
  const locale = currentLocale();
  const second = course.charAt(1);
  const phraseName =
    second !== second.toLocaleLowerCase(locale)
      ? course
      : course.charAt(0).toLocaleLowerCase(locale) + course.slice(1);
  return t("floor.fire_named").replace("{course}", () => phraseName);
}

export function fireWarningAge(dueAt: number, now: number): string {
  return t("floor.job_minutes").replace("{m}", String(Math.floor((now - dueAt) / 60_000)));
}

export function nextFireWarningChange(dueAt: number, now: number): number {
  return dueAt > now ? dueAt : now + 60_000 - ((now - dueAt) % 60_000);
}

/** The longest delay `setTimeout` holds: 2^31 − 1 ms, about 24.8 days. */
const LONGEST_TIMER_MS = 2 ** 31 - 1;

/** When a release reminder falls due, in epoch milliseconds; never, while it has no readable time. */
export function reminderDueAt(reminder: ReleaseReminder | null | undefined): number {
  const dueAt = Date.parse(reminder?.dueAt ?? "");
  return Number.isNaN(dueAt) ? Number.POSITIVE_INFINITY : dueAt;
}

/** The minutes left until `dueAt`, rounded up, so the last minute reads 1. For `dueAt > now` only. */
export function minutesToFire(dueAt: number, now: number): number {
  return Math.ceil((dueAt - now) / 60_000);
}

/** The moment `minutesToFire` next changes: `dueAt` itself in the last minute. */
export function nextCountdownChange(dueAt: number, now: number): number {
  return dueAt - (minutesToFire(dueAt, now) - 1) * 60_000;
}

/**
 * The delay to hand `setTimeout` for a timer due at `dueAt`, capped at the longest it holds: a longer
 * delay overflows the browser's timer, which then fires at once.
 */
export function delayUntil(dueAt: number): number {
  return Math.min(dueAt - Date.now(), LONGEST_TIMER_MS);
}
