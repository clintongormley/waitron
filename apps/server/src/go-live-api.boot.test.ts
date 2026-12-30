// The routes that start Go live, on the real server. The tax agency is `testing/go-live-agency.ts`.
import { sealAeatSecret } from "@waitron/fiscal-verifactu";
import { randomUUID } from "node:crypto";
import { cpSync, existsSync } from "node:fs";
import * as fs from "node:fs/promises";
import { readFile, readdir, rm, writeFile } from "node:fs/promises";
import { Socket } from "node:net";
import { join } from "node:path";
import { TLSSocket } from "node:tls";
import { eq } from "drizzle-orm";
import type { Hono } from "hono";
import {
  deleteCredential,
  loadKeyRing,
  putCredential,
  tryGetCredential,
} from "@waitron/credentials";
import { beforeEach, expect, it, onTestFinished, vi } from "vitest";
import {
  dashboardSessions,
  dayCutoverChanges,
  incidents,
  invoiceSeries,
  openVenueDatabase,
  persons,
  stampDeployment,
  taxpayer,
  withFoldedPersonChanges,
  withTransaction,
  type Database,
} from "@waitron/db";
import { seedWorkingOrder } from "@waitron/db/testing/seed.js";
import { resolveManagementSession, startManagementSession } from "@waitron/identity";
import { filedInvoiceOf } from "@waitron/fiscal-verifactu/test/invoice-records.js";
import { makeAuthority } from "@waitron/fiscal-verifactu/test/certificate-fixtures.js";
import { payments } from "@waitron/payments";
import { readGoLiveSwap, setPreparationTaxId } from "@waitron/provisioning";
import { seedPersons } from "@waitron/identity/test/person-rows.js";
import { MANAGEMENT_COOKIE } from "@waitron/server-kit";
import { AppError, PERSON_HEADER, VENUE_MODE_HEADER, seriesCodesFor } from "@waitron/shared";
import { GO_LIVE_DIR, SAFE_MODE_FILE, SETUP_CLOCK_STEP_FILE } from "@waitron/store";
import { request as venue } from "../test/first-fiscal.js";
import { startServer } from "./boot.js";
import { writeCloudConnection } from "./cloud-client.js";
import { NO_CLOUD, type GoLiveDeps, type GoLiveKeep } from "./go-live.js";
import { aeatNetwork, firstCertificate, standInForAeat } from "./testing/aeat-stand-in.js";
import { connectedStart } from "./testing/connected-start.js";
import { deviceCookieForTest } from "./testing/enrol.js";
import { setFreshManagementSignIn } from "./testing/fresh-management-sign-in.js";
import { sell } from "./testing/go-live.js";
import * as box from "./testing/go-live-box.js";
import { CERTIFICATE, agency, saveCertificate } from "./testing/go-live-agency.js";
import { createHourTestClock } from "./testing/hour-test-clock.js";
import { fixturePinHash } from "./testing/known-secret-hashes.js";
import { rowsIn } from "./testing/missing-ids.js";
import { sessionHolding } from "./testing/session-holding.js";
import { clockServiceAnswer, synchronisedBoxHost } from "./testing/synchronised-box-host.js";

vi.mock("@waitron/composition", async (original) =>
  (await import("./testing/go-live-agency.js")).withAgency(await original()),
);
vi.mock("undici", async (original) =>
  (await import("./testing/aeat-stand-in.js")).undiciWithoutNetwork(original),
);
vi.mock("@waitron/fiscal-verifactu/src/hour-release.js", () => ({
  readHourRelease: () => ({ instantMs: Date.parse("2026-10-15T00:00:00Z") }),
}));
/** What a test puts in place of the wait for a name and of the save, and what it holds each question
 * about the time service with. `looks` counts the reads of practice's details, and `asks` names each
 * outside service asked and each folder moved to try the disk. `survey` holds the count of what can
 * be freed, and `unreadable` makes each read of the certificate fail. `cloud` stands in for the
 * box's own connection. `venue` is the running server's own database handle, so a
 * test's write through it queues with the server's. */
const held = vi.hoisted(() => ({
  wait: undefined as ((ms: number) => Promise<void>) | undefined,
  timeAsked: undefined as (() => Promise<void>) | undefined,
  keep: undefined as GoLiveKeep | undefined,
  beforeSave: undefined as (() => Promise<void>) | undefined,
  offline: false,
  onBox: false,
  bootId: "boot" as string | null,
  beforeWrite: undefined as (() => void) | undefined,
  setting: undefined as (() => Promise<void>) | undefined,
  step: 0,
  reachable: undefined as string | undefined,
  looks: 0,
  asks: [] as string[],
  survey: undefined as Promise<void> | undefined,
  unreadable: false,
  cloud: undefined as GoLiveDeps["cloud"] | undefined,
  venue: undefined as Database | undefined,
}));
vi.mock("node:net", async (original) => {
  const net = await original<typeof import("node:net")>();
  return {
    ...net,
    createConnection(options: import("node:net").NetConnectOpts) {
      if (typeof options === "object" && "port" in options && options.port === 443) {
        const socket = new net.Socket();
        if (held.reachable !== "silent")
          queueMicrotask(() =>
            socket.emit(options.host === (held.reachable ?? "github.com") ? "connect" : "error"),
          );
        return socket;
      }
      return net.createConnection(options);
    },
  };
});
vi.mock("./go-live-refusals.js", async (original) => {
  const real = await original<typeof import("./go-live-refusals.js")>();
  const readDetails: typeof real.readDetails = (deps) => {
    held.looks += 1;
    return real.readDetails(deps);
  };
  const assertDetailsUnchanged: typeof real.assertDetailsUnchanged = async (...args) => {
    await real.assertDetailsUnchanged(...args);
    held.beforeWrite?.();
  };
  return { ...real, readDetails, assertDetailsUnchanged };
});
vi.mock("./go-live.js", async (original) => {
  const { createGoLive: real, NO_CLOUD } = await original<typeof import("./go-live.js")>();
  const createGoLive: typeof real = (deps) => {
    const timeServiceSynchronised = async () => {
      await held.timeAsked?.();
      return deps.timeServiceSynchronised();
    };
    return real({ ...deps, wait: held.wait, timeServiceSynchronised });
  };
  return { createGoLive, NO_CLOUD };
});
vi.mock("./go-live-keep.js", async (original) => {
  const { createGoLiveKeep: real } = await original<typeof import("./go-live-keep.js")>();
  const createGoLiveKeep: typeof real = (...asked) => {
    const keep = real(...asked);
    const save: GoLiveKeep["save"] = async (built) => (await held.beforeSave?.(), keep.save(built));
    return held.keep ?? { ...keep, save };
  };
  return { createGoLiveKeep };
});
vi.mock("./clock-correction.js", async (original) => {
  const actual = await original<typeof import("./clock-correction.js")>();
  const clockCorrection: typeof actual.clockCorrection = (deps) =>
    actual.clockCorrection({
      ...deps,
      wall: () => clock.wall(),
      monotonic: () => clock.monotonic(),
      boot: { readBoot: () => ({ id: held.bootId, ms: clock.monotonic() }) },
      clock: { now: () => ({ ...deps.clock.now(), instant: new Date(clock.wall()) }) },
    });
  return { ...actual, clockCorrection };
});
vi.mock("./go-live-boot.js", async (original) => {
  const { createServerGoLive: real } = await original<typeof import("./go-live-boot.js")>();
  const createServerGoLive: typeof real = (deps) =>
    real({
      ...deps,
      practice: ((held.venue = deps.practice.venue), deps.practice),
      readBoot: () => ({ id: held.bootId, ms: clock.monotonic() - held.step }),
      timeServiceSynchronised: async () => (
        held.asks.push("time"),
        held.offline || held.reachable !== undefined ? false : deps.timeServiceSynchronised()
      ),
      moveIo: { ...fs, rename: (from, to) => (held.asks.push("move"), fs.rename(from, to)) },
      leftovers: async () => (await held.survey, deps.leftovers()),
      certificate: {
        ...deps.certificate!,
        async read(...asked) {
          if (held.unreadable) throw new Error("unreadable");
          return deps.certificate!.read(...asked);
        },
      },
      cloud: {
        sameTaxId: (...asked) => (held.cloud ?? deps.cloud ?? NO_CLOUD).sameTaxId(...asked),
        startGoLive: (...asked) => (held.cloud ?? deps.cloud ?? NO_CLOUD).startGoLive(...asked),
        async status(purpose, signal) {
          held.asks.push(signal ? `${purpose} with signal` : (purpose ?? "cloud"));
          return (held.cloud ?? deps.cloud ?? NO_CLOUD).status(purpose, signal);
        },
      },
    });
  return { createServerGoLive };
});

