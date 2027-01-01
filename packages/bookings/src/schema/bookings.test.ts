import { bookingSlot } from "../testing/booking-slot.js";
import { eq, sql } from "drizzle-orm";
import { getTableConfig } from "drizzle-orm/sqlite-core";
import { describe, expect, it } from "vitest";
import {
  captureError,
  isRefusal,
  CHECK_VIOLATION,
  diningTables,
  engineErrorMessage,
  FOREIGN_KEY_VIOLATION,
  withTransaction,
  type Transaction,
} from "@waitron/db";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import {
  seedTaxpayer,
  seedPerson,
  seedVenueSettings,
  seedBusinessDay,
  seedZone,
} from "@waitron/db/testing/seed.js";
import { BOOKINGS_TEST_MIGRATIONS } from "../testing/migrations.js";
import { bookingTables, bookings } from "./bookings.js";

describe("the bookings Drizzle table config", () => {
  it("declares the booking and assignment keys, indexes and checks", () => {
    const config = getTableConfig(bookings);
    expect(config.columns.map((c) => c.name)).not.toContain("tenant_id");
    // The only place the keys' names are pinned: drizzle emits the keys unnamed and
    // `pragma foreign_key_list` reports no name, so `../migrations.test.ts` checks shapes only.
    expect(config.foreignKeys.map((fk) => fk.getName())).toEqual([
      "bookings_department_fk",
      "bookings_created_by_fk",
      "bookings_answered_by_fk",
      "bookings_wanted_zone_fk",
      "bookings_tab_fk",
    ]);
    const links = getTableConfig(bookingTables);
    expect(links.foreignKeys.map((fk) => fk.getName())).toEqual([
      "booking_tables_booking_fk",
      "booking_tables_table_fk",
    ]);
    expect(links.indexes.map((i) => i.config.name)).toEqual(["booking_tables_table_idx"]);
    expect(links.uniqueConstraints.map((u) => u.columns.map((c) => c.name))).toEqual([
      ["booking_id", "table_id"],
    ]);
    expect(config.uniqueConstraints).toEqual([]);
    expect(
      config.indexes.map((i) => [
        i.config.name,
        i.config.columns.map((c) => ("name" in c ? c.name : "")),
      ]),
    ).toEqual([
      ["bookings_date_idx", ["business_day", "arrives_at", "id"]],
      ["bookings_status_date_time_idx", ["status", "booking_date", "booking_time"]],
    ]);
    expect(config.checks.map((c) => c.name)).toEqual([
      "bookings_chosen_by_ck",
      "bookings_party_size_ck",
      "bookings_status_ck",
      "bookings_source_ck",
      "bookings_allergens_ck",
      "bookings_asks_ck",
      "bookings_asks_limit_ck",
      "bookings_created_by_ck",
    ]);
  });
});

// The foreign-key message is the same whichever key was broken, so the three key cases below are
// told apart only by which parent row each made absent.
const TABLE = "aaaaaaaa-0000-4000-8000-000000000009";
// The person recorded as the booking creator.
const CREATED_BY = "cccccccc-0000-4000-8000-000000000001";

