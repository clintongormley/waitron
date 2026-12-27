import "@waitron/shared";

declare module "@waitron/shared" {
  interface ErrorParams {
    /** A backup destination's newest good backup is overdue (`isOverdue` in `backup-status.ts`; the
     * Waitron Cloud copy by the two-day limit alone), none of this box's is known there, it could not
     * be read, or this box has no Cloud connection left. `destination` is the backend id (never a
     * secret). At most one of the others is set: `unchecked` when it could not be read, `noneYet`
     * when it was and no backup of this box's is known there (for Waitron Cloud, by this box's own
     * record), `cloudEnded` when this box has no Cloud connection left. Built as data by the backups
     * alert source, never thrown. */
    "backup.destination_overdue": {
      destination: string;
      unchecked?: true;
      noneYet?: true;
      cloudEnded?: true;
    };
    /** A backup destination's most recent attempt failed. `destination` is the backend id (never a
     * secret). Built as data by the backups alert source, never thrown. */
    "backup.destination_failed": { destination: string };
    /** The settings store backups in Waitron Cloud and this box has no Cloud connection left. Shown as
     * the place's `readErrorCode` (`backup-status.ts`), never thrown. */
    "backup.cloud_disconnected": Record<string, never>;
    /** The most recent backup run stopped before reaching any destination; `errorCode` is the code
     * it threw, `unknown` for an error that is not an AppError. `spaceLow` is set only when
     * `errorCode` is `backup.staging_space_low`; `neededBytes` and `availableBytes` only then too,
     * from that error's params.
     * Built as data by the backups alert source, never thrown. */
    "backup.run_stopped": {
      errorCode: string;
      spaceLow?: true;
      neededBytes?: number;
      availableBytes?: number;
    };
    /** Neither an archive destination nor a live copy that is on and current: no copy of the data
     * is being kept. Built as data by the backups alert source, never thrown. `toSpare`: the copy
     * goes to the standby's store, not the owner's bucket. */
    "backup.disabled": { toSpare?: true };
    /** The dashboard's stored archive settings could not be read or used, so archives are off.
     * Built as data by the backups alert source, never thrown. */
    "backup.archive_settings_unusable": Record<string, never>;
    /** Ordinary buckets use a fifteen-minute threshold and `minutes`; `toSpare` uses >60 seconds,
     * `seconds` and `phase`. Ongoing alert built as data by the backups alert source, never thrown. */
    "backup.stream_behind": {
      minutes?: number;
      seconds?: number;
      phase?: "upload" | "apply";
      toSpare?: true;
    };
    /** The live copy stopped Litestream at the side-file limit. Built as data by the backups alert
     * source, never thrown. */
    "backup.stream_paused": { toSpare?: true };
    "backup.stream_retention_blocked": { toSpare?: true };
    /** The live copy stopped because the pointer changed under it, or names a newer term: usually
     * another box writing this venue; it can also be a late pointer write by this box from before a
     * restart, or, on a bucket that refuses a conditional write to a missing object with 412, a
     * pointer that was deleted. Built as data by the backups alert source, never
     * thrown. */
    "backup.stream_refused": { reason: "pointer_changed" | "pointer_newer_term"; toSpare?: true };
    "backup.stream_settings_unusable": {
      reason: "config_unsafe" | "folder_in_use";
      toSpare?: true;
    };
    /** The copy's bucket refuses this box's key or fails the bucket check; or, when the copy goes to
     * the standby (`toSpare`), its store cannot be reached or refuses this box. Built as data by the
     * backups alert source, never thrown. */
    "backup.stream_bucket_unusable": { toSpare?: true };
    /** The live copy is set up but not running, and nobody stopped it: its supervisor failed, the
     * pinned Litestream cannot run, it could not start, or it refused for a reason with no wording
     * of its own. `reason` is the status's short tag. Built as data by the backups alert source,
     * never thrown. */
    "backup.stream_stopped": { reason: string | null; toSpare?: true; numberedKeyRequired?: true };
    /** This node's last attempt to rewrite its sealed state row failed, so the row a rebuild reads
     * is out of date or missing. `errorCode` is the failure's cause, `unknown` when unnamed. Built
     * as data by the sealed-state alert source, never thrown. */
    "backup.sealed_state_failed": { errorCode: string };
    /** Nobody received the recovery pack made when this box went live, and its master key is still the
     * current one, or the note of it cannot be read. Built as data by the recovery-pack alert source,
     * never thrown. */
    "backup.recovery_pack_not_received": Record<string, never>;
  }
}
