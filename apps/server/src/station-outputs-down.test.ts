import { configureDemoPrinter } from "./demo-printer.js";
import { devicePrinterNoticeSources } from "./box-staff-notices.js";
import {
  seedActivityActor,
  seedDeviceProfiles,
  attachStationPrinterForTest,
} from "@waitron/db/testing/seed.js";
import { randomUUID } from "node:crypto";
import { and, eq, sql, inArray } from "drizzle-orm";
import { describe, expect, it, vi } from "vitest";
import { Hono } from "hono";
import { AppError } from "@waitron/shared";
import { hashDeviceToken } from "@waitron/identity";
import { DEVICE_COOKIE, requireDevice, requireDeviceProof } from "./device-session.js";
import { mountDeviceApi } from "./device-api.js";
import { createPairingMode } from "./pairing-mode.js";
import {
  deviceProfiles,
  devices,
  kitchenStations,
  kitchenPrintJobs,
  kitchenPrintJobLines,
  printJobs,
  printers,
  ticketItems,
  workingOrderLines,
  withTransaction,
} from "@waitron/db";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import { manifestSets, migrationOptionsFor } from "@waitron/migrations";
import { createStation } from "./kitchen.js";
import { closeStationForToday } from "@waitron/venue-service";
import { withStationDishes } from "./station-closing.js";
import {
  stationsWithoutOutput,
  stationPrintersDown,
  passScreensDark,
  stationPrintersDownQuery,
  stationScreensDark,
  stationsWithWaitingDishes,
  waitingDishesQuery,
} from "./station-outputs-down.js";
import { setupVenue } from "./testing/venue-fixtures.js";
import { kitchenScreenDevice, profile } from "./testing/kitchen-screen-device.js";
import { waitingDish } from "./testing/waiting-dish.js";
import { moveDishesToStation } from "./testing/order-writer-fixture.js";
import { offerProducts } from "./testing/zone-offers.js";
import { passScreenAlertSource, stationOutputAlertSource } from "./alert-sources.js";
import { VENUE_SERVICE } from "./modules.js";

const suite = useVenueDb({
  migrations: migrationOptionsFor(manifestSets(), null),
  timeoutMs: 60_000,
});
const at = new Date("2026-10-02T18:06:00.000Z");

async function setup() {
  const venue = await setupVenue(suite.db);
  const grill = venue.defaultStationId;
  const bar = await withTransaction(suite.db, (tx) =>
    createStation(tx, { name: "Bar", isDefault: false }),
  );
  const printer = async (stationId: string, name: string) => {
    const [p] = await suite.db
      .insert(printers)
      .values({
        name,
        transport: "cloud_poll",
        pollId: randomUUID(),
      })
      .returning({ id: printers.id });
    await attachStationPrinterForTest(suite.db, stationId, p!.id);
    return p!.id;
  };
  return { venue, grill, bar: bar.id, printer };
}

/** A device row, given a station screen on `stationId` offered on its profile. */
async function stationScreenDevice(values: typeof devices.$inferInsert & { stationId: string }) {
  const { stationId, ...row } = values;
  return kitchenScreenDevice(suite.db, row, {
    kind: "station",
    stationIds: [stationId],
    zoneIds: null,
  });
}

async function controllingProfile(): Promise<string> {
  const [row] = await seedDeviceProfiles(suite.db, {
    name: randomUUID(),
    formFactor: "kds",
    capabilities: ["prepare-orders"],
  });
  return row!.id;
}

/** The dark-screen alerts' keys, every station open and the grill the default. */
async function darkScreenAlertKeys(f: Awaited<ReturnType<typeof setup>>): Promise<string[]> {
  const source = stationOutputAlertSource({
    stationStates: async () =>
      new Map([
        [f.grill, { open: true, isDefault: true, active: true, name: "Cocina" }],
        [f.bar, { open: true, isDefault: false, active: true, name: "Bar" }],
      ]),
  });
  return (await withTransaction(suite.db, (tx) => source.read({ tx, now: at })))
    .map((alert) => alert.key)
    .filter((key) => key.startsWith("station.screens_dark:"));
}

async function job(printerId: string, values: Partial<typeof printJobs.$inferInsert> = {}) {
  const [row] = await suite.db
    .insert(printJobs)
    .values({
      printerId,
      payload: Uint8Array.of(1),
      createdAt: "2026-10-02T18:00:00.000Z",
      status: "failed",
      attempts: 5,
      ...values,
    })
    .returning({ id: printJobs.id });
  return row!.id;
}

function waitingItem(
  venue: Awaited<ReturnType<typeof setup>>["venue"],
  stationId: string,
  firedAt: string,
) {
  return waitingDish(suite.db, venue, stationId, firedAt, at);
}

