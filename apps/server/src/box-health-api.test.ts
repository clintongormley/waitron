import { seedPersons } from "@waitron/identity/test/person-rows.js";
import { IncomingMessage, ServerResponse } from "node:http";
import { Socket } from "node:net";
import { Hono } from "hono";
import { eq, sql } from "drizzle-orm";
import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  printers,
  saveSettings,
  setEquipmentNotNeeded,
  activityLog,
  withTransaction,
  type Database,
  withFoldedPersonChanges,
} from "@waitron/db";
import { cardReaders, PAYMENTS_SETTINGS, readPaymentsSettings } from "@waitron/payments";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import {
  hashSessionToken,
  dashboardSessions,
  persons,
  startManagementSession,
  withPassiveManagementRead,
  type BuiltInRoleKey,
} from "@waitron/identity";
import { fixturePinHash } from "./testing/known-secret-hashes.js";
import { FakeFiscalBackend } from "@waitron/fiscal/src/testing/fake-backend.js";
import { manifestSets, migrationOptionsFor } from "@waitron/migrations";
import { MANAGEMENT_COOKIE } from "@waitron/server-kit";
import { AppError } from "@waitron/shared";
import { collectBoxHealth, type BoxHealth, type BoxHealthReaders } from "./box-health.js";
import { mountBoxHealthApi } from "./box-health-api.js";
import type { FreedSpace } from "./free-space-now.js";
import { createStaffNoticeLog } from "./staff-notices.js";
import { systemClock } from "./till-backend.js";
import { writeRefusingDb } from "./testing/write-refusing-db.js";
import type { BoxHostClient, UpgradeSettingsAnswer } from "./box-host-client.js";
import { readOnlyGate } from "./read-only-gate.js";
import { isReadOnlyExempt } from "./read-only-exemptions.js";
import "./errors.js";

const suite = useVenueDb({ migrations: migrationOptionsFor(manifestSets(), null) });

const HEALTH = { at: "2026-10-22T09:00:00.000Z" } as BoxHealth;
const FREED: FreedSpace = {
  freedBytes: 700_000,
  deleted: 3,
  failed: 0,
  backupRunning: false,
  freeBytes: 900_000,
};

interface Person {
  id: string;
  token: string;
  cookie: string;
}

let manager: Person;
let admin: Person;
let supervisor: Person;

async function seedPerson(role: BuiltInRoleKey, name: string): Promise<Person> {
  return withTransaction(suite.db, async (tx) => {
    const [p] = await seedPersons(tx, { displayName: name, pinHash: fixturePinHash("1234"), role });
    const session = await startManagementSession(tx, { method: "password", personId: p!.id });
    return { id: p!.id, token: session.token, cookie: `${MANAGEMENT_COOKIE}=${session.token}` };
  });
}

beforeEach(async () => {
  manager = await seedPerson("manager", "Martha");
  admin = await seedPerson("admin", "Anna");
  supervisor = await seedPerson("supervisor", "Simon");
});

function mount(
  db: Database,
  readHealth: () => Promise<BoxHealth> = async () => HEALTH,
  posture = { mirror: false, fenced: false },
) {
  const deps = {
    db,
    readHealth: vi.fn(readHealth),
    upgradeSettings: {
      nodeId: "box-1",
      clear: vi.fn(),
      setUpgradePermission: vi.fn<NonNullable<BoxHostClient["setUpgradePermission"]>>(),
      readUpgradeSettings: vi.fn<() => Promise<UpgradeSettingsAnswer>>(),
      saveUpgradeSettings: vi.fn<() => Promise<UpgradeSettingsAnswer>>(),
    },
    freeSpace: vi.fn<(personId: string) => Promise<FreedSpace>>(async () => FREED),
    restart: vi.fn<() => void>(),
    venue: { language: "en" as const },
    clockSet: {
      backend: new FakeFiscalBackend(db),
      witnesses: () => [],
      clearWitnesses: () => {},
      clock: systemClock(),
      nodeId: "node-1",
      steady: () => 0,
      readBoot: () => ({ ms: 0, id: null }),
      devMode: false,
    },
  };
  const app = new Hono();
  app.use(
    "*",
    readOnlyGate(
      () => posture.mirror || posture.fenced,
      (c) => isReadOnlyExempt(c.req, posture),
    ),
  );
  app.use("*", async (c, next) => {
    if (c.req.method === "GET" && c.req.header("x-waitron-live") === "1") {
      await withPassiveManagementRead(next);
    } else await next();
  });
  const logs: unknown[][] = [];
  mountBoxHealthApi(app, deps, (...fields) => logs.push(fields));
  return { app, deps, logs };
}

