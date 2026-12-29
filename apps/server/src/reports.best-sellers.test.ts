import { and, eq } from "drizzle-orm";
import {
  persons,
  refunds,
  readLiveSeriesIdTx,
  saleLines,
  sales,
  taxpayer,
  workingOrderLines,
} from "@waitron/db";
import { previewCorrectionAmounts, recordCorrection } from "@waitron/core";
import { createPinThrottle, loginWithPin } from "@waitron/identity";
import { afterEach, beforeEach, describe, expect, it, vi, type MockInstance } from "vitest";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import { manifestSets, migrationOptionsFor } from "@waitron/migrations";
import { computeTopSellers, resolveVenueClock } from "@waitron/reporting";
import {
  businessDayAt,
  decimal,
  negateDecimal,
  nodeId,
  saleId,
  seriesId,
  type NodeId,
  type SaleId,
} from "@waitron/shared";
import { billRefundFields, takeBillPayment } from "./testing/bill-payment-fixture.js";
import { cancelBillDirectly } from "./testing/cancel-bill.js";
import { specDeps } from "./testing/set-menu-spec-fixture.js";
import { overridePinAttempts } from "./till-request-fields.js";
import { setOrderInvoiceChoice } from "./testing/order-writer-fixture.js";
import { readOrderRevision } from "./working-order-context.js";
import { changeCustomer, readCustomerChange } from "./customer-change.js";
import { checkAccess } from "./tender-refund-authorization.js";
import { LIGHTHOUSE } from "./testing/moved-deferred-invoice.js";
import { repeatRefused } from "./testing/customer-fix.js";
import { reissue } from "./testing/reissued-receipt.js";
import { clockAt } from "./testing/deferred-close-fixture.js";
import { storeCash } from "./testing/exactly-paid-fixture.js";
import { clockDayAfter, closeBillOnNextDay } from "./testing/later-sale-date-fixture.js";
import { reopenBills, setupReopenVenue, type ReopenVenue } from "./testing/reopened-bill-venue.js";
import "./errors.js";

let current: ReopenVenue;
const dbOf = useVenueDb({
  migrations: migrationOptionsFor(manifestSets(), null),
});
beforeEach(async () => {
  current = await setupReopenVenue(dbOf.db);
});
const { add, taken, print, reopen, discount, linesOfBill, takeOff, close, run, fileCorrection } =
  reopenBills(() => current);

async function rowsBetween(from: Date, to: Date, box = current.spec.venue.cfg.nodeId, limit = 10) {
  return run(async (tx) => {
    const clock = await resolveVenueClock(tx, current.spec.venue.cfg.nodeId);
    return computeTopSellers(tx, {
      ...clock,
      fromBusinessDay: businessDayAt(clock, from),
      toBusinessDay: businessDayAt(clock, to),
      nodeIds: [box],
      limit,
    });
  });
}

const rowsOn = (at: Date, box?: NodeId, limit?: number) => rowsBetween(at, at, box, limit);

async function report(at: Date, box?: NodeId) {
  return Object.fromEntries((await rowsOn(at, box)).map((row) => [row.name, row.quantity]));
}

async function chargeNothing(billId: string, name: string) {
  await run((tx) =>
    tx
      .update(workingOrderLines)
      .set({ unitPriceGross: 0, lineTotal: 0 })
      .where(and(eq(workingOrderLines.workingOrderId, billId), eq(workingOrderLines.name, name))),
  );
}

async function takeOffNamed(billId: string, name: string) {
  await takeOff((await linesOfBill(billId)).find((line) => line.name === name)!.id);
}

async function liveReceiptSeries() {
  return seriesId(
    await run((tx) => readLiveSeriesIdTx(tx, current.spec.venue.cfg.nodeId, "standard")),
  );
}

