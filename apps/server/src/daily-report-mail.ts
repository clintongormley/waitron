import {
  enqueueMail,
  MAIL_LIFETIME_MS,
  persons,
  readHistoryNodes,
  readSettings,
  readVenue,
  waiterFloats,
  type Transaction,
} from "@waitron/db";
import { and, asc, eq, gte, isNull, lt, or } from "drizzle-orm";
import { resolveVenueClock } from "@waitron/reporting";
import { businessDayBounds, formatMoney, nodeId } from "@waitron/shared";
import { formatDecimalInput } from "@waitron/ui-core/decimal-input";
import { DAILY_REPORT_MAIL_SETTINGS } from "./daily-report-mail-settings.js";
import { readStaffEmailRecipients } from "./manager-email-recipients.js";
import { readDailySalesFigures } from "./daily-sales-figures.js";
import { listDrawerCloses } from "./drawer-close-report.js";
import { readDrawerCloseReminders } from "./drawer-close-reminders.js";
import { DAILY_REPORT_EMAIL_WORDS } from "./i18n/daily-report-email.js";
import { cloudEmailLocale } from "./cloud-email.js";
import type { MailKindOwner } from "./mail-sender.js";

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

interface PreparedReport {
  language: "en" | "es";
  venue: string;
  businessDay: string;
  timeZone: string;
  figures: Awaited<ReturnType<typeof readDailySalesFigures>>;
  drawerCloses: { name: string; counted: string; difference: string }[];
  reminders: Awaited<ReturnType<typeof readDrawerCloseReminders>>;
  openFloats: string[];
}

type ReportFigures = PreparedReport["figures"];
type TenderFacts = Pick<
  ReportFigures["cash"]["byOrigin"][number]["byMethod"][number],
  "method" | "amount" | "tip"
>;
type SellerFacts = Pick<ReportFigures["topSellers"][number], "name" | "quantity" | "total">;

const tenderFacts = ({ method, amount, tip }: TenderFacts): TenderFacts => ({
  method,
  amount,
  tip,
});
const sellerFacts = ({ name, quantity, total }: SellerFacts): SellerFacts => ({
  name,
  quantity,
  total,
});
export interface DailyReportFacts {
  businessDay: string;
  salesUrl: string;
  totals: ReportFigures["closureSummary"] & { tips: string; gross: string };
  counts: { sales: number; corrections: number; voids: number };
  byOrigin: { deviceName: string | null; byMethod: TenderFacts[] }[];
  outsidePayments: Pick<
    ReportFigures["outsidePayments"][number],
    "orderNumber" | "amount" | "refunded"
  >[];
  vat: Pick<ReportFigures["close"]["vat"], "baseTotal" | "taxTotal"> & {
    byRate: Pick<ReportFigures["close"]["vat"]["byRate"][number], "rate" | "base" | "tax">[];
  };
  drawerCloses: PreparedReport["drawerCloses"];
  drawerReminders: Pick<PreparedReport["reminders"][number], "name" | "needsTill">[];
  openFloats: string[];
  departments: {
    departmentName: string | null;
    byMethod: TenderFacts[];
    billsClosed: { count: number; total: string };
  }[];
  topSellers: (SellerFacts & { variants: SellerFacts[] })[];
}