function get(app: Hono, cookie?: string, passive = false) {
  return app.request("/api/box/health", {
    headers: {
      ...(cookie === undefined ? {} : { cookie }),
      ...(passive ? { "x-waitron-live": "1" } : {}),
    },
  });
}

function post(app: Hono, cookie?: string) {
  return app.request("/api/box/free-space", {
    method: "POST",
    headers: cookie === undefined ? {} : { cookie },
  });
}

function restartRequest(app: Hono, outgoing: ServerResponse, cookie?: string) {
  return app.request(
    "/api/box/restart",
    { method: "POST", headers: cookie === undefined ? {} : { cookie } },
    { outgoing },
  );
}

/** Not through `withTransaction`, whose drain would deliver a change a case left waiting. */
async function setLastSeen(person: Person, at: Date): Promise<void> {
  await suite.db
    .update(dashboardSessions)
    .set({ lastSeenAt: at.toISOString() })
    .where(eq(dashboardSessions.tokenHash, hashSessionToken(person.token)));
}

async function lastSeen(person: Person): Promise<string> {
  const [row] = await suite.db
    .select({ lastSeenAt: dashboardSessions.lastSeenAt })
    .from(dashboardSessions)
    .where(eq(dashboardSessions.tokenHash, hashSessionToken(person.token)));
  return row!.lastSeenAt;
}

/** A full disk modelled as a write lock that refuses every turn, reads included, before anything in
 * it runs. */
function lockRefusingDb(error: Error): Database {
  return new Proxy(suite.db, {
    get(target, prop) {
      if (prop === "withWriteLock") {
        return async () => {
          throw error;
        };
      }
      const value = Reflect.get(target, prop, target) as unknown;
      return typeof value === "function"
        ? (value as (...args: unknown[]) => unknown).bind(target)
        : value;
    },
  });
}

const DISK_FULL = () => new AppError("storage.disk_full", {});

