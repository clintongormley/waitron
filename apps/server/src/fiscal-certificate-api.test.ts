import { once } from "node:events";
import type { AddressInfo } from "node:net";
import { serve } from "@hono/node-server";
import { fixturePasswordHash, fixturePinHash } from "./testing/known-secret-hashes.js";
import { seedPersons } from "@waitron/identity/test/person-rows.js";
import { Hono } from "hono";
import { describe, expect, it, vi } from "vitest";
import { withTransaction, type Transaction } from "@waitron/db";
import { manifestSets, migrationOptionsFor } from "@waitron/migrations";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import {
  dashboardSessions,
  endManagementSession,
  persons,
  startManagementSession,
} from "@waitron/identity";
import { applyHistoricalTestVenue as applyVenue } from "@waitron/provisioning/testing/allocated-venue";
import { planVenue } from "@waitron/provisioning";
import { loadKeyRing } from "@waitron/credentials";
import type { FiscalCertificateAnswer, FiscalCertificateSeat } from "@waitron/fiscal";
import { MANAGEMENT_COOKIE } from "@waitron/server-kit";
import { AppError } from "@waitron/shared";
import type { Logger } from "./logger.js";
import { outsideManagement } from "./cloud-remote-management.js";
import { ALL_MODULES } from "./modules.js";
import {
  mountFiscalCertificateApi,
  type GoLiveCertificateRefusal,
} from "./fiscal-certificate-api.js";
import { setFreshManagementSignIn } from "./testing/fresh-management-sign-in.js";

const suite = useVenueDb({
  migrations: migrationOptionsFor(manifestSets(), null),
  timeoutMs: 60_000,
});
const ring = loadKeyRing({
  WAITRON_CREDENTIALS_KEY: Buffer.alloc(32, 9).toString("base64"),
  WAITRON_CREDENTIALS_KEY_VERSION: "1",
});

type Role = "admin" | "manager" | "supervisor";
interface Signed {
  cookie: string;
  token: string;
  personId: string;
}
let nif = 77_000_000;
async function setupVenue(): Promise<Record<Role, Signed>> {
  nif += 1;
  await applyVenue(
    planVenue(
      {
        country: "ES",
        taxId: `${nif}K`,
        legalName: "Certificate Test SL",
        name: "Main room",
        fiscalTerritory: "ES-common",
        invoiceLocales: ["es-ES"],
        addressLine1: "Calle Uno 1",
        addressLine2: null,
        postalCode: "28013",
        city: "Madrid",
        province: "Madrid",
        timeZone: "Europe/Madrid",
        dayCutover: "05:00",
        seriesCode: "A",
        correctiveSeriesCode: "R",
        admin: {
          displayName: "Owner",
          pinHash: fixturePinHash("1234"),
          passwordHash: fixturePasswordHash("dashPass123"),
          email: "owner@example.test",
        },
      },
      ALL_MODULES,
    ),
    { db: suite.db, modules: ALL_MODULES },
  );
  return withTransaction(suite.db, async (tx) => {
    const start = async (role: Role): Promise<Signed> => {
      const [inserted] = await seedPersons(tx, {
        displayName: `The ${role}`,
        pinHash: fixturePinHash("1234"),
        role,
        email: `${role}-${nif}@example.test`,
      });
      const session = await startManagementSession(tx, {
        method: "password",
        personId: inserted!.id,
      });
      await setFreshManagementSignIn(tx, session.token);
      return {
        cookie: `${MANAGEMENT_COOKIE}=${session.token}`,
        token: session.token,
        personId: inserted!.id,
      };
    };
    return {
      admin: await start("admin"),
      manager: await start("manager"),
      supervisor: await start("supervisor"),
    };
  });
}

const PASSPHRASE = "s3cret-passphrase-value";
const FILE = Buffer.alloc(64, 7).toString("base64");

interface FakeSeat extends Pick<FiscalCertificateSeat, "read" | "install" | "validate"> {
  calls: string[];
  bodies: unknown[];
  authorizedAs: string[];
  clockReadings: (Date | undefined)[];
  betweenAuthorizations?: () => Promise<void>;
  installAnswer: () => FiscalCertificateAnswer;
}

