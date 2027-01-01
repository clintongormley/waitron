import { eq } from "drizzle-orm";
import { Hono } from "hono";
import { beforeEach, describe, expect, it } from "vitest";
import {
  departments,
  newId,
  seasons,
  settings as storedSettings,
  specialDayDates,
  specialDays,
  withTransaction,
} from "@waitron/db";
import { seedNode, seedVenue } from "@waitron/db/testing/seed.js";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import { hashPin, registerModulePermissions, startManagementSession } from "@waitron/identity";
import { removeBuiltInPermissionForTest, seedPersons } from "@waitron/identity/test/person-rows.js";
import { MANAGEMENT_COOKIE } from "@waitron/server-kit";
import { BOOKINGS_PERMISSIONS } from "../permissions.js";
import { BOOKINGS_ROUTES } from "../routes.js";
import { bookingPaintDays } from "../schema/booking-paint.js";
import { bookingProfiles } from "../schema/booking-profiles.js";
import { fakeCore } from "../testing/fake-core.js";
import { BOOKINGS_TEST_MIGRATIONS } from "../testing/migrations.js";
import { STANDARD_PROFILE, type BookingProfile } from "./profile.js";

registerModulePermissions(BOOKINGS_PERMISSIONS);

const suite = useVenueDb({ migrations: BOOKINGS_TEST_MIGRATIONS, timeoutMs: 60_000 });

let app: Hono;
let room: string;
let bar: string;
let manager: string;
let staff: string;

beforeEach(async () => {
  await seedVenue(suite.db, { name: "Casa Delgado", invoiceLocales: ["en-GB"] });
  const nodeId = await seedNode(suite.db);
  const rows = await suite.db
    .insert(departments)
    .values(["Room", "Bar"].map((name) => ({ name, tradingName: name })))
    .returning();
  [room, bar] = rows.map(({ id }) => id) as [string, string];
  const cookie = (role: "manager" | "staff") =>
    withTransaction(suite.db, async (tx) => {
      const [person] = await seedPersons(tx, {
        displayName: role,
        pinHash: hashPin("1234"),
        role,
      });
      const session = await startManagementSession(tx, {
        method: "password",
        personId: person!.id,
      });
      return `${MANAGEMENT_COOKIE}=${session.token}`;
    });
  manager = await cookie("manager");
  staff = await cookie("staff");
  app = new Hono();
  BOOKINGS_ROUTES.mount(app, { db: suite.db, cfg: {}, core: fakeCore({ nodeId }) }, () => {});
});

async function send(method: string, to: string, body?: unknown, cookie = manager) {
  const response = await app.request(to, {
    method,
    headers: { cookie, "content-type": "application/json" },
    ...(body === undefined ? {} : { body: typeof body === "string" ? body : JSON.stringify(body) }),
  });
  const text = await response.text();
  return { status: response.status, body: text === "" ? null : (JSON.parse(text) as unknown) };
}

const refused = (status: number, code: string) => ({ status, body: { error: { code } } });

