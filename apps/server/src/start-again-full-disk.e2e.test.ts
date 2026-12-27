// Needs its own filesystem of 64 MiB or less: the folder WAITRON_FULL_DISK_ROOT/start-again names, or on
// macOS a disk image the harness makes with hdiutil (`./testing/full-disk.ts`). Without one each case
// is reported SKIPPED; with CI=true or WAITRON_REQUIRE_TEST_TOOLS=1 it FAILS instead (testing-guide.md,
// "The full-disk start tests run on a small filesystem").
import { realpathSync } from "node:fs";
import { readdir, stat, writeFile } from "node:fs/promises";
import { Socket } from "node:net";
import { join } from "node:path";
import { TLSSocket } from "node:tls";
import type { Hono } from "hono";
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import {
  SPARE_SPACE_FILE,
  openImmutable,
  START_AGAIN_SET_ASIDE_DIR,
  setAsideDestinations,
} from "@waitron/provisioning";
import { heldSetup } from "../test/held-setup-database.js";
import { foreignHotJournal } from "../test/foreign-journal.js";
import { diskSnapshot, startAgainUnchanged } from "../test/start-again-deleted.js";
import "./testing/hour-test-clock.js";
import { loadBoxEnv } from "./box-env.js";
import { resolveFirstSetupEntry } from "./first-setup-entry.js";
import { runEntry } from "./node-entry.js";
import { FRESH, readRecoveryState, writeRecoveryState } from "./recovery-state.js";
import { REQUIRE_FULL_DISK, openSmallDisk, type SmallDisk } from "./testing/full-disk.js";
import { SPARE_SPACE_BYTES } from "./spare-space.js";

let opened: ReturnType<typeof openSmallDisk> | undefined;
let disk: SmallDisk | undefined;

// Runs after useVenueDb's own beforeAll, registered when the fixture is imported, so the suite's
// database stays off the small disk and only each case's folders land on it.
beforeAll(() => {
  opened = openSmallDisk("start-again", 32);
  if (!opened.ok) {
    if (!REQUIRE_FULL_DISK) console.warn(`start-again-full-disk tests SKIPPED: ${opened.reason}`);
    return;
  }
  disk = opened.disk;
  vi.stubEnv("TMPDIR", realpathSync(disk.folder("tmp")));
});
afterEach(() => disk?.unfill());
afterAll(() => {
  vi.unstubAllEnvs();
  disk?.close();
});

function needDisk(ctx: { skip: (note?: string) => never }): SmallDisk {
  if (disk !== undefined) return disk;
  const reason = opened !== undefined && !opened.ok ? opened.reason : "the disk was not opened";
  if (REQUIRE_FULL_DISK) throw new Error(`full-disk tests cannot run: ${reason}`);
  return ctx.skip(reason);
}

const sockets: TLSSocket[] = [];
afterEach(() => {
  for (const socket of sockets.splice(0)) socket.destroy();
});

function tls() {
  const socket = new TLSSocket(new Socket());
  sockets.push(socket);
  return { incoming: { socket } };
}

const ROUTE = "https://box.test/setup-api/first-setup/resolution";

/** The folders `runEntry` hands first-setup resolution when it is given no log folder. */
const spareOption = (roots: { stateDir: string; venueDir: string }) => ({
  stateDir: roots.stateDir,
  venueDir: roots.venueDir,
  logDir: join(roots.stateDir, "logs"),
});

type Inspection = { inspectionId: string; revision: number; ownerGeneration: number };

async function recovery(app: Hono) {
  const { inspectionId, revision, ownerGeneration } = (await (
    await app.request(ROUTE, {}, tls())
  ).json()) as Inspection;
  const ids = { inspectionId, revision, ownerGeneration };
  const body = JSON.stringify({ ...ids, mayHaveSales: false, confirmed: true });
  const headers = { "Content-Type": "application/json" };
  return () => app.request(ROUTE + "/recover", { method: "POST", headers, body }, tls());
}

async function savedVenue(stateDir: string) {
  const [folder] = await readdir(join(stateDir, START_AGAIN_SET_ASIDE_DIR));
  const saved = setAsideDestinations(folder!);
  const venueDir = join(stateDir, saved.venue);
  return (await diskSnapshot({ stateDir: join(stateDir, saved.state), venueDir })).venue;
}

