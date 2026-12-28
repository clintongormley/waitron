import { TORTE } from "./testing/venue-dessert.js";
import { randomUUID } from "node:crypto";
import { DatabaseSync } from "node:sqlite";
import { eq, sql } from "drizzle-orm";
import { describe, expect, it, onTestFinished, vi } from "vitest";
import { deviceProfiles, devices, taxpayer, withTransaction, workingOrders } from "@waitron/db";
import { insertA4Printer } from "@waitron/db/testing/printers.js";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import { seedDepartmentReceipt } from "@waitron/db/testing/seed.js";
import { manifestSets, migrationOptionsFor } from "@waitron/migrations";
import {
  correctiveRecordsOf,
  filedInvoiceOf,
} from "@waitron/fiscal-verifactu/test/invoice-records.js";
import { centsToDecimal } from "@waitron/shared";
import { departments } from "@waitron/venue-service";
import type { Hono } from "hono";
import { readBillEditState } from "./bill-editing.js";
import { readPartyBills } from "./parties.js";
import {
  adminTillCookie,
  chooseFullInvoice,
  CUSTOMER_TAX_ID,
  makeFullInvoice,
  markDelivered,
  payPart,
  saleOf,
} from "./testing/full-invoice-give-back.js";
import { listInvoicePrinter } from "./testing/invoice-printer.js";
import { moveTo } from "./testing/moved-deferred-invoice.js";
import {
  forgetPrints,
  letTheTillPrintReceipts,
  refuseCorrectionEmails,
  sentHow,
  takeTheTillsPrinter,
} from "./testing/receipt-printing-till.js";
import { alertsOf } from "./testing/undelivered-alerts.js";
import { failEmailContactReads } from "./testing/unreadable-email-contact.js";
import {
  inTx,
  seatedWith,
  send,
  statusOf,
  withSimplifiedInvoiceLimit,
  type Answer,
} from "./testing/bill-venue.js";
import { provisionOrderVenue, type OrderVenue } from "./testing/order-venue.js";
import * as fixture from "./testing/split-after-print-fixture.js";
import { offerProducts } from "./testing/zone-offers.js";
import { createTable } from "./testing/live-table.js";
import "./errors.js";
import { withoutRefundNeeds } from "./testing/refund-advice.js";

let venue: OrderVenue;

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
    });
    db.run(sql`update device_profiles set capabilities = json_insert(capabilities, '$[#]', 'print-receipt')
      where name = 'Counter till'`);
  },
});

type Party = { partyId: string; tabId: string };

const OTHER = {
  taxId: "12345678Z",
  legalName: "Lighthouse Catering",
  address: "9 Quay Road, 28013 Madrid, Madrid",
  countryCode: "ES",
};

/** A party's dishes printed as a full invoice naming Harbour Foods. */
async function printedFull(...names: string[]): Promise<Party> {
  const party = await seatedWith(venue, ...names);
  await chooseFullInvoice(venue, party.tabId);
  await fixture.printed(venue, party);
  return party;
}

async function dishOf(billId: string, name: string) {
  return (await fixture.dishesOf(venue, billId)).find((line) => line.name === name)!;
}

/** What the till sends to pay for the bill's `name`, at its price. */
async function itemBody(
  party: Party,
  billId: string,
  name: string,
  extra: Record<string, unknown> = {},
): Promise<Record<string, unknown>> {
  const dish = await dishOf(billId, name);
  const price = centsToDecimal(dish.lineTotal);
  return {
    submissionId: randomUUID(),
    picks: [{ lineId: dish.id }],
    partyId: party.partyId,
    expectedPartyRevision: fixture.revisionOf(venue, party.partyId),
    expectedEdits: [await inTx(venue, (tx) => readBillEditState(tx, billId))],
    method: "cash",
    applied: price,
    tendered: price,
    tip: "0.00",
    ...extra,
  };
}

function payItems(billId: string, body: unknown, app: Hono = venue.app): Promise<Answer> {
  return send(app, venue.cookie, "POST", `/api/working-orders/${billId}/item-payments`, body);
}

function previewItems(billId: string, body: unknown, app: Hono = venue.app): Promise<Answer> {
  return send(
    app,
    venue.cookie,
    "POST",
    `/api/working-orders/${billId}/item-payments/preview`,
    body,
  );
}

