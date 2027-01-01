import * as shares from "./tip-shares.js";
import { seedEmployment } from "@waitron/workforce/test/fixtures.js";
import { beforeEach, expect, it, vi } from "vitest";
import { eq, sql } from "drizzle-orm";
import {
  departments,
  deviceProfiles,
  devices,
  withTransaction,
  withFoldedPersonChanges,
} from "@waitron/db";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import { manifestSets, migrationOptionsFor } from "@waitron/migrations";
import {
  deviceProfileAdmissionRoles,
  loginWithPin,
  persons,
  registerModulePermissions,
  tillSessions,
} from "@waitron/identity";
import { saveTipChoice, WorkforceBackend, timeEntries, closePayPeriod } from "@waitron/workforce";
import { seedBillPayment, seedOpenOrder } from "@waitron/reporting/test/fixtures.js";
import { deviceId, deviceOrigin } from "@waitron/shared";
import type { PersonHours } from "@waitron/workforce/attendance-contract";
import { ALL_MODULES } from "./modules.js";
import { createClockVenue, type ClockVenue } from "./testing/clock-venue.js";
import { mountTillAttendanceApi } from "./till-attendance-api.js";

const suite = useVenueDb({ migrations: migrationOptionsFor(manifestSets(), null) });
const backend = new WorkforceBackend();
const now = new Date("2026-10-31T23:30:00Z");
let venue: ClockVenue;
beforeEach(async () => {
  venue = await createClockVenue(suite.db, () => now);
  registerModulePermissions(ALL_MODULES.flatMap((m) => m.permissions ?? []));
  mountTillAttendanceApi(
    venue.app,
    {
      db: suite.db,
      cfg: venue.cfg,
      now: () => now,
    },
    () => {},
  );
  await withTransaction(suite.db, async (tx) => {
    const common = {
      ...venue.cfg,
      personId: venue.personId,
      origin: deviceOrigin(venue.deviceId),
      offsetMinutes: 60,
    };
    await backend.clockIn(tx, { ...common, at: "2026-01-05T09:00:00Z" });
    await backend.clockOut(tx, { ...common, at: "2026-01-05T17:00:00Z" });
  });
});
function read(query = `kind=month&date=2026-01-05`, cookie = venue.cookie) {
  return venue.app.request(`/api/attendance/hours?${query}`, { headers: { cookie } });
}
const snapshot = () => suite.db.all(sql`select * from time_entries order by id`);
it("clock-only staff read their own completed hours passively without recording activity", async () => {
  const old = "2020-01-01T00:00:00.000Z";
  await suite.db.update(devices).set({ lastSeenAt: old }).where(eq(devices.id, venue.deviceId));
  const before = snapshot();
  const response = await read();
  expect(response.status).toBe(200);
  const value = (await response.json()) as PersonHours;
  expect(value).toMatchObject({
    personId: venue.personId,
    workedMinutes: 480,
    totals: {
      personId: venue.personId,
      displayName: "Anna",
      month: { month: "2026-01", workedMinutes: 480 },
      canOpenContract: false,
      runs: [],
    },
    period: { start: "2026-01-01", end: "2026-02-01" },
    pending: { prompts: [], items: [], automaticEntryIds: [] },
  });
  expect(value.record.entries.map((e) => e.entry.personId)).toEqual([
    venue.personId,
    venue.personId,
  ]);
  expect(snapshot()).toEqual(before);
  expect(
    (await suite.db.select().from(devices).where(eq(devices.id, venue.deviceId)))[0]!.lastSeenAt,
  ).toBe(old);
  const defaultView = await read(`kind=month`);
  expect(defaultView.status).toBe(200);
  expect(await defaultView.json()).toMatchObject({
    businessDay: "2026-10-31",
    period: { start: "2026-10-01", end: "2026-11-01" },
  });
});
it("keeps a manager on their own figures even with another person's ID", async () => {
  const [owner] = await suite.db
    .select()
    .from(persons)
    .where(eq(persons.email, "owner@example.test"));
  const contract = await seedEmployment(suite.db, { personId: owner!.id });
  const day = "2026-01-05";
  const [dept] = await suite.db.select().from(departments).where(eq(departments.active, true));
  await withTransaction(suite.db, (tx) =>
    saveTipChoice(tx, dept!.id, day, {
      method: "equal",
      from: day,
      personIds: [venue.personId],
    }),
  );
  const device = deviceId(venue.deviceId);
  const { orderId } = await seedOpenOrder(
    suite.db,
    { deviceId: device, nodeId: venue.cfg.nodeId },
    1,
  );
  await seedBillPayment(
    suite.db,
    { workingOrderId: orderId, deviceId: device },
    {
      method: "card",
      applied: "10.00",
      tip: "6.00",
      state: "received",
      at: day + "T12:00:00Z",
    },
  );
  const daily = vi.spyOn(shares, "readDailyTips");
  expect(await (await read()).json()).not.toHaveProperty("totals.tips");
  expect(daily).not.toHaveBeenCalled();
  const query = "kind=month&date=2026-01-05&tips=1";
  expect(await (await read(query)).json()).toMatchObject({
    totals: { personId: venue.personId, tips: 600 },
  });
  const session = await withTransaction(suite.db, (tx) =>
    loginWithPin(tx, { deviceId: venue.deviceId, personId: owner!.id, pin: "1234" }),
  );
  const cookie = venue.cookie.replace(/=[^;]+;/, "=" + session.token + ";");
  const response = await read(query, cookie);
  expect(response.status).toBe(200);
  const body = await response.json();
  expect(body).toMatchObject({
    personId: owner!.id,
    totals: { personId: owner!.id, tips: 0, canOpenContract: false, month: { workedMinutes: 0 } },
  });
  expect(body).toMatchObject({
    totals: {
      runs: [{ employmentIds: [contract], owed: { totalMinutes: 0 }, holidays: { year: 2026 } }],
    },
  });
  for (const key of ["prices", "removable", "correctionDays", "payroll", "owed.paid"])
    expect(body).not.toHaveProperty("totals.runs.0." + key);
  expect(body).not.toHaveProperty("totals.payroll");
  const mismatch = await venue.app.request("/api/attendance/hours?" + query, {
    headers: { cookie, "x-waitron-person": venue.personId },
  });
  for (const [result, code] of [
    [await read(query + "&personId=" + venue.personId, cookie), 400],
    [mismatch, 409],
    [await read(query, ""), 401],
  ] as const) {
    expect(result.status).toBe(code);
    expect(await result.json()).not.toHaveProperty("totals");
  }
});
it("requires the current session before parsing the hours query", async () => {
  const response = await read("garbage", "");
  expect(response.status).toBe(401);
  expect(await response.json()).toMatchObject({ error: { code: "session.required" } });
});
it.each(["ended", "disabled", "deleted", "suspended", "admission", "profile"] as const)(
  "refuses changed %s admission without revealing hours",
  async (kind) => {
    if (kind === "ended")
      await suite.db
        .update(tillSessions)
        .set({ endedAt: now.toISOString() })
        .where(eq(tillSessions.id, venue.sessionId));
    if (kind === "disabled")
      await suite.db.update(devices).set({ active: false }).where(eq(devices.id, venue.deviceId));
    if (kind === "deleted")
      await suite.db
        .update(devices)
        .set({ active: false, deletedAt: now.toISOString() })
        .where(eq(devices.id, venue.deviceId));
    if (kind === "suspended")
      await suite.db
        .update(persons)
        .set(withFoldedPersonChanges({ status: "suspended" }))
        .where(eq(persons.id, venue.personId));
    if (kind === "admission")
      await suite.db
        .delete(deviceProfileAdmissionRoles)
        .where(eq(deviceProfileAdmissionRoles.deviceProfileId, venue.profileId));
    if (kind === "profile")
      await suite.db
        .update(deviceProfiles)
        .set({ capabilities: [] })
        .where(eq(deviceProfiles.id, venue.profileId));
    const before = snapshot();
    const response = await read();
    expect(response.status).toBe(kind === "ended" ? 401 : 403);
    expect(await response.json()).toMatchObject({
      error: {
        code:
          kind === "ended"
            ? "session.required"
            : kind === "disabled" || kind === "deleted"
              ? "device.unauthorized"
              : kind === "profile"
                ? "device.forbidden_action"
                : "attendance.not_permitted",
      },
    });
    expect(snapshot()).toEqual(before);
  },
);
it("scopes frozen snapshots and current entries to the session person", async () => {
  const [other] = await suite.db
    .select()
    .from(persons)
    .where(eq(persons.email, "owner@example.test"));
  await withTransaction(suite.db, async (tx) => {
    const common = {
      ...venue.cfg,
      personId: other!.id,
      origin: deviceOrigin(venue.deviceId),
      offsetMinutes: 60,
    };
    await backend.clockIn(tx, { ...common, at: "2026-01-05T09:00:00Z" });
    await backend.clockOut(tx, { ...common, at: "2026-01-05T18:00:00Z" });
    await closePayPeriod(tx, {
      paidBreakPolicy: null,
      ...venue.cfg,
      period: { start: "2026-01-01", end: "2026-02-01" },
      clock: { timeZone: "Europe/Madrid", dayCutover: "05:00", cutoverChanges: [] },
      now: "2026-02-01T04:00:00Z",
      origin: { source: "dashboard", deviceId: null },
    });
  });
  const response = await read();
  expect(response.status).toBe(200);
  const value = (await response.json()) as PersonHours;
  expect(value.workedMinutes).toBe(480);
  expect(value.record.closures[0]!.snapshot.sessions.map((s) => s.personId)).toEqual([
    venue.personId,
  ]);
  expect(value.record.closures[0]!.snapshot.entries.map((e) => e.entry.personId)).toEqual([
    venue.personId,
    venue.personId,
  ]);
  expect(value.record.entries.every((e) => e.entry.personId === venue.personId)).toBe(true);
});
it.each(["personId=foreign", "kind=pay-period", "date=2026-02-30", "kind=week&kind=month"])(
  "rejects widened or malformed scope %s",
  async (extra) => {
    const response = await read(`kind=month&${extra}`);
    expect(response.status).toBe(400);
    expect(await response.json()).toMatchObject({ error: { code: "management.request_invalid" } });
  },
);
function gate() {
  let resolve!: () => void;
  const promise = new Promise<void>((done) => {
    resolve = done;
  });
  return { promise, resolve };
}
it.each(["session", "admission", "allowed"] as const)(
  "rechecks the inner %s state after initial authentication",
  async (kind) => {
    expect((await read()).status).toBe(200);
    const entered = gate(),
      release = gate();
    const real = suite.db.withWriteLock.bind(suite.db);
    let calls = 0;
    const spy = vi
      .spyOn(suite.db, "withWriteLock")
      .mockImplementation(async <T>(body: () => Promise<T>) => {
        if (++calls === 2) {
          entered.resolve();
          await release.promise;
        }
        return real(body);
      });
    const before = await suite.db.select().from(timeEntries);
    const asked = read();
    try {
      await entered.promise;
      if (kind === "session")
        await suite.db
          .update(tillSessions)
          .set({ endedAt: now.toISOString() })
          .where(eq(tillSessions.id, venue.sessionId));
      if (kind === "admission")
        await suite.db
          .delete(deviceProfileAdmissionRoles)
          .where(eq(deviceProfileAdmissionRoles.deviceProfileId, venue.profileId));
    } finally {
      release.resolve();
      spy.mockRestore();
    }
    const response = await asked;
    expect(response.status).toBe(kind === "allowed" ? 200 : kind === "session" ? 401 : 403);
    if (kind !== "allowed")
      expect(await response.json()).toMatchObject({
        error: { code: kind === "session" ? "session.required" : "attendance.not_permitted" },
      });
    expect(await suite.db.select().from(timeEntries)).toEqual(before);
  },
);