export function dailyReportMail(deps: {
  venueLanguage: "en" | "es";
  nodeId: string;
  managementOrigin: string;
}): MailKindOwner<PreparedReport> {
  const salesUrl = new URL("/sales", deps.managementOrigin).href;
  return {
    kind: "daily_report",
    deliveryRule: "venue_smtp",
    retryDelaysMs: [60_000, 120_000, 240_000, 600_000],
    longestWaitMs: 600_000,
    async claim(tx, { personId, params: { businessDay }, queuedAt }) {
      if (personId === null || typeof businessDay !== "string") return null;
      const { doc } = await readSettings(tx, DAILY_REPORT_MAIL_SETTINGS);
      if (!doc.enabled || !doc.recipientIds.includes(personId)) return null;
      const [recipient] = await readStaffEmailRecipients(
        tx,
        deps.venueLanguage,
        "report.view",
        personId,
      );
      if (!recipient) return null;
      const clock = await resolveVenueClock(tx, deps.nodeId);
      const nodeIds = await readHistoryNodes(tx, nodeId(deps.nodeId));
      const figures = await readDailySalesFigures(tx, { ...clock, nodeIds, businessDay });
      const bounds = businessDayBounds(clock, businessDay);
      const closes = await listDrawerCloses(tx, nodeIds, bounds);
      const drawerCloses = closes.flatMap(({ drawerName, first, recount, finished }) =>
        finished === null
          ? []
          : [
              {
                name: drawerName,
                counted: (recount ?? first).counted,
                difference: finished.difference,
              },
            ],
      );
      const reminders = await readDrawerCloseReminders(tx, clock, new Date(queuedAt));
      const openFloats = await tx
        .select({ name: persons.displayName })
        .from(waiterFloats)
        .innerJoin(persons, eq(persons.id, waiterFloats.personId))
        .where(
          and(
            lt(waiterFloats.openedAt, bounds.endAt),
            or(isNull(waiterFloats.settledAt), gte(waiterFloats.settledAt, bounds.endAt)),
          ),
        )
        .orderBy(asc(persons.displayName));
      return {
        recipient: recipient.email,
        prepared: {
          businessDay,
          timeZone: clock.timeZone,
          figures,
          drawerCloses,
          reminders,
          openFloats: openFloats.map(({ name }) => name),
          language: recipient.language,
          venue: (await readVenue(tx)).name,
        },
      };
    },
    async compose(
      { language, venue, businessDay, timeZone, figures, drawerCloses, reminders, openFloats },
      mail,
    ) {
      const copy = DAILY_REPORT_EMAIL_WORDS[language];
      const {
        close: { vat, counts, departmentTakings },
        cash,
        closureSummary,
        topSellers,
        outsidePayments,
      } = figures;
      const money = (amount: string) => formatMoney(amount, language);
      const number = (value: string) =>
        formatDecimalInput(value.replace(/(\.\d*?)0+$/, "$1").replace(/\.$/, ""), language);
      const tender = ({
        method,
        amount,
        tip,
      }: (typeof cash.byOrigin)[number]["byMethod"][number]) =>
        `${copy.methods[method]}  ${money(amount)}  (${copy.tips} ${money(tip)})`;
      const subject = `${copy.title} · ${businessDay}`;
      return {
        subject,
        staffNotice: {
          class: "daily_report",
          displayName: venue,
          locale: cloudEmailLocale(language),
          timeZone,
          expiresAt: mail.notAfter,
          facts: {
            businessDay,
            salesUrl,
            totals: {
              received: closureSummary.received,
              deferredPayments: closureSummary.deferredPayments,
              billsClosed: closureSummary.billsClosed,
              tips: cash.tipTotal,
              gross: vat.grossTotal,
            },
            counts: { sales: counts.sales, corrections: counts.corrections, voids: counts.voids },
            byOrigin: cash.byOrigin.map(({ deviceName, byMethod }) => ({
              deviceName,
              byMethod: byMethod.map(tenderFacts),
            })),
            outsidePayments: outsidePayments.map(({ orderNumber, amount, refunded }) => ({
              orderNumber,
              amount,
              refunded,
            })),
            vat: {
              byRate: vat.byRate.map(({ rate, base, tax }) => ({ rate, base, tax })),
              baseTotal: vat.baseTotal,
              taxTotal: vat.taxTotal,
            },
            drawerCloses,
            drawerReminders: reminders.map(({ name, needsTill }) => ({ name, needsTill })),
            openFloats,
            departments: departmentTakings.map(({ departmentName, byMethod, billsClosed }) => ({
              departmentName,
              byMethod: byMethod.map(tenderFacts),
              billsClosed: { count: billsClosed.count, total: billsClosed.total },
            })),
            topSellers: topSellers.map((row) => ({
              ...sellerFacts(row),
              variants: row.variants.map(sellerFacts),
            })),
          },
        },
        text: [
          venue,
          subject,
          "",
          `${copy.received}  ${money(closureSummary.received)}`,
          `${copy.deferred}  ${money(closureSummary.deferredPayments)}`,
          `${copy.tips}  ${money(cash.tipTotal)}`,
          `${copy.billsClosed}  ${closureSummary.billsClosed.count} · ${money(closureSummary.billsClosed.total)}`,
          `${copy.sales}  ${counts.sales}  |  ${copy.corrections}  ${counts.corrections}  |  ${copy.voids}  ${counts.voids}`,
          ...cash.byOrigin.flatMap((origin) => [
            "",
            origin.deviceName ?? copy.otherOrigin,
            ...origin.byMethod.map(tender),
          ]),
          ...(outsidePayments.length === 0
            ? []
            : [
                "",
                copy.outside,
                ...outsidePayments.map(
                  (payment) =>
                    `#${payment.orderNumber}  ${money(payment.amount)}  (${copy.refunded} ${money(payment.refunded)})`,
                ),
              ]),
          "",
          copy.vat,
          `${copy.rate}  ${copy.base}  ${copy.tax}`,
          ...vat.byRate.map(
            ({ rate, base, tax }) => `${number(rate)}%  ${money(base)}  ${money(tax)}`,
          ),
          `${copy.base}  ${money(vat.baseTotal)}  |  ${copy.tax}  ${money(vat.taxTotal)}`,
          `${copy.gross}  ${money(vat.grossTotal)}`,
          ...(drawerCloses.length === 0
            ? []
            : [
                "",
                copy.drawerCloses,
                ...drawerCloses.map(
                  ({ name, counted, difference }) =>
                    `${name} · ${copy.drawerCounted} ${money(counted)} · ${copy.drawerDifference} ${money(difference)}`,
                ),
              ]),
          ...(reminders.length === 0
            ? []
            : [
                "",
                copy.drawerReminders,
                ...reminders.map(({ name, needsTill }) =>
                  (needsTill ? copy.drawerNeedsTill : copy.drawerOverdue)(name),
                ),
              ]),
          ...(openFloats.length === 0 ? [] : ["", copy.openFloats, ...openFloats]),
          "",
          `${copy.salesHistory} ${salesUrl}`,
          ...departmentTakings.flatMap((row) => [
            "",
            row.departmentName ?? copy.noDepartment,
            `${copy.billsClosed}  ${row.billsClosed.count} · ${money(row.billsClosed.total)}`,
            ...row.byMethod.map(tender),
          ]),
          "",
          copy.topSellers,
          ...topSellers.flatMap((row) => [
            `${row.name}  ${number(row.quantity)}  ${money(row.total)}`,
            ...row.variants.map(
              (variant) =>
                `  ${variant.name}  ${number(variant.quantity)}  ${money(variant.total)}`,
            ),
          ]),
        ].join("\n"),
      };
    },
    async settle() {},
  };
}
