import { readOrderRevision } from "./working-order-context.js";
import { readBillUnsent } from "./bill-unsent.js";
import { saveDraftForTest } from "./testing/draft-command-fixture.js";
import { seedVenueSettings } from "@waitron/db/testing/seed.js";
import { randomUUID } from "node:crypto";
import { expect, it } from "vitest";
import { eq } from "drizzle-orm";
import { workingOrders, drawerOpens, invoiceDeliveries, saleLines, sales } from "@waitron/db";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import { manifestSets, migrationOptionsFor } from "@waitron/migrations";
import { decimal } from "@waitron/shared";
import {
  inTx,
  provisionBillVenue,
  seatedWith,
  send,
  takeCashContribution,
  tendersOfBill,
} from "./testing/bill-venue.js";
import { scanTable } from "./testing/guest-scan.js";
import { testTradingAdmission } from "./testing/trading-admission.js";
import { startOnlinePayment } from "./online-payment.js";
import { readBillEditState } from "./bill-editing.js";
import { revisionOf } from "./testing/split-after-print-fixture.js";
import "./errors.js";

const suite = useVenueDb({
  migrations: migrationOptionsFor(manifestSets(), null),
  timeoutMs: 60_000,
});

async function checkout() {
  const db = suite.db;
  const venue = await provisionBillVenue(db);
  const { tableId, partyId, tabId: workingOrderId } = await seatedWith(venue, "Octopus");
  await takeCashContribution(venue, workingOrderId, "3.50");
  await inTx(venue, (tx) =>
    seedVenueSettings(tx, { defaultContentLanguage: "es", contentLanguages: ["es", "ca"] }),
  );
  const openings = await db.select().from(drawerOpens);
  const { ring, pass } = await scanTable(db, tableId);
  const request = {
    workingOrderId,
    submissionId: randomUUID(),
    applied: decimal("16.50"),
    tip: decimal("0.00"),
    receiptEmail: "payer@example.org",
    visit: { ring, pass, language: "ca-ES" },
  };
  const paid = { state: "paid" as const, checkoutId: randomUUID(), externalRef: randomUUID() };
  const pay = (duringCheckout?: () => Promise<void>) =>
    startOnlinePayment(
      {
        db,
        backend: venue.backend,
        clock: venue.clock,
        admission: testTradingAdmission(),
        invoiceEmailAvailable: async () => true,
      },
      venue.cfg,
      request,
      {
        provider: "sumup",
        initiate: async () => {
          await duringCheckout?.();
          return paid;
        },
        lookup: async () => paid,
        cancel: async () => "cancelled",
      },
      "https://example.org",
    );
  return { db, venue, workingOrderId, partyId, openings, request, pay };
}

it("cash then online sends one itemised receipt", async () => {
  const { db, venue, workingOrderId, openings, request, pay } = await checkout();
  expect(await pay()).toEqual({ state: "paid" });
  expect(await pay()).toEqual({ state: "paid" });
  const receipts = await db.select().from(invoiceDeliveries);
  expect(receipts).toMatchObject([
    { medium: "email", recipient: request.receiptEmail, personId: null, status: "queued" },
  ]);
  const id = receipts[0]!.saleId;
  expect(await db.select().from(sales)).toMatchObject([
    { id, locale: "ca-ES", source: "customer", operatorId: null, deviceId: null },
  ]);
  expect(await db.select().from(saleLines)).toMatchObject([{ saleId: id, name: "Octopus" }]);
  expect(
    (await tendersOfBill(venue, workingOrderId)).sort((a, b) => a.amount - b.amount),
  ).toMatchObject([
    { method: "cash", amount: 350 },
    { method: "card", amount: 1650 },
  ]);
  expect(await db.select().from(drawerOpens)).toEqual(openings);
});

