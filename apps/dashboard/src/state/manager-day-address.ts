import type { CorrectionItem } from "@waitron/dashboard-modules";
import { canEdit, hoursText } from "@waitron/dashboard-modules/hours-ui";
import { isCalendarDate } from "@waitron/shared";
import { codeMessage } from "../i18n/codes.js";
import { currentLocale, t } from "../i18n/t.js";

export function dayAddressRefusal(
  personId: string | null,
  date: string | null,
  people: readonly { personId: string }[],
): string | undefined {
  if (!personId || !date || !isCalendarDate(date)) return t("attendance.day_address_invalid");
  if (!people.some((person) => person.personId === personId))
    return codeMessage("person.not_found");
  return undefined;
}

export function dayAddressRequest(
  items: readonly CorrectionItem[],
  requestId: string,
  editorId?: string,
): { item: CorrectionItem } | { refusal: "correction.not_pending" } {
  const item = items.find(({ id }) => id === requestId);
  return item && (editorId === undefined || canEdit(editorId, item))
    ? { item }
    : { refusal: "correction.not_pending" };
}

export function dayEditRefusal(personId: string | null, viewerId: string): string | undefined {
  if (personId === viewerId) return hoursText(currentLocale(), "hours.cannot_approve_own");
  return undefined;
}

export function dayReadRefusal(code: string, { keepForRetry = false } = {}): string | undefined {
  if (!keepForRetry || code === "attendance.invalid" || code === "authorization.not_permitted")
    return codeMessage(code);
  return undefined;
}
