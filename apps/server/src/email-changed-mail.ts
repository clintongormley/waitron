import { noticeEmail, readNoticeLogo } from "./text-email.js";
import type { MailLogo } from "./mail-brand.js";
import { mailPreference } from "./manager-email-recipients.js";
import { mailLanguage, mailWords } from "./i18n/mail-words.js";
import { persons, readVenue } from "@waitron/db";
import { eq } from "drizzle-orm";
import { formatAbsoluteTime } from "@waitron/shared";
import { cloudEmailLocale, cloudNoticeLabel } from "./cloud-email.js";
import type { MailKindOwner } from "./mail-sender.js";
import { EMAIL_CHANGED_WORDS } from "./i18n/email-changed-email.js";

interface EmailChangedWords {
  locale: string;
  logo: MailLogo | null;
  venue: string;
  editorName: string;
  at: string;
}
export function emailChangedMail(deps: {
  venueLocale: string;
  readTimeZone(): Promise<string>;
}): MailKindOwner<EmailChangedWords> {
  return {
    kind: "email_changed",
    deliveryRule: "notice",
    retryDelaysMs: [60000, 120000, 240000, 600000],
    longestWaitMs: 600000,
    async claim(tx, mail) {
      const [person] = await tx
        .select({ locale: persons.locale })
        .from(persons)
        .where(eq(persons.id, mail.personId!));
      return {
        recipient: mail.params.oldEmail as string,
        prepared: {
          locale: person!.locale ?? deps.venueLocale,
          logo: await readNoticeLogo(tx),
          venue: (await readVenue(tx)).name,
          editorName: mail.params.editorName as string,
          at: mail.params.at as string,
        },
      };
    },
    async compose(words, mail) {
      const timeZone = await deps.readTimeZone();
      const copy = mailWords(EMAIL_CHANGED_WORDS, mailLanguage(words.locale));
      const when = formatAbsoluteTime(words.at, words.locale, { timeZone });
      return {
        ...(await noticeEmail(
          words.venue,
          words.locale,
          { subject: copy.subject, text: copy.text(words.editorName, words.venue, when) },
          words.logo,
        )),
        staffNotice: {
          class: "email_changed",
          displayName: words.venue,
          locale: cloudEmailLocale(mailPreference(deps.venueLocale, words.locale).language),
          timeZone,
          expiresAt: mail.notAfter,
          facts: { editorName: cloudNoticeLabel(words.editorName), at: words.at },
        },
      };
    },
    async settle() {},
  };
}
