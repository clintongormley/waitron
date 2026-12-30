import { readVariable } from "@waitron/shared";
import { join, resolve } from "node:path";

export type ResetFate = "kept" | "deleted";
export type BackupDisposition =
  | "required"
  | "optional"
  | { readonly exclude: string }
  | { readonly snapshot: string }
  | { readonly evidence: string }
  | { readonly required: readonly string[]; readonly exclude: string };

export interface StateEntry {
  readonly name: string;
  readonly kind: "file" | "folder" | "prefix";
  readonly reset: ResetFate;
  readonly backup: BackupDisposition;
  readonly why: string;
}

export const VENUE_FILE = "venue.db";
export const KEPT_SETTINGS_DIR = "kept-settings";
export const NODE_FILE = "node.db";
export const DATABASE_FILES = [VENUE_FILE, NODE_FILE] as const;
export const WAL_SUFFIX = "-wal";
export const SHM_SUFFIX = "-shm";
export const JOURNAL_SUFFIX = "-journal";
/** A committed row can live in the write-ahead file until it is checkpointed. */
export const SIDE_FILE_SUFFIXES = [WAL_SUFFIX, SHM_SUFFIX] as const;
export const VENUE_WAL_FILE = `${VENUE_FILE}${WAL_SUFFIX}`;
export const NODE_WAL_FILE = `${NODE_FILE}${WAL_SUFFIX}`;
export const VENUE_LOCK_FILE = "venue.lock";
export const VENUE_HOLDER_FILE = "venue.holder.json";
export const MIGRATIONS_LOCK_FILE = "migrations.lock";
export const LITESTREAM_META_SUFFIX = "-litestream";
export const VENUE_LITESTREAM_DIR = `.${VENUE_FILE}${LITESTREAM_META_SUFFIX}`;
export const INCOMING_SUFFIX = ".incoming";
export const REPLACED_DATABASE_PREFIX = `.${VENUE_FILE}-replaced-`;

