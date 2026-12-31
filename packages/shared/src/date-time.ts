import {
  fallbackDateFormat,
  type DateFormatter,
  type CalendarPattern,
} from "./i18n/galician-date-format.js";
import { fallbackLanguage } from "./galician-format.js";
import { formatRelativeTime } from "./i18n/relative-time-format.js";

const formatters = new Map<string, DateFormatter>();
const msPerDay = 86_400_000;
const localDayListeners = new Set<() => void>();
let localDayTimer: ReturnType<typeof setTimeout> | undefined;
let localDay: string | undefined;

function refreshLocalDay(): void {
  const now = new Date();
  const previous = localDay;
  localDay = now.toDateString();
  const midnight = new Date(now);
  midnight.setHours(24, 0, 0, 0);
  clearTimeout(localDayTimer);
  localDayTimer = setTimeout(refreshLocalDay, midnight.getTime() - now.getTime());
  if (previous !== undefined && previous !== localDay) {
    for (const listener of localDayListeners) listener();
  }
}

export function subscribeLocalDay(listener: () => void): () => void {
  localDayListeners.add(listener);
  if (localDayTimer === undefined) {
    document.addEventListener("visibilitychange", refreshLocalDay);
    refreshLocalDay();
  }
  return () => {
    localDayListeners.delete(listener);
    if (localDayListeners.size !== 0) return;
    document.removeEventListener("visibilitychange", refreshLocalDay);
    clearTimeout(localDayTimer);
    localDayTimer = undefined;
    localDay = undefined;
  };
}

function dateFormat(
  locale: string,
  options: Intl.DateTimeFormatOptions,
  pattern?: CalendarPattern,
): DateFormatter {
  const key = `${locale} ${pattern ?? ""} ${JSON.stringify(options)}`;
  let formatter = formatters.get(key);
  if (formatter === undefined) {
    const fallback = fallbackLanguage(locale, Intl.DateTimeFormat);
    if (fallback) {
      formatter =
        pattern === undefined
          ? new Intl.DateTimeFormat("es-ES", options)
          : fallbackDateFormat(fallback, pattern, {
              month: options.month === "short" ? "short" : "long",
              weekday: options.weekday,
            });
    } else {
      formatter = new Intl.DateTimeFormat(locale, options);
    }
    formatters.set(key, formatter);
  }
  return formatter;
}

function displayLocale(locale: string): string {
  switch (locale.toLowerCase()) {
    case "en":
    case "en-us":
      return "en-GB";
    case "es":
      return "es-ES";
    default:
      return locale;
  }
}

function shortMonthPart({ type, value }: Intl.DateTimeFormatPart, locale: string): string {
  if (type !== "month") return value;
  if (locale === "en-GB" && value === "Sept") return "Sep";
  if (locale === "es-ES" && value === "sept") return "sep";
  return value;
}

function shortCalendarPart(
  part: Intl.DateTimeFormatPart,
  locale: string,
  omittedLiteral?: string,
): string {
  return part.type === "literal" && part.value === omittedLiteral
    ? " "
    : shortMonthPart(part, locale);
}

function capitalise(value: string, locale: string): string {
  return value.charAt(0).toLocaleUpperCase(locale) + value.slice(1);
}

function shortCalendarDate(day: string, locale: string, withYear: boolean): string {
  const language = displayLocale(locale);
  const baseLanguage = new Intl.Locale(language).language;
  const omittedLiteral =
    baseLanguage === "ca" ? " del " : baseLanguage === "gl" ? " de " : undefined;
  return dateFormat(
    language,
    {
      timeZone: "UTC",
      day: "numeric",
      month: "short",
      year: withYear ? "numeric" : undefined,
    },
    withYear ? "shortDateWithYear" : "shortDate",
  )
    .formatToParts(calendarDay(day))
    .map((part) => shortCalendarPart(part, language, omittedLiteral))
    .join("");
}