describe("bookings schema (staff reservations — columns, CHECK, FKs)", () => {
  const suite = useVenueDb({ migrations: BOOKINGS_TEST_MIGRATIONS, timeoutMs: 60_000 });

  // Each test seeds its own parents: useVenueDb empties the data tables after each test.
  async function seedParents(): Promise<void> {
    await seedTaxpayer(suite.db);
    await seedPerson(suite.db, { id: CREATED_BY });
    await seedVenueSettings(suite.db, {
      name: "Loc A",
      invoiceLocales: ["es"],
    });
    await seedBusinessDay(suite.db, {});
    const zone = await seedZone(suite.db, { name: "Booking zone" });
    await suite.db.insert(diningTables).values({ id: TABLE, label: "A1", zoneId: zone!.id });
  }

  // Raw SQL, deliberately: it is the database's refusal that is under test.
  async function seedBooking(time: string, extra: Record<string, unknown> = {}): Promise<string> {
    return withTransaction(suite.db, async (tx: Transaction) => {
      const slot = await bookingSlot(tx, "2026-09-01", time);
      const cols: Record<string, unknown> = {
        // `id` and `created_at` are `$defaultFn` generators in JavaScript, not column DEFAULTs, so a
        // raw insert must name them.
        id: crypto.randomUUID(),
        created_at: new Date().toISOString(),
        department_id: slot.departmentId,
        business_day: slot.businessDay,
        arrives_at: slot.arrivesAt,
        until_at: slot.untilAt,
        booking_date: "2026-09-01",
        booking_time: time,
        party_size: 2,
        contact_name: "Ana",
        created_by: CREATED_BY,
        ...extra,
      };
      const keys = Object.keys(cols);
      const r = await tx.execute<{ id: string }>(
        sql`insert into bookings (${sql.join(
          keys.map((k) => sql.identifier(k)),
          sql`, `,
        )}) values (${sql.join(
          keys.map((k) => sql`${cols[k]}`),
          sql`, `,
        )}) returning id`,
      );
      return r.rows[0]!.id;
    });
  }

  it("exposes every column through the Drizzle export, with the status default", async () => {
    await seedParents();
    const id = await seedBooking("20:00");
    const [link] = await suite.db
      .insert(bookingTables)
      .values({ bookingId: id, tableId: TABLE, position: 0 })
      .returning();
    const [row] = await withTransaction(suite.db, (tx: Transaction) =>
      tx.select().from(bookings).where(eq(bookings.id, id)),
    );
    expect(row).not.toHaveProperty("tenantId");
    expect(row!.chosenBy).toBe("person");
    expect(row!.wantedZoneId).toBeNull();
    expect(link!.tableId).toBe(TABLE);
    expect(row!.bookingDate).toBe("2026-09-01");
    expect(row!.partySize).toBe(2);
    expect(row!.contactName).toBe("Ana");
    expect(row!.status).toBe("booked");
    expect(row!.createdBy).toBe(CREATED_BY);
    expect(row).toMatchObject({
      source: "staff",
      email: null,
      language: null,
      allergens: null,
      openEnded: false,
      untilSet: false,
      asks: null,
      asksLimit: null,
      answeredBy: null,
    });
    // A written status as well as the default.
    await withTransaction(suite.db, (tx: Transaction) =>
      tx.update(bookings).set({ status: "cancelled" }).where(eq(bookings.id, id)),
    );
    const [after] = await withTransaction(suite.db, (tx: Transaction) =>
      tx.select({ status: bookings.status }).from(bookings).where(eq(bookings.id, id)),
    );
    expect(after!.status).toBe("cancelled");
  });

  it("checks the creating person key", async () => {
    await seedParents();
    const error = await captureError(() => seedBooking("20:00", { created_by: "missing-person" }));
    expect(isRefusal(error, FOREIGN_KEY_VIOLATION)).toBe(true);
    expect(engineErrorMessage(error)).toBe("FOREIGN KEY constraint failed");
    await seedBooking("20:00");
  });

  it("checks the answering person key", async () => {
    await seedParents();
    const error = await captureError(() => seedBooking("20:00", { answered_by: "missing-person" }));
    expect(isRefusal(error, FOREIGN_KEY_VIOLATION)).toBe(true);
    expect(engineErrorMessage(error)).toBe("FOREIGN KEY constraint failed");
    const id = await seedBooking("20:00", { answered_by: CREATED_BY });
    const [row] = await suite.db.select().from(bookings).where(eq(bookings.id, id));
    expect(row!.answeredBy).toBe(CREATED_BY);
  });

  it("rejects a non-positive party_size (CHECK party_size > 0)", async () => {
    await seedParents();
    const e = await captureError(() => seedBooking("22:00", { party_size: 0 }));
    expect(e).toMatchObject({ errcode: CHECK_VIOLATION[0] }); // 275
    // The CHECK's message DOES carry its name here, unlike the foreign keys' — so this one case
    // can still say which constraint refused it.
    expect(engineErrorMessage(e)).toMatch(/bookings_party_size_ck/);
  });

  it.each([
    ["bookings_created_by_ck", { created_by: null }],
    ["bookings_source_ck", { source: "phone" }],
    ["bookings_allergens_ck", { allergens: "nuts" }],
    ["bookings_allergens_ck", { allergens: '{"nuts":true}' }],
    ["bookings_asks_ck", { asks: "weather" }],
    ["bookings_asks_limit_ck", { asks: "partySize" }],
    ["bookings_asks_limit_ck", { asks: "notice" }],
    ["bookings_asks_limit_ck", { asks: "always", asks_limit: 6 }],
    ["bookings_asks_limit_ck", { asks_limit: 6 }],
  ])("refuses, by %s, a row with %o", async (constraint, extra) => {
    await seedParents();
    const error = await captureError(() => seedBooking("21:00", extra));
    expect(error).toMatchObject({ errcode: CHECK_VIOLATION[0] });
    expect(engineErrorMessage(error)).toContain(constraint);
  });

  it.each([{ allergens: null }, { allergens: [] }, { allergens: ["nuts"] }])(
    "keeps a guest's own booking without a creator, with %o",
    async ({ allergens }) => {
      await seedParents();
      const id = await seedBooking("21:00", {
        source: "online",
        status: "requested",
        created_by: null,
        allergens: allergens && JSON.stringify(allergens),
      });
      const [row] = await suite.db.select().from(bookings).where(eq(bookings.id, id));
      expect(row).toMatchObject({ createdBy: null, status: "requested", allergens });
    },
  );

  it.each([
    { asks: "partySize", asksLimit: 6 },
    { asks: "notice", asksLimit: 2 },
    { asks: "always", asksLimit: null },
    { asks: null, asksLimit: null },
  ])("keeps why staff must answer, as %o", async ({ asks, asksLimit }) => {
    await seedParents();
    const id = await seedBooking("21:00", { asks, asks_limit: asksLimit });
    const [row] = await suite.db.select().from(bookings).where(eq(bookings.id, id));
    expect(row).toMatchObject({ asks, asksLimit });
  });

  it("rejects an unknown status (CHECK bookings_status_ck)", async () => {
    await seedParents();
    const e = await captureError(() => seedBooking("21:00", { status: "pencilled_in" }));
    expect(e).toMatchObject({ errcode: CHECK_VIOLATION[0] });
    expect(engineErrorMessage(e)).toMatch(/bookings_status_ck/);
  });

  it("refuses a table_id with no dining_tables row (booking_tables_table_fk)", async () => {
    await seedParents();
    const bookingId = await seedBooking("19:00");
    const e = await captureError(
      async () =>
        await suite.db
          .insert(bookingTables)
          .values({ bookingId, position: 0, tableId: "bbbbbbbb-0000-4000-8000-000000000009" }),
    );
    expect(e).toMatchObject({ errcode: FOREIGN_KEY_VIOLATION[0] }); // 787
    expect(engineErrorMessage(e)).toBe("FOREIGN KEY constraint failed");
  });

  it("refuses a tab_id with no working_orders row (bookings_tab_fk)", async () => {
    await seedParents();
    const e = await captureError(() =>
      seedBooking("18:00", { tab_id: "dddddddd-0000-4000-8000-000000000001" }),
    );
    expect(e).toMatchObject({ errcode: FOREIGN_KEY_VIOLATION[0] });
    expect(engineErrorMessage(e)).toBe("FOREIGN KEY constraint failed");
  });
});
