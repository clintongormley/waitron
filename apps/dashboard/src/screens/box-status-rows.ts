import type { BackupStatusView } from "../api/backup-api.js";
import { boxBackupSummary, toldByBackups } from "./backup-faults.js";
import { formatAbsoluteTime } from "@waitron/shared";
import type { AlertView, BoxHealth, BoxNetwork, SpareFollowView } from "../api/servers-api.js";
import { formatRecentMinute } from "../date-utils.js";
import { alertMessage, upgradeObstacle } from "../i18n/alerts.js";
import { currentLocale, fill, t } from "../i18n/t.js";
import type { StringKey } from "../i18n/strings.js";
import { fileSize } from "../tax-office-download.js";
import { streamFailureMessage } from "./stream-status-guidance.js";

export function boxStatusRecentTime(iso: string): string {
  return formatRecentMinute(iso).replaceAll(" ", "\u00a0");
}

export function boxStatusAbsoluteTime(at: string | number, seconds = false): string {
  return formatAbsoluteTime(at, currentLocale(), { seconds }).replaceAll(" ", "\u00a0");
}

export function ssidName(hex: string): string {
  return new TextDecoder().decode(
    Uint8Array.from(hex.match(/../g) ?? [], (byte) => Number.parseInt(byte, 16)),
  );
}

export function networkOutcome(network: Pick<BoxNetwork, "change" | "bootCopy">): string {
  const change = network.change;
  if (!change) return "";
  const verb = t(change.kind === "join" ? "box_status.network.join" : "box_status.network.forget");
  const state =
    change.state === "running"
      ? t("box_status.network.running")
      : change.state === "applied"
        ? t(
            change.kind === "join"
              ? "box_status.network.join_applied"
              : "box_status.network.forget_applied",
          )
        : t(
            change.reason === "password-rejected"
              ? "box_status.network.password_rejected"
              : change.reason === "network-not-found"
                ? "box_status.network.not_found"
                : change.reason === "timed-out"
                  ? "box_status.network.timed_out"
                  : change.kind === "join"
                    ? "box_status.network.join_failed"
                    : "box_status.network.forget_failed",
          );
  const copy = network.bootCopy;
  const copyWords = t(
    copy.state === "pending"
      ? "box_status.network.copy_pending"
      : copy.state === "current"
        ? "box_status.network.copy_current"
        : copy.state === "failed"
          ? "box_status.network.copy_failed"
          : "box_status.network.copy_absent",
  );
  const detail =
    copy.state === "absent" && copy.reason
      ? t(
          copy.reason === "cable-only"
            ? "box_status.network.copy_cable"
            : copy.reason.startsWith("password-")
              ? "box_status.network.copy_password"
              : "box_status.network.copy_security",
        )
      : copy.state === "failed"
        ? t(
            copy.failure === "io-failed"
              ? "box_status.network.copy_io"
              : copy.failure === "publication-unverified"
                ? "box_status.network.copy_unverified"
                : "box_status.network.copy_unsafe",
          )
        : "";
  return `${t("box_status.network.last_change")}: ${verb} · ${ssidName(change.ssidHex)}. ${state} ${copyWords} ${detail}`.trim();
}

export type PartId =
  | "sales"
  | "tax"
  | "spare"
  | "bucket"
  | "printers"
  | "readers"
  | "clock"
  | "disk"
  | "upgrade"
  | "system";
export type PartState = "ok" | "attention" | "stopped";
export interface PartRow {
  id: PartId;
  state: PartState;
  /** The row's headline, worded. */
  line: string;
  /** Facts under the headline, worded; empty when there are none. */
  details: string[];
  backupFacts?: string;
  allowed?: string;
  obstacle?: string;
  /** The bell's alerts on this row, in the bell's order. */
  alerts: AlertView[];
  /** The screen the row's action opens; null when the row has none. */
  screen: string | null;
  equipment?: "printers" | "readers";
  unread?: boolean;
  backupRead?: boolean;
  offInSafeMode?: boolean;
  told?: string[];
  target?: "disk" | "clock";
}

type Notice = BoxHealth["notices"][number];

const PART_ORDER: readonly PartId[] = [
  "sales",
  "tax",
  "bucket",
  "spare",
  "printers",
  "readers",
  "clock",
  "disk",
  "upgrade",
  "system",
];

