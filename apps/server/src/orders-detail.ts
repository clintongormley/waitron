import { arrivedLate } from "./counted-refunds.js";
import { customerColumns, formatInvoiceNumber, storedCounterparty } from "@waitron/core";
import { sameCustomer } from "@waitron/country-packs";
import type { RecipientIdentifierType } from "@waitron/country";
import type { CustomerBookings } from "@waitron/module";
import {
  isTipUsed,
  receivedBeforeTip,
  tipUsedSql,
  type Transaction,
  persons,
  printers,
  invoicePdfDownloads,
  workingOrderLines,
  saleLines,
  sales,
  invoiceSeries,
  correctivesOf,
  saleReissues,
  standingDocumentId,
  tenders,
  advancePlaces,
  billAdvances,
  billPayments,
  refunds as refundRows,
  parties,
  standingDeparture,
  unpaidDepartures,
  receiptReprints,
  printJobs,
  isReceiptPrinter,
  collectionSchedule,
} from "@waitron/db";
import {
  type Decimal,
  AppError,
  thousandthsToDecimal,
  centsToDecimal,
  type OptionSnapshot,
  optionAnswersKey,
  optionSnapshotNames,
  type PendingDiscountView,
} from "@waitron/shared";
import { readPendingOff, type PendingOff } from "./bill-discounts-off-sql.js";
import { inArray, eq, desc, asc, sql, or, and, not } from "drizzle-orm";
import { alias } from "drizzle-orm/sqlite-core";
import {
  type InvoiceDeliveryAttempt,
  type InvoiceDeliveryStatus,
  readInvoiceDeliveries,
  readReceiptEmailDeliveries,
  type PrinterOffer,
} from "./invoice-delivery-status.js";
import { readTakenOffByBox, type TakenOffByBox } from "./closed-by-box.js";
import { billStaffNames } from "./kept-tip-shares.js";
import type { RefundRow } from "./bill-payment-rows.js";
import {
  refundDecision,
  deductedBySql,
  givenBackSql,
  refundsOfPayments,
} from "./closed-bill-money.js";
import { canEmailInvoice } from "./invoice-email-contact.js";
import { storedRecipientIdentifier } from "./invoice-selection.js";
import { latestVersionIdSql } from "./latest-version-sql.js";
import type { LineNutrition } from "./line-nutrition.js";
import { cancellingIds } from "./corrective-to-zero.js";
import { invoiceTypeSql } from "./invoice-typing.js";
import { VENUE_SERVICE } from "./modules.js";
import {
  filedLineUnit,
  readStaffDishUnits,
  staffUnitColumns,
  type StaffUnit,
} from "./staff-unit-names.js";
import { readOrderGuest, type OrderGuest } from "./order-guest.js";
import { type OrderRow, type OrderListFilter, listOrders } from "./orders-list.js";
import { advancePlacesOf } from "./refund-drawers.js";
import "./errors.js";

export interface OrderLine extends Partial<StaffUnit> {
  sent: boolean;
  sentNutrition: LineNutrition | null;
  lineNo: number;
  name: string;
  variantName: string | null;
  quantity: Decimal;
  total: Decimal;
  listUnitPrice: Decimal | null;
  online?: true;
  creditedTo: string | null;
  creditedToName?: string | null;
}

export interface OrderInvoiceReference {
  number: string;
  saleId: string;
  issuedAt: string;
}

export interface OrderInvoice extends OrderInvoiceReference {
  kind: "invoice" | "corrective" | "replacement";
  /** Set on a corrective Find a bill lists as a cancellation (`cancellingIds`). */
  cancellation?: true;
  invoiceType?: "F1" | "F2" | "R1" | "R4" | "R5";
  recipient?: {
    taxId: string;
    legalName: string;
    countryCode: string;
    address: string;
    identifierType?: RecipientIdentifierType;
    identifierCountryCode?: string;
  };
  taxpayerDomicile?: string;
  total: Decimal;
  orderAmount?: Decimal;
  givenBack?: true;
  rungBy: string | null;
  closedByBox?: true;
  /** Set on a payment's correction that was not printed or emailed and is not on its way. */
  undelivered?: true;
}

/** A receipt made a full invoice, or a full invoice moved to another customer or invoiced again
 * with the same customer's corrected details. The credit cancels the document before it. */
export interface OrderReissue {
  /** Set when a full invoice was moved to another customer. */
  moved?: true;
  /** Set when a full invoice was invoiced again to the same customer (`sameCustomer`). */
  correctedDetails?: true;
  invoice: OrderInvoiceReference & { customer: string };
  credit: OrderInvoiceReference & { replacement: OrderInvoiceReference | null };
}