const LONG = { timeout: 120_000 };
const PATH = "/api/box/go-live";
const EMAIL = {
  ...{ server: "smtp.example.test", port: 465, encryption: "tls" },
  ...{ user: "till", password: "mail-SECRET-word", from: "owner@example.test" },
};
const SHOWN = { legalName: venue.legalName, taxId: venue.taxId };
const DETAILS = { shown: SHOWN, email: EMAIL, letters: "" };
const IDLE = { status: 200, body: { status: "idle", shutdown: { phase: "idle" } } };
const refusal = (code: string, params: object = {}) => ({ error: { code, params } });
const refused = (status: number, code: string, of = {}) => ({ status, body: refusal(code, of) });
/** The press was made with practice's details. */
const failed = (shutdown: object, error: object) => ({
  ...{ status: "failed", shutdown, ...error },
  pressed: { ...SHOWN, certificateRevision: expect.stringMatching(/^[0-9a-f]{16}$/) },
});
const refusedPage = (reason: string) => ({
  refusal: { code: "go_live.refused", params: { reason } },
});
const running = refused(409, "go_live.refused", { reason: "running" });
const JSON_TYPE = { "Content-Type": "application/json" };
const pressed = (cookie: string, details: object = DETAILS): RequestInit => ({
  ...{ method: "POST", body: JSON.stringify(details) },
  headers: { cookie, ...JSON_TYPE },
});
const read = (cookie: string) => box.answer(PATH, { headers: { cookie } });
const page = (cookie: string) => box.answer(`${PATH}/page`, { headers: { cookie } });
const pageSays = (body: object) => ({ status: 200, body });
/** What every open Dashboard asks for its bar. */
const bar = async (cookie: string) =>
  (await box.answer("/management-api/disk-stop", { headers: { cookie } })).body;
/** Whether the box still takes what a till sends: 404 for this path, and 503 once it has stopped. */
const taken = () => box.ask("/api/none", { method: "POST" });

const signIn = (db: Database, personId: string, proof: "password" | "recovery-code") =>
  withTransaction(db, async (tx) => {
    const { token } = await startManagementSession(tx, { personId, method: "password", proof });
    return `${MANAGEMENT_COOKIE}=${token}`;
  });