describe("station output status", () => {
  it("uses the printer pull and recent waiting-dish indexes in its SQL plans", async () => {
    const f = await setup();
    const plans = await withTransaction(suite.db, async (tx) => {
      const printer = stationPrintersDownQuery(tx, at, [f.grill]);
      const waiting = waitingDishesQuery(tx, at, [f.grill]);
      expect(printer.toSQL().sql).toContain("print_jobs");
      expect(waiting.toSQL().sql).toContain("ticket_items");
      const p = await tx.execute<{ detail: string }>(sql`explain query plan ${printer.getSQL()}`);
      const w = await tx.execute<{ detail: string }>(sql`explain query plan ${waiting.getSQL()}`);
      return { printer: p.rows.map((r) => r.detail), waiting: w.rows.map((r) => r.detail) };
    });
    expect(
      plans.printer.some((s) => s.includes("SEARCH print_jobs USING INDEX print_jobs_pull_idx")),
    ).toBe(true);
    expect(
      plans.printer.some(
        (s) =>
          s.includes("SEARCH trouble_later_printed USING INDEX print_jobs_pull_idx") &&
          s.includes("rowid>?"),
      ),
    ).toBe(true);
    expect(plans.waiting.some((s) => s.includes("ticket_items_waiting_idx"))).toBe(true);
  });

  it("keeps a printer down through a drawer pulse, then clears it after a document prints", async () => {
    const f = await setup();
    const p = await f.printer(f.grill, "Epson");
    await job(p);
    await job(p, {
      kind: "drawer",
      status: "done",
      createdAt: "2026-10-02T18:05:00.000Z",
    });
    const down = await withTransaction(suite.db, (tx) => stationPrintersDown(tx, at));
    expect(down).toEqual([
      {
        stationId: f.grill,
        stationName: "Cocina",
        printerId: p,
        printerName: "Epson",
        since: "2026-10-02T18:00:00.000Z",
      },
    ]);
    await job(p, { status: "done", createdAt: "2026-10-02T18:05:01.000Z" });
    expect(await withTransaction(suite.db, (tx) => stationPrintersDown(tx, at))).toEqual([]);
  });

  it("scopes printer trouble to the requested station", async () => {
    const f = await setup();
    const one = await f.printer(f.grill, "Grill printer");
    const two = await f.printer(f.bar, "Bar printer");
    await job(one);
    await job(two);
    expect(
      await withTransaction(suite.db, (tx) => stationPrintersDown(tx, at, [f.grill])),
    ).toMatchObject([{ printerId: one }]);
  });

  it("keeps a given-up ticket down overnight and ignores a young queued ticket", async () => {
    const f = await setup();
    const p = await f.printer(f.grill, "Epson");
    await job(p, {
      status: "queued",
      attempts: 0,
      createdAt: "2026-10-02T18:05:00.000Z",
    });
    expect(await withTransaction(suite.db, (tx) => stationPrintersDown(tx, at))).toEqual([]);
    await job(p);
    expect(
      await withTransaction(suite.db, (tx) =>
        stationPrintersDown(tx, new Date("2026-10-03T04:00:00Z")),
      ),
    ).toHaveLength(1);
    await suite.db.update(printers).set({ active: false }).where(eq(printers.id, p));
    expect(
      await withTransaction(suite.db, (tx) =>
        stationPrintersDown(tx, new Date("2026-10-03T04:00:00Z")),
      ),
    ).toEqual([]);
  });

  it("reports a dark screen only with recently fired work still waiting, including at a closed station", async () => {
    const f = await setup();
    const [profile] = await seedDeviceProfiles(suite.db, {
      name: "KDS test",
      formFactor: "kds",
      capabilities: ["prepare-orders"],
    });
    await stationScreenDevice({
      stationId: f.bar,
      deviceProfileId: profile!.id,
      label: "Screen",
      tokenHash: "hash",
      lastSeenAt: "2026-10-02T18:00:00.000Z",
    });
    const orderId = await waitingItem(f.venue, f.bar, "2026-10-02T17:50:00.000Z");
    expect(
      await withTransaction(suite.db, (tx) =>
        stationScreensDark(tx, new Date("2026-10-02T18:02:00Z")),
      ),
    ).toEqual([]);
    await suite.db
      .update(kitchenStations)
      .set({ closedOnDay: "2026-10-02" })
      .where(eq(kitchenStations.id, f.bar));
    expect(
      (await withTransaction(suite.db, (tx) => VENUE_SERVICE.stationStates(tx, at))).get(f.bar)
        ?.open,
    ).toBe(false);
    expect(await withTransaction(suite.db, (tx) => stationScreensDark(tx, at))).toEqual([
      { stationId: f.bar, stationName: "Bar", lastSeenAt: "2026-10-02T18:00:00.000Z" },
    ]);
    expect([
      ...(await withTransaction(suite.db, (tx) =>
        stationsWithWaitingDishes(tx, at, [f.bar, f.grill]),
      )),
    ]).toEqual([f.bar]);
    await suite.db
      .update(ticketItems)
      .set({ state: "ready" })
      .where(
        inArray(
          ticketItems.workingOrderLineId,
          sql`(select id from working_order_lines where working_order_id = ${orderId})`,
        ),
      );
    expect(await withTransaction(suite.db, (tx) => stationScreensDark(tx, at))).toEqual([]);
  });

  describe("paper delivery", () => {
    async function paperFixture(useBar = false) {
      const f = await setup();
      const station = useBar ? f.bar : f.grill;
      const printerId = await f.printer(station, "Kitchen printer");
      const firedAt = "2026-10-02T17:50:00.000Z";
      const orderId = await waitingItem(f.venue, station, firedAt);
      const [line] = await suite.db
        .select({ id: workingOrderLines.id })
        .from(workingOrderLines)
        .where(eq(workingOrderLines.workingOrderId, orderId));
      const screenId = await stationScreenDevice({
        stationId: station,
        deviceProfileId: await profile(suite.db, "kds"),
        label: "Dark kitchen",
        tokenHash: "hash",
        lastSeenAt: "2026-10-02T18:00:00.000Z",
      });
      const paper = async (
        values: Partial<typeof printJobs.$inferInsert> = {},
        stationId = station,
      ) => {
        const id = await job(printerId, { status: "done", createdAt: firedAt, ...values });
        await suite.db.insert(kitchenPrintJobs).values({
          printJobId: id,
          workingOrderId: orderId,
          stationId,
          reprint: false,
        });
        await suite.db.insert(kitchenPrintJobLines).values({
          printJobId: id,
          workingOrderLineId: line!.id,
        });
        return id;
      };
      return { ...f, printerId, firedAt, orderId, lineId: line!.id, screenId, paper };
    }

    it.each(["printed", "resent"])(
      "keeps a %s ticket quiet after both outputs are removed",
      async (mode) => {
        const f = await paperFixture();
        await suite.db.update(devices).set({ active: false }).where(eq(devices.id, f.screenId));
        await suite.db.update(printers).set({ active: false }).where(eq(printers.id, f.printerId));
        expect(await missingOutputs()).toHaveLength(1);
        const id = await f.paper({ status: mode === "printed" ? "done" : "failed" });
        if (mode === "resent")
          await job(await f.printer(f.bar, "Alternate"), { status: "done", resendOf: id });
        expect(await missingOutputs()).toEqual([]);
      },
    );

    it("clears a dark-screen alert after same-millisecond linked paper prints, keeping waiting work", async () => {
      const f = await paperFixture();
      expect(await darkScreenAlertKeys(f)).toEqual([`station.screens_dark:${f.grill}`]);
      await f.paper();
      expect(await darkScreenAlertKeys(f)).toEqual([]);
      expect(
        await withTransaction(suite.db, (tx) => stationsWithWaitingDishes(tx, at, [f.grill])),
      ).toEqual(new Set([f.grill]));
    });

    it("keeps unprinted linked jobs dark until a staff resend completes on another printer", async () => {
      const f = await paperFixture();
      const id = await f.paper({ status: "queued" });
      for (const status of ["queued", "printing", "failed"] as const) {
        await suite.db.update(printJobs).set({ status }).where(eq(printJobs.id, id));
        expect(await darkScreenAlertKeys(f)).toEqual([`station.screens_dark:${f.grill}`]);
      }
      const alternate = await f.printer(f.bar, "Alternate printer");
      await job(alternate, { status: "done", resendOf: id });
      expect(await darkScreenAlertKeys(f)).toEqual([]);
    });

    it("keeps warning for an unprinted neighbour beside a printed dish", async () => {
      const f = await paperFixture();
      await f.paper();
      await waitingItem(f.venue, f.grill, f.firedAt);
      expect(await darkScreenAlertKeys(f)).toEqual([`station.screens_dark:${f.grill}`]);
    });

    it("warns after a dish returns to its station when only its old ticket printed", async () => {
      const f = await paperFixture();
      await f.paper();
      for (const [stationId, time] of [
        [f.bar, "17:51"],
        [f.grill, "17:52"],
      ] as const) {
        vi.useFakeTimers({ toFake: ["Date"], now: new Date(`2026-10-02T${time}:00.000Z`) });
        try {
          await withTransaction(suite.db, (tx) =>
            moveDishesToStation(
              tx,
              f.venue.cfg,
              f.orderId,
              { submissionId: randomUUID(), lineIds: [f.lineId], stationId },
              { deviceId: f.screenId, personId: null },
            ),
          );
        } finally {
          vi.useRealTimers();
        }
      }
      const failed = await suite.db
        .update(printJobs)
        .set({ status: "failed" })
        .where(
          and(
            eq(printJobs.printerId, f.printerId),
            eq(printJobs.createdAt, "2026-10-02T17:52:00.000Z"),
          ),
        )
        .returning({ id: printJobs.id });
      expect(failed).toHaveLength(1);
      expect(await darkScreenAlertKeys(f)).toEqual([`station.screens_dark:${f.grill}`]);
      await suite.db
        .update(printJobs)
        .set({ status: "done" })
        .where(eq(printJobs.id, failed[0]!.id));
      expect(await darkScreenAlertKeys(f)).toEqual([]);
    });

    it("keeps completed paper valid when a station closes with its dishes left in place", async () => {
      const f = await paperFixture(true);
      await f.paper();
      vi.useFakeTimers({ toFake: ["Date"], now: new Date("2026-10-02T17:55:00.000Z") });
      try {
        await withTransaction(suite.db, (tx) =>
          withStationDishes(
            tx,
            f.venue.cfg,
            f.bar,
            undefined,
            "leave",
            async (time) => {
              await closeStationForToday(tx, f.bar, f.grill, time, await seedActivityActor(tx));
            },
            { deviceId: f.screenId, personId: null },
          ),
        );
      } finally {
        vi.useRealTimers();
      }
      expect(await darkScreenAlertKeys(f)).toEqual([]);
    });

    it("does not count a completed line link for another station", async () => {
      const f = await paperFixture();
      await f.paper({}, f.bar);
      expect(await darkScreenAlertKeys(f)).toEqual([`station.screens_dark:${f.grill}`]);
    });

    it("does not count older linked paper but clears after a new linked document completes", async () => {
      const f = await paperFixture();
      await f.paper({ createdAt: "2026-10-02T17:49:59.999Z" });
      expect(await darkScreenAlertKeys(f)).toEqual([`station.screens_dark:${f.grill}`]);
      await f.paper({ createdAt: "2026-10-02T17:51:00.000Z" });
      expect(await darkScreenAlertKeys(f)).toEqual([]);
    });
  });

  it("does not call a station with no screen dark, and a second live screen clears a dark one", async () => {
    const f = await setup();
    await waitingItem(f.venue, f.grill, "2026-10-02T17:50:00.000Z");
    expect(await withTransaction(suite.db, (tx) => stationScreensDark(tx, at))).toEqual([]);
    const [profile] = await seedDeviceProfiles(suite.db, {
      name: "KDS test",
      formFactor: "kds",
      capabilities: ["prepare-orders"],
    });
    await stationScreenDevice({
      stationId: f.grill,
      deviceProfileId: profile!.id,
      label: "Never seen",
      tokenHash: "hash",
    });
    expect(await withTransaction(suite.db, (tx) => stationScreensDark(tx, at))).toEqual([
      { stationId: f.grill, stationName: "Cocina", lastSeenAt: null },
    ]);
    await stationScreenDevice({
      stationId: f.grill,
      deviceProfileId: profile!.id,
      label: "Live",
      tokenHash: "hash",
      lastSeenAt: "2026-10-02T18:05:00.000Z",
    });
    expect(await withTransaction(suite.db, (tx) => stationScreensDark(tx, at))).toEqual([]);
  });

  it("does not count a pass screen on Grill as Grill's own screen", async () => {
    const f = await setup();
    await waitingItem(f.venue, f.grill, "2026-10-02T17:50:00.000Z");
    const [profile] = await seedDeviceProfiles(suite.db, {
      name: "KDS",
      formFactor: "kds",
      capabilities: [],
    });
    const pass = await kitchenScreenDevice(
      suite.db,
      {
        deviceProfileId: profile!.id,
        label: "Dark pass",
        tokenHash: "hash",
        lastSeenAt: "2026-10-02T17:55:00.000Z",
      },
      { kind: "pass", stationIds: [f.grill], zoneIds: null },
    );
    expect(await withTransaction(suite.db, (tx) => stationScreensDark(tx, at))).toEqual([]);
    const [stationProfile] = await seedDeviceProfiles(suite.db, {
      name: "Station screen",
      formFactor: "kds",
      capabilities: ["prepare-orders"],
    });
    await stationScreenDevice({
      stationId: f.grill,
      deviceProfileId: stationProfile!.id,
      label: "Dark Grill",
      tokenHash: "hash",
      lastSeenAt: "2026-10-02T17:55:00.000Z",
    });
    await suite.db
      .update(devices)
      .set({ lastSeenAt: "2026-10-02T18:05:00.000Z" })
      .where(eq(devices.id, pass));
    expect(await withTransaction(suite.db, (tx) => stationScreensDark(tx, at))).toEqual([
      { stationId: f.grill, stationName: "Cocina", lastSeenAt: "2026-10-02T17:55:00.000Z" },
    ]);
  });

  it("ignores old waiting dishes and revoked screens", async () => {
    const f = await setup();
    await waitingItem(f.venue, f.grill, "2026-10-02T17:05:00.000Z");
    const [profile] = await seedDeviceProfiles(suite.db, {
      name: "KDS test",
      formFactor: "kds",
      capabilities: [],
    });
    await stationScreenDevice({
      stationId: f.grill,
      deviceProfileId: profile!.id,
      label: "Revoked",
      tokenHash: "hash",
      active: false,
      lastSeenAt: "2026-10-02T18:00:00.000Z",
    });
    expect(await withTransaction(suite.db, (tx) => stationsWithWaitingDishes(tx, at))).toEqual(
      new Set(),
    );
    expect(await withTransaction(suite.db, (tx) => stationScreensDark(tx, at))).toEqual([]);
  });

  it("keeps a dark screen listed while its untapped dish is part-served, and drops it once the dish is fully served", async () => {
    const f = await setup();
    const orderId = await waitingItem(f.venue, f.grill, "2026-10-02T17:50:00.000Z");
    await stationScreenDevice({
      stationId: f.grill,
      deviceProfileId: await controllingProfile(),
      label: "Dark",
      tokenHash: "hash",
      lastSeenAt: "2026-10-02T18:00:00.000Z",
    });
    await suite.db
      .update(workingOrderLines)
      .set({ servedQuantity: 500, servedAt: "2026-10-02T18:01:00.000Z" })
      .where(eq(workingOrderLines.workingOrderId, orderId));
    expect(await withTransaction(suite.db, (tx) => stationScreensDark(tx, at))).toEqual([
      { stationId: f.grill, stationName: "Cocina", lastSeenAt: "2026-10-02T18:00:00.000Z" },
    ]);
    await suite.db
      .update(workingOrderLines)
      .set({ servedQuantity: 1000 })
      .where(eq(workingOrderLines.workingOrderId, orderId));
    const [item] = await suite.db
      .select({ state: ticketItems.state })
      .from(ticketItems)
      .innerJoin(workingOrderLines, eq(workingOrderLines.id, ticketItems.workingOrderLineId))
      .where(eq(workingOrderLines.workingOrderId, orderId));
    expect(item!.state).toBe("queued");
    expect(
      await withTransaction(suite.db, (tx) => stationsWithWaitingDishes(tx, at, [f.grill])),
    ).toEqual(new Set());
    expect(await withTransaction(suite.db, (tx) => stationScreensDark(tx, at))).toEqual([]);
  });

  it.each([
    ["a voided", sql`status = 'abandoned'`],
    ["a collected", sql`collected_at = '2026-10-02T18:01:00.000Z'`],
  ])("does not keep a dark screen listed for the untapped dish of %s order", async (_, change) => {
    const f = await setup();
    const orderId = await waitingItem(f.venue, f.grill, "2026-10-02T17:50:00.000Z");
    await stationScreenDevice({
      stationId: f.grill,
      deviceProfileId: await controllingProfile(),
      label: "Dark",
      tokenHash: "hash",
      lastSeenAt: "2026-10-02T18:00:00.000Z",
    });
    expect(await withTransaction(suite.db, (tx) => stationScreensDark(tx, at))).toEqual([
      { stationId: f.grill, stationName: "Cocina", lastSeenAt: "2026-10-02T18:00:00.000Z" },
    ]);
    await suite.db.execute(sql`update working_orders set ${change} where id = ${orderId}`);
    const [item] = await suite.db
      .select({ state: ticketItems.state })
      .from(ticketItems)
      .innerJoin(workingOrderLines, eq(workingOrderLines.id, ticketItems.workingOrderLineId))
      .where(eq(workingOrderLines.workingOrderId, orderId));
    expect(item!.state).toBe("queued");
    expect(
      await withTransaction(suite.db, (tx) => stationsWithWaitingDishes(tx, at, [f.grill])),
    ).toEqual(new Set());
    expect(await withTransaction(suite.db, (tx) => stationScreensDark(tx, at))).toEqual([]);
  });

  it("alerts a closed station with waiting dishes about both its printer and dark screens", async () => {
    const f = await setup();
    const p = await f.printer(f.bar, "Bar printer");
    await job(p);
    await waitingItem(f.venue, f.bar, "2026-10-02T17:50:00.000Z");
    const [profile] = await seedDeviceProfiles(suite.db, {
      name: "KDS test",
      formFactor: "kds",
      capabilities: [],
    });
    await stationScreenDevice({
      stationId: f.bar,
      deviceProfileId: profile!.id,
      label: "Dark",
      tokenHash: "hash",
      lastSeenAt: "2026-10-02T18:00:00.000Z",
    });
    const source = stationOutputAlertSource({
      stationStates: async () =>
        new Map([[f.bar, { open: false, isDefault: false, active: true, name: "Bar" }]]),
    });
    const alerts = await withTransaction(suite.db, (tx) => source.read({ tx, now: at }));
    expect(alerts).toMatchObject([
      {
        key: `station.printer_down:${f.bar}:${p}`,
        code: "station.printer_down",
        severity: "error",
        screen: "prep-stations",
      },
      {
        key: `station.screens_dark:${f.bar}`,
        code: "station.screens_dark",
        severity: "warning",
        screen: "prep-stations",
      },
    ]);
  });

  it("alerts an open default station whose never-seen screen is dark", async () => {
    const f = await setup();
    await waitingItem(f.venue, f.grill, "2026-10-02T17:50:00.000Z");
    const [profile] = await seedDeviceProfiles(suite.db, {
      name: "KDS test",
      formFactor: "kds",
      capabilities: [],
    });
    await stationScreenDevice({
      stationId: f.grill,
      deviceProfileId: profile!.id,
      label: "Never seen",
      tokenHash: "hash",
    });
    const source = stationOutputAlertSource({
      stationStates: async () =>
        new Map([[f.grill, { open: true, isDefault: true, active: true, name: "Cocina" }]]),
    });
    expect(await withTransaction(suite.db, (tx) => source.read({ tx, now: at }))).toEqual([
      {
        key: `station.screens_dark:${f.grill}`,
        code: "station.default_screens_dark",
        params: { station: "Cocina" },
        severity: "warning",
        since: at.toISOString(),
        screen: "prep-stations",
      },
    ]);
  });
  it("alerts a dark station screen for each of its stations", async () => {
    const f = await setup();
    await waitingItem(f.venue, f.grill, "2026-10-02T17:50:00.000Z");
    await waitingItem(f.venue, f.bar, "2026-10-02T17:50:00.000Z");
    await kitchenScreenDevice(
      suite.db,
      {
        deviceProfileId: await profile(suite.db, "kds"),
        label: "Dark line",
        tokenHash: "hash",
        lastSeenAt: "2026-10-02T17:55:00.000Z",
      },
      { kind: "station", stationIds: [f.grill, f.bar], zoneIds: null },
    );
    expect((await darkScreenAlertKeys(f)).sort()).toEqual(
      [`station.screens_dark:${f.grill}`, `station.screens_dark:${f.bar}`].sort(),
    );
  });

  it("Station settings alerts while the only screen is watching, then clears on Control", async () => {
    const f = await setup();
    await waitingItem(f.venue, f.grill, "2026-10-02T18:00:00.000Z");
    const [profile] = await seedDeviceProfiles(suite.db, {
      name: "Kitchen display",
      formFactor: "kds",
      capabilities: ["prepare-orders"],
    });
    const token = randomUUID();
    const id = await stationScreenDevice({
      stationId: f.grill,
      deviceProfileId: profile!.id,
      label: "Kitchen screen",
      tokenHash: hashDeviceToken(token),
    });
    const app = new Hono();
    mountDeviceApi(
      app,
      {
        db: suite.db,
        cfg: f.venue.cfg,
        secureCookies: false,
        pairingMode: createPairingMode(),
      },
      () => {},
    );
    const report = async (choice: string) => {
      const read = await app.request(`/api/device/station-screen?${choice}`, {
        headers: { cookie: `${DEVICE_COOKIE}=${id}.${token}` },
      });
      expect(read.status).toBe(200);
      return darkScreenAlertKeys(f);
    };

    expect(await report(`control=${f.grill}`)).toEqual([]);
    expect(await report(`control=&watch=${f.grill}`)).toEqual([`station.screens_dark:${f.grill}`]);
    expect(await report(`control=${f.grill}`)).toEqual([]);
    await suite.db
      .update(deviceProfiles)
      .set({ capabilities: [] })
      .where(eq(deviceProfiles.id, profile!.id));
    expect(await darkScreenAlertKeys(f)).toEqual([`station.screens_dark:${f.grill}`]);
  });

  describe("no screen is normal", () => {
    it("raises nothing in a venue with no kitchen display", async () => {
      const f = await setup();
      await waitingItem(f.venue, f.grill, "2026-10-02T17:50:00.000Z");
      await waitingItem(f.venue, f.bar, "2026-10-02T17:50:00.000Z");
      expect(await withTransaction(suite.db, (tx) => stationScreensDark(tx, at))).toEqual([]);
      expect(await darkScreenAlertKeys(f)).toEqual([]);
    });

    it("raises nothing when the only kitchen displays run pass screens and monitors, all silent", async () => {
      const f = await setup();
      await waitingItem(f.venue, f.grill, "2026-10-02T17:50:00.000Z");
      for (const kind of ["pass", "pass_monitor"] as const) {
        await kitchenScreenDevice(
          suite.db,
          {
            deviceProfileId: await profile(suite.db, "kds"),
            label: kind,
            tokenHash: "hash",
          },
          { kind, stationIds: null, zoneIds: null },
        );
      }
      expect(await withTransaction(suite.db, (tx) => stationScreensDark(tx, at))).toEqual([]);
      expect(await darkScreenAlertKeys(f)).toEqual([]);
    });

    it("raises nothing for a till whose station choice covers the station and which has been silent an hour", async () => {
      const f = await setup();
      await waitingItem(f.venue, f.grill, "2026-10-02T17:50:00.000Z");
      await kitchenScreenDevice(
        suite.db,
        {
          deviceProfileId: await profile(suite.db, "pos"),
          label: "Till",
          tokenHash: "hash",
          lastSeenAt: "2026-10-02T17:05:00.000Z",
        },
        { kind: "station", stationIds: [f.grill], zoneIds: null },
      );
      expect(await withTransaction(suite.db, (tx) => stationScreensDark(tx, at))).toEqual([]);
      expect(await darkScreenAlertKeys(f)).toEqual([]);
    });
  });
});

