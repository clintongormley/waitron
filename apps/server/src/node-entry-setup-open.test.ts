import { acceptedByAeat } from "@waitron/fiscal-verifactu/test/write-path-fixtures.js";
import { verifactuRecords } from "@waitron/fiscal-verifactu/src/schema/verifactu-records.js";
import { invoiceTable, venueDb } from "../test/start-again-held-fixture.js";
import * as setup from "../test/start-again-held-fixture.js";
import { heldSetup } from "../test/held-setup-database.js";
import * as handover from "./restore-handover.js";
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
import { FIRST_SETUP_FILE, TLS_JOINED_FILE } from "@waitron/store";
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
const reportEnv = { WAITRON_CREDENTIALS_KEY: Buffer.alloc(32, 7).toString("base64") };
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
    await mkdir(join(roots.stateDir, "logs"), { recursive: true });
    await writeFile(
      join(roots.stateDir, "logs", "waitron.log"),
      JSON.stringify({
        event: "server.boot_failed",
        at: "2025-01-02T03:04:05Z",
        detail: "setup-marker",
      }),
    );
    const report = async (url: string) => (await entry.app.request(url)).text();
    expect(await report("/recovery-api/report")).not.toContain("setup-marker");
    expect(await check()).toMatchObject({ mayHaveSales: false });
    const details = await report("/?report&from-setup&box-language=en-GB");
    expect(details).toContain("Why the last start failed (");
    expect(details).toContain("Setup stopped before it finished");
    expect(await report("/recovery-api/report")).toContain("setup-marker");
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
      ...(kind === "partial"
        ? { salesReadable: false }
        : { salesReadable: true, unsentRecords: 1 }),
    });
    const page = await report("/?report&from-setup&box-language=en-GB");
    expect(page).toContain("The log is not shown because the box could not read its keys.");
    expect(page).not.toContain("setup-marker");
    expect(await report("/recovery-api/report")).not.toContain("setup-marker");
  },
);

