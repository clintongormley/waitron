import { randomUUID } from "node:crypto";
import { DatabaseSync } from "node:sqlite";
import { eq, sql } from "drizzle-orm";
import { describe, expect, it, vi } from "vitest";
import type { WaitingCustomer } from "@waitron/core";
import { taxpayer, workingOrders } from "@waitron/db";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import { manifestSets, migrationOptionsFor } from "@waitron/migrations";
import { saleId as brandSaleId } from "@waitron/shared";
import { readFindBill, readFindBills } from "./find-bill-bills.js";
import { parseBillsQuery } from "./find-bill-query.js";
import { readPartyBills } from "./parties.js";
import { checkItemsInvoice } from "./pay-for-items-invoice.js";
import { readBillChoices } from "./party-bill-choices.js";
import { inTx, seatedWith, send, type Answer } from "./testing/bill-venue.js";
import { deferredCloseKit } from "./testing/deferred-close-fixture.js";
import * as fixture from "./testing/full-invoice-give-back.js";
import { LIGHTHOUSE, moveTo } from "./testing/moved-deferred-invoice.js";
import { provisionOrderVenue, type OrderVenue } from "./testing/order-venue.js";
import {
  billRevisionOf,
  closeReopening,
  printed,
  reopenInPlace,
  serve,
  split,
} from "./testing/split-after-print-fixture.js";
import { TORTE } from "./testing/venue-dessert.js";
import { offerProducts } from "./testing/zone-offers.js";
import { deleteWaitingCustomer, storeWaitingCustomer } from "./waiting-customer.js";
import { readHeldOrder } from "./working-order-held-read.js";
import { recipientColumns } from "./working-order-invoice.js";

let venue: OrderVenue;
let adminCookie: string;

useVenueDb({
  resetPerTest: false,
  migrations: migrationOptionsFor(manifestSets(), null),
  timeoutMs: 60_000,
  setup: async (db) => {
    venue = await provisionOrderVenue(db);
    await inTx(venue, async (tx) => {
      await offerProducts(tx, { zone: "tables" });
      await tx.update(taxpayer).set({ taxpayerDomicile: "8 Tax Street, 28001 Madrid" });
      adminCookie = await fixture.adminTillCookie(tx, venue);
    });
    db.run(sql`update device_profiles set capabilities = json_insert(capabilities, '$[#]', 'print-receipt')
      where name = 'Counter till'`);
  },
});

const HARBOUR = {
  taxId: fixture.CUSTOMER_TAX_ID,
  legalName: "Harbour Foods",
  address: "2 Main Street, 28013 Madrid, Madrid",
  countryCode: "ES",
};
const VISITOR = {
  taxId: "X1234567",
  legalName: "Jean Dupont",
  address: "1 Rue de Rivoli, 75001 Paris",
  countryCode: "FR",
  identifierType: "passport" as const,
  identifierCountryCode: "FR",
};
const EMAILED = { medium: "email", recipient: "customer@example.test" } as const;
type Party = { partyId: string; tabId: string };

const ok = (answer: Answer) => expect(answer.status, JSON.stringify(answer.json)).toBe(200);

/** A table's bill of `names`, printed as a full invoice to Harbour Foods, unpaid. */
async function invoiced(...names: string[]): Promise<Party> {
  const party = await seatedWith(venue, ...names);
  await fixture.chooseFullInvoice(venue, party.tabId);
  await printed(venue, party);
  return party;
}

/** A table's bill printed as a full invoice to `recipient`, its email saved as how it goes. */
async function emailed(recipient: typeof HARBOUR): Promise<Party> {
  const party = await seatedWith(venue, TORTE);
  await venue.db
    .update(workingOrders)
    .set({
      invoiceType: "F1",
      ...recipientColumns(recipient),
      invoiceDelivery: { ...EMAILED, personId: venue.operatorId },
    })
    .where(eq(workingOrders.id, party.tabId));
  return printed(venue, party);
}

const reopen = async ({ tabId }: Party) => ok(await reopenInPlace(venue, tabId));

/** Presses Change customer on the bill's invoice. */
const changeTo =
  (recipient: object) =>
  async ({ tabId }: Party) => {
    const path = `/api/transactions/${await fixture.saleOf(venue, tabId)}/customer-change`;
    ok(
      await fixture.pressChange(venue.app, adminCookie, path, {
        submissionId: randomUUID(),
        recipient,
      }),
    );
  };

/** Moves the bill's invoice to Lighthouse. */
const move = async ({ tabId }: Party) => moveTo({ venue }, await fixture.saleOf(venue, tabId));

/** Makes the bill's receipt a full invoice, to a customer with Harbour Foods' tax number. */
const makeFull = async ({ tabId }: Party) =>
  fixture.makeFullInvoice(venue.app, adminCookie, await fixture.saleOf(venue, tabId));

