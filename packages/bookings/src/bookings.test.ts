import { bookingsOnDay, listBookings, readListedBooking } from "./booking-list.js";
import { bookingSlot, keptFor, paintDay, sittings } from "./testing/booking-slot.js";
import { seedPerson } from "@waitron/db/testing/seed.js";
import { bookingTableNames, decimal } from "@waitron/shared";
import { randomUUID } from "node:crypto";
import { inArray, sql, eq } from "drizzle-orm";
import { beforeAll, describe, expect, it } from "vitest";
import {
  departments,
  floorPlanSets,
  floorPlanTables,
  floorPlans,
  newId,
  nowIso,
  withTransaction,
  diningTables,
  floorZones,
  parties,
  workingOrders,
} from "@waitron/db";
import type { Database, Transaction } from "@waitron/db";
import type {
  BookingDocumentDelivery,
  CoreServices,
  CreditBookingAdvancesRequest,
} from "@waitron/module";
import type { BookingCloser } from "./bookings.js";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import { seedNode, seedVenue, seedZone } from "@waitron/db/testing/seed.js";
import { bookingTables, bookings } from "./schema/bookings.js";
import { BOOKINGS_TEST_MIGRATIONS } from "./testing/migrations.js";
import {
  fakeCore,
  createTestBooking as createBooking,
  updateTestBooking as updateBooking,
  UNPAID_CLOSER,
} from "./testing/fake-core.js";
import { BOOKINGS_TABLE_REMOVAL } from "./table-removal.js";
import {
  cancelBooking,
  completeBooking,
  getBooking,
  markNoShow,
  recordBookingAdvance,
  seatBooking,
} from "./bookings.js";
import { bookingAdvances } from "./schema/booking-advances.js";
import { readOnlineBookingSettings, saveOnlineBookingSettings } from "./online/settings.js";
import { createDepartment } from "@waitron/venue-service";
import "./errors.js";

const suite = useVenueDb({
  migrations: BOOKINGS_TEST_MIGRATIONS,
  timeoutMs: 60_000,
});

let db: Database;

/** Listing reads payments through core only for a booking that has one. */
const LISTING_CORE = fakeCore({ nodeId: "unused" }).bookingAdvances;

beforeAll(() => {
  db = suite.db;
});

interface Venue {
  createdBy: string;
}

/** Raw inserts supply the id and timestamp; the helper optionally gives the table a today row. */
async function insertDiningTable(label: string, active = true): Promise<string> {
  const zone = await seedZone(db, { name: label });
  const row = await db.execute<{ id: string }>(sql`
    insert into dining_tables (id, created_at, zone_id, label)
    values (${newId()}, ${nowIso()}, ${zone!.id}, ${label})
    returning id`);
  if (active)
    await db
      .update(diningTables)
      .set({ onFloor: true })
      .where(eq(diningTables.id, row.rows[0]!.id));
  return row.rows[0]!.id;
}

async function setupVenue(): Promise<Venue> {
  await seedVenue(db, {
    name: "Front counter",
    invoiceLocales: ["es-ES"],
  });
  await seedZone(db, { name: "Dining room" });
  return {
    createdBy: await seedPerson(db),
  };
}

async function makeTable(active = true): Promise<string> {
  return insertDiningTable("12", active);
}

function scoped<T>(fn: (tx: Transaction) => Promise<T>): Promise<T> {
  return withTransaction(db, async (tx) => {
    return fn(tx);
  });
}

/** Insert a booking directly at an arbitrary status, bypassing the lifecycle verbs. */
async function seedBooking(
  createdBy: string,
  status: (typeof bookings.$inferInsert)["status"],
): Promise<string> {
  return scoped(async (tx) => {
    const [row] = await tx
      .insert(bookings)
      .values({
        ...(await bookingSlot(tx, "2026-08-20", "20:00")),
        partySize: 2,
        contactName: "Fixture",
        createdBy,
        status,
      })
      .returning({ id: bookings.id });
    return row!.id;
  });
}

describe("createBooking + listBookings", () => {
  it("creates, lists-by-day ordered, rejects a bad party size, and walks the lifecycle", async () => {
    const { createdBy } = await setupVenue();

    const { id } = await scoped((tx) =>
      createBooking(tx, {
        bookingDate: "2026-08-20",
        bookingTime: "20:00",
        partySize: 4,
        contactName: "Taylor",
        createdBy,
      }),
    );
    await scoped((tx) =>
      createBooking(tx, {
        bookingDate: "2026-08-20",
        bookingTime: "13:30",
        partySize: 2,
        contactName: "Brown",
        createdBy,
      }),
    );

    // The seconds come from `storedTime` (`./bookings.ts`): the column is plain text.
    const listed = await scoped((tx) => listBookings(tx, { date: "2026-08-20" }, LISTING_CORE));
    expect(listed.map((b) => b.bookingTime)).toEqual(["13:30:00", "20:00:00"]);

    await expect(
      scoped((tx) =>
        createBooking(tx, {
          bookingDate: "2026-08-20",
          bookingTime: "20:00",
          partySize: 0,
          contactName: "X",
          createdBy,
        }),
      ),
    ).rejects.toMatchObject({ code: "booking.invalid" });

    await scoped((tx) => cancelBooking(tx, id, UNPAID_CLOSER));
    await expect(scoped((tx) => completeBooking(tx, id))).rejects.toMatchObject({
      code: "booking.invalid_transition",
    });
  });

  it("filters listBookings to the requested date only", async () => {
    const { createdBy } = await setupVenue();
    await scoped((tx) =>
      createBooking(tx, {
        bookingDate: "2026-08-20",
        bookingTime: "20:00",
        partySize: 2,
        contactName: "Today",
        createdBy,
      }),
    );
    await scoped((tx) =>
      createBooking(tx, {
        bookingDate: "2026-08-21",
        bookingTime: "20:00",
        partySize: 2,
        contactName: "Tomorrow",
        createdBy,
      }),
    );
    const listed = await scoped((tx) => listBookings(tx, { date: "2026-08-20" }, LISTING_CORE));
    expect(listed).toHaveLength(1);
    expect(listed[0]!.contactName).toBe("Today");
  });

  it("stores the optional fields and status='booked'", async () => {
    const { createdBy } = await setupVenue();
    const { id } = await scoped((tx) =>
      createBooking(tx, {
        bookingDate: "2026-08-20",
        bookingTime: "20:00",
        partySize: 4,
        contactName: "Taylor",
        contactPhone: "600123456",
        notes: "Window seat",
        createdBy,
      }),
    );
    const row = await scoped((tx) => getBooking(tx, id));
    expect(row).toMatchObject({
      status: "booked",
      contactPhone: "600123456",
      notes: "Window seat",
      tabId: null,
      tables: [],
    });
  });

  // The OTHER side of `storedTime`: `routes.ts`'s `TIME_HHMM` accepts `HH:MM:SS` as well as `HH:MM`,
  // so a caller can hand the write path a time already in the stored form, and both spellings of one
  // wall-clock time must land on one stored value.
  it("stores an already-HH:MM:SS time unchanged, so one wall-clock time has one stored value", async () => {
    const { createdBy } = await setupVenue();
    for (const [time, name] of [
      ["18:15:00", "Sent with seconds"],
      ["18:15", "Sent without"],
    ] as const) {
      await scoped((tx) =>
        createBooking(tx, {
          bookingDate: "2026-08-21",
          bookingTime: time,
          partySize: 2,
          contactName: name,
          createdBy,
        }),
      );
    }
    const listed = await scoped((tx) => listBookings(tx, { date: "2026-08-21" }, LISTING_CORE));
    expect(listed.map((b) => b.bookingTime)).toEqual(["18:15:00", "18:15:00"]);
  });

  it("gives when each booked booking turns late, by its department's minutes, and null for any other", async () => {
    const { createdBy } = await setupVenue();
    const ids = {
      booked: await seedBooking(createdBy, "booked"),
      seated: await seedBooking(createdBy, "seated"),
      completed: await seedBooking(createdBy, "completed"),
      no_show: await seedBooking(createdBy, "no_show"),
      cancelled: await seedBooking(createdBy, "cancelled"),
      elsewhere: await seedBooking(createdBy, "booked"),
    };
    await scoped(async (tx) => {
      const { id } = await createDepartment(tx, { name: "Hall" });
      const { doc } = await readOnlineBookingSettings(tx, id);
      await saveOnlineBookingSettings(tx, id, {
        doc: { ...doc, lateMinutes: 40 },
        expectedRevision: 0,
        personId: createdBy,
      });
      await tx.update(bookings).set({ departmentId: id }).where(eq(bookings.id, ids.elsewhere));
    });
    const expected = {
      [ids.booked]: "2026-08-20T20:15:00.000Z",
      [ids.seated]: null,
      [ids.completed]: null,
      [ids.no_show]: null,
      [ids.cancelled]: null,
      [ids.elsewhere]: "2026-08-20T20:40:00.000Z",
    };
    const listed = await scoped((tx) => listBookings(tx, { date: "2026-08-20" }, LISTING_CORE));
    expect(Object.fromEntries(listed.map((row) => [row.id, row.lateAt]))).toEqual(expected);
    for (const id of [ids.elsewhere, ids.seated])
      expect(await scoped((tx) => readListedBooking(tx, id, LISTING_CORE))).toMatchObject({
        lateAt: expected[id],
      });
  });

  it("lists the evening and its after-midnight arrivals together in arrival order", async () => {
    const { createdBy } = await setupVenue();
    const date = "2026-08-20";
    await scoped(async (tx) => {
      for (const [day, time] of [
        ["2026-08-21", "00:15"],
        [date, "23:50"],
      ] as const) {
        await tx.insert(bookings).values({
          ...(await bookingSlot(tx, day, time)),
          businessDay: date,
          partySize: 2,
          contactName: time,
          createdBy,
        });
      }
    });
    const list = (day: string) => scoped((tx) => listBookings(tx, { date: day }, LISTING_CORE));
    expect((await list(date)).map((row) => row.contactName)).toEqual(["23:50", "00:15"]);
    expect(await list("2026-08-21")).toEqual([]);
  });

  it("plans the day list on the date index, not a scan", async () => {
    await setupVenue();
    const plan = await withTransaction(db, async (tx) => {
      const emitted = bookingsOnDay(tx, "2026-08-21").toSQL();
      const parts = emitted.sql.split("?");
      const statement = sql.raw(`explain query plan ${parts[0]}`);
      emitted.params.forEach((param, i) => {
        statement.append(sql`${param}`);
        statement.append(sql.raw(parts[i + 1]!));
      });
      return tx.execute<{ detail: string }>(statement);
    });
    const details = plan.rows.map((row) => row.detail);
    expect(details.some((d) => d.includes("USING INDEX bookings_date_idx"))).toBe(true);
    expect(details.some((d) => d.includes("SCAN bookings"))).toBe(false);
  });
});

