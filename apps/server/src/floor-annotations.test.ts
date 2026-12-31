import { bookingRoom } from "./booking-room.js";
import { bookingSlot, seedBooking } from "@waitron/bookings/testing/booking-slot.js";
import { seedPerson } from "@waitron/db/testing/seed.js";
import { createZone } from "./testing/service-zone.js";
import { randomUUID } from "node:crypto";
import { beforeAll, describe, expect, it } from "vitest";
import { DEFAULT_TIME_ZONE, withTransaction } from "@waitron/db";
import type { Database, Transaction } from "@waitron/db";
import { manifestSets, migrationOptionsFor } from "@waitron/migrations";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import { seedNode, seedVenue } from "@waitron/db/testing/seed.js";
import { nodeId as brandNodeId } from "@waitron/shared";
import type { TradingContext } from "./trading-context.js";

import { createTable } from "./testing/live-table.js";
import { listTablesWithState } from "./working-order-table-state.js";
import { ALL_MODULES, enabledFloorAnnotators } from "./modules.js";
import "./errors.js";

// The seam between core's read-model and a module's floor annotator: a module cannot import
// apps/server, so it can only be pinned here. The per-table annotator cases live in
// `@waitron/bookings`'s `floor.test.ts`.
const suite = useVenueDb({
  migrations: migrationOptionsFor(manifestSets(), null),
  timeoutMs: 60_000,
});
let db: Database;
beforeAll(() => {
  db = suite.db;
});

const LOCALE = "es-ES";

async function setupVenue(): Promise<TradingContext> {
  await seedVenue(db, {
    name: "Counter",
    invoiceLocales: [LOCALE],
    timeZone: DEFAULT_TIME_ZONE,
  });
  const nodeId = await seedNode(db);
  return {
    nodeId: brandNodeId(nodeId),
    locale: LOCALE,
    simplifiedInvoiceLimit: null,
  };
}

function asApp<T>(fn: (tx: Transaction) => Promise<T>): Promise<T> {
  return withTransaction(db, async (tx) => {
    return fn(tx);
  });
}

async function insertBooking(
  tableId: string,
  time: string,
  status: "booked" | "requested" = "booked",
): Promise<void> {
  await asApp(async (tx) =>
    seedBooking(tx, {
      tableId,
      ...(await bookingSlot(tx, "2026-09-15", time, bookingRoom)),
      partySize: 2,
      contactName: "Ann",
      createdBy: await seedPerson(tx, { displayName: randomUUID() }),
      status,
    }),
  );
}

// 2026-09-15T10:00:00Z → Madrid (CEST) 12:00 on 2026-09-15, so a 14:00 booking is imminent today.
const MADRID_NOON = new Date("2026-09-15T10:00:00Z");

describe("listTablesWithState — floor-annotator merge", () => {
  it.each(["booked", "requested"] as const)(
    "surfaces a table's imminent %s party",
    async (status) => {
      await setupVenue();
      const { id: tableId } = await asApp(async (tx) =>
        createTable(tx, {
          label: "7",
          zoneId: (await createZone(tx, { name: "Tables" })).id,
        }),
      );
      await insertBooking(tableId, "14:00", status);

      // The REAL enabled-set annotators (bookings among them) — the exact assembly boot passes.
      const annotators = enabledFloorAnnotators(ALL_MODULES);
      const row = (await asApp((tx) => listTablesWithState(tx, annotators, MADRID_NOON))).find(
        (t) => t.id === tableId,
      )!;
      expect(row.nextReservation).toEqual({ time: "14:00" });
    },
  );

  it("returns nextReservation null with NO annotators, even for a table with a booked row (deletion proof)", async () => {
    // A descriptor whose `floorAnnotations` seat is OMITTED: the badge flows ONLY through the seat, so
    // the booked row never reaches the floor.
    await setupVenue();
    const { id: tableId } = await asApp(async (tx) =>
      createTable(tx, {
        label: "8",
        zoneId: (await createZone(tx, { name: "Tables" })).id,
      }),
    );
    await insertBooking(tableId, "14:00");

    const withoutSeat = ALL_MODULES.map((m) => ({ ...m, floorAnnotations: undefined }));
    const annotators = enabledFloorAnnotators(withoutSeat);
    expect(annotators).toHaveLength(0);

    const row = (await asApp((tx) => listTablesWithState(tx, annotators, MADRID_NOON))).find(
      (t) => t.id === tableId,
    )!;
    expect(row.nextReservation).toBeNull();
  });
});
