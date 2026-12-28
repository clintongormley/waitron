// The routes that start Go live, on the real server. The tax agency is `testing/go-live-agency.ts`.
import { randomUUID } from "node:crypto";
import { cpSync, existsSync } from "node:fs";
import { chmod, readFile, readdir, rm } from "node:fs/promises";
import type { ServerResponse } from "node:http";
import { Socket } from "node:net";
import { join } from "node:path";
import { TLSSocket } from "node:tls";
import { eq } from "drizzle-orm";
import type { Hono } from "hono";
import { beforeEach, expect, it, vi } from "vitest";
import {
  dashboardSessions,
  dayCutoverChanges,
  openVenueDatabase,
  persons,
  withFoldedPersonChanges,
  withTransaction,
  type Database,
} from "@waitron/db";
import { resolveManagementSession, startManagementSession } from "@waitron/identity";
import { makeAuthority } from "@waitron/fiscal-verifactu/test/certificate-fixtures.js";
import { readGoLiveSwap } from "@waitron/provisioning";
import { readRecoveryPackPdf } from "@waitron/recovery-pack/src/read-pack-pdf.js";
import { MANAGEMENT_COOKIE } from "@waitron/server-kit";
import { AppError, PERSON_HEADER, VENUE_MODE_HEADER } from "@waitron/shared";
import { GO_LIVE_DIR, GO_LIVE_PACK_NOTE_FILE } from "@waitron/store";
import { request as venue } from "../test/first-fiscal.js";
import { startServer } from "./boot.js";
import type { GoLiveKeep } from "./go-live.js";
import { deviceCookieForTest } from "./testing/enrol.js";
import * as box from "./testing/go-live-box.js";
import { CERTIFICATE } from "./testing/go-live-agency.js";
import { createHourTestClock } from "./testing/hour-test-clock.js";
import { fixturePinHash } from "./testing/known-secret-hashes.js";
import { rowsIn } from "./testing/missing-ids.js";
import { sessionHolding } from "./testing/session-holding.js";
import { synchronisedBoxHost } from "./testing/synchronised-box-host.js";

vi.mock("@waitron/composition", async (original) =>
  (await import("./testing/go-live-agency.js")).withAgency(await original()),
);
vi.mock("@waitron/fiscal-verifactu/src/hour-release.js", () => ({
  readHourRelease: () => ({ instantMs: Date.parse("2026-10-15T00:00:00Z") }),
}));
/** What a test puts in place of the wait for a name and of the save. `confirming` is the
 * first answer to a page that says it has the pack. */
const held = vi.hoisted(() => ({
  wait: undefined as ((ms: number) => Promise<void>) | undefined,
  keep: undefined as GoLiveKeep | undefined,
  packWaitMs: undefined as number | undefined,
  confirming: undefined as ServerResponse | undefined,
}));
vi.mock("./go-live.js", async (original) => {
  const { createGoLive: real } = await original<typeof import("./go-live.js")>();
  return { createGoLive: ((deps) => real({ ...deps, wait: held.wait })) satisfies typeof real };
});
vi.mock("./go-live-keep.js", async (original) => {
  const { createGoLiveKeep: real } = await original<typeof import("./go-live-keep.js")>();
  return { createGoLiveKeep: ((...asked) => held.keep ?? real(...asked)) satisfies typeof real };
});
vi.mock("./go-live-boot.js", async (original) => {
  const { createServerGoLive: real } = await original<typeof import("./go-live-boot.js")>();
  const createServerGoLive: typeof real = (deps) => {
    const made = real({ ...deps, packWaitMs: held.packWaitMs });
    const { packReceived: confirm } = made;
    return { ...made, packReceived: (id, to) => confirm(id, (held.confirming ??= to)) };
  };
  return { createServerGoLive };
});

