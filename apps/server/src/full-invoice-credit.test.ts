import { TORTE } from "./testing/venue-dessert.js";
import { randomUUID } from "node:crypto";
import { eq, sql } from "drizzle-orm";
import { describe, expect, it, onTestFinished, vi } from "vitest";
import { manifestSets, migrationOptionsFor } from "@waitron/migrations";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import { seedDepartmentReceipt } from "@waitron/db/testing/seed.js";
import {
  invoiceDeliveries,
  personRoles,
  productTakeawayVatRates,
  products,
  readLiveSeriesIdTx,
  roles,
  saleLines,
  sales,
  saleSettlements,
  taxpayer,
  workingOrders,
} from "@waitron/db";
import { listOutstandingSales, recordCorrection } from "@waitron/core";
import {
  correctiveRecipientsOf,
  correctiveRecordsOf,
  filedInvoiceOf,
} from "@waitron/fiscal-verifactu/test/invoice-records.js";
import { seedPersons } from "@waitron/identity/test/person-rows.js";
import { hashPin, loginWithPin } from "@waitron/identity";
import { setTakeawayVatRate } from "@waitron/menu";
import {
  centsToDecimal,
  saleId as brandSaleId,
  seriesId as brandSeriesId,
  thousandthsToDecimal,
} from "@waitron/shared";
import { departments } from "@waitron/venue-service";
import { readBillEditState } from "./bill-editing.js";
import { creditWholeInvoice, readOrderInvoice } from "./cancel-credit.js";
import { readPartyBills } from "./parties.js";
import { reserveInvoiceDelivery } from "./invoice-delivery.js";
import { cancelBillOnTill } from "./testing/cancel-bill.js";
import { correctCustomer } from "./testing/customer-fix.js";
import {
  chooseFullInvoice,
  CUSTOMER_TAX_ID,
  makeFullInvoice,
} from "./testing/full-invoice-give-back.js";
import { inTx, seatedWith, send, statusOf, type Answer } from "./testing/bill-venue.js";
import { provisionOrderVenue, type OrderVenue } from "./testing/order-venue.js";
import * as fixture from "./testing/split-after-print-fixture.js";
import { testTradingAdmission } from "./testing/trading-admission.js";
import { offerProducts } from "./testing/zone-offers.js";
import "./errors.js";

let venue: OrderVenue;
/** A person whose only role grants `sale.rectify`. */
let rectifier: string;
const PIN = "4321";

useVenueDb({
  resetPerTest: false,
  migrations: migrationOptionsFor(manifestSets(), null),
  timeoutMs: 60_000,
  setup: async (db) => {
    venue = await provisionOrderVenue(db);
    await inTx(venue, async (tx) => {
      await offerProducts(tx, { zone: "tables" });
      await tx.update(taxpayer).set({ taxpayerDomicile: "Calle Fiscal 8, Madrid" });
      // An invoice email needs the department's contact address as well as working mail.
      for (const department of await tx.select().from(departments))
        await seedDepartmentReceipt(tx, department.id, {
          operationDescription: "Restaurante",
          email: "dining@example.test",
        });
      const [person] = await seedPersons(tx, { displayName: "Rectifier", pinHash: hashPin(PIN) });
      const [role] = await tx
        .insert(roles)
        .values({ name: "Only rectify", nameFolded: "only rectify", permissions: ["sale.rectify"] })
        .returning({ id: roles.id });
      await tx.delete(personRoles).where(eq(personRoles.personId, person!.id));
      await tx.insert(personRoles).values({ personId: person!.id, roleId: role!.id });
      rectifier = person!.id;
    });
    db.run(sql`update device_profiles set capabilities = json_insert(capabilities, '$[#]', 'print-receipt')
      where name = 'Counter till'`);
  },
});

type Party = { partyId: string; tabId: string };

/** A party seated with the dishes, sent to the kitchen, none served, its bill printed anyway;
 * with `full`, as a full invoice naming Harbour Foods. */