describe("passScreensDark", () => {
  const dark = "2026-10-02T18:02:00.000Z";

  async function passFixture() {
    const f = await setup();
    const counter = await withTransaction(suite.db, (tx) => offerProducts(tx));
    const tables = await withTransaction(suite.db, (tx) => offerProducts(tx, { zone: "tables" }));
    return { ...f, counterZone: counter.zoneId, tablesZone: tables.zoneId };
  }

  async function passDevice(
    f: Awaited<ReturnType<typeof passFixture>>,
    kind: "pass" | "pass_monitor",
    options: {
      lastSeenAt?: string | null;
      formFactor?: "kds" | "pos";
      zoneIds?: string[] | null;
      label?: string;
    } = {},
  ) {
    return kitchenScreenDevice(
      suite.db,
      {
        deviceProfileId: await profile(suite.db, options.formFactor ?? "kds"),
        label: options.label ?? kind,
        tokenHash: "hash",
        lastSeenAt: options.lastSeenAt === undefined ? dark : options.lastSeenAt,
      },
      { kind, stationIds: null, zoneIds: options.zoneIds ?? [f.counterZone] },
    );
  }

  const read = () => withTransaction(suite.db, (tx) => passScreensDark(tx, at));

  it("lists a pass screen unseen for four minutes with a dish waiting in its zone", async () => {
    const f = await passFixture();
    await waitingItem(f.venue, f.grill, "2026-10-02T17:50:00.000Z");
    const pass = await passDevice(f, "pass", { label: "Pass" });
    expect(await read()).toEqual([
      { deviceId: pass, deviceName: "Pass", kind: "pass", lastSeenAt: dark },
    ]);
  });

  it("does not list a pass screen seen two minutes ago", async () => {
    const f = await passFixture();
    await waitingItem(f.venue, f.grill, "2026-10-02T17:50:00.000Z");
    await passDevice(f, "pass", { lastSeenAt: "2026-10-02T18:04:00.000Z" });
    expect(await read()).toEqual([]);
  });

  it("lists a pass screen never seen", async () => {
    const f = await passFixture();
    await waitingItem(f.venue, f.grill, "2026-10-02T17:50:00.000Z");
    const pass = await passDevice(f, "pass", { lastSeenAt: null });
    expect(await read()).toEqual([
      { deviceId: pass, deviceName: "pass", kind: "pass", lastSeenAt: null },
    ]);
  });

  it("lists a pass monitor with kind pass_monitor", async () => {
    const f = await passFixture();
    await waitingItem(f.venue, f.grill, "2026-10-02T17:50:00.000Z");
    const monitor = await passDevice(f, "pass_monitor", { label: "Monitor" });
    expect(await read()).toEqual([
      { deviceId: monitor, deviceName: "Monitor", kind: "pass_monitor", lastSeenAt: dark },
    ]);
  });

  it("does not count a dish in another zone", async () => {
    const f = await passFixture();
    await waitingItem(f.venue, f.grill, "2026-10-02T17:50:00.000Z");
    await passDevice(f, "pass", { zoneIds: [f.tablesZone] });
    expect(await read()).toEqual([]);
  });

  it("does not count a dish fired over an hour ago", async () => {
    const f = await passFixture();
    await waitingItem(f.venue, f.grill, "2026-10-02T17:05:00.000Z");
    await passDevice(f, "pass");
    expect(await read()).toEqual([]);
  });

  it("does not count a held dish", async () => {
    const f = await passFixture();
    const orderId = await waitingItem(f.venue, f.grill, "2026-10-02T17:50:00.000Z");
    await suite.db
      .update(ticketItems)
      .set({ firedAt: null, requestedAt: null })
      .where(
        inArray(
          ticketItems.workingOrderLineId,
          sql`(select id from working_order_lines where working_order_id = ${orderId})`,
        ),
      );
    await passDevice(f, "pass");
    expect(await read()).toEqual([]);
  });

  it("does not count a dish made at the till", async () => {
    const f = await passFixture();
    const orderId = await waitingItem(f.venue, f.grill, "2026-10-02T17:50:00.000Z");
    await suite.db
      .update(ticketItems)
      .set({ madeHere: true })
      .where(
        inArray(
          ticketItems.workingOrderLineId,
          sql`(select id from working_order_lines where working_order_id = ${orderId})`,
        ),
      );
    await passDevice(f, "pass");
    expect(await read()).toEqual([]);
  });

  it.each([
    ["an abandoned", sql`status = 'abandoned'`],
    ["a collected", sql`collected_at = '2026-10-02T18:00:00.000Z'`],
  ])("does not count a dish of %s order", async (_, change) => {
    const f = await passFixture();
    const orderId = await waitingItem(f.venue, f.grill, "2026-10-02T17:50:00.000Z");
    await suite.db.execute(sql`update working_orders set ${change} where id = ${orderId}`);
    await passDevice(f, "pass");
    expect(await read()).toEqual([]);
  });

  it("A773 no dispatch state: a dark pass is listed while its waiting dish is unserved, and not once it is fully served", async () => {
    const f = await passFixture();
    const orderId = await waitingItem(f.venue, f.grill, "2026-10-02T17:50:00.000Z");
    const pass = await passDevice(f, "pass", { label: "Pass" });
    await passDevice(f, "pass", { label: "Other", lastSeenAt: at.toISOString() });
    expect((await read()).map((row) => row.deviceId)).toEqual([pass]);
    await suite.db.execute(
      sql`update working_order_lines set served_quantity = 1000, served_at = '2026-10-02T18:00:00.000Z' where working_order_id = ${orderId}`,
    );
    expect(await read()).toEqual([]);
  });

  it.each(["pass", "pass_monitor"] as const)(
    "A773 no dispatch state: a dark %s still has work after partial serving, until the last portion is served",
    async (kind) => {
      const f = await passFixture();
      const orderId = await waitingItem(f.venue, f.grill, "2026-10-02T17:50:00.000Z");
      const deviceId = await passDevice(f, kind);
      await suite.db
        .update(ticketItems)
        .set({ state: "ready" })
        .where(
          inArray(
            ticketItems.workingOrderLineId,
            sql`(select id from working_order_lines where working_order_id = ${orderId})`,
          ),
        );
      await suite.db
        .update(workingOrderLines)
        .set({ servedQuantity: 500, servedAt: "2026-10-02T18:00:00.000Z" })
        .where(eq(workingOrderLines.workingOrderId, orderId));
      expect(await read()).toEqual([{ deviceId, deviceName: kind, kind, lastSeenAt: dark }]);
      await suite.db
        .update(workingOrderLines)
        .set({ servedQuantity: 1000 })
        .where(eq(workingOrderLines.workingOrderId, orderId));
      expect(await read()).toEqual([]);
    },
  );

  it("never lists a till with a pass screen", async () => {
    const f = await passFixture();
    await waitingItem(f.venue, f.grill, "2026-10-02T17:50:00.000Z");
    await passDevice(f, "pass", { formFactor: "pos" });
    expect(await read()).toEqual([]);
  });

  it("does not list a switched-off device", async () => {
    const f = await passFixture();
    await waitingItem(f.venue, f.grill, "2026-10-02T17:50:00.000Z");
    const pass = await passDevice(f, "pass");
    await suite.db.update(devices).set({ active: false }).where(eq(devices.id, pass));
    expect(await read()).toEqual([]);
  });

  it("does not list a kitchen display running a station screen", async () => {
    const f = await passFixture();
    await waitingItem(f.venue, f.grill, "2026-10-02T17:50:00.000Z");
    await stationScreenDevice({
      stationId: f.grill,
      deviceProfileId: await profile(suite.db, "kds"),
      label: "Grill screen",
      tokenHash: "hash",
      lastSeenAt: dark,
    });
    expect(await read()).toEqual([]);
  });

  it("does not list a device switched to an unconfigured profile", async () => {
    const f = await passFixture();
    await waitingItem(f.venue, f.grill, "2026-10-02T17:50:00.000Z");
    const pass = await passDevice(f, "pass");
    const bare = await profile(suite.db, "kds");
    await suite.db.update(devices).set({ deviceProfileId: bare }).where(eq(devices.id, pass));
    expect(
      await withTransaction(suite.db, (tx) => VENUE_SERVICE.readDeviceKitchenScreens(tx, pass)),
    ).toEqual([]);
    expect(await read()).toEqual([]);
  });

  describe("passScreenAlertSource", () => {
    const alerts = () => {
      const source = passScreenAlertSource();
      return withTransaction(suite.db, (tx) => source.read({ tx, now: at }));
    };

    it("is a kitchen alert for venue.configure", async () => {
      await passFixture();
      const source = passScreenAlertSource();
      expect([source.area, source.permission]).toEqual(["kitchen", "venue.configure"]);
    });

    it("raises one warning for a dark pass screen with a dish waiting", async () => {
      const f = await passFixture();
      await waitingItem(f.venue, f.grill, "2026-10-02T17:50:00.000Z");
      const pass = await passDevice(f, "pass", { label: "Pass" });
      expect(await alerts()).toEqual([
        {
          key: `kitchen_screen.pass_dark:${pass}`,
          code: "kitchen_screen.pass_dark",
          params: { device: "Pass" },
          severity: "warning",
          since: dark,
          screen: "devices",
        },
      ]);
    });

    it("raises pass_monitor_dark for a monitor, since now when it was never seen", async () => {
      const f = await passFixture();
      await waitingItem(f.venue, f.grill, "2026-10-02T17:50:00.000Z");
      const monitor = await passDevice(f, "pass_monitor", { label: "Monitor", lastSeenAt: null });
      expect(await alerts()).toEqual([
        {
          key: `kitchen_screen.pass_dark:${monitor}`,
          code: "kitchen_screen.pass_monitor_dark",
          params: { device: "Monitor" },
          severity: "warning",
          since: at.toISOString(),
          screen: "devices",
        },
      ]);
    });
  });
});

