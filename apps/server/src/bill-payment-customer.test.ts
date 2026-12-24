import { takeOverDraft } from "./order-drafts.js";
import { listAdjustmentReasons } from "@waitron/adjustments";
import { openedCorrection } from "./testing/invoice-correction.js";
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
  strandedPending,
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

async function checkout(ownReceipt = false) {
  const db = suite.db;
  const venue = await provisionBillVenue(db);
  const { tableId, partyId, tabId: workingOrderId } = await seatedWith(venue, "Octopus");
  await takeCashContribution(venue, workingOrderId, "3.50", ownReceipt);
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

it("emails the phone advance while a correction on earlier cash is open", async () => {
  const { db, venue, request, pay } = await checkout(true);
  const [cash] = await db.select().from(sales);
  const [reason] = await inTx(venue, (tx) => listAdjustmentReasons(tx));
  expect(
    await pay(async () => {
      await openedCorrection(
        venue,
        cash!.id,
        {
          submissionId: randomUUID(),
          gross: "3.50",
          reasonId: reason!.id,
          note: "Sent back",
          expectedSplit: [{ rate: "10.00", base: "3.18", tax: "0.32" }],
          override: { personId: venue.adminId, pin: "1234" },
        },
        venue.cookie,
      );
    }),
  ).toEqual({ state: "paid" });
  expect(await db.select().from(invoiceDeliveries)).toContainEqual(
    expect.objectContaining({ recipient: request.receiptEmail, status: "queued" }),
  );
  expect(await db.select().from(saleLines)).toContainEqual(
    expect.objectContaining({ advanceRole: "payment_on_account", lineGross: 1650 }),
  );
});

it.each([true, false])(
  "emails one advance when more food arrives during checkout (reader pending %s)",
  async (reader) => {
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
      if (reader) await strandedPending(venue, workingOrderId, 1800);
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
    if (reader) return;
    await takeCashContribution(venue, workingOrderId, "18.00");
    const final = (await db.select().from(sales)).filter((sale) => sale.id !== id);
    expect(final).toMatchObject([{ workingOrderId, total: 2150 }]);
    expect((await db.select().from(saleLines)).filter((line) => line.deductsSaleId)).toMatchObject([
      { saleId: final[0]!.id, deductsSaleId: id, lineGross: -1650 },
    ]);
  },
);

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

it.each([true, false])(
  "keeps the waiter draft and emails an advance (draft before Pay %s)",
  async (before) => {
    const table = await checkout();
    const { db, venue, workingOrderId, request, pay } = table;
    const draft = before ? await saveDessert(table) : null;
    const result = await pay(async () => {
      if (!draft) await saveDessert(table);
      else
        await inTx(venue, async (tx) =>
          takeOverDraft(tx, table.partyId, draft.id, venue.adminId, {
            revision: draft.revision,
            submissionId: randomUUID(),
            expectedEdit: await readBillEditState(tx, workingOrderId),
          }),
        );
    });
    expect(await inTx(venue, (tx) => readBillUnsent(tx, workingOrderId))).toMatchObject([
      { personId: before ? venue.adminId : venue.operatorId },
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
  },
);
