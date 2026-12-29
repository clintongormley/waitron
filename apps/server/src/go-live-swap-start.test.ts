import { existsSync } from "node:fs";
import * as fs from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join, relative } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { masterKeyId } from "@waitron/credentials";
import { lockVenueDatabase } from "@waitron/db";
import {
  goBackToPractice,
  incomingPieces,
  openGoLiveSwap,
  writeGoLiveSwap,
  type GoLiveSwap,
} from "@waitron/provisioning";
import { codeOf } from "@waitron/server-kit";
import { AppError } from "@waitron/shared";
import { expect, it, onTestFinished, vi } from "vitest";
import { loadBoxEnv } from "./box-env.js";
import { createGoLiveKeep, type KeepIo } from "./go-live-keep.js";
import type { EntryDeps } from "./node-entry-deps.js";
import { runEntry } from "./node-entry.js";
import { FRESH, readRecoveryState, writeRecoveryState } from "./recovery-state.js";
import { PLANTED_SECRETS } from "./testing/planted-secrets.js";

type Owner = "practice" | "live";
const NEW = "go-live/live";
const NOTE = "go-live/pack-not-received.json";
const ASIDE = "go-live/practice";
const PIECES = ["venue/venue.db", "venue/node.db", "trading.env", "flows"];
const ENVIRONMENTS = { practice: "preproduction", live: "production" };
const slot = (owner: Owner) =>
  `disk-root/${masterKeyId(Buffer.from(`${owner}'s key`)).toString("hex")}`;

/** A practice box with a live build beside it. */
async function box() {
  const stateDir = await fs.realpath(await fs.mkdtemp(join(tmpdir(), "go-live-start-")));
  const venueDir = join(stateDir, "venue");
  const at = (path: string) => join(stateDir, path);
  onTestFinished(async () => {
    for (const path of ["go-live", `${NEW}/venue`]) await fs.chmod(at(path), 0o700).catch(() => {});
    await fs.rm(stateDir, { recursive: true, force: true });
  });
  const put = async (path: string, content = path) => {
    await fs.mkdir(dirname(at(path)), { recursive: true });
    await fs.writeFile(at(path), content);
  };
  const restaurants: [Owner, string][] = [
    ["practice", ""],
    ["live", `${NEW}/`],
  ];
  for (const [owner, folder] of restaurants) {
    const environment = ENVIRONMENTS[owner];
    await put(`${folder}trading.env`, `WAITRON_NODE_ID=${owner}\nWAITRON_ENV=${environment}\n`);
    await put(`${folder}flows/kept`);
    for (const file of ["venue.db", "node.db"]) {
      await put(`${folder}venue/${file}`, "");
      const db = new DatabaseSync(at(`${folder}venue/${file}`));
      db.exec("create table master_keys (number integer, public_key blob)");
      db.prepare("insert into master_keys values (1, ?)").run(Buffer.from(`${owner}'s key`));
      if (file === "node.db") db.exec(`create table box as select '${owner}' as node_id`);
      else
        db.exec(`create table nodes as select '${owner}' as id;
          create table deployment as select 1 as id, '${environment}' as environment`);
      db.close();
    }
  }
  const write = async (to: GoLiveSwap["to"]) =>
    to === "practice"
      ? goBackToPractice(
          { stateDir, venueDir },
          async () => false,
          async () => {},
        )
      : writeGoLiveSwap(stateDir, {
          ...{ version: 1, to, practiceNodeId: "practice", liveNodeId: "live" },
          incoming: await incomingPieces(stateDir, to),
        });
  const start = async (deps: Partial<EntryDeps> = {}) => {
    const startServer = vi.fn<EntryDeps["startServer"]>(async () => ({ close: async () => {} }));
    const serveRecovery = vi.fn<EntryDeps["serveRecovery"]>(async () => {});
    const log = vi.fn();
    const baseEnv = { WAITRON_CREDENTIALS_KEY: PLANTED_SECRETS.credentialsKey };
    await runEntry({
      ...{ args: [], baseEnv, stateDir, venueDir, spareBytes: 0, startServer, log },
      ...{ loadBoxEnv, readRecoveryState, writeRecoveryState, serveRecovery, exit: vi.fn() },
      ...{ assertNotAhead: async () => {}, scheduleStayedUp: () => {} },
      installShutdownHandlers: () => {},
      statfs: async () => ({ bavail: Number.MAX_SAFE_INTEGER, frsize: 1 }),
      serveStartClockWaiting: () => Promise.reject(new Error("no restore waits here")),
      ...deps,
    });
    const [page, options] = serveRecovery.mock.calls[0] ?? [];
    const html = await (await page?.request("/"))?.text();
    const report = await (await page?.request("/recovery-api/report"))?.text();
    const started = startServer.mock.calls.map(([env]) => env.WAITRON_NODE_ID);
    return { started, page, options, html, report, log };
  };
  /** Every file but the ones a start writes for itself. */
  const files = async () =>
    (await fs.readdir(stateDir, { recursive: true, withFileTypes: true }))
      .map((entry) => relative(stateDir, join(entry.parentPath, entry.name)))
      .filter((path) => !/^logs|^recovery\.|^venue\/venue\.(lock|holder)/.test(path))
      .sort();
  return { stateDir, at, there: (path: string) => existsSync(at(path)), put, write, start, files };
}

