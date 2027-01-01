import { createHash } from "node:crypto";
import { importHours } from "@waitron/venue-service";
import {
  validateConfigurationBundle,
  importConfigurationTables as importTables,
  type ConfigurationBundle,
} from "@waitron/provisioning";
import type { Transaction } from "@waitron/db";
import type { MigrationFiles } from "@waitron/migrations";
import type { WaitronModule } from "@waitron/module";
import type { ProvisionDeps, ProvisionRequest } from "./provision.js";
import { deletePrinter } from "./printer-delete.js";
import { schemaVersionsByModule } from "./backup-manifest.js";

export function freezeImportedHours(
  staged: { bundle: ConfigurationBundle; artifact: Uint8Array },
  cutover: string,
  newTaxpayer: boolean,
) {
  withImportedHours(staged.bundle, cutover);
  return { digest: createHash("sha256").update(staged.artifact).digest("hex"), newTaxpayer };
}

/** Moves the opening hours to a day that starts at `cutover`. */
export function withImportedHours<Bundle extends ConfigurationBundle>(
  bundle: Bundle,
  cutover: string,
): Bundle {
  const from = bundle.venue.dayCutover.slice(0, 5);
  const to = cutover.slice(0, 5);
  if (from === to || !bundle.tables.opening_hours?.length) return bundle;
  const opening_hours = importHours(bundle.tables, from, to, {
    timeZone: bundle.venue.timeZone,
    createdAt: bundle.createdAt,
  });
  return {
    ...bundle,
    venue: { ...bundle.venue, dayCutover: to + ":00" },
    tables: { ...bundle.tables, opening_hours },
  };
}

/** Imports a setup file; a receipt printer that does not arrive working arrives deleted. */
export function importConfigurationTables(
  tx: Transaction,
  bundle: ConfigurationBundle,
  modules: readonly WaitronModule[],
  targetVersions: Readonly<Record<string, number>>,
  productionNodeId?: string,
): Promise<void> {
  return importTables(tx, bundle, modules, targetVersions, { deletePrinter }, productionNodeId);
}

export async function configurationImport(
  staged: { bundle: ConfigurationBundle } | null,
  store: MigrationFiles,
  modules: readonly WaitronModule[],
  req: ProvisionRequest,
): Promise<Pick<ProvisionDeps, "beforeCommit">> {
  if (!staged) return {};
  const versions = await schemaVersionsByModule(store, modules);
  validateConfigurationBundle(staged.bundle, modules, versions);
  const bundle = withImportedHours(staged.bundle, req.venue.dayCutover);
  const carry = req.environment === "production" && !req.newTaxpayer;
  return {
    beforeCommit: (tx, result) =>
      importConfigurationTables(tx, bundle, modules, versions, carry ? result.nodeId : undefined),
  };
}

export {
  buildConfigurationBundle,
  exportConfigurationTables,
  encodeConfigurationBundle,
  encodeConfigurationBundleAsync,
  decodeConfigurationBundle,
  validateConfigurationBundle,
  type ConfigurationBundle,
  type PreparedVenue,
} from "@waitron/provisioning";