export interface OrderTender {
  method: string;
  amount: Decimal;
  tip: Decimal;
  refunds?: OrderRefund[];
}

type OrderRefund = ReturnType<typeof refundDecision> & {
  by?: string;
  method: "cash" | "card" | "outside_waitron";
  applied: Decimal;
  tip: Decimal;
  state: string;
  reason: string;
  note?: string;
  createdAt: string;
};

export interface OrderBillPayment {
  note?: string;
  method: string;
  /** Paid for a booking. */
  booking?: true;
  state: string;
  applied: Decimal;
  tip: Decimal;
  createdAt: string;
  refunds: OrderRefund[];
}

export interface OrderParty {
  name: string | null;
  guestCount: number | null;
  openedAt: string;
  closedAt: string | null;
  openedBy: string | null;
  openedByCustomer?: true;
  closedAtDayClose?: true;
  closedAutomatically?: true;
  closedBy: string | null;
  tables: string[];
}

export interface OrderDeparture {
  recordedAt: string;
  reason: string;
  recordedBy: string | null;
  authorizedBy: string | null;
  closedByBox?: true;
  amount: Decimal;
}

export interface OrderReprint {
  requestedAt: string;
  personId: string;
  personName: string | null;
  printerName: string;
}

export interface OrderDeliveryAttempt extends InvoiceDeliveryAttempt {
  personName: string | null;
}

export interface OrderDeliveries extends Omit<InvoiceDeliveryStatus, "current" | "history"> {
  current: OrderDeliveryAttempt | null;
  history: OrderDeliveryAttempt[];
}

export interface OrderInvoicePdfDownload {
  requestedAt: string;
  personId: string;
  personName: string | null;
}

export interface OrderDetail {
  row: OrderRow;
  guest: OrderGuest;
  lines: OrderLine[];
  /** An open bill's pending discounts, which its lines' totals do not yet take off. */
  discounts: PendingDiscountView[];
  invoices: OrderInvoice[];
  /** Payments' own receipts and invoices, with their corrections: apart, as `invoices` is summed. */
  advanceInvoices?: OrderInvoice[];
  otherReissues?: OrderReissue[];
  /** Null unless the bill's receipt was made a full invoice, or its full invoice was moved to
   * another customer or invoiced again with the same customer's corrected details. */
  reissue: OrderReissue | null;
  tenders: OrderTender[];
  payments: OrderBillPayment[];
  party: OrderParty | null;
  departure: OrderDeparture | null;
  takenOffByBox: TakenOffByBox[];
  reprints: OrderReprint[];
  /** Null unless the bill's invoice is a full invoice. */
  deliveries: OrderDeliveries | null;
  invoicePdfDownloads: OrderInvoicePdfDownload[];
}

export async function readVisibleOrder(
  tx: Transaction,
  id: string,
  scope: OrderListFilter["scope"],
  off?: PendingOff,
): Promise<OrderRow> {
  const { rows } = await listOrders(
    tx,
    {
      status: "all",
      dates: "any",
      credited: false,
      limit: 1,
      ids: [id],
      scope,
      displayOrderTotal: true,
    },
    off,
  );
  const row = rows[0];
  if (row === undefined) throw new AppError("working_order.not_found", { workingOrderId: id });
  return row;
}

export async function readOrderDetail(
  tx: Transaction,
  id: string,
  scope: OrderListFilter["scope"],
  emailTransport: boolean,
  includeInvoiceRecipientEmail = false,
  /** Given only for somebody who holds the bookings permission. */
  bookings?: CustomerBookings,
): Promise<OrderDetail> {
  const off = await readPendingOff(tx, { bills: [id] });
  const row = await readVisibleOrder(tx, id, scope, off);
  return {
    row,
    guest: row.kind === "bill" ? await readOrderGuest(tx, id, bookings) : {},
    lines: row.kind === "bill" ? await readBillLines(tx, id) : await readSaleLines(tx, id),
    discounts: row.kind === "bill" ? off.discountsOf(id) : [],
    invoices: row.saleId === null ? [] : await readInvoices(tx, row.saleId),
    ...(row.kind === "bill" ? await readAdvanceInvoices(tx, id) : {}),
    ...(row.saleId === null ? { reissue: null } : await readReissues(tx, row.saleId)),
    tenders: row.saleId === null ? [] : await readTenders(tx, row.saleId),
    payments: row.kind === "bill" ? await readBillPayments(tx, id, row.saleId) : [],
    party: row.partyId === null ? null : await readParty(tx, row.partyId, row.tables),
    departure: row.kind === "bill" ? await readDeparture(tx, id) : null,
    takenOffByBox: row.kind === "bill" ? await readTakenOffByBox(tx, id) : [],
    reprints: row.saleId === null ? [] : await readReprints(tx, row.saleId),
    deliveries:
      row.saleId === null
        ? null
        : await readDeliveries(tx, row.saleId, emailTransport, includeInvoiceRecipientEmail),
    invoicePdfDownloads: row.saleId === null ? [] : await readPdfDownloads(tx, row.saleId),
  };
}

