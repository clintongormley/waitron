import { seedDeviceProfiles } from "@waitron/db/testing/seed.js";
import { randomUUID } from "node:crypto";
import { StatementSync } from "node:sqlite";
import { Hono, type Context } from "hono";
import { eq } from "drizzle-orm";
import { describe, expect, it, vi } from "vitest";
import { devices, withTransaction } from "@waitron/db";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import { hashDeviceToken, loginWithPin, persons, tillSessions } from "@waitron/identity";
import { manifestSets, migrationOptionsFor } from "@waitron/migrations";
import { codeOf } from "@waitron/server-kit";
import { DEV_DEVICE_HEADER, DEVICE_COOKIE, requireDeviceProof } from "./device-session.js";
import {
  assertRequestDevice,
  requireSession,
  withSessionRead,
  SESSION_COOKIE,
} from "./till-session.js";
import { enrolDeviceForTest } from "./testing/enrol.js";
import { BASIC_ACTIONS } from "./testing/session-device.js";
import { setupPartyVenue } from "./testing/party-venue.js";

let token: string;
let deviceId: string;
let deviceCookie: string;
let deviceToken: string;
let otherId: string;
let otherCookie: string;
let otherToken: string;

const suite = useVenueDb({
  resetPerTest: false,
  migrations: migrationOptionsFor(manifestSets(), null),
  setup: async (db) => {
    const venue = await setupPartyVenue(db);
    const [profile] = await seedDeviceProfiles(db, {
      name: "Till",
      formFactor: "pos",
      capabilities: [...BASIC_ACTIONS],
    });
    const device = await enrolDeviceForTest(db, venue.cfg, {
      name: "Signed-in device",
      profileId: profile!.id,
    });
    const other = await enrolDeviceForTest(db, venue.cfg, {
      name: "Other device",
      profileId: profile!.id,
    });
    deviceId = device.deviceId;
    otherId = other.deviceId;
    otherToken = other.token;
    otherCookie = `${DEVICE_COOKIE}=${otherId}.${other.token}`;
    deviceToken = device.token;
    deviceCookie = `${DEVICE_COOKIE}=${deviceId}.${device.token}`;
    const [owner] = await db
      .select({ id: persons.id })
      .from(persons)
      .where(eq(persons.email, "owner@example.test"));
    token = (
      await withTransaction(db, (tx) =>
        loginWithPin(tx, { deviceId, personId: owner!.id, pin: "1234" }),
      )
    ).token;
  },
});

const EXECUTIONS = ["all", "get", "iterate", "run"] as const;

type Route = (deps: { db: typeof suite.db; devMode: boolean }, c: Context) => Promise<unknown>;

/** The route's refusal code, or "ok", and how many executed statements read the `devices` table. */
async function call(
  route: Route,
  headers: Record<string, string>,
  deps: { devMode: boolean } = { devMode: true },
): Promise<{ code: string; deviceReads: number }> {
  const app = new Hono();
  app.post("/probe", async (c) => {
    try {
      await route({ db: suite.db, ...deps }, c);
      return c.json({ code: "ok" });
    } catch (error) {
      return c.json({ code: codeOf(error) });
    }
  });
  const spies = EXECUTIONS.map((method) => vi.spyOn(StatementSync.prototype, method));
  try {
    const response = await app.request("/probe", { method: "POST", headers });
    const { code } = (await response.json()) as { code: string };
    const deviceReads = spies
      .flatMap((spy) => spy.mock.contexts as StatementSync[])
      .filter((statement) => /\b(?:from|join)\s+"devices"/i.test(statement.sourceSQL)).length;
    return { code, deviceReads };
  } finally {
    for (const spy of spies) spy.mockRestore();
  }
}

const sessionWithActionThenDevice: Route = async (deps, c) => {
  const session = await requireSession(deps, c, { action: "take-orders" });
  await assertRequestDevice(deps, c, session);
};

const sessionThenDevice: Route = async (deps, c) => {
  const session = await requireSession(deps, c);
  await assertRequestDevice(deps, c, session);
};

const viaHeader = () => ({
  cookie: `${SESSION_COOKIE}_${deviceId}=${token}`,
  [DEV_DEVICE_HEADER]: deviceId,
});

const viaCookie = () => ({ cookie: `${SESSION_COOKIE}=${token}; ${deviceCookie}` });