/** Mirrors the real seat's shape: `authorize` first inside each of its transactions. */
function fakeSeat(): FakeSeat {
  const seat: FakeSeat = {
    calls: [],
    bodies: [],
    authorizedAs: [],
    clockReadings: [],
    installAnswer: () => ({ outcome: "installed", reason: "installed" }),
    async read(deps) {
      seat.calls.push("read");
      return withTransaction(deps.db, async (tx) => {
        await deps.authorize!(tx);
        seat.calls.push("read.authorized");
        const [first] = await tx.select({ id: persons.id }).from(persons).limit(1);
        return {
          state: "card",
          nodeId: deps.nodeId,
          installedBy: await deps.nameOf(tx, first!.id),
          unknownName: await deps.nameOf(tx, "no-such-person"),
        };
      });
    },
    async install(deps, body) {
      seat.calls.push("install");
      seat.bodies.push(body);
      seat.clockReadings.push(deps.clock?.());
      const first = await withTransaction(deps.db, (tx: Transaction) => deps.authorize(tx));
      seat.authorizedAs.push(first.personId);
      seat.calls.push("install.checked");
      deps.log?.("info", "fiscal.certificate_checked", { outcome: "checked" });
      await seat.betweenAuthorizations?.();
      const second = await withTransaction(deps.db, (tx: Transaction) => deps.authorize(tx));
      seat.authorizedAs.push(second.personId);
      seat.calls.push("install.written");
      return seat.installAnswer();
    },
  };
  return seat;
}

const path = "/management-api/fiscal-certificate";
function mount(
  seat: FakeSeat,
  options: {
    filing?: boolean;
    practice?: boolean;
    log?: Logger;
    goLiveRefusal?: () => GoLiveCertificateRefusal | undefined;
  } = {},
) {
  const app = new Hono();
  mountFiscalCertificateApi(
    app,
    {
      db: suite.db,
      ring,
      seat,
      nodeId: "node-1",
      environment: "preproduction",
      filing: () => options.filing ?? true,
      practice: () => options.practice ?? false,
      goLiveRefusal: options.goLiveRefusal ?? (() => undefined),
      now: () => new Date("2026-10-18T10:00:00Z"),
    },
    options.log ?? (() => {}),
  );
  return app;
}
const get = (app: Hono, cookie?: string) =>
  app.request(path, { headers: cookie === undefined ? {} : { cookie } });
const post = (app: Hono, cookie: string | undefined, body: string) =>
  app.request(path, {
    method: "POST",
    headers: { ...(cookie === undefined ? {} : { cookie }), "Content-Type": "application/json" },
    body,
  });
const certificateBody = JSON.stringify({ file: FILE, passphrase: PASSPHRASE });

