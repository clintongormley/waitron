import { Hono } from "hono";
import { beforeEach, describe, expect, it } from "vitest";
import { departments, newId, settings as storedSettings, withTransaction } from "@waitron/db";
import { seedNode, seedVenue } from "@waitron/db/testing/seed.js";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import { hashPin, startManagementSession } from "@waitron/identity";
import { removeBuiltInPermissionForTest, seedPersons } from "@waitron/identity/test/person-rows.js";
import { MANAGEMENT_COOKIE } from "@waitron/server-kit";
import { BOOKINGS_ROUTES } from "../routes.js";
import { fakeCore } from "../testing/fake-core.js";
import { BOOKINGS_TEST_MIGRATIONS } from "../testing/migrations.js";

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
  ])("refuse the body %j", async (body, code, params = {}) => {
    expect(await send("PUT", settings(room), body)).toMatchObject({
      status: 400,
      body: { error: { code, params } },
    });
    expect(await send("GET", settings(room))).toMatchObject({ body: { revision: 0 } });
  });
});
