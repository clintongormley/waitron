import { encodePathSegment, navigationGuardFor, type UrlStateController } from "@waitron/ui";
import { hoursDayAddress, hoursTimesEditor, clearedDayAddress } from "../navigation.js";
import type { CorrectionItem } from "@waitron/dashboard-modules";
import { canEdit, hoursText } from "@waitron/dashboard-modules/hours-ui";
import { isCalendarDate } from "@waitron/shared";
import { codeMessage } from "../i18n/codes.js";
import { currentLocale, t } from "../i18n/t.js";

export type HoursMessage =
  "approvals.withdrawn" | "approvals.day_approved" | "approvals.change_sent";
export type HoursDay = {
  periodStart?: string;
  personId: string;
  date: string;
  linked: boolean;
  fromEveryone: boolean;
  requestId: string | null;
  editing: boolean;
  saved?: boolean;
};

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

export function ownDayRefusal(personId: string | null, viewerId: string): string | undefined {
  if (personId === viewerId) return hoursText(currentLocale(), "hours.cannot_approve_own");
  return undefined;
}

export function dayReadRefusal(code: string, { keepForRetry = false } = {}): string | undefined {
  if (!keepForRetry || code === "attendance.invalid" || code === "authorization.not_permitted")
    return codeMessage(code);
  return undefined;
}

export function managerDayHref(url: UrlStateController) {
  const onHours = url.read("dashboard") === "hours";
  const period = onHours && url.read("period");
  const month = onHours && url.read("month");
  const prefix = period
    ? "/period/" + encodePathSegment(period)
    : month
      ? "/month/" + encodePathSegment(month)
      : "";
  const view = onHours && url.read("view") === "all" ? "/view/all" : "";
  return (id: string, date: string, request?: string | null, edit?: typeof hoursTimesEditor) =>
    hoursDayAddress("hours", id, date, request, edit).replace("/hours/", "/hours" + prefix + "/") +
    view;
}
export function clearManagerDay(
  address: UrlStateController,
  dayPerson: string | null = null,
  period = address.read("period"),
): void {
  const guard = navigationGuardFor(window);
  if (!guard) {
    void address.write({ ...clearedDayAddress, period, dayPerson }, true);
    return;
  }
  const url = new URL(guard.href);
  const month = address.read("month");
  const view = address.read("view");
  const pair = (key: string, value: string | null) =>
    value ? "/" + key + "/" + encodePathSegment(value) : "";
  url.pathname =
    "/hours" +
    pair("period", period) +
    pair("month", month) +
    pair("person", dayPerson) +
    pair("view", view);
  guard.rewrite(url);
}
