import { afterEach, describe, expect, it } from "vitest";
import type {
  BackupDestinationStatus,
  BackupStatusView,
  RecoveryPackStatus,
  StreamSettingsView,
  StreamStatusView,
} from "../api/backup-api.js";
import type { AlertView } from "../api/servers-api.js";
import { alertMessage } from "../i18n/alerts.js";
import { setLocale } from "../i18n/t.js";
import { backupFaults, type BackupAnswers, type BackupFront } from "./backup-faults.js";

const NIGHT = "2026-12-24T01:52:09.000Z";
const BEFORE = "2026-12-23T01:52:04.000Z";
const LIVE = "2026-12-24T12:30:20.000Z";
const LANGUAGES = ["en-GB", "es-ES", "ca-ES", "ca-ES-valencia", "gl-ES"];

afterEach(() => setLocale("en-GB"));

const place = (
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
const LATE = { stale: true, lastBackupAt: BEFORE } as const;
const EMPTY = { stale: true, lastBackupAt: null, ageSeconds: null } as const;
const FIRST = { ...EMPTY, awaitingFirst: true } as const;
const UNREAD = { ...EMPTY, readErrorCode: "backup.destination_timed_out" } as const;
const FAILED = { lastBackupAt: BEFORE, uploadErrorCode: "backup.destination_timed_out" } as const;
const REFUSED = { ...FAILED, uploadErrorCode: "unknown", keyRefused: true } as const;
const CLOUD_ENDED = { ...LATE, readErrorCode: "backup.cloud_disconnected" } as const;
const ACTIVE = { activeRun: { kind: "manual", startedAt: LIVE } } as const;

function scheduled(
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
const notScheduled = (over: Partial<BackupStatusView> = {}) =>
  scheduled([], { enabled: false, revision: null, backupStatus: { configured: false }, ...over });
const switchedOff = () => notScheduled({ storedDisabled: true });
const unusable = () => notScheduled({ loadErrorCode: "backup.archive_settings_unreadable" });

const running = (over: Partial<Extract<StreamStatusView, { lagMs: number }>> = {}) => ({
  state: "streaming" as const,
  generation: "g",
  reason: null,
  stateSince: BEFORE,
  bucketProblem: null,
  lagMs: 0,
  lastConfirmedUploadAt: LIVE,
  ...over,
});
const stream = (status: StreamStatusView, configured = true): StreamSettingsView => ({
  isPrimary: true,
  configured,
  bucket: null,
  status,
  recoveryKeySet: true,
  keyFingerprint: null,
  revision: null,
});
const noStream = () => stream({ state: "off" }, false);
const waitingForFirstStart = () =>
  stream({ state: "off", reason: "first_start_pending", stateSince: NIGHT });
const stoppedStream = (reason: string, more: { toSpare?: true } = {}) =>
  stream({ state: "off", reason, stateSince: NIGHT, lastConfirmedUploadAt: BEFORE, ...more });

const pack = (over: Partial<RecoveryPackStatus> = {}): RecoveryPackStatus => ({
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
const OUT_OF_DATE = { copiesChanged: true } as const;
const NO_PACK = { latest: null } as const;

const alert = (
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
const LOW_DISK = alert("backup.run_stopped", {
  errorCode: "backup.staging_space_low",
  spaceLow: true,
  neededBytes: 3_400_000_000,
  availableBytes: 1_200_000_000,
});
const SEALED = alert("backup.sealed_state_failed", { errorCode: "storage.disk_full" });

type Given = Partial<Omit<BackupAnswers, "alerts">> & { alerts?: AlertView[] };
const answers = ({ alerts = [], ...given }: Given = {}): BackupAnswers => ({
  status: scheduled([place("bucket"), place("primary")]),
  stream: stream(running()),
  pack: pack(),
  alerts: { visible: true, alerts },
  demo: false,
  ...given,
});
const front = (given: Given = {}): BackupFront => backupFaults(answers(given))!;
const line = ({ line, tone, button }: BackupFront) => [tone, line, button?.action ?? null];
const placeOf = (found: BackupFront, id: string) =>
  found.scheduled?.places.find((candidate) => candidate.id === id);

const OFF_BOX = "off-box storage";
const bad = (over: Partial<BackupDestinationStatus>) => ({
  status: scheduled([place("bucket", over), place("primary")]),
});
const stopped = (reason = "start_failed") => ({
  stream: stoppedStream(reason),
  alerts: [alert("backup.stream_stopped", { reason })],
});

describe("the first line and its button", () => {
  it.each<[string, Given, string, string, string | null]>([
    ["all-good", {}, "success", "Backups up to date", null],
    ["scheduled-off", { status: switchedOff() }, "success", "Backups up to date", null],
    [
      "continuous-starting",
      { stream: stream(running({ state: "opening" })) },
      "success",
      "Backups up to date",
      null,
    ],
    [
      "cloud-connected",
      { status: scheduled([place("cloud")]), stream: noStream() },
      "success",
      "Backups up to date",
      null,
    ],
    [
      "spare-paired",
      { stream: stream({ ...running(), toSpare: true }, false) },
      "success",
      "Backups up to date",
      null,
    ],
    [
      "demo",
      { status: scheduled([place("primary")]), stream: noStream(), demo: true },
      "success",
      "Backups up to date",
      null,
    ],
    [
      "pack-keep",
      { pack: pack({ keep: { keyName: "ELM", replacedAt: BEFORE } }) },
      "success",
      "Backups up to date",
      null,
    ],
    [
      "running",
      { status: scheduled([place("bucket")], ACTIVE) },
      "success",
      "Backups up to date",
      null,
    ],
    [
      "never-set-up",
      { status: notScheduled(), stream: noStream(), pack: pack(NO_PACK) },
      "warning",
      "No backup yet",
      "turn_on",
    ],
    [
      "running-first",
      { status: scheduled([place("primary", FIRST)], ACTIVE), stream: noStream() },
      "warning",
      "No backup yet",
      null,
    ],
    ["off", { status: switchedOff(), stream: noStream() }, "warning", "Backups off", "turn_on"],
    [
      "only-on-box",
      { status: scheduled([place("primary")]), stream: noStream() },
      "warning",
      "Backups only on this box",
      null,
    ],
    ["failed", bad(FAILED), "warning", `The last backup to ${OFF_BOX} failed`, "run_now"],
    [
      "running-after-failure",
      { status: scheduled([place("bucket", FAILED)], ACTIVE) },
      "warning",
      `The last backup to ${OFF_BOX} failed`,
      "run_now",
    ],
    [
      "key-refused",
      bad(REFUSED),
      "warning",
      `The last backup to ${OFF_BOX} failed`,
      "change_destination",
    ],
    ["overdue", bad(LATE), "danger", `Backups to ${OFF_BOX} are overdue`, "run_now"],
    [
      "overdue, its key refused",
      bad({ ...REFUSED, ...LATE }),
      "danger",
      `Backups to ${OFF_BOX} are overdue`,
      "change_destination",
    ],
    ["not-checked", bad(UNREAD), "danger", `Backups to ${OFF_BOX} could not be checked`, "run_now"],
    ["new-storage", bad(FIRST), "warning", `No backup to ${OFF_BOX} yet`, "run_now"],
    [
      "storage still empty after the first planned backup",
      bad(EMPTY),
      "danger",
      `No backup to ${OFF_BOX} yet`,
      "run_now",
    ],
    ["disk-low", { alerts: [LOW_DISK] }, "danger", "Backup not made", "open_box_status"],
    [
      "a backup stopped for another reason",
      { alerts: [alert("backup.run_stopped", { errorCode: "recovery.state_incomplete" })] },
      "danger",
      "The last backup stopped before reaching any destination, so no new copy was saved",
      "run_now",
    ],
    ["continuous-stopped", stopped(), "danger", "The continuous copy is stopped", "restart_copy"],
    [
      "continuous-stopped, which cannot be started again",
      stopped("no_membership"),
      "danger",
      "The continuous copy is stopped",
      null,
    ],
    [
      "continuous-paused",
      { alerts: [alert("backup.stream_paused")] },
      "danger",
      "The continuous copy is paused",
      null,
    ],
    [
      "continuous-behind",
      { alerts: [alert("backup.stream_behind", { minutes: 22 })] },
      "danger",
      "The continuous copy is 22 minutes behind",
      null,
    ],
    [
      "location-refused",
      { alerts: [alert("backup.stream_bucket_unusable")] },
      "danger",
      "Your backup location is refusing this box",
      "change_location",
    ],
    [
      "copy settings unusable",
      { alerts: [alert("backup.stream_settings_unusable", { reason: "folder_in_use" })] },
      "danger",
      "The continuous copy has not started because this folder in your backup location holds a copy Waitron cannot use",
      "change_location",
    ],
    [
      "copy refused",
      { alerts: [alert("backup.stream_refused", { reason: "pointer_changed" })] },
      "danger",
      "The continuous copy was refused",
      null,
    ],
    [
      "copy needs a new backup key",
      {
        stream: stoppedStream("numbered_key_required"),
        alerts: [
          alert("backup.stream_stopped", {
            reason: "numbered_key_required",
            numberedKeyRequired: true,
          }),
        ],
      },
      "danger",
      "The continuous copy needs a new backup key",
      "open_keys",
    ],
    [
      "settings-unusable",
      { status: unusable() },
      "danger",
      "Scheduled backups are off because their saved settings could not be used",
      "turn_on",
    ],
    [
      "alert-no-row",
      { alerts: [SEALED] },
      "danger",
      "The box could not update the locked copy of its own keys and settings that it keeps with your data",
      "open_alerts",
    ],
    [
      "an alert this page has no words for",
      { alerts: [alert("alert.source_unavailable")] },
      "danger",
      "One of Waitron's checks could not run. It will try again in a minute",
      "open_alerts",
    ],
    [
      "old copies kept",
      { alerts: [alert("backup.stream_retention_blocked", {}, { severity: "warning" })] },
      "warning",
      "Your backup location is not being tidied",
      "open_alerts",
    ],
    [
      "old copies kept on the spare",
      {
        alerts: [
          alert("backup.stream_retention_blocked", { toSpare: true }, { severity: "warning" }),
        ],
      },
      "warning",
      "Old copies on the spare box are not being tidied because their marker could not be found",
      "open_alerts",
    ],
    [
      "a failed first start",
      { alerts: [alert("restore.first_start_failed", {}, { severity: "warning" })] },
      "warning",
      "This box could not finish setting itself up after the restore",
      "open_alerts",
    ],
    ["pack-never", { pack: pack(NO_PACK) }, "warning", "Recovery pack not made yet", "print_pack"],
    ["pack-old", { pack: pack(OUT_OF_DATE) }, "warning", "Recovery pack out of date", "print_pack"],
    [
      "no-master-key",
      { pack: pack({ masterKey: null, backupKey: null }) },
      "warning",
      "No master key",
      "make_master_key",
    ],
    [
      "backups on the old master key",
      {
        pack: pack({
          backupKey: { number: 1, fingerprint: "f", changedAt: null, fromCurrentMasterKey: false },
        }),
      },
      "warning",
      "Backups still use a backup key from the old master key",
      "open_keys",
    ],
    [
      "new key not loaded",
      { pack: pack({ backupsUseOlderKey: true }) },
      "warning",
      "The box's backups still use the backup key from before the last change, because the box could not load the new settings",
      "open_keys",
    ],
    [
      "cloud-disconnected",
      { status: scheduled([place("cloud", CLOUD_ENDED), place("primary")]) },
      "danger",
      "This box is no longer connected to Waitron Cloud",
      "connect_cloud",
    ],
    [
      "not-main-box",
      { status: notScheduled({ isPrimary: false }), stream: noStream(), alerts: [SEALED] },
      "muted",
      "The main box makes the backups",
      null,
    ],
  ])("%s", (_name, given, tone, words, action) => {
    expect(line(front(given))).toEqual([tone, words, action]);
  });

  it("fills every button that mends the fault, and outlines the ones that open a page", () => {
    const filled = (given: Given) => front(given).button?.filled;
    expect([bad(LATE), stopped(), { pack: pack(NO_PACK) }].map(filled)).toEqual([true, true, true]);
    expect(
      [
        { alerts: [LOW_DISK] },
        { alerts: [SEALED] },
        { pack: pack({ backupsUseOlderKey: true }) },
      ].map(filled),
    ).toEqual([false, false, false]);
  });

  it("no backup yet turns red, in the same words, once the first planned one has passed", () => {
    const given = (over: Partial<BackupDestinationStatus>) => ({
      status: scheduled([place("primary", over)]),
      stream: noStream(),
    });
    expect(line(front(given(FIRST)))).toEqual(["warning", "No backup yet", "run_now"]);
    expect(line(front(given(EMPTY)))).toEqual(["danger", "No backup yet", "run_now"]);
    expect(line(front(bad(FIRST)))[1]).toBe(line(front(bad(EMPTY)))[1]);
  });

  it("is not green while the only copy is a continuous one that has stored nothing", () => {
    for (const state of ["opening", "streaming"] as const) {
      const found = front({
        status: switchedOff(),
        stream: stream(running({ state, lastConfirmedUploadAt: null })),
      });
      expect(line(found)).toEqual(["warning", "No backup yet", null]);
    }
  });

  it("offers Back up now once the settings were saved after a refused key", () => {
    const found = front(bad({ ...REFUSED, uploadErrorCode: null }));
    expect(found.button?.action).toBe("run_now");
    expect(placeOf(found, "bucket")).toMatchObject({
      badge: "failed",
      reason: "The storage refused the access key.",
    });
  });
});

describe("which fault the first line names", () => {
  // README's order, each fault raised with the one after it.
  const status = (...over: [string, Partial<BackupDestinationStatus>][]) => ({
    status: scheduled(over.map(([id, changes]) => place(id, changes))),
  });
  const both = (one: Given, two: Given): Given => ({
    ...one,
    ...two,
    alerts: [...(two.alerts ?? []), ...(one.alerts ?? [])],
  });
  const PAUSED = { alerts: [alert("backup.stream_paused")] };
  const BEHIND = { alerts: [alert("backup.stream_behind", { minutes: 22 })] };
  const LOCATION = { alerts: [alert("backup.stream_bucket_unusable")] };
  const KEPT = {
    alerts: [alert("backup.stream_retention_blocked", {}, { severity: "warning" })],
  };
  const ONLY_HERE = { status: scheduled([place("primary")]), stream: noStream() };
  const NO_KEY = { pack: pack({ masterKey: null, backupsUseOlderKey: true }) };
  const OLDER_KEY = { pack: pack({ backupsUseOlderKey: true, ...OUT_OF_DATE }) };

  it.each<[string, Given, string]>([
    ["stopped before its location", both(stopped(), LOCATION), "The continuous copy is stopped"],
    [
      "location before Cloud",
      both(LOCATION, status(["cloud", CLOUD_ENDED])),
      "Your backup location is refusing this box",
    ],
    [
      "copy stopped before unusable settings",
      both(stopped(), { status: unusable() }),
      "The continuous copy is stopped",
    ],
    [
      "Cloud before a backup not made",
      both(status(["cloud", CLOUD_ENDED]), { alerts: [LOW_DISK] }),
      "This box is no longer connected to Waitron Cloud",
    ],
    [
      "unusable settings before paused",
      both({ status: unusable() }, PAUSED),
      "Scheduled backups are off because their saved settings could not be used",
    ],
    ["not made before overdue", both({ alerts: [LOW_DISK] }, bad(LATE)), "Backup not made"],
    ["overdue before paused", both(bad(LATE), PAUSED), `Backups to ${OFF_BOX} are overdue`],
    ["paused before behind", both(PAUSED, BEHIND), "The continuous copy is paused"],
    [
      "behind before not checked",
      both(BEHIND, bad(UNREAD)),
      "The continuous copy is 22 minutes behind",
    ],
    [
      "not checked before any other alert",
      both(bad(UNREAD), { alerts: [SEALED] }),
      `Backups to ${OFF_BOX} could not be checked`,
    ],
    [
      "any red before the first amber",
      both({ alerts: [SEALED] }, { status: switchedOff(), stream: noStream() }),
      "The box could not update the locked copy of its own keys and settings that it keeps with your data",
    ],
    [
      "none yet before failed",
      status(["bucket", FIRST], ["primary", FAILED]),
      `No backup to ${OFF_BOX} yet`,
    ],
    [
      "failed before only on this box",
      { ...ONLY_HERE, status: scheduled([place("primary", FAILED)]) },
      "The last backup to the folder on this box failed",
    ],
    ["only on this box before no master key", both(ONLY_HERE, NO_KEY), "Backups only on this box"],
    ["no master key before the older key", NO_KEY, "No master key"],
    [
      "the older key before the pack",
      OLDER_KEY,
      "The box's backups still use the backup key from before the last change, because the box could not load the new settings",
    ],
    [
      "the pack before kept copies",
      both({ pack: pack(NO_PACK) }, KEPT),
      "Recovery pack not made yet",
    ],
  ])("%s", (_name, given, words) => {
    expect(front(given).line).toBe(words);
  });

  it("names the red fault when an amber one is there too", () => {
    const found = front(status(["bucket", FAILED], ["primary", LATE]));
    expect(line(found)).toEqual([
      "danger",
      "Backups to the folder on this box are overdue",
      "run_now",
    ]);
    expect(placeOf(found, "bucket")?.badge).toBe("failed");
  });

  it("every faulty row keeps its badge, whatever the first line says", () => {
    const found = front({
      ...both(stopped(), status(["bucket", FAILED], ["cloud", UNREAD], ["primary", LATE])),
      pack: pack(OUT_OF_DATE),
    });
    expect(found.line).toBe("The continuous copy is stopped");
    expect(found.continuous?.badge).toBe("stopped");
    expect(found.scheduled?.places.map(({ id, badge }) => [id, badge])).toEqual([
      ["bucket", "failed"],
      ["cloud", "unchecked"],
      ["primary", "overdue"],
    ]);
    expect(found.pack.badge).toBe("out_of_date");
  });
});

describe("what it does not say", () => {
  it.each(["status", "stream", "pack", "alerts"] as const)(
    "says nothing until %s has answered",
    (read) => {
      expect(backupFaults(answers())).toBeDefined();
      expect(backupFaults({ ...answers(), [read]: undefined })).toBeUndefined();
      expect(backupFaults({ ...answers({ alerts: [SEALED] }), [read]: undefined })).toBeUndefined();
    },
  );

  it("is not green while the pack could not be read", () => {
    expect(backupFaults({ ...answers(), pack: undefined })).toBeUndefined();
  });

  it("says nothing when the alerts were withheld", () => {
    expect(backupFaults({ ...answers(), alerts: { visible: false, alerts: [] } })).toBeUndefined();
  });

  it("takes no scheduled-backup fault from the bell", () => {
    const alerts = [
      alert("backup.destination_overdue", { destination: "bucket" }),
      alert("backup.destination_failed", { destination: "bucket" }, { severity: "warning" }),
      alert("backup.disabled", {}, { severity: "warning" }),
      alert("backup.archive_settings_unusable"),
    ];
    expect(line(front({ alerts }))).toEqual(["success", "Backups up to date", null]);
  });

  it("leaves a handled event out, and an alert about something else", () => {
    const alerts = [
      alert("backup.archives_deleted", { count: 2, date: "2026-12-20" }, { kind: "event" }),
      alert("storage.disk_full", {}, { area: "box" }),
    ];
    expect(front({ alerts }).tone).toBe("success");
  });

  it("Demo is not amber for a folder on the box", () => {
    const found = front({
      status: scheduled([place("primary")]),
      stream: noStream(),
      demo: true,
    });
    expect(found).toMatchObject({ tone: "success", scheduled: { time: NIGHT, places: [] } });
    expect(found.continuous).toBeUndefined();
  });

  it("gives a box that is not the main one its line alone", () => {
    const found = front({ status: notScheduled({ isPrimary: false }) });
    expect(found.continuous).toBeUndefined();
    expect(found.scheduled).toBeUndefined();
  });
});

describe("the scheduled backup's row", () => {
  it("gives a place both overdue and failed one badge, with the failure's reason", () => {
    expect(placeOf(front(bad({ ...FAILED, ...LATE })), "bucket")).toEqual({
      id: "bucket",
      time: BEFORE,
      word: null,
      badge: "overdue",
      reason: "The storage did not answer in time.",
      oldBackups: null,
    });
  });

  it.each<[string, Partial<BackupDestinationStatus>, object]>([
    ["failed", FAILED, { badge: "failed", reason: "The storage did not answer in time." }],
    ["refused", REFUSED, { badge: "failed", reason: "The storage refused the access key." }],
    [
      "failed with no known cause",
      { uploadErrorCode: "unknown" },
      { badge: "failed", reason: null },
    ],
    ["overdue", LATE, { badge: "overdue", reason: null, time: BEFORE }],
    ["awaiting its first", FIRST, { badge: null, time: null, word: "not_yet" }],
    ["still empty", EMPTY, { badge: "overdue", time: null, word: "not_yet" }],
    [
      "unread",
      UNREAD,
      { badge: "unchecked", reason: "The storage did not answer in time.", time: null, word: null },
    ],
    [
      "unread for a cause the box can word",
      { ...EMPTY, readErrorCode: "cloud.unavailable" },
      { badge: "unchecked", reason: "Waitron could not reach Cloud or verify its reply." },
    ],
  ])("a place %s", (_name, over, expected) => {
    expect(placeOf(front(bad(over)), "bucket")).toMatchObject(expected);
  });

  it("a disconnected Cloud keeps its last time under one badge", () => {
    const found = front({
      status: scheduled([
        place("cloud", { ...CLOUD_ENDED, uploadErrorCode: "cloud.unavailable" }),
        place("primary"),
      ]),
    });
    expect(placeOf(found, "cloud")).toMatchObject({
      badge: "not_connected",
      reason: null,
      time: BEFORE,
    });
  });

  it("a Cloud gone live on another box offers Change destination, not Connect again", () => {
    const elsewhere = [place("cloud", { ...CLOUD_ENDED, cloudElsewhere: true })];
    expect(front({ status: scheduled(elsewhere) }).button?.action).toBe("change_destination");
    const ended = [place("cloud", CLOUD_ENDED)];
    expect(front({ status: scheduled(ended), demo: true }).button?.action).toBe(
      "change_destination",
    );
  });

  it("shows the oldest place's time", () => {
    const found = front({
      status: scheduled([place("bucket"), place("primary", { lastBackupAt: BEFORE })]),
    });
    expect(found.scheduled).toEqual({
      time: BEFORE,
      word: null,
      badge: null,
      reason: null,
      places: [],
    });
  });

  it("lists off-box storage, then Waitron Cloud, then the box's folder", () => {
    const found = front({
      status: scheduled([place("primary"), place("cloud"), place("bucket", FAILED)]),
    });
    expect(found.scheduled?.places.map(({ id }) => id)).toEqual(["bucket", "cloud", "primary"]);
    expect(found.scheduled?.time).toBeNull();
  });

  it("names the missing off-box storage when every copy is on this box", () => {
    const found = front({ status: scheduled([place("primary")]), stream: noStream() });
    expect(found.scheduled?.places).toMatchObject([
      { id: "bucket", word: "not_configured", time: null, badge: null },
      { id: "primary", time: NIGHT },
    ]);
  });

  it("says old backups were not deleted, without changing the first line", () => {
    const found = front(bad({ pruneErrorCode: "backup.destination_timed_out" }));
    expect(found.tone).toBe("success");
    expect(placeOf(found, "bucket")).toMatchObject({
      badge: null,
      oldBackups: "Old backups here could not be removed. The storage did not answer in time.",
    });
    expect(placeOf(front(bad({ pruneErrorCode: "unknown" })), "bucket")?.oldBackups).toBe(
      "Old backups here could not be removed.",
    );
  });

  it("a backup not made keeps the last good time, under Failed with the sizes", () => {
    expect(front({ alerts: [LOW_DISK] }).scheduled).toMatchObject({
      time: NIGHT,
      badge: "failed",
      reason: "It needs 3.4 GB free and the disk has 1.2 GB.",
      places: [],
    });
  });

  it("is off, not configured or not yet", () => {
    const word = (given: Given) => front(given).scheduled?.word;
    expect(word({ status: switchedOff() })).toBe("off");
    expect(word({ status: unusable() })).toBe("off");
    expect(word({ status: notScheduled() })).toBe("not_configured");
    expect(word({ status: scheduled([place("primary", FIRST)], ACTIVE) })).toBe("not_yet");
  });

  it("says when the backup running now began", () => {
    expect(front({ status: scheduled([place("bucket")], ACTIVE) }).runningSince).toBe(LIVE);
    expect(front().runningSince).toBeNull();
  });
});

describe("the continuous copy's row", () => {
  const row = (given: Given) => front(given).continuous;

  it("shows the last confirmed copy, or why there is none", () => {
    expect(row({})).toEqual({
      toSpare: false,
      time: LIVE,
      word: null,
      badge: null,
      reason: null,
    });
    expect(row({ stream: noStream() })).toMatchObject({ time: null, word: "not_configured" });
    expect(row({ stream: stream({ state: "off" }) })).toMatchObject({ word: "off" });
    expect(row({ stream: stream(running({ state: "opening" })) })).toMatchObject({
      time: null,
      word: "starting",
    });
    expect(row({ stream: stream(running({ lastConfirmedUploadAt: null })) })).toMatchObject({
      time: null,
      word: "not_yet",
    });
  });

  it("a copy waiting for a restore's first start is starting, and with scheduled backups off the backups are off", () => {
    const waiting = { stream: waitingForFirstStart() };
    expect(front(waiting)).toMatchObject({ tone: "success", continuous: { word: "starting" } });
    for (const status of [switchedOff(), notScheduled()])
      expect(line(front({ ...waiting, status }))).toEqual(["warning", "Backups off", "turn_on"]);
  });

  it("a stopped copy keeps its last time and says why", () => {
    expect(row(stopped())).toEqual({
      toSpare: false,
      time: BEFORE,
      word: null,
      badge: "stopped",
      reason: "New changes are not reaching it. The box could not start the copy.",
    });
    expect(
      row({
        stream: stream({ state: "off", reason: "start_failed", stateSince: NIGHT }),
        alerts: [alert("backup.stream_stopped", { reason: "start_failed" })],
      })?.time,
    ).toBeNull();
  });

  it.each<[string, Record<string, unknown>, string, string | null]>([
    [
      "backup.stream_paused",
      {},
      "paused",
      "Your backup location could not be reached for so long that the box stopped copying to protect its disk.",
    ],
    [
      "backup.stream_behind",
      { minutes: 22 },
      "behind",
      "Your most recent sales are not in it yet.",
    ],
    [
      "backup.stream_bucket_unusable",
      {},
      "failed",
      "Its access key may no longer work, or it may no longer support the check Waitron uses to stop two boxes overwriting each other's copy.",
    ],
    ["backup.stream_settings_unusable", { reason: "config_unsafe" }, "stopped", null],
    [
      "backup.stream_refused",
      { reason: "pointer_changed" },
      "failed",
      "Another box may be writing this venue's copy to the same backup location.",
    ],
    [
      "backup.stream_refused",
      { reason: "pointer_newer_term" },
      "failed",
      "The destination shows that another box may have taken over the copy. Restarting this box will not resume it.",
    ],
    [
      "backup.stream_stopped",
      { reason: "numbered_key_required", numberedKeyRequired: true },
      "stopped",
      null,
    ],
  ])("%s %o", (code, params, badge, reason) => {
    expect(row({ alerts: [alert(code, params)] })).toMatchObject({ badge, reason });
  });

  it.each<[string, Record<string, unknown>, string, string, string | null, string | null]>([
    [
      "backup.stream_stopped",
      { reason: "start_failed" },
      "The copy to the spare box is not running, so new changes are not reaching the spare box",
      "stopped",
      "The box could not start the copy.",
      "restart_copy",
    ],
    [
      "backup.stream_paused",
      {},
      "The copy to the spare box is paused",
      "paused",
      "This box could not reach the spare for so long that it stopped copying to protect its disk.",
      null,
    ],
    [
      "backup.stream_behind",
      { seconds: 90, phase: "apply" },
      "The copy on the spare box is 90 seconds behind while received changes wait to be applied",
      "behind",
      null,
      null,
    ],
    [
      "backup.stream_refused",
      { reason: "pointer_changed" },
      "The copy to the spare box was refused",
      "failed",
      "Another box may be writing the copy to the spare. If this box restarts, it can take over the copy from the other box.",
      null,
    ],
    [
      "backup.stream_settings_unusable",
      { reason: "config_unsafe" },
      "The copy to the spare box has not started because this box's own configuration could not be used safely",
      "stopped",
      "This is a fault in Waitron or this box's installation, and restarting the box does not change it.",
      null,
    ],
    [
      "backup.stream_bucket_unusable",
      {},
      "The spare box is not receiving the restaurant's data",
      "failed",
      "This box cannot reach it, or the spare is refusing this box.",
      null,
    ],
  ])(
    "to a spare box, %s offers no Change location",
    (code, params, words, badge, reason, action) => {
      const found = front({
        stream: stoppedStream("start_failed", { toSpare: true }),
        alerts: [alert(code, { ...params, toSpare: true })],
      });
      expect(line(found)).toEqual(["danger", words, action]);
      expect(found.continuous).toMatchObject({ toSpare: true, badge, reason });
    },
  );
});

describe("the recovery pack's row", () => {
  const NONE = "It does not say where your copies are now.";
  const CLOUD = "It has no Waitron Cloud QR code.";
  it.each<[string, Partial<RecoveryPackStatus>, object]>([
    ["up to date", {}, { madeAt: "2026-12-20T10:00:00.000Z", badge: null, reason: null }],
    ["never made", NO_PACK, { madeAt: null, badge: null, reason: null }],
    ["naming old places", OUT_OF_DATE, { badge: "out_of_date", reason: NONE }],
    ["without Cloud's code", { cloudMissing: true }, { badge: "out_of_date", reason: CLOUD }],
    [
      "both",
      { cloudMissing: true, copiesChanged: true },
      { badge: "out_of_date", reason: `${NONE} ${CLOUD}` },
    ],
    [
      "with places the box cannot read",
      { copiesChanged: null },
      { badge: null, reason: "The box cannot read where your copies are now." },
    ],
    [
      "with an earlier key to keep",
      { keep: { keyName: "ELM", replacedAt: BEFORE } },
      { badge: null, keepBefore: BEFORE },
    ],
  ])("%s", (_name, over, expected) => {
    expect(front({ pack: pack(over) }).pack).toMatchObject(expected);
  });

  it("asks for no print when the box cannot read where the copies are", () => {
    expect(front({ pack: pack({ copiesChanged: null }) }).tone).toBe("success");
  });
});

describe("in all five languages", () => {
  // `rows` false: the bell's sentence has no second half, so the row shows its badge alone.
  const ALWAYS = (): boolean => true;
  const NEVER = (): boolean => false;
  const NOT_GALICIAN = (language: string): boolean => language !== "gl-ES";
  it.each<{ code: string; params: Record<string, unknown>; rows: (language: string) => boolean }>([
    { code: "backup.stream_stopped", params: { reason: "start_failed" }, rows: ALWAYS },
    {
      code: "backup.stream_stopped",
      params: { reason: "supervisor_failed", toSpare: true },
      rows: ALWAYS,
    },
    { code: "backup.stream_paused", params: {}, rows: ALWAYS },
    { code: "backup.stream_paused", params: { toSpare: true }, rows: ALWAYS },
    { code: "backup.stream_behind", params: { minutes: 22 }, rows: NOT_GALICIAN },
    {
      code: "backup.stream_behind",
      params: { seconds: 90, phase: "upload", toSpare: true },
      rows: NEVER,
    },
    { code: "backup.stream_bucket_unusable", params: {}, rows: ALWAYS },
    { code: "backup.stream_bucket_unusable", params: { toSpare: true }, rows: NOT_GALICIAN },
    { code: "backup.stream_refused", params: { reason: "pointer_changed" }, rows: ALWAYS },
    { code: "backup.stream_refused", params: { reason: "pointer_newer_term" }, rows: ALWAYS },
    {
      code: "backup.stream_refused",
      params: { reason: "pointer_changed", toSpare: true },
      rows: ALWAYS,
    },
    { code: "backup.stream_settings_unusable", params: { reason: "folder_in_use" }, rows: NEVER },
    { code: "backup.stream_settings_unusable", params: { toSpare: true }, rows: ALWAYS },
    { code: "backup.run_stopped", params: LOW_DISK.params, rows: ALWAYS },
    {
      code: "backup.run_stopped",
      params: { errorCode: "recovery.state_incomplete" },
      rows: ALWAYS,
    },
    { code: "backup.sealed_state_failed", params: SEALED.params, rows: NEVER },
    { code: "backup.stream_retention_blocked", params: {}, rows: NEVER },
    { code: "backup.stream_retention_blocked", params: { toSpare: true }, rows: NEVER },
    { code: "restore.first_start_failed", params: {}, rows: NEVER },
  ])("says $code $params in the bell's own words", ({ code, params, rows }) => {
    for (const language of LANGUAGES) {
      setLocale(language);
      const bell = alertMessage(code, params, language);
      const found = front({ alerts: [alert(code, params)] });
      const reason = code.startsWith("backup.run")
        ? found.scheduled?.reason
        : found.continuous?.reason;
      expect(bell.startsWith(found.line), `${language}: ${found.line}`).toBe(true);
      expect(found.line, language).not.toMatch(/[.:]$/);
      expect(reason != null, `${language}: ${reason}`).toBe(rows(language));
      const said = bell.toLowerCase();
      for (const sentence of reason?.split(/(?<=\.) /) ?? [])
        expect(said, language).toContain(sentence.toLowerCase());
    }
  });

  it.each<[string, Partial<BackupDestinationStatus>, Record<string, unknown>]>([
    ["backup.destination_overdue", LATE, {}],
    ["backup.destination_overdue", UNREAD, { unchecked: true }],
    ["backup.destination_overdue", EMPTY, { noneYet: true }],
    ["backup.destination_failed", FAILED, {}],
  ])("names the place as %s does: %o", (code, over, params) => {
    for (const language of LANGUAGES) {
      setLocale(language);
      expect(`${front(bad(over)).line}.`).toBe(
        alertMessage(code, { destination: "bucket", ...params }, language),
      );
    }
  });

  it("names an ended Cloud and unusable settings as the bell does", () => {
    for (const language of LANGUAGES) {
      setLocale(language);
      expect(`${front({ status: scheduled([place("cloud", CLOUD_ENDED)]) }).line}.`).toBe(
        alertMessage("backup.destination_overdue", { cloudEnded: true }, language),
      );
      expect(
        alertMessage("backup.archive_settings_unusable", {}, language).startsWith(
          `${front({ status: unusable() }).line}. `,
        ),
      ).toBe(true);
    }
  });
});