describe("the table name each listed booking carries", () => {
  async function bookAt(createdBy: string, contactName: string, tableId?: string): Promise<string> {
    const { id } = await scoped((tx) =>
      createBooking(tx, {
        bookingDate: "2026-08-20",
        bookingTime: "20:00",
        partySize: 2,
        contactName,
        createdBy,
        ...(tableId === undefined ? {} : { tableId }),
      }),
    );
    return id;
  }

  async function listedNames(): Promise<Record<string, string | null>> {
    const listed = await scoped((tx) => listBookings(tx, { date: "2026-08-20" }, LISTING_CORE));
    return Object.fromEntries(listed.map((b) => [b.contactName, bookingTableNames(b.tables)]));
  }

  it("lists two tables in position order and keeps a removed table in place after cancellation", async () => {
    const { createdBy } = await setupVenue();
    const six = await insertDiningTable("Table 6");
    const five = await insertDiningTable("Table 5");
    const id = await bookAt(createdBy, "Ana");
    await bookAt(createdBy, "Bea");
    expect((await scoped((tx) => getBooking(tx, id)))!.tables).toEqual([]);
    await db.insert(bookingTables).values([
      { bookingId: id, tableId: six, position: 1 },
      { bookingId: id, tableId: five, position: 0 },
    ]);
    expect(await listedNames()).toEqual({ Ana: "Table 5, Table 6", Bea: null });
    await scoped((tx) => cancelBooking(tx, id, UNPAID_CLOSER));
    await scoped((tx) => BOOKINGS_TABLE_REMOVAL.release(tx, five, "Table 5"));
    expect((await scoped((tx) => getBooking(tx, id)))!.tables).toEqual([
      { id: null, name: "Table 5" },
      { id: six, name: "Table 6" },
    ]);
  });

  it("checks and clears the surviving table when editing a live booking", async () => {
    const { createdBy } = await setupVenue();
    const six = await insertDiningTable("Table 6");
    const id = await bookAt(createdBy, "Ana");
    await db.update(bookings).set({ chosenBy: "person" }).where(eq(bookings.id, id));
    await db.insert(bookingTables).values([
      { bookingId: id, tableId: null, tableLabel: "Table 5", position: 0 },
      { bookingId: id, tableId: six, position: 1 },
    ]);
    await expect(
      scoped((tx) =>
        updateBooking(tx, id, { bookingTime: "21:00" }, async (_, slot) =>
          slot.tableId === six ? "Summer terrace" : undefined,
        ),
      ),
    ).rejects.toMatchObject({ code: "booking.table_off_layout" });
    await scoped((tx) => updateBooking(tx, id, { tableId: null }));
    expect((await scoped((tx) => getBooking(tx, id)))!.tables).toEqual([]);
  });

  it("names an assigned table by its current label, after a rename", async () => {
    const { createdBy } = await setupVenue();
    const tableId = await insertDiningTable("Window");
    await bookAt(createdBy, "Ana", tableId);
    await db.update(diningTables).set({ label: "Bay window" }).where(eq(diningTables.id, tableId));
    expect(await listedNames()).toEqual({ Ana: "Bay window" });
  });

  it("names an assigned table that is off today's floor or in a switched-off zone", async () => {
    const { createdBy } = await setupVenue();
    const offFloor = await insertDiningTable("Patio");
    const zoneOff = await insertDiningTable("Garden");
    await bookAt(createdBy, "Ana", offFloor);
    await bookAt(createdBy, "Bea", zoneOff);
    await db.update(diningTables).set({ onFloor: false }).where(eq(diningTables.id, offFloor));
    const [garden] = await db
      .select({ zoneId: diningTables.zoneId })
      .from(diningTables)
      .where(eq(diningTables.id, zoneOff));
    await db.update(floorZones).set({ active: false }).where(eq(floorZones.id, garden!.zoneId));
    expect(await listedNames()).toEqual({ Ana: "Patio", Bea: "Garden" });
  });

  it("names a removed table by its kept name, and no table as null", async () => {
    const { createdBy } = await setupVenue();
    const tableId = await insertDiningTable("Terrace 7");
    await bookAt(createdBy, "Ana", tableId);
    await bookAt(createdBy, "Bea");
    await scoped((tx) => BOOKINGS_TABLE_REMOVAL.release(tx, tableId, "Terrace 7"));
    expect(await listedNames()).toEqual({ Ana: "Terrace 7", Bea: null });
  });

  it("prefers the assigned table's current label over a kept name", async () => {
    const { createdBy } = await setupVenue();
    const tableId = await insertDiningTable("Window");
    const id = await bookAt(createdBy, "Ana", tableId);
    await db
      .update(bookingTables)
      .set({ tableLabel: "Old name" })
      .where(eq(bookingTables.bookingId, id));
    expect(await listedNames()).toEqual({ Ana: "Window" });
  });
});

describe("createBooking — optional table link", () => {
  it("accepts an ACTIVE table id", async () => {
    const { createdBy } = await setupVenue();
    const tableId = await makeTable();
    const { id } = await scoped((tx) =>
      createBooking(tx, {
        bookingDate: "2026-08-20",
        bookingTime: "20:00",
        partySize: 2,
        contactName: "Taylor",
        tableId,
        createdBy,
      }),
    );
    const row = await scoped((tx) => getBooking(tx, id));
    expect(row!.tables[0]?.id).toBe(tableId);
  });

  it("rejects an absent table with table.not_found", async () => {
    const { createdBy } = await setupVenue();
    await expect(
      scoped((tx) =>
        createBooking(tx, {
          bookingDate: "2026-08-20",
          bookingTime: "20:00",
          partySize: 2,
          contactName: "Taylor",
          tableId: randomUUID(),
          createdBy,
        }),
      ),
    ).rejects.toMatchObject({ code: "table.not_found" });
  });

  it("rejects an INACTIVE table with table.not_found", async () => {
    const { createdBy } = await setupVenue();
    const tableId = await makeTable(false);
    await expect(
      scoped((tx) =>
        createBooking(tx, {
          bookingDate: "2026-08-20",
          bookingTime: "20:00",
          partySize: 2,
          contactName: "Taylor",
          tableId,
          createdBy,
        }),
      ),
    ).rejects.toMatchObject({ code: "table.not_found" });
  });
});

