import { roundedShortfall } from "@waitron/shared/src/i18n/disk-space.js";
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
import type { StringKey } from "../i18n/strings.js";
import { currentLocale, fill, t } from "../i18n/t.js";
import { canRetryStream, streamFailureAlert } from "./stream-status-guidance.js";

/** The page's four reads, each `undefined` until it has answered. */
export interface BackupAnswers {
  safeMode?: boolean;
  status?: BackupStatusView;
  stream?: StreamSettingsView;
  pack?: RecoveryPackStatus;
  alerts?: AlertsResponse;
  demo: boolean;
}

export type BackupTone = "success" | "warning" | "danger" | "muted";
export type BackupBadge = "failed" | "overdue" | "unchecked" | "not_connected";
export type BackupWord = "safe" | "not_configured" | "off" | "not_yet" | "starting";
export type BackupAction =
  | "turn_on"
  | "run_now"
  | "check_again"
  | "open_disk"
  | "change_destination"
  | "change_location"
  | "restart_copy"
  | "set_up_copy"
  | "open_cloud"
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
export interface CopyRow {
  time: string | null;
  word: BackupWord | null;
  badge: BackupBadge | null;
  reason: string | null;
}
export interface ContinuousRow extends CopyRow {
  toSpare: boolean;
}
export interface PlaceRow extends CopyRow {
  keyAction?: "change_destination" | "run_now";
  weekly?: boolean;
  dueAt?: string;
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

/** A block's first line, and the one button that mends what it names. */
export interface BlockSays {
  line: string;
  tone: BackupTone;
  button: BackupButton | null;
}
/** The line, tone and button here are the backups' block's. At most one button is filled. */
export interface BackupFront extends BlockSays {
  /** The continuous copy's block, left out in Demo, and on a box that is not the main one. */
  copy?: BlockSays;
  packButton: BackupButton | null;
  /** Left out in Demo, and on a box that is not the main one. */
  continuous?: ContinuousRow;
  scheduled?: ScheduledRow;
  pack: PackRow;
  /** Whether the box holds the keys a Download needs; without them it refuses every one. */
  canDownload: boolean;
}

interface Fault {
  tone: "warning" | "danger";
  line: string;
  action: BackupAction | null;
  /** Said in the continuous copy's block, where there is one. */
  ofCopy?: true;
  detail?: string;
}

const red = (line: string, action: Fault["action"]): Fault => ({ tone: "danger", line, action });
const amber = (line: string, action: Fault["action"]): Fault => ({ tone: "warning", line, action });
const ofCopy = (fault: Fault): Fault => ({ ...fault, ofCopy: true });

type Named<Part extends "first" | "reason"> = {
  [Key in StringKey]: Key extends `backup.fault.${infer Name}.${Part}` ? Name : never;
}[StringKey];
const first = (name: Named<"first">, values: Record<string, string> = {}) =>
  fill(`backup.fault.${name}.first`, values);
const why = (name: Named<"reason">, values: Record<string, string> = {}) =>
  fill(`backup.fault.${name}.reason`, values);

const OUTLINED: ReadonlySet<BackupAction> = new Set([
  "open_cloud",
  "open_keys",
  "open_box_status",
  "open_disk",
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

const spareOf = ({ toSpare }: { toSpare?: unknown }) => (toSpare === true ? "_spare" : "");
const NOTHING = { time: null, word: null, badge: null, reason: null } as const;
/** The one value where `on`, else none, to spread into a list. */
const when = <T>(on: unknown, value: T): T[] => (on ? [value] : []);
export const withoutStop = (words: string) => words.replace(/[.:]$/, "");

/** The bell's words for one value of a word list. */
function listed(list: string, value: unknown): string {
  const slot = `{value:${list}}`;
  return alertWords({ en: slot, es: slot }, { value }, currentLocale());
}

function causeOf(code: string, timeout: Named<"reason">): string | null {
  if (code === "backup.destination_timed_out") return why(timeout);
  return hasCodeMessage(code) ? codeMessage(code) : null;
}

type StreamTrouble = "stopped" | "failed" | "paused" | "behind";
interface StreamFault extends Omit<Fault, "tone"> {
  trouble: StreamTrouble;
  reason: string | null;
}
const copy = (
  trouble: StreamTrouble,
  line: string,
  reason: string | null,
  action: BackupAction | null = null,
): StreamFault => ({ trouble, line, reason, action });

function stoppedCopyReason(reason: unknown, destination: "" | "_spare" | "_cloud"): string {
  return why(`stream_stopped${destination}`, { cause: listed("bucket_copy_stop", reason) });
}

/** What each continuous-copy alert says, in the order the first line prefers them. */
const STREAM_FAULTS: Readonly<
  Record<
    string,
    (params: AlertView["params"], spare: "" | "_spare", canRetry: boolean) => StreamFault
  >
> = {
  "backup.stream_stopped": ({ reason, numberedKeyRequired, toCloud }, spare, canRetry) =>
    numberedKeyRequired === true
      ? copy("stopped", first("stream_new_key"), why("stream_new_key"), "open_keys")
      : copy(
          "stopped",
          first(`stream_stopped${spare}`),
          stoppedCopyReason(reason, toCloud ? "_cloud" : spare),
          canRetry ? "restart_copy" : null,
        ),
  "backup.stream_refused": ({ reason, toCloud }, spare) =>
    toCloud
      ? copy("failed", first("stream_refused"), why("stream_refused_cloud"), "open_cloud")
      : copy(
          "failed",
          first(`stream_refused${spare}`),
          listed(spare ? "standby_copy_refusal" : "bucket_copy_refusal", reason),
          spare ? null : "change_location",
        ),
  "backup.stream_settings_unusable": ({ reason, toCloud }, spare) =>
    toCloud
      ? copy("stopped", first("stream_settings"), why("stream_settings_cloud"), "open_cloud")
      : copy(
          "stopped",
          first(`stream_settings${spare}`),
          why(`stream_settings${spare || (reason === "folder_in_use" ? "_folder" : "")}`),
          spare ? null : "change_location",
        ),
  "backup.stream_bucket_unusable": ({ toCloud }, spare) =>
    toCloud
      ? copy("failed", first("location_refused_cloud"), why("location_refused_cloud"), "open_cloud")
      : copy(
          "failed",
          first(`location_refused${spare}`),
          why(`location_refused${spare}`),
          spare ? null : "change_location",
        ),
  "backup.stream_paused": ({ toCloud }, spare) =>
    copy(
      "paused",
      first(`stream_paused${spare}`),
      why(`stream_paused${toCloud ? "_cloud" : spare}`),
    ),
  "backup.stream_behind": ({ minutes, seconds, phase }, spare) =>
    copy(
      "behind",
      first(`stream_behind${spare}`, { minutes: String(minutes), seconds: String(seconds) }),
      spare
        ? `${listed("spare_copy_phase", phase).replace(/^./u, (letter) => letter.toUpperCase())}.`
        : why("stream_behind"),
    ),
};

function cloudReason(cloud: BackupDestinationStatus, demo = false) {
  if (cloud.cloudElsewhere) return why("cloud_elsewhere") + " " + why("cloud_elsewhere_action");
  return why("cloud_disconnected") + " " + why(demo ? "cloud_demo" : "cloud_reconnect");
}

function disconnectedCopy(stream: CopyStatus, cloud?: BackupDestinationStatus) {
  if (!stream.status.toCloud || !cloud) return undefined;
  return copy(
    "stopped",
    first("cloud_disconnected"),
    cloudReason(cloud),
    cloud.cloudElsewhere ? "open_cloud" : "connect_cloud",
  );
}

export function continuousDetail(
  stream: StreamSettingsView,
  behind?: AlertView,
  scheduled?: BackupStatusView,
) {
  const ended = disconnectedCopy(stream, scheduled && placesOf(scheduled).find(cloudEnded));
  if (ended)
    return {
      failure: undefined,
      fault: { ...ended, reason: ended.line + ". " + ended.reason },
      starting: false,
    };
  const { status } = stream;
  const spare = spareOf(status);
  const failure = streamFailureAlert(status);
  const alert =
    failure ??
    cloudRefusal(status) ??
    (status.state === "paused"
      ? { code: "backup.stream_paused", params: { toCloud: status.toCloud } }
      : (status.state === "streaming" || status.state === "opening") &&
          behind &&
          spareOf(behind.params) === spare
        ? behind
        : undefined);
  const fault = alert && STREAM_FAULTS[alert.code]?.(alert.params, spare, canRetryStream(status));
  if (
    fault &&
    (failure?.params.numberedKeyRequired ||
      (alert?.code === "backup.stream_bucket_unusable" && alert.params.toCloud))
  )
    fault.reason = fault.line + ". " + fault.reason;
  return { failure, fault, starting: continuousRow(stream, fault).word === "starting" };
}

/** Neither running nor meant to be: a stopped or refused copy is a fault, not a missing copy. */
function noContinuousCopy({ status }: CopyStatus): boolean {
  return status.state === "off" && (!("reason" in status) || status.reason === null);
}

/** With no badge: the block's first line has already said it. */
function continuousRow(stream: CopyStatus, fault: StreamFault | undefined): ContinuousRow {
  const { status } = stream;
  const time = "lastConfirmedUploadAt" in status ? (status.lastConfirmedUploadAt ?? null) : null;
  const row = { ...NOTHING, toSpare: status.toSpare === true, time };
  if (fault) return { ...row, reason: fault.reason };
  if (status.state === "opening" || waitsForFirstStart(stream) || storesNothingYet(stream))
    return { ...row, time: null, word: "starting" };
  if (noContinuousCopy(stream))
    return { ...row, time: null, word: stream.configured ? "off" : "not_configured" };
  return { ...row, word: time === null ? "not_yet" : null };
}

const storesNothingYet = ({ status }: CopyStatus) =>
  "lagMs" in status && status.lastConfirmedUploadAt === null;

function waitsForFirstStart({ status }: CopyStatus): boolean {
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

/** Each place that holds scheduled backups, off the box first. */
function placesOf({ backupStatus }: BackupStatusView): BackupDestinationStatus[] {
  if (!backupStatus.configured) return [];
  return [...backupStatus.destinations].sort(
    (a, b) => PLACE_ORDER.indexOf(a.id) - PLACE_ORDER.indexOf(b.id),
  );
}
function splitSchedule(status: BackupStatusView) {
  return status.enabled && status.cloud && status.cloudWeekly;
}

export function placeRows(
  status: BackupStatusView,
  places = placesOf(status),
  safe = false,
): PlaceRow[] {
  const mode = splitSchedule(status);
  return places.map((place) => {
    if (safe && place.id === "cloud") return { ...NO_OFF_BOX, id: "cloud", word: "safe" };
    const row = placeRow(place);
    if (!mode) return row;
    if (place.id === "cloud" && mode === "now") row.weekly = true;
    if (status.activeRun || row.badge || !row.time) return row;
    const { dueAt } = place;
    if (dueAt && Date.parse(dueAt) > Date.now()) row.dueAt = dueAt;
    return row;
  });
}

// A refusal with no failed upload was met before these settings were saved.
const placeAction = (place: BackupDestinationStatus) =>
  place.keyRefused && place.uploadErrorCode !== null
    ? ("change_destination" as const)
    : ("run_now" as const);

function placeRow(place: BackupDestinationStatus): PlaceRow {
  const row = {
    id: place.id,
    time: place.lastBackupAt,
    word: noneYet(place) ? ("not_yet" as const) : null,
    oldBackups: oldBackups(place),
  };
  if (cloudEnded(place)) return { ...row, badge: "not_connected", reason: null };
  const keyAction = place.keyRefused ? placeAction(place) : undefined;
  if (place.readErrorCode !== null && keyAction !== "change_destination")
    return {
      ...row,
      badge: "unchecked",
      reason: causeOf(
        place.readErrorCode,
        place.id === "primary" ? "timed_out_listing_folder" : "timed_out_listing",
      ),
    };
  const reason = place.keyRefused
    ? why("key_refused")
    : place.uploadErrorCode === null
      ? null
      : causeOf(
          place.uploadErrorCode,
          place.id === "primary" ? "timed_out_saving_folder" : "timed_out_saving",
        );
  if (unread(place)) return { ...row, keyAction, badge: "unchecked", reason };
  if (place.stale && !awaitingFirst(place)) return { ...row, keyAction, badge: "overdue", reason };
  return { ...row, keyAction, badge: failed(place) ? "failed" : null, reason };
}

function oldBackups({ pruneErrorCode }: BackupDestinationStatus): string | null {
  if (pruneErrorCode === null) return null;
  const cause = causeOf(pruneErrorCode, "timed_out_deleting");
  return `${t("backup.destination.prune_failed")}.${cause === null ? "" : ` ${cause}`}`;
}

function cloudRefusal(status: StreamSettingsView["status"]) {
  return status.toCloud && "bucketProblem" in status && status.bucketProblem
    ? { code: "backup.stream_bucket_unusable", params: { toCloud: true } }
    : undefined;
}

type Told = Pick<AlertView, "code" | "params" | "severity">;
/** That no backup was made at all. The server raises no alert for changed settings. */
const ownStop = ({ runStoppedCode: errorCode }: BackupStatusView) =>
  errorCode !== undefined &&
  errorCode !== "backup.settings_changed" && {
    code: "backup.run_stopped",
    params: { errorCode },
  };
/** Faults the status and the copy tell themselves, in the bell's codes: its answer can be older. */
function ownFaults(scheduled: BackupStatusView, copy: CopyStatus) {
  const { status } = copy;
  const { toSpare } = status;
  return [
    streamFailureAlert(status),
    ownStop(scheduled),
    status.state === "paused" && {
      code: "backup.stream_paused",
      params: { toSpare, toCloud: status.toCloud },
    },
    // The server waits before it tells of a spare's.
    "bucketProblem" in status &&
      status.bucketProblem !== null &&
      !toSpare && { code: "backup.stream_bucket_unusable", params: { toCloud: status.toCloud } },
  ].flatMap((fault): Told[] => (fault ? [{ ...fault, severity: "error" }] : []));
}

/** Why no backup was made at all; only the bell holds the sizes. */
function runStopped({ params }: Pick<Told, "params">): { fault: Fault; reason: string | null } {
  const { errorCode, neededBytes, availableBytes } = params;
  const locale = currentLocale();
  if (errorCode === "backup.staging_space_low")
    return {
      fault: red(first("disk_low"), "open_disk"),
      reason:
        neededBytes === undefined
          ? null
          : (roundedShortfall("backup", neededBytes, availableBytes, locale) ??
            why("disk_low", {
              needed: formatBytes(neededBytes, locale),
              available: formatBytes(availableBytes, locale),
            })),
    };
  return {
    // Another backup would find the same files missing.
    fault: red(first("run_stopped"), errorCode === "recovery.state_incomplete" ? null : "run_now"),
    reason: why("run_stopped", { cause: listed("backup_stop", errorCode) }),
  };
}

/** The same, where no row above gives it a first line. */
export function notMade(status: BackupStatusView): Pick<CopyRow, "badge" | "reason"> | null {
  const stop = ownStop(status);
  if (!stop) return null;
  const { fault, reason } = runStopped(stop);
  return { badge: "failed", reason: reason ?? `${fault.line}.` };
}

function scheduledRow(
  status: BackupStatusView,
  places: BackupDestinationStatus[],
  onlyOnBox: boolean,
  run: { reason: string | null } | undefined,
  paused: boolean,
): ScheduledRow {
  const stopped = { badge: run ? ("failed" as const) : null, reason: run?.reason ?? null };
  if (paused) return { ...NOTHING, ...stopped, places: placeRows(status, undefined, true) };
  if (places.length === 0)
    return {
      ...stopped,
      time: null,
      word: status.storedDisabled || status.loadErrorCode !== null ? "off" : "not_configured",
      places: [],
    };
  const rows = placeRows(status, places);
  if (onlyOnBox) rows.unshift({ ...NO_OFF_BOX });
  const quiet = rows.every((row) => row.badge === null && row.oldBackups === null);
  const times = rows.flatMap(({ time }) => (time === null ? [] : [time]));
  const together = quiet && !onlyOnBox && !splitSchedule(status);
  if (together && (times.length === 0 || times.length === rows.length)) {
    const oldest = times.sort((a, b) => Date.parse(a) - Date.parse(b))[0] ?? null;
    return { ...stopped, time: oldest, word: oldest === null ? "not_yet" : null, places: [] };
  }
  return { ...stopped, time: null, word: null, places: rows };
}

const NO_OFF_BOX: PlaceRow = {
  ...NOTHING,
  id: "bucket",
  word: "not_configured",
  oldBackups: null,
};

export function packRow({
  latest,
  copiesChanged,
  cloudMissing,
  keep,
}: RecoveryPackStatus): PackRow {
  const reasons = [
    ...when(copiesChanged, why("pack_copies")),
    ...when(cloudMissing, why("pack_cloud")),
  ];
  const unreadable = copiesChanged === null ? why("pack_unreadable") : null;
  return {
    madeAt: latest?.madeAt ?? null,
    badge: reasons.length > 0 ? "out_of_date" : null,
    reason: reasons.join(" ") || unreadable,
    keepBefore: keep?.replacedAt ?? null,
  };
}

const onOldMasterKey = ({ masterKey, backupKey }: RecoveryPackStatus) =>
  masterKey !== null && backupKey?.fromCurrentMasterKey === false;

const NO_KEY_CODES = ["backup.recovery_key_missing", "backup.recovery_key_too_short"];
const noKeyLine = ({ recoveryKeyTooShort }: BackupStatusView) =>
  withoutStop(codeMessage(NO_KEY_CODES[recoveryKeyTooShort ? 1 : 0]!));

const loadedNoKey = ({ loadErrorCode }: BackupStatusView) =>
  NO_KEY_CODES.includes(loadErrorCode ?? "");
/** Why there are no scheduled backups, where the box could not load them. */
export const whyNotLoaded = (status: BackupStatusView): string =>
  loadedNoKey(status)
    ? `${noKeyLine(status)}.`
    : `${first("settings_unusable")}. ${why("settings_unusable")}`;

/** What the recovery pack's block asks for. */
export function packAction(
  { masterKey, latest }: RecoveryPackStatus,
  row: PackRow,
): Fault["action"] {
  if (masterKey === null) return "make_master_key";
  return latest === null || row.badge ? "print_pack" : null;
}

/** `noKey` is null where another block's fault has said it. */
function keyFaults(pack: RecoveryPackStatus, noKey: string | null): Fault[] {
  return [
    ...(noKey !== null && pack.backupKey === null ? [amber(noKey, "open_keys")] : []),
    ...when(pack.backupsUseOlderKey, {
      ...amber(first("older_key"), "open_keys"),
      detail: why("older_key"),
    }),
    ...when(
      onOldMasterKey(pack),
      amber(withoutStop(t("recovery_pack.backup_key_old_master_key")), "open_keys"),
    ),
  ];
}

function otherAlert({ code, params, severity }: Told): Fault {
  const tell = severity === "error" ? red : amber;
  // The alerts screen only leads back here.
  if (code === "backup.recovery_pack_not_received")
    return {
      ...tell(first("pack_not_received"), "make_master_key"),
      detail: why("pack_not_received"),
    };
  if (
    code === "restore.first_start_failed" ||
    code === "backup.sealed_state_failed" ||
    code === "backup.stream_retention_blocked"
  ) {
    const [line, ...rest] = alertMessage(code, params, currentLocale()).split(". ");
    const action = code === "backup.sealed_state_failed" ? null : "open_box_status";
    return ofCopy({ ...tell(line!, action), detail: rest.join(". ") });
  }
  return tell(withoutStop(alertMessage(code, params, currentLocale())), "open_alerts");
}

type CopyStatus = Pick<StreamSettingsView, "status" | "configured">;

const copyOrRun = (code: string) =>
  Object.hasOwn(STREAM_FAULTS, code) || code === "backup.run_stopped";
export const toldByBackups = (code: string) => TOLD_BY_STATUS.has(code) || copyOrRun(code);

export function boxBackupSummary(
  status: BackupStatusView,
  copy: StreamSettingsView["status"],
  alerts: readonly AlertView[],
  demo: boolean,
  safeMode = false,
) {
  const stream: CopyStatus = { status: copy, configured: "stateSince" in copy };
  const { faults, places, continuous, stopped, streamFaults, paused } = orderedFaults(
    status,
    stream,
    alerts.filter(({ code }) => copyOrRun(code)),
    demo,
    undefined,
    safeMode,
  );
  const times = [...places.map((place) => place.lastBackupAt), continuous.time].filter(
    (time): time is string => time !== null,
  );
  const last = times.sort((a, b) => Date.parse(b) - Date.parse(a))[0];
  const fault =
    faults[0]?.line ?? (continuous.word === "starting" ? first("stream_starting") : undefined);
  const details = new Set(
    faults.flatMap(({ line, action, detail }) => {
      if (detail) return [line, detail];
      if (action === "connect_cloud") return [line, why("cloud_disconnected")];
      const reason =
        stopped?.fault.line === line
          ? stopped.reason
          : streamFaults.find((f) => f.line === line)?.reason;
      return reason ? [line, reason] : [line];
    }),
  );
  if (fault) details.delete(fault);
  const offInSafeMode = paused && places.length === 0 && noContinuousCopy(stream);
  return { last, fault, details: [...details], offInSafeMode };
}

function orderedFaults(
  status: BackupStatusView,
  stream: CopyStatus,
  alerts: readonly AlertView[],
  demo: boolean,
  pack?: RecoveryPackStatus,
  safeMode = false,
) {
  const own = ownFaults(status, stream);
  const bell: Told[] = alerts.filter(
    ({ kind, area, code }) => kind === "ongoing" && area === "backup" && !TOLD_BY_STATUS.has(code),
  );
  const ongoing = [...own, ...bell];
  const isOfStream = ({ code }: Told) => Object.hasOwn(STREAM_FAULTS, code);
  // The bell's answer can be older, so it tells of the copy only where the page's own does not.
  const ofStream = own.some(isOfStream) ? own : bell;
  const canRetry = canRetryStream(stream.status);
  const all = placesOf(status);
  const places = safeMode ? all.filter((p) => p.id !== "cloud") : all;
  const paused = places.length !== all.length;
  const cloud = places.find(cloudEnded);
  const ended = !demo && disconnectedCopy(stream, cloud);
  const streamFaults = ended
    ? [ended]
    : Object.entries(STREAM_FAULTS).flatMap(([code, says]) =>
        ofStream
          .filter((alert) => alert.code === code)
          .map((alert) => says(alert.params, spareOf(alert.params), canRetry)),
      );
  const isStop = ({ code }: Told) => code === "backup.run_stopped";
  const ownStopped = own.find(isStop);
  const bellStopped = bell.find(isStop);
  // Of one cause the bell's comes first: only it holds the sizes.
  const stoppedAlert =
    ownStopped && ownStopped.params["errorCode"] !== bellStopped?.params["errorCode"]
      ? ownStopped
      : bellStopped;
  const stopped = stoppedAlert && runStopped(stoppedAlert);
  const others = ongoing.filter((alert) => !isStop(alert) && !isOfStream(alert)).map(otherAlert);

  const waiting = waitsForFirstStart(stream);
  const noContinuous = noContinuousCopy(stream) || waiting;
  const running = status.activeRun !== undefined;

  /** Keep every affected destination for Box status. Backups takes the first. */
  const atPlace = (
    has: (place: BackupDestinationStatus) => boolean,
    tone: Fault["tone"],
    name: Named<"first">,
  ): Fault[] => {
    return places.filter(has).map((place) => {
      const line = first(name, { place: listed("backup_destination", place.id) });
      const action = placeAction(place);
      return { tone, line, action: action === "run_now" && unread(place) ? "check_again" : action };
    });
  };
  const nothingYet = noContinuous && places.length > 0 && places.every(noneYet);
  const onlyOnBox =
    !demo &&
    !paused &&
    noContinuous &&
    !nothingYet &&
    places.length > 0 &&
    places.every(({ id }) => id === "primary");
  const none = (tone: Fault["tone"], has: (place: BackupDestinationStatus) => boolean): Fault[] =>
    atPlace(has, tone, "none_yet_place").map((fault) =>
      nothingYet
        ? { ...fault, line: first("none_yet"), action: running ? null : fault.action }
        : fault,
    );

  const fromStream = (...troubles: StreamTrouble[]): Fault[] =>
    streamFaults
      .filter(({ trouble }) => troubles.includes(trouble))
      .map(({ line, action }) => ofCopy(red(line, action)));

  const continuous = continuousRow(stream, streamFaults[0]);
  const noKey = noKeyLine(status);
  const stopReason = "reason" in stream.status ? stream.status.reason : null;
  // The box then holds a key, but one with no number.
  const unnumbered = stopReason === "numbered_key_required";
  const missingKey = pack ? pack.backupKey === null : !status.recoveryKeySet;
  const resealing = missingKey && stopReason === "reseal_required";
  const copyNamesKey = !demo && (resealing || unnumbered);

  const cloudFault = ended
    ? red(first("cloud_not_reached"), null)
    : red(
        first("cloud_disconnected"),
        demo || cloud?.cloudElsewhere ? "change_destination" : "connect_cloud",
      );

  // Red comes before amber; within each, this order is each block's.
  const faults: Fault[] = [
    ...when(resealing, ofCopy(red(noKey, "open_keys"))),
    ...when(copyNamesKey && loadedNoKey(status), red(first("off"), null)),
    ...when(missingKey && !unnumbered && loadedNoKey(status), red(noKey, "open_keys")),
    ...fromStream("stopped", "failed"),
    ...when(cloud, cloudFault),
    ...when(status.loadErrorCode !== null, red(first("settings_unusable"), "turn_on")),
    ...(stopped ? [stopped.fault] : []),
    ...atPlace(overdue, "danger", "overdue"),
    ...none("danger", (place) => noneYet(place) && !awaitingFirst(place)),
    ...fromStream("paused"),
    ...fromStream("behind"),
    ...atPlace((place) => unread(place) && !cloudEnded(place), "danger", "not_checked"),
    ...others.filter(({ tone }) => tone === "danger"),
    ...when(
      !paused && status.loadErrorCode === null && places.length === 0 && noContinuous,
      noCopies(status, stream, waiting),
    ),
    ...none("warning", awaitingFirst),
    ...atPlace(failed, "warning", "failed"),
    ...when(onlyOnBox, amber(first("only_on_box"), null)),
    ...(pack ? keyFaults(pack, copyNamesKey || pack.masterKey === null ? null : noKey) : []),
    ...others.filter(({ tone }) => tone === "warning"),
    // Last, so that it hides no alert.
    ...when(
      places.length === 0 && continuous.word === "starting",
      ofCopy(amber(first(`stream_starting${spareOf(stream.status)}`), null)),
    ),
  ];
  return {
    faults,
    continuous,
    places,
    onlyOnBox,
    stopped,
    ongoing,
    streamFaults,
    paused,
    cloud,
    cloudFault,
  };
}

/**
 * The front of the Backups page: each block's worst fault with the button that mends it, and every row.
 * Nothing until all four reads have answered, so that green never rests on an unread one.
 */
export function backupFaults(answers: BackupAnswers): BackupFront | undefined {
  const { status, stream, pack, alerts, demo } = answers;
  if (!status || !stream || !pack || !alerts?.visible) return undefined;

  const packed = packRow(pack);
  if (!status.isPrimary)
    return {
      line: first("not_main_box"),
      tone: "muted",
      button: null,
      packButton: null,
      pack: packed,
      canDownload: false,
    };

  const { faults, continuous, places, onlyOnBox, stopped, ongoing, paused, cloud, cloudFault } =
    orderedFaults(status, stream, alerts.alerts, demo, pack, answers.safeMode);
  const inCopy = (fault: Fault) =>
    fault.ofCopy === true && !demo && continuous.word !== "not_configured";
  const copyFault = faults.find(inCopy);
  const backupFault = faults.find((fault) => !inCopy(fault));
  const packFault = { tone: "warning", action: packAction(pack, packed) } as const;

  const worst = [copyFault, backupFault, packFault].filter((fault) => fault !== undefined);
  const anyRed = worst.some(({ tone }) => tone === "danger");
  const toFill = worst.find(
    ({ tone, action }) =>
      (tone === "danger") === anyRed && action !== null && !OUTLINED.has(action),
  );
  const buttonOf = (fault: Pick<Fault, "action">): BackupButton | null =>
    fault.action && { action: fault.action, filled: fault === toFill };
  const says = (fault: Fault | undefined, quiet: BlockSays): BlockSays =>
    fault ? { line: fault.line, tone: fault.tone, button: buttonOf(fault) } : quiet;

  const quiet: BlockSays = paused
    ? { tone: "muted", line: t("backup.title"), button: null }
    : quietBackups(places.length === 0);
  const scheduled = scheduledRow(status, places, onlyOnBox, stopped, paused);
  if (copyFault?.detail)
    continuous.reason = [copyFault.detail, continuous.reason].filter(Boolean).join(" ");
  if (backupFault?.detail) {
    const row = backupFault.action === "make_master_key" ? packed : scheduled;
    row.reason = [backupFault.detail, row.reason].filter(Boolean).join(" ");
  }
  if (status.loadErrorCode !== null && backupFault?.action === "turn_on")
    scheduled.reason = why("settings_unusable");
  if (cloud && backupFault === cloudFault && cloudFault.action) {
    const row = scheduled.places.find((place) => place.id === "cloud");
    if (row) row.reason = cloudReason(cloud, demo);
  }
  return {
    ...says(backupFault, quiet),
    ...(demo ? {} : { copy: says(copyFault, quietCopy(stream, continuous)), continuous }),
    packButton: buttonOf(packFault),
    scheduled,
    pack: packed,
    canDownload:
      !pack.backupsUseOlderKey &&
      pack.backupKey?.fromCurrentMasterKey === true &&
      !ongoing.some(({ params }) => params["numberedKeyRequired"] === true),
  };
}

const quietBackups = (off: boolean): BlockSays =>
  off
    ? { line: first("scheduled_off"), tone: "muted", button: { action: "turn_on", filled: false } }
    : { line: first("up_to_date"), tone: "success", button: null };

function quietCopy({ status }: StreamSettingsView, { word }: ContinuousRow): BlockSays {
  const spare = spareOf(status);
  if (word === "starting")
    return { line: first(`stream_starting${spare}`), tone: "muted", button: null };
  if (word === "not_configured")
    return {
      line: first("copy_not_configured"),
      tone: "muted",
      button: { action: "set_up_copy", filled: false },
    };
  return status.state === "streaming"
    ? { line: first(`copy_up_to_date${spare}`), tone: "success", button: null }
    : { line: first("copy_off"), tone: "muted", button: null };
}

/** With no copy of any kind: never set up, or switched off. */
function noCopies(status: BackupStatusView, stream: CopyStatus, waiting: boolean): Fault {
  const neverSetUp = !status.storedDisabled && !stream.configured && !waiting;
  return amber(first(neverSetUp ? "none_yet" : "off"), "turn_on");
}
