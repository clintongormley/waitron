import { seedRosterWeek } from "@waitron/workforce/test/fixtures.js";
import { seedPersons } from "@waitron/identity/test/person-rows.js";
import { seedDeviceProfiles, seedBusinessDay } from "@waitron/db/testing/seed.js";
import { randomUUID } from "node:crypto";
import { eq } from "drizzle-orm";
import { Hono } from "hono";
import { describe, expect, it, vi } from "vitest";
import { createRequest, LiveData, QueryController } from "@waitron/dashboard-kit";
import { StaffingApi } from "./dashboard/client.js";
import {
  dayCutoverChanges,
  CORE_MIGRATIONS,
  menus,
  kitchenStations,
  withTransaction,
} from "@waitron/db";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import {
  hashPin,
  persons,
  registerModulePermissions,
  startManagementSession,
  type BuiltInRoleKey,
} from "@waitron/identity";
import type { ModuleRouteContext } from "@waitron/module";
import { MANAGEMENT_COOKIE, type Logger } from "@waitron/server-kit";
import {
  seasons,
  departments,
  menuPeriods,
  openingHours,
  specialDayDates,
  specialDays,
} from "@waitron/venue-service";
import { WORKFORCE_MIGRATIONS, shifts, WorkforceBackend } from "@waitron/workforce";
import { seedVenueWithStaff } from "../test/seed.js";
import { STAFFING_PERMISSIONS } from "./permissions.js";
import { STAFFING_ROUTES } from "./routes.js";
import type { RotaWeek, StaffingMonth, StaffRole } from "./staffing-types.js";
import type { AreaRef, StaffingBlock } from "./slots.js";

registerModulePermissions(STAFFING_PERMISSIONS);

const suite = useVenueDb({
  migrations: [CORE_MIGRATIONS, WORKFORCE_MIGRATIONS],
});

const BASE = "/management-api/staffing/staff-roles";
const noopLog: Logger = () => {};