const LONG = { timeout: 120_000 };
const PATH = "/api/box/go-live";
const EMAIL = {
  ...{ server: "smtp.example.test", port: 465, encryption: "tls" },
  ...{ user: "till", password: "mail-SECRET-word", from: "owner@example.test" },
};
/** What the page shows of practice, and sends back with the press. */
const SHOWN = { legalName: venue.legalName, taxId: venue.taxId };
const DETAILS = { shown: SHOWN, venue, aeatCert: CERTIFICATE, email: EMAIL };
const IDLE = { status: 200, body: { status: "idle", shutdown: { phase: "idle" } } };
const refusal = (code: string, params: object = {}) => ({ error: { code, params } });
const refused = (status: number, code: string, of = {}) => ({ status, body: refusal(code, of) });
const failed = (shutdown: object, error: object) => ({ status: "failed", shutdown, ...error });
const running = refused(409, "go_live.refused", { reason: "running" });
const JSON_TYPE = { "Content-Type": "application/json" };
const pressed = (cookie: string, details: object = DETAILS): RequestInit => ({
  ...{ method: "POST", body: JSON.stringify(details).padEnd(200_000) }, // a 100 KiB certificate needs 137,000
  headers: { cookie, ...JSON_TYPE },
});
const read = (cookie: string) => box.answer(PATH, { headers: { cookie } });
/** Whether the box still takes what a till sends: 404 for this path, and 503 once it has stopped. */
const taken = () => box.ask("/api/none", { method: "POST" });

const signIn = (db: Database, personId: string, proof: "password" | "recovery-code") =>
  withTransaction(db, async (tx) => {
    const { token } = await startManagementSession(tx, { personId, method: "password", proof });
    return `${MANAGEMENT_COOKIE}=${token}`;
  });

let clock: ReturnType<typeof createHourTestClock>;
let [personId, owner, byCode, waiter, old] = ["", "", "", "", ""];
/** At each restart the server asks for: whether the note of a pack nobody received is there, and
 * whether the confirmation was answered. */
const restarts: { note: boolean; answered: boolean }[] = [];
const noteThere = () => existsSync(join(box.stateDir, GO_LIVE_PACK_NOTE_FILE));
beforeEach(async () => {
  Object.assign(held, { keep: undefined, packWaitMs: undefined, confirming: undefined });
  held.wait = async (ms) => clock.advance(ms);
  restarts.length = 0;
  clock = createHourTestClock(Math.floor(Date.now() / 60_000) * 60_000);
  await rm(box.stateDir, { recursive: true, force: true });
  cpSync(join(box.root, "practice"), box.stateDir, { recursive: true });
  const practice = await box.openBox();
  personId = (await practice.venue.select().from(persons))[0]!.id;
  owner = await signIn(practice.venue, personId, "password");
  waiter = (await sessionHolding(practice.venue, ["node.manage"])).cookie;
  const past = new Date(Date.now() - 15 * 60_000).toISOString();
  await practice.venue.update(dashboardSessions).set({ provedAt: past });
  [old, owner] = [owner, await signIn(practice.venue, personId, "password")];
  byCode = await signIn(practice.venue, personId, "recovery-code");
  await practice.close();
});

/** Runs `during` on the real server, and gives every line the server wrote. */
async function served(
  during: (app: Hono, close: () => Promise<void>) => Promise<void>,
  base = box.env,
): Promise<string> {
  const written: string[] = [];
  const write = (line: unknown) => written.push(String(line)) > 0;
  const out = vi.spyOn(process.stdout, "write").mockImplementation(write);
  let app!: Hono;
  const server = await startServer(await box.boxEnv(), base, {
    ...{ boxHost: synchronisedBoxHost(), testClock: clock },
    observeApp: (made) => (app = made),
    restart: () =>
      restarts.push({ note: noteThere(), answered: held.confirming?.writableFinished === true }),
  });
  try {
    await during(app, server.close);
  } finally {
    await server.close();
    out.mockRestore();
  }
  const logs = join(box.stateDir, "logs");
  const files = (await readdir(logs)).map((name) => readFile(join(logs, name), "utf8"));
  return [...written, ...(await Promise.all(files))].join("\n");
}
const ended = (status: "saved" | "failed") =>
  vi.waitFor(async () => {
    const { body } = await read(owner);
    expect(body).toMatchObject({ status });
    return body;
  }, 45_000);
