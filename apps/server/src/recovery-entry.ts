import { AppError } from "@waitron/shared";
import { assertNoStartAgainDeletion, createFirstSetupCoordinator } from "@waitron/provisioning";
import type { ModuleOperationHost, WaitronModule } from "@waitron/module";
import { readRecoveryCopyPreview } from "./recovery-backup-preview.js";
import { createSelectedRecoveryPreparation } from "./recovery-preparation.js";
import {
  createRecoveryRestoreRunner,
  type RecoveryOperationInput,
} from "./recovery-module-operation.js";
import {
  readArtifactNode,
  type RestoreOperationRunner,
  type ValidatedArtifact,
} from "./restore.js";
import type { BootReading } from "./boot-reader.js";
import "./errors.js";

export interface RecoveryEntryContext {
  readonly selectedSourceId: string;
  readonly oldBoxGone: boolean;
  readonly soleRecovery: boolean;
  readonly successorGone?: boolean;
}

export function parseRecoveryEntryContext(value: unknown): RecoveryEntryContext | null {
  if (typeof value !== "object" || value === null || Array.isArray(value)) return null;
  const context = value as Record<string, unknown>;
  const hasSuccessorAnswer = Object.hasOwn(context, "successorGone");
  if (
    Object.keys(context).length !== (hasSuccessorAnswer ? 4 : 3) ||
    (hasSuccessorAnswer && typeof context.successorGone !== "boolean") ||
    !Object.hasOwn(context, "selectedSourceId") ||
    !Object.hasOwn(context, "oldBoxGone") ||
    !Object.hasOwn(context, "soleRecovery") ||
    typeof context.selectedSourceId !== "string" ||
    context.selectedSourceId.trim() === "" ||
    context.selectedSourceId.length > 256 ||
    typeof context.oldBoxGone !== "boolean" ||
    typeof context.soleRecovery !== "boolean"
  )
    return null;
  return {
    selectedSourceId: context.selectedSourceId,
    oldBoxGone: context.oldBoxGone,
    soleRecovery: context.soleRecovery,
    ...(hasSuccessorAnswer && { successorGone: context.successorGone === true }),
  };
}

export async function createRecoveryEntryRunner(options: {
  stateDir: string;
  venueDir: string;
  migrationsRoot: string | null;
  modules: readonly WaitronModule[];
  copy: ValidatedArtifact;
  operation: RecoveryOperationInput;
  secret: unknown;
  context: RecoveryEntryContext;
  timeServiceSynchronised?: () => Promise<boolean>;
  readBoot?: () => BootReading;
  startClockConfirmation?: ModuleOperationHost["startClockConfirmation"];
  startClockChosenMinute?: ModuleOperationHost["startClockChosenMinute"];
}): Promise<RestoreOperationRunner> {
  await assertNoStartAgainDeletion(options.venueDir);
  const { operation, copy, context } = options;
  const preview = await readRecoveryCopyPreview(copy, context.selectedSourceId, options);
  // A manual recovery has no module to resume. Its supplied operation still authenticates
  // against the selected database before placement.
  if (
    preview.fiscalSelection === undefined &&
    context.successorGone &&
    context.oldBoxGone &&
    context.soleRecovery &&
    operation.binding.sourceId === copy.sourceId
  )
    return createRecoveryRestoreRunner(options.modules, operation, options.secret);
  const selected = { ...preview, activationSourceId: copy.sourceId };
  const node = await readArtifactNode(copy);
  const service = createSelectedRecoveryPreparation({
    stateDir: options.stateDir,
    venueDir: options.venueDir,
    modules: options.modules,
    secret: options.secret,
    coordinator: createFirstSetupCoordinator(),
    binding: operation.binding,
    node,
    selected,
    timeServiceSynchronised: options.timeServiceSynchronised,
    readBoot: options.readBoot,
    startClockConfirmation: options.startClockConfirmation,
    startClockChosenMinute: options.startClockChosenMinute,
    database() {
      throw new AppError("module.operation_invalid", { module: operation.binding.module });
    },
    nodeDatabase() {
      throw new AppError("module.operation_invalid", { module: operation.binding.module });
    },
    // These declarations are independent of the allocation; local locks do not establish them.
    readIsolation: async () => ({
      oldMachineAbsent: false,
      oldMachineOffline: context.oldBoxGone,
      noParallelRecovery: context.soleRecovery,
    }),
  });
  return service.runner(operation.input, { refresh: true });
}