function calendarMinute(
  at: Date,
  timeZone: string | undefined,
  seconds = false,
): { day: string; time: string } {
  if (timeZone === undefined) {
    // Date reads the current local zone. Intl formatters capture it when they are created.
    const pad = (value: number, width = 2) => String(value).padStart(width, "0");
    return {
      day: `${pad(at.getFullYear(), 4)}-${pad(at.getMonth() + 1)}-${pad(at.getDate())}`,
      time: `${pad(at.getHours())}:${pad(at.getMinutes())}${seconds ? `:${pad(at.getSeconds())}` : ""}`,
    };
  }
  const { year, month, day, hour, minute, second } = Object.fromEntries(
    dateFormat("en-US", {
      timeZone,
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      hourCycle: "h23",
      second: seconds ? "2-digit" : undefined,
    })
      .formatToParts(at)
      .map(({ type, value }) => [type, value]),
  );
  return {
    day: `${year!.padStart(4, "0")}-${month}-${day}`,
    time: `${hour}:${minute}${second === undefined ? "" : `:${second}`}`,
  };
}

type DateDisplay = { now?: Date; timeZone?: string };

export function formatRelativeDay(daysAgo: 0 | 1, locale: string): string {
  const language = displayLocale(locale);
  const word = formatRelativeTime(-daysAgo, "day", language, "auto");
  return capitalise(word, language);
}

function recentDay(day: string, today: string, locale: string, time?: string): string {
  // Compare calendar days on a UTC timeline so an intervening clock change cannot skew the count.
  const daysAgo = (Date.parse(today) - Date.parse(day)) / msPerDay;
  if (daysAgo === 0 || daysAgo === 1) {
    const word = formatRelativeDay(daysAgo, locale);
    return time === undefined ? word : `${word} ${time}`;
  }
  const date = shortCalendarDate(day, locale, day.slice(0, 4) !== today.slice(0, 4));
  return time === undefined ? date : `${date} ${time}`;
}

export function formatRecentMinute(
  instant: string | number | Date,
  locale: string,
  { now = new Date(), timeZone }: DateDisplay = {},
): string {
  const { day, time } = calendarMinute(new Date(instant), timeZone);
  return recentDay(day, calendarMinute(now, timeZone).day, locale, time);
}

/** A moment to come by its weekday, with the year only when it is a year or more away. */
export function formatUpcomingMinute(
  at: string | number | Date,
  locale: string,
  { now = new Date(), timeZone }: DateDisplay = {},
): string {
  const { day, time } = calendarMinute(new Date(at), timeZone);
  return `${formatUpcomingDay(day, locale, { now, timeZone })} ${time}`;
}

/** {@link formatUpcomingMinute}'s day alone, from a `YYYY-MM-DD` day. */
export function formatUpcomingDay(
  day: string,
  locale: string,
  { now = new Date(), timeZone }: DateDisplay = {},
): string {
  const today = calendarMinute(now, timeZone).day;
  if (day === today) return formatRelativeDay(0, locale);
  const nextYear = `${Number(today.slice(0, 4)) + 1}${today.slice(4)}`;
  return day < nextYear ? formatBusinessDate(day, locale) : formatWeekdayDate(day, locale);
}

/** A `YYYY-MM-DD` day with its short weekday and its year. */
export function formatWeekdayDate(day: string, locale: string): string {
  return `${formatWeekday(day, locale, "short")} ${formatAbsoluteDate(day, locale)}`;
}

export function formatRecentDate(
  value: string | number | Date,
  locale: string,
  { now = new Date(), timeZone }: DateDisplay = {},
): string {
  return recentDay(displayDay(value, timeZone), calendarMinute(now, timeZone).day, locale);
}

export function calendarDateKey(instant: string | number | Date, timeZone?: string): string {
  return calendarMinute(new Date(instant), timeZone).day;
}

export function formatClockTime(
  instant: string | number | Date,
  timeZone?: string,
  locale?: string,
): string {
  const at = new Date(instant);
  if (locale === undefined) return calendarMinute(at, timeZone).time;
  const options = { hour: "2-digit", minute: "2-digit", hourCycle: "h23", timeZone } as const;
  const language = displayLocale(locale);
  const formatter =
    timeZone === undefined
      ? new Intl.DateTimeFormat(
          fallbackLanguage(language, Intl.DateTimeFormat) ? "es-ES" : language,
          options,
        )
      : dateFormat(language, options);
  return formatter.format(at);
}

