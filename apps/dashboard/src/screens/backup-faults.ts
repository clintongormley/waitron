import { alertWords, codeMessage, hasCodeMessage } from "@waitron/dashboard-kit";
import { formatBytes } from "@waitron/shared";
import type {
  BackupDestinationStatus,
  BackupStatusView,
  RecoveryPackStatus,
  StreamSettingsView,
} from "../api/backup-api.js";
import type { AlertsResponse, AlertView } from "../api/servers-api.js";
import { alertMessage } from "../i18n/alerts.js";
import "../i18n/codes.js";
import { currentLocale, fill, t } from "../i18n/t.js";
import { canRetryStream } from "./stream-status-guidance.js";

/** The page's four reads, each `undefined` until it has answered. */
export interface BackupAnswers {
  status: BackupStatusView | undefined;
  stream: StreamSettingsView | undefined;
  pack: RecoveryPackStatus | undefined;
  alerts: AlertsResponse | undefined;
  demo: boolean;
}

export type BackupTone = "success" | "warning" | "danger" | "muted";
export type BackupBadge =
  "failed" | "overdue" | "stopped" | "paused" | "behind" | "unchecked" | "not_connected";
export type BackupWord = "not_configured" | "off" | "not_yet" | "starting";
export type BackupAction =
  | "turn_on"
  | "run_now"
  | "change_destination"
  | "change_location"
  | "restart_copy"
  | "connect_cloud"
  | "print_pack"
  | "make_master_key"
  | "open_keys"
  | "open_box_status"
  | "open_alerts";

export interface BackupButton {
  action: BackupAction;
  filled: boolean;
}

/** `word` stands where the time would, when there is no time to show. */
interface CopyRow {
  time: string | null;
  word: BackupWord | null;
  badge: BackupBadge | null;
  reason: string | null;
}
export interface ContinuousRow extends CopyRow {
  toSpare: boolean;
}
export interface PlaceRow extends CopyRow {
  id: string;
  /** That old backups there were not deleted, and why. */
  oldBackups: string | null;
}
export interface ScheduledRow extends CopyRow {
  /** Empty while one line says enough; otherwise each place has its own time and `time` is null. */
  places: PlaceRow[];
}
export interface PackRow {
  madeAt: string | null;
  badge: "out_of_date" | null;
  reason: string | null;
  /** Older backups open only with the packs from before this instant. */
  keepBefore: string | null;
}

export interface BackupFront {
  line: string;
  tone: BackupTone;
  button: BackupButton | null;
  /** When the backup running now began. */
  runningSince: string | null;
  /** Left out in Demo, and on a box that is not the main one. */
  continuous?: ContinuousRow;
  scheduled?: ScheduledRow;
  pack: PackRow;
}

interface Fault {
  tone: "warning" | "danger";
  line: string;
  action: BackupAction | null;
}

const fault =
  (tone: Fault["tone"]) =>
  (line: string, action: BackupAction | null): Fault => ({ tone, line, action });
const red = fault("danger");
const amber = fault("warning");

const OUTLINED: ReadonlySet<BackupAction> = new Set([
  "open_keys",
  "open_box_status",
  "open_alerts",
]);
const PLACE_ORDER = ["bucket", "cloud", "primary"];
/** The bell's copy of the scheduled backups can be older than the status, which says the same. */
const TOLD_BY_STATUS: ReadonlySet<string> = new Set([
  "backup.destination_overdue",
  "backup.destination_failed",
  "backup.disabled",
  "backup.archive_settings_unusable",
]);

const spareOf = ({ params }: AlertView) => (params["toSpare"] === true ? "_spare" : "");
const withoutStop = (words: string) => words.replace(/[.:]$/, "");

/** The bell's words for one value of a word list. */
function listed(list: string, value: unknown): string {
  const slot = `{value:${list}}`;
  return alertWords({ en: slot, es: slot }, { value }, currentLocale());
}

function causeOf(code: string): string | null {
  if (code === "backup.destination_timed_out") return t("backup.fault.timed_out.reason");
  return hasCodeMessage(code) ? codeMessage(code) : null;
}