async function routed() {
  const venue = await seedVenueWithStaff(suite.db);
  const cookies = await withTransaction(suite.db, async (tx) => {
    const session = async (personRole: BuiltInRoleKey) => {
      const [row] = await seedPersons(tx, {
        jobRoles: [],
        displayName: `${personRole} ${randomUUID()}`,
        pinHash: hashPin("1234"),
        role: personRole,
      });
      return `${MANAGEMENT_COOKIE}=${(await startManagementSession(tx, { method: "password", personId: row!.id })).token}`;
    };
    return {
      manager: await session("manager"),
      supervisor: await session("supervisor"),
      staff: await session("staff"),
    };
  });
  const app = new Hono();
  STAFFING_ROUTES.mount(
    app,
    { db: suite.db, cfg: {}, core: {} as ModuleRouteContext["core"] },
    noopLog,
  );
  const call = (
    method: "GET" | "POST" | "PUT" | "PATCH" | "DELETE",
    path: string,
    cookie: string,
    body?: unknown,
  ) =>
    app.request(path, {
      method,
      headers: {
        cookie,
        ...(body === undefined ? {} : { "content-type": "application/json" }),
      },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
  const send = (
    method: "GET" | "POST" | "PUT" | "PATCH" | "DELETE",
    path: string,
    cookie: string,
    body?: unknown,
  ) => call(method, `${BASE}${path}`, cookie, body);
  const create = async (name: string) => {
    const response = await send("POST", "", cookies.manager, { name, colour: "blue" });
    expect(response.status).toBe(201);
    return (await response.json()) as StaffRole;
  };
  return { ...venue, ...cookies, app, call, send, create };
}

function venueAreas(r: Awaited<ReturnType<typeof routed>>) {
  return [
    { area: { kind: "department", id: r.departmentId }, name: "Dining room" },
    { area: { kind: "station", id: r.stationId }, name: "Grill" },
  ];
}

async function displayNameOf(personId: string): Promise<string> {
  const [row] = await suite.db
    .select({ displayName: persons.displayName })
    .from(persons)
    .where(eq(persons.id, personId));
  return row!.displayName;
}

async function answers(response: Response, status: number, body?: unknown) {
  expect(response.status).toBe(status);
  if (body !== undefined) expect(await response.json()).toEqual(body);
}

const refusal = (code: string, params: Record<string, unknown>) => ({ error: { code, params } });

function liveClient(r: Awaited<ReturnType<typeof routed>>) {
  const data = new LiveData();
  const client = new StaffingApi(
    createRequest({
      fetchImpl: ((path: string, init: RequestInit) =>
        r.app.request(path, {
          ...init,
          headers: { ...init.headers, cookie: r.manager },
        })) as typeof fetch,
    }),
  );
  const queries = new QueryController(
    { addController: vi.fn(), requestUpdate: vi.fn() } as unknown as ConstructorParameters<
      typeof QueryController
    >[0],
    () => data,
    vi.fn(),
  );
  return { client, queries, data };
}

describe("the staff-role routes", () => {
  it("feeds painters no holder names while the ordinary feed keeps names", async () => {
    const r = await routed();
    const role = await r.create("Waiter");
    await r.send("PUT", `/${role.id}/holders`, r.manager, { personIds: [r.ana] });
    const { client, queries } = liveClient(r);
    const ordinary = vi.fn();
    const painter = vi.fn();
    try {
      await client.watchStaffRoles(queries, ordinary);
      await client.watchStaffRoles(queries, painter, "painter-staff-roles");
      const named = {
        staffRoles: [
          { ...role, holderIds: [r.ana], holderNames: [await displayNameOf(r.ana)], places: [] },
        ],
        areas: venueAreas(r),
      };
      expect(ordinary).toHaveBeenCalledWith(named);
      expect(painter).toHaveBeenCalledWith([{ ...role, holderIds: [r.ana] }]);
      await answers(await r.send("GET", "?holderNames=0", r.manager), 200, named);
    } finally {
      queries.hostDisconnected();
    }
  });

  it("reads profiles left empty only with schedule.manage", async () => {
    const r = await routed();
    const role = await r.create("Team");
    const [profile] = await withTransaction(suite.db, (tx) =>
      seedDeviceProfiles(tx, { name: "Front till", formFactor: "pos", admitted: [role.id] }),
    );
    const path = `/${role.id}/empty-devices`;
    await answers(await r.send("GET", path, ""), 401);
    await answers(
      await r.send("GET", path, r.supervisor),
      403,
      refusal("authorization.not_permitted", { permission: "schedule.manage" }),
    );
    await answers(await r.send("GET", path, r.manager), 200, {
      profiles: [{ id: profile!.id, name: "Front till" }],
    });
    await answers(await r.send("GET", `/${randomUUID()}/empty-devices`, r.manager), 404);
  });

  it("creates a role and lists it to a viewer", async () => {
    const r = await routed();
    const response = await r.send("POST", "", r.manager, { name: " Waiter ", colour: "green" });
    expect(response.status).toBe(201);
    const staffRole = (await response.json()) as StaffRole;
    expect(staffRole).toEqual({
      id: staffRole.id,
      name: "Waiter",
      colour: "green",
      worksIn: null,
      holderIds: [],
    });
    await answers(await r.send("GET", "", r.supervisor), 200, {
      staffRoles: [{ ...staffRole, holderNames: [], places: [] }],
      areas: venueAreas(r),
    });
  });

  it("updates a role, sets its holders and deletes it", async () => {
    const r = await routed();
    const staffRole = await r.create("Waiter");
    await answers(
      await r.send("PUT", `/${staffRole.id}`, r.manager, { name: "Head waiter", colour: "red" }),
      200,
      { ...staffRole, name: "Head waiter", colour: "red" },
    );
    await answers(
      await r.send("PUT", `/${staffRole.id}/holders`, r.manager, { personIds: [r.ana, r.marc] }),
      200,
      { ...staffRole, name: "Head waiter", colour: "red", holderIds: [r.ana, r.marc].sort() },
    );
    // The seed names them "Ana <suffix>" and "Marc <suffix>", so Ana sorts first.
    await answers(await r.send("GET", "", r.supervisor), 200, {
      staffRoles: [
        {
          ...staffRole,
          name: "Head waiter",
          colour: "red",
          holderIds: [r.ana, r.marc].sort(),
          holderNames: [await displayNameOf(r.ana), await displayNameOf(r.marc)],
          places: [],
        },
      ],
      areas: venueAreas(r),
    });
    await answers(await r.send("DELETE", `/${staffRole.id}`, r.manager), 200, {
      outcome: "deleted",
      removedFrom: 2,
    });
    await answers(await r.send("GET", "", r.manager), 200, {
      staffRoles: [],
      areas: venueAreas(r),
    });
  });

  it.each(["POST", "PUT"] as const)("refuses an empty list of places on %s", async (method) => {
    const r = await routed();
    const path = method === "PUT" ? `/${(await r.create("Cook")).id}` : "";
    await answers(
      await r.send(method, path, r.manager, { name: "Cook", colour: "blue", worksIn: [] }),
      400,
      refusal("staff_role.places_required", {}),
    );
  });

  it("lists named places in area order and offers a place with no restricted role", async () => {
    const r = await routed();
    const [bar] = await withTransaction(suite.db, (tx) =>
      tx.insert(kitchenStations).values({ name: "Bar" }).returning({ id: kitchenStations.id }),
    );
    const department = { kind: "department", id: r.departmentId };
    const station = { kind: "station", id: r.stationId };
    const made = await r.send("POST", "", r.manager, {
      name: "Cook",
      colour: "blue",
      worksIn: [station, department],
    });
    expect(made.status).toBe(201);
    const role = await made.json();
    const diningRoom = { area: department, name: "Dining room" };
    const grill = { area: station, name: "Grill" };
    await answers(await r.send("GET", "", r.supervisor), 200, {
      staffRoles: [{ ...role, holderNames: [], places: [diningRoom, grill] }],
      areas: [diningRoom, { area: { kind: "station", id: bar!.id }, name: "Bar" }, grill],
    });
  });

  it("saves a restricted role through the route and validates the place references", async () => {
    const r = await routed();
    const worksIn: AreaRef[] = [
      { kind: "department", id: r.departmentId },
      { kind: "station", id: r.stationId },
    ];
    const input = { name: "Cook", colour: "blue", worksIn };
    const made = await r.send("POST", "", r.manager, input);
    expect(made.status).toBe(201);
    const role = (await made.json()) as StaffRole;
    expect(role).toMatchObject(input);
    await answers(await r.send("GET", "?holderNames=false", r.manager), 200, {
      staffRoles: [role],
    });
    for (const [invalidScope, field] of [
      ["everywhere", "worksIn"],
      [[{ kind: "zone", id: r.departmentId }], "worksIn.0.kind"],
      [[{ kind: "station", id: r.departmentId }], "worksIn"],
    ] as const)
      await answers(
        await r.send("PUT", `/${role.id}`, r.manager, { ...input, worksIn: invalidScope }),
        400,
        refusal("staffing.invalid", { field }),
      );
    await answers(await r.send("PUT", `/${role.id}`, r.manager, { ...input, worksIn: null }), 200, {
      ...role,
      worksIn: null,
    });
  });

  it("answers the domain refusals with their statuses", async () => {
    const r = await routed();
    const staffRole = await r.create("Waiter");
    await answers(
      await r.send("POST", "", r.manager, { name: "Waiter", colour: "blue" }),
      409,
      refusal("staff_role.name_taken", { name: "Waiter" }),
    );
    await answers(
      await r.send("POST", "", r.manager, { name: " ", colour: "blue" }),
      400,
      refusal("staffing.invalid", { field: "name" }),
    );
    await answers(
      await r.send("POST", "", r.manager, { name: "Cook", colour: "beige" }),
      400,
      refusal("staffing.invalid", { field: "colour" }),
    );
    const missing = randomUUID();
    await answers(
      await r.send("PUT", `/${missing}`, r.manager, { name: "X", colour: "blue" }),
      404,
      refusal("staff_role.not_found", { staffRoleId: missing }),
    );
    await answers(
      await r.send("PUT", `/${staffRole.id}/holders`, r.manager, { personIds: [randomUUID()] }),
      400,
      refusal("staffing.invalid", { field: "personIds" }),
    );
    await answers(
      await r.send("DELETE", "/not-a-uuid", r.manager),
      400,
      refusal("shared.invalid_id", { kind: "StaffRoleId", value: "not-a-uuid" }),
    );

    await withTransaction(suite.db, async (tx) => {
      const [shift] = await tx
        .insert(shifts)
        .values({
          rosterVersionId: await seedRosterWeek(tx, "2026-10-14"),
          personId: r.ana,
          startsAt: "2026-10-14T08:00:00Z",
          startsOffsetMinutes: 120,
          endsAt: "2026-10-14T16:00:00Z",
          endsOffsetMinutes: 120,
        })
        .returning({ id: shifts.id });
      await tx
        .update(shifts)
        .set({ departmentId: r.departmentId, staffRoleId: staffRole.id })
        .where(eq(shifts.id, shift!.id));
    });
    await answers(await r.send("DELETE", `/${staffRole.id}`, r.manager), 200, {
      outcome: "hidden",
      removedFrom: 0,
    });
  });

  it("answers staff_role.not_found for deleting an unknown role", async () => {
    const r = await routed();
    const unknown = randomUUID();
    await answers(
      await r.send("DELETE", `/${unknown}`, r.manager),
      404,
      refusal("staff_role.not_found", { staffRoleId: unknown }),
    );
  });

  it("refuses a malformed body and an extra key", async () => {
    const r = await routed();
    const staffRole = await r.create("Waiter");
    await answers(
      await r.send("POST", "", r.manager, { name: "Cook", colour: "blue", position: 3 }),
      400,
      refusal("management.request_invalid", { field: "position" }),
    );
    await answers(
      await r.send("PUT", `/${staffRole.id}`, r.manager, { name: 5, colour: "blue" }),
      400,
      refusal("management.request_invalid", { field: "name" }),
    );
    await answers(
      await r.send("PUT", `/${staffRole.id}`, r.manager, { name: "Cook", colour: 1 }),
      400,
      refusal("management.request_invalid", { field: "colour" }),
    );
    await answers(
      await r.send("PUT", `/${staffRole.id}/holders`, r.manager, { personIds: [r.ana], extra: 1 }),
      400,
      refusal("management.request_invalid", { field: "extra" }),
    );
    await answers(
      await r.send("PUT", `/${staffRole.id}/holders`, r.manager, { personIds: ["nope"] }),
      400,
      refusal("management.request_invalid", { field: "personIds" }),
    );
  });

  it.each([
    ["POST", ""],
    ["PUT", "/role"],
    ["PUT", "/role/holders"],
  ] as const)(
    "refuses non-object bodies at %s %s without changing roles",
    async (method, suffix) => {
      const r = await routed();
      const staffRole = await r.create("Waiter");
      const path = suffix.replace("/role", `/${staffRole.id}`);
      const before = await (await r.send("GET", "", r.manager)).json();
      for (const body of ["x", "", 1, true, [], ["x"], null]) {
        await answers(
          await r.send(method, path, r.manager, body),
          400,
          refusal("management.request_invalid", { field: "body" }),
        );
        await answers(await r.send("GET", "", r.manager), 200, before);
      }
      for (const body of [undefined, "", "{"]) {
        await answers(
          await r.app.request(`${BASE}${path}`, {
            method,
            headers: { cookie: r.manager, "content-type": "application/json" },
            body,
          }),
          400,
          refusal("management.request_invalid", { field: "body" }),
        );
        await answers(await r.send("GET", "", r.manager), 200, before);
      }
      const denied = await r.send(method, path, r.supervisor, "x");
      expect(denied.status).toBe(403);
      expect(await denied.json()).toMatchObject({ error: { code: "authorization.not_permitted" } });
    },
  );

  it("lets a supervisor read the list but not write, and refuses staff and anonymous callers", async () => {
    const r = await routed();
    const staffRole = await r.create("Waiter");
    const notPermitted = async (response: Response) => {
      expect(response.status).toBe(403);
      const { error } = (await response.json()) as { error: { code: string } };
      expect(error.code).toBe("authorization.not_permitted");
    };
    await answers(await r.send("GET", "", r.supervisor), 200);
    await answers(await r.send("GET", "?holderNames=false", r.supervisor), 200);
    await notPermitted(await r.send("GET", "?holderNames=false", r.staff));
    await answers(await r.send("GET", "?holderNames=false", ""), 401);
    await notPermitted(await r.send("GET", "", r.staff));
    await notPermitted(await r.send("POST", "", r.supervisor, { name: "Cook", colour: "blue" }));
    await notPermitted(
      await r.send("PUT", `/${staffRole.id}`, r.supervisor, { name: "Cook", colour: "blue" }),
    );
    await notPermitted(
      await r.send("PUT", `/${staffRole.id}/holders`, r.supervisor, { personIds: [] }),
    );
    await notPermitted(await r.send("DELETE", `/${staffRole.id}`, r.supervisor));
    // The body's fields are checked only once the caller is authorised, so a bad one is a 403.
    await notPermitted(await r.send("POST", "", r.supervisor, { name: 5, extra: true }));
    await notPermitted(
      await r.send("PUT", `/${staffRole.id}/holders`, r.supervisor, { personIds: "x" }),
    );
    await answers(await r.send("GET", "", ""), 401);
  });
  it("accepts an upper-case spelling of a staff role id and a person id", async () => {
    const r = await routed();
    const a = await r.create("A");
    const b = await r.create("B");
    const upper = a.id.toUpperCase();
    await answers(
      await r.send("PUT", `/${upper}/holders`, r.manager, { personIds: [r.ana.toUpperCase()] }),
      200,
      { ...a, holderIds: [r.ana] },
    );
    await answers(await r.send("PUT", `/${upper}`, r.manager, { name: "A2", colour: "red" }), 200, {
      ...a,
      name: "A2",
      colour: "red",
      holderIds: [r.ana],
    });
    await answers(await r.send("DELETE", `/${b.id.toUpperCase()}`, r.manager), 200, {
      outcome: "deleted",
      removedFrom: 0,
    });
    await answers(await r.send("GET", "", r.manager), 200, {
      staffRoles: [
        {
          ...a,
          name: "A2",
          colour: "red",
          holderIds: [r.ana],
          holderNames: [await displayNameOf(r.ana)],
          places: [],
        },
      ],
      areas: venueAreas(r),
    });
  });
});

const STAFFING = "/management-api/staffing";

/** The routed venue with a staff role and a special day of two dates. */
async function painted() {
  const r = await routed();
  const waiter = await r.create("Waiter");
  const special = await withTransaction(suite.db, async (tx) => {
    const [day] = await tx
      .insert(specialDays)
      .values({ name: "Fiesta" })
      .returning({ id: specialDays.id });
    const dates = await tx
      .insert(specialDayDates)
      .values([
        { specialDayId: day!.id, date: "2026-08-14" },
        { specialDayId: day!.id, date: "2026-08-15" },
      ])
      .returning({ id: specialDayDates.id, date: specialDayDates.date });
    return {
      specialDayId: day!.id,
      aug14: dates.find((d) => d.date === "2026-08-14")!.id,
      aug15: dates.find((d) => d.date === "2026-08-15")!.id,
    };
  });
  const dept: AreaRef = { kind: "department", id: r.departmentId };
  const grill: AreaRef = { kind: "station", id: r.stationId };
  const block = (over: Partial<StaffingBlock> = {}): StaffingBlock => ({
    staffRoleId: waiter.id,
    headcount: 2,
    startsAt: "12:00",
    endsAt: "16:00",
    ...over,
  });
  return { ...r, ...special, waiter: waiter.id, dept, grill, block };
}

const week = (over: Record<number, StaffingBlock[]> = {}) => ({
  0: [],
  1: [],
  2: [],
  3: [],
  4: [],
  5: [],
  6: [],
  ...over,
});

async function setActive(area: AreaRef, active: boolean) {
  await withTransaction(suite.db, async (tx) => {
    if (area.kind === "department")
      await tx.update(departments).set({ active }).where(eq(departments.id, area.id));
    else await tx.update(kitchenStations).set({ active }).where(eq(kitchenStations.id, area.id));
  });
}

describe("the staffing paint routes", () => {
  it.each(["season", "special day"] as const)(
    "refuses non-object %s save bodies without changing staffing",
    async (kind) => {
      const p = await painted();
      const path =
        kind === "season"
          ? `${STAFFING}/seasons/${p.seasonId}?month=2026-06`
          : `${STAFFING}/special-days/${p.specialDayId}`;
      const before = await (await p.call("GET", path, p.manager)).json();
      for (const body of ["x", "", 1, true, [], ["x"], null]) {
        await answers(
          await p.call("PUT", path, p.manager, body),
          400,
          refusal("management.request_invalid", { field: "body" }),
        );
        await answers(await p.call("GET", path, p.manager), 200, before);
      }
      for (const body of [undefined, "", "{"]) {
        await answers(
          await p.app.request(path, {
            method: "PUT",
            headers: { cookie: p.manager, "content-type": "application/json" },
            body,
          }),
          400,
          refusal("management.request_invalid", { field: "body" }),
        );
        await answers(await p.call("GET", path, p.manager), 200, before);
      }
      const denied = await p.call("PUT", path, p.supervisor, "x");
      expect(denied.status).toBe(403);
      expect(await denied.json()).toMatchObject({ error: { code: "authorization.not_permitted" } });
    },
  );

  it("lists the active areas to a viewer, leaving out a switched-off department and station until they are back on", async () => {
    const p = await painted();
    const all = {
      areas: [
        { area: p.dept, name: "Dining room" },
        { area: p.grill, name: "Grill" },
      ],
    };
    await answers(await p.call("GET", `${STAFFING}/areas`, p.supervisor), 200, all);
    await setActive(p.dept, false);
    await setActive(p.grill, false);
    await answers(await p.call("GET", `${STAFFING}/areas`, p.manager), 200, { areas: [] });
    await setActive(p.dept, true);
    await setActive(p.grill, true);
    await answers(await p.call("GET", `${STAFFING}/areas`, p.manager), 200, all);
  });

  it("checks season saves against starts throughout the shown occurrence", async () => {
    const p = await painted();
    await withTransaction(suite.db, async (tx) => {
      await seedBusinessDay(tx, { dayCutover: "04:00" });
      await tx.update(seasons).set({ startsOn: "12-01" }).where(eq(seasons.id, p.seasonId));
      await tx.insert(seasons).values({ name: "Spring", startsOn: "03-01" });
      await tx
        .insert(dayCutoverChanges)
        .values({ effectiveBusinessDay: "2026-12-01", dayCutover: "02:00:00" });
    });
    const path = `${STAFFING}/seasons/${p.seasonId}?month=2026-12`;
    const edits = [
      { area: p.dept, weekday: 2, blocks: [p.block({ startsAt: "03:00", endsAt: "05:00" })] },
    ];
    await answers(await p.call("PUT", path, p.manager, { edits }), 204);
    await withTransaction(suite.db, (tx) =>
      tx
        .insert(dayCutoverChanges)
        .values({ effectiveBusinessDay: "2027-01-05", dayCutover: "04:00:00" }),
    );
    await answers(
      await p.call("PUT", path, p.manager, { edits }),
      400,
      refusal("staffing.invalid", { field: "edits.0.blocks.0.endsAt" }),
    );
    edits[0]!.blocks[0]!.startsAt = "05:00";
    edits[0]!.blocks[0]!.endsAt = "07:00";
    await answers(await p.call("PUT", path, p.manager, { edits }), 204);
    for (const month of ["", "?month=", "?month=2026-13"]) {
      await answers(
        await p.call("GET", `${STAFFING}/seasons/${p.seasonId}${month}`, p.manager),
        400,
        refusal("management.request_invalid", { field: "month" }),
      );
    }
  });

  it("still validates a weekday absent from a short season", async () => {
    const p = await painted();
    await withTransaction(suite.db, (tx) =>
      tx.insert(seasons).values({ name: "After", startsOn: "06-03" }),
    );
    await answers(
      await p.call("PUT", `${STAFFING}/seasons/${p.seasonId}?month=2026-06`, p.manager, {
        edits: [{ area: p.dept, weekday: 5, blocks: [p.block({ headcount: 0 })] }],
      }),
      400,
      refusal("staffing.invalid", { field: "edits.0.blocks.0.headcount" }),
    );
  });

  it("saves a season's week and reads it back", async () => {
    const p = await painted();
    const lunch = p.block();
    const night = p.block({ headcount: 1, startsAt: "20:00", endsAt: "02:00" });
    const path = `${STAFFING}/seasons/${p.seasonId}?month=2026-06`;
    await answers(
      await p.call("PUT", path, p.manager, {
        edits: [
          { area: p.dept, weekday: 0, blocks: [lunch] },
          { area: p.grill, weekday: 6, blocks: [night] },
        ],
      }),
      204,
    );
    await answers(await p.call("GET", path, p.supervisor), 200, {
      cutover: "06:00",
      month: "2026-06",
      cutoverChanges: [],
      weekdayCutovers: Object.fromEntries([0, 1, 2, 3, 4, 5, 6].map((day) => [day, ["06:00"]])),
      seasons: [{ id: p.seasonId, name: "Summer", startsOn: "06-01", colour: "grey" }],
      areas: [
        { area: p.dept, name: "Dining room", weekdays: week({ 0: [lunch] }) },
        { area: p.grill, name: "Grill", weekdays: week({ 6: [night] }) },
      ],
      guides: {
        [`department:${p.departmentId}`]: week(),
        [`station:${p.stationId}`]: week(),
      },
    });
    await answers(
      await p.call("PUT", path, p.manager, { edits: [{ area: p.dept, weekday: 0, blocks: [] }] }),
      204,
    );
    const read = (await (await p.call("GET", path, p.manager)).json()) as {
      areas: { weekdays: unknown }[];
    };
    expect(read.areas.map((a) => a.weekdays)).toEqual([week(), week({ 6: [night] })]);
  });

  it("refuses a malformed season edit as staffing.invalid naming the field", async () => {
    const p = await painted();
    const path = `${STAFFING}/seasons/${p.seasonId}?month=2026-06`;
    const ok = { area: p.dept, weekday: 1, blocks: [p.block()] };
    const invalid = async (body: unknown, field: string) =>
      answers(
        await p.call("PUT", path, p.manager, body),
        400,
        refusal("staffing.invalid", { field }),
      );
    await invalid({}, "edits");
    await invalid({ edits: "x" }, "edits");
    await invalid({ edits: [ok, 3] }, "edits.1");
    await invalid({ edits: [ok, null] }, "edits.1");
    await invalid({ edits: [ok, []] }, "edits.1");
    await invalid({ edits: [{ ...ok, extra: 1 }] }, "edits.0.extra");
    await invalid({ edits: [ok, { ...ok, weekday: 7 }] }, "edits.1.weekday");
    await invalid({ edits: [ok, { ...ok, weekday: -1 }] }, "edits.1.weekday");
    await invalid({ edits: [ok, { ...ok, weekday: 1.5 }] }, "edits.1.weekday");
    await invalid({ edits: [ok, { ...ok, weekday: "1" }] }, "edits.1.weekday");
    await invalid({ edits: [{ area: p.dept, blocks: [] }] }, "edits.0.weekday");
    await invalid(
      { edits: [{ ...ok, area: { kind: "zone", id: p.departmentId } }] },
      "edits.0.area.kind",
    );
    await invalid({ edits: [{ area: p.dept, weekday: 1 }] }, "edits.0.blocks");
    await invalid(
      { edits: [{ ...ok, blocks: [p.block(), p.block(), p.block({ headcount: 51 })] }] },
      "edits.0.blocks.2.headcount",
    );
    // With the default 06:00 changeover, 05:00–07:00 crosses from one business day into the next.
    await invalid(
      { edits: [{ ...ok, blocks: [p.block({ startsAt: "05:00", endsAt: "07:00" })] }] },
      "edits.0.blocks.0.endsAt",
    );
    await answers(
      await p.call("PUT", path, p.manager, { edits: [ok], extra: true }),
      400,
      refusal("management.request_invalid", { field: "extra" }),
    );
    const read = (await (await p.call("GET", path, p.manager)).json()) as {
      areas: { weekdays: unknown }[];
    };
    expect(read.areas.map((a) => a.weekdays)).toEqual([week(), week()]);
  });

  it("validates a block against the venue's own changeover", async () => {
    const p = await painted();
    await withTransaction(suite.db, (tx) => seedBusinessDay(tx, { dayCutover: "03:00:00" }));
    const path = `${STAFFING}/seasons/${p.seasonId}?month=2026-06`;
    const late = p.block({ startsAt: "05:00", endsAt: "07:00" });
    await answers(
      await p.call("PUT", path, p.manager, {
        edits: [{ area: p.dept, weekday: 2, blocks: [late] }],
      }),
      204,
    );
    await answers(
      await p.call("PUT", path, p.manager, {
        edits: [
          { area: p.dept, weekday: 2, blocks: [p.block({ startsAt: "02:00", endsAt: "04:00" })] },
        ],
      }),
      400,
      refusal("staffing.invalid", { field: "edits.0.blocks.0.endsAt" }),
    );
  });

  it("answers an unknown season with 404, and a malformed season id, an unknown or inactive area or an unknown staff role the body names with 400", async () => {
    const p = await painted();
    const ghostSeason = randomUUID();
    const unknownSeason = `${STAFFING}/seasons/${ghostSeason}?month=2026-06`;
    await answers(
      await p.call("GET", unknownSeason, p.manager),
      404,
      refusal("season.not_found", { seasonId: ghostSeason }),
    );
    await answers(
      await p.call("PUT", unknownSeason, p.manager, { edits: [] }),
      404,
      refusal("season.not_found", { seasonId: ghostSeason }),
    );
    await answers(
      await p.call("GET", `${STAFFING}/seasons/not-a-uuid?month=2026-06`, p.manager),
      400,
      refusal("shared.invalid_id", { kind: "SeasonId", value: "not-a-uuid" }),
    );
    const path = `${STAFFING}/seasons/${p.seasonId}?month=2026-06`;
    const unknownStation: AreaRef = { kind: "station", id: randomUUID() };
    await answers(
      await p.call("PUT", path, p.manager, {
        edits: [{ area: unknownStation, weekday: 1, blocks: [p.block()] }],
      }),
      400,
      refusal("staffing_area.not_found", { area: `station:${unknownStation.id}` }),
    );
    await setActive(p.dept, false);
    await answers(
      await p.call("PUT", path, p.manager, { edits: [{ area: p.dept, weekday: 1, blocks: [] }] }),
      400,
      refusal("staffing_area.not_found", { area: `department:${p.departmentId}` }),
    );
    const stranger = randomUUID();
    await answers(
      await p.call("PUT", path, p.manager, {
        edits: [{ area: p.grill, weekday: 1, blocks: [p.block({ staffRoleId: stranger })] }],
      }),
      400,
      refusal("staff_role.not_found", { staffRoleId: stranger }),
    );
  });

  it("saves a special day's dates as blocks, an empty row or the season, and reads them back", async () => {
    const p = await painted();
    const path = `${STAFFING}/special-days/${p.specialDayId}`;
    const lunch = p.block();
    await answers(
      await p.call("PUT", path, p.manager, {
        edits: [
          { area: p.dept, dateId: p.aug14, blocks: [lunch] },
          { area: p.dept, dateId: p.aug15, blocks: [] },
          { area: p.grill, dateId: p.aug15, blocks: [lunch] },
        ],
      }),
      204,
    );
    await answers(
      await p.call("PUT", path, p.manager, {
        edits: [{ area: p.grill, dateId: p.aug15, blocks: null }],
      }),
      204,
    );
    const noGuide = { [p.aug14]: [], [p.aug15]: [] };
    await answers(await p.call("GET", path, p.supervisor), 200, {
      cutover: "06:00",
      name: "Fiesta",
      dates: [
        { dateId: p.aug14, date: "2026-08-14", cutover: "06:00" },
        { dateId: p.aug15, date: "2026-08-15", cutover: "06:00" },
      ],
      guides: { [`department:${p.departmentId}`]: noGuide, [`station:${p.stationId}`]: noGuide },
      areas: [
        {
          area: p.dept,
          name: "Dining room",
          dates: [
            { dateId: p.aug14, date: "2026-08-14", blocks: [lunch], seasonBlocks: [] },
            { dateId: p.aug15, date: "2026-08-15", blocks: [], seasonBlocks: [] },
          ],
        },
        {
          area: p.grill,
          name: "Grill",
          dates: [
            { dateId: p.aug14, date: "2026-08-14", blocks: null, seasonBlocks: [] },
            { dateId: p.aug15, date: "2026-08-15", blocks: null, seasonBlocks: [] },
          ],
        },
      ],
    });
  });

  it("accepts a block only on the special date whose business-day start it fits", async () => {
    const p = await painted();
    await withTransaction(suite.db, (tx) =>
      tx
        .insert(dayCutoverChanges)
        .values({ effectiveBusinessDay: "2026-08-15", dayCutover: "04:00:00" }),
    );
    const path = `${STAFFING}/special-days/${p.specialDayId}`;
    const early = p.block({ startsAt: "05:00", endsAt: "07:00" });
    const edit = { area: p.dept, dateId: p.aug15, blocks: [early] };
    await answers(await p.call("PUT", path, p.manager, { edits: [edit] }), 204);
    const saved = await (await p.call("GET", path, p.manager)).json();
    expect(saved.areas[0]!.dates[1]!.blocks).toEqual([early]);
    await answers(
      await p.call("PUT", path, p.manager, {
        edits: [
          { ...edit, blocks: [] },
          { ...edit, dateId: p.aug14 },
        ],
      }),
      400,
      refusal("staffing.invalid", { field: "edits.1.blocks.0.endsAt" }),
    );
    await answers(await p.call("GET", path, p.manager), 200, saved);
  });

  it("refuses a malformed special-day edit, a date not of the special day, an unknown area and an unknown staff role with 400, and an unknown special day with 404", async () => {
    const p = await painted();
    const path = `${STAFFING}/special-days/${p.specialDayId}`;
    const ok = { area: p.dept, dateId: p.aug14, blocks: null };
    const invalid = async (body: unknown, field: string) =>
      answers(
        await p.call("PUT", path, p.manager, body),
        400,
        refusal("staffing.invalid", { field }),
      );
    await invalid({ edits: null }, "edits");
    await invalid({ edits: [ok, "x"] }, "edits.1");
    await invalid({ edits: [{ ...ok, weekday: 1 }] }, "edits.0.weekday");
    await invalid({ edits: [{ area: p.dept, dateId: p.aug14 }] }, "edits.0.blocks");
    await invalid({ edits: [{ ...ok, blocks: "none" }] }, "edits.0.blocks");
    await invalid({ edits: [{ ...ok, dateId: "2026-08-14" }] }, "edits.0.dateId");
    await invalid({ edits: [{ ...ok, dateId: 5 }] }, "edits.0.dateId");
    await invalid({ edits: [{ area: p.dept, blocks: null }] }, "edits.0.dateId");
    await invalid({ edits: [{ ...ok, area: { kind: "station" } }] }, "edits.0.area.id");
    await invalid(
      { edits: [{ ...ok, blocks: [p.block({ startsAt: "12:10" })] }] },
      "edits.0.blocks.0.startsAt",
    );
    await answers(
      await p.call("PUT", path, p.manager, { edits: [], more: 1 }),
      400,
      refusal("management.request_invalid", { field: "more" }),
    );

    await invalid(
      { edits: [ok, { ...ok, dateId: randomUUID() }, { ...ok, dateId: randomUUID() }] },
      "edits.1.dateId",
    );
    const unknownStation = randomUUID();
    await answers(
      await p.call("PUT", path, p.manager, {
        edits: [{ ...ok, area: { kind: "station", id: unknownStation } }],
      }),
      400,
      refusal("staffing_area.not_found", { area: `station:${unknownStation}` }),
    );
    const stranger = randomUUID();
    await answers(
      await p.call("PUT", path, p.manager, {
        edits: [{ ...ok, blocks: [p.block({ staffRoleId: stranger })] }],
      }),
      400,
      refusal("staff_role.not_found", { staffRoleId: stranger }),
    );
    const other = randomUUID();
    await answers(
      await p.call("GET", `${STAFFING}/special-days/${other}`, p.manager),
      404,
      refusal("special_day.not_found", { specialDayId: other }),
    );
    await answers(
      await p.call("PUT", `${STAFFING}/special-days/${other}`, p.manager, { edits: [] }),
      404,
      refusal("special_day.not_found", { specialDayId: other }),
    );
    await answers(
      await p.call("PUT", `${STAFFING}/special-days/nope`, p.manager, { edits: [] }),
      400,
      refusal("shared.invalid_id", { kind: "SpecialDayId", value: "nope" }),
    );
  });

  it("keeps the later of two season edits for the same area and weekday", async () => {
    const p = await painted();
    const path = `${STAFFING}/seasons/${p.seasonId}?month=2026-06`;
    const later = p.block({ headcount: 5, startsAt: "18:00", endsAt: "23:00" });
    await answers(
      await p.call("PUT", path, p.manager, {
        edits: [
          { area: p.dept, weekday: 5, blocks: [p.block()] },
          { area: p.dept, weekday: 5, blocks: [later] },
        ],
      }),
      204,
    );
    const read = (await (await p.call("GET", path, p.manager)).json()) as {
      areas: { weekdays: unknown }[];
    };
    expect(read.areas[0]!.weekdays).toEqual(week({ 5: [later] }));
  });

  it("keeps the later of two special-day edits for the same area and date", async () => {
    const p = await painted();
    const path = `${STAFFING}/special-days/${p.specialDayId}`;
    const later = p.block({ headcount: 5, startsAt: "18:00", endsAt: "23:00" });
    await answers(
      await p.call("PUT", path, p.manager, {
        edits: [
          { area: p.grill, dateId: p.aug14, blocks: [p.block()] },
          { area: p.grill, dateId: p.aug14, blocks: [later] },
        ],
      }),
      204,
    );
    const read = (await (await p.call("GET", path, p.manager)).json()) as {
      areas: { dates: { blocks: unknown }[] }[];
    };
    expect(read.areas[1]!.dates[0]!.blocks).toEqual([later]);
  });

  it("accepts upper-case spellings of every id", async () => {
    const p = await painted();
    const upperArea = (area: AreaRef): AreaRef => ({ ...area, id: area.id.toUpperCase() });
    const lunch = p.block();
    const shouted = { ...lunch, staffRoleId: lunch.staffRoleId.toUpperCase() };
    await answers(
      await p.call(
        "PUT",
        `${STAFFING}/seasons/${p.seasonId.toUpperCase()}?month=2026-06`,
        p.manager,
        {
          edits: [{ area: upperArea(p.dept), weekday: 3, blocks: [shouted] }],
        },
      ),
      204,
    );
    const season = (await (
      await p.call(
        "GET",
        `${STAFFING}/seasons/${p.seasonId.toUpperCase()}?month=2026-06`,
        p.manager,
      )
    ).json()) as { areas: { weekdays: unknown }[] };
    expect(season.areas[0]!.weekdays).toEqual(week({ 3: [lunch] }));
    const specialPath = `${STAFFING}/special-days/${p.specialDayId.toUpperCase()}`;
    await answers(
      await p.call("PUT", specialPath, p.manager, {
        edits: [{ area: upperArea(p.grill), dateId: p.aug15.toUpperCase(), blocks: [shouted] }],
      }),
      204,
    );
    const special = (await (await p.call("GET", specialPath, p.manager)).json()) as {
      areas: { dates: { blocks: unknown }[] }[];
    };
    expect(special.areas[1]!.dates[1]!.blocks).toEqual([lunch]);
  });

  it("lets a supervisor read the paint but not save it, and refuses staff and anonymous callers", async () => {
    const p = await painted();
    const notPermitted = async (response: Response) => {
      expect(response.status).toBe(403);
      const { error } = (await response.json()) as { error: { code: string } };
      expect(error.code).toBe("authorization.not_permitted");
    };
    const season = `${STAFFING}/seasons/${p.seasonId}?month=2026-06`;
    const special = `${STAFFING}/special-days/${p.specialDayId}`;
    for (const path of [`${STAFFING}/areas`, season, special]) {
      await answers(await p.call("GET", path, p.supervisor), 200);
      await notPermitted(await p.call("GET", path, p.staff));
      await answers(await p.call("GET", path, ""), 401);
    }
    // The body is checked only once the caller is authorised, so a bad one is still a 403.
    await notPermitted(await p.call("PUT", season, p.supervisor, { edits: "x" }));
    await notPermitted(await p.call("PUT", special, p.supervisor, { edits: "x" }));
    await notPermitted(
      await p.call("PUT", season, p.supervisor, {
        edits: [{ area: p.dept, weekday: 1, blocks: [p.block()] }],
      }),
    );
    await answers(await p.call("PUT", season, "", { edits: [] }), 401);
  });
});

describe("the staffing year route", () => {
  it("reserves contract hours for rota managers even when a viewer may see the month", async () => {
    const p = await routed();
    const url = `${STAFFING}/year?year=2028`;
    await answers(
      await p.call("GET", url, p.supervisor),
      403,
      refusal("authorization.not_permitted", { permission: "schedule.manage" }),
    );
    await answers(await p.call("GET", url, ""), 401);
  });

  it("refuses a month in place of a year", async () => {
    const p = await routed();
    await answers(
      await p.call("GET", `${STAFFING}/year?year=2028-01`, p.manager),
      400,
      refusal("management.request_invalid", { field: "year" }),
    );
  });

  it("returns named roles and starts the current season on the venue's today", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    try {
      vi.setSystemTime(new Date("2026-12-30T12:00:00Z"));
      const p = await painted();
      const { client, queries, data } = liveClient(p);
      const apply = vi.fn();
      try {
        await client.watchYear(queries, 2026, apply);
        expect(apply).toHaveBeenCalledWith({
          today: "2026-12-30",
          hasContracts: false,
          people: [],
          roles: [{ id: p.waiter, name: "Waiter" }],
          seasons: [
            {
              id: p.seasonId,
              name: "Summer",
              painted: false,
              start: "2026-12-30",
              end: "2026-12-31",
              required: {},
              contracted: {},
            },
          ],
        });
        await answers(
          await p.call("PUT", `${STAFFING}/seasons/${p.seasonId}?month=2026-12`, p.manager, {
            edits: [{ area: p.grill, weekday: 4, blocks: [p.block()] }],
          }),
          204,
        );
        data.invalidate([{ type: "staffing_blocks" }]);
        await data.settled(["staffing:year:2026"]);
        expect(apply.mock.lastCall?.[0]).toMatchObject({
          seasons: [{ required: { [p.waiter]: 480 } }],
        });
      } finally {
        queries.hostDisconnected();
      }
    } finally {
      vi.useRealTimers();
    }
  });
});

describe("the staffing month route", () => {
  it("reads a month's slot counts and week status to a viewer", async () => {
    const p = await painted();
    await answers(
      await p.call("PUT", `${STAFFING}/seasons/${p.seasonId}?month=2026-06`, p.manager, {
        edits: [{ area: p.grill, weekday: 5, blocks: [p.block({ headcount: 4 })] }],
      }),
      204,
    );
    await withTransaction(suite.db, async (tx) => {
      const backend = new WorkforceBackend();
      const versionId = await backend.createRosterVersion(tx, { period: "2026-08-10" });
      await backend.publishRoster(tx, { versionId });
    });
    const response = await p.call("GET", `${STAFFING}/month?month=2026-08`, p.supervisor);
    expect(response.status).toBe(200);
    const month = (await response.json()) as StaffingMonth;
    expect(month.month).toBe("2026-08");
    expect(month.weekStatus).toEqual({ "2026-08-10": "published" });
    expect(month.days.find((d) => d.date === "2026-08-21")!.areas).toEqual([
      {
        area: p.grill,
        needed: 4,
        unfilled: null,
        blocks: [{ staffRoleName: "Waiter", headcount: 4, startsAt: "12:00", endsAt: "16:00" }],
      },
    ]);
    expect(month.days.find((d) => d.date === "2026-08-22")!.areas).toEqual([]);
  });

  it.each(["2026-13", "2026-1", "2026-08-01", "", undefined])(
    "refuses the month %j as management.request_invalid",
    async (month) => {
      const p = await painted();
      const query = month === undefined ? "" : `?month=${month}`;
      await answers(
        await p.call("GET", `${STAFFING}/month${query}`, p.manager),
        400,
        refusal("management.request_invalid", { field: "month" }),
      );
    },
  );

  it("refuses staff and anonymous callers", async () => {
    const p = await painted();
    const path = `${STAFFING}/month?month=2026-08`;
    const staff = await p.call("GET", path, p.staff);
    expect(staff.status).toBe(403);
    expect(((await staff.json()) as { error: { code: string } }).error.code).toBe(
      "authorization.not_permitted",
    );
    await answers(await p.call("GET", path, ""), 401);
  });
});

describe("the rota routes", () => {
  const root = "/management-api/staffing/rota";
  it("reads only Monday weeks and requires schedule.manage for every rota operation", async () => {
    const r = await routed();
    await answers(
      await r.call("GET", `${root}?week=2026-12-01`, r.manager),
      400,
      refusal("management.request_invalid", { field: "week" }),
    );
    const ok = await r.call("GET", `${root}?week=2026-11-30`, r.manager);
    expect(ok.status).toBe(200);
    expect(((await ok.json()) as { week: string }).week).toBe("2026-11-30");
    for (const method of ["GET", "POST", "PATCH", "DELETE"] as const) {
      const path =
        method === "GET"
          ? `${root}?week=2026-11-30`
          : method === "POST"
            ? `${root}/shifts`
            : `${root}/shifts/${randomUUID()}`;
      const body =
        method === "POST"
          ? {
              week: "2026-11-30",
              businessDay: "2026-12-01",
              personId: r.ana,
              area: { kind: "department", id: r.departmentId },
              staffRoleId: randomUUID(),
              startsAt: "09:00",
              endsAt: "15:00",
            }
          : method === "PATCH"
            ? {}
            : undefined;
      await answers(
        await r.call(method, path, r.staff, body),
        403,
        refusal("authorization.not_permitted", { permission: "schedule.manage" }),
      );
    }
  });
  it("fills a slot, patches and deletes it through the real routes, with strict bodies", async () => {
    const r = await routed();
    const role = await r.create("Waiter");
    const input = {
      week: "2026-11-30",
      businessDay: "2026-12-01",
      personId: r.ana,
      area: { kind: "department", id: r.departmentId },
      staffRoleId: role.id,
      startsAt: "09:00",
      endsAt: "15:00",
      setupMinutes: 30,
      setupNote: "Open",
      cleanupMinutes: 60,
      cleanupNote: "Lock",
    };
    const created = await r.call("POST", `${root}/shifts`, r.manager, input);
    expect(created.status).toBe(201);
    const { shiftId } = (await created.json()) as { shiftId: string };
    const revision = async () =>
      (
        (await (await r.call("GET", `${root}?week=2026-11-30`, r.manager)).json()) as RotaWeek
      ).shifts.find((s) => s.shiftId === shiftId)!.revision;
    await answers(
      await r.call("PATCH", `${root}/shifts/${shiftId}`, r.manager, {
        personId: r.marc,
        revision: await revision(),
      }),
      204,
    );
    await answers(
      await r.call("PATCH", `${root}/shifts/${shiftId}`, r.manager, {
        cleanupNote: " Sweep ",
        revision: await revision(),
      }),
      204,
    );
    const week = (await (await r.call("GET", `${root}?week=2026-11-30`, r.manager)).json()) as {
      shifts: { shiftId: string; personId: string }[];
    };
    expect(week.shifts).toMatchObject([
      {
        shiftId,
        personId: r.marc,
        setupNote: "Open",
        setupMinutes: 30,
        cleanupMinutes: 60,
        cleanupNote: "Sweep",
      },
    ]);
    await answers(
      await r.call("POST", `${root}/shifts`, r.manager, { ...input, versionId: randomUUID() }),
      400,
      refusal("management.request_invalid", { field: "versionId" }),
    );
    for (const field of [
      "startsAt",
      "endsAt",
      "area",
      "staffRoleId",
      "personId",
      "setupMinutes",
      "cleanupMinutes",
      "setupNote",
      "cleanupNote",
    ]) {
      const response = await r.call("PATCH", `${root}/shifts/${shiftId}`, r.manager, {
        revision: await revision(),
        [field]: null,
      });
      expect(response.status).toBe(400);
    }
    const removal = `${root}/shifts/${shiftId}?revision=${await revision()}`;
    await answers(await r.call("DELETE", removal, r.manager), 204);
    await answers(
      await r.call("DELETE", removal, r.manager),
      404,
      refusal("shift.not_found", { shiftId }),
    );
  });
  it("refuses a missing, malformed or non-object shift body as the body, after the permission check", async () => {
    const r = await routed();
    for (const [method, path] of [
      ["POST", `${root}/shifts`],
      ["PATCH", `${root}/shifts/${randomUUID()}`],
    ] as const) {
      for (const body of ["x", "", 1, true, [], ["x"], null]) {
        await answers(
          await r.call(method, path, r.manager, body),
          400,
          refusal("management.request_invalid", { field: "body" }),
        );
      }
      for (const body of [undefined, "", "{"]) {
        await answers(
          await r.app.request(path, {
            method,
            headers: { cookie: r.manager, "content-type": "application/json" },
            body,
          }),
          400,
          refusal("management.request_invalid", { field: "body" }),
        );
      }
      await answers(
        await r.call(method, path, r.staff, null),
        403,
        refusal("authorization.not_permitted", { permission: "schedule.manage" }),
      );
    }
  });
});

describe("Rota body references", () => {
  it("refuses an unknown area or staff role in a request body as a bad request", async () => {
    const r = await routed();
    const role = await r.create("Waiter");
    const root = "/management-api/staffing/rota/shifts";
    const input = {
      week: "2026-11-30",
      businessDay: "2026-12-01",
      personId: r.ana,
      area: { kind: "department", id: randomUUID() },
      staffRoleId: role.id,
      startsAt: "09:00",
      endsAt: "15:00",
    };
    await answers(
      await r.call("POST", root, r.manager, input),
      400,
      refusal("staffing_area.not_found", { area: `department:${input.area.id}` }),
    );
    const created = await r.call("POST", root, r.manager, {
      ...input,
      area: { kind: "department", id: r.departmentId },
    });
    expect(created.status).toBe(201);
    const { shiftId } = (await created.json()) as { shiftId: string };
    await answers(
      await r.call("PATCH", `${root}/${shiftId}`, r.manager, {
        area: input.area,
        revision: (
          (await (
            await r.call("GET", "/management-api/staffing/rota?week=2026-11-30", r.manager)
          ).json()) as RotaWeek
        ).shifts[0]!.revision,
      }),
      400,
      refusal("staffing_area.not_found", { area: `department:${input.area.id}` }),
    );
    const badRole = randomUUID();
    await answers(
      await r.call("POST", root, r.manager, {
        ...input,
        area: { kind: "department", id: r.departmentId },
        staffRoleId: badRole,
      }),
      400,
      refusal("staff_role.not_found", { staffRoleId: badRole }),
    );
  });
});

describe("a shift somebody else changed", () => {
  const root = "/management-api/staffing/rota";
  const week = "2026-11-30";
  async function shared() {
    const r = await routed();
    const role = await r.create("Waiter");
    const original = {
      personId: r.ana,
      area: { kind: "department", id: r.departmentId },
      staffRoleId: role.id,
      startsAt: "09:00",
      endsAt: "15:00",
    };
    const created = await r.call("POST", `${root}/shifts`, r.manager, {
      ...original,
      week,
      businessDay: "2026-12-01",
    });
    const { shiftId } = (await created.json()) as { shiftId: string };
    const path = `${root}/shifts/${shiftId}`;
    const read = async () =>
      (await (await r.call("GET", `${root}?week=${week}`, r.manager)).json()) as RotaWeek;
    return {
      ...r,
      original,
      shiftId,
      read,
      shift: async () => (await read()).shifts[0]!,
      save: (body: unknown) => r.call("PATCH", path, r.manager, body),
      remove: (revision?: string) =>
        r.call(
          "DELETE",
          path + (revision === undefined ? "" : `?revision=${encodeURIComponent(revision)}`),
          r.manager,
        ),
    };
  }

  it("refuses the second manager's save and delete, and keeps the first one's person", async () => {
    const r = await shared();
    const opened = await r.shift();
    await answers(
      await r.save({ ...r.original, personId: r.marc, revision: opened.revision }),
      204,
    );
    const changed = await r.shift();
    await answers(
      await r.save({ ...r.original, startsAt: "10:00", revision: opened.revision }),
      409,
      refusal("shift.changed", {}),
    );
    expect(await r.shift()).toEqual(changed);
    await answers(await r.remove(opened.revision), 409, refusal("shift.changed", {}));
    expect(await r.shift()).toEqual(changed);
    expect(changed).toMatchObject({ personId: r.marc, startsAt: opened.startsAt });
  });

  it("serves two saves in a row and a delete, each from the shift as last read", async () => {
    const r = await shared();
    for (const startsAt of ["10:00", "11:00"]) {
      const { revision } = await r.shift();
      await answers(await r.save({ ...r.original, startsAt, revision }), 204);
    }
    expect((await r.shift()).startsAt).toBe("2026-12-01T10:00:00Z");
    await answers(await r.remove((await r.shift()).revision), 204);
    expect((await r.read()).shifts).toEqual([]);
  });

  it("refuses a save and a delete that carry no revision", async () => {
    const r = await shared();
    const before = await r.shift();
    const missing = refusal("management.request_invalid", { field: "revision" });
    await answers(await r.save(r.original), 400, missing);
    await answers(await r.save({ ...r.original, revision: 1 }), 400, missing);
    await answers(await r.remove(), 400, missing);
    expect(await r.shift()).toEqual(before);
  });

  it("names the published week before the change to its shift", async () => {
    const r = await shared();
    const { revision } = await r.shift();
    await answers(await r.save({ endsAt: "16:00", revision }), 204);
    const version = (await r.read()).version!;
    await withTransaction(suite.db, (t) =>
      new WorkforceBackend().publishRoster(t, { versionId: version.id }),
    );
    const published = refusal("roster.not_draft", { rosterVersionId: version.id });
    await answers(await r.save({ endsAt: "17:00", revision }), 409, published);
    await answers(await r.remove(revision), 409, published);
  });

  it("says a deleted shift is gone", async () => {
    const r = await shared();
    const { revision } = await r.shift();
    await answers(await r.remove(revision), 204);
    const gone = refusal("shift.not_found", { shiftId: r.shiftId });
    await answers(await r.save({ endsAt: "17:00", revision }), 404, gone);
    await answers(await r.remove(revision), 404, gone);
  });
});

describe("changing a week through the route", () => {
  const root = "/management-api/staffing/rota";
  it("requires schedule.manage and strictly validates the week body before copying", async () => {
    const r = await routed();
    await answers(
      await r.call("POST", `${root}/change-week`, r.staff, { week: "2026-11-30" }),
      403,
      refusal("authorization.not_permitted", { permission: "schedule.manage" }),
    );
    for (const body of [
      null,
      [],
      {},
      { week: null },
      { week: "2026-12-01" },
      { week: "2026-11-30", extra: true },
    ]) {
      expect((await r.call("POST", `${root}/change-week`, r.manager, body)).status).toBe(400);
    }
    await answers(
      await r.call("POST", `${root}/change-week`, r.manager, { week: "2026-11-30" }),
      400,
      refusal("staffing.invalid", { field: "week" }),
    );
  });
  it("refuses a non-object or malformed body as the body, and an unknown key by its name", async () => {
    const r = await routed();
    for (const body of ["x", "", 1, true, [], ["x"], null]) {
      await answers(
        await r.call("POST", `${root}/change-week`, r.manager, body),
        400,
        refusal("management.request_invalid", { field: "body" }),
      );
    }
    for (const body of [undefined, "", "{"]) {
      await answers(
        await r.app.request(`${root}/change-week`, {
          method: "POST",
          headers: { cookie: r.manager, "content-type": "application/json" },
          body,
        }),
        400,
        refusal("management.request_invalid", { field: "body" }),
      );
    }
    await answers(
      await r.call("POST", `${root}/change-week`, r.manager, { week: "2026-11-30", extra: true }),
      400,
      refusal("management.request_invalid", { field: "extra" }),
    );
    await answers(
      await r.call("POST", `${root}/change-week`, r.staff, "x"),
      400,
      refusal("management.request_invalid", { field: "body" }),
    );
  });
  it("requires schedule.manage to copy, checks the Monday and rejects a filled week", async () => {
    const r = await routed(),
      endpoint = root + "/copy-previous-week",
      body = { week: "2026-11-30" };
    expect((await r.call("POST", endpoint, r.staff, body)).status).toBe(403);
    expect((await r.call("POST", endpoint, r.manager, { week: "2026-12-01" })).status).toBe(400);
    expect(await (await r.call("POST", endpoint, r.manager, body)).json()).toEqual({ leftOut: [] });
    const role = await r.create("Waiter");
    expect(
      (
        await r.call("POST", root + "/shifts", r.manager, {
          ...body,
          businessDay: body.week,
          personId: r.ana,
          area: { kind: "department", id: r.departmentId },
          staffRoleId: role.id,
          startsAt: "12:00",
          endsAt: "15:00",
        })
      ).status,
    ).toBe(201);
    expect((await r.call("POST", endpoint, r.manager, body)).status).toBe(409);
  });
  it("copies only the route's venue, returning the new version and pending swap list", async () => {
    const r = await routed(),
      role = await r.create("Waiter");
    const added = await r.call("POST", `${root}/shifts`, r.manager, {
      week: "2026-11-30",
      businessDay: "2026-12-01",
      personId: r.ana,
      area: { kind: "department", id: r.departmentId },
      staffRoleId: role.id,
      startsAt: "09:00",
      endsAt: "15:00",
    });
    expect(added.status).toBe(201);
    const week = (await (await r.call("GET", `${root}?week=2026-11-30`, r.manager)).json()) as {
      version: { id: string };
    };
    await withTransaction(suite.db, (t) =>
      new WorkforceBackend().publishRoster(t, { versionId: week.version.id }),
    );
    const response = await r.call("POST", `${root}/change-week`, r.manager, { week: "2026-11-30" });
    expect(response.status).toBe(200);
    const result = (await response.json()) as { versionId: string; openSwaps: unknown[] };
    expect(result.versionId).not.toBe(week.version.id);
    expect(result.openSwaps).toEqual([]);
    expect(
      (await r.call("POST", `${root}/change-week`, r.manager, { week: "2026-11-30" })).status,
    ).toBe(409);
  });
});

it("A724 paint routes carry exact period metadata for season and special-day guides", async () => {
  const p = await painted();
  const periodId = await withTransaction(suite.db, async (tx) => {
    const menuId = randomUUID();
    await tx.insert(menus).values({ id: menuId, name: "Lunch menu" });
    const [period] = await tx
      .insert(menuPeriods)
      .values({ departmentId: p.departmentId, menuId, name: "Lunch", colour: "blue" })
      .returning();
    await tx.insert(openingHours).values({
      kind: "period",
      seasonId: p.seasonId,
      weekday: 5,
      departmentId: p.departmentId,
      periodId: period!.id,
      startsAt: "12:00:00",
      endsAt: "16:00:00",
    });
    return period!.id;
  });
  const guide = {
    periodId,
    periodName: "Lunch",
    periodColour: "blue",
    departmentId: p.departmentId,
    departmentName: "Dining room",
    startsAt: "12:00",
    endsAt: "16:00",
  };
  const season = await p.call(
    "GET",
    `${STAFFING}/seasons/${p.seasonId}?month=2026-06`,
    p.supervisor,
  );
  expect(season.status).toBe(200);
  expect((await season.json()).guides).toEqual({
    [`department:${p.departmentId}`]: { ...week(), 5: [guide] },
    [`station:${p.stationId}`]: week(),
  });
  const special = await p.call("GET", `${STAFFING}/special-days/${p.specialDayId}`, p.supervisor);
  expect(special.status).toBe(200);
  expect((await special.json()).guides).toEqual({
    [`department:${p.departmentId}`]: { [p.aug14]: [guide], [p.aug15]: [] },
    [`station:${p.stationId}`]: { [p.aug14]: [], [p.aug15]: [] },
  });
});
