import { randomUUID } from "node:crypto";
import { eq } from "drizzle-orm";
import { beforeEach, describe, expect, it } from "vitest";
import {
  departments,
  floorZones,
  menuPeriods,
  menus,
  saveVenueFields,
  withTransaction,
  type Transaction,
} from "@waitron/db";
import { seedVenue, seedZone } from "@waitron/db/testing/seed.js";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import { CALENDAR_COLOURS } from "@waitron/shared";
import { bookingProfiles } from "../schema/booking-profiles.js";
import { STARTER_BOOKING_PROFILE_NAMES } from "../starter-content.js";
import { BOOKINGS_TEST_MIGRATIONS } from "../testing/migrations.js";
import { STANDARD_PROFILE, type BookingProfileInput } from "./profile.js";
import {
  createProfile,
  deleteProfile,
  listProfiles,
  readProfile,
  saveProfile,
  storeStandardProfile,
} from "./profiles.js";

const suite = useVenueDb({ migrations: BOOKINGS_TEST_MIGRATIONS, timeoutMs: 60_000 });
const inTx = <T>(run: (tx: Transaction) => Promise<T>) => withTransaction(suite.db, run);

const NOW = new Date("2027-01-04T12:00:00Z");
let room: string;
let bar: string;

async function department(name: string): Promise<string> {
  const [row] = await suite.db.insert(departments).values({ name, tradingName: name }).returning();
  return row!.id;
}

const zoneIn = async (departmentId: string) =>
  (await seedZone(suite.db, { name: randomUUID(), departmentId })).id;

const open = (zoneId: string) => ({ zoneId, sizes: [], walkInTables: 0 });
const busy = (over: Partial<BookingProfileInput> = {}): BookingProfileInput => ({
  ...STANDARD_PROFILE,
  name: "Busy",
  ...over,
});
const names = async (departmentId: string) =>
  (await inTx((tx) => listProfiles(tx, departmentId))).map(({ name }) => name);
const stored = () => suite.db.select().from(bookingProfiles);

async function periodColoured(departmentId: string, colour: (typeof CALENDAR_COLOURS)[number]) {
  const [menu] = await suite.db.insert(menus).values({ name: randomUUID() }).returning();
  await suite.db
    .insert(menuPeriods)
    .values({ departmentId, name: randomUUID(), menuId: menu!.id, colour });
}

beforeEach(async () => {
  await seedVenue(suite.db, { name: "Casa Delgado", invoiceLocales: ["en-GB"] });
  await withTransaction(suite.db, (tx) => saveVenueFields(tx, { staffLanguage: "en" }, null));
  room = await department("Room");
  bar = await department("Bar");
});

describe("a department nobody has set up", () => {
  it("reads as having the standard profile, and reading stores nothing", async () => {
    const profile = { ...STANDARD_PROFILE, id: room, departmentId: room, colour: "blue" };
    expect(await inTx((tx) => listProfiles(tx, room))).toEqual([profile]);
    expect(await inTx((tx) => readProfile(tx, room, room))).toEqual(profile);
    expect(await stored()).toEqual([]);
  });

  it("stores what was read, once", async () => {
    const read = await inTx((tx) => listProfiles(tx, room));
    await inTx((tx) => storeStandardProfile(tx, room));
    await inTx((tx) => storeStandardProfile(tx, room));
    expect(await stored()).toEqual(read);
  });

  it("names it in the venue's staff language", async () => {
    await inTx((tx) => saveVenueFields(tx, { staffLanguage: "es" }, null));
    expect(await names(room)).toEqual([STARTER_BOOKING_PROFILE_NAMES.Standard.es]);
  });

  it("keeps it when a second profile is added or it is changed", async () => {
    await inTx((tx) => createProfile(tx, room, busy()));
    await inTx((tx) => saveProfile(tx, bar, bar, busy({ name: "Quiet" })));
    expect(await names(room)).toEqual(["Busy", "Standard"]);
    expect(await inTx((tx) => listProfiles(tx, bar))).toEqual([
      expect.objectContaining({ id: bar, name: "Quiet" }),
    ]);
  });

  it("has it again after the last profile is deleted, not before", async () => {
    const { id } = await inTx((tx) => createProfile(tx, room, busy()));
    await inTx((tx) => deleteProfile(tx, room, room, NOW));
    expect(await names(room)).toEqual(["Busy"]);
    await inTx((tx) => deleteProfile(tx, room, id, NOW));
    expect(await names(room)).toEqual(["Standard"]);
    await inTx((tx) => deleteProfile(tx, room, room, NOW));
    expect(await names(room)).toEqual(["Standard"]);
  });
});

