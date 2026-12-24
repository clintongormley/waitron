import { and, eq } from "drizzle-orm";
import { persons, saleLines, sales, workingOrderLines } from "@waitron/db";
import { createPinThrottle, loginWithPin } from "@waitron/identity";
import { beforeEach, expect, it, vi } from "vitest";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import { manifestSets, migrationOptionsFor } from "@waitron/migrations";
import { computeTopSellers, resolveVenueClock } from "@waitron/reporting";
import { businessDayAt, nodeId, saleId } from "@waitron/shared";
import { cancelBillDirectly } from "./testing/cancel-bill.js";
import { specDeps } from "./testing/set-menu-spec-fixture.js";
import { overridePinAttempts } from "./till-request-fields.js";
import { clockAt } from "./testing/deferred-close-fixture.js";
import { clockDayAfter } from "./testing/later-sale-date-fixture.js";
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

async function report(at: Date, box = current.spec.venue.cfg.nodeId) {
  return run(async (tx) => {
    const clock = await resolveVenueClock(tx, current.spec.venue.cfg.nodeId);
    const day = businessDayAt(clock, at);
    const rows = await computeTopSellers(tx, {
      ...clock,
      fromBusinessDay: day,
      toBusinessDay: day,
      nodeIds: [box],
      limit: 10,
    });
    return Object.fromEntries(rows.map((row) => [row.name, row.quantity]));
  });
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

it.each(["free", "removed"] as const)("cancels the whole bill after Toast was %s", async (kind) => {
  const { venue } = current.spec;
  const { billId } = await taken("Rice pot", "Toast");
  if (kind === "removed") await discount(billId, "Toast");
  const receipt = await print(billId);
  await reopen(billId);
  if (kind === "removed") await takeOff((await linesOfBill(billId))[1]!.id);
  else await discount(billId, "Toast");
  const { saleId: corrective } = await close(billId);
  if (kind === "removed") await expectToastCorrectedAtZero(receipt, corrective);
  await cancelBillDirectly(specDeps(current.spec), venue.cfg, billId, await manager());
  expect(await report(venue.clock.now().instant)).toEqual({ "Rice pot": "0.000", Toast: "0.000" });
});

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