it("starts live from the swap file, once the moves are no longer refused", async () => {
  const { start, at, there, write } = await box();
  await write("live");
  await fs.chmod(at(`${NEW}/venue`), 0o500);
  for (let n = 0; n < 2; n++) {
    const { started, report } = await start();
    expect(started).toEqual([]);
    expect(report).toContain("go_live.swap_unfinished");
    expect(report).toContain("EACCES venue/venue.db");
    expect(there(`${NEW}/venue/venue.db`)).toBe(true);
  }
  await fs.chmod(at(`${NEW}/venue`), 0o700);

  for (let n = 0; n < 2; n++) expect((await start()).started).toEqual(["live"]);
  expect(there(`${ASIDE}/venue/venue.db`)).toBe(true);
});

it.each([
  { found: "an unreadable swap file", out: [], swap: "not json", full: false },
  { found: "no swap file and all of practice out", out: PIECES, full: false },
  { found: "no swap file and only the last sales out", out: ["venue/venue.db-wal"], full: false },
  { found: "the same on a full disk", out: ["venue/venue.db-wal"], full: true },
])("offers at most another try for $found, and moves nothing", async ({ out, swap, full }) => {
  const { start, at, put, files } = await box();
  await put("venue/venue.db-wal");
  await put("flows/restore/admin-verifiers", '["a hash"]');
  await put("go-live/swap.json", swap);
  if (swap === undefined) await fs.rm(at("go-live/swap.json"));
  await fs.mkdir(at(`${ASIDE}/venue`), { recursive: true });
  for (const piece of out) await fs.rename(at(piece), at(`${ASIDE}/${piece}`));
  const before = await files();
  const writeRecoveryState = () => Promise.reject(Object.assign(new Error(), { code: "ENOSPC" }));
  const noRoom = { statfs: async () => ({ bavail: 1, frsize: 1 }), writeRecoveryState };

  const { started, page, options, html, report } = await start(full ? noRoom : {});

  expect(started).toEqual([]);
  expect(report).toContain(full ? "storage.disk_full" : "go_live.swap_unfinished");
  const forms = html!.match(/<form[^>]*>/g);
  expect(forms).toEqual(full ? null : [expect.stringContaining("/recovery-api/retry")]);
  for (const path of ["reset", "restore/discard", "environment/start-again"])
    expect((await page!.request(`/recovery-api/${path}`, { method: "POST" })).status).toBe(404);
  expect(options).toMatchObject({ notSetUp: false });
  expect(await files()).toEqual(before);
});

it("starts practice and deletes a live build that no swap file names, once it can", async () => {
  const { start, at, there } = await box();
  await fs.chmod(at("go-live"), 0o500);
  const { started, log } = await start();
  expect(started).toEqual(["practice"]);
  expect(log).toHaveBeenCalledWith("warn", "go_live.build_not_deleted", { errorCode: "EACCES" });
  await fs.chmod(at("go-live"), 0o700);

  expect((await start()).started).toEqual(["practice"]);
  expect(there(NEW)).toBe(false);
});

it.each([
  { look: "finds the build", started: ["live"], failed: undefined },
  { look: "is refused the folder", started: [], failed: "go_live.swap_unfinished" },
  { look: "finds no build", started: [], failed: "go_live.swap_unfinished" },
])("never starts practice once a server saves live as the first look $look", async (row) => {
  const { start, at, there, write } = await box();
  const late = row.look === "finds no build";
  if (late) await fs.rename(at(NEW), at("built"));
  const lockVenue = async (database: string) => {
    if (there("go-live/swap.json")) return lockVenueDatabase(database);
    if (late) await fs.rename(at("built"), at(NEW));
    await write("live");
    if (row.look === "is refused the folder")
      throw new AppError("provisioning.database_in_use", { database });
    return lockVenueDatabase(database);
  };
  const startServer = vi.fn<EntryDeps["startServer"]>(async () => ({ close: async () => {} }));

  const failed = await start({ lockVenue, startServer }).then(() => undefined, codeOf);
  expect(startServer.mock.calls.map(([env]) => env.WAITRON_NODE_ID)).toEqual(row.started);
  expect(failed).toBe(row.failed);
  expect((await start()).started).toEqual(["live"]);
});

