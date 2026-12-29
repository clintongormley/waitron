import { randomUUID } from "node:crypto";
import { and, eq, inArray, sql } from "drizzle-orm";
import { describe, expect, it } from "vitest";
import { recordCorrection } from "@waitron/core";
import {
  deviceProfiles,
  devices,
  invoiceSeries,
  saleSettlements,
  sales,
  taxpayer,
  tenders,
} from "@waitron/db";
import { insertA4Printer, setPrinterListsForTest } from "@waitron/db/testing/printers.js";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import { correctiveRecipientsOf } from "@waitron/fiscal-verifactu/test/invoice-records.js";
import { loginWithPin } from "@waitron/identity";
import { manifestSets, migrationOptionsFor } from "@waitron/migrations";
import { saleId as brandSaleId, seriesId as brandSeriesId } from "@waitron/shared";
import { readBillEditState } from "./bill-editing.js";
import { readPartyBills } from "./parties.js";
import {
  inTx,
  partyRevisionOf,
  provisionBillVenue,
  seatedWith,
  send,
  type BillVenue,
} from "./testing/bill-venue.js";
import * as fixture from "./testing/full-invoice-give-back.js";
import { LIGHTHOUSE } from "./testing/moved-deferred-invoice.js";
import { observedMoveBillBody } from "./testing/move-bill-fixture.js";
import { balanceOf, printed } from "./testing/split-after-print-fixture.js";
import { offerProducts } from "./testing/zone-offers.js";

let venue: BillVenue;
let adminCookie: string;
let counterZone: string;

const HARBOUR = {
  taxId: fixture.CUSTOMER_TAX_ID,
  legalName: "Harbour Foods",
  address: "2 Main Street, 28013 Madrid, Madrid",
  countryCode: "ES",
};

useVenueDb({
  resetPerTest: false,
  migrations: migrationOptionsFor(manifestSets(), null),
  timeoutMs: 60_000,
  setup: async (db) => {
    venue = await provisionBillVenue(db);
    await inTx(venue, async (tx) => {
      await tx.update(taxpayer).set({ taxpayerDomicile: "Calle Fiscal 8, Madrid" });
      adminCookie = await fixture.adminTillCookie(tx, venue);
      const officeId = await insertA4Printer(tx, { name: "Office", host: "10.0.0.9" });
      await fixture.setReceiptContact(tx, "dining@example.test");
      for (const profile of await tx.select().from(deviceProfiles))
        await tx
          .update(deviceProfiles)
          .set({
            capabilities: [
              ...(profile.capabilities as string[]),
              "print-receipt",
              "close-deferred",
            ],
          })
          .where(eq(deviceProfiles.id, profile.id));
      const [device] = await tx
        .select({ profileId: devices.deviceProfileId, receipt: devices.receiptPrinterId })
        .from(devices)
        .where(eq(devices.id, venue.deviceId));
      await setPrinterListsForTest(tx, device!.profileId, {
        invoice: { ids: [officeId, device!.receipt!], defaultId: null },
      });
      counterZone = (await offerProducts(tx, { zone: "counter", orderStart: "counter" })).zoneId;
    });
  },
});

type Party = Awaited<ReturnType<typeof seatedWith>>;

/** Table 7's Steak (€25.00) and House salad (€12.00), printed as a full invoice to Harbour Foods
 * that nobody has paid; the party and the invoice's sale. */
async function printedBill(): Promise<{ party: Party; saleId: string }> {
  const party = await seatedWith(venue, "Steak", "House salad");
  await fixture.chooseFullInvoice(venue, party.tabId);
  const [device] = venue.db.all<{ id: string }>(
    sql`select receipt_printer_id as id from devices where id = ${venue.deviceId}`,
  );
  venue.db.run(
    sql`update working_orders set invoice_delivery = ${JSON.stringify({
      medium: "receipt",
      printerId: device!.id,
    })} where id = ${party.tabId}`,
  );
  await printed(venue, party);
  return { party, saleId: await fixture.saleOf(venue, party.tabId) };
}

async function leftUnpaid(party: Party): Promise<void> {
  const left = await send(
    venue.app,
    adminCookie,
    "POST",
    `/api/parties/${party.partyId}/unpaid-departure`,
    {
      billId: party.tabId,
      expectedPartyRevision: await partyRevisionOf(venue, party.tabId),
      expectedEdits: [await inTx(venue, (tx) => readBillEditState(tx, party.tabId))],
      reason: "Left without paying",
      override: { personId: venue.adminId, pin: "1234" },
    },
  );
  expect(left.status, JSON.stringify(left.json)).toBe(200);
}