async function readDeliveries(
  tx: Transaction,
  saleId: string,
  emailTransport: boolean,
  includeInvoiceRecipientEmail: boolean,
): Promise<OrderDeliveries | null> {
  const status = await readInvoiceDeliveries(tx, saleId, {
    emailAvailable: (sale) =>
      canEmailInvoice(tx, { kind: "sale", saleId: sale.id }, emailTransport),
    includeInvoiceRecipientEmail,
    printers: orderInvoicePrinters(tx),
  });
  if (status === null) return null;
  const ids = [...new Set(status.history.flatMap((attempt) => attempt.personId ?? []))];
  const names =
    ids.length === 0
      ? []
      : await tx
          .select({ id: persons.id, name: persons.displayName })
          .from(persons)
          .where(inArray(persons.id, ids));
  const named = (attempt: InvoiceDeliveryAttempt): OrderDeliveryAttempt => ({
    ...attempt,
    personName: names.find((person) => person.id === attempt.personId)?.name ?? null,
  });
  return {
    ...status,
    current: status.current === null ? null : named(status.current),
    history: status.history.map(named),
  };
}

export function orderInvoicePrinters(tx: Transaction): PrinterOffer {
  return async () => {
    // An invoice can go to either kind. Keep receipt printers ahead of A4 printers.
    return tx
      .select({ id: printers.id, name: printers.name, kind: printers.kind })
      .from(printers)
      .where(eq(printers.active, true))
      .orderBy(desc(printers.kind), asc(printers.name), asc(printers.id));
  };
}

async function readPdfDownloads(
  tx: Transaction,
  saleId: string,
): Promise<OrderInvoicePdfDownload[]> {
  return tx
    .select({
      requestedAt: invoicePdfDownloads.requestedAt,
      personId: invoicePdfDownloads.personId,
      personName: persons.displayName,
    })
    .from(invoicePdfDownloads)
    .leftJoin(persons, eq(persons.id, invoicePdfDownloads.personId))
    .where(eq(invoicePdfDownloads.saleId, saleId))
    .orderBy(invoicePdfDownloads.requestedAt, sql`${invoicePdfDownloads}.rowid`);
}