describe.each([
  ["with room", () => suite.db],
  ["on a full disk", () => lockRefusingDb(DISK_FULL())],
])("%s", (_label, db) => {
  it("a manager reads the health and frees space as themselves", async () => {
    const { app, deps } = mount(db());
    const read = await get(app, manager.cookie);
    expect(read.status).toBe(200);
    expect(await read.json()).toEqual(HEALTH);
    const freed = await post(app, manager.cookie);
    expect(freed.status).toBe(200);
    expect(await freed.json()).toEqual(FREED);
    expect(deps.freeSpace).toHaveBeenCalledTimes(1);
    expect(deps.freeSpace).toHaveBeenCalledWith(manager.id);
  });

  it("an admin reads the health and frees space too", async () => {
    const { app, deps } = mount(db());
    expect((await get(app, admin.cookie)).status).toBe(200);
    expect((await post(app, admin.cookie)).status).toBe(200);
    expect(deps.freeSpace).toHaveBeenCalledWith(admin.id);
  });

  async function expectRefused(cookie: string | undefined, status: number, code: string) {
    const { app, deps } = mount(db());
    for (const response of [
      await get(app, cookie),
      await get(app, cookie, true),
      await post(app, cookie),
    ]) {
      expect(response.status).toBe(status);
      expect(((await response.json()) as { error: { code: string } }).error.code).toBe(code);
    }
    expect(deps.readHealth).not.toHaveBeenCalled();
    expect(deps.freeSpace).not.toHaveBeenCalled();
  }

  it("refuses a request with no session", async () => {
    await expectRefused(undefined, 401, "management_session.required");
  });

  it("refuses a supervisor, who may not manage the system", async () => {
    await expectRefused(supervisor.cookie, 403, "authorization.not_permitted");
  });

  it("refuses an ended session", async () => {
    await withTransaction(suite.db, (tx) =>
      tx
        .update(dashboardSessions)
        .set({ endedAt: new Date().toISOString() })
        .where(eq(dashboardSessions.tokenHash, hashSessionToken(manager.token))),
    );
    await expectRefused(manager.cookie, 401, "management_session.required");
  });

  it("refuses a session idle for 31 minutes", async () => {
    await setLastSeen(manager, new Date(Date.now() - 31 * 60_000));
    await expectRefused(manager.cookie, 401, "management_session.expired");
  });

  it("refuses a suspended person", async () => {
    await withTransaction(suite.db, (tx) =>
      tx
        .update(persons)
        .set(withFoldedPersonChanges({ status: "suspended" }))
        .where(eq(persons.id, manager.id)),
    );
    await expectRefused(manager.cookie, 403, "person.suspended");
  });
});

describe.each([
  ["with room", () => suite.db],
  ["on a full disk", () => lockRefusingDb(DISK_FULL())],
])("restarting the server %s", (_label, db) => {
  const responseOutgoing = () => new ServerResponse(new IncomingMessage(new Socket()));

  it("an administrator's restart answers first and restarts once the answer is sent", async () => {
    const { app, deps, logs } = mount(db());
    const outgoing = responseOutgoing();
    const response = await restartRequest(app, outgoing, admin.cookie);
    expect(response.status).toBe(202);
    expect(await response.json()).toEqual({});
    expect(logs).toContainEqual(["info", "box.restart_requested", { personId: admin.id }]);
    expect(deps.restart).not.toHaveBeenCalled();
    outgoing.emit("finish");
    outgoing.emit("close");
    expect(deps.restart).toHaveBeenCalledTimes(1);
  });

  it("a Manager may restart the box", async () => {
    const { app, deps } = mount(db());
    const outgoing = responseOutgoing();
    const response = await restartRequest(app, outgoing, manager.cookie);
    expect(response.status).toBe(202);
    expect(deps.restart).not.toHaveBeenCalled();
    outgoing.emit("finish");
    expect(deps.restart).toHaveBeenCalledTimes(1);
  });

  it("a restart that throws is logged and the answer still stands", async () => {
    const { app, deps, logs } = mount(db());
    deps.restart.mockImplementation(() => {
      throw Object.assign(new Error("exit failed"), { code: "EIO" });
    });
    const outgoing = responseOutgoing();
    const response = await restartRequest(app, outgoing, admin.cookie);
    expect(response.status).toBe(202);
    expect(() => outgoing.emit("finish")).not.toThrow();
    expect(deps.restart).toHaveBeenCalledTimes(1);
    expect(logs).toContainEqual([
      "error",
      "server.restart_failed",
      { errorCode: null, errno: "EIO", reason: null },
    ]);
  });

  it.each([
    [
      "a supervisor without system.manage",
      () => supervisor.cookie,
      403,
      { code: "authorization.not_permitted", params: { permission: "system.manage" } },
    ],
    ["a request with no session", () => undefined, 401, { code: "management_session.required" }],
  ])("refuses %s and does not restart", async (_who, cookie, status, error) => {
    const { app, deps, logs } = mount(db());
    const outgoing = responseOutgoing();
    const response = await restartRequest(app, outgoing, cookie());
    expect(response.status).toBe(status);
    expect(await response.json()).toMatchObject({ error });
    outgoing.emit("finish");
    outgoing.emit("close");
    expect(deps.restart).not.toHaveBeenCalled();
    expect(logs.map(([, event]) => event)).not.toContain("box.restart_requested");
  });
});

