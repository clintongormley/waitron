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

export type GalicianDatePattern = keyof typeof patterns;
type DatePart = Intl.DateTimeFormatPart;
export type DateFormatter = Pick<Intl.DateTimeFormat, "format" | "formatToParts"> & {
  formatRangeToParts(from: Date, to: Date): DatePart[];
};

type DateField = "weekday" | "day" | "month" | "year";
function isDateField(token: string): token is DateField {
  return token === "weekday" || token === "day" || token === "month" || token === "year";
}

function dateParts(
  tokens: readonly string[],
  date: Date,
  monthStyle: keyof typeof months,
  weekdayStyle: keyof typeof weekdays,
): DatePart[] {
  if (Number.isNaN(date.getTime())) throw new RangeError("Invalid time value");
  const fields: Record<DateField, string> = {
    weekday: weekdays[weekdayStyle][date.getUTCDay()]!,
    day: String(date.getUTCDate()),
    month: months[monthStyle][date.getUTCMonth()]!,
    year: String(date.getUTCFullYear()),
  };
  return tokens
    .filter(Boolean)
    .map((token) =>
      isDateField(token)
        ? { type: token, value: fields[token] }
        : { type: "literal", value: token },
    );
}

function tokensFor(pattern: GalicianDatePattern): string[] {
  return patterns[pattern].split(/[{}]/).filter(Boolean);
}

function rangeParts(from: Date, to: Date): DatePart[] {
  const end = dateParts(tokensFor("shortDateWithYear"), to, "short", "short");
  const sameYear = from.getUTCFullYear() === to.getUTCFullYear();
  if (sameYear && from.getUTCMonth() === to.getUTCMonth()) {
    return [
      ...dateParts(tokensFor("day"), from, "short", "short"),
      { type: "literal", value: "–" },
      ...end,
    ];
  }
  const start = tokensFor(sameYear ? "shortDate" : "shortDateWithYear");
  return [
    ...dateParts(start, from, "short", "short"),
    { type: "literal", value: "\u2009–\u2009" },
    ...end,
  ];
}

export function galicianDateFormat(
  pattern: GalicianDatePattern,
  {
    weekday = "long",
    month = "long",
  }: {
    weekday?: keyof typeof weekdays;
    month?: keyof typeof months;
  },
): DateFormatter {
  const tokens = tokensFor(pattern);
  // All named calendar patterns receive days already projected into the display zone.
  const formatToParts = (value?: Date | number) =>
    dateParts(tokens, new Date(value ?? Date.now()), month, weekday);
  return {
    formatToParts,
    format: (value) =>
      formatToParts(value)
        .map(({ value }) => value)
        .join(""),
    formatRangeToParts: rangeParts,
  };
}