export const TIME_RANGE_SEPARATOR = "–";

export function formatTimeRange(start: string, end: string): string {
  return `${start}${TIME_RANGE_SEPARATOR}${end}`;
}

export function browserTimeZone(): string {
  return new Intl.DateTimeFormat().resolvedOptions().timeZone;
}

export function formatAbsoluteDate(
  value: string | Date,
  locale: string,
  timeZone?: string,
): string {
  return shortCalendarDate(displayDay(value, timeZone), locale, true);
}

export function formatAbsoluteTime(
  instant: string | number | Date,
  locale: string,
  { timeZone, seconds = false }: { timeZone?: string; seconds?: boolean } = {},
): string {
  const { day, time } = calendarMinute(new Date(instant), timeZone, seconds);
  return `${formatAbsoluteDate(day, locale)} ${time}`;
}

export function formatZoneName(
  instant: number | Date,
  locale: string,
  timeZone: string,
  timeZoneName: "short" | "longGeneric" = "short",
): string {
  const name = dateParts(new Date(instant), locale, { timeZone, timeZoneName }).timeZoneName!;
  if (timeZoneName === "longGeneric" && fallbackLanguage(locale, Intl.DateTimeFormat) === "eu") {
    if (timeZone === "Europe/Madrid") return "Europako erdialdeko ordua";
    if (timeZone === "Atlantic/Canary") return "Europako mendebaldeko ordua";
  }
  if (timeZoneName === "longGeneric" && /^gl\b/i.test(locale)) {
    return name.replace(
      /Europa (Central|Occidental)$/u,
      (_, region: string) => `Europa ${region.toLowerCase()}`,
    );
  }
  // Intl starts Catalan long names with a capital, but they are also written inside sentences.
  return timeZoneName === "longGeneric" && /^ca\b/.test(locale)
    ? name.replace(/^\p{Lu}(?=\p{Ll})/u, (letter) => letter.toLowerCase())
    : name;
}

export function formatNumericMinute(
  instant: Date,
  locale: string,
  timeZone = browserTimeZone(),
): string {
  if (fallbackLanguage(locale, Intl.DateTimeFormat) === "eu") {
    const { day, time } = calendarMinute(instant, timeZone);
    return day.replaceAll("-", "/") + " " + time;
  }
  const day = dateFormat(locale, { timeZone, day: "2-digit", month: "2-digit", year: "numeric" });
  const time = dateFormat(locale, {
    timeZone,
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  });
  return `${day.format(instant)} ${time.format(instant)}`;
}

export function formatLogTimestamp(
  instant: string,
  locale: string,
  { now = new Date(), timeZone }: DateDisplay = {},
): string {
  const at = new Date(instant);
  const { day, time } = calendarMinute(at, timeZone);
  const today = calendarMinute(now, timeZone).day;
  const clock = `${time}:${String(at.getSeconds()).padStart(2, "0")}`;
  return day === today ? clock : `${recentDay(day, today, locale)} ${clock}`;
}

function displayDay(value: string | number | Date, timeZone: string | undefined): string {
  // Only an instant needs to be projected into the display zone.
  return typeof value === "string" && /^\d{4}-\d{2}-\d{2}$/.test(value)
    ? value
    : calendarMinute(new Date(value), timeZone).day;
}

function calendarDay(day: string): Date {
  // Use UTC for both reading and formatting a calendar date.
  return new Date(`${day}T00:00:00.000Z`);
}

function dateParts(
  at: Date,
  locale: string,
  options: Intl.DateTimeFormatOptions,
  pattern?: CalendarPattern,
) {
  return Object.fromEntries(
    dateFormat(locale, options, pattern)
      .formatToParts(at)
      .map(({ type, value }) => [type, value]),
  );
}

type WeekdayStyle = "narrow" | "short" | "long";