async function readBillLines(tx: Transaction, billId: string): Promise<OrderLine[]> {
  const stored = await tx
    .select({
      id: workingOrderLines.id,

      parentLineId: workingOrderLines.parentLineId,
      optionSnapshots: workingOrderLines.optionSnapshots,
      note: workingOrderLines.note,
      unitPriceGross: workingOrderLines.unitPriceGross,
      courseId: workingOrderLines.courseId,
      sentAt: workingOrderLines.sentAt,
      servedAt: workingOrderLines.servedAt,
      servedQuantity: workingOrderLines.servedQuantity,
      wholePortion: workingOrderLines.wholePortion,
      lineNo: workingOrderLines.lineNo,
      name: workingOrderLines.name,
      variantName: workingOrderLines.variantName,
      quantity: workingOrderLines.quantity,
      ...staffUnitColumns,
      total: workingOrderLines.lineTotal,
      listUnitPrice: workingOrderLines.listUnitPriceGross,
      setMenuLineId: workingOrderLines.setMenuLineId,
      online: sql<number>`${workingOrderLines.phoneId} is not null or (
        ${workingOrderLines.creditedTo} is null and exists (
          select 1 from ${collectionSchedule} c where c.order_id = ${workingOrderLines.workingOrderId}
        ))`,
      creditedTo: workingOrderLines.creditedTo,
      creditedToName: persons.displayName,
    })
    .from(workingOrderLines)
    .leftJoin(persons, eq(persons.id, workingOrderLines.creditedTo))
    .where(eq(workingOrderLines.workingOrderId, billId))
    .orderBy(workingOrderLines.lineNo);
  const saved = await VENUE_SERVICE.readSentLineNutrition(
    tx,
    stored.map((line) => line.id),
  );
  const units = await readStaffDishUnits(tx, stored);
  // The first dish supplies the label only. Its phone does not own the whole set.
  const menuOnline = new Map<string, number>();
  for (const { setMenuLineId, online } of stored) {
    if (setMenuLineId !== null && !menuOnline.has(setMenuLineId))
      menuOnline.set(setMenuLineId, online);
  }
  const lines = stored.map((line) => ({
    ...line,
    online: menuOnline.get(line.id) ?? line.online,
    unit: units.get(line.id) ?? null,
    measured: line.wholePortion === null ? null : !line.wholePortion,
    sentNutrition: saved.get(line.id) ?? null,
  }));
  return foldIdenticalPortions(lines).map((line) => ({
    sentNutrition: line.sentNutrition,
    sent: line.sentAt !== null,
    lineNo: line.lineNo,
    name: line.name,
    variantName: line.variantName,
    quantity: thousandthsToDecimal(line.quantity),
    ...line.unit,
    total: centsToDecimal(line.total),
    listUnitPrice: line.listUnitPrice === null ? null : centsToDecimal(line.listUnitPrice),
    ...(line.online ? { online: true as const } : {}),
    creditedTo: line.creditedTo,
    creditedToName: line.creditedToName,
  }));
}
interface StoredBillLine {
  sentNutrition: LineNutrition | null;
  id: string;
  parentLineId: string | null;
  name: string;
  variantName: string | null;
  unit: StaffUnit | null;
  optionSnapshots: OptionSnapshot[];
  note: string | null;
  unitPriceGross: number;
  courseId: string | null;
  sentAt: string | null;
  servedAt: string | null;
  servedQuantity: number;
  /** Of the line's portion; null on an extra and on a dish bound to none. */
  measured: boolean | null;
  listUnitPrice: number | null;
  online: number;
  creditedTo: string | null;
  quantity: number;
  total: number;
}
/**
 * `lines` (in line order) with each dish bound to a whole portion folded into an earlier one in the
 * same course and kitchen state that the order detail shows the same, extras included: into its
 * row and its extras' rows, quantities and amounts summed. Other lines stay as stored.
 */
function foldIdenticalPortions<L extends StoredBillLine>(lines: readonly L[]): L[] {
  const out = lines.map((line) => ({ ...line }));
  const extrasOf = new Map<string, L[]>();
  for (const line of out) {
    if (line.parentLineId === null) continue;
    extrasOf.set(line.parentLineId, [...(extrasOf.get(line.parentLineId) ?? []), line]);
  }
  const looks = (line: L) =>
    JSON.stringify([
      line.name,
      line.variantName,
      line.unit,
      optionAnswersKey(line.optionSnapshots.map(optionSnapshotNames)),
      line.note,
      line.unitPriceGross,
      line.listUnitPrice,
      line.online,
      line.creditedTo,
      line.courseId,
      line.sentAt !== null,
      line.servedAt !== null,
      line.servedQuantity,
      line.sentNutrition === null
        ? null
        : [
            line.sentNutrition.allergens === null
              ? null
              : Object.keys(line.sentNutrition.allergens)
                  .sort()
                  .map((code) => [
                    code,
                    [...new Set(line.sentNutrition!.allergens![code]!.kinds ?? [])].sort(),
                  ]),
            [...new Set(line.sentNutrition.dietaryDeclarations)].sort(),
          ],
    ]);
  const byKey = new Map<string, { dish: L; extras: L[] }>();
  const folded = new Set<string>();
  for (const dish of out) {
    if (dish.parentLineId !== null || dish.measured !== false) continue;
    const extras = (extrasOf.get(dish.id) ?? [])
      .map((extra) => ({ extra, key: JSON.stringify([looks(extra), extra.quantity]) }))
      .sort((a, b) => (a.key < b.key ? -1 : 1));
    const key = JSON.stringify([looks(dish), extras.map((entry) => entry.key)]);
    const same = byKey.get(key);
    if (same === undefined) {
      byKey.set(key, { dish, extras: extras.map((entry) => entry.extra) });
      continue;
    }
    same.dish.quantity += dish.quantity;
    same.dish.total += dish.total;
    folded.add(dish.id);
    extras.forEach(({ extra }, at) => {
      const into = same.extras[at]!;
      into.quantity += extra.quantity;
      into.total += extra.total;
      folded.add(extra.id);
    });
  }
  return out.filter((line) => !folded.has(line.id));
}

