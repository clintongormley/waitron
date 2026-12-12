// A main box M and a spare S, both started in this process: M is provisioned as the stream loop
// provisions its box, but with no bucket copy or recovery key until the test switches them on while
// M is down, and S starts from an empty state folder, so it boots in setup mode.
// `spare-join.e2e.test.ts` runs it against versitygw.
import { PAIRED_SHUTDOWN_MS, pairedShutdownScenario } from "./paired-shutdown-scenario.js";
import { randomUUID } from "node:crypto";
import { existsSync } from "node:fs";
import { readdir, readFile } from "node:fs/promises";
import { Socket } from "node:net";
import { join } from "node:path";
import { DatabaseSync, type SQLInputValue } from "node:sqlite";
import { expect } from "vitest";
import { assignMenuToVenue, createMenu, createCategory, createProduct } from "@waitron/menu";
import {
  invoiceSeries,
  nodes,
  openVenueDatabase,
  readNodeMembership,
  withTransaction,
  type VenueDatabase,
} from "@waitron/db";
import { seedDeviceProfiles } from "@waitron/db/testing/seed.js";
import { loginWithPin } from "@waitron/identity";
import { seedPersons } from "@waitron/identity/test/person-rows.js";
import { authenticateAgent } from "@waitron/printing";
import { enabledModules, parseModuleConfig } from "@waitron/module";
import { readPairLink } from "@waitron/node-db";
import { decodeMasterKeyCode, nodeId as brandNodeId, PERSON_HEADER } from "@waitron/shared";
import { heldBackupKey } from "./backup-key.js";
import type { VenueRequest } from "@waitron/provisioning";
import { createS3ObjectStore, readPointer, type BucketConfig } from "@waitron/stream";
import { backupSettingsDigestOf, readBackupSettings } from "../backup-env-writer.js";
import { BOX_HOSTNAME, boxHostnameFor, ownContactUrl } from "../box-name.js";
import { loadBoxEnv } from "../box-env.js";
import { startServer, type StartServerSeams, type StartedServer } from "../boot.js";
import { DEVICE_COOKIE } from "../device-session.js";
import { PENDING_ADOPTION_FILE } from "../finish-adoption.js";
import type { BoxLookup } from "../mirror-bundle-fetch.js";
import type { MdnsAnswer } from "../mdns.js";
import { ALL_MODULES } from "../modules.js";
import { SESSION_COOKIE } from "../till-session.js";
import type { TradingContext } from "../trading-context.js";
import {
  POLL_INTERVAL_MS,
  POLL_TRIES,
  fetchHealthOk,
  httpsVia,
  withCapturedStdout,
  type LogLine,
} from "./boot-harness.js";
import { drawDistinctBoxName, nameClashFailure, refusalCode } from "./distinct-box-name.js";
import { enrolDeviceForTest } from "./enrol.js";
import { freePort } from "./free-ports.js";
import { adoptRetainedListeners } from "./retained-http-adoption.mjs";
import { retainHttpListener, type RetainedHttpListener } from "./retained-http-listener.js";
import { fixturePasswordHash, fixturePinHash } from "./known-secret-hashes.js";
import { settleWithin } from "./settle-within.js";
import { stageClock, waitUntil, type StageEvent } from "./scenario-stages.js";
import { BASIC_ACTIONS } from "./session-device.js";
import {
  bootEnv,
  boxDirs,
  copyMigrations,
  provisionStreamBox,
  switchOnStreaming,
  type BoxDirs,
} from "./stream-box.js";
import { failingOnNameClash, joinThenFinish } from "./setup-join.js";
import { synchronisedBoxHost } from "./synchronised-box-host.js";
import { offerProducts } from "./zone-offers.js";
import { assignReceiptPrinter } from "./receipt-printing-till.js";

export const MODULES_M = { modules: { "fiscal-verifactu": false } };
const LOCALE_M = "en-GB";
export const ADMIN = { email: "owner@example.test", password: "dashPass123" };
/** A taxpayer whose territory selects `fiscal-none`, the one fiscal module `MODULES_M` leaves on. */
export const VENUE_M: VenueRequest = {
  country: "GB",
  taxId: "GB100000001",
  legalName: "Spare Join Ltd",
  name: "Main room",
  fiscalTerritory: "GB-vat",
  invoiceLocales: [LOCALE_M],
  addressLine1: "1 High Street",
  addressLine2: null,
  postalCode: "EC1A 1AA",
  city: "London",
  province: "London",
  timeZone: "Europe/London",
  dayCutover: "05:00",
  seriesCode: "A",
  correctiveSeriesCode: "R",
  admin: {
    displayName: "Administrator",
    firstNames: "Test",
    lastNames: "Operator",
    pinHash: fixturePinHash("1234"),
    passwordHash: fixturePasswordHash(ADMIN.password),
    email: ADMIN.email,
  },
};
const STAFF_PIN = "5555";
/** Adopting restarts S once, into the start that takes the first copy. */
const SPARE_RESTARTS_AT_ADOPT = 1;
/**
 * Then S restarts twice: once the first copy is ready, into the start that places it and finishes
 * joining, and once joining has finished, into the mirror's start.
 */
const SPARE_RESTARTS_AFTER_FIRST_COPY = 2;

// A caller's timeout adds this sum (CLAUDE.md §4). BOOT_MS is per start; UNTIMED_MS, for
// migrations, provisioning and closes, is a budget nothing here enforces; the health wait is
// `fetchHealthOk`'s poll budget. S starts five times: setup, the latch start that takes the copy,
// the start that places it and finishes joining, the mirror's, and once more after the test stops
// it; M starts five times: first, once it has its bucket copy, in the middle of S's join, for
// the start check, and at its changed address.
export const BOOT_MS = 30_000;
const HEALTH_MS = POLL_TRIES * POLL_INTERVAL_MS;
const UNTIMED_MS = 60_000;
const POINTER_WAIT_MS = 30_000;
// The main box asks the spare's store and the spare its own store every 5 seconds.
export const LINK_WAIT_MS = 60_000;
export const COPY_WAIT_MS = 120_000;
export const MIRROR_WAIT_MS = 60_000;
// The main box looks for changed backup settings every `SETTINGS_CHECK_MS`, and sends again
// `SETTINGS_RETRY_MS` after a failed send.
const SETTINGS_WAIT_MS = 10_000;
const SETTINGS_CHECK_MS = 1_000;
const SETTINGS_RETRY_MS = 2_000;
// S's request to M for its print agent's token stops after 5 seconds.
const ENROL_MS = 10_000;
const ADDRESS_UPDATE_MS = 20_000;
export const WAIT_POLL_MS = 250;
export const SPARE_JOIN_SCENARIO_MS =
  10 * BOOT_MS +
  4 * HEALTH_MS +
  4 * SETTINGS_WAIT_MS +
  POINTER_WAIT_MS +
  LINK_WAIT_MS +
  COPY_WAIT_MS +
  MIRROR_WAIT_MS +
  ENROL_MS +
  3 * ADDRESS_UPDATE_MS +
  PAIRED_SHUTDOWN_MS +
  UNTIMED_MS;