it("ends a way back that was cut after its last move, once all of practice is in", async () => {
  const { stateDir, start, at, there, put, write } = await box();
  await write("live");
  await start();
  await write("practice");
  for (const piece of PIECES) {
    await fs.rm(at(piece), { recursive: true, force: true });
    await fs.rename(at(`${ASIDE}/${piece}`), at(piece));
  }
  for (const owner of ["practice", "live"] as const) await put(slot(owner));
  await writeRecoveryState(stateDir, { ...FRESH, failures: 3 });
  await put(`${ASIDE}/backup.env`);
  await put(NOTE);
  expect((await start()).started).toEqual([]);
  expect(there("go-live/swap.json")).toBe(true);
  await fs.rm(at(`${ASIDE}/backup.env`));
  // Live's failed starts, left in place, would serve the page instead of practice.
  await writeRecoveryState(stateDir, { ...FRESH, failures: 3 });

  expect((await start()).started).toEqual(["practice"]);
  expect(["go-live", slot("practice"), slot("live")].map(there)).toEqual([false, true, false]);
});

/** Changes the restaurant that is about to come in. */
type Fault = (incoming: (path: string) => string, there: (path: string) => string) => Promise<void>;
const othersOwn =
  (piece: string): Fault =>
  (incoming, there) =>
    fs.copyFile(there(piece), incoming(piece));
const changed =
  (sql: string): Fault =>
  async (incoming) => {
    using db = new DatabaseSync(incoming("venue/venue.db"));
    db.exec(sql);
  };
const inTradingEnv =
  (find: RegExp, other: (owner: Owner) => string): Fault =>
  async (incoming) => {
    const text = await fs.readFile(incoming("trading.env"), "utf8");
    const owner = text.includes("=live\n") ? "practice" : "live";
    await fs.writeFile(incoming("trading.env"), text.replace(find, other(owner)));
  };
const FAULTS: [string, string, Fault][] = [
  ["the other's node.db", "venue/node.db", othersOwn("venue/node.db")],
  ["the other's venue.db", "venue/venue.db", othersOwn("venue/venue.db")],
  ["a venue.db without its box", "venue/venue.db", changed("update nodes set id = 'a stranger'")],
  ["a venue.db without a stamp", "venue/venue.db", changed("delete from deployment")],
  ["the other's box in trading.env", "trading.env", inTradingEnv(/(?<=_ID=).*/, (own) => own)],
  [
    "the other's environment in trading.env",
    "trading.env",
    inTradingEnv(/(?<=_ENV=).*/, (own) => ENVIRONMENTS[own]),
  ],
];
it.each(
  (["live", "practice"] as const).flatMap((to) => FAULTS.map((row) => [to, ...row] as const)),
)("refuses to start %s with %s, each time", async (to, _name, piece, fault) => {
  const { start, at, there, write } = await box();
  if (to === "practice") {
    await write("live");
    expect((await start()).started).toEqual(["live"]);
  }
  await fault((path) => at(`${to === "live" ? NEW : ASIDE}/${path}`), at);
  await write(to);

  for (let n = 0; n < 2; n++) {
    const { started, report } = await start();
    expect(started).toEqual([]);
    expect(report).toContain("go_live.swap_unfinished");
    expect(report).toContain(`wrong ${piece}`);
    expect(there("go-live/swap.json")).toBe(true);
  }
});

it("starts live again after a crash, with a new master key and a second box, and changes no file", async () => {
  const { start, at, put, write, files } = await box();
  await put(`${NEW}/${slot("live")}`);
  await write("live");
  await start();
  await fs.rm(at(slot("live")));
  await put("disk-root/00000000000000aa");
  const db = new DatabaseSync(at("venue/venue.db"));
  db.exec(`pragma journal_mode = wal; insert into nodes values ('a spare box');
    delete from master_keys; insert into master_keys values (2, 'a new key')`);
  // What a server killed now leaves: its last rows only in the side file.
  const left = ["venue/venue.db", "venue/venue.db-wal", "venue/venue.db-shm"];
  const contents = await Promise.all(left.map((path) => fs.readFile(at(path))));
  db.close();
  await Promise.all(left.map((path, n) => fs.writeFile(at(path), contents[n]!)));
  const before = await files();

  expect((await start()).started).toEqual(["live"]);

  expect(await files()).toEqual(before);
  expect(await Promise.all(left.map((path) => fs.readFile(at(path))))).toEqual(contents);
});

