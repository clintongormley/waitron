import { IssuanceRefusal } from "@waitron/core";
import { gateSeatOnStartClock } from "./start-clock-gate.js";
import { VENUE_SERVICE } from "./modules.js";
import { setOrderInvoiceChoice } from "./testing/order-writer-fixture.js";
import { RECIPIENT } from "./testing/deferred-close-fixture.js";
import { clockAt } from "./testing/deferred-close-fixture.js";
import { closeOfDayConfig, issueBillAtClose } from "./close-of-day.js";
import { tableSummary } from "./guest-visit.js";
import { setPhonePaymentForTest } from "./testing/payment-settings.js";
import { createPublicMenuView } from "./customer-menu-public-view.js";
import { cancelItemHttp, cancelReasonId } from "./testing/cancel-line.js";
import { readRows } from "./adjustment-rows.js";
import { VENUE_PRINTERS } from "./venue-printers.js";
import { takeOverDraft } from "./order-drafts.js";
import { listAdjustmentReasons } from "@waitron/adjustments";
import { openedCorrection } from "./testing/invoice-correction.js";
import { readOrderRevision } from "./working-order-context.js";
import { readBillUnsent } from "./bill-unsent.js";
import { saveDraftForTest } from "./testing/draft-command-fixture.js";
import { departments, TABLE_APPROVAL_SETTINGS } from "@waitron/venue-service";
import { seedDepartmentReceipt, seedVenueSettings } from "@waitron/db/testing/seed.js";
import { randomUUID } from "node:crypto";
import { expect, it, onTestFinished, vi } from "vitest";
import { eq } from "drizzle-orm";
import {
  incidents,
  ticketItems,
  taxpayer,
  readVenueClock,
  floorZones,
  billPayments,
  saveSettings,
  printers,
  printJobs,
  workingOrders,
  drawerOpens,
  invoiceDeliveries,
  saleLines,
  sales,
} from "@waitron/db";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import { manifestSets, migrationOptionsFor } from "@waitron/migrations";
import { AppError, businessDayAt, businessDayBounds, decimal } from "@waitron/shared";
import {
  fiscalRecordCount,
  inTx,
  provisionBillVenue,
  seatedWith,
  seatedHeldWith,
  send,
  strandedPending,
  tartaByReaderBody,
  takeCashContribution,
  tendersOfBill,
} from "./testing/bill-venue.js";
import { lineIdOf } from "./testing/adjustment-venue.js";
import { scanTable } from "./testing/guest-scan.js";
import { testTradingAdmission } from "./testing/trading-admission.js";
import { payments } from "@waitron/payments";
import { collectionPaymentReader, startOnlinePayment } from "./online-payment.js";
import { readBillEditState } from "./bill-editing.js";
import { revisionOf } from "./testing/split-after-print-fixture.js";
import "./errors.js";

const suite = useVenueDb({
  migrations: migrationOptionsFor(manifestSets(), null),
  timeoutMs: 60_000,
});