async function nameHarbour(billId: string) {
  const { venue } = current.spec;
  await venue.db.update(taxpayer).set({ taxpayerDomicile: "Calle Fiscal 8, 28001 Madrid" });
  await setOrderInvoiceChoice(venue.db, venue.backend, venue.cfg, billId, {
    revision: await run((tx) => readOrderRevision(tx, billId)),
    invoiceType: "F1",
    recipient: {
      taxId: "B12345674",
      legalName: "Harbour Foods",
      address: "2 Main Street, 28013 Madrid, Madrid",
      countryCode: "ES",
    },
  });
}

async function payCash(billId: string, amount: string) {
  await takeBillPayment(
    specDeps(current.spec),
    current.spec.venue.cfg,
    billId,
    {
      submissionId: crypto.randomUUID(),
      kind: "contribution",
      amount,
      method: "cash",
      tendered: amount,
      applied: amount,
      tip: "0.00",
    },
    current.spec.venue.operator,
  );
}

/** The close filed one correction of the receipt for the Rice pot and a free Toast: 0.00, taking the
 * Toast off and leaving the 11.00. */
async function expectToastCorrectedAtZero(receipt: string, corrective: string | null) {
  const db = current.spec.venue.db;
  const filed = await db.select().from(sales).where(eq(sales.correctsSaleId, receipt));
  expect(filed).toMatchObject([
    { id: corrective, total: 0, restatesSaleId: receipt, restatedTotal: 1100 },
  ]);
  const [toast] = await db
    .select({ id: saleLines.id })
    .from(saleLines)
    .where(and(eq(saleLines.saleId, receipt), eq(saleLines.name, "Toast")));
  expect(
    await db
      .select({
        of: saleLines.correctsLineId,
        quantity: saleLines.quantity,
        gross: saleLines.lineGross,
      })
      .from(saleLines)
      .where(eq(saleLines.saleId, corrective!)),
  ).toEqual([{ of: toast!.id, quantity: -1000, gross: 0 }]);
}

it("counts a free dish taken off with a 0.00 correction on the day of close, even after a later price change", async () => {
  const { venue } = current.spec;
  const { billId } = await taken("Rice pot", "Toast");
  await discount(billId, "Toast");
  const receipt = await print(billId);
  const original = venue.clock.now().instant;
  const later = await clockDayAfter(venue, billId);
  using clock = vi.spyOn(venue.clock, "now");
  clock.mockImplementation(() => later.now());
  const today = later.now().instant;
  await reopen(billId);
  const toast = (await linesOfBill(billId)).find((line) => line.name === "Toast")!;
  await takeOff(toast.id);
  await expectToastCorrectedAtZero(receipt, (await close(billId)).saleId);
  expect(await report(today)).toEqual({ Toast: "-1.000" });
  expect(await report(original)).toEqual({ Toast: "1.000", "Rice pot": "1.000" });
  await reopen(billId);
  await add(billId, "House wine");
  await discount(billId, "Rice pot");
  expect((await close(billId)).saleId).not.toBeNull();
  expect(await report(original)).toEqual({
    Toast: "1.000",
    "Rice pot": "1.000",
  });
  expect(await report(today)).toEqual({
    Toast: "-1.000",
    "Rice pot": "0.000",
    "House wine": "1.000",
  });
  expect(await report(today, nodeId(crypto.randomUUID()))).toEqual({});
  await reopen(billId);
  expect(await report(today)).toEqual({
    Toast: "-1.000",
    "Rice pot": "-1.000",
    "House wine": "1.000",
  });
});

it("keeps invoice quantities when closes span two trading days", async () => {
  const { venue } = current.spec;
  const { billId } = await taken("Rice pot", "House wine");
  await print(billId);
  await reopen(billId);
  await discount(billId, "Rice pot");
  await close(billId);
  const original = venue.clock.now().instant;
  expect(await report(original)).toEqual({ "Rice pot": "1.000", "House wine": "1.000" });

  const later = await clockDayAfter(venue, billId);
  using clock = vi.spyOn(venue.clock, "now");
  clock.mockImplementation(() => later.now());
  await reopen(billId);
  expect((await close(billId)).saleId).toBeNull();
  expect(await report(original)).toEqual({ "Rice pot": "0.000", "House wine": "1.000" });
  expect(await report(later.now().instant)).toEqual({});
});

