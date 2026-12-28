import { invoiceTable, venueDb } from "../test/start-again-held-fixture.js";
import * as setup from "../test/start-again-held-fixture.js";
import { heldSetup } from "../test/held-setup-database.js";
import * as copies from "./venue-private-copy.js";
import { secureSetupPost } from "../test/hour-first-fiscal.js";
import { startAgainAttempt } from "@waitron/provisioning/testing/start-again-attempt";
import {
  START_AGAIN_MARKER_FILE,
  START_AGAIN_SET_ASIDE_DIR,
  setAsideDestinations,
} from "@waitron/provisioning";
import { readdir } from "node:fs/promises";
import { checkpointed, damagePages } from "../test/damaged-database.js";
import { unchangedVenue, foreignWal, foreignHotJournal } from "../test/foreign-journal.js";
import { dirname, join } from "node:path";
import { FIRST_SETUP_FILE, TRADING_ENV_FILE, TLS_JOINED_FILE } from "@waitron/store";
import { openVenueDatabase } from "@waitron/db";
import { classifyBootFailure } from "./boot-failure.js";
import { readRestoreFlow, updateRestoreFlow } from "./restore-flow.js";
import { runStagedRestore, readRestoreAdminVerifiers } from "./restore-request.js";
import { DatabaseSync } from "node:sqlite";
import { copyFileSync } from "node:fs";
import { mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { expect, it, vi } from "vitest";
import { resolveFirstSetupEntry } from "./first-setup-entry.js";
import { runEntry, startServerOrFirstSetupResolution } from "./node-entry.js";
import { readRecoveryState, writeRecoveryState } from "./recovery-state.js";

const first = "https://box.test/setup-api/first-setup";
async function confirmRecovery(app: import("hono").Hono, mayHaveSales: boolean) {
  const { inspectionId, revision, ownerGeneration } = await (
    await app.request(first + "/resolution")
  ).json();
  return secureSetupPost(app, first + "/resolution/recover", {
    method: "POST",
    headers: { "Sec-Fetch-Site": "same-origin", "Content-Type": "application/json" },
    body: JSON.stringify({
      inspectionId,
      revision,
      ownerGeneration,
      mayHaveSales,
      confirmed: true,
    }),
  });
}

it.each(["complete", "partial"])(
  "rechecks a sale beside an early attempt (%s read)",
  async (kind) => {
    const f = await heldSetup({ invoices: 1 });
    const { roots } = await startAgainAttempt(join(f.roots.stateDir, "early"));
    await rm(join(roots.venueDir, START_AGAIN_MARKER_FILE));
    const file = join(roots.venueDir, "venue.db");
    await writeFile(file + "-journal", "leftover");
    const restart = vi.fn();
    const entry = await resolveFirstSetupEntry(roots, {}, restart);
    if (entry.kind !== "resolution") throw new Error(entry.kind);
    const check = async () => (await entry.app.request(first + "/status")).json();
    expect(await check()).toMatchObject({ mayHaveSales: false });
    await rm(file + "-journal");
    copyFileSync(venueDb(f), file);
    if (kind === "partial") damagePages(file, "opening_hours");
    const before = await readFile(file);
    const response = await confirmRecovery(entry.app, false);
    expect(response.status).toBe(409);
    expect(await response.json()).toMatchObject({ error: { code: "setup.attempt_conflict" } });
    expect((await readFile(file)).equals(before)).toBe(true);
    expect(await setup.exists(join(roots.stateDir, START_AGAIN_SET_ASIDE_DIR))).toBe(false);
    expect(restart).not.toHaveBeenCalled();
    expect(await check()).toEqual({
      claimed: true,
      resolution: true,
      mayHaveSales: true,
      ...(kind === "partial" ? { damage: "sales" } : { damage: "settings", unsentRecords: 1 }),
    });
  },
);

it("keeps a damaged sales file and its log together on confirmed Move", async () => {
  const f = await heldSetup();
  const file = venueDb(f);
  await writeFile(file, "x");
  foreignWal(file + "-wal", "page-1");
  const log = await readFile(file + "-wal");
  const entry = await resolveFirstSetupEntry(f.roots, {}, vi.fn());
  if (entry.kind !== "resolution") throw new Error(entry.kind);
  expect(await (await entry.app.request(first + "/status")).json()).toEqual({
    claimed: true,
    resolution: true,
    mayHaveSales: true,
    damage: "sales",
  });
  expect((await confirmRecovery(entry.app, true)).status).toBe(200);
  const [folder] = await readdir(join(f.roots.stateDir, START_AGAIN_SET_ASIDE_DIR));
  const saved = join(f.roots.stateDir, setAsideDestinations(folder!).venue, "venue.db");
  expect(await readFile(saved, "utf8")).toBe("x");
  expect(await readFile(saved + "-wal")).toEqual(log);
});

it.each(["ENOSPC", "EIO"])("journal copy failure %s leaves Move unavailable", async (code) => {
  const f = await heldSetup({ invoices: 1 });
  const entry = await resolveFirstSetupEntry(f.roots, {});
  if (entry.kind !== "resolution") throw new Error(entry.kind);
  await writeFile(venueDb(f) + "-journal", "leftover");
  const original = copies.copyVenueFiles;
  using copy = vi.spyOn(copies, "copyVenueFiles");
  copy.mockImplementation((...args) =>
    args[1].includes("waitron-setup-holdings-")
      ? Promise.reject(Object.assign(new Error("copy"), { code }))
      : original(...args),
  );
  expect(await (await entry.app.request(first + "/status")).json()).toEqual({
    claimed: true,
    resolution: true,
    mayHaveSales: true,
    moveUnavailable: true,
    diskFull: code === "ENOSPC",
  });
});

it.each([
  ["empty", false],
  ["sold", true],
  ["missing", true],
  ["damaged", true],
] as const)(
  "committed setup with %s database reports the risk to sales",
  async (kind, mayHaveSales) => {
    const f = await heldSetup({ invoices: kind === "sold" ? 1 : 0 });
    const file = venueDb(f);
    if (kind === "missing") await rm(file);
    if (kind === "damaged") await writeFile(file, "broken database");
    const entry = await resolveFirstSetupEntry(f.roots, {});
    if (entry.kind !== "resolution") throw new Error(entry.kind);
    const reply = await entry.app.request("/setup-api/first-setup/status");
    expect(await reply.json()).toMatchObject({ resolution: true, mayHaveSales });
  },
);

it("a finished setup opens the same invoice after a busy read", async () => {
  const f = await heldSetup({ status: "complete", invoices: 1 });
  const file = venueDb(f);
  const db = new DatabaseSync(file);
  const query = 'select * from "' + invoiceTable + '"';
  const invoices = db.prepare(query).all();
  expect(invoices).toHaveLength(1);
  const entry = await (async () => {
    try {
      db.exec("pragma locking_mode=exclusive; begin exclusive");
      expect(() => {
        const reader = new DatabaseSync(file, { readOnly: true });
        try {
          reader.prepare(query).all();
        } finally {
          reader.close();
        }
      }).toThrow(/locked/);
      const close = DatabaseSync.prototype.close;
      const release = vi.spyOn(DatabaseSync.prototype, "close").mockImplementationOnce(function (
        this: DatabaseSync,
      ) {
        close.call(this);
        db.exec("rollback");
        db.close();
      });
      try {
        const entry = await resolveFirstSetupEntry(f.roots, {});
        expect(release).toHaveBeenCalled();
        return entry;
      } finally {
        release.mockRestore();
      }
    } finally {
      if (db.isOpen) db.close();
    }
  })();
  if (entry.kind !== "normal") throw new Error(entry.kind);
  await entry.run(async (held) => {
    expect(held).toBe(true);
    const opened = new DatabaseSync(file);
    try {
      expect(opened.prepare(query).all()).toEqual(invoices);
    } finally {
      opened.close();
    }
  });
  await writeFile(file + "-journal", "leftover");
  await expect(entry.run(async () => {})).rejects.toMatchObject({
    code: "setup.attempt_uncertain",
  });
});

it.each(["complete", "committed"] as const)(
  "foreign log leaves %s database untouched",
  async (status) => {
    const f = await heldSetup({ status, invoices: 1 });
    const file = venueDb(f);
    checkpointed(file);
    const original = await readFile(file);
    foreignWal(file + "-wal", "other-pages");
    expect((await resolveFirstSetupEntry(f.roots, {})).kind).toBe("resolution");
    expect(original.equals(await readFile(file))).toBe(true);
  },
);

it("a foreign journal still leaves the finished database untouched", async () => {
  const f = await heldSetup({ status: "complete", invoices: 1 });
  const file = venueDb(f);
  const original = await readFile(file);
  foreignHotJournal(file + "-journal", "empty-original");
  expect((await resolveFirstSetupEntry(f.roots, {})).kind).toBe("resolution");
  expect(await readFile(file)).toEqual(original);
});

it.each(["complete", "committed"] as const)("persistent damage after %s", async (status) => {
  const f = await heldSetup({ status });
  const file = venueDb(f);
  const intact = await readFile(file);
  await writeFile(file, "broken database");
  const exit = vi.fn();
  const log = vi.fn();
  const serveRecovery = vi.fn(async () => {});
  const startServer = vi.fn(async () => {
    const db = new DatabaseSync(file);
    try {
      db.prepare("select * from sqlite_schema").all();
    } finally {
      db.close();
    }
    throw new Error("expected damage");
  });
  const start = () =>
    runEntry({
      ...f.roots,
      args: [],
      baseEnv: {},
      spareBytes: 0,
      exit,
      serveRecovery,
      startServer,
      readRecoveryState,
      writeRecoveryState,
      log,
      loadBoxEnv: async () => ({}),
      assertNotAhead: async () => {},
      installShutdownHandlers: vi.fn(),
      scheduleStayedUp: vi.fn(),
      serveStartClockWaiting: async () => {
        throw new Error("unexpected clock wait");
      },
    });
  if (status === "complete") {
    await start();
    expect(serveRecovery).toHaveBeenCalledOnce();
    expect(exit).not.toHaveBeenCalled();
    await rm(f.roots.stateDir + "/flows/setup", { recursive: true });
    await expect(start()).rejects.toThrow(/not a database/);
    expect(startServer).toHaveBeenCalledOnce();
  } else {
    const blocker = new DatabaseSync(f.roots.venueDir + "/venue.lock");
    blocker.exec("begin immediate");
    try {
      await start();
    } finally {
      blocker.close();
    }
    expect(exit).toHaveBeenCalledWith(0);
    expect(log).toHaveBeenCalledWith("warn", "setup.retrying_inspection");
    await start();
    expect(exit).toHaveBeenCalledTimes(1);
    expect(serveRecovery).toHaveBeenCalledTimes(1);
    expect(startServer).not.toHaveBeenCalled();
    expect(await readFile(file, "utf8")).toBe("broken database");
    await writeFile(file, intact);
    await start();
    expect((await readRecoveryState(f.roots.stateDir)).setupRetried).toBeUndefined();
    return;
  }
  expect(await readFile(file, "utf8")).toBe("broken database");
});

it("a readable journal from an older copy cannot undo a later committed menu", async () => {
  const f = await heldSetup({ status: "complete", invoices: 1 });
  const file = venueDb(f);
  const db = new DatabaseSync(file);
  try {
    db.exec(
      "pragma journal_mode=delete; insert into menus (id,name,created_at,updated_at) values ('probe','before','2026','2026')",
    );
    db.exec(
      "pragma synchronous=off; pragma cache_size=2; begin; update menus set name='interrupted' where id='probe'; create table interrupted as select randomblob(4000) from sqlite_schema",
    );
    copyFileSync(file + "-journal", file + ".old");
    db.exec("rollback; update menus set name='after' where id='probe'");
  } finally {
    db.close();
  }
  copyFileSync(file + ".old", file + "-journal");
  const entry = await resolveFirstSetupEntry(f.roots, {});
  if (entry.kind === "normal")
    await entry.run(async () => {
      const opened = new DatabaseSync(file);
      try {
        expect(opened.prepare("select name from menus where id='probe'").get()).toEqual({
          name: "after",
        });
      } finally {
        opened.close();
      }
    });
  expect(entry.kind).toBe("resolution");
});

it("only the crash log holds the three invoices", async () => {
  const f = await heldSetup({ status: "complete", crash: { walBytes: 8000, invoices: 3 } });
  const file = venueDb(f);
  copyFileSync(file, file + ".alone");
  for (const name of [file + ".alone", file]) {
    using db = new DatabaseSync(name);
    const invoices = db.prepare('select * from "' + invoiceTable + '"').all();
    expect(invoices).toHaveLength(name === file ? 3 : 0);
  }
});

it.each(["empty", "one byte", "missing", "journal", "missing journal"])(
  "protects pending pages beside a short database (%s)",
  async (shape) => {
    const journal = shape.includes("journal");
    const f = await heldSetup({
      status: "complete",
      ...(!journal && { crash: { walBytes: 8000, invoices: 3 } }),
    });
    const file = venueDb(f);
    if (journal) foreignHotJournal(file + "-journal", "rolls-back");
    if (shape.startsWith("missing")) await rm(file);
    else await writeFile(file, shape === "one byte" ? "x" : "");
    const unchanged = unchangedVenue(file);
    for (const setup of [true, false]) {
      if (!setup) await rm(join(f.roots.stateDir, FIRST_SETUP_FILE));
      const exit = vi.fn();
      const startServer = vi.fn();
      const serveRecovery = vi.fn(async (app: import("hono").Hono) => {
        const reply = await app.request("/setup-api/first-setup/status");
        expect(reply.status).toBe(200);
        expect(await reply.json()).toMatchObject({
          resolution: true,
          mayHaveSales: true,
          damage: "sales",
        });
      });
      await runEntry({
        ...f.roots,
        args: [],
        baseEnv: {},
        spareBytes: 0,
        exit,
        startServer,
        serveRecovery,
        readRecoveryState,
        writeRecoveryState,
        log: vi.fn(),
        loadBoxEnv: async () => ({}),
        installShutdownHandlers: vi.fn(),
        scheduleStayedUp: vi.fn(),
        serveStartClockWaiting: vi.fn(),
      });
      unchanged();
      expect(serveRecovery).toHaveBeenCalledOnce();
      expect(exit).not.toHaveBeenCalled();
      expect(startServer).not.toHaveBeenCalled();
    }
    const database = shape.startsWith("missing") ? "missing" : "unreadable";
    const expected = { database, emptyDatabase: false };
    expect(await f.host.resolution.inspectFirstSetupDatabase()).toMatchObject(expected);
    unchanged();
    expect(await f.host.resolution.inspectFirstSetupResolution()).toMatchObject(expected);
    unchanged();
    await expect(readRestoreAdminVerifiers(file)).rejects.toMatchObject({
      code: "provisioning.database_unreachable",
    });
    unchanged();
    const opening = openVenueDatabase(f.roots.venueDir);
    await expect(opening).rejects.toThrow(/incomplete venue database/i);
    expect(await opening.catch(classifyBootFailure)).toBe("provisioning.database_unreachable");
    unchanged();
  },
);

it("keeps the missing-file confirmation reachable for unfinished setup with a journal", async () => {
  const f = await setup.missingHeldDatabase();
  foreignHotJournal(venueDb(f) + "-journal", "rolls-back");
  const unchanged = unchangedVenue(venueDb(f));
  const entry = await resolveFirstSetupEntry(f.roots, {});
  if (entry.kind !== "resolution") throw new Error(entry.kind);
  expect(await (await entry.app.request("/setup-api/status")).json()).toMatchObject({
    needs: ["first-setup-resolution"],
  });
  expect((await f.host.resolution.inspectFirstSetupResolution()).database).toBe("missing");
  unchanged();
  await setup.startAgainMissing(f);
});

it.each(["staged", "placing"] as const)(
  "allows a confirmed %s restore to resume before opening",
  async (phase) => {
    const f = await setup.missingHeldDatabase();
    const { stateDir } = f.roots;
    await setup.startAgainMissing(f);
    await setup.stageFreshRestore(f, { ...f.archive, outcome: await setup.hourAfterWipe(f) });
    if (phase === "placing")
      await updateRestoreFlow(stateDir, { ...(await readRestoreFlow(stateDir))!, phase });
    foreignWal(venueDb(f) + "-wal", "page-1");
    const unchanged = unchangedVenue(venueDb(f));
    expect((await resolveFirstSetupEntry(f.roots, {})).kind).toBe("normal");
    unchanged();
    expect(await runStagedRestore(f.archive.restore)).toBe(true);
    expect(await setup.exists(venueDb(f))).toBe(true);
  },
);

it("recovers when the venue folder is a file", async () => {
  const f = await heldSetup();
  expect(await resolveFirstSetupEntry({ ...f.roots, venueDir: venueDb(f) }, {})).toMatchObject({
    kind: "refused",
    code: "provisioning.database_unreachable",
  });
});

it.each(["empty", "missing", "invalid", "pages", "log", "short"])(
  "checks the original page count before first creation (%s)",
  async (shape) => {
    const f = await setup.missingHeldDatabase();
    await rm(join(f.roots.stateDir, FIRST_SETUP_FILE));
    const file = venueDb(f);
    if (shape !== "missing") await writeFile(file, shape === "short" ? "x" : "");
    const header = Buffer.alloc(512);
    if (shape !== "invalid")
      header.write("00000000000000000000000056545360000000000000020000001000", "hex");
    if (shape === "pages") header.writeUInt32BE(1, 16);
    if (shape === "missing") foreignHotJournal(file + "-journal", "empty-original");
    else await writeFile(file + "-journal", header);
    if (shape === "log") foreignWal(file + "-wal", "page-1");
    const unchanged = unchangedVenue(file);
    const entry = await resolveFirstSetupEntry(f.roots, {});
    if (shape === "empty" || shape === "missing") {
      expect(entry.kind).toBe("normal");
      const db = await openVenueDatabase(f.roots.venueDir);
      await db.close();
      expect((await readFile(file)).length).toBeGreaterThan(0);
    } else {
      expect(entry.kind).toBe("resolution");
      unchanged();
    }
  },
);

it.each(["short venue", "empty venue", "damaged node", "damaged node without setup"])(
  "direct entry serves recovery choices for %s",
  async (kind) => {
    const f = await heldSetup({ status: "complete", invoices: kind === "empty venue" ? 0 : 2 });
    const { stateDir, venueDir } = f.roots;
    if (kind === "short venue") {
      await writeFile(venueDb(f), "x");
      foreignWal(venueDb(f) + "-wal", "page-1");
    } else {
      await writeFile(join(venueDir, "node.db"), Buffer.alloc(512, 42));
      if (kind.includes("without")) await rm(join(stateDir, FIRST_SETUP_FILE));
    }
    const before = await readFile(venueDb(f));
    const unchanged = unchangedVenue(venueDb(f));
    const startServer = vi.fn(async () => ({ close: async () => {} }));
    const serveResolution = vi.fn(async (app: import("hono").Hono) => {
      const reply = await app.request("/setup-api/first-setup/status");
      expect(reply.status).toBe(200);
      expect(await reply.json()).toEqual({
        claimed: true,
        resolution: true,
        mayHaveSales: true,
        damage: kind === "short venue" ? "sales" : "settings",
        ...(!["short venue", "empty venue"].includes(kind) && { unsentRecords: 2 }),
      });
      return { close: async () => {} };
    });
    const handle = await startServerOrFirstSetupResolution(
      { WAITRON_STATE_DIR: stateDir, WAITRON_VENUE_DIR: venueDir },
      {},
      { startServer, serveResolution },
    );
    await handle.close();
    expect(startServer).not.toHaveBeenCalled();
    expect(serveResolution).toHaveBeenCalledOnce();
    if (kind === "short venue") unchanged();
    else {
      expect((await readFile(venueDb(f))).equals(before)).toBe(true);
      expect(await readFile(venueDb(f) + "-wal")).toHaveLength(0);
    }
  },
);

it("checking a healthy node before startup leaves no new logs", async () => {
  const f = await heldSetup({ status: "complete" });
  const unchanged = unchangedVenue(join(f.roots.venueDir, "node.db"));
  expect((await resolveFirstSetupEntry(f.roots, {})).kind).toBe("normal");
  unchanged();
});

it("continues an interrupted first creation with an empty node file", async () => {
  const f = await heldSetup({ status: "complete" });
  await rm(join(f.roots.stateDir, FIRST_SETUP_FILE));
  await rm(venueDb(f));
  const db = new DatabaseSync(venueDb(f));
  db.exec("vacuum");
  db.close();
  await writeFile(join(f.roots.venueDir, "node.db"), "");
  expect((await resolveFirstSetupEntry(f.roots, {})).kind).toBe("normal");
  await writeFile(join(f.roots.stateDir, TRADING_ENV_FILE), "WAITRON_NODE_ID=existing");
  expect((await resolveFirstSetupEntry(f.roots, {})).kind).toBe("resolution");
});

it("keeps a joined box off the sales page unless the venue identifies it as main", async () => {
  const f = await heldSetup({ status: "complete", invoices: 1 });
  const joined = join(f.roots.stateDir, TLS_JOINED_FILE);
  await mkdir(dirname(joined), { recursive: true });
  await writeFile(joined, "{}");
  const node = join(f.roots.venueDir, "node.db");
  await writeFile(node, Buffer.alloc(512, 42));
  const id = (await f.host.store.readResumable())!.state.frozen.nodeId;
  await rm(join(f.roots.stateDir, FIRST_SETUP_FILE));
  expect((await resolveFirstSetupEntry(f.roots, { WAITRON_NODE_ID: "spare" })).kind).toBe(
    "refused",
  );
  expect((await resolveFirstSetupEntry(f.roots, { WAITRON_NODE_ID: id })).kind).toBe("resolution");
});

it("checks a damaged node with an unusable log on a copy and logs the stop", async () => {
  const f = await heldSetup({ status: "complete" });
  const node = join(f.roots.venueDir, "node.db");
  await writeFile(node, Buffer.alloc(512, 42));
  await writeFile(node + "-wal", "broken");
  const unchanged = unchangedVenue(node);
  const log = vi.fn();
  expect((await resolveFirstSetupEntry(f.roots, {}, undefined, log)).kind).toBe("resolution");
  expect(log).toHaveBeenCalledWith(
    "warn",
    "recovery.serving_refused_start",
    expect.objectContaining({ file: "node.db" }),
  );
  unchanged();
});
