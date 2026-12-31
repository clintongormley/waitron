import { currentLocale } from "@waitron/dashboard-kit";
import {
  addDay,
  conjunctionList,
  conjunctionListParts,
  formatDateRange,
  formatTimeRange,
  formatWeekday,
} from "@waitron/shared";
import type { LimitKind, LimitValues } from "../person-limits.js";
import { eu, limitWords } from "./i18n/limit-words.js";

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
  if (days.length === 7)
    return sentence && (limit.kind === "cannot" || limit.kind === "prefers_not")
      ? words.any
      : words.every;
  const first = days[0]!,
    last = days.at(-1)!;
  if (days.length >= 3 && (last || 7) - first === days.length - 1) {
    const name = (day: number) => formatWeekday(addDay("2023-01-01", day), locale, "long");
    return words.range(name(first), name(last));
  }
  const names = words.days.split(" ");
  const list = conjunctionList(
    days.map((d) => names[d]!),
    locale.startsWith("en") ? "en-GB" : locale,
  );
  return sentence && !(locale.startsWith("en") && limit.kind === "works_only")
    ? words.on + list
    : list;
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

export function limitSummary(limit: LimitValues) {
  return [limitSentence([limit]).replace(/\.$/, ""), dates(limit)].filter(Boolean).join(", ");
}

export function compareLimits(a: LimitValues, b: LimitValues) {
  const day = (l: LimitValues) => Math.min(...l.weekdays.map((d) => d || 7));
  return day(a) - day(b) || (a.startsAt ?? "").localeCompare(b.startsAt ?? "");
}

export function limitSentence(limits: readonly LimitValues[]): string {
  const locale = currentLocale();
  const words = limitWords(locale);
  const first = limits[0]!;
  const label = words[first.kind];
  const only = first.kind === "works_only";
  const timed = limits.some((l) => l.startsAt);
  if (
    only &&
    limits.length === 1 &&
    first.weekdays.length === 7 &&
    first.startsAt &&
    first.endsAt
  ) {
    const times = formatTimeRange(first.startsAt, first.endsAt);
    const hours = words === eu ? eu.only + times + eu.works : label + " " + times;
    return hours + ", " + words.every + ".";
  }
  const entries = [...limits].sort(compareLimits).map((l) => {
    const entry = when(l, true, false);
    return timed && !l.startsAt ? entry + ", " + words.allDay : entry;
  });
  const text = timed
    ? conjunctionListParts(entries, locale)
        .map(({ type, value }) =>
          type === "literal" && !value.startsWith(",") ? "," + value : value,
        )
        .join("")
    : conjunctionList(entries, locale);
  if (words === eu) {
    const phrase = text + (timed ? "," : "");
    return only
      ? eu.only + phrase + eu.works + "."
      : capital(phrase) + " " + label.toLowerCase() + ".";
  }
  return label + " " + text + ".";
}