it("keeps a free removal off the next day when the next day's close files nothing", async () => {
  const { venue } = current.spec;
  const { billId } = await taken("Rice pot", "Toast");
  await discount(billId, "Toast");
  const receipt = await print(billId);
  await reopen(billId);
  await takeOff((await linesOfBill(billId))[1]!.id);
  await expectToastCorrectedAtZero(receipt, (await close(billId)).saleId);
  const later = await clockDayAfter(venue, billId);
  using clock = vi.spyOn(venue.clock, "now");
  clock.mockImplementation(() => later.now());
  await reopen(billId);
  expect((await close(billId)).saleId).toBeNull();
  expect(await report(later.now().instant)).toEqual({});
});

it("keeps the row of 0 sold of a price changed and changed back on a later day", async () => {
  const { venue } = current.spec;
  const { billId } = await taken("Rice pot");
  await print(billId);
  const later = await clockDayAfter(venue, billId);
  using clock = vi.spyOn(venue.clock, "now");
  clock.mockImplementation(() => later.now());
  for (const price of [550, 1100]) {
    await reopen(billId);
    await run((tx) =>
      tx
        .update(workingOrderLines)
        .set({ unitPriceGross: price, lineTotal: price })
        .where(eq(workingOrderLines.workingOrderId, billId)),
    );
    expect((await close(billId)).saleId).not.toBeNull();
  }
  expect(await report(later.now().instant)).toEqual({ "Rice pot": "0.000" });
});

it("shows a free dish sold and taken off the same day as 0 sold", async () => {
  const { billId } = await taken("Rice pot", "Toast");
  await chargeNothing(billId, "Toast");
  await print(billId);
  await reopen(billId);
  await takeOffNamed(billId, "Toast");
  await close(billId);
  expect(await report(current.spec.venue.clock.now().instant)).toEqual({
    "Rice pot": "1.000",
    Toast: "0.000",
  });
});

it("counts each of three free portions off once when they leave on different days", async () => {
  const { venue } = current.spec;
  const { billId } = await taken("Rice pot", ["Toast", "3"]);
  await run((tx) =>
    tx
      .update(workingOrderLines)
      .set({ unitPriceGross: 0, lineTotal: 0 })
      .where(
        and(eq(workingOrderLines.workingOrderId, billId), eq(workingOrderLines.name, "Toast")),
      ),
  );
  await print(billId);
  const original = venue.clock.now().instant;
  using clock = vi.spyOn(venue.clock, "now");
  const days: Date[] = [];
  for (const day of [1, 2]) {
    const later = clockAt(original.getTime() + day * 24 * 3600_000);
    clock.mockImplementation(() => later.now());
    days.push(later.now().instant);
    await reopen(billId);
    await takeOff((await linesOfBill(billId)).find((line) => line.name === "Toast")!.id);
    expect((await close(billId)).saleId).not.toBeNull();
  }

  expect(await report(original)).toEqual({ Toast: "3.000", "Rice pot": "1.000" });
  for (const day of days) expect(await report(day)).toEqual({ Toast: "-1.000" });
});

it.each(["unpaid", "paid"])(
  "leaves out a free dish taken off and put back on a later day, %s",
  async (kind) => {
    const { venue } = current.spec;
    const { billId } = await taken("Rice pot", "Toast");
    await discount(billId, "Toast");
    const receipt = await print(billId);
    const original = venue.clock.now().instant;
    const later = await clockDayAfter(venue, billId);
    using clock = vi.spyOn(venue.clock, "now");
    clock.mockImplementation(() => later.now());
    await reopen(billId);
    await takeOff((await linesOfBill(billId))[1]!.id);
    await expectToastCorrectedAtZero(receipt, (await close(billId)).saleId);
    await reopen(billId);
    await add(billId, "Toast");
    await discount(billId, "Toast");
    expect((await close(billId)).saleId).toBeNull();
    if (kind === "paid") await payCash(billId, "11.00");
    expect(await report(original)).toEqual({ "Rice pot": "1.000", Toast: "1.000" });
    expect(await report(later.now().instant)).toEqual({});
  },
);