export const SPARE_SPACE_FILE = "spare-space";
export const SPARE_SPACE_RELEASED_FILE = "spare-space.released";
export const STOP_MARK_FILE = "stop-mark.json";
export const UPGRADE_STOP_FILE = "upgrade-stop.json";
export const SHUTDOWN_MARK_FILE = "admin-shutdown.json";
export const BACKUP_CONFIRMATION_FILE = "backup-confirmation.json";
export const BACKUP_DOWNLOAD_MARK_FILE = "backup-download.json";
export const REPLACED_FILE = "replaced.json";
export const BACKUP_ROOM_NOTE_FILE = "backup-room-note.json";
export const BACKUP_ROOM_START_DELETED_FILE = "backup-room-start-deleted.json";
export const RESET_REQUEST_FILE = "reset-request.json";
export const REPLACED_RESET_FILE = "replaced-reset.json";
export const PENDING_ADOPTION_FILE = "pending-adoption.json";
export const RECOVERY_LOCK_FILE = "recovery.lock";
export const DISK_ROOT_DIR = "disk-root";
export const FLOWS_DIR = "flows";
export const SETUP_FLOW_DIR = "flows/setup";
export const RESTORE_FLOW_DIR = "flows/restore";
export const RESTORE_DISK_ROOT_FILE = `${RESTORE_FLOW_DIR}/${DISK_ROOT_DIR}`;
export const SCRATCH_DIR = "scratch";
export const RESTORE_FLOW_STAGING_PREFIX = `${SCRATCH_DIR}/restore-flow-`;
export const SPARE_FOLLOW_DIR = `${SCRATCH_DIR}/spare-follow`;
export const TAX_OFFICE_DOWNLOADS_DIR = `${SCRATCH_DIR}/tax-office`;
export const BACKUP_DOWNLOAD_DIR = `${SCRATCH_DIR}/backup-download`;
export const GO_LIVE_BUILD_DIR = `${SCRATCH_DIR}/go-live`;
/** Live's own files after the way back to practice; the start empties `scratch`. */
export const GO_LIVE_GONE_DIR = `${SCRATCH_DIR}/gone-live`;
export const GO_LIVE_DIR = "go-live";
export const GO_LIVE_SWAP_FILE = "go-live/swap.json";
export const GO_LIVE_PACK_NOTE_FILE = "go-live/pack-not-received.json";
export const GO_LIVE_NEW_DIR = "go-live/live";
export const GO_LIVE_PRACTICE_DIR = "go-live/practice";
export const RESTORE_STAGING_DIR = "scratch/restore";
export const BACKUP_STAGING_DIR = "scratch/backup";
export const STREAM_RESTORE_PREFIX = "stream-restore-";
export const RESTORE_ENTRY_PREFIX = "restore-entry-";
export const ENVIRONMENT_RECOVERY_MOVE_FILE = "environment-recovery-move.json";
export const START_AGAIN_GUESSES_FILE = "flows/setup/start-again-guesses.json";
export const SECRETS_ENV_FILE = "secrets.env";
export const TRADING_ENV_FILE = "trading.env";
export const BACKUP_ENV_FILE = "backup.env";
export const CHECKED_ADDRESSES_FILE = "checked-addresses.json";
export const RECOVERY_STATE_FILE = "recovery.json";
export const SAFE_MODE_FILE = "safe-mode.json";
export const START_REPORTS_FILE = "start-reports.json";
export const MODULE_RECORDS_DIR = "module-records";
export const FIRST_FISCAL_DOCUMENTS_DIR = "flows/setup/documents";
export const FIRST_SETUP_FILE = "flows/setup/record.json";
export const FISCAL_READINESS_FILE = "flows/setup/readiness.json";
export const SETUP_OPERATION_FILE = "flows/setup/operation.json";
export const SETUP_CLOCK_STEP_FILE = "setup-clock-step.json";
export const SETUP_BOX_NAME_FILE = "setup-box-name";
export const IDENTITY_CHANGE_FILE = "identity-change.json";
export const CONFIGURATION_IMPORT_FILE = "flows/setup/import/marker.json";
export const CONFIGURATION_IMPORT_ARTIFACT = "flows/setup/import/artifact";
export const CONFIGURATION_IMPORT_KEY = "flows/setup/import/key";
export const STREAM_DIR = "stream";
export const STREAM_SENT_POINTERS_FILE = "stream/sent-pointers.json";
export const HANDOVER_DIR = "handover";
export const PAIR_STORE_DIR = "pair-store";
export const PAIR_COPY_DIR = "pair-copy";
export const TLS_DIR = "tls";
export const TLS_REPAIR_FLOW_DIR = "flows/tls-repair";
export const TLS_REPAIR_DIR = "tls/repair";
export const TLS_PREVIOUS_CERTIFICATE_FILE = "tls/previous-certificate.json";
export const SERVER_PEM_FILE = "tls/server.pem";
export const TLS_JOINED_FILE = "tls/joined.json";
export const TLS_CLIENT_CERT_FILE = "tls/client.crt";
export const TLS_CLIENT_KEY_FILE = "tls/client.key";
export const TLS_INSTALL_FILE = "tls/install.json";
export const VENUE_DIR_NAME = "venue";
export const RECORDS_DIR = "records";
export const CLOUD_DIR = "cloud";
export const CLOUD_CONNECTION_FILE = "cloud/connection.json";
export const CLOUD_EMERGENCY_SPARE_FILE = "cloud/emergency-spare.json";
export const CLOUD_ERROR_REPORTS_FILE = "cloud/error-reports.json";
export const CLOUD_PROBLEM_REPORTS_FILE = "cloud/problem-reports.json";
export const CLOUD_RECOVERY_FILE = "cloud/recovery.json";
export const CLOUD_REPLACEMENT_FILE = "cloud/replacement.json";
export const CLOUD_REPLACEMENT_SET_ASIDE_PREFIX = "cloud/replacement.json.set-aside-";
export const CLOUD_STAFF_KEY_FILE = "cloud/staff.key";
export const CLOUD_STAFF_CERT_FILE = "cloud/staff.crt";
export const CLOUD_SNAPSHOTS_DIR = "cloud/snapshots";
export const PROBLEM_REPORTS_DIR = "problem-reports";
export const LOGS_DIR = "logs";
export const START_AGAIN_CHOICES_DIR = "records/choices";
export const START_AGAIN_SET_ASIDE_DIR = "records/set-aside";
export const TRADING_ENV_REPLACED_SUFFIX = ".replaced";