describe("the online booking settings routes", () => {
  const settings = (departmentId: string) =>
    `/management-api/bookings/departments/${departmentId}/settings`;
  const doc = {
    enabled: true,
    opens: { kind: "weekly", weekday: 1, at: "10:00", weeks: 4 },
    lastBookingMinutes: 30,
    lastChangeMinutes: 90,
    lateMinutes: 20,
    message: { en: "Ring the bell" },
  };

  it("read and save one department's settings", async () => {
    expect(await send("GET", settings(room))).toMatchObject({
      status: 200,
      body: { revision: 0, doc: { enabled: false } },
    });
    const saved = { status: 200, body: { revision: 1, doc } };
    expect(await send("PUT", settings(room), { doc, expectedRevision: 0 })).toEqual(saved);
    expect(await send("GET", settings(room))).toEqual(saved);
    expect(await send("GET", settings(bar))).toMatchObject({
      status: 200,
      body: { revision: 1, doc: { enabled: false } },
    });
    expect(await send("PUT", settings(bar), { doc, expectedRevision: 1 })).toMatchObject({
      body: { doc: { address: "bar" } },
    });
    expect(await send("GET", settings(room))).toMatchObject({ body: { doc: { address: "room" } } });
    await send("PUT", settings(bar), { doc: { ...doc, enabled: false }, expectedRevision: 2 });
    expect(await send("GET", settings(room))).toEqual({ ...saved, body: { revision: 3, doc } });
  });

  it("refuse a save made from settings somebody has changed since", async () => {
    await send("PUT", settings(room), { doc, expectedRevision: 0 });
    const late = { doc: { ...doc, lateMinutes: 60 }, expectedRevision: 0 };
    expect(await send("PUT", settings(room), late)).toMatchObject(
      refused(409, "settings.out_of_date"),
    );
    expect(await send("GET", settings(room))).toMatchObject({ body: { revision: 1, doc } });
  });

  it("answer a stored document the code refuses with 500 settings.invalid", async () => {
    await suite.db.insert(storedSettings).values({
      module: "online_booking",
      version: 1,
      revision: 1,
      doc: { [room]: { ...doc, lateMinutes: 1 } },
    });
    expect(await send("GET", settings(room))).toEqual({
      status: 500,
      body: {
        error: {
          code: "settings.invalid",
          params: { module: "online_booking", field: "lateMinutes" },
        },
      },
    });
  });

  it("refuse a person without the permission", async () => {
    const denied = refused(403, "authorization.not_permitted");
    expect(await send("GET", settings(room), undefined, staff)).toMatchObject(denied);
    await withTransaction(suite.db, (tx) =>
      removeBuiltInPermissionForTest(tx, "manager", "venue.configure"),
    );
    expect(await send("PUT", settings(room), { doc, expectedRevision: 0 })).toMatchObject(denied);
    expect(await send("GET", settings(room))).toMatchObject({ status: 200, body: { revision: 0 } });
  });

  it("refuse an unknown department", async () => {
    const missing = refused(404, "department.not_found");
    expect(await send("GET", settings(newId()))).toMatchObject(missing);
    expect(await send("PUT", settings(newId()), { doc, expectedRevision: 0 })).toMatchObject(
      missing,
    );
  });

  it.each<[unknown, string, object?]>([
    ["{", "management.request_invalid"],
    [[], "management.request_invalid"],
    [{ doc }, "management.request_invalid"],
    [{ doc, expectedRevision: -1 }, "management.request_invalid"],
    [{ doc, expectedRevision: 0, other: 1 }, "management.request_invalid"],
    [{ expectedRevision: 0 }, "settings.invalid"],
    [
      { doc: { ...doc, lateMinutes: 1 }, expectedRevision: 0 },
      "settings.invalid",
      { module: "online_booking", field: "lateMinutes" },
    ],
    [
      { doc: { ...doc, address: "room" }, expectedRevision: 0 },
      "settings.invalid",
      { module: "online_booking", field: "address" },
    ],
  ])("refuse the body %j", async (body, code, params = {}) => {
    expect(await send("PUT", settings(room), body)).toMatchObject({
      status: 400,
      body: { error: { code, params } },
    });
    expect(await send("GET", settings(room))).toMatchObject({ body: { revision: 0 } });
  });
});

