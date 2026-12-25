import { chmod, cp, mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { sql } from "drizzle-orm";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Database } from "@waitron/db";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import { manifestSets, migrationOptionsFor } from "@waitron/migrations";
import { parseModuleConfig } from "@waitron/module";
import { SETUP_BOX_NAME_FILE } from "@waitron/store";
import { ALL_MODULES } from "./modules.js";
import { provisionVenue, venueModuleConfig, type ProvisionDeps } from "./provision.js";
import { createSetupBoxName } from "./setup-box-name.js";

const NAME = /^box-[0-9a-f]{4}$/;
const UUID_V4 = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
const MODULES = venueModuleConfig(parseModuleConfig({}, ALL_MODULES), "ES-common");

const one = useVenueDb({ migrations: migrationOptionsFor(manifestSets(), null) });
const two = useVenueDb({ migrations: migrationOptionsFor(manifestSets(), null) });

let root: string;
let stateDir: string;
const log = vi.fn();
const file = (dir = stateDir) => join(dir, SETUP_BOX_NAME_FILE);
beforeEach(async () => {
  log.mockClear();
  root = await mkdtemp(join(tmpdir(), "waitron-setup-box-name-"));
  stateDir = join(root, "state");
  await mkdir(stateDir);
});
afterEach(() => rm(root, { recursive: true, force: true }));

function save(
  db: Database,
  initialNodeId: string,
  taxId = "B12345674",
  deps: Partial<ProvisionDeps> = {},
) {
  return provisionVenue(
    { ownerDb: db, moduleConfig: MODULES, database: "waitron", stateDir, initialNodeId, ...deps },
    {
      environment: "preproduction",
      initialAllocation: { kind: "throwaway", hostEnvironment: "preproduction" },
      venue: {
        country: "ES",
        taxId,
        legalName: "Test Restaurant S.L.",
        name: "Test Restaurant",
        fiscalTerritory: "ES-common",
        invoiceLocales: ["es-ES"],
        addressLine1: "Calle Mayor 1",
        addressLine2: null,
        postalCode: "28013",
        city: "Madrid",
        province: "Madrid",
        timeZone: "Europe/Madrid",
        dayCutover: "05:00",
        seriesCode: "A",
        fullSeriesCode: "FF",
        correctiveSeriesCode: "R",
        admin: {
          displayName: "Admin",
          pinHash: "pin-hash",
          passwordHash: "password-hash",
          email: "admin@example.test",
        },
      },
    },
  );
}
const savedNodes = (db: Database) => db.all(sql`select id from nodes`);