const read = (saleId: string) =>
  send(venue.app, adminCookie, "GET", `/api/transactions/${saleId}/customer-change`);

const changeTo = (saleId: string, recipient: typeof HARBOUR) =>
  fixture.pressChange(venue.app, adminCookie, `/api/transactions/${saleId}/customer-change`, {
    submissionId: randomUUID(),
    recipient,
  });

const payCash = (billId: string, amount: string) =>
  send(venue.app, venue.cookie, "POST", `/api/working-orders/${billId}/payments`, {
    submissionId: randomUUID(),
    kind: "contribution",
    amount,
    method: "cash",
    tendered: amount,
    applied: amount,
    tip: "0.00",
  });

async function moneyOn(saleIds: string[]) {
  const settled = await venue.db
    .select({ saleId: saleSettlements.saleId })
    .from(saleSettlements)
    .where(inArray(saleSettlements.saleId, saleIds));
  const paid = await venue.db
    .select({ saleId: tenders.saleId, amount: tenders.amount })
    .from(tenders)
    .where(inArray(tenders.saleId, saleIds));
  return { settled, paid };
}

async function moved(saleId: string): Promise<{ creditSaleId: string; invoiceSaleId: string }> {
  const answer = await changeTo(saleId, LIGHTHOUSE);
  expect(answer.status, JSON.stringify(answer.json)).toBe(200);
  expect(answer.json).toMatchObject({ kind: "reissued" });
  const json = answer.json as { corrective: { saleId: string }; invoice: { saleId: string } };
  return { creditSaleId: json.corrective.saleId, invoiceSaleId: json.invoice.saleId };
}

describe("Change customer on a full invoice nobody has paid", () => {
  it("moves a printed bill whose guests left without paying; the debt and a later payment stay on the old invoice", async () => {
    const { party, saleId } = await printedBill();
    await leftUnpaid(party);

    const view = (await read(saleId)).json;
    expect(view).toMatchObject({ customer: HARBOUR, offered: true });
    expect(view).not.toHaveProperty("refusal");
    const { creditSaleId, invoiceSaleId } = await moved(saleId);

    const balance = await balanceOf(venue, party.tabId);
    expect(balance.json).toMatchObject({
      total: "37.00",
      outstanding: "37.00",
      reissued: true,
      saleId,
    });
    const found = await send(venue.app, adminCookie, "GET", `/api/bills/${party.tabId}`);
    expect(found.status, JSON.stringify(found.json)).toBe(200);
    expect(found.json).toMatchObject({
      close: { latestCustomer: LIGHTHOUSE.legalName, latestCustomerTaxId: LIGHTHOUSE.taxId },
    });

    const paid = await payCash(party.tabId, "37.00");
    expect(paid.status, JSON.stringify(paid.json)).toBe(200);
    expect(await moneyOn([saleId, creditSaleId, invoiceSaleId])).toEqual({
      settled: [{ saleId }],
      paid: [{ saleId, amount: 3700 }],
    });
  });

  it("files one R4 'S' of total 0 for the same customer's corrected name on a table's printed bill, which still owes 37.00", async () => {
    const { party, saleId } = await printedBill();
    expect((await read(saleId)).json).toMatchObject({ customer: HARBOUR, offered: true });

    const answer = await changeTo(saleId, { ...HARBOUR, legalName: "Harbour Foods SL" });

    expect(answer.status, JSON.stringify(answer.json)).toBe(200);
    expect(answer.json).toMatchObject({ kind: "details" });
    const correctives = await venue.db
      .select({ total: sales.total })
      .from(sales)
      .where(eq(sales.correctsSaleId, saleId));
    expect(correctives).toEqual([{ total: 0 }]);
    expect(correctiveRecipientsOf(venue.db, saleId)).toMatchObject([
      { type: "R4", by: "replacement" },
    ]);
    expect((await balanceOf(venue, party.tabId)).json).toMatchObject({ outstanding: "37.00" });
  });

  it("moves a printed table bill moved to the Counter", async () => {
    const { party, saleId } = await printedBill();
    const path = `/api/bills/${party.tabId}/move`;
    const toCounter = await send(
      venue.app,
      adminCookie,
      "POST",
      path,
      await observedMoveBillBody(venue.db, path, {
        to: { counter: { zoneId: counterZone } },
        expectedPartyRevision: await partyRevisionOf(venue, party.tabId),
      }),
    );
    expect(toCounter.status, JSON.stringify(toCounter.json)).toBe(200);

    await moved(saleId);
  });

  it("takes a correction filed after the move off what a moved bill left unpaid owes, and the payment settles the old invoice", async () => {
    const { party, saleId } = await printedBill();
    await leftUnpaid(party);
    const { creditSaleId, invoiceSaleId } = await moved(saleId);
    await inTx(venue, async (tx) => {
      const [series] = await tx
        .select({ id: invoiceSeries.id })
        .from(invoiceSeries)
        .where(
          and(
            eq(invoiceSeries.nodeId, venue.cfg.nodeId),
            eq(invoiceSeries.purpose, "full_corrective"),
          ),
        );
      const session = await loginWithPin(tx, {
        deviceId: venue.deviceId,
        personId: venue.adminId,
        pin: "1234",
      });
      await recordCorrection(tx, venue.backend, {
        operationDescription: "Restaurante",
        origin: venue.cfg.origin,
        nodeId: venue.cfg.nodeId,
        seriesId: brandSeriesId(series!.id),
        correctsSaleId: brandSaleId(saleId),
        fullInvoice: true,
        total: "-5.50",
        lines: [
          {
            lineNo: 1,
            name: "Discount",
            descriptions: { [venue.cfg.locale]: "Discount" },
            quantity: "-1",
            unitPrice: "5.00",
            vatRate: "10.00",
            lineTotal: "-5.00",
          },
        ],
        clock: venue.clock,
        authz: { sessionId: session.id },
      });
    });

    expect((await balanceOf(venue, party.tabId)).json).toMatchObject({
      total: "31.50",
      outstanding: "31.50",
    });
    const whole = await payCash(party.tabId, "37.00");
    expect(whole.status, JSON.stringify(whole.json)).toBe(409);
    expect(whole.json).toMatchObject({ code: "bill.allocation_changed" });
    const paid = await payCash(party.tabId, "31.50");
    expect(paid.status, JSON.stringify(paid.json)).toBe(200);
    expect(await moneyOn([saleId, creditSaleId, invoiceSaleId])).toEqual({
      settled: [{ saleId }],
      paid: [{ saleId, amount: 3150 }],
    });
  });
});

