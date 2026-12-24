import { noticeEmail, readNoticeLogo } from "./text-email.js";
import type { MailLogo } from "./mail-brand.js";
import { catalanTemplate } from "./i18n/catalan-mail.js";
import { fillTemplate } from "./fill-template.js";
import { mailWords, type RegionalMailLocale } from "./i18n/mail-words.js";
import { enqueueMail, readMail, readVenue, withTransaction, type Database } from "@waitron/db";
import {
  businessDayAt,
  businessDayBoundaryAt,
  formatAbsoluteTime,
  formatMonthInSentence,
} from "@waitron/shared";
import { countMonthlyHoursIssues } from "@waitron/workforce";
import { MONTHLY_HOURS_EMAIL_WORDS } from "./i18n/monthly-hours-email.js";
import type { RetryRead } from "./paid-mail-retry.js";
import type { MailKindOwner } from "./mail-sender.js";
import { readStaffEmailRecipients } from "./manager-email-recipients.js";
import { nextMonthlyHoursClose } from "./monthly-hours-close.js";

type MonthlyClose = NonNullable<Awaited<ReturnType<typeof nextMonthlyHoursClose>>>;

export function monthlyHoursReminderAt({ clock, scheduledCloseAt }: MonthlyClose): Date {
  const day = businessDayAt(clock, new Date(Date.parse(scheduledCloseAt) - 1));
  return new Date(businessDayBoundaryAt(clock, day));
}

const mailKey = (close: MonthlyClose, personId: string) =>
  `monthly-hours-reminder:${close.period.start}:${close.scheduledCloseAt}:${personId}`;

export async function queueMonthlyHoursReminder(
  db: Database,
  close: MonthlyClose,
  now: () => Date,
  allowed: () => boolean,
): Promise<void> {
  const recipients = await readStaffEmailRecipients(db, "en", "workforce.correct");
  const pending: string[] = [];
  for (const { personId } of recipients) {
    if (!(await readMail(db, mailKey(close, personId)))) pending.push(personId);
  }
  if (pending.length === 0 || !(await countMonthlyHoursIssues(db, close.period))) return;

  await withTransaction(db, async (tx) => {
    if (!allowed()) return;
    const current = await nextMonthlyHoursClose(tx);
    if (
      current?.scheduledCloseAt !== close.scheduledCloseAt ||
      current.period.start !== close.period.start
    )
      return;
    const at = now();
    const closeAt = Date.parse(current.scheduledCloseAt);
    if (at < monthlyHoursReminderAt(current) || at.getTime() >= closeAt) return;
    for (const personId of pending) {
      await enqueueMail(tx, {
        kind: "monthly_hours_reminder",
        dedupeKey: mailKey(current, personId),
        personId,
        params: { periodStart: current.period.start, scheduledCloseAt: current.scheduledCloseAt },
        now: at,
        notAfter: new Date(closeAt),
      });
    }
  });
}

interface PreparedReminder {
  logo: MailLogo | null;
  venue: string;
  language: "en" | "es";
  regionalLocale?: RegionalMailLocale;
  close: MonthlyClose;
  count: number;
}

export function monthlyHoursReminderMail(deps: {
  managementOrigin: string;
  venueLanguage: string;
}): MailKindOwner<PreparedReminder> & { readRetry: RetryRead<PreparedReminder> } {
  const readRetry: RetryRead<PreparedReminder> = async (tx, { personId, params }, now, cache) => {
    if (personId === null) return null;
    const [recipient] = await readStaffEmailRecipients(
      tx,
      deps.venueLanguage,
      "workforce.correct",
      personId,
    );
    if (recipient === undefined) return null;
    const close = await nextMonthlyHoursClose(tx);
    if (
      close === null ||
      close.period.start !== params.periodStart ||
      close.scheduledCloseAt !== params.scheduledCloseAt ||
      now >= new Date(close.scheduledCloseAt) ||
      now < monthlyHoursReminderAt(close)
    )
      return null;
    const count =
      cache?.counts.get(close.period.start) ?? (await countMonthlyHoursIssues(tx, close.period));
    cache?.counts.set(close.period.start, count);
    if (count === 0) return null;
    return {
      recipient: recipient.email,
      prepared: {
        close,
        count,
        language: recipient.language,
        regionalLocale: recipient.regionalLocale,
        logo: await readNoticeLogo(tx),
        venue: (await readVenue(tx)).name,
      },
    };
  };
  const hoursUrl = new URL("/hours", deps.managementOrigin).href;
  return {
    kind: "monthly_hours_reminder",
    deliveryRule: "venue_smtp",
    retryDelaysMs: [60_000, 120_000, 240_000, 600_000],
    longestWaitMs: 600_000,
    claim: readRetry,
    readRetry,
    async compose({ logo, close, count, language, regionalLocale, venue }, mail) {
      const cloudLocale = language === "en" ? "en-GB" : "es-ES";
      const locale = regionalLocale ?? cloudLocale;
      const month = formatMonthInSentence(close.period.start.slice(0, 7), locale);
      const date = formatAbsoluteTime(close.scheduledCloseAt, locale, {
        timeZone: close.clock.timeZone,
      });
      const words = mailWords(MONTHLY_HOURS_EMAIL_WORDS, regionalLocale ?? language);
      const render = (template: string) =>
        fillTemplate(regionalLocale ? catalanTemplate(template, { month, date }) : template, {
          count: String(count),
          issue: count === 1 ? words.one : words.many,
          month,
          date,
        });
      const text = render(words.text);
      const label = render(words.action);
      return {
        ...(await noticeEmail(
          venue,
          locale,
          { subject: render(words.subject), text },
          logo,
          undefined,
          { label, url: hoursUrl },
        )),
        text: `${text}\n\n${label}\n${hoursUrl}`,
        staffNotice: {
          class: "monthly_hours_reminder",
          displayName: venue,
          locale: cloudLocale,
          timeZone: close.clock.timeZone,
          expiresAt:
            mail.notAfter < close.scheduledCloseAt ? mail.notAfter : close.scheduledCloseAt,
          facts: {
            periodStart: close.period.start,
            scheduledCloseAt: close.scheduledCloseAt,
            count,
            hoursUrl,
          },
        },
      };
    },
    async settle() {},
  };
}