async function printedUnserved(full: boolean, ...names: string[]): Promise<Party> {
  const party = await seatedWith(venue, ...names);
  if (full) await chooseFullInvoice(venue, party.tabId);
  const ticket = await fixture.printBill(venue, party, party.tabId, true);
  expect(ticket.status, JSON.stringify(ticket.json)).toBe(200);
  return party;
}

/** Nothing was served, approved by the rectifier's PIN on the first till. */
function cancel(billId: string, app = venue.app) {
  return cancelBillOnTill({ ...venue, app }, billId, {
    override: { personId: rectifier, pin: PIN },
  });
}

const CANCELLED = {
  view: expect.objectContaining({ ending: "cancel" }),
  status: 200,
  json: { state: "open", departures: [] },
};

const mailApp = () => venue.appWith({ invoiceEmailAvailable: () => Promise.resolve(true) });

async function saleOf(billId: string) {
  return fixture.invoiceOf(venue, billId);
}

function correctiveOf(saleId: string) {
  return venue.db.all<{ id: string; reason: string | null; total: number }>(
    sql`select id, correction_reason as reason, total from sales where corrects_sale_id = ${saleId}`,
  );
}

function deliveriesOf(saleId: string) {
  return inTx(venue, (tx) =>
    tx
      .select({
        medium: invoiceDeliveries.medium,
        recipient: invoiceDeliveries.recipient,
        printerId: invoiceDeliveries.printerId,
      })
      .from(invoiceDeliveries)
      .where(eq(invoiceDeliveries.saleId, saleId)),
  );
}

/** Everything a cancel writes: the cancellation, any corrective, records, deliveries and amendments. */
function written() {
  return venue.db.all(sql`
    select
      (select count(*) from sales) as sales,
      (select count(*) from sale_voids) as voids,
      (select count(*) from sale_settlements) as settlements,
      (select count(*) from verifactu_records) as records,
      (select count(*) from invoice_deliveries) as deliveries,
      (select count(*) from order_amendments) as amendments,
      (select count(*) from working_orders where status = 'abandoned') as abandoned,
      (select group_concat(id || ':' || (select coalesce(max(sales.invoice_number), 0) + 1 from sales where sales.series_id = invoice_series.id), ',') from invoice_series) as series
  `)[0];
}

/** Sets the product's takeaway rate to 21% for this test, putting its own rates back after. */
async function takeawayAt21(name: string): Promise<void> {
  await inTx(venue, async (tx) => {
    const [product] = await tx
      .select({ id: products.id })
      .from(products)
      .where(eq(products.name, name));
    const before = await tx
      .select()
      .from(productTakeawayVatRates)
      .where(eq(productTakeawayVatRates.productId, product!.id));
    await setTakeawayVatRate(tx, product!.id, "21.00");
    onTestFinished(() =>
      inTx(venue, async (undo) => {
        await undo
          .delete(productTakeawayVatRates)
          .where(eq(productTakeawayVatRates.productId, product!.id));
        if (before.length > 0) await undo.insert(productTakeawayVatRates).values(before);
      }),
    );
  });
}

/** A correction taking the receipt's line `lineNo` off whole, as a give-back would. */
async function creditLine(saleId: string, lineNo: number): Promise<void> {
  await inTx(venue, async (tx) => {
    const [line] = await tx
      .select()
      .from(saleLines)
      .where(sql`${saleLines.saleId} = ${saleId} and ${saleLines.lineNo} = ${lineNo}`);
    const session = await loginWithPin(tx, {
      deviceId: venue.deviceId,
      personId: venue.adminId,
      pin: "1234",
    });
    await recordCorrection(tx, venue.backend, {
      operationDescription: "Restaurante",
      origin: venue.cfg.origin,
      nodeId: venue.cfg.nodeId,
      seriesId: brandSeriesId(await readLiveSeriesIdTx(tx, venue.cfg.nodeId, "corrective")),
      correctsSaleId: brandSaleId(saleId),
      total: centsToDecimal(-line!.lineGross!),
      lines: [
        {
          lineNo: 1,
          name: line!.name,
          descriptions: line!.descriptions,
          quantity: thousandthsToDecimal(-line!.quantity),
          unitPrice: centsToDecimal(line!.unitPrice),
          vatRate: (line!.vatRate / 100).toFixed(2),
          lineTotal: centsToDecimal(-line!.lineTotal),
          lineGross: centsToDecimal(-line!.lineGross!),
          productId: line!.productId,
          correctsLineId: line!.id,
        },
      ],
      authz: { sessionId: session.id },
      clock: venue.clock,
    });
  });
}