describe("updateBooking", () => {
  it("edits fields while booked", async () => {
    const { createdBy } = await setupVenue();
    const { id } = await scoped((tx) =>
      createBooking(tx, {
        bookingDate: "2026-08-20",
        bookingTime: "20:00",
        partySize: 4,
        contactName: "Taylor",
        createdBy,
      }),
    );
    await scoped((tx) =>
      updateBooking(tx, id, { partySize: 6, contactName: "Taylor (6)", notes: "large" }),
    );
    const row = await scoped((tx) => getBooking(tx, id));
    expect(row).toMatchObject({ partySize: 6, contactName: "Taylor (6)", notes: "large" });
  });

  it("rejects an absent id with booking.not_found", async () => {
    await setupVenue();
    await expect(
      scoped((tx) => updateBooking(tx, randomUUID(), { partySize: 3 })),
    ).rejects.toMatchObject({ code: "booking.not_found" });
  });

  it.each(["seated", "completed", "no_show", "cancelled", "requested"] as const)(
    "rejects an edit of a %s booking with booking.invalid_transition",
    async (status) => {
      const { createdBy } = await setupVenue();
      const id = await seedBooking(createdBy, status);
      const tableId = await makeTable();
      await db.insert(bookingTables).values({ bookingId: id, tableId, position: 0 });
      const other = await insertDiningTable("13", true);
      const before = await scoped((tx) => getBooking(tx, id));
      const edits = [
        { partySize: 3 },
        { tables: null },
        { tableId: null },
        { tables: [other] },
        { tableId: other },
        { email: null },
        { language: "es" },
        { allergens: [] },
      ];
      for (const patch of edits)
        await expect(scoped((tx) => updateBooking(tx, id, patch))).rejects.toMatchObject({
          code: "booking.invalid_transition",
          params: { bookingId: id },
        });
      expect(await scoped((tx) => getBooking(tx, id))).toEqual(before);
    },
  );

  it("rejects a non-positive party size with booking.invalid", async () => {
    const { createdBy } = await setupVenue();
    const { id } = await scoped((tx) =>
      createBooking(tx, {
        bookingDate: "2026-08-20",
        bookingTime: "20:00",
        partySize: 4,
        contactName: "Taylor",
        createdBy,
      }),
    );
    await expect(scoped((tx) => updateBooking(tx, id, { partySize: 0 }))).rejects.toMatchObject({
      code: "booking.invalid",
    });
  });

  it.each([1000, 1.5])(
    "refuses a party size of %s with booking.invalid, on create and on edit",
    async (partySize) => {
      const { createdBy } = await setupVenue();
      const base = {
        bookingDate: "2026-08-20",
        bookingTime: "20:00",
        contactName: "Taylor",
        createdBy,
      };
      await expect(scoped((tx) => createBooking(tx, { ...base, partySize }))).rejects.toMatchObject(
        {
          code: "booking.invalid",
        },
      );
      const { id } = await scoped((tx) => createBooking(tx, { ...base, partySize: 999 }));
      await expect(scoped((tx) => updateBooking(tx, id, { partySize }))).rejects.toMatchObject({
        code: "booking.invalid",
      });
      await scoped((tx) => updateBooking(tx, id, { partySize: 999 }));
      expect((await scoped((tx) => getBooking(tx, id)))!.partySize).toBe(999);
    },
  );

  it("refuses a contact name that is blank after trimming with booking.invalid, on create and on edit", async () => {
    const { createdBy } = await setupVenue();
    const base = { bookingDate: "2026-08-20", bookingTime: "20:00", partySize: 2, createdBy };
    await expect(
      scoped((tx) => createBooking(tx, { ...base, contactName: " " })),
    ).rejects.toMatchObject({
      code: "booking.invalid",
      params: { field: "contactName" },
    });
    const { id } = await scoped((tx) => createBooking(tx, { ...base, contactName: "Taylor" }));
    await expect(scoped((tx) => updateBooking(tx, id, { contactName: "" }))).rejects.toMatchObject({
      code: "booking.invalid",
      params: { field: "contactName" },
    });
    expect((await scoped((tx) => getBooking(tx, id)))!.contactName).toBe("Taylor");
  });

  it("assigns an ACTIVE table on edit", async () => {
    const { createdBy } = await setupVenue();
    const tableId = await makeTable();
    const { id } = await scoped((tx) =>
      createBooking(tx, {
        bookingDate: "2026-08-20",
        bookingTime: "20:00",
        partySize: 4,
        contactName: "Taylor",
        createdBy,
      }),
    );
    await scoped((tx) => updateBooking(tx, id, { tableId }));
    expect((await scoped((tx) => getBooking(tx, id)))!.tables[0]?.id).toBe(tableId);
  });

  it("rejects an edit that assigns an absent table with table.not_found", async () => {
    const { createdBy } = await setupVenue();
    const { id } = await scoped((tx) =>
      createBooking(tx, {
        bookingDate: "2026-08-20",
        bookingTime: "20:00",
        partySize: 4,
        contactName: "Taylor",
        createdBy,
      }),
    );
    await expect(
      scoped((tx) => updateBooking(tx, id, { tableId: randomUUID() })),
    ).rejects.toMatchObject({ code: "table.not_found" });
  });

  describe("a booking whose table was then taken off today's floor", () => {
    async function bookingAtOffFloorWindow(): Promise<{ id: string; window: string }> {
      const { createdBy } = await setupVenue();
      const window = await insertDiningTable("Window");
      const { id } = await scoped((tx) =>
        createBooking(tx, {
          bookingDate: "2026-08-20",
          bookingTime: "20:00",
          partySize: 4,
          contactName: "Taylor",
          tableId: window,
          createdBy,
        }),
      );
      await db.update(diningTables).set({ onFloor: false }).where(eq(diningTables.id, window));
      return { id, window };
    }

    it("takes an edit that resends the booking's own date and table", async () => {
      const { id, window } = await bookingAtOffFloorWindow();
      const { departmentId } = (await scoped((tx) => getBooking(tx, id)))!;
      await scoped((tx) =>
        updateBooking(tx, id, {
          departmentId,
          bookingDate: "2026-08-20",
          bookingTime: "20:00",
          partySize: 6,
          contactName: "Taylor",
          contactPhone: null,
          notes: null,
          tableId: window,
        }),
      );
      expect(await scoped((tx) => getBooking(tx, id))).toMatchObject({
        partySize: 6,
        tables: [{ id: window }],
      });
    });

    it("refuses a move to a different table that is off the floor with table.not_found", async () => {
      const { id } = await bookingAtOffFloorWindow();
      const patio = await insertDiningTable("Patio", false);
      const before = await scoped((tx) => getBooking(tx, id));
      await expect(scoped((tx) => updateBooking(tx, id, { tableId: patio }))).rejects.toMatchObject(
        { code: "table.not_found", params: { tableId: patio } },
      );
      expect(await scoped((tx) => getBooking(tx, id))).toEqual(before);
    });

    it("refuses a date change that resends its own table with table.not_found", async () => {
      const { id, window } = await bookingAtOffFloorWindow();
      const before = await scoped((tx) => getBooking(tx, id));
      await expect(
        scoped((tx) => updateBooking(tx, id, { bookingDate: "2026-08-21", tableId: window })),
      ).rejects.toMatchObject({ code: "table.not_found", params: { tableId: window } });
      expect(await scoped((tx) => getBooking(tx, id))).toEqual(before);
    });
  });

  describe("a removed table's kept name", () => {
    async function bookingAtRemovedWindow(): Promise<string> {
      const { createdBy } = await setupVenue();
      const window = await insertDiningTable("Window");
      const { id } = await scoped((tx) =>
        createBooking(tx, {
          bookingDate: "2026-08-20",
          bookingTime: "20:00",
          partySize: 4,
          contactName: "Taylor",
          tableId: window,
          createdBy,
        }),
      );
      await scoped((tx) => BOOKINGS_TABLE_REMOVAL.release(tx, window, "Window"));
      return id;
    }

    async function storedTable(id: string) {
      const [row] = await db.select().from(bookingTables).where(eq(bookingTables.bookingId, id));
      return { tableId: row?.tableId ?? null, tableLabel: row?.tableLabel ?? null };
    }

    it("is dropped when another table is assigned, and stays gone once that is cleared", async () => {
      const id = await bookingAtRemovedWindow();
      const terrace = await insertDiningTable("Terrace");
      await scoped((tx) => updateBooking(tx, id, { tableId: terrace }));
      expect(await storedTable(id)).toEqual({ tableId: terrace, tableLabel: null });
      await scoped((tx) => updateBooking(tx, id, { tableId: null }));
      expect(await storedTable(id)).toEqual({ tableId: null, tableLabel: null });
    });

    it("is kept by an edit of another field, whether or not it resends the empty table", async () => {
      const id = await bookingAtRemovedWindow();
      await scoped((tx) => updateBooking(tx, id, { partySize: 6, tableId: null }));
      expect(await storedTable(id)).toEqual({ tableId: null, tableLabel: "Window" });
      await scoped((tx) => updateBooking(tx, id, { notes: "Birthday" }));
      expect(await storedTable(id)).toEqual({ tableId: null, tableLabel: "Window" });
    });
  });
});