async function manager() {
  const { cfg } = current.spec.venue;
  return run(async (tx) => {
    const [admin] = await tx.select().from(persons).where(eq(persons.email, "owner@example.test"));
    const personId = admin!.id;
    const { id: sessionId } = await loginWithPin(tx, {
      deviceId: cfg.origin.deviceId!,
      personId,
      pin: "1234",
    });
    return { personId, sessionId, attempts: overridePinAttempts(createPinThrottle(), "reports") };
  });
}

it.each(["free", "removed", "removed, 1.00 paid", "removed, named"] as const)(
  "cancels the whole bill after Toast was %s",
  async (kind) => {
    const { venue } = current.spec;
    const { billId } = await taken("Rice pot", "Toast");
    if (kind !== "free") await discount(billId, "Toast");
    if (kind === "removed, named") await nameHarbour(billId);
    if (kind === "removed, 1.00 paid") await payCash(billId, "1.00");
    const receipt = await print(billId);
    await reopen(billId);
    if (kind !== "free") await takeOff((await linesOfBill(billId))[1]!.id);
    else await discount(billId, "Toast");
    const { saleId: corrective } = await close(billId);
    if (kind !== "free" && kind !== "removed, named")
      await expectToastCorrectedAtZero(receipt, corrective);
    await cancelBillDirectly(specDeps(current.spec), venue.cfg, billId, await manager());
    expect(await report(venue.clock.now().instant)).toEqual(
      kind === "removed" ? {} : { "Rice pot": "0.000", Toast: "0.000" },
    );
  },
);

it.each([
  ["given free", { "Rice pot": "1.000", Toast: "1.000" }],
  ["moved to another bill", { Toast: "1.000", "Rice pot": "0.000" }],
] as const)(
  "counts the dishes left when a free Toast leaves and the Rice pot is then %s",
  async (kind, expected) => {
    const { billId } = await taken("Rice pot", ["Toast", "2"]);
    await chargeNothing(billId, "Toast");
    await print(billId);
    await reopen(billId);
    await takeOffNamed(billId, "Toast");
    await close(billId);
    await reopen(billId);
    if (kind === "given free") await discount(billId, "Rice pot");
    else await takeOffNamed(billId, "Rice pot");
    await close(billId);

    expect(await report(current.spec.venue.clock.now().instant)).toEqual(expected);
  },
);

it("keeps the dishes taken off a paid bill the day's close issued, on the day after the sale", async () => {
  const { venue } = current.spec;
  const { billId } = await taken("Rice pot", "Toast", "House wine");
  await chargeNothing(billId, "Toast");
  await storeCash(
    {
      db: venue.db,
      operatorId: venue.operator.personId,
      deviceId: venue.cfg.origin.deviceId,
    },
    billId,
    "16.50",
  );
  const { outcome, closedAt } = await closeBillOnNextDay(venue, billId);
  expect(outcome.kind).toBe("issued");
  using clock = vi.spyOn(venue.clock, "now");
  clock.mockImplementation(() => clockAt(closedAt.getTime() + 60_000).now());
  for (const dish of ["Toast", "Rice pot"]) {
    await reopen(billId);
    await takeOffNamed(billId, dish);
    await close(billId);
  }

  expect(await report(closedAt)).toEqual({ "Rice pot": "-1.000", Toast: "-1.000" });
});

it("keeps the cancel of a bill the day's close issued, on the day after the sale", async () => {
  const { venue } = current.spec;
  const { billId } = await taken("Rice pot", "Toast");
  await chargeNothing(billId, "Toast");
  const { operator, cfg, db } = venue;
  const paidAt = { db, operatorId: operator.personId, deviceId: cfg.origin.deviceId };
  const paid = await storeCash(paidAt, billId, "5.00");
  const { outcome, closedAt } = await closeBillOnNextDay(venue, billId);
  expect(outcome.kind).toBe("issued");
  using clock = vi.spyOn(venue.clock, "now");
  clock.mockImplementation(() => clockAt(closedAt.getTime() + 60_000).now());
  await db.insert(refunds).values({
    ...billRefundFields(db, cfg.nodeId, paid),
    ...{ billPaymentId: paid, appliedAmount: 500, state: "completed", reason: "Late" },
    ...{ submissionId: crypto.randomUUID(), fingerprint: "given back", source: "device" },
    ...{ authorizedBy: operator.personId, requestedBy: operator.personId },
    completedAt: closedAt.toISOString(),
    deviceId: cfg.origin.deviceId,
  });
  await cancelBillDirectly(specDeps(current.spec), venue.cfg, billId, await manager());

  expect(await report(closedAt)).toEqual({ "Rice pot": "-1.000", Toast: "-1.000" });
});

