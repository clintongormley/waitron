import type {
  BackupDestinationStatus,
  BackupStatusView,
  RecoveryPackStatus,
  StreamSettingsView,
  StreamStatusView,
} from "../api/backup-api.js";
import type { AlertView } from "../api/servers-api.js";
import type { BackupAnswers } from "../screens/backup-faults.js";

/** What the box answers the Backups front, at 13:31 in Madrid on 24 December 2026. */
export const NOW = "2026-12-24T12:31:00.000Z";
export const NIGHT = "2026-12-24T01:52:09.000Z";
export const BEFORE = "2026-12-23T01:52:04.000Z";
export const LIVE = "2026-12-24T12:30:20.000Z";

export const place = (
  id: string,
  over: Partial<BackupDestinationStatus> = {},
): BackupDestinationStatus => ({
  id,
  lastBackupAt: NIGHT,
  ageSeconds: 60,
  stale: false,
  readErrorCode: null,
  storedUnderCurrentKey: true,
  uploadErrorCode: null,
  pruneErrorCode: null,
  ...over,
});
export const LATE = { stale: true, lastBackupAt: BEFORE } as const;
export const EMPTY = { stale: true, lastBackupAt: null, ageSeconds: null } as const;
export const FIRST = { ...EMPTY, awaitingFirst: true } as const;
export const UNREAD = { ...EMPTY, readErrorCode: "backup.destination_timed_out" } as const;
export const FAILED = {
  lastBackupAt: BEFORE,
  uploadErrorCode: "backup.destination_timed_out",
} as const;
export const REFUSED = { ...FAILED, uploadErrorCode: "unknown", keyRefused: true } as const;
export const CLOUD_ENDED = { ...LATE, readErrorCode: "backup.cloud_disconnected" } as const;
export const ACTIVE = {
  activeRun: { kind: "manual", startedAt: "2026-12-24T12:29:10.000Z" },
} as const;

export function scheduled(
  destinations: BackupDestinationStatus[],
  over: Partial<BackupStatusView> = {},
): BackupStatusView {
  return {
    enabled: true,
    isPrimary: true,
    revision: "1",
    storedDisabled: false,
    loadErrorCode: null,
    destinations: [],
    backupStatus: { configured: true, destinations },
    archiveUnderCurrentKey: true,
    recoveryKeySet: true,
    recoveryKeyTooShort: false,
    ...over,
  };
}
export const notScheduled = (over: Partial<BackupStatusView> = {}) =>
  scheduled([], { enabled: false, revision: null, backupStatus: { configured: false }, ...over });
export const switchedOff = () => notScheduled({ storedDisabled: true });
export const unusable = () => notScheduled({ loadErrorCode: "backup.archive_settings_unreadable" });

export const running = (over: Partial<Extract<StreamStatusView, { lagMs: number }>> = {}) => ({
  state: "streaming" as const,
  generation: "g",
  reason: null,
  stateSince: BEFORE,
  bucketProblem: null,
  lagMs: 0,
  lastConfirmedUploadAt: LIVE,
  ...over,
});
export const stream = (status: StreamStatusView, configured = true): StreamSettingsView => ({
  isPrimary: true,
  configured,
  bucket: null,
  status,
  recoveryKeySet: true,
  keyFingerprint: null,
  revision: null,
});
export const noStream = () => stream({ state: "off" }, false);
export const stoppedStream = (reason: string, more: { toSpare?: true } = {}) =>
  stream({ state: "off", reason, stateSince: NIGHT, lastConfirmedUploadAt: BEFORE, ...more });

export const pack = (over: Partial<RecoveryPackStatus> = {}): RecoveryPackStatus => ({
  latest: { number: 2, madeAt: "2026-12-20T10:00:00.000Z", madeByName: "Ana" },
  cloudMissing: false,
  copiesChanged: false,
  keep: null,
  backupsUseOlderKey: false,
  masterKey: { name: "OAK", pack: 2 },
  timeZone: "Europe/Madrid",
  backupKey: { number: 1, fingerprint: "f", changedAt: null, fromCurrentMasterKey: true },
  ...over,
});

export const alert = (
  code: string,
  params: Record<string, unknown> = {},
  over: Partial<AlertView> = {},
): AlertView => ({
  key: code,
  kind: "ongoing",
  code,
  params,
  severity: "error",
  since: null,
  area: "backup",
  ...over,
});
const warning = (code: string, params = {}) => alert(code, params, { severity: "warning" });

export type Given = Partial<Omit<BackupAnswers, "alerts">> & { alerts?: AlertView[] };
export const answers = ({ alerts = [], ...given }: Given = {}): BackupAnswers => ({
  status: scheduled([place("bucket"), place("primary")]),
  stream: stream(running()),
  pack: pack(),
  alerts: { visible: true, alerts },
  demo: false,
  ...given,
});