interface StreamFault {
  badge: BackupBadge;
  line: string;
  reason: string | null;
  action: BackupAction | null;
}

type SaysStream = (
  params: AlertView["params"],
  spare: "" | "_spare",
  canRetry: boolean,
) => StreamFault;

/** What each continuous-copy alert says, in the order the first line prefers them. */
const STREAM_FAULTS: Readonly<Record<string, SaysStream>> = {
  "backup.stream_stopped": ({ reason, numberedKeyRequired }, spare, canRetry) => {
    if (numberedKeyRequired === true)
      return {
        badge: "stopped",
        line: t("backup.fault.stream_new_key.first"),
        reason: null,
        action: "open_keys",
      };
    const cause = listed("bucket_copy_stop", reason);
    return {
      badge: "stopped",
      line: t(`backup.fault.stream_stopped${spare}.first`),
      reason: spare ? cause.trim() || null : fill("backup.fault.stream_stopped.reason", { cause }),
      action: canRetry ? "restart_copy" : null,
    };
  },
  "backup.stream_refused": ({ reason }, spare) => ({
    badge: "failed",
    line: t(`backup.fault.stream_refused${spare}.first`),
    // The bell's own words for this cause go on to say what to do.
    reason:
      !spare && reason === "pointer_changed"
        ? t("backup.fault.stream_refused.reason")
        : listed(spare ? "standby_copy_refusal" : "bucket_copy_refusal", reason),
    action: null,
  }),
  "backup.stream_settings_unusable": ({ reason }, spare) => ({
    badge: "stopped",
    line: spare
      ? t("backup.fault.stream_settings_spare.first")
      : withoutStop(listed("bucket_copy_settings", reason)),
    reason: spare ? t("backup.fault.stream_settings_spare.reason") : null,
    action: spare ? null : "change_location",
  }),
  "backup.stream_bucket_unusable": (_params, spare) => ({
    badge: "failed",
    line: t(`backup.fault.location_refused${spare}.first`),
    reason: t(`backup.fault.location_refused${spare}.reason`),
    action: spare ? null : "change_location",
  }),
  "backup.stream_paused": (_params, spare) => ({
    badge: "paused",
    line: t(`backup.fault.stream_paused${spare}.first`),
    reason: t(`backup.fault.stream_paused${spare}.reason`),
    action: null,
  }),
  "backup.stream_behind": ({ minutes, seconds, phase }, spare) => ({
    badge: "behind",
    line: fill(`backup.fault.stream_behind${spare}.first`, {
      minutes: String(minutes),
      seconds: String(seconds),
      phase: listed("spare_copy_phase", phase),
    }),
    reason: spare ? null : t("backup.fault.stream_behind.reason"),
    action: null,
  }),
};

/** Where a language says both halves in one sentence, the first line already holds the reason. */
function withoutRepeat(fault: StreamFault): StreamFault {
  const { line, reason } = fault;
  const repeated =
    reason !== null && line.toLowerCase().includes(withoutStop(reason).toLowerCase());
  return repeated ? { ...fault, reason: null } : fault;
}

/** Neither running nor meant to be: a stopped or refused copy is a fault, not a missing copy. */
function noContinuousCopy({ status }: StreamSettingsView): boolean {
  return status.state === "off" && (!("reason" in status) || status.reason === null);
}

function continuousRow(stream: StreamSettingsView, fault: StreamFault | undefined): ContinuousRow {
  const { status } = stream;
  const time = "lastConfirmedUploadAt" in status ? (status.lastConfirmedUploadAt ?? null) : null;
  const row = { toSpare: status.toSpare === true, time, word: null, badge: null, reason: null };
  if (fault) return { ...row, badge: fault.badge, reason: fault.reason };
  if (status.state === "opening" || waitsForFirstStart(stream))
    return { ...row, time: null, word: "starting" };
  if (noContinuousCopy(stream))
    return { ...row, time: null, word: stream.configured ? "off" : "not_configured" };
  return { ...row, word: time === null ? "not_yet" : null };
}

