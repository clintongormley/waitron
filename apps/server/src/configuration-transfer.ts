import { importConfigurationTables, type ConfigurationBundle } from "@waitron/provisioning";
import type { MigrationFiles } from "@waitron/migrations";
import type { WaitronModule } from "@waitron/module";
import type { ProvisionDeps, ProvisionRequest } from "./provision.js";
import { schemaVersionsByModule } from "./backup-manifest.js";

export async function configurationImport(
  staged: { bundle: ConfigurationBundle } | null,
  store: MigrationFiles,
  modules: readonly WaitronModule[],
  req: ProvisionRequest,
): Promise<Pick<ProvisionDeps, "beforeCommit">> {
  if (!staged) return {};
  const versions = await schemaVersionsByModule(store, modules);
  const carry = req.environment === "production" && !req.newTaxpayer;
  return {
    beforeCommit: (tx, result) =>
      importConfigurationTables(
        tx,
        staged.bundle,
        modules,
        versions,
        carry ? result.nodeId : undefined,
      ),
  };
}

export {
  buildConfigurationBundle,
  exportConfigurationTables,
  encodeConfigurationBundle,
  encodeConfigurationBundleAsync,
  decodeConfigurationBundle,
  validateConfigurationBundle,
  importConfigurationTables,
  type ConfigurationBundle,
  type PreparedVenue,
} from "@waitron/provisioning";