const SCREENS: Readonly<Record<PartId, string | null>> = {
  sales: null,
  tax: null,
  bucket: "backup",
  spare: "servers",
  printers: "printers",
  readers: "payments",
  clock: null,
  disk: null,
  upgrade: null,
  system: null,
};

const NOTICE_PARTS: Readonly<Record<string, readonly PartId[]>> = {
  "storage.disk_full": ["sales", "disk"],
  "clock.unusable": ["sales", "clock"],
  "storage.space_low": ["disk"],
  "fiscal.records_unsent": ["tax"],
};

const STOPPED_WORDS: Readonly<Record<string, StringKey>> = {
  "storage.disk_full": "box_status.disk.full",
  "clock.unusable": "box_status.notice.clock_unusable",
};

/** The box's time is confirmed and a new fiscal installation still does not open. */
const IDENTITY_CHANGE_BLOCKED = "sif.identity_change_blocked";

export function identityChangeBlocked(alerts: readonly AlertView[]): AlertView | undefined {
  return alerts.find((alert) => alert.code === IDENTITY_CHANGE_BLOCKED);
}

export function cloudConnectionEnded(alert: AlertView): boolean {
  return alert.code === "backup.destination_overdue" && alert.params.cloudEnded === true;
}

export function partOfAlert(alert: Pick<AlertView, "area" | "code">): PartId | null {
  if (alert.area === "printing" || alert.code === "station.no_output") return "printers";
  if (alert.area === "card_reader") return "readers";
  if (alert.area === "backup") return "bucket";
  if (alert.code === IDENTITY_CHANGE_BLOCKED || alert.code.startsWith("clock.")) return "clock";
  if (alert.code.startsWith("upgrade.system_")) return "system";
  if (alert.code.startsWith("upgrade.")) return "upgrade";
  if (alert.area === "fiscal") return "tax";
  if (
    alert.code === "start.unplanned_stop" ||
    alert.code === "start.selling_unconfirmed" ||
    alert.code === "email.not_sending" ||
    alert.code === "job.failing"
  )
    return null;
  if (alert.code === "spare.system_behind") return "spare";
  if (alert.area === "box") return "disk";
  return null;
}

export function partsOfNotice(code: string): readonly PartId[] {
  return Object.hasOwn(NOTICE_PARTS, code) ? NOTICE_PARTS[code]! : [];
}

export function unmarkedRow(row: PartRow, health: BoxHealth, practice: boolean): boolean {
  if (row.state !== "ok") return false;
  if (
    row.equipment ||
    row.unread ||
    row.offInSafeMode ||
    row.id === "upgrade" ||
    row.id === "system"
  )
    return true;
  if (row.id === "clock") return health.clock.sync.source === "unavailable";
  if (row.id === "sales") return health.sales.lastAt === null;
  if (row.id === "tax") return practice || !health.filing || health.sales.lastAt === null;
  return row.id === "readers" && !health.readers?.length;
}