it("checks nothing once live has opened, not even the box that trading.env names", async () => {
  const { stateDir, start, at, put, write, files } = await box();
  await write("live");
  await start();
  await openGoLiveSwap(stateDir, "live");
  await fs.copyFile(at(`${ASIDE}/venue/node.db`), at("venue/node.db"));
  await put("trading.env", "WAITRON_NODE_ID=restored\nWAITRON_ENV=production\n");
  const before = await files();
  expect((await start()).started).toEqual(["restored"]);
  expect(await files()).toEqual(before);
});

const FILES = ["venue/venue.db", "venue/node.db"];
const noIndex = (wal: string) => fs.rm(wal.replace(/wal$/, "shm"));
const cutShort = (wal: string) => fs.truncate(wal, 32);
const zeroed = async (wal: string) => fs.writeFile(wal, Buffer.alloc((await fs.stat(wal)).size));
it.each([
  { found: "no shared-memory file", harm: noIndex },
  { found: "a side file cut short", harm: cutShort },
  { found: "a side file full of zeros", harm: zeroed },
])("starts live after a power cut left $found, and still refuses the other's", async ({ harm }) => {
  const { start, at, write } = await box();
  /** What a power cut leaves of a database in use. */
  const cut = async (from: string, to: string) => {
    const kept = await fs.readFile(at(from));
    using db = new DatabaseSync(at(from));
    db.exec("pragma journal_mode = wal; vacuum");
    const parts = ["", "-wal", "-shm"];
    const used = await Promise.all(parts.map((part) => fs.readFile(at(from + part))));
    db.close();
    await fs.writeFile(at(from), kept);
    await Promise.all(parts.map((part, n) => fs.writeFile(at(to + part), used[n]!)));
    await harm(at(`${to}-wal`));
  };
  await write("live");
  await start();
  for (const file of FILES) await cut(file, file);
  const left = FILES.flatMap((file) => [file, `${file}-wal`]);
  const read = () => Promise.all(left.map((path) => fs.readFile(at(path))));
  const before = await read();

  expect((await start()).started).toEqual(["live"]);
  expect(await read()).toEqual(before);

  // `node.db` first: the check reads it last.
  for (const file of [...FILES].reverse()) {
    await cut(`${ASIDE}/${file}`, file);
    expect((await start()).report).toContain(`wrong ${file}`);
  }
});

const BUILD = "scratch/go-live";
const built = (at: (path: string) => string) => ({
  ...{ folder: at(BUILD), practiceNodeId: "practice", nodeId: "live", pack: undefined },
});
/** A practice box whose live build is ready to be saved. `before` runs ahead of each step on the
 * disk, `sync <path>` or `rename <path>`, and may refuse it. */
async function readyToSave() {
  const made = await box();
  const { stateDir, at } = made;
  await fs.mkdir(at("scratch"));
  await fs.rename(at(NEW), at(BUILD));
  await fs.rmdir(at("go-live"));
  const hook: { before: (step: string) => Promise<void> } = { before: async () => {} };
  const step = (name: string, path: string) => hook.before(`${name} ${relative(stateDir, path)}`);
  const io: KeepIo = {
    reachDisk: (path) => step("sync", path),
    rename: async (from, to) => (await step("rename", from), fs.rename(from, to)),
  };
  const log = vi.fn();
  const keep = createGoLiveKeep({ stateDir, venueDir: at("venue") }, log, io);
  return { ...made, hook, keep, log, save: () => keep.save(built(at)) };
}
type Ready = Awaited<ReturnType<typeof readyToSave>>;
const LAST_SYNC = "sync go-live";