async function checkout({
  cash = true,
  fire = cash,
  ownReceipt = false,
  extra = [],
  noReceipt = false,
}: {
  cash?: boolean;
  fire?: boolean;
  ownReceipt?: boolean;
  extra?: string[];
  noReceipt?: boolean;
} = {}) {
  const db = suite.db;
  const venue = await provisionBillVenue(db);
  const {
    tableId,
    partyId,
    tabId: workingOrderId,
  } = await (fire ? seatedWith : seatedHeldWith)(venue, "Octopus", ...extra);
  if (cash) await takeCashContribution(venue, workingOrderId, "3.50", ownReceipt);
  await inTx(venue, (tx) =>
    seedVenueSettings(tx, { defaultContentLanguage: "es", contentLanguages: ["es", "ca", "gl"] }),
  );
  const openings = await db.select().from(drawerOpens);
  const { ring, pass } = await scanTable(db, tableId);
  await setPhonePaymentForTest(db, true, ring);
  const request = {
    workingOrderId,
    submissionId: randomUUID(),
    applied: decimal("16.50"),
    tip: decimal("0.00"),
    receiptEmail: noReceipt ? null : "payer@example.org",
    what: noReceipt || extra.length ? ("amount" as const) : ("everything" as const),
    visit: { ring, pass, language: "ca-ES" },
  };
  const pay = (
    duringCheckout?: () => Promise<void>,
    body: Parameters<typeof startOnlinePayment>[2] = request,
  ) => {
    const paid = { state: "paid" as const, checkoutId: randomUUID(), externalRef: randomUUID() };
    return startOnlinePayment(
      {
        db,
        backend: venue.backend,
        clock: venue.clock,
        admission: testTradingAdmission(),
        invoiceEmailAvailable: async () => true,
      },
      venue.cfg,
      body,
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
  };
  return { db, venue, tableId, workingOrderId, partyId, openings, request, pay };
}

async function saysEmailQueued(submissionId: string) {
  const [row] = await suite.db
    .select({ paymentRef: payments.paymentRef })
    .from(payments)
    .innerJoin(billPayments, eq(billPayments.id, payments.billPaymentId))
    .where(eq(billPayments.submissionId, submissionId));
  const answer = await collectionPaymentReader(suite.db)(row!.paymentRef);
  expect(answer).toMatchObject({ state: "paid" });
  return answer!.emailQueued ?? false;
}

it.each(["advance", "final"])("emails one %s guest receipt", async (choice) => {
  const final = choice === "final";
  const { db, request, pay } = await checkout({ extra: final ? [] : ["Tarta"] });
  expect(await pay()).toEqual({ state: "paid" });
  expect(await pay()).toEqual({ state: "paid" });
  expect(
    await db.select().from(billPayments).where(eq(billPayments.submissionId, request.submissionId)),
  ).toMatchObject([{ ownReceipt: true, invoiceType: "F2", receiptEmail: null }]);
  const [sale] = await db.select().from(sales);
  expect(await db.select().from(saleLines)).toMatchObject([
    {
      saleId: sale!.id,
      ...(final ? { name: "Octopus" } : { advanceRole: "payment_on_account", lineGross: 1650 }),
    },
  ]);
  expect(await db.select().from(printJobs).where(eq(printJobs.saleId, sale!.id))).toEqual([]);
  expect(await db.select().from(invoiceDeliveries)).toMatchObject([
    { saleId: sale!.id, medium: "email", recipient: request.receiptEmail, status: "queued" },
  ]);
  expect(await saysEmailQueued(request.submissionId)).toBe(true);
});

it.each([true, false])(
  "emails the closing receipt to the payer who gave an address (first charge without email %s)",
  async (first) => {
    const { db, request, tableId, pay } = await checkout({ cash: false, extra: ["Tarta"] });
    request.applied = decimal("10.00");
    request.receiptEmail = null;
    const balance = async () => {
      request.visit.pass = (await scanTable(db, tableId)).pass;
      request.submissionId = randomUUID();
      request.applied = decimal("28.00");
      request.tip = decimal("2.00");
      request.receiptEmail = "last@example.org";
      expect(await pay()).toEqual({ state: "paid" });
    };
    expect(await pay(first ? undefined : balance)).toEqual({ state: "paid" });
    if (first) {
      expect(await saysEmailQueued(request.submissionId)).toBe(false);
      await balance();
    }
    const [dish] = await db.select().from(saleLines).where(eq(saleLines.name, "Octopus"));
    const emails = await db.select().from(invoiceDeliveries);
    expect(emails.filter((d) => d.saleId === dish!.saleId)).toMatchObject([
      { medium: "email", recipient: "last@example.org", status: "queued" },
    ]);
  },
);

it.each(["ca", "gl"])(
  "uses the phone's short language code for the emailed receipt (%s)",
  async (language) => {
    const { db, request, pay } = await checkout();
    request.visit.language = language;
    expect(await pay()).toEqual({ state: "paid" });
    expect(await db.select().from(sales)).toMatchObject([{ locale: language + "-ES" }]);
  },
);

it.each(["phone", "cash", "email", "two emails", "open correction"])(
  "issues the bill once after a guest cancels dessert (%s)",
  async (method) => {
    const noReceipt = method === "cash" || method === "phone";
    const {
      db,
      venue,
      tableId,
      workingOrderId: billId,
      request,
      pay,
    } = await checkout({ cash: false, extra: ["Tarta"], noReceipt });
    await db.update(floorZones).set({ tableOrdering: "once_seated" });
    const [printer] = await db.select().from(printers);
    await inTx(venue, (tx) =>
      saveSettings(tx, VENUE_PRINTERS, {
        doc: { receiptPrinterId: printer!.id, invoicePrinterId: null },
        expectedRevision: 0,
        personId: null,
      }),
    );
    if (method !== "cash") {
      if (method === "two emails") {
        request.applied = decimal("8.00");
        expect(await pay()).toEqual({ state: "paid" });
        request.visit.pass = (await scanTable(db, tableId)).pass;
        request.submissionId = randomUUID();
        request.receiptEmail = "last@example.org";
      }
      request.applied = decimal(method === "two emails" ? "12.00" : "20.00");
      request.tip = decimal("2.00");
      expect(await pay()).toEqual({ state: "paid" });
    } else await takeCashContribution(venue, billId, "20.00");
    const override = { personId: venue.adminId, pin: "1234" };
    let correctionId: string | undefined;
    if (method === "open correction") {
      const [advance] = await db.select().from(sales);
      const [reason] = await inTx(venue, (tx) => listAdjustmentReasons(tx));
      correctionId = await openedCorrection(
        venue,
        advance!.id,
        {
          submissionId: randomUUID(),
          gross: "20.00",
          reasonId: reason!.id,
          note: "Sent back",
          expectedSplit: [{ rate: "10.00", base: "18.18", tax: "1.82" }],
          override,
        },
        venue.cookie,
      );
    } else if (noReceipt) expect(await db.select().from(sales)).toEqual([]);
    const { ring, pass } = await scanTable(db, tableId);
    const [, dessert] = await inTx(venue, (tx) => readRows(tx, billId));
    const view = createPublicMenuView(
      db,
      "en",
      {
        zoneId: venue.zoneId,
        now: () => new Date(),
        tables: { ring, annotators: [] },
      },
      venue.cfg,
      { db, backend: venue.backend, clock: venue.clock, admission: testTradingAdmission() },
    );
    onTestFinished(() => view.close());
    const body = {
      submissionId: randomUUID(),
      billId,
      change: { kind: "cancel", saved: { quantity: 1, options: [], extras: [] } },
    };
    const cancel = () => view.ordering!.tableOrder!(pass, body, () => true, "en", dessert!.id);
    const answer = await cancel();
    expect(answer).toMatchObject({
      table: { bill: { total: "20.00", paid: "20.00", owed: "0.00" } },
    });
    expect(await cancel()).toEqual(answer);
    if (correctionId) {
      expect(await db.select().from(sales)).toHaveLength(1);
      expect(fiscalRecordCount(venue, billId)).toBe(0);
      expect(
        (
          await send(
            venue.app,
            venue.cookie,
            "POST",
            `/api/invoice-corrections/${correctionId}/close`,
            { override },
          )
        ).status,
      ).toBe(200);
      expect(fiscalRecordCount(venue, billId)).toBe(1);
      return;
    }
    const issued = await db.select().from(sales);
    if (method === "email" || method === "two emails") {
      const closing = issued.find((sale) => sale.total === 0)!;
      const emails = await db.select().from(invoiceDeliveries);
      const payer = emails.find((d) => d.recipient === request.receiptEmail)!;
      await expect(
        inTx(venue, (tx) =>
          tx.insert(invoiceDeliveries).values({
            saleId: closing.id,
            requestKey: payer.requestKey,
            medium: "email",
            designation: "original",
            generation: 1,
            personId: null,
            recipient: "unrelated@example.org",
          }),
        ),
      ).rejects.toThrow("invoice_deliveries_person_ck");
      expect(emails.filter((d) => d.saleId === closing.id)).toMatchObject([
        { medium: "email", recipient: request.receiptEmail, status: "queued" },
      ]);
      expect(await db.select().from(printJobs).where(eq(printJobs.saleId, closing.id))).toEqual([]);
      return;
    }
    expect(issued).toMatchObject([{ total: 2000 }]);
    expect(await tendersOfBill(venue, billId)).toMatchObject([
      method === "phone" ? { amount: 2200, tip: 200 } : { amount: 2000, tip: 0 },
    ]);
    expect(fiscalRecordCount(venue, billId)).toBe(1);
    expect(
      await db.select().from(printJobs).where(eq(printJobs.saleId, issued[0]!.id)),
    ).toMatchObject([{ kind: "document", printerId: printer!.id }]);
  },
);

it("requires a receipt when the guest amount covers the balance", async () => {
  const { pay } = await checkout({ noReceipt: true });
  await expect(pay()).rejects.toMatchObject({ status: 409, code: "payment.receipt_needed" });
});

async function cancelDessert({ db, venue, workingOrderId }: Awaited<ReturnType<typeof checkout>>) {
  const [, dessert] = await inTx(venue, (tx) => readRows(tx, workingOrderId));
  const removed = await cancelItemHttp(
    db,
    venue.app,
    venue.cookie,
    workingOrderId,
    dessert!.lineNo,
    undefined,
    {
      preparationStarted: true,
      outcome: "remove_charge",
      reasonId: await inTx(venue, cancelReasonId),
      approver: { personId: venue.adminId, pin: "1234" },
    },
  );
  expect(removed.status, JSON.stringify(removed.json)).toBe(200);
}

it.each([
  ["email", null],
  ["receipt", null],
  ["email", "last@example.org"],
  ["receipt", "last@example.org"],
] as const)(
  "keeps the firm's %s delivery when the final payer's email is %s",
  async (medium, email) => {
    const table = await checkout({ cash: false, fire: true, extra: ["Tarta"] });
    const { db, venue, workingOrderId, request, tableId, pay } = table;
    const [printer] = await db.select().from(printers);
    await inTx(venue, (tx) =>
      saveSettings(tx, VENUE_PRINTERS, {
        doc: { receiptPrinterId: printer!.id, invoicePrinterId: null },
        expectedRevision: 0,
        personId: null,
      }),
    );
    await db.update(taxpayer).set({ taxpayerDomicile: "8 Fiscal Street, Madrid" });
    const revision = await inTx(venue, (tx) => readOrderRevision(tx, workingOrderId));
    for (const { id } of await db.select().from(departments)) {
      await seedDepartmentReceipt(db, id, {
        operationDescription: "Restaurant",
        email: "venue@example.org",
      });
    }
    const recipient = "firm@example.org";
    await setOrderInvoiceChoice(
      db,
      venue.backend,
      venue.cfg,
      workingOrderId,
      {
        revision,
        invoiceType: "F1",
        recipient: RECIPIENT,
        delivery: medium === "email" ? { medium, recipient } : { medium },
      },
      { personId: venue.operatorId, emailAvailable: true },
    );
    request.applied = decimal("12.00");
    expect(await pay()).toEqual({ state: "paid" });
    expect(await saysEmailQueued(request.submissionId)).toBe(true);
    request.visit.pass = (await scanTable(db, tableId)).pass;
    request.submissionId = randomUUID();
    request.applied = decimal("8.00");
    request.receiptEmail = email;
    expect(await pay(() => cancelDessert(table))).toEqual({ state: "paid" });
    expect(await saysEmailQueued(request.submissionId)).toBe(false);
    const [dish] = await db.select().from(saleLines).where(eq(saleLines.name, "Octopus"));
    const deliveries = await db
      .select()
      .from(invoiceDeliveries)
      .where(eq(invoiceDeliveries.saleId, dish!.saleId));
    const others = (await db.select().from(invoiceDeliveries)).filter(
      (delivery) => delivery.saleId !== dish!.saleId,
    );
    expect(others).toMatchObject([{ medium: "email", recipient: "payer@example.org" }]);
    expect(await db.select().from(billPayments)).toMatchObject([
      { receiptEmail: null },
      { receiptEmail: null },
    ]);
    expect(deliveries).toMatchObject([
      { medium, recipient: medium === "email" ? recipient : null },
    ]);
    const jobs = await db.select().from(printJobs).where(eq(printJobs.saleId, dish!.saleId));
    expect(jobs).toMatchObject(
      medium === "receipt" ? [{ kind: "document", printerId: printer!.id }] : [],
    );
  },
);

it.each(["venue printer", "missing printer", "unsent draft"])(
  "a cancellation leaves no balance during guest checkout with %s",
  async (scenario) => {
    const table = await checkout({ extra: ["Tarta"], noReceipt: true });
    const { db, venue, workingOrderId, pay, openings } = table;
    const configured = scenario !== "missing printer";
    const [printer] = await db.select().from(printers);
    if (configured)
      await inTx(venue, (tx) =>
        saveSettings(tx, VENUE_PRINTERS, {
          doc: { receiptPrinterId: printer!.id, invoicePrinterId: null },
          expectedRevision: 0,
          personId: null,
        }),
      );
    const result = await pay(async () => {
      await cancelDessert(table);
      if (scenario === "unsent draft") await saveDessert(table);
    });
    expect(result).toEqual({ state: "paid" });
    expect(await pay()).toEqual(result);
    const issued = await db.select().from(sales);
    if (scenario === "unsent draft") {
      expect(issued).toEqual([]);
      expect(await inTx(venue, (tx) => readBillUnsent(tx, workingOrderId))).toMatchObject([
        { personId: venue.operatorId },
      ]);
      expect(
        await db.select().from(workingOrders).where(eq(workingOrders.id, workingOrderId)),
      ).toMatchObject([{ status: "open" }]);
      return;
    }
    expect(issued).toHaveLength(1);
    const saleId = issued[0]!.id;
    const jobs = await db.select().from(printJobs).where(eq(printJobs.saleId, saleId));
    if (configured) expect(jobs).toMatchObject([{ kind: "document", printerId: printer!.id }]);
    else {
      expect(jobs).toEqual([]);
      expect(await db.select().from(invoiceDeliveries)).toMatchObject([
        { saleId, medium: "receipt", personId: null, status: "failed" },
      ]);
    }
    expect(await db.select().from(drawerOpens)).toEqual(openings);
  },
);

it("a waiter pays for Items by reader after a guest chose no receipt", async () => {
  const { db, venue, workingOrderId, pay } = await checkout({ extra: ["Tarta"], noReceipt: true });
  expect(await pay()).toEqual({ state: "paid" });
  expect(await db.select().from(sales)).toEqual([]);
  const calls = venue.card.collectCalls.length;
  const result = await send(
    venue.app,
    venue.cookie,
    "POST",
    `/api/working-orders/${workingOrderId}/item-payments`,
    await tartaByReaderBody(venue, workingOrderId),
  );
  expect(venue.card.collectCalls).toHaveLength(calls + 1);
  expect(result.json).toMatchObject({ payment: { outcome: "received" } });
  const issued = await db.select().from(sales);
  expect(issued).toHaveLength(2);
  expect(issued.find((row) => row.workingOrderId === workingOrderId)).toMatchObject({
    deviceId: venue.deviceId,
    operatorId: venue.operatorId,
  });
  expect(
    (await tendersOfBill(venue, workingOrderId)).map((row) => row.amount).sort((a, b) => a - b),
  ).toEqual([350, 1650]);
});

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
  const { db, venue, request, pay } = await checkout({ ownReceipt: true });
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

it.each([false, true])(
  "emails only the last deducted payer at day close and only for a simplified receipt (full %s)",
  async (full) => {
    const { venue, db, workingOrderId, request, pay, tableId } = await checkout({
      cash: false,
      fire: true,
      extra: ["Tarta"],
    });
    if (full) {
      await db.update(taxpayer).set({ taxpayerDomicile: "8 Fiscal Street, Madrid" });
      const revision = await inTx(venue, (tx) => readOrderRevision(tx, workingOrderId));
      await setOrderInvoiceChoice(db, venue.backend, venue.cfg, workingOrderId, {
        revision,
        invoiceType: "F1",
        recipient: RECIPIENT,
      });
    }
    request.applied = decimal("8.00");
    expect(await pay()).toEqual({ state: "paid" });
    const [earlier] = await db.select().from(invoiceDeliveries);
    request.visit.pass = (await scanTable(db, tableId)).pass;
    request.submissionId = randomUUID();
    request.receiptEmail = "last@example.org";
    request.applied = decimal("12.00");
    expect(await pay()).toEqual({ state: "paid" });
    const venueClock = await inTx(venue, (tx) => readVenueClock(tx));
    const { endAt } = businessDayBounds(
      venueClock,
      businessDayAt(venueClock, venue.clock.now().instant),
    );
    const result = await inTx(venue, (tx) =>
      issueBillAtClose(
        tx,
        {
          db,
          backend: venue.backend,
          clock: clockAt(Date.parse(endAt) + 60000),
          admission: testTradingAdmission(),
        },
        closeOfDayConfig(venue.cfg),
        workingOrderId,
        { venueClock, dayStartedAt: new Date(endAt) },
      ),
    );
    if (result.kind !== "issued") throw new Error(result.kind);
    const deliveries = await db
      .select()
      .from(invoiceDeliveries)
      .where(eq(invoiceDeliveries.saleId, result.saleId));
    const [last] = await db
      .select()
      .from(billPayments)
      .where(eq(billPayments.submissionId, request.submissionId));
    const refused = (requestKey: string, recipient: string) =>
      expect(
        inTx(venue, (tx) =>
          tx.insert(invoiceDeliveries).values({
            saleId: result.saleId,
            requestKey,
            recipient,
            medium: "email",
            designation: "original",
            generation: 1,
            personId: null,
          }),
        ),
      ).rejects.toThrow("invoice_deliveries_person_ck");
    if (full) {
      expect(deliveries.map((d) => d.medium)).not.toContain("email");
      await refused(last!.id, request.receiptEmail);
    } else {
      expect(deliveries).toMatchObject([
        { medium: "email", recipient: request.receiptEmail, status: "queued" },
      ]);
      await refused(last!.id, "unrelated@example.org");
      await refused(earlier!.requestKey, earlier!.recipient!);
    }
  },
);

it.each(["open", "covered", "settled"])(
  "a guest pays for dessert once (original bill: %s)",
  async (state) => {
    const covered = state !== "open";
    const { db, venue, workingOrderId, request, pay } = await checkout({
      cash: covered,
      extra: ["Tarta"],
    });
    if (state === "covered") await takeCashContribution(venue, workingOrderId, "16.50");
    let openings = await db.select().from(drawerOpens);
    const lineId = await lineIdOf(venue, workingOrderId, 2);
    const body = {
      ...request,
      applied: decimal("18.00"),
      what: { kind: "dishes" as const, lines: [{ lineId, quantity: 1 }] },
    };
    const during = async () => {
      if (state !== "settled") return;
      await takeCashContribution(venue, workingOrderId, "16.50");
      openings = await db.select().from(drawerOpens);
      expect(await db.select().from(sales)).toMatchObject([{ workingOrderId }]);
    };
    expect(await pay(during, body)).toEqual({ state: "paid" });
    expect(await pay(undefined, body)).toEqual({ state: "paid" });
    await db.update(floorZones).set({ tableOrdering: "once_seated" });
    const read = tableSummary(request.visit.ring, undefined, db);
    expect(
      await inTx(venue, (tx) =>
        read(tx, request.visit.pass, venue.clock.now().instant, workingOrderId),
      ),
    ).toMatchObject({
      table: { bill: { payments: [{ state: "paid", toBill: "18.00", payUrl: null }] } },
    });
    const issued = await db.select().from(sales);
    expect(issued).toHaveLength(covered ? 2 : 1);
    if (covered)
      expect(issued.find((row) => row.workingOrderId === workingOrderId)).toMatchObject({
        deviceId: venue.deviceId,
        operatorId: venue.operatorId,
      });
    const dessert = issued.find((row) => row.workingOrderId !== workingOrderId)!;
    expect(dessert).toMatchObject({ source: "customer", operatorId: null, deviceId: null });
    expect(await db.select().from(saleLines).where(eq(saleLines.saleId, dessert.id))).toMatchObject(
      [{ name: "Tarta", lineGross: 1800 }],
    );
    expect(
      await db.select().from(invoiceDeliveries).where(eq(invoiceDeliveries.medium, "email")),
    ).toMatchObject([{ saleId: dessert.id, recipient: request.receiptEmail, status: "queued" }]);
    expect(await db.select().from(drawerOpens)).toEqual(openings);
  },
);

it("emails the closing bill to its own payer when another phone buys dessert", async () => {
  const { db, venue, workingOrderId, tableId, request, pay } = await checkout({
    cash: false,
    extra: ["Tarta"],
  });
  request.applied = decimal("20.00");
  expect(await pay()).toEqual({ state: "paid" });
  const lineId = await lineIdOf(venue, workingOrderId, 2);
  const phone = await scanTable(db, tableId);
  expect(
    await pay(undefined, {
      ...request,
      submissionId: randomUUID(),
      applied: decimal("18.00"),
      receiptEmail: "dessert@example.org",
      visit: { ...request.visit, pass: phone.pass },
      what: { kind: "dishes", lines: [{ lineId, quantity: 1 }] },
    }),
  ).toEqual({ state: "paid" });
  const closing = (await db.select().from(sales)).find((sale) => sale.total === 0)!;
  expect(
    await db.select().from(invoiceDeliveries).where(eq(invoiceDeliveries.saleId, closing.id)),
  ).toMatchObject([{ medium: "email", recipient: request.receiptEmail, status: "queued" }]);
  expect(await db.select().from(printJobs).where(eq(printJobs.saleId, closing.id))).toEqual([]);
});

it("says an email is queued only for the payment whose own address it went to", async () => {
  const { venue, workingOrderId, tableId, request, pay } = await checkout({
    cash: false,
    extra: ["Tarta"],
  });
  for (const { id } of await venue.db.select().from(departments))
    await seedDepartmentReceipt(venue.db, id, {
      operationDescription: "Restaurant",
      email: "venue@example.org",
    });
  const first = request.submissionId;
  request.applied = decimal("10.00");
  request.receiptEmail = null;
  expect(await pay()).toEqual({ state: "paid" });
  request.visit.pass = (await scanTable(venue.db, tableId)).pass;
  request.submissionId = randomUUID();
  request.applied = decimal("28.00");
  request.receiptEmail = "last@example.org";
  expect(await pay()).toEqual({ state: "paid" });
  expect(await saysEmailQueued(request.submissionId)).toBe(true);
  expect(await saysEmailQueued(first)).toBe(false);

  await venue.db.update(invoiceDeliveries).set({ status: "sent" });
  const [payment] = await venue.db
    .select()
    .from(billPayments)
    .where(eq(billPayments.submissionId, first));
  const sent = await send(
    venue.appWith({ invoiceEmailAvailable: async () => true }),
    venue.cookie,
    "POST",
    `/api/sales/${workingOrderId}/deliveries`,
    { medium: "email", recipient: "staff-typed@example.org", requestKey: payment!.id },
  );
  expect(sent.status, JSON.stringify(sent.json)).toBe(200);
  expect(await saysEmailQueued(first)).toBe(false);
});

it("prints the original bill's receipt at the venue when only the dish payer gave an address", async () => {
  const { db, venue, workingOrderId, tableId, request, pay } = await checkout({
    cash: false,
    extra: ["Tarta"],
  });
  const [printer] = await db.select().from(printers);
  await inTx(venue, (tx) =>
    saveSettings(tx, VENUE_PRINTERS, {
      doc: { receiptPrinterId: printer!.id, invoicePrinterId: null },
      expectedRevision: 0,
      personId: null,
    }),
  );
  request.applied = decimal("20.00");
  request.receiptEmail = null;
  expect(await pay()).toEqual({ state: "paid" });
  const lineId = await lineIdOf(venue, workingOrderId, 2);
  const phone = await scanTable(db, tableId);
  expect(
    await pay(undefined, {
      ...request,
      submissionId: randomUUID(),
      applied: decimal("18.00"),
      receiptEmail: "dessert@example.org",
      visit: { ...request.visit, pass: phone.pass },
      what: { kind: "dishes", lines: [{ lineId, quantity: 1 }] },
    }),
  ).toEqual({ state: "paid" });
  const issued = await db.select().from(sales);
  const original = issued.find((sale) => sale.workingOrderId === workingOrderId)!;
  const dessert = issued.find((sale) => sale.workingOrderId !== workingOrderId)!;
  expect(original).toMatchObject({ total: 2000, source: "customer", operatorId: null });
  expect(await db.select().from(printJobs).where(eq(printJobs.saleId, original.id))).toMatchObject([
    { kind: "document", printerId: printer!.id },
  ]);
  const emails = await db
    .select()
    .from(invoiceDeliveries)
    .where(eq(invoiceDeliveries.medium, "email"));
  expect(emails).toMatchObject([{ saleId: dessert.id, recipient: "dessert@example.org" }]);
});

async function coveredPhoneOrder(clockHeld = false) {
  const table = await checkout({ cash: false, fire: true, extra: ["Tarta"] });
  const { db, venue, tableId, workingOrderId: billId } = table;
  await db.update(floorZones).set({ tableOrdering: "once_seated" });
  await takeCashContribution(venue, billId, "23.00");
  const [printer] = await db.select().from(printers);
  await inTx(venue, (tx) =>
    saveSettings(tx, VENUE_PRINTERS, {
      doc: { receiptPrinterId: printer!.id, invoicePrinterId: null },
      expectedRevision: 0,
      personId: null,
    }),
  );
  await cancelDessert(table);
  const { ring, pass } = await scanTable(db, tableId);
  const view = createPublicMenuView(
    db,
    "en",
    { zoneId: venue.zoneId, now: () => new Date(), tables: { ring, annotators: [] } },
    venue.cfg,
    {
      db,
      backend: gateSeatOnStartClock(venue.backend, () => clockHeld),
      clock: venue.clock,
      admission: testTradingAdmission(),
    },
  );
  onTestFinished(() => view.close());
  const offers = await inTx(venue, (tx) =>
    VENUE_SERVICE.listZoneOffers(tx, venue.zoneId, { at: new Date() }),
  );
  const body = {
    submissionId: randomUUID(),
    table: { bill: { billId }, party: null },
    menuVersionId: offers.menus[0]!.versionId,
    expectedTotal: "3.00",
    dishes: [
      {
        key: "a",
        kind: "dish",
        menuItemId: venue.offerFor("Small beer"),
        quantity: 1,
        variantId: null,
        options: [],
        extras: [],
      },
    ],
  };
  const order = () => view.ordering!.tableOrder!(pass, body, () => true, "en");
  return { order, venue, billId, db, printer, ring, tableId, submissionId: body.submissionId };
}

it.each(["clock.unconfirmed", "clock.unusable", "bill.reopened"] as const)(
  "keeps the phone order when %s holds the receipt",
  async (code) => {
    const { order, venue, billId } = await coveredPhoneOrder(code === "clock.unconfirmed");
    if (code === "clock.unusable") {
      const writer = vi
        .spyOn(venue.backend, "recordSale")
        .mockRejectedValueOnce(
          new AppError(code, { clockAt: "2001-01-01T00:00:00.000Z", offsetMinutes: 0 }),
        );
      onTestFinished(() => writer.mockRestore());
    }
    if (code === "bill.reopened") {
      const writer = vi
        .spyOn(venue.backend, "recordSale")
        .mockRejectedValueOnce(new AppError(code, { workingOrderId: billId }));
      onTestFinished(() => writer.mockRestore());
    }
    const answer = await order();
    expect(answer).toMatchObject({
      table: { bills: [{ billId, paid: false }], bill: { total: "23.00" } },
    });
    if (
      !("lineIds" in answer) ||
      !Array.isArray(answer.lineIds) ||
      typeof answer.lineIds[0] !== "string"
    )
      throw new Error(JSON.stringify(answer));
    expect(answer.lineIds).toHaveLength(1);
    expect(
      await venue.db
        .select({ fired: ticketItems.firedAt })
        .from(ticketItems)
        .where(eq(ticketItems.workingOrderLineId, answer.lineIds[0]!)),
    ).toMatchObject([{ fired: expect.any(String) }]);
    expect(await order()).toEqual(answer);
    expect(fiscalRecordCount(venue, billId)).toBe(0);
  },
);

it("issues one receipt when a phone order brings an overpaid bill back to exactly paid", async () => {
  const { order, venue, billId, db, printer } = await coveredPhoneOrder();
  const answer = await order();
  expect(answer).toMatchObject({
    table: {
      bills: [{ billId, paid: true }],
      bill: { total: "23.00", paid: "23.00", owed: "0.00" },
    },
  });
  expect(await order()).toEqual(answer);
  expect(fiscalRecordCount(venue, billId)).toBe(1);
  const [sale] = await db.select().from(sales);
  expect(await db.select().from(printJobs).where(eq(printJobs.saleId, sale!.id))).toMatchObject([
    { kind: "document", printerId: printer!.id },
  ]);
});

function refuseNextSale(venue: Awaited<ReturnType<typeof provisionBillVenue>>) {
  const code = "fiscal.fingerprint_mismatch";
  return vi.spyOn(venue.backend, "recordSale").mockRejectedValueOnce(
    new IssuanceRefusal(new AppError(code, {}), {
      origin: venue.cfg.origin,
      detectedAt: new Date(),
    }),
  );
}

it("keeps the fiscal alert and allows retry after refusing a phone order", async () => {
  const { order, venue, billId, db } = await coveredPhoneOrder();
  const writer = refuseNextSale(venue);
  expect(await order().finally(() => writer.mockRestore())).toEqual({
    status: 409,
    error: { code: "venue.unavailable", params: {} },
  });
  expect(await db.select({ code: incidents.code }).from(incidents)).toEqual([
    { code: "fiscal.fingerprint_mismatch" },
  ]);
  expect(await order()).toMatchObject({ table: { bills: [{ billId, paid: true }] } });
  expect(fiscalRecordCount(venue, billId)).toBe(1);
});

it("issues the receipt only when staff accept a waiting phone order that covers the bill", async () => {
  const { order, venue, billId, ring, tableId, submissionId, db, printer } =
    await coveredPhoneOrder();
  await inTx(venue, (tx) =>
    saveSettings(tx, TABLE_APPROVAL_SETTINGS, {
      doc: { dishes: 40, cents: 299 },
      expectedRevision: 0,
      personId: venue.adminId,
    }),
  );
  expect(await order()).toMatchObject({ state: "waiting", submissionId });
  expect(fiscalRecordCount(venue, billId)).toBe(0);
  const app = venue.appWith({ guestRing: ring });
  const accept = () =>
    send(app, venue.cookie, "POST", `/api/tables/${tableId}/guest-job/answer`, {
      kind: "accept",
      submissionId,
    });
  const writer = refuseNextSale(venue);
  const refused = await accept().finally(() => writer.mockRestore());
  expect(refused.status).toBe(409);
  expect(refused.json).toMatchObject({ code: "venue.unavailable" });
  expect(await db.select({ code: incidents.code }).from(incidents)).toEqual([
    { code: "fiscal.fingerprint_mismatch" },
  ]);
  expect(fiscalRecordCount(venue, billId)).toBe(0);
  const answer = await accept();
  expect(answer.status, JSON.stringify(answer.json)).toBe(204);
  expect(fiscalRecordCount(venue, billId)).toBe(1);
  const [sale] = await db.select().from(sales);
  expect(await db.select().from(printJobs).where(eq(printJobs.saleId, sale!.id))).toMatchObject([
    { kind: "document", printerId: printer!.id },
  ]);
});
