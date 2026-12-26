import { randomBytes } from "node:crypto";
import { expect, it } from "vitest";
import { ALL_MODULES } from "@waitron/composition";
import { loadKeyRing } from "@waitron/credentials";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import { manifestSets, migrationOptionsFor } from "@waitron/migrations";
import { venueFiscalSelection } from "@waitron/provisioning";
import { request } from "../test/first-fiscal.js";
import { createFiscalReadinessChecks } from "./fiscal-readiness-checks.js";

const suite = useVenueDb({ migrations: migrationOptionsFor(manifestSets(), null) });
it("refuses to go on while no matching test sale was accepted", async () => {
  const { config, contribution } = venueFiscalSelection(ALL_MODULES, request.fiscalTerritory);
  const { assertFiscalReady } = createFiscalReadinessChecks({
    store: { venue: suite.db, node: suite.node },
    ring: loadKeyRing({ WAITRON_CREDENTIALS_KEY: randomBytes(32).toString("base64") }),
    config: { stateDir: "/unused", migrationsRoot: "/unused" },
    build: "test",
    moduleConfig: config,
    availableModules: ALL_MODULES,
  });
  await expect(
    assertFiscalReady({ request: { venue: request }, contribution, secret: undefined } as never),
  ).rejects.toMatchObject({ code: "setup.fiscal_test_required" });
});