describe("Nothing was served on a printed full invoice", () => {
  it("files one R1 by differences to zero naming the customer in the full invoices' corrective series, settles the invoice owing nothing and abandons the bill", async () => {
    const party = await printedUnserved(true, TORTE);
    const invoice = await saleOf(party.tabId);
    expect(invoice.counterpartyTaxId).toBe(CUSTOMER_TAX_ID);

    const answer = await cancel(party.tabId);

    expect(answer).toEqual(CANCELLED);
    expect(correctiveRecordsOf(venue.db, invoice.id)).toEqual([
      {
        type: "R1",
        by: "differences",
        purpose: "full_corrective",
        customer: CUSTOMER_TAX_ID,
        total: -invoice.total,
      },
    ]);
    expect(correctiveOf(invoice.id).map((row) => row.reason)).toEqual(["article_80"]);
    expect(
      await inTx(venue, (tx) =>
        tx.select().from(saleSettlements).where(eq(saleSettlements.saleId, invoice.id)),
      ),
    ).toHaveLength(1);
    const outstanding = await inTx(venue, (tx) => listOutstandingSales(tx));
    expect(outstanding.map((sale) => sale.saleId)).not.toContain(invoice.id);
    expect(await statusOf(venue, party.tabId)).toBe("abandoned");
    // Printed on the first till's receipt printer, the corrective is printed there too.
    const [corrective] = correctiveOf(invoice.id);
    const printedOn = (saleId: string) =>
      venue.db.all(sql`select printer_id as printerId from print_jobs where sale_id = ${saleId}`);
    expect(printedOn(invoice.id)).toEqual([{ printerId: venue.printerId }]);
    expect(await deliveriesOf(corrective!.id)).toEqual([
      { medium: "receipt", recipient: null, printerId: null },
    ]);
    expect(printedOn(corrective!.id)).toEqual([{ printerId: venue.printerId }]);
  });

  it("on a receipt made a full invoice before payment, files one R1 on the full invoice and never annuls the receipt", async () => {
    const party = await printedUnserved(false, TORTE);
    const receipt = await saleOf(party.tabId);
    const swap = await makeFullInvoice(venue.app, venue.cookie, receipt.id);
    const bills = await inTx(venue, (tx) => readPartyBills(tx, party.partyId));
    expect(bills.find((bill) => bill.workingOrderId === party.tabId)?.latestCustomer).toBe(
      "Acme SL",
    );

    expect(await cancel(party.tabId)).toEqual(CANCELLED);

    expect(correctiveRecordsOf(venue.db, swap.invoiceSaleId)).toEqual([
      {
        type: "R1",
        by: "differences",
        purpose: "full_corrective",
        customer: CUSTOMER_TAX_ID,
        total: -1800,
      },
    ]);
    expect(
      venue.db
        .all(sql`select (select count(*) from sale_voids where sale_id = ${receipt.id}) as voids,
        (select count(*) from verifactu_records where sale_id = ${receipt.id}) as records,
        (select count(*) from sale_settlements where sale_id = ${receipt.id}) as settled`),
    ).toEqual([{ voids: 0, records: 1, settled: 1 }]);
  });

  it("on a receipt corrected and then made a full invoice before payment, files an R1 for what the full invoice stands at", async () => {
    const party = await printedUnserved(false, TORTE, "House salad");
    const receipt = await saleOf(party.tabId);
    await creditLine(receipt.id, 2);
    const swap = await makeFullInvoice(venue.app, venue.cookie, receipt.id);

    expect(await cancel(party.tabId)).toEqual(CANCELLED);

    expect(correctiveRecordsOf(venue.db, swap.invoiceSaleId)).toEqual([
      {
        type: "R1",
        by: "differences",
        purpose: "full_corrective",
        customer: CUSTOMER_TAX_ID,
        total: -1800,
      },
    ]);
    const linesOf = (saleId: string) =>
      venue.db.all<{
        id: string;
        name: string;
        quantity: number;
        lineGross: number;
        correctsLineId: string | null;
      }>(
        sql`select id, name, quantity, line_gross as lineGross, corrects_line_id as correctsLineId
          from sale_lines where sale_id = ${saleId} order by line_no`,
      );
    const full = linesOf(swap.invoiceSaleId);
    expect(full.map((line) => [line.name, line.quantity, line.lineGross])).toEqual([
      ["Torte", 1000, 1800],
      ["House salad", 1000, 0],
    ]);
    const [torte, salad] = full;
    const [credit, ...others] = correctiveOf(swap.invoiceSaleId);
    expect(others).toEqual([]);
    expect(credit!.total).toBe(-1800);
    expect(
      linesOf(credit!.id).map(({ name, quantity, lineGross, correctsLineId }) => ({
        name,
        quantity,
        lineGross,
        correctsLineId,
      })),
    ).toEqual([
      { name: "Torte", quantity: -1000, lineGross: -1800, correctsLineId: torte!.id },
      { name: "House salad", quantity: -1000, lineGross: 0, correctsLineId: salad!.id },
    ]);
  });

  it("on a receipt with a dish of its own rate given back and then made a full invoice before payment, files an R1 and Give back then reads nothing left", async () => {
    await takeawayAt21("House salad");
    const party = await seatedWith(venue);
    await inTx(venue, (tx) =>
      tx.update(workingOrders).set({ dining: "takeaway" }).where(eq(workingOrders.id, party.tabId)),
    );
    const ordered = await send(
      venue.app,
      venue.cookie,
      "POST",
      `/api/parties/${party.partyId}/groups`,
      {
        expectedEdit: await inTx(venue, (tx) => readBillEditState(tx, party.tabId)),
        submissionId: randomUUID(),
        expectedPartyRevision: party.revision,
        groups: [
          {
            lines: [TORTE, "House salad"].map((name) => ({
              menuItemId: venue.offerFor(name),
              quantity: "1",
            })),
            release: "fire",
          },
        ],
      },
    );
    expect(ordered.status, JSON.stringify(ordered.json)).toBe(200);
    const ticket = await fixture.printBill(venue, party, party.tabId, true);
    expect(ticket.status, JSON.stringify(ticket.json)).toBe(200);
    const receipt = await saleOf(party.tabId);
    expect(
      venue.db.all(
        sql`select vat_rate as rate from sale_lines where sale_id = ${receipt.id} order by line_no`,
      ),
    ).toEqual([{ rate: 1000 }, { rate: 2100 }]);
    await creditLine(receipt.id, 2);
    const swap = await makeFullInvoice(venue.app, venue.cookie, receipt.id);

    expect(await cancel(party.tabId)).toEqual(CANCELLED);

    expect(correctiveRecordsOf(venue.db, swap.invoiceSaleId)).toEqual([
      {
        type: "R1",
        by: "differences",
        purpose: "full_corrective",
        customer: CUSTOMER_TAX_ID,
        total: -1800,
      },
    ]);
    const view = await send(
      venue.app,
      venue.cookie,
      "GET",
      `/api/transactions/${receipt.id}/give-back`,
    );
    expect(view.status, JSON.stringify(view.json)).toBe(200);
    expect((view.json.lines as { left: string }[]).map((line) => line.left)).toEqual([
      "0.00",
      "0.00",
    ]);
  });

  // Which way the give-back form would default to is tested way by way in
  // corrective-delivery-choice.test.ts; this checks the cancel sends the corrective that way.
  it("sends the corrective the way the invoice went: by email to the address it was emailed to", async () => {
    const party = await printedUnserved(true, TORTE);
    const invoice = await saleOf(party.tabId);
    // The printed bill's own print failed for good, so the invoice was emailed instead.
    venue.db.run(
      sql`update print_jobs set status = 'failed', attempts = 99 where sale_id = ${invoice.id}`,
    );
    await venue.db
      .update(invoiceDeliveries)
      .set({ status: "failed", failureCode: "transport_failed" })
      .where(eq(invoiceDeliveries.saleId, invoice.id));
    const emailed = await inTx(venue, (tx) =>
      reserveInvoiceDelivery(tx, invoice.id, {
        requestKey: randomUUID(),
        personId: venue.adminId,
        medium: "email",
        recipient: "accounts@harbour.example",
      }),
    );
    await venue.db
      .update(invoiceDeliveries)
      .set({ status: "sent" })
      .where(eq(invoiceDeliveries.id, emailed.id));

    const answer = await cancel(party.tabId, mailApp());

    expect(answer.status, JSON.stringify(answer.json)).toBe(200);
    const [corrective] = correctiveOf(invoice.id);
    expect(await deliveriesOf(corrective!.id)).toEqual([
      expect.objectContaining({ medium: "email", recipient: "accounts@harbour.example" }),
    ]);
  });

  it("refuses with no registered business address, writing nothing", async () => {
    const party = await printedUnserved(true, TORTE);
    venue.db.run(sql`update taxpayer set taxpayer_domicile = null`);
    onTestFinished(() => {
      venue.db.run(sql`update taxpayer set taxpayer_domicile = 'Calle Fiscal 8, Madrid'`);
    });
    const before = written();

    const answer = await cancel(party.tabId);

    expect({ status: answer.status, code: answer.json.code }).toEqual({
      status: 409,
      code: "fiscal.taxpayer_domicile_missing",
    });
    expect(written()).toEqual(before);
    expect(await statusOf(venue, party.tabId)).toBe("placed");
  });

  it("refuses when the regime does not admit a correction of the invoice, writing nothing and taking no corrective number", async () => {
    const party = await printedUnserved(true, TORTE);
    const spy = vi
      .spyOn(venue.backend, "correctionAdmissionFor")
      .mockResolvedValue({ eligible: false, reason: "missing", fullInvoice: true });
    onTestFinished(() => spy.mockRestore());
    const before = written();

    const answer = await cancel(party.tabId);

    expect({ status: answer.status, code: answer.json.code, params: answer.json.params }).toEqual({
      status: 409,
      code: "sale.correction_not_admitted",
      params: { reason: "missing" },
    });
    expect(spy).toHaveBeenCalled();
    expect(written()).toEqual(before);
    expect(await statusOf(venue, party.tabId)).toBe("placed");
  });
});

