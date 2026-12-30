import { eq } from "drizzle-orm";
import { persons, type Transaction } from "@waitron/db";
import type { useVenueDb } from "@waitron/db/testing/venue-db.js";
import {
  importConfigurationTables,
  planVenue,
  type ConfigurationBundle,
  type VenueRequest,
} from "@waitron/provisioning";
import { applyHistoricalTestVenue as applyVenue } from "@waitron/provisioning/testing/allocated-venue";
import type { SeriesCodes } from "@waitron/shared";
import { schemaVersionsByModule } from "../backup-manifest.js";
import { buildConfigurationBundle } from "../configuration-transfer.js";
import { ALL_MODULES } from "../modules.js";
import { fixturePasswordHash, fixturePinHash } from "./known-secret-hashes.js";

type Suite = ReturnType<typeof useVenueDb>;

export const practiceRequest = (): VenueRequest => ({
  country: "ES",
  taxId: "B12345674",
  legalName: "Casa Delgado SL",
  taxpayerDomicile: "Calle Mayor 1, Madrid",
  name: "Casa Delgado",
  invoiceLocales: ["es-ES"],
  fiscalTerritory: "ES-common",
  addressLine1: "Calle Mayor 1",
  addressLine2: null,
  postalCode: "28001",
  city: "Madrid",
  province: "Madrid",
  timeZone: "Europe/Madrid",
  dayCutover: "06:00",
  seriesCode: "F",
  fullSeriesCode: "FF",
  correctiveSeriesCode: "R",
  admin: {
    displayName: "Alice",
    email: "owner@example.test",
    pinHash: fixturePinHash("1234"),
    passwordHash: fixturePasswordHash("a secure password"),
  },
});

/** A practice venue set up in `source`: its administrator's id, and what exports it as it is now. */
export async function practiceVenue(source: Suite, codes: Partial<SeriesCodes> = {}) {
  const venue = await applyVenue(planVenue({ ...practiceRequest(), ...codes }, ALL_MODULES), {
    db: source.db,
    modules: ALL_MODULES,
  });
  const [administrator] = await source.db
    .select({ id: persons.id })
    .from(persons)
    .where(eq(persons.displayName, "Alice"));
  const versions = await schemaVersionsByModule(
    { venue: source.db, node: source.node },
    ALL_MODULES,
  );
  return {
    administrator: administrator!.id,
    exported: () =>
      buildConfigurationBundle(
        source.db,
        { ...venue, sourceOperatorId: administrator!.id },
        ALL_MODULES,
        new Date("2026-12-24T12:00:00Z"),
        versions,
      ),
    importInto: (bundle: ConfigurationBundle) => (tx: Transaction) =>
      importConfigurationTables(tx, bundle, ALL_MODULES, versions),
  };
}

/** Sets a new venue up in `target` and imports into it, as one transaction. */
export const setUpImporting = (
  target: Suite,
  importRows: (tx: Transaction) => Promise<void>,
  request = practiceRequest(),
) =>
  applyVenue(planVenue(request, ALL_MODULES), {
    db: target.db,
    modules: ALL_MODULES,
    beforeCommit: importRows,
  });