let clock: ReturnType<typeof createHourTestClock>;
let [personId, owner, byCode, waiter, old, unproved] = ["", "", "", "", "", ""];
const restart = vi.fn();
beforeEach(async () => {
  Object.assign(held, { beforeWrite: undefined, timeAsked: undefined, keep: undefined });
  held.beforeSave = undefined;
  agency.accepts = true;
  Object.assign(held, { survey: undefined, unreadable: false, cloud: undefined });
  Object.assign(held, { offline: false, onBox: false, bootId: "boot", step: 0 });
  held.reachable = undefined;
  held.wait = async (ms) => clock.advance(ms);
  restart.mockClear();
  clock = createHourTestClock(Math.floor(Date.now() / 60_000) * 60_000);
  await rm(box.stateDir, { recursive: true, force: true });
  cpSync(join(box.root, "practice"), box.stateDir, { recursive: true });
  const practice = await box.openBox();
  personId = (await practice.venue.select().from(persons))[0]!.id;
  owner = await signIn(practice.venue, personId, "password");
  waiter = (await sessionHolding(practice.venue, ["system.manage"])).cookie;
  const past = new Date(Date.now() - 15 * 60_000).toISOString();
  await practice.venue.update(dashboardSessions).set({ provedAt: past });
  [old, owner] = [owner, await signIn(practice.venue, personId, "password")];
  byCode = await signIn(practice.venue, personId, "recovery-code");
  unproved = await signIn(practice.venue, personId, "password");
  await setFreshManagementSignIn(practice.venue, owner);
  await setFreshManagementSignIn(practice.venue, byCode, true, "recovery-code");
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
  let adjustment = 0;
  const wall = clock.wall;
  clock.wall = () => wall() + adjustment;
  const boxHost = synchronisedBoxHost();
  boxHost.clockStatus = async () => clockServiceAnswer(!held.offline);
  boxHost.setClock = async ({ targetMs }) => {
    const beforeMs = clock.wall();
    await held.setting?.();
    adjustment += targetMs - beforeMs;
    return { available: true, beforeMs, afterMs: clock.wall() };
  };
  const server = await startServer(await box.boxEnv(), base, {
    boxHost,
    testClock: clock,
    requestFromBox: () => held.onBox,
    observeApp: (made) => (app = made),
    restart,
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

it(
  "offers time confirmation if either internet service answers, and Network otherwise",
  LONG,
  async () => {
    await served(async () => {
      held.reachable = "silent";
      expect(await page(owner)).toEqual(pageSays(refusedPage("no_internet")));
      held.reachable = "neither";
      expect(await page(owner)).toEqual(pageSays(refusedPage("no_internet")));
      for (const host of ["prewww1.aeat.es", "github.com"]) {
        held.reachable = host;
        expect(await page(owner)).toEqual(pageSays(refusedPage("time_not_synchronised")));
      }
    });
  },
);

it("makes the live restaurant after one press, and answers the press first", LONG, async () => {
  let release!: () => void;
  const waits = new Promise<void>((done) => (release = done));
  const waiting = new Promise<void>((begun) => {
    held.wait = (ms) => (begun(), waits.then(() => clock.advance(ms)));
  });
  await served(async () => {
    expect(await read(owner)).toEqual(IDLE);
    expect(await bar(waiter)).toEqual({ stopped: false });
    const issued = await clockPost(owner, "challenge");
    expect(issued.status).toBe(200);
    const { challengeId } = issued.body as { challengeId: string };
    const setClock = vi.fn(async () => {});
    const both = await Promise.all([1, 2].map(() => box.answer(PATH, pressed(owner))));
    expect(both.sort((a, b) => a.status - b.status)).toEqual([
      { status: 202, body: { status: "running", step: "checking", shutdown: { phase: "idle" } } },
      running,
    ]);
    expect(await taken()).toBe(404);
    await waiting; // The run's own questions are over.
    const { looks } = held;
    const again = await box.answer(PATH, pressed(owner));
    const looked = held.looks - looks;
    const { length } = held.asks;
    const challenge = await clockPost(owner, "challenge");
    held.setting = setClock;
    held.offline = true;
    const set = await clockPost(owner, "set", {
      challengeId,
      instantMs: clock.wall() + 45_000,
      confirmed: true,
    });
    held.setting = undefined;
    held.offline = false;
    const pages = [await page(owner), await page(waiter)];
    const followed = await read(waiter);
    const bars = [await bar(waiter)];
    const asked = held.asks.slice(length);
    const firstLook = held.asks.slice(0, length);
    release(); // Before the checks: the server cannot close while a run is held.
    expect(set).toEqual(running);
    expect(setClock).not.toHaveBeenCalled();
    expect(challenge).toEqual(running);
    expect(again).toEqual(running);
    expect(looks).toBeGreaterThan(0);
    expect(looked).toBe(0);
    expect(asked).toEqual([]);
    expect(await ended("saved")).toEqual({
      status: "saved",
      shutdown: { phase: "ready", goLive: true },
    });
    for (const checks of [firstLook, held.asks.slice(length)])
      expect(checks).toEqual(expect.arrayContaining(["move", "go-live with signal"]));
    expect(await taken()).toBe(503);
    pages.push(await page(owner), await page(waiter));
    expect(pages).toEqual(Array(4).fill(pageSays({ running: true })));
    expect(followed).toMatchObject(pageSays({ status: "running", step: "saving" }));
    bars.push(await bar(waiter));
    expect(bars).toEqual(Array(2).fill({ stopped: false, goingLive: true }));
  });
  const swap = await readGoLiveSwap(box.stateDir);
  expect(swap).toMatchObject({ to: "live" });

  const started = async (folder: string) => {
    const { venue: db, close } = await openVenueDatabase(join(box.stateDir, folder));
    const lines = rowsIn(db, "activity_log").filter(({ kind }) => kind === "venue.live_started");
    const sessions = await db.select({ id: dashboardSessions.id }).from(dashboardSessions);
    const token = owner.split("=")[1]!;
    const { sessionRowId } = await resolveManagementSession(db, token, { touch: false });
    const toDo = rowsIn(db, "settings").filter(({ module }) => module === "still_to_do");
    await close();
    return { lines, sessions, sessionRowId, toDo };
  };
  const inLive = await started("go-live/live/venue");
  expect(inLive.lines).toMatchObject([{ person_id: personId, subject_id: swap!.liveNodeId }]);
  expect(inLive.sessions).toEqual([{ id: inLive.sessionRowId }]);
  expect(inLive.toDo).toEqual([]); // Practice had no Stripe.
  expect((await started("venue")).lines).toEqual([]);
});

it("only a box manager can ask for venues sharing the saved tax ID", LONG, async () => {
  const matches = [{ name: "Bar A", letters: "B2" }];
  const sameTaxId = vi.fn(async () => matches);
  held.cloud = { ...NO_CLOUD, sameTaxId };
  await served(async () => {
    const ask = (cookie: string) =>
      box.answer(`${PATH}/same-tax-id?taxId=other`, { headers: { cookie } });
    expect(await ask(waiter)).toEqual(
      refused(403, "authorization.not_permitted", { permission: "node.manage" }),
    );
    expect(sameTaxId).not.toHaveBeenCalled();
    expect(await ask(owner)).toEqual(pageSays(matches));
    expect(sameTaxId).toHaveBeenCalledExactlyOnceWith(venue.taxId);
  });
});

it(
  "refuses a duplicate prefix or a second venue without one while practice still sells",
  LONG,
  async () => {
    const cloud = await connectedStart();
    const live = await cloud.start();
    cloud.restoreFetch();
    const startGoLive = vi.fn(async () => live);
    let duringLookup: number | undefined;
    const sameTaxId = vi.fn(async () => {
      duringLookup = await taken();
      return [
        { name: "Bar A", letters: "B2" },
        { name: null, letters: "" },
      ];
    });
    held.cloud = { startGoLive, status: cloud.client.status, sameTaxId };
    await served(async () => {
      const staff = () => held.venue!.select().from(persons);
      const before = await staff();
      expect(before.length).toBeGreaterThan(0);
      for (const [letters, name] of [
        ["B2", "Bar A"],
        ["", null],
      ] as const) {
        expect((await box.answer(PATH, pressed(owner, { ...DETAILS, letters }))).status).toBe(202);
        const result = await ended("failed");
        expect(duringLookup).toBe(404);
        expect(startGoLive).not.toHaveBeenCalled();
        expect(result).toEqual(
          failed(
            { phase: "idle" },
            refusal("go_live.refused", { reason: "letters_taken", name, letters }),
          ),
        );
        expect(sameTaxId).toHaveBeenLastCalledWith(venue.taxId, letters, expect.any(AbortSignal));
        expect(await staff()).toEqual(before);
        expect(await taken()).toBe(404);
      }
    });
  },
);

it(
  "a connected box goes live once Cloud agrees, and Preparation sells on while Cloud does not answer",
  LONG,
  async () => {
    const cloud = await connectedStart();
    const cloudReply = vi.mocked(fetch).getMockImplementation()!;
    cloud.restoreFetch();
    let answering = false;
    let asked = 0;
    const real = globalThis.fetch;
    const spy = vi.spyOn(globalThis, "fetch").mockImplementation((url, init) => {
      if (new URL(String(url)).origin !== cloud.options.origin) return real(url, init);
      asked += 1;
      return answering ? cloudReply(url, init) : Promise.reject(new Error("no answer"));
    });
    onTestFinished(() => spy.mockRestore());
    await writeCloudConnection(box.stateDir, cloud.practice);
    const connection = async (folder = "") =>
      JSON.parse(await readFile(join(box.stateDir, folder, "cloud/connection.json"), "utf8"));
    held.cloud = {
      status: cloud.client.status,
      sameTaxId: async () => (answering ? [{ name: "Bar A", letters: "A1" }] : undefined),
      // The stand-in for Cloud has no HTTPS address, which live's settings require.
      startGoLive: async (...sent) => ({
        ...(await cloud.client.startGoLive(...sent)),
        origin: "https://cloud.example.test",
      }),
    };
    await served(async () => {
      expect(await page(owner)).toMatchObject(pageSays(SHOWN));
      expect(asked).toBe(0);
      const unanswered = refusal("cloud.unavailable");
      expect(await press("failed")).toEqual(failed({ phase: "idle" }, unanswered));
      expect(asked).toBe(1);
      expect(await taken()).toBe(404);
      expect(await readGoLiveSwap(box.stateDir)).toBeNull();
      answering = true;
      await press("saved");
      expect(await taken()).toBe(503);
    });
    const { liveNodeId } = (await readGoLiveSwap(box.stateDir))!;
    const signed = await connection("go-live/live");
    expect(signed).toMatchObject({
      environment: "production",
      goLive: {
        ...{ nodeId: liveNodeId, confirmedBy: personId },
        sourceInstallationId: cloud.registration.installationId,
      },
    });
    expect(signed.publicKey).not.toBe(cloud.practice.publicKey);
    expect(await connection()).toEqual(cloud.practice);
    await box.entry({
      startServer: async (merged, base, stop) => {
        const server = await startServer(merged, base, { boxHost: synchronisedBoxHost(), ...stop });
        expect(await box.ask().finally(() => server.close())).toBe(200);
        return server;
      },
    });
    expect(await readGoLiveSwap(box.stateDir)).toMatchObject({ to: "live", opened: true });
    expect(await connection()).toEqual(signed);
  },
);

it("says how far a run is when asked, and nothing of a wait", LONG, async () => {
  const gate = () => {
    let open!: () => void;
    const opened = new Promise<void>((resolve) => (open = resolve));
    return { opened, open };
  };
  const [waited, compared, saves] = [gate(), gate(), gate()];
  let asked = 0;
  held.wait = async (ms) => {
    asked = ms;
    await waited.opened;
    held.timeAsked = () => compared.opened;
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
      const waiting = running({ step: "saving" });
      expect(await read(owner)).toEqual(waiting);
      clock.advance(asked + 30_000);
      waited.open();
      await vi.waitFor(() => expect(held.timeAsked).toBeDefined());
      expect(await read(owner)).toEqual(waiting);
      compared.open();
      const saving = running({ step: "saving" }, { phase: "checking", goLive: true });
      await vi.waitFor(async () => expect(await read(owner)).toEqual(saving), 30_000);
      expect(await read(waiter)).toEqual(saving);
    } finally {
      waited.open();
      compared.open();
      saves.open();
    }
    await ended("failed");
    const again = { ...running({ step: "checking" }), status: 202 };
    expect(await box.answer(PATH, pressed(owner))).toEqual(again);
  });
});

it("refuses who may not press and a wrong mail server, and practice sells on", LONG, async () => {
  await served(async (app) => {
    const people: [string, object][] = [
      ["", refused(401, "management_session.required")],
      [waiter, refused(403, "authorization.not_permitted", { permission: "node.manage" })],
      [unproved, refused(403, "management_session.proof_required")],
      [byCode, refused(403, "management_session.proof_required")],
      [old, refused(403, "management_session.proof_required")],
    ];
    for (const [cookie, answer] of people)
      expect(await box.answer(PATH, pressed(cookie))).toEqual(answer);
    const wrongEmail = { ...DETAILS, email: { ...EMAIL, port: 0 } };
    expect(await box.answer(PATH, pressed(owner, wrongEmail))).toEqual(
      refused(400, "email.settings_invalid", { field: "port" }),
    );
    const changed = refused(409, "go_live.refused", { reason: "details_changed", field: null });
    const wrongShown: [unknown, object][] = [
      [undefined, refused(400, "setup.request_invalid", { field: "shown" })],
      [{ taxId: venue.taxId }, refused(400, "setup.request_invalid", { field: "legalName" })],
      [{ legalName: "Roble SL", taxId: "B12345674" }, changed],
    ];
    for (const [shown, answer] of wrongShown)
      expect(await box.answer(PATH, pressed(owner, { ...DETAILS, shown }))).toEqual(answer);
    expect((await read(waiter)).status).toBe(403);
    expect((await page(waiter)).status).toBe(403);
    const notHere = refused(403, "node.operation_page_required");
    const elsewhere = { cookie: owner, "Sec-Fetch-Site": "cross-site" };
    expect(await box.answer(PATH, { headers: elsewhere })).toEqual(notHere);
    const get = { headers: { cookie: owner } };
    for (const [path, asked] of [
      [PATH, pressed(owner)],
      [PATH, get],
      [`${PATH}/page`, get],
    ] as const) {
      const plain = await app.request(`http://box.test${path}`, asked);
      expect({ status: plain.status, body: await plain.json() }).toEqual(notHere);
    }
    expect(await read(owner)).toEqual(IDLE);
    expect(await taken()).toBe(404);
  });
});

it("opens the page with practice's own details, and asks what a press would", LONG, async () => {
  const value = {
    ...{ secretKey: "sk_test_SECRET", webhookSecret: "whsec_SECRET" },
    ...{ successUrl: "https://box.test/ok", cancelUrl: "https://box.test/no" },
  };
  const ring = loadKeyRing(await box.boxEnv());
  const practice = await box.openBox();
  await withTransaction(practice.venue, (tx) =>
    putCredential(tx, ring, { purpose: "payments.stripe", value, personId: null }),
  );
  await practice.close();
  await served(async () => {
    const headers = { cookie: owner };
    const card = (await box.read("/management-api/fiscal-certificate", { headers })) as {
      filing: boolean;
    };
    held.asks = [];
    const got = await box.fetched(`${PATH}/page`, { headers }, async (answer) => ({
      ...{ cache: answer.headers.get("cache-control"), body: (await answer.json()) as object },
    }));
    expect(got).toMatchObject({ cache: "no-store", body: { ...SHOWN, stripe: true, letters: "" } });
    expect(Object.keys(got.body)).toHaveLength(5); // Those four, and the certificate below.
    // The host adds `filing` to the card and, on a practice box, `practice`.
    const { certificate } = got.body as { certificate: object };
    expect(certificate).not.toHaveProperty("practice");
    expect({ ...certificate, filing: card.filing, practice: true }).toEqual(card);
    expect(held.asks).toEqual(["time", "cloud"]);
  });
});

const pressWith = (letters: unknown) => box.answer(PATH, pressed(owner, { ...DETAILS, letters }));

it("a bad prefix is refused before anything is built", LONG, async () => {
  await served(async () => {
    const field = refused(400, "setup.request_invalid", { field: "letters" });
    for (const letters of [undefined, "b2", "B-2", "BAR2000", " ", "\u00d1", 7, null, ["B2"]])
      expect(await pressWith(letters), `${letters}`).toEqual(field);
    expect(await read(owner)).toEqual(IDLE);
    expect(held.asks).not.toContain("move");
    expect(existsSync(join(box.stateDir, "scratch/go-live"))).toBe(false);
  });
});

const codesIn = async (folder: string) => {
  const { venue: db, close } = await openVenueDatabase(join(box.stateDir, folder));
  const codes = rowsIn(db, "invoice_series").map(({ code }) => String(code));
  return close().then(() => codes.map((code) => code.replace(/-[^-]{5}$/, "")).sort());
};

it("after a failed Go live the page gives what was pressed", LONG, async () => {
  const practice = await box.openBox();
  const old = await practice.venue.select().from(invoiceSeries);
  await practice.venue.update(invoiceSeries).set({ retiredAt: new Date(clock.wall()) });
  const ends = { standard: "S", full: "F", corrective: "SR", full_corrective: "FR" };
  for (const { nodeId, purpose } of old)
    await practice.venue
      .insert(invoiceSeries)
      .values({ nodeId, purpose, code: `B2-${ends[purpose as keyof typeof ends]}` });
  await practice.close();
  const own = await codesIn("venue");
  const letters = async () => ((await page(owner)).body as { letters?: string }).letters;
  await served(async () => {
    expect(await letters()).toBe("B2");
    agency.accepts = false;
    for (const sent of ["C3", "", "C3"]) {
      expect((await pressWith(sent)).status).toBe(202);
      await ended("failed");
      expect(await letters()).toBe(sent);
    }
    agency.accepts = true;
    await pressWith(await letters());
    await ended("saved");
  });
  expect(await codesIn("go-live/live/venue")).toEqual(Object.values(seriesCodesFor("C3")).sort());
  expect(await codesIn("venue")).toEqual(own);
});

/** Saves a real file for `taxId` in practice, with no server running. */
async function saveIssued(taxId: string) {
  const { pfx, passphrase } = makeAuthority().issue({ organizationIdentifier: `VATES-${taxId}` });
  const file = { pfxBase64: pfx.toString("base64"), passphrase };
  const practice = await box.openBox();
  await saveCertificate(practice.venue, loadKeyRing(await box.boxEnv()), file);
  await practice.close();
  return file;
}

it("a press that carries another certificate uses the one practice has saved", LONG, async () => {
  const saved = await saveIssued(venue.taxId);
  const ring = loadKeyRing(await box.boxEnv());
  await served(async () => {
    const others = { ...DETAILS, aeatCert: { pfxBase64: "bm8=", passphrase: "no" } };
    expect((await box.answer(PATH, pressed(owner, others))).status).toBe(202);
    await ended("saved");
  });
  const { venue: db, close } = await openVenueDatabase(join(box.stateDir, "go-live/live/venue"));
  const purpose = "fiscal.aeat";
  const inLive = await withTransaction(db, (tx) => tryGetCredential(tx, ring, { purpose }));
  await close();
  expect(inLive!.pfxBase64 === saved.pfxBase64).toBe(true);
});

it("the run refuses another taxpayer's certificate saved in practice", LONG, async () => {
  await saveIssued("B12345674");
  await served(async () => {
    const waits = vi.fn(async () => {});
    held.wait = waits;
    expect(await press("failed")).toMatchObject({
      ...{ status: "failed", shutdown: { phase: "idle" } },
      ...refusal("setup.certificate_refused", {
        ...{ field: "pfxBase64", reason: "other_taxpayer" },
        ...{ certificateTaxId: "B12345674", taxId: venue.taxId },
      }),
    });
    expect(waits).not.toHaveBeenCalled();
  });
});

it("refuses the press while a new start of the day waits", LONG, async () => {
  const practice = await box.openBox();
  const change = { effectiveBusinessDay: "2099-01-01", dayCutover: "05:00:00" };
  await practice.venue.insert(dayCutoverChanges).values(change);
  await practice.close();
  await served(async () => {
    const waiting = refused(409, "go_live.refused", { reason: "business_day_waiting" });
    expect(await box.answer(PATH, pressed(owner, {}))).toEqual(waiting);
    expect(await page(owner)).toEqual(pageSays(refusedPage("business_day_waiting")));
    expect(await read(owner)).toEqual(IDLE);
  });
});

it("refuses the page and the press in safe mode, and makes nothing", LONG, async () => {
  const choice = JSON.stringify({ nodeId: box.nodeId, off: ["cloud"] });
  await writeFile(join(box.stateDir, SAFE_MODE_FILE), choice);
  await served(async () => {
    expect.soft(await page(owner)).toEqual(pageSays(refusedPage("safe_mode")));
    const reason = refusal("go_live.refused", { reason: "safe_mode" });
    expect(await press("failed")).toEqual(failed({ phase: "idle" }, reason));
    expect(existsSync(join(box.stateDir, GO_LIVE_DIR))).toBe(false);
    expect(await taken()).toBe(404);
  });
});

it("refuses the page and the press alike when practice lacks a required detail", LONG, async () => {
  const practice = await box.openBox();
  await practice.venue.update(taxpayer).set({ taxpayerDomicile: null });
  await practice.close();
  await served(async () => {
    const { status, body } = refused(400, "setup.request_invalid", { field: "taxpayerDomicile" });
    expect(await box.answer(PATH, pressed(owner))).toEqual({ status, body });
    expect(await page(owner)).toEqual(pageSays({ refusal: body.error }));
  });
});

it("refuses the press on a Demo box for being one, whatever its details lack", LONG, async () => {
  const practice = await box.openBox();
  await practice.venue.update(taxpayer).set({ taxpayerDomicile: null });
  await stampDeployment(practice.venue, "preproduction", "demo");
  await practice.close();
  const file = join(box.stateDir, "trading.env");
  const settings = await readFile(file, "utf8");
  expect(settings).toMatch(/^WAITRON_ONBOARDING_INTENT=.*prepare/m);
  await writeFile(file, settings.replace(/^(WAITRON_ONBOARDING_INTENT=.*)prepare/m, "$1demo"));
  await served(async () => {
    const notPreparation = refused(409, "go_live.refused", { reason: "not_preparation" });
    expect(await clockPost(owner, "challenge")).toEqual(notPreparation);
    expect(await box.answer(PATH, pressed(owner))).toEqual(notPreparation);
    expect(await page(owner)).toEqual(pageSays(refusedPage("not_preparation")));
    expect(await read(owner)).toEqual(IDLE);
  });
});

it(
  "makes live with practice's details as they are at the press, whatever the press sends",
  LONG,
  async () => {
    const domicile = "Calle Menor 2, 28013 Madrid, Madrid";
    await served(async () => {
      const change = { taxpayerDomicile: domicile, expected: venue.taxpayerDomicile };
      const headers = { cookie: owner, ...JSON_TYPE };
      const put = { method: "PUT", headers, body: JSON.stringify(change) };
      const path = "/management-api/venue-details/registered-address";
      expect(await box.ask(path, put)).toBe(200);
      const other = { legalName: "Roble SL", taxId: "B12345674" };
      const details = {
        ...{ ...other, venue: { ...venue, ...other } },
        shown: SHOWN,
        letters: "",
      };
      expect((await box.answer(PATH, pressed(owner, details))).status).toBe(202);
      await ended("saved");
    });
    const { venue: db, close } = await openVenueDatabase(join(box.stateDir, "go-live/live/venue"));
    expect(rowsIn(db, "taxpayer")).toMatchObject([
      { tax_id: venue.taxId, legal_name: venue.legalName, taxpayer_domicile: domicile },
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
    expect(await page(owner)).toEqual(pageSays(refusedPage("environment_fixed")));
    expect(await taken()).toBe(404);
  }, fixed);
});

it("ends a failed run even when practice's certificate cannot be read", LONG, async () => {
  held.unreadable = true;
  await served(
    async () => {
      expect(await press("failed")).toEqual({
        ...{ status: "failed", shutdown: { phase: "idle" }, pressed: SHOWN },
        ...refusal("go_live.refused", { reason: "environment_fixed" }),
      });
    },
    { ...box.env, WAITRON_NODE_ID: box.nodeId },
  );
});

it(
  "tells the page which payment is open, and the log neither its table nor its amount",
  LONG,
  async () => {
    const practice = await box.openBox();
    const { id: workingOrderId } = await seedWorkingOrder(practice.venue, { label: "Terrace 4" });
    await practice.venue.insert(payments).values({
      ...{ workingOrderId, provider: "sumup", paymentRef: "1", amount: 987654321 },
      ...{ source: "operator_script", state: "attempting" },
    });
    await practice.close();
    // An amount no time or duration in the log can contain.
    const amount = "9876543.21";
    const written = await served(async () => {
      const open = { kind: "payment", count: 1, amount, place: "Terrace 4" };
      const reason = refusal("go_live.refused", { reason: "money_open", ...open });
      expect(await press("failed")).toEqual(failed({ phase: "idle" }, reason));
      expect(await page(owner)).toEqual(pageSays({ refusal: reason.error }));
      expect(await confirmTime(31_000, "set")).toEqual({ status: 409, body: reason });
    });
    expect(written).toMatch(/"reason":"money_open"/);
    for (const secret of ["Terrace 4", amount]) expect(written).not.toContain(secret);
  },
);

it(
  "gives the details a failed run was pressed with, though practice's change after",
  LONG,
  async () => {
    const { pfx, passphrase } = makeAuthority().issue({
      organizationIdentifier: `VATES-${venue.taxId}`,
    });
    const practice = await box.openBox();
    await sealAeatSecret(
      { db: practice.venue, ring: loadKeyRing(await box.boxEnv()), nodeId: box.nodeId },
      { pfxBase64: pfx.toString("base64"), passphrase, certKind: "sello" },
    );
    await practice.close();
    Object.assign(agency, { accepts: false, code: "4112" });
    try {
      const written = await served(async () => {
        const { certificate } = (await page(owner)).body as { certificate: { revision: string } };
        expect(certificate).toMatchObject({ installed: { taxIdMatches: true } });
        const card = () =>
          box.read("/management-api/fiscal-certificate", { headers: { cookie: owner } });
        expect(await card()).not.toHaveProperty("goLiveRefusal");
        const first = pressed(owner);
        expect((await box.answer(PATH, first)).status).toBe(202);
        await ended("failed");
        const { taxId } = SHOWN;
        expect(await card()).toMatchObject({
          goLiveRefusal: { taxId, at: expect.any(String), rejectionCodes: ["4112"] },
        });
        agency.code = "4104";
        // Its holder, issuer and dates need a right that a press does not.
        const details = { ...SHOWN, certificateRevision: certificate.revision };
        const why = { reason: "fiscal_test", status: "rejected", rejectionCodes: ["4104"] };
        const failure = {
          ...{ status: "failed", shutdown: { phase: "idle" } },
          ...{ ...refusal("go_live.refused", why), pressed: details },
        };
        expect(await press("failed")).toEqual(failure);
        expect(await card()).toMatchObject({ goLiveRefusal: { taxId, rejectionCodes: ["4104"] } });
        const headers = { cookie: owner, ...JSON_TYPE };
        const change = { legalName: "Roble SL", expected: SHOWN.legalName };
        const put = { method: "PUT", headers, body: JSON.stringify(change) };
        const changed = await box.answer("/management-api/venue-details/legal-name", put);
        expect(changed).toMatchObject({ status: 200 });
        await withTransaction(held.venue!, (tx) => setPreparationTaxId(tx, "11111111H", personId));
        expect((await page(owner)).body).toMatchObject({
          ...{ legalName: "Roble SL", taxId: "11111111H" },
          certificate: { installed: { taxIdMatches: false } },
        });
        expect((await read(owner)).body).toEqual(failure);
      });
      const line = written.split("\n").find((each) => each.includes("go_live.failed"));
      expect(line).toBeDefined();
      for (const kept of [SHOWN.legalName, SHOWN.taxId, "evision"])
        expect(line).not.toContain(kept);
    } finally {
      Object.assign(agency, { accepts: true, code: null });
    }
  },
);

it(
  "a later Valid answer ends the refusal of the certificate, and the next run still tests it",
  LONG,
  async () => {
    const { pfxBase64, passphrase } = firstCertificate(venue.taxId);
    const practice = await box.openBox();
    await sealAeatSecret(
      { db: practice.venue, ring: loadKeyRing(await box.boxEnv()), nodeId: box.nodeId },
      { pfxBase64, passphrase, certKind: "sello" },
    );
    await practice.close();
    agency.accepts = false;
    try {
      await served(async () => {
        const headers = { cookie: owner, ...JSON_TYPE };
        const path = "/management-api/fiscal-certificate";
        const card = async () =>
          (await box.read(path, { headers })) as {
            revision: string;
            goLiveRefusal?: object;
            installed: { notAcceptedAt?: string };
          };
        const validate = async () => {
          const body = JSON.stringify({ expectedRevision: (await card()).revision });
          return box.answer(`${path}/validate`, { method: "POST", headers, body });
        };
        const blamed = async () => {
          const { goLiveRefusal, installed } = await card();
          const { pressed } = (await read(owner)).body as { pressed: object };
          return {
            card: goLiveRefusal !== undefined || installed.notAcceptedAt !== undefined,
            page: !("certificateAccepted" in pressed),
          };
        };
        for (const code of ["4112", "fiscal.certificate_not_accepted"]) {
          agency.code = code;
          await press("failed");
          expect(await blamed()).toEqual({ card: true, page: true });
          aeatNetwork.aeat = undefined;
          expect((await validate()).body).toEqual({ reason: "check_failed" });
          expect(await blamed()).toEqual({ card: true, page: true });
          standInForAeat();
          expect((await validate()).body).toEqual({ reason: "valid" });
          expect(await blamed()).toEqual({ card: false, page: false });
        }
        const why = { reason: "fiscal_test", status: "rejected", rejectionCodes: [agency.code] };
        expect(await press("failed")).toMatchObject(refusal("go_live.refused", why));
        expect(await blamed()).toEqual({ card: true, page: true });
      });
    } finally {
      Object.assign(agency, { accepts: true, code: null });
      aeatNetwork.aeat = undefined;
    }
  },
);

it("gives a failed save's state to the page, and its cause to the log only", LONG, async () => {
  const cause = (code: string) => Object.assign(new Error("not for the log"), { code });
  held.keep = {
    save: () => Promise.reject(new AppError("box_host.busy", {}, { reason: "a slow disk" })),
    clear: async () => {},
  };
  await writeFile(join(box.stateDir, "logs/waitron.log.2"), " ".repeat(700));
  const written = await served(async () => {
    expect(await press("failed")).toEqual(failed({ phase: "idle" }, refusal("box_host.busy")));
    held.keep!.save = () => Promise.reject(new Error("wrapped", { cause: cause("ENOSPC") }));
    const noRoom = (freeable: number | null) =>
      failed({ phase: "idle" }, refusal("go_live.refused", { reason: "space_low", freeable }));
    let counted!: () => void;
    held.survey = new Promise((resolve) => (counted = resolve));
    try {
      expect(await press("failed")).toEqual(noRoom(null));
    } finally {
      counted();
    }
    await vi.waitFor(async () => expect((await read(owner)).body).toEqual(noRoom(700)));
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

/** Runs `during` on the box started as its restart does, which is live. */
async function live<T>(during: () => Promise<T>): Promise<T> {
  let given!: T;
  await box.entry({
    startServer: async (merged, base, stop) => {
      const host = synchronisedBoxHost();
      host.clockStatus = async () => clockServiceAnswer(!held.offline);
      const server = await startServer(merged, base, { boxHost: host, ...stop });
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

it.each<["asks again" | "is closed" | "is long closed", string]>([
  ["asks again", "until it has been told"],
  ["is closed", "for a few seconds"],
  ["is long closed", "for nothing"],
])("live is saved while its page %s: the restart waits %s", LONG, async (page) => {
  let [release, reached] = [() => {}, () => {}];
  const released = new Promise<void>((done) => (release = done));
  const saving = new Promise<void>((done) => (reached = done));
  held.beforeSave = () => (reached(), released);
  await served(async () => {
    expect((await box.answer(PATH, pressed(owner))).status).toBe(202);
    let running = true;
    const asks = async () => {
      while (running) {
        await read(owner);
        await new Promise((done) => setTimeout(done, 100));
      }
    };
    // The page's last question comes while the save is held, so no answer says "saved" yet.
    const open = page === "is long closed" ? undefined : asks();
    await saving;
    running = false;
    await open;
    const now = performance.now.bind(performance);
    // The press counts as a question too.
    if (page === "is long closed") {
      const steady = vi.spyOn(performance, "now").mockImplementation(() => now() + 6_000);
      onTestFinished(() => steady.mockRestore());
    }
    release();
    await vi.waitFor(async () =>
      expect(await readGoLiveSwap(box.stateDir)).toMatchObject({ to: "live" }),
    );
    const waited = (ms: number) => vi.waitFor(() => expect(restart).toHaveBeenCalledOnce(), ms);
    if (page === "is long closed") return waited(1_000);
    await new Promise((done) => setTimeout(done, 2_000)); // As long as the page waits between questions.
    expect(restart).not.toHaveBeenCalled();
    if (page === "is closed") return waited(5_000);
    expect((await read(owner)).body).toMatchObject({ status: "saved" });
    await waited(500);
  });
});

it("a page that first asks after live is saved is told before the restart", LONG, async () => {
  await served(async () => {
    // However long this machine's run takes, to the box it is a quick one.
    const steady = vi.spyOn(performance, "now").mockReturnValue(performance.now());
    try {
      expect((await box.answer(PATH, pressed(owner))).status).toBe(202);
      await vi.waitFor(
        async () => expect(await readGoLiveSwap(box.stateDir)).toMatchObject({ to: "live" }),
        45_000,
      );
      await new Promise((done) => setTimeout(done, 2_000)); // As long as the page waits before it asks.
      expect(restart).not.toHaveBeenCalled();
      expect((await read(owner)).body).toMatchObject({ status: "saved" });
      await vi.waitFor(() => expect(restart).toHaveBeenCalledOnce(), 500);
    } finally {
      steady.mockRestore();
    }
  });
});

it(
  "a press whose page then asks nothing holds the restart up by 5 seconds at most",
  LONG,
  async () => {
    await served(async () => {
      expect((await box.answer(PATH, pressed(owner))).status).toBe(202);
      await vi.waitFor(
        async () => expect(await readGoLiveSwap(box.stateDir)).toMatchObject({ to: "live" }),
        { timeout: 45_000, interval: 50 },
      );
      await vi.waitFor(() => expect(restart).toHaveBeenCalledOnce(), 5_500);
    });
  },
);

it("restarts as live as soon as it is saved, where nobody has saved its pack", LONG, async () => {
  const value = {
    ...{ secretKey: "sk_test_SECRET", webhookSecret: "whsec_SECRET" },
    ...{ successUrl: "https://box.test/ok", cancelUrl: "https://box.test/no" },
  };
  const ring = loadKeyRing(await box.boxEnv());
  const practice = await box.openBox();
  await withTransaction(practice.venue, (tx) =>
    putCredential(tx, ring, { purpose: "payments.stripe", value, personId: null }),
  );
  await practice.close();
  const written = await served(async () => {
    await press("saved");
    expect(restart).toHaveBeenCalledOnce();
    expect(await taken()).toBe(503);
  });
  const secrets = [EMAIL.password, venue.admin.password, owner.split("=")[1]!];
  for (const secret of [...secrets, ...Object.values(CERTIFICATE), ...Object.values(value)])
    expect(written.includes(secret), secret.slice(0, 12)).toBe(false);
  expect(written).toContain("go_live.saved");

  const headers = { cookie: owner };
  const [{ alerts }, toDo] = await live(() =>
    Promise.all([
      box.read("/management-api/alerts", { headers }) as Promise<{ alerts: { code: string }[] }>,
      box.read("/management-api/still-to-do", { headers }),
    ]),
  );
  expect(alerts.map(({ code }) => code)).toContain("backup.recovery_pack_not_received");
  expect(toDo).toEqual(expect.arrayContaining(["pack", "stripe"]));
  expect(await box.sale()).toMatchObject({ fiscalRecords: 1 });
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
    expect(await page(owner)).toEqual(pageSays({ live: true }));
    for (const each of kept)
      expect(await send(before, ...each)).toEqual([409, "session.venue_changed"]);
    expect(await send(mode, ...paid())).toEqual(TAKEN);
  });
  const { venue: db, close } = await box.openBox();
  const tables = ["sales", "bill_payments", "verifactu_records", "working_orders"];
  expect(tables.map((table) => rowsIn(db, table).length)).toEqual([1, 1, 1, 1]);
  const { cookie } = await sessionHolding(db, ["system.manage"]);
  await close();
  await live(async () => {
    expect(await page(cookie)).toEqual(pageSays({ live: true }));
    expect(await read(cookie)).toEqual(IDLE);
    expect(await bar(cookie)).toEqual({ stopped: false });
    const asked = { method: "POST", headers: { cookie: owner, ...JSON_TYPE }, body: "{}" };
    expect(await box.answer("/api/box/shutdown", asked)).toMatchObject({ status: 202 });
    const backup = { phase: "download", name: expect.any(String), bytes: expect.any(Number) };
    await vi.waitFor(
      async () => expect((await read(owner)).body).toMatchObject({ shutdown: backup }),
      45_000,
    );
    expect(await read(cookie)).toEqual(IDLE);
  });
});

it("shows the mismatch of a certificate installed after a tax ID change", LONG, async () => {
  const { pfx, passphrase } = makeAuthority().issue({
    organizationIdentifier: "VATES-" + venue.taxId,
  });
  const practice = await box.openBox();
  let before;
  try {
    await sell(practice.venue, "preproduction");
    before = rowsIn(practice.venue, "verifactu_records");
    expect(before).toHaveLength(1);
    expect(filedInvoiceOf(practice.venue, String(before[0]!.sale_id)).issuerTaxId).toBe(
      venue.taxId,
    );
    await withTransaction(practice.venue, (tx) =>
      deleteCredential(tx, { purpose: "fiscal.aeat", personId: null }),
    );
  } finally {
    await practice.close();
  }
  const headers = { cookie: owner, ...JSON_TYPE };
  const url = "/management-api/venue-details/tax-id";
  await served(async () => {
    expect(await box.read(url, { headers })).toEqual({ available: true });
    const body = JSON.stringify({ expected: venue.taxId, taxId: "11111111H" });
    const wall = Date.now;
    const later = vi.spyOn(Date, "now").mockImplementation(() => wall() + 60_000);
    try {
      expect(await box.answer(url, { method: "PUT", headers, body })).toMatchObject({
        status: 200,
        body: { model: { issuer: { taxId: "11111111H" } } },
      });
    } finally {
      later.mockRestore();
    }
  });
  const stopped = await box.openBox();
  try {
    await sealAeatSecret(
      { db: stopped.venue, ring: loadKeyRing(await box.boxEnv()), nodeId: box.nodeId },
      { pfxBase64: pfx.toString("base64"), passphrase, certKind: "sello" },
    );
  } finally {
    await stopped.close();
  }
  await served(async () => {
    const card = () => box.read("/management-api/fiscal-certificate", { headers });
    expect(await card()).toMatchObject({ installed: { taxId: venue.taxId, taxIdMatches: false } });
    const body = JSON.stringify({ expected: "11111111H", taxId: venue.taxId });
    expect(await box.answer(url, { method: "PUT", headers, body })).toMatchObject({
      status: 409,
      body: { error: { code: "fiscal.certificate_not_validated" } },
    });
  });
  const changed = await box.openBox();
  try {
    expect(rowsIn(changed.venue, "verifactu_records")).toEqual(before);
    await sell(changed.venue, "preproduction");
    const after = rowsIn(changed.venue, "verifactu_records");
    expect(after).toEqual(expect.arrayContaining(before));
    const sale = after.find((row) => row.id !== before[0]!.id)!;
    expect(filedInvoiceOf(changed.venue, String(sale.sale_id)).issuerTaxId).toBe("11111111H");
  } finally {
    await changed.close();
  }
});

const clockPost = (cookie: string, action: string, body: object = {}) =>
  box.answer(`${PATH}/clock/${action}`, {
    method: "POST",
    headers: { cookie, ...JSON_TYPE },
    body: JSON.stringify(body),
  });
async function confirmTime(offset = 0, action = "confirm", cookie = owner) {
  const challenge = await clockPost(cookie, "challenge");
  expect(challenge.status).toBe(200);
  const { challengeId } = challenge.body as { challengeId: string };
  return clockPost(cookie, action, {
    challengeId,
    instantMs: clock.wall() + offset,
    confirmed: true,
  });
}
const needsTime = pageSays(refusedPage("time_not_synchronised"));

const reread = (cookie: string) => box.answer(`${PATH}/page?reread=1`, { headers: { cookie } });
/** Set before the server starts. Every run fails at its end, so another can follow. Gives a press
 * that answers with the waits for an invoice code its run asked for, in seconds. */
function countedWaits() {
  let waits: number[] = [];
  let during: (() => Promise<unknown>) | undefined;
  held.wait = async (ms) => {
    waits.push(ms / 1000);
    clock.advance(ms / 2);
    if (waits.length === 1) await during?.();
    clock.advance(ms / 2);
  };
  const error = new AppError("box_host.busy", {});
  held.keep = { save: () => Promise.reject(error), clear: async () => {} };
  return async (act?: typeof during) => {
    [waits, during] = [[], act];
    expect(await press("failed")).toMatchObject(refusal("box_host.busy"));
    return waits;
  };
}
/** Opens the page at the start of a minute, and lets `seconds` pass. */
async function openFor(seconds: number): Promise<void> {
  clock.advance(60_000 - (clock.wall() % 60_000));
  await page(owner);
  clock.advance(seconds * 1000);
}

it("the wait for an invoice code counts from the page's last opening", LONG, async () => {
  const waitsOfAPress = countedWaits();
  await served(async () => {
    expect.soft(await waitsOfAPress(), "never opened").toEqual([120]);
    await openFor(60);
    expect.soft(await waitsOfAPress(), "open for a minute").toEqual([60]);
    await openFor(180);
    expect.soft(await waitsOfAPress(), "open for 3 minutes").toEqual([]);
    for (const [who, cookie] of [
      ["the same person", owner],
      ["a second administrator", byCode],
    ] as const) {
      await openFor(180);
      await page(cookie);
      expect.soft(await waitsOfAPress(), `opened again by ${who}`).toEqual([120]);
    }
    await openFor(180);
    await waitsOfAPress();
    await page(owner);
    expect.soft(await waitsOfAPress(), "opened again after a failed run").toEqual([120]);
    await openFor(180);
  });
  await served(async () => {
    expect.soft(await waitsOfAPress(), "the server started again").toEqual([120]);
  });
});

it("nothing but an opening starts the wait for an invoice code again", LONG, async () => {
  const waitsOfAPress = countedWaits();
  const wrong = { ...DETAILS, email: { ...EMAIL, port: 0 } };
  const others: [string, () => Promise<unknown>][] = [
    ["the page read again after a change", () => reread(owner)],
    ["a question how far a run is", () => read(owner)],
    ["HEAD", () => box.ask(`${PATH}/page`, { method: "HEAD", headers: { cookie: owner } })],
    ["somebody who may not go live", () => page(waiter)],
    ["a press refused for its mail server", () => box.answer(PATH, pressed(owner, wrong))],
  ];
  await served(async () => {
    for (const [what, act] of others) {
      await openFor(180);
      await act();
      expect.soft(await waitsOfAPress(), what).toEqual([]);
    }
    await openFor(10);
    const during = async () => expect(await page(byCode)).toEqual(pageSays({ running: true }));
    expect.soft(await waitsOfAPress(during), "opened during a run").toEqual([110]);
  });
  await served(async () => {
    await reread(owner);
    clock.advance(180_000);
    const never = "only read again since the server started";
    expect.soft((await waitsOfAPress())[0], never).toBeGreaterThan(90);
  });
});

it("with a time a person confirmed, the wait still counts from the press", LONG, async () => {
  const waitsOfAPress = countedWaits();
  held.offline = true;
  await served(async () => {
    await openFor(180);
    expect(await confirmTime()).toMatchObject({ body: { result: "confirmed" } });
    expect(await waitsOfAPress()).toEqual([120]);
    expect(await confirmTime()).toMatchObject({ body: { result: "confirmed" } });
    clock.advance(180_000);
    expect(await waitsOfAPress(), "confirmed 3 minutes before the press").toEqual([120]);
  });
});
it(
  "Go live clock records who confirmed and shows the question again after a step",
  LONG,
  async () => {
    held.offline = true;
    const serverMs = clock.wall();
    const written = await served(async () => {
      expect(await confirmTime(500)).toMatchObject({ body: { result: "confirmed" } });
      held.step = 1100;
      expect(await page(owner)).toEqual(needsTime);
    });
    const line = written
      .split("\n")
      .find((entry) => entry.includes('"event":"go_live.clock_confirmed"'));
    expect(line).toBeDefined();
    expect(JSON.parse(line!)).toMatchObject({ personId, serverMs, deviceMs: serverMs + 500 });
  },
);

it.each(["read", "press"])(
  "Go live clock expires at 15 minutes before the %s",
  LONG,
  async (action) => {
    held.offline = true;
    await served(async () => {
      expect(await confirmTime()).toMatchObject({ body: { result: "confirmed" } });
      clock.advance(15 * 60_000 - 1);
      expect(await page(owner)).toMatchObject({ body: SHOWN });
      clock.advance(1);
      if (action === "read") expect(await page(owner)).toEqual(needsTime);
      else
        expect(await press("failed")).toMatchObject(
          refusal("go_live.refused", { reason: "time_not_synchronised" }),
        );
    });
  },
);

it(
  "Go live clock lets one administrator read the details then complete the wait and save",
  LONG,
  async () => {
    held.offline = true;
    await served(async () => {
      expect(await page(owner)).toEqual(needsTime);
      expect(await confirmTime(29_000)).toMatchObject({ body: { result: "confirmed" } });
      expect(await page(unproved)).toEqual(needsTime);
      expect(await page(owner)).toMatchObject({ body: SHOWN });
      await press("saved");
    });
    expect(await readGoLiveSwap(box.stateDir)).toMatchObject({ to: "live" });
    expect(await liveAlerts()).toContain("clock.unconfirmed");
  },
);

it(
  "Go live clock refuses an unproved sign-in, a manager, the box and a device 31 seconds away",
  LONG,
  async () => {
    held.offline = true;
    await served(async () => {
      for (const cookie of [unproved, old, byCode]) {
        expect(await clockPost(cookie, "challenge")).toEqual(
          refused(403, "management_session.proof_required"),
        );
        expect(await clockPost(cookie, "confirm")).toEqual(
          refused(403, "management_session.proof_required"),
        );
      }
      expect(await clockPost(waiter, "challenge")).toEqual(
        refused(403, "authorization.not_permitted", { permission: "node.manage" }),
      );
      held.onBox = true;
      expect(await confirmTime()).toMatchObject({ body: { result: "same_machine" } });
      held.onBox = false;
      expect(await confirmTime(31_000)).toMatchObject({ body: { result: "differs" } });
      expect(await page(owner)).toEqual(needsTime);
    });
  },
);

it.each(["step", "reboot", "internet"])(
  "Go live clock checks again when the wait includes %s",
  LONG,
  async (change) => {
    held.offline = true;
    held.wait = async (ms) => {
      clock.advance(ms);
      if (change === "step") held.step = 1100;
      else held.bootId = "new";
      if (change === "internet") held.offline = false;
    };
    await served(async () => {
      expect(await confirmTime()).toMatchObject({ body: { result: "confirmed" } });
      if (change === "internet") await press("saved");
      else {
        expect(await press("failed")).toMatchObject(
          refusal("go_live.refused", { reason: "time_not_synchronised" }),
        );
        held.step = 0;
        held.bootId = "boot";
        expect(await page(owner)).toEqual(needsTime);
      }
    });
  },
);

it(
  "Go live clock only takes an explicit fresh answer and drops an older confirmation on disagreement",
  LONG,
  async () => {
    held.offline = true;
    await served(async () => {
      const issue = async () =>
        ((await clockPost(owner, "challenge")).body as { challengeId: string }).challengeId;
      const challengeId = await issue();
      const instantMs = clock.wall();
      expect(await clockPost(owner, "confirm", { challengeId, instantMs })).toMatchObject({
        body: { result: "challenge" },
      });
      expect(
        await clockPost(owner, "confirm", { challengeId, instantMs, confirmed: true }),
      ).toMatchObject({ body: { result: "challenge" } });
      const late = await issue();
      clock.advance(5001);
      expect(
        await clockPost(owner, "confirm", {
          challengeId: late,
          instantMs: clock.wall(),
          confirmed: true,
        }),
      ).toMatchObject({ body: { result: "challenge" } });
      expect(await page(owner)).toEqual(needsTime);
      expect(await confirmTime(30_000)).toMatchObject({ body: { result: "confirmed" } });
      expect(await confirmTime(31_000)).toMatchObject({ body: { result: "differs" } });
      expect(await page(owner)).toEqual(needsTime);
    });
  },
);

it(
  "Go live clock keeps the confirmation out of another administrator's press and forgets it on restart",
  LONG,
  async () => {
    held.offline = true;
    const practice = await box.openBox();
    const [admin] = await withTransaction(practice.venue, (tx) =>
      seedPersons(tx, {
        role: "admin",
        displayName: "Second administrator",
        email: "another@example.test",
      }),
    );
    const other = await signIn(practice.venue, admin!.id, "password");
    await setFreshManagementSignIn(practice.venue, other);
    await practice.close();
    await served(async () => {
      expect(await confirmTime()).toMatchObject({ body: { result: "confirmed" } });
      expect(await confirmTime(0, "set", other)).toMatchObject({ body: { result: "agrees" } });
      expect(await page(owner)).toMatchObject({ body: SHOWN });
      expect((await box.answer(PATH, pressed(other))).status).toBe(202);
      expect(await ended("failed")).toMatchObject(
        refusal("go_live.refused", { reason: "time_not_synchronised" }),
      );
      expect(await page(owner)).toMatchObject({ body: SHOWN });
    });
    await served(async () => {
      expect(await page(owner)).toEqual(needsTime);
    });
  },
);

it("Go live clock refuses an unreadable boot id separately from a late answer", LONG, async () => {
  held.offline = true;
  held.bootId = null;
  await served(async () => {
    expect(await confirmTime()).toMatchObject({ body: { result: "boot_unavailable" } });
    expect(await page(owner)).toEqual(needsTime);
  });
});

it.each(["reboot", "slow stop"])(
  "Go live clock checks just before writing the name after a %s",
  LONG,
  async (change) => {
    held.offline = true;
    held.beforeWrite = () => {
      if (change === "reboot") held.bootId = "changed after practice stopped";
      else clock.advance(45_000);
    };
    await served(async () => {
      expect(await confirmTime()).toMatchObject({ body: { result: "confirmed" } });
      if (change === "slow stop") await press("saved");
      else
        expect(await press("failed")).toMatchObject(
          refusal("go_live.refused", { reason: "time_not_synchronised" }),
        );
    });
  },
);

it("takes this device’s time, asks again and alerts the change once in live", LONG, async () => {
  const note = join(box.stateDir, SETUP_CLOCK_STEP_FILE);
  const carried = join(box.stateDir, GO_LIVE_DIR, SETUP_CLOCK_STEP_FILE);
  await served(async () => {
    held.offline = true;
    const before = clock.wall();
    expect(await confirmTime(31_000, "set")).toMatchObject({
      status: 200,
      body: { result: "set" },
    });
    expect(clock.wall()).toBe(before + 31_000);
    const got = await box.read("/management-api/alerts", { headers: { cookie: owner } });
    expect(got).toMatchObject({
      alerts: expect.arrayContaining([expect.objectContaining({ code: "clock.corrected" })]),
    });
    expect(existsSync(carried)).toBe(true);
    expect(await page(owner)).toEqual(needsTime);
  });
  await served(async () => {
    await writeFile(note, JSON.stringify([{ id: "practice-only" }]));
    expect(await page(owner)).toEqual(needsTime);
    expect(await confirmTime()).toMatchObject({ body: { result: "confirmed" } });
    await press("saved");
  });
  const alerts = await liveAlerts();
  expect(alerts.filter((code) => code === "clock.corrected")).toHaveLength(1);
  expect(alerts).toContain("clock.unconfirmed");
  expect(existsSync(note)).toBe(false);
  expect(existsSync(carried)).toBe(false);
  const started = await box.openBox();
  try {
    const rows = await started.venue
      .select()
      .from(incidents)
      .where(eq(incidents.code, "clock.corrected"));
    expect(rows).toMatchObject([
      {
        params: {
          verified: true,
          stepMs: 31_000,
          source: "admin",
          byAdmin: true,
          confirmationId: null,
        },
      },
    ]);
  } finally {
    await started.close();
  }
});

it(
  "refuses a clock set without fresh proof, on this box, within agreement or with internet time",
  LONG,
  async () => {
    await served(async () => {
      expect(await clockPost(unproved, "set")).toEqual(
        refused(403, "management_session.proof_required"),
      );
      expect(await clockPost(waiter, "set")).toEqual(
        refused(403, "authorization.not_permitted", { permission: "node.manage" }),
      );
      const before = clock.wall();
      expect(await confirmTime(31_000, "set")).toMatchObject({ body: { result: "synchronised" } });
      held.offline = true;
      held.onBox = true;
      expect(await confirmTime(31_000, "set")).toMatchObject({ body: { result: "same_machine" } });
      held.onBox = false;
      expect(await confirmTime(Number.MAX_SAFE_INTEGER - clock.wall(), "set")).toMatchObject({
        body: { result: "target_invalid" },
      });
      expect(await confirmTime(30_000, "set")).toMatchObject({ body: { result: "agrees" } });
      expect(clock.wall()).toBe(before);
    });
  },
);

it("holds off Go live while the host sets the clock backwards", LONG, async () => {
  held.offline = true;
  await served(async () => {
    const before = clock.wall();
    let release!: () => void;
    const wait = new Promise<void>((resolve) => (release = resolve));
    const started = new Promise<void>((resolve) => {
      held.setting = () => {
        resolve();
        return wait;
      };
    });
    const setting = confirmTime(-45_000, "set");
    try {
      await Promise.race([started, setting]);
      expect(await box.answer(PATH, pressed(owner))).toEqual(running);
      expect(await clockPost(owner, "challenge")).toEqual(running);
    } finally {
      held.setting = undefined;
      release();
    }
    expect(await setting).toMatchObject({ body: { result: "set" } });
    expect(clock.wall()).toBe(before - 45_000);
  });
});

it("keeps a failed clock note for retry before the press", LONG, async () => {
  held.offline = true;
  await served(async () => {
    const folder = join(box.stateDir, GO_LIVE_DIR);
    await fs.mkdir(folder, { recursive: true });
    const note = join(folder, SETUP_CLOCK_STEP_FILE);
    await writeFile(note, "{");
    expect(await confirmTime(31_000, "set")).toMatchObject({ body: { result: "pending_step" } });
    expect(await confirmTime()).toMatchObject({ body: { result: "confirmed" } });
    expect(await box.answer(PATH, pressed(owner))).toEqual(
      refused(409, "setup.clock_step_unsaved"),
    );
    const after = clock.wall();
    expect(await confirmTime(62_000, "set")).toMatchObject({ body: { result: "pending_step" } });
    expect(clock.wall()).toEqual(after);
    await rm(note);
    expect(await confirmTime()).toMatchObject({ body: { result: "confirmed" } });
    await press("saved");
  });
  expect(await liveAlerts()).toContain("clock.corrected");
});

it("refuses a damaged clock note before stopping Preparation", LONG, async () => {
  const folder = join(box.stateDir, GO_LIVE_DIR);
  await fs.mkdir(folder, { recursive: true });
  await writeFile(join(folder, SETUP_CLOCK_STEP_FILE), "{");
  await served(async () => {
    expect(await box.answer(PATH, pressed(owner))).toEqual(
      refused(409, "setup.clock_step_unsaved"),
    );
    expect(await read(owner)).toEqual(IDLE);
  });
});