it("A725 down printers and dark station screens use station and printer names", async () => {
  const f = await setup();
  await suite.db
    .update(kitchenStations)
    .set({ name: "Ásador" })
    .where(eq(kitchenStations.id, f.bar));
  const z = await f.printer(f.bar, "Zulu printer");
  const a = await f.printer(f.bar, "Alpha printer");
  const k = await f.printer(f.grill, "Kitchen printer");
  for (const id of [z, a, k]) await job(id);
  expect(
    (await stationPrintersDown(suite.db, at)).map(({ stationName, printerName }) => [
      stationName,
      printerName,
    ]),
  ).toEqual([
    ["Ásador", "Alpha printer"],
    ["Ásador", "Zulu printer"],
    ["Cocina", "Kitchen printer"],
  ]);
  const profileId = await profile(suite.db, "kds");
  for (const stationId of [f.grill, f.bar]) {
    await waitingItem(f.venue, stationId, "2026-10-02T17:50:00.000Z");
    await stationScreenDevice({
      label: randomUUID(),
      deviceProfileId: profileId,
      stationId,
      tokenHash: randomUUID(),
      lastSeenAt: null,
    });
  }
  expect((await stationScreensDark(suite.db, at)).map(({ stationName }) => stationName)).toEqual([
    "Ásador",
    "Cocina",
  ]);
});