export const SPARE_JOIN_PHASES = [
  "probe",
  "spare-refused-no-key",
  "spare-refused",
  "bucket-stopped",
  "spare-join",
  "main-restart-mid-join",
  "spare-copy",
  "start-check",
  "loopback-only",
  "backup-settings",
  "spare-print-agent",
  "main-address-change",
  "paired-shutdown",
] as const;
export type SpareJoinPhase = (typeof SPARE_JOIN_PHASES)[number];
export type SpareJoinEvent = StageEvent<SpareJoinPhase>;

export interface SpareJoinFixture {
  bucket: BucketConfig;
  /** An existing folder the scenario may fill; the caller removes it. */
  scratch: string;
  litestreamBin: string;
  versitygwBin: string;
  /** Aborting it closes both servers at once and ends the scenario at its next phase. */
  signal?: AbortSignal;
  record?(event: SpareJoinEvent): void;
}

/** Every `.local` name is this process's loopback: both boxes listen on 127.0.0.1. */
const loopbackLookup: BoxLookup = async (hostname) => {
  if (!hostname.endsWith(".local")) throw new Error(`no test address for ${hostname}`);
  return { addresses: ["127.0.0.1"], remembered: false };
};

function isLoopback(address: string): boolean {
  return address === "::1" || address.startsWith("127.") || address.startsWith("::ffff:127.");
}

/**
 * What TCP `net.Socket` connects on this thread were asked to reach, until `stop`: a host given as
 * an address, a name other than `localhost` (so an outside name counts whether or not it resolves),
 * the address a lookup answered, and each connected address and port. UDP, worker threads and
 * child processes are outside it.
 */
function watchConnections(): {
  addresses: Set<string>;
  connected: { address: string; port: number }[];
  stop(): void;
} {
  const original = Socket.prototype.connect;
  const addresses = new Set<string>();
  const connected: { address: string; port: number }[] = [];
  Socket.prototype.connect = function (this: Socket, ...args: unknown[]) {
    const first = Array.isArray(args[0]) ? (args[0] as unknown[])[0] : args[0];
    const host =
      typeof first === "object" && first !== null ? (first as { host?: unknown }).host : args[1];
    if (typeof host === "string" && host !== "localhost") addresses.add(host);
    this.once("lookup", (error: Error | null, address: string) => {
      if (error === null && typeof address === "string") addresses.add(address);
    });
    this.once("connect", () => {
      if (this.remoteAddress === undefined) return;
      addresses.add(this.remoteAddress);
      if (this.remotePort !== undefined)
        connected.push({ address: this.remoteAddress, port: this.remotePort });
    });
    return (original as (...a: unknown[]) => Socket).apply(this, args);
  } as typeof original;
  return {
    addresses,
    connected,
    stop: () => {
      Socket.prototype.connect = original;
    },
  };
}

class ClosedWhileStarting extends Error {}

/** Settles as `starting` does, or throws once it has run `BOOT_MS` unsettled. */
export async function boundedStart(starting: Promise<void>, what: string): Promise<void> {
  if (!(await settleWithin(starting, BOOT_MS)))
    throw new Error(`${what} did not finish within ${BOOT_MS} ms`);
  await starting;
}

/**
 * One box's server, started again in place whenever it asks to restart: the `restart` seam closes
 * it and starts it on the same folders and environment.
 */
export class TestBox {
  server: StartedServer | undefined;
  /** How many restarts the box asked for, or the test asked of it. */
  restarts = 0;
  /** Every name this box's servers asked the injected lookup for, in order. */
  readonly lookups: string[] = [];
  private starting: Promise<void> | undefined;
  private restarting: Promise<void> | undefined;
  private restartFailure: unknown;
  private lateCloseFailure: unknown;
  private closed = false;

  constructor(
    readonly dirs: BoxDirs,
    readonly port: number,
    private readonly env: NodeJS.ProcessEnv,
    private readonly seams: StartServerSeams,
  ) {}

  get origin(): string {
    return `https://${BOX_HOSTNAME}:${this.port}`;
  }

  start(): Promise<void> {
    if (this.closed) return Promise.reject(this.closedWhileStarting());
    const starting = this.boot();
    this.starting = starting.catch(() => {});
    return starting;
  }

  private async boot(): Promise<void> {
    const server = await startServer(
      await loadBoxEnv(this.env, this.dirs.state),
      {},
      {
        ...this.seams,
        boxLookup: (hostname, ask) => {
          this.lookups.push(hostname);
          return loopbackLookup(hostname, ask);
        },
        // Every box here listens and connects on loopback.
        joinAddresses: () => ["127.0.0.1"],
        restart: () => void this.restart(),
      },
    );
    if (this.closed) {
      // `close` may already have finished, so nothing else would close this server.
      try {
        await server.close();
      } catch (error) {
        this.lateCloseFailure = error;
      }
      throw this.closedWhileStarting();
    }
    this.server = server;
  }

  private closedWhileStarting(): ClosedWhileStarting {
    return new ClosedWhileStarting(`the box on port ${this.port} was closed while it started`);
  }

  /** Closes the server as a restart does, leaving the box to be started again with `start`. */
  async stopForRestart(): Promise<void> {
    await this.restarting;
    this.restarts += 1;
    const server = this.server;
    this.server = undefined;
    await server?.close();
  }