describe("Reopen bill's whole credit of a full invoice", () => {
  it("files an R4 by differences to zero naming the customer when the reason is other", async () => {
    const party = await printedUnserved(true, TORTE);
    const invoice = await saleOf(party.tabId);

    await inTx(venue, async (tx) => {
      const session = await loginWithPin(tx, {
        deviceId: venue.deviceId,
        personId: venue.adminId,
        pin: "1234",
      });
      await creditWholeInvoice(
        tx,
        { ...venue, admission: testTradingAdmission() },
        venue.cfg,
        (await readOrderInvoice(tx, party.tabId))!,
        { sessionId: session.id },
        { reason: "other", personId: venue.adminId },
      );
    });

    expect(correctiveRecordsOf(venue.db, invoice.id)).toEqual([
      {
        type: "R4",
        by: "differences",
        purpose: "full_corrective",
        customer: CUSTOMER_TAX_ID,
        total: -invoice.total,
      },
    ]);
    expect(correctiveOf(invoice.id).map((row) => row.reason)).toEqual(["other"]);
  });
});

describe("Nothing was served on a printed receipt", () => {
  it("credits a receipt an earlier correction took a dish off for what is left of it", async () => {
    const party = await printedUnserved(false, TORTE, "House salad");
    const invoice = await saleOf(party.tabId);
    await creditLine(invoice.id, 1);
    const [, salad] = await inTx(venue, (tx) =>
      tx.select().from(saleLines).where(eq(saleLines.saleId, invoice.id)).orderBy(saleLines.lineNo),
    );

    const answer = await cancel(party.tabId);

    expect(answer).toEqual(CANCELLED);
    const records = correctiveRecordsOf(venue.db, invoice.id);
    expect(records).toHaveLength(2);
    expect(records[1]).toEqual({
      type: "R5",
      by: "differences",
      purpose: "corrective",
      customer: null,
      total: -salad!.lineGross!,
    });
    const credit = correctiveOf(invoice.id).find((row) => row.total === -salad!.lineGross!)!;
    expect(
      await inTx(venue, (tx) =>
        tx
          .select({ correctsLineId: saleLines.correctsLineId, lineTotal: saleLines.lineTotal })
          .from(saleLines)
          .where(eq(saleLines.saleId, credit.id)),
      ),
    ).toEqual([{ correctsLineId: salad!.id, lineTotal: -salad!.lineTotal }]);
    expect(await statusOf(venue, party.tabId)).toBe("abandoned");
  });

  it("credits a receipt nothing corrected for its whole total, as before, ignoring the reason", async () => {
    const party = await printedUnserved(false, TORTE);
    const invoice = await saleOf(party.tabId);

    await inTx(venue, async (tx) => {
      const session = await loginWithPin(tx, {
        deviceId: venue.deviceId,
        personId: venue.adminId,
        pin: "1234",
      });
      await creditWholeInvoice(
        tx,
        { ...venue, admission: testTradingAdmission() },
        venue.cfg,
        (await readOrderInvoice(tx, party.tabId))!,
        { sessionId: session.id },
        { reason: "other", personId: venue.adminId },
      );
    });

    expect(correctiveRecordsOf(venue.db, invoice.id)).toEqual([
      {
        type: "R5",
        by: "differences",
        purpose: "corrective",
        customer: null,
        total: -invoice.total,
      },
    ]);
    expect(correctiveOf(invoice.id).map((row) => row.reason)).toEqual(["article_80"]);
    const [credit] = await inTx(venue, (tx) =>
      tx.select({ id: sales.id }).from(sales).where(eq(sales.correctsSaleId, invoice.id)),
    );
    expect(await deliveriesOf(credit!.id)).toEqual([]);
  });
});

