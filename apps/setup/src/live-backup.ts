import type { BucketCopy, DriveFileChoice } from "./api/client.js";
import type { KeptBucketRestoreRequest, KeptRestoreRequest } from "./events.js";

/**
 * A backup file left for its own, newer backup location. It holds the location's storage keys, so
 * it stays in page memory and is dropped with the location's page.
 */
export interface LiveBackup extends BucketCopy {
  /** Opened by the same master key as the location. */
  readonly file: DriveFileChoice;
}

// Neither request names a copy: nothing was sent, so its check page opens with nothing ticked.

export const locationToReview = ({ bucket, masterKey }: LiveBackup): KeptBucketRestoreRequest => ({
  bucket,
  masterKey,
  oldBoxGone: false,
  venueConfirmed: null,
});

export const fileToReview = ({ file, masterKey }: LiveBackup): KeptRestoreRequest => ({
  file,
  masterKey,
  oldBoxGone: false,
});

export function dispatchLiveBackupRequested(el: EventTarget, detail: LiveBackup): void {
  el.dispatchEvent(
    new CustomEvent<LiveBackup>("live-backup-requested", {
      detail,
      bubbles: true,
      composed: true,
    }),
  );
}
