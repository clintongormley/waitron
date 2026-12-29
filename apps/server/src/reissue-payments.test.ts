import { setPartyGuestCount } from "./parties.js";
import { issueOrderInvoice } from "./testing/issue-order.js";
import { testTradingAdmission } from "./testing/trading-admission.js";
import { payInCash, revisionOf } from "./testing/split-after-print-fixture.js";
import { randomUUID } from "node:crypto";
import { eq, sql } from "drizzle-orm";
import { expect, it } from "vitest";
import { listAdjustmentReasons } from "@waitron/adjustments";
import { receiptLabelsFor } from "@waitron/country-packs";
import { billAdvances, taxpayer } from "@waitron/db";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import { manifestSets, migrationOptionsFor } from "@waitron/migrations";
import { saleId as brandSaleId } from "@waitron/shared";
import type { GiveBackRequest } from "./give-back-plan.js";
import { readReceiptEmailDocument, readInvoiceDocument } from "./invoice-document.js";
import { layoutA4Invoice } from "./invoice-layout.js";
import {
  inTx,
  provisionBillVenue,
  seatedWith,
  send,
  tabWith,
  type BillVenue,
} from "./testing/bill-venue.js";
import * as giveBack from "./testing/full-invoice-give-back.js";
import { addTabRound } from "./testing/order-writer-fixture.js";
import { createTable } from "./testing/live-table.js";
import { openPartyTab } from "./testing/serve-line.js";
import { REISSUE_CUSTOMER, reissue, seedReissuedReceipt } from "./testing/reissued-receipt.js";
import { tillReceiptPreview } from "./till-receipt-preview.js";
import { readTransactionReceipt } from "./transaction-receipt.js";
import { readOrderDetail } from "./orders-detail.js";
import "./errors.js";

let venue: BillVenue;
let reasonId: string;
/** The administrator, holding every right, signed in on the first till. */
let adminCookie: string;

useVenueDb({
  resetPerTest: false,
  migrations: migrationOptionsFor(manifestSets(), null),
  timeoutMs: 60_000,
  setup: async (db) => {
    venue = await provisionBillVenue(db);
    await inTx(venue, async (tx) => {
      await tx.update(taxpayer).set({ taxpayerDomicile: "Calle Fiscal 8, Madrid" });
      reasonId = (await listAdjustmentReasons(tx))[0]!.id;
      adminCookie = await giveBack.adminTillCookie(tx, venue);
    });
  },
});

function paper(saleId: string) {
  return inTx(venue, (tx) => readTransactionReceipt(venue.backend, tx, venue.cfg, saleId));
}

function a4(saleId: string) {
  return inTx(venue, async (tx) => readInvoiceDocument(venue.backend, tx, venue.cfg, saleId));
}

function email(saleId: string) {
  return inTx(venue, async (tx) => readReceiptEmailDocument(venue.backend, tx, venue.cfg, saleId));
}

/** The receipt paper's printed text, as the till's preview draws it. */
async function printedText(saleId: string): Promise<string> {
  const ticket = await paper(saleId);
  const preview = await inTx(venue, (tx) => tillReceiptPreview(tx, saleId, ticket, false));
  return JSON.stringify(preview.receiptPreview);
}

function paymentsOf(document: { tender: unknown; payments?: unknown; owed?: unknown }) {
  return { tender: document.tender, payments: document.payments, owed: document.owed };
}

it("a full invoice made from a card receipt prints the receipt's card payment and owes nothing", async () => {
  const party = await seatedWith(venue, "Small beer");
  const swap = await seedReissuedReceipt(venue, party.tabId);
  const receipt = paymentsOf(await paper(swap.receipt.saleId));
  expect(receipt.tender).toMatchObject({ method: "card", charged: "9.00" });

  expect(paymentsOf(await paper(swap.fullInvoice.saleId))).toEqual(receipt);
  expect(paymentsOf((await a4(swap.fullInvoice.saleId)).result)).toEqual(receipt);
  expect(paymentsOf((await email(swap.fullInvoice.saleId)).result)).toEqual(receipt);
});

