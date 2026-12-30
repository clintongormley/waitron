import { AsyncLocalStorage } from "node:async_hooks";
import { isDeepStrictEqual } from "node:util";
import { randomUUID } from "node:crypto";
import { AppError, readVariable } from "@waitron/shared";
import { readDeploymentEnvironment, withTransaction, type Database } from "@waitron/db";
import {
  configureModuleOperations,
  enabledModules,
  initialSetupFor,
  modulesWithSets,
  type ModuleClockSetAnswer,
  type ModuleClockSetRequest,
  type ModuleOperationHost,
  type OperationBinding,
  type WaitronModule,
  type ModuleConfig,
} from "@waitron/module";
import { createSetupPreparationHost } from "./setup-preparation-host.js";
import {
  createFirstSetupCoordinator,
  createFirstSetupStore,
  type FirstSetupCoordinator,
  type FirstSetupHold,
} from "./first-setup-state.js";
import { planVenue, VENUE_FIELDS } from "./venue-plan.js";
import { venueFiscalSelection } from "./venue-fiscal.js";
import { createFirstSetupResolutionInspection } from "./first-setup-resolution-inspection.js";
import { createFirstSetupOwner } from "./first-setup-owner.js";
import { firstSetupModuleContext } from "./first-setup-module-context.js";
import {
  createFirstSetupPreparation,
  type PreparationAuthority,
} from "./first-setup-preparation.js";
import { createFirstSetupNodeKeys } from "./first-setup-node-key.js";
import { createFirstSetupRecoveryDelivery } from "./first-setup-recovery-delivery.js";
import { createFirstSetupCommandDelivery } from "./first-setup-command-document.js";
import { createNameWait, type NameWait } from "./name-wait.js";
import "./errors.js";
export function createModuleOperationHost(
  environment: Readonly<Record<string, string | undefined>>,
  evidence?: {
    read?: ModuleOperationHost["readPublicEvidence"];
    withPreparationState?: ModuleOperationHost["withPreparationState"];
    readSetupFacts?: ModuleOperationHost["readSetupFacts"];
    readRecoveryFacts?: ModuleOperationHost["readRecoveryFacts"];
    testClock?: ModuleOperationHost["testClock"];
    setBoxClock?: ModuleOperationHost["setBoxClock"];
    timeServiceSynchronised?: ModuleOperationHost["timeServiceSynchronised"];
    goLiveTime?: ModuleOperationHost["goLiveTime"];
    readBoot?: ModuleOperationHost["readBoot"];
    nameWaitedMs?: ModuleOperationHost["nameWaitedMs"];
  },
): ModuleOperationHost {
  return Object.freeze({
    environment: Object.freeze({ ...environment }),
    ...(evidence?.testClock === undefined ? {} : { testClock: evidence.testClock }),
    ...(evidence?.setBoxClock === undefined ? {} : { setBoxClock: evidence.setBoxClock }),
    ...(evidence?.timeServiceSynchronised === undefined
      ? {}
      : { timeServiceSynchronised: evidence.timeServiceSynchronised }),
    ...(evidence?.goLiveTime === undefined ? {} : { goLiveTime: evidence.goLiveTime }),
    ...(evidence?.readBoot === undefined ? {} : { readBoot: evidence.readBoot }),
    ...(evidence?.nameWaitedMs === undefined ? {} : { nameWaitedMs: evidence.nameWaitedMs }),
    ...(evidence?.readSetupFacts === undefined ? {} : { readSetupFacts: evidence.readSetupFacts }),
    ...(evidence?.readRecoveryFacts === undefined
      ? {}
      : { readRecoveryFacts: evidence.readRecoveryFacts }),
    ...(evidence?.withPreparationState === undefined
      ? {}
      : { withPreparationState: evidence.withPreparationState }),
    readPublicEvidence: async (binding: OperationBinding) => evidence?.read?.(binding),
  });
}

