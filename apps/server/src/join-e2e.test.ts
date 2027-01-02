import { setPrinterListsForTest } from "@waitron/db/testing/printers.js";
import { setMadeHere } from "./testing/made-here-fixture.js";
import { fixturePinHash } from "./testing/known-secret-hashes.js";
import { staffRoles, personStaffRoles } from "@waitron/db";
import { seedDeviceProfiles } from "@waitron/db/testing/seed.js";
import { seedPersons } from "@waitron/identity/test/person-rows.js";
import { testTradingAdmission } from "./testing/trading-admission.js";
/**
 * The assembled device join-and-accept flow, with `device-api` and `join-api` mounted on one app
 * sharing ONE `PairingMode` holder, as `boot.ts` wires them: the window one surface opens is the
 * window the other honours.
 */
import { randomUUID } from "node:crypto";
import { Hono } from "hono";
import { and, eq, isNull, sql } from "drizzle-orm";
import { afterEach, describe, expect, it, vi } from "vitest";
import { devices, deviceProfiles, joinRequests, printers, withTransaction } from "@waitron/db";
import {
  deviceProfileAdmissionRoles,
  hashSessionToken,
  loginWithPin,
  persons,
  tillSessions,
  startManagementSession,
} from "@waitron/identity";
import type { FiscalBackend, TrustedClock } from "@waitron/fiscal";
import { MANAGEMENT_COOKIE } from "@waitron/server-kit";
import { resolveDevicePrinterId } from "@waitron/layouts";
import { cardReaders } from "@waitron/payments";
import { manifestSets, migrationOptionsFor } from "@waitron/migrations";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import { mountDeviceApi } from "./device-api.js";
import { mountJoinApi } from "./join-api.js";
import { mountManagementApi } from "./management-api.js";
import { mountTillApi } from "./till-api.js";
import { TOTP_KEY_RING } from "./testing/authenticator.js";
import { createPairingMode, type PairingMode } from "./pairing-mode.js";
import type { TradingContext } from "./trading-context.js";
import type { Logger } from "./logger.js";
import { setupVenue, type Venue } from "./testing/venue-fixtures.js";
import "./errors.js";
import { offerOnProfile } from "./testing/enrol.js";
import type { DeviceKitchenScreen } from "@waitron/module";

const stationScreen = (stationId: string): DeviceKitchenScreen => ({
  kind: "station",
  stationIds: [stationId],
  zoneIds: null,
});

/** Hooks a case sets to land a race at a fixed point; each is a no-op unless a case sets it. */
const between = vi.hoisted(() => ({
  /** After an ask has proved a disabled device, before its transaction opens: where a race with
   * another ask, or with Pair, lands. */
  proofAndTransaction: async (): Promise<void> => {},
  /** After the till sign-in checks its PIN, before the transaction that opens the session: where a
   * Disable or a profile move that overtakes a sign-in lands. */
  pinCheckAndSignIn: async (): Promise<void> => {},
}));
vi.mock("./join-requests.js", async (importOriginal) => {
  const real = await importOriginal<typeof import("./join-requests.js")>();
  return {
    ...real,
    provenDisabledDevice: async (...args: Parameters<typeof real.provenDisabledDevice>) => {
      const proof = await real.provenDisabledDevice(...args);
      await between.proofAndTransaction();
      return proof;
    },
  };
});
vi.mock("@waitron/identity", async (importOriginal) => {
  const real = await importOriginal<typeof import("@waitron/identity")>();
  return {
    ...real,
    checkPin: async (...args: Parameters<typeof real.checkPin>) => {
      const checked = await real.checkPin(...args);
      await between.pinCheckAndSignIn();
      return checked;
    },
  };
});
afterEach(() => {
  between.proofAndTransaction = async () => {};
  between.pinCheckAndSignIn = async () => {};
});

const suite = useVenueDb({
  migrations: migrationOptionsFor(manifestSets(), null),
  timeoutMs: 60_000,
});
const noopLog: Logger = () => {};
/** Puts the receipt role on Use default: a session-guarded write that changes nothing on a device
 * already there. */
const USE_DEFAULT_RECEIPT = { role: "receipt", selection: "default", via: "list" };

/** `devMode` is left unset, so the real admin-approval flow runs rather than the dev auto-accept. */
function mountBoth(cfg: TradingContext, pairingMode: PairingMode = createPairingMode()): Hono {
  const app = new Hono();
  mountDeviceApi(app, { db: suite.db, cfg, secureCookies: false, pairingMode }, noopLog);
  mountJoinApi(
    app,
    { db: suite.db, cfg, pairingMode, deviceAddress: "https://waitron.local" },
    noopLog,
  );
  return app;
}

async function send(
  app: Hono,
  method: "GET" | "POST" | "PUT" | "PATCH" | "DELETE",
  path: string,
  opts: { body?: unknown; cookie?: string } = {},
): Promise<Response> {
  const headers: Record<string, string> = {};
  if (opts.body !== undefined) headers["content-type"] = "application/json";
  if (opts.cookie !== undefined) headers["cookie"] = opts.cookie;
  return app.request(path, {
    method,
    headers,
    ...(opts.body === undefined ? {} : { body: JSON.stringify(opts.body) }),
  });
}

interface ErrorBody {
  error: { code: string; params: Record<string, unknown> };
}

async function errorOf(res: Response): Promise<ErrorBody["error"]> {
  return ((await res.json()) as ErrorBody).error;
}

function deviceCookieFrom(res: Response): string {
  return res.headers.get("set-cookie")!.split(";")[0]!;
}

/** Through the REAL management route, not `pairingMode.open()`. Returns the hold's id. */
async function openWindow(app: Hono, venue: Venue): Promise<string> {
  const res = await send(app, "POST", "/management-api/pairing-mode/holds", {
    cookie: venue.managerCookie,
  });
  expect(res.status).toBe(200);
  return ((await res.json()) as { holdId: string }).holdId;
}

async function knock(
  app: Hono,
  name: string,
): Promise<{ joinId: string; verificationNumber: string; jar: string }> {
  const res = await send(app, "POST", "/api/device/join", { body: { name } });
  expect(res.status).toBe(200);
  const body = (await res.json()) as { joinId: string; verificationNumber: string };
  return {
    joinId: body.joinId,
    verificationNumber: body.verificationNumber,
    jar: deviceCookieFrom(res),
  };
}

function withdraw(app: Hono, ask: { joinId: string; jar: string }): Promise<Response> {
  return send(app, "POST", "/api/device/join/withdraw", {
    cookie: ask.jar,
    body: { joinId: ask.joinId },
  });
}

/** The ask the dashboard is showing under `id`, named as its actions name it: the createdAt the
 *  pending list gives it. */
async function shownAsk(app: Hono, venue: Venue, id: string): Promise<string> {
  const res = await send(app, "GET", "/management-api/join-requests?kind=device", {
    cookie: venue.managerCookie,
  });
  expect(res.status).toBe(200);
  const rows = (await res.json()) as { id: string; createdAt: string }[];
  return rows.find((row) => row.id === id)!.createdAt;
}

let profileCounter = 0;
async function seedProfile(
  formFactor: "pos" | "kds",
  capabilities: string[] = [],
): Promise<string> {
  profileCounter += 1;
  const [row] = await seedDeviceProfiles(suite.db, {
    name: `Profile ${profileCounter}`,
    formFactor,
    capabilities,
  });
  return row!.id;
}

/** Read straight from the table: the assertion is about what is stored, not what a route shows. */
async function pendingCount(): Promise<number> {
  const { rows } = await suite.db.execute<{ n: number }>(
    sql`select count(*) as n from join_requests `,
  );
  return rows[0]!.n;
}

