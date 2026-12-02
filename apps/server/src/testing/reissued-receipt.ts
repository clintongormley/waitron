import { randomUUID } from "node:crypto";
import { and, eq, isNull, sql } from "drizzle-orm";
import {
  invoiceSeries,
  refunds,
  saleLines,
  sales,
  taxpayer,
  tenders,
  workingOrders,
  withTransaction,
  type Transaction,
} from "@waitron/db";
import {
  previewCorrectionAmounts,
  recordCorrection,
  recordReissue,
  recordSale,
} from "@waitron/core";
import { loginWithPin } from "@waitron/identity";
import { payments } from "@waitron/payments";
import {
  decimal,
  negateDecimal,
  saleId as brandSaleId,
  seriesId as brandSeriesId,
  workingOrderId as brandWorkingOrderId,
} from "@waitron/shared";
import type { SaleId } from "@waitron/shared";
import { inTx, type BillVenue } from "./bill-venue.js";
import { CUSTOMER_TAX_ID } from "./full-invoice-give-back.js";

export interface IssuedDocument {
  saleId: SaleId;
  /** Series code and number, as `S/12`. */
  number: string;
}

export interface ReissuedReceipt {
  receipt: IssuedDocument;
  credit: IssuedDocument;
  fullInvoice: IssuedDocument;
  /** With `refundBeer`: the beer's corrective and the completed card refund paying it back. */
  beerRefund?: { correction: IssuedDocument; refundId: string };
}

export const REISSUE_CUSTOMER = {
  taxId: CUSTOMER_TAX_ID,
  legalName: "Acme SL",
  countryCode: "ES",
  address: "Calle Mayor 2, 28013 Madrid",
};

export const RECEIPT_CARD_LAST4 = "4242";

const LINES = [
  {
    lineNo: 1,
    name: "Beer",
    quantity: "1",
    unitPrice: "2.73",
    vatRate: "10.00",
    lineTotal: "2.73",
    lineGross: "3.00",
  },
  {
    lineNo: 2,
    name: "Chips",
    quantity: "2",
    unitPrice: "2.73",
    vatRate: "10.00",
    lineTotal: "5.45",
    lineGross: "6.00",
  },
];

async function seriesOf(tx: Transaction, venue: BillVenue, purpose: "corrective" | "full") {
  const [row] = await tx
    .select({ id: invoiceSeries.id })
    .from(invoiceSeries)
    .where(and(eq(invoiceSeries.nodeId, venue.cfg.nodeId), eq(invoiceSeries.purpose, purpose)));
  return brandSeriesId(row!.id);
}

async function numbered(tx: Transaction, saleId: string): Promise<IssuedDocument> {
  const [row] = await tx
    .select({ number: sql<string>`${invoiceSeries.code} || '/' || ${sales.invoiceNumber}` })
    .from(sales)
    .innerJoin(invoiceSeries, eq(invoiceSeries.id, sales.seriesId))
    .where(eq(sales.id, saleId));
  return { saleId: brandSaleId(saleId), number: row!.number };
}

/**
 * A receipt made a full invoice on the open bill `billId`. Core's `recordSale` writes the receipt,
 * for one beer (3.00) and two chips (6.00) at 10%, settled by card; the seed itself inserts a
 * captured card payment (provider `cardProvider`, default `fake`) and sets the bill settled. With
 * `refundBeer`, core's `recordCorrection` writes the beer's -3.00 corrective and the seed inserts a
 * completed card refund. Then it gives the taxpayer a domicile if it has none, and core's
 * `recordReissue` writes the credit and the full invoice naming {@link REISSUE_CUSTOMER}.
 */