/** The invoice the table's bills name for the party's bill, and an open bill's own read too. */
async function shown({ partyId, tabId }: Party) {
  return inTx(venue, async (tx) => {
    const bill = (await readPartyBills(tx, partyId)).find((row) => row.workingOrderId === tabId)!;
    const pick = (row: Pick<typeof bill, "invoiceType" | "invoiceDelivery"> & object) => ({
      invoiceType: row.invoiceType,
      recipient: (row as { recipient?: unknown }).recipient ?? null,
      delivery: row.invoiceDelivery ?? null,
    });
    if (bill.status === "open") expect(pick(await readHeldOrder(tx, tabId))).toEqual(pick(bill));
    return pick(bill);
  });
}

/** Find a bill's own read of the party's bill, and its row in the list. */
const found = ({ tabId }: Party) =>
  inTx(venue, async (tx) => {
    const page = await readFindBills(tx, parseBillsQuery(new URLSearchParams()));
    return [await readFindBill(tx, tabId), page.rows.find((row) => row.workingOrderId === tabId)!];
  });

const fullTo = (recipient: object, delivery: object | null = null) => ({
  invoiceType: "F1",
  recipient,
  delivery,
});

function payShowing(billId: string, shownInvoice: object | null) {
  return send(venue.app, venue.cookie, "POST", `/api/working-orders/${billId}/payments`, {
    submissionId: randomUUID(),
    kind: "contribution",
    amount: "5.00",
    method: "cash",
    tendered: "5.00",
    applied: "5.00",
    tip: "0.00",
    shownInvoice,
  });
}

describe("the customer a reopened bill's reads name", () => {
  it("is the one its invoice was moved to before it was reopened, no longer sent to the old one's address", async () => {
    const party = await seatedWith(venue, TORTE);
    await fixture.chooseFullInvoice(venue, party.tabId);
    const emailed = { medium: "email", recipient: "harbour@example.test" };
    venue.db.run(
      sql`update working_orders set invoice_delivery = ${JSON.stringify(emailed)} where id = ${party.tabId}`,
    );
    await printed(venue, party);
    await reopen(party);
    expect(await shown(party)).toEqual(fullTo(HARBOUR, emailed));
    closeReopening(venue, party.tabId);
    await move(party);

    await reopen(party);

    expect(await shown(party)).toEqual(fullTo(LIGHTHOUSE));
  });

  it("is the one a receipt was made a full invoice for", async () => {
    const party = await seatedWith(venue, TORTE);
    await printed(venue, party);
    await reopen(party);
    expect(await shown(party)).toEqual({ invoiceType: "F2", recipient: null, delivery: null });
    closeReopening(venue, party.tabId);
    await makeFull(party);

    await reopen(party);

    expect(await shown(party)).toMatchObject(
      fullTo({ taxId: fixture.CUSTOMER_TAX_ID, legalName: "Acme SL" }),
    );
  });

  it.each([
    ["document type", { identifierType: "residence-country-id" }, null],
    ["issuing country", { identifierCountryCode: "GB" }, null],
    ["legal name", { legalName: "Jean Dupont Martin" }, EMAILED],
  ])("keeps the old email only for the same customer: another %s", async (_, change, delivery) => {
    const party = await emailed(VISITOR);
    const recipient = { ...VISITOR, ...change };
    await changeTo(recipient)(party);

    await reopen(party);

    expect(await shown(party)).toEqual(fullTo(recipient, delivery));
  });

  it("is the one waiting on that bill, the last stored, before the one its invoice names", async () => {
    const [party, other] = [await invoiced(TORTE), await invoiced(TORTE)];
    await reopen(party);
    await reopen(other);
    const wait = async ({ tabId }: Party, customer: WaitingCustomer["customer"]) => {
      const invoiceSaleId = brandSaleId(await fixture.saleOf(venue, tabId));
      const [askedBy, approvedBy] = [venue.operatorId, venue.adminId];
      const row = { invoiceSaleId, customer, askedBy, approvedBy, delivery: null };
      await inTx(venue, (tx) => storeWaitingCustomer(tx, tabId, { ...row, files: "new" }));
    };
    await wait(other, LIGHTHOUSE);
    await wait(party, LIGHTHOUSE);
    await wait(party, VISITOR);
    expect([await shown(party), await shown(other)]).toEqual([fullTo(VISITOR), fullTo(LIGHTHOUSE)]);
    expect(await found(party)).toMatchObject([
      { invoiceType: "F1", recipient: { taxId: VISITOR.taxId } },
      { invoiceType: "F1", recipient: { taxId: VISITOR.taxId } },
    ]);

    await inTx(venue, (tx) => deleteWaitingCustomer(tx, party.tabId));

    expect([await shown(party), await shown(other)]).toEqual([fullTo(HARBOUR), fullTo(LIGHTHOUSE)]);
  });

  it("stays the order's own on a bill never reopened", async () => {
    const party = await invoiced(TORTE);
    const open = await seatedWith(venue, TORTE);
    await move(party);

    expect(await shown(party)).toEqual(fullTo(HARBOUR));
    expect(await shown(open)).toEqual({ invoiceType: "F2", recipient: null, delivery: null });
  });

  it("is read for many bills in the same statements as for one", async () => {
    const parties: Party[] = [];
    for (let i = 0; i < 4; i++) {
      const party = await invoiced(TORTE);
      if (i % 2 === 0) await move(party);
      await reopen(party);
      parties.push(party);
    }
    const ids = parties.map(({ tabId }) => tabId);
    const read = (billIds: string[]) =>
      inTx(venue, async (tx) => {
        const prepare = vi.spyOn(DatabaseSync.prototype, "prepare");
        try {
          const choices = await readBillChoices(tx, billIds);
          return {
            statements: prepare.mock.calls.length,
            taxIds: billIds.map((id) => choices.get(id)!.recipientTaxId),
          };
        } finally {
          prepare.mockRestore();
        }
      });

    const one = await read(ids.slice(0, 1));
    const four = await read(ids);

    expect(one.statements).toBeGreaterThan(0);
    expect(four).toEqual({
      statements: one.statements,
      taxIds: [LIGHTHOUSE.taxId, HARBOUR.taxId, LIGHTHOUSE.taxId, HARBOUR.taxId],
    });
  });
});

