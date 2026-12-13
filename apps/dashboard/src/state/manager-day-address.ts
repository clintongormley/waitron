import { isCalendarDate } from "@waitron/shared";
import { codeMessage } from "../i18n/codes.js";
import { t } from "../i18n/t.js";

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

export function dayReadRefusal(code: string, { keepForRetry = false } = {}): string | undefined {
  if (!keepForRetry || code === "attendance.invalid" || code === "authorization.not_permitted")
    return codeMessage(code);
  return undefined;
}
