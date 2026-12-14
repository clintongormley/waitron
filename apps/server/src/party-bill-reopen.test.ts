import { randomUUID } from "node:crypto";
import { eq, sql } from "drizzle-orm";
import type { Hono } from "hono";
import { describe, expect, it } from "vitest";
import { formatInvoiceNumber } from "@waitron/core";
import { invoiceSeries, sales, workingOrderLines, workingOrders } from "@waitron/db";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import { manifestSets, migrationOptionsFor } from "@waitron/migrations";
import { readBillEditState } from "./bill-editing.js";
import { discountRowsHeldOn } from "./testing/bill-discounts.js";
import { type Answer, inTx, seatedWith, send } from "./testing/bill-venue.js";
import { COMP_BILL_REASON, reasonIdOf } from "./testing/cancel-line.js";
import { clockAt } from "./testing/deferred-close-fixture.js";
import { clockDayAfter, closeBillOnNextDay } from "./testing/later-sale-date-fixture.js";
import { provisionOrderVenue, type OrderVenue } from "./testing/order-venue.js";
import {
  billRevisionOf,
  printed,
  reopenInPlace,
  revisionOf,
  serve,
  written,
} from "./testing/split-after-print-fixture.js";
import { offerProducts } from "./testing/zone-offers.js";
import "./errors.js";

let venue: OrderVenue;

useVenueDb({
  resetPerTest: false,
  migrations: migrationOptionsFor(manifestSets(), null),
  timeoutMs: 60_000,
  setup: async (db) => {
    venue = await provisionOrderVenue(db);
    await inTx(venue, (tx) => offerProducts(tx, { zone: "tables" }));
    db.run(sql`update device_profiles set capabilities = json_insert(capabilities, '$[#]', 'print-receipt')
      where name = 'Counter till'`);
    // A receipt can be emailed only from a department with an address to send it from.
    db.run(sql`update departments
      set receipt_text = json_set(coalesce(receipt_text, '{}'), '$.email', 'receipts@example.test')`);
  },
});

type Party = { partyId: string; tabId: string };

const ok = (answer: Answer) => expect(answer.status, JSON.stringify(answer.json)).toBe(200);

/** The reopen fields of the bill as `GET /api/parties/:id/bills` answers them. */
async function readOf(party: Party, app: Hono = venue.app) {
  const read = await send(app, venue.cookie, "GET", `/api/parties/${party.partyId}/bills`);
  ok(read);
  const bill = (read.json as unknown as Record<string, unknown>[]).find(
    (row) => row.workingOrderId === party.tabId,
  )!;
  const { reopened, changedSinceLastClose, closedReceipt, reopenNeedsRectify } = bill;
  return { reopened, changedSinceLastClose, closedReceipt, reopenNeedsRectify };
}

/** The number and time of sale `saleId`, as a closed receipt names them. */
async function documentOf(saleId: string) {
  const [sale] = await inTx(venue, (tx) =>
    tx
      .select({ code: invoiceSeries.code, number: sales.invoiceNumber, at: sales.issuedAt })
      .from(sales)
      .innerJoin(invoiceSeries, eq(invoiceSeries.id, sales.seriesId))
      .where(eq(sales.id, saleId)),
  );
  return { number: formatInvoiceNumber(sale!.code, sale!.number), at: sale!.at };
}

async function ownSale(billId: string): Promise<string> {
  const [sale] = await inTx(venue, (tx) =>
    tx.select({ id: sales.id }).from(sales).where(eq(sales.workingOrderId, billId)),
  );
  return sale!.id;
}

async function correctionOf(saleId: string): Promise<string> {
  const [sale] = await inTx(venue, (tx) =>
    tx.select({ id: sales.id }).from(sales).where(eq(sales.correctsSaleId, saleId)),
  );
  return sale!.id;
}

/** Every row the bill's pricing for issue could write: the bill, its lines, its discounts, and
 * what any filing adds. */