export const STATE_LAYOUT: readonly StateEntry[] = [
  {
    name: "fiscal-readiness-db-",
    backup: { exclude: "Isolated setup readiness data is not recovery material." },
    kind: "prefix",
    reset: "deleted",
    why: "Isolated fiscal tests retain their chains across restarts.",
  },
  {
    name: DISK_ROOT_DIR,
    backup: { exclude: "The disk root can open the venue's disks." },
    kind: "folder",
    reset: "deleted",
    why: "Holds the root used to enrol each box's master-key disk slot.",
  },
  {
    name: FLOWS_DIR,
    backup: { exclude: "Operation proofs and attachments belong to this box." },
    kind: "folder",
    reset: "deleted",
    why: "Operations that continue across a restart keep their record and attachments together.",
  },
  {
    name: ENVIRONMENT_RECOVERY_MOVE_FILE,
    backup: { exclude: "Local state-folder move progress." },
    kind: "file",
    reset: "deleted",
    why: "Resumes setting aside a database from another environment.",
  },
  {
    name: SPARE_SPACE_FILE,
    backup: { exclude: "Per-box free-space reserve." },
    kind: "file",
    reset: "deleted",
    why: "Space reserved for a full-disk recovery.",
  },
  {
    name: SPARE_SPACE_RELEASED_FILE,
    backup: { exclude: "Local full-disk stop marker." },
    kind: "file",
    reset: "deleted",
    why: "The sale stop must survive a restart.",
  },
  {
    name: STOP_MARK_FILE,
    backup: { exclude: "Restart intent belongs to this box." },
    kind: "file",
    reset: "deleted",
    why: "A deliberate restart is distinguishable from a crash after the process exits.",
  },
  {
    name: UPGRADE_STOP_FILE,
    backup: { exclude: "The upgrade's stop belongs to this box." },
    kind: "file",
    reset: "deleted",
    why: "The host tells the server that this stop is an upgrade's, so it may take longer to close.",
  },
  {
    name: SHUTDOWN_MARK_FILE,
    backup: { exclude: "The shutdown applies only to this box." },
    kind: "file",
    reset: "deleted",
    why: "A deliberate shutdown must hold the next start until an administrator carries on.",
  },
  {
    name: BACKUP_CONFIRMATION_FILE,
    backup: { exclude: "This box's last confirmed outside backup." },
    kind: "file",
    reset: "deleted",
    why: "Box status can still show the capture time when storage is unreachable.",
  },
  {
    name: BACKUP_DOWNLOAD_MARK_FILE,
    backup: { exclude: "The unfinished download belongs to this box." },
    kind: "file",
    reset: "deleted",
    why: "The next start says the box restarted before a backup file for download was ready.",
  },
  {
    name: REPLACED_FILE,
    backup: { exclude: "A replacement stop belongs to this box." },
    kind: "file",
    reset: "deleted",
    why: "A verified replacement keeps this box stopped through offline restarts.",
  },
  {
    name: BACKUP_ROOM_NOTE_FILE,
    backup: { exclude: "Local backup ownership and cleanup state." },
    kind: "file",
    reset: "deleted",
    why: "Backup ownership is needed before opening a database.",
  },
  {
    name: BACKUP_ROOM_START_DELETED_FILE,
    backup: { exclude: "Local backup cleanup evidence." },
    kind: "file",
    reset: "deleted",
    why: "Records backup cleanup performed at start.",
  },
  {
    name: RESET_REQUEST_FILE,
    backup: { exclude: "Local reset request." },
    kind: "file",
    reset: "deleted",
    why: "Hands a reset to the next start.",
  },
  {
    name: REPLACED_RESET_FILE,
    backup: { exclude: "Local reset in progress." },
    kind: "file",
    reset: "deleted",
    why: "A Servers reset or a replaced main box's reset waits here for the next start.",
  },
  {
    name: PENDING_ADOPTION_FILE,
    backup: { exclude: "Local adoption progress." },
    kind: "file",
    reset: "deleted",
    why: "Adoption must survive a restart.",
  },
  {
    name: RECOVERY_LOCK_FILE,
    backup: {
      exclude: "The live recovery lock and its transient SQLite journal belong to this box.",
    },
    kind: "file",
    reset: "deleted",
    why: "Serialises recovery operations.",
  },
  {
    name: SCRATCH_DIR,
    backup: { exclude: "Temporary working copies, including backup staging." },
    kind: "folder",
    reset: "deleted",
    why: "Temporary working copies.",
  },
  {
    name: GO_LIVE_DIR,
    backup: {
      exclude: "Practice's data, a live restaurant that has not opened, and a note about its pack.",
    },
    kind: "folder",
    reset: "deleted",
    why: "A swap between practice and live must be finished by the next start.",
  },
  {
    name: SETUP_CLOCK_STEP_FILE,
    backup: { exclude: "Local setup clock-step evidence." },
    kind: "file",
    reset: "deleted",
    why: "Clock steps made before the venue existed, alerted at its first full start that is neither a mirror nor fenced.",
  },
  {
    name: SETUP_BOX_NAME_FILE,
    backup: { exclude: "The name setup showed belongs to this box." },
    kind: "file",
    reset: "deleted",
    why: "A practice venue is saved under the short name its setup page showed, across restarts.",
  },
  {
    name: IDENTITY_CHANGE_FILE,
    backup: { exclude: "An upgrade's note for this box's own next start." },
    kind: "file",
    reset: "deleted",
    why: "An upgrade names its change of producer to the start that opens a new installation.",
  },
  {
    name: SECRETS_ENV_FILE,
    backup: "required",
    kind: "file",
    reset: "deleted",
    why: "Secrets stay outside database backups.",
  },
  {
    name: TRADING_ENV_FILE,
    backup: "required",
    kind: "file",
    reset: "deleted",
    why: "Trading settings are needed before opening the venue.",
  },
  {
    name: BACKUP_ENV_FILE,
    backup: "optional",
    kind: "file",
    reset: "deleted",
    why: "Backup secrets stay outside the venue database.",
  },
  {
    name: CHECKED_ADDRESSES_FILE,
    backup: { exclude: "Local peer-address cache." },
    kind: "file",
    reset: "deleted",
    why: "Where another box was last reached survives a restart.",
  },
  {
    name: RECOVERY_STATE_FILE,
    backup: { exclude: "Local recovery progress." },
    kind: "file",
    reset: "deleted",
    why: "Recovery state outlives replacement of the venue database.",
  },
  {
    name: SAFE_MODE_FILE,
    backup: { exclude: "Safe mode belongs to the box that failed to start." },
    kind: "file",
    reset: "deleted",
    why: "A new restaurant starts with its own modules.",
  },
  {
    name: START_REPORTS_FILE,
    backup: { exclude: "Failed starts belong to this box." },
    kind: "file",
    reset: "deleted",
    why: "A failed start is reported even when no database opens.",
  },
  {
    name: MODULE_RECORDS_DIR,
    backup: {
      evidence: "Enabled modules supply their declared preparation and retained evidence.",
    },
    kind: "folder",
    reset: "deleted",
    why: "Module preparation and restored history survive restarts.",
  },
  {
    name: STREAM_DIR,
    backup: { exclude: "Local stream configuration and sent-pointer history." },
    kind: "folder",
    reset: "deleted",
    why: "Litestream configuration and sent-pointer history.",
  },
  {
    name: HANDOVER_DIR,
    backup: { exclude: "Local handover progress and copies." },
    kind: "folder",
    reset: "deleted",
    why: "Handover copies must survive a restart.",
  },
  {
    name: PAIR_STORE_DIR,
    backup: { exclude: "Local followed-stream copy." },
    kind: "folder",
    reset: "deleted",
    why: "The spare's copy of the main box's stream.",
  },
  {
    name: PAIR_COPY_DIR,
    backup: { exclude: "Local adoption or handover copy awaiting placement." },
    kind: "folder",
    reset: "deleted",
    why: "A spare's first copy or a mirror's selected handover backup, held across its placing restart; selected source provenance stays until activation.",
  },
  {
    name: TLS_DIR,
    backup: {
      required: [`${TLS_DIR}/ca.crt`, `${TLS_DIR}/ca.key`, SERVER_PEM_FILE],
      exclude: "Client enrollment and TLS repair state belong to this box.",
    },
    kind: "folder",
    reset: "kept",
    why: "The box certificate survives a plain reset; on a box that joined another, both resets remove it, and both remove an empty one; a linked tls/ is only emptied, never removed.",
  },
  {
    name: VENUE_DIR_NAME,
    backup: { snapshot: "Venue and node databases use their existing snapshot APIs." },
    kind: "folder",
    reset: "deleted",
    why: "Holds the venue databases.",
  },
  {
    name: RECORDS_DIR,
    backup: { exclude: "Start-again choices and set-aside copies belong to this box." },
    kind: "folder",
    reset: "kept",
    why: "Start-again choices and set-aside files survive a plain reset.",
  },
  {
    name: CLOUD_DIR,
    backup: { exclude: "Cloud connection, recovery and staff keys bind this box." },
    kind: "folder",
    reset: "deleted",
    why: "Cloud connection, recovery, staff authority and snapshot state.",
  },
  {
    name: PROBLEM_REPORTS_DIR,
    backup: { exclude: "Reports stay on the box that saved them." },
    kind: "folder",
    reset: "deleted",
    why: "Local reports for manager review.",
  },
  {
    name: LOGS_DIR,
    backup: { exclude: "Diagnostic logs are not recovery inputs." },
    kind: "folder",
    reset: "deleted",
    why: "Logs are independent of the venue database.",
  },
  {
    name: `${TRADING_ENV_FILE}${TRADING_ENV_REPLACED_SUFFIX}`,
    backup: { exclude: "Set-aside fiscal identity must not replace the restored identity." },
    kind: "file",
    reset: "deleted",
    why: "Trading secrets set aside during a restore.",
  },
];
export const REQUIRED_BACKUP_STATE: readonly string[] = STATE_LAYOUT.flatMap((entry) =>
  entry.backup === "required"
    ? [entry.name]
    : typeof entry.backup === "object" && "required" in entry.backup
      ? entry.backup.required
      : [],
);
export const OPTIONAL_BACKUP_STATE: readonly string[] = STATE_LAYOUT.filter(
  (entry) => entry.backup === "optional",
).map((entry) => entry.name);

export const RESET_KEPT: readonly string[] = STATE_LAYOUT.filter(
  (entry) => entry.reset === "kept",
).map((entry) => entry.name);

export function venueDirOf(
  env: Readonly<Record<string, string | undefined>>,
  stateDir: string,
): string {
  const value = readVariable(env, "WAITRON_VENUE_DIR");
  return value === undefined || value === "" ? join(stateDir, VENUE_DIR_NAME) : resolve(value);
}