it("the credit cancelling a receipt prints no payment, nothing owed and no price each", async () => {
  const party = await seatedWith(venue, "Small beer");
  const swap = await seedReissuedReceipt(venue, party.tabId);
  const none = { tender: { method: "unpaid" }, payments: undefined, owed: undefined };

  expect(paymentsOf(await paper(swap.credit.saleId))).toEqual(none);
  const emailed = await email(swap.credit.saleId);
  expect(paymentsOf(emailed.result)).toEqual(none);
  expect(emailed.deferredPayment).toBeUndefined();
});

/** Takes the payment `body` on the bill `billId` on the first till. */
function pay(billId: string, body: Record<string, unknown>) {
  return send(venue.app, venue.cookie, "POST", `/api/working-orders/${billId}/payments`, {
    submissionId: randomUUID(),
    kind: "contribution",
    tip: "0.00",
    ...body,
  });
}

/** A bill of Seafood rice and two Steaks (85.00) paid 25.00 by hand-keyed card, then 60.00 cash
 * from 65.00. */
async function paidByCardAndCash(): Promise<string> {
  const billId = await inTx(venue, async (tx) => {
    const table = await createTable(tx, { label: `M-${randomUUID()}`, zoneId: venue.zoneId });
    const lines = [
      { menuItemId: venue.offerFor("Seafood rice"), quantity: "1" },
      { menuItemId: venue.offerFor("Steak"), quantity: "2" },
    ];
    return (await openPartyTab(tx, venue.cfg, { tableId: table.id, lines })).tabId;
  });
  const card = await pay(billId, {
    method: "card",
    entry: "manual",
    externalRef: "OP-12",
    amount: "25.00",
    applied: "25.00",
  });
  expect(card.status, JSON.stringify(card)).toBe(200);
  const cash = await pay(billId, {
    method: "cash",
    amount: "60.00",
    tendered: "65.00",
    applied: "60.00",
  });
  expect(cash.status, JSON.stringify(cash)).toBe(200);
  return giveBack.saleOf(venue, billId);
}

it("a full invoice made from a receipt paid by card and cash prints both payments", async () => {
  const receiptId = await paidByCardAndCash();
  const receipt = paymentsOf(await paper(receiptId));
  expect(receipt.payments).toMatchObject([
    { method: "card", amount: "25.00" },
    { method: "cash", amount: "60.00", tendered: "65.00", change: "5.00" },
  ]);
  expect(receipt.owed).toBeUndefined();

  const { invoiceSaleId } = await reissue(venue, brandSaleId(receiptId));
  expect(paymentsOf(await paper(invoiceSaleId))).toEqual(receipt);
  expect(paymentsOf((await a4(invoiceSaleId)).result)).toEqual(receipt);
});

it("the credit of a receipt that printed a price each prints one restaurant-service line and no price each", async () => {
  const receiptId = await paidByCardAndCash();
  const { creditSaleId } = await reissue(venue, brandSaleId(receiptId));
  const each = venue.cfg.locale.startsWith("es") ? "por unidad" : "each";
  expect(await printedText(receiptId)).toContain(each);

  const credit = await printedText(creditSaleId);
  const service = receiptLabelsFor("es-ES").restaurantService;
  expect(credit).toContain(`"caption":"${service}","amount":"-85,00"`);
  expect(credit).not.toContain("Steak");
  expect(credit).not.toContain(each);
});