it.each(["free", "charged"] as const)(
  "counts a %s portion off once when it leaves before the receipt is made a full invoice",
  async (kind) => {
    const { venue } = current.spec;
    const { billId } = await taken("Rice pot", ["Toast", "3"]);
    if (kind === "free") await chargeNothing(billId, "Toast");
    const receipt = await print(billId);
    await reopen(billId);
    await takeOffNamed(billId, "Toast");
    await close(billId);
    const { sessionId, personId } = await manager();
    await reissue(
      { ...venue, operatorId: personId, seriesId: await liveReceiptSeries() },
      saleId(receipt),
    );
    const later = await clockDayAfter(venue, billId);
    using clock = vi.spyOn(venue.clock, "now");
    clock.mockImplementation(() => later.now());
    await cancelBillDirectly(specDeps(current.spec), venue.cfg, billId, {
      personId,
      sessionId,
      attempts: overridePinAttempts(createPinThrottle(), "reports"),
    });

    expect(await report(later.now().instant)).toEqual({ "Rice pot": "-1.000", Toast: "-2.000" });
  },
);

it("counts one portion after returning one of two repriced portions", async () => {
  const { billId } = await taken(["Rice pot", "2"]);
  const receipt = await print(billId);
  await reopen(billId);
  await run((tx) =>
    tx
      .update(workingOrderLines)
      .set({ unitPriceGross: 550, lineTotal: 1100 })
      .where(eq(workingOrderLines.workingOrderId, billId)),
  );
  await close(billId);
  const { sessionId } = await manager();
  await run(async (tx) => {
    const [line] = await tx.select().from(saleLines).where(eq(saleLines.saleId, receipt));
    await fileCorrection(tx, {
      correctsSaleId: saleId(receipt),
      total: "-5.50",
      authz: { sessionId },
      lines: [
        {
          lineNo: 1,
          name: "Rice pot",
          descriptions: { "es-ES": "Rice pot" },
          quantity: "-1",
          unitPrice: "5.50",
          lineTotal: "-5.00",
          lineGross: "-5.50",
          vatRate: "10.00",
          correctsLineId: line!.id,
        },
      ],
    });
  });
  expect(await report(current.spec.venue.clock.now().instant)).toEqual({ "Rice pot": "1.000" });
});