export function boxStatusRows(
  health: BoxHealth,
  alerts: readonly AlertView[],
  intent?: "demo" | "prepare" | "live",
  scheduled?: BackupStatusView | null,
  safeMode = false,
): { rows: PartRow[]; other: number; checksUnavailable: boolean } {
  const parts = PART_ORDER.filter(
    (id) =>
      (health.role === "main" || id === "clock" || id === "disk") &&
      (id !== "readers" || health.readers !== null) &&
      (id !== "upgrade" ||
        health.lastOfferedUpgrade !== undefined ||
        health.upgradeBackup?.permission !== undefined ||
        alerts.some((alert) => partOfAlert(alert) === "upgrade")) &&
      (id !== "system" || health.system !== undefined) &&
      (id !== "spare" || health.spare != null),
  );
  const noticesOn = new Map<PartId, Notice[]>(parts.map((id) => [id, []]));
  const alertsOn = new Map<PartId, AlertView[]>(parts.map((id) => [id, []]));
  let other = 0;
  for (const notice of health.notices) {
    const on = partsOfNotice(notice.code).filter((id) => noticesOn.has(id));
    if (on.length === 0) other += 1;
    for (const id of on) noticesOn.get(id)!.push(notice);
  }
  for (const alert of alerts) {
    // The Clock row already shows as stopped while the box waits.
    if (alert.code === "clock.unconfirmed") continue;
    if (alert.code === "clock.sync_off" && health.clock.sync.synced && !health.clock.waiting)
      continue;
    const id =
      health.spare && health.stream.toSpare && alert.code.startsWith("backup.stream_")
        ? "spare"
        : partOfAlert(alert);
    const list = id === null ? undefined : alertsOn.get(id);
    if (list === undefined) other += 1;
    else list.push(alert);
  }
  const blocked = identityChangeBlocked(alerts);
  const stream = health.spare && health.stream.toSpare ? { state: "off" as const } : health.stream;
  const bucketFailure = streamFailureMessage(stream);
  const rows = parts.map((id): PartRow => {
    // `BoxSystemUpdate` words this row, its alerts too.
    if (id === "system")
      return {
        id,
        state: health.system!.state === "failed" ? "attention" : "ok",
        line: "",
        details: [],
        alerts: [],
        screen: null,
      };
    if ((intent === "demo" || intent === "prepare") && id === "tax") {
      other += alertsOn.get(id)!.length;
      return {
        id,
        state: "ok",
        line: t("box_status.tax.practice"),
        details: [],
        alerts: [],
        screen: null,
      };
    }
    const notices = noticesOn.get(id)!;
    const rowAlerts = alertsOn.get(id)!;
    if (id === "bucket" && (scheduled !== undefined || stream !== health.stream)) {
      const summary = scheduled
        ? boxBackupSummary(scheduled, stream, rowAlerts, intent === "demo", safeMode)
        : undefined;
      const extra = rowAlerts.find(
        (a) => !summary || !toldByBackups(a.code) || cloudConnectionEnded(a),
      );
      const fault =
        summary?.fault ??
        (extra
          ? alertMessage(extra.code, extra.params, currentLocale())
          : scheduled === undefined
            ? t("backup.fault.off.first")
            : undefined);
      return {
        id,
        state: fault ? "attention" : "ok",
        unread: scheduled === null,
        backupRead: !!summary,
        offInSafeMode: summary?.offInSafeMode ?? false,
        line:
          fault ??
          t(
            scheduled === null
              ? "backup.status_load_error"
              : summary?.offInSafeMode
                ? "mode.safe.off"
                : "box_status.bucket.ok",
          ),
        details: [
          ...(summary?.details ?? []),
          ...(summary?.last
            ? [fill("box_status.backups.last", { time: boxStatusRecentTime(summary.last) })]
            : []),
        ],
        alerts: rowAlerts,
        screen: "backup",
      };
    }
    if (
      id === "readers" &&
      health.noticesUnavailable.includes("other-card-machines") &&
      !rowAlerts.length &&
      !notices.length
    )
      return {
        id,
        state: "ok",
        unread: true,
        line: t("box_status.checks_unavailable"),
        alerts: [],
        details: [],
        screen: null,
      };
    if (
      !rowAlerts.length &&
      !notices.length &&
      ((id === "printers" && !health.printers.length) ||
        (id === "readers" && !health.readers?.length && !health.otherCardMachines?.length))
    ) {
      const unused = health.notNeeded?.[id];
      return {
        id,
        equipment: id,
        state: unused ? "ok" : "attention",
        line: unused ? t("box_status.not_needed") : t(`box_status.${id}.none`),
        screen: SCREENS[id],
        alerts: [],
        details: [],
      };
    }
    const stopped = notices.filter((notice) => notice.severity === "error");
    const state: PartState =
      (stopped.length > 0 || waitingOn(id, health)) && (id !== "disk" || health.role === "main")
        ? "stopped"
        : notices.length > 0 ||
            rowAlerts.length > 0 ||
            (id === "upgrade" && health.lastOfferedUpgrade?.status === "rolled-back") ||
            (id === "spare" && spareNeedsAttention(health.spare!)) ||
            (id === "tax" && health.outbox?.awaitingCertificate) ||
            (id === "disk" &&
              (health.disk.freeBytes === null || health.disk.totalBytes === null)) ||
            (id === "clock" &&
              !health.clock.sync.synced &&
              health.clock.sync.source === "timedatectl") ||
            (id === "bucket" && (bucketFailure !== undefined || health.stream.state === "opening"))
          ? "attention"
          : "ok";
    const details =
      id === "clock"
        ? clockDetails(
            health,
            rowAlerts,
            state,
            noticesOn.get("sales")!,
            stopped.length === 0 && !blocked,
          )
        : detailsOf(id, health, notices);
    const offer = id === "upgrade" ? health.upgradeBackup : undefined;
    if (offer?.permission) {
      const { name, at, reason } = offer.permission;
      const time = boxStatusRecentTime(at);
      const who = name ? fill("box_status.upgrade.by", { name, time }) : time;
      const backupFacts = `${offer.start}–${offer.end} · ${who}`;
      const allowed = fill("box_status.upgrade.allowed", { version: offer.version });
      const first = !health.lastOfferedUpgrade && !rowAlerts.length;
      return {
        id,
        state,
        alerts: rowAlerts,
        screen: null,
        ...(first
          ? { line: allowed, details: [backupFacts] }
          : {
              line: lineOf(id, health, notices, stopped, rowAlerts, blocked, bucketFailure),
              details,
              allowed,
              backupFacts,
            }),
        ...(reason !== "backup" &&
        !rowAlerts.some((a) => a.code === "upgrade.waiting" && a.params.reason === reason)
          ? { obstacle: upgradeObstacle(reason) }
          : {}),
      };
    }
    if (id === "sales" && state === "stopped") {
      // A full disk stops everything, so it wins over a wrong clock.
      const disk = stopped.some(({ code }) => code === "storage.disk_full");
      return {
        id,
        state,
        screen: null,
        alerts: rowAlerts,
        details,
        target: disk ? "disk" : "clock",
        line: disk
          ? t("box_status.sales.disk_full")
          : lineOf(id, health, notices, stopped, rowAlerts, blocked, bucketFailure),
      };
    }
    return {
      id,
      state,
      line: lineOf(id, health, notices, stopped, rowAlerts, blocked, bucketFailure),
      details,
      alerts: rowAlerts,
      ...(id === "disk" || id === "clock" ? { told: notices.map((n) => n.code) } : {}),
      ...(offer &&
      rowAlerts.some((a) => a.code === "upgrade.waiting" && a.params.reason === "backup")
        ? { screen: "backup", backupFacts: upgradeFacts(offer) }
        : { screen: SCREENS[id] }),
    };
  });
  return {
    rows,
    other,
    checksUnavailable: health.noticesUnavailable.some(
      (owner) =>
        owner !== "other-card-machines" || !rows.some((row) => row.id === "readers" && row.unread),
    ),
  };
}

