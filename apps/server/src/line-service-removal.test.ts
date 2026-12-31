import { ticketItemsWithBill } from "./testing/ticket-items-with-bill.js";
import { kitchenTicketWords } from "./i18n/kitchen-ticket.js";
import { testTradingAdmission } from "./testing/trading-admission.js";
import { readBillEditState } from "./bill-editing.js";
import { randomUUID } from "node:crypto";
import { eq } from "drizzle-orm";
import { describe, expect, it, onTestFinished, vi } from "vitest";
import {
  lineServiceCancellations,
  parties,
  printJobs,
  serviceCommands,
  ticketItems,
  workingOrderLines,
  workingOrders,
} from "@waitron/db";
import { adjustments } from "@waitron/adjustments";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import { manifestSets, migrationOptionsFor } from "@waitron/migrations";
import { listStationNotices, setRoutingCell } from "@waitron/venue-service";
import { setCourseWarningMinutes } from "./testing/release-reminder.js";
import { applyAdjustment, previewAdjustment } from "./adjustments-apply.js";
import { createCourse, createStation, setProductCourse } from "./kitchen.js";
import { readCurrentOrders, readReleaseReminders } from "./order-group-reads.js";
import { placeGroups } from "./testing/group-submit-fixture.js";
import { printedLines } from "./testing/decode-ticket.js";
import {
  billWith,
  inTx,
  PINS,
  provisionAdjustmentVenue,
  type AdjustmentVenue,
  approverPin,
} from "./testing/adjustment-venue.js";
import { setStationPrinting } from "./testing/station-printing.js";

const AT = "2026-10-17T10:00:00.000Z";
let venue: AdjustmentVenue;
useVenueDb({
  resetPerTest: false,
  migrations: migrationOptionsFor(manifestSets(), null),
  timeoutMs: 60_000,
  setup: async (db) => {
    venue = await provisionAdjustmentVenue(db);
    await inTx(venue, async (tx) => {
      const course = await createCourse(tx, { name: "Pizza course" });
      await setProductCourse(tx, venue.productId("Pizza"), course.id);
      const extra = await createStation(tx, { name: "Extra station" });
      await setRoutingCell(
        tx,
        { row: { kind: "product", productId: venue.olivesId }, zoneId: null },
        { kind: "station", stationId: extra.id },
      );
    });
  },
});

async function fixture(quantity = 4, cancelled = 1, served = 0, release: "fire" | "hold" = "fire") {
  const order = await billWith(venue, [{ name: "Pizza", quantity: String(quantity), olives: 2 }], {
    release,
    shape: "grouped",
  });
  return inTx(venue, async (tx) => {
    const family = await tx
      .select()
      .from(workingOrderLines)
      .where(eq(workingOrderLines.workingOrderId, order.billId))
      .orderBy(workingOrderLines.lineNo);
    const parent = family[0]!;
    if (cancelled > 0)
      await tx.insert(lineServiceCancellations).values({
        lineId: parent.id,
        quantity: cancelled * 1000,
        cancelledAt: AT,
        wasStarted: true,
        actorId: venue.staffId,
      });
    for (const line of family) {
      const ratio = line.parentLineId === null ? 1 : 2;
      await tx
        .update(workingOrderLines)
        .set({
          servedQuantity: served * ratio * 1000,
          servedAt: served > 0 && served === quantity - cancelled ? AT : null,
        })
        .where(eq(workingOrderLines.id, line.id));
      if (quantity === cancelled)
        await tx.delete(ticketItems).where(eq(ticketItems.workingOrderLineId, line.id));
      else
        await tx
          .update(ticketItems)
          .set({ quantity: (quantity - cancelled) * ratio * 1000 })
          .where(eq(ticketItems.workingOrderLineId, line.id));
    }
    return { ...order, parent, extra: family[1]! };
  });
}
type Fixture = Awaited<ReturnType<typeof fixture>>;

