import { randomUUID } from "node:crypto";
import { asc, eq, sql } from "drizzle-orm";
import { listAdjustmentReasons } from "@waitron/adjustments";
import { expect, vi } from "vitest";
import {
  billAdvances,
  invoiceCorrections,
  invoiceSeries,
  refunds,
  sales,
  taxpayer,
  tenders,
  withTransaction,
  workingOrders,
  type Database,
  type StagedInvoiceDelivery,
} from "@waitron/db";
import { formatInvoiceNumber } from "@waitron/core";
import { filedInvoiceOf, filedInvoicesOf } from "@waitron/fiscal-verifactu/test/invoice-records.js";
import { createCategory, createProduct } from "@waitron/menu";
import { receiptLabelsFor } from "@waitron/country-packs";
import { localCalendarDate, type Dining } from "@waitron/shared";
import type { Hono } from "hono";
import type { BillPaymentRequest } from "../bill-payment-types.js";
import type { GiveBackView } from "../give-back-read.js";
import { sweepInvoiceCorrections } from "../invoice-correction-alerts.js";
import { receiptDayNumeric } from "../receipt-dates.js";
import { formatReceipt } from "../receipt-ticket.js";
import type { TillSaleResult } from "../till-sale.js";
import { readTransactionReceipt } from "../transaction-receipt.js";
import { createTable } from "./live-table.js";
import { fireAll, openPartyTab } from "./serve-line.js";
import { offerProducts } from "./zone-offers.js";
import { printedLines, withoutRules } from "./decode-ticket.js";
import { testTradingAdmission } from "./trading-admission.js";
import { inTx, provisionBillVenue, send, type Answer, type BillVenue } from "./bill-venue.js";

// Bills that take advances off their invoice (advances plan, worked examples 1, 2, 6 and 8, and a
// reopened bill's 72/20/52), each at a table of its own, against a venue that files real
// Veri*Factu records.
const DISHES: {
  name: string;
  price: string;
  takeawayVatRate: string;
}[] = [
  { name: "Tasting menu", price: "120.00", takeawayVatRate: "10.00" },
  { name: "Bread roll", price: "1.05", takeawayVatRate: "10.00" },
  { name: "Salad bowl", price: "20.00", takeawayVatRate: "10.00" },
  { name: "Seafood platter", price: "30.05", takeawayVatRate: "10.00" },
  { name: "Snack", price: "4.00", takeawayVatRate: "10.00" },
  { name: "Side", price: "6.00", takeawayVatRate: "10.00" },
  { name: "Wine box", price: "25.00", takeawayVatRate: "21.00" },
  { name: "Wine", price: "10.00", takeawayVatRate: "21.00" },
  { name: "Wine case", price: "80.00", takeawayVatRate: "21.00" },
  { name: "Grill for two", price: "72.00", takeawayVatRate: "10.00" },
  { name: "Burger", price: "16.50", takeawayVatRate: "10.00" },
  { name: "Salad", price: "11.00", takeawayVatRate: "10.00" },
  { name: "Bottle of wine", price: "22.00", takeawayVatRate: "21.00" },
  { name: "Soup bowl", price: "9.00", takeawayVatRate: "10.00" },
  { name: "Small plate", price: "5.00", takeawayVatRate: "10.00" },
  { name: "Ham croquettes", price: "7.80", takeawayVatRate: "10.00" },
  { name: "House paella", price: "18.90", takeawayVatRate: "10.00" },
  { name: "Bread basket", price: "2.20", takeawayVatRate: "10.00" },
];

export const spanish = receiptLabelsFor("es-ES");

/** The line a Spanish receipt prints beneath an advance taken off: its own base and VAT. */
export function ownFigures(base: string, rate: string, tax: string): string {
  return spanish.advanceOwnFigures
    .replace("{base}", base)
    .replace("{rate}", rate)
    .replace("{tax}", tax);
}

export interface AdvanceVenue {
  venue: BillVenue;
  offerFor(name: string): string;
}