  /** Settles once this restart, and every one asked for before it, has finished. */
  restart(): Promise<void> {
    // As production's restart does nothing once shutdown is under way.
    if (this.closed) return Promise.resolve();
    this.restarts += 1;
    const previous = this.restarting ?? Promise.resolve();
    this.restarting = previous.then(async () => {
      const server = this.server;
      this.server = undefined;
      try {
        await server?.close();
        if (this.closed) return;
        await this.start();
      } catch (error) {
        if (!(error instanceof ClosedWhileStarting)) this.restartFailure ??= error;
      }
    });
    return this.restarting;
  }

  /**
   * Restarts the box as its own restart seam would, and throws what the restart failed with, or
   * that it did not finish within `BOOT_MS`.
   */
  async restartNow(): Promise<void> {
    await boundedStart(this.restart(), `the box on port ${this.port}'s restart`);
    const failure = this.restartFailure;
    this.restartFailure = undefined;
    if (failure !== undefined) throw failure;
    if (this.server === undefined) throw new Error(`the box on port ${this.port} did not start`);
  }

  /**
   * Settles a pending restart and a pending start, then closes the server; returns what failed, the
   * restart's failure first. It waits for a start however long it runs.
   */
  async close(): Promise<unknown[]> {
    this.closed = true;
    const failures: unknown[] = [];
    await this.restarting;
    await this.starting;
    if (this.restartFailure !== undefined) failures.push(this.restartFailure);
    if (this.lateCloseFailure !== undefined) failures.push(this.lateCloseFailure);
    const server = this.server;
    this.server = undefined;
    try {
      await server?.close();
    } catch (error) {
      failures.push(error);
    }
    return failures;
  }
}

/** Closes every box at once, emptying `boxes`; returns every box's failures. */
export async function closeBoxes(boxes: TestBox[]): Promise<unknown[]> {
  const closing = await Promise.allSettled(boxes.splice(0).map((box) => box.close()));
  return closing.flatMap((result) =>
    result.status === "fulfilled" ? result.value : [result.reason],
  );
}

/** What a till on M needs to ring a counter sale through M's own routes. */
interface CounterTill {
  personId: string;
  cookie: string;
  menuItemId: string;
  zoneId: string;
}

/**
 * One product offered at a counter, one staff member and one enrolled till signed in by PIN, written
 * into M's database before M starts.
 */
export async function seedCounterTill(
  venueDir: string,
  box: { nodeId: string },
): Promise<CounterTill> {
  const store = await openVenueDatabase(venueDir);
  try {
    const db = store.venue;
    const cfg = {
      nodeId: brandNodeId(box.nodeId),
      locale: LOCALE_M,
      simplifiedInvoiceLimit: null,
    } as unknown as TradingContext;
    const seeded = await withTransaction(db, async (tx) => {
      const menu = await createMenu(tx, { name: "Counter menu" });
      const category = await createCategory(tx, { name: "Drinks" });
      const product = await createProduct(tx, {
        categoryId: category.id,
        name: "Coffee",
        customerName: { [LOCALE_M]: "Flat white" },
        kitchenName: "FLATW",
        pricingUnit: "each",
        unitPrice: "3.00",
      });
      await assignMenuToVenue(tx, menu.id);
      const offers = await offerProducts(tx, { zone: "counter" });
      const [person] = await seedPersons(tx, {
        displayName: "Sam",
        pinHash: fixturePinHash(STAFF_PIN),
        role: "staff",
      });
      const [profile] = await seedDeviceProfiles(tx, {
        name: "Counter till",
        formFactor: "pos",
        capabilities: [...BASIC_ACTIONS, "print-receipt", "open-cash-drawer", "take-cash"],
      });
      return {
        personId: person!.id,
        profileId: profile!.id,
        menuItemId: offers.offerFor(product.id),
        zoneId: offers.zoneId,
      };
    });
    const device = await enrolDeviceForTest(db, cfg, {
      name: "Counter",
      profileId: seeded.profileId,
    });
    await assignReceiptPrinter(db, device.deviceId);
    const session = await withTransaction(db, (tx) =>
      loginWithPin(tx, { deviceId: device.deviceId, personId: seeded.personId, pin: STAFF_PIN }),
    );
    return {
      personId: seeded.personId,
      cookie: `${SESSION_COOKIE}=${session.token}; ${DEVICE_COOKIE}=${device.deviceId}.${device.token}`,
      menuItemId: seeded.menuItemId,
      zoneId: seeded.zoneId,
    };
  } finally {
    await store.close();
  }
}

/** `read` over the box's databases in `venueDir`, opened without the venue lock its server holds. */
export async function readOutside<T>(
  venueDir: string,
  read: (store: VenueDatabase) => Promise<T>,
): Promise<T> {
  const store = await openVenueDatabase(venueDir, { exclusive: false });
  try {
    return await read(store);
  } finally {
    await store.close();
  }
}

/** What a refused join must leave alone on M: its chart, its `nodes` and series rows, its link. */
export function joinState(venueDir: string, nodeId: string): Promise<unknown> {
  return readOutside(venueDir, async (store) => {
    const chart = await readNodeMembership(store.venue);
    return {
      chart: chart === null ? null : chart.body,
      nodes: await store.venue.select({ id: nodes.id }).from(nodes).orderBy(nodes.id),
      series: await store.venue
        .select({ id: invoiceSeries.id, nodeId: invoiceSeries.nodeId })
        .from(invoiceSeries)
        .orderBy(invoiceSeries.id),
      link: await readPairLink(store.node, nodeId),
    };
  });
}

/** The first row `sql` answers in `venueDir`'s `venue.db`, opened read-only. */
export function firstRowIn(venueDir: string, sql: string, ...params: SQLInputValue[]) {
  const db = new DatabaseSync(join(venueDir, "venue.db"), { readOnly: true });
  try {
    return db.prepare(sql).get(...params);
  } finally {
    db.close();
  }
}

/** The public key `venue.db`'s `nodes` row holds for `nodeId`. */
export function nodeKeyIn(venueDir: string, nodeId: string) {
  return firstRowIn(venueDir, "select public_key from nodes where id = ?", nodeId)?.public_key;
}

