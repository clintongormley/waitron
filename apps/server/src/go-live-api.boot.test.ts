// The routes that start Go live, on the real server. The tax agency is `testing/go-live-agency.ts`.
import { cpSync, existsSync } from "node:fs";
import { chmod, readFile, readdir, rm } from "node:fs/promises";
import { join } from "node:path";
import type { Hono } from "hono";
import { beforeEach, expect, it, vi } from "vitest";
import {
  dashboardSessions,
  openVenueDatabase,
  persons,
  withTransaction,
  type Database,
} from "@waitron/db";
import { startManagementSession } from "@waitron/identity";
import { readGoLiveSwap } from "@waitron/provisioning";
import { readRecoveryPackPdf } from "@waitron/recovery-pack/src/read-pack-pdf.js";
import { MANAGEMENT_COOKIE } from "@waitron/server-kit";
import { AppError } from "@waitron/shared";
import { GO_LIVE_DIR, GO_LIVE_PACK_NOTE_FILE } from "@waitron/store";
import { request as venue } from "../test/first-fiscal.js";
import { startServer } from "./boot.js";
import type { createServerGoLive } from "./go-live-boot.js";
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
type ServerGoLive = ReturnType<typeof createServerGoLive>;
/** What a test puts in place of the wait for a name and of the save, and what the server made. */
const held = vi.hoisted(() => ({
  wait: undefined as ((ms: number) => Promise<void>) | undefined,
  keep: undefined as GoLiveKeep | undefined,
  made: undefined as ServerGoLive | undefined,
  packWaitMs: undefined as number | undefined,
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
  const createServerGoLive: typeof real = (deps) =>
    (held.made = real({ ...deps, packWaitMs: held.packWaitMs }));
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
/** At each restart the server asks for, whether the note of a pack nobody received is there. */
const noteAtRestart: boolean[] = [];
const noteThere = () => existsSync(join(box.stateDir, GO_LIVE_PACK_NOTE_FILE));
beforeEach(async () => {
  Object.assign(held, {
    wait: async (ms: number) => clock.advance(ms),
    keep: undefined,
    packWaitMs: undefined,
  });
  noteAtRestart.length = 0;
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
async function served(during: (app: Hono) => Promise<void>, base = box.env): Promise<string> {
  const written: string[] = [];
  const out = vi.spyOn(process.stdout, "write").mockImplementation((line) => {
    written.push(String(line));
    return true;
  });
  let app!: Hono;
  const server = await startServer(await box.boxEnv(), base, {
    ...{ boxHost: synchronisedBoxHost(), testClock: clock },
    observeApp: (made) => (app = made),
    restart: () => noteAtRestart.push(noteThere()),
  });
  try {
    await during(app);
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
  const written = await served(async () => {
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
  const { live, sessionId } = held.made!.saved()!;
  expect(await readGoLiveSwap(box.stateDir)).toMatchObject({ to: "live", liveNodeId: live.nodeId });
  const { masterKey, recoveryPackPdf } = live.pack!;
  const secrets = [masterKey, recoveryPackPdf ?? masterKey, EMAIL.password, venue.admin.password];
  for (const secret of [...secrets, ...Object.values(CERTIFICATE), owner.split("=")[1]!])
    expect(written.includes(secret), secret.slice(0, 12)).toBe(false);
  expect(written).toContain("go_live.saved");

  const started = async (folder: string) => {
    const { venue: db, close } = await openVenueDatabase(join(box.stateDir, folder));
    const lines = rowsIn(db, "activity_log").filter(({ kind }) => kind === "venue.live_started");
    const sessions = await db.select({ id: dashboardSessions.id }).from(dashboardSessions);
    await close();
    return { lines, sessions };
  };
  const inLive = await started("go-live/live/venue");
  expect(inLive.lines).toMatchObject([{ person_id: personId, subject_id: live.nodeId }]);
  expect(inLive.sessions).toEqual([{ id: sessionId }]);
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

it("says that practice stays stopped when undoing a failed save fails", LONG, async () => {
  held.keep = {
    save: () => Promise.reject(new AppError("box_host.busy", {})),
    clear: () => Promise.reject(new Error("the disk")),
  };
  await served(async () => {
    expect((await box.answer(PATH, pressed(owner))).status).toBe(202);
    expect(await ended(owner, "failed")).toEqual({
      ...{ status: "failed", shutdown: { phase: "paused", errorCode: "box_host.busy" } },
      ...refusal("box_host.busy"),
    });
    expect(await taken()).toBe(503);
  });
});

it("ends a run cleanly when the server closes, and practice starts again", LONG, async () => {
  held.wait = undefined;
  await served(async () => {
    expect((await box.answer(PATH, pressed(owner))).status).toBe(202);
    await vi.waitFor(
      () => expect(existsSync(join(box.stateDir, "scratch/go-live/venue/venue.db"))).toBe(true),
      20_000,
    );
  });
  expect(held.made!.saved()).toBeUndefined();
  expect(existsSync(join(box.stateDir, "scratch/go-live"))).toBe(false);
  expect(existsSync(join(box.stateDir, "go-live"))).toBe(false);
  expect(await box.started()).toBe(200);
});

const PACK = `${PATH}/pack`;
const noPack = { status: 409, body: refusal("go_live.refused", { reason: "no_pack" }) };
const packFor = (cookie: string) => box.answer(PACK, { headers: { cookie } });
const saved = async () => {
  expect((await box.answer(PATH, pressed(owner))).status).toBe(202);
  await ended(owner, "saved");
};
const restarted = () => vi.waitFor(() => expect(noteAtRestart).not.toEqual([]), 10_000);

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

it("hands the pack out once, to who pressed, and then restarts as live", LONG, async () => {
  let masterKey = "";
  const written = await served(async () => {
    expect(await packFor(owner)).toEqual(noPack);
    await saved();
    expect(await taken()).toBe(503);
    expect(await packFor(byCode)).toEqual(noPack);
    expect((await packFor(waiter)).status).toBe(403);
    const head = { method: "HEAD", headers: { cookie: owner } };
    expect(await box.ask(PACK, head)).toBe(405);
    expect([noteAtRestart, noteThere()]).toEqual([[], true]);

    const { pack } = held.made!.saved()!.live;
    const got = await box.fetched(PACK, { headers: { cookie: owner } }, async (answer) => ({
      ...{ status: answer.status, cache: answer.headers.get("cache-control") },
      body: (await answer.json()) as { masterKey: string; recoveryPackPdf: string },
    }));
    expect(got).toEqual({ status: 200, cache: "no-store", body: pack });
    masterKey = got.body.masterKey;
    const pdf = Buffer.from(got.body.recoveryPackPdf, "base64");
    expect(await readRecoveryPackPdf(pdf)).toMatchObject({ masterKey });
    await restarted();
    expect(await packFor(owner)).toEqual(noPack);
  });
  expect(noteAtRestart).toEqual([false]);
  expect(written.includes(masterKey)).toBe(false);
  expect(await liveAlerts()).not.toContain(NOT_RECEIVED);
  expect(await box.sale()).toMatchObject({ fiscalRecords: 1 });
});

it.each(["nobody asks", "the download breaks off", "the download stalls"])(
  "restarts by itself when %s, and live says that nobody has the pack",
  LONG,
  async (how) => {
    if (how !== "the download breaks off") held.packWaitMs = 2_000;
    await served(async () => {
      await saved();
      if (how !== "nobody asks") {
        // More than the connection holds, so the answer cannot go out until it is read.
        Object.assign(held.made!.saved()!.live.pack!, { recoveryPackPdf: "A".repeat(3e7) });
        await box.fetched(PACK, { headers: { cookie: owner } }, async (answer) => {
          expect(answer.status).toBe(200);
          expect(await packFor(owner)).toEqual(noPack);
          expect(noteAtRestart).toEqual([]);
          if (how === "the download stalls") await restarted();
          await answer.body!.cancel();
        });
      }
      await restarted();
    });
    expect(noteAtRestart).toEqual([true]);
    expect(await liveAlerts()).toContain(NOT_RECEIVED);
  },
);

it("restarts when the note cannot be removed, and says so in the log", LONG, async () => {
  const folder = join(box.stateDir, GO_LIVE_DIR);
  const written = await served(async () => {
    await saved();
    await chmod(folder, 0o500);
    try {
      expect((await packFor(owner)).status).toBe(200);
      await restarted();
    } finally {
      await chmod(folder, 0o700);
    }
  });
  expect(noteAtRestart).toEqual([true]);
  expect(written).toMatch(/"errorCode":"EACCES".*"go_live.pack_note_kept"/);
});