export function formatWeekday(day: string | Date, locale: string, style: WeekdayStyle): string {
  return dateFormat(displayLocale(locale), { timeZone: "UTC", weekday: style }, "weekday").format(
    typeof day === "string" ? calendarDay(day) : day,
  );
}

export function formatDayNumber(day: string, locale: string): string {
  return dateFormat(displayLocale(locale), { timeZone: "UTC", day: "numeric" }, "day").format(
    calendarDay(day),
  );
}

export function formatMonthName(
  month: number,
  locale: string,
  style: "long" | "short" = "long",
): string {
  const language = displayLocale(locale);
  const day = Date.UTC(2000, month - 1, 1);
  const value = dateFormat(language, { timeZone: "UTC", month: style }, "month").format(day);
  return style === "short" ? shortMonthPart({ type: "month", value }, language) : value;
}

function spokenDateFormatter(locale: string, withYear: boolean): DateFormatter {
  return dateFormat(
    displayLocale(locale),
    {
      timeZone: "UTC",
      weekday: "long",
      day: "numeric",
      month: "long",
      year: withYear ? "numeric" : undefined,
    },
    withYear ? "spokenDateWithYear" : "spokenDate",
  );
}

export function formatSpokenDate(day: string, locale: string): string {
  return spokenDateFormatter(locale, true).format(calendarDay(day));
}

/** The spoken label around the day number that the grid already draws. */
export function formatCalendarCellParts(day: string, locale: string, withYear = true) {
  const parts = spokenDateFormatter(locale, withYear).formatToParts(calendarDay(day));
  const split = parts.findIndex(({ type }) => type === "day");
  return {
    before: parts
      .slice(0, split)
      .map(({ value }) => value)
      .join(""),
    after: parts
      .slice(split + 1)
      .map(({ value }) => value)
      .join(""),
  };
}

export function formatChangeoverMoment(iso: string, timeZone: string, locale: string): string {
  const { day, time } = calendarMinute(new Date(iso), timeZone);
  return `${formatBusinessDate(day, locale)}, ${time}`;
}

export function formatBusinessDate(day: string, locale: string): string {
  const language = displayLocale(locale);
  const {
    weekday,
    day: dayNumber,
    month,
  } = dateParts(
    calendarDay(day),
    language,
    {
      timeZone: "UTC",
      weekday: "short",
      day: "numeric",
      month: "short",
    },
    "businessDate",
  );
  return `${weekday} ${dayNumber} ${shortMonthPart({ type: "month", value: month! }, language)}`;
}

export function formatDayAndMonth(day: string, locale: string): string {
  return shortCalendarDate(day, locale, false);
}

/** An inclusive range. Keep each date together so a heading can wrap only between dates. */
export function formatDateRange(from: string, to: string, locale: string, withYear = true): string {
  if (from === to)
    return shortCalendarDate(displayDay(from, undefined), locale, withYear).replace(
      /\s/g,
      "\u00a0",
    );
  const language = displayLocale(locale);
  const omittedLiteral = new Intl.Locale(language).language === "gl" ? " de " : undefined;
  return dateFormat(
    language,
    { timeZone: "UTC", day: "numeric", month: "short", year: withYear ? "numeric" : undefined },
    withYear ? "shortDateWithYear" : "shortDate",
  )
    .formatRangeToParts(calendarDay(from), calendarDay(to))
    .map((part) => shortCalendarPart(part, language, omittedLiteral))
    .join("")
    .replace(/\s/g, "\u00a0")
    .replace("–\u00a0", "– ");
}

export function formatMonthInSentence(month: string, locale: string): string {
  return dateFormat(
    displayLocale(locale),
    {
      timeZone: "UTC",
      month: "long",
      year: "numeric",
    },
    "monthAndYear",
  ).format(calendarDay(`${month}-01`));
}

export function formatMonthTitle(month: string, locale: string): string {
  return capitalise(formatMonthInSentence(month, locale), displayLocale(locale));
}

export function keepTimesTogether(line: string) {
  return line.replaceAll(/(\d\d:\d\d–)(?=\d\d:\d\d)/g, "$1\u2060");
}