/** Whether `venue.db` holds the sale of `workingOrderId`, its idempotency key. */
function saleOf(venueDir: string, workingOrderId: string): boolean {
  return (
    firstRowIn(venueDir, "select 1 from sales where working_order_id = ?", workingOrderId) !==
    undefined
  );
}

/** The digest a handover offer gives the `backup.env` in `stateDir`, or `null` without one. */
async function backupSettingsDigestIn(stateDir: string): Promise<string | null> {
  return backupSettingsDigestOf(await readBackupSettings(stateDir));
}

/**
 * Every file under `dir`, sorted. Folders are left out: a refused adopt leaves its request store's
 * empty folder behind.
 */
async function filesUnder(dir: string): Promise<string[]> {
  const entries = await readdir(dir, { recursive: true, withFileTypes: true });
  return entries
    .filter((entry) => !entry.isDirectory())
    .map((entry) => join(entry.parentPath, entry.name))
    .sort();
}

/** The logger's JSON lines among `lines`. */
export function logLines(lines: readonly string[]): LogLine[] {
  return lines.flatMap((text) => {
    try {
      const parsed = JSON.parse(text) as unknown;
      return typeof parsed === "object" && parsed !== null ? [parsed as LogLine] : [];
    } catch {
      return [];
    }
  });
}

function describeError(error: unknown): string {
  const cause = (error as { cause?: { code?: unknown; message?: unknown } }).cause;
  const detail = cause === undefined ? "" : ` (${String(cause.code ?? cause.message)})`;
  return `${String(error)}${detail}`;
}

type Via = ReturnType<typeof httpsVia>["via"];

/** The headers of `ADMIN`'s management session on the box at `url`, with a fresh password proof. */
export async function managementHeaders(
  url: string,
  origin: string,
  via: Via,
): Promise<Record<string, string>> {
  const signIn = await fetch(`${url}/management-api/session`, {
    ...via,
    method: "POST",
    headers: { "content-type": "application/json", origin },
    body: JSON.stringify(ADMIN),
  });
  expect(signIn.status, await signIn.clone().text()).toBe(200);
  await signIn.arrayBuffer();
  const managing = {
    "content-type": "application/json",
    origin,
    cookie: signIn.headers.get("set-cookie")!.split(";")[0]!,
  };
  const proof = await fetch(`${url}/management-api/session/me/fresh-sign-in`, {
    ...via,
    method: "POST",
    headers: managing,
    body: JSON.stringify({ method: "password", password: ADMIN.password }),
  });
  expect(proof.status, await proof.clone().text()).toBe(204);
  await proof.arrayBuffer();
  return managing;
}

interface Answer {
  status: number;
  body: unknown;
}

async function answerOf(response: Response): Promise<Answer> {
  const text = await response.text();
  return { status: response.status, body: text === "" ? null : (JSON.parse(text) as unknown) };
}

/**
 * The spare at `spare.url` joins the main box at `primaryUrl` by code: Join and Yes on the spare,
 * Check and Add as spare by `ADMIN` on the main box, once it shows the spare's code, then the
 * spare's finish. Answers the finish's answer, or the Join's or the Check's refusal; after a refused
 * Check the request is dismissed and the spare's join cancelled, so neither holds a place. A refusal
 * for the joining box's name throws instead, naming the boxes.
 */
export async function adoptFrom(
  spare: { url: string; via: Via },
  main: { url: string; via: Via; origin: string; venueDir: string },
  primaryUrl: string,
  wait: <T>(what: string, ms: number, probe: () => Promise<T | undefined>) => Promise<T>,
): Promise<Answer> {
  const usedIds = await readOutside(main.venueDir, async (store) => [
    ...(await store.venue.select({ id: nodes.id }).from(nodes)).map((row) => row.id),
    ...((await readNodeMembership(store.venue))?.body.nodes.map((node) => node.nodeId) ?? []),
  ]);
  const draw = drawDistinctBoxName(usedIds);
  const onSpare = failingOnNameClash(
    (path, init) =>
      fetch(`${spare.url}${path}`, {
        ...spare.via,
        method: init.method ?? "POST",
        headers: {
          "content-type": "application/json",
          origin: spare.url,
          ...(init.handle === undefined ? {} : { "x-waitron-join-handle": init.handle }),
        },
        ...(init.body === undefined ? {} : { body: JSON.stringify(init.body) }),
      }),
    draw.names,
  );

  const approve = async ({ code, handle }: { code: string; handle: string }) => {
    const managing = await managementHeaders(main.url, main.origin, main.via);
    const onMain = (path: string, body?: unknown) =>
      fetch(`${main.url}${path}`, {
        ...main.via,
        method: body === undefined ? "GET" : "POST",
        // The box-join routes take a person's request only from the page at the address it used.
        headers: { ...managing, origin: main.url },
        ...(body === undefined ? {} : { body: JSON.stringify(body) }),
      });
    const servers = await answerOf(await onMain("/management-api/servers"));
    expect(servers.status, JSON.stringify(servers.body)).toBe(200);
    const listed = (servers.body as { joinRequests: { id: string }[] }).joinRequests;
    expect(listed, JSON.stringify(listed)).toHaveLength(1);
    const requestId = listed[0]!.id;
    const checked = await onMain(`/management-api/box-joins/${requestId}/check`, {});
    if (checked.status !== 200) {
      const dismissed = await answerOf(
        await onMain(`/management-api/box-joins/${requestId}/dismiss`, {}),
      );
      expect(dismissed.status, JSON.stringify(dismissed.body)).toBe(204);
      const cancelled = await onSpare("/setup-api/join/cancel", { handle });
      expect(cancelled.status, await cancelled.text()).toBe(204);
      return checked;
    }
    expect(await checked.json()).toEqual({ code, newConfirmed: true });
    const approved = await answerOf(
      await onMain(`/management-api/box-joins/${requestId}/approve`, {}),
    );
    const clash = nameClashFailure(refusalCode(approved.body), draw.names);
    if (clash !== undefined) throw clash;
    expect(approved.status, JSON.stringify(approved.body)).toBe(202);
    return undefined;
  };

  try {
    return await answerOf(
      await joinThenFinish(onSpare, primaryUrl, { approve, wait, waitMs: LINK_WAIT_MS }),
    );
  } finally {
    draw.restore();
  }
}