describe("a booking's end where its hours are painted", () => {
  const DAY = "2027-01-08";
  const until = async (id: string) =>
    (await scoped((tx) => getBooking(tx, id)))!.untilAt.slice(11, 16);

  async function paintedRooms(
    hours: Parameters<typeof paintDay>[3] = {
      "13:00-16:00": keptFor(90),
      "20:00-23:00": keptFor(150),
    },
  ) {
    const { createdBy } = await setupVenue();
    const [first, second] = await scoped(async (tx) => {
      const rooms = await tx
        .insert(departments)
        .values(["Room", "Roof"].map((name) => ({ name, tradingName: name })))
        .returning();
      await paintDay(tx, rooms[0]!.id, DAY, hours);
      await paintDay(tx, rooms[1]!.id, DAY, { "13:00-23:00": keptFor(180) });
      return rooms.map(({ id }) => id);
    });
    const book = async (end?: string) => {
      const { id } = await scoped((tx) =>
        createBooking(tx, {
          departmentId: first,
          bookingDate: DAY,
          bookingTime: "14:00",
          until: end,
          partySize: 2,
          contactName: "Guest",
          createdBy,
        }),
      );
      return id;
    };
    const change = (id: string, patch: Parameters<typeof updateBooking>[2]) =>
      scoped((tx) => updateBooking(tx, id, patch));
    return { book, change, first, second };
  }

  it("is the painted stay, again at a new time, unless staff set it", async () => {
    const { book, change } = await paintedRooms();
    const usual = await book();
    const byHand = await book("17:15");
    expect([await until(usual), await until(byHand)]).toEqual(["15:30", "17:15"]);
    await change(usual, { bookingTime: "20:00" });
    await change(byHand, { bookingTime: "20:00", until: "21:00" });
    expect([await until(usual), await until(byHand)]).toEqual(["22:30", "21:00"]);
  });

  it("follows a change of department alone, unless staff set it", async () => {
    const { book, change, second } = await paintedRooms();
    const usual = await book();
    const byHand = await book("16:15");
    for (const id of [usual, byHand]) await change(id, { departmentId: second });
    expect([await until(usual), await until(byHand)]).toEqual(["17:00", "16:15"]);
  });

  it("is open for the last sitting, however the booking came there, unless staff set it", async () => {
    const { book, change, second } = await paintedRooms();
    await scoped((tx) => paintDay(tx, second, DAY, { "20:00-23:00": sittings("20:30", "22:30") }));
    const open = async (id: string) => (await scoped((tx) => getBooking(tx, id)))!.openEnded;
    const id = await book();
    await change(id, { bookingTime: "22:30" });
    expect(await open(id)).toBe(false);
    await change(id, { departmentId: second });
    expect(await open(id)).toBe(true);
    await change(id, { bookingTime: "20:30" });
    expect(await open(id)).toBe(false);
    await change(id, { bookingTime: "22:30" });
    expect(await open(id)).toBe(true);
    await change(id, { until: "23:45" });
    expect(await open(id)).toBe(false);
  });

  it("is staff's own from when they send it, usual or not, until it is lost", async () => {
    const { book, change, second } = await paintedRooms();
    const end = async (id: string) => {
      const { untilAt, untilSet } = (await scoped((tx) => getBooking(tx, id)))!;
      return [untilAt.slice(11, 16), untilSet];
    };
    const usual = await book();
    expect(await end(usual)).toEqual(["15:30", false]);
    await change(usual, { departmentId: second });
    expect(await end(usual)).toEqual(["17:00", false]);
    await change(usual, { until: "17:00" });
    expect(await end(usual)).toEqual(["17:00", true]);

    const sent = await book("15:30");
    expect(await end(sent)).toEqual(["15:30", true]);
    await change(sent, { partySize: 3 });
    expect(await end(sent)).toEqual(["15:30", true]);
    await change(sent, { bookingTime: "20:00" });
    expect(await end(sent)).toEqual(["22:30", false]);
  });

  describe("at the day's last sitting", () => {
    const lastAt14 = { "13:00-16:00": sittings("13:00", "14:00") };
    const openEnded = async (id: string) =>
      (await scoped((tx) => tx.select().from(bookings).where(eq(bookings.id, id))))[0]!.openEnded;

    it("is stored as open, unless staff set it", async () => {
      const { book } = await paintedRooms(lastAt14);
      expect(await openEnded(await book())).toBe(true);
      expect(await openEnded(await book("15:30"))).toBe(false);
    });

    it("is stored as open when the booking moves there, until staff set it", async () => {
      const { book, change } = await paintedRooms(lastAt14);
      const id = await book();
      await change(id, { bookingTime: "13:00" });
      expect(await openEnded(id)).toBe(false);
      await change(id, { bookingTime: "14:00" });
      expect(await openEnded(id)).toBe(true);
      await change(id, { partySize: 3 });
      expect(await openEnded(id)).toBe(true);
      await change(id, { until: "15:30" });
      expect(await openEnded(id)).toBe(false);
    });

    it("follows a change of department alone", async () => {
      const { book, change, first, second } = await paintedRooms(lastAt14);
      const id = await book();
      await change(id, { departmentId: second });
      expect(await openEnded(id)).toBe(false);
      await change(id, { departmentId: first });
      expect(await openEnded(id)).toBe(true);
    });
  });
});

describe("lifecycle verbs", () => {
  it("cancelBooking: booked → cancelled, and seated → cancelled", async () => {
    const { createdBy } = await setupVenue();
    const bookedId = await seedBooking(createdBy, "booked");
    await scoped((tx) => cancelBooking(tx, bookedId, UNPAID_CLOSER));
    expect((await scoped((tx) => getBooking(tx, bookedId)))!.status).toBe("cancelled");

    const seatedId = await seedBooking(createdBy, "seated");
    await scoped((tx) => cancelBooking(tx, seatedId, UNPAID_CLOSER));
    expect((await scoped((tx) => getBooking(tx, seatedId)))!.status).toBe("cancelled");
  });

  it("markNoShow: booked → no_show; illegal from another state → booking.invalid_transition", async () => {
    const { createdBy } = await setupVenue();
    const id = await seedBooking(createdBy, "booked");
    await scoped((tx) => markNoShow(tx, id, UNPAID_CLOSER));
    expect((await scoped((tx) => getBooking(tx, id)))!.status).toBe("no_show");

    const seatedId = await seedBooking(createdBy, "seated");
    await expect(scoped((tx) => markNoShow(tx, seatedId, UNPAID_CLOSER))).rejects.toMatchObject({
      code: "booking.invalid_transition",
    });
  });

  it("completeBooking: seated → completed; illegal from booked → booking.invalid_transition", async () => {
    const { createdBy } = await setupVenue();
    const seatedId = await seedBooking(createdBy, "seated");
    await scoped((tx) => completeBooking(tx, seatedId));
    expect((await scoped((tx) => getBooking(tx, seatedId)))!.status).toBe("completed");

    const bookedId = await seedBooking(createdBy, "booked");
    await expect(scoped((tx) => completeBooking(tx, bookedId))).rejects.toMatchObject({
      code: "booking.invalid_transition",
    });
  });

  it("distinguishes an absent id (booking.not_found) from a wrong-state one (invalid_transition)", async () => {
    const { createdBy } = await setupVenue();
    await expect(
      scoped((tx) => cancelBooking(tx, randomUUID(), UNPAID_CLOSER)),
    ).rejects.toMatchObject({
      code: "booking.not_found",
    });
    await expect(scoped((tx) => markNoShow(tx, randomUUID(), UNPAID_CLOSER))).rejects.toMatchObject(
      {
        code: "booking.not_found",
      },
    );
    await expect(scoped((tx) => completeBooking(tx, randomUUID()))).rejects.toMatchObject({
      code: "booking.not_found",
    });

    const completedId = await seedBooking(createdBy, "completed");
    await expect(
      scoped((tx) => cancelBooking(tx, completedId, UNPAID_CLOSER)),
    ).rejects.toMatchObject({
      code: "booking.invalid_transition",
    });
  });
});

describe("getBooking", () => {
  it("returns undefined for an absent id", async () => {
    await setupVenue();
    expect(await scoped((tx) => getBooking(tx, randomUUID()))).toBeUndefined();
  });
});

