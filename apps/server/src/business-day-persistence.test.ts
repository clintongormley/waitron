import { nodeDumpEntry } from "./testing/node-copy.js";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import {
  settings as businessDaySettingsTable,
  dayCutoverChanges,
  openVenueDatabase,
  stampDeployment,
  invoiceSeries,
  withTransaction,
  readVenueClock,
} from "@waitron/db";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import { applyMigrations, manifestSets, migrationOptionsFor } from "@waitron/migrations";
import { businessDayBounds } from "@waitron/shared";
import { resolveDepartmentService } from "@waitron/venue-service";
import { sql, eq } from "drizzle-orm";
import { ALL_MODULES } from "./modules.js";
import { setupVenue } from "./testing/venue-fixtures.js";
import { buildManifest } from "./backup-manifest.js";
import { packSealedArchive } from "./testing/master-key-archive.js";
import { encryptArtifact } from "./artifact-cipher.js";
import { restoreFromArtifact } from "./restore.js";
import { allocationFixture } from "@waitron/fiscal-verifactu/test/allocation-fixture.js";
import { decodeMasterKeyCode, nodeId } from "@waitron/shared";
import { mintMasterKey } from "./testing/master-key.js";
import { createRecoveryRestoreRunner } from "./recovery-module-operation.js";
import { wipeVenueDatabases } from "./db-wipe.js";
import { readVenueDetails } from "./venue-details.js";

const migrations = migrationOptionsFor(manifestSets(), null);
const suite = useVenueDb({ migrations });

describe("business-day timeline through cold restore and reset", () => {
  it("retains effective and pending rows, derives activation on reads and clears them only on a venue wipe", async () => {
    const venue = await setupVenue(suite.db);
    await suite.db.insert(dayCutoverChanges).values([
      {
        effectiveBusinessDay: "2026-11-04",
        dayCutover: "03:00:00",
      },
      {
        effectiveBusinessDay: "2026-11-10",
        dayCutover: "07:00:00",
      },
    ]);
    await suite.db
      .update(businessDaySettingsTable)
      .set({ revision: 5 })
      .where(eq(businessDaySettingsTable.module, "business_day"));
    const changes = await suite.db.select().from(dayCutoverChanges);
    const settings = await suite.db
      .select({ revision: businessDaySettingsTable.revision })
      .from(businessDaySettingsTable)
      .where(eq(businessDaySettingsTable.module, "business_day"));
    const department = (
      await suite.db.execute<{ id: string }>(sql`select id from departments where is_default`)
    ).rows[0]!.id;
    const moments = ["2026-11-10T05:59:59.999Z", "2026-11-10T06:00:00.000Z"];
    const serviceBefore = [];
    for (const moment of moments)
      serviceBefore.push(
        await withTransaction(suite.db, (tx) =>
          resolveDepartmentService(tx, department, new Date(moment)),
        ),
      );
    const root = await mkdtemp(join(tmpdir(), "a495-cold-restore-"));
    try {
      const dump = join(root, "copy.db");
      await stampDeployment(suite.db, "preproduction");
      const secret = (await mintMasterKey(suite.db)).secret;
      const series = await suite.db.select().from(invoiceSeries);
      const fixture = allocationFixture({
        node: { nodeId: nodeId(venue.cfg.nodeId) },
        taxpayerNif: (
          await suite.db.execute<{ taxId: string }>(sql`select tax_id as taxId from taxpayer`)
        ).rows[0]!.taxId,
        identity: "P000042",
        recoveryKey: true,
        bases: series.map(({ code, purpose }) => ({ code, purpose })),
      });
      const held = fixture.request("restore");
      const modules = ALL_MODULES.map((module) =>
        module.name === "fiscal-verifactu" ? { ...module, operations: held.preparation } : module,
      );
      await suite.db.archiveTo(dump);
      const manifest = await buildManifest({
        db: suite.db,
        node: suite.node,
        modules: ALL_MODULES,
        environment: "preproduction",
        now: new Date("2026-11-08T12:00:00Z"),
      });
      const artifact = encryptArtifact(
        packSealedArchive(
          [
            { name: "manifest.json", bytes: Buffer.from(JSON.stringify(manifest)) },
            { name: "db.dump", bytes: await readFile(dump) },
            await nodeDumpEntry(suite.node, root),
            {
              name: "secrets/secrets.env",
              bytes: Buffer.from(
                "WAITRON_CREDENTIALS_KEY=" +
                  Buffer.alloc(32, 5).toString("base64") +
                  "\nWAITRON_CREDENTIALS_KEY_VERSION=1\n",
              ),
            },
            {
              name: "secrets/trading.env",
              bytes: Buffer.from(`WAITRON_NODE_ID=${venue.cfg.nodeId}\n`),
            },
          ],
          decodeMasterKeyCode(secret),
        ),
        "a495-recovery-key",
      );
      const venueDir = join(root, "venue");
      await restoreFromArtifact({
        artifact,
        recoveryKey: "a495-recovery-key",
        masterKey: secret,
        stateDir: join(root, "state"),
        stagingDir: join(root, "staging"),
        venueDir,
        migrationsRoot: null,
        modules,
        withModuleOperations: createRecoveryRestoreRunner(
          modules,
          { binding: held.binding, input: held.input },
          secret,
        ),
        environment: "preproduction",
        log: () => {},
      });
      const restored = await openVenueDatabase(venueDir);
      try {
        const clock = await withTransaction(restored.venue, (tx) => readVenueClock(tx));
        expect(businessDayBounds(clock, "2026-11-09")).toEqual({
          startAt: "2026-11-09T02:00:00.000Z",
          endAt: "2026-11-10T06:00:00.000Z",
        });
        for (const [index, moment] of moments.entries()) {
          const model = await withTransaction(restored.venue, (tx) =>
            readVenueDetails(tx, new Date(moment)),
          );
          expect(model.businessDayClock.revision).toBe(5);
          expect(model.businessDayClock.currentBusinessDay).toBe(
            index === 0 ? "2026-11-09" : "2026-11-10",
          );
          expect(model.businessDayClock.pending === null).toBe(index === 1);
          expect(
            await withTransaction(restored.venue, (tx) =>
              resolveDepartmentService(tx, department, new Date(moment)),
            ),
          ).toEqual(serviceBefore[index]);
        }
        expect(await restored.venue.select().from(dayCutoverChanges)).toEqual(changes);
        expect(
          await restored.venue
            .select({ revision: businessDaySettingsTable.revision })
            .from(businessDaySettingsTable)
            .where(eq(businessDaySettingsTable.module, "business_day")),
        ).toEqual(settings);
      } finally {
        await restored.close();
      }
      await wipeVenueDatabases(venueDir, join(root, "state"));
      await applyMigrations(venueDir, migrations);
      const reset = await openVenueDatabase(venueDir);
      try {
        expect(await reset.venue.select().from(dayCutoverChanges)).toEqual([]);
        expect(
          await reset.venue
            .select({ revision: businessDaySettingsTable.revision })
            .from(businessDaySettingsTable)
            .where(eq(businessDaySettingsTable.module, "business_day")),
        ).toEqual([]);
      } finally {
        await reset.close();
      }
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  });
});
