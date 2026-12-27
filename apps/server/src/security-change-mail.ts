import { securityChangeEmail, type SecurityChange } from "@waitron/ui-core/email";
import { noticeEmail, readNoticeLogo } from "./text-email.js";
import type { MailLogo } from "./mail-brand.js";
import { mailPreference } from "./manager-email-recipients.js";
import { persons, readVenue } from "@waitron/db";
import { eq } from "drizzle-orm";
import { cloudEmailLocale, cloudNoticeLabel } from "./cloud-email.js";
import type { MailKindOwner } from "./mail-sender.js";

interface SecurityChangeWords {
  locale: string;
  logo: MailLogo | null;
  venue: string;
  facts: SecurityChange;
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
      return {
        ...(await noticeEmail(
          words.venue,
          words.locale,
          securityChangeEmail(words.locale, words.venue, mail.queuedAt, timeZone, words.facts),
          words.logo,
        )),
        staffNotice: {
          ...notice,
          facts:
            change === "pin_changed_by_manager"
              ? { change, editorName: cloudNoticeLabel(words.facts.editorName), at: mail.queuedAt }
              : { change, at: mail.queuedAt },
        },
      };
    },
    async settle() {},
  };
}