/** Insert an ACTIVE dining table for the venue and return its id (createTable's raw equivalent — the
 * verb lives in apps/server, which a module cannot import). */
async function seedTable(label: string): Promise<string> {
  return insertDiningTable(label);
}

// `core.seatTable` is `fakeCore` (`./testing/fake-core.ts`): the real verb lives in apps/server. It
// still writes a real working_orders row.
describe("seatBooking", () => {
  async function setupTillVenue(): Promise<{
    core: CoreServices;
    createdBy: string;
    seatedBy: string;
  }> {
    await seedVenue(db, {
      name: "Front counter",
      invoiceLocales: ["es-ES"],
    });
    await seedZone(db, { name: "Dining room" });
    const nodeId = await seedNode(db);
    return {
      core: fakeCore({ nodeId }),
      createdBy: await seedPerson(db),
      seatedBy: await seedPerson(db, { displayName: "Booking waiter" }),
    };
  }

  it("refuses seating when the second table belongs to another department", async () => {
    const { core, createdBy, seatedBy } = await setupTillVenue();
    const bookingId = await seedBooking(createdBy, "booked");
    const first = await seedTable("1");
    const [other] = await db
      .insert(departments)
      .values({ name: "Roof", tradingName: "Roof" })
      .returning();
    const zone = await seedZone(db, { name: "Roof", departmentId: other!.id });
    const [second] = await db
      .insert(diningTables)
      .values({ zoneId: zone.id, label: "2", onFloor: true })
      .returning();
    await db.insert(bookingTables).values([
      { bookingId, tableId: first, position: 0 },
      { bookingId, tableId: second!.id, position: 1 },
    ]);
    await expect(
      scoped((tx) => seatBooking(tx, bookingId, { seatedBy }, core)),
    ).rejects.toMatchObject({
      code: "table.not_found",
      params: { tableId: second!.id },
    });
  });

  it("seats a booking: opens a tab on the assigned table and links it", async () => {
    const { core, createdBy, seatedBy } = await setupTillVenue();
    const tableId = await seedTable("4");
    const { id } = await scoped((tx) =>
      createBooking(tx, {
        bookingDate: "2026-08-20",
        bookingTime: "20:00",
        partySize: 4,
        contactName: "Taylor",
        tableId,
        createdBy,
      }),
    );
    const { tabId } = await scoped((tx) => seatBooking(tx, id, { seatedBy }, core));
    expect(tabId).toEqual(expect.any(String));
    const b = await scoped((tx) => getBooking(tx, id));
    expect(b).toMatchObject({ status: "seated", tabId, tables: [{ id: tableId }] });
  });

  it("seats the party for the booking's size, as the person who seated it", async () => {
    const { core, createdBy, seatedBy } = await setupTillVenue();
    const tableId = await seedTable("8");
    const { id } = await scoped((tx) =>
      createBooking(tx, {
        bookingDate: "2026-08-20",
        bookingTime: "20:00",
        partySize: 5,
        contactName: "Reed",
        tableId,
        createdBy,
      }),
    );
    const asked: unknown[] = [];
    const recording: CoreServices = {
      ...core,
      async seatTable(tx, req) {
        asked.push(req);
        return core.seatTable(tx, req);
      },
    };
    await scoped((tx) => seatBooking(tx, id, { seatedBy }, recording));
    expect(asked).toEqual([
      { tableIds: [tableId], guestCount: 5, operatorId: seatedBy, name: "Reed" },
    ]);
  });

  it.each([
    [" Marta Ruiz ", "Marta Ruiz"],
    ["A".repeat(45), "A".repeat(40)],
  ])(
    "a booking seated from the Dashboard names its table's party: %j",
    async (contactName, name) => {
      const { core, createdBy, seatedBy } = await setupTillVenue();
      const tableId = await seedTable("9");
      const { id } = await scoped((tx) =>
        createBooking(tx, {
          bookingDate: "2026-08-20",
          bookingTime: "20:00",
          partySize: 2,
          contactName,
          tableId,
          createdBy,
        }),
      );
      const { tabId } = await scoped((tx) => seatBooking(tx, id, { seatedBy }, core));
      const [party] = await scoped((tx) =>
        tx
          .select({ name: parties.name })
          .from(parties)
          .innerJoin(workingOrders, eq(workingOrders.partyId, parties.id))
          .where(eq(workingOrders.id, tabId)),
      );
      expect(party).toEqual({ name });
    },
  );

  it("uses req.tableId when the booking has no table, and stores it", async () => {
    const { core, createdBy, seatedBy } = await setupTillVenue();
    const tableId = await seedTable("7");
    const { id } = await scoped((tx) =>
      createBooking(tx, {
        bookingDate: "2026-08-20",
        bookingTime: "20:00",
        partySize: 2,
        contactName: "Brown",
        createdBy,
      }),
    );
    const { tabId } = await scoped((tx) => seatBooking(tx, id, { tableId, seatedBy }, core));
    const b = await scoped((tx) => getBooking(tx, id));
    expect(b).toMatchObject({ status: "seated", tabId, tables: [{ id: tableId }] });
  });

  it("refuses a req.tableId that names no table with table.not_found and leaves the booking booked", async () => {
    const { core, createdBy, seatedBy } = await setupTillVenue();
    const { id } = await scoped((tx) =>
      createBooking(tx, {
        bookingDate: "2026-08-20",
        bookingTime: "20:00",
        partySize: 2,
        contactName: "Brown",
        createdBy,
      }),
    );
    const tableId = randomUUID();
    await expect(
      scoped((tx) => seatBooking(tx, id, { tableId, seatedBy }, core)),
    ).rejects.toMatchObject({ code: "table.not_found", params: { tableId } });
    const b = await scoped((tx) => getBooking(tx, id));
    expect(b).toMatchObject({ status: "booked", tables: [], tabId: null });
  });

  it("requires a table: booking.table_required when neither the booking nor req has one", async () => {
    const { core, createdBy, seatedBy } = await setupTillVenue();
    const { id } = await scoped((tx) =>
      createBooking(tx, {
        bookingDate: "2026-08-20",
        bookingTime: "20:00",
        partySize: 2,
        contactName: "Brown",
        createdBy,
      }),
    );
    await expect(scoped((tx) => seatBooking(tx, id, { seatedBy }, core))).rejects.toMatchObject({
      code: "booking.table_required",
    });
  });

  it("refuses a non-booked booking with booking.invalid_transition", async () => {
    const { core, createdBy, seatedBy } = await setupTillVenue();
    const tableId = await seedTable("9");
    const { id } = await scoped((tx) =>
      createBooking(tx, {
        bookingDate: "2026-08-20",
        bookingTime: "20:00",
        partySize: 2,
        contactName: "Brown",
        tableId,
        createdBy,
      }),
    );
    await scoped((tx) => cancelBooking(tx, id, UNPAID_CLOSER));
    await expect(scoped((tx) => seatBooking(tx, id, { seatedBy }, core))).rejects.toMatchObject({
      code: "booking.invalid_transition",
    });
  });

  // Refused by the check before `seatTable`. Deleting that check leaves this green: the
  // compare-and-swap then refuses it and the rollback removes the tab.
  it("seating a no-longer-booked booking throws invalid_transition and opens no tab", async () => {
    const { core, createdBy, seatedBy } = await setupTillVenue();
    const tableId = await seedTable("3");
    const { id } = await scoped((tx) =>
      createBooking(tx, {
        bookingDate: "2026-08-20",
        bookingTime: "20:00",
        partySize: 2,
        contactName: "Morgan",
        tableId,
        createdBy,
      }),
    );
    await scoped((tx) => cancelBooking(tx, id, UNPAID_CLOSER));
    await expect(scoped((tx) => seatBooking(tx, id, { seatedBy }, core))).rejects.toMatchObject({
      code: "booking.invalid_transition",
    });
    const b = await scoped((tx) => getBooking(tx, id));
    expect(b).toMatchObject({ status: "cancelled", tabId: null });
    const tabs = await db.execute<{ n: number }>(sql`select count(*) as n from working_orders`);
    expect(tabs.rows[0]!.n).toBe(0);
  });

  // Cancels INSIDE `seatTable`, after the pre-`seatTable` check has passed, so only the final write's
  // compare-and-swap can refuse it. The rollback must take the tab and the cancel with it.
  it("CAS guard: a booking that leaves `booked` during seatTable is refused and the tab rolled back", async () => {
    const { core, createdBy, seatedBy } = await setupTillVenue();
    const tableId = await seedTable("3b");
    const { id } = await scoped((tx) =>
      createBooking(tx, {
        bookingDate: "2026-08-20",
        bookingTime: "20:00",
        partySize: 2,
        contactName: "Morgan",
        tableId,
        createdBy,
      }),
    );
    const cancellingCore: CoreServices = {
      ...core,
      async seatTable(tx, req) {
        await cancelBooking(tx, id, UNPAID_CLOSER);
        return core.seatTable(tx, req);
      },
    };
    await expect(
      scoped((tx) => seatBooking(tx, id, { seatedBy }, cancellingCore)),
    ).rejects.toMatchObject({ code: "booking.invalid_transition" });
    const b = await scoped((tx) => getBooking(tx, id));
    expect(b).toMatchObject({ status: "booked", tabId: null, tables: [{ id: tableId }] });
    const tabs = await db.execute<{ n: number }>(sql`select count(*) as n from working_orders`);
    expect(tabs.rows[0]!.n).toBe(0);
  });

  it("refuses an absent booking with booking.not_found", async () => {
    const { core, seatedBy } = await setupTillVenue();
    await expect(
      scoped((tx) => seatBooking(tx, randomUUID(), { seatedBy }, core)),
    ).rejects.toMatchObject({
      code: "booking.not_found",
    });
  });

  it("bubbles tab.already_open when the target table already has an open tab", async () => {
    const { core, createdBy, seatedBy } = await setupTillVenue();
    const tableId = await seedTable("5");
    await scoped((tx) =>
      core.seatTable(tx, { tableIds: [tableId], guestCount: null, operatorId: seatedBy }),
    );
    const { id } = await scoped((tx) =>
      createBooking(tx, {
        bookingDate: "2026-08-20",
        bookingTime: "20:00",
        partySize: 2,
        contactName: "Taylor",
        tableId,
        createdBy,
      }),
    );
    await expect(scoped((tx) => seatBooking(tx, id, { seatedBy }, core))).rejects.toMatchObject({
      code: "tab.already_open",
    });
  });

  it("seats then completes end-to-end (booked → seated → completed)", async () => {
    const { core, createdBy, seatedBy } = await setupTillVenue();
    const tableId = await seedTable("6");
    const { id } = await scoped((tx) =>
      createBooking(tx, {
        bookingDate: "2026-08-20",
        bookingTime: "20:00",
        partySize: 3,
        contactName: "Clark",
        tableId,
        createdBy,
      }),
    );
    await scoped((tx) => seatBooking(tx, id, { seatedBy }, core));
    await scoped((tx) => completeBooking(tx, id));
    expect((await scoped((tx) => getBooking(tx, id)))!.status).toBe("completed");
  });
});