describe("the session's last-seen time", () => {
  const minuteAgo = () => new Date(Date.now() - 60_000);

  it("is left alone by a passive read and moved by a read or a deletion someone asked for", async () => {
    const { app } = mount(suite.db);

    const seeded = minuteAgo();
    await setLastSeen(manager, seeded);
    expect((await get(app, manager.cookie, true)).status).toBe(200);
    expect(await lastSeen(manager)).toBe(seeded.toISOString());

    for (const call of [() => get(app, manager.cookie), () => post(app, manager.cookie)]) {
      const before = minuteAgo();
      await setLastSeen(manager, before);
      expect((await call()).status).toBe(200);
      expect(Date.parse(await lastSeen(manager))).toBeGreaterThan(before.getTime());
    }
  });

  it("is left alone on a full disk, read or deletion, passive or not", async () => {
    const { app } = mount(lockRefusingDb(DISK_FULL()));
    for (const call of [
      () => get(app, manager.cookie, true),
      () => get(app, manager.cookie),
      () => post(app, manager.cookie),
    ]) {
      const seeded = minuteAgo();
      await setLastSeen(manager, seeded);
      expect((await call()).status).toBe(200);
      expect(await lastSeen(manager)).toBe(seeded.toISOString());
    }
  });
});

function readers(): BoxHealthReaders {
  return {
    now: () => new Date("2026-10-22T09:00:00Z"),
    notices: {
      sources: () => [],
      clock: { now: () => ({ at: new Date("2026-10-22T09:00:00Z"), trusted: true }) as never },
      filing: () => true,
      log: createStaffNoticeLog(() => {}),
    },
    stream: () => ({ state: "off" }),
    timeHealth: async () => ({ synced: true, source: "timedatectl", warn: false }),
    disk: { since: () => new Date("2026-10-22T08:00:00Z") },
    space: {
      current: () => ({ freeBytes: 0, readAt: new Date("2026-10-22T09:00:00Z"), lowSince: null }),
    },
    usage: async () => ({
      freeBytes: 0,
      totalBytes: 100_000,
      databaseBytes: 10,
      backupsBytes: 20,
      logBytes: 30,
      otherBytes: 40,
    }),
    free: async () => 0,
    leftovers: async () => ({ bytes: 700_000, backupRunning: false }),
    paymentsEnabled: true,
    canFree: () => true,
  };
}