describe("a free Toast taken off an unpaid bill on a later day", () => {
  let billId: string;
  let receipt: string;
  let clock: MockInstance;
  let original: Date;

  /** Moves the venue's clock to `days` after the sale. */
  function dayAfterSale(days: number): Date {
    const later = clockAt(original.getTime() + days * 24 * 3600_000);
    clock.mockImplementation(() => later.now());
    return later.now().instant;
  }
  const cancel = async () =>
    cancelBillDirectly(specDeps(current.spec), current.spec.venue.cfg, billId, await manager());

  beforeEach(async () => {
    const { venue } = current.spec;
    original = venue.clock.now().instant;
    clock = vi.spyOn(venue.clock, "now");
    ({ billId } = await taken("Rice pot", "Toast"));
    await chargeNothing(billId, "Toast");
    receipt = await print(billId);
    dayAfterSale(1);
    await reopen(billId);
    await takeOffNamed(billId, "Toast");
    await close(billId);
  });
  afterEach(() => clock.mockRestore());

  it("adds no row for the Toast on the day the bill is cancelled", async () => {
    const day = dayAfterSale(2);
    await cancel();
    expect(await report(day)).toEqual({ "Rice pot": "-1.000" });
  });

  it("does not let a row it leaves out use up the limit", async () => {
    const day = dayAfterSale(2);
    await cancel();
    expect(await rowsOn(day, undefined, 1)).toMatchObject([
      { name: "Rice pot", quantity: "-1.000", total: "-10.00" },
    ]);
  });

  it("keeps a row of 0 sold that carries money", async () => {
    const day = dayAfterSale(2);
    const { sessionId } = await manager();
    const [line] = await current.spec.venue.db
      .select()
      .from(saleLines)
      .where(and(eq(saleLines.saleId, receipt), eq(saleLines.name, "Rice pot")));
    await run((tx) =>
      fileCorrection(tx, {
        correctsSaleId: saleId(receipt),
        total: "-1.10",
        authz: { sessionId },
        lines: [
          {
            lineNo: 1,
            name: "Rice pot",
            descriptions: { "es-ES": "Rice pot" },
            quantity: "-1",
            unitPrice: "1.10",
            lineTotal: "-1.00",
            lineGross: "-1.10",
            vatRate: "10.00",
            correctsLineId: line!.id,
          },
        ],
      }),
    );
    expect(await rowsOn(day)).toMatchObject([
      { name: "Rice pot", quantity: "0.000", total: "-1.00" },
    ]);
  });

  it("keeps a row of 0 sold whose variants differ", async () => {
    // Open again, so its correction counts the Toast off and not the dishes left.
    await reopen(billId);
    const { billId: other } = await taken("Rice pot", "Toast", "House wine");
    await chargeNothing(other, "Toast");
    await chargeNothing(other, "House wine");
    await run((tx) =>
      tx
        .update(workingOrderLines)
        .set({ variantName: "Small", variantDescriptions: { "es-ES": "Small" } })
        .where(
          and(eq(workingOrderLines.workingOrderId, other), eq(workingOrderLines.name, "Toast")),
        ),
    );
    await print(other);
    await reopen(other);
    await takeOffNamed(other, "House wine");
    await close(other);
    const rows = await rowsOn(dayAfterSale(1));
    expect(rows.find((row) => row.name === "Toast")).toMatchObject({
      quantity: "0.000",
      variants: [{ name: "Small", quantity: "1.000" }],
    });
  });
});

/** Change customer: credits the invoice and files it again for another customer. */
async function moveToLighthouse(invoice: SaleId) {
  const { cfg } = current.spec.venue;
  const { sessionId, personId } = await manager();
  const session = { deviceId: cfg.origin.deviceId!, sessionId, personId };
  const { invoiceSaleId } = await run(async (tx) => {
    const deps = { ...specDeps(current.spec), log: () => {} };
    const ids = { saleId: invoice, contactId: invoice };
    const device = await checkAccess(tx, session, invoice);
    const { latestNumber: shownNumber } = await readCustomerChange(tx, deps, cfg, device, ids);
    const ask = { recipient: LIGHTHOUSE, shownNumber };
    return changeCustomer(tx, deps, cfg, ids, ask, { device, personId, authz: { sessionId } });
  });
  return saleId(invoiceSaleId!);
}

/** Gives back the money for the first Toast row of a paid full invoice. */
async function giveBackFirstToast(invoice: SaleId) {
  const { cfg, backend, clock } = current.spec.venue;
  const { sessionId } = await manager();
  await run(async (tx) => {
    const [toast] = await tx
      .select({ id: saleLines.id })
      .from(saleLines)
      .where(and(eq(saleLines.saleId, invoice), eq(saleLines.name, "Toast")))
      .orderBy(saleLines.lineNo);
    const amounts = await previewCorrectionAmounts(
      tx,
      backend,
      invoice,
      cfg.nodeId,
      { gross: decimal("5.50"), lineIds: [toast!.id] },
      { fullInvoice: true },
    );
    await recordCorrection(tx, backend, {
      origin: cfg.origin,
      operationDescription: "Restaurant",
      nodeId: cfg.nodeId,
      seriesId: seriesId(await readLiveSeriesIdTx(tx, cfg.nodeId, "full_corrective")),
      correctsSaleId: invoice,
      fullInvoice: true,
      total: negateDecimal(amounts.gross),
      lines: amounts.lines,
      partialVatBreakdown: amounts.vatBreakdown.map(({ rate, base, tax }) => ({
        rate,
        base: negateDecimal(base),
        tax: negateDecimal(tax),
      })),
      authz: { sessionId },
      clock,
    });
  });
}