export async function provisionAdvanceVenue(db: Database): Promise<AdvanceVenue> {
  const venue = await provisionBillVenue(db);
  await inTx(venue, (tx) =>
    tx.update(taxpayer).set({ taxpayerDomicile: "Calle Fiscal 8, Madrid" }),
  );
  const ids = new Map<string, string>();
  const offers = await inTx(venue, async (tx) => {
    const category = await createCategory(tx, { name: "Advance dishes" });
    for (const dish of DISHES) {
      const product = await createProduct(tx, {
        categoryId: category.id,
        name: dish.name,
        customerName: { es: `${dish.name} (customer)` },
        kitchenName: dish.name.toUpperCase(),
        pricingUnit: "each",
        unitPrice: dish.price,
        takeawayVatRate: dish.takeawayVatRate,
      });
      ids.set(dish.name, product.id);
    }
    return offerProducts(tx, { zone: { zoneId: venue.zoneId }, orderStart: "table" });
  });
  return { venue, offerFor: (name) => offers.offerFor(ids.get(name)!) };
}

/** A dish by name, or by name and quantity. */
type Ordered = string | readonly [name: string, quantity: string];

/** The steps of a bill with advances, on the venue `current()` answers once set up. */
export function advanceBills(current: () => AdvanceVenue) {
  const venue = () => current().venue;

  /** The administrator's PIN, given where a step needs their permission. */
  const adminOverride = () => ({ personId: venue().adminId, pin: "1234" });

  /** A party at a fresh table whose bill carries one line per named dish, one of each unless a
   * dish is given as its name and quantity, its dishes sent. */
  function seated(...names: Ordered[]): Promise<string> {
    return seatedFor("eat_in", names);
  }

  /** {@link seated}, the bill taken away: each dish files at its product's takeaway rate. */
  function seatedTakeaway(...names: Ordered[]): Promise<string> {
    return seatedFor("takeaway", names);
  }

  function seatedFor(dining: Dining, names: Ordered[]): Promise<string> {
    return withTransaction(venue().db, async (tx) => {
      const table = await createTable(tx, {
        label: `R-${randomUUID().slice(0, 8)}`,
        zoneId: venue().zoneId,
      });
      const { tabId } = await openPartyTab(tx, venue().cfg, {
        tableId: table.id,
        lines: names.map((dish) => {
          const [name, quantity] = typeof dish === "string" ? [dish, "1"] : dish;
          return { menuItemId: current().offerFor(name), quantity };
        }),
      });
      if (dining !== "eat_in") {
        await tx.update(workingOrders).set({ dining }).where(eq(workingOrders.id, tabId));
      }
      await fireAll(tx, venue().cfg, tabId);
      return tabId;
    });
  }

  function cash(
    billId: string,
    amount: string,
    extra: Record<string, unknown> = {},
    app: Hono = venue().app,
  ) {
    const body = {
      submissionId: randomUUID(),
      kind: "contribution",
      amount,
      method: "cash",
      tendered: amount,
      applied: amount,
      tip: "0.00",
      ...extra,
    } as BillPaymentRequest;
    return send(app, venue().cookie, "POST", `/api/working-orders/${billId}/payments`, body);
  }

  /** A cash advance of `amount` whose payer wants their own receipt, sent to `app`; its sale's id. */
  async function advance(billId: string, amount: string, app?: Hono): Promise<string> {
    const paid = await cash(billId, amount, { ownReceipt: true }, app);
    expect(paid.status, JSON.stringify(paid.json)).toBe(200);
    const rows = await inTx(venue(), (tx) =>
      tx.select().from(billAdvances).where(eq(billAdvances.workingOrderId, billId)),
    );
    return rows.at(-1)!.advanceSaleId;
  }

  async function advancesOf(billId: string): Promise<string[]> {
    const rows = await inTx(venue(), (tx) =>
      tx
        .select({ id: billAdvances.advanceSaleId })
        .from(billAdvances)
        .where(eq(billAdvances.workingOrderId, billId)),
    );
    return rows.map((row) => row.id);
  }

  /** A payment on account of `amount` on the bill `billId`, by card, hand-keyed unless `entry`
   * says the card reader took it; its sale's id. */
  async function cardDeposit(
    billId: string,
    amount: string,
    entry: "manual" | "reader" = "manual",
    invoice?: object | false,
  ): Promise<string> {
    const earlier = await advancesOf(billId);
    const paid = await cash(billId, amount, {
      ownReceipt: true,
      method: "card",
      entry,
      tendered: undefined,
      ...(invoice && { invoice }),
    });
    expect(paid.status, JSON.stringify(paid.json)).toBe(200);
    return (await advancesOf(billId)).find((id) => !earlier.includes(id))!;
  }

  /** The A1885 Route A plan's §1 table: €71.50 of dishes at 10%, a €22.00 deposit (S/90) taken
   * off and €49.50 paid on the night (S/101), each in cash or by hand-keyed card. */
  async function exampleTable(deposit: "cash" | "card", rest: "cash" | "card" = "cash") {
    const billId = await seated("Burger", "Salad", "Bottle of wine", "Bottle of wine");
    const advanceId =
      deposit === "cash" ? await advance(billId, "22.00") : await cardDeposit(billId, "22.00");
    if (rest === "cash") await payRest(billId, "49.50");
    else {
      const paid = await cash(billId, "49.50", {
        method: "card",
        entry: "manual",
        tendered: undefined,
      });
      expect(paid.status, JSON.stringify(paid.json)).toBe(200);
    }
    return { saleId: await restId(billId), advanceId };
  }

  /** Give money back's preview of `body` on `saleId`, nothing extra and in cash unless `body`
   * says otherwise. */
  function previewGiveBack(saleId: string, body: Record<string, unknown>, cookie?: string) {
    return send(
      venue().app,
      cookie ?? venue().cookie,
      "POST",
      `/api/transactions/${saleId}/give-back/preview`,
      { extra: "0.00", way: "cash", ...body },
    );
  }

  /** Gives `amount` of `saleId` back as goodwill on `way` through Give money back, as its preview
   * answers, a card's refund confirmed as hand-keyed, pressed under `cookie`; the press's answer,
   * once it is checked to have succeeded. */
  async function giveBack(saleId: string, amount: string, way = "cash", cookie?: string) {
    const given = await press(
      saleId,
      {
        ...(await pressBody(saleId, amount, way)),
        ...(way === "cash" ? {} : { manualConfirmed: true }),
      },
      cookie,
    );
    expect(given.status, JSON.stringify(given.json)).toBe(200);
    return given;
  }

  function refundsOf(saleId: string) {
    return inTx(venue(), (tx) =>
      tx
        .select({ appliedAmount: refunds.appliedAmount, state: refunds.state })
        .from(refunds)
        .where(eq(refunds.saleId, saleId)),
    );
  }

  /** Stages `invoiceDelivery` on the bill, as a choice made earlier would have. */
  function stage(billId: string, invoiceDelivery: StagedInvoiceDelivery) {
    return inTx(venue(), (tx) =>
      tx.update(workingOrders).set({ invoiceDelivery }).where(eq(workingOrders.id, billId)),
    );
  }

  /** Pays `amount`, the rest of the bill, and answers the rest's invoice as the route printed it. */
  async function payRest(billId: string, amount: string): Promise<TillSaleResult> {
    const paid: Answer = await cash(billId, amount);
    expect(paid.status, JSON.stringify(paid.json)).toBe(200);
    return paid.json.invoice as TillSaleResult;
  }

  async function restId(billId: string): Promise<string> {
    const [sale] = await inTx(venue(), (tx) =>
      tx.select({ id: sales.id }).from(sales).where(eq(sales.workingOrderId, billId)),
    );
    return sale!.id;
  }

  /** The advance's number and issue day as its own ticket prints them. */
  async function advanceFacts(
    saleId: string,
  ): Promise<{ invoiceNumber: string; issuedOn: string }> {
    const [row] = await inTx(venue(), (tx) =>
      tx
        .select({ sale: sales, code: invoiceSeries.code })
        .from(sales)
        .innerJoin(invoiceSeries, eq(invoiceSeries.id, sales.seriesId))
        .where(eq(sales.id, saleId)),
    );
    return {
      invoiceNumber: formatInvoiceNumber(row!.code, row!.sale.invoiceNumber),
      issuedOn: localCalendarDate(new Date(row!.sale.issuedAt), row!.sale.issuedOffsetMinutes),
    };
  }

  /** The Spanish words of the line taking off `advanceSaleId`. */
  async function caption(advanceSaleId: string): Promise<string> {
    const { invoiceNumber, issuedOn } = await advanceFacts(advanceSaleId);
    return spanish.advanceTakenOff
      .replace("{paymentOnAccount}", spanish.paymentOnAccount)
      .replace("{number}", invoiceNumber)
      .replace("{date}", receiptDayNumeric(issuedOn, "es-ES"));
  }

  function readTicket(saleId: string): Promise<TillSaleResult> {
    return inTx(venue(), (tx) => readTransactionReceipt(venue().backend, tx, venue().cfg, saleId));
  }

  /** The one filed record of `saleId`, with no error from `@waitron/verifactu`'s `validate`, as
   * sorted rate/base/tax rows. */
  function recordBreakdown(saleId: string): string[][] {
    const records = filedInvoicesOf(venue().db, saleId, new Date());
    expect(records).toHaveLength(1);
    expect(records[0]!.errors).toEqual([]);
    return records[0]!.breakdown.map((row) => [...row]).sort();
  }

  /** The press for `amount` of `saleId` on `way`, as its preview answers it: what `giveBack`
   * sends, less a card's hand-keyed confirmation, to be sent again as a till does after a timeout. */
  async function pressBody(
    saleId: string,
    amount: string,
    way = "cash",
    ask: Record<string, unknown> = {},
  ) {
    const request = { purpose: "goodwill", amount, extra: "0.00", way, ...ask };
    const shown = await previewGiveBack(saleId, request);
    expect(shown.status, JSON.stringify(shown.json)).toBe(200);
    const [reason] = await inTx(venue(), (tx) => listAdjustmentReasons(tx));
    return {
      ...request,
      reasonId: reason!.id,
      note: "Money given back",
      expected: shown.json.parts,
      refundsSeen: (await viewOf(saleId)).refundIds,
      submissionIds: {
        refund: randomUUID(),
        extra: randomUUID(),
        correction: randomUUID(),
        leg: randomUUID(),
      },
      override: adminOverride(),
    };
  }

  const press = (saleId: string, body: Record<string, unknown>, cookie?: string) =>
    send(
      venue().app,
      cookie ?? venue().cookie,
      "POST",
      `/api/transactions/${saleId}/give-back`,
      body,
    );

  async function viewOf(saleId: string): Promise<GiveBackView> {
    const read = await send(
      venue().app,
      venue().cookie,
      "GET",
      `/api/transactions/${saleId}/give-back`,
    );
    expect(read.status, JSON.stringify(read.json)).toBe(200);
    return read.json as unknown as GiveBackView;
  }

  async function tenderOf(saleId: string): Promise<string> {
    const [row] = await inTx(venue(), (tx) =>
      tx.select({ id: tenders.id }).from(tenders).where(eq(tenders.saleId, saleId)),
    );
    return row!.id;
  }

  async function correctionsOf(saleId: string) {
    return inTx(venue(), (tx) =>
      tx
        .select({
          id: invoiceCorrections.id,
          state: invoiceCorrections.state,
          correctiveSaleId: invoiceCorrections.correctiveSaleId,
        })
        .from(invoiceCorrections)
        .where(eq(invoiceCorrections.originalSaleId, saleId))
        .orderBy(asc(invoiceCorrections.createdAt)),
    );
  }

  /** The correctives filed against `saleId`, in number order. */
  function correctivesAgainst(saleId: string) {
    return inTx(venue(), (tx) =>
      tx
        .select({ id: sales.id, number: sales.invoiceNumber, seriesId: sales.seriesId })
        .from(sales)
        .where(eq(sales.correctsSaleId, saleId))
        .orderBy(asc(sales.invoiceNumber)),
    );
  }

  /** In cents, what the bill's payments still hold after their refunds, and what its receipt, its
   * advances' receipts and every corrective of one of them declare. */
  function keptAndDeclared(billId: string) {
    const [money] = venue().db.all<{ kept: number; declared: number }>(sql`
      with own as (select id from sales where working_order_id = ${billId}
          union select advance_sale_id from bill_advances where working_order_id = ${billId}),
        ids as (select id from own
          union select id from sales where corrects_sale_id in (select id from own))
      select (select coalesce(sum(applied), 0) from bill_payments
               where working_order_id = ${billId} and state = 'received')
           - (select coalesce(sum(r.applied_amount), 0) from refunds r
                join tenders t on t.id = r.tender_id
               where r.state = 'completed' and t.sale_id in (select id from ids)) as kept,
             (select sum(total) from sales where id in (select id from ids)) as declared`);
    return money!;
  }

  /** The filed record of `saleId` as kind, kind of correction, total and the numbers it names,
   * once `@waitron/verifactu`'s `validate` finds no error in it. */
  async function filedAs(saleId: string) {
    expect(filedInvoicesOf(venue().db, saleId, new Date()).map((record) => record.errors)).toEqual([
      [],
    ]);
    const record = filedInvoiceOf(venue().db, saleId);
    return {
      kind: `${record.kind} ${record.correctionKind}`,
      total: record.total,
      names: record.corrects.map((invoice) => invoice.number),
    };
  }

  /** What the correctives of `saleId` and of each of `advanceIds` file, as {@link filedAs}. */
  async function backOutFiled(saleId: string, advanceIds: readonly string[]) {
    const filed = async (id: string) =>
      Promise.all((await correctivesAgainst(id)).map((corrective) => filedAs(corrective.id)));
    return {
      table: await filed(saleId),
      advances: await Promise.all(advanceIds.map(filed)),
    };
  }

  const numberOf = async (saleId: string) => (await advanceFacts(saleId)).invoiceNumber;

  async function integrityIssues() {
    return (await inTx(venue(), (tx) => venue().backend.checkIntegrity(tx, venue().cfg.nodeId)))
      .issues;
  }

  /** The till's refund of `amount` on the deposit `advanceId`'s card toward the open correction of
   * `saleId`, confirmed as hand-keyed. */
  async function depositCardRefund(saleId: string, advanceId: string, amount: string) {
    const answer = await send(
      venue().app,
      venue().cookie,
      "POST",
      `/api/transactions/${advanceId}/refunds`,
      {
        submissionId: randomUUID(),
        tenderId: await tenderOf(advanceId),
        appliedAmount: amount,
        tipAmount: "0.00",
        reason: "Sent back",
        manualConfirmed: true,
        invoiceCorrectionId: (await correctionsOf(saleId)).find((row) => row.state === "open")!.id,
        override: adminOverride(),
      },
    );
    expect(answer.status, JSON.stringify(answer.json)).toBe(200);
  }

  /** Runs every automatic filing and alert to its end, as the box's sweep does. */
  const sweep = () =>
    sweepInvoiceCorrections(
      {
        db: venue().db,
        backend: venue().backend,
        clock: venue().clock,
        admission: testTradingAdmission(),
        cfg: venue().cfg,
      },
      venue().clock.now().instant,
    );

  const readCorrection = (id: string) =>
    send(venue().app, venue().cookie, "GET", `/api/invoice-corrections/${id}`);

  /** File now on the correction `id`, confirming `expectedSplit`, under the administrator's PIN. */
  const fileNow = (id: string, expectedSplit: unknown) =>
    send(venue().app, venue().cookie, "POST", `/api/invoice-corrections/${id}/file`, {
      expectedSplit,
      override: adminOverride(),
    });

  return {
    seated,
    seatedTakeaway,
    cash,
    advance,
    advancesOf,
    cardDeposit,
    exampleTable,
    previewGiveBack,
    giveBack,
    refundsOf,
    payRest,
    restId,
    advanceFacts,
    caption,
    readTicket,
    recordBreakdown,
    stage,
    pressBody,
    press,
    viewOf,
    tenderOf,
    correctionsOf,
    correctivesAgainst,
    keptAndDeclared,
    filedAs,
    backOutFiled,
    numberOf,
    integrityIssues,
    depositCardRefund,
    sweep,
    readCorrection,
    fileNow,
  };
}