it("refuses a till still showing the old customer of a reopened bill, and serves one showing the new one", async () => {
  const party = await invoiced(TORTE);
  await move(party);
  await reopen(party);

  const old = await payShowing(party.tabId, { taxId: HARBOUR.taxId });
  expect({ status: old.status, code: old.json.code }).toEqual({
    status: 409,
    code: "invoice.choice_changed",
  });
  ok(await payShowing(party.tabId, { taxId: LIGHTHOUSE.taxId }));
});

it.each([
  ["moved to another customer", () => invoiced(TORTE), changeTo(LIGHTHOUSE), LIGHTHOUSE.taxId],
  [
    "made a full invoice",
    async () => printed(venue, await seatedWith(venue, TORTE)),
    makeFull,
    fixture.CUSTOMER_TAX_ID,
  ],
])(
  "takes a payment naming the invoice Find a bill shows, once reopened and %s",
  async (_, print, change, taxId) => {
    const party = await print();
    await reopen(party);
    await change(party);
    const expectedRevision = await billRevisionOf(venue, party.tabId);
    const path = `/api/working-orders/${party.tabId}/close-reopened`;
    ok(await send(venue.app, venue.cookie, "POST", path, { how: "print", expectedRevision }));

    const rows = await found(party);

    for (const { invoiceType, recipient } of rows) {
      ok(await payShowing(party.tabId, recipient && { taxId: recipient.taxId }));
      expect({ invoiceType, taxId: recipient?.taxId }).toEqual({ invoiceType: "F1", taxId });
    }
  },
);

it.each([
  ["its own email while it names the same customer", async () => {}, HARBOUR, EMAILED],
  ["no email once it was moved to another", move, LIGHTHOUSE, null],
])("gives a bill reopened to split %s", async (_, change, recipient, delivery) => {
  const party = await emailed(HARBOUR);
  await change(party);

  const answer = await split(venue, party.tabId, venue.cookie);

  ok(answer);
  expect(await shown({ ...party, tabId: answer.json.billId as string })).toEqual(
    fullTo(recipient, delivery),
  );
});

it("marks a split copy whose receipt was made a full invoice as starting Pay for items with one, and accepts a choice for it", async () => {
  const party = await seatedWith(venue, TORTE, "House salad");
  const source = await printed(venue, await seatedWith(venue, TORTE));
  ok(await serve(venue, party, party.tabId));
  venue.db.run(
    sql`update working_orders set reopened_from = ${source.tabId} where id = ${party.tabId}`,
  );
  await printed(venue, party);
  await makeFull(party);
  await reopen(party);

  await inTx(venue, async (tx) => {
    const bills = await readPartyBills(tx, party.partyId);
    expect(bills.find((row) => row.workingOrderId === party.tabId)).toMatchObject({
      itemsStartAsFullInvoice: true,
    });
    expect(
      await checkItemsInvoice(
        tx,
        venue.backend,
        venue.cfg,
        party.tabId,
        { invoiceType: "F1", recipient: HARBOUR },
        { personId: venue.operatorId, emailAvailable: false },
      ),
    ).toMatchObject({ recipientTaxId: HARBOUR.taxId });
  });
});

it("closes a bill as a deferred payment for the customer its reads name after a reopening", async () => {
  const party = await invoiced(TORTE);
  await reopen(party);
  closeReopening(venue, party.tabId);
  await move(party);
  const kit = deferredCloseKit(venue, "");
  const request = async (recipient: typeof HARBOUR) =>
    kit.close(await kit.requestFor(party.tabId, "18.00", party.partyId, { recipient }));

  expect(await shown(party)).toEqual(fullTo(LIGHTHOUSE));
  await expect(request(HARBOUR)).rejects.toMatchObject({ code: "deferred_close.conflict" });
  expect(await request(LIGHTHOUSE)).toMatchObject({ workingOrderId: party.tabId });
});