it.each(["station", "pass", "pass_monitor"] as const)(
  "keeps an authenticated %s screen lit when its sighting cannot be saved, then detects silence",
  async (kind) => {
    const f = await setup();
    await waitingItem(f.venue, f.grill, "2026-10-02T17:50:00.000Z");
    const token = "live-screen-token";
    const id = await kitchenScreenDevice(
      suite.db,
      {
        deviceProfileId: await controllingProfile(),
        label: "Kitchen display",
        tokenHash: hashDeviceToken(token),
        lastSeenAt: "2026-10-02T18:00:00.000Z",
      },
      { kind, stationIds: [f.grill], zoneIds: null },
    );
    const dark = (now: Date) =>
      suite.db.withWriteLock(async () =>
        kind === "station" ? stationScreensDark(suite.db, now) : passScreensDark(suite.db, now),
      );
    expect(await dark(at)).toHaveLength(1);
    const app = new Hono();
    app.get("/seen", async (c) => {
      await requireDevice({ db: suite.db }, c);
      return c.text("ok");
    });
    if (kind === "station") {
      vi.useFakeTimers({ toFake: ["Date"] });
      vi.setSystemTime(at);
      try {
        app.get("/passive", async (c) => {
          await requireDeviceProof({ db: suite.db }, c, { passive: true });
          return c.text("ok");
        });
        expect(
          (await app.request("/passive", { headers: { cookie: `waitron_device=${id}.${token}` } }))
            .status,
        ).toBe(200);
        expect(await dark(at)).toHaveLength(1);
      } finally {
        vi.useRealTimers();
      }
    }
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(at);
    const refusing = vi
      .spyOn(suite.db, "withWriteLock")
      .mockRejectedValueOnce(new AppError("storage.disk_full", {}));
    try {
      expect(
        (await app.request("/seen", { headers: { cookie: `waitron_device=${id}.${token}` } }))
          .status,
      ).toBe(200);
    } finally {
      refusing.mockRestore();
      vi.useRealTimers();
    }
    expect(await dark(at)).toEqual([]);
    expect(await dark(new Date(at.getTime() + 180_001))).toMatchObject([
      { lastSeenAt: at.toISOString() },
    ]);
  },
);