/** The ticket the bill issued: its customer and the kind it was filed as. */
async function ticketOf(billId: string) {
  const sold = await fixture.invoiceOf(venue, billId);
  return { taxId: sold.counterpartyTaxId, kind: filedInvoiceOf(venue.db, sold.id).kind };
}

/** Sets the unpaid bill's invoice back to a receipt. */
async function chooseReceipt(billId: string): Promise<void> {
  const [order] = await venue.db.select().from(workingOrders).where(eq(workingOrders.id, billId));
  const chosen = await send(
    venue.app,
    venue.cookie,
    "PUT",
    `/api/working-orders/${billId}/invoice-choice`,
    {
      revision: order!.revision,
      expectedEdit: await inTx(venue, (tx) => readBillEditState(tx, billId)),
      invoiceType: "F2",
      recipient: null,
    },
  );
  expect(chosen.status, JSON.stringify(chosen.json)).toBe(200);
}

/** The bill reopened from `party`'s printed bill. */
async function reopenedOf(party: Party): Promise<string> {
  const reopened = await fixture.split(venue, party.tabId, venue.cookie);
  expect(reopened.status, JSON.stringify(reopened.json)).toBe(200);
  return reopened.json.billId as string;
}

/** `party`'s printed bill, reopened in place. */
async function reopenedInPlace(party: Party): Promise<{ party: Party; billId: string }> {
  const reopened = await fixture.reopenInPlace(venue, party.tabId);
  expect(reopened.status, JSON.stringify(reopened.json)).toBe(200);
  return { party, billId: party.tabId };
}

/** Makes the bill's receipt a full invoice to Acme SL; that invoice's sale id. */
async function madeFull(billId: string): Promise<string> {
  const cookie = await inTx(venue, (tx) => adminTillCookie(tx, venue));
  return (await makeFullInvoice(venue.app, cookie, await saleOf(venue, billId))).invoiceSaleId;
}

/** Each kind of bill Pay for items is asked on, made fresh: the party and the bill paid from. */
const SOURCES: Record<string, () => Promise<{ party: Party; billId: string }>> = {
  "a printed full invoice": async () => {
    const party = await printedFull(TORTE, "House salad");
    return { party, billId: party.tabId };
  },
  "a printed receipt": async () => {
    const party = await seatedWith(venue, TORTE, "House salad");
    await fixture.printed(venue, party);
    return { party, billId: party.tabId };
  },
  "a bill reopened from a printed full invoice": async () => {
    const party = await printedFull(TORTE, "House salad");
    return { party, billId: await reopenedOf(party) };
  },
  "a bill reopened from a printed full invoice, switched to a receipt": async () => {
    const party = await printedFull(TORTE, "House salad");
    const billId = await reopenedOf(party);
    await chooseReceipt(billId);
    return { party, billId };
  },
  "a bill reopened from a printed receipt": async () => {
    const party = await seatedWith(venue, TORTE, "House salad");
    await fixture.printed(venue, party);
    return { party, billId: await reopenedOf(party) };
  },
  "a bill reopened from a printed receipt, switched to a full invoice": async () => {
    const party = await seatedWith(venue, TORTE, "House salad");
    await fixture.printed(venue, party);
    const billId = await reopenedOf(party);
    await chooseFullInvoice(venue, billId);
    return { party, billId };
  },
  "a printed full invoice, reopened in place": async () =>
    reopenedInPlace(await printedFull(TORTE, "House salad")),
  "a printed receipt, reopened in place": async () =>
    reopenedInPlace(await fixture.printed(venue, await seatedWith(venue, TORTE, "House salad"))),
  "a full invoice moved to another customer, then reopened in place": async () => {
    const party = await printedFull(TORTE, "House salad");
    await moveTo({ venue }, await saleOf(venue, party.tabId));
    return reopenedInPlace(party);
  },
  "a receipt made a full invoice, then reopened in place": async () => {
    const party = await fixture.printed(venue, await seatedWith(venue, TORTE, "House salad"));
    await madeFull(party.tabId);
    return reopenedInPlace(party);
  },
  "an open bill never printed, set for a full invoice": async () => {
    const party = await seatedWith(venue, TORTE, "House salad");
    await chooseFullInvoice(venue, party.tabId);
    return { party, billId: party.tabId };
  },
};