it("a full invoice made from a receipt with a refunded payment prints the refund and owes nothing", async () => {
  const billId = await tabWith(venue, "Seafood rice");
  const cash = await pay(billId, {
    method: "cash",
    amount: "25.00",
    tendered: "25.00",
    applied: "25.00",
  });
  expect(cash.status, JSON.stringify(cash)).toBe(200);
  const refund = await send(
    venue.app,
    venue.cookie,
    "POST",
    `/api/working-orders/${billId}/payments/${(cash.json.payment as { id: string }).id}/refunds`,
    {
      submissionId: randomUUID(),
      appliedAmount: "5.00",
      tipAmount: "0.00",
      reason: "Returned",
      override: { personId: venue.adminId, pin: "1234" },
    },
  );
  expect(refund.status, JSON.stringify(refund)).toBe(200);
  const card = await pay(billId, {
    method: "card",
    entry: "manual",
    externalRef: "OP-12",
    amount: "15.00",
    applied: "15.00",
  });
  expect(card.status, JSON.stringify(card)).toBe(200);
  const receiptId = await giveBack.saleOf(venue, billId);
  const receipt = paymentsOf(await paper(receiptId));
  expect(receipt.payments).toMatchObject([
    { method: "cash", amount: "20.00", refunds: [{ method: "cash", amount: "5.00", tip: "0.00" }] },
    { method: "card", amount: "15.00", refunds: [] },
  ]);
  expect(receipt.owed).toBeUndefined();

  const { invoiceSaleId } = await reissue(venue, brandSaleId(receiptId));
  expect(paymentsOf(await paper(invoiceSaleId))).toEqual(receipt);
  expect(paymentsOf((await a4(invoiceSaleId)).result)).toEqual(receipt);
});

/** Gives back `request` from `saleId` through the till's Give back, as the administrator. */
async function givenBack(saleId: string, request: GiveBackRequest): Promise<void> {
  const body = await giveBack.giveBackBody(venue, adminCookie, saleId, request, reasonId);
  const given = await send(
    venue.app,
    adminCookie,
    "POST",
    `/api/transactions/${saleId}/give-back`,
    request.cashInstead ? { ...body, override: { personId: venue.adminId, pin: "1234" } } : body,
  );
  expect(given.status, JSON.stringify(given.json)).toBe(200);
}

async function beersPaid(...parts: giveBack.Part[]) {
  const billId = await tabWith(venue, "Small beer");
  await inTx(venue, (tx) =>
    addTabRound(tx, venue.cfg, billId, [
      { menuItemId: venue.offerFor("Small beer"), quantity: "2" },
    ]),
  );
  for (const part of parts) await giveBack.payPart(venue, billId, part);
  const receiptId = await giveBack.saleOf(venue, billId);
  const view = await send(
    venue.app,
    adminCookie,
    "GET",
    `/api/transactions/${receiptId}/give-back`,
  );
  const [beer] = (view.json as unknown as { lines: { id: string }[] }).lines;
  return { billId, receiptId, beerId: beer!.id };
}

it("prints a completed sale's cash payout on the full invoice made later", async () => {
  const { billId, receiptId } = await beersPaid({ reader: "9.00" });
  const way = giveBack.tenderOf(venue, receiptId, "card");
  await givenBack(receiptId, giveBack.ask("goodwill", "3.00", { way, cashInstead: true }));
  const detail = await inTx(venue, (tx) => readOrderDetail(tx, billId, "all", false));
  expect(detail.tenders).toMatchObject([
    { method: "card", amount: "9.00", refunds: [{ method: "cash", applied: "3.00" }] },
  ]);
  expect(detail.payments).toMatchObject([{ method: "card", applied: "9.00", refunds: [] }]);
  const { invoiceSaleId } = await reissue(venue, brandSaleId(receiptId));
  const invoice = await a4(invoiceSaleId);
  expect(invoice.result.total).toBe("6.00");
  const printed = layoutA4Invoice(invoice).flatMap(({ elements }) =>
    elements.flatMap((element) =>
      element.kind === "text" ? [element.text.replace(/\s+/g, " ")] : [],
    ),
  );
  const labels = receiptLabelsFor(venue.cfg.locale);
  const cashPayout = "Devuelto en efectivo";
  expect(printed).toContain(`${labels.paid} · ${labels.card} 9,00 €`);
  expect(printed).toContain(`${cashPayout} −3,00 €`);
  expect(await printedText(invoiceSaleId)).toContain(cashPayout);
});

/** A card receipt for three beers, one given back to the card before the swap: the receipt, its
 * full invoice, the card tender and what the full invoice lists. */