function waitsForFirstStart({ status }: StreamSettingsView): boolean {
  return "reason" in status && status.reason === "first_start_pending";
}

const cloudEnded = (place: BackupDestinationStatus) =>
  place.readErrorCode === "backup.cloud_disconnected";
const unread = (place: BackupDestinationStatus) => place.readErrorCode !== null;
const failed = (place: BackupDestinationStatus) =>
  place.uploadErrorCode !== null || place.keyRefused === true;
const noneYet = (place: BackupDestinationStatus) => place.lastBackupAt === null && !unread(place);
const awaitingFirst = (place: BackupDestinationStatus) =>
  noneYet(place) && place.awaitingFirst === true;
const overdue = (place: BackupDestinationStatus) =>
  place.stale && !unread(place) && !noneYet(place);

function placeRow(place: BackupDestinationStatus): PlaceRow {
  const row = {
    id: place.id,
    time: place.lastBackupAt,
    word: noneYet(place) ? ("not_yet" as const) : null,
    oldBackups: oldBackups(place),
  };
  if (cloudEnded(place)) return { ...row, badge: "not_connected", reason: null };
  if (place.readErrorCode !== null)
    return { ...row, badge: "unchecked", reason: causeOf(place.readErrorCode) };
  const reason = place.keyRefused
    ? t("backup.fault.key_refused.reason")
    : place.uploadErrorCode === null
      ? null
      : causeOf(place.uploadErrorCode);
  if (place.stale && !awaitingFirst(place)) return { ...row, badge: "overdue", reason };
  return { ...row, badge: failed(place) ? "failed" : null, reason };
}

function oldBackups({ pruneErrorCode }: BackupDestinationStatus): string | null {
  if (pruneErrorCode === null) return null;
  const cause = causeOf(pruneErrorCode);
  return `${t("backup.destination.prune_failed")}.${cause === null ? "" : ` ${cause}`}`;
}

/** Why no backup was made at all, from the bell, which alone holds the sizes. */
function runStopped(alert: AlertView): { fault: Fault; reason: string } {
  const { errorCode, spaceLow, neededBytes, availableBytes } = alert.params;
  const locale = currentLocale();
  if (spaceLow === true)
    return {
      fault: red(t("backup.fault.disk_low.first"), "open_box_status"),
      reason: fill("backup.fault.disk_low.reason", {
        needed: formatBytes(neededBytes, locale),
        available: formatBytes(availableBytes, locale),
      }),
    };
  return {
    fault: red(t("backup.fault.run_stopped.first"), "run_now"),
    reason: fill("backup.fault.run_stopped.reason", { cause: listed("backup_stop", errorCode) }),
  };
}

function scheduledRow(
  status: BackupStatusView,
  places: BackupDestinationStatus[],
  onlyOnBox: boolean,
  stoppedReason: string | null,
): ScheduledRow {
  const stopped = {
    badge: stoppedReason === null ? null : ("failed" as const),
    reason: stoppedReason,
  };
  if (places.length === 0)
    return {
      ...stopped,
      time: null,
      word: status.storedDisabled || status.loadErrorCode !== null ? "off" : "not_configured",
      places: [],
    };
  const rows = places.map(placeRow);
  if (onlyOnBox) rows.unshift({ ...NO_OFF_BOX });
  const quiet = rows.every((row) => row.badge === null && row.oldBackups === null);
  const times = rows.flatMap(({ time }) => (time === null ? [] : [time]));
  if (quiet && !onlyOnBox && (times.length === 0 || times.length === rows.length)) {
    const oldest = times.sort((a, b) => Date.parse(a) - Date.parse(b))[0] ?? null;
    return { ...stopped, time: oldest, word: oldest === null ? "not_yet" : null, places: [] };
  }
  return { ...stopped, time: null, word: null, places: rows };
}

const NO_OFF_BOX: PlaceRow = {
  id: "bucket",
  time: null,
  word: "not_configured",
  badge: null,
  reason: null,
  oldBackups: null,
};