describe("device join and accept, end to end (both surfaces, one window)", () => {
  it("withdrawing a checked ask takes it off the dashboard and prevents Pair", async () => {
    const venue = await setupVenue(suite.db);
    const app = mountBoth(venue.cfg);
    const profileId = await seedProfile("pos");
    const holdId = await openWindow(app, venue);
    const ask = await knock(app, "Bar till");
    const requestUrl = `/management-api/device-join-requests/${ask.joinId}`;
    const checked = await send(app, "POST", `${requestUrl}/check`, {
      cookie: venue.managerCookie,
      body: {
        choice: ask.verificationNumber,
        holdId,
        createdAt: await shownAsk(app, venue, ask.joinId),
      },
    });
    expect(checked.status).toBe(204);
    for (let attempt = 0; attempt < 2; attempt++) {
      const answer = await withdraw(app, ask);
      expect(answer.status).toBe(200);
      expect(await answer.json()).toEqual({ status: "ended" });
    }
    const list = await send(app, "GET", "/management-api/join-requests?kind=device", {
      cookie: venue.managerCookie,
    });
    expect(await list.json()).toEqual([]);
    const pair = await send(app, "POST", `${requestUrl}/accept`, {
      cookie: venue.managerCookie,
      body: { name: "Bar till", profileId },
    });
    expect((await errorOf(pair)).code).toBe("join_request.unclaimed");
  });

  it("open the window, knock, match the number, and the device is in", async () => {
    const venue = await setupVenue(suite.db);
    const app = mountBoth(venue.cfg);
    const profileId = await seedProfile("pos");

    // 1. The admin opens the venue's pairing window (join-api route).
    const holdId = await openWindow(app, venue);

    // 2. The device knocks with only a name (device-api route); the token rides only the cookie.
    const { joinId, verificationNumber, jar } = await knock(app, "Bar till");
    expect(verificationNumber).toMatch(/^\d{2}$/);
    expect(jar).toContain(`${joinId}.`);

    // 3. The pending queue lists the ask WITHOUT the number: the admin must get it from the device.
    const listRes = await send(app, "GET", "/management-api/join-requests?kind=device", {
      cookie: venue.managerCookie,
    });
    expect(listRes.status).toBe(200);
    const list = (await listRes.json()) as unknown[];
    // `toEqual`, so the EXACT key set proves no number field rides beside the ask (a substring scan
    // for a two-digit number would collide with the id and the timestamp).
    expect(list).toEqual([
      {
        id: joinId,
        kind: "device",
        label: "Bar till",
        createdAt: expect.any(String),
        pairingBy: null,
        returning: null,
      },
    ]);

    // 4. The challenge gives the admin three numbers to pick from, one of them the device's real one.
    const challengeRes = await send(
      app,
      "GET",
      `/management-api/join-requests/${joinId}/challenge`,
      { cookie: venue.managerCookie },
    );
    expect(challengeRes.status).toBe(200);
    const { choices } = (await challengeRes.json()) as { choices: string[] };
    expect(choices).toHaveLength(3);
    expect(new Set(choices).size).toBe(3);
    expect(choices).toContain(verificationNumber);
    for (const c of choices) expect(c).toMatch(/^\d{2}$/);

    // 5. The admin matches the device's number, then approves it under a name (join-api routes).
    const checkRes = await send(
      app,
      "POST",
      `/management-api/device-join-requests/${joinId}/check`,
      {
        cookie: venue.managerCookie,
        body: { choice: verificationNumber, holdId, createdAt: await shownAsk(app, venue, joinId) },
      },
    );
    expect(checkRes.status).toBe(204);
    const acceptRes = await send(
      app,
      "POST",
      `/management-api/device-join-requests/${joinId}/accept`,
      { cookie: venue.managerCookie, body: { name: "Bar till", profileId } },
    );
    expect(acceptRes.status).toBe(200);
    expect(await acceptRes.json()).toEqual({
      deviceId: joinId,
      name: "Bar till",
      formFactor: "pos",
    });
    expect(await pendingCount()).toBe(0);

    const withdrawal = await withdraw(app, { joinId, jar });
    expect(withdrawal.status).toBe(200);
    expect(await withdrawal.json()).toEqual({ status: "approved" });

    // 6. The device polls status on its ORIGINAL cookie and is approved; the cookie is never re-issued.
    const statusRes = await send(app, "GET", "/api/device/join/status", { cookie: jar });
    expect(statusRes.status).toBe(200);
    expect(await statusRes.json()).toEqual({ status: "approved" });
    expect(statusRes.headers.get("set-cookie")).toBeNull();

    // 7. And it is a working device cookie.
    const meRes = await send(app, "GET", "/api/device/me", { cookie: jar });
    expect(meRes.status).toBe(200);
    expect(await meRes.json()).toMatchObject({
      deviceId: joinId,
      formFactor: "pos",
      name: "Bar till",
      kitchenScreens: [],
    });
  });

  it("a wrong number denies, and the device is told to ask again", async () => {
    const venue = await setupVenue(suite.db);
    const app = mountBoth(venue.cfg);
    const profileId = await seedProfile("pos");
    const holdId = await openWindow(app, venue);

    const { joinId, verificationNumber, jar } = await knock(app, "Bar till");
    // Any two-digit string other than the device's real number is wrong by construction.
    const wrong = verificationNumber === "00" ? "01" : "00";

    const checkRes = await send(
      app,
      "POST",
      `/management-api/device-join-requests/${joinId}/check`,
      {
        cookie: venue.managerCookie,
        body: { choice: wrong, holdId, createdAt: await shownAsk(app, venue, joinId) },
      },
    );
    expect(checkRes.status).toBe(400);
    expect((await errorOf(checkRes)).code).toBe("device.join_mismatch");

    // The wrong tap DENIED: the device's status turns not_approved rather than staying pending.
    const statusRes = await send(app, "GET", "/api/device/join/status", { cookie: jar });
    expect(statusRes.status).toBe(200);
    expect(await statusRes.json()).toEqual({ status: "not_approved" });
    expect(await pendingCount()).toBe(0);

    const again = await knock(app, "Bar till, second try");
    expect(again.joinId).not.toBe(joinId);
    expect(await pendingCount()).toBe(1);
    const checkAgain = await send(
      app,
      "POST",
      `/management-api/device-join-requests/${again.joinId}/check`,
      {
        cookie: venue.managerCookie,
        body: {
          choice: again.verificationNumber,
          holdId,
          createdAt: await shownAsk(app, venue, again.joinId),
        },
      },
    );
    expect(checkAgain.status).toBe(204);
    const acceptAgain = await send(
      app,
      "POST",
      `/management-api/device-join-requests/${again.joinId}/accept`,
      { cookie: venue.managerCookie, body: { name: "Bar till", profileId } },
    );
    expect(acceptAgain.status).toBe(200);
  });

  it("a knock with the window shut writes nothing and leaves the window shut", async () => {
    const venue = await setupVenue(suite.db);
    const app = mountBoth(venue.cfg);

    // The window is never opened.
    const before = await send(app, "GET", "/management-api/pairing-mode", {
      cookie: venue.managerCookie,
    });
    expect(before.status).toBe(200);
    expect(await before.json()).toEqual({
      open: false,
      openUntil: null,
      deviceAddress: "https://waitron.local",
      timeZone: "Europe/Madrid",
    });

    const knockRes = await send(app, "POST", "/api/device/join", { body: { name: "Bar till" } });
    expect(knockRes.status).toBe(403);
    expect((await errorOf(knockRes)).code).toBe("device.pairing_closed");
    expect(knockRes.headers.get("set-cookie")).toBeNull();
    expect(await pendingCount()).toBe(0);

    const after = await send(app, "GET", "/management-api/pairing-mode", {
      cookie: venue.managerCookie,
    });
    expect(await after.json()).toEqual({
      open: false,
      openUntil: null,
      deviceAddress: "https://waitron.local",
      timeZone: "Europe/Madrid",
    });
  });
});

describe("a claim whose hold lapsed is forgotten only once its request's deletion commits", () => {
  /** Claim a knocked device's request under hold A, then let A lapse while hold B keeps the window
   *  open. */
  async function lapsedClaim() {
    const venue = await setupVenue(suite.db);
    let offset = 0;
    const mode = createPairingMode({
      now: () => Date.now() + offset,
      steady: () => performance.now() + offset,
    });
    const app = mountBoth(venue.cfg, mode);
    const holdA = await openWindow(app, venue);
    const device = await knock(app, "Bar till");
    const checked = await send(
      app,
      "POST",
      `/management-api/device-join-requests/${device.joinId}/check`,
      {
        cookie: venue.managerCookie,
        body: {
          choice: device.verificationNumber,
          holdId: holdA,
          createdAt: await shownAsk(app, venue, device.joinId),
        },
      },
    );
    expect(checked.status).toBe(204);
    offset += 2 * 60_000;
    mode.open();
    offset += 90_000;
    expect(mode.orphanedClaims()).toEqual([device.joinId]);
    return { venue, mode, app, device };
  }

  it("a refused request rolls the discard back and keeps the claim for the next discard", async () => {
    const { venue, mode, app, device } = await lapsedClaim();
    const refused = await send(app, "GET", "/management-api/join-requests?kind=device", {
      cookie: venue.staffCookie,
    });
    expect(refused.status).toBe(403);
    // The staff request's transaction rolled back, row and all, so the claim must still be there.
    expect(await pendingCount()).toBe(1);
    expect(mode.orphanedClaims()).toEqual([device.joinId]);

    const status = await send(app, "GET", "/api/device/join/status", { cookie: device.jar });
    expect(await status.json()).toEqual({ status: "not_approved" });
    expect(await pendingCount()).toBe(0);
    expect(mode.orphanedClaims()).toEqual([]);
  });

  it("the device's status read forgets the claim it discarded", async () => {
    const { mode, app, device } = await lapsedClaim();
    const status = await send(app, "GET", "/api/device/join/status", { cookie: device.jar });
    expect(await status.json()).toEqual({ status: "not_approved" });
    expect(mode.orphanedClaims()).toEqual([]);
  });

  it("another device's knock forgets the claim it discarded", async () => {
    const { mode, app, device } = await lapsedClaim();
    const other = await knock(app, "Counter 2");
    expect(other.joinId).not.toBe(device.joinId);
    expect(await pendingCount()).toBe(1);
    expect(mode.orphanedClaims()).toEqual([]);
  });
});