describe("equipment choices", () => {
  function mark(app: Hono, person: Person, kind: string, notNeeded: unknown) {
    return app.request("/api/box/equipment", {
      method: "POST",
      headers: { cookie: person.cookie, "content-type": "application/json" },
      body: JSON.stringify({ kind, notNeeded }),
    });
  }

  it("shares independent choices between managers and allows undo", async () => {
    const { app } = mount(suite.db, () => collectBoxHealth(suite.db, readers()));
    const choices = async () =>
      ((await (await get(app, admin.cookie)).json()) as BoxHealth).notNeeded;
    expect((await mark(app, manager, "printers", true)).status).toBe(200);
    expect(await choices()).toEqual({ printers: true, readers: false });
    expect((await mark(app, admin, "readers", true)).status).toBe(200);
    expect((await mark(app, manager, "printers", false)).status).toBe(200);
    expect(await choices()).toEqual({ printers: false, readers: true });
  });

  it("requires system.manage and a boolean for one of the two kinds", async () => {
    const { app } = mount(suite.db);
    expect((await mark(app, supervisor, "readers", true)).status).toBe(403);
    expect((await mark(app, manager, "backups", true)).status).toBe(400);
    expect((await mark(app, manager, "printers", "false")).status).toBe(400);
  });

  it("keeps health and automatic resets available with unreadable choices", async () => {
    await suite.db.run(sql`insert into settings (module, version, revision, doc, updated_at)
       values ('equipment_not_needed', 99, 1, '{}', ${new Date().toISOString()})`);
    const events: string[] = [];
    const source = readers();
    source.notices.log = createStaffNoticeLog((_level, event) => events.push(event));
    const { app } = mount(suite.db, () => collectBoxHealth(suite.db, source));
    const response = await get(app, admin.cookie);
    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({ printers: [], readers: [] });
    await withTransaction(suite.db, async (tx) => {
      await setEquipmentNotNeeded(tx, "printers", false, null);
      await tx.insert(printers).values({ name: "Bar", transport: "network_tcp", host: "10.0.0.1" });
    });
    expect(await (await get(app, admin.cookie)).json()).toMatchObject({
      printers: [{ name: "Bar" }],
    });
    expect(
      suite.db.get(sql`select version from settings where module='equipment_not_needed'`),
    ).toEqual({ version: 99 });
    expect(events).toEqual(["staff_notice.source_unavailable"]);
  });

  it("refuses a stale reader choice after a connected reader is added", async () => {
    const { app } = mount(suite.db);
    await suite.db
      .insert(cardReaders)
      .values({ provider: "stub", providerRef: "counter", name: "Counter" });
    expect((await mark(app, manager, "readers", true)).status).toBe(409);
  });

  it("refuses a stale reader choice after a standalone machine is added", async () => {
    const { app } = mount(suite.db);
    await withTransaction(suite.db, async (tx) => {
      const { doc, revision } = await readPaymentsSettings(tx);
      await saveSettings(tx, PAYMENTS_SETTINGS, {
        doc: {
          ...doc,
          otherCardMachines: [{ id: "bank", name: "Bank terminal", paysInto: "other" }],
        },
        expectedRevision: revision,
        personId: null,
      });
    });
    expect((await mark(app, manager, "readers", true)).status).toBe(409);
  });

  it("refuses a stale choice after a printer is added", async () => {
    const { app } = mount(suite.db);
    await suite.db
      .insert(printers)
      .values({ name: "Bar", transport: "network_tcp", host: "10.0.0.1" });
    expect((await mark(app, manager, "printers", true)).status).toBe(409);
  });
});

