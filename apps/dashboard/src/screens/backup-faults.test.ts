import { afterEach, describe, expect, it } from "vitest";
import type { BackupDestinationStatus, RecoveryPackStatus } from "../api/backup-api.js";
import { alertMessage } from "../i18n/alerts.js";
import { setLocale } from "../i18n/t.js";
import {
  ACTIVE,
  BEFORE,
  CLOUD_ENDED,
  EMPTY,
  FAILED,
  FIRST,
  LATE,
  LIVE,
  NIGHT,
  REFUSED,
  STATES,
  UNREAD,
  alert,
  answers,
  bad,
  noStream,
  notScheduled,
  pack,
  place,
  running,
  scheduled,
  stopped,
  stoppedStream,
  stream,
  switchedOff,
  unusable,
  type Given,
  type State,
} from "../testing/backup-answers-fixture.js";
import { backupFaults, type BackupFront } from "./backup-faults.js";

const LANGUAGES = ["en-GB", "es-ES", "ca-ES", "ca-ES-valencia", "gl-ES"];
afterEach(() => setLocale("en-GB"));

const front = (given: Given = {}): BackupFront => backupFaults(answers(given))!;
const line = ({ line, tone, button }: BackupFront) => [tone, line, button?.action ?? null];
const placeOf = (found: BackupFront, id: string) =>
  found.scheduled?.places.find((candidate) => candidate.id === id);
const OFF_BOX = "off-box storage";