/**
 * Waits until the spare on `stateDir` has no adoption pending and its page at `spareUrl`, read under
 * the venue's authority (`via`), is the mirror's closed page.
 */
export async function waitForMirrorStart(
  wait: <T>(what: string, ms: number, probe: () => Promise<T | undefined>) => Promise<T>,
  stateDir: string,
  spareUrl: string,
  via: Via,
): Promise<void> {
  let lastFetchError: unknown;
  await wait("the spare to start as a mirror", MIRROR_WAIT_MS, async () => {
    if (existsSync(join(stateDir, PENDING_ADOPTION_FILE))) return undefined;
    try {
      const page = await fetch(`${spareUrl}/`, via);
      const text = await page.text();
      lastFetchError = undefined;
      return text.includes("This is the venue’s spare box") ? true : undefined;
    } catch (error) {
      // The spare is between starts, or answers under an authority the venue's does not verify.
      lastFetchError = error;
      return undefined;
    }
  }).catch((error: unknown) => {
    if (lastFetchError === undefined) throw error;
    throw new Error(
      `${String(error)}; the spare's last fetch failed with ${describeError(lastFetchError)}`,
      { cause: error },
    );
  });
}

export function runSpareJoinScenario(fixture: SpareJoinFixture): Promise<void> {
  return withCapturedStdout((log) => runCaptured(fixture, log));
}

