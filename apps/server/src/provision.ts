import {
  stampDeployment,
  type PracticeMode,
  readSettings,
  saveSettings,
  type Database,
  type DeploymentEnvironment,
  type Transaction,
} from "@waitron/db";
import {
  applyVenue,
  recoverProvisionedVenue as recoverSharedVenue,
  parseInitialVenueInput,
  initialVenueApplyInput,
  assertNoForeignTaxpayer,
  planVenue,
  readTaxpayerIdentities,
  throwawayApplyInput,
  venueFiscalSelection,
  type VenueRequest,
  type VenueResult,
  type InitialVenueInput,
} from "@waitron/provisioning";
import { AppError } from "@waitron/shared";
import {
  disabledProvisionOnly,
  enabledModules,
  fiscalSlot,
  modulesSettings,
  serializeModuleConfig,
  type WaitronModule,
  type ModuleConfig,
} from "@waitron/module";
import { ALL_MODULES } from "./modules.js";
import "./errors.js";

/**
 * The operator `base` with the fiscal slot forced onto the module the venue's TERRITORY selects — the
 * territory, not a default or a toggle, decides the slot. Throws `fiscal.regime_not_implemented` for an
 * unimplemented territory.
 */
export function venueModuleConfig(base: ModuleConfig, fiscalTerritory: string): ModuleConfig {
  return venueFiscalSelection(ALL_MODULES, fiscalTerritory, base).config;
}

export interface ProvisionRequest {
  /** The fiscal environment this box is being stamped for. Demo and Prepare are preproduction. */
  environment: "production" | "preproduction";
  /** Left out for Live, which saves none. */
  practice?: PracticeMode;
  /** Every field the wizard collects. */
  venue: VenueRequest;
  /** Server-derived from the selected Live journey; browser input cannot name a staged file directly. */
  configurationImport?: boolean;
  configurationDigest?: string;
  /** The import goes to a different taxpayer: the request's tax ID must differ from the bundle's. */
  newTaxpayer?: boolean;
  initialOperations?: InitialVenueInput;
  /** The venue's enabled module that offers one makes its own preproduction allocation. Never
   * together with `initialOperations`. */
  initialAllocation?: {
    readonly kind: "throwaway";
    readonly hostEnvironment: DeploymentEnvironment;
  };
}

export interface ProvisionDeps {
  ownerDb: Database;
  /** The fiscal slot ALREADY resolved to exactly one member by the caller's `venueModuleConfig`. */
  readonly moduleConfig: ModuleConfig;
  /** Echoed by `provisioning.foreign_taxpayer`, so it must never carry a secret. */
  readonly database: string;
  readonly stateDir: string;
  /** The node identifier of a venue that makes its own allocation; one is made when absent. */
  readonly initialNodeId?: string;
  readonly beforeTransaction?: () => Promise<void>;
  readonly beforeCommit?: (tx: Transaction, result: VenueResult) => Promise<void>;
}

export async function recoverProvisionedVenue(
  ownerDb: Database,
  req: ProvisionRequest,
  availableModules: readonly WaitronModule[] = ALL_MODULES,
): Promise<VenueResult> {
  const result = await recoverSharedVenue(ownerDb, req, availableModules);
  await stampDeployment(ownerDb, req.environment, req.practice ?? null);
  return result;
}

/**
 * Callers must serialize provisioning: the taxpayer-exists read is not atomic with `applyVenue`. The
 * setup route supplies a process-local latch; the checks below reject sequential retries.
 *
 * The stamp stays outside the venue transaction, after the activation marker when supplied, so a
 * refusal before that marker leaves no stamp to block the original host from restarting.
 */
export async function provisionVenue(
  deps: ProvisionDeps,
  req: ProvisionRequest,
  availableModules: readonly WaitronModule[] = ALL_MODULES,
): Promise<VenueResult> {
  const blocked = disabledProvisionOnly(availableModules, deps.moduleConfig);
  if (blocked.length > 0) {
    throw new AppError("module.provision_only_disabled", { module: blocked[0]! });
  }
  // The plan and the apply are built from this SAME list, so no seed can be named that the runner
  // does not hold.
  const modules = enabledModules(availableModules, deps.moduleConfig);
  const initial =
    req.initialOperations === undefined ? undefined : parseInitialVenueInput(req.initialOperations);
  if (
    initial === null ||
    (initial !== undefined && req.initialAllocation !== undefined) ||
    initial?.inputs.some(
      (input) =>
        !modules.some(
          (module) =>
            module.name === input.module &&
            module.operations !== undefined &&
            module.provisioning?.seed !== undefined,
        ),
    )
  )
    throw new AppError("setup.request_invalid", { field: "initialOperations" });

  // `null`: no node is minted yet, so there is no stamped regime to compare against.
  fiscalSlot(modules, null);

  const plan = planVenue(req.venue, modules);

  // A FOREIGN identity is refused first (`provisioning.foreign_taxpayer`); only then is any present row
  // a re-provision. `taxpayer_singleton_ck` pins the id to 1, so a non-empty read IS the taxpayer.
  const ensure = plan.find((a) => a.kind === "ensure-taxpayer");
  const present = await readTaxpayerIdentities(deps.ownerDb);
  if (ensure !== undefined && ensure.kind === "ensure-taxpayer") {
    assertNoForeignTaxpayer(
      present,
      { country: ensure.country, taxId: ensure.taxId },
      deps.database,
    );
  }
  if (present.length > 0) {
    throw new AppError("setup.already_provisioned", {});
  }

  const throwaway =
    req.initialAllocation === undefined
      ? undefined
      : throwawayApplyInput(
          plan,
          modules,
          [req.initialAllocation.hostEnvironment, req.environment],
          deps.initialNodeId,
        );

  let remaining = modules.filter(
    (module) =>
      module.operations !== undefined &&
      initial?.inputs.some((input) => input.module === module.name),
  ).length;
  const preparedModules =
    deps.beforeTransaction === undefined
      ? modules
      : modules.map((module) => {
          if (
            module.operations === undefined ||
            !initial?.inputs.some((input) => input.module === module.name)
          )
            return module;
          const operations = module.operations;
          return {
            ...module,
            operations: {
              prepare: <T>(
                operation: import("@waitron/module").ModuleOperationInput,
                run: (prepared: import("@waitron/module").ModuleOperationInput) => Promise<T>,
              ) =>
                operations.prepare(operation, async (prepared) => {
                  if (--remaining === 0) {
                    await deps.beforeTransaction!();
                    await stampDeployment(deps.ownerDb, req.environment, req.practice ?? null);
                  }
                  return run(prepared);
                }),
            },
          };
        });
  if (deps.beforeTransaction === undefined || remaining === 0) {
    await deps.beforeTransaction?.();
    await stampDeployment(deps.ownerDb, req.environment, req.practice ?? null);
  }
  const result = await applyVenue(plan, {
    ...(initial === undefined ? {} : initialVenueApplyInput(initial)),
    db: deps.ownerDb,
    modules: preparedModules,
    ...throwaway,
    beforeCommit: async (tx, result) => {
      await deps.beforeCommit?.(tx, result);
      const definition = modulesSettings(availableModules);
      const saved = await readSettings(tx, definition);
      await saveSettings(tx, definition, {
        doc: { modules: serializeModuleConfig(deps.moduleConfig) },
        expectedRevision: saved.revision,
        personId: null,
      });
    },
  });

  return result;
}