function upgradeFacts({ version, lastAt }: NonNullable<BoxHealth["upgradeBackup"]>): string {
  const offer = fill("box_status.upgrade.version", { version });
  if (lastAt === undefined) return offer;
  const backup = fill("box_status.upgrade.last", { time: boxStatusRecentTime(lastAt) });
  return [offer, backup].join(" · ");
}

function waitingOn(id: PartId, health: BoxHealth): boolean {
  return (id === "clock" || id === "sales") && health.clock.waiting !== undefined;
}

function lineOf(
  id: PartId,
  health: BoxHealth,
  notices: readonly Notice[],
  stopped: readonly Notice[],
  alerts: readonly AlertView[],
  blocked: AlertView | undefined,
  bucketFailure: string | undefined,
): string {
  const words = stopped.find((notice) => Object.hasOwn(STOPPED_WORDS, notice.code));
  if (words !== undefined) return t(STOPPED_WORDS[words.code]!);
  if (waitingOn(id, health))
    return blocked === undefined
      ? t("box_status.sales.clock_waiting")
      : alertMessage(blocked.code, blocked.params, currentLocale());
  if (id === "sales")
    return t(health.sales.lastAt === null ? "box_status.sales.none" : "box_status.sales.ok");
  if (id === "tax" && health.outbox?.awaitingCertificate && notices.length === 0)
    return t("box_status.retry_awaiting_certificate");
  // Keep the dated result above a waiting alert when both are present.
  const first =
    alerts.find((alert) => alert.code !== "upgrade.waiting" && alert.code !== "clock.sync_off") ??
    (id === "upgrade" && health.lastOfferedUpgrade === undefined ? alerts[0] : undefined);
  if (notices.length === 0 && first !== undefined)
    return alertMessage(first.code, first.params, currentLocale());
  return (id === "bucket" ? bucketFailure : undefined) ?? factLine(id, health, notices);
}