describe("the pause routes", () => {
  const PAUSES = "/management-api/bookings/pauses";
  const at = (departmentId: string, what = "pause") =>
    `/management-api/bookings/departments/${departmentId}/${what}`;
  const turn = async (departmentId: string, enabled: boolean, expectedRevision: number) => {
    const doc = {
      enabled,
      opens: { kind: "daily", days: 60 },
      lastBookingMinutes: 60,
      lastChangeMinutes: 120,
      lateMinutes: 15,
      message: {},
    };
    const saved = await send("PUT", at(departmentId, "settings"), { doc, expectedRevision });
    expect(saved.status).toBe(200);
  };
  const listed = (...rows: [departmentId: string, department: string, paused: boolean][]) => ({
    status: 200,
    body: rows.map(([departmentId, department, paused]) => ({ departmentId, department, paused })),
  });

  it("pause and resume one department, and say whether it takes online bookings", async () => {
    const is = (enabled: boolean, paused: boolean) => ({ status: 200, body: { enabled, paused } });
    await turn(room, true, 0);
    expect(await send("GET", PAUSES)).toEqual(listed([room, "Room", false]));
    expect(await send("POST", at(room), { paused: true })).toEqual(is(true, true));
    expect(await send("GET", PAUSES)).toEqual(listed([room, "Room", true]));
    expect(await send("POST", at(bar), { paused: false })).toEqual(is(false, false));
    expect(await send("POST", at(room), { paused: false })).toEqual(is(true, false));
    expect(await send("GET", PAUSES)).toEqual(listed([room, "Room", false]));
  });

  it("pause nothing while online booking is off, so that none starts when it is switched on", async () => {
    const isOff = { status: 200, body: { enabled: false, paused: false } };
    expect(await send("POST", at(room), { paused: true })).toEqual(isOff);
    await turn(room, true, 0);
    expect(await send("GET", PAUSES)).toEqual(listed([room, "Room", false]));

    await send("POST", at(room), { paused: true });
    await turn(room, false, 1);
    expect(await send("POST", at(room), { paused: false })).toEqual(isOff);
    await turn(room, true, 2);
    expect(await send("GET", PAUSES)).toEqual(listed([room, "Room", false]));
  });

  it("list the departments that take online bookings, the default one first, then by name", async () => {
    expect(await send("GET", PAUSES)).toEqual(listed());
    await turn(room, true, 0);
    await turn(bar, true, 1);
    await send("POST", at(room), { paused: true });
    expect(await send("GET", PAUSES)).toEqual(listed([bar, "Bar", false], [room, "Room", true]));
    await suite.db.update(departments).set({ isDefault: true }).where(eq(departments.id, room));
    expect(await send("GET", PAUSES)).toEqual(listed([room, "Room", true], [bar, "Bar", false]));
    await turn(room, false, 2);
    expect(await send("GET", PAUSES)).toEqual(listed([bar, "Bar", false]));
  });

  it("leave out a deleted department, and a pause of an earlier day", async () => {
    await turn(room, true, 0);
    await turn(bar, true, 1);
    await suite.db.insert(storedSettings).values({
      module: "online_booking_pause",
      version: 1,
      revision: 1,
      doc: { [bar]: { businessDay: "2020-01-01" } },
    });
    await suite.db.update(departments).set({ active: false }).where(eq(departments.id, room));
    expect(await send("GET", PAUSES)).toEqual(listed([bar, "Bar", false]));
  });

  it("refuse a person without the bookings permission", async () => {
    const denied = refused(403, "authorization.not_permitted");
    expect(await send("GET", PAUSES, undefined, staff)).toMatchObject(denied);
    expect(await send("POST", at(room), { paused: true }, staff)).toMatchObject(denied);
    // The manager keeps every other permission.
    await withTransaction(suite.db, (tx) =>
      removeBuiltInPermissionForTest(tx, "manager", "booking.manage"),
    );
    expect(await send("GET", PAUSES)).toMatchObject(denied);
    expect(await send("POST", at(room), { paused: true })).toMatchObject(denied);
    expect(await suite.db.select().from(storedSettings)).not.toContainEqual(
      expect.objectContaining({ module: "online_booking_pause" }),
    );
  });

  it("refuse an unknown department", async () => {
    const missing = refused(404, "department.not_found");
    expect(await send("POST", at(newId()), { paused: true })).toMatchObject(missing);
  });

  it.each([
    ["other", { paused: true, other: 1 }],
    ["paused", { paused: "yes" }],
    ["paused", {}],
  ])("refuse a wrong %s in the body", async (field, body) => {
    await turn(room, true, 0);
    expect(await send("POST", at(room), body)).toMatchObject({
      status: 400,
      body: { error: { code: "management.request_invalid", params: { field } } },
    });
    expect(await send("GET", PAUSES)).toEqual(listed([room, "Room", false]));
  });
});