async function readSaleLines(tx: Transaction, saleId: string): Promise<OrderLine[]> {
  const rows = await tx
    .select({
      lineNo: saleLines.lineNo,
      name: saleLines.name,
      variantName: saleLines.variantName,
      quantity: saleLines.quantity,
      unitName: saleLines.unitName,
      hardwareUnit: saleLines.hardwareUnit,
      total: saleLines.lineTotal,
      gross: saleLines.lineGross,
    })
    .from(saleLines)
    .where(eq(saleLines.saleId, saleId))
    .orderBy(saleLines.lineNo);
  return rows.map((line) => {
    const quantity = thousandthsToDecimal(line.quantity);
    return {
      sentNutrition: null,
      sent: false,
      lineNo: line.lineNo,
      name: line.name,
      variantName: line.variantName,
      quantity,
      ...filedLineUnit(line, quantity),
      total: centsToDecimal(line.gross ?? line.total),
      listUnitPrice: null,
      creditedTo: null,
    };
  });
}

function invoiceReference(invoice: {
  id: string;
  code: string;
  number: number;
  issuedAt: string;
}): OrderInvoiceReference {
  return {
    saleId: invoice.id,
    number: formatInvoiceNumber(invoice.code, invoice.number),
    issuedAt: invoice.issuedAt,
  };
}

async function readInvoices(tx: Transaction, saleId: string): Promise<OrderInvoice[]> {
  // The customer as the invoice's newest version (`latestVersionIdSql`) names them.
  const latest = alias(sales, "latest_version");
  const base = await tx
    .select({
      id: sales.id,
      counterpartyTaxId: latest.counterpartyTaxId,
      identifierType: latest.counterpartyIdentifierType,
      identifierCountryCode: latest.counterpartyIdentifierCountryCode,
      counterpartyLegalName: latest.counterpartyLegalName,
      counterpartyCountryCode: latest.counterpartyCountryCode,
      counterpartyAddress: latest.counterpartyAddress,
      taxpayerDomicile: sales.taxpayerDomicile,
      number: sales.invoiceNumber,
      code: invoiceSeries.code,
      issuedAt: sales.issuedAt,
      total: sales.total,
      deducted: deductedBySql(sql`${sales}.id`).mapWith(Number),
      rungBy: persons.displayName,
      source: sales.source,
      operatorId: sales.operatorId,
    })
    .from(sales)
    .innerJoin(latest, eq(latest.id, latestVersionIdSql(sql`${sales.id}`)))
    .innerJoin(invoiceSeries, eq(invoiceSeries.id, sales.seriesId))
    .leftJoin(persons, eq(persons.id, sales.operatorId))
    .where(eq(sales.id, saleId));
  const correctives = await tx
    .select({
      id: sales.id,
      number: sales.invoiceNumber,
      code: invoiceSeries.code,
      issuedAt: sales.issuedAt,
      total: sales.total,
      deducted: deductedBySql(sql`${sales}.id`).mapWith(Number),
      rungBy: persons.displayName,
      givenBack: givenBackSql(sql`${sales}`),
      replacesOriginal: sales.replacesOriginal,
      invoiceType: invoiceTypeSql(),
    })
    .from(sales)
    .innerJoin(invoiceSeries, eq(invoiceSeries.id, sales.seriesId))
    .leftJoin(persons, eq(persons.id, sales.operatorId))
    .where(
      or(
        correctivesOf(sql`${sales}`, sql`${saleId}`),
        and(eq(sales.correctsSaleId, saleId), eq(sales.replacesOriginal, true)),
      ),
    )
    .orderBy(sales.issuedAt, sql`${sales}.rowid`);
  const replacements = correctives.filter((invoice) => invoice.replacesOriginal);
  const corrections = correctives.filter((invoice) => !invoice.replacesOriginal);
  const cancelling = await cancellingIds(
    tx,
    corrections.map((invoice) => invoice.id),
  );
  return [
    ...base.map((invoice): OrderInvoice => ({
      kind: "invoice",
      invoiceType: invoice.counterpartyTaxId === null ? "F2" : "F1",
      ...(invoice.counterpartyTaxId !== null && invoice.taxpayerDomicile !== null
        ? { taxpayerDomicile: invoice.taxpayerDomicile }
        : {}),
      ...(invoice.counterpartyTaxId !== null &&
      invoice.counterpartyLegalName !== null &&
      invoice.counterpartyCountryCode !== null &&
      invoice.counterpartyAddress !== null
        ? {
            recipient: {
              taxId: invoice.counterpartyTaxId,
              ...storedRecipientIdentifier(invoice.identifierType, invoice.identifierCountryCode),
              legalName: invoice.counterpartyLegalName,
              countryCode: invoice.counterpartyCountryCode,
              address: invoice.counterpartyAddress,
            },
          }
        : {}),
      ...invoiceReference(invoice),
      total: centsToDecimal(invoice.total),
      ...(invoice.deducted && { orderAmount: centsToDecimal(invoice.total + invoice.deducted) }),
      rungBy: invoice.rungBy,
      ...(invoice.source === "business_day_close" && invoice.operatorId === null
        ? { closedByBox: true as const }
        : {}),
    })),
    ...replacements.map((invoice): OrderInvoice => ({
      kind: "replacement",
      invoiceType: invoice.invoiceType,
      ...invoiceReference(invoice),
      total: centsToDecimal(invoice.total),
      rungBy: invoice.rungBy,
    })),
    ...corrections.map((invoice): OrderInvoice => ({
      kind: "corrective",
      ...(invoice.givenBack ? { givenBack: true as const } : {}),
      ...(cancelling.has(invoice.id) ? { cancellation: true as const } : {}),
      invoiceType: invoice.invoiceType,
      ...invoiceReference(invoice),
      total: centsToDecimal(invoice.total),
      ...(invoice.deducted && { orderAmount: centsToDecimal(invoice.total + invoice.deducted) }),
      rungBy: invoice.rungBy,
    })),
  ];
}