function packRow({ latest, copiesChanged, cloudMissing, keep }: RecoveryPackStatus): PackRow {
  const reasons = [
    ...(copiesChanged === true ? [t("backup.fault.pack_copies.reason")] : []),
    ...(cloudMissing ? [t("backup.fault.pack_cloud.reason")] : []),
  ];
  const unreadable = copiesChanged === null ? t("backup.fault.pack_unreadable.reason") : null;
  return {
    madeAt: latest?.madeAt ?? null,
    badge: reasons.length > 0 ? "out_of_date" : null,
    reason: reasons.length > 0 ? reasons.join(" ") : unreadable,
    keepBefore: keep?.replacedAt ?? null,
  };
}

function packFaults(pack: RecoveryPackStatus, row: PackRow): Fault[] {
  const oldMasterKey = pack.masterKey !== null && pack.backupKey?.fromCurrentMasterKey === false;
  return [
    ...(pack.masterKey === null
      ? [amber(t("backup.fault.no_master_key.first"), "make_master_key")]
      : []),
    ...(pack.backupsUseOlderKey
      ? [amber(withoutStop(t("recovery_pack.older_key")), "open_keys")]
      : []),
    ...(oldMasterKey
      ? [amber(withoutStop(t("recovery_pack.backup_key_old_master_key")), "open_keys")]
      : []),
    ...(pack.latest === null ? [amber(t("backup.fault.pack_none.first"), "print_pack")] : []),
    ...(row.badge === null ? [] : [amber(t("backup.fault.pack_old.first"), "print_pack")]),
  ];
}

/** An alert no row on this page is about. */
function otherAlert(alert: AlertView): Fault {
  const { code, params, severity } = alert;
  const line =
    code === "backup.sealed_state_failed"
      ? t("backup.fault.sealed_state.first")
      : code === "backup.stream_retention_blocked"
        ? t(`backup.fault.old_copies_kept${spareOf(alert)}.first`)
        : code === "restore.first_start_failed"
          ? t("backup.fault.first_start_failed.first")
          : withoutStop(alertMessage(code, params, currentLocale()));
  return (severity === "error" ? red : amber)(line, "open_alerts");
}

/**
 * The front of the Backups page: one fault with the one button that mends it, and every row.
 * Nothing until all four reads have answered, so that green never rests on an unread one.
 */