describe("GET /management-api/fiscal-certificate", () => {
  it("a manager reads the card with filing true", async () => {
    const venue = await setupVenue();
    await withTransaction(suite.db, (tx) =>
      setFreshManagementSignIn(tx, venue.manager.token, false),
    );
    const seat = fakeSeat();
    const response = await get(mount(seat), venue.manager.cookie);
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({
      filing: true,
      state: "card",
      nodeId: "node-1",
      installedBy: expect.any(String),
      unknownName: null,
    });
    expect(seat.calls).toEqual(["read", "read.authorized"]);
  });

  it("answers filing false on a box that neither sends records nor is in Preparation", async () => {
    const venue = await setupVenue();
    const response = await get(mount(fakeSeat(), { filing: false }), venue.manager.cookie);
    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({ filing: false, state: "card" });
  });

  it("answers filing and practice where a Preparation box may use a certificate", async () => {
    const venue = await setupVenue();
    const app = mount(fakeSeat(), { filing: false, practice: true });
    const response = await get(app, venue.manager.cookie);
    expect(await response.json()).toMatchObject({ filing: true, practice: true, state: "card" });
  });

  it("answers no practice field where the box neither files nor may use one in practice", async () => {
    const venue = await setupVenue();
    const app = mount(fakeSeat(), { filing: false, practice: false });
    const card = await (await get(app, venue.manager.cookie)).json();
    expect(card).toMatchObject({ filing: false });
    expect(card).not.toHaveProperty("practice");
  });

  it.each([
    ["the refused certificate", "1", true, true],
    ["another since", "2", true, false],
    ["none", null, true, false],
    ["the refused certificate, on a live box", "1", false, false],
  ])(
    "answers Go live's refusal only in Preparation, for the certificate held: %s",
    async (_, revision, practice, told) => {
      const venue = await setupVenue();
      const seat = fakeSeat();
      seat.read = async () => ({ revision });
      const refusal = { taxId: "B1", at: "2026-10-17T10:00:00.000Z", rejectionCodes: ["4112"] };
      const goLiveRefusal = () => ({ certificateRevision: "1", ...refusal });
      const app = mount(seat, { practice, goLiveRefusal });
      const card = await (await get(app, venue.manager.cookie)).json();
      expect(card).toEqual({
        ...{ filing: true, revision },
        ...(practice && { practice }),
        ...(told && { goLiveRefusal: refusal }),
      });
    },
  );

  it("names a person through persons.displayName", async () => {
    const venue = await setupVenue();
    const seat = fakeSeat();
    seat.read = async (deps) =>
      withTransaction(deps.db, async (tx) => {
        await deps.authorize!(tx);
        return { installedBy: await deps.nameOf(tx, venue.manager.personId) };
      });
    const response = await get(mount(seat), venue.manager.cookie);
    expect(await response.json()).toEqual({ filing: true, installedBy: "The manager" });
  });

  it("an admin reads it", async () => {
    const venue = await setupVenue();
    const response = await get(mount(fakeSeat()), venue.admin.cookie);
    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({ filing: true, state: "card" });
  });

  it("a supervisor is refused 403 authorization.not_permitted", async () => {
    const venue = await setupVenue();
    const seat = fakeSeat();
    const response = await get(mount(seat), venue.supervisor.cookie);
    expect(response.status).toBe(403);
    expect(await response.json()).toMatchObject({
      error: { code: "authorization.not_permitted", params: { permission: "fiscal.view" } },
    });
    expect(seat.calls).toEqual(["read"]);
  });

  it("no session is 401", async () => {
    await setupVenue();
    const seat = fakeSeat();
    const response = await get(mount(seat));
    expect(response.status).toBe(401);
    expect(await response.json()).toMatchObject({
      error: { code: "management_session.required" },
    });
    expect(seat.calls).toEqual([]);
  });
});