describe("on a full disk with a change waiting to be delivered", () => {
  beforeEach(() => {
    suite.db.run(
      sql`insert into change_log (id, payload) values ('zz1', '{"resource":"zz","id":"1"}')`,
    );
  });

  const waiting = () => suite.db.all<{ id: string }>(sql`select id from change_log`).length;

  it("the stand-in refuses the change-log delivery a transaction ends with", async () => {
    await expect(withTransaction(writeRefusingDb(suite.db), async () => {})).rejects.toMatchObject({
      code: "storage.disk_full",
    });
    expect(waiting()).toBe(1);
  });

  it("shows who allowed the upgrade after a busy night, even during installation", async () => {
    const at = "2026-10-22T09:00:00.000Z";
    const { app } = mount(suite.db, () =>
      collectBoxHealth(suite.db, {
        ...readers(),
        upgradeBackup: {
          status: async () => ({
            result: null,
            installing: true,
            waiting: {
              version: "1.5.0",
              since: at,
              reason: "busy",
              permission: { personId: manager.id, at },
            },
          }),
          settings: async () => ({
            ok: true,
            settings: { version: 1, revision: 1, automatic: true, start: "03:00", end: "05:00" },
          }),
          last: async () => undefined,
        },
      }),
    );
    expect((await (await get(app, admin.cookie)).json()).upgradeBackup).toEqual({
      version: "1.5.0",
      start: "03:00",
      end: "05:00",
      installing: true,
      permission: { name: "Martha", at, reason: "busy" },
    });
  });

  it("keeps the rest of Box status available when the offered upgrade read fails", async () => {
    const result = {
      attemptId: "attempt-1",
      finishedAt: "2026-11-21T03:45:00.000Z",
      fromVersion: "1.2.2",
      toVersion: "1.2.3",
      status: "rolled-back",
    } as const;
    const lastOfferedUpgrade = vi
      .fn<() => Promise<typeof result>>()
      .mockResolvedValueOnce(result)
      .mockRejectedValueOnce(new Error("host unavailable"));
    const { app } = mount(suite.db, () =>
      collectBoxHealth(suite.db, { ...readers(), lastOfferedUpgrade }),
    );
    const initial = await get(app, manager.cookie);
    expect(initial.status).toBe(200);
    expect(await initial.json()).toMatchObject({ lastOfferedUpgrade: result });

    const fallback = await get(app, manager.cookie);
    expect(fallback.status).toBe(200);
    const body = await fallback.json();
    expect(body).not.toHaveProperty("lastOfferedUpgrade");
    expect(body).toMatchObject({ disk: { stoppedSince: "2026-10-22T08:00:00.000Z" } });
  });

  it("shows the system update, and leaves it out when there is none or its read fails", async () => {
    const row = { state: "preparing", date: "2026-12-25", step: 2 } as const;
    const system = vi
      .fn<NonNullable<BoxHealthReaders["system"]>>()
      .mockResolvedValueOnce(row)
      .mockResolvedValueOnce(undefined)
      .mockRejectedValueOnce(new Error("no clock"));
    const { app } = mount(suite.db, () => collectBoxHealth(suite.db, { ...readers(), system }));
    expect(await (await get(app, manager.cookie)).json()).toMatchObject({ system: row });
    for (const read of ["none", "failed"]) {
      const response = await get(app, manager.cookie);
      expect(response.status, read).toBe(200);
      expect(await response.json()).not.toHaveProperty("system");
    }
  });

  it("answers the box's real health read, passive or not, and leaves the change waiting", async () => {
    const db = writeRefusingDb(suite.db);
    const { app } = mount(db, () => collectBoxHealth(db, readers()));
    for (const passive of [false, true]) {
      const seeded = new Date(Date.now() - 60_000);
      await setLastSeen(manager, seeded);
      const response = await get(app, manager.cookie, passive);
      expect(response.status).toBe(200);
      const body = (await response.json()) as BoxHealth;
      expect(body.disk.stoppedSince).toBe("2026-10-22T08:00:00.000Z");
      expect(body.sales).toEqual({ lastAt: null });
      expect(await lastSeen(manager)).toBe(seeded.toISOString());
    }
    expect(waiting()).toBe(1);
  });
});

describe("errors other than a full disk", () => {
  it("are not retried by the fallback session check", async () => {
    const { app, deps } = mount(lockRefusingDb(new Error("boom")));
    for (const response of [await get(app, manager.cookie), await post(app, manager.cookie)]) {
      expect(response.status).toBe(500);
      expect(await response.json()).toEqual({ error: { code: "server.internal" } });
    }
    expect(deps.readHealth).not.toHaveBeenCalled();
    expect(deps.freeSpace).not.toHaveBeenCalled();
  });

  it("a health read refused by a full disk answers 507", async () => {
    const { app } = mount(suite.db, async () => {
      throw new AppError("storage.disk_full", {});
    });
    const response = await get(app, manager.cookie);
    expect(response.status).toBe(507);
    expect(await response.json()).toEqual({ error: { code: "storage.disk_full", params: {} } });
  });
});

