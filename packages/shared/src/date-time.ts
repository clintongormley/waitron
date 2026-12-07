const formatters = new Map<string, Intl.DateTimeFormat>();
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

function dateFormat(locale: string, options: Intl.DateTimeFormatOptions): Intl.DateTimeFormat {
  const key = `${locale} ${JSON.stringify(options)}`;
  let formatter = formatters.get(key);
  if (formatter === undefined) {
    formatter = new Intl.DateTimeFormat(locale, options);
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

function shortCalendarDate(day: string, locale: string, withYear: boolean): string {
  const language = displayLocale(locale);
  return dateFormat(language, {
    timeZone: "UTC",
    day: "numeric",
    month: "short",
    year: withYear ? "numeric" : undefined,
  })
    .formatToParts(calendarDay(day))
    .map((part) => shortMonthPart(part, language))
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
  const word = new Intl.RelativeTimeFormat(language, { numeric: "auto" }).format(-daysAgo, "day");
  return word.charAt(0).toLocaleUpperCase(language) + word.slice(1);
}

function recentDay(day: string, today: string, locale: string, time?: string): string {
  // Compare calendar days on a UTC timeline so an intervening clock change cannot skew the count.
  const daysAgo = (Date.parse(today) - Date.parse(day)) / msPerDay;
  if (daysAgo === 0 || daysAgo === 1) {
    const word = formatRelativeDay(daysAgo, locale);
    return time === undefined ? word : `${word} ${time}`;
  }
  const date = shortCalendarDate(day, locale, day.slice(0, 4) !== today.slice(0, 4));
  if (time === undefined) return date;
  const separator = new Intl.Locale(locale).language === "ca" ? ", " : " ";
  return `${date}${separator}${time}`;
}

export function formatRecentMinute(
  instant: string | number | Date,
  locale: string,
  { now = new Date(), timeZone }: DateDisplay = {},
): string {
  const { day, time } = calendarMinute(new Date(instant), timeZone);
  return recentDay(day, calendarMinute(now, timeZone).day, locale, time);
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
      ? new Intl.DateTimeFormat(language, options)
      : dateFormat(language, options);
  return formatter.format(at);
}

export function browserTimeZone(): string {
  return new Intl.DateTimeFormat().resolvedOptions().timeZone;
}

export function formatAbsoluteDate(
  value: string | Date,
  locale: string,
  timeZone?: string,
): string {
  const language = displayLocale(locale);
  const { day, month, year } = dateParts(calendarDay(displayDay(value, timeZone)), language, {
    timeZone: "UTC",
    day: "numeric",
    month: "short",
    year: "numeric",
  });
  return `${day} ${shortMonthPart({ type: "month", value: month! }, language)} ${year}`;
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
  return dateParts(new Date(instant), locale, { timeZone, timeZoneName }).timeZoneName!;
}

export function formatNumericMinute(instant: Date, locale: string): string {
  const timeZone = browserTimeZone();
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

function dateParts(at: Date, locale: string, options: Intl.DateTimeFormatOptions) {
  return Object.fromEntries(
    dateFormat(locale, options)
      .formatToParts(at)
      .map(({ type, value }) => [type, value]),
  );
}

export function calendarDateFormatter(
  locale: string,
  options: Intl.DateTimeFormatOptions,
): Intl.DateTimeFormat {
  return dateFormat(locale, { ...options, timeZone: "UTC" });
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
  } = dateParts(calendarDay(day), language, {
    timeZone: "UTC",
    weekday: "short",
    day: "numeric",
    month: "short",
  });
  return `${weekday} ${dayNumber} ${shortMonthPart({ type: "month", value: month! }, language)}`;
}

export function formatDayAndMonth(day: string, locale: string): string {
  return shortCalendarDate(day, locale, false);
}

/** An inclusive range. Keep each date together so a heading can wrap only between dates. */
export function formatDateRange(from: string, to: string, locale: string): string {
  if (from === to) return formatAbsoluteDate(from, locale).replace(/\s/g, "\u00a0");
  const language = displayLocale(locale);
  return dateFormat(language, { timeZone: "UTC", day: "numeric", month: "short", year: "numeric" })
    .formatRangeToParts(calendarDay(from), calendarDay(to))
    .map((part) => shortMonthPart(part, language))
    .join("")
    .replace(/\s/g, "\u00a0")
    .replace("–\u00a0", "– ");
}

export function formatMonthInSentence(month: string, locale: string): string {
  return dateFormat(displayLocale(locale), {
    timeZone: "UTC",
    month: "long",
    year: "numeric",
  }).format(calendarDay(`${month}-01`));
}

export function formatMonthTitle(month: string, locale: string): string {
  const title = formatMonthInSentence(month, locale);
  return title.charAt(0).toLocaleUpperCase(displayLocale(locale)) + title.slice(1);
}
