// The routes that start Go live, on the real server. The tax agency is `testing/go-live-agency.ts`.
import { cpSync, existsSync } from "node:fs";
import { chmod, readFile, readdir, rm } from "node:fs/promises";
import type { ServerResponse } from "node:http";
import { Socket } from "node:net";
import { join } from "node:path";
import { TLSSocket } from "node:tls";
import type { Hono } from "hono";
import { beforeEach, expect, it, vi } from "vitest";
import {
  dashboardSessions,
  openVenueDatabase,
  persons,
  withTransaction,
  type Database,
} from "@waitron/db";
import { resolveManagementSession, startManagementSession } from "@waitron/identity";
import { readGoLiveSwap } from "@waitron/provisioning";
import { readRecoveryPackPdf } from "@waitron/recovery-pack/src/read-pack-pdf.js";
import { MANAGEMENT_COOKIE } from "@waitron/server-kit";
import { AppError } from "@waitron/shared";
import { GO_LIVE_DIR, GO_LIVE_PACK_NOTE_FILE } from "@waitron/store";
import { request as venue } from "../test/first-fiscal.js";
import { startServer } from "./boot.js";
import type { GoLiveKeep } from "./go-live.js";
import * as box from "./testing/go-live-box.js";
import { CERTIFICATE } from "./testing/go-live-agency.js";
import { createHourTestClock } from "./testing/hour-test-clock.js";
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
  const createGoLive: typeof real = (deps) => real({ ...deps, wait: held.wait });
  return { createGoLive };
});
vi.mock("./go-live-keep.js", async (original) => {
  const { createGoLiveKeep: real } = await original<typeof import("./go-live-keep.js")>();
  const createGoLiveKeep: typeof real = (...asked) => held.keep ?? real(...asked);
  return { createGoLiveKeep };
});
vi.mock("./go-live-boot.js", async (original) => {
  const { createServerGoLive: real } = await original<typeof import("./go-live-boot.js")>();
  const createServerGoLive: typeof real = (deps) => {
    const made = real({ ...deps, packWaitMs: held.packWaitMs });
    const packReceived: typeof made.packReceived = (sessionId, outgoing) =>
      made.packReceived(sessionId, (held.confirming ??= outgoing));
    return { ...made, packReceived };
  };
  return { createServerGoLive };
});