/** The bill as the table's bill list sends it to the till. */
async function listedBill(billId: string): Promise<Record<string, unknown>> {
  const [row] = venue.db.all<{ party_id: string }>(
    sql`select party_id from working_orders where id = ${billId}`,
  );
  const bills = await send(venue.app, venue.cookie, "GET", `/api/parties/${row!.party_id}/bills`);
  const all = bills.json as unknown as { workingOrderId: string }[];
  return all.find((bill) => bill.workingOrderId === billId)!;
}

// What the box issues with no choice: a full invoice exactly on the bills marked true.
const STARTS_FULL: Record<keyof typeof SOURCES, boolean> = {
  "a printed full invoice": true,
  "a printed receipt": false,
  "a bill reopened from a printed full invoice": true,
  "a bill reopened from a printed full invoice, switched to a receipt": false,
  "a bill reopened from a printed receipt": false,
  "a bill reopened from a printed receipt, switched to a full invoice": true,
  "a printed full invoice, reopened in place": true,
  "a printed receipt, reopened in place": false,
  "a full invoice moved to another customer, then reopened in place": true,
  "a receipt made a full invoice, then reopened in place": true,
  "an open bill never printed, set for a full invoice": false,
};

describe("the bill list's mark and the invoice choice follow what Pay for items issues by default", () => {
  it.each(Object.entries(STARTS_FULL))("on %s (a full invoice: %s)", async (source, full) => {
    const plain = await SOURCES[source]!();
    const listed = await listedBill(plain.billId);
    const marked = listed.itemsStartAsFullInvoice === true;

    const paid = await payItems(
      plain.billId,
      await itemBody(plain.party, plain.billId, "House salad"),
    );

    expect(paid.status, JSON.stringify(paid.json)).toBe(200);
    const kind = (await ticketOf(paid.json.billId as string)).kind;
    expect({ kind, marked }).toEqual({ kind: full ? "F1" : "F2", marked: full });
    const named = (listed.recipient as { taxId: string } | null)?.taxId;
    expect((await ticketOf(paid.json.billId as string)).taxId).toBe(full ? named : null);

    const chosen = await SOURCES[source]!();
    const asked = await payItems(
      chosen.billId,
      await itemBody(chosen.party, chosen.billId, "House salad", {
        invoice: { invoiceType: "F1", recipient: OTHER },
      }),
    );
    if (full) {
      expect(asked.status, JSON.stringify(asked.json)).toBe(200);
      expect(await ticketOf(asked.json.billId as string)).toEqual({
        taxId: OTHER.taxId,
        kind: "F1",
      });
    } else {
      expect({ status: asked.status, json: asked.json }).toMatchObject({
        status: 400,
        json: { code: "management.request_invalid", params: { field: "invoice" } },
      });
    }
  });
});

it("a paid full invoice reopened in place: another guest's dish gets a receipt, and the invoice comes down to 20.00 with 10.00 to give back", async () => {
  const party = await seatedWith(venue, "Octopus", "Croquettes");
  await fixture.serve(venue, party, party.tabId);
  await payPart(venue, party.tabId, { cash: "30.00" });
  const invoiceId = await madeFull(party.tabId);
  await reopenedInPlace(party);

  const paid = await payItems(
    party.tabId,
    await itemBody(party, party.tabId, "Croquettes", { invoice: { invoiceType: "F2" } }),
  );

  expect(paid.status, JSON.stringify(paid.json)).toBe(200);
  const items = await fixture.invoiceOf(venue, paid.json.billId as string);
  expect({ total: items.total, name: items.counterpartyLegalName }).toEqual({
    total: 1000,
    name: null,
  });
  expect(filedInvoiceOf(venue.db, items.id)).toMatchObject({ kind: "F2", total: "10.00" });
  expect(correctiveRecordsOf(venue.db, invoiceId)).toEqual([
    {
      type: "R4",
      by: "replacement",
      purpose: "full_corrective",
      customer: CUSTOMER_TAX_ID,
      total: -1000,
    },
  ]);
  expect(await statusOf(venue, party.tabId)).toBe("settled");
  expect((await fixture.balanceOf(venue, party.tabId)).json).toMatchObject({
    total: "20.00",
    received: "30.00",
    overpaid: "10.00",
    refundDestinations: {
      overpaid: [
        { method: "cash", maximum: "10.00" },
        { method: "outside_waitron", maximum: "10.00" },
      ],
    },
  });
});