async function storedOf(billId: string) {
  return inTx(venue, async (tx) => ({
    bill: await tx.select().from(workingOrders).where(eq(workingOrders.id, billId)),
    lines: await tx
      .select()
      .from(workingOrderLines)
      .where(eq(workingOrderLines.workingOrderId, billId))
      .orderBy(workingOrderLines.id),
    discounts: await discountRowsHeldOn(tx, billId),
    written: written(venue),
  }));
}

async function printedBill(...names: string[]): Promise<Party> {
  return printed(venue, await seatedWith(venue, ...names));
}

async function reopen(billId: string) {
  ok(await reopenInPlace(venue, billId));
}

async function order(party: Party, name: string) {
  ok(
    await send(venue.app, venue.cookie, "POST", `/api/parties/${party.partyId}/groups`, {
      expectedEdit: await inTx(venue, (tx) => readBillEditState(tx, party.tabId)),
      submissionId: randomUUID(),
      expectedPartyRevision: revisionOf(venue, party.partyId),
      groups: [{ lines: [{ menuItemId: venue.offerFor(name), quantity: "1" }], release: "fire" }],
    }),
  );
}

async function tenPercentOff(billId: string) {
  ok(
    await send(venue.app, venue.cookie, "POST", `/api/working-orders/${billId}/adjustments`, {
      submissionId: randomUUID(),
      expectedRevision: await billRevisionOf(venue, billId),
      expectedEdit: await inTx(venue, (tx) => readBillEditState(tx, billId)),
      note: null,
      lineId: null,
      reasonId: await inTx(venue, (tx) => reasonIdOf(tx, COMP_BILL_REASON)),
      action: "discount_percent",
      percentBp: 1000,
    }),
  );
}

async function close(billId: string, how: "print" | "email" | "unchanged", clock = venue.clock) {
  const app = venue.appWith({
    clock,
    ...(how === "email" && { invoiceEmailAvailable: () => Promise.resolve(true) }),
  });
  ok(
    await send(app, venue.cookie, "POST", `/api/working-orders/${billId}/close-reopened`, {
      how,
      expectedRevision: await billRevisionOf(venue, billId),
      ...(how === "email" ? { recipient: "guest@example.test", requestKey: randomUUID() } : {}),
    }),
  );
}