it("warns once after Send without outputs for 24 hours, until a printer or station screen is assigned", async () => {
  const { venue, bar, printer } = await setup();
  const source = stationOutputAlertSource({ stationStates: async () => new Map() });
  const read = (hours = 0) =>
    withTransaction(suite.db, async (tx) =>
      (await source.read({ tx, now: new Date(at.getTime() + hours * 3600000) })).filter(
        (a) => a.code === "station.no_output",
      ),
    );
  expect(await read()).toEqual([]);
  await waitingDish(suite.db, venue, bar, at.toISOString(), at);
  const warning = [
    {
      key: `station.no_output:${bar}`,
      code: "station.no_output",
      params: { station: "Bar" },
      severity: "error",
      since: at.toISOString(),
      screen: "prep-stations",
    },
  ];
  expect(await read()).toEqual(warning);
  let now = at;
  const sources = devicePrinterNoticeSources({ now: () => now });
  const notice = (device: string) =>
    withTransaction(
      suite.db,
      (tx) =>
        sources(device)
          .find((s) => s.owner === "station-output")
          ?.source.read({ tx, reading: { instant: now, offsetMinutes: 0 } }) ?? Promise.resolve([]),
    );
  expect(await notice("one")).toEqual([
    {
      code: "station.no_output",
      key: `station.no_output:${bar}`,
      params: { station: "Bar" },
      severity: "warning",
    },
  ]);
  expect(await read(23)).toEqual(warning);
  expect(await read(25)).toEqual([]);
  const id = await printer(bar, "Hot");
  expect(await notice("two")).toHaveLength(1);
  now = new Date(at.getTime() + 10000);
  expect(await notice("two")).toEqual([]);
  expect(await read()).toEqual([]);
  await suite.db.update(printers).set({ active: false }).where(eq(printers.id, id));
  expect(await read()).toEqual(warning);
  await stationScreenDevice({
    stationId: bar,
    label: "Kitchen",
    tokenHash: randomUUID(),
    deviceProfileId: await controllingProfile(),
  });
  expect(await read()).toEqual([]);
});