describe("the first line and its button", () => {
  const GOOD = ["success", "Backups up to date", null] as const;
  it.each<[State, string, string, string | null]>([
    ["all-good", ...GOOD],
    ["scheduled-off", ...GOOD],
    ["continuous-starting", ...GOOD],
    ["cloud-connected", ...GOOD],
    ["spare-paired", ...GOOD],
    ["pack-keep", ...GOOD],
    ["running", ...GOOD],
    ["never-set-up", "warning", "No backup yet", "turn_on"],
    ["running-first", "warning", "No backup yet", null],
    ["off", "warning", "Backups off", "turn_on"],
    ["only-on-box", "warning", "Backups only on this box", null],
    ["failed", "warning", `The last backup to ${OFF_BOX} failed`, "run_now"],
    ["running-after-failure", "warning", `The last backup to ${OFF_BOX} failed`, "run_now"],
    ["key-refused", "warning", `The last backup to ${OFF_BOX} failed`, "change_destination"],
    ["overdue", "danger", `Backups to ${OFF_BOX} are overdue`, "run_now"],
    [
      "overdue, its key refused",
      "danger",
      `Backups to ${OFF_BOX} are overdue`,
      "change_destination",
    ],
    ["not-checked", "danger", `Backups to ${OFF_BOX} could not be checked`, "run_now"],
    ["new-storage", "warning", `No backup to ${OFF_BOX} yet`, "run_now"],
    ["disk-low", "danger", "Backup not made", "open_box_status"],
    [
      "a backup stopped for another reason",
      "danger",
      "The last backup stopped before reaching any destination, so no new copy was saved",
      "run_now",
    ],
    ["continuous-stopped", "danger", "The continuous copy is stopped", "restart_copy"],
    [
      "a stopped copy that cannot be started again",
      "danger",
      "The continuous copy is stopped",
      null,
    ],
    ["continuous-paused", "danger", "The continuous copy is paused", null],
    ["continuous-behind", "danger", "The continuous copy is 22 minutes behind", null],
    ["location-refused", "danger", "Your backup location is refusing this box", "change_location"],
    [
      "copy settings unusable",
      "danger",
      "The continuous copy has not started because this folder in your backup location holds a copy Waitron cannot use",
      "change_location",
    ],
    ["copy refused", "danger", "The continuous copy was refused", null],
    [
      "copy needs a new backup key",
      "danger",
      "The continuous copy needs a new backup key",
      "open_keys",
    ],
    [
      "settings-unusable",
      "danger",
      "Scheduled backups are off because their saved settings could not be used",
      "turn_on",
    ],
    [
      "alert-no-row",
      "danger",
      "The box could not update the locked copy of its own keys and settings that it keeps with your data",
      "open_alerts",
    ],
    [
      "an alert this page has no words for",
      "danger",
      "One of Waitron's checks could not run. It will try again in a minute",
      "open_alerts",
    ],
    ["old copies kept", "warning", "Your backup location is not being tidied", "open_alerts"],
    [
      "old copies kept on the spare",
      "warning",
      "Old copies on the spare box are not being tidied because their marker could not be found",
      "open_alerts",
    ],
    [
      "a failed first start",
      "warning",
      "This box could not finish setting itself up after the restore",
      "open_alerts",
    ],
    ["pack-never", "warning", "Recovery pack not made yet", "print_pack"],
    ["pack-old", "warning", "Recovery pack out of date", "print_pack"],
    ["no-master-key", "warning", "No master key", "make_master_key"],
    [
      "backups on the old master key",
      "warning",
      "Backups still use a backup key from the old master key",
      "open_keys",
    ],
    [
      "new key not loaded",
      "warning",
      "The box's backups still use the backup key from before the last change, because the box could not load the new settings",
      "open_keys",
    ],
    [
      "cloud-disconnected",
      "danger",
      "This box is no longer connected to Waitron Cloud",
      "connect_cloud",
    ],
    ["not-main-box", "muted", "The main box makes the backups", null],
  ])("%s", (state, ...expected) => {
    expect(line(front(STATES[state]))).toEqual(expected);
  });

  it("no backup yet turns red, in the same words, once the first planned one has passed", () => {
    const only = (over: Partial<BackupDestinationStatus>) => ({
      status: scheduled([place("primary", over)]),
      stream: noStream(),
    });
    expect(line(front(only(FIRST)))).toEqual(["warning", "No backup yet", "run_now"]);
    expect(line(front(only(EMPTY)))).toEqual(["danger", "No backup yet", "run_now"]);
    expect(line(front(bad(EMPTY)))).toEqual(["danger", `No backup to ${OFF_BOX} yet`, "run_now"]);
  });

  it("is not green while the only copy is a continuous one that has stored nothing", () => {
    for (const state of ["opening", "streaming"] as const) {
      const status = running({ state, lastConfirmedUploadAt: null });
      expect(line(front({ status: switchedOff(), stream: stream(status) }))).toEqual([
        "warning",
        "No backup yet",
        null,
      ]);
    }
  });

  it("offers Back up now once the settings were saved after a refused key", () => {
    const found = front(bad({ ...REFUSED, uploadErrorCode: null }));
    expect(found.button?.action).toBe("run_now");
    expect(placeOf(found, "bucket")?.reason).toBe("The storage refused the access key.");
  });

  it("a Cloud gone live on another box offers Change destination, not Connect again", () => {
    const elsewhere = [place("cloud", { ...CLOUD_ENDED, cloudElsewhere: true })];
    expect(front({ status: scheduled(elsewhere) }).button?.action).toBe("change_destination");
    const inDemo = { status: scheduled([place("cloud", CLOUD_ENDED)]), demo: true };
    expect(front(inDemo).button?.action).toBe("change_destination");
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
  const PAUSED = STATES["continuous-paused"];
  const BEHIND = STATES["continuous-behind"];
  const LOCATION = STATES["location-refused"];
  const LOW_DISK = { alerts: STATES["disk-low"].alerts };
  const SEALED = STATES["alert-no-row"];
  const NO_KEY = { pack: pack({ masterKey: null, backupsUseOlderKey: true }) };
  const OLDER_KEY = { pack: pack({ backupsUseOlderKey: true, copiesChanged: true }) };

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
      both(status(["cloud", CLOUD_ENDED]), LOW_DISK),
      "This box is no longer connected to Waitron Cloud",
    ],
    [
      "unusable settings before paused",
      both({ status: unusable() }, PAUSED),
      "Scheduled backups are off because their saved settings could not be used",
    ],
    ["not made before overdue", both(LOW_DISK, bad(LATE)), "Backup not made"],
    ["overdue before paused", both(bad(LATE), PAUSED), `Backups to ${OFF_BOX} are overdue`],
    ["paused before behind", both(PAUSED, BEHIND), "The continuous copy is paused"],
    [
      "behind before not checked",
      both(BEHIND, bad(UNREAD)),
      "The continuous copy is 22 minutes behind",
    ],
    [
      "not checked before any other alert",
      both(bad(UNREAD), SEALED),
      `Backups to ${OFF_BOX} could not be checked`,
    ],
    [
      "any red before the first amber",
      both(SEALED, { status: switchedOff(), stream: noStream() }),
      "The box could not update the locked copy of its own keys and settings that it keeps with your data",
    ],
    [
      "none yet before failed",
      status(["bucket", FIRST], ["primary", FAILED]),
      `No backup to ${OFF_BOX} yet`,
    ],
    [
      "failed before only on this box",
      { ...STATES["only-on-box"], status: scheduled([place("primary", FAILED)]) },
      "The last backup to the folder on this box failed",
    ],
    [
      "only on this box before no master key",
      both(STATES["only-on-box"], NO_KEY),
      "Backups only on this box",
    ],
    ["no master key before the older key", NO_KEY, "No master key"],
    [
      "the older key before the pack",
      OLDER_KEY,
      "The box's backups still use the backup key from before the last change, because the box could not load the new settings",
    ],
    [
      "the pack before kept copies",
      both(STATES["pack-never"], STATES["old copies kept"]),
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
      pack: pack({ copiesChanged: true }),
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
  it("is not green while the pack could not be read, nor any other answer", () => {
    for (const read of ["status", "stream", "pack", "alerts"] as const)
      expect(backupFaults({ ...answers(), [read]: undefined }), read).toBeUndefined();
    expect(backupFaults({ ...answers(), alerts: { visible: false, alerts: [] } })).toBeUndefined();
  });

  it("takes no scheduled-backup fault from the bell", () => {
    const alerts = [
      "backup.destination_overdue",
      "backup.destination_failed",
      "backup.disabled",
      "backup.archive_settings_unusable",
    ].map((code) => alert(code, { destination: "bucket" }));
    expect(front({ alerts }).tone).toBe("success");
  });

  it("leaves a handled event out, and an alert about something else", () => {
    const alerts = [
      alert("backup.archives_deleted", { count: 2, date: "2026-12-20" }, { kind: "event" }),
      alert("storage.disk_full", {}, { area: "box" }),
    ];
    expect(front({ alerts }).tone).toBe("success");
  });

  it("Demo is not amber for a folder on the box", () => {
    const found = front(STATES.demo);
    expect(found).toMatchObject({ tone: "success", scheduled: { time: NIGHT, places: [] } });
    expect(found.continuous).toBeUndefined();
  });

  it("gives a box that is not the main one its line alone", () => {
    const found = front(STATES["not-main-box"]);
    expect(found.continuous).toBeUndefined();
    expect(found.scheduled).toBeUndefined();
  });

  it("offers no Download the box would refuse for its keys", () => {
    const refused = Object.entries(STATES).filter(([, given]) => !front(given).canDownload);
    expect(refused.map(([state]) => state)).toEqual([
      "copy needs a new backup key",
      "no-master-key",
      "backups on the old master key",
      "new key not loaded",
      "not-main-box",
    ]);
  });
});

describe("the scheduled backup's row", () => {
  const STORAGE_SLOW = "The storage did not answer in time.";
  it.each<[string, Partial<BackupDestinationStatus>, object]>([
    ["failed", FAILED, { badge: "failed", reason: STORAGE_SLOW, time: BEFORE }],
    ["refused", REFUSED, { badge: "failed", reason: "The storage refused the access key." }],
    [
      "failed with no known cause",
      { uploadErrorCode: "unknown" },
      { badge: "failed", reason: null },
    ],
    ["overdue", LATE, { badge: "overdue", reason: null, time: BEFORE }],
    ["awaiting its first", FIRST, { badge: null, time: null, word: "not_yet" }],
    ["still empty", EMPTY, { badge: "overdue", time: null, word: "not_yet" }],
    ["unread", UNREAD, { badge: "unchecked", reason: STORAGE_SLOW, time: null, word: null }],
    [
      "with old backups not deleted",
      { pruneErrorCode: "backup.destination_timed_out" },
      { badge: null, oldBackups: `Old backups here could not be removed. ${STORAGE_SLOW}` },
    ],
    [
      "with old backups not deleted for no known cause",
      { pruneErrorCode: "unknown" },
      { oldBackups: "Old backups here could not be removed." },
    ],
  ])("a place %s", (_name, over, expected) => {
    expect(placeOf(front(bad(over)), "bucket")).toMatchObject(expected);
  });

  it("gives a place both overdue and failed one badge, with the failure's reason", () => {
    expect(placeOf(front(STATES["two-faults"]), "bucket")).toMatchObject({
      badge: "overdue",
      reason: STORAGE_SLOW,
    });
  });

  it("a disconnected Cloud keeps its last time under one badge", () => {
    const ended = place("cloud", { ...CLOUD_ENDED, uploadErrorCode: "cloud.unavailable" });
    expect(placeOf(front({ status: scheduled([ended]) }), "cloud")).toMatchObject({
      badge: "not_connected",
      reason: null,
      time: BEFORE,
    });
  });

  it("shows the oldest place's time", () => {
    const status = scheduled([place("bucket"), place("primary", { lastBackupAt: BEFORE })]);
    expect(front({ status }).scheduled).toMatchObject({ time: BEFORE, word: null, places: [] });
  });

  it("lists off-box storage, then Waitron Cloud, then the box's folder", () => {
    const status = scheduled([place("primary"), place("cloud"), place("bucket", FAILED)]);
    const { places, time } = front({ status }).scheduled!;
    expect(places.map(({ id }) => id)).toEqual(["bucket", "cloud", "primary"]);
    expect(time).toBeNull();
  });

  it("names the missing off-box storage when every copy is on this box", () => {
    expect(front(STATES["only-on-box"]).scheduled?.places).toMatchObject([
      { id: "bucket", word: "not_configured", time: null, badge: null },
      { id: "primary", time: NIGHT },
    ]);
  });

  it("a backup not made keeps the last good time, under Failed with the sizes", () => {
    expect(front(STATES["disk-low"]).scheduled).toMatchObject({
      time: BEFORE,
      badge: "failed",
      reason: "It needs 3.4 GB free and the disk has 1.2 GB.",
      places: [],
    });
  });

  it("is off, not configured or not yet", () => {
    const word = (given: Given) => front(given).scheduled?.word;
    expect([switchedOff(), unusable(), notScheduled()].map((status) => word({ status }))).toEqual([
      "off",
      "off",
      "not_configured",
    ]);
    expect(word(STATES["running-first"])).toBe("not_yet");
  });

  it("says when the backup running now began", () => {
    expect(front(STATES.running).runningSince).toBe(ACTIVE.activeRun.startedAt);
    expect(front().runningSince).toBeNull();
  });
});

describe("the continuous copy's row", () => {
  it("shows the last confirmed copy, or why there is none", () => {
    const row = (given: Given) => {
      const { time, word } = front(given).continuous!;
      return time ?? word;
    };
    expect(row({})).toBe(LIVE);
    expect(row({ stream: noStream() })).toBe("not_configured");
    expect(row({ stream: stream({ state: "off" }) })).toBe("off");
    expect(row(STATES["continuous-starting"])).toBe("starting");
    expect(row({ stream: stream(running({ lastConfirmedUploadAt: null })) })).toBe("not_yet");
    expect(row(stopped())).toBe(BEFORE);
  });

  it("a copy waiting for a restore's first start is starting, and with scheduled backups off the backups are off", () => {
    const waiting = { stream: stoppedStream("first_start_pending") };
    expect(front(waiting)).toMatchObject({ tone: "success", continuous: { word: "starting" } });
    for (const status of [switchedOff(), notScheduled()])
      expect(line(front({ ...waiting, status }))).toEqual(["warning", "Backups off", "turn_on"]);
  });

  it("a copy to a spare box offers no Change location", () => {
    const toSpare = (code: string, params: Record<string, unknown> = {}) => {
      const found = front({
        stream: stoppedStream("start_failed", { toSpare: true }),
        alerts: [alert(code, { ...params, toSpare: true })],
      });
      expect(found.continuous?.toSpare).toBe(true);
      return [found.continuous?.badge, found.button?.action];
    };
    expect(toSpare("backup.stream_stopped")).toEqual(["stopped", "restart_copy"]);
    expect(toSpare("backup.stream_settings_unusable")).toEqual(["stopped", undefined]);
    expect(toSpare("backup.stream_bucket_unusable")).toEqual(["failed", undefined]);
    expect(toSpare("backup.stream_refused")).toEqual(["failed", undefined]);
    expect(toSpare("backup.stream_paused")).toEqual(["paused", undefined]);
    expect(toSpare("backup.stream_behind", { seconds: 90, phase: "apply" })).toEqual([
      "behind",
      undefined,
    ]);
  });
});

describe("the recovery pack's row", () => {
  const COPIES = "It does not say where your copies are now.";
  const CLOUD = "It has no Waitron Cloud QR code.";
  it.each<[string, Partial<RecoveryPackStatus>, object]>([
    ["never made", { latest: null }, { madeAt: null, badge: null, reason: null }],
    [
      "naming old places, without Cloud's code",
      { cloudMissing: true, copiesChanged: true },
      { badge: "out_of_date", reason: `${COPIES} ${CLOUD}` },
    ],
    [
      "with places the box cannot read",
      { copiesChanged: null },
      { badge: null, reason: "The box cannot read where your copies are now." },
    ],
    [
      "with an earlier key to keep",
      { keep: { keyName: "ELM", replacedAt: BEFORE } },
      { madeAt: "2026-12-20T10:00:00.000Z", badge: null, keepBefore: BEFORE },
    ],
  ])("%s", (_name, over, expected) => {
    expect(front({ pack: pack(over) }).pack).toMatchObject(expected);
  });

  it("asks for no print when the box cannot read where the copies are", () => {
    expect(front({ pack: pack({ copiesChanged: null }) }).tone).toBe("success");
  });
});

describe("in all five languages", () => {
  // The languages whose bell sentence has a second half, for the row to show beside its badge.
  const ALL = LANGUAGES.join();
  const NOT_GALICIAN = "en-GB,es-ES,ca-ES,ca-ES-valencia";
  it.each<[string, Record<string, unknown>, string]>([
    ["backup.stream_stopped", { reason: "start_failed" }, ALL],
    ["backup.stream_stopped", { reason: "supervisor_failed", toSpare: true }, ALL],
    ["backup.stream_paused", {}, ALL],
    ["backup.stream_paused", { toSpare: true }, ALL],
    ["backup.stream_behind", { minutes: 22 }, NOT_GALICIAN],
    ["backup.stream_behind", { seconds: 90, phase: "upload", toSpare: true }, ""],
    ["backup.stream_bucket_unusable", {}, ALL],
    ["backup.stream_bucket_unusable", { toSpare: true }, NOT_GALICIAN],
    ["backup.stream_refused", { reason: "pointer_changed" }, ALL],
    ["backup.stream_refused", { reason: "pointer_newer_term" }, ALL],
    ["backup.stream_refused", { reason: "pointer_changed", toSpare: true }, ALL],
    ["backup.stream_settings_unusable", { reason: "folder_in_use" }, ""],
    ["backup.stream_settings_unusable", { toSpare: true }, ALL],
    ["backup.run_stopped", STATES["disk-low"].alerts[0]!.params, ALL],
    ["backup.run_stopped", { errorCode: "recovery.state_incomplete" }, ALL],
    ["backup.sealed_state_failed", { errorCode: "storage.disk_full" }, ""],
    ["backup.stream_retention_blocked", {}, ""],
    ["backup.stream_retention_blocked", { toSpare: true }, ""],
    ["restore.first_start_failed", {}, ""],
  ])("says %s %o in the bell's own words", (code, params, withReason) => {
    const reasons = LANGUAGES.filter((language) => {
      setLocale(language);
      const bell = alertMessage(code, params, language);
      const { line, scheduled, continuous } = front({ alerts: [alert(code, params)] });
      const reason = (code === "backup.run_stopped" ? scheduled : continuous)?.reason;
      expect(bell.startsWith(line), `${language}: ${line}`).toBe(true);
      expect(line, language).not.toMatch(/[.:]$/);
      for (const sentence of reason?.split(/(?<=\.) /) ?? [])
        expect(bell.toLowerCase(), language).toContain(sentence.toLowerCase());
      return reason != null;
    });
    expect(reasons.join()).toBe(withReason);
  });

  it("names a place, an ended Cloud and unusable settings as the bell does", () => {
    for (const language of LANGUAGES) {
      setLocale(language);
      const at = (over: Partial<BackupDestinationStatus>) => `${front(bad(over)).line}.`;
      const bell = (code: string, params = {}) =>
        alertMessage(code, { destination: "bucket", ...params }, language);
      expect(at(LATE)).toBe(bell("backup.destination_overdue"));
      expect(at(UNREAD)).toBe(bell("backup.destination_overdue", { unchecked: true }));
      expect(at(EMPTY)).toBe(bell("backup.destination_overdue", { noneYet: true }));
      expect(at(FAILED)).toBe(bell("backup.destination_failed"));
      expect(at(CLOUD_ENDED)).toBe(bell("backup.destination_overdue", { cloudEnded: true }));
      const settings = `${front(STATES["settings-unusable"]).line}. `;
      expect(bell("backup.archive_settings_unusable").startsWith(settings)).toBe(true);
    }
  });
});
