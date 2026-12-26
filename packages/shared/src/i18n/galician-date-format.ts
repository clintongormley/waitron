const months = {
  short: [
    "xan.",
    "feb.",
    "mar.",
    "abr.",
    "maio",
    "xuño",
    "xul.",
    "ago.",
    "set.",
    "out.",
    "nov.",
    "dec.",
  ],
  long: [
    "xaneiro",
    "febreiro",
    "marzo",
    "abril",
    "maio",
    "xuño",
    "xullo",
    "agosto",
    "setembro",
    "outubro",
    "novembro",
    "decembro",
  ],
};
const weekdays = {
  narrow: ["D", "L", "M", "M", "X", "V", "S"],
  short: ["dom.", "luns", "mar.", "mér.", "xov.", "ven.", "sáb."],
  long: ["domingo", "luns", "martes", "mércores", "xoves", "venres", "sábado"],
};

const patterns = {
  day: "{day}",
  weekday: "{weekday}",
  month: "{month}",
  monthAndYear: "{month} de {year}",
  shortDate: "{day} de {month}",
  shortDateWithYear: "{day} de {month} de {year}",
  businessDate: "{weekday}, {day} de {month}",
  spokenDate: "{weekday}, {day} de {month}",
  spokenDateWithYear: "{weekday}, {day} de {month} de {year}",
};

const basque = {
  months: {
    short: [
      "urt.",
      "ots.",
      "mar.",
      "api.",
      "mai.",
      "eka.",
      "uzt.",
      "abu.",
      "ira.",
      "urr.",
      "aza.",
      "abe.",
    ],
    long: [
      "urtarrila",
      "otsaila",
      "martxoa",
      "apirila",
      "maiatza",
      "ekaina",
      "uztaila",
      "abuztua",
      "iraila",
      "urria",
      "azaroa",
      "abendua",
    ],
  },
  weekdays: {
    narrow: ["I", "A", "A", "A", "O", "O", "L"],
    short: ["ig.", "al.", "ar.", "az.", "og.", "or.", "lr."],
    long: ["igandea", "astelehena", "asteartea", "asteazkena", "osteguna", "ostirala", "larunbata"],
  },
  patterns: {
    ...patterns,
    monthAndYear: "{year}(e)ko {month}",
    shortDate: "{month} {day}(a)",
    shortDateWithYear: "{year} {month} {day}(a)",
    // formatBusinessDate takes the fields separately to keep the shared weekday-first order.
    businessDate: "{month} {day}(a), {weekday}",
    spokenDate: "{month}ren {day}(a), {weekday}",
    spokenDateWithYear: "{year}(e)ko {month}ren {day}(a), {weekday}",
  },
};
const galician = { months, weekdays, patterns };
export type CalendarPattern = keyof typeof patterns;
type DatePart = Intl.DateTimeFormatPart;
export type DateFormatter = Pick<Intl.DateTimeFormat, "format" | "formatToParts"> & {
  formatRangeToParts(from: Date, to: Date): DatePart[];
};

type DateField = "weekday" | "day" | "month" | "year";
function isDateField(token: string): token is DateField {
  return token === "weekday" || token === "day" || token === "month" || token === "year";
}

function dateParts(
  data: typeof galician,
  pattern: string,
  date: Date,
  monthStyle: keyof typeof months,
  weekdayStyle: keyof typeof weekdays,
): DatePart[] {
  if (Number.isNaN(date.getTime())) throw new RangeError("Invalid time value");
  const fields: Record<DateField, string> = {
    weekday: data.weekdays[weekdayStyle][date.getUTCDay()]!,
    day: String(date.getUTCDate()),
    month: data.months[monthStyle][date.getUTCMonth()]!,
    year: String(date.getUTCFullYear()),
  };
  return pattern
    .split(/[{}]/)
    .filter(Boolean)
    .map((token) =>
      isDateField(token)
        ? { type: token, value: fields[token] }
        : { type: "literal", value: token },
    );
}

function rangeParts(
  data: typeof galician,
  from: Date,
  to: Date,
  pattern: CalendarPattern,
): DatePart[] {
  const sameYear = from.getUTCFullYear() === to.getUTCFullYear();
  const sameMonth = sameYear && from.getUTCMonth() === to.getUTCMonth();
  const short = data.patterns.shortDate;
  const full =
    data !== basque
      ? data.patterns.shortDateWithYear
      : pattern === "shortDate"
        ? short
        : "{year}(e)ko {month} {day}(a)";
  const basqueStart = pattern === "shortDate" ? "{month} {day}" : "{year}(e)ko {month} {day}";
  const [start, end] =
    data === basque
      ? [sameMonth ? basqueStart : full, sameMonth ? "{day}" : sameYear ? short : full]
      : [sameMonth ? "{day}" : sameYear ? short : full, full];
  return [
    ...dateParts(data, start, from, "short", "short"),
    { type: "literal", value: sameMonth ? "–" : "\u2009–\u2009" },
    ...dateParts(data, end, to, "short", "short"),
  ];
}

export function fallbackDateFormat(
  language: "eu" | "gl",
  pattern: CalendarPattern,
  {
    weekday = "long",
    month = "long",
  }: {
    weekday?: keyof typeof weekdays;
    month?: keyof typeof months;
  },
): DateFormatter {
  const data = language === "eu" ? basque : galician;
  // All named calendar patterns receive days already projected into the display zone.
  const formatToParts = (value?: Date | number) =>
    dateParts(data, data.patterns[pattern], new Date(value ?? Date.now()), month, weekday);
  return {
    formatToParts,
    format: (value) =>
      formatToParts(value)
        .map(({ value }) => value)
        .join(""),
    formatRangeToParts: (from, to) => rangeParts(data, from, to, pattern),
  };
}