const LONG = { timeout: 120_000 };
const PATH = "/api/box/go-live";
const EMAIL = {
  ...{ server: "smtp.example.test", port: 465, encryption: "tls" },
  ...{ user: "till", password: "mail-SECRET-word", from: "owner@example.test" },
};
const DETAILS = { venue, aeatCert: CERTIFICATE, email: EMAIL };
const IDLE = { status: 200, body: { status: "idle", shutdown: { phase: "idle" } } };
const running = { status: 409, body: refusal("go_live.refused", { reason: "running" }) };
function refusal(code: string, params: object = {}) {
  return { error: { code, params } };
}
const pressed = (cookie: string, details: object = DETAILS): RequestInit => ({
  ...{ method: "POST", body: JSON.stringify(details) },
  headers: { cookie, "Content-Type": "application/json" },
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
  Object.assign(held, {
    wait: async (ms: number) => clock.advance(ms),
    keep: undefined,
    packWaitMs: undefined,
    confirming: undefined,
  });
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
  const out = vi.spyOn(process.stdout, "write").mockImplementation((line) => {
    written.push(String(line));
    return true;
  });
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
const ended = (cookie: string, status: "saved" | "failed") =>
  vi.waitFor(
    async () => {
      const got = await read(cookie);
      expect(got.body).toMatchObject({ status });
      return got.body as object;
    },
    { timeout: 60_000, interval: 50 },
  );

it("makes the live restaurant after one press, and answers the press first", LONG, async () => {
  let release!: () => void;
  const waits = new Promise<void>((done) => (release = done));
  held.wait = (ms) => waits.then(() => clock.advance(ms));
  const answers: unknown[] = [];
  await served(async () => {
    expect(await read(owner)).toEqual(IDLE);
    const both = await Promise.all([1, 2].map(() => box.answer(PATH, pressed(owner))));
    expect(both.sort((a, b) => a.status - b.status)).toEqual([
      { status: 202, body: { status: "running", shutdown: { phase: "idle" } } },
      running,
    ]);
    expect(await box.answer(PATH, pressed(owner))).toEqual(running);
    expect(await taken()).toBe(404);
    release();
    answers.push(await ended(owner, "saved"));
    expect(answers).toEqual([{ status: "saved", shutdown: { phase: "ready" } }]);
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

it("refuses who may not press and wrong details, and practice sells on", LONG, async () => {
  await served(async (app) => {
    const { postalCode, ...without } = venue;
    const invalid = "setup.request_invalid";
    const people: [string, number, object][] = [
      ["", 401, refusal("management_session.required")],
      [waiter, 403, refusal("authorization.not_permitted", { permission: "system.manage" })],
      [byCode, 403, refusal("management_session.proof_required")],
      [old, 403, refusal("management_session.proof_required")],
    ];
    for (const [cookie, status, body] of people)
      expect(await box.answer(PATH, pressed(cookie))).toEqual({ status, body });
    const wrong: [object, string, string][] = [
      [{ venue: without }, invalid, "postalCode"],
      [{ venue: { ...venue, postalCode: `0${postalCode.slice(1)}` } }, invalid, "province"],
      [{ venue: { ...venue, taxpayerDomicile: "Mayor 1" } }, invalid, "taxpayerDomicile"],
      [{ email: { ...EMAIL, port: 0 } }, "email.settings_invalid", "port"],
    ];
    for (const [details, code, field] of wrong)
      expect(await box.answer(PATH, pressed(owner, { ...DETAILS, ...details }))).toEqual({
        ...{ status: 400, body: refusal(code, { field }) },
      });
    const wrongCertificate = { ...DETAILS, aeatCert: { pfxBase64: "bm8=", passphrase: "no" } };
    expect((await box.answer(PATH, pressed(owner, wrongCertificate))).status).toBe(400);
    expect((await read(waiter)).status).toBe(403);
    const page = refusal("node.operation_page_required");
    const elsewhere = { cookie: owner, "Sec-Fetch-Site": "cross-site" };
    expect(await box.answer(PATH, { headers: elsewhere })).toEqual({ status: 403, body: page });
    for (const asked of [pressed(owner), { headers: { cookie: owner } }]) {
      const plain = await app.request(`http://box.test${PATH}`, asked);
      expect({ status: plain.status, body: await plain.json() }).toEqual({
        ...{ status: 403, body: page },
      });
    }
    expect(await read(owner)).toEqual(IDLE);
    expect(await taken()).toBe(404);
  });
});

it("gives what a run was refused for, and may be pressed again", LONG, async () => {
  const fixed = { ...box.env, WAITRON_NODE_ID: box.nodeId };
  await served(async () => {
    for (let press = 0; press < 2; press++) {
      expect((await box.answer(PATH, pressed(owner))).status).toBe(202);
      expect(await ended(owner, "failed")).toEqual({
        ...{ status: "failed", shutdown: { phase: "idle" } },
        ...refusal("go_live.refused", { reason: "environment_fixed" }),
      });
    }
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
    expect((await box.answer(PATH, pressed(owner))).status).toBe(202);
    expect(await ended(owner, "failed")).toEqual({
      ...{ status: "failed", shutdown: { phase: "idle" } },
      ...refusal("box_host.busy"),
    });
    held.keep!.save = () => Promise.reject(cause("EACCES"));
    held.keep!.clear = () => Promise.reject(cause("EROFS"));
    expect((await box.answer(PATH, pressed(owner))).status).toBe(202);
    expect(await ended(owner, "failed")).toEqual({
      ...{ status: "failed", shutdown: { phase: "paused", errorCode: "unknown" } },
      ...refusal("server.internal"),
    });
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
  await served(async (app, close) => {
    expect((await box.answer(PATH, pressed(owner))).status).toBe(202);
    await vi.waitFor(
      () => expect(existsSync(join(box.stateDir, "scratch/go-live/venue/venue.db"))).toBe(true),
      20_000,
    );
    const closed = close();
    const encrypted = { incoming: { socket: new TLSSocket(new Socket()) } };
    const again = await app.request(`https://box.test${PATH}`, pressed(owner), encrypted);
    expect(await again.json()).toEqual(refusal("box.shutdown_in_progress"));
    expect(again.status).toBe(409);
    await closed;
  });
  expect(existsSync(join(box.stateDir, "scratch/go-live"))).toBe(false);
});

const PACK = `${PATH}/pack`;
const noPack = { status: 409, body: refusal("go_live.refused", { reason: "no_pack" }) };
const packFor = (cookie: string) => box.answer(PACK, { headers: { cookie } });
const received = (cookie: string) =>
  box.fetched(`${PACK}/received`, { method: "POST", headers: { cookie } }, async (got) => ({
    ...{ status: got.status, body: got.status === 204 ? null : ((await got.json()) as unknown) },
  }));
const CONFIRMED = { status: 204, body: null };
const saved = async () => {
  expect((await box.answer(PATH, pressed(owner))).status).toBe(202);
  await ended(owner, "saved");
};
const restarted = () => vi.waitFor(() => expect(restarts).not.toEqual([]), 10_000);

/** Starts the box as its restart does, and gives the codes of live's alerts. */
async function liveAlerts(): Promise<string[]> {
  let codes: string[] = [];
  await box.entry({
    startServer: async (merged, base, stop) => {
      const server = await startServer(merged, base, { boxHost: synchronisedBoxHost(), ...stop });
      const asked = { headers: { cookie: owner } };
      const answer = await box.read("/management-api/alerts", asked).finally(() => server.close());
      codes = (answer as { alerts: { code: string }[] }).alerts.map(({ code }) => code);
      return server;
    },
  });
  expect(await readGoLiveSwap(box.stateDir)).toMatchObject({ to: "live", opened: true });
  return codes;
}
const NOT_RECEIVED = "backup.recovery_pack_not_received";

it("gives the pack to who pressed, and restarts as live once they have it", LONG, async () => {
  const secrets = [EMAIL.password, venue.admin.password, owner.split("=")[1]!];
  const written = await served(async () => {
    expect([await packFor(owner), await received(owner)]).toEqual([noPack, noPack]);
    await saved();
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
    // Practice stays stopped for everything but the confirmation.
    expect(await taken()).toBe(503);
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
    await saved();
    await vi.waitFor(
      async () => {
        expect((await packFor(owner)).status).toBe(200);
        expect(restarts).not.toEqual([]);
      },
      { timeout: 10_000, interval: 200 },
    );
  });
  expect(restarts).toEqual([{ note: true, answered: false }]);
  expect(await liveAlerts()).toContain(NOT_RECEIVED);
});

it("restarts when the note cannot be removed, and says so in the log", LONG, async () => {
  const folder = join(box.stateDir, GO_LIVE_DIR);
  const written = await served(async () => {
    await saved();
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