const press = async (status: "saved" | "failed") => {
  expect((await box.answer(PATH, pressed(owner))).status).toBe(202);
  return ended(status);
};

it("makes the live restaurant after one press, and answers the press first", LONG, async () => {
  let release!: () => void;
  const waits = new Promise<void>((done) => (release = done));
  held.wait = (ms) => waits.then(() => clock.advance(ms));
  await served(async () => {
    expect(await read(owner)).toEqual(IDLE);
    const both = await Promise.all([1, 2].map(() => box.answer(PATH, pressed(owner))));
    expect(both.sort((a, b) => a.status - b.status)).toEqual([
      { status: 202, body: { status: "running", step: "checking", shutdown: { phase: "idle" } } },
      running,
    ]);
    expect(await taken()).toBe(404);
    release();
    expect(await ended("saved")).toEqual({
      status: "saved",
      shutdown: { phase: "ready", goLive: true },
    });
    expect(await taken()).toBe(503);
  });
  const swap = await readGoLiveSwap(box.stateDir);
  expect(swap).toMatchObject({ to: "live" });

  const started = async (folder: string) => {
    const { venue: db, close } = await openVenueDatabase(join(box.stateDir, folder));
    const lines = rowsIn(db, "activity_log").filter(({ kind }) => kind === "venue.live_started");
    const sessions = await db.select({ id: dashboardSessions.id }).from(dashboardSessions);
    const token = owner.split("=")[1]!;
    const { sessionRowId } = await resolveManagementSession(db, token, { touch: false });
    await close();
    return { lines, sessions, sessionRowId };
  };
  const inLive = await started("go-live/live/venue");
  expect(inLive.lines).toMatchObject([{ person_id: personId, subject_id: swap!.liveNodeId }]);
  expect(inLive.sessions).toEqual([{ id: inLive.sessionRowId }]);
  expect((await started("venue")).lines).toEqual([]);
});

it("says how far a run is, and how long it still waits when asked", LONG, async () => {
  const gate = () => {
    let open!: () => void;
    const opened = new Promise<void>((resolve) => (open = resolve));
    return { opened, open };
  };
  const [waited, saves] = [gate(), gate()];
  let asked = 0;
  held.wait = async (ms) => {
    asked = ms;
    await waited.opened;
  };
  const failure = new AppError("box_host.busy", {});
  held.keep = {
    save: () => saves.opened.then(() => Promise.reject(failure)),
    clear: async () => {},
  };
  const running = (step: object, shutdown: object = { phase: "idle" }) => ({
    ...{ status: 200, body: { status: "running", ...step, shutdown } },
  });
  await served(async () => {
    try {
      expect((await box.answer(PATH, pressed(owner))).status).toBe(202);
      await vi.waitFor(() => expect(asked).toBeGreaterThan(30_000), 30_000);
      const waiting = (remainingMs: number) => running({ step: "waiting", remainingMs });
      expect(await read(owner)).toEqual(waiting(asked));
      clock.advance(30_000);
      expect(await read(owner)).toEqual(waiting(asked - 30_000));
      clock.advance(asked);
      expect(await read(owner)).toEqual(waiting(0));
      waited.open();
      const saving = running({ step: "saving" }, { phase: "checking", goLive: true });
      await vi.waitFor(async () => expect(await read(owner)).toEqual(saving), 30_000);
    } finally {
      waited.open();
      saves.open();
    }
    await ended("failed");
    const again = { ...running({ step: "checking" }), status: 202 };
    expect(await box.answer(PATH, pressed(owner))).toEqual(again);
  });
});