it.each(["clock-challenge", "clock-set", "clock-confirm"])(
  "refuses a default Manager at %s without Manage boxes",
  async (route) => {
    const { deps } = mount(suite.db);
    const app = new Hono();
    const unexpected = async () => {
      throw new Error("A refused clock request reached fiscal work");
    };
    mountBoxHealthApi(
      app,
      {
        ...deps,
        clockSet: {
          ...deps.clockSet,
          backend: Object.assign(deps.clockSet.backend, { confirmClockStep: unexpected }),
          requestFromBox: () => false,
          correction: { steps: () => 0, set: unexpected, inTurn: (fn) => fn() },
        },
      },
      () => {},
    );
    const response = await app.request(`/api/box/${route}`, {
      method: "POST",
      headers: { cookie: manager.cookie, "content-type": "application/json" },
      body: JSON.stringify({ challengeId: "not-issued", deviceAt: Date.now() }),
    });
    expect(response.status).toBe(403);
    expect(await response.json()).toEqual({
      error: { code: "authorization.not_permitted", params: { permission: "node.manage" } },
    });
  },
);

describe("overnight upgrade settings", () => {
  const path = "/api/box/upgrade-settings";
  const edit = { revision: 2, automatic: false, start: "01:00", end: "07:30" };
  const save = (app: Hono, cookie: string) =>
    app.request(path, { method: "POST", headers: { cookie }, body: JSON.stringify(edit) });

  it("lets a manager read the saved window and save a change", async () => {
    const { app, deps } = mount(suite.db);
    const current = {
      version: 1,
      revision: 2,
      automatic: true,
      start: "03:00",
      end: "05:00",
    } as const;
    const saved = { ...edit, version: 1, revision: 3 } as const;
    deps.upgradeSettings.readUpgradeSettings.mockResolvedValue({ ok: true, settings: current });
    deps.upgradeSettings.saveUpgradeSettings.mockResolvedValue({ ok: true, settings: saved });
    const get = await app.request(path, { headers: { cookie: manager.cookie } });
    expect(get.status).toBe(200);
    expect(await get.json()).toEqual(current);
    const post = await save(app, manager.cookie);
    expect(post.status).toBe(200);
    expect(await post.json()).toEqual(saved);
    expect(deps.upgradeSettings.saveUpgradeSettings).toHaveBeenCalledExactlyOnceWith(edit);
    expect(deps.upgradeSettings.clear).toHaveBeenCalledOnce();
  });

  it("refuses reads and writes without system.manage before contacting the host", async () => {
    const { app, deps } = mount(suite.db);
    for (const response of [
      await app.request(path, { headers: { cookie: supervisor.cookie } }),
      await save(app, supervisor.cookie),
    ]) {
      expect(response.status).toBe(403);
      expect(await response.json()).toMatchObject({
        error: { code: "authorization.not_permitted" },
      });
    }
    expect(deps.upgradeSettings.readUpgradeSettings).not.toHaveBeenCalled();
    expect(deps.upgradeSettings.saveUpgradeSettings).not.toHaveBeenCalled();
  });

  it.each([
    { mirror: true, fenced: false },
    { mirror: false, fenced: true },
  ])("refuses to save on a read-only box %j", async (posture) => {
    const { app, deps } = mount(suite.db, undefined, posture);
    const response = await save(app, manager.cookie);
    expect(response.status).toBe(403);
    expect(await response.json()).toMatchObject({ error: { code: "node.read_only" } });
    expect(deps.upgradeSettings.saveUpgradeSettings).not.toHaveBeenCalled();
  });

  it.each([
    ["stale", 409, "upgrade.settings_stale"],
    ["busy", 409, "upgrade.settings_busy"],
    ["unavailable", 503, "upgrade.settings_unavailable"],
    ["invalid", 400, "management.request_invalid"],
  ] as const)("reports a %s host refusal", async (reason, status, code) => {
    const { app, deps } = mount(suite.db);
    deps.upgradeSettings.saveUpgradeSettings.mockResolvedValue({ ok: false, reason });
    const response = await save(app, manager.cookie);
    expect(response.status).toBe(status);
    expect(await response.json()).toMatchObject({ error: { code } });
  });

  it("bounds the settings sent to the host", async () => {
    const { app, deps } = mount(suite.db);
    const response = await app.request(path, {
      method: "POST",
      headers: { cookie: manager.cookie },
      body: JSON.stringify({ ...edit, start: "0".repeat(700) }),
    });
    expect(response.status).toBe(400);
    expect(await response.json()).toMatchObject({ error: { code: "management.request_invalid" } });
    expect(deps.upgradeSettings.saveUpgradeSettings).not.toHaveBeenCalled();
  });
});

