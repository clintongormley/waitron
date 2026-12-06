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
  const word = new Intl.RelativeTimeFormat(locale, { numeric: "auto" }).format(-daysAgo, "day");
  return `${word.charAt(0).toLocaleUpperCase(locale)}${word.slice(1)}`;
}

function recentDay(day: string, today: string, locale: string, time?: string): string {
  // Compare calendar days on a UTC timeline so an intervening clock change cannot skew the count.
  const daysAgo = (Date.parse(today) - Date.parse(day)) / msPerDay;
  if (daysAgo === 0 || daysAgo === 1) {
    const word = formatRelativeDay(daysAgo, locale);
    return time === undefined ? word : `${word} ${time}`;
  }
  const date = dateFormat(locale, {
    timeZone: "UTC",
    day: "numeric",
    month: "short",
    year: day.slice(0, 4) === today.slice(0, 4) ? undefined : "numeric",
  }).format(calendarDay(day));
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
  const formatter =
    timeZone === undefined ? new Intl.DateTimeFormat(locale, options) : dateFormat(locale, options);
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
  const { day, month, year } = dateParts(calendarDay(displayDay(value, timeZone)), locale, {
    timeZone: "UTC",
    day: "numeric",
    month: "short",
    year: "numeric",
  });
  return `${day} ${month} ${year}`;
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
  const { weekday, day, month, hour, minute } = dateParts(new Date(iso), locale, {
    timeZone,
    weekday: "short",
    day: "numeric",
    month: "short",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  });
  return `${weekday} ${day} ${month}, ${hour}:${minute}`;
}

export function formatBusinessDate(day: string, locale: string): string {
  const parts = dateParts(calendarDay(day), locale, {
    timeZone: "UTC",
    weekday: "short",
    day: "numeric",
    month: "short",
  });
  return `${parts.weekday} ${parts.day} ${parts.month}`;
}

export function formatCalendarDay(day: string, locale: string): string {
  return dateFormat(locale, { timeZone: "UTC", dateStyle: "medium" }).format(calendarDay(day));
}

export function formatDayAndMonth(day: string, locale: string): string {
  return dateFormat(locale, { timeZone: "UTC", day: "numeric", month: "short" }).format(
    calendarDay(day),
  );
}