it("emails one advance when more food arrives during checkout and deducts it once", async () => {
  const { db, venue, workingOrderId, partyId, request, pay } = await checkout();
  const result = await pay(async () => {
    const added = await send(venue.app, venue.cookie, "POST", `/api/parties/${partyId}/groups`, {
      expectedEdit: await inTx(venue, (tx) => readBillEditState(tx, workingOrderId)),
      submissionId: randomUUID(),
      expectedPartyRevision: revisionOf(venue, partyId),
      groups: [
        { release: "fire", lines: [{ menuItemId: venue.offerFor("Tarta"), quantity: "1" }] },
      ],
    });
    expect(added.status, JSON.stringify(added.json)).toBe(200);
  });
  expect(result).toEqual({ state: "paid" });
  expect(await pay()).toEqual({ state: "paid" });
  const receipts = await db.select().from(invoiceDeliveries);
  expect(receipts).toMatchObject([
    { medium: "email", recipient: request.receiptEmail, personId: null, status: "queued" },
  ]);
  const id = receipts[0]!.saleId;
  expect(await db.select().from(sales)).toMatchObject([
    { id, locale: "ca-ES", source: "customer", operatorId: null, total: 1650 },
  ]);
  expect(await db.select().from(saleLines)).toMatchObject([
    { saleId: id, advanceRole: "payment_on_account", lineGross: 1650 },
  ]);
  await takeCashContribution(venue, workingOrderId, "18.00");
  const final = (await db.select().from(sales)).filter((sale) => sale.id !== id);
  expect(final).toMatchObject([{ workingOrderId, total: 2150 }]);
  expect((await db.select().from(saleLines)).filter((line) => line.deductsSaleId)).toMatchObject([
    { saleId: final[0]!.id, deductsSaleId: id, lineGross: -1650 },
  ]);
});

function saveDessert({ venue, partyId, workingOrderId }: Awaited<ReturnType<typeof checkout>>) {
  return inTx(venue, (tx) =>
    saveDraftForTest(tx, partyId, venue.operatorId, {
      billId: workingOrderId,
      draftId: null,
      revision: 0,
      lines: [
        {
          menuItemId: venue.offerFor("Tarta"),
          quantity: "1",
          options: [],
          extras: [],
          note: null,
          courseId: null,
          makeAt: null,
        },
      ],
    }),
  );
}

it.each(["submit", "discard"])(
  "lets the waiter %s a new draft during phone checkout",
  async (action) => {
    const table = await checkout();
    const { venue, partyId, workingOrderId, db } = table;
    let answer;
    const result = await table.pay(async () => {
      const draft = await saveDessert(table);
      answer = await send(
        venue.app,
        venue.cookie,
        "POST",
        `/api/parties/${partyId}/drafts/${draft.id}/${action}`,
        {
          submissionId: randomUUID(),
          expectedEdit: await inTx(venue, (tx) => readBillEditState(tx, workingOrderId)),
          ...(action === "submit"
            ? {
                dining: "eat_in",
                draftRevision: draft.revision,
                expectedPartyRevision: revisionOf(venue, partyId),
                groups: [{ release: "fire", lineIds: [draft.lines[0]!.id] }],
              }
            : {
                revision: draft.revision,
                expectedRevision: await inTx(venue, (tx) => readOrderRevision(tx, workingOrderId)),
              }),
        },
      );
    });
    expect(answer, JSON.stringify(answer)).toMatchObject({ status: 200 });
    expect(result).toEqual({ state: "paid" });
    expect(await inTx(venue, (tx) => readBillUnsent(tx, workingOrderId))).toEqual([]);
    expect(await db.select().from(saleLines)).toMatchObject(
      action === "submit"
        ? [{ advanceRole: "payment_on_account", lineGross: 1650 }]
        : [{ name: "Octopus", lineGross: 2000 }],
    );
  },
);

it("emails an advance and keeps a new waiter draft open when the phone pays all sent dishes", async () => {
  const table = await checkout();
  const { db, venue, workingOrderId, request, pay } = table;
  const result = await pay(async () => {
    await saveDessert(table);
  });
  expect(await inTx(venue, (tx) => readBillUnsent(tx, workingOrderId))).toMatchObject([
    { personId: venue.operatorId },
  ]);
  expect(result).toEqual({ state: "paid" });
  expect(await pay()).toEqual({ state: "paid" });
  expect(
    await db
      .select({ status: workingOrders.status })
      .from(workingOrders)
      .where(eq(workingOrders.id, workingOrderId)),
  ).toEqual([{ status: "open" }]);
  expect(await db.select().from(saleLines)).toMatchObject([
    { advanceRole: "payment_on_account", lineGross: 1650 },
  ]);
  expect(await db.select().from(invoiceDeliveries)).toMatchObject([
    { medium: "email", recipient: request.receiptEmail, status: "queued" },
  ]);
});