async function snapshot(order: Fixture) {
  return inTx(venue, async (tx) => ({
    lines: await tx
      .select()
      .from(workingOrderLines)
      .where(eq(workingOrderLines.workingOrderId, order.billId))
      .orderBy(workingOrderLines.lineNo),
    bill: await tx.select().from(workingOrders).where(eq(workingOrders.id, order.billId)),
    party: await tx.select().from(parties).where(eq(parties.id, order.partyId)),
    cancellations: await tx
      .select()
      .from(lineServiceCancellations)
      .where(eq(lineServiceCancellations.lineId, order.parent.id)),
    tickets: await ticketItemsWithBill(tx)
      .where(eq(workingOrderLines.workingOrderId, order.billId))
      .orderBy(ticketItems.workingOrderLineId),
    jobs: await tx.select().from(printJobs).orderBy(printJobs.id),
    adjustments: await tx
      .select()
      .from(adjustments)
      .where(eq(adjustments.workingOrderId, order.billId)),
    commands: await tx
      .select()
      .from(serviceCommands)
      .where(eq(serviceCommands.scopeId, order.billId)),
    notices: (await listStationNotices(tx, venue.stationId)).filter(
      (notice) => notice.workingOrderId === order.billId,
    ),
  }));
}

async function ask(order: Fixture, quantity: string | undefined) {
  const [bill] = await venue.db
    .select()
    .from(workingOrders)
    .where(eq(workingOrders.id, order.billId));
  return {
    orderId: order.billId,
    expectedEdit: await inTx(venue, (tx) => readBillEditState(tx, order.billId)),
    expectedRevision: bill!.revision,
    lineId: order.parent.id,
    reasonId: venue.reasonId.houseVoid,
    action: "cancel" as const,
    ...(quantity === undefined ? {} : { quantity }),
    note: null,
    operatorId: venue.staffId,
    submissionId: randomUUID(),
    approver: approverPin(venue.supervisorId, PINS.supervisor),
  };
}