describe("colours", () => {
  it("starts with one no profile or period of the department uses", async () => {
    const [first] = await inTx((tx) => listProfiles(tx, room));
    await periodColoured(room, first!.colour as (typeof CALENDAR_COLOURS)[number]);
    await periodColoured(bar, "green");
    await inTx((tx) => createProfile(tx, bar, busy({ colour: "green" })));
    const [standard] = await inTx((tx) => listProfiles(tx, room));
    const added = await inTx((tx) => createProfile(tx, room, busy()));
    expect(new Set([first!.colour, standard!.colour, added.colour]).size).toBe(3);
    expect([standard!.colour, added.colour]).toContain("green");
  });

  it("starts with any once all are used, and a save without one keeps it", async () => {
    for (const colour of CALENDAR_COLOURS) await periodColoured(room, colour);
    const { id, colour } = await inTx((tx) => createProfile(tx, room, busy()));
    expect(CALENDAR_COLOURS).toContain(colour);
    await inTx((tx) => saveProfile(tx, room, id, busy({ colour: "lime" })));
    const saved = await inTx((tx) => saveProfile(tx, room, id, busy({ largestParty: 6 })));
    expect(saved).toMatchObject({ colour: "lime", largestParty: 6 });
  });
});

describe("names", () => {
  it("are unique in the department", async () => {
    const { id } = await inTx((tx) => createProfile(tx, room, busy()));
    const taken = (name: string) => ({ code: "booking_profile.name_taken", params: { name } });
    await expect(inTx((tx) => createProfile(tx, room, busy()))).rejects.toMatchObject(
      taken("Busy"),
    );
    await expect(
      inTx((tx) => saveProfile(tx, room, id, busy({ name: "Standard" }))),
    ).rejects.toMatchObject(taken("Standard"));
    for (const name of ["Busy", "almost full"])
      await inTx((tx) => createProfile(tx, bar, busy({ name })));
    expect(await names(bar)).toEqual(["almost full", "Busy", "Standard"]);
  });
});

describe("zones", () => {
  const refusal = { code: "booking_profile.invalid", params: { field: "zones" } };

  it("must be active zones of the department", async () => {
    const closed = await zoneIn(room);
    await suite.db.update(floorZones).set({ active: false }).where(eq(floorZones.id, closed));
    for (const zoneId of [closed, await zoneIn(bar), randomUUID()]) {
      const zones = [open(await zoneIn(room)), open(zoneId)];
      await expect(inTx((tx) => createProfile(tx, room, busy({ zones })))).rejects.toMatchObject(
        refusal,
      );
      await expect(
        inTx((tx) => saveProfile(tx, room, room, busy({ zones }))),
      ).rejects.toMatchObject(refusal);
    }
  });

  it("leave the profile when removed or moved, and the last leaves it with none", async () => {
    const [removed, moved] = [await zoneIn(room), await zoneIn(room)];
    const { id } = await inTx((tx) =>
      createProfile(tx, room, busy({ zones: [open(removed), open(moved)] })),
    );
    const zones = async () => (await inTx((tx) => readProfile(tx, room, id))).zones;
    expect(await zones()).toEqual([open(removed), open(moved)]);
    await suite.db.update(floorZones).set({ active: false }).where(eq(floorZones.id, removed));
    expect(await zones()).toEqual([open(moved)]);
    await suite.db.update(floorZones).set({ departmentId: bar }).where(eq(floorZones.id, moved));
    expect(await zones()).toEqual([]);
  });

  it("may be none only in a profile whose zones are all gone", async () => {
    const zoneId = await zoneIn(room);
    const none = busy({ zones: [] });
    await expect(inTx((tx) => createProfile(tx, room, none))).rejects.toMatchObject(refusal);
    const { id } = await inTx((tx) => createProfile(tx, room, busy({ zones: [open(zoneId)] })));
    for (const profileId of [id, room])
      await expect(inTx((tx) => saveProfile(tx, room, profileId, none))).rejects.toMatchObject(
        refusal,
      );
    await suite.db.update(floorZones).set({ active: false }).where(eq(floorZones.id, zoneId));
    await inTx((tx) => saveProfile(tx, room, id, { ...none, name: "Renamed" }));
    expect(await inTx((tx) => readProfile(tx, room, id))).toMatchObject({
      name: "Renamed",
      zones: [],
    });
  });
});

it("finds no profile of another department, and no department that is gone", async () => {
  const { id: profileId } = await inTx((tx) => createProfile(tx, bar, busy()));
  const missing = { code: "booking_profile.not_found", params: { profileId } };
  await expect(inTx((tx) => readProfile(tx, room, profileId))).rejects.toMatchObject(missing);
  await expect(inTx((tx) => saveProfile(tx, room, profileId, busy()))).rejects.toMatchObject(
    missing,
  );
  await expect(inTx((tx) => deleteProfile(tx, room, profileId, NOW))).rejects.toMatchObject(
    missing,
  );
  expect(await names(bar)).toEqual(["Busy", "Standard"]);

  await suite.db.update(departments).set({ active: false }).where(eq(departments.id, bar));
  const gone = { code: "department.not_found", params: { departmentId: bar } };
  await expect(inTx((tx) => listProfiles(tx, bar))).rejects.toMatchObject(gone);
  await expect(inTx((tx) => createProfile(tx, bar, busy()))).rejects.toMatchObject(gone);
});