export function createFirstSetupRuntime(options: {
  environment: Readonly<Record<string, string | undefined>>;
  stateDir: string;
  venueDir: string;
  modules: readonly WaitronModule[];
  moduleConfig?: () => ModuleConfig;
  database?: () => Database | undefined;
  freezeConfiguration?: (
    request: import("./venue-plan.js").VenueRequest,
    newTaxpayer: boolean,
  ) => Promise<
    NonNullable<import("./first-setup-state.js").FirstSetupFrozen["configurationImport"]>
  >;
  assertClaimAllowed?: (hold: FirstSetupHold) => Promise<void>;
  readPublicEvidence?: ModuleOperationHost["readPublicEvidence"];
  testClock?: ModuleOperationHost["testClock"];
  timeServiceSynchronised?: ModuleOperationHost["timeServiceSynchronised"];
  goLiveTime?: ModuleOperationHost["goLiveTime"];
  readBoot?: ModuleOperationHost["readBoot"];
  /** Set only by a test: the clock that expires the owner's password grants. */
  grantClock?: () => number;
  /** The server's own count, when it already has one. */
  nameWait?: NameWait;
  /** Sets the box's clock for the setup page, `person` naming the administrator reserved at claim. */
  setBoxClock?: (
    request: ModuleClockSetRequest,
    person: () => Promise<{ id: string; name: string }>,
  ) => Promise<ModuleClockSetAnswer>;
}) {
  const sharedCoordinator = createFirstSetupCoordinator();
  const holds = new AsyncLocalStorage<FirstSetupHold>();
  const replacementAuthority = new AsyncLocalStorage<PreparationAuthority>();
  const authorizeWrite = async (purpose: keyof PreparationAuthority) => {
    const state = await store.read();
    if (state === null || !["claimed", "consumption-intent"].includes(state.status))
      throw new AppError("setup.attempt_conflict", {});
    const authority = replacementAuthority.getStore();
    if (authority === undefined) throw new AppError("setup.owner_required", {});
    await authority[purpose]();
  };
  const coordinator: FirstSetupCoordinator = {
    busy: sharedCoordinator.busy,
    run: (body) => sharedCoordinator.run((hold) => holds.run(hold, () => body(hold))),
    held: (hold, body) => sharedCoordinator.held(hold, () => holds.run(hold, body)),
  };
  const preparation: { current?: ReturnType<typeof createSetupPreparationHost> } = {};
  const setBoxClock = options.setBoxClock;
  const bootId = randomUUID();
  const readBoot = options.readBoot;
  const nameWait = options.nameWait ?? createNameWait(options.testClock?.monotonic);
  const host = createModuleOperationHost(options.environment, {
    testClock: options.testClock,
    nameWaitedMs: nameWait.waitedMs,
    ...(setBoxClock === undefined
      ? {}
      : {
          setBoxClock: (_binding: OperationBinding, request: ModuleClockSetRequest) =>
            setBoxClock(request, async () => {
              const state = await store.read();
              if (state === null) throw new AppError("setup.owner_required", {});
              return {
                id: state.frozen.administratorId,
                name: state.frozen.request.admin.displayName,
              };
            }),
        }),
    timeServiceSynchronised: options.timeServiceSynchronised,
    goLiveTime: options.goLiveTime,
    // A time agreed at the series step must not outlive this start of the server, as the
    // owner's grants do not, so the box's boot id is paired with this start's.
    ...(readBoot === undefined
      ? {}
      : {
          readBoot: () => {
            const boot = readBoot();
            return { ms: boot.ms, id: boot.id === null ? null : `${boot.id} ${bootId}` };
          },
        }),
    readSetupFacts: async (binding) => {
      if (preparation.current === undefined) throw new AppError("setup.not_ready", {});
      return preparation.current.readSetupFacts(binding);
    },
    read: async (binding) => options.readPublicEvidence?.(binding),
    withPreparationState: (binding, run) => {
      if (preparation.current === undefined) throw new AppError("setup.not_ready", {});
      return preparation.current.withPreparationState(binding, run);
    },
  });
  const modules = configureModuleOperations(options.modules, host);
  const store = createFirstSetupStore({ ...options, coordinator });
  const retained = modules.flatMap((module) => {
    const sources = module.provisioning?.initialSetup?.resolutionEvidence?.();
    return sources === undefined ? [] : [sources];
  });
  const resolution = createFirstSetupResolutionInspection({
    ...options,
    store,
    migrationsRoot: readVariable(options.environment, "WAITRON_MIGRATIONS_DIR") || null,
    expectedMigrationSets: modulesWithSets(options.modules).map((module) => module.migrations.name),
    publicEvidencePaths: retained.flatMap((sources) => sources.files),
    publicEvidenceDirectories: retained.flatMap((sources) => sources.directories),
  });
  const owner = createFirstSetupOwner({
    ...options,
    now: options.grantClock,
    store,
    coordinator,
    bootId,
    freeze: async (request, environment, ids, intent) => {
      const selection = venueFiscalSelection(
        modules,
        request.fiscalTerritory,
        options.moduleConfig?.(),
      );
      const selected = enabledModules(modules, selection.config);
      planVenue(request, selected);
      let configurationImport;
      if (intent?.configurationImport) {
        if (options.freezeConfiguration === undefined) throw new AppError("setup.not_ready", {});
        configurationImport = await options.freezeConfiguration(
          request,
          intent.newTaxpayer === true,
        );
      }
      return {
        ...ids,
        ...(configurationImport === undefined ? {} : { configurationImport }),
        sourceId: `first-setup:${ids.attemptId}`,
        environment,
        request,
        modules: selected.map((module) => ({
          module: module.name,
          version: module.version,
          eventId: randomUUID(),
          request: null,
        })),
      };
    },
  });
  const keys = createFirstSetupNodeKeys({ ...options, store, coordinator, owner });
  const recoveryDelivery = createFirstSetupRecoveryDelivery({
    ...options,
    modules,
    store,
    coordinator,
    owner,
    keys,
  });
  preparation.current = createSetupPreparationHost({
    ...options,
    currentHold: () => holds.getStore(),
    readSetupFacts: async (held, check) => {
      const state = await store.read();
      check();
      if (state === null) throw new AppError("setup.owner_required", {});
      const context = firstSetupModuleContext(state, held.module);
      if (!isDeepStrictEqual(context.binding, held))
        throw new AppError("setup.attempt_conflict", {});
      const selected = enabledModules(
        modules,
        venueFiscalSelection(
          modules,
          state.frozen.request.fiscalTerritory,
          options.moduleConfig?.(),
        ).config,
      );
      if (
        !isDeepStrictEqual(
          selected.map(({ name, version }) => ({ module: name, version })),
          state.frozen.modules.map(({ module, version }) => ({ module, version })),
        )
      )
        throw new AppError("setup.attempt_conflict", {});
      const database = options.database?.();
      const contribution = initialSetupFor(modules, held.module);
      if (database === undefined || contribution?.localHistory === undefined)
        throw new AppError("setup.not_ready", {});
      const localHistory = await withTransaction(database, async (tx) => {
        check();
        const environment = await readDeploymentEnvironment(database);
        check();
        if (environment !== null && environment !== state.frozen.environment)
          throw new AppError("setup.attempt_conflict", {});
        return contribution.localHistory!(tx, environment);
      });
      check();
      const continuationContext = [
        state.frozen.attemptId,
        context.country,
        context.taxId,
        context.environment,
        Object.fromEntries(VENUE_FIELDS.map((field) => [field, state.frozen.request[field]])),
        context.bases,
        state.frozen.modules.map(({ module, version }) => ({ module, version })),
        state.frozen.configurationImport ?? null,
      ];
      return structuredClone({
        context,
        continuationKey: JSON.stringify(continuationContext),
        contextKey: JSON.stringify([
          continuationContext[0],
          state.ownerGeneration,
          ...continuationContext.slice(1),
        ]),
        localHistory,
      });
    },
    coordinator,
    withVenueExclusion: (body) => resolution.withVenueExclusion(body),
    authorizeReplacement: () => authorizeWrite("intent"),
    authorizeWait: () => authorizeWrite("wait"),
    authorize: async (binding) => {
      const state = await store.read();
      const module = state?.frozen.modules.find((entry) => entry.module === binding.module);
      const installed = modules.find((entry) => entry.name === binding.module);
      if (
        state === null ||
        !["claimed", "consumption-intent", "activation-started"].includes(state.status) ||
        binding.action !== "setup" ||
        binding.sourceId !== state.frozen.sourceId ||
        binding.targetNodeId !== state.frozen.nodeId ||
        module === undefined ||
        binding.eventId !== module.eventId ||
        module.version !== installed?.version
      )
        throw new AppError("setup.attempt_conflict", {});
    },
  });
  const authorization = {
    withPreparationAuthorization<T>(
      authorize: PreparationAuthority,
      run: () => Promise<T>,
    ): Promise<T> {
      return replacementAuthority.run(authorize, run);
    },
  };
  const setupPreparation = createFirstSetupPreparation({
    ...options,
    ...authorization,
    modules,
    owner,
    store,
    coordinator,
  });
  return {
    ...authorization,
    ...setupPreparation,
    commandDelivery: createFirstSetupCommandDelivery({
      ...options,
      modules,
      owner,
      keys,
      recoveryDelivery,
      assertSelection: setupPreparation.assertSelection,
    }),
    coordinator,
    store,
    owner,
    resolution,
    modules,
    bootId,
    keys,
    recoveryDelivery,
    nameWait,
  };
}