/** A party's served dishes printed as a full invoice naming Harbour Foods, staged for the first
 * till's receipt printer. */
async function printedFull(...names: string[]): Promise<Party> {
  const party = await seatedWith(venue, ...names);
  await chooseFullInvoice(venue, party.tabId);
  venue.db.run(sql`update working_orders set invoice_delivery = ${JSON.stringify(PRINTED())}
    where id = ${party.tabId}`);
  await fixture.printed(venue, party);
  return party;
}

/** Reopen bill on the printed bill; the reopened bill's id. */
async function reopened(billId: string): Promise<string> {
  const answer = await fixture.split(venue, billId, venue.cookie);
  expect(answer.status, JSON.stringify(answer.json)).toBe(200);
  return answer.json.billId as string;
}

function choiceOf(billId: string) {
  return venue.db.all<Record<string, unknown>>(sql`
    select invoice_type as type, recipient_tax_id as taxId, recipient_legal_name as legalName,
           recipient_address as address, recipient_country_code as countryCode,
           json_extract(invoice_delivery, '$.medium') as medium,
           json_extract(invoice_delivery, '$.printerId') as printerId
    from working_orders where id = ${billId}`)[0];
}

const PRINTED = () => ({ medium: "receipt", printerId: venue.printerId });

const HARBOUR = {
  type: "F1",
  taxId: CUSTOMER_TAX_ID,
  legalName: "Harbour Foods",
  address: "2 Main Street, 28013 Madrid, Madrid",
  countryCode: "ES",
};

