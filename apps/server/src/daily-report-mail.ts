import { renderEmail } from "@waitron/ui-core/email";
import { SERVER_THEME_DEFAULTS } from "./theme-defaults.js";
import { moneySpacing } from "./receipt-money.js";
import { readNoticeLogo, noticeImage } from "./text-email.js";
import type { MailLogo } from "./mail-brand.js";
import {
  enqueueMail,
  MAIL_LIFETIME_MS,
  readHistoryNodes,
  readSettings,
  readVenue,
  type Transaction,
} from "@waitron/db";
import { computeDailyClose, resolveVenueClock } from "@waitron/reporting";
import {
  businessDayAt,
  conjunctionList,
  formatAbsoluteDate,
  formatMoney,
  nodeId,
  type OutputLanguage,
} from "@waitron/shared";
import { DAILY_REPORT_MAIL_SETTINGS } from "./daily-report-mail-settings.js";
import { readStaffEmailRecipients } from "./manager-email-recipients.js";
import { openStuckBills } from "./overpaid-bills.js";
import { summariseClosures } from "./daily-sales-figures.js";
import { DAILY_REPORT_EMAIL_WORDS } from "./i18n/daily-report-email.js";
import { cloudEmailLocale } from "./cloud-email.js";
import type { ClaimedMail, MailKindOwner } from "./mail-sender.js";

export async function queueDailyReportMail(
  tx: Transaction,
  businessDay: string,
  now: Date,
  stuckBills: readonly string[] = [],
) {
  const { doc } = await readSettings(tx, DAILY_REPORT_MAIL_SETTINGS);
  if (!doc.enabled) return;
  const recipients = await readStaffEmailRecipients(tx, "en", "report.view");
  for (const { personId } of recipients) {
    if (!doc.recipientIds.includes(personId)) continue;
    await enqueueMail(tx, {
      kind: "daily_report",
      dedupeKey: `daily-report:${businessDay}:${personId}`,
      personId,
      params: { businessDay, ...(stuckBills.length && { stuckBills: stuckBills.join(",") }) },
      now,
      notAfter: new Date(now.getTime() + MAIL_LIFETIME_MS.daily_report),
    });
  }
}

export interface DailyReportFacts {
  stuckOrders?: { numbers: number[]; more: number };
  businessDay: string;
  salesUrl: string;
  totals: ReturnType<typeof summariseClosures> & { tips: string; gross: string };
}

interface PreparedReport {
  logo: MailLogo | null;
  language: "en" | "es";
  localLanguage: OutputLanguage;
  venue: string;
  timeZone: string;
  stuckOrders: number[];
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
          logo: await readNoticeLogo(tx),
          timeZone: clock.timeZone,
          language: recipient.language,
          localLanguage: recipient.localLanguage,
          venue: (await readVenue(tx)).name,
          stuckOrders:
            typeof mail.params.stuckBills === "string"
              ? (await openStuckBills(tx, mail.params.stuckBills.split(",")))
                  .filter((row) => businessDayAt(clock, new Date(row.openedAt)) === businessDay)
                  .map((row) => row.orderNumber)
              : [],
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
    async compose({ logo, language, localLanguage, venue, timeZone, stuckOrders, facts }, mail) {
      const { businessDay, salesUrl, totals } = facts;
      const copy = DAILY_REPORT_EMAIL_WORDS[localLanguage];
      const orders = [...new Set(stuckOrders)].sort((a, b) => a - b);
      const numbers = orders.slice(0, 4);
      const more = orders.length - numbers.length;
      const names = numbers.map(String);
      if (more) names.push(copy.more(more));
      const money = (amount: string) =>
        moneySpacing(formatMoney(amount, localLanguage), localLanguage);
      const day = formatAbsoluteDate(businessDay, localLanguage);
      const image = await noticeImage(logo);
      const subject = `${copy.mailTitle} · ${day}`;
      return {
        subject,
        staffNotice: {
          class: "daily_report",
          displayName: venue,
          locale: cloudEmailLocale(language),
          timeZone,
          expiresAt: mail.notAfter,
          facts: numbers.length ? { ...facts, stuckOrders: { numbers, more } } : facts,
        },
        ...renderEmail(SERVER_THEME_DEFAULTS, {
          sender: venue,
          language: localLanguage,
          title: copy.mailTitle,
          subtitle: day,
          ...(image && { logo: image.size }),
          highlight: { label: copy.gross, value: money(totals.gross) },
          body:
            orders.length > 1
              ? copy.stuckOrders(
                  conjunctionList(names, localLanguage === "en" ? "en-GB" : localLanguage),
                )
              : orders.map(copy.stuckOrder).join(""),
          rows: [
            [copy.billsClosed, `${totals.billsClosed.count} · ${money(totals.billsClosed.total)}`],
            [copy.received, money(totals.received)],
            [copy.tips, money(totals.tips)],
            [copy.deferred, money(totals.deferredPayments)],
          ],
          action: { label: copy.fullReport, url: salesUrl },
        }),
        ...(image && { attachments: [image.attachment] }),
      };
    },
    async settle() {},
  };
}