function missingOutputs() {
  return withTransaction(suite.db, (tx) => stationsWithoutOutput(tx, at));
}

it("warns after going live with only a pass, even after collection, until a till has a Station view", async () => {
  const { venue, grill } = await setup();
  await configureDemoPrinter(suite.db, true);
  await configureDemoPrinter(suite.db, false);
  const order = await waitingItem(venue, grill, at.toISOString());
  await kitchenScreenDevice(
    suite.db,
    { label: "Pass", tokenHash: randomUUID(), deviceProfileId: await profile(suite.db, "kds") },
    { kind: "pass", stationIds: [grill], zoneIds: null },
  );
  expect(await missingOutputs()).toMatchObject([{ stationId: grill }]);
  await suite.db.execute(
    sql`update working_order_lines set served_quantity = 1000, served_at = ${at.toISOString()} where working_order_id = ${order}`,
  );
  await suite.db.execute(
    sql`update working_orders set collected_at = ${at.toISOString()} where id = ${order}`,
  );
  expect(await missingOutputs()).toMatchObject([{ stationId: grill }]);
  const till = await stationScreenDevice({
    stationId: grill,
    label: "Till",
    lastSeenAt: null,
    tokenHash: randomUUID(),
    deviceProfileId: await profile(suite.db, "pos"),
  });
  expect(await missingOutputs()).toMatchObject([{ stationId: grill }]);
  const seen = (hours: number) =>
    suite.db
      .update(devices)
      .set({ lastSeenAt: new Date(at.getTime() - hours * 3600000).toISOString() })
      .where(eq(devices.id, till));
  await seen(25);
  expect(await missingOutputs()).toMatchObject([{ stationId: grill }]);
  await seen(23);
  expect(await missingOutputs()).toEqual([]);
});