/** The first dish of the bill's `name`. */
async function dishOf(billId: string, name: string) {
  return (await fixture.dishesOf(venue, billId)).find((line) => line.name === name)!;
}

/** Move dishes of the bill's `name` to a new bill; the answer. */
async function moveToNewBill(party: Party, billId: string, name: string): Promise<Answer> {
  return send(venue.app, venue.cookie, "POST", `/api/bills/${billId}/move-dishes`, {
    lineIds: [(await dishOf(billId, name)).id],
    toBillId: null,
    expectedEdits: [await inTx(venue, (tx) => readBillEditState(tx, billId))],
    partyId: party.partyId,
    expectedPartyRevision: fixture.revisionOf(venue, party.partyId),
  });
}

/** Sets the open bill's invoice to a receipt; the answer. */
async function chooseReceipt(billId: string): Promise<Answer> {
  const [order] = await venue.db.select().from(workingOrders).where(eq(workingOrders.id, billId));
  return send(venue.app, venue.cookie, "PUT", `/api/working-orders/${billId}/invoice-choice`, {
    revision: order!.revision,
    expectedEdit: await inTx(venue, (tx) => readBillEditState(tx, billId)),
    invoiceType: "F2",
    recipient: null,
  });
}

/** Pay for items: the bill's `name` paid in cash. */
async function payForItem(party: Party, billId: string, name: string): Promise<Answer> {
  const dish = await dishOf(billId, name);
  const price = centsToDecimal(dish.lineTotal);
  return send(venue.app, venue.cookie, "POST", `/api/working-orders/${billId}/item-payments`, {
    submissionId: randomUUID(),
    picks: [{ lineId: dish.id }],
    partyId: party.partyId,
    expectedPartyRevision: fixture.revisionOf(venue, party.partyId),
    expectedEdits: [await inTx(venue, (tx) => readBillEditState(tx, billId))],
    method: "cash",
    applied: price,
    tendered: price,
    tip: "0.00",
  });
}