describe("the customer a bill's reads name after Change customer", () => {
  /** What the party's bills read and Find a bill's read name for `party`'s bill. */
  async function namedOn(party: Party) {
    const bills = await inTx(venue, (tx) => readPartyBills(tx, party.partyId));
    const bill = bills.find((row) => row.workingOrderId === party.tabId)!;
    const found = await send(venue.app, adminCookie, "GET", `/api/bills/${party.tabId}`);
    expect(found.status, JSON.stringify(found.json)).toBe(200);
    const pick = (row: { latestCustomer?: unknown; latestCustomerTaxId?: unknown }) => ({
      latestCustomer: row.latestCustomer,
      latestCustomerTaxId: row.latestCustomerTaxId,
    });
    return { partyBills: pick(bill), findBill: pick(found.json) };
  }

  const both = (customer: { legalName: string; taxId: string }) => {
    const named = { latestCustomer: customer.legalName, latestCustomerTaxId: customer.taxId };
    return { partyBills: named, findBill: named };
  };

  it("names the customer a printed bill was moved to, with their tax number", async () => {
    const { party, saleId } = await printedBill();

    await moved(saleId);

    expect(await namedOn(party)).toEqual(both(LIGHTHOUSE));
  });

  it("names the moved-to customer's corrected name once their new invoice is corrected", async () => {
    const { party, saleId } = await printedBill();
    const { invoiceSaleId } = await moved(saleId);
    const corrected = { ...LIGHTHOUSE, legalName: "Lighthouse Supplies Group SA" };

    const answer = await changeTo(invoiceSaleId, corrected);

    expect(answer.status, JSON.stringify(answer.json)).toBe(200);
    expect(answer.json).toMatchObject({ kind: "details" });
    expect(await namedOn(party)).toEqual(both(corrected));
  });

  it("names nobody beside a bill's own customer until its invoice is corrected, then the corrected name", async () => {
    const { party, saleId } = await printedBill();
    expect(await namedOn(party)).toEqual({
      partyBills: { latestCustomer: undefined, latestCustomerTaxId: undefined },
      findBill: { latestCustomer: undefined, latestCustomerTaxId: undefined },
    });
    const corrected = { ...HARBOUR, legalName: "Harbour Foods SL" };

    const answer = await changeTo(saleId, corrected);

    expect(answer.status, JSON.stringify(answer.json)).toBe(200);
    expect(answer.json).toMatchObject({ kind: "details" });
    expect(await namedOn(party)).toEqual(both(corrected));
  });
});