it.each([
  ["held", sql`fired_at = null, requested_at = null`],
  ["made here", sql`made_here = 1`],
  ["cancelled", sql`quantity = 0`],
])("ignores a dish that is %s", async (_, change) => {
  const { venue, bar } = await setup();
  await waitingItem(venue, bar, at.toISOString());
  expect(await missingOutputs()).toHaveLength(1);
  await suite.db.execute(sql`update ticket_items set ${change} where station_id = ${bar}`);
  expect(await missingOutputs()).toEqual([]);
});

it("clears the warning when the order is abandoned", async () => {
  const { venue, bar } = await setup();
  const id = await waitingItem(venue, bar, at.toISOString());
  expect(await missingOutputs()).toHaveLength(1);
  await suite.db.execute(sql`update working_orders set status='abandoned' where id = ${id}`);
  expect(await missingOutputs()).toEqual([]);
});

it("lists ready dishes by station name until the station is switched off", async () => {
  const { venue, bar, grill } = await setup();
  await suite.db.update(kitchenStations).set({ name: "bakery" }).where(eq(kitchenStations.id, bar));
  await suite.db
    .update(kitchenStations)
    .set({ name: "Grill" })
    .where(eq(kitchenStations.id, grill));
  await waitingItem(venue, bar, at.toISOString());
  await waitingItem(venue, grill, at.toISOString());
  await suite.db
    .update(ticketItems)
    .set({ state: "ready", readyAt: at.toISOString() })
    .where(eq(ticketItems.stationId, bar));
  expect((await missingOutputs()).map((s) => s.stationName)).toEqual(["bakery", "Grill"]);
  await suite.db.update(kitchenStations).set({ active: false }).where(eq(kitchenStations.id, bar));
  expect((await missingOutputs()).map((s) => s.stationName)).toEqual(["Grill"]);
});