describe("POST /management-api/fiscal-certificate", () => {
  it("requires confirmation before certificate checking or installation", async () => {
    const venue = await setupVenue();
    await withTransaction(suite.db, (tx) =>
      setFreshManagementSignIn(tx, venue.manager.token, false),
    );
    const seat = fakeSeat();
    const response = await post(mount(seat), venue.manager.cookie, certificateBody);
    expect(response.status).toBe(400);
    expect(await response.json()).toEqual({
      error: { code: "management_session.proof_required", params: {} },
    });
    expect(seat.calls).toEqual(["install"]);
  });
  it("a manager's POST reaches the seat with the body, and authorize returns the manager", async () => {
    const venue = await setupVenue();
    const seat = fakeSeat();
    seat.installAnswer = () => ({ outcome: "refused", reason: "expired", field: "file" });
    const response = await post(mount(seat), venue.manager.cookie, certificateBody);
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ outcome: "refused", reason: "expired", field: "file" });
    expect(seat.bodies).toEqual([{ file: FILE, passphrase: PASSPHRASE }]);
    expect(seat.authorizedAs).toEqual([venue.manager.personId, venue.manager.personId]);
  });

  it("hands the seat the route's clock, to read again after AEAT answers", async () => {
    const venue = await setupVenue();
    const seat = fakeSeat();
    await post(mount(seat), venue.manager.cookie, certificateBody);
    expect(seat.clockReadings).toEqual([new Date("2026-10-18T10:00:00Z")]);
  });

  it("a person without system.manage is refused by the seat's first authorize", async () => {
    const venue = await setupVenue();
    const seat = fakeSeat();
    const response = await post(mount(seat), venue.supervisor.cookie, certificateBody);
    expect(response.status).toBe(403);
    expect(await response.json()).toMatchObject({
      error: { code: "authorization.not_permitted", params: { permission: "system.manage" } },
    });
    expect(seat.calls).toEqual(["install"]);
  });

  it("no session is 401 and never reaches the seat", async () => {
    await setupVenue();
    const seat = fakeSeat();
    const response = await post(mount(seat), undefined, certificateBody);
    expect(response.status).toBe(401);
    expect(await response.json()).toMatchObject({
      error: { code: "management_session.required" },
    });
    expect(seat.calls).toEqual([]);
  });

  it("a session revoked during the check is refused when the seat re-authorises", async () => {
    const venue = await setupVenue();
    const seat = fakeSeat();
    seat.betweenAuthorizations = async () => {
      await withTransaction(suite.db, (tx) =>
        endManagementSession(tx, venue.manager.token, "signed_out"),
      );
    };
    const response = await post(mount(seat), venue.manager.cookie, certificateBody);
    expect(response.status).toBe(401);
    expect(await response.json()).toMatchObject({
      error: { code: "management_session.required" },
    });
    expect(seat.calls).toEqual(["install", "install.checked"]);
  });

  it("a body over 200 000 bytes is 413 fiscal.certificate_too_large and never reaches the seat", async () => {
    const venue = await setupVenue();
    const seat = fakeSeat();
    const big = JSON.stringify({ file: "A".repeat(200_001), passphrase: PASSPHRASE });
    const response = await post(mount(seat), venue.manager.cookie, big);
    expect(response.status).toBe(413);
    expect(await response.json()).toEqual({
      error: { code: "fiscal.certificate_too_large", params: {} },
    });
    expect(seat.calls).toEqual([]);
  });

  it("refuses fiscal.certificate_not_used on a box that neither sends records nor is in Preparation", async () => {
    const venue = await setupVenue();
    await withTransaction(suite.db, (tx) =>
      setFreshManagementSignIn(tx, venue.manager.token, false),
    );
    const seat = fakeSeat();
    const response = await post(
      mount(seat, { filing: false }),
      venue.manager.cookie,
      certificateBody,
    );
    expect(response.status).toBe(409);
    expect(await response.json()).toEqual({
      error: { code: "fiscal.certificate_not_used", params: {} },
    });
    expect(seat.calls).toEqual(["install"]);
  });

  it("installs where a Preparation box may use a certificate", async () => {
    const venue = await setupVenue();
    const seat = fakeSeat();
    const app = mount(seat, { filing: false, practice: true });
    const response = await post(app, venue.manager.cookie, certificateBody);
    expect(await response.json()).toEqual({ outcome: "installed", reason: "installed" });
    expect(seat.calls).toEqual(["install", "install.checked", "install.written"]);
  });

  it("fiscal.certificate_changed from the seat is 409", async () => {
    const venue = await setupVenue();
    const seat = fakeSeat();
    seat.installAnswer = () => {
      throw new AppError("fiscal.certificate_changed", {});
    };
    const response = await post(mount(seat), venue.manager.cookie, certificateBody);
    expect(response.status).toBe(409);
    expect(await response.json()).toEqual({
      error: { code: "fiscal.certificate_changed", params: {} },
    });
  });

  it("fiscal.certificate_request_invalid from the seat is 400", async () => {
    const venue = await setupVenue();
    const seat = fakeSeat();
    seat.installAnswer = () => {
      throw new AppError("fiscal.certificate_request_invalid", { field: "passphrase" });
    };
    const response = await post(mount(seat), venue.manager.cookie, certificateBody);
    expect(response.status).toBe(400);
    expect(await response.json()).toEqual({
      error: { code: "fiscal.certificate_request_invalid", params: { field: "passphrase" } },
    });
  });

  it("an unexpected failure is 500 under the fiscal_certificate.failed tag", async () => {
    const venue = await setupVenue();
    const seat = fakeSeat();
    seat.installAnswer = () => {
      throw new Error(`boom ${PASSPHRASE}`);
    };
    const logs: unknown[][] = [];
    const response = await post(
      mount(seat, { log: (...args) => void logs.push(args) }),
      venue.manager.cookie,
      certificateBody,
    );
    expect(response.status).toBe(500);
    expect(logs.map((line) => line[1])).toContain("fiscal_certificate.failed");
    const logged = logs.map((line) =>
      JSON.stringify(line, (_key, value: unknown) =>
        value instanceof Error ? `${value.message} ${value.stack ?? ""}` : value,
      ),
    );
    expect([await response.text(), ...logged].join("\n")).not.toContain(PASSPHRASE);
  });

  it("no response or log line carries the passphrase or the file", async () => {
    const venue = await setupVenue();
    const logs: unknown[][] = [];
    const log: Logger = (...args) => void logs.push(args);
    const texts: string[] = [];
    const answers: (() => FiscalCertificateAnswer)[] = [
      () => ({ outcome: "installed", reason: "installed" }),
      () => {
        throw new AppError("fiscal.certificate_request_invalid", { field: "passphrase" });
      },
      () => {
        throw new Error("unexpected");
      },
    ];
    for (const answer of answers) {
      const seat = fakeSeat();
      seat.installAnswer = answer;
      const response = await post(mount(seat, { log }), venue.manager.cookie, certificateBody);
      texts.push(await response.text());
    }
    const big = JSON.stringify({ file: FILE.repeat(4000), passphrase: PASSPHRASE });
    texts.push(await (await post(mount(fakeSeat(), { log }), venue.manager.cookie, big)).text());
    expect(logs.length).toBeGreaterThan(0);
    const everything = [...texts, ...logs.map((line) => JSON.stringify(line))].join("\n");
    expect(everything).not.toContain(PASSPHRASE);
    expect(everything).not.toContain(FILE);
  });
});