it("refuses who may not press and wrong details, and practice sells on", LONG, async () => {
  await served(async (app) => {
    const { postalCode, ...without } = venue;
    const invalid = "setup.request_invalid";
    const people: [string, object][] = [
      ["", refused(401, "management_session.required")],
      [waiter, refused(403, "authorization.not_permitted", { permission: "system.manage" })],
      [byCode, refused(403, "management_session.proof_required")],
      [old, refused(403, "management_session.proof_required")],
    ];
    for (const [cookie, answer] of people)
      expect(await box.answer(PATH, pressed(cookie))).toEqual(answer);
    const wrong: [object, string, string][] = [
      [{ venue: without }, invalid, "postalCode"],
      [{ venue: { ...venue, postalCode: `0${postalCode.slice(1)}` } }, invalid, "province"],
      [{ venue: { ...venue, taxpayerDomicile: "Mayor 1" } }, invalid, "taxpayerDomicile"],
      [{ email: { ...EMAIL, port: 0 } }, "email.settings_invalid", "port"],
    ];
    for (const [details, code, field] of wrong)
      expect(await box.answer(PATH, pressed(owner, { ...DETAILS, ...details }))).toEqual(
        refused(400, code, { field }),
      );
    const wrongCertificate = { ...DETAILS, aeatCert: { pfxBase64: "bm8=", passphrase: "no" } };
    expect((await box.answer(PATH, pressed(owner, wrongCertificate))).status).toBe(400);
    expect((await read(waiter)).status).toBe(403);
    const page = refused(403, "node.operation_page_required");
    const elsewhere = { cookie: owner, "Sec-Fetch-Site": "cross-site" };
    expect(await box.answer(PATH, { headers: elsewhere })).toEqual(page);
    for (const asked of [pressed(owner), { headers: { cookie: owner } }]) {
      const plain = await app.request(`http://box.test${PATH}`, asked);
      expect({ status: plain.status, body: await plain.json() }).toEqual(page);
    }
    expect(await read(owner)).toEqual(IDLE);
    expect(await taken()).toBe(404);
  });
});

const PAGE = `${PATH}/page`;
const showing = (cookie: string) => box.answer(PAGE, { headers: { cookie } });

it("shows the page two of practice's details, and only to who may press", LONG, async () => {
  await served(async (app) => {
    const asked = { headers: { cookie: owner } };
    const got = await box.fetched(PAGE, asked, async (answer) => ({
      ...{ status: answer.status, cache: answer.headers.get("cache-control") },
      body: await answer.json(),
    }));
    expect(got).toEqual({ status: 200, cache: "no-store", body: SHOWN });
    const permission = { permission: "system.manage" };
    expect(await showing("")).toEqual(refused(401, "management_session.required"));
    expect(await showing(waiter)).toEqual(refused(403, "authorization.not_permitted", permission));
    const elsewhere = { headers: { cookie: owner, "Sec-Fetch-Site": "cross-site" } };
    expect(await box.answer(PAGE, elsewhere)).toEqual(refused(403, "node.operation_page_required"));
    expect((await app.request(`http://box.test${PAGE}`, asked)).status).toBe(403);
  });
});

it(
  "refuses in the answer to the press what the page showed wrongly, and another's certificate",
  LONG,
  async () => {
    const { pfx, passphrase } = makeAuthority().issue({
      organizationIdentifier: "VATES-B12345674",
    });
    const others = { pfxBase64: pfx.toString("base64"), passphrase };
    const [invalid, changed] = ["setup.request_invalid", { reason: "details_changed" }];
    const wrong: [object, object][] = [
      [{ aeatCert: CERTIFICATE }, refused(400, invalid, { field: "shown" })],
      [{ shown: { legalName: SHOWN.legalName } }, refused(400, invalid, { field: "shown.taxId" })],
      [{ shown: { ...SHOWN, legalName: "Roble SL" } }, refused(409, "go_live.refused", changed)],
      [{ shown: { ...SHOWN, taxId: "B12345674" } }, refused(409, "go_live.refused", changed)],
      [
        { shown: SHOWN, aeatCert: others },
        refused(400, "setup.certificate_refused", {
          ...{ field: "pfxBase64", reason: "other_taxpayer" },
          ...{ certificateTaxId: "B12345674", taxId: SHOWN.taxId },
        }),
      ],
    ];
    await served(async () => {
      for (const [details, answer] of wrong)
        expect(await box.answer(PATH, pressed(owner, details))).toEqual(answer);
      expect(await read(owner)).toEqual(IDLE);
    });
  },
);

