import { SETUP_MODULES } from "@waitron/dashboard-modules/setup";
import type {
  ModuleRecoveryEntry,
  ModuleRecoveryPreparationRequest,
  RecoveryOperationBinding,
} from "@waitron/module/src/setup-contract.js";
import type { RecoveryBackupPreview } from "../api/client.js";
import { currentLocale } from "../i18n/t.js";

export type RecoveryEntryField = "recoveryOperation" | "nodeRecoverySecret";

type RecoveryEntryOptions = {
  binding: RecoveryOperationBinding;
  prepare: (request: ModuleRecoveryPreparationRequest) => Promise<unknown>;
  boxAddress?: string;
  masterKey: string;
  confirmed: { oldBoxGone: boolean; soleRecovery: boolean };
};

function contributionFor(preview: RecoveryBackupPreview) {
  const module = preview.fiscalSelection?.module;
  return module === undefined ? undefined : SETUP_MODULES.find((entry) => entry.module === module);
}

export type RestorablePreview = RecoveryBackupPreview & {
  fiscalSelection: NonNullable<RecoveryBackupPreview["fiscalSelection"]>;
  nodeRecoveryKeyName: string;
};

/** Whether this box has a module that can restore the backup, and the backup a key to restore it. */
export function canRestore(preview: RecoveryBackupPreview): preview is RestorablePreview {
  return Boolean(
    preview.fiscalSelection &&
    preview.nodeRecoveryKeyName &&
    contributionFor(preview)?.createRecovery,
  );
}

/** A restore of this backup under a new event: the box treats a repeated event as the same restore. */
export function recoveryBinding(preview: RestorablePreview): RecoveryOperationBinding {
  return {
    module: preview.fiscalSelection.module,
    action: "restore",
    eventId: crypto.randomUUID(),
    sourceId: preview.activationSourceId ?? preview.sourceId,
    targetNodeId: preview.nodeId,
  };
}

/** The fiscal module's entry for this backup. */
export function createRecoveryEntry(
  preview: RestorablePreview,
  options: RecoveryEntryOptions,
): ModuleRecoveryEntry {
  return contributionFor(preview)!.createRecovery!({
    locale: currentLocale(),
    selection: {
      ...preview.fiscalSelection,
      sourceId: preview.sourceId,
      taxId: preview.taxpayer.taxId,
      environment: preview.environment,
      nodeId: preview.nodeId,
      keyName: preview.nodeRecoveryKeyName,
    },
    ...options,
  });
}

/** The invoices this browser kept for the backup's business, or null when it kept none. */
export function recoveryEvidence(preview: RecoveryBackupPreview): HTMLElement | null {
  return (
    contributionFor(preview)?.createRecoveryEvidence?.({
      locale: currentLocale(),
      taxId: preview.taxpayer.taxId,
      environment: preview.environment,
    }) ?? null
  );
}