it("on a full disk recovery answers 507 without releasing the spare or moving files", async (ctx) => {
  const small = needDisk(ctx);
  const f = await heldSetup();
  expect(realpathSync(f.roots.venueDir).startsWith(`${process.env.TMPDIR}/`)).toBe(true);
  const spare = join(f.roots.stateDir, SPARE_SPACE_FILE);
  await writeFile(spare, Buffer.alloc(SPARE_SPACE_BYTES, 1));
  const entry = await resolveFirstSetupEntry(
    f.roots,
    { WAITRON_ENV: "preproduction" },
    () => {},
    () => {},
    spareOption(f.roots),
  );
  if (entry.kind !== "resolution") throw new Error("repair app missing");
  small.fill();
  expect(small.free()).toBeLessThan(65_536);
  const recover = await recovery(entry.app);
  const before = await diskSnapshot(f.roots);
  const answer = await recover();
  expect(answer.status, await answer.clone().text()).toBe(507);
  expect(await answer.json()).toMatchObject({ error: { code: "storage.disk_full" } });
  expect(await diskSnapshot(f.roots)).toEqual(before);
  expect((await stat(spare)).size).toBe(SPARE_SPACE_BYTES);
});

describe("on a full disk, a restart", () => {
  async function restart(roots: { stateDir: string; venueDir: string }) {
    const served: Hono[] = [];
    const log = vi.fn();
    await runEntry({
      args: [],
      baseEnv: { WAITRON_ENV: "preproduction", WAITRON_HTTP_LANDING_PORT: "0" },
      stateDir: roots.stateDir,
      venueDir: roots.venueDir,
      loadBoxEnv,
      readRecoveryState,
      writeRecoveryState,
      startServer: () => Promise.reject(new Error("a held setup must not start the server")),
      serveStartClockWaiting: () => Promise.reject(new Error("no restore waits here")),
      serveRecovery: async (app) => {
        served.push(app);
      },
      installShutdownHandlers: () => {},
      scheduleStayedUp: () => {},
      log,
      exit: () => {},
    });
    expect(served).toHaveLength(1);
    return { app: served[0]!, events: log.mock.calls.map((call) => call[1] as string), log };
  }

  it("with the box's spare file, releases it and serves the repair page, where recovery finishes", async (ctx) => {
    const small = needDisk(ctx);
    const f = await heldSetup();
    await writeRecoveryState(f.roots.stateDir, FRESH);
    await writeFile(join(f.roots.stateDir, SPARE_SPACE_FILE), Buffer.alloc(SPARE_SPACE_BYTES, 1));
    small.fill(0);
    expect(small.free()).toBeLessThan(65_536);

    const { app, events } = await restart(f.roots);

    expect(events).toContain("storage.spare_released");
    const status = await app.request("/setup-api/status", {}, tls());
    expect(status.status).toBe(200);
    expect(await status.json()).toMatchObject({ needs: ["first-setup-resolution"] });
    const before = (await diskSnapshot(f.roots)).venue;
    const recover = await recovery(app);
    const answer = await recover();
    expect(answer.status, await answer.clone().text()).toBe(200);
    expect(await savedVenue(f.roots.stateDir)).toMatchObject(before);
    expect(
      (await readdir(f.roots.venueDir)).filter((name) => !/^venue\.(lock|holder)/.test(name)),
    ).toEqual([]);
  });

  /** A crashed setup restarted on a full disk with the box's spare file, and the repair page. */
  async function crashedOnFullDisk(
    small: SmallDisk,
    crash: NonNullable<Parameters<typeof heldSetup>[0]>["crash"],
  ) {
    const f = await heldSetup({ crash });
    await writeRecoveryState(f.roots.stateDir, FRESH);
    const spare = join(f.roots.stateDir, SPARE_SPACE_FILE);
    await writeFile(spare, Buffer.alloc(SPARE_SPACE_BYTES, 1));
    small.fill(0);
    expect(small.free()).toBeLessThan(65_536);
    const { app, events } = await restart(f.roots);
    expect(events).toContain("storage.spare_released");
    await expect(stat(spare)).rejects.toMatchObject({ code: "ENOENT" });
    return { f, app };
  }

  it("with the spare released, inspects and sets aside a crashed setup larger than the spare", async (ctx) => {
    const small = needDisk(ctx);
    const { f, app } = await crashedOnFullDisk(small, {
      databaseBytes: 2_950_000,
      walBytes: 3_000_000,
    });
    const venue = join(f.roots.venueDir, "venue.db");
    const sizes = await Promise.all(
      ["", "-wal", "-shm"].map(async (suffix) => (await stat(`${venue}${suffix}`)).size),
    );
    expect(sizes.reduce((a, b) => a + b)).toBeGreaterThan(9.5 * 1024 * 1024);
    // Taken after the restart, which can itself write the -shm.
    const before = (await diskSnapshot(f.roots)).venue;
    const recover = await recovery(app);
    expect((await diskSnapshot(f.roots)).venue).toEqual(before);
    const startAgain = await recover();
    expect(startAgain.status, await startAgain.clone().text()).toBe(200);
    expect(await savedVenue(f.roots.stateDir)).toMatchObject(before);
    expect(
      (await readdir(f.roots.venueDir)).filter((name) => !/^venue\.(lock|holder)/.test(name)),
    ).toEqual([]);
  });

  it("rejects a stale no-sales choice without changing a crashed database whose invoice is only in the -wal", async (ctx) => {
    const small = needDisk(ctx);
    const { f, app } = await crashedOnFullDisk(small, { walBytes: 100_000, invoices: 1 });
    const venue = join(f.roots.venueDir, "venue.db");
    const mainFileAlone = openImmutable(venue);
    try {
      expect(mainFileAlone.prepare("select count(*) as n from verifactu_records").get()).toEqual({
        n: 0,
      });
    } finally {
      mainFileAlone.close();
    }
    const before = await diskSnapshot(f.roots);
    const unchanged = await startAgainUnchanged(f.roots);
    const recover = await recovery(app);
    const answer = await recover();
    expect(answer.status, await answer.clone().text()).toBe(409);
    expect(await answer.json()).toMatchObject({ error: { code: "setup.attempt_conflict" } });
    await unchanged();
    expect((await diskSnapshot(f.roots)).venue).toEqual(before.venue);
  });

  it("without a spare file, serves the full-disk recovery page and no setup routes", async (ctx) => {
    const small = needDisk(ctx);
    const f = await heldSetup();
    await writeRecoveryState(f.roots.stateDir, FRESH);
    small.fill(0);
    expect(small.free()).toBeLessThan(65_536);

    const { app, events } = await restart(f.roots);

    expect(events).not.toContain("storage.spare_released");
    expect(events).toContain("recovery.serving_disk_full");
    const page = await (await app.request("/", {}, tls())).text();
    expect(page).toContain("The box&#39;s disk is full, so Waitron cannot save anything.");
    expect((await app.request("/setup-api/status", {}, tls())).status).toBe(404);
    expect((await app.request(ROUTE, {}, tls())).status).toBe(404);
  });
});

it("when a journal copy no longer fits, recovery rejects the stale no-sales choice without moving files", async (ctx) => {
  const small = needDisk(ctx);
  // A -journal beside the database sends the read through a private copy in TMPDIR, on the small
  // disk.
  const f = await heldSetup();
  foreignHotJournal(join(f.roots.venueDir, "venue.db-journal"), "rolls-back");
  const entry = await resolveFirstSetupEntry(
    f.roots,
    { WAITRON_ENV: "preproduction" },
    () => {},
    () => {},
    spareOption(f.roots),
  );
  if (entry.kind !== "resolution") throw new Error("repair app missing");
  const recover = await recovery(entry.app);
  // Room for SQLite's own side files but not for the copy: with none at all the inspection's open
  // fails first, and that is already answered as a full disk.
  small.fill(1024 * 1024);
  expect(small.free()).toBeLessThan((await stat(join(f.roots.venueDir, "venue.db"))).size);
  const before = await diskSnapshot(f.roots);
  const answer = await recover();
  expect(answer.status, await answer.clone().text()).toBe(409);
  expect(await answer.json()).toMatchObject({ error: { code: "setup.attempt_conflict" } });
  expect(await diskSnapshot(f.roots)).toEqual(before);
});
