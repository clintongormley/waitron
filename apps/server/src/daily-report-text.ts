import { oldBoxSentence } from "@waitron/ui-core/email";
import { persons, readVenue, waiterFloats, type Transaction } from "@waitron/db";
import { and, asc, eq, gte, isNull, lt, or } from "drizzle-orm";
import {
  businessDayBounds,
  formatMoney,
  formatPercent,
  type OutputLanguage,
  type NodeId,
} from "@waitron/shared";
import { type DailyCloseInput } from "@waitron/reporting";
import { readDailySalesFigures } from "./daily-sales-figures.js";
import { listDrawerCloses } from "./drawer-close-report.js";
import { DAILY_REPORT_EMAIL_WORDS } from "./i18n/daily-report-email.js";
import { quantityForDisplay } from "./receipt-lines.js";

export async function renderDailyReportText(
  tx: Transaction,
  input: DailyCloseInput & { nodeIds: readonly NodeId[] },
  figures: Awaited<ReturnType<typeof readDailySalesFigures>>,
  language: OutputLanguage,
): Promise<string> {
  const { businessDay } = input;
  const venue = (await readVenue(tx)).name;
  const bounds = businessDayBounds(input, businessDay);
  const closes = await listDrawerCloses(tx, input.nodeIds, bounds);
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
  const copy = DAILY_REPORT_EMAIL_WORDS[language];
  const {
    close: { vat, counts, departmentTakings, fromOldBox },
    cash,
    closureSummary,
    topSellers,
    outsidePayments,
  } = figures;
  const money = (amount: string) => formatMoney(amount, language);
  const number = (value: string) => quantityForDisplay(value, language);
  const percent = (rate: string) =>
    language === "en" || language === "es"
      ? `${number(rate)}%`
      : formatPercent(Number(rate), language);
  const tender = ({ method, amount, tip }: (typeof cash.byOrigin)[number]["byMethod"][number]) =>
    `${copy.methods[method]}  ${money(amount)}  (${copy.tips} ${money(tip)})`;
  const subject = `${copy.title} · ${businessDay}`;
  return [
    venue,
    subject,
    "",
    `${copy.received}  ${money(closureSummary.received)}`,
    ...oldBoxSentence(copy, fromOldBox?.received, money),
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
    ...vat.byRate.map(({ rate, base, tax }) => `${percent(rate)}  ${money(base)}  ${money(tax)}`),
    `${copy.base}  ${money(vat.baseTotal)}  |  ${copy.tax}  ${money(vat.taxTotal)}`,
    `${copy.gross}  ${money(vat.grossTotal)}`,
    ...oldBoxSentence(copy, fromOldBox?.gross, money),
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
    ...(openFloats.length === 0
      ? []
      : ["", copy.openFloats, ...openFloats.map(({ name }) => name)]),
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
        (variant) => `  ${variant.name}  ${number(variant.quantity)}  ${money(variant.total)}`,
      ),
    ]),
  ].join("\n");
}