describe("POST /management-api/fiscal-certificate/validate", () => {
  const validatePath = `${path}/validate`;
  const body = JSON.stringify({ expectedRevision: "r-1" });
  const validate = (app: Hono, cookie?: string) =>
    app.request(validatePath, {
      method: "POST",
      headers: { ...(cookie === undefined ? {} : { cookie }), "Content-Type": "application/json" },
      body,
    });

  function validating(between: () => Promise<void> = async () => {}) {
    const seat = fakeSeat();
    seat.validate = async (deps, received) => {
      seat.bodies.push(received);
      await deps.db.withWriteLock(() => deps.authorize(deps.db));
      seat.calls.push("asked");
      await between();
      await deps.db.withWriteLock(() => deps.authorize(deps.db));
      seat.calls.push("answered");
      return { reason: "expired", date: deps.clock().toISOString().slice(0, 10) };
    };
    return seat;
  }

  it.each([{ filing: true }, { filing: false, practice: true }])(
    "answers a manager with no fresh sign-in, on a box with %j, and does not count as use of the session",
    async (options) => {
      const venue = await setupVenue();
      await withTransaction(suite.db, (tx) =>
        setFreshManagementSignIn(tx, venue.manager.token, false),
      );
      const sessions = () => suite.db.select().from(dashboardSessions);
      const before = await sessions();
      const seat = validating();
      const asked = vi.spyOn(seat, "validate");
      const response = await validate(mount(seat, options), venue.manager.cookie);
      expect(response.status).toBe(200);
      expect(await response.json()).toEqual({ reason: "expired", date: "2026-10-18" });
      expect(seat.bodies).toEqual([{ expectedRevision: "r-1" }]);
      expect(asked.mock.calls[0]![0].nodeId).toBe("node-1");
      expect(await sessions()).toEqual(before);
    },
  );

  it.each([
    ["no session", 401, "management_session.required"],
    ["no permission", 403, "authorization.not_permitted"],
    ["a box that may not use one", 409, "fiscal.certificate_not_used"],
  ] as const)("refuses %s before anything is asked", async (mode, status, code) => {
    const venue = await setupVenue();
    const seat = validating();
    const { cookie } = mode === "no permission" ? venue.supervisor : venue.manager;
    const response = await validate(
      mount(seat, { filing: mode !== "a box that may not use one" }),
      mode === "no session" ? undefined : cookie,
    );
    expect(response.status).toBe(status);
    expect(await response.json()).toMatchObject({ error: { code } });
    expect(seat.calls).toEqual([]);
  });

  it("gives no answer when the session ends while AEAT is asked", async () => {
    const venue = await setupVenue();
    const seat = validating(async () => {
      await withTransaction(suite.db, (tx) =>
        endManagementSession(tx, venue.manager.token, "signed_out"),
      );
    });
    const response = await validate(mount(seat), venue.manager.cookie);
    expect(response.status).toBe(401);
    expect(seat.calls).toEqual(["asked"]);
  });

  it.each([
    [new AppError("fiscal.certificate_request_invalid", { field: "body" }), 400],
    [new AppError("fiscal.certificate_changed", {}), 409],
    [new AppError("credentials.missing", { purpose: "fiscal.aeat" }), 409],
    [new Error("socket"), 500],
  ])("answers the seat's %s with its status", async (error, status) => {
    const venue = await setupVenue();
    const app = mount(validating(() => Promise.reject(error)));
    expect((await validate(app, venue.manager.cookie)).status).toBe(status);
  });

  it("stops the check when the browser goes away", async () => {
    const venue = await setupVenue();
    const seat = fakeSeat();
    const lines: string[] = [];
    let asked!: () => void;
    const waiting = new Promise<void>((resolve) => (asked = resolve));
    let stopped!: () => void;
    const stop = new Promise<void>((resolve) => (stopped = resolve));
    seat.validate = async ({ signal }) => {
      asked();
      await once(signal, "abort");
      stopped();
      throw signal.reason;
    };
    const app = mount(seat, { log: (_level, event) => void lines.push(event) });
    const statuses: number[] = [];
    const server = serve({
      hostname: "127.0.0.1",
      port: 0,
      fetch: async (request) => {
        const response = await app.fetch(request);
        statuses.push(response.status);
        return response;
      },
    });
    try {
      if (!server.listening) await once(server, "listening");
      const { port } = server.address() as AddressInfo;
      const browser = new AbortController();
      const request = fetch(`http://127.0.0.1:${port}${validatePath}`, {
        method: "POST",
        headers: { cookie: venue.manager.cookie, "Content-Type": "application/json" },
        body,
        signal: browser.signal,
      });
      await waiting;
      browser.abort();
      await expect(request).rejects.toMatchObject({ name: "AbortError" });
      await stop;
      await expect.poll(() => statuses).toEqual([499]);
      expect(lines).toEqual([]);
    } finally {
      await new Promise((resolve) => server.close(resolve));
    }
  });

  it("works from outside the venue", () => {
    expect(outsideManagement("POST", validatePath)).toBe(true);
  });
});

