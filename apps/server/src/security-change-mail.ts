import { noticeEmail, readNoticeLogo } from "./text-email.js";
import type { MailLogo } from "./mail-brand.js";
import { mailPreference } from "./manager-email-recipients.js";
import { mailLanguage, mailWords } from "./i18n/mail-words.js";
import { persons, readVenue } from "@waitron/db";
import { eq } from "drizzle-orm";
import { formatAbsoluteTime } from "@waitron/shared";
import { cloudEmailLocale, cloudNoticeLabel } from "./cloud-email.js";
import type { MailKindOwner } from "./mail-sender.js";
import { SECURITY_CHANGE_EMAIL_WORDS } from "./i18n/security-change-email.js";

interface SecurityChangeWords {
  locale: string;
  logo: MailLogo | null;
  venue: string;
  facts:
    | { change: keyof typeof SECURITY_CHANGE_EMAIL_WORDS.en.changes }
    | { change: "pin_changed_by_manager"; editorName: string };
}

export function securityChangeMail(deps: {
  venueLocale: string;
  readTimeZone(): Promise<string>;
}): MailKindOwner<SecurityChangeWords> {
  return {
    kind: "security_change",
    deliveryRule: "notice",
    retryDelaysMs: [60000, 120000, 240000, 600000],
    longestWaitMs: 600000,
    async claim(tx, mail) {
      const [person] = await tx
        .select({ email: persons.email, locale: persons.locale })
        .from(persons)
        .where(eq(persons.id, mail.personId!));
      if (person?.email == null) return null;
      return {
        recipient: person.email,
        prepared: {
          locale: person.locale ?? deps.venueLocale,
          logo: await readNoticeLogo(tx),
          venue: (await readVenue(tx)).name,
          facts: mail.params as SecurityChangeWords["facts"],
        },
      };
    },
    async compose(words, mail) {
      const timeZone = await deps.readTimeZone();
      const { change } = words.facts;
      const locale = cloudEmailLocale(mailPreference(deps.venueLocale, words.locale).language);
      const notice = {
        class: "security_change" as const,
        displayName: words.venue,
        locale,
        timeZone,
        expiresAt: mail.notAfter,
      };
      if (change === "pin_changed_by_manager") {
        const language = mailLanguage(words.locale);
        const copy = mailWords(SECURITY_CHANGE_EMAIL_WORDS, language).managerPin;
        const dateLocale = language === "en" ? "en-GB" : words.locale;
        const when = formatAbsoluteTime(mail.queuedAt, dateLocale, { timeZone });
        return {
          ...(await noticeEmail(
            words.venue,
            words.locale,
            { subject: copy.subject, text: copy.text(words.facts.editorName, words.venue, when) },
            words.logo,
          )),
          staffNotice: {
            ...notice,
            facts: {
              change,
              editorName: cloudNoticeLabel(words.facts.editorName),
              at: mail.queuedAt,
            },
          },
        };
      }
      const copy = mailWords(SECURITY_CHANGE_EMAIL_WORDS, mailLanguage(words.locale));
      const when = formatAbsoluteTime(mail.queuedAt, words.locale, { timeZone });
      return {
        ...(await noticeEmail(
          words.venue,
          words.locale,
          { subject: copy.subject, text: copy.text(words.venue, copy.changes[change], when) },
          words.logo,
        )),
        staffNotice: {
          ...notice,
          facts: { change, at: mail.queuedAt },
        },
      };
    },
    async settle() {},
  };
}