describe("Pay for items on a printed full invoice", () => {
  it("corrects the invoice down by an R4 substitution and issues a full invoice to the same customer", async () => {
    const party = await printedFull(TORTE, "House salad");
    const invoice = await fixture.invoiceOf(venue, party.tabId);
    const salad = await dishOf(party.tabId, "House salad");

    const paid = await payItems(party.tabId, await itemBody(party, party.tabId, "House salad"));

    expect(paid.status, JSON.stringify(paid.json)).toBe(200);
    expect(salad.lineTotal).toBeLessThan(invoice.total);
    expect(correctiveRecordsOf(venue.db, invoice.id)).toEqual([
      {
        type: "R4",
        by: "replacement",
        purpose: "full_corrective",
        customer: CUSTOMER_TAX_ID,
        total: -salad.lineTotal,
      },
    ]);
    expect(await ticketOf(paid.json.billId as string)).toEqual({
      taxId: CUSTOMER_TAX_ID,
      kind: "F1",
    });
  });

  it("with a receipt asked for, the person paid out gets a receipt", async () => {
    const party = await printedFull(TORTE, "House salad");

    const paid = await payItems(
      party.tabId,
      await itemBody(party, party.tabId, "House salad", { invoice: { invoiceType: "F2" } }),
    );

    expect(paid.status, JSON.stringify(paid.json)).toBe(200);
    expect(await ticketOf(paid.json.billId as string)).toEqual({ taxId: null, kind: "F2" });
  });

  it("with another customer, the full invoice names that customer", async () => {
    const party = await printedFull(TORTE, "House salad");

    const paid = await payItems(
      party.tabId,
      await itemBody(party, party.tabId, "House salad", {
        invoice: { invoiceType: "F1", recipient: OTHER },
      }),
    );

    expect(paid.status, JSON.stringify(paid.json)).toBe(200);
    expect(await ticketOf(paid.json.billId as string)).toEqual({ taxId: OTHER.taxId, kind: "F1" });
  });

  it("on a bill reopened from a printed full invoice the choice is taken too", async () => {
    const party = await printedFull(TORTE, "House salad");
    const reopened = await fixture.split(venue, party.tabId, venue.cookie);
    expect(reopened.status, JSON.stringify(reopened.json)).toBe(200);
    const billId = reopened.json.billId as string;

    const paid = await payItems(
      billId,
      await itemBody(party, billId, "House salad", { invoice: { invoiceType: "F2" } }),
    );

    expect(paid.status, JSON.stringify(paid.json)).toBe(200);
    expect(await ticketOf(paid.json.billId as string)).toEqual({ taxId: null, kind: "F2" });
  });

  it("the table's bills say which bills' items start as a full invoice, after they move to another table too", async () => {
    const fromFull = await printedFull(TORTE, "House salad");
    const fromReceipt = await seatedWith(venue, TORTE, "House salad");
    await fixture.printed(venue, fromReceipt);
    expect(await listedBill(fromFull.tabId)).toMatchObject({ itemsStartAsFullInvoice: true });
    const full = await reopenedOf(fromFull);
    const receipt = await reopenedOf(fromReceipt);
    expect(await listedBill(receipt)).not.toHaveProperty("itemsStartAsFullInvoice");
    await chooseFullInvoice(venue, receipt);
    const listed = async (billId: string) => {
      const bill = await listedBill(billId);
      const bills = await send(
        venue.app,
        venue.cookie,
        "GET",
        `/api/parties/${bill.partyId}/bills`,
      );
      const all = bills.json as unknown as { workingOrderId: string }[];
      return { ids: all.map((each) => each.workingOrderId), bill };
    };

    expect((await listed(full)).bill).toMatchObject({ itemsStartAsFullInvoice: true });
    expect((await listed(receipt)).bill).toMatchObject({ itemsStartAsFullInvoice: true });
    expect((await listed(fromFull.tabId)).bill).not.toHaveProperty("itemsStartAsFullInvoice");

    for (const [billId, from] of [
      [full, fromFull],
      [receipt, fromReceipt],
    ] as const) {
      const { id: tableId } = await withTransaction(venue.db, (tx) =>
        createTable(tx, { label: `Table ${randomUUID().slice(0, 8)}`, zoneId: venue.zoneId }),
      );
      const moved = await send(venue.app, venue.cookie, "POST", `/api/bills/${billId}/move`, {
        to: { tableId },
        expectedPartyRevision: fixture.revisionOf(venue, from.partyId),
        expectedEdits: [await inTx(venue, (tx) => readBillEditState(tx, billId))],
      });
      expect(moved.status, JSON.stringify(moved.json)).toBe(200);
    }
    const movedFull = await listed(full);
    expect(movedFull.ids).toEqual([full]);
    expect(movedFull.bill).toMatchObject({ itemsStartAsFullInvoice: true });
    const movedReceipt = await listed(receipt);
    expect(movedReceipt.ids).toEqual([receipt]);
    expect(movedReceipt.bill).toMatchObject({
      invoiceType: "F1",
      reopenedFrom: fromReceipt.tabId,
      itemsStartAsFullInvoice: true,
    });
  });

  it("the table's bills read which items start as a full invoice in the same statements for three printed and three reopened bills as for one of each", async () => {
    /** A party of `count` bills each printed as a full invoice, and `count` of them reopened. */
    const party = async (count: number) => {
      const names = Array.from({ length: count * 2 }, (_, i) =>
        i % 2 === 0 ? TORTE : "House salad",
      );
      const seated = await seatedWith(venue, ...names);
      const lines = await fixture.dishesOf(venue, seated.tabId);
      const billIds = [seated.tabId];
      for (const line of lines.slice(1)) {
        const moved = await send(
          venue.app,
          venue.cookie,
          "POST",
          `/api/bills/${seated.tabId}/move-dishes`,
          {
            partyId: seated.partyId,
            expectedPartyRevision: fixture.revisionOf(venue, seated.partyId),
            lineIds: [line.id],
            toBillId: null,
            expectedEdits: [await inTx(venue, (tx) => readBillEditState(tx, seated.tabId))],
          },
        );
        expect(moved.status, JSON.stringify(moved.json)).toBe(200);
        billIds.push(moved.json.billId as string);
      }
      for (const billId of billIds) {
        await chooseFullInvoice(venue, billId);
        await fixture.printed(venue, { partyId: seated.partyId, tabId: billId });
      }
      for (const billId of billIds.slice(0, count))
        await reopenedOf({ partyId: seated.partyId, tabId: billId });
      return seated.partyId;
    };
    const statements = async (partyId: string) => {
      const prepare = vi.spyOn(DatabaseSync.prototype, "prepare");
      try {
        const bills = await inTx(venue, (tx) => readPartyBills(tx, partyId));
        return {
          marked: bills.filter((bill) => bill.itemsStartAsFullInvoice === true).length,
          count: prepare.mock.calls.length,
        };
      } finally {
        prepare.mockRestore();
      }
    };

    const one = await statements(await party(1));
    const three = await statements(await party(3));

    expect({ one: one.marked, three: three.marked }).toEqual({ one: 2, three: 6 });
    expect(three.count).toBe(one.count);
  });

  it("the table's bills ask nothing more about sales when every bill is open", async () => {
    /** The statements reading the bills of `partyId` that ask which full invoice a sale was
     * reissued as, as working out a correction target does. */
    const reissueReads = async (partyId: string) => {
      const prepare = vi.spyOn(DatabaseSync.prototype, "prepare");
      try {
        await inTx(venue, (tx) => readPartyBills(tx, partyId));
        return prepare.mock.calls.filter(([text]) =>
          String(text).includes("link.original_sale_id = coalesce((select prior.original_sale_id"),
        ).length;
      } finally {
        prepare.mockRestore();
      }
    };
    const open = await seatedWith(venue, TORTE, "House salad");
    const reopened = await printedFull(TORTE, "House salad");
    await chooseFullInvoice(venue, await reopenedOf(reopened));
    const printed = await printedFull(TORTE, "House salad");

    expect({
      open: await reissueReads(open.partyId),
      reopened: await reissueReads(reopened.partyId),
      printed: await reissueReads(printed.partyId),
    }).toEqual({ open: 0, reopened: 0, printed: 1 });
  });

  it("refuses a choice on an ordinary open bill, even one set for a full invoice", async () => {
    const party = await seatedWith(venue, TORTE, "House salad");
    await chooseFullInvoice(venue, party.tabId);
    const before = fixture.written(venue);

    const paid = await payItems(
      party.tabId,
      await itemBody(party, party.tabId, "House salad", { invoice: { invoiceType: "F2" } }),
    );

    expect({ status: paid.status, json: paid.json }).toMatchObject({
      status: 400,
      json: { code: "management.request_invalid", params: { field: "invoice" } },
    });
    expect(fixture.written(venue)).toEqual(before);
    expect(await statusOf(venue, party.tabId)).toBe("open");
  });

  it("refuses a choice on a printed receipt, on a bill reopened from one and on its preview, writing nothing", async () => {
    const party = await seatedWith(venue, TORTE, "House salad");
    await fixture.printed(venue, party);
    const choice = { invoice: { invoiceType: "F1", recipient: OTHER } };
    const refusedAsInvalid = (answer: Answer) =>
      expect({ status: answer.status, json: answer.json }).toMatchObject({
        status: 400,
        json: { code: "management.request_invalid", params: { field: "invoice" } },
      });

    const onReceipt = await fixture.expectRefused(
      venue,
      party.tabId,
      async () => payItems(party.tabId, await itemBody(party, party.tabId, "House salad", choice)),
      { status: 400, code: "management.request_invalid" },
    );
    refusedAsInvalid(onReceipt);

    const reopened = await fixture.split(venue, party.tabId, venue.cookie);
    expect(reopened.status, JSON.stringify(reopened.json)).toBe(200);
    const billId = reopened.json.billId as string;
    const before = fixture.written(venue);

    refusedAsInvalid(
      await previewItems(billId, await itemBody(party, billId, "House salad", choice)),
    );
    refusedAsInvalid(await payItems(billId, await itemBody(party, billId, "House salad", choice)));

    expect(fixture.written(venue)).toEqual(before);
    expect(await statusOf(venue, billId)).toBe("open");
  });

  it("an invalid customer moves nothing and asks the reader for no card", async () => {
    const party = await printedFull(TORTE, "House salad");
    const collect = vi.spyOn(venue.card, "collect");

    await fixture.expectRefused(
      venue,
      party.tabId,
      async () =>
        payItems(
          party.tabId,
          await itemBody(party, party.tabId, "House salad", {
            method: "card",
            entry: "reader",
            tendered: undefined,
            invoice: { invoiceType: "F1", recipient: { ...OTHER, legalName: " " } },
          }),
        ),
      { status: 400, code: "invoice.recipient_invalid" },
    );
    expect(collect).not.toHaveBeenCalled();
    expect(
      await venue.db
        .select({ id: workingOrders.id })
        .from(workingOrders)
        .where(eq(workingOrders.reopenedFrom, party.tabId)),
    ).toEqual([]);
    collect.mockRestore();
  });

  it("a resend of a submission that emailed its full invoice answers as the first did, though the mail settings can no longer be read", async () => {
    const party = await printedFull(TORTE, "House salad");
    const body = await itemBody(party, party.tabId, "House salad", {
      invoice: {
        invoiceType: "F1",
        recipient: OTHER,
        delivery: { medium: "email", recipient: "accounts@lighthouse.example" },
      },
    });
    const first = await payItems(
      party.tabId,
      body,
      venue.appWith({ invoiceEmailAvailable: () => Promise.resolve(true) }),
    );
    expect(first.status, JSON.stringify(first.json)).toBe(200);
    const unreadable = vi.fn(() => Promise.reject(new Error("mail settings unreadable")));

    const again = await payItems(
      party.tabId,
      body,
      venue.appWith({ invoiceEmailAvailable: unreadable }),
    );

    expect({ status: again.status, json: again.json }).toEqual({
      status: first.status,
      json: withoutRefundNeeds(first.json),
    });
    expect(unreadable).not.toHaveBeenCalled();
  });

  it("an emailed full invoice whose mail check fails moves nothing", async () => {
    const party = await printedFull(TORTE, "House salad");

    await fixture.expectRefused(
      venue,
      party.tabId,
      async () =>
        payItems(
          party.tabId,
          await itemBody(party, party.tabId, "House salad", {
            invoice: {
              invoiceType: "F1",
              recipient: OTHER,
              delivery: { medium: "email", recipient: "accounts@lighthouse.example" },
            },
          }),
          venue.appWith({
            invoiceEmailAvailable: () => Promise.reject(new Error("mail settings unreadable")),
          }),
        ),
      { status: 500, code: "server.internal" },
    );
  });

  it("a resend whose mail check fails after the first send recorded the payment answers as the first did", async () => {
    const party = await printedFull(TORTE, "House salad");
    const body = await itemBody(party, party.tabId, "House salad", {
      invoice: {
        invoiceType: "F1",
        recipient: OTHER,
        delivery: { medium: "email", recipient: "accounts@lighthouse.example" },
      },
    });
    let entered!: () => void;
    const checking = new Promise<void>((resolve) => (entered = resolve));
    let fail!: (error: Error) => void;
    const checked = new Promise<boolean>((_, reject) => (fail = reject));
    const resend = payItems(
      party.tabId,
      body,
      venue.appWith({
        invoiceEmailAvailable: () => {
          entered();
          return checked;
        },
      }),
    );
    let first: Answer;
    try {
      await checking;
      first = await payItems(
        party.tabId,
        body,
        venue.appWith({ invoiceEmailAvailable: () => Promise.resolve(true) }),
      );
    } finally {
      fail(new Error("mail settings unreadable"));
    }

    expect(first.status, JSON.stringify(first.json)).toBe(200);
    const again = await resend;
    expect({ status: again.status, json: again.json }).toEqual({
      status: first.status,
      json: withoutRefundNeeds(first.json),
    });
  });

  it("an emailed full invoice with no working mail moves nothing and asks the reader for no card", async () => {
    const party = await printedFull(TORTE, "House salad");
    const collect = vi.spyOn(venue.card, "collect");

    await fixture.expectRefused(
      venue,
      party.tabId,
      async () =>
        payItems(
          party.tabId,
          await itemBody(party, party.tabId, "House salad", {
            method: "card",
            entry: "reader",
            tendered: undefined,
            invoice: {
              invoiceType: "F1",
              recipient: OTHER,
              delivery: { medium: "email", recipient: "accounts@lighthouse.example" },
            },
          }),
        ),
      { status: 409, code: "invoice_delivery.email_unavailable" },
    );
    expect(collect).not.toHaveBeenCalled();
    collect.mockRestore();
  });

  it("a resend of the same submission with another choice is refused", async () => {
    const party = await printedFull(TORTE, "House salad");
    const body = await itemBody(party, party.tabId, "House salad");
    const first = await payItems(party.tabId, body);
    expect(first.status, JSON.stringify(first.json)).toBe(200);

    const again = await payItems(party.tabId, { ...body, invoice: { invoiceType: "F2" } });

    expect({ status: again.status, code: again.json.code }).toEqual({
      status: 409,
      code: "submission.id_reused",
    });
  });

  it("a receipt over the simplified-invoice limit is refused, by the preview too, as a receipt payment is", async () => {
    const party = await printedFull(TORTE, "House salad");
    const receipt = { invoice: { invoiceType: "F2" } };

    await withSimplifiedInvoiceLimit(venue, "10.00", async (app) => {
      const previewed = await previewItems(
        party.tabId,
        await itemBody(party, party.tabId, "House salad", receipt),
        app,
      );
      expect({ status: previewed.status, code: previewed.json.code }).toEqual({
        status: 409,
        code: "sale.total_exceeds_simplified_limit",
      });
      await fixture.expectRefused(
        venue,
        party.tabId,
        async () =>
          payItems(party.tabId, await itemBody(party, party.tabId, "House salad", receipt), app),
        { status: 409, code: "sale.total_exceeds_simplified_limit" },
      );
      const asFull = await payItems(
        party.tabId,
        await itemBody(party, party.tabId, "House salad"),
        app,
      );
      expect(asFull.status, JSON.stringify(asFull.json)).toBe(200);
    });
  });
});