it(
  "still shows the page while a new start of the day waits, and refuses the press for it",
  LONG,
  async () => {
    const practice = await box.openBox();
    const change = { effectiveBusinessDay: "2099-01-01", dayCutover: "05:00:00" };
    await practice.venue.insert(dayCutoverChanges).values(change);
    await practice.close();
    await served(async () => {
      expect(await showing(owner)).toEqual({ status: 200, body: SHOWN });
      const waiting = refused(409, "go_live.refused", { reason: "business_day_waiting" });
      expect(await box.answer(PATH, pressed(owner, { shown: SHOWN }))).toEqual(waiting);
      expect(await read(owner)).toEqual(IDLE);
    });
  },
);

it(
  "makes live with practice's details as they are at the press, not as the page opened",
  LONG,
  async () => {
    const domicile = "Calle Menor 2, 28013 Madrid, Madrid";
    await served(async () => {
      const { body: shown } = await showing(owner);
      const change = { taxpayerDomicile: domicile, expected: venue.taxpayerDomicile };
      const headers = { cookie: owner, ...JSON_TYPE };
      const put = { method: "PUT", headers, body: JSON.stringify(change) };
      const path = "/management-api/venue-details/registered-address";
      expect(await box.ask(path, put)).toBe(200);
      const details = { shown, aeatCert: CERTIFICATE };
      expect((await box.answer(PATH, pressed(owner, details))).status).toBe(202);
      await ended("saved");
    });
    const { venue: db, close } = await openVenueDatabase(join(box.stateDir, "go-live/live/venue"));
    expect(rowsIn(db, "taxpayer")).toMatchObject([
      { tax_id: SHOWN.taxId, legal_name: SHOWN.legalName, taxpayer_domicile: domicile },
    ]);
    const codes = rowsIn(db, "invoice_series").map(({ code }) => String(code));
    // Practice's own invoice name after the dash would make a second dash.
    expect(codes.map((code) => code.replace(/-[^-]+$/, "")).sort()).toEqual(["A", "FF", "FR", "R"]);
    await close();
  },
);

it("gives what a run was refused for, and may be pressed again", LONG, async () => {
  const fixed = { ...box.env, WAITRON_NODE_ID: box.nodeId };
  await served(async () => {
    const reason = refusal("go_live.refused", { reason: "environment_fixed" });
    for (let n = 0; n < 2; n++)
      expect(await press("failed")).toEqual(failed({ phase: "idle" }, reason));
    expect(await taken()).toBe(404);
  }, fixed);
});

it("gives a failed save's state to the page, and its cause to the log only", LONG, async () => {
  const cause = (code: string) => Object.assign(new Error("not for the log"), { code });
  held.keep = {
    save: () => Promise.reject(new AppError("box_host.busy", {}, { reason: "a slow disk" })),
    clear: async () => {},
  };
  const written = await served(async () => {
    expect(await press("failed")).toEqual(failed({ phase: "idle" }, refusal("box_host.busy")));
    held.keep!.save = () => Promise.reject(cause("EACCES"));
    held.keep!.clear = () => Promise.reject(cause("EROFS"));
    const paused = { phase: "paused", errorCode: "unknown", goLive: true };
    expect(await press("failed")).toEqual(failed(paused, refusal("server.internal")));
  });
  const line = (event: string) => written.split("\n").filter((each) => each.includes(event));
  expect(line("go_live.failed").join("\n")).toMatch(
    /"errorCode":"box_host.busy","logReason":"a slow disk"[^]*"errorCode":"EACCES"/,
  );
  expect(line("go_live.undo_failed").join("\n")).toContain('"errorCode":"EROFS"');
  expect(written).not.toContain("not for the log");
});