/** The scenario, with `log` holding every line this process writes to stdout as it arrives. */
async function runCaptured(fixture: SpareJoinFixture, log: readonly string[]): Promise<void> {
  const { bucket, scratch, signal } = fixture;
  const clock = stageClock(fixture.record, signal);
  const sockets = watchConnections();
  let releaseCopy = (): void => {};
  const copyHold = new Promise<void>((resolve) => {
    releaseCopy = resolve;
  });
  const boxes: TestBox[] = [];
  const retained: RetainedHttpListener[] = [];
  let adoption: ReturnType<typeof adoptRetainedListeners> | undefined;
  let closeViaM: (() => Promise<void>) | undefined;
  let closeViaS: (() => Promise<void>) | undefined;
  const closeAll = (): Promise<unknown[]> => closeBoxes(boxes);
  let abortClose: Promise<unknown[]> | undefined;
  const onAbort = (): void => {
    abortClose = closeAll();
  };
  signal?.addEventListener("abort", onAbort, { once: true });
  const failures: unknown[] = [];
  const wait = <T>(what: string, ms: number, probe: () => Promise<T | undefined>) =>
    waitUntil(what, ms, probe, signal, WAIT_POLL_MS);
  const parsed: LogLine[] = [];
  let parsedUpTo = 0;
  /** The logger's lines so far, each parsed once. */
  const logSoFar = (): LogLine[] => {
    parsed.push(...logLines(log.slice(parsedUpTo)));
    parsedUpTo = log.length;
    return parsed;
  };
  /** The log's lines from `from` on, so a line written before a phase cannot satisfy it. */
  const linesSince = (from: number): LogLine[] => logSoFar().slice(from);
  const shutdown = await pairedShutdownScenario(scratch, fixture.litestreamBin);
  try {
    clock.begin("probe");
    const migrationsRoot = await copyMigrations(scratch);
    const mainListener = await retainHttpListener();
    retained.push(mainListener);
    const spareListener = await retainHttpListener("0.0.0.0");
    retained.push(spareListener);
    const storeListener = await retainHttpListener(spareListener.host);
    retained.push(storeListener);
    const portM = mainListener.port;
    const portS = spareListener.port;
    const storeS = storeListener.port;
    const storeLoopbackS = await freePort();
    const boxEnv = (dirs: BoxDirs, port: number): NodeJS.ProcessEnv => ({
      ...bootEnv(dirs, port, migrationsRoot, fixture.litestreamBin),
      WAITRON_VERSITYGW_BIN: fixture.versitygwBin,
      // The advertised origin: each box puts its own name in place of `waitron.local`.
      WAITRON_MANAGEMENT_ORIGIN: `https://${BOX_HOSTNAME}:${port}`,
      WAITRON_MANAGEMENT_RP_ID: BOX_HOSTNAME,
    });

    const dirsM = await boxDirs(scratch, "box-m");
    const m = await provisionStreamBox({
      dirs: dirsM,
      advertisedOrigin: `https://${BOX_HOSTNAME}:${portM}`,
      modulesJson: MODULES_M,
      venue: {
        request: VENUE_M,
        modules: enabledModules(ALL_MODULES, parseModuleConfig(MODULES_M, ALL_MODULES)),
      },
    });
    const till = await seedCounterTill(dirsM.venue, m);
    // The host's time service is synchronised, so M's start is not held for its time.
    const mainSeams: StartServerSeams = {
      boxHost: synchronisedBoxHost(),
      stream: { spawn: shutdown.spawn },
      spareSettings: { checkMs: SETTINGS_CHECK_MS, retryMs: SETTINGS_RETRY_MS },
    };
    const boxM = new TestBox(dirsM, portM, boxEnv(dirsM, portM), mainSeams);
    boxes.push(boxM);
    const dirsS = await boxDirs(scratch, "box-s");
    const spareAnnouncements: MdnsAnswer[] = [];
    let delayChart = false;
    let delayConfirmation = false;
    let chartDelivered = false;
    const boxS = new TestBox(
      dirsS,
      portS,
      {
        ...boxEnv(dirsS, portS),
        WAITRON_ENV: "preproduction",
        WAITRON_HTTP_HOST: spareListener.host,
        WAITRON_BOX_ADDRESSES: "192.0.2.10",
        WAITRON_SPARE_STORE_PORT: String(storeS),
        WAITRON_SPARE_STORE_LOOPBACK_PORT: String(storeLoopbackS),
      },
      // S's copy attempts wait until M has restarted in the middle of S's join.
      {
        spareCopy: { hold: copyHold },
        observeApp: (app) => {
          app.use("/api/node/membership", async (c, next) => {
            if (delayChart) return c.json({ accepted: false }, 503);
            await next();
            if (delayConfirmation && c.res.status === 200) chartDelivered = true;
          });
          app.use("/api/node/peer-status", async (c, next) =>
            delayConfirmation && chartDelivered ? c.body(null, 503) : next(),
          );
        },
        mainSilence: { intervalMs: 1_000, silentAfterMs: 0 },
        mdnsSocket: () => ({
          on: () => {},
          respond: ({ answers }, sent?: unknown) => {
            spareAnnouncements.push(...answers);
            if (typeof sent === "function") sent();
          },
          destroy: (done) => done?.(),
        }),
      },
    );
    boxes.push(boxS);

    const urlM = `https://127.0.0.1:${portM}`;
    const workingOrderId = randomUUID();
    adoption = adoptRetainedListeners([mainListener, spareListener]);
    const sellingOnM = (async () => {
      await boundedStart(boxM.start(), "M's first start");
      const caM = await readFile(join(dirsM.state, "tls", "ca.crt"), "utf8");
      const { via: viaM, close } = httpsVia(caM);
      closeViaM = close;
      const health = await fetchHealthOk(`${urlM}/health`, viaM);
      const healthBody = (await health.json()) as { tradingAvailable?: unknown };
      expect(healthBody.tradingAvailable, JSON.stringify(healthBody)).not.toBe(false);

      const sold = await fetch(`${urlM}/api/working-orders/${workingOrderId}/payments`, {
        ...viaM,
        method: "POST",
        headers: {
          "content-type": "application/json",
          cookie: till.cookie,
          [PERSON_HEADER]: till.personId,
        },
        body: JSON.stringify({
          dining: "eat_in",
          submissionId: workingOrderId,
          kind: "share",
          shareOf: 1,
          method: "cash",
          tendered: "5.00",
          basket: { zoneId: till.zoneId, lines: [{ menuItemId: till.menuItemId, quantity: "1" }] },
        }),
      });
      expect(sold.status, await sold.text()).toBe(200);
      expect(saleOf(dirsM.venue, workingOrderId)).toBe(true);
      return { viaM };
    })();
    // S's setup start reads nothing of M's, so it runs while M starts and sells. Both settle before
    // either failure is thrown, so cleanup never runs while M's branch can still open a client.
    const [selling, settingUp] = await Promise.allSettled([
      sellingOnM,
      boundedStart(boxS.start(), "S's setup start"),
    ]);
    if (selling.status === "rejected") throw selling.reason;
    if (settingUp.status === "rejected") throw settingUp.reason;
    expect(adoption.adopted.size).toBe(2);
    await adoption.bound;
    adoption.restore();
    const { viaM } = selling.value;
    const urlS = `https://127.0.0.1:${portS}`;
    const caS = await readFile(join(dirsS.state, "tls", "ca.crt"), "utf8");
    // In setup S answers under its own authority; once it adopts, under the venue's, M's.
    const { via: viaS, close } = httpsVia(caS);
    closeViaS = close;

    // M's address is the one its chart gives it, at its own name; S reaches it through the lookup.
    const addressM = ownContactUrl(boxM.origin, m.nodeId);
    expect(new URL(addressM).hostname).not.toBe(BOX_HOSTNAME);

    const adopt = () =>
      adoptFrom(
        { url: urlS, via: viaS },
        { url: urlM, via: viaM, origin: boxM.origin, venueDir: dirsM.venue },
        addressM,
        wait,
      );

    clock.begin("spare-refused-no-key");
    const beforeNoKey = await joinState(dirsM.venue, m.nodeId);
    const filesBeforeNoKey = await filesUnder(dirsS.state);
    const noKey = await adopt();
    expect(noKey.status, JSON.stringify(noKey.body)).toBe(409);
    expect(noKey.body).toEqual({ error: { code: "backup.recovery_key_missing", params: {} } });
    expect(await joinState(dirsM.venue, m.nodeId)).toEqual(beforeNoKey);
    expect(await filesUnder(dirsS.state)).toEqual(filesBeforeNoKey);

    // M gets its key and its bucket copy while it is down: a real Save is refused against
    // versitygw (`encryption_ignored`), and the join checks for a bucket copy before a key.
    await boxM.stopForRestart();
    const firstBackupKey = heldBackupKey(decodeMasterKeyCode(m.nodeSecret));
    await switchOnStreaming(dirsM, bucket, firstBackupKey);
    await boundedStart(boxM.start(), "M's start with its bucket copy");
    await fetchHealthOk(`${urlM}/health`, viaM);

    clock.begin("spare-refused");
    const bucketStore = createS3ObjectStore(bucket);
    const pointer = await wait(
      "M's pointer in the bucket",
      POINTER_WAIT_MS,
      async () => (await readPointer(bucketStore, m.streamId)) ?? undefined,
    );
    expect(pointer.pointer.body.generation).toEqual(expect.any(String));
    const before = await joinState(dirsM.venue, m.nodeId);
    const refused = await adopt();
    expect(refused.status, JSON.stringify(refused.body)).toBe(409);
    expect(refused.body).toEqual({ error: { code: "mirror.bucket_stream_active", params: {} } });
    expect(await joinState(dirsM.venue, m.nodeId)).toEqual(before);

    clock.begin("bucket-stopped");
    const managing = await managementHeaders(urlM, boxM.origin, viaM);
    const keys: string[] = [firstBackupKey.key];
    const rotate = async (): Promise<string> => {
      const rotated = await fetch(`${urlM}/api/backup/rotate`, {
        ...viaM,
        method: "POST",
        // A key change is taken only from the page at the address it used.
        headers: { ...managing, origin: urlM },
        body: JSON.stringify({ masterKey: m.nodeSecret }),
      });
      expect(rotated.status, await rotated.text()).toBe(200);
      const recoveryKey = (await readBackupSettings(dirsM.state))?.WAITRON_BACKUP_RECOVERY_KEY;
      expect(keys).not.toContain(recoveryKey);
      keys.push(recoveryKey!);
      const digest = await backupSettingsDigestIn(dirsM.state);
      expect(digest).toEqual(expect.any(String));
      return digest!;
    };
    /**
     * Waits for S's `backup.env` to have `digest`, M's; a timeout says which of `keys` S holds, by
     * its place in `keys`, never its text.
     */
    const spareHolds = (digest: string, when: string) =>
      wait(`S's backup settings to match M's ${when}`, SETTINGS_WAIT_MS, async () =>
        (await backupSettingsDigestIn(dirsS.state)) === digest ? true : undefined,
      ).catch(async (error: unknown) => {
        const held = (await readBackupSettings(dirsS.state))?.WAITRON_BACKUP_RECOVERY_KEY;
        throw new Error(
          `${String(error)}; S holds key ${held === undefined ? "none" : keys.indexOf(held)} of ${keys.length}`,
          { cause: error },
        );
      });
    const stopped = await fetch(`${urlM}/api/backup/stream`, {
      ...viaM,
      method: "DELETE",
      headers: managing,
    });
    const stoppedView = (await stopped.json()) as { configured?: unknown };
    expect(stopped.status, JSON.stringify(stoppedView)).toBe(200);
    expect(stoppedView.configured).toBe(false);

    clock.begin("spare-join");
    const restartsBeforeJoin = boxS.restarts;
    const logAtJoin = logSoFar().length;
    adoption = adoptRetainedListeners([storeListener]);
    const joined = await adopt();
    expect(joined.status, JSON.stringify(joined.body)).toBe(200);
    expect(joined.body).toMatchObject({ adopted: true, restarting: true });
    // The key S's bundle carried is no longer M's.
    const digestAtJoin = await rotate();
    const link = await readOutside(dirsM.venue, (reader) =>
      wait("M's pair link to reach streaming", LINK_WAIT_MS, async () => {
        const current = await readPairLink(reader.node, m.nodeId);
        return current?.state === "streaming" ? current : undefined;
      }),
    );
    expect(link.role).toBe("streams");
    expect(adoption.adopted.has(storeListener.port)).toBe(true);
    await adoption.bound;
    adoption.restore();
    const nodeIdS = link.peerNodeId;

    clock.begin("main-restart-mid-join");
    expect(boxS.restarts - restartsBeforeJoin).toBe(SPARE_RESTARTS_AT_ADOPT);
    const serverBeforeRestart = boxM.server;
    const restartsM = boxM.restarts;
    await boxM.restartNow();
    expect(boxM.restarts - restartsM).toBe(1);
    expect(boxM.server).not.toBe(serverBeforeRestart);
    await fetchHealthOk(`${urlM}/health`, viaM);
    expect(linesSince(logAtJoin).filter((line) => line.event === "spare.first_copy_ready")).toEqual(
      [],
    );
    const beforeCopy = await fetch(`${urlM}/api/box/health`, {
      ...viaM,
      headers: { ...(await managementHeaders(urlM, boxM.origin, viaM)), "x-waitron-live": "1" },
    });
    expect(beforeCopy.status).toBe(200);
    expect(await beforeCopy.json()).toMatchObject({
      shutdown: { available: false, phase: "idle" },
    });
    releaseCopy();

    clock.begin("spare-copy");
    const restartsBeforeCopy = boxS.restarts;
    const logAtCopy = logSoFar().length;
    const ready = await wait("S's spare.first_copy_ready", COPY_WAIT_MS, async () =>
      linesSince(logAtCopy).find((line) => line.event === "spare.first_copy_ready"),
    );
    console.log(`spare join: first copy ${String(ready.bytes)} bytes, ${String(ready.ms)} ms`);
    await waitForMirrorStart(wait, dirsS.state, urlS, viaM);
    await spareHolds(digestAtJoin, "after the rotation at the join");
    const node = await fetch(`${urlS}/api/node`, viaM);
    expect(await node.json()).toMatchObject({ acceptingSales: false });
    for (const event of ["spare.first_copy_placed", "adoption.established"])
      expect(linesSince(logAtCopy).map((line) => line.event)).toContain(event);
    expect(boxS.restarts - restartsBeforeCopy).toBe(SPARE_RESTARTS_AFTER_FIRST_COPY);
    expect(saleOf(dirsS.venue, workingOrderId)).toBe(true);
    expect(nodeKeyIn(dirsS.venue, nodeIdS)).toBe(link.peerPublicKey);
    expect(nodeKeyIn(dirsM.venue, nodeIdS)).toBe(link.peerPublicKey);

    clock.begin("start-check");
    const logAtCheck = logSoFar().length;
    const lookupsAtCheck = boxM.lookups.length;
    const connectedAtCheck = sockets.connected.length;
    await boxM.restartNow();
    // The start check runs before M's restart finishes; the test asks only M in this phase, and
    // M's pair stream goes to S's store port.
    const duringRestart = sockets.connected.slice(connectedAtCheck);
    expect(duringRestart, JSON.stringify(duringRestart)).toContainEqual({
      address: "127.0.0.1",
      port: portS,
    });
    await fetchHealthOk(`${urlM}/health`, viaM);
    const chartM = (await readOutside(dirsM.venue, (store) => readNodeMembership(store.venue)))
      ?.body;
    const entryS = chartM?.nodes.find((entry) => entry.nodeId === nodeIdS);
    expect(entryS === undefined ? undefined : new URL(entryS.contactUrl).hostname).toBe(
      boxHostnameFor(nodeIdS),
    );
    const checks = linesSince(logAtCheck).filter((line) => line.event === "handover.start_check");
    expect(checks.map(({ result, peers }) => ({ result, peers }))).toEqual([
      { result: "proceed", peers: [{ nodeId: nodeIdS, answer: "=", counted: true }] },
    ]);
    expect(boxM.lookups.slice(lookupsAtCheck)).toContain(boxHostnameFor(nodeIdS));

    clock.begin("loopback-only");
    sockets.stop();
    console.log(`spare join: addresses reached ${JSON.stringify([...sockets.addresses])}`);
    expect([...sockets.addresses].filter((address) => !isLoopback(address))).toEqual([]);
    expect(sockets.addresses.size).toBeGreaterThan(0);

    clock.begin("backup-settings");
    await spareHolds(await rotate(), "after a rotation");
    await boxS.stopForRestart();
    const logAtStop = logSoFar().length;
    const digestWhileStopped = await rotate();
    // M must fail a send while S is down, or S's start could come before M's next check.
    await wait("M to fail to send while S is stopped", SETTINGS_WAIT_MS, async () =>
      linesSince(logAtStop).find((line) => line.event === "spare-settings.send_failed"),
    );
    await boundedStart(boxS.start(), "S's start after it was stopped");
    await spareHolds(digestWhileStopped, "after a rotation while S was stopped");
    const keyLines = log.filter((line) => keys.some((key) => line.includes(key)));
    expect(keyLines).toEqual([]);
    expect(keys).toHaveLength(4);

    clock.begin("spare-print-agent");
    // The test's request reaches S from loopback, as S's own print agent's does.
    const enrolled = await fetch(`${urlS}/api/node/enrol-self`, {
      ...viaM,
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ name: "spare agent" }),
    });
    const enrolBody = (await enrolled.json()) as { token?: unknown };
    expect(enrolled.status, JSON.stringify(enrolBody)).toBe(201);
    expect(enrolBody.token).toEqual(expect.any(String));
    const token = enrolBody.token as string;
    const agentM = await readOutside(dirsM.venue, (store) => authenticateAgent(store.venue, token));
    expect(
      firstRowIn(dirsM.venue, "select node_id from print_agents where id = ?", agentM.agentId)
        ?.node_id,
    ).toBe(nodeIdS);
    const pulled = await fetch(`${urlM}/print-api/agent/jobs`, {
      ...viaM,
      method: "POST",
      headers: { "content-type": "application/json", authorization: `Bearer ${token}` },
      body: JSON.stringify({}),
    });
    const pullBody = (await pulled.json()) as { nodeId?: unknown; jobs?: unknown };
    expect(pulled.status, JSON.stringify(pullBody)).toBe(200);
    expect(pullBody).toMatchObject({ nodeId: m.nodeId, jobs: [] });
    clock.begin("main-address-change");
    const mainAddress = async () => {
      const response = await fetch(`${urlS}/api/node/main`, viaM);
      expect(response.status).toBe(200);
      return (await response.json()) as { mainUrl: string; silentForMs: number | null };
    };
    expect(await mainAddress()).toEqual({ mainUrl: addressM, silentForMs: null });
    const newListener = await retainHttpListener();
    retained.push(newListener);
    const announcementsAtStop = spareAnnouncements.length;
    await boxM.close();
    await wait("S to answer for the shared name while M is down", ADDRESS_UPDATE_MS, async () =>
      spareAnnouncements
        .slice(announcementsAtStop)
        .find(({ name, ttl }) => name === BOX_HOSTNAME && ttl > 0),
    );
    let answeredSpare = false;
    const movedBox = new TestBox(dirsM, newListener.port, boxEnv(dirsM, newListener.port), {
      ...mainSeams,
      waitingStart: { intervalMs: WAIT_POLL_MS },
      observeApp: (app) => {
        app.use("/api/node/peer-status", async (c, next) => {
          await next();
          if (c.res.status === 200) answeredSpare = true;
        });
      },
    });
    boxes.push(movedBox);
    delayChart = true;
    adoption = adoptRetainedListeners([newListener]);
    await boundedStart(movedBox.start(), "M's start on its new address");
    expect(adoption.adopted.has(newListener.port)).toBe(true);
    await adoption.bound;
    adoption.restore();
    const movedUrl = `https://127.0.0.1:${newListener.port}`;
    const waiting = await fetch(`${movedUrl}/api/node`, viaM);
    expect(waiting.status).toBe(200);
    expect(await mainAddress()).toMatchObject({ mainUrl: addressM });
    expect(await waiting.json()).toMatchObject({ acceptingSales: false, term: chartM!.term });
    const logAtConfirmation = logSoFar().length;
    delayConfirmation = true;
    delayChart = false;
    const expectedUrl = `https://${boxHostnameFor(m.nodeId)}:${newListener.port}`;
    await expect
      .poll(async () => (await mainAddress()).mainUrl, {
        timeout: ADDRESS_UPDATE_MS,
        interval: WAIT_POLL_MS,
      })
      .toBe(expectedUrl);
    await wait("M's signed check to wait for S's confirmation", ADDRESS_UPDATE_MS, async () =>
      linesSince(logAtConfirmation).find(
        (line) => line.event === "handover.start_check" && line.result === "wait",
      ),
    );
    expect(await (await fetch(`${urlS}/api/node`, viaM)).json()).toMatchObject({
      term: chartM!.term + 1,
    });
    expect(await (await fetch(`${movedUrl}/api/node`, viaM)).json()).toMatchObject({
      acceptingSales: false,
      term: chartM!.term,
    });
    delayConfirmation = false;
    await expect
      .poll(async () => (await fetch(`${movedUrl}/api/node`, viaM)).json(), {
        timeout: ADDRESS_UPDATE_MS,
        interval: WAIT_POLL_MS,
      })
      .toMatchObject({ nodeId: m.nodeId, acceptingSales: true, term: chartM!.term + 1 });
    await wait("M to answer S and S to withdraw the shared name", ADDRESS_UPDATE_MS, async () =>
      answeredSpare &&
      spareAnnouncements
        .slice(announcementsAtStop)
        .some(({ name, ttl }) => name === BOX_HOSTNAME && ttl === 0)
        ? true
        : undefined,
    );
    expect(await mainAddress()).toEqual({ mainUrl: expectedUrl, silentForMs: null });

    clock.begin("paired-shutdown");
    await shutdown.run({
      url: movedUrl,
      headers: await managementHeaders(movedUrl, movedBox.origin, viaM),
      firstRowIn,
      via: viaM,
      stateDir: dirsM.state,
      venueDir: dirsM.venue,
      signal,
    });
    clock.end("ok");
  } catch (error) {
    clock.end("failed");
    failures.push(error);
  } finally {
    sockets.stop();
    releaseCopy();
    signal?.removeEventListener("abort", onAbort);
    if (abortClose !== undefined) failures.push(...(await abortClose));
    failures.push(...(await closeAll()));
    await shutdown.close().catch((error: unknown) => failures.push(error));
    adoption?.restore();
    for (const held of retained) {
      if (held.server.listening) await held.close().catch((error: unknown) => failures.push(error));
    }
    await closeViaM?.().catch(() => {});
    await closeViaS?.().catch(() => {});
  }
  if (failures.length === 1) throw failures[0];
  if (failures.length > 1) throw new AggregateError(failures, "spare join failed");
}