async function readAdvanceInvoices(tx: Transaction, billId: string) {
  const advances = await tx
    .select({ id: sales.id })
    .from(billAdvances)
    .innerJoin(sales, eq(sales.id, billAdvances.advanceSaleId))
    .where(eq(billAdvances.workingOrderId, billId))
    .orderBy(sales.issuedAt, sql`${sales}.rowid`);
  const advanceInvoices: OrderInvoice[] = [];
  for (const { id } of advances) advanceInvoices.push(...(await readInvoices(tx, id)));
  for (const invoice of advanceInvoices) {
    if (invoice.kind === "invoice") continue;
    const sent = await readReceiptEmailDeliveries(tx, invoice.saleId, { emailAvailable: false });
    const late = sent.history.some((attempt) => attempt.lateSuccess);
    if (sent.current?.status === "failed" && !sent.originalCompleted && !late)
      invoice.undelivered = true;
  }
  return advances.length ? { advanceInvoices } : {};
}

async function readReissues(tx: Transaction, saleId: string) {
  const links = await tx
    .select({ creditId: saleReissues.creditSaleId, invoiceId: saleReissues.invoiceSaleId })
    .from(saleReissues)
    .where(eq(saleReissues.originalSaleId, saleId))
    .orderBy(
      eq(saleReissues.invoiceSaleId, standingDocumentId(sql`${saleId}`, "invoice")),
      saleReissues.invoiceSaleId,
    );
  const pairs: OrderReissue[] = [];
  for (const link of links) pairs.push(await readPair(tx, link));
  const reissue = pairs.pop() ?? null;
  return pairs.length ? { reissue, otherReissues: pairs } : { reissue };
}

async function readPair(
  tx: Transaction,
  link: { creditId: string; invoiceId: string },
): Promise<OrderReissue> {
  const documents = await tx
    .select({
      id: sales.id,
      number: sales.invoiceNumber,
      code: invoiceSeries.code,
      correctsSaleId: sales.correctsSaleId,
      replacesOriginal: sales.replacesOriginal,
      issuedAt: sales.issuedAt,
      ...customerColumns,
    })
    .from(sales)
    .innerJoin(invoiceSeries, eq(invoiceSeries.id, sales.seriesId))
    .where(
      or(
        inArray(sales.id, [link.creditId, link.invoiceId]),
        and(eq(sales.correctsSaleId, link.creditId), eq(sales.replacesOriginal, true)),
      ),
    );
  const credit = documents.find((document) => document.id === link.creditId)!;
  const invoice = documents.find((document) => document.id === link.invoiceId)!;
  const replacement = documents.find(
    (document) => document.correctsSaleId === link.creditId && document.replacesOriginal,
  );
  const was = storedCounterparty(credit);
  // `sale_reissues_check_pair` (`packages/db/triggers/core.sql`) refuses a link whose invoice
  // names no customer.
  const now = storedCounterparty(invoice)!;
  return {
    ...(was !== null && (sameCustomer(was, now) ? { correctedDetails: true } : { moved: true })),
    invoice: { ...invoiceReference(invoice), customer: now.legalName },
    credit: {
      ...invoiceReference(credit),
      replacement: replacement === undefined ? null : invoiceReference(replacement),
    },
  };
}

