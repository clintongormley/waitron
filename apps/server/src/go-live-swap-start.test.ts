import { existsSync } from "node:fs";
import * as fs from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join, relative } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { masterKeyId } from "@waitron/credentials";
import { lockVenueDatabase } from "@waitron/db";
import { incomingPieces, writeGoLiveSwap, type GoLiveSwap } from "@waitron/provisioning";
import { expect, it, onTestFinished, vi } from "vitest";
import { loadBoxEnv } from "./box-env.js";
import type { EntryDeps } from "./node-entry-deps.js";
import { runEntry } from "./node-entry.js";
import { FRESH, readRecoveryState, writeRecoveryState } from "./recovery-state.js";

type Owner = "practice" | "live";
const NEW = "go-live/live";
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
    writeGoLiveSwap(stateDir, {
      ...{ version: 1, to, practiceNodeId: "practice", liveNodeId: "live" },
      incoming: await incomingPieces(stateDir, to),
    });
  const start = async (deps: Partial<EntryDeps> = {}) => {
    const startServer = vi.fn<EntryDeps["startServer"]>(async () => ({ close: async () => {} }));
    const serveRecovery = vi.fn<EntryDeps["serveRecovery"]>(async () => {});
    const log = vi.fn();
    await runEntry({
      ...{ args: [], baseEnv: {}, stateDir, venueDir, spareBytes: 0, startServer, log },
      ...{ loadBoxEnv, readRecoveryState, writeRecoveryState, serveRecovery, exit: vi.fn() },
      ...{ assertNotAhead: async () => {}, scheduleStayedUp: () => {} },
      installShutdownHandlers: () => {},
      statfs: async () => ({ bavail: Number.MAX_SAFE_INTEGER, frsize: 1 }),
      serveStartClockWaiting: () => Promise.reject(new Error("no restore waits here")),
      ...deps,
    });
    const [page, options] = serveRecovery.mock.calls[0] ?? [];
    const html = await (await page?.request("/"))?.text();
    const started = startServer.mock.calls.map(([env]) => env.WAITRON_NODE_ID);
    return { started, page, options, html, log };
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
    const { started, html } = await start();
    expect(started).toEqual([]);
    expect(html).toContain("go_live.swap_unfinished");
    expect(html).toContain("EACCES venue/venue.db");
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
])("offers only another try for $found, and moves nothing", async ({ out, swap, full }) => {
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

  const { started, page, options, html } = await start(full ? noRoom : {});

  expect(started).toEqual([]);
  expect(html).toContain(full ? "storage.disk_full" : "go_live.swap_unfinished");
  expect(html!.match(/<form[^>]*>/g)).toEqual([expect.stringContaining("/recovery-api/retry")]);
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

it("keeps a build whose swap file is written while the start waits for the venue folder", async () => {
  const { start, there, write } = await box();
  const lockVenue = async (venueDir: string) => {
    if (!there(ASIDE)) await write("live");
    return lockVenueDatabase(venueDir);
  };

  expect((await start({ lockVenue })).started).toEqual(["live"]);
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
    const { started, html } = await start();
    expect(started).toEqual([]);
    expect(html).toContain("go_live.swap_unfinished");
    expect(html).toContain(`wrong ${piece}`);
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
    expect((await start()).html).toContain(`wrong ${file}`);
  }
});
