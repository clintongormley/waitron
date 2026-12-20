import { mailWords, type RegionalMailLocale } from "./i18n/mail-words.js";
import {
  enqueueMail,
  MAIL_LIFETIME_MS,
  readHistoryNodes,
  readSettings,
  readVenue,
  type Transaction,
} from "@waitron/db";
import { computeDailyClose, resolveVenueClock } from "@waitron/reporting";
import { formatMoney, nodeId } from "@waitron/shared";
import { DAILY_REPORT_MAIL_SETTINGS } from "./daily-report-mail-settings.js";
import { readStaffEmailRecipients } from "./manager-email-recipients.js";
import { summariseClosures } from "./daily-sales-figures.js";
import { DAILY_REPORT_EMAIL_WORDS } from "./i18n/daily-report-email.js";
import { cloudEmailLocale } from "./cloud-email.js";
import type { ClaimedMail, MailKindOwner } from "./mail-sender.js";

export async function queueDailyReportMail(tx: Transaction, businessDay: string, now: Date) {
  const { doc } = await readSettings(tx, DAILY_REPORT_MAIL_SETTINGS);
  if (!doc.enabled) return;
  const recipients = await readStaffEmailRecipients(tx, "en", "report.view");
  for (const { personId } of recipients) {
    if (!doc.recipientIds.includes(personId)) continue;
    await enqueueMail(tx, {
      kind: "daily_report",
      dedupeKey: `daily-report:${businessDay}:${personId}`,
      personId,
      params: { businessDay },
      now,
      notAfter: new Date(now.getTime() + MAIL_LIFETIME_MS.daily_report),
    });
  }
}

export interface DailyReportFacts {
  businessDay: string;
  salesUrl: string;
  totals: ReturnType<typeof summariseClosures> & { tips: string; gross: string };
}

interface PreparedReport {
  language: "en" | "es";
  regionalLocale?: RegionalMailLocale;
  venue: string;
  timeZone: string;
  facts: DailyReportFacts;
}

export function dailyReportMail(deps: {
  venueLanguage: string;
  nodeId: string;
  managementOrigin: string;
}): MailKindOwner<PreparedReport> & {
  readRecipient(tx: Transaction, mail: ClaimedMail): Promise<{ email: string } | null>;
} {
  async function readRecipient(
    tx: Transaction,
    { personId, params: { businessDay } }: ClaimedMail,
  ) {
    if (personId === null || typeof businessDay !== "string") return null;
    const { doc } = await readSettings(tx, DAILY_REPORT_MAIL_SETTINGS);
    if (!doc.enabled || !doc.recipientIds.includes(personId)) return null;
    const [recipient] = await readStaffEmailRecipients(
      tx,
      deps.venueLanguage,
      "report.view",
      personId,
    );
    return recipient ?? null;
  }
  return {
    kind: "daily_report",
    deliveryRule: "venue_smtp",
    retryDelaysMs: [60_000, 120_000, 240_000, 600_000],
    longestWaitMs: 600_000,
    readRecipient,
    async claim(tx, mail) {
      const recipient = await readRecipient(tx, mail);
      const businessDay = mail.params.businessDay;
      if (typeof businessDay !== "string") return null;
      if (!recipient) return null;
      const clock = await resolveVenueClock(tx, deps.nodeId);
      const nodeIds = await readHistoryNodes(tx, nodeId(deps.nodeId));
      const close = await computeDailyClose(tx, { ...clock, nodeIds, businessDay });
      return {
        recipient: recipient.email,
        prepared: {
          timeZone: clock.timeZone,
          language: recipient.language,
          regionalLocale: recipient.regionalLocale,
          venue: (await readVenue(tx)).name,
          facts: {
            businessDay,
            salesUrl: new URL(`/sales/daily-report/${businessDay}`, deps.managementOrigin).href,
            totals: {
              ...summariseClosures(close),
              tips: close.cash.tipTotal,
              gross: close.vat.grossTotal,
            },
          },
        },
      };
    },
    async compose({ language, regionalLocale, venue, timeZone, facts }, mail) {
      const { businessDay, salesUrl, totals } = facts;
      const copy = mailWords<keyof (typeof DAILY_REPORT_EMAIL_WORDS)["ca-ES"]>(
        DAILY_REPORT_EMAIL_WORDS,
        regionalLocale ?? language,
      );
      const money = (amount: string) => formatMoney(amount, regionalLocale ?? language);
      const subject = `${copy.title} · ${businessDay}`;
      return {
        subject,
        staffNotice: {
          class: "daily_report",
          displayName: venue,
          locale: cloudEmailLocale(language),
          timeZone,
          expiresAt: mail.notAfter,
          facts,
        },
        text: [
          venue,
          subject,
          "",
          `${copy.received}  ${money(totals.received)}`,
          `${copy.deferred}  ${money(totals.deferredPayments)}`,
          `${copy.tips}  ${money(totals.tips)}`,
          `${copy.billsClosed}  ${totals.billsClosed.count} · ${money(totals.billsClosed.total)}`,
          `${copy.gross}  ${money(totals.gross)}`,
          "",
          `${copy.fullReport} ${salesUrl}`,
        ].join("\n"),
      };
    },
    async settle() {},
  };
}