async function beerGivenBackThenSwapped() {
  const { receiptId, beerId } = await beersPaid({ reader: "9.00" });
  const way = giveBack.tenderOf(venue, receiptId, "card");
  await givenBack(receiptId, giveBack.ask("dishes", "3.00", { way, lineIds: [beerId] }));
  const receipt = paymentsOf(await paper(receiptId));
  expect(receipt.payments).toMatchObject([{ method: "card", amount: "9.00", refunds: [] }]);
  expect(receipt.owed).toBeUndefined();

  const { invoiceSaleId } = await reissue(venue, brandSaleId(receiptId));
  const refunded = {
    ...receipt,
    payments: [
      {
        ...(receipt.payments as object[])[0],
        amount: "6.00",
        refunds: [{ method: "card", amount: "3.00", tip: "0.00" }],
      },
    ],
  };
  return { receiptId, invoiceSaleId, way, refunded };
}

it("a full invoice made from a receipt whose beer was given back after it settled prints the card's charge and that refund, owing nothing", async () => {
  const { invoiceSaleId, way, refunded } = await beerGivenBackThenSwapped();
  expect(paymentsOf(await paper(invoiceSaleId))).toEqual(refunded);
  expect(paymentsOf((await a4(invoiceSaleId)).result)).toEqual(refunded);
  const emailed = await email(invoiceSaleId);
  expect(paymentsOf(emailed.result)).toEqual(refunded);
  expect(emailed.result.total).toBe("6.00");

  // A refund after the swap is filed on the full invoice's own corrective, so its total stays.
  await givenBack(invoiceSaleId, giveBack.ask("goodwill", "2.00", { way }));
  expect(paymentsOf(await paper(invoiceSaleId))).toEqual(refunded);
});

/** Moves the `sales` row `saleId` to `place` in the table's `rowid` order. `sales` is append-only,
 * so its triggers are dropped and put back around the move. */
async function moveSale(saleId: string, place: "first" | "last"): Promise<void> {
  await inTx(venue, async (tx) => {
    const triggers = await tx.all<{ name: string; sql: string }>(
      sql`select name, sql from sqlite_master where type = 'trigger' and tbl_name = 'sales'`,
    );
    for (const { name } of triggers) await tx.run(sql.raw(`drop trigger "${name}"`));
    await tx.run(
      place === "first"
        ? sql`update sales set rowid = (select min(rowid) - 1 from sales) where id = ${saleId}`
        : sql`update sales set rowid = (select max(rowid) + 1 from sales) where id = ${saleId}`,
    );
    for (const trigger of triggers) await tx.run(sql.raw(trigger.sql));
  });
}

it("a full invoice lists the refunds given back before the swap whatever order the box holds the sales rows in", async () => {
  const { receiptId, invoiceSaleId, way, refunded } = await beerGivenBackThenSwapped();
  await givenBack(invoiceSaleId, giveBack.ask("goodwill", "2.00", { way }));
  const ofReceipt = await venue.db.all<{ id: string }>(
    sql`select id from sales where corrects_sale_id = ${receiptId} and replaces_original = 0`,
  );
  expect(ofReceipt).toHaveLength(1);
  const [before] = ofReceipt;
  const [after] = await venue.db.all<{ id: string }>(
    sql`select id from sales where corrects_sale_id = ${invoiceSaleId}`,
  );
  await moveSale(before!.id, "last");
  await moveSale(after!.id, "first");

  expect(paymentsOf(await paper(invoiceSaleId))).toEqual(refunded);
});

it("a full invoice leaves off a payment given back whole before the swap, as a settled receipt leaves off one given back whole before it settled", async () => {
  const { receiptId, beerId } = await beersPaid({ reader: "6.00" }, { cash: "3.00" });
  await givenBack(receiptId, giveBack.ask("dishes", "3.00", { lineIds: [beerId] }));
  const receipt = paymentsOf(await paper(receiptId));
  expect(receipt.payments).toMatchObject([
    { method: "card", amount: "6.00", refunds: [] },
    { method: "cash", amount: "3.00", refunds: [] },
  ]);

  const { invoiceSaleId } = await reissue(venue, brandSaleId(receiptId));
  const swapped = {
    ...receipt,
    payments: [(receipt.payments as object[])[0]],
  };
  expect(paymentsOf(await paper(invoiceSaleId))).toEqual(swapped);
  expect(paymentsOf((await a4(invoiceSaleId)).result)).toEqual(swapped);
});