function factLine(id: PartId, health: BoxHealth, notices: readonly Notice[]): string {
  switch (id) {
    case "tax":
      return taxLine(health, notices);
    case "spare":
      return spareLine(health.spare!);
    case "bucket":
      return bucketLine(health.stream);
    case "printers":
      return health.printers.length === 0
        ? t("box_status.printers.none")
        : t("box_status.no_problems");
    case "readers":
      if (!health.readers!.length && health.otherCardMachines?.length)
        return fill("box_status.readers.other", { name: health.otherCardMachines.join(", ") });
      return health.readers!.length === 0
        ? t("box_status.readers.none")
        : t("box_status.no_problems");
    case "clock":
      if (health.clock.sync.source === "unavailable") return t("box_status.clock.unreadable");
      return t(
        health.clock.sync.synced ? "box_status.clock.synced" : "box_status.clock.not_synced",
      );
    case "upgrade": {
      const { status, fromVersion, toVersion } = health.lastOfferedUpgrade!;
      return fill(
        status === "upgraded" ? "box_status.upgrade.upgraded" : "box_status.upgrade.rolled_back",
        { fromVersion, toVersion },
      );
    }
    default:
      return diskLine(
        health.disk,
        notices.some((n) => n.code === "storage.space_low"),
      );
  }
}

function taxLine(health: BoxHealth, notices: readonly Notice[]): string {
  if (!health.filing) return t("box_status.tax.not_filing");
  const unsent = notices.find((notice) => notice.code === "fiscal.records_unsent");
  if (unsent === undefined) {
    if (health.outbox?.awaitingCertificate) return t("box_status.retry_awaiting_certificate");
    return t(health.sales.lastAt === null ? "box_status.tax.nothing_yet" : "box_status.tax.ok");
  }
  const { count, held } = unsent.params;
  // A held record waits for a person to resolve its filing case, so it is not retried.
  if (typeof held === "number" && held > 0)
    return count === 1
      ? t("box_status.tax.unsent_held_one")
      : fill("box_status.tax.unsent_held", { count: String(count) });
  return count === 1
    ? t("box_status.tax.unsent_one")
    : fill("box_status.tax.unsent", { count: String(count) });
}

function bucketLine(stream: BoxHealth["stream"]): string {
  switch (stream.state) {
    case "opening":
      return t("backup.fault.stream_starting.first");
    case "streaming":
      return stream.lagMs >= 60_000
        ? fill("box_status.bucket.behind", { minutes: String(Math.floor(stream.lagMs / 60_000)) })
        : t("box_status.bucket.ok");
    case "off":
      // Plain off means no copy is set up; an off that carries a state time has settings stored.
      return "stateSince" in stream
        ? t("box_status.bucket.not_copying")
        : t("box_status.bucket.off");
    default:
      return t("box_status.bucket.not_copying");
  }
}

function diskLine(disk: BoxHealth["disk"], low: boolean): string {
  if (disk.freeBytes === null || disk.totalBytes === null) return t("box_status.disk.unreadable");
  return fill(low ? "box_status.disk.low" : "box_status.disk.free", {
    free: fileSize(disk.freeBytes),
    total: fileSize(disk.totalBytes),
  });
}

function detailsOf(
  id: Exclude<PartId, "clock">,
  health: BoxHealth,
  notices: readonly Notice[],
): string[] {
  switch (id) {
    case "sales":
      return health.sales.lastAt === null
        ? []
        : [fill("box_status.sales.last", { time: boxStatusRecentTime(health.sales.lastAt) })];
    case "tax": {
      if (health.outbox === null) return [];
      const since = notices.find((notice) => notice.code === "fiscal.records_unsent")?.params.since;
      return [
        ...(health.outbox.lastAcceptedAt === null
          ? []
          : [
              fill("box_status.tax.last_accepted", {
                time: boxStatusRecentTime(health.outbox.lastAcceptedAt),
              }),
            ]),
        ...(typeof since === "string"
          ? [fill("box_status.tax.unsent_since", { time: boxStatusRecentTime(since) })]
          : []),
      ];
    }
    case "spare":
      return spareDetails(health.spare!);
    case "bucket": {
      const last =
        "lastConfirmedUploadAt" in health.stream ? health.stream.lastConfirmedUploadAt : null;
      return last == null
        ? []
        : [fill("box_status.backups.last", { time: boxStatusRecentTime(last) })];
    }
    case "printers":
      return names(health.printers);
    case "readers":
      return names(health.readers!);
    case "disk":
      return notices.some((n) => n.code === "storage.disk_full")
        ? [diskLine(health.disk, false), ...diskDetails(health.disk)]
        : diskDetails(health.disk);
    case "upgrade":
      return health.lastOfferedUpgrade === undefined
        ? []
        : [boxStatusRecentTime(health.lastOfferedUpgrade.finishedAt)];
    default:
      return [];
  }
}