describe("a deleted device comes back as the same device", () => {
  async function knockWith(app: Hono, name: string, cookie?: string): Promise<Response> {
    return send(app, "POST", "/api/device/join", {
      body: { name },
      ...(cookie === undefined ? {} : { cookie }),
    });
  }

  /** Check the number, then accept: the Pair step of the Add a device dialog. */
  async function pair(
    app: Hono,
    venue: Venue,
    holdId: string,
    joined: { joinId: string; verificationNumber: string },
    body: { name: string; profileId: string; kitchenScreens?: DeviceKitchenScreen[] },
  ): Promise<Response> {
    const checked = await send(
      app,
      "POST",
      `/management-api/device-join-requests/${joined.joinId}/check`,
      {
        cookie: venue.managerCookie,
        body: {
          choice: joined.verificationNumber,
          holdId,
          createdAt: await shownAsk(app, venue, joined.joinId),
        },
      },
    );
    expect(checked.status).toBe(204);
    return send(app, "POST", `/management-api/device-join-requests/${joined.joinId}/accept`, {
      cookie: venue.managerCookie,
      body,
    });
  }

  async function addDevice(
    app: Hono,
    venue: Venue,
    holdId: string,
    name: string,
    profileId: string,
  ): Promise<{ deviceId: string; jar: string }> {
    const joined = await knock(app, name);
    const accepted = await pair(app, venue, holdId, joined, { name, profileId });
    expect(accepted.status).toBe(200);
    return { deviceId: joined.joinId, jar: joined.jar };
  }

  async function disable(app: Hono, venue: Venue, deviceId: string): Promise<void> {
    const res = await send(app, "DELETE", `/management-api/devices/${deviceId}`, {
      cookie: venue.managerCookie,
    });
    expect(res.status).toBe(200);
  }

  async function deviceRow(id: string) {
    const [row] = await suite.db.select().from(devices).where(eq(devices.id, id));
    return row!;
  }

  async function deviceCount(): Promise<number> {
    const { rows } = await suite.db.execute<{ n: number }>(sql`select count(*) as n from devices`);
    return rows[0]!.n;
  }

  async function listJoinRequests(app: Hono, venue: Venue): Promise<unknown[]> {
    const res = await send(app, "GET", "/management-api/join-requests?kind=device", {
      cookie: venue.managerCookie,
    });
    expect(res.status).toBe(200);
    return (await res.json()) as unknown[];
  }

  async function joined(res: Response) {
    expect(res.status).toBe(200);
    const body = (await res.json()) as { joinId: string; verificationNumber: string };
    return { ...body, jar: deviceCookieFrom(res) };
  }

  /** A till added and then disabled through the real routes, with the window left open. */
  async function disabledTill() {
    const venue = await setupVenue(suite.db);
    const mode = createPairingMode({ now: () => Date.now() });
    const app = mountBoth(venue.cfg, mode);
    const profileId = await seedProfile("pos");
    const holdId = await openWindow(app, venue);
    const { deviceId, jar } = await addDevice(app, venue, holdId, "Bar till", profileId);
    await disable(app, venue, deviceId);
    return { venue, mode, app, profileId, holdId, deviceId, jar };
  }

  /** The device-profile routes, on an app of their own: they live in the management API. */
  function mountProfiles(venue: Venue): Hono {
    const app = new Hono();
    mountManagementApi(
      app,
      {
        db: suite.db,
        cfg: venue.cfg,
        secureCookies: false,
        rpId: "localhost",
        origin: "http://localhost",
        credentialKeyRing: TOTP_KEY_RING,
      },
      noopLog,
    );
    return app;
  }

  async function deleteProfile(venue: Venue, profileId: string): Promise<Response> {
    return send(mountProfiles(venue), "DELETE", `/management-api/device-profiles/${profileId}`, {
      cookie: venue.managerCookie,
    });
  }

  async function listedProfileIds(venue: Venue): Promise<string[]> {
    const res = await send(mountProfiles(venue), "GET", "/management-api/device-profiles", {
      cookie: venue.managerCookie,
    });
    expect(res.status).toBe(200);
    return ((await res.json()) as { deviceProfiles: { id: string }[] }).deviceProfiles.map(
      (profile) => profile.id,
    );
  }

  /** A staff member with PIN 4321, signed in on each device given: one session cookie per device. */
  async function signedInOn(devices: { deviceId: string; jar: string }[]): Promise<string[]> {
    const [person] = await seedPersons(suite.db, {
      displayName: `Server ${randomUUID()}`,
      pinHash: fixturePinHash("4321"),
      role: "staff",
    });
    const cookies: string[] = [];
    for (const { deviceId, jar } of devices) {
      const session = await withTransaction(suite.db, (tx) =>
        loginWithPin(tx, { deviceId, personId: person!.id, pin: "4321" }),
      );
      cookies.push(`waitron_till_session=${session.token}; ${jar}`);
    }
    return cookies;
  }

  /** Read straight from the table: the rows a cookie could still sign in with. */
  async function openSessionsOn(deviceId: string): Promise<number> {
    const rows = await suite.db
      .select({ id: tillSessions.id })
      .from(tillSessions)
      .where(and(eq(tillSessions.deviceId, deviceId), isNull(tillSessions.endedAt)));
    return rows.length;
  }

  /** A session-guarded request that changes nothing on a device left on its profile's defaults. */
  async function sessionRead(app: Hono, cookie: string): Promise<Response> {
    return send(app, "PUT", "/api/device/equipment", { cookie, body: USE_DEFAULT_RECEIPT });
  }

  /** {@link mountBoth} plus the till's routes, so a sign-in goes through `POST /api/session`. */
  function mountWithSignIn(venue: Venue): Hono {
    const app = mountBoth(venue.cfg);
    mountTillApi(
      app,
      {
        admission: testTradingAdmission(),
        db: suite.db,
        // Neither is reached: signing in files nothing and reads no clock.
        backend: {} as FiscalBackend,
        clock: {} as TrustedClock,
        cfg: venue.cfg,
        secureCookies: false,
        venueLocale: "es-ES",
      },
      noopLog,
    );
    return app;
  }

  async function signIn(app: Hono, jar: string, personId: string): Promise<Response> {
    return send(app, "POST", "/api/session", { cookie: jar, body: { personId, pin: "4321" } });
  }

  /** Moves a device onto another profile, naming it Bar till and leaving every printer unset. */
  async function moveOnto(
    app: Hono,
    venue: Venue,
    deviceId: string,
    profileId: string,
    stationId: string | null,
  ): Promise<void> {
    const res = await send(app, "PATCH", `/management-api/devices/${deviceId}`, {
      cookie: venue.managerCookie,
      body: {
        name: "Bar till",
        profileId,
        ...(stationId === null ? {} : { kitchenScreens: [stationScreen(stationId)] }),
        receiptPrinterId: null,
        paymentSlipPrinterId: null,
        madeHereStationIds: [],
      },
    });
    expect(res.status).toBe(204);
  }

  it("knocks as itself, is listed as returning, and Pair enables the same row with its settings", async () => {
    const venue = await setupVenue(suite.db);
    const app = mountBoth(venue.cfg);
    const profileId = await seedProfile("pos");
    const holdId = await openWindow(app, venue);
    const { deviceId, jar: oldJar } = await addDevice(app, venue, holdId, "Bar till", profileId);
    await setMadeHere(suite.db, deviceId, [venue.defaultStationId]);
    const [reader] = await suite.db
      .insert(cardReaders)
      .values({ provider: "fake", providerRef: "reader-1", name: "Lector 1" })
      .returning({ id: cardReaders.id });
    await suite.db
      .update(deviceProfiles)
      .set({ cardReaders: { ids: [reader!.id], defaultId: null } })
      .where(eq(deviceProfiles.id, profileId));
    await suite.db
      .update(devices)
      .set({ cardReaderId: reader!.id })
      .where(eq(devices.id, deviceId));
    // Read once while active, so the old token is in the verified-token memory when it is refused.
    expect((await send(app, "GET", "/api/device/me", { cookie: oldJar })).status).toBe(200);
    await disable(app, venue, deviceId);
    const before = await deviceCount();

    const back = await joined(await knockWith(app, "Tablet", oldJar));
    expect(back.joinId).toBe(deviceId);
    expect(back.jar).toMatch(new RegExp(`^waitron_device=${deviceId}\\.`));
    expect(back.jar).not.toBe(oldJar);
    expect(await listJoinRequests(app, venue)).toEqual([
      {
        id: deviceId,
        kind: "device",
        label: "Tablet",
        createdAt: expect.any(String),
        pairingBy: null,
        returning: {
          name: "Bar till",
          profileId,
          kitchenScreens: [],
          profileRetired: false,
        },
      },
    ]);
    const pending = await send(app, "GET", "/api/device/join/status", { cookie: back.jar });
    expect(await pending.json()).toEqual({ status: "pending" });
    const waiting = await send(app, "GET", "/api/device/me", { cookie: back.jar });
    expect(waiting.status).toBe(401);
    expect((await errorOf(waiting)).code).toBe("device.unauthorized");

    const accepted = await pair(app, venue, holdId, back, { name: "Bar till", profileId });
    expect(accepted.status).toBe(200);
    expect(await accepted.json()).toEqual({ deviceId, name: "Bar till", formFactor: "pos" });
    expect(await deviceCount()).toBe(before);
    expect(await pendingCount()).toBe(0);
    expect((await deviceRow(deviceId)).active).toBe(true);
    expect(
      await suite.db
        .select({ madeHereStationIds: devices.madeHereStationIds })
        .from(devices)
        .where(eq(devices.id, deviceId)),
    ).toEqual([{ madeHereStationIds: [venue.defaultStationId] }]);
    expect(
      await suite.db
        .select({ readerId: devices.cardReaderId })
        .from(devices)
        .where(eq(devices.id, deviceId)),
    ).toEqual([{ readerId: reader!.id }]);

    const approved = await send(app, "GET", "/api/device/join/status", { cookie: back.jar });
    expect(await approved.json()).toEqual({ status: "approved" });
    // The old cookie first, while the verified-token memory still holds the old token.
    const old = await send(app, "GET", "/api/device/me", { cookie: oldJar });
    expect(old.status).toBe(401);
    const me = await send(app, "GET", "/api/device/me", { cookie: back.jar });
    expect(me.status).toBe(200);
    expect(await me.json()).toMatchObject({ deviceId, name: "Bar till" });
  });

  it("ends the shift sessions the device had open when it was disabled", async () => {
    const venue = await setupVenue(suite.db);
    const app = mountBoth(venue.cfg);
    const profileId = await seedProfile("pos", ["print-receipt"]);
    const holdId = await openWindow(app, venue);
    const { deviceId, jar } = await addDevice(app, venue, holdId, "Bar till", profileId);
    const [person] = await seedPersons(suite.db, {
      displayName: "Server",
      pinHash: fixturePinHash("4321"),
      role: "staff",
    });
    const session = await withTransaction(suite.db, (tx) =>
      loginWithPin(tx, { deviceId, personId: person!.id, pin: "4321" }),
    );
    const sessionCookie = `waitron_till_session=${session.token}; ${jar}`;
    const live = await send(app, "PUT", "/api/device/equipment", {
      cookie: sessionCookie,
      body: USE_DEFAULT_RECEIPT,
    });
    expect(live.status).toBe(200);
    await disable(app, venue, deviceId);

    const back = await joined(await knockWith(app, "Bar till", jar));
    expect((await pair(app, venue, holdId, back, { name: "Bar till", profileId })).status).toBe(
      200,
    );

    const after = await send(app, "PUT", "/api/device/equipment", {
      cookie: sessionCookie,
      body: USE_DEFAULT_RECEIPT,
    });
    expect(after.status).toBe(401);
    expect((await errorOf(after)).code).toBe("session.required");
  });

  it("Delete ends every shift session open on the device at once, and no other device's", async () => {
    const venue = await setupVenue(suite.db);
    const app = mountBoth(venue.cfg);
    const profileId = await seedProfile("pos", ["print-receipt"]);
    const holdId = await openWindow(app, venue);
    const { deviceId, jar } = await addDevice(app, venue, holdId, "Bar till", profileId);
    const other = await addDevice(app, venue, holdId, "Terrace till", profileId);
    const [first, second, elsewhere] = await signedInOn([
      { deviceId, jar },
      { deviceId, jar },
      other,
    ]);
    expect((await sessionRead(app, first!)).status).toBe(200);
    expect(await openSessionsOn(deviceId)).toBe(2);

    await disable(app, venue, deviceId);

    expect(await openSessionsOn(deviceId)).toBe(0);
    expect(await openSessionsOn(other.deviceId)).toBe(1);
    for (const cookie of [first!, second!]) {
      const refused = await sessionRead(app, cookie);
      expect(refused.status).toBe(401);
      // Signed out, not merely on a disabled device.
      expect((await errorOf(refused)).code).toBe("session.required");
    }
    expect((await sessionRead(app, elsewhere!)).status).toBe(200);

    const back = await joined(await knockWith(app, "Bar till", jar));
    expect((await pair(app, venue, holdId, back, { name: "Bar till", profileId })).status).toBe(
      200,
    );
    expect(await openSessionsOn(deviceId)).toBe(0);
    const afterEnable = await sessionRead(app, first!);
    expect(afterEnable.status).toBe(401);
    expect((await errorOf(afterEnable)).code).toBe("session.required");
  });

  it("Enable ends a session left open on a device turned off outside the Disable route", async () => {
    const venue = await setupVenue(suite.db);
    const app = mountBoth(venue.cfg);
    const profileId = await seedProfile("pos");
    const holdId = await openWindow(app, venue);
    const { deviceId, jar } = await addDevice(app, venue, holdId, "Bar till", profileId);
    const [cookie] = await signedInOn([{ deviceId, jar }]);
    await suite.db.update(devices).set({ active: false }).where(eq(devices.id, deviceId));
    expect(await openSessionsOn(deviceId)).toBe(1);

    const back = await joined(await knockWith(app, "Bar till", jar));
    expect((await pair(app, venue, holdId, back, { name: "Bar till", profileId })).status).toBe(
      200,
    );
    expect(await openSessionsOn(deviceId)).toBe(0);
    const afterEnable = await sessionRead(app, cookie!);
    expect(afterEnable.status).toBe(401);
    expect((await errorOf(afterEnable)).code).toBe("session.required");
  });

  it("a sign-in that Delete overtook is refused, and opens no session", async () => {
    const venue = await setupVenue(suite.db);
    const app = mountWithSignIn(venue);
    const profileId = await seedProfile("pos");
    const holdId = await openWindow(app, venue);
    const { deviceId, jar } = await addDevice(app, venue, holdId, "Bar till", profileId);
    const [person] = await seedPersons(suite.db, {
      displayName: "Server",
      pinHash: fixturePinHash("4321"),
      role: "staff",
    });
    between.pinCheckAndSignIn = async () => {
      between.pinCheckAndSignIn = async () => {};
      await disable(app, venue, deviceId);
    };

    const late = await signIn(app, jar, person!.id);
    expect(late.status).toBe(401);
    expect((await errorOf(late)).code).toBe("device.unauthorized");
    expect(late.headers.get("set-cookie")).toBeNull();
    expect(await openSessionsOn(deviceId)).toBe(0);
  });

  it("a sign-in that Delete and then Add both overtook is refused, and opens no session", async () => {
    const venue = await setupVenue(suite.db);
    const app = mountWithSignIn(venue);
    const profileId = await seedProfile("pos", ["print-receipt"]);
    const holdId = await openWindow(app, venue);
    const { deviceId, jar } = await addDevice(app, venue, holdId, "Bar till", profileId);
    const [person] = await seedPersons(suite.db, {
      displayName: "Server",
      pinHash: fixturePinHash("4321"),
      role: "staff",
    });
    let enabledJar = "";
    between.pinCheckAndSignIn = async () => {
      between.pinCheckAndSignIn = async () => {};
      await disable(app, venue, deviceId);
      const back = await joined(await knockWith(app, "Bar till", jar));
      expect((await pair(app, venue, holdId, back, { name: "Bar till", profileId })).status).toBe(
        200,
      );
      enabledJar = back.jar;
    };

    const late = await signIn(app, jar, person!.id);
    expect(enabledJar).not.toBe("");
    expect(late.status).toBe(401);
    expect((await errorOf(late)).code).toBe("device.unauthorized");
    expect(await openSessionsOn(deviceId)).toBe(0);

    const fresh = await signIn(app, enabledJar, person!.id);
    expect(fresh.status).toBe(200);
    expect(await openSessionsOn(deviceId)).toBe(1);
    expect((await sessionRead(app, `${enabledJar}; ${deviceCookieFrom(fresh)}`)).status).toBe(200);
  });

  it("a sign-in overtaken by a move onto a kitchen-screen profile is refused, and opens no session", async () => {
    const venue = await setupVenue(suite.db);
    const app = mountWithSignIn(venue);
    const profileId = await seedProfile("pos");
    const kitchenId = await seedProfile("kds");
    await withTransaction(suite.db, (tx) =>
      offerOnProfile(tx, kitchenId, stationScreen(venue.defaultStationId)),
    );
    const holdId = await openWindow(app, venue);
    const { deviceId, jar } = await addDevice(app, venue, holdId, "Bar till", profileId);
    const [person] = await seedPersons(suite.db, {
      displayName: "Server",
      pinHash: fixturePinHash("4321"),
      role: "staff",
    });
    between.pinCheckAndSignIn = async () => {
      between.pinCheckAndSignIn = async () => {};
      await moveOnto(app, venue, deviceId, kitchenId, venue.defaultStationId);
    };

    const late = await signIn(app, jar, person!.id);
    expect(late.status).toBe(403);
    expect(await errorOf(late)).toMatchObject({
      code: "device.forbidden_action",
      params: { action: "sign_in" },
    });
    expect(late.headers.get("set-cookie")).toBeNull();
    expect(await openSessionsOn(deviceId)).toBe(0);
  });

  it("a kitchen screen's sign-in is refused before its PIN is checked", async () => {
    const venue = await setupVenue(suite.db);
    const app = mountWithSignIn(venue);
    const kitchenId = await seedProfile("kds");
    await withTransaction(suite.db, (tx) =>
      offerOnProfile(tx, kitchenId, stationScreen(venue.defaultStationId)),
    );
    const holdId = await openWindow(app, venue);
    const joined = await knock(app, "Pass screen");
    const accepted = await pair(app, venue, holdId, joined, {
      name: "Pass screen",
      profileId: kitchenId,
      kitchenScreens: [stationScreen(venue.defaultStationId)],
    });
    expect(accepted.status).toBe(200);
    const [person] = await seedPersons(suite.db, {
      displayName: "Server",
      pinHash: fixturePinHash("4321"),
      role: "staff",
    });
    let pinChecked = false;
    between.pinCheckAndSignIn = async () => {
      pinChecked = true;
    };

    const refused = await signIn(app, joined.jar, person!.id);
    const refusal = await errorOf(refused);
    expect(refused.status).toBe(403);
    expect(refusal).toMatchObject({
      code: "device.forbidden_action",
      params: { action: "sign_in" },
    });
    expect(refused.headers.get("set-cookie")).toBeNull();
    expect(pinChecked).toBe(false);
    expect(await openSessionsOn(joined.joinId)).toBe(0);

    const nobody = await signIn(app, joined.jar, randomUUID());
    expect(nobody.status).toBe(refused.status);
    expect(await errorOf(nobody)).toEqual(refusal);
    expect(nobody.headers.get("set-cookie")).toBeNull();
    expect(pinChecked).toBe(false);
    expect(await openSessionsOn(joined.joinId)).toBe(0);

    const noPin = await send(app, "POST", "/api/session", {
      cookie: joined.jar,
      body: { personId: person!.id },
    });
    expect(noPin.status).toBe(refused.status);
    expect(await errorOf(noPin)).toEqual(refusal);
    expect(noPin.headers.get("set-cookie")).toBeNull();
    expect(await openSessionsOn(joined.joinId)).toBe(0);
  });

  it("ends a kitchen session when a manager reassigns the device to an ordering profile", async () => {
    const venue = await setupVenue(suite.db);
    const app = mountWithSignIn(venue);
    const kitchenId = await seedProfile("kds");
    const tillId = await seedProfile("pos");
    await withTransaction(suite.db, (tx) =>
      offerOnProfile(tx, kitchenId, stationScreen(venue.defaultStationId)),
    );
    const holdId = await openWindow(app, venue);
    const joined = await knock(app, "Kitchen");
    expect(
      (
        await pair(app, venue, holdId, joined, {
          name: "Kitchen",
          profileId: kitchenId,
          kitchenScreens: [stationScreen(venue.defaultStationId)],
        })
      ).status,
    ).toBe(200);
    const [cookie] = await signedInOn([{ deviceId: joined.joinId, jar: joined.jar }]);
    expect(await openSessionsOn(joined.joinId)).toBe(1);

    await moveOnto(app, venue, joined.joinId, tillId, null);

    expect(await openSessionsOn(joined.joinId)).toBe(0);
    const refused = await sessionRead(app, cookie!);
    expect(refused.status).toBe(401);
    expect((await errorOf(refused)).code).toBe("session.required");
  });

  describe("a profile edit that tries to change the device kind", () => {
    const kindRefusal = { code: "management.request_invalid", params: { field: "formFactor" } };

    async function editProfile(
      venue: Venue,
      profileId: string,
      formFactor: "pos" | "kds",
    ): Promise<Response> {
      return send(mountProfiles(venue), "PUT", `/management-api/device-profiles/${profileId}`, {
        cookie: venue.managerCookie,
        body: {
          name: `Edited ${randomUUID()}`,
          formFactor,
          capabilities: [],
        },
      });
    }

    async function formFactorOf(profileId: string): Promise<string> {
      const [row] = await suite.db
        .select({ formFactor: deviceProfiles.formFactor })
        .from(deviceProfiles)
        .where(eq(deviceProfiles.id, profileId));
      return row!.formFactor;
    }

    it("refuses a till kind change with or without a paired device and leaves its signed-in session alone", async () => {
      const venue = await setupVenue(suite.db);
      const app = mountWithSignIn(venue);
      const profileId = await seedProfile("pos", ["print-receipt"]);
      const holdId = await openWindow(app, venue);
      const device = await addDevice(app, venue, holdId, "Bar till", profileId);
      const [cookie] = await signedInOn([device]);

      const refused = await editProfile(venue, profileId, "kds");
      expect(refused.status).toBe(400);
      expect(await errorOf(refused)).toEqual(kindRefusal);
      expect(await formFactorOf(profileId)).toBe("pos");
      expect(await openSessionsOn(device.deviceId)).toBe(1);
      expect((await sessionRead(app, cookie!)).status).toBe(200);

      await disable(app, venue, device.deviceId);
      expect(await openSessionsOn(device.deviceId)).toBe(0);
      const retiredDevice = await editProfile(venue, profileId, "kds");
      expect(retiredDevice.status).toBe(400);
      expect(await errorOf(retiredDevice)).toEqual(kindRefusal);
      expect(await formFactorOf(profileId)).toBe("pos");
    });

    it("refuses to change a paired kitchen profile into a till profile", async () => {
      const venue = await setupVenue(suite.db);
      const app = mountWithSignIn(venue);
      const kitchenId = await seedProfile("kds");
      await withTransaction(suite.db, (tx) =>
        offerOnProfile(tx, kitchenId, stationScreen(venue.defaultStationId)),
      );
      const holdId = await openWindow(app, venue);
      const joined = await knock(app, "Kitchen");
      expect(
        (
          await pair(app, venue, holdId, joined, {
            name: "Kitchen",
            profileId: kitchenId,
            kitchenScreens: [stationScreen(venue.defaultStationId)],
          })
        ).status,
      ).toBe(200);

      const refused = await editProfile(venue, kitchenId, "pos");
      expect(refused.status).toBe(400);
      expect(await errorOf(refused)).toEqual(kindRefusal);
      expect(await formFactorOf(kitchenId)).toBe("kds");
    });
  });

  it("a sign-in overtaken by a move onto another till profile still signs in", async () => {
    const venue = await setupVenue(suite.db);
    const app = mountWithSignIn(venue);
    const profileId = await seedProfile("pos");
    const otherTillId = await seedProfile("pos");
    const holdId = await openWindow(app, venue);
    const { deviceId, jar } = await addDevice(app, venue, holdId, "Bar till", profileId);
    const [person] = await seedPersons(suite.db, {
      displayName: "Server",
      pinHash: fixturePinHash("4321"),
      role: "staff",
    });
    let moved = false;
    between.pinCheckAndSignIn = async () => {
      between.pinCheckAndSignIn = async () => {};
      await moveOnto(app, venue, deviceId, otherTillId, null);
      moved = true;
    };

    const signedIn = await signIn(app, jar, person!.id);
    expect(moved).toBe(true);
    expect(signedIn.status).toBe(200);
    expect(await openSessionsOn(deviceId)).toBe(1);
  });

  it("a sign-in overtaken by a move onto a till profile that does not admit the person is refused, and opens no session", async () => {
    const venue = await setupVenue(suite.db);
    const app = mountWithSignIn(venue);
    const profileId = await seedProfile("pos");
    const managersOnly = await seedProfile("pos");
    await suite.db
      .delete(deviceProfileAdmissionRoles)
      .where(eq(deviceProfileAdmissionRoles.deviceProfileId, managersOnly));
    const holdId = await openWindow(app, venue);
    const { deviceId, jar } = await addDevice(app, venue, holdId, "Bar till", profileId);
    const [person] = await seedPersons(suite.db, {
      displayName: "Server",
      pinHash: fixturePinHash("4321"),
      role: "staff",
    });
    let moved = false;
    between.pinCheckAndSignIn = async () => {
      between.pinCheckAndSignIn = async () => {};
      await moveOnto(app, venue, deviceId, managersOnly, null);
      moved = true;
    };

    const late = await signIn(app, jar, person!.id);
    expect(moved).toBe(true);
    expect(late.status).toBe(401);
    expect((await errorOf(late)).code).toBe("pin.invalid");
    expect(late.headers.get("set-cookie")).toBeNull();
    expect(await openSessionsOn(deviceId)).toBe(0);
  });

  it("a sign-in overtaken by the till's own switch to a profile that does not admit the person is refused, and opens no session", async () => {
    const venue = await setupVenue(suite.db);
    const app = mountWithSignIn(venue);
    const profileId = await seedProfile("pos");
    const managersOnly = await seedProfile("pos");
    await suite.db
      .delete(deviceProfileAdmissionRoles)
      .where(eq(deviceProfileAdmissionRoles.deviceProfileId, managersOnly));
    const holdId = await openWindow(app, venue);
    const { deviceId, jar } = await addDevice(app, venue, holdId, "Bar till", profileId);
    const approved = await send(app, "PATCH", `/management-api/devices/${deviceId}`, {
      cookie: venue.managerCookie,
      body: {
        name: "Bar till",
        profileId,
        receiptPrinterId: null,
        paymentSlipPrinterId: null,
        approvedProfileIds: [managersOnly],
      },
    });
    expect(approved.status).toBe(204);
    const [manager, staff] = await seedPersons(suite.db, [
      { displayName: "Manager", pinHash: fixturePinHash("4321"), role: "manager" },
      { displayName: "Server", pinHash: fixturePinHash("4321"), role: "staff" },
    ]);
    const [job] = await suite.db.insert(staffRoles).values({ name: randomUUID() }).returning();
    await suite.db.insert(personStaffRoles).values({ personId: manager!.id, staffRoleId: job!.id });
    await suite.db
      .insert(deviceProfileAdmissionRoles)
      .values({ deviceProfileId: managersOnly, staffRoleId: job!.id });
    const managerIn = await signIn(app, jar, manager!.id);
    expect(managerIn.status).toBe(200);
    let switched = false;
    between.pinCheckAndSignIn = async () => {
      between.pinCheckAndSignIn = async () => {};
      const res = await send(app, "POST", "/api/device/active-profile", {
        cookie: `${jar}; ${deviceCookieFrom(managerIn)}`,
        body: { profileId: managersOnly },
      });
      expect(res.status).toBe(200);
      switched = true;
    };

    const late = await signIn(app, jar, staff!.id);
    expect(switched).toBe(true);
    expect(late.status).toBe(401);
    expect((await errorOf(late)).code).toBe("pin.invalid");
    expect(late.headers.get("set-cookie")).toBeNull();
    expect(await openSessionsOn(deviceId)).toBe(1);
  });

  it("a browser with no device cookie still joins as a new device", async () => {
    const { venue, app, deviceId } = await disabledTill();
    const fresh = await joined(await knockWith(app, "Tablet"));
    expect(fresh.joinId).not.toBe(deviceId);
    expect(await listJoinRequests(app, venue)).toMatchObject([
      { id: fresh.joinId, returning: null },
    ]);
  });

  it("a deleted device returns with the same identity and a new proof, while the old cookie stays refused", async () => {
    const venue = await setupVenue(suite.db);
    const app = mountWithSignIn(venue);
    const profileId = await seedProfile("pos");
    const holdId = await openWindow(app, venue);
    const { deviceId, jar: oldJar } = await addDevice(app, venue, holdId, "Bar till", profileId);
    const [person] = await seedPersons(suite.db, {
      displayName: "Server",
      pinHash: fixturePinHash("4321"),
      role: "staff",
    });
    expect((await signIn(app, oldJar, person!.id)).status).toBe(200);
    const deleted = await send(app, "DELETE", `/management-api/devices/${deviceId}`, {
      cookie: venue.managerCookie,
    });
    expect(deleted.status).toBe(200);

    const back = await joined(await knockWith(app, "Bar till", oldJar));
    expect(back.joinId).toBe(deviceId);
    expect(await listJoinRequests(app, venue)).toMatchObject([
      { id: back.joinId, returning: expect.objectContaining({ name: "Bar till" }) },
    ]);
    const accepted = await pair(app, venue, holdId, back, { name: "Bar till", profileId });
    expect(accepted.status).toBe(200);

    const old = await send(app, "GET", "/api/device/me", { cookie: oldJar });
    expect(old.status).toBe(401);
    expect((await errorOf(old)).code).toBe("device.unauthorized");
    const signedIn = await signIn(app, back.jar, person!.id);
    expect(signedIn.status).toBe(200);
    expect(await openSessionsOn(back.joinId)).toBe(1);
    expect(await deviceCount()).toBe(1);
    const row = await deviceRow(deviceId);
    expect(row.active).toBe(true);
    expect(row.tokenHash).not.toBe("");
    expect(row.deletedAt).toBeNull();
  });

  it("a cookie naming a disabled device with the wrong token joins as a new device", async () => {
    const { venue, app, deviceId } = await disabledTill();
    const stored = await deviceRow(deviceId);
    const forged = await joined(
      await knockWith(app, "Tablet", `waitron_device=${deviceId}.not-the-token`),
    );
    expect(forged.joinId).not.toBe(deviceId);
    expect(await listJoinRequests(app, venue)).toMatchObject([
      { id: forged.joinId, returning: null },
    ]);
    expect(await deviceRow(deviceId)).toEqual(stored);
  });

  it("a cookie naming an active device joins as a new device and leaves that device working", async () => {
    const venue = await setupVenue(suite.db);
    const app = mountBoth(venue.cfg);
    const profileId = await seedProfile("pos");
    const holdId = await openWindow(app, venue);
    const { deviceId, jar } = await addDevice(app, venue, holdId, "Bar till", profileId);
    const stored = await deviceRow(deviceId);

    const other = await joined(await knockWith(app, "Tablet", jar));
    expect(other.joinId).not.toBe(deviceId);
    expect(await listJoinRequests(app, venue)).toMatchObject([
      { id: other.joinId, returning: null },
    ]);
    expect(await deviceRow(deviceId)).toEqual(stored);
    expect((await send(app, "GET", "/api/device/me", { cookie: jar })).status).toBe(200);
  });

  it("with no Add a device dialog open, a disabled device's knock is refused and changes nothing", async () => {
    const { venue, app, holdId, deviceId, jar } = await disabledTill();
    const released = await send(app, "DELETE", `/management-api/pairing-mode/holds/${holdId}`, {
      cookie: venue.managerCookie,
    });
    expect(released.status).toBe(204);
    const stored = await deviceRow(deviceId);

    const res = await knockWith(app, "Bar till", jar);
    expect(res.status).toBe(403);
    expect((await errorOf(res)).code).toBe("device.pairing_closed");
    expect(res.headers.get("set-cookie")).toBeNull();
    expect(await pendingCount()).toBe(0);
    expect(await deviceRow(deviceId)).toEqual(stored);
  });

  it.each([false, true])(
    "keeps a returning device's proof after withdrawal (status read: %s)",
    async (polled) => {
      const { app, venue, deviceId, profileId, holdId, jar } = await disabledTill();
      const ask = await joined(await knockWith(app, "Bar till", jar));
      if (polled) {
        const status = await send(app, "GET", "/api/device/join/status", { cookie: ask.jar });
        expect(await status.json()).toEqual({ status: "pending" });
      }
      const res = await withdraw(app, ask);
      expect(res.status).toBe(200);
      expect(res.headers.get("set-cookie")).toBeNull();
      expect((await deviceRow(deviceId))?.active).toBe(false);
      const replacement = await joined(await knockWith(app, "Bar till", ask.jar));
      expect(replacement.joinId).toBe(deviceId);
      const requestUrl = `/management-api/device-join-requests/${deviceId}`;
      const checked = await send(app, "POST", `${requestUrl}/check`, {
        cookie: venue.managerCookie,
        body: {
          choice: replacement.verificationNumber,
          holdId,
          createdAt: await shownAsk(app, venue, deviceId),
        },
      });
      expect(checked.status).toBe(204);
      expect(await (await withdraw(app, ask)).json()).toEqual({ status: "ended" });
      const accepted = await send(app, "POST", `${requestUrl}/accept`, {
        cookie: venue.managerCookie,
        body: { name: "Bar till", profileId },
      });
      expect(accepted.status).toBe(200);
    },
  );

  it("reuses the device row when the browser loses a returning ask's reply", async () => {
    const { venue, app, profileId, holdId, deviceId, jar } = await disabledTill();
    const before = await deviceCount();
    const lost = await knockWith(app, "Bar till", jar);
    expect(lost.status).toBe(200);
    expect(await pendingCount()).toBe(1);
    await lost.json();

    const retry = await joined(await knockWith(app, "Bar till", jar));
    expect(retry.joinId).toBe(deviceId);
    expect(await pendingCount()).toBe(1);
    const lostStatus = await send(app, "GET", "/api/device/join/status", { cookie: retry.jar });
    expect(await lostStatus.json()).toEqual({ status: "pending" });
    expect((await pair(app, venue, holdId, retry, { name: "Bar till", profileId })).status).toBe(
      200,
    );
    const status = await send(app, "GET", "/api/device/join/status", { cookie: retry.jar });
    expect(await status.json()).toEqual({ status: "approved" });
    const me = await send(app, "GET", "/api/device/me", { cookie: retry.jar });
    expect(me.status).toBe(200);
    expect(await me.json()).toMatchObject({ deviceId });
    expect(await deviceCount()).toBe(before);
  });

  it("deny leaves the device disabled with its settings, and the same browser can knock as itself again", async () => {
    const { venue, app, profileId, deviceId, jar } = await disabledTill();
    const before = await deviceCount();
    const back = await joined(await knockWith(app, "Bar till", jar));
    const denied = await send(app, "POST", `/management-api/join-requests/${deviceId}/deny`, {
      cookie: venue.managerCookie,
      body: { createdAt: await shownAsk(app, venue, deviceId) },
    });
    expect(denied.status).toBe(204);

    expect(await deviceCount()).toBe(before);
    expect(await deviceRow(deviceId)).toMatchObject({
      active: false,
      label: "Bar till",
      deviceProfileId: profileId,
    });
    const status = await send(app, "GET", "/api/device/join/status", { cookie: back.jar });
    expect(await status.json()).toEqual({ status: "not_approved" });
    expect((await send(app, "GET", "/api/device/me", { cookie: back.jar })).status).toBe(401);

    const again = await joined(await knockWith(app, "Bar till", back.jar));
    expect(again.joinId).toBe(deviceId);

    const waiting = await send(app, "GET", "/api/device/join/status", { cookie: again.jar });
    expect(await waiting.json()).toEqual({ status: "pending" });
    const unpolled = await joined(await knockWith(app, "Bar till", again.jar));
    const deniedAgain = await send(app, "POST", `/management-api/join-requests/${deviceId}/deny`, {
      cookie: venue.managerCookie,
      body: { createdAt: await shownAsk(app, venue, deviceId) },
    });
    expect(deniedAgain.status).toBe(204);
    expect((await joined(await knockWith(app, "Bar till", unpolled.jar))).joinId).toBe(deviceId);
  });

  it("a second knock replaces the device's pending request and forgets the number check made on it", async () => {
    const { venue, app, profileId, holdId, deviceId, jar } = await disabledTill();
    const first = await joined(await knockWith(app, "Bar till", jar));
    const checked = await send(
      app,
      "POST",
      `/management-api/device-join-requests/${deviceId}/check`,
      {
        cookie: venue.managerCookie,
        body: {
          choice: first.verificationNumber,
          holdId,
          createdAt: await shownAsk(app, venue, deviceId),
        },
      },
    );
    expect(checked.status).toBe(204);

    const second = await joined(await knockWith(app, "Bar till", first.jar));
    expect(second.joinId).toBe(deviceId);
    expect(await pendingCount()).toBe(1);
    const unchecked = await send(
      app,
      "POST",
      `/management-api/device-join-requests/${deviceId}/accept`,
      { cookie: venue.managerCookie, body: { name: "Bar till", profileId } },
    );
    expect(unchecked.status).toBe(409);
    expect((await errorOf(unchecked)).code).toBe("join_request.unclaimed");

    const stale = await send(app, "GET", "/api/device/join/status", { cookie: first.jar });
    expect(await stale.json()).toEqual({ status: "not_approved" });
    expect((await pair(app, venue, holdId, second, { name: "Bar till", profileId })).status).toBe(
      200,
    );
    expect((await send(app, "GET", "/api/device/me", { cookie: second.jar })).status).toBe(200);
  });

  describe("a dialog still showing the ask a second knock replaced", () => {
    /** The device knocks, the dashboard lists that ask, and the device knocks again before the
     *  dashboard hears of it. */
    async function replacedAsk() {
      const till = await disabledTill();
      const first = await joined(await knockWith(till.app, "Bar till", till.jar));
      const shown = await shownAsk(till.app, till.venue, till.deviceId);
      const second = await joined(await knockWith(till.app, "Bar till", first.jar));
      expect(second.joinId).toBe(till.deviceId);
      return { ...till, first, second, shown };
    }

    async function statusOf(app: Hono, jar: string) {
      return (await send(app, "GET", "/api/device/join/status", { cookie: jar })).json();
    }

    it("Cancel is answered as for a request already gone, and the new ask stays pending", async () => {
      const { venue, app, deviceId, second, shown } = await replacedAsk();
      expect(await statusOf(app, second.jar)).toEqual({ status: "pending" });

      const denied = await send(app, "POST", `/management-api/join-requests/${deviceId}/deny`, {
        cookie: venue.managerCookie,
        body: { createdAt: shown },
      });
      expect(denied.status).toBe(404);
      expect((await errorOf(denied)).code).toBe("join_request.not_found");
      expect(await statusOf(app, second.jar)).toEqual({ status: "pending" });
      expect(await pendingCount()).toBe(1);
    });

    it("a number check with a number other than the new ask's is refused, and deletes and claims nothing", async () => {
      const { venue, mode, app, holdId, deviceId, first, second, shown } = await replacedAsk();
      const other = first.verificationNumber === "00" ? "01" : "00";
      await suite.db
        .update(joinRequests)
        .set({ verificationNumber: other })
        .where(eq(joinRequests.id, deviceId));

      const checked = await send(
        app,
        "POST",
        `/management-api/device-join-requests/${deviceId}/check`,
        {
          cookie: venue.managerCookie,
          body: { choice: first.verificationNumber, holdId, createdAt: shown },
        },
      );
      expect(checked.status).toBe(404);
      expect((await errorOf(checked)).code).toBe("join_request.not_found");
      expect(await statusOf(app, second.jar)).toEqual({ status: "pending" });
      expect(mode.claimOf(deviceId)).toBeUndefined();
    });

    it("a number check with the same number as the new ask's is refused, so Pair cannot approve the new ask", async () => {
      const { venue, mode, app, profileId, holdId, deviceId, first, second, shown } =
        await replacedAsk();
      await suite.db
        .update(joinRequests)
        .set({ verificationNumber: first.verificationNumber })
        .where(eq(joinRequests.id, deviceId));

      const checked = await send(
        app,
        "POST",
        `/management-api/device-join-requests/${deviceId}/check`,
        {
          cookie: venue.managerCookie,
          body: { choice: first.verificationNumber, holdId, createdAt: shown },
        },
      );
      expect(checked.status).toBe(404);
      expect((await errorOf(checked)).code).toBe("join_request.not_found");
      expect(mode.claimOf(deviceId)).toBeUndefined();
      const accepted = await send(
        app,
        "POST",
        `/management-api/device-join-requests/${deviceId}/accept`,
        { cookie: venue.managerCookie, body: { name: "Bar till", profileId } },
      );
      expect(accepted.status).toBe(409);
      expect((await errorOf(accepted)).code).toBe("join_request.unclaimed");
      expect(await statusOf(app, second.jar)).toEqual({ status: "pending" });
      expect((await send(app, "GET", "/api/device/me", { cookie: second.jar })).status).toBe(401);
    });

    it("a number check is answered as for a request already gone even when another login has claimed the new ask", async () => {
      const { venue, mode, app, holdId, deviceId, second, shown } = await replacedAsk();
      const [mgr] = await suite.db
        .select({ id: persons.id })
        .from(persons)
        .where(eq(persons.displayName, "The Manager"));
      const session = await withTransaction(suite.db, (tx) =>
        startManagementSession(tx, { method: "password", personId: mgr!.id }),
      );
      const other = { ...venue, managerCookie: `${MANAGEMENT_COOKIE}=${session.token}` };
      const otherHold = await openWindow(app, other);
      const claimed = await send(
        app,
        "POST",
        `/management-api/device-join-requests/${deviceId}/check`,
        {
          cookie: other.managerCookie,
          body: {
            choice: second.verificationNumber,
            holdId: otherHold,
            createdAt: await shownAsk(app, other, deviceId),
          },
        },
      );
      expect(claimed.status).toBe(204);

      const checked = await send(
        app,
        "POST",
        `/management-api/device-join-requests/${deviceId}/check`,
        {
          cookie: venue.managerCookie,
          body: { choice: second.verificationNumber, holdId, createdAt: shown },
        },
      );
      expect(checked.status).toBe(404);
      expect((await errorOf(checked)).code).toBe("join_request.not_found");
      expect(mode.claimOf(deviceId)?.sessionKey).toBe(hashSessionToken(session.token));
      expect(await statusOf(app, second.jar)).toEqual({ status: "pending" });
    });

    it("a number check of a replaced ask with a hold that has lapsed is answered as a lapsed hold, and the new ask is kept", async () => {
      const { venue, mode, app, deviceId, second, shown } = await replacedAsk();
      const checked = await send(
        app,
        "POST",
        `/management-api/device-join-requests/${deviceId}/check`,
        {
          cookie: venue.managerCookie,
          body: { choice: second.verificationNumber, holdId: randomUUID(), createdAt: shown },
        },
      );
      expect(checked.status).toBe(400);
      expect((await errorOf(checked)).code).toBe("device.pairing_hold_lapsed");
      expect(mode.claimOf(deviceId)).toBeUndefined();
      expect(await statusOf(app, second.jar)).toEqual({ status: "pending" });
    });

    it("the manager's stale actions miss after three asks under the same id in one millisecond", async () => {
      const { venue, app, deviceId, holdId, profileId, jar } = await disabledTill();
      vi.useFakeTimers({ toFake: ["Date"], now: Date.now() });
      try {
        const first = await joined(await knockWith(app, "Bar till", jar));
        const firstAt = await shownAsk(app, venue, deviceId);
        const second = await joined(await knockWith(app, "Bar till", first.jar));
        const secondAt = await shownAsk(app, venue, deviceId);
        const deny = (createdAt: string) =>
          send(app, "POST", `/management-api/join-requests/${deviceId}/deny`, {
            cookie: venue.managerCookie,
            body: { createdAt },
          });
        expect((await deny(secondAt)).status).toBe(204);

        const third = await joined(await knockWith(app, "Bar till", second.jar));
        expect([first.joinId, second.joinId, third.joinId]).toEqual([deviceId, deviceId, deviceId]);
        expect(secondAt > firstAt).toBe(true);
        expect((await shownAsk(app, venue, deviceId)) > secondAt).toBe(true);

        const staleCancel = await deny(firstAt);
        expect(staleCancel.status).toBe(404);
        expect((await errorOf(staleCancel)).code).toBe("join_request.not_found");
        const staleCheck = await send(
          app,
          "POST",
          `/management-api/device-join-requests/${deviceId}/check`,
          {
            cookie: venue.managerCookie,
            body: { choice: first.verificationNumber, holdId, createdAt: firstAt },
          },
        );
        expect(staleCheck.status).toBe(404);
        expect((await errorOf(staleCheck)).code).toBe("join_request.not_found");
        expect(
          (await pair(app, venue, holdId, third, { name: "Bar till", profileId })).status,
        ).toBe(200);
      } finally {
        vi.useRealTimers();
      }
    });
  });

  it("an ask whose proof another ask overtook is refused with no cookie, and the browser keeps the winner's", async () => {
    const { venue, app, deviceId, jar } = await disabledTill();
    let winner: Awaited<ReturnType<typeof joined>> | undefined;
    between.proofAndTransaction = async () => {
      between.proofAndTransaction = async () => {};
      winner = await joined(await knockWith(app, "Bar till", jar));
    };

    const overtaken = await knockWith(app, "Bar till", jar);
    expect(overtaken.status).toBe(409);
    expect((await errorOf(overtaken)).code).toBe("device.join_stale");
    expect(overtaken.headers.get("set-cookie")).toBeNull();
    expect(winner!.joinId).toBe(deviceId);
    expect(await pendingCount()).toBe(1);
    expect(await listJoinRequests(app, venue)).toMatchObject([{ id: deviceId, returning: {} }]);

    const again = await joined(await knockWith(app, "Bar till", winner!.jar));
    expect(again.joinId).toBe(deviceId);
  });

  it("an ask that Pair overtook is refused with no cookie, and the browser's cookie is the enabled device's", async () => {
    const { venue, app, profileId, holdId, deviceId, jar } = await disabledTill();
    const first = await joined(await knockWith(app, "Bar till", jar));
    between.proofAndTransaction = async () => {
      between.proofAndTransaction = async () => {};
      const accepted = await pair(app, venue, holdId, first, { name: "Bar till", profileId });
      expect(accepted.status).toBe(200);
    };

    const overtaken = await knockWith(app, "Bar till", first.jar);
    expect(overtaken.status).toBe(409);
    expect((await errorOf(overtaken)).code).toBe("device.join_stale");
    expect(overtaken.headers.get("set-cookie")).toBeNull();
    expect(await pendingCount()).toBe(0);
    const me = await send(app, "GET", "/api/device/me", { cookie: first.jar });
    expect(me.status).toBe(200);
    expect(await me.json()).toMatchObject({ deviceId });
  });

  it("a profile whose only device was disabled deletes, and leaves the profile list", async () => {
    const { venue, profileId, deviceId } = await disabledTill();
    expect(await listedProfileIds(venue)).toContain(profileId);

    const removed = await deleteProfile(venue, profileId);
    expect(removed.status).toBe(204);
    expect(await listedProfileIds(venue)).not.toContain(profileId);
    const got = await send(
      mountProfiles(venue),
      "GET",
      `/management-api/device-profiles/${profileId}`,
      {
        cookie: venue.managerCookie,
      },
    );
    expect(got.status).toBe(404);
    expect((await errorOf(got)).code).toBe("device_profile.not_found");
    expect(await deviceRow(deviceId)).toMatchObject({ active: false, deviceProfileId: profileId });
  });

  it("a profile an active device holds is still refused 409 device_profile.in_use", async () => {
    const venue = await setupVenue(suite.db);
    const app = mountBoth(venue.cfg);
    const profileId = await seedProfile("pos");
    const holdId = await openWindow(app, venue);
    await addDevice(app, venue, holdId, "Bar till", profileId);

    const refused = await deleteProfile(venue, profileId);
    expect(refused.status).toBe(409);
    expect((await errorOf(refused)).code).toBe("device_profile.in_use");
    expect(await listedProfileIds(venue)).toContain(profileId);
  });

  it("a returning device whose profile was deleted is refused that profile, and the request survives", async () => {
    const { venue, app, profileId, holdId, deviceId, jar } = await disabledTill();
    expect((await deleteProfile(venue, profileId)).status).toBe(204);
    const back = await joined(await knockWith(app, "Bar till", jar));
    expect(back.joinId).toBe(deviceId);

    const refused = await pair(app, venue, holdId, back, { name: "Bar till", profileId });
    expect(refused.status).toBe(400);
    expect((await errorOf(refused)).code).toBe("device_profile.not_found");
    expect(await pendingCount()).toBe(1);
    expect(await deviceRow(deviceId)).toMatchObject({ active: false, deviceProfileId: profileId });

    const live = await seedProfile("pos");
    const retried = await send(
      app,
      "POST",
      `/management-api/device-join-requests/${deviceId}/accept`,
      { cookie: venue.managerCookie, body: { name: "Bar till", profileId: live } },
    );
    expect(retried.status).toBe(200);
    expect(await deviceRow(deviceId)).toMatchObject({ active: true, deviceProfileId: live });
  });

  it("lists a returning device whose profile was deleted as on a retired profile", async () => {
    const { venue, app, profileId, deviceId, jar } = await disabledTill();
    expect((await deleteProfile(venue, profileId)).status).toBe(204);
    await joined(await knockWith(app, "Bar till", jar));

    expect(await listJoinRequests(app, venue)).toMatchObject([
      { id: deviceId, returning: { profileId, profileRetired: true } },
    ]);
  });

  it("a returning device whose profile was deleted is enabled on a live profile, printing on that profile's default", async () => {
    const venue = await setupVenue(suite.db);
    const app = mountBoth(venue.cfg);
    const [oldPrinter, newPrinter] = await suite.db
      .insert(printers)
      .values([
        {
          name: "Old",
          transport: "network_tcp",
          host: "10.0.0.1",
        },
        {
          name: "New",
          transport: "network_tcp",
          host: "10.0.0.2",
        },
      ])
      .returning({ id: printers.id });
    const oldProfile = await seedProfile("pos");
    const newProfile = await seedProfile("pos");
    await setPrinterListsForTest(suite.db, oldProfile, {
      receipt: { ids: [oldPrinter!.id], defaultId: null },
    });
    await setPrinterListsForTest(suite.db, newProfile, {
      receipt: { ids: [newPrinter!.id], defaultId: newPrinter!.id },
    });
    const holdId = await openWindow(app, venue);
    const { deviceId, jar } = await addDevice(app, venue, holdId, "Bar till", oldProfile);
    expect((await deviceRow(deviceId)).receiptPrinterId).toBeNull();
    await disable(app, venue, deviceId);
    expect((await deleteProfile(venue, oldProfile)).status).toBe(204);

    const back = await joined(await knockWith(app, "Bar till", jar));
    const accepted = await pair(app, venue, holdId, back, {
      name: "Bar till",
      profileId: newProfile,
    });
    expect(accepted.status).toBe(200);
    expect(await deviceRow(deviceId)).toMatchObject({
      id: deviceId,
      active: true,
      deviceProfileId: newProfile,
      receiptPrinterId: null,
      paymentSlipPrinterId: null,
    });
    expect(
      await withTransaction(suite.db, (tx) => resolveDevicePrinterId(tx, deviceId, "receipt")),
    ).toBe(newPrinter!.id);
    expect(await pendingCount()).toBe(0);
  });

  it("enabling under a name an active device has taken since is refused, and the request survives", async () => {
    const { venue, app, profileId, holdId, deviceId, jar } = await disabledTill();
    await addDevice(app, venue, holdId, "Bar till", profileId);
    const back = await joined(await knockWith(app, "Bar till", jar));

    const taken = await pair(app, venue, holdId, back, { name: "Bar till", profileId });
    expect(taken.status).toBe(409);
    expect((await errorOf(taken)).code).toBe("device.name_taken");
    expect(await pendingCount()).toBe(1);
    expect((await deviceRow(deviceId)).active).toBe(false);

    const renamed = await send(
      app,
      "POST",
      `/management-api/device-join-requests/${deviceId}/accept`,
      { cookie: venue.managerCookie, body: { name: "Bar till 2", profileId } },
    );
    expect(renamed.status).toBe(200);
    expect(await deviceRow(deviceId)).toMatchObject({ active: true, label: "Bar till 2" });
  });
});