describe("the box's name before its venue is saved", () => {
  it("is four characters in a private file, the same after a restart", async () => {
    const name = await createSetupBoxName(stateDir, log).read();
    expect(name).toMatch(NAME);
    expect(await readFile(file(), "utf8")).toBe(name.slice(4));
    expect(await createSetupBoxName(stateDir, log).read()).toBe(name);
    expect(log).not.toHaveBeenCalled();
  });

  it("is one name for fifty readers and a new identifier asked for at the same time", async () => {
    const box = createSetupBoxName(stateDir, log);
    const [id, ...names] = await Promise.all([
      box.newNodeId(),
      ...Array.from({ length: 50 }, () => box.read()),
    ]);
    expect(names).toHaveLength(50);
    expect(new Set(names)).toEqual(new Set([`box-${id.slice(0, 4)}`]));
    expect(await readFile(file(), "utf8")).toBe(id.slice(0, 4));
  });

  it.skipIf(process.getuid?.() === 0)(
    "logs a saved name it may not read, and saves the new one it gives",
    async () => {
      await writeFile(file(), "cfac");
      await chmod(file(), 0o000);
      const name = await createSetupBoxName(stateDir, log).read();
      expect(name).toMatch(NAME);
      expect(log).toHaveBeenCalledExactlyOnceWith("warn", "setup.box_name_unreadable", {
        errno: "EACCES",
      });
      expect(await readFile(file(), "utf8")).toBe(name.slice(4));
    },
  );

  it.each(["", "cfa", "cfacd", "CFAC", "cfag", "cfac\n", " cfac", "../x"])(
    "replaces damaged content %j",
    async (damaged) => {
      await writeFile(file(), damaged);
      const name = await createSetupBoxName(stateDir, log).read();
      expect(name).toMatch(NAME);
      expect(await readFile(file(), "utf8")).toBe(name.slice(4));
    },
  );

  it("makes ordinary random identifiers that start with it", async () => {
    await writeFile(file(), "cfac");
    const box = createSetupBoxName(stateDir, log);
    const ids = await Promise.all([box.newNodeId(), box.newNodeId()]);
    for (const id of ids) {
      expect(id).toMatch(UUID_V4);
      expect(id.slice(0, 4)).toBe("cfac");
    }
    expect(ids[0]).not.toBe(ids[1]);
  });

  it("keeps one name for this process when the file cannot be written", async () => {
    const box = createSetupBoxName(join(root, "missing"), log);
    const name = await box.read();
    expect(name).toMatch(NAME);
    expect(await box.read()).toBe(name);
    expect((await box.newNodeId()).slice(0, 4)).toBe(name.slice(4));
    await box.clear();
    expect(log).toHaveBeenCalledExactlyOnceWith("warn", "setup.box_name_unsaved", {
      errno: "ENOENT",
    });
  });

  it("still names the box and never throws when a folder stands where the file goes", async () => {
    await mkdir(join(file(), "inside"), { recursive: true });
    const box = createSetupBoxName(stateDir, log);
    expect(await box.read()).toMatch(NAME);
    await expect(box.clear()).resolves.toBeUndefined();
    expect(log).toHaveBeenNthCalledWith(1, "warn", "setup.box_name_unreadable", {
      errno: "EISDIR",
    });
    expect(log.mock.calls.map(([, event]) => event)).toEqual([
      "setup.box_name_unreadable",
      "setup.box_name_unsaved",
      "setup.box_name_not_removed",
    ]);
  });

  it("removes the file once cleared, and a later read in this process does not write it again", async () => {
    const box = createSetupBoxName(stateDir, log);
    const name = await box.read();
    await box.clear();
    expect(await box.read()).toBe(name);
    await expect(readFile(file())).rejects.toMatchObject({ code: "ENOENT" });
    await box.clear();
    expect(log).not.toHaveBeenCalled();
  });
});

describe("saving a venue under the box's name", () => {
  it("gives two boxes set up from one copied folder different identifiers with the same name", async () => {
    await createSetupBoxName(stateDir, log).read();
    const copy = join(root, "copy");
    await cp(stateDir, copy, { recursive: true });
    const [first, second] = [
      createSetupBoxName(stateDir, log),
      createSetupBoxName(copy, log),
    ] as const;
    const a = await save(one.db, await first.newNodeId());
    const b = await save(two.db, await second.newNodeId(), "B87654323");
    expect(savedNodes(one.db)).toEqual([{ id: a.nodeId }]);
    expect(savedNodes(two.db)).toEqual([{ id: b.nodeId }]);
    expect(a.nodeId).not.toBe(b.nodeId);
    expect(await first.read()).toBe(await second.read());
    for (const { nodeId } of [a, b]) expect(`box-${nodeId.slice(0, 4)}`).toBe(await first.read());
  });

  it("keeps the name when a save fails and is tried again, and nothing of the first try stays", async () => {
    const box = createSetupBoxName(stateDir, log);
    const failed = await box.newNodeId();
    await expect(
      save(one.db, failed, undefined, {
        beforeCommit: async (_tx, result) => {
          expect(result.nodeId).toBe(failed);
          throw new Error("stopped before the commit");
        },
      }),
    ).rejects.toThrow("stopped before the commit");
    expect(savedNodes(one.db)).toEqual([]);
    expect(one.db.all(sql`select * from verifactu_identities`)).toEqual([]);

    const { nodeId } = await save(one.db, await createSetupBoxName(stateDir, log).newNodeId());
    expect(nodeId).not.toBe(failed);
    expect(nodeId.slice(0, 4)).toBe(failed.slice(0, 4));
    expect(savedNodes(one.db)).toEqual([{ id: nodeId }]);
  });
});
