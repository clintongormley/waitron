import { readThemeLogo, type MailLogo } from "./mail-brand.js";
import { noticeEmail, unavailableLogo } from "./text-email.js";
import type { Logger } from "./logger.js";
import type { OutputLanguage } from "@waitron/shared";
import { readVenue } from "@waitron/db";
import type { FiscalCertificateSeat } from "@waitron/fiscal";
import { cloudEmailLocale } from "./cloud-email.js";
import { readManagerEmailRecipient } from "./manager-email-recipients.js";
import type { MailKindOwner } from "./mail-sender.js";

const DAY_MS = 86_400_000;
type ReminderWords = {
  language: OutputLanguage;
  cloudLanguage: "en" | "es";
  now: Date;
  venue: string;
  logo: MailLogo | null;
};

export function certificateReminderMail(deps: {
  seat: Pick<FiscalCertificateSeat, "reminders">;
  log?: Logger;
  nodeId: string;
  venueLanguage: string;
}): MailKindOwner<ReminderWords> {
  return {
    kind: "certificate_reminder",
    deliveryRule: "notice",
    retryDelaysMs: Array<number>(6).fill(DAY_MS),
    longestWaitMs: DAY_MS,
    async claim(tx, mail, now) {
      if (mail.personId === null || mail.subjectId === null) return null;
      const recipient = await readManagerEmailRecipient(tx, mail.personId, deps.venueLanguage);
      if (!recipient || (await deps.seat.reminders.current(tx, deps.nodeId)) !== mail.subjectId)
        return null;
      const queuedAt = new Date(mail.queuedAt);
      if (queuedAt > now) return { later: queuedAt };
      return {
        recipient: recipient.email,
        prepared: {
          language: recipient.localLanguage,
          cloudLanguage: recipient.language,
          now,
          venue: (await readVenue(tx)).name,
          logo: await readThemeLogo(tx).catch(unavailableLogo(deps.log)),
        },
      };
    },
    async compose({ language, cloudLanguage, now, venue, logo }, mail) {
      const { notice, ...words } = deps.seat.reminders.word({ params: mail.params, language, now });
      return {
        ...(await noticeEmail(venue, language, words, logo, deps.log)),
        text: venue + "\n\n" + words.text,
        staffNotice: {
          class: "certificate_reminder",
          displayName: venue,
          locale: cloudEmailLocale(cloudLanguage),
          timeZone: notice.timeZone,
          expiresAt: notice.expiresAt,
          facts: notice.facts,
        },
      };
    },
    async settle() {},
  };
}