describe("Reopen bill on a printed full invoice", () => {
  it("files an R4 by differences to zero naming the customer and opens a bill for the same customer and delivery", async () => {
    const party = await printedFull(TORTE);
    const invoice = await saleOf(party.tabId);

    const billId = await reopened(party.tabId);

    expect(correctiveRecordsOf(venue.db, invoice.id)).toEqual([
      {
        type: "R4",
        by: "differences",
        purpose: "full_corrective",
        customer: CUSTOMER_TAX_ID,
        total: -invoice.total,
      },
    ]);
    expect(choiceOf(billId)).toEqual({ ...HARBOUR, ...PRINTED() });
  });

  it("after a correction of the customer's details, starts the bill with the corrected customer and files its R4 by differences naming that correction", async () => {
    const party = await printedFull(TORTE);
    const invoice = await saleOf(party.tabId);
    await correctCustomer(
      venue,
      invoice.id,
      { taxId: CUSTOMER_TAX_ID, legalName: "Harbour Foods Ltd", countryCode: "ES" },
      "4 Quay Street, 28013 Madrid, Madrid",
    );

    const billId = await reopened(party.tabId);

    expect(choiceOf(billId)).toEqual({
      ...HARBOUR,
      legalName: "Harbour Foods Ltd",
      address: "4 Quay Street, 28013 Madrid, Madrid",
      ...PRINTED(),
    });
    const records = correctiveRecipientsOf(venue.db, invoice.id);
    const corrected = [{ name: "Harbour Foods Ltd", taxId: CUSTOMER_TAX_ID }];
    expect(records).toEqual([
      expect.objectContaining({ type: "R4", by: "replacement", customers: corrected }),
      {
        type: "R4",
        by: "differences",
        number: expect.any(String),
        customers: corrected,
        corrects: [records[0]!.number],
      },
    ]);
  });

  it("Move dishes of some dishes from the reopened bill to a new bill gives that bill the same choice", async () => {
    const party = await printedFull(TORTE, "House salad");
    const billId = await reopened(party.tabId);

    const moved = await moveToNewBill(party, billId, "House salad");

    expect(moved.status, JSON.stringify(moved.json)).toBe(200);
    expect(choiceOf(moved.json.billId as string)).toEqual({ ...HARBOUR, ...PRINTED() });
  });

  it("Pay for items from the reopened bill gives the person paid out a full invoice for that customer", async () => {
    const party = await printedFull(TORTE, "House salad");
    const billId = await reopened(party.tabId);

    const paid = await payForItem(party, billId, "House salad");

    expect(paid.status, JSON.stringify(paid.json)).toBe(200);
    const sold = await saleOf(paid.json.billId as string);
    expect({
      taxId: sold.counterpartyTaxId,
      kind: filedInvoiceOf(venue.db, sold.id).kind,
    }).toEqual({ taxId: CUSTOMER_TAX_ID, kind: "F1" });
  });

  it("a move from an ordinary open full-invoice bill to a new bill still carries nothing", async () => {
    const party = await seatedWith(venue, TORTE, "House salad");
    await chooseFullInvoice(venue, party.tabId);

    const moved = await moveToNewBill(party, party.tabId, "House salad");

    expect(moved.status, JSON.stringify(moved.json)).toBe(200);
    expect(choiceOf(moved.json.billId as string)).toMatchObject({ type: "F2", taxId: null });
  });

  it("the reopened bill holding a payment carried from the printed bill keeps its full invoice; a bill moved to from it can become a receipt", async () => {
    const party = await printedFull(TORTE, "House salad");
    await fixture.payInCash(venue, party.tabId, "1.00");
    const billId = await reopened(party.tabId);
    const moved = await moveToNewBill(party, billId, "House salad");
    expect(moved.status, JSON.stringify(moved.json)).toBe(200);

    const locked = await chooseReceipt(billId);
    const switched = await chooseReceipt(moved.json.billId as string);

    expect({ status: locked.status, code: locked.json.code }).toEqual({
      status: 409,
      code: "invoice.choice_locked",
    });
    expect(switched.status, JSON.stringify(switched.json)).toBe(200);
    expect(choiceOf(moved.json.billId as string)).toMatchObject({ type: "F2", taxId: null });
  });

  it("Pay for items on a printed full invoice corrects it down by an R4 substitution and gives the person paid out a full invoice for that customer", async () => {
    const party = await printedFull(TORTE, "House salad");
    const invoice = await saleOf(party.tabId);
    const salad = venue.db.get<{ id: string; quantity: number; gross: number; base: number }>(
      sql`select id, quantity, line_gross as gross, line_total as base from sale_lines
        where sale_id = ${invoice.id} and name = 'House salad'`,
    )!;

    const paid = await payForItem(party, party.tabId, "House salad");

    expect(paid.status, JSON.stringify(paid.json)).toBe(200);
    expect(correctiveRecordsOf(venue.db, invoice.id)).toEqual([
      {
        type: "R4",
        by: "replacement",
        purpose: "full_corrective",
        customer: CUSTOMER_TAX_ID,
        total: -salad.gross,
      },
    ]);
    const [corrective] = correctiveOf(invoice.id);
    expect(
      venue.db.get(sql`select restates_sale_id as restates, restated_total as restatedTotal
        from sales where id = ${corrective!.id}`),
    ).toEqual({ restates: invoice.id, restatedTotal: invoice.total - salad.gross });
    expect(corrective!.reason).toBe("other");
    expect(
      venue.db.all(sql`select corrects_line_id as of, quantity, line_gross as gross,
        line_total as base from sale_lines where sale_id = ${corrective!.id}`),
    ).toEqual([
      { of: salad.id, quantity: -salad.quantity, gross: -salad.gross, base: -salad.base },
    ]);
    // Reopened in place and closed by the split, not abandoned for a copy.
    expect(await statusOf(venue, party.tabId)).toBe("placed");
    expect(choiceOf(paid.json.billId as string)).toEqual({ ...HARBOUR, ...PRINTED() });
    const sold = await saleOf(paid.json.billId as string);
    expect({
      taxId: sold.counterpartyTaxId,
      kind: filedInvoiceOf(venue.db, sold.id).kind,
    }).toEqual({ taxId: CUSTOMER_TAX_ID, kind: "F1" });
  });
});