const path = (departmentId: string, profileId?: string) =>
  `/management-api/bookings/departments/${departmentId}/profiles${profileId === undefined ? "" : `/${profileId}`}`;

const busy = { ...STANDARD_PROFILE, name: "Busy" };

describe("the booking profile routes", () => {
  it("list, create, save and delete a department's profiles", async () => {
    const created = await send("POST", path(room), busy);
    expect(created).toMatchObject({ status: 201, body: { ...busy, departmentId: room } });
    const { id, colour } = created.body as BookingProfile;

    const edit = { ...busy, largestParty: 8, accept: { kind: "always" } };
    const saved = { ...edit, id, colour, departmentId: room };
    expect(await send("PUT", path(room, id), edit)).toEqual({ status: 200, body: saved });
    expect(await send("GET", path(room))).toMatchObject({
      status: 200,
      body: { profiles: [saved, { name: "Standard", id: room }] },
    });

    expect(await send("DELETE", path(room, room))).toEqual({ status: 204, body: null });
    expect(await send("GET", path(room))).toEqual({
      status: 200,
      body: { profiles: [{ ...saved, painted: null }], mostGuests: null },
    });
  });

  it("refuse a person without the permission", async () => {
    const denied = refused(403, "authorization.not_permitted");
    expect(await send("GET", path(room), undefined, staff)).toMatchObject(denied);
    await withTransaction(suite.db, (tx) =>
      removeBuiltInPermissionForTest(tx, "manager", "venue.configure"),
    );
    expect(await send("GET", path(room))).toMatchObject({ status: 200 });
    expect(await send("POST", path(room), busy)).toMatchObject(denied);
    expect(await send("PUT", path(room, room), busy)).toMatchObject(denied);
    expect(await send("DELETE", path(room, room))).toMatchObject(denied);
    expect(await suite.db.select().from(bookingProfiles)).toEqual([]);
  });

  it("refuse another department's profile", async () => {
    const { id } = (await send("POST", path(bar), busy)).body as BookingProfile;
    const missing = refused(404, "booking_profile.not_found");
    expect(await send("PUT", path(room, id), busy)).toMatchObject(missing);
    expect(await send("DELETE", path(room, id))).toMatchObject(missing);
  });

  it("refuse a malformed body and a taken name, storing nothing", async () => {
    expect(await send("POST", path(room), "{")).toMatchObject({ status: 400 });
    expect(await send("POST", path(room), [])).toMatchObject(
      refused(400, "booking_profile.invalid"),
    );
    expect(await send("POST", path(room), { ...busy, name: "Standard" })).toMatchObject(
      refused(409, "booking_profile.name_taken"),
    );
    expect(await suite.db.select().from(bookingProfiles)).toEqual([]);
  });
});