async function readTenders(tx: Transaction, saleId: string): Promise<OrderTender[]> {
  const rows = await tx
    .select({
      id: tenders.id,
      method: tenders.method,
      amount: tenders.amount,
      tip: tenders.tipAmount,
      tipUsed: tipUsedSql(sql`${billPayments}`),
    })
    .from(tenders)
    .leftJoin(billPayments, eq(billPayments.id, tenders.billPaymentId))
    .where(eq(tenders.saleId, saleId))
    .orderBy(tenders.settledAt, sql`${tenders}.rowid`);
  if (rows.length === 0) return [];
  const refunds = await tx
    .select()
    .from(refundRows)
    .where(and(eq(refundRows.saleId, saleId), not(tipUsedSql(sql`${refundRows}`))))
    .orderBy(refundRows.createdAt, sql`${refundRows}.rowid`);
  const orderRefundOf = await orderRefundMapper(tx, refunds);
  const places = rows.some((tender) => tender.method === "other")
    ? await advancePlacesOf(tx, [saleId], Date.now())
    : undefined;
  const place = places?.get(saleId)?.place;
  const bookingMethod =
    place === undefined ? "other" : place === "outside_waitron" ? place : "cash";
  return rows.map((tender) => {
    const own = refunds
      .filter((refund) => refund.tenderId === tender.id && !arrivedLate(refunds, refund))
      .map(orderRefundOf);
    return {
      method: tender.method === "other" ? bookingMethod : tender.method,
      amount: centsToDecimal(tender.amount),
      tip: centsToDecimal(tender.tip),
      // What was given back from a tip used is listed with the payment the tip came from.
      ...(own.length === 0 || tender.tipUsed ? {} : { refunds: own }),
    };
  });
}

async function orderRefundMapper(tx: Transaction, refunds: RefundRow[]) {
  const names = await billStaffNames(
    tx,
    refunds.flatMap((r) => [r.requestedBy, r.attestedBy, r.reviewedBy]).filter((id) => id !== null),
  );
  return (row: RefundRow): OrderRefund => {
    const original = row.lateRefundOf ? refunds.find((r) => r.id === row.lateRefundOf) : undefined;
    return {
      ...refundDecision(tx, original ? { ...row, sentAt: original.sentAt } : row, names),
      ...(row.requestedBy !== null && { by: names.get(row.requestedBy)! }),
      method: row.method,
      applied: centsToDecimal(row.appliedAmount),
      tip: centsToDecimal(row.tipAmount),
      state: row.state,
      reason: row.reason,
      ...(row.note && { note: row.note }),
      createdAt: original?.createdAt ?? row.createdAt,
    };
  };
}

/** The bill's payments. A tip used for the bill counts as bill money of the payment it came from:
 * the payment made with it is left out, and what was given back from that is listed on the first of
 * those. */
async function readBillPayments(
  tx: Transaction,
  billId: string,
  saleId: string | null,
): Promise<OrderBillPayment[]> {
  const payments = await tx
    .select({
      id: billPayments.id,
      note: advancePlaces.note,
      fingerprint: billPayments.fingerprint,
      method: billPayments.method,
      bookingId: billPayments.bookingId,
      state: billPayments.state,
      applied: billPayments.applied,
      held: billPayments.held,
      tip: billPayments.tip,
      createdAt: billPayments.createdAt,
    })
    .from(billPayments)
    .leftJoin(billAdvances, eq(billAdvances.billPaymentId, billPayments.id))
    .leftJoin(advancePlaces, eq(advancePlaces.advanceSaleId, billAdvances.advanceSaleId))
    .where(eq(billPayments.workingOrderId, billId))
    .orderBy(billPayments.createdAt, sql`${billPayments}.rowid`);
  const refunds = await refundsOfPayments(
    tx,
    payments.map((payment) => payment.id),
  );
  const orderRefundOf = await orderRefundMapper(tx, refunds);
  // With no refund of the tip to name its payment, the payment made with it is listed as stored.
  const first = refunds.find(isTipUsed)?.paymentId;
  const made = first === undefined ? [] : payments.filter(isTipUsed);
  return payments.flatMap((payment) => {
    if (made.includes(payment)) return [];
    const from = payment.id === first ? [payment, ...made] : [payment];
    const own = refunds.filter((refund) => from.some(({ id }) => id === refund.paymentId));
    const all = from.reduce((sum, row) => sum + row.tip, 0);
    const tip = own.reduce((sum, row) => (isTipUsed(row) ? sum - row.tipAmount : sum), all);
    return {
      ...(payment.note && { note: payment.note }),
      method: payment.method,
      ...(payment.bookingId !== null && { booking: true as const }),
      state: payment.state,
      applied: centsToDecimal(receivedBeforeTip(payment) + payment.tip - tip),
      tip: centsToDecimal(tip),
      createdAt: payment.createdAt,
      refunds: own
        // A refund on `saleId` is listed under that sale's tender, but one of `made` here.
        .filter(
          (refund) =>
            !isTipUsed(refund) &&
            !arrivedLate(refunds, refund) &&
            (refund.saleId === null || refund.saleId !== saleId || refund.paymentId !== payment.id),
        )
        .map(orderRefundOf),
    };
  });
}