export function backupFaults(answers: BackupAnswers): BackupFront | undefined {
  const { status, stream, pack, alerts, demo } = answers;
  if (!status || !stream || !pack || !alerts?.visible) return undefined;

  const packed = packRow(pack);
  if (!status.isPrimary)
    return {
      line: t("backup.fault.not_main_box.first"),
      tone: "muted",
      button: null,
      runningSince: null,
      pack: packed,
    };

  const ongoing = alerts.alerts.filter(
    ({ kind, area, code }) => kind === "ongoing" && area === "backup" && !TOLD_BY_STATUS.has(code),
  );
  const canRetry = canRetryStream(stream.status);
  const streamFaults = Object.entries(STREAM_FAULTS).flatMap(([code, says]) =>
    ongoing
      .filter((alert) => alert.code === code)
      .map((alert) => withoutRepeat(says(alert.params, spareOf(alert), canRetry))),
  );
  const stoppedAlert = ongoing.find(({ code }) => code === "backup.run_stopped");
  const stopped = stoppedAlert && runStopped(stoppedAlert);
  const others = ongoing
    .filter(({ code }) => code !== "backup.run_stopped" && !Object.hasOwn(STREAM_FAULTS, code))
    .map(otherAlert);

  const places = status.backupStatus.configured
    ? [...status.backupStatus.destinations].sort(
        (a, b) => PLACE_ORDER.indexOf(a.id) - PLACE_ORDER.indexOf(b.id),
      )
    : [];
  const waiting = waitsForFirstStart(stream);
  const noContinuous = noContinuousCopy(stream) || waiting;
  const onlyOnBox =
    !demo && noContinuous && places.length > 0 && places.every(({ id }) => id === "primary");
  const running = status.activeRun !== undefined;

  /** The first place with a fault, named in its words, and the button that mends it. */
  const atPlace = (
    has: (place: BackupDestinationStatus) => boolean,
    tone: Fault["tone"],
    key: Parameters<typeof fill>[0],
  ): Fault[] => {
    const place = places.find(has);
    if (place === undefined) return [];
    // A refusal with no failed upload was met before these settings were saved.
    const refused = place.keyRefused === true && place.uploadErrorCode !== null;
    const line = fill(key, { place: listed("backup_destination", place.id) });
    return [{ tone, line, action: refused ? "change_destination" : "run_now" }];
  };
  const nothingYet = noContinuous && places.length > 0 && places.every(noneYet);
  const none = (tone: Fault["tone"], has: (place: BackupDestinationStatus) => boolean): Fault[] =>
    atPlace(has, tone, "backup.fault.none_yet_place.first").map((fault) =>
      nothingYet
        ? {
            ...fault,
            line: t("backup.fault.none_yet.first"),
            action: running ? null : fault.action,
          }
        : fault,
    );

  const cloud = places.find(cloudEnded);
  const fromStream = (...badges: BackupBadge[]): Fault[] =>
    streamFaults
      .filter(({ badge }) => badges.includes(badge))
      .map(({ line, action }) => red(line, action));

  // Red comes before amber; within each, this order is the page's.
  const faults: Fault[] = [
    ...fromStream("stopped", "failed"),
    ...(cloud
      ? [
          red(
            t("backup.fault.cloud_disconnected.first"),
            demo || cloud.cloudElsewhere ? "change_destination" : "connect_cloud",
          ),
        ]
      : []),
    ...(status.loadErrorCode === null
      ? []
      : [red(t("backup.fault.settings_unusable.first"), "turn_on")]),
    ...(stopped ? [stopped.fault] : []),
    ...atPlace(overdue, "danger", "backup.fault.overdue.first"),
    ...none("danger", (place) => noneYet(place) && !awaitingFirst(place)),
    ...fromStream("paused"),
    ...fromStream("behind"),
    ...atPlace(
      (place) => unread(place) && !cloudEnded(place),
      "danger",
      "backup.fault.not_checked.first",
    ),
    ...others.filter(({ tone }) => tone === "danger"),
    ...noCopies(status, stream, places, noContinuous, waiting),
    ...none("warning", awaitingFirst),
    ...atPlace(failed, "warning", "backup.fault.failed.first"),
    ...(onlyOnBox ? [amber(t("backup.fault.only_on_box.first"), null)] : []),
    ...packFaults(pack, packed),
    ...others.filter(({ tone }) => tone === "warning"),
  ];
  const first = faults[0];

  return {
    line: first?.line ?? t("backup.fault.up_to_date.first"),
    tone: first?.tone ?? "success",
    button: first?.action ? { action: first.action, filled: !OUTLINED.has(first.action) } : null,
    runningSince: status.activeRun?.startedAt ?? null,
    ...(demo ? {} : { continuous: continuousRow(stream, streamFaults[0]) }),
    scheduled: scheduledRow(status, places, onlyOnBox, stopped?.reason ?? null),
    pack: packed,
  };
}

/** With scheduled backups off: never set up, switched off, or a continuous copy still empty. */
function noCopies(
  status: BackupStatusView,
  stream: StreamSettingsView,
  places: BackupDestinationStatus[],
  noContinuous: boolean,
  waiting: boolean,
): Fault[] {
  if (places.length > 0) return [];
  if (!noContinuous) {
    const empty = "lagMs" in stream.status && stream.status.lastConfirmedUploadAt === null;
    return empty ? [amber(t("backup.fault.none_yet.first"), null)] : [];
  }
  const neverSetUp = !status.storedDisabled && !stream.configured && !waiting;
  return [
    amber(t(neverSetUp ? "backup.fault.none_yet.first" : "backup.fault.off.first"), "turn_on"),
  ];
}
