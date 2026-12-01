import { expect, it } from "vitest";
import { ALL_MODULES } from "@waitron/composition";
import { readPackRecord, savePackRecord, withTransaction } from "@waitron/db";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import { appliedSchemaVersion, manifestSets, migrationOptionsFor } from "@waitron/migrations";
import { modulesWithSets } from "@waitron/module";
import { request } from "../test/first-setup-request.js";
import { applyHistoricalTestVenue as applyVenue } from "../test/allocated-venue.js";
import { planVenue } from "./venue-plan.js";
import { buildConfigurationBundle } from "./configuration-transfer.js";

const suite = useVenueDb({ migrations: migrationOptionsFor(manifestSets(), null) });

it("a configuration export carries no recovery_pack document", async () => {
  const source = await applyVenue(
    planVenue(
      {
        ...request,
        taxId: "B24681390",
        admin: {
          displayName: "Admin",
          email: "admin@example.test",
          pinHash: "synthetic-pin",
          passwordHash: "synthetic-password",
        },
      },
      ALL_MODULES,
    ),
    { db: suite.db, modules: ALL_MODULES },
  );
  const record = {
    number: 2,
    madeAt: "2026-11-30T10:00:00.000Z",
    madeBy: null,
    cloudQr: false,
    masterKeyPack: 1,
    masterKeySince: "2026-11-20T10:00:00.000Z",
  };
  await withTransaction(suite.db, (tx) => savePackRecord(tx, record));
  const versions: Record<string, number> = {};
  for (const module of modulesWithSets(ALL_MODULES))
    versions[module.name] = await appliedSchemaVersion(
      { venue: suite.db, node: suite.node },
      module.migrations,
    );
  const bundle = await buildConfigurationBundle(
    suite.db,
    source,
    ALL_MODULES,
    new Date("2026-11-30T12:00:00Z"),
    versions,
  );
  expect(await readPackRecord(suite.db)).toEqual(record);
  expect(Object.keys(bundle.settings)).not.toContain("recovery_pack");
  expect(JSON.stringify(bundle)).not.toContain("masterKeyPack");
  expect(JSON.stringify(bundle)).not.toContain("masterKeySince");
});
