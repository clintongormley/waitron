import type { KeyRing } from "@waitron/credentials";
import type { VenueDatabase } from "@waitron/db";
import { enabledModules, type ModuleConfig, type WaitronModule } from "@waitron/module";
import { schemaVersionsByModule } from "./backup-manifest.js";
import type { ServerConfig } from "./config.js";
import { createFiscalReadinessStore } from "./fiscal-readiness.js";
import { fiscalReadinessInput, submitFiscalReadiness } from "./fiscal-readiness-runner.js";
import { venueModuleConfig } from "./provision.js";
import type { SetupDeps } from "./setup-api-deps.js";

type Checks = Required<Pick<SetupDeps, "runFiscalTest" | "assertFiscalReady">>;
type Asked = Parameters<Checks["assertFiscalReady"]>[0];

/** The test sale filed with the tax agency, and the check that a matching one was accepted. */
export function createFiscalReadinessChecks(deps: {
  store: Pick<VenueDatabase, "venue" | "node">;
  ring: KeyRing;
  config: Pick<ServerConfig, "stateDir" | "migrationsRoot">;
  build: string;
  moduleConfig: ModuleConfig;
  availableModules: readonly WaitronModule[];
}): Checks {
  const { store, ring, config, build, moduleConfig, availableModules } = deps;
  const prepare = async ({ request, contribution, secret }: Asked) => {
    const resolvedConfig = venueModuleConfig(moduleConfig, request.venue.fiscalTerritory);
    const modules = enabledModules(availableModules, resolvedConfig);
    const moduleVersions = await schemaVersionsByModule(store, modules);
    return {
      modules,
      input: fiscalReadinessInput({
        venue: request.venue,
        contribution,
        secret,
        moduleVersions,
        applicationVersion: build,
      }),
      key: ring.current.key,
    };
  };
  return {
    runFiscalTest: async ({ captureReply, ...asked }) => {
      const { modules, input, key } = await prepare(asked);
      const { request, contribution, secret } = asked;
      return createFiscalReadinessStore(
        config.stateDir,
        () =>
          submitFiscalReadiness({
            captureReply,
            stateDir: config.stateDir,
            migrationsRoot: config.migrationsRoot,
            modules,
            venue: request.venue,
            contribution,
            secret,
            ring,
            readinessInput: input,
          }),
        key,
      ).run(input);
    },
    assertFiscalReady: async (asked) => {
      const { input, key } = await prepare(asked);
      const uncertain = async () => ({ status: "uncertain" as const });
      await createFiscalReadinessStore(config.stateDir, uncertain, key).assertReady(input);
    },
  };
}
