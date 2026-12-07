import { calendarDateFormatter } from "@waitron/shared";

const locale = (language: string) => (language.startsWith("es") ? "es-ES" : "en-GB");
const asUtc = (date: string) => new Date(`${date}T00:00:00Z`);

/** The period stepper's week title, "7 – 13 Dec 2026", from `from` to `to` inclusive, each
 *  month cut to three letters. Its spaces do not break, except the one after the dash, so a title
 *  too wide for its row wraps only there, never inside a date. */
export function formatWeekTitle(from: string, to: string, language: string): string {
  return calendarDateFormatter(locale(language), {
    day: "numeric",
    month: "short",
    year: "numeric",
  })
    .formatRangeToParts(asUtc(from), asUtc(to))
    .map(({ type, value }) => (type === "month" ? value.slice(0, 3) : value))
    .join("")
    .replace(/\s/g, "\u00a0")
    .replace("–\u00a0", "– ");
}

/** A month with its year as it reads inside a sentence: "December 2026", "diciembre de 2026". */
export function formatMonthInSentence(month: string, language: string): string {
  return calendarDateFormatter(locale(language), { month: "long", year: "numeric" }).format(
    asUtc(`${month}-01`),
  );
}

/** The period stepper's month title, "December 2026" or "Diciembre de 2026", for a `YYYY-MM`. */
export function formatMonthTitle(month: string, language: string): string {
  const title = formatMonthInSentence(month, language);
  return title.charAt(0).toUpperCase() + title.slice(1);
}
