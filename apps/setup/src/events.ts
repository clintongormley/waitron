import type {
  BucketRestoreBody,
  SetupApi,
  RecoveryBucket,
  BackupFileChoice,
  RecoveryRestoreCredentials,
} from "./api/client.js";
import type { DeepPartial, Screen } from "./setup-app.js";
import type { ProvisionBody } from "./api/client.js";
import type { OldBoxLive } from "./restore-refusal.js";
import type { LiveBackup } from "./live-backup.js";

/** Typed dispatchers for the events the wizard screens emit up to the shell. */

/** Merge a screen's slice of the provision request into the shell's draft (`setup-patch`). */
export function dispatchSetupPatch(el: EventTarget, patch: DeepPartial<ProvisionBody>): void {
  el.dispatchEvent(
    new CustomEvent("setup-patch", { detail: { patch }, bubbles: true, composed: true }),
  );
}

/** Navigate the wizard to another step (`setup-goto`); the shell owns the visible screen. */
export function dispatchSetupGoto(
  el: EventTarget,
  screen: Screen,
  focus?: "taxId" | "legalName",
): void {
  el.dispatchEvent(
    new CustomEvent("setup-goto", {
      detail: focus ? { screen, focus } : { screen },
      bubbles: true,
      composed: true,
    }),
  );
}

/** Request an advance (`setup-advance`); the shell decides the next step. */
export function dispatchSetupAdvance(el: EventTarget): void {
  el.dispatchEvent(new CustomEvent("setup-advance", { bubbles: true, composed: true }));
}

export function dispatchProvisionRequested(el: EventTarget): void {
  el.dispatchEvent(new CustomEvent("provision-requested", { bubbles: true, composed: true }));
}

/** The join's new handle, or none once Start again ended the join; the shell keeps it for the tab. */
export function dispatchJoinHandle(el: EventTarget, handle: string | undefined): void {
  el.dispatchEvent(
    new CustomEvent("join-handle", { detail: { handle }, bubbles: true, composed: true }),
  );
}

/**
 * Finish joining, asked for by the join screen once the main box has added this box, or by its Try
 * again; the shell posts it with the tab's handle.
 */
export function dispatchJoinFinishRequested(el: EventTarget): void {
  el.dispatchEvent(
    new CustomEvent("join-finish-requested", { detail: {}, bubbles: true, composed: true }),
  );
}

export function dispatchResetRequested(el: EventTarget): void {
  el.dispatchEvent(new CustomEvent("reset-requested", { bubbles: true, composed: true }));
}

export interface RestoreRequestDetail extends RecoveryRestoreCredentials {
  file: BackupFileChoice;
  masterKey: string;
  /** The `sourceId` Review backup answered for `file`. */
  selectedSourceId: string;
  /** The owner answered the old-server question (#646). */
  oldBoxGone: boolean;
}

/**
 * What the shell keeps, in page memory only, of a refused request to draw it again: never its
 * recovery operation or a second master key typed for the authorisation. It keeps the master key
 * that opens the file, so the form can be sent again. `selectedSourceId` is absent when nothing
 * was sent: the page is filled in and reviewed at once.
 */
export type KeptRestoreRequest = Kept<RestoreRequestDetail>;

export function withoutRecoveryCredentials<T extends RecoveryRestoreCredentials>(
  request: T,
): Omit<T, keyof RecoveryRestoreCredentials> {
  const kept: Partial<T> = { ...request };
  delete kept.nodeRecoverySecret;
  delete kept.recoveryOperation;
  delete kept.recoveryContext;
  return kept as Omit<T, keyof RecoveryRestoreCredentials>;
}

export function recoveryCredentials({
  recoveryOperation,
  nodeRecoverySecret,
  recoveryContext,
}: RecoveryRestoreCredentials): RecoveryRestoreCredentials {
  return {
    recoveryOperation,
    nodeRecoverySecret,
    ...(recoveryContext === undefined ? {} : { recoveryContext }),
  };
}

type Kept<T extends RecoveryRestoreCredentials & { selectedSourceId: string }> = Omit<
  T,
  keyof RecoveryRestoreCredentials | "selectedSourceId"
> &
  Partial<Pick<T, "selectedSourceId">> & { retryFor?: string };

export interface StorageSelection {
  retained?: { downloaded: string; stagedId: Promise<string> };
  bucket: RecoveryBucket;
  results: Awaited<ReturnType<SetupApi["findStorageBackups"]>>;
  previous?: StorageSelection["results"];
}
export interface RestoreRequested {
  retryFor?: string;
  answeredAt?: string;
  request: RestoreRequestDetail;
  storage?: StorageSelection;
}

export function dispatchRestoreRequested(
  el: EventTarget,
  request: RestoreRequestDetail,
  storage?: StorageSelection,
  answeredAt?: string,
  retryFor?: string | null,
): void {
  el.dispatchEvent(
    new CustomEvent<RestoreRequested>("restore-requested", {
      detail: { ...(retryFor && { retryFor }), request, answeredAt, ...(storage && { storage }) },
      bubbles: true,
      composed: true,
    }),
  );
}

export type BucketRestoreRequestDetail = BucketRestoreBody;

/** Kept only in page memory. The separate proof for authorising placement is entered again. */
export type KeptBucketRestoreRequest = Kept<BucketRestoreRequestDetail> & {
  storage?: StorageSelection;
};

export interface BucketRestoreRequested {
  retryFor?: string;
  request: BucketRestoreRequestDetail;
  storage?: StorageSelection;
  /** What Review was refused for, when `request.oldBoxGone` answers it. Never sent to the box. */
  answered?: OldBoxLive;
}

export function dispatchBucketRestoreRequested(
  el: EventTarget,
  request: BucketRestoreRequestDetail,
  answered?: OldBoxLive,
  storage?: StorageSelection,
  retryFor?: string | null,
): void {
  el.dispatchEvent(
    new CustomEvent<BucketRestoreRequested>("bucket-restore-requested", {
      detail: {
        ...(retryFor && { retryFor }),
        request,
        ...(storage && { storage }),
        ...(answered === undefined ? {} : { answered }),
      },
      bubbles: true,
      composed: true,
    }),
  );
}

export function dispatchLiveBackupRequested(el: EventTarget, detail: LiveBackup): void {
  el.dispatchEvent(
    new CustomEvent<LiveBackup>("live-backup-requested", {
      detail,
      bubbles: true,
      composed: true,
    }),
  );
}

/** `cloud-restore-action`'s detail. */
export type CloudRestoreActionDetail =
  | { action: "start" | "status" | "start-again" }
  | { action: "select"; pointId: string }
  | ({
      action: "restore";
      answeredAt?: string;
      pointId: string;
      masterKey: string;
      oldBoxGone: boolean;
    } & RecoveryRestoreCredentials);

export interface ConfigurationRequestDetail {
  artifact: File;
  passphrase: string;
}

export function dispatchConfigurationRequested(
  el: EventTarget,
  request: ConfigurationRequestDetail,
): void {
  el.dispatchEvent(
    new CustomEvent("configuration-requested", {
      detail: { request },
      bubbles: true,
      composed: true,
    }),
  );
}

/** The operator's answer on the configuration preview: a new tax ID, or the export's own. */
export function dispatchTaxpayerChosen(el: EventTarget, newTaxpayer: boolean): void {
  el.dispatchEvent(
    new CustomEvent("taxpayer-chosen", { detail: { newTaxpayer }, bubbles: true, composed: true }),
  );
}