describe("one overnight upgrade", () => {
  const version = "1.5.0";
  const decide = (app: Hono, person: Person, allow: unknown) =>
    app.request("/api/box/upgrade-permission", {
      method: "POST",
      headers: { cookie: person.cookie },
      body: JSON.stringify({ version, allow, personId: supervisor.id }),
    });

  it("only sends a manager's explicit decision to the host", async () => {
    const { app, deps } = mount(suite.db);
    for (const allow of [true, false]) {
      const response = await decide(app, supervisor, allow);
      expect(response.status).toBe(403);
      expect(await response.json()).toMatchObject({
        error: { code: "authorization.not_permitted", params: { permission: "system.manage" } },
      });
    }
    expect((await decide(app, manager, "false")).status).toBe(400);
    expect(deps.upgradeSettings.setUpgradePermission).not.toHaveBeenCalled();
  });

  it("refuses an unrecorded request but still withdraws and reports the log failure", async () => {
    const { app, deps, logs } = mount(suite.db);
    try {
      suite.db.run(sql`CREATE TEMP TRIGGER reject_log BEFORE INSERT ON activity_log
      BEGIN SELECT RAISE(ABORT, 'no activity space'); END`);
      const host = deps.upgradeSettings;
      host.setUpgradePermission.mockResolvedValue("saved");
      const refused = await decide(app, manager, true);
      expect(host.setUpgradePermission).not.toHaveBeenCalled();
      expect(await refused.json()).toMatchObject({
        error: { code: "upgrade.request_not_recorded" },
      });
      expect(await (await decide(app, manager, false)).json()).toEqual({ result: "saved" });
      expect(host.setUpgradePermission).toHaveBeenCalledExactlyOnceWith(version, manager.id, false);
      expect(logs).toContainEqual([
        "error",
        "upgrade.withdrawal_log_failed",
        { version, personId: manager.id },
      ]);
    } finally {
      suite.db.run(sql`DROP TRIGGER IF EXISTS reject_log`);
    }
  });

  it("keeps the disk full refusal for a request", async () => {
    const { app, deps } = mount(lockRefusingDb(DISK_FULL()));
    const refused = await decide(app, manager, true);
    expect(await refused.json()).toMatchObject({ error: { code: "storage.disk_full" } });
    expect(deps.upgradeSettings.setUpgradePermission).not.toHaveBeenCalled();
  });

  it("records each request and successful withdrawal under the signed-in person and refreshes even on a duplicate or replaced offer", async () => {
    const { app, deps } = mount(suite.db);
    const host = deps.upgradeSettings;
    for (const [result, person, allow] of [
      ["saved", manager, true],
      ["unchanged", admin, true],
      ["saved", admin, false],
      ["replaced", manager, true],
    ] as const) {
      host.setUpgradePermission.mockResolvedValueOnce(result);
      const response = await decide(app, person, allow);
      expect(response.status).toBe(200);
      expect(await response.json()).toEqual({ result });
      expect(host.setUpgradePermission).toHaveBeenLastCalledWith(version, person.id, allow);
    }
    expect(host.clear).toHaveBeenCalledTimes(4);
    const rows = await suite.db
      .select()
      .from(activityLog)
      .where(eq(activityLog.subjectId, "box-1"));
    expect(rows).toMatchObject([
      { kind: "upgrade.allow_requested", personId: manager.id, data: { version } },
      { kind: "upgrade.allow_requested", personId: admin.id, data: { version } },
      { kind: "upgrade.withdrawn", personId: admin.id, data: { version } },
      { kind: "upgrade.allow_requested", personId: manager.id, data: { version } },
    ]);
  });
});
