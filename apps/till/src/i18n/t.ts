import { fill } from "@waitron/ui/src/i18n/bill-money-strings.js";
import { formatBoxTime } from "@waitron/ui/src/box-time-format.js";
import {
  FALLBACK_LOCALE,
  formatAbsoluteDate,
  formatClockTime,
  formatElapsedAgo,
  formatInvalidFieldsMessage,
  formatMoney,
  calendarDateKey,
  formatRecentMinute,
  staffCatalogueText,
  type RegionalStaffText,
} from "@waitron/shared";
import { formatDecimalInput } from "@waitron/ui";
import type { VatBreakdownEntry } from "../api/payments-api.js";
import { catalogues, en, type StringKey } from "./strings.js";

let locale: string = FALLBACK_LOCALE;

type LocaleListener = () => void;
const localeListeners = new Set<LocaleListener>();

/** Returns a disposer. */
export function subscribeLocale(listener: LocaleListener): () => void {
  localeListeners.add(listener);
  return () => localeListeners.delete(listener);
}

export function setLocale(l: string): void {
  locale = l;
  for (const listener of localeListeners) listener();
}

export function elapsedAgo(since: number, now: number): string {
  return formatElapsedAgo(since, now, locale);
}

/** A visit draws over a live board. Broadcasting a language change would replace that board. */
export function renderInLocale<T>(language: string | undefined, draw: () => T): T {
  const previous = locale;
  try {
    locale = language ?? previous;
    return draw();
  } finally {
    locale = previous;
  }
}

export function currentLocale(): string {
  return locale;
}

export function invalidFieldsMessage(count: number): string {
  return formatInvalidFieldsMessage(count, locale);
}

export function t(key: StringKey, l: string = locale): string {
  return staffCatalogueText(l, (tag) => catalogues[tag]?.[key]) ?? en[key];
}

export { fill };

export const elsewhereText = (amount: string, l = locale) =>
  fill(t("tender.refunded_elsewhere", l), { amount: formatMoney(amount, l) });

/** `message`, under the label of the `bill` it is about when it names one. */
export function refusedOnBill(bill: string | undefined, message: string): string {
  return bill === undefined ? message : fill(t("table.refused_on_bill"), { bill, message });
}

export function earlierCardDeclined(amount: string, difference?: string): string {
  const decline = fill(t("bill_pay.late_not_charged"), { amount });
  return difference
    ? decline + " " + fill(t("staff_notice.card.shortfall"), { difference })
    : decline;
}

/** `one` for a count of one, else `many` with its `{n}` filled in: the catalogues keep a singular as
 * a key of its own. */
export function countText(n: number, many: StringKey, one: StringKey): string {
  return n === 1 ? t(one) : t(many).replace("{n}", String(n));
}

/** `withName` with the person's name in its `{name}`, or `unnamed` when the server has no name for
 * them. */
export function named(name: string, withName: string, unnamed: string): string {
  return name === "" ? unnamed : withName.replace("{name}", () => name);
}

export function overLimitText(
  limit: string,
  key: StringKey = "sale.over_simplified_limit",
): string {
  return t(key).replace("{amount}", () => formatMoney(limit, locale));
}

/** A `clock.unusable` refusal's reading, when {@link clockUnusableText} can date it. */
export function clockReadingOf(refusal: {
  clockAt?: unknown;
  offsetMinutes?: unknown;
}): { clockAt: string; offsetMinutes: number } | undefined {
  const { clockAt, offsetMinutes } = refusal;
  return typeof clockAt === "string" &&
    Number.isFinite(Date.parse(clockAt)) &&
    typeof offsetMinutes === "number" &&
    Number.isFinite(offsetMinutes)
    ? { clockAt, offsetMinutes }
    : undefined;
}

/** Date the refusal at the box's offset because that is the date the payment record would carry. */
export function clockUnusableText(
  clockAt: string,
  offsetMinutes: number,
  checkTime = false,
): string {
  const date = formatAbsoluteDate(
    new Date(Date.parse(clockAt) + offsetMinutes * 60_000),
    locale,
    "UTC",
  );
  return t(checkTime ? "sale.clock_unusable_check" : "sale.clock_unusable").replace(
    "{date}",
    () => date,
  );
}

export function differentPeopleText(limit: string): string {
  return t("table.confirm_different_people").replace("{amount}", () => formatMoney(limit, locale));
}

/** A sentence about `item` and the device carrying it: `withPerson` naming who is signed in there,
 * or `withDevice` when nobody is. Each `{item}`, `{device}` and `{person}` is filled in one pass,
 * so a name containing one of them is written as it is. */
export function carriedText(
  item: string,
  holder: { deviceName: string; personName: string | null },
  withDevice: StringKey,
  withPerson: StringKey,
): string {
  const values: Record<string, string> = {
    item,
    device: holder.deviceName,
    person: holder.personName ?? "",
  };
  return t(holder.personName === null ? withDevice : withPerson).replace(
    /\{(item|device|person)\}/g,
    (_whole, key: string) => values[key]!,
  );
}

export function recentTime(at: string, timeZone?: string): string {
  const now = new Date();
  return calendarDateKey(at, timeZone) === calendarDateKey(now, timeZone)
    ? clockTime(Date.parse(at), timeZone)
    : formatRecentMinute(at, currentLocale(), { now, timeZone });
}

export function clockTime(at: Date | number, timeZone?: string): string {
  return formatClockTime(at, timeZone, locale);
}

/** The date and time of day of `at` in the till's own time zone, joined with a no-break space. */
export function clockDateTime(at: Date | number): string {
  return formatBoxTime(at, locale);
}

export function pickLocale(
  entry: { en: string; es: string } & RegionalStaffText,
  l: string = locale,
): string {
  const read = (tag: string) =>
    Object.hasOwn(entry, tag) ? (entry as Record<string, string>)[tag] : undefined;
  const dash = l.indexOf("-");
  const lang = dash === -1 || /[\r\n\u2028\u2029]/.test(l) ? l : l.slice(0, dash);
  return staffCatalogueText(l, read) ?? read(lang) ?? entry.en;
}

/** One VAT rate's base and tax, worded as the Pay window shows them. */
export function vatSplitText(split: VatBreakdownEntry): string {
  const locale = currentLocale();
  return t("invoice_correction.split")
    .replace("{rate}", () => formatDecimalInput(String(Number(split.rate)), locale))
    .replace("{base}", () => formatMoney(split.base, locale))
    .replace("{tax}", () => formatMoney(split.tax, locale));
}