describe("the painted booking hours routes", () => {
  const paint = (kind: string, id: string, departmentId = room) =>
    `/management-api/bookings/departments/${departmentId}/paint/${kind}/${id}`;
  let season: string;
  let special: string;
  let dateId: string;
  const blocks = () => [{ profileId: room, startsAt: "13:00", endsAt: "15:00" }];

  beforeEach(async () => {
    const { db } = suite;
    await db.delete(seasons);
    season = (await db.insert(seasons).values({ name: "All", startsOn: "01-01" }).returning())[0]!
      .id;
    special = (
      await db.insert(specialDays).values({ name: "Fair", repeatsYearly: false }).returning()
    )[0]!.id;
    dateId = (
      await db
        .insert(specialDayDates)
        .values({ specialDayId: special, date: "2099-01-13" })
        .returning()
    )[0]!.id;
  });

  it("save and read a season's week and a special day's dates", async () => {
    const week = { days: [{ weekday: 2, blocks: blocks() }] };
    const saved = await send("PUT", paint("seasons", season), week);
    expect(saved).toMatchObject({
      status: 200,
      body: { days: [0, 1, 2, 3, 4, 5, 6].map((weekday) => ({ weekday })) },
    });
    expect(saved.body).toMatchObject({ days: { 2: week.days[0] } });
    expect(await send("GET", paint("seasons", season))).toEqual(saved);

    const day = { dateId, date: "2099-01-13", seasonBlocks: blocks() };
    expect(await send("GET", paint("special-days", special))).toEqual({
      status: 200,
      body: { days: [{ ...day, blocks: null }] },
    });
    expect(
      await send("PUT", paint("special-days", special), { days: [{ dateId, blocks: [] }] }),
    ).toEqual({ status: 200, body: { days: [{ ...day, blocks: [] }] } });
    await send("PUT", paint("special-days", special), { days: [{ dateId, blocks: blocks() }] });
    const { id } = (await send("POST", path(room), busy)).body as BookingProfile;
    const painted = { seasons: ["All"], specialDays: [], dates: ["2099-01-13"] };
    expect(await send("GET", path(room))).toMatchObject({
      body: {
        profiles: [
          { id, painted: null },
          { id: room, painted },
        ],
      },
    });
    expect(await send("DELETE", path(room, room))).toMatchObject({
      status: 409,
      body: {
        error: { code: "booking_profile.painted", params: { name: "Standard", ...painted } },
      },
    });
  });

  it("refuse a person without the permission, and an id nothing has", async () => {
    const denied = refused(403, "authorization.not_permitted");
    const places = [paint("seasons", season), paint("special-days", special)];
    for (const place of places)
      expect(await send("GET", place, undefined, staff)).toMatchObject(denied);
    for (const [place, code] of [
      [paint("seasons", special), "season.not_found"],
      [paint("special-days", season), "special_day.not_found"],
    ] as const) {
      expect(await send("GET", place)).toMatchObject(refused(404, code));
      expect(await send("PUT", place, { days: [] })).toMatchObject(refused(404, code));
    }
    await withTransaction(suite.db, (tx) =>
      removeBuiltInPermissionForTest(tx, "manager", "venue.configure"),
    );
    for (const place of places) {
      expect(await send("GET", place)).toMatchObject({ status: 200 });
      expect(await send("PUT", place, { days: [] })).toMatchObject(denied);
    }
  });

  it("refuse a malformed body or a second day that cannot be saved, storing neither", async () => {
    const good = { weekday: 1, blocks: blocks() };
    const save = (body: unknown) => send("PUT", paint("seasons", season), body);
    const bad = refused(400, "management.request_invalid");
    for (const body of [
      {},
      { days: [good, 7] },
      { days: [good, { weekday: 7, blocks: [] }] },
      { days: [good, { weekday: 1, blocks: [] }] },
      { days: [good, { weekday: 2, blocks: null }] },
      { days: [good, { ...good, dateId }] },
      { days: [good, { weekday: 2, blocks: [{ ...blocks()[0], profileId: 7 }] }] },
      { days: [good], other: 1 },
    ])
      expect(await save(body), JSON.stringify(body)).toMatchObject(bad);
    const { id } = (await send("POST", path(bar), busy)).body as BookingProfile;
    const theirs = [{ ...blocks()[0], profileId: id }];
    expect(await save({ days: [good, { weekday: 2, blocks: theirs }] })).toMatchObject(
      refused(404, "booking_profile.not_found"),
    );
    expect(await suite.db.select().from(bookingPaintDays)).toEqual([]);
  });
});
