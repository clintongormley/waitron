import { currentLocale } from "@waitron/dashboard-kit";
import {
  addDay,
  conjunctionList,
  formatDateRange,
  formatTimeRange,
  formatWeekday,
} from "@waitron/shared";
import type { LimitKind, LimitValues } from "../person-limits.js";
import { limitWords } from "./i18n/limit-words.js";

export function limitKindText(kind: LimitKind): string {
  return limitWords(currentLocale())[kind];
}

function capital(text: string): string {
  return text.charAt(0).toUpperCase() + text.slice(1);
}

function weekdays(limit: LimitValues, sentence: boolean): string {
  const locale = currentLocale();
  const words = limitWords(locale);
  const days = [1, 2, 3, 4, 5, 6, 0].filter((d) => limit.weekdays.includes(d));
  if (days.length === 7) return words.every;
  const first = days[0]!,
    last = days.at(-1)!;
  if (days.length >= 3 && (last || 7) - first === days.length - 1) {
    const name = (day: number) => formatWeekday(addDay("2023-01-01", day), locale, "long");
    return words.range(name(first), name(last));
  }
  const names = words.days.split(" ");
  const list = conjunctionList(
    days.map((d) => names[d]!),
    locale === "en" ? "en-GB" : locale,
  );
  return sentence && !(locale === "en" && limit.kind === "works_only") ? words.on + list : list;
}

function dates({ fromDate, untilDate }: LimitValues): string {
  const locale = currentLocale();
  if (fromDate && untilDate) return formatDateRange(fromDate, untilDate, locale);
  const day = fromDate ?? untilDate;
  if (!day) return "";
  const side = fromDate ? "from" : "until";
  const prefix = limitWords(locale)[side];
  return prefix + formatDateRange(day, day, locale);
}

function when(limit: LimitValues, sentence: boolean, showDates: boolean): string {
  const days = weekdays(limit, sentence);
  const parts = [sentence ? days : capital(days)];
  if (limit.startsAt && limit.endsAt) parts.push(formatTimeRange(limit.startsAt, limit.endsAt));
  if (showDates) parts.push(dates(limit));
  return parts.filter(Boolean).join(", ");
}

export function limitWhenText(limit: LimitValues, options = { dates: true }): string {
  return when(limit, false, options.dates);
}

export function limitSentence(limits: readonly LimitValues[]): string {
  const locale = currentLocale();
  const label = limitKindText(limits[0]!.kind);
  const entries = limits.map((l) => when(l, true, false));
  const text =
    locale === "en" && entries.length === 2 && entries[0]!.includes(",")
      ? entries.join(", and ")
      : conjunctionList(entries, locale);
  if (locale.startsWith("eu")) return capital(text) + " " + label.toLowerCase() + ".";
  return label + " " + text + ".";
}
