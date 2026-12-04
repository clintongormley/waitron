import { mkdtempSync } from "node:fs";
import { mkdir, mkdtemp, readFile, rm, stat, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { sql } from "drizzle-orm";
import { loadKeyRing } from "@waitron/credentials";
import { AppError } from "@waitron/shared";
import {
  openVenueDatabase,
  readNodeMembership,
  writeNodeMembership,
  type Database,
  type VenueDatabase,
  type VenueLock,
} from "@waitron/db";
import * as migrations from "@waitron/migrations";
import { verifactuRecords } from "@waitron/fiscal-verifactu";
import { describe, expect, it, vi } from "vitest";
import type { RejoinDeps, RejoinResult } from "./rejoin.js";
import { runRejoin } from "./rejoin-command.js";
import { completeRebuild } from "./rebuild-first-start.js";
import { publishRestoreFlow } from "./restore-flow.js";
import { seedPreproductionFiscalRecord } from "./testing/fiscal-fixtures.js";
import { copyImageMigrations } from "./testing/image-migrations.js";
import { signedMembershipDoc } from "./testing/membership-doc-fixture.js";
import { BACKUP_ROOM_NOTE_FILE } from "@waitron/provisioning";
import { REPLACED_RESET_FILE, SETUP_OPERATION_FILE } from "@waitron/store";
import { createSetupOperationStore } from "./setup-operation.js";

const { applyMigrations, manifestSets, migrationOptionsFor } = migrations;
const RESTORE_RECORD = "flows/restore/record.json";

// Named explicitly rather than left to the `<stateDir>/venue` default, so a case that asserts on
// the directory is asserting on a path this file chose.
const STATE_DIR = mkdtempSync(join(tmpdir(), "rejoin-cmd-"));
const VENUE_DIR = join(STATE_DIR, "venue");

const NODE = "33333333-3333-4333-8333-333333333333";

const base: Record<string, string | undefined> = {
  WAITRON_STATE_DIR: STATE_DIR,
  WAITRON_VENUE_DIR: VENUE_DIR,
  WAITRON_NODE_ID: NODE,
};

type OpenedVenue = { db: Database; close(): Promise<void> };

// `readNodeMembership` reads the value only when the menu lists `node_membership`, so NO rows
// means no held document and the fake needs no query builder.
function fakeVenue(execute?: Database["execute"]): OpenedVenue {
  return {
    db: { execute: execute ?? (vi.fn(async () => ({ rows: [] })) as never) } as unknown as Database,
    close: vi.fn(async () => {}),
  };
}

const HAPPY_REJOIN = vi.fn(async (): Promise<RejoinResult> => ({
  wiped: true as const,
  carrierNodeId: "carrier-result",
}));

async function run(
  over: Record<string, string | undefined>,
  opts: {
    argv?: string[];
    rejoin?: (d: RejoinDeps) => Promise<RejoinResult>;
    openDb?: (directory: string) => Promise<OpenedVenue>;
    migrate?: (venueDir: string) => Promise<void>;
    lockVenue?: (directory: string) => Promise<VenueLock>;
  } = {},
): Promise<{ code: number; out: string[] }> {
  const out: string[] = [];
  const code = await runRejoin({
    argv: opts.argv ?? ["rejoin"],
    env: { ...base, ...over },
    out: (l) => out.push(l),
    rejoin: opts.rejoin ?? HAPPY_REJOIN,
    openDb: opts.openDb ?? (async () => fakeVenue()),
    migrate: opts.migrate ?? (async () => {}),
    lockVenue: opts.lockVenue ?? (async () => ({ release: () => {} })),
  });
  return { code, out };
}

describe("waitron-rejoin rejoin", () => {
  it("returns 2 and warns about loss in usage without the subcommand", async () => {
    const { code, out } = await run({}, { argv: [] });
    expect(code).toBe(2);
    expect(out).toEqual([
      "usage: waitron-rejoin rejoin [--accept-loss]",
      expect.stringMatching(/--accept-loss.*deletes.*records/),
    ]);
  });

  it("returns 2 and prints usage when an unexpected positional (an artifact path) is given", async () => {
    const { code, out } = await run({}, { argv: ["rejoin", "/some/artifact"] });
    expect(code).toBe(2);
    expect(out[0]).toMatch(/usage/i);
  });

  it("takes <stateDir>/venue when WAITRON_VENUE_DIR is EMPTY, never the working directory", async () => {
    const opened: string[] = [];
    const { code } = await run(
      { WAITRON_VENUE_DIR: "" },
      {
        // Its own stub rather than the shared one: `clearMocks` is off in this package's config,
        // so a case that leaned on `HAPPY_REJOIN` would add to the call count another case asserts.
        rejoin: async () => ({ wiped: true as const, carrierNodeId: "carrier-x" }),
        openDb: async (directory) => {
          opened.push(directory);
          return fakeVenue();
        },
      },
    );
    expect(code).toBe(0);
    expect(opened).toEqual([join(STATE_DIR, "venue")]);
  });

  it("refuses when the box identity settings are absent (unprovisioned box)", async () => {
    const { code, out } = await run({
      WAITRON_NODE_ID: undefined,
    });
    expect(code).toBe(1);
    expect(out).toEqual([
      "WAITRON_NODE_ID must be set: rejoin is for a provisioned node, not an unprovisioned box",
    ]);
  });

  it("reports a malformed node by code and returns 1", async () => {
    const { code, out } = await run({ WAITRON_NODE_ID: "bad" });
    expect(code).toBe(1);
    expect(out.join("\n")).toContain("server.node_config_invalid");
  });

  it("returns 1 (never rejects raw) on an invalid WAITRON_ENV", async () => {
    const { code, out } = await run({ WAITRON_ENV: "garbage" });
    expect(code).toBe(1);
    expect(out.join("\n")).toContain("server.config_invalid");
  });

  it("returns 0 and reports the carrier on the happy path", async () => {
    const rejoin = vi.fn(HAPPY_REJOIN);
    const { code, out } = await run({}, { rejoin });
    expect(code).toBe(0);
    expect(rejoin).toHaveBeenCalledOnce();
    expect(out.join("\n")).toContain(`wiped ${VENUE_DIR}`);
    expect(out.join("\n")).toContain("carrier-result");
  });

  it("passes acceptLoss:true through when --accept-loss is given", async () => {
    let received: RejoinDeps | undefined;
    const rejoin = async (d: RejoinDeps): Promise<RejoinResult> => {
      received = d;
      return { wiped: true as const, carrierNodeId: "carrier-x" };
    };
    const { code } = await run({}, { argv: ["rejoin", "--accept-loss"], rejoin });
    expect(code).toBe(0);
    expect(received?.acceptLoss).toBe(true);
  });

  // A mocked wipe would not prove that the database files were removed from disk.
  it("drives the real wipe closure: both databases and their side files go, then the directory is re-migrated and trading.env cleared", async () => {
    const stateDir = await mkdtemp(join(tmpdir(), "rejoin-live-"));
    const venueDir = join(stateDir, "venue");
    const files = [
      "venue.db",
      "venue.db-wal",
      "venue.db-shm",
      "node.db",
      "node.db-wal",
      "node.db-shm",
    ];
    let live: VenueDatabase | undefined;
    try {
      live = await openVenueDatabase(venueDir);
      live.venue.run(sql`create table venue_marker (v text)`);
      live.venue.run(sql`insert into venue_marker (v) values ('VENUE-ROW')`);
      live.node.run(sql`create table node_marker (v text)`);
      live.node.run(sql`insert into node_marker (v) values ('NODE-ROW')`);
      // Keep the handle open so closing it cannot remove the side files before the wipe.
      for (const name of files) {
        await expect(stat(join(venueDir, name)), `before the wipe: ${name}`).resolves.toBeDefined();
      }
      expect((await stat(join(venueDir, "venue.db-wal"))).size).toBeGreaterThan(0);
      expect((await stat(join(venueDir, "node.db-wal"))).size).toBeGreaterThan(0);
      await writeFile(join(stateDir, "trading.env"), "WAITRON_NODE_ID=old\n");

      const migrated: string[] = [];
      const rejoin = async (d: RejoinDeps): Promise<RejoinResult> => {
        await d.closePreWipe();
        await d.wipeDatabase();
        return { wiped: true as const, carrierNodeId: "carrier-result" };
      };
      const { code } = await run(
        { WAITRON_STATE_DIR: stateDir, WAITRON_VENUE_DIR: venueDir },
        {
          openDb: async () => fakeVenue(),
          migrate: async (directory) => {
            migrated.push(directory);
          },
          rejoin,
        },
      );

      expect(code).toBe(0);
      for (const name of files) {
        await expect(stat(join(venueDir, name))).rejects.toMatchObject({ code: "ENOENT" });
      }
      // The re-migrate targets the directory just emptied, and the next boot is setup mode.
      expect(migrated).toEqual([venueDir]);
      await expect(stat(join(stateDir, "trading.env"))).rejects.toMatchObject({ code: "ENOENT" });
    } finally {
      await live?.close().catch(() => {});
      await rm(stateDir, { recursive: true, force: true });
    }
  });

  it("reports a rejoin.* code without echoing a raw message and returns 1", async () => {
    const { code, out } = await run(
      {},
      {
        rejoin: async () => {
          throw new AppError("rejoin.no_carrier", {});
        },
      },
    );
    expect(code).toBe(1);
    expect(out.join("\n")).toContain("rejoin.no_carrier");
  });

  it("reports an out-of-namespace AppError generically, never rethrown", async () => {
    const { code, out } = await run(
      {},
      {
        rejoin: async () => {
          throw new AppError("server.config_invalid", { variable: "x", reason: "nope" });
        },
      },
    );
    expect(code).toBe(1);
    expect(out).toEqual(["rejoin failed"]);
  });

  it("never echoes a raw error's .message — a box operator has no terminal to read around it", async () => {
    const leaked = "postgres://admin:S3CR3T-ADMIN-PASSWORD@db-host:5432/fresh";
    const { code, out } = await run(
      {},
      {
        rejoin: async () => {
          throw new Error(`Command failed: migrate --dbname ${leaked} ...`);
        },
      },
    );
    expect(code).toBe(1);
    const printed = out.join("\n");
    expect(printed).not.toContain("S3CR3T-ADMIN-PASSWORD");
    expect(printed).not.toContain(leaked);
    expect(out).toEqual(["rejoin failed"]);
  });

  it("closes the pre-wipe handle when a guard rejects (no open file left behind)", async () => {
    const opened: OpenedVenue[] = [];
    const openDb = async (): Promise<OpenedVenue> => {
      const venue = fakeVenue();
      opened.push(venue);
      return venue;
    };
    const { code } = await run(
      {},
      {
        openDb,
        rejoin: async () => {
          throw new AppError("rejoin.not_fenced", {});
        },
      },
    );
    expect(code).toBe(1);
    expect(opened).toHaveLength(1);
    for (const venue of opened) expect(venue.close).toHaveBeenCalledTimes(1);
  });

  it("reports generically (never raw) when opening the venue fails", async () => {
    const { code, out } = await run(
      {},
      {
        openDb: async (directory) => {
          throw new Error(`unable to open database file ${join(directory, "venue.db")}`);
        },
      },
    );
    expect(code).toBe(1);
    expect(out).toEqual(["rejoin failed"]);
    expect(out.join("\n")).not.toContain("unable to open database file");
  });

  it("reports generically and closes the handle when the membership read fails", async () => {
    const close = vi.fn(async () => {});
    const throwingRead = vi.fn(async () => {
      throw new Error("relation node_membership read failed");
    }) as unknown as Database["execute"];
    const { code, out } = await run(
      {},
      {
        openDb: async () => ({ db: { execute: throwingRead } as unknown as Database, close }),
      },
    );
    expect(code).toBe(1);
    expect(out).toEqual(["rejoin failed"]);
    expect(close).toHaveBeenCalledTimes(1);
  });

  it("refuses before reading or wiping anything while another process holds the venue folder", async () => {
    const openDb = vi.fn(async () => fakeVenue());
    const rejoin = vi.fn(async () => ({ wiped: true as const, carrierNodeId: "carrier-x" }));
    const { code, out } = await run(
      {},
      {
        openDb,
        rejoin,
        lockVenue: async (directory) => {
          throw new AppError("provisioning.database_in_use", { database: directory });
        },
      },
    );
    expect(code).toBe(1);
    expect(out).toEqual([
      "rejoin failed: provisioning.database_in_use — another process, usually the Waitron server, is using this venue folder; stop it first",
    ]);
    expect(openDb).not.toHaveBeenCalled();
    expect(rejoin).not.toHaveBeenCalled();
  });

  it("reports any other failure to take the folder generically, and reads nothing", async () => {
    const openDb = vi.fn(async () => fakeVenue());
    const { code, out } = await run(
      {},
      {
        openDb,
        lockVenue: async () => {
          throw new Error("EACCES: permission denied, mkdir '/secret/path'");
        },
      },
    );
    expect(code).toBe(1);
    expect(out).toEqual(["rejoin failed"]);
    expect(openDb).not.toHaveBeenCalled();
  });

  it("gives the folder back on every way out", async () => {
    const failingRead = (async () => {
      throw new Error("read failed");
    }) as unknown as Database["execute"];
    const ways: Parameters<typeof run>[1][] = [
      {}, // success
      { rejoin: async () => Promise.reject(new AppError("rejoin.not_fenced", {})) },
      { openDb: async () => Promise.reject(new Error("cannot open")) },
      { openDb: async () => fakeVenue(failingRead) },
    ];
    for (const opts of ways) {
      const release = vi.fn();
      await run({}, { ...opts, lockVenue: async () => ({ release }) });
      expect(release).toHaveBeenCalledTimes(1);
    }
  });

  it("reports generically and gives the folder back when the membership read fails and closing the handle fails too", async () => {
    const failingRead = (async () => {
      throw new Error("read failed");
    }) as unknown as Database["execute"];
    const release = vi.fn();
    const { code, out } = await run(
      {},
      {
        openDb: async () => ({
          ...fakeVenue(failingRead),
          close: async () => Promise.reject(new Error("close failed")),
        }),
        lockVenue: async () => ({ release }),
      },
    );
    expect(code).toBe(1);
    expect(out).toEqual(["rejoin failed"]);
    expect(release).toHaveBeenCalledTimes(1);
  });
});

describe("waitron-rejoin rejoin — default wiring", () => {
  it("keeps a local-only invoice record until the operator explicitly accepts loss", async () => {
    const stateDir = await mkdtemp(join(tmpdir(), "rejoin-local-record-"));
    const venueDir = join(stateDir, "venue");
    const recordsIn = async (directory: string) => {
      const store = await openVenueDatabase(directory);
      try {
        return await store.venue.select({ id: verifactuRecords.id }).from(verifactuRecords);
      } finally {
        await store.close();
      }
    };
    try {
      await applyMigrations(venueDir, migrationOptionsFor(manifestSets(), null));
      const seeded = await openVenueDatabase(venueDir);
      let record: Awaited<ReturnType<typeof seedPreproductionFiscalRecord>>;
      try {
        record = await seedPreproductionFiscalRecord(seeded.venue);
        await writeNodeMembership(
          seeded.venue,
          signedMembershipDoc(3, {
            signerNodeId: "carrier-node",
            nodes: [
              {
                nodeId: "carrier-node",
                contactUrl: "https://carrier",
                standing: "serving-primary",
              },
              { nodeId: record.nodeId, contactUrl: "https://this", standing: "sell-only" },
            ],
          }),
        );
      } finally {
        await seeded.close();
      }
      const operations = createSetupOperationStore(stateDir);
      await operations.run("provision", "original-setup", (operation) => operation.complete());
      const { id, nodeId } = record;
      expect(await recordsIn(venueDir)).toEqual([{ id }]);
      const trading = `WAITRON_NODE_ID=${nodeId}\n`;
      await writeFile(join(stateDir, "trading.env"), trading);
      await publishRestoreFlow(
        stateDir,
        { version: 1, phase: "first-start", firstStart: { source: "archive" } },
        async () => {},
      );

      const env = {
        WAITRON_NODE_ID: nodeId,
        WAITRON_STATE_DIR: stateDir,
        WAITRON_VENUE_DIR: venueDir,
        WAITRON_MIGRATIONS_DIR: "",
      };
      const out: string[] = [];
      const rejoin = (argv: string[]) => runRejoin({ argv, env, out: (line) => out.push(line) });
      const code = await rejoin(["rejoin"]);
      expect({ code, out, records: await recordsIn(venueDir) }).toEqual({
        code: 1,
        out: [
          expect.stringContaining("rejoin.loss_not_accepted"),
          expect.stringMatching(/Servers.*reset order|reset order.*Servers/),
          expect.stringMatching(/--accept-loss.*deletes.*records/),
        ],
        records: [{ id }],
      });
      expect(await readFile(join(stateDir, "trading.env"), "utf8")).toBe(trading);
      expect(await readFile(join(stateDir, RESTORE_RECORD), "utf8")).toContain("first-start");
      expect(await operations.read()).toMatchObject({ kind: "provision", phase: "complete" });

      out.length = 0;
      const accepted = await rejoin(["rejoin", "--accept-loss"]);
      expect({ code: accepted, out, records: await recordsIn(venueDir) }).toEqual({
        code: 0,
        out: [
          expect.stringContaining('"event":"rejoin.accept_loss"'),
          expect.stringContaining('"event":"rejoin.wiped"'),
          expect.stringContaining("next boot is setup mode"),
        ],
        records: [],
      });
      expect(await createSetupOperationStore(stateDir).read()).toBeNull();
    } finally {
      await rm(stateDir, { recursive: true, force: true });
    }
  });

  it.each([undefined, "archive", "stream", "staged", "placing", "unreadable"] as const)(
    "with nothing injected, wipes a fenced node's real venue, re-migrates it and logs the acknowledged loss (restore source: %s)",
    async (source) => {
      const stateDir = await mkdtemp(join(tmpdir(), "rejoin-defaults-"));
      const venueDir = join(stateDir, "venue");
      try {
        await applyMigrations(venueDir, migrationOptionsFor(manifestSets(), null));
        const seeded = await openVenueDatabase(venueDir);
        await writeNodeMembership(
          seeded.venue,
          signedMembershipDoc(3, {
            signerNodeId: "carrier-node",
            nodes: [
              {
                nodeId: "carrier-node",
                contactUrl: "https://carrier",
                standing: "serving-primary",
              },
              { nodeId: NODE, contactUrl: "https://this", standing: "sell-only" },
            ],
          }),
        );
        await seeded.close();
        await writeFile(join(stateDir, "trading.env"), "WAITRON_NODE_ID=old\n");
        if (source !== undefined) {
          await publishRestoreFlow(
            stateDir,
            source === "staged" || source === "placing"
              ? { version: 1, phase: source, request: { artifact: "original" } }
              : {
                  version: 1,
                  phase: "first-start",
                  firstStart: { source: source === "unreadable" ? "archive" : source },
                },
            async (dir) => {
              await writeFile(join(dir, "artifact"), "original archive");
            },
          );
        }
        if (source === "unreadable") await writeFile(join(stateDir, RESTORE_RECORD), "{not json");
        const pending = source === "staged" || source === "placing";
        const before = pending ? await readFile(join(stateDir, RESTORE_RECORD)) : null;

        const out: string[] = [];
        const code = await runRejoin({
          argv: ["rejoin", "--accept-loss"],
          env: { ...base, WAITRON_STATE_DIR: stateDir, WAITRON_VENUE_DIR: venueDir },
          out: (line) => out.push(line),
        });

        expect(code).toBe(0);
        // The logger ends each line with a newline; `out` is line-oriented, so it is trimmed off.
        expect(out.filter((line) => line.endsWith("\n"))).toEqual([]);
        expect(out.map((line) => (line.startsWith("{") ? JSON.parse(line) : line))).toEqual([
          {
            carrierNodeId: "carrier-node",
            at: expect.any(String),
            level: "warn",
            event: "rejoin.accept_loss",
          },
          {
            carrierNodeId: "carrier-node",
            at: expect.any(String),
            level: "info",
            event: "rejoin.wiped",
          },
          `wiped ${venueDir}; next boot is setup mode — re-adopt from carrier-node`,
        ]);
        // The wipe took the held chart with it, and the re-migrate rebuilt the schema.
        const reopened = await openVenueDatabase(venueDir);
        try {
          expect(await readNodeMembership(reopened.venue)).toBeNull();
          if (pending) {
            expect(await readFile(join(stateDir, RESTORE_RECORD))).toEqual(before);
            expect(await readFile(join(stateDir, "flows/restore/artifact"), "utf8")).toBe(
              "original archive",
            );
          } else {
            await expect(stat(join(stateDir, RESTORE_RECORD))).rejects.toMatchObject({
              code: "ENOENT",
            });
          }
          expect(
            await completeRebuild({
              stateDir,
              db: reopened.venue,
              node: reopened.node,
              ring: loadKeyRing({
                WAITRON_CREDENTIALS_KEY: Buffer.alloc(32, 7).toString("base64"),
                WAITRON_CREDENTIALS_KEY_VERSION: "1",
              }),
              nodeId: NODE,
              advertisedOrigin: "https://rejoined.example",
              hostnames: ["rejoined.example"],
              listIpv4: () => [],
              now: () => new Date("2026-10-22T10:00:00Z"),
              log: () => {},
            }),
          ).toBe(false);

          const persons = await reopened.venue.execute<{ n: number }>(
            sql`select cast(count(*) as int) as n from sqlite_master where type = 'table' and name = 'persons'`,
          );
          expect(persons.rows[0]!.n).toBe(1);
        } finally {
          await reopened.close();
        }
        await expect(stat(join(stateDir, "trading.env"))).rejects.toMatchObject({ code: "ENOENT" });
      } finally {
        await rm(stateDir, { recursive: true, force: true });
      }
    },
  );

  it.each([true, false])(
    "checks the image migration root before wiping (present: %s)",
    async (present) => {
      const stateDir = await mkdtemp(join(tmpdir(), "rejoin-image-"));
      const venueDir = join(stateDir, "venue");
      const migrationsRoot = join(stateDir, "drizzle");
      const tradingEnv = join(stateDir, "trading.env");
      const resetMarker = join(stateDir, REPLACED_RESET_FILE);
      const backupNote = join(stateDir, BACKUP_ROOM_NOTE_FILE);
      const trading = "WAITRON_NODE_ID=old\n";
      const held = signedMembershipDoc(3, {
        signerNodeId: "carrier-node",
        nodes: [
          { nodeId: "carrier-node", contactUrl: "https://carrier", standing: "serving-primary" },
          { nodeId: NODE, contactUrl: "https://this", standing: "sell-only" },
        ],
      });
      try {
        const sets = manifestSets();
        await applyMigrations(venueDir, migrationOptionsFor(sets, null));
        const seeded = await openVenueDatabase(venueDir);
        try {
          await writeNodeMembership(seeded.venue, held);
        } finally {
          await seeded.close();
        }
        await writeFile(tradingEnv, trading);
        if (present) {
          await copyImageMigrations(migrationsRoot);
        } else {
          await writeFile(resetMarker, "reset marker");
          await writeFile(backupNote, "backup note");
          await publishRestoreFlow(
            stateDir,
            { version: 1, phase: "first-start", firstStart: { source: "archive" } },
            async () => {},
          );
        }
        const sourceManifest = vi
          .spyOn(migrations, "manifestSets")
          .mockReturnValueOnce([
            { ...sets[0]!, from: join(stateDir, "missing-source") },
            ...sets.slice(1),
          ]);
        const out: string[] = [];
        try {
          const code = await runRejoin({
            argv: ["rejoin", "--accept-loss"],
            env: {
              ...base,
              WAITRON_STATE_DIR: stateDir,
              WAITRON_VENUE_DIR: venueDir,
              WAITRON_MIGRATIONS_DIR: migrationsRoot,
            },
            out: (line) => out.push(line),
          });
          expect({ code, message: out.at(-1) }).toEqual(
            present
              ? {
                  code: 0,
                  message: `wiped ${venueDir}; next boot is setup mode — re-adopt from carrier-node`,
                }
              : { code: 1, message: "rejoin failed: migrations.set_missing" },
          );
        } finally {
          sourceManifest.mockRestore();
        }
        const reopened = await openVenueDatabase(venueDir);
        try {
          expect(await readNodeMembership(reopened.venue)).toEqual(present ? null : held);
          if (present) {
            expect((await reopened.venue.execute(sql`select id from persons`)).rows).toEqual([]);
          }
        } finally {
          await reopened.close();
        }
        if (present) {
          await expect(stat(tradingEnv)).rejects.toMatchObject({ code: "ENOENT" });
        } else {
          expect(await readFile(tradingEnv, "utf8")).toBe(trading);
          expect(await readFile(resetMarker, "utf8")).toBe("reset marker");
          expect(await readFile(backupNote, "utf8")).toBe("backup note");
          expect(await readFile(join(stateDir, RESTORE_RECORD), "utf8")).toContain("first-start");
        }
      } finally {
        await rm(stateDir, { recursive: true, force: true });
      }
    },
  );

  it("leaves the venue and trading config intact when the first-start flow cannot be ended", async () => {
    const stateDir = await mkdtemp(join(tmpdir(), "rejoin-marker-refused-"));
    const venueDir = join(stateDir, "venue");
    const held = signedMembershipDoc(3, {
      signerNodeId: "carrier-node",
      nodes: [
        { nodeId: "carrier-node", contactUrl: "https://carrier", standing: "serving-primary" },
        { nodeId: NODE, contactUrl: "https://this", standing: "sell-only" },
      ],
    });
    try {
      await applyMigrations(venueDir, migrationOptionsFor(manifestSets(), null));
      const seeded = await openVenueDatabase(venueDir);
      try {
        await writeNodeMembership(seeded.venue, held);
      } finally {
        await seeded.close();
      }
      await writeFile(join(stateDir, "trading.env"), "WAITRON_NODE_ID=old\n");
      await publishRestoreFlow(
        stateDir,
        { version: 1, phase: "first-start", firstStart: { source: "archive" } },
        async (dir) => {
          await writeFile(join(dir, "retained"), "keep");
        },
      );
      await rm(join(stateDir, "scratch"), { recursive: true, force: true });
      await writeFile(join(stateDir, "scratch"), "blocked");
      const out: string[] = [];
      expect(
        await runRejoin({
          argv: ["rejoin", "--accept-loss"],
          env: { ...base, WAITRON_STATE_DIR: stateDir, WAITRON_VENUE_DIR: venueDir },
          out: (line) => out.push(line),
        }),
      ).toBe(1);
      expect(out).toEqual([
        expect.stringContaining('"event":"rejoin.accept_loss"'),
        "rejoin failed",
      ]);
      const reopened = await openVenueDatabase(venueDir);
      try {
        expect(await readNodeMembership(reopened.venue)).toEqual(held);
      } finally {
        await reopened.close();
      }
      expect(await readFile(join(stateDir, "trading.env"), "utf8")).toBe("WAITRON_NODE_ID=old\n");
      expect(await readFile(join(stateDir, "flows/restore/retained"), "utf8")).toBe("keep");
    } finally {
      await rm(stateDir, { recursive: true, force: true });
    }
  });

  it("removes a replaced box's reset marker before the wipe's first write", async () => {
    const stateDir = await mkdtemp(join(tmpdir(), "rejoin-replaced-reset-"));
    try {
      await writeFile(
        join(stateDir, REPLACED_RESET_FILE),
        JSON.stringify({ phase: "set_aside_refused", setAside: true }),
      );
      // Something at the note's path that no unlink removes, so the wipe's first write fails.
      await mkdir(join(stateDir, BACKUP_ROOM_NOTE_FILE));
      const { code } = await run(
        { WAITRON_STATE_DIR: stateDir, WAITRON_VENUE_DIR: join(stateDir, "venue") },
        {
          rejoin: async (d) => {
            await d.closePreWipe();
            await d.wipeDatabase();
            return { wiped: true as const, carrierNodeId: "carrier-result" };
          },
        },
      );

      expect(code).toBe(1);
      await expect(stat(join(stateDir, REPLACED_RESET_FILE))).rejects.toMatchObject({
        code: "ENOENT",
      });
      expect((await stat(join(stateDir, BACKUP_ROOM_NOTE_FILE))).isDirectory()).toBe(true);
    } finally {
      await rm(stateDir, { recursive: true, force: true });
    }
  });

  const filesToRemove = [BACKUP_ROOM_NOTE_FILE, SETUP_OPERATION_FILE];
  it.each(filesToRemove)("keeps box data if %s cannot be deleted", async (blockedFile) => {
    const stateDir = await mkdtemp(join(tmpdir(), "rejoin-cleanup-refused-"));
    const venueDir = join(stateDir, "venue");
    const held = signedMembershipDoc(3, {
      signerNodeId: "carrier-node",
      nodes: [
        { nodeId: "carrier-node", contactUrl: "https://carrier", standing: "serving-primary" },
        { nodeId: NODE, contactUrl: "https://this", standing: "sell-only" },
      ],
    });
    const marker = JSON.stringify({
      version: 1,
      phase: "first-start",
      firstStart: { source: "archive" },
    });
    try {
      await applyMigrations(venueDir, migrationOptionsFor(manifestSets(), null));
      const seeded = await openVenueDatabase(venueDir);
      try {
        await writeNodeMembership(seeded.venue, held);
      } finally {
        await seeded.close();
      }
      await writeFile(join(stateDir, "trading.env"), "WAITRON_NODE_ID=old\n");
      await mkdir(join(stateDir, "flows/restore"), { recursive: true });
      await writeFile(join(stateDir, RESTORE_RECORD), marker);
      const blockedPath = join(stateDir, blockedFile);
      await mkdir(dirname(blockedPath), { recursive: true });
      await mkdir(blockedPath);
      const out: string[] = [];
      expect(
        await runRejoin({
          argv: ["rejoin", "--accept-loss"],
          env: { ...base, WAITRON_STATE_DIR: stateDir, WAITRON_VENUE_DIR: venueDir },
          out: (line) => out.push(line),
        }),
      ).toBe(1);
      expect(out.at(-1)).toBe("rejoin failed");
      expect(await readFile(join(stateDir, RESTORE_RECORD), "utf8")).toBe(marker);
      const reopened = await openVenueDatabase(venueDir);
      try {
        expect(await readNodeMembership(reopened.venue)).toEqual(held);
      } finally {
        await reopened.close();
      }
      expect(await readFile(join(stateDir, "trading.env"), "utf8")).toBe("WAITRON_NODE_ID=old\n");
    } finally {
      await rm(stateDir, { recursive: true, force: true });
    }
  });

  it("with the real orchestrator, refuses an unfenced node by code and leaves its venue in place", async () => {
    const stateDir = await mkdtemp(join(tmpdir(), "rejoin-defaults-"));
    const venueDir = join(stateDir, "venue");
    try {
      await applyMigrations(venueDir, migrationOptionsFor(manifestSets(), null));

      const marker = JSON.stringify({
        version: 1,
        phase: "first-start",
        firstStart: { source: "archive" },
      });
      await mkdir(join(stateDir, "flows/restore"), { recursive: true });
      await writeFile(join(stateDir, RESTORE_RECORD), marker);
      const out: string[] = [];
      const code = await runRejoin({
        argv: ["rejoin"],
        env: { ...base, WAITRON_STATE_DIR: stateDir, WAITRON_VENUE_DIR: venueDir },
        out: (line) => out.push(line),
      });

      expect(code).toBe(1);
      expect(out).toEqual(["rejoin failed: rejoin.not_fenced"]);
      expect(await readFile(join(stateDir, RESTORE_RECORD), "utf8")).toBe(marker);
      await expect(stat(join(venueDir, "venue.db"))).resolves.toBeDefined();
    } finally {
      await rm(stateDir, { recursive: true, force: true });
    }
  });

  it("still reports the refusal by code when closing the pre-wipe handle fails afterwards", async () => {
    const close = vi.fn(async () => {
      throw new Error("close failed");
    });
    const { code, out } = await run(
      {},
      {
        openDb: async () => ({ ...fakeVenue(), close }),
        rejoin: async () => {
          throw new AppError("rejoin.not_fenced", {});
        },
      },
    );
    expect(code).toBe(1);
    expect(out).toEqual(["rejoin failed: rejoin.not_fenced"]);
    expect(close).toHaveBeenCalledTimes(1);
  });
});