/** Off-box storage in some state, beside a good folder on the box. */
export const bad = (over: Partial<BackupDestinationStatus>) => ({
  status: scheduled([place("bucket", over), place("primary")]),
});
export const stopped = (reason = "start_failed", params = {}) => ({
  stream: stoppedStream(reason),
  alerts: [alert("backup.stream_stopped", { reason, ...params })],
});

/** Every state of the front, by the name of its drawing where it has one. */
export const STATES = {
  "all-good": {},
  "scheduled-off": { status: switchedOff() },
  "continuous-starting": { stream: stream(running({ state: "opening" })) },
  "cloud-connected": { status: scheduled([place("cloud"), place("primary")]), stream: noStream() },
  "spare-paired": { stream: stream({ ...running(), toSpare: true }, false) },
  demo: { status: scheduled([place("primary")]), stream: noStream(), demo: true },
  "pack-keep": { pack: pack({ keep: { keyName: "ELM", replacedAt: "2026-12-20T10:00:00.000Z" } }) },
  running: { status: scheduled([place("bucket"), place("primary")], ACTIVE) },
  "never-set-up": { status: notScheduled(), stream: noStream(), pack: pack({ latest: null }) },
  "running-first": { status: scheduled([place("primary", FIRST)], ACTIVE), stream: noStream() },
  off: { status: switchedOff(), stream: noStream() },
  "only-on-box": { status: scheduled([place("primary")]), stream: noStream() },
  failed: bad(FAILED),
  "running-after-failure": {
    status: scheduled([place("bucket", FAILED), place("primary")], ACTIVE),
  },
  "key-refused": bad(REFUSED),
  overdue: bad(LATE),
  "overdue, its key refused": bad({ ...REFUSED, ...LATE }),
  "two-faults": { ...bad({ ...FAILED, ...LATE }), pack: pack({ copiesChanged: true }) },
  "not-checked": bad(UNREAD),
  "new-storage": bad(FIRST),
  "storage still empty after the first planned backup": bad(EMPTY),
  "disk-low": {
    status: scheduled([
      place("bucket", { lastBackupAt: BEFORE }),
      place("primary", { lastBackupAt: BEFORE }),
    ]),
    alerts: [
      alert("backup.run_stopped", {
        errorCode: "backup.staging_space_low",
        spaceLow: true,
        neededBytes: 3_400_000_000,
        availableBytes: 1_200_000_000,
      }),
    ],
  },
  "a backup stopped for another reason": {
    alerts: [alert("backup.run_stopped", { errorCode: "unknown" })],
  },
  "a backup stopped with the box's own files missing": {
    alerts: [alert("backup.run_stopped", { errorCode: "recovery.state_incomplete" })],
  },
  "continuous-stopped": stopped(),
  "a stopped copy that cannot be started again": stopped("no_membership"),
  "continuous-paused": { alerts: [alert("backup.stream_paused")] },
  "continuous-behind": { alerts: [alert("backup.stream_behind", { minutes: 22 })] },
  "location-refused": { alerts: [alert("backup.stream_bucket_unusable")] },
  "copy settings unusable": {
    alerts: [alert("backup.stream_settings_unusable", { reason: "folder_in_use" })],
  },
  "copy refused": { alerts: [alert("backup.stream_refused", { reason: "pointer_changed" })] },
  "copy needs a new backup key": stopped("numbered_key_required", { numberedKeyRequired: true }),
  "settings-unusable": { status: unusable() },
  "alert-no-row": {
    alerts: [alert("backup.sealed_state_failed", { errorCode: "storage.disk_full" })],
  },
  "an alert this page has no words for": { alerts: [alert("alert.source_unavailable")] },
  "old copies kept": { alerts: [warning("backup.stream_retention_blocked")] },
  "old copies kept on the spare": {
    alerts: [warning("backup.stream_retention_blocked", { toSpare: true })],
  },
  "a failed first start": { alerts: [warning("restore.first_start_failed")] },
  "pack-never": { pack: pack({ latest: null }) },
  "pack-old": { pack: pack({ copiesChanged: true }) },
  "no-master-key": { pack: pack({ masterKey: null, backupKey: null }) },
  "backups on the old master key": {
    pack: pack({
      backupKey: { number: 1, fingerprint: "f", changedAt: null, fromCurrentMasterKey: false },
    }),
  },
  "new key not loaded": { pack: pack({ backupsUseOlderKey: true }) },
  "cloud-disconnected": {
    status: scheduled([place("cloud", CLOUD_ENDED), place("primary")]),
    stream: noStream(),
  },
  "not-main-box": { status: notScheduled({ isPrimary: false }), stream: noStream() },
} satisfies Record<string, Given>;
export type State = keyof typeof STATES;