async function fourGuests() {
  const party = await seatedWith(venue, "House salad");
  await inTx(venue, (tx) =>
    setPartyGuestCount(tx, {
      partyId: party.partyId,
      guestCount: 4,
      expectedPartyRevision: party.revision,
    }),
  );
  return party;
}

it("keeps four guests when a full invoice is printed before payment and two guests join later", async () => {
  const party = await fourGuests();
  await giveBack.chooseFullInvoice(venue, party.tabId);
  await issueOrderInvoice(
    { ...venue, admission: testTradingAdmission() },
    venue.cfg,
    party.tabId,
    venue.operatorId,
  );
  const saleId = await giveBack.saleOf(venue, party.tabId);
  await inTx(venue, (tx) =>
    setPartyGuestCount(tx, {
      partyId: party.partyId,
      guestCount: 6,
      expectedPartyRevision: revisionOf(venue, party.partyId),
    }),
  );
  expect((await a4(saleId)).guests).toBe(4);
});

it("leaves the party count off an advance issued as a full invoice", async () => {
  const { tabId } = await fourGuests();
  await giveBack.chooseFullInvoice(venue, tabId);
  await payInCash(venue, tabId, "3.00", true);
  const [advance] = await venue.db
    .select()
    .from(billAdvances)
    .where(eq(billAdvances.workingOrderId, tabId));
  const saleId = advance!.advanceSaleId;
  expect((await a4(saleId)).guests).toBeUndefined();
});

it("keeps the paid receipt's guests when it becomes a full invoice", async () => {
  const { tabId } = await fourGuests();
  await payInCash(venue, tabId, "12.00");
  const receipt = await giveBack.saleOf(venue, tabId);
  const { invoiceSaleId, creditSaleId } = await reissue(venue, brandSaleId(receipt));
  expect((await a4(invoiceSaleId)).guests).toBe(4);
  expect((await email(creditSaleId)).guests).toBe(4);
  const { perPerson } = receiptLabelsFor(venue.cfg.locale);
  expect(await printedText(invoiceSaleId)).toContain(perPerson);
  expect(await printedText(creditSaleId)).not.toContain(perPerson);
});

it("keeps the guests when a full invoice changes customer", async () => {
  const { tabId } = await fourGuests();
  await giveBack.chooseFullInvoice(venue, tabId);
  await payInCash(venue, tabId, "12.00");
  const original = await giveBack.saleOf(venue, tabId);
  const changed = await giveBack.pressChange(
    venue.app,
    adminCookie,
    `/api/transactions/${original}/customer-change`,
    {
      submissionId: randomUUID(),
      recipient: {
        ...REISSUE_CUSTOMER,
        taxId: "A58818501",
        address: "2 Main Street, 28013 Madrid, Madrid",
      },
    },
  );
  expect(changed.status, JSON.stringify(changed.json)).toBe(200);
  const { invoice } = changed.json as { invoice: { saleId: string } };
  expect((await a4(invoice.saleId)).guests).toBe(4);
  expect(await printedText(invoice.saleId)).toContain(receiptLabelsFor(venue.cfg.locale).perPerson);
});

it.each([2, null])(
  "uses the party of four on a full invoice despite payment guestCount %s",
  async (guestCount) => {
    const { tabId } = await fourGuests();
    await giveBack.chooseFullInvoice(venue, tabId);
    const paid = await pay(tabId, {
      method: "cash",
      amount: "12.00",
      applied: "12.00",
      tendered: "12.00",
      guestCount,
    });
    expect(paid.status, JSON.stringify(paid.json)).toBe(200);
    expect((await a4(await giveBack.saleOf(venue, tabId))).guests).toBe(4);
  },
);