it("refuses booking a table with no today's row", async () => {
  const { createdBy } = await setupVenue();
  const tableId = await makeTable(false);
  await expect(
    scoped((tx) =>
      createBooking(tx, {
        bookingDate: "2026-08-20",
        bookingTime: "20:00",
        partySize: 2,
        contactName: "Guest",
        createdBy,
        tableId,
      }),
    ),
  ).rejects.toMatchObject({ code: "table.not_found", params: { tableId } });
});

describe("a part of a joined table on a layout", () => {
  /** Long table (10 seats) made of Counter 3 (2), 4 (6) and 5 (4) on a layout, each with a live table on today's plan. */
  async function longTable(): Promise<Record<"long" | "c3" | "c4" | "c5", string>> {
    const zone = await seedZone(db, { name: "Counter" });
    const [set] = await db
      .insert(floorPlanSets)
      .values({ departmentId: zone.departmentId, name: "Standard", isDefault: true })
      .returning({ id: floorPlanSets.id });
    await db.insert(floorPlans).values({ zoneId: zone!.id, setId: set!.id, savedAt: nowIso() });
    const seats = { long: 10, c3: 2, c4: 6, c5: 4 } as const;
    const labels = { long: "Long table", c3: "Counter 3", c4: "Counter 4", c5: "Counter 5" };
    const master = {} as Record<keyof typeof seats, string>;
    const live = {} as Record<keyof typeof seats, string>;
    for (const key of ["long", "c3", "c4", "c5"] as const) {
      const [row] = await db
        .insert(floorPlanTables)
        .values({ zoneId: zone!.id, label: labels[key], seats: seats[key] })
        .returning({ id: floorPlanTables.id });
      master[key] = row!.id;
      const table = await db.execute<{ id: string }>(sql`
        insert into dining_tables (id, created_at, zone_id, label, plan_table_id)
        values (${newId()}, ${nowIso()}, ${zone!.id}, ${labels[key]}, ${row!.id})
        returning id`);
      live[key] = table.rows[0]!.id;
      await db.update(diningTables).set({ onFloor: true }).where(eq(diningTables.id, live[key]));
    }
    await db
      .update(floorPlanTables)
      .set({ partOfTableId: master.long })
      .where(inArray(floorPlanTables.id, [master.c3, master.c4, master.c5]));
    return live;
  }

  function book(createdBy: string, bookingDate: string, tableId: string) {
    return scoped((tx) =>
      createBooking(tx, {
        bookingDate,
        bookingTime: "20:00",
        partySize: 4,
        contactName: "Taylor",
        tableId,
        createdBy,
      }),
    );
  }

  it("books a saved group's member for today or a future date", async () => {
    const { createdBy } = await setupVenue();
    const table = await longTable();
    for (const date of ["2026-08-20", "2027-01-15"]) {
      const { id } = await book(createdBy, date, table.c4);
      expect((await scoped((tx) => getBooking(tx, id)))!).toMatchObject({
        tables: [{ id: table.c4 }],
        bookingDate: date,
      });
    }
    const count = await db.execute<{ n: number }>(sql`select count(*) as n from bookings`);
    expect(count.rows[0]!.n).toBe(2);
  });

  it("moves a booking between saved members and changes its date", async () => {
    const { createdBy } = await setupVenue();
    const table = await longTable();
    const { id } = await book(createdBy, "2026-08-20", table.c3);
    await scoped((tx) => updateBooking(tx, id, { tableId: table.c5 }));
    expect((await scoped((tx) => getBooking(tx, id)))!.tables[0]?.id).toBe(table.c5);
    await scoped((tx) => updateBooking(tx, id, { bookingDate: "2027-01-15" }));
    expect((await scoped((tx) => getBooking(tx, id)))!).toMatchObject({
      bookingDate: "2027-01-15",
      tables: [{ id: table.c5 }],
    });
  });
});

