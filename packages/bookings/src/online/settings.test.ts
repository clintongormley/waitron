import { eq } from "drizzle-orm";
import { beforeEach, describe, expect, it } from "vitest";
import {
  departments,
  newId,
  readSettings,
  replaceTransferredSettings,
  withTransaction,
  type Transaction,
} from "@waitron/db";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import { seedPerson, seedVenue } from "@waitron/db/testing/seed.js";
import { createDepartment } from "@waitron/venue-service";
import { BOOKINGS_TEST_MIGRATIONS } from "../testing/migrations.js";
import {
  fillImportedOnlineBookingAddresses,
  ONLINE_BOOKING_SETTINGS,
  readOnlineBookingSettings,
  saveOnlineBookingSettings,
  type OnlineBookingSettings,
} from "./settings.js";

const suite = useVenueDb({ migrations: BOOKINGS_TEST_MIGRATIONS, timeoutMs: 60_000 });
const scoped = <T>(fn: (tx: Transaction) => Promise<T>) => withTransaction(suite.db, fn);

const STANDARD: OnlineBookingSettings = {
  enabled: false,
  opens: { kind: "daily", days: 60 },
  lastBookingMinutes: 60,
  lastChangeMinutes: 120,
  lateMinutes: 15,
  message: {},
};
const DEPARTMENT = "01234567-0123-4567-8123-0123456789ab";
const OTHER = "11234567-0123-4567-8123-0123456789ab";
const WEEKLY = { kind: "weekly", weekday: 1, at: "10:00", weeks: 4 };
const MONTHLY = { kind: "monthly", day: 1, at: "10:00", months: 1 };

const parse = (change: object) =>
  ONLINE_BOOKING_SETTINGS.parse({ [DEPARTMENT]: { ...STANDARD, ...change } });

describe("the checked values", () => {
  it.each<[string, object]>([
    ["1 day", { opens: { kind: "daily", days: 1 } }],
    ["365 days", { opens: { kind: "daily", days: 365 } }],
    ["2 weeks from Sunday", { opens: { ...WEEKLY, weekday: 0, weeks: 2 } }],
    ["52 weeks from Saturday", { opens: { ...WEEKLY, weekday: 6, weeks: 52, at: "23:59" } }],
    ["day 1, 1 month", { opens: MONTHLY }],
    ["day 31, 3 months", { opens: { ...MONTHLY, day: 31, months: 3, at: "00:00" } }],
    ["the shortest limits", { lastBookingMinutes: 0, lastChangeMinutes: 0, lateMinutes: 5 }],
    [
      "the longest limits",
      { lastBookingMinutes: 10080, lastChangeMinutes: 10080, lateMinutes: 120 },
    ],
    ["a message of 500 characters", { message: { en: "a".repeat(500) } }],
  ])("keeps %s", (_what, change) => {
    expect(parse(change)).toEqual({ ok: true, doc: { [DEPARTMENT]: { ...STANDARD, ...change } } });
  });

  it.each<[string, object]>([
    ["enabled", { enabled: "yes" }],
    ["opens", { opens: null }],
    ["opens", { opens: { kind: "yearly" } }],
    ["days", { opens: { kind: "daily", days: 0 } }],
    ["days", { opens: { kind: "daily", days: 366 } }],
    ["weekday", { opens: { ...WEEKLY, weekday: 7 } }],
    ["weekday", { opens: { ...WEEKLY, weekday: -1 } }],
    ["at", { opens: { ...WEEKLY, at: "24:00" } }],
    ["at", { opens: { ...MONTHLY, at: "9:00" } }],
    ["weeks", { opens: { ...WEEKLY, weeks: 1 } }],
    ["weeks", { opens: { ...WEEKLY, weeks: 53 } }],
    ["day", { opens: { ...MONTHLY, day: 0 } }],
    ["day", { opens: { ...MONTHLY, day: 32 } }],
    ["months", { opens: { ...MONTHLY, months: 0 } }],
    ["months", { opens: { ...MONTHLY, months: 4 } }],
    ["weeks", { opens: { kind: "daily", days: 60, weeks: 4 } }],
    ["lastBookingMinutes", { lastBookingMinutes: 1.5 }],
    ["lastBookingMinutes", { lastBookingMinutes: 10081 }],
    ["lastChangeMinutes", { lastChangeMinutes: -1 }],
    ["lastChangeMinutes", { lastChangeMinutes: 10081 }],
    ["lateMinutes", { lateMinutes: 4 }],
    ["lateMinutes", { lateMinutes: 121 }],
    ["message", { message: [] }],
    ["message", { message: { en: 5 } }],
    ["message", { message: { "not a language": "Hello" } }],
    ["message", { message: { en: "a".repeat(501) } }],
    ["address", { address: "eat/in" }],
    ["address", { address: 5 }],
    ["colour", { colour: "red" }],
  ])("refuses a wrong %s: %j", (field, change) => {
    expect(parse(change)).toEqual({ ok: false, field });
  });

  it("trims the message in each language and drops the empty ones", () => {
    expect(parse({ message: { en: `  ${"a".repeat(500)}\n`, ca: "   " } })).toMatchObject({
      doc: { [DEPARTMENT]: { message: { en: "a".repeat(500) } } },
    });
    const { doc } = parse({ message: { ca: "   " } }) as { doc: object };
    expect(doc).toEqual({ [DEPARTMENT]: STANDARD });
  });

  it("refuses one address for two departments, whatever its capitals", () => {
    const address = (value: string) => ({ ...STANDARD, address: value });
    expect(
      ONLINE_BOOKING_SETTINGS.parse({ [DEPARTMENT]: address("Bar"), [OTHER]: address("bar") }),
    ).toEqual({ ok: false, field: "address" });
    expect(parse({ address: "Bar" })).toMatchObject({ doc: { [DEPARTMENT]: { address: "bar" } } });
  });

  it("drops a department that is gone", () => {
    const doc = { [DEPARTMENT]: STANDARD, [OTHER]: STANDARD };
    expect(
      ONLINE_BOOKING_SETTINGS.clearMissing!(
        doc,
        (table, id) => table === "departments" && id === OTHER,
      ),
    ).toEqual({ [OTHER]: STANDARD });
  });
});