it("counts a free portion off once when it leaves before the customer is changed", async () => {
  const { venue } = current.spec;
  const { cfg } = venue;
  const { billId } = await taken("Rice pot", ["Toast", "3"]);
  await chargeNothing(billId, "Toast");
  await nameHarbour(billId);
  const invoice = saleId(await print(billId));
  await reopen(billId);
  await takeOffNamed(billId, "Toast");
  await close(billId);
  await moveToLighthouse(invoice);
  const later = await clockDayAfter(venue, billId);
  using clock = vi.spyOn(venue.clock, "now");
  clock.mockImplementation(() => later.now());
  await cancelBillDirectly(specDeps(current.spec), cfg, billId, await manager());

  expect(await report(later.now().instant)).toEqual({ "Rice pot": "-1.000", Toast: "-2.000" });
});

it.each([
  ["alike", null],
  ["of two sizes", ["Large", "Small"]],
] as const)(
  "counts off the second of two Toasts, %s, given back after the customer is changed",
  async (_kind, sizes) => {
    const { venue } = current.spec;
    const { billId } = await taken("Toast", "Toast", "Rice pot");
    const toasts = (await linesOfBill(billId)).filter((line) => line.name === "Toast");
    for (const [index, size] of (sizes ?? []).entries())
      await run((tx) =>
        tx
          .update(workingOrderLines)
          .set({ variantName: size, variantDescriptions: { "es-ES": size } })
          .where(eq(workingOrderLines.id, toasts[index]!.id)),
      );
    await nameHarbour(billId);
    const invoice = saleId(await print(billId));
    await payCash(billId, "22.00");
    const original = venue.clock.now().instant;
    using clock = vi.spyOn(venue.clock, "now");
    const dayAfterSale = (days: number) => {
      const later = clockAt(original.getTime() + days * 24 * 3600_000);
      clock.mockImplementation(() => later.now());
      return later.now().instant;
    };
    dayAfterSale(1);
    await giveBackFirstToast(invoice);
    dayAfterSale(2);
    const moved = await moveToLighthouse(invoice);
    const last = dayAfterSale(3);
    await giveBackFirstToast(moved);

    const size = (name: string, quantity: string) => expect.objectContaining({ name, quantity });
    expect(await rowsOn(last)).toMatchObject([
      { name: "Toast", quantity: "-1.000", variants: sizes ? [size("Small", "-1.000")] : [] },
    ]);
    const overall = await rowsBetween(original, last);
    expect(overall.find((row) => row.name === "Toast")).toMatchObject({
      quantity: "0.000",
      variants: sizes
        ? expect.arrayContaining([size("Large", "0.000"), size("Small", "0.000")])
        : [],
    });
  },
);

it("counts the same dishes after a refused correction is issued again, on the closed bill and on it reopened", async () => {
  const { venue } = current.spec;
  const { billId } = await taken("Rice pot", "House wine");
  await print(billId);
  await reopen(billId);
  await discount(billId, "Rice pot");
  const { saleId: refused } = await close(billId);
  const now = venue.clock.now().instant;
  const closed = await report(now);
  expect(closed).toEqual({ "Rice pot": "1.000", "House wine": "1.000" });
  await reopen(billId);
  const open = await report(now);
  await close(billId);

  const { personId: adminId } = await manager();
  await repeatRefused({ ...venue, deviceId: venue.cfg.origin.deviceId!, adminId }, refused!);
  expect(await report(now)).toEqual(closed);
  await reopen(billId);
  expect(await report(now)).toEqual(open);
});