const squeezed = (line: string) => line.replace(/\s+/g, " ").trim();

/** Printed lines, spaces squeezed, each amount that wrapped onto a line of its own joined back to
 * the caption it belongs to. */
export function entries(bytes: Uint8Array): string[] {
  const joined: string[] = [];
  for (const line of withoutRules(printedLines(bytes)).map(squeezed)) {
    if (/^-?[\d.]+,\d\d( [A-Z])?$/.test(line) && joined.length > 0)
      joined.push(`${joined.pop()} ${line}`);
    else joined.push(line);
  }
  return joined;
}

/** The entries `ticket` prints on 80mm paper, in its own language. */
export function printed(ticket: TillSaleResult, duplicate = false): string[] {
  const bytes = formatReceipt({
    result: ticket,
    issuer: ticket.issuer ?? { venueName: "Venue", nif: "B12345678" },
    receipt: {},
    invoiceLocale: ticket.locale,
    namesLocale: ticket.namesLocale,
    duplicate,
    printer: { paperWidth: "80mm", resolution: "180dpi" },
  });
  return entries(bytes);
}

export function trackRefundChecks(card: AdvanceVenue["venue"]["card"]) {
  let active = 0;
  let peak = 0;
  vi.spyOn(card, "lookupRefund").mockImplementation(async () => {
    peak = Math.max(peak, ++active);
    await new Promise<void>((done) => setImmediate(done));
    active--;
    return { kind: "unreachable" as const };
  });
  return () => peak;
}