describe("a department's settings", () => {
  beforeEach(() => seedVenue(suite.db, { name: "Front counter", invoiceLocales: ["es-ES"] }));

  const twoDepartments = async (tx: Transaction) => ({
    personId: await seedPerson(tx),
    first: (await createDepartment(tx, { name: "Red Door" })).id,
    second: (await createDepartment(tx, { name: "Red Door!" })).id,
  });

  it("start with the standard figures and are saved for one department at a time", () =>
    scoped(async (tx) => {
      const { personId, first, second } = await twoDepartments(tx);
      expect(await readOnlineBookingSettings(tx, first)).toEqual({ revision: 0, doc: STANDARD });
      const doc = { ...STANDARD, lateMinutes: 30 };
      const saved = await saveOnlineBookingSettings(tx, first, {
        doc,
        expectedRevision: 0,
        personId,
      });
      expect(saved).toEqual({ revision: 1, doc });
      expect(await readOnlineBookingSettings(tx, first)).toEqual(saved);
      expect(await readOnlineBookingSettings(tx, second)).toEqual({ revision: 1, doc: STANDARD });
      await expect(
        saveOnlineBookingSettings(tx, second, { doc, expectedRevision: 0, personId }),
      ).rejects.toMatchObject({ code: "settings.out_of_date" });
      await expect(
        saveOnlineBookingSettings(tx, second, {
          doc: { ...doc, lateMinutes: 1 },
          expectedRevision: 1,
          personId,
        }),
      ).rejects.toMatchObject({
        code: "settings.invalid",
        params: { module: "online_booking", field: "lateMinutes" },
      });
    }));

  it("get different addresses once a second department takes bookings", () =>
    scoped(async (tx) => {
      const { personId, first, second } = await twoDepartments(tx);
      const doc = { ...STANDARD, enabled: true };
      const save = (id: string, expectedRevision: number) =>
        saveOnlineBookingSettings(tx, id, { doc, expectedRevision, personId });
      expect((await save(first, 0)).doc.address).toBeUndefined();
      const saved = await save(second, 1);
      const addresses = [
        (await readOnlineBookingSettings(tx, first)).doc.address,
        saved.doc.address,
      ];
      expect(addresses.sort()).toEqual(["red-door", "red-door-2"]);
    }));

  it("lose a closed department's entry at the next save, which frees its address", () =>
    scoped(async (tx) => {
      const { personId, first, second } = await twoDepartments(tx);
      const doc = { ...STANDARD, enabled: true };
      const save = (change: object, expectedRevision: number) =>
        saveOnlineBookingSettings(tx, second, {
          doc: { ...doc, ...change },
          expectedRevision,
          personId,
        });
      await saveOnlineBookingSettings(tx, first, {
        doc: { ...doc, address: "door" },
        expectedRevision: 0,
        personId,
      });
      await tx.update(departments).set({ active: false }).where(eq(departments.id, first));
      expect((await save({}, 1)).doc.address).toBeUndefined();
      expect((await save({ address: "door" }, 2)).doc.address).toBe("door");
      expect((await readSettings(tx, ONLINE_BOOKING_SETTINGS)).doc).toEqual({
        [second]: { ...doc, address: "door" },
      });
    }));

  it("get their addresses after an import", () =>
    scoped(async (tx) => {
      const { first, second } = await twoDepartments(tx);
      const doc = { ...STANDARD, enabled: true };
      await replaceTransferredSettings(
        tx,
        [ONLINE_BOOKING_SETTINGS],
        new Map([["online_booking", { [first]: { ...doc, address: "door" }, [second]: doc }]]),
      );
      await fillImportedOnlineBookingAddresses(tx);
      expect((await readSettings(tx, ONLINE_BOOKING_SETTINGS)).doc).toEqual({
        [first]: { ...doc, address: "door" },
        [second]: { ...doc, address: "red-door" },
      });
    }));

  it("are not found for an unknown or a closed department", () =>
    scoped(async (tx) => {
      const { personId, first } = await twoDepartments(tx);
      await tx.update(departments).set({ active: false }).where(eq(departments.id, first));
      for (const id of [first, newId()]) {
        const missing = { code: "department.not_found", params: { departmentId: id } };
        await expect(readOnlineBookingSettings(tx, id)).rejects.toMatchObject(missing);
        await expect(
          saveOnlineBookingSettings(tx, id, { doc: STANDARD, expectedRevision: 0, personId }),
        ).rejects.toMatchObject(missing);
      }
    }));
});
