import { seedPersons } from "@waitron/identity/test/person-rows.js";
import { Hono } from "hono";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { withTransaction } from "@waitron/db";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import { hashPin, startManagementSession, type BuiltInRoleKey } from "@waitron/identity";
import { manifestSets, migrationOptionsFor } from "@waitron/migrations";
import { MANAGEMENT_COOKIE } from "@waitron/server-kit";
import { BOX_HOST_ROUTE_CALLS, createHostPlaces } from "./box-host-api.js";
import {
  type BoxHostRequests,
  boxHostRequests,
  DEFAULT_HOST_READ_MS,
  type SystemReading,
} from "./box-host-client.js";
import { boxSystem, mountBoxSystemApi } from "./box-system.js";
import { closeFakeBoxHosts, fakeBoxHost } from "./testing/fake-box-host.js";

const suite = useVenueDb({ migrations: migrationOptionsFor(manifestSets(), null) });
afterEach(closeFakeBoxHosts);

const TESTED = "2026-12-25";
const CLOCK = { timeZone: "Europe/Madrid", dayCutover: "05:00", cutoverChanges: [] };
const READING: SystemReading = {
  date: "2026-11-30",
  state: "idle",
  step: null,
  target: null,
  reason: null,
  wentBack: false,
  at: null,
};
const PREPARE = "/api/box/system/prepare";
const RESTART = "/api/box/system/restart";
type SystemHost = Required<Pick<BoxHostRequests, "systemRead" | "systemPrepare" | "systemRestart">>;

function fakeHost() {
  return {
    systemRead: vi.fn<SystemHost["systemRead"]>(async () => ({ available: true, ...READING })),
    systemPrepare: vi.fn<SystemHost["systemPrepare"]>(async () => ({ available: true })),
    systemRestart: vi.fn<SystemHost["systemRestart"]>(async () => ({ available: true })),
  };
}

function setUp(host: Partial<SystemHost> = fakeHost()) {
  let at = Date.parse("2026-12-29T12:00:00.000Z");
  const serving = { current: true };
  const places = createHostPlaces();
  const system = boxSystem({
    host,
    places,
    now: () => new Date(at),
    venueClock: async () => CLOCK,
    serving: () => serving.current,
    tested: TESTED,
  });
  const app = new Hono();
  mountBoxSystemApi(app, { db: suite.db, system }, () => {});
  const post = async (path: string, cookie?: string) => {
    const response = await app.request(path, {
      method: "POST",
      headers: cookie === undefined ? {} : { cookie },
    });
    return { status: response.status, body: await response.json() };
  };
  return { system, post, places, serving, pass: (ms: number) => (at += ms) };
}

async function seed(role: BuiltInRoleKey) {
  return withTransaction(suite.db, async (tx) => {
    const [p] = await seedPersons(tx, { displayName: role, pinHash: hashPin("1234"), role });
    const session = await startManagementSession(tx, { method: "password", personId: p!.id });
    return { id: p!.id, cookie: `${MANAGEMENT_COOKIE}=${session.token}` };
  });
}
let manager: { id: string; cookie: string };
beforeEach(async () => {
  manager = await seed("manager");
});

describe("the system update's reading", () => {
  it("is asked of the host again after three seconds, not sooner", async () => {
    const host = fakeHost();
    const { system, pass } = setUp(host);
    expect(await system.row()).toEqual({ state: "available", date: TESTED });
    expect(await system.updateWaits()).toBe(true);
    pass(2_999);
    await system.row();
    expect(host.systemRead).toHaveBeenCalledTimes(1);
    expect(host.systemRead).toHaveBeenCalledWith({ source: "server" });
    host.systemRead.mockResolvedValue({ available: true, ...READING, date: TESTED });
    pass(1);
    expect(await system.row()).toBeUndefined();
    expect(await system.updateWaits()).toBe(false);
    expect(host.systemRead).toHaveBeenCalledTimes(2);
  });

  it("a spare has no system member, no alert, and does not ask its host", async () => {
    const host = fakeHost();
    const { system, serving } = setUp(host);
    serving.current = false;
    expect(await system.row()).toBeUndefined();
    expect(await system.updateWaits()).toBe(false);
    expect(host.systemRead).not.toHaveBeenCalled();
  });

  it("keeps the last answer for ten minutes while the host is silent, and not once it cannot answer", async () => {
    const host = fakeHost();
    const { system, pass } = setUp(host);
    for (const [reason, after, kept] of [
      ["host_failed", 3_000, true],
      ["timeout", 10 * 60_000, false],
      ["unsupported", 3_000, false],
    ] as const) {
      pass(3_000);
      host.systemRead.mockResolvedValueOnce({ available: true, ...READING });
      await system.row();
      host.systemRead.mockResolvedValueOnce({ available: false, reason } as never);
      pass(after);
      expect(await system.updateWaits(), reason).toBe(kept);
      expect(await system.row()).toEqual(kept ? { state: "available", date: TESTED } : undefined);
    }
    expect(await setUp({}).system.row()).toBeUndefined();
  });

  it("stops waiting for a silent host before the ordinary limit of a host read", async () => {
    const silent = await fakeBoxHost(() => {});
    const started = performance.now();
    const { system } = setUp(boxHostRequests({ socketPath: silent.path }));
    expect(await system.row()).toBeUndefined();
    expect(silent.connections()).toBe(1);
    expect(performance.now() - started).toBeLessThan(DEFAULT_HOST_READ_MS - 1_000);
  });
});