it("ends a run when the server closes, and refuses a press meanwhile", LONG, async () => {
  held.wait = undefined;
  const made = join(box.stateDir, "scratch/go-live");
  await served(async (app, close) => {
    expect((await box.answer(PATH, pressed(owner))).status).toBe(202);
    await vi.waitFor(() => expect(existsSync(join(made, "venue/venue.db"))).toBe(true), 20_000);
    const closed = close();
    const encrypted = { incoming: { socket: new TLSSocket(new Socket()) } };
    const again = await app.request(`https://box.test${PATH}`, pressed(owner), encrypted);
    expect(await again.json()).toEqual(refusal("box.shutdown_in_progress"));
    expect(again.status).toBe(409);
    await closed;
  });
  expect(existsSync(made)).toBe(false);
});

const PACK = `${PATH}/pack`;
const noPack = refused(409, "go_live.refused", { reason: "no_pack" });
const packFor = (cookie: string) => box.answer(PACK, { headers: { cookie } });
const received = (cookie: string) =>
  box.answer(`${PACK}/received`, { method: "POST", headers: { cookie } });
const CONFIRMED = { status: 204, body: null };
const restarted = () => vi.waitFor(() => expect(restarts).not.toEqual([]), 10_000);

/** Runs `during` on the box started as its restart does, which is live. */
async function live<T>(during: () => Promise<T>): Promise<T> {
  let given!: T;
  await box.entry({
    startServer: async (merged, base, stop) => {
      const server = await startServer(merged, base, { boxHost: synchronisedBoxHost(), ...stop });
      given = await during().finally(() => server.close());
      return server;
    },
  });
  expect(await readGoLiveSwap(box.stateDir)).toMatchObject({ to: "live", opened: true });
  return given;
}
const liveAlerts = async () => {
  const got = await live(() => box.read("/management-api/alerts", { headers: { cookie: owner } }));
  return (got as { alerts: { code: string }[] }).alerts.map(({ code }) => code);
};
const NOT_RECEIVED = "backup.recovery_pack_not_received";

it("gives the pack to who pressed, and restarts as live once they have it", LONG, async () => {
  const secrets = [EMAIL.password, venue.admin.password, owner.split("=")[1]!];
  const written = await served(async () => {
    expect([await packFor(owner), await received(owner)]).toEqual([noPack, noPack]);
    await press("saved");
    for (const ask of [packFor, received]) {
      expect(await ask(byCode)).toEqual(noPack);
      expect((await ask(waiter)).status).toBe(403);
    }
    const got = await box.fetched(PACK, { headers: { cookie: owner } }, async (answer) => ({
      ...{ status: answer.status, cache: answer.headers.get("cache-control") },
      body: (await answer.json()) as { masterKey: string; recoveryPackPdf: string },
    }));
    expect(got).toMatchObject({ status: 200, cache: "no-store" });
    const { masterKey, recoveryPackPdf } = got.body;
    const pdf = Buffer.from(recoveryPackPdf, "base64");
    expect(await readRecoveryPackPdf(pdf)).toMatchObject({ masterKey });
    secrets.push(masterKey, recoveryPackPdf);
    expect(await packFor(owner)).toEqual({ status: 200, body: got.body });
    expect(await taken()).toBe(503); // Practice stays stopped for all but the confirmation.
    expect(await box.ask(PACK, { method: "POST", headers: { cookie: owner } })).toBe(503);
    expect([restarts, noteThere()]).toEqual([[], true]);

    held.confirming = undefined;
    expect(await Promise.all([received(owner), received(owner)])).toEqual([CONFIRMED, CONFIRMED]);
    await restarted();
    expect(await received(owner)).toEqual(CONFIRMED);
  });
  expect(restarts).toEqual([{ note: false, answered: true }]);
  for (const secret of [...secrets, ...Object.values(CERTIFICATE)])
    expect(written.includes(secret), secret.slice(0, 12)).toBe(false);
  expect(written).toContain("go_live.saved");
  expect(await liveAlerts()).not.toContain(NOT_RECEIVED);
  expect(await box.sale()).toMatchObject({ fiscalRecords: 1 });
});

