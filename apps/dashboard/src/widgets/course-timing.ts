import type { Course, CourseTimingPatch } from "../api/kitchen-api.js";
import { t } from "../i18n/t.js";

const FIRE_NOW = "fire-now";
export const ANY_TIME = "any-time";
const OFF = "off";
const WARNING_MINUTES = [0, 5, 10, 15, 20, 30];

export function timingValue(course: Course): string {
  if (course.heldUntilFired) return String(course.warnMinutes ?? OFF);
  return course.fireAnyTime ? ANY_TIME : FIRE_NOW;
}

export function timingPatch(value: string): CourseTimingPatch {
  if (value === FIRE_NOW || value === ANY_TIME)
    return { heldUntilFired: false, fireAnyTime: value === ANY_TIME };
  return {
    heldUntilFired: true,
    fireAnyTime: false,
    warnMinutes: value === OFF ? null : Number(value),
  };
}

export function timingOptions(savedMinutes: number | null) {
  const minutes =
    savedMinutes !== null && !WARNING_MINUTES.includes(savedMinutes)
      ? [...WARNING_MINUTES, savedMinutes].sort((a, b) => a - b)
      : WARNING_MINUTES;
  const group = t("courses.hold_group");
  return [
    { value: ANY_TIME, label: t("courses.fire_any_time") },
    { value: FIRE_NOW, label: t("courses.fire_now") },
    ...minutes.map((n) => ({
      value: String(n),
      label:
        n === 0 ? t("courses.warn_at_once") : t("courses.warn_after").replace("{n}", String(n)),
      group,
    })),
    { value: OFF, label: t("courses.no_warning"), group },
  ];
}
