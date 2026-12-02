const formatters = new Map<string, Intl.DateTimeFormat>();
const dayLabels = new Map<string, readonly [today: string, yesterday: string]>();
const msPerDay = 86_400_000;

function dateFormat(locale: string, options: Intl.DateTimeFormatOptions): Intl.DateTimeFormat {
  const key = `${locale} ${JSON.stringify(options)}`;
  let formatter = formatters.get(key);
  if (formatter === undefined) {
    formatter = new Intl.DateTimeFormat(locale, options);
    formatters.set(key, formatter);
  }
  return formatter;
}

function calendarMinute(at: Date, timeZone: string | undefined): { day: string; time: string } {
  if (timeZone === undefined) {
    // Date reads the current local zone. Intl formatters capture it when they are created.
    const pad = (value: number, width = 2) => String(value).padStart(width, "0");
    return {
      day: `${pad(at.getFullYear(), 4)}-${pad(at.getMonth() + 1)}-${pad(at.getDate())}`,
      time: `${pad(at.getHours())}:${pad(at.getMinutes())}`,
    };
  }
  const { year, month, day, hour, minute } = Object.fromEntries(
    dateFormat("en-US", {
      timeZone,
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      hourCycle: "h23",
    })
      .formatToParts(at)
      .map(({ type, value }) => [type, value]),
  );
  return { day: `${year!.padStart(4, "0")}-${month}-${day}`, time: `${hour}:${minute}` };
}

function relativeDayLabels(locale: string): readonly [string, string] {
  let labels = dayLabels.get(locale);
  if (labels === undefined) {
    const formatter = new Intl.RelativeTimeFormat(locale, { numeric: "auto" });
    const label = (day: number) =>
      formatter.format(day, "day").replace(/^./u, (first) => first.toLocaleUpperCase(locale));
    labels = [label(0), label(-1)];
    dayLabels.set(locale, labels);
  }
  return labels;
}

export function formatRecentMinute(
  instant: string | number | Date,
  locale: string,
  { now = new Date(), timeZone }: { now?: Date; timeZone?: string } = {},
): string {
  const date = calendarMinute(new Date(instant), timeZone);
  const today = calendarMinute(now, timeZone);
  // Compare calendar days on a UTC timeline so an intervening clock change cannot skew the count.
  const daysAgo = (Date.parse(today.day) - Date.parse(date.day)) / msPerDay;
  if (daysAgo === 0 || daysAgo === 1) return `${relativeDayLabels(locale)[daysAgo]} ${date.time}`;
  const day = dateFormat(locale, {
    timeZone: "UTC",
    day: "numeric",
    month: "short",
    year: date.day.slice(0, 4) === today.day.slice(0, 4) ? undefined : "numeric",
  }).format(calendarDay(date.day));
  return `${day} ${date.time}`;
}

function calendarDay(day: string): Date {
  // ISO dates without a time name the same day everywhere when read and formatted in UTC.
  return new Date(day);
}

export function formatBusinessDate(day: string, locale: string): string {
  const parts = Object.fromEntries(
    dateFormat(locale, { timeZone: "UTC", weekday: "short", day: "numeric", month: "short" })
      .formatToParts(calendarDay(day))
      .map(({ type, value }) => [type, value]),
  );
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
