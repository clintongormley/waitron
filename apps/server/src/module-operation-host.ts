import { writeModuleConfig } from "./module-config.js";
import { AppError } from "@waitron/shared";
import type { Database } from "@waitron/db";
import {
  enabledModules,
  initialSetupFor,
  type ModuleOperationHost,
  type OperationBinding,
  type WaitronModule,
  type ModuleConfig,
} from "@waitron/module";
import { venueFiscalSelection, createFirstSetupRuntime } from "@waitron/provisioning";
import { createFirstFiscalDelivery } from "./first-fiscal-delivery.js";
import { createFirstFiscalEvidence } from "./first-fiscal-evidence.js";
import { timeServiceReader } from "./clock-service-reading.js";
import { bootReader } from "./boot-reader.js";
export { createModuleOperationHost } from "@waitron/provisioning";

export function createFirstSetupModuleHost(options: {
  environment: Readonly<Record<string, string | undefined>>;
  stateDir: string;
  venueDir: string;
  modules: readonly WaitronModule[];
  moduleConfig?: () => ModuleConfig;
  database?: () => Database | undefined;
  freezeConfiguration?: (
    request: import("@waitron/provisioning").VenueRequest,
    newTaxpayer: boolean,
  ) => Promise<
    NonNullable<import("@waitron/provisioning").FirstSetupFrozen["configurationImport"]>
  >;
  assertClaimAllowed?: (hold: import("@waitron/provisioning").FirstSetupHold) => Promise<void>;
  testClock?: ModuleOperationHost["testClock"];
  timeServiceSynchronised?: ModuleOperationHost["timeServiceSynchronised"];
  goLiveTime?: ModuleOperationHost["goLiveTime"];
  readBoot?: ModuleOperationHost["readBoot"];
  grantClock?: () => number;
  nameWait?: import("@waitron/provisioning").NameWait;
  setBoxClock?: Parameters<typeof createFirstSetupRuntime>[0]["setBoxClock"];
}) {
  const evidence: {
    current?: { read: ModuleOperationHost["readPublicEvidence"] };
  } = {};
  const runtime = createFirstSetupRuntime({
    ...options,
    timeServiceSynchronised: options.timeServiceSynchronised ?? timeServiceReader(),
    readBoot: options.readBoot ?? bootReader().readBoot,
    readPublicEvidence: async (binding) => evidence.current?.read(binding),
  });
  const { coordinator, store, owner, resolution, modules, bootId, keys, recoveryDelivery } =
    runtime;
  const legacyEvidence = createFirstFiscalEvidence({
    ...options,
    modules,
    store,
    coordinator,
    bootId,
    owner,
  });
  const delivery = createFirstFiscalDelivery({
    ...options,
    modules,
    store,
    coordinator,
    owner,
    keys,
    bootId,
  });
  const { assertFreshAssignment, assertSelection, preparation } = runtime;
  const configuredEvidence = {
    ...legacyEvidence,
    invalidate(attemptId: string) {
      legacyEvidence.invalidate(attemptId);
      delivery.invalidate(attemptId);
    },
    async read(binding: OperationBinding) {
      if (binding.action !== "setup") return undefined;
      const state = await store.readResumable();
      if (state === null) throw new AppError("setup.owner_required", {});
      const evidence = (await delivery.has(binding))
        ? await delivery.read(binding)
        : await legacyEvidence.read(binding);
      await assertFreshAssignment(state.state, binding.module);
      return evidence;
    },
  };
  evidence.current = configuredEvidence;
  return {
    roots: { stateDir: options.stateDir, venueDir: options.venueDir },
    withPreparationAuthorization: runtime.withPreparationAuthorization,
    coordinator,
    store,
    owner,
    resolution,
    offerings(territory: string) {
      const selected = enabledModules(
        modules,
        venueFiscalSelection(options.modules, territory, options.moduleConfig?.()).config,
      );
      return selected
        .filter((module) => initialSetupFor(selected, module.name) !== undefined)
        .map((module) => ({ module: module.name, version: module.version }));
    },
    evidence: configuredEvidence,
    keys,
    delivery,
    recoveryDelivery,
    assertFreshAssignment,
    publishSelection(state: import("@waitron/provisioning").FirstSetupState) {
      const database = options.database?.();
      if (database === undefined) throw new AppError("setup.not_ready", {});
      return writeModuleConfig(
        database,
        venueFiscalSelection(
          modules,
          state.frozen.request.fiscalTerritory,
          options.moduleConfig?.(),
        ).config,
        null,
      );
    },
    assertSelection,
    preparation,
    modules,
    nameWait: runtime.nameWait,
  };
}