describe("POST /management-api/fiscal-certificate/read", () => {
  const readPath = `${path}/read`;
  const body = JSON.stringify({ pfxBase64: FILE, passphrase: PASSPHRASE });
  const request = (cookie?: string, sent = body): RequestInit => ({
    method: "POST",
    headers: { ...(cookie === undefined ? {} : { cookie }), "Content-Type": "application/json" },
    body: sent,
  });

  type ReadFile = NonNullable<FiscalCertificateSeat["readFile"]>;
  function reading(open: (deps: Parameters<ReadFile>[0]) => Promise<void> = async () => {}) {
    const readFile = vi.fn<ReadFile>(async (deps, _body, now) => {
      await deps.db.withWriteLock(() => deps.authorize(deps.db));
      seat.calls.push("opened");
      await open(deps);
      return { outcome: "read", at: now.toISOString() };
    });
    const seat = { ...fakeSeat(), readFile };
    return seat;
  }

  it.each([{ filing: true }, { filing: false, practice: true }])(
    "answers a manager on a box with %j, and does not count as use of the session",
    async (options) => {
      const venue = await setupVenue();
      const sessions = () => suite.db.select().from(dashboardSessions);
      const before = await sessions();
      const seat = reading();
      const response = await mount(seat, options).request(readPath, request(venue.manager.cookie));
      expect(response.status).toBe(200);
      expect(await response.json()).toEqual({ outcome: "read", at: "2026-10-18T10:00:00.000Z" });
      expect(seat.readFile.mock.calls[0]).toMatchObject([
        { nodeId: "node-1", environment: "preproduction" },
        { pfxBase64: FILE, passphrase: PASSPHRASE },
        {},
      ]);
      expect(await sessions()).toEqual(before);
    },
  );

  it.each([
    ["no session", 401, "management_session.required"],
    ["no permission", 403, "authorization.not_permitted"],
    ["an old sign-in", 400, "management_session.proof_required"],
    ["a demo or spare box", 409, "fiscal.certificate_not_used"],
  ] as const)("refuses %s before the file is opened", async (mode, status, code) => {
    const venue = await setupVenue();
    if (mode === "an old sign-in")
      await withTransaction(suite.db, (tx) =>
        setFreshManagementSignIn(tx, venue.manager.token, false),
      );
    const seat = reading();
    const { cookie } = mode === "no permission" ? venue.supervisor : venue.manager;
    const response = await mount(seat, { filing: mode !== "a demo or spare box" }).request(
      readPath,
      request(mode === "no session" ? undefined : cookie),
    );
    expect(response.status).toBe(status);
    expect(await response.json()).toMatchObject({ error: { code } });
    expect(seat.calls).toEqual([]);
  });

  it("refuses a request over 200 000 bytes before the seat sees it", async () => {
    const venue = await setupVenue();
    const seat = reading();
    const big = JSON.stringify({ pfxBase64: "A".repeat(200_001), passphrase: PASSPHRASE });
    const response = await mount(seat).request(readPath, request(venue.manager.cookie, big));
    expect(response.status).toBe(413);
    expect(await response.json()).toEqual({
      error: { code: "fiscal.certificate_too_large", params: {} },
    });
    expect(seat.readFile).not.toHaveBeenCalled();
  });

  it("answers 499 and logs nothing when the browser leaves", async () => {
    const venue = await setupVenue();
    const browser = new AbortController();
    const seat = reading(async ({ signal }) => {
      browser.abort();
      signal.throwIfAborted();
    });
    const lines: string[] = [];
    const app = mount(seat, { log: (_level, event) => void lines.push(event) });
    const response = await app.request(readPath, {
      ...request(venue.manager.cookie),
      signal: browser.signal,
    });
    expect(response.status).toBe(499);
    expect(lines).toEqual([]);
  });

  it("an unexpected failure is 500 under the fiscal_certificate.failed tag", async () => {
    const venue = await setupVenue();
    const seat = reading(() => Promise.reject(new Error(`boom ${PASSPHRASE}`)));
    const logs: unknown[][] = [];
    const app = mount(seat, { log: (...args) => void logs.push(args) });
    const response = await app.request(readPath, request(venue.manager.cookie));
    expect(response.status).toBe(500);
    expect(logs.map((line) => line[1])).toContain("fiscal_certificate.failed");
    const logged = logs.map((line) =>
      JSON.stringify(line, (_key, value: unknown) =>
        value instanceof Error ? `${value.message} ${value.stack ?? ""}` : value,
      ),
    );
    expect([await response.text(), ...logged].join("\n")).not.toContain(PASSPHRASE);
  });

  it("no response or log line carries the passphrase or the file", async () => {
    const venue = await setupVenue();
    const logs: unknown[][] = [];
    const log: Logger = (...args) => void logs.push(args);
    const texts: string[] = [];
    const opens: (() => Promise<void>)[] = [
      async () => {},
      () =>
        Promise.reject(new AppError("fiscal.certificate_request_invalid", { field: "passphrase" })),
      () => Promise.reject(new Error("unexpected")),
    ];
    for (const open of opens) {
      const app = mount(reading(open), { log });
      texts.push(await (await app.request(readPath, request(venue.manager.cookie))).text());
    }
    const big = JSON.stringify({ pfxBase64: FILE.repeat(4000), passphrase: PASSPHRASE });
    const app = mount(reading(), { log });
    texts.push(await (await app.request(readPath, request(venue.manager.cookie, big))).text());
    expect(logs.length).toBeGreaterThan(0);
    const everything = [...texts, ...logs.map((line) => JSON.stringify(line))].join("\n");
    expect(everything).not.toContain(PASSPHRASE);
    expect(everything).not.toContain(FILE);
  });

  it("works from outside the venue", () => {
    expect(outsideManagement("POST", readPath)).toBe(true);
  });
});
