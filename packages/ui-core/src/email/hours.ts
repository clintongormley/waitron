import { formatAbsoluteDate, formatMonthInSentence } from "@waitron/shared/src/date-time.js";
import { mailTime } from "./mail-time.js";
import { fillTemplate } from "./fill-template.js";
import { mailWords, type RegionalMailLocale } from "./i18n/mail-words.js";
import { catalanTemplate } from "./i18n/catalan-mail.js";
import { ATTENDANCE_EMAIL_WORDS } from "./i18n/attendance-email.js";
import { MONTHLY_HOURS_EMAIL_WORDS } from "./i18n/monthly-hours-email.js";

type Language = "en" | "es" | RegionalMailLocale | "gl-ES";

export function attendanceEmail(
  language: Language,
  businessDay: string,
  venueName: string,
  missing: "in" | "out" | "both",
) {
  const copy = mailWords(ATTENDANCE_EMAIL_WORDS, language);
  const words = { in: copy.missingIn, out: copy.missingOut, both: copy.missingBoth };
  const values = {
    businessDay: formatAbsoluteDate(businessDay, language),
    venueName,
    missing: words[missing],
  };
  return {
    subject: fillTemplate(copy.subject, values),
    text: fillTemplate(
      language === "ca-ES" || language === "ca-ES-valencia"
        ? catalanTemplate(copy.text, values)
        : copy.text,
      values,
    ),
  };
}

export function monthlyHoursEmail(
  language: Language,
  periodStart: string,
  scheduledCloseAt: string,
  timeZone: string,
  count: number,
) {
  const locale = language === "en" ? "en-GB" : language === "es" ? "es-ES" : language;
  const month = formatMonthInSentence(periodStart.slice(0, 7), locale);
  const date = mailTime(scheduledCloseAt, locale, timeZone);
  const words = mailWords(MONTHLY_HOURS_EMAIL_WORDS, language);
  const render = (template: string) =>
    fillTemplate(
      language === "ca-ES" || language === "ca-ES-valencia"
        ? catalanTemplate(template, { month, date })
        : template,
      {
        count: String(count),
        issue: count === 1 ? words.one : words.many,
        month,
        date,
      },
    );
  const text = render(words.text);
  const label = render(words.action);
  return { subject: render(words.subject), text, label };
}