it("restarts when nobody confirms, however often the pack is asked for", LONG, async () => {
  held.packWaitMs = 2_000;
  await served(async () => {
    await press("saved");
    await vi.waitFor(async () => {
      expect((await packFor(owner)).status).toBe(200);
      expect(restarts).not.toEqual([]);
    }, 10_000);
  });
  expect(restarts).toEqual([{ note: true, answered: false }]);
  expect(await liveAlerts()).toContain(NOT_RECEIVED);
});

it("restarts when the note cannot be removed, and says so in the log", LONG, async () => {
  const folder = join(box.stateDir, GO_LIVE_DIR);
  const written = await served(async () => {
    await press("saved");
    await chmod(folder, 0o500);
    try {
      expect(await received(owner)).toEqual(CONFIRMED);
      await restarted();
    } finally {
      await chmod(folder, 0o700);
    }
  });
  expect(restarts).toEqual([{ note: true, answered: true }]);
  expect(written).toMatch(/"errorCode":"EACCES".*"go_live.pack_note_kept"/);
});

it("sells nothing on live for what a till still holds from practice", LONG, async () => {
  await box.sale(); // Leaves a dish, a zone, a paired till and its person.
  const practice = await box.openBox();
  const last = (table: string) => String(rowsIn(practice.venue, table).at(-1)!.id);
  const [staff, zoneId, menuItemId] = [last("persons"), last("floor_zones"), last("menu_items")];
  const pin = withFoldedPersonChanges({ pinHash: fixturePinHash("5555") });
  await practice.venue.update(persons).set(pin).where(eq(persons.id, staff));
  const device = await deviceCookieForTest(practice.venue, last("devices"));
  await practice.close();

  let session = "";
  const send = (mode: string, path: string, body: object) => {
    const named = { [PERSON_HEADER]: staff, [VENUE_MODE_HEADER]: mode };
    const headers = { ...JSON_TYPE, ...named, cookie: `${device}; ${session}` };
    const asked = { method: "POST", headers, body: JSON.stringify(body) };
    return box.fetched(path, asked, async (got) => {
      session = got.headers.getSetCookie()[0]?.split(";")[0] ?? session;
      return [got.status, ((await got.json()) as { error?: { code: string } }).error?.code];
    });
  };
  /** Opens the till's page and signs in, with the pairing only. Gives the mode the page names. */
  const opened = async () => {
    session = "";
    const till = await box.read("/api/till", { headers: { cookie: device } });
    const mode = (till as { onboardingIntent: string }).onboardingIntent;
    expect(await send(mode, "/api/session", { personId: staff, pin: "5555" })).toEqual(TAKEN);
    return mode;
  };
  const TAKEN = [200, undefined];
  const basket = { zoneId, lines: [{ menuItemId, quantity: "1" }] };
  const cash = { kind: "share", shareOf: 1, method: "cash", tendered: "1.00" };
  const paid = (): [string, object] => [
    `/api/working-orders/${randomUUID()}/payments`,
    { submissionId: randomUUID(), ...cash, dining: "eat_in", basket },
  ];
  const typed = { id: randomUUID(), dining: "eat_in", ...basket };
  const kept: [string, object][] = [paid(), paid(), ["/api/working-orders", typed]];
  let before = "";
  await served(async () => {
    before = await opened();
    expect(await send(before, ...kept[0]!)).toEqual(TAKEN); // The till never got the answer.
    await press("saved");
  });
  await live(async () => {
    const mode = await opened();
    expect([before, mode]).toEqual(["prepare", "live"]);
    for (const each of kept)
      expect(await send(before, ...each)).toEqual([409, "session.venue_changed"]);
    expect(await send(mode, ...paid())).toEqual(TAKEN);
  });
  const { venue: db, close } = await box.openBox();
  const tables = ["sales", "bill_payments", "verifactu_records", "working_orders"];
  expect(tables.map((table) => rowsIn(db, table).length)).toEqual([1, 1, 1, 1]);
  await close();
});