describe("the till's bill read of a bill's reopening", () => {
  it("shows an open bill with no receipt as neither reopened nor closed", async () => {
    const party = await seatedWith(venue, "Tarta");

    expect(await readOf(party)).toEqual({
      reopened: false,
      changedSinceLastClose: false,
      closedReceipt: undefined,
      reopenNeedsRectify: false,
    });
  });

  it("shows a printed bill never reopened with its receipt printed today", async () => {
    const party = await printedBill("Tarta");

    expect(await readOf(party)).toEqual({
      reopened: false,
      changedSinceLastClose: false,
      closedReceipt: {
        ...(await documentOf(await ownSale(party.tabId))),
        how: "printed",
        corrected: false,
      },
      reopenNeedsRectify: false,
    });
  });

  it("shows a bill whose receipt is from an earlier trading day as needing Issue corrective receipts to reopen", async () => {
    const party = await printedBill("Tarta");
    const later = venue.appAt(await clockDayAfter(venue, party.tabId));

    expect((await readOf(party, later)).reopenNeedsRectify).toBe(true);
  });

  it("shows a reopened bill with nothing changed since its receipt", async () => {
    const party = await printedBill("Tarta");
    await reopen(party.tabId);

    expect(await readOf(party)).toEqual({
      reopened: true,
      changedSinceLastClose: false,
      closedReceipt: {
        ...(await documentOf(await ownSale(party.tabId))),
        how: "printed",
        corrected: false,
      },
      reopenNeedsRectify: false,
    });
  });

  it("shows a reopened bill with a dish added as changed, writing nothing", async () => {
    const party = await printedBill("Tarta");
    await reopen(party.tabId);
    await order(party, "Octopus");
    const before = await storedOf(party.tabId);

    expect(await readOf(party)).toMatchObject({ reopened: true, changedSinceLastClose: true });

    expect(await storedOf(party.tabId)).toEqual(before);
  });

  it("shows a reopened bill given a discount as changed, writing nothing", async () => {
    const party = await printedBill("Tarta", "Croquettes");
    await reopen(party.tabId);
    await tenPercentOff(party.tabId);
    const before = await storedOf(party.tabId);
    expect(before.discounts).not.toEqual([]);

    expect(await readOf(party)).toMatchObject({ reopened: true, changedSinceLastClose: true });

    expect(await storedOf(party.tabId)).toEqual(before);
  });

  it("shows a bill closed again with a dish added as its printed corrected receipt", async () => {
    const party = await printedBill("Tarta");
    await reopen(party.tabId);
    await order(party, "Octopus");
    await close(party.tabId, "print");
    const corrective = await correctionOf(await ownSale(party.tabId));

    expect(await readOf(party)).toEqual({
      reopened: false,
      changedSinceLastClose: false,
      closedReceipt: { ...(await documentOf(corrective)), how: "printed", corrected: true },
      reopenNeedsRectify: false,
    });
  });

  it("shows a bill closed again by email as its emailed corrected receipt", async () => {
    const party = await printedBill("Tarta");
    await reopen(party.tabId);
    await order(party, "Octopus");
    await close(party.tabId, "email");
    const corrective = await correctionOf(await ownSale(party.tabId));

    expect((await readOf(party)).closedReceipt).toEqual({
      ...(await documentOf(corrective)),
      how: "emailed",
      corrected: true,
    });
  });

  it("shows a bill closed again on a clock behind its receipt's time as its corrected receipt", async () => {
    const party = await printedBill("Tarta");
    const receipt = await documentOf(await ownSale(party.tabId));
    await reopen(party.tabId);
    await order(party, "Octopus");
    await close(party.tabId, "print", clockAt(Date.parse(receipt.at) - 1000));
    const corrective = await documentOf(await correctionOf(await ownSale(party.tabId)));
    expect(corrective.at < receipt.at).toBe(true);

    expect((await readOf(party)).closedReceipt).toEqual({
      ...corrective,
      how: "printed",
      corrected: true,
    });
  });

  it("shows a bill closed again unchanged by email as its emailed receipt", async () => {
    const party = await printedBill("Tarta");
    // An email of a printed receipt follows only once its print is done.
    venue.db.run(sql`update print_jobs set status = 'done'`);
    await reopen(party.tabId);
    await close(party.tabId, "email");

    expect((await readOf(party)).closedReceipt).toEqual({
      ...(await documentOf(await ownSale(party.tabId))),
      how: "emailed",
      corrected: false,
    });
  });

  it("shows a bill closed again unchanged by print, after a close that emailed its correction, as its printed corrected receipt", async () => {
    const party = await printedBill("Tarta");
    await reopen(party.tabId);
    await order(party, "Octopus");
    await close(party.tabId, "email");
    await reopen(party.tabId);
    await close(party.tabId, "print");
    const corrective = await correctionOf(await ownSale(party.tabId));

    expect((await readOf(party)).closedReceipt).toEqual({
      ...(await documentOf(corrective)),
      how: "printed",
      corrected: true,
    });
  });

  it("shows a bill closed again with no changes, after a close that emailed its correction, as its emailed corrected receipt", async () => {
    const party = await printedBill("Tarta");
    await reopen(party.tabId);
    await order(party, "Octopus");
    await close(party.tabId, "email");
    await reopen(party.tabId);
    await close(party.tabId, "unchanged");
    const corrective = await correctionOf(await ownSale(party.tabId));

    expect((await readOf(party)).closedReceipt).toEqual({
      ...(await documentOf(corrective)),
      how: "emailed",
      corrected: true,
    });
  });

  it("shows a bill the day close issued as its filed receipt", async () => {
    const party = await seatedWith(venue, "Tarta");
    ok(await serve(venue, party, party.tabId));
    await closeBillOnNextDay(venue, party.tabId);

    expect((await readOf(party)).closedReceipt).toEqual({
      ...(await documentOf(await ownSale(party.tabId))),
      how: "filed",
      corrected: false,
    });
  });
});