it("sends the host the protocol's own lines and reads its answer", async () => {
  const [ok, reading] = ['{"ok":true}\n', `${JSON.stringify({ ok: true, ...READING })}\n`];
  const box = await fakeBoxHost((line, socket) =>
    socket.end(line.startsWith("system.read ") ? reading : ok),
  );
  const { system } = setUp(boxHostRequests({ socketPath: box.path }));
  const actor = { source: "person", person: manager.id } as const;
  expect(await system.row()).toEqual({ state: "available", date: TESTED });
  expect([await system.prepare(actor), await system.restart(actor)]).toEqual([{}, {}]);
  const sent = `{"date":"${TESTED}","actor":{"source":"person","person":"${manager.id}"}}`;
  expect(box.lines).toEqual([
    'system.read {"actor":{"source":"server"}}',
    `system.prepare ${sent}`,
    `system.restart ${sent}`,
  ]);
});

describe.each([
  ["prepare", PREPARE, "systemPrepare"],
  ["restart", RESTART, "systemRestart"],
] as const)("%s", (_step, path, method) => {
  it("a manager and an administrator may, with the server's own tested day", async () => {
    const host = fakeHost();
    const { post } = setUp(host);
    const admin = await seed("admin");
    for (const { id, cookie } of [manager, admin]) {
      expect(await post(path, cookie)).toEqual({ status: 200, body: {} });
      expect(host[method]).toHaveBeenLastCalledWith(
        { date: TESTED },
        { source: "person", person: id },
      );
    }
    expect(host[method]).toHaveBeenCalledTimes(2);
  });

  it("a waiter and somebody with no session may not", async () => {
    const host = fakeHost();
    const { post } = setUp(host);
    const waiter = await seed("staff");
    expect(await post(path, waiter.cookie)).toMatchObject({
      status: 403,
      body: { error: { code: "authorization.not_permitted" } },
    });
    expect(await post(path)).toMatchObject({
      status: 401,
      body: { error: { code: "management_session.required" } },
    });
    expect(host[method]).not.toHaveBeenCalled();
  });

  it.each([true, false])("the next reading is fresh, accepted: %s", async (accepted) => {
    const host = fakeHost();
    if (!accepted) host[method].mockResolvedValue({ available: false, reason: "timeout" });
    const { system, post } = setUp(host);
    await system.row();
    expect((await post(path, manager.cookie)).status).toBe(accepted ? 200 : 502);
    host.systemRead.mockResolvedValue({ available: true, ...READING, date: TESTED });
    expect(await system.row()).toBeUndefined();
  });

  it("is busy while both host places are taken", async () => {
    const host = fakeHost();
    const { post, places } = setUp(host);
    places.taken = BOX_HOST_ROUTE_CALLS;
    expect(await post(path, manager.cookie)).toMatchObject({
      status: 409,
      body: { error: { code: "box_host.busy" } },
    });
    expect(host[method]).not.toHaveBeenCalled();
  });
});

it.each([
  ["systemPrepare", PREPARE, "busy", 409, "box_host.busy", {}],
  ["systemRestart", RESTART, "busy", 409, "box_host.busy", {}],
  ["systemRestart", RESTART, "upgrade_pending", 409, "box_system.upgrade_pending", {}],
  ["systemRestart", RESTART, "not_running", 502, "box_host.failed", { reason: "not_running" }],
  ["systemRestart", RESTART, "not_ready", 502, "box_host.failed", { reason: "not_ready" }],
] as const)("%s at %s refused as %s", async (method, path, refusal, status, code, params) => {
  const host = fakeHost();
  host[method].mockResolvedValue({ available: false, reason: "refused", refusal } as never);
  expect(await setUp(host).post(path, manager.cookie)).toEqual({
    status,
    body: { error: { code, params } },
  });
});