// Core's issue verb is `fakeCore`'s: the real one, with the E1 invoice it files, is pinned in
// apps/server/src/booking-advance.test.ts.
describe("recordBookingAdvance", () => {
  const ACME = {
    taxId: "B12345674",
    legalName: "Acme SL",
    address: "Calle Mayor 2, 28013 Madrid, Madrid",
    countryCode: "ES",
  };

  async function setupPaymentVenue() {
    await seedVenue(db, { name: "Front counter", invoiceLocales: ["es-ES"] });
    await seedZone(db, { name: "Dining room" });
    return {
      core: fakeCore({ nodeId: await seedNode(db) }),
      createdBy: await seedPerson(db),
      recordedBy: await seedPerson(db, { displayName: "Booking manager" }),
    };
  }

  async function acmeBooking(createdBy: string, tableId?: string): Promise<string> {
    const { id } = await scoped((tx) =>
      createBooking(tx, {
        bookingDate: "2026-12-14",
        bookingTime: "21:00",
        partySize: 40,
        contactName: "Acme SL",
        createdBy,
        ...(tableId === undefined ? {} : { tableId }),
      }),
    );
    return id;
  }

  it("issues the payment through core with the booking's table, date and size, and links its sale to the booking", async () => {
    const { core, createdBy, recordedBy } = await setupPaymentVenue();
    const tableId = await seedTable("7");
    const id = await acmeBooking(createdBy, tableId);
    const { saleId } = await scoped((tx) =>
      recordBookingAdvance(
        tx,
        id,
        {
          amount: decimal("1000.00"),
          place: "outside_waitron",
          receivedOn: "2026-12-05",
          invoice: { kind: "full", recipient: ACME },
          recordedBy,
          submissionId: randomUUID(),
        },
        core.bookingAdvances,
      ),
    );
    expect(core.issued).toEqual([
      {
        bookingId: id,
        tableId,
        amount: "1000.00",
        place: "outside_waitron",
        receivedOn: "2026-12-05",
        bookingDate: "2026-12-14",
        partySize: 40,
        invoice: { kind: "full", recipient: ACME },
        delivery: null,
        operatorId: recordedBy,
      },
    ]);
    expect(
      await db
        .select({
          bookingId: bookingAdvances.bookingId,
          advanceSaleId: bookingAdvances.advanceSaleId,
          recordedBy: bookingAdvances.recordedBy,
        })
        .from(bookingAdvances),
    ).toEqual([{ bookingId: id, advanceSaleId: saleId, recordedBy }]);
  });

  it("answers a retry of its submission with the first payment, even once the booking is seated, and asks core once", async () => {
    const { core, createdBy, recordedBy } = await setupPaymentVenue();
    const id = await acmeBooking(createdBy);
    const input = {
      amount: decimal("1000.00"),
      place: "outside_waitron",
      receivedOn: "2026-12-05",
      invoice: { kind: "ticket" } as const,
      recordedBy,
      submissionId: randomUUID(),
    };
    const first = await scoped((tx) => recordBookingAdvance(tx, id, input, core.bookingAdvances));
    await db.update(bookings).set({ status: "seated" }).where(eq(bookings.id, id));
    const again = await scoped((tx) => recordBookingAdvance(tx, id, input, core.bookingAdvances));
    await expect(
      scoped((tx) =>
        recordBookingAdvance(tx, id, { ...input, place: randomUUID() }, core.bookingAdvances),
      ),
    ).rejects.toMatchObject({ code: "submission.id_reused" });
    await expect(
      scoped((tx) =>
        recordBookingAdvance(tx, id, { ...input, note: "Transfer" }, core.bookingAdvances),
      ),
    ).rejects.toMatchObject({ code: "submission.id_reused" });
    expect(again).toEqual(first);
    expect(core.issued).toHaveLength(1);
    await expect(
      scoped((tx) =>
        recordBookingAdvance(
          tx,
          id,
          { ...input, amount: decimal("1000.01") },
          core.bookingAdvances,
        ),
      ),
    ).rejects.toMatchObject({
      code: "submission.id_reused",
      params: { submissionId: input.submissionId },
    });
    expect(core.issued).toHaveLength(1);
  });

  it("answers a retry naming the same way with the first payment, and refuses one naming another", async () => {
    const { core, createdBy, recordedBy } = await setupPaymentVenue();
    const id = await acmeBooking(createdBy);
    const input = {
      amount: decimal("1000.00"),
      place: "outside_waitron",
      receivedOn: "2026-12-05",
      invoice: { kind: "ticket" } as const,
      recordedBy,
      submissionId: randomUUID(),
    };
    const send = (delivery: BookingDocumentDelivery | null) =>
      scoped((tx) => recordBookingAdvance(tx, id, { ...input, delivery }, core.bookingAdvances));
    const first = await send({ medium: "print", printerId: "printer-1" });
    expect(await send({ medium: "print", printerId: "printer-1" })).toEqual(first);
    for (const other of [
      { medium: "print", printerId: "printer-2" },
      { medium: "email", recipient: "ana@example.com" },
      null,
    ] as const) {
      await expect(send(other)).rejects.toMatchObject({ code: "submission.id_reused" });
    }
    expect(core.issued).toHaveLength(1);
  });

  it("answers a retry naming no way with the first payment, though a way has since appeared", async () => {
    const { core, createdBy, recordedBy } = await setupPaymentVenue();
    const id = await acmeBooking(createdBy);
    const input = {
      amount: decimal("1000.00"),
      place: "outside_waitron",
      receivedOn: "2026-12-05",
      invoice: { kind: "ticket" } as const,
      recordedBy,
      submissionId: randomUUID(),
    };
    const send = () => scoped((tx) => recordBookingAdvance(tx, id, input, core.bookingAdvances));
    const first = await send();
    core.ways = { ...core.ways, emailAvailable: true };
    expect(await send()).toEqual(first);
    expect(core.issued).toHaveLength(1);
  });

  it("asks core for no table when the booking has none", async () => {
    const { core, createdBy, recordedBy } = await setupPaymentVenue();
    const id = await acmeBooking(createdBy);
    await scoped((tx) =>
      recordBookingAdvance(
        tx,
        id,
        {
          amount: decimal("1000.00"),
          place: "outside_waitron",
          receivedOn: "2026-12-05",
          invoice: { kind: "ticket" },
          recordedBy,
          submissionId: randomUUID(),
        },
        core.bookingAdvances,
      ),
    );
    expect(core.issued.map((req) => req.tableId)).toEqual([null]);
  });

  it.each(["seated", "completed", "no_show", "cancelled", "requested"] as const)(
    "refuses a %s booking and asks core for nothing",
    async (status) => {
      const { core, createdBy, recordedBy } = await setupPaymentVenue();
      const id = await seedBooking(createdBy, status);
      await expect(
        scoped((tx) =>
          recordBookingAdvance(
            tx,
            id,
            {
              amount: decimal("1000.00"),
              place: "outside_waitron",
              receivedOn: "2026-12-05",
              invoice: { kind: "ticket" },
              recordedBy,
              submissionId: randomUUID(),
            },
            core.bookingAdvances,
          ),
        ),
      ).rejects.toMatchObject({ code: "booking.invalid_transition", params: { bookingId: id } });
      expect(core.issued).toEqual([]);
      expect(await db.select().from(bookingAdvances)).toEqual([]);
    },
  );

  it("refuses an unknown booking", async () => {
    const { core, recordedBy } = await setupPaymentVenue();
    const id = randomUUID();
    await expect(
      scoped((tx) =>
        recordBookingAdvance(
          tx,
          id,
          {
            amount: decimal("1000.00"),
            place: "outside_waitron",
            receivedOn: "2026-12-05",
            invoice: { kind: "ticket" },
            recordedBy,
            submissionId: randomUUID(),
          },
          core.bookingAdvances,
        ),
      ),
    ).rejects.toMatchObject({ code: "booking.not_found", params: { bookingId: id } });
    expect(core.issued).toEqual([]);
  });

  it("lists each booking's payments as core describes them, and none for a booking without", async () => {
    const { core, createdBy, recordedBy } = await setupPaymentVenue();
    const paid = await acmeBooking(createdBy);
    const unpaid = await acmeBooking(createdBy);
    const { saleId } = await scoped((tx) =>
      recordBookingAdvance(
        tx,
        paid,
        {
          amount: decimal("1000.00"),
          place: "outside_waitron",
          receivedOn: "2026-12-05",
          invoice: { kind: "full", recipient: ACME },
          recordedBy,
          submissionId: randomUUID(),
        },
        core.bookingAdvances,
      ),
    );
    const listed = await scoped((tx) =>
      listBookings(tx, { date: "2026-12-14" }, core.bookingAdvances),
    );
    expect(Object.fromEntries(listed.map((b) => [b.id, b.payments]))).toEqual({
      [paid]: [
        {
          saleId,
          place: "outside_waitron",
          documentSaleId: saleId,
          invoiceNumber: "F/1",
          issuedOn: "2026-12-07",
          total: "1000.00",
          kind: "full",
          waiting: true,
          left: "1000.00",
          outcome: null,
          correctiveGoes: "none",
          usedOn: null,
        },
      ],
      [unpaid]: [],
    });
  });

  it("reads how a corrective would go for every waiting payment, whatever the booking's status", async () => {
    const { core, createdBy, recordedBy } = await setupPaymentVenue();
    const byStatus = {} as Record<"booked" | "seated" | "completed" | "no_show", string>;
    for (const status of ["booked", "seated", "completed", "no_show"] as const) {
      const id = await acmeBooking(createdBy);
      await scoped((tx) =>
        recordBookingAdvance(
          tx,
          id,
          {
            amount: decimal("40.00"),
            place: "outside_waitron",
            receivedOn: "2026-12-05",
            invoice: { kind: "ticket" },
            recordedBy,
            submissionId: randomUUID(),
          },
          core.bookingAdvances,
        ),
      );
      await scoped((tx) => tx.update(bookings).set({ status }).where(eq(bookings.id, id)));
      byStatus[status] = id;
    }
    const listed = await scoped((tx) =>
      listBookings(tx, { date: "2026-12-14" }, core.bookingAdvances),
    );
    const read = new Map(
      listed.map((b) => [b.id, b.payments.map((p) => [p.waiting, p.correctiveGoes])]),
    );
    expect(
      Object.fromEntries(Object.entries(byStatus).map(([s, id]) => [s, read.get(id)])),
    ).toEqual({
      booked: [[true, "none"]],
      seated: [[true, "none"]],
      completed: [[true, "none"]],
      no_show: [[true, "none"]],
    });
  });
});