describe("off-bill cancellation beside charged service cancellation", () => {
  it.each(["preview", "apply"] as const)(
    "refuses %s of more than the active portion and leaves every row intact",
    async (operation) => {
      const order = await fixture(3, 2);
      const args = await ask(order, "2");
      const before = await snapshot(order);
      await expect(
        inTx(venue, async (tx) => {
          if (operation === "preview")
            await previewAdjustment(tx, venue.cfg, args, venue.venueLocale);
          else
            await applyAdjustment(
              tx,
              venue.cfg,
              { ...args, admission: testTradingAdmission() },
              venue.venueLocale,
            );
        }),
      ).rejects.toMatchObject({ code: "adjustment.quantity_invalid" });
      expect(await snapshot(order)).toEqual(before);
    },
  );

  it.each([undefined, "3"])(
    "refuses removing the charged-cancelled slice with quantity %s",
    async (quantity) => {
      const order = await fixture(3, 3);
      const before = await snapshot(order);
      const args = await ask(order, quantity);
      await expect(
        inTx(venue, (tx) =>
          applyAdjustment(
            tx,
            venue.cfg,
            { ...args, admission: testTradingAdmission() },
            venue.venueLocale,
          ),
        ),
      ).rejects.toMatchObject({ code: "adjustment.quantity_invalid" });
      expect(await snapshot(order)).toEqual(before);
    },
  );

  it.each(["fire", "hold"] as const)(
    "reduces only active %s work and its extras while preserving the charged portion",
    async (release) => {
      const order = await fixture(4, 1, 0, release);
      const before = await snapshot(order);
      const args = await ask(order, "2");
      await inTx(venue, (tx) =>
        applyAdjustment(
          tx,
          venue.cfg,
          { ...args, admission: testTradingAdmission() },
          venue.venueLocale,
        ),
      );
      const after = await snapshot(order);
      expect(
        after.lines.map(({ id, quantity, lineTotal, servedQuantity, servedAt }) => ({
          id,
          quantity,
          lineTotal,
          servedQuantity,
          servedAt,
        })),
      ).toEqual([
        { id: order.parent.id, quantity: 2000, lineTotal: 1800, servedQuantity: 0, servedAt: null },
        { id: order.extra.id, quantity: 4000, lineTotal: 600, servedQuantity: 0, servedAt: null },
      ]);
      expect(
        after.tickets.map(({ workingOrderLineId, quantity }) => ({ workingOrderLineId, quantity })),
      ).toEqual(
        expect.arrayContaining([
          { workingOrderLineId: order.parent.id, quantity: 1000 },
          { workingOrderLineId: order.extra.id, quantity: 2000 },
        ]),
      );
      expect(after.tickets).toHaveLength(2);
      expect(after.cancellations).toEqual(before.cancellations);
      expect(after.adjustments).toHaveLength(1);
      expect(after.adjustments[0]).toMatchObject({ reduction: 2400, action: "cancel" });
      expect(after.party[0]!.revision).toBe(before.party[0]!.revision + 1);
      expect(after.bill[0]!.revision).toBe(before.bill[0]!.revision + 1);
      expect(
        await inTx(venue, (tx) =>
          applyAdjustment(
            tx,
            venue.cfg,
            { ...args, admission: testTradingAdmission() },
            venue.venueLocale,
          ),
        ),
      ).toMatchObject({ revision: after.bill[0]!.revision });
      expect(await snapshot(order)).toEqual(after);
    },
  );

  it("keeps all served portions beside an earlier charged cancellation", async () => {
    const order = await fixture(4, 1, 3);
    const args = await ask(order, "2");
    const before = await snapshot(order);
    await expect(
      inTx(venue, (tx) =>
        applyAdjustment(
          tx,
          venue.cfg,
          { ...args, admission: testTradingAdmission() },
          venue.venueLocale,
        ),
      ),
    ).rejects.toMatchObject({ code: "ticket.already_served" });
    expect(await snapshot(order)).toEqual(before);
  });

  it.each(["fire", "hold"] as const)(
    "removes all remaining %s kitchen work without deleting the cancelled charge or inventing serving",
    async (release) => {
      await inTx(venue, (tx) => setStationPrinting(tx, { printHeldWork: true }));
      const order = await fixture(3, 2, 0, release);
      const before = await snapshot(order);
      const args = await ask(order, "1");
      const completion = "2026-10-17T12:00:00.000Z";
      vi.useFakeTimers({ toFake: ["Date"] });
      vi.setSystemTime(new Date(completion));
      onTestFinished(() => {
        vi.useRealTimers();
      });
      await inTx(venue, (tx) =>
        applyAdjustment(
          tx,
          venue.cfg,
          { ...args, admission: testTradingAdmission() },
          venue.venueLocale,
        ),
      );
      const after = await snapshot(order);
      expect(
        after.lines.map(({ id, quantity, servedQuantity, servedAt, lineTotal }) => ({
          id,
          quantity,
          servedQuantity,
          servedAt,
          lineTotal,
        })),
      ).toEqual([
        {
          id: order.parent.id,
          quantity: 2000,
          servedQuantity: 0,
          servedAt: null,
          lineTotal: 1800,
        },
        { id: order.extra.id, quantity: 4000, servedQuantity: 0, servedAt: null, lineTotal: 600 },
      ]);
      expect(after.tickets).toEqual([]);
      expect(after.cancellations).toEqual([
        { ...before.cancellations[0], cancelledAt: completion },
      ]);
      expect(after.notices).toEqual([expect.objectContaining({ kind: "void", quantity: "1.000" })]);
      const newJobs = after.jobs.filter((job) => !before.jobs.some((old) => old.id === job.id));
      expect(newJobs).toHaveLength(1);
      const printed = printedLines(newJobs[0]!.payload).join("\n");
      expect(printed).toContain(
        `*** ${kitchenTicketWords("es-ES")[release === "hold" ? "holdCancelled" : "void"]} ***`,
      );
      expect(printed).toContain("PIZZA");
      await expect(
        inTx(venue, async (tx) =>
          applyAdjustment(
            tx,
            venue.cfg,
            {
              admission: testTradingAdmission(),
              ...args,
              submissionId: randomUUID(),
              expectedRevision: after.bill[0]!.revision,
            },
            venue.venueLocale,
          ),
        ),
      ).rejects.toMatchObject({ code: "adjustment.quantity_invalid" });
      expect(await snapshot(order)).toEqual(after);
    },
  );

  it("keeps the ordinary un-cancelled dish's proportional tickets and serving", async () => {
    const order = await fixture(4, 0, 2);
    const args = await ask(order, "2");
    await inTx(venue, (tx) =>
      applyAdjustment(
        tx,
        venue.cfg,
        { ...args, admission: testTradingAdmission() },
        venue.venueLocale,
      ),
    );
    const after = await snapshot(order);
    expect(after.cancellations).toEqual([]);
    expect(after.lines.map((line) => line.servedQuantity)).toEqual([2000, 4000]);
    expect(after.lines.every((line) => line.servedAt !== null)).toBe(true);
    expect(after.tickets.map((ticket) => ticket.quantity).sort((a, b) => a! - b!)).toEqual([
      2000, 4000,
    ]);
  });

  it.each([
    {
      served: 0,
      servedAt: null,
      dueAt: "2026-10-17T12:10:00.000Z",
      completedAt: "2026-10-17T12:00:00.000Z",
    },
    { served: 1, servedAt: AT, dueAt: "2026-10-17T10:10:00.000Z", completedAt: AT },
    {
      served: 1,
      servedAt: "2026-10-17T11:00:00.000Z",
      dueAt: "2026-10-17T11:10:00.000Z",
      completedAt: "2026-10-17T11:00:00.000Z",
    },
  ])(
    "dates the next course from service completion with $served already served at $servedAt",
    async ({ served, servedAt, dueAt, completedAt }) => {
      const order = await fixture(3, 2, served);
      const held = await inTx(venue, async (tx) => {
        if (servedAt !== null)
          await tx
            .update(workingOrderLines)
            .set({ servedAt })
            .where(eq(workingOrderLines.id, order.parent.id));
        await setCourseWarningMinutes(tx, 10);
        return placeGroups(tx, venue.cfg, order.partyId, {
          operatorId: venue.staffId,
          billId: order.billId,
          groups: [
            { release: "hold", lines: [{ menuItemId: venue.item("Salad"), quantity: "1" }] },
          ],
        });
      });
      const args = await ask(order, "1");
      vi.useFakeTimers({ toFake: ["Date"] });
      vi.setSystemTime(new Date("2026-10-17T12:00:00.000Z"));
      try {
        const cut = inTx(venue, (tx) =>
          applyAdjustment(
            tx,
            venue.cfg,
            { ...args, admission: testTradingAdmission() },
            venue.venueLocale,
          ),
        );
        if (served) await expect(cut).rejects.toMatchObject({ code: "ticket.already_served" });
        else await cut;
        const expected = { groupId: held.groups[0]!.id, dueAt };
        expect((await inTx(venue, (tx) => readCurrentOrders(tx, order.partyId))).reminder).toEqual(
          expected,
        );
        expect(
          (await inTx(venue, (tx) => readReleaseReminders(tx, [order.partyId]))).get(order.partyId),
        ).toEqual(expected);
        const after = await snapshot(order);
        expect(after.lines.slice(0, 2).map((line) => [line.servedQuantity, line.servedAt])).toEqual(
          [
            [served * 1000, servedAt],
            [served * 2000, served ? AT : null],
          ],
        );
        expect(after.cancellations).toEqual([
          {
            lineId: order.parent.id,
            quantity: 2000,
            cancelledAt: served ? AT : completedAt,
            wasStarted: true,
            actorId: venue.staffId,
            byClose: false,
          },
        ]);
      } finally {
        vi.useRealTimers();
      }
    },
  );
});