it("keeps a damaged sales file and its log together on confirmed Move", async () => {
  const f = await heldSetup();
  const file = venueDb(f);
  await writeFile(file, "x");
  foreignWal(file + "-wal", "page-1");
  const log = await readFile(file + "-wal");
  const entry = await resolveFirstSetupEntry(f.roots, reportEnv, vi.fn());
  if (entry.kind !== "resolution") throw new Error(entry.kind);
  expect(await (await entry.app.request(first + "/status")).json()).toEqual({
    claimed: true,
    resolution: true,
    mayHaveSales: true,
    salesReadable: false,
  });
  const page = await entry.app.request("/?report&from-setup&box-language=en-GB");
  expect(page.status).toBe(200);
  const html = (await page.text()).replaceAll("<wbr>", "");
  expect(html).toContain("Waitron cannot open this restaurant");
  expect(html).toContain("provisioning.database_unreachable");
  expect(html).toContain("Nothing about this failure has been sent to Waitron.");
  const download = await (await entry.app.request("/recovery-api/report")).text();
  expect(download).toContain("Last error: provisioning.database_unreachable");
  expect(html).toContain("<h2>Why the last start failed</h2>");
  expect(download).toContain("was not counted");
  expect(download).toContain("Level: recovery.");
  expect((await confirmRecovery(entry.app, true)).status).toBe(200);
  const [folder] = await readdir(join(f.roots.stateDir, START_AGAIN_SET_ASIDE_DIR));
  const saved = join(f.roots.stateDir, setAsideDestinations(folder!).venue, "venue.db");
  expect(await readFile(saved, "utf8")).toBe("x");
  expect(await readFile(saved + "-wal")).toEqual(log);
  expect(await setup.exists(file)).toBe(false);
  expect(await setup.exists(file + "-wal")).toBe(false);
  expect(await setup.exists(join(f.roots.venueDir, "node.db"))).toBe(false);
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
          salesReadable: false,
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

it.each(["", "broken settings"])(
  "leaves settings alone on ordinary entry (%j)",
  async (contents) => {
    const f = await heldSetup({ status: "complete", invoices: 2 });
    const node = join(f.roots.venueDir, "node.db");
    await writeFile(node, contents);
    const unchanged = unchangedVenue(node);
    expect((await resolveFirstSetupEntry(f.roots, {})).kind).toBe("normal");
    unchanged();
  },
);

it("counts unsent records from the readable copy with a leftover journal", async () => {
  const f = await heldSetup({ status: "complete", invoices: 2 });
  const file = venueDb(f);
  await writeFile(file + "-journal", "leftover");
  const unchanged = unchangedVenue(file);
  const entry = await resolveFirstSetupEntry(f.roots, reportEnv);
  if (entry.kind !== "resolution") throw new Error(entry.kind);
  expect(await (await entry.app.request(first + "/status")).json()).toEqual({
    claimed: true,
    resolution: true,
    mayHaveSales: true,
    salesReadable: true,
    unsentRecords: 2,
  });
  const details = async () =>
    (await entry.app.request("/?report&from-setup&box-language=en-GB")).text();
  expect(await details()).not.toContain("Last failure</dt>");
  using blocked = vi.spyOn(handover, "inspectSetupMove");
  blocked.mockRejectedValueOnce(new Error("blocked"));
  expect(await (await entry.app.request(first + "/status")).json()).toMatchObject({
    moveUnavailable: true,
    salesReadable: true,
  });
  blocked.mockRejectedValueOnce(new Error("second inspection"));
  await entry.app.request(first + "/status");
  const report = await (await entry.app.request("/recovery-api/report")).text();
  expect(report).toContain("Error: blocked");
  expect(report).not.toContain("second inspection");
  expect(report).toContain("Last error: none");
  const html = await details();
  expect(html).toContain("Waitron did not start");
  expect(html).not.toContain("Last failure</dt>");
  expect(html).not.toContain('class="why">Error: blocked');
  unchanged();
});

it("keeps a joined box off the recovery page for a short venue with a log", async () => {
  const f = await heldSetup({ status: "complete", invoices: 1 });
  const joined = join(f.roots.stateDir, TLS_JOINED_FILE);
  await mkdir(dirname(joined), { recursive: true });
  await writeFile(joined, "{}");
  await writeFile(venueDb(f), "x");
  foreignWal(venueDb(f) + "-wal", "page-1");
  expect((await resolveFirstSetupEntry(f.roots, {})).kind).toBe("refused");
});

it("direct entry serves recovery for a short sales file beside a log", async () => {
  const f = await heldSetup({ status: "complete", invoices: 2 });
  const { stateDir, venueDir } = f.roots;
  await writeFile(venueDb(f), "x");
  foreignWal(venueDb(f) + "-wal", "page-1");
  const unchanged = unchangedVenue(venueDb(f));
  const startServer = vi.fn(async () => ({ close: async () => {} }));
  const serveResolution = vi.fn(async (app: import("hono").Hono) => {
    const reply = await app.request("/setup-api/first-setup/status");
    expect(reply.status).toBe(200);
    expect(await reply.json()).toEqual({
      claimed: true,
      resolution: true,
      mayHaveSales: true,
      salesReadable: false,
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
  unchanged();
});

it.each([false, true])(
  "counts newer sales in the log but never an older total (fuller main file %s)",
  async (fuller) => {
    const f = await heldSetup({ crash: { walBytes: 0, invoices: 2 } });
    if (fuller) {
      const file = venueDb(f);
      const wal = await readFile(file + "-wal");
      checkpointed(file);
      // Each sale commits separately. Restore the log only through its first commit.
      const frame = 24 + wal.readUInt32BE(8);
      let offset = 32;
      while (!wal.readUInt32BE(offset + 4)) offset += frame;
      await writeFile(file + "-wal", wal.subarray(0, offset + frame));
    }
    const entry = await resolveFirstSetupEntry(f.roots, {});
    if (entry.kind !== "resolution") throw new Error(entry.kind);
    expect(await (await entry.app.request(first + "/status")).json()).toEqual({
      claimed: true,
      resolution: true,
      mayHaveSales: true,
      salesReadable: true,
      ...(!fuller && { unsentRecords: 2 }),
    });
  },
);

it("omits the unsent count when an older log hides acceptance of the same sales", async () => {
  const f = await heldSetup({ crash: { walBytes: 0, invoices: 2 } });
  const file = venueDb(f);
  const wal = await readFile(file + "-wal");
  checkpointed(file);
  const db = await openVenueDatabase(f.roots.venueDir);
  try {
    const rows = await db.venue.select({ id: verifactuRecords.saleId }).from(verifactuRecords);
    expect(rows).toHaveLength(2);
    for (const sale of rows) await acceptedByAeat(db.venue, sale.id);
  } finally {
    await db.close();
  }
  await writeFile(file + "-wal", wal);
  const entry = await resolveFirstSetupEntry(f.roots, {});
  if (entry.kind !== "resolution") throw new Error(entry.kind);
  expect(await (await entry.app.request(first + "/status")).json()).toEqual({
    claimed: true,
    resolution: true,
    mayHaveSales: true,
    salesReadable: true,
  });
});