describe("a table off the layout in force on the booking's day", () => {
  it("refuses a booking at a table its day's layout leaves out, naming that layout, and stores nothing", async () => {
    const { createdBy } = await setupVenue();
    const tableId = await makeTable();
    const slots: unknown[] = [];
    const offLayout: CoreServices["bookingTableOffLayout"] = async (_tx, slot) => {
      slots.push(slot);
      return "Summer terrace";
    };
    await expect(
      scoped((tx) =>
        createBooking(
          tx,
          {
            bookingDate: "2026-08-20",
            bookingTime: "20:00",
            partySize: 2,
            contactName: "Taylor",
            tableId,
            createdBy,
          },
          offLayout,
        ),
      ),
    ).rejects.toMatchObject({
      code: "booking.table_off_layout",
      params: { field: "tableId", layoutName: "Summer terrace" },
    });
    expect(slots).toEqual([{ tableId, date: "2026-08-20", time: "20:00:00" }]);
    const count = await db.execute<{ n: number }>(sql`select count(*) as n from bookings`);
    expect(count.rows[0]!.n).toBe(0);
  });

  it("moves a booking without a table to another day without asking about any layout", async () => {
    const { createdBy } = await setupVenue();
    const { id } = await scoped((tx) =>
      createBooking(tx, {
        bookingDate: "2026-08-20",
        bookingTime: "20:00",
        partySize: 2,
        contactName: "Taylor",
        createdBy,
      }),
    );
    const asked: unknown[] = [];
    await scoped((tx) =>
      updateBooking(tx, id, { bookingDate: "2026-08-21" }, async (_tx, slot) => {
        asked.push(slot);
        return "Summer terrace";
      }),
    );
    expect(asked).toEqual([]);
    expect((await scoped((tx) => getBooking(tx, id)))!).toMatchObject({
      bookingDate: "2026-08-21",
      businessDay: "2026-08-21",
      arrivesAt: "2026-08-21T20:00:00.000Z",
      untilAt: "2026-08-21T22:00:00.000Z",
      tables: [],
    });
  });
});

describe("no-show and cancel with a booking's payments", () => {
  async function paidVenue() {
    await seedVenue(db, { name: "Front counter", invoiceLocales: ["es-ES"] });
    const core = fakeCore({ nodeId: await seedNode(db) });
    const createdBy = await seedPerson(db);
    const by: BookingCloser = {
      core: core.bookingAdvances,
      payments: [],
      managementSessionId: "session-1",
      personId: createdBy,
    };
    const paidBooking = async () => {
      const id = await seedBooking(createdBy, "booked");
      const { saleId } = await scoped((tx) =>
        recordBookingAdvance(
          tx,
          id,
          {
            amount: decimal("40.00"),
            place: "outside_waitron",
            receivedOn: "2026-08-10",
            invoice: { kind: "ticket" },
            recordedBy: createdBy,
            submissionId: randomUUID(),
          },
          core.bookingAdvances,
        ),
      );
      const [payment] = await scoped((tx) => core.bookingAdvances.describeAdvances(tx, [saleId]));
      const payments = [{ saleId, amount: payment!.left!, invoiceNumber: payment!.invoiceNumber }];
      return { id, saleId, payments };
    };
    return { core, createdBy, by, paidBooking };
  }

  const statusOf = async (id: string) => (await scoped((tx) => getBooking(tx, id)))!.status;

  it("no-show keeping a waiting payment calls the seat with what was confirmed and kept, after the status change", async () => {
    const { core, createdBy, by, paidBooking } = await paidVenue();
    const { id, saleId, payments } = await paidBooking();
    const seen: string[] = [];
    const credit = core.bookingAdvances.creditBookingAdvances;
    const watched = {
      ...by,
      payments,
      deposit: "keep" as const,
      core: {
        creditBookingAdvances: async (tx: Transaction, req: CreditBookingAdvancesRequest) => {
          seen.push((await getBooking(tx, id))!.status);
          return credit(tx, req);
        },
      },
    };
    await scoped((tx) => markNoShow(tx, id, watched));
    expect(seen).toEqual(["no_show"]);
    expect(core.credited).toEqual([
      {
        saleIds: [saleId],
        payments,
        outcome: "kept",
        authz: { managementSessionId: "session-1" },
        personId: createdBy,
      },
    ]);
    expect(await statusOf(id)).toBe("no_show");
  });

  it("the seat's refusal leaves it booked", async () => {
    const { core, by, paidBooking } = await paidVenue();
    const { id, payments } = await paidBooking();
    const refusing = {
      ...by,
      payments,
      core: {
        ...core.bookingAdvances,
        creditBookingAdvances: () => Promise.reject(new Error("filing refused")),
      },
    };
    await expect(
      scoped((tx) => markNoShow(tx, id, { ...refusing, deposit: "keep" })),
    ).rejects.toThrow("filing refused");
    await expect(
      scoped((tx) => cancelBooking(tx, id, { ...refusing, deposit: "keep" })),
    ).rejects.toThrow("filing refused");
    expect(await statusOf(id)).toBe("booked");
  });

  it("a close confirming nothing while a payment waits is refused booking.payments_changed and stays booked", async () => {
    const { core, by, paidBooking } = await paidVenue();
    const { id } = await paidBooking();
    await expect(scoped((tx) => markNoShow(tx, id, by))).rejects.toMatchObject({
      code: "booking.payments_changed",
    });
    await expect(scoped((tx) => cancelBooking(tx, id, by))).rejects.toMatchObject({
      code: "booking.payments_changed",
    });
    expect(await statusOf(id)).toBe("booked");
    expect(core.credited).toEqual([]);
  });

  it.each([
    ["cancel", cancelBooking],
    ["no-show", markNoShow],
  ] as const)(
    "%s naming payments with no deposit is refused field deposit, stays booked and credits nothing",
    async (_verb, close) => {
      const { core, by, paidBooking } = await paidVenue();
      const { id, payments } = await paidBooking();
      await expect(scoped((tx) => close(tx, id, { ...by, payments }))).rejects.toMatchObject({
        code: "management.request_invalid",
        params: { field: "deposit" },
      });
      expect(await statusOf(id)).toBe("booked");
      expect(core.credited).toEqual([]);
    },
  );

  it("no-show with give_back calls the seat with given_back", async () => {
    const { core, createdBy, by, paidBooking } = await paidVenue();
    const { id, saleId, payments } = await paidBooking();
    await scoped((tx) => markNoShow(tx, id, { ...by, payments, deposit: "give_back" }));
    expect(await statusOf(id)).toBe("no_show");
    expect(core.credited).toEqual([
      {
        saleIds: [saleId],
        payments,
        outcome: "given_back",
        authz: { managementSessionId: "session-1" },
        personId: createdBy,
      },
    ]);
  });

  it("a booking with no payment, or none waiting, closes confirming nothing and credits nothing", async () => {
    const { core, createdBy, by, paidBooking } = await paidVenue();
    const unpaid = await seedBooking(createdBy, "booked");
    await scoped((tx) => markNoShow(tx, unpaid, by));
    expect(await statusOf(unpaid)).toBe("no_show");

    const { id, payments } = await paidBooking();
    await scoped((tx) => markNoShow(tx, id, { ...by, payments, deposit: "keep" }));
    const again = await paidBooking();
    await scoped((tx) =>
      cancelBooking(tx, again.id, { ...by, payments: again.payments, deposit: "keep" }),
    );
    const creditedBefore = core.credited.length;
    // The payments now credited are no longer waiting.
    const reopen = (bookingId: string) =>
      db.execute(sql`update bookings set status = 'booked' where id = ${bookingId}`);
    await reopen(id);
    await reopen(again.id);
    await scoped((tx) => markNoShow(tx, id, by));
    await scoped((tx) => cancelBooking(tx, again.id, by));
    expect(await statusOf(id)).toBe("no_show");
    expect(await statusOf(again.id)).toBe("cancelled");
    expect(core.credited).toHaveLength(creditedBefore);
  });

  it("cancel with give_back calls the seat with given_back, and keep with kept", async () => {
    const { core, createdBy, by, paidBooking } = await paidVenue();
    const given = await paidBooking();
    const kept = await paidBooking();
    const givenShown = given.payments;
    const keptShown = kept.payments;
    await scoped((tx) =>
      cancelBooking(tx, given.id, { ...by, payments: givenShown, deposit: "give_back" }),
    );
    await scoped((tx) =>
      cancelBooking(tx, kept.id, { ...by, payments: keptShown, deposit: "keep" }),
    );
    expect(await statusOf(given.id)).toBe("cancelled");
    expect(core.credited).toEqual([
      {
        saleIds: [given.saleId],
        payments: givenShown,
        outcome: "given_back",
        authz: { managementSessionId: "session-1" },
        personId: createdBy,
      },
      {
        saleIds: [kept.saleId],
        payments: keptShown,
        outcome: "kept",
        authz: { managementSessionId: "session-1" },
        personId: createdBy,
      },
    ]);
  });
});