function names(parts: readonly { name: string }[]): string[] {
  return parts.length === 0 ? [] : [parts.map((part) => part.name).join(", ")];
}

function clockDetails(
  health: BoxHealth,
  alerts: AlertView[],
  state: PartState,
  sales: Notice[],
  showWait: boolean,
): string[] {
  const waiting = health.clock.waiting;
  if (waiting && showWait) {
    const time = fill("box_status.clock.says", { boxAt: boxStatusAbsoluteTime(waiting.boxAt) });
    if (waiting.cause === "identity_change") return [time];
    const parts = [];
    if (waiting.cause === "clock_jumped") parts.push(t("box_status.clock.waiting_jumped"));
    if (waiting.cause === "future_date_refused")
      parts.push(t("box_status.clock.waiting_future_date"));
    parts.push(time);
    if (waiting.cause !== "future_date_refused")
      parts.push(fill("box_status.clock.agreed", { agreed: String(waiting.agreed) }));
    if (!waiting.hostAnswers) parts.push(t("box_status.clock.unreadable") + ".");
    return [parts.join(" ")];
  }
  if (state === "stopped" || health.clock.sync.synced) return [];
  const reason = alerts.find((alert) => alert.code === "clock.sync_off")?.params.reason;
  const words: string[] = [];
  if (reason === "unsynchronised") words.push(t("box_status.clock.not_reached"));
  if (reason === "off" || reason === "stopped") words.push(t("box_status.clock.not_running"));
  words.push(fill("box_status.clock.says", { boxAt: boxStatusAbsoluteTime(health.at) }));
  if (
    health.role === "main" &&
    (!health.shutdown || health.shutdown.phase === "idle") &&
    !sales.some((n) => n.severity === "error")
  )
    words.push(t("box_status.clock.sells"));
  return [words.join(" ")];
}

function diskDetails(disk: BoxHealth["disk"]): string[] {
  const locale = currentLocale();
  const sizes: [StringKey, number | null][] = [
    ["box_status.disk.database", disk.databaseBytes],
    ["box_status.disk.backups", disk.backupsBytes],
    ["box_status.disk.logs", disk.logBytes],
    ["box_status.disk.other", disk.otherBytes],
  ];
  const parts = sizes.flatMap(([key, bytes]) =>
    bytes === null || (key === "box_status.disk.backups" && bytes === 0)
      ? []
      : [fill(key, { size: fileSize(bytes) })],
  );
  if (parts.length === 0) return [];
  const line = parts.join(" · ");
  return [line.charAt(0).toLocaleUpperCase(locale) + line.slice(1)];
}

function sparePending(spare: SpareFollowView): boolean {
  return spare.lagMs === 0 && spare.appliedTXID !== spare.uploadedTXID;
}
export function spareNeedsAttention(spare: SpareFollowView): boolean {
  return (
    spare.state !== "following" ||
    spare.lagMs === null ||
    spare.lagMs > 60000 ||
    sparePending(spare)
  );
}
export function spareLine(spare: SpareFollowView): string {
  if (spare.state === "rebuilding") return t("box_status.spare.rebuilding");
  if (spare.state !== "following" || spare.lagMs === null) return t("box_status.spare.unknown");
  if (sparePending(spare)) return t("box_status.spare.pending");
  return spare.lagMs === 0
    ? t("box_status.bucket.ok")
    : fill("box_status.spare.behind", { seconds: String(Math.ceil(spare.lagMs / 1000)) });
}
export function spareDetails(spare: SpareFollowView): string[] {
  return spare.lastAppliedAt === null
    ? []
    : [fill("box_status.spare.last", { time: boxStatusRecentTime(spare.lastAppliedAt) })];
}