async function readParty(
  tx: Transaction,
  partyId: string,
  tables: string[],
): Promise<OrderParty | null> {
  const [party] = await tx
    .select({
      name: parties.name,
      guestCount: parties.guestCount,
      openedAt: parties.openedAt,
      closedAt: parties.closedAt,
      openedBy: parties.openedBy,
      openedByCustomer: parties.openedByCustomer,
      closedBy: parties.closedBy,
      closedAtDayClose: parties.closedAtDayClose,
    })
    .from(parties)
    .where(eq(parties.id, partyId));
  if (party === undefined) return null;
  const ids = [party.openedBy, party.closedBy].filter((id): id is string => id !== null);
  const names =
    ids.length === 0
      ? []
      : await tx
          .select({ id: persons.id, name: persons.displayName })
          .from(persons)
          .where(inArray(persons.id, ids));
  const nameOf = (id: string | null) => names.find((person) => person.id === id)?.name ?? null;
  return {
    name: party.name,
    guestCount: party.guestCount,
    openedAt: party.openedAt,
    closedAt: party.closedAt,
    openedBy: nameOf(party.openedBy),
    ...(party.openedByCustomer ? { openedByCustomer: true as const } : {}),
    ...(party.closedAt !== null && party.closedBy === null
      ? { closedAutomatically: true as const }
      : {}),
    ...(party.closedAtDayClose ? { closedAtDayClose: true as const } : {}),
    closedBy: nameOf(party.closedBy),
    tables,
  };
}

async function readDeparture(tx: Transaction, billId: string): Promise<OrderDeparture | null> {
  const [departure] = await tx
    .select({
      recordedAt: unpaidDepartures.recordedAt,
      reason: unpaidDepartures.reason,
      recordedBy: unpaidDepartures.recordedBy,
      authorizedBy: unpaidDepartures.authorizedBy,
      amount: unpaidDepartures.amount,
    })
    .from(unpaidDepartures)
    .where(standingDeparture(unpaidDepartures, billId));
  if (departure === undefined) return null;
  const names = await tx
    .select({ id: persons.id, name: persons.displayName })
    .from(persons)
    .where(
      inArray(
        persons.id,
        [departure.recordedBy, departure.authorizedBy].filter((id) => id !== null),
      ),
    );
  const nameOf = (id: string | null) => names.find((person) => person.id === id)?.name ?? null;
  return {
    recordedAt: departure.recordedAt,
    reason: departure.reason,
    recordedBy: nameOf(departure.recordedBy),
    authorizedBy: nameOf(departure.authorizedBy),
    ...(departure.recordedBy === null ? { closedByBox: true as const } : {}),
    amount: centsToDecimal(departure.amount),
  };
}

async function readReprints(tx: Transaction, saleId: string): Promise<OrderReprint[]> {
  const rows = await tx
    .select({
      requestedAt: receiptReprints.requestedAt,
      personId: receiptReprints.personId,
      personName: persons.displayName,
      printerName: printers.name,
    })
    .from(receiptReprints)
    .innerJoin(printJobs, eq(printJobs.id, receiptReprints.printJobId))
    .innerJoin(printers, and(isReceiptPrinter(), eq(printers.id, printJobs.printerId)))
    .leftJoin(persons, eq(persons.id, receiptReprints.personId))
    .where(and(eq(receiptReprints.saleId, saleId), eq(printJobs.receiptCopy, true)))
    .orderBy(receiptReprints.requestedAt, sql`${receiptReprints}.rowid`);
  return rows;
}