describe("a request's device proof", () => {
  it("reads the device once when a session with an action is proven by the development header", async () => {
    expect(await call(sessionWithActionThenDevice, viaHeader())).toEqual({
      code: "ok",
      deviceReads: 1,
    });
  });

  it("reads the device once when a session with an action is proven by the device cookie", async () => {
    expect(await call(sessionWithActionThenDevice, viaCookie())).toEqual({
      code: "ok",
      deviceReads: 1,
    });
  });

  it("reads the device once when a route checks the device after a session with no action over the development header", async () => {
    expect(await call(sessionThenDevice, viaHeader())).toEqual({ code: "ok", deviceReads: 1 });
  });

  it("adds only the session read to a route that proved the device by the development header first", async () => {
    const route: Route = async (deps, c) => {
      await requireDeviceProof(deps, c);
      await requireSession(deps, c);
    };
    // The first call may record the device's sighting, which reads the device again.
    expect((await call(route, viaHeader())).code).toBe("ok");
    expect(await call(route, viaHeader())).toEqual({ code: "ok", deviceReads: 2 });
  });

  it("reads the device afresh when a route checks the device cookie after a session with no action", async () => {
    const route: Route = async (deps, c) => {
      const session = await requireSession(deps, c);
      await suite.db.update(devices).set({ active: false }).where(eq(devices.id, deviceId));
      try {
        await assertRequestDevice(deps, c, session);
      } finally {
        await suite.db.update(devices).set({ active: true }).where(eq(devices.id, deviceId));
      }
    };
    expect((await call(route, viaCookie())).code).toBe("device.unauthorized");
  });

  it("refuses a development header naming another device than the session's", async () => {
    const headers = {
      cookie: `${SESSION_COOKIE}_${otherId}=${token}`,
      [DEV_DEVICE_HEADER]: otherId,
    };
    expect((await call(sessionWithActionThenDevice, headers)).code).toBe("device.unauthorized");
  });

  it("refuses a device cookie for another device than the session's", async () => {
    const cookie = `${SESSION_COOKIE}=${token}; ${otherCookie}`;
    expect((await call(sessionWithActionThenDevice, { cookie })).code).toBe("device.unauthorized");
  });

  it("refuses a device cookie whose token is not the session device's", async () => {
    const cookie = `${SESSION_COOKIE}=${token}; ${DEVICE_COOKIE}=${deviceId}.${otherToken}`;
    expect((await call(sessionWithActionThenDevice, { cookie })).code).toBe("device.unauthorized");
  });

  it("refuses a development header the server's chooser does not accept, with a valid session", async () => {
    const result = await call(sessionThenDevice, viaHeader(), { devMode: false });
    expect(result).toEqual({ code: "device.unauthorized", deviceReads: 0 });
  });

  it("answers a development header naming no device before the missing session", async () => {
    const headers = { [DEV_DEVICE_HEADER]: randomUUID() };
    expect((await call(sessionThenDevice, headers)).code).toBe("device.unauthorized");
  });

  it("answers the missing session when the development header names a device", async () => {
    const headers = { [DEV_DEVICE_HEADER]: deviceId };
    expect((await call(sessionThenDevice, headers)).code).toBe("session.required");
  });

  for (const [way, headers] of [
    ["development header", () => ({ [DEV_DEVICE_HEADER]: deviceId })],
    ["device cookie", () => ({ cookie: deviceCookie })],
  ] as const) {
    it(`refuses a ${way} proof against a row read as revoked, without reading the device`, async () => {
      const route: Route = (deps, c) =>
        requireDeviceProof(deps, c, {
          passive: true,
          read: {
            deviceId,
            active: false,
            tokenHash: hashDeviceToken(deviceToken),
            lastSeenAt: null,
            formFactor: "pos",
            label: "Signed-in device",
            deviceProfileId: "unused",
            capabilities: [],
          },
        });
      expect(await call(route, headers())).toEqual({
        code: "device.unauthorized",
        deviceReads: 0,
      });
    });
  }

  it("does not let a device proven for the session stand in for another device", async () => {
    const route: Route = async (deps, c) => {
      await requireSession(deps, c, { action: "take-orders" });
      await assertRequestDevice(deps, c, { deviceId: otherId });
    };
    expect((await call(route, viaHeader())).code).toBe("device.unauthorized");
  });

  it("does not carry a proof from one request to the next", async () => {
    const prove: Route = (deps, c) => requireSession(deps, c);
    expect((await call(prove, viaHeader())).code).toBe("ok");
    const unproven: Route = (deps, c) => assertRequestDevice(deps, c, { deviceId });
    expect((await call(unproven, { cookie: `${SESSION_COOKIE}=${token}` })).code).toBe(
      "device.unauthorized",
    );
  });
});

it("does not stamp a device when its session ends during the read", async () => {
  const db = suite.db;
  await db.update(devices).set({ lastSeenAt: null }).where(eq(devices.id, deviceId));
  const result = await call(
    (deps, c) =>
      withSessionRead(deps, c, async (_, session) => {
        await db
          .update(tillSessions)
          .set({ endedAt: new Date().toISOString() })
          .where(eq(tillSessions.id, session.sessionId));
      }),
    viaHeader(),
  );
  expect(result.code).toBe("session.required");
  expect(
    await db.select({ stamp: devices.lastSeenAt }).from(devices).where(eq(devices.id, deviceId)),
  ).toEqual([{ stamp: null }]);
});