const refuse = (refused: string) => (box: Ready) => {
  box.hook.before = async (step) => {
    if (step === refused) throw Object.assign(new Error(), { code: "EIO" });
  };
};
/** Takes the right to write in a folder away just before the restart mark and the swap file. */
const lock = (folder: string) => (box: Ready) => {
  const { at, hook } = box;
  onTestFinished(() => fs.chmod(at(folder), 0o700));
  hook.before = async (step) => {
    if (step === LAST_SYNC && box.there(NEW)) await fs.chmod(at(folder), 0o500);
  };
};
it.each<[string, string, (box: Ready) => void, string?]>([
  ["the new folder", "EIO", refuse("sync ")],
  ["a file of the build", "EIO", refuse(`sync ${BUILD}/venue/venue.db`)],
  ["the rename", "EIO", refuse(`rename ${BUILD}`)],
  ["scratch", "EIO", refuse("sync scratch")],
  ["the restart mark", "EACCES", lock(""), ""],
  ["the swap file", "EACCES", lock("go-live"), "go-live"],
])("a cut or a refusal at %s leaves practice", async (_step, code, arrange, locked) => {
  for (const cleared of [false, true]) {
    const box = await readyToSave();
    const { at, there, start, keep, save } = box;
    arrange(box);
    await expect(save()).rejects.toMatchObject({ code });
    if (locked !== undefined) await fs.chmod(at(locked), 0o700);
    if (cleared) {
      for (let n = 0; n < 2; n++) await keep.clear();
      expect([NEW, NOTE, "stop-mark.json"].map(there)).toEqual([false, false, false]);
    }
    expect(there("go-live/swap.json")).toBe(false);
    expect((await start()).started).toEqual(["practice"]);
    expect(there(NEW)).toBe(false);
  }
});

it("writes the swap file only once all of live and both folders are on the disk", async () => {
  const { stateDir, at, there, hook, save, start } = await readyToSave();
  const steps: string[] = [];
  hook.before = async (step) => {
    steps.push(step);
    expect(there("go-live/swap.json")).toBe(false);
    if (step === LAST_SYNC) expect(there(NOTE)).toBe(true);
    // The engine refuses a second connection of this process as it would another process.
    using other = new DatabaseSync(at("venue/venue.lock"));
    expect(() => other.exec("begin immediate")).toThrow("locked");
  };
  const names = await fs.readdir(at(BUILD), { recursive: true });
  await save();

  const sorted = (paths: string[]) => [...paths].sort();
  const moved = steps.indexOf(`rename ${BUILD}`);
  expect(steps[0]).toBe("sync ");
  const synced = steps.slice(0, moved).filter((step) => step.startsWith(`sync ${BUILD}`));
  expect(sorted(synced)).toEqual(
    sorted([`sync ${BUILD}`, ...names.map((name) => `sync ${BUILD}/${name}`)]),
  );
  for (const [n, step] of synced.entries())
    expect(synced.slice(n + 1).filter((later) => later.startsWith(`${step}/`))).toEqual([]);
  expect(sorted(steps.slice(moved + 1))).toEqual(["sync go-live", "sync scratch"]);
  expect(there("stop-mark.json")).toBe(true);
  const note = { masterKeyId: slot("live").split("/")[1] };
  expect(JSON.parse(await fs.readFile(at(NOTE), "utf8"))).toEqual(note);
  (await lockVenueDatabase(join(stateDir, "venue"))).release();
  expect((await start()).started).toEqual(["live"]);
});

it("counts as saved once the swap file is there, though its folder does not reach the disk", async () => {
  const { at, there, hook, log, save, start } = await readyToSave();
  // The folder can be written in, and not be opened to flush it.
  hook.before = async (step) => {
    if (step === LAST_SYNC && there(NEW)) await fs.chmod(at("go-live"), 0o300);
  };
  await save();
  expect(log).toHaveBeenCalledWith("warn", "go_live.swap_not_flushed", { errorCode: "EACCES" });
  await fs.chmod(at("go-live"), 0o700);
  expect((await start()).started).toEqual(["live"]);
});

it("starts practice after both the save and its undoing fail", async () => {
  const box = await readyToSave();
  lock("go-live")(box);
  await expect(box.save()).rejects.toMatchObject({ code: "EACCES" });
  await expect(box.keep.clear()).rejects.toMatchObject({ code: "EACCES" });
  await fs.chmod(box.at("go-live"), 0o700);
  expect((await box.start()).started).toEqual(["practice"]);
});

it("writes no swap file for a build without node.db", async () => {
  const { at, there, save } = await readyToSave();
  await fs.rm(at(`${BUILD}/venue/node.db`));
  await expect(save()).rejects.toMatchObject({ code: "go_live.swap_unfinished" });
  expect(there("go-live/swap.json")).toBe(false);
});

it("saves over nothing that an earlier swap left, and its undoing leaves that alone", async () => {
  const { put, files, keep, save } = await readyToSave();
  await put(`${ASIDE}/venue/venue.db-wal`);
  await put("stop-mark.json");
  const before = await files();
  await keep.clear();
  await expect(save()).rejects.toMatchObject({ reason: "swap_file_lost" });
  await keep.clear();
  expect(await files()).toEqual(before);
});