export async function seedReissuedReceipt(
  venue: BillVenue,
  billId: string,
  options: {
    refundBeer?: boolean;
    cardProvider?: string;
    beforeReissue?: (receiptId: SaleId) => Promise<void>;
  } = {},
): Promise<ReissuedReceipt> {
  const receiptId = await inTx(venue, async (tx) => {
    const [order] = await tx
      .select({ departmentId: workingOrders.departmentId })
      .from(workingOrders)
      .where(eq(workingOrders.id, billId));
    const { saleId } = await recordSale(tx, venue.backend, {
      operationDescription: "Restaurante",
      origin: venue.cfg.origin,
      nodeId: venue.cfg.nodeId,
      seriesId: venue.seriesId,
      workingOrderId: brandWorkingOrderId(billId),
      locale: venue.cfg.locale,
      invoiceLocales: [venue.cfg.locale],
      total: "9.00",
      lines: LINES.map((line) => ({ ...line, descriptions: { [venue.cfg.locale]: line.name } })),
      clock: venue.clock,
      settlement: {
        kind: "immediate",
        tenders: [{ method: "card", amount: "9.00", tipAmount: "0.00", settledAt: new Date() }],
      },
      operatorId: venue.operatorId,
      receipt: {
        departmentId: order!.departmentId,
        guestCount: null,
        tradingName: "",
        printsTradingName: false,
      },
    });
    await tx.insert(payments).values({
      workingOrderId: billId,
      saleId,
      source: "device",
      deviceId: venue.deviceId,
      nodeId: venue.cfg.nodeId,
      provider: options.cardProvider ?? "fake",
      paymentRef: `reissued-${billId}`,
      amount: 900,
      state: "captured",
      cardLast4: RECEIPT_CARD_LAST4,
    });
    await tx.execute(
      sql`update working_orders set status = 'settled', settled_at = ${new Date().toISOString()}
        where id = ${billId}`,
    );
    return saleId;
  });

  const beerRefund =
    options.refundBeer === true ? await refundBeer(venue, receiptId, billId) : undefined;

  await options.beforeReissue?.(receiptId);
  const { creditSaleId, invoiceSaleId } = await reissue(venue, receiptId);
  return inTx(venue, async (tx) => ({
    receipt: await numbered(tx, receiptId),
    credit: await numbered(tx, creditSaleId),
    fullInvoice: await numbered(tx, invoiceSaleId),
    ...(beerRefund === undefined ? {} : { beerRefund }),
  }));
}

/** Core's `recordReissue` of the paid receipt `receiptId`, naming {@link REISSUE_CUSTOMER}, after
 * giving the taxpayer a domicile if it has none. */
export function reissue(venue: BillVenue, receiptId: SaleId) {
  return inTx(venue, async (tx) => {
    await tx
      .update(taxpayer)
      .set({ taxpayerDomicile: "Calle Fiscal 8, 28001 Madrid" })
      .where(isNull(taxpayer.taxpayerDomicile));
    return recordReissue(tx, venue.backend, {
      origin: venue.cfg.origin,
      nodeId: venue.cfg.nodeId,
      receiptSaleId: receiptId,
      receiptSeriesId: venue.seriesId,
      fullSeriesId: await seriesOf(tx, venue, "full"),
      counterparty: {
        taxId: REISSUE_CUSTOMER.taxId,
        legalName: REISSUE_CUSTOMER.legalName,
        countryCode: REISSUE_CUSTOMER.countryCode,
      },
      recipientAddress: REISSUE_CUSTOMER.address,
      operatorId: venue.operatorId,
      clock: venue.clock,
      locale: venue.cfg.locale,
      invoiceLocales: [venue.cfg.locale],
      operationDescription: "Restaurante",
    });
  });
}

async function refundBeer(venue: BillVenue, receiptId: SaleId, billId: string) {
  return withTransaction(venue.db, async (tx) => {
    const session = await loginWithPin(tx, {
      deviceId: venue.deviceId,
      personId: venue.adminId,
      pin: "1234",
    });
    const [beer] = await tx
      .select({ id: saleLines.id })
      .from(saleLines)
      .where(and(eq(saleLines.saleId, receiptId), eq(saleLines.lineNo, 1)));
    const preview = await previewCorrectionAmounts(tx, venue.backend, receiptId, venue.cfg.nodeId, {
      gross: decimal("3.00"),
      lineIds: [beer!.id],
    });
    const { saleId: correctionId } = await recordCorrection(tx, venue.backend, {
      operationDescription: "Restaurante",
      origin: venue.cfg.origin,
      nodeId: venue.cfg.nodeId,
      seriesId: await seriesOf(tx, venue, "corrective"),
      correctsSaleId: receiptId,
      total: negateDecimal(preview.gross),
      lines: preview.lines,
      partialVatBreakdown: preview.vatBreakdown.map(({ rate, base, tax }) => ({
        rate,
        base: negateDecimal(base),
        tax: negateDecimal(tax),
      })),
      authz: { sessionId: session.id },
      clock: venue.clock,
    });
    const [tender] = await tx.select().from(tenders).where(eq(tenders.saleId, receiptId));
    const now = new Date().toISOString();
    const [refund] = await tx
      .insert(refunds)
      .values({
        saleId: receiptId,
        tenderId: tender!.id,
        submissionId: randomUUID(),
        fingerprint: randomUUID(),
        appliedAmount: 300,
        reason: "Beer returned",
        authorizedBy: venue.adminId,
        requestedBy: venue.adminId,
        source: "device",
        deviceId: venue.deviceId,
        nodeId: venue.cfg.nodeId,
        method: "card",
        provider: "fake",
        providerPaymentRef: `reissued-${billId}`,
        state: "completed",
        createdAt: now,
        completedAt: now,
      })
      .returning({ id: refunds.id });
    return { correction: await numbered(tx, correctionId), refundId: refund!.id };
  });
}