describe("where Pay for items sends the correction of a printed full invoice", () => {
  const mailApp = () => venue.appWith({ invoiceEmailAvailable: () => Promise.resolve(true) });

  /** A full invoice for a Torte and a House salad sent only as `way`. */
  async function sentOnly(...way: [Parameters<typeof markDelivered>[2], ("sent" | "failed")?]) {
    const party = await printedFull(TORTE, "House salad");
    const invoice = await fixture.invoiceOf(venue, party.tabId);
    forgetPrints(venue, invoice.id);
    await markDelivered(venue, invoice.id, ...way);
    return { party, invoice };
  }

  /** The till's receipt printer, a new one, or none until the case ends. */
  async function receiptPrinter(there: boolean): Promise<string | undefined> {
    if (there) return (await letTheTillPrintReceipts(venue)).id;
    await takeTheTillsPrinter(venue);
    return undefined;
  }

  /** Pays for the House salad and answers how its one correction was sent. */
  async function paidCorrection(
    { party, invoice }: Awaited<ReturnType<typeof sentOnly>>,
    method: "cash" | "card" = "cash",
  ) {
    const paid = await payItems(
      party.tabId,
      await itemBody(
        party,
        party.tabId,
        "House salad",
        method === "cash" ? {} : { method, entry: "reader", tendered: undefined },
      ),
      mailApp(),
    );
    expect(paid.status, JSON.stringify(paid.json)).toBe(200);
    expect(paid.json.payment).toMatchObject({ outcome: "received" });
    const [correction, ...more] = await fixture.creditsOf(venue, invoice.id);
    expect(more).toEqual([]);
    return {
      ...sentHow(venue, correction!.id),
      alerts: await alertsOf(venue, correction!.id),
    };
  }

  const UNSENT = { medium: "receipt", recipient: null, printerId: null, status: "failed" };

  it.each([
    ["with no receipt printer", false],
    ["with a receipt printer too", true],
  ])("on the A4 printer the invoice went to, at a till %s", async (_, roll) => {
    const officeId = await inTx(venue, async (tx) => {
      const id = await insertA4Printer(tx, { host: `${randomUUID()}.local` });
      const [till] = await tx
        .select({ profileId: deviceProfiles.id, lists: deviceProfiles.printerLists })
        .from(devices)
        .innerJoin(deviceProfiles, eq(deviceProfiles.id, devices.deviceProfileId))
        .where(eq(devices.id, venue.deviceId));
      onTestFinished(async () => {
        await venue.db
          .update(deviceProfiles)
          .set({ printerLists: till!.lists })
          .where(eq(deviceProfiles.id, till!.profileId));
      });
      await listInvoicePrinter(tx, {
        profileId: till!.profileId,
        pagePrinterId: id,
        isDefault: false,
      });
      return id;
    });
    const sent = await sentOnly({ medium: "a4", pagePrinterId: officeId });
    await receiptPrinter(roll);

    expect(await paidCorrection(sent)).toEqual({
      deliveries: [{ medium: "a4", recipient: null, printerId: officeId, status: "queued" }],
      prints: [officeId],
      alerts: [],
    });
  });

  it("by email when the invoice was only emailed", async () => {
    const sent = await sentOnly({ medium: "email", recipient: "accounts@harbour.example" });
    await receiptPrinter(true);

    expect(await paidCorrection(sent)).toEqual({
      deliveries: [
        {
          medium: "email",
          recipient: "accounts@harbour.example",
          printerId: null,
          status: "queued",
        },
      ],
      prints: [],
      alerts: [],
    });
  });

  it.each([
    ["cash", "prints"],
    ["card", "prints"],
    ["cash", "lists"],
    ["card", "lists"],
  ] as const)(
    "an invoice only emailed whose correction's email cannot be written: %s is taken and the box %s it",
    async (method, then) => {
      const sent = await sentOnly({ medium: "email", recipient: "accounts@harbour.example" });
      const roll = await receiptPrinter(then === "prints");
      refuseCorrectionEmails(venue, "delivery");

      expect(await paidCorrection(sent, method)).toEqual(
        roll === undefined
          ? { deliveries: [UNSENT], prints: [], alerts: ["failed"] }
          : {
              deliveries: [
                { medium: "receipt", recipient: null, printerId: null, status: "queued" },
              ],
              prints: [roll],
              alerts: [],
            },
      );
    },
  );

  it("on the receipt printer when the box cannot read whether it can email", async () => {
    const sent = await sentOnly({ medium: "email", recipient: "accounts@harbour.example" });
    const roll = await receiptPrinter(true);
    const failedReads = failEmailContactReads();

    expect(await paidCorrection(sent, "card")).toEqual({
      deliveries: [],
      prints: [roll],
      alerts: [],
    });
    expect(failedReads()).toBeGreaterThan(0);
  });

  it("lists it once when the invoice's email had failed and no email attempt can be written", async () => {
    const sent = await sentOnly(
      { medium: "email", recipient: "accounts@harbour.example" },
      "failed",
    );
    await receiptPrinter(false);
    refuseCorrectionEmails(venue, "delivery");

    expect(await paidCorrection(sent, "card")).toEqual({
      deliveries: [UNSENT],
      prints: [],
      alerts: ["failed"],
    });
  });
});
