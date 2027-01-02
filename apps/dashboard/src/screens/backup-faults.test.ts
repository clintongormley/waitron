import { afterEach, describe, expect, it } from "vitest";
import type { BackupDestinationStatus, RecoveryPackStatus } from "../api/backup-api.js";
import { alertMessage } from "../i18n/alerts.js";
import { setLocale, t } from "../i18n/t.js";
import {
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
import {
  backupFaults,
  boxBackupSummary,
  type BackupFront,
  type BlockSays,
} from "./backup-faults.js";

const LANGUAGES = ["en-GB", "es-ES", "ca-ES", "ca-ES-valencia", "gl-ES"];
afterEach(() => setLocale("en-GB"));

const front = (given: Given = {}): BackupFront => backupFaults(answers(given))!;
const line = ({ line, tone, button }: BlockSays) => [tone, line, button?.action ?? null];
type Block = "copy" | "backups";
const block = (found: BackupFront, name: Block) => (name === "copy" ? found.copy! : found);
const faulty = (says: BlockSays | undefined) => says?.tone === "danger" || says?.tone === "warning";
/** The action of every filled button on the page. */
const filled = ({ copy, button, packButton }: BackupFront) =>
  [copy?.button, button, packButton].flatMap((each) => (each?.filled ? [each.action] : []));
const placeOf = (found: BackupFront, id: string) =>
  found.scheduled?.places.find((candidate) => candidate.id === id);
const OFF_BOX = "off-box storage";
const NO_KEY = { pack: pack({ backupKey: null }) };

describe("each block's first line and its button", () => {
  const GOOD = ["success", "Backups up to date", null] as const;
  it.each<[State, Block, string, string, string | null, string?]>([
    ["all-good", "backups", ...GOOD],
    ["scheduled-off", "backups", "muted", "Scheduled backups off", "turn_on"],
    ["continuous-starting", "backups", ...GOOD],
    ["cloud-connected", "backups", ...GOOD],
    ["spare-paired", "backups", ...GOOD],
    ["pack-keep", "backups", ...GOOD],
    ["running", "backups", ...GOOD],
    ["never-set-up", "backups", "warning", "No backup yet", "turn_on"],
    ["running-first", "backups", "warning", "No backup yet", null],
    ["off", "backups", "warning", "Backups off", "turn_on"],
    ["only-on-box", "backups", "warning", "Backups only on this box", null],
    ["failed", "backups", "warning", `The last backup to ${OFF_BOX} failed`, "run_now"],
    [
      "running-after-failure",
      "backups",
      "warning",
      `The last backup to ${OFF_BOX} failed`,
      "run_now",
    ],
    [
      "key-refused",
      "backups",
      "warning",
      `The last backup to ${OFF_BOX} failed`,
      "change_destination",
    ],
    ["overdue", "backups", "danger", `Backups to ${OFF_BOX} are overdue`, "run_now"],
    [
      "overdue, its key refused",
      "backups",
      "danger",
      `Backups to ${OFF_BOX} are overdue`,
      "change_destination",
    ],
    [
      "not-checked",
      "backups",
      "danger",
      `Backups to ${OFF_BOX} couldn't be checked`,
      "check_again",
    ],
    ["new-storage", "backups", "warning", `No backup to ${OFF_BOX} yet`, "run_now"],
    [
      "disk-low",
      "backups",
      "danger",
      "The last backup wasn't saved because this box's disk is too full",
      "open_disk",
    ],
    [
      "a backup stopped for another reason",
      "backups",
      "danger",
      "The last backup failed before it was saved",
      "run_now",
    ],
    [
      "a backup stopped with the box's own files missing",
      "backups",
      "danger",
      "The last backup failed before it was saved",
      null,
    ],
    ["continuous-stopped", "copy", "danger", "The live backup is stopped", "restart_copy"],
    [
      "a stopped copy that cannot be started again",
      "copy",
      "danger",
      "The live backup is stopped",
      null,
    ],
    ["continuous-paused", "copy", "danger", "The live backup is paused", null],
    ["continuous-behind", "copy", "danger", "The live backup is 22 minutes behind", null],
    [
      "location-refused",
      "copy",
      "danger",
      "Your backup location is refusing this box",
      "change_location",
    ],
    [
      "copy settings unusable",
      "copy",
      "danger",
      "The live backup has not started",
      "change_location",
    ],
    ["copy refused", "copy", "danger", "This box has stopped its live backup", "change_location"],
    [
      "copy needs a new backup key",
      "copy",
      "danger",
      "Live backups have stopped because this box's backup key is an old type",
      "open_keys",
    ],
    [
      "settings-unusable",
      "backups",
      "danger",
      "Scheduled backups are off because this box couldn't use the saved settings",
      "turn_on",
    ],
    [
      "alert-no-row",
      "copy",
      "danger",
      "This box couldn't save its latest keys and settings in the live backup",
      null,
      "A box restored from the live backup may get old keys and settings. This box will try again automatically. The box's disk is full.",
    ],
    [
      "an alert this page has no words for",
      "backups",
      "danger",
      "One of Waitron's checks could not run. It will try again in a minute",
      "open_alerts",
    ],
    [
      "old copies kept",
      "copy",
      "warning",
      "Old live backups couldn't be deleted from the backup location",
      "open_box_status",
      "This doesn't stop new backups, and existing backups are safe. This box will try again every day while copying is running. If this message stays, restart this box from Box status.",
    ],
    [
      "old copies kept on the spare",
      "copy",
      "warning",
      "Old copies couldn't be deleted from the spare box",
      "open_box_status",
      "This doesn't stop new backups, and existing backups are safe. This box will try again every day while copying is running. If this message stays, restart this box from Box status.",
    ],
    [
      "a failed first start",
      "copy",
      "warning",
      "Live backups haven't started because this box didn't finish its setup after the restore",
      "open_box_status",
      "Restart this box from Box status to try again.",
    ],
    [
      "backups on the old master key",
      "backups",
      "warning",
      "Backups still use a backup key from the old master key",
      "open_keys",
    ],
    [
      "new key not loaded",
      "backups",
      "warning",
      "Backups still use the old backup key because this box couldn't load the new one",
      "open_keys",
      "Backups are still being saved. Restart this box, or save the scheduled backup settings again, to load the new backup key.",
    ],
    [
      "cloud-disconnected",
      "backups",
      "danger",
      "This box is no longer connected to Waitron Cloud",
      "connect_cloud",
    ],
    ["not-main-box", "backups", "muted", "Backups run on the main box", null],
  ])("%s, in its block: %s", (state, name, ...expected) => {
    const found = front(STATES[state]);
    const [tone, heading, action, reason] = expected;
    expect(line(block(found, name))).toEqual([tone, heading, action]);
    if (reason) expect((name === "copy" ? found.continuous : found.scheduled)?.reason).toBe(reason);
    expect(faulty(block(found, name === "copy" ? "backups" : "copy"))).toBe(false);
    expect(found.packButton?.action ?? null).toBe(state === "never-set-up" ? "print_pack" : null);
  });

  it.each<[State, string, object]>([
    ["pack-never", "print_pack", { madeAt: null }],
    ["pack-old", "print_pack", { badge: "out_of_date" }],
    ["no-master-key", "make_master_key", {}],
  ])("%s is the recovery pack's own", (state, action, row) => {
    const found = front(STATES[state]);
    expect(found.packButton).toEqual({ action, filled: true });
    expect(found.pack).toMatchObject(row);
    expect(line(found)).toEqual(GOOD);
    expect(line(found.copy!)).toEqual(["success", "Live backup up to date", null]);
  });

  it.each<[string, Given, string, string, string | null]>([
    [
      "running to a spare box",
      STATES["spare-paired"],
      "success",
      "Copy on the spare box up to date",
      null,
    ],
    ["starting", STATES["continuous-starting"], "muted", "The live backup is starting", null],
    [
      "not configured",
      STATES["cloud-connected"],
      "muted",
      "Live backup not configured",
      "set_up_copy",
    ],
    ["set up but off", STATES["copy-off"], "muted", "Live backup off", null],
  ])("a live backup %s, with nothing wrong", (_name, given, ...expected) => {
    const { copy } = front(given);
    expect(line(copy!)).toEqual(expected);
    expect(copy!.button?.filled ?? false).toBe(false);
  });

  it.each([...LANGUAGES, "eu-ES"])("offers a new key for an unsaved pack, in %s", (locale) => {
    setLocale(locale);
    const code = "backup.recovery_pack_not_received";
    const found = front({ alerts: [alert(code)] });
    const says = alertMessage(code, {}, locale);
    const heading = t("backup.fault.pack_not_received.first");
    expect(line(found)).toEqual(["danger", heading, "make_master_key"]);
    expect([found.line, found.pack.reason].join(". ")).toBe(says);
    expect(filled(found)).toEqual(["make_master_key"]);
  });

  it("each block says its own fault", () => {
    const found = front({ ...stopped(), ...bad(LATE), ...STATES["pack-old"] });
    expect(line(found.copy!)).toEqual(["danger", "The live backup is stopped", "restart_copy"]);
    expect(line(found)).toEqual(["danger", `Backups to ${OFF_BOX} are overdue`, "run_now"]);
    expect(found.packButton).toEqual({ action: "print_pack", filled: false });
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

  it("a live backup that has forgotten its last copy's time, with scheduled backups off, is starting", () => {
    for (const state of ["opening", "streaming"] as const) {
      const status = running({ state, lastConfirmedUploadAt: null });
      const found = (more = {}) =>
        front({ status: switchedOff(), stream: stream({ ...status, ...more }) });
      expect(line(found().copy!)).toEqual(["warning", "The live backup is starting", null]);
      expect(line(found())).toEqual(["muted", "Scheduled backups off", "turn_on"]);
      expect(found({ toSpare: true }).copy?.line).toBe("The copy to the spare box is starting");
      expect(found().continuous?.word).toBe("starting");
    }
  });

  it("keeps Change destination when a refused key also prevents reading the list", () => {
    const found = front(bad({ ...REFUSED, readErrorCode: "unknown" }));
    expect(placeOf(found, "bucket")?.badge).toBe("unchecked");
    expect(found.button?.action).toBe("change_destination");
    expect(placeOf(found, "bucket")?.reason).toContain("refused this box's access key");
  });

  it("offers Back up now once the settings were saved after a refused key", () => {
    const found = front(bad({ ...REFUSED, uploadErrorCode: null }));
    expect(found.button?.action).toBe("run_now");
    expect(placeOf(found, "bucket")?.reason).toBe(
      "The off-box storage refused this box's access key, so this backup wasn't saved there. Existing backups aren't affected.",
    );
  });

  it.each([...LANGUAGES, "eu-ES"])("names Cloud when paused in %s", (locale) => {
    setLocale(locale);
    const paused = stream({
      ...running({ toCloud: true }),
      state: "paused",
      reason: "side_file_limit",
    });
    const reason = front({ stream: paused }).continuous?.reason;
    expect(reason).toContain("Waitron Cloud");
    expect(alertMessage("backup.stream_paused", { toCloud: true }, locale)).toContain(reason);
    if (locale === "en-GB")
      expect(reason).toBe(
        "Live backups to Waitron Cloud have been paused to prevent this box's disk from filling up. Ensure that this box is online. Live backups will restart automatically.",
      );
  });

  it.each(["es-ES", "gl-ES"])("keeps a failed Cloud start retryable in %s", (locale) => {
    setLocale(locale);
    const failed = front({
      stream: stream({ state: "off", reason: "start_failed", stateSince: BEFORE, toCloud: true }),
    });
    expect(failed.copy?.button?.action).toBe("restart_copy");
    expect(failed.continuous?.reason).toContain("Waitron Cloud.");
  });

  it("gives the cause without repeating the failed start", () => {
    const alerts = [alert("backup.stream_settings_unusable", { toCloud: true })];
    expect(front({ alerts }).continuous?.reason).toBe(
      "This box couldn't use the live backup settings it received from Waitron Cloud, so new changes aren't being saved there. You can keep selling.",
    );
  });

  it("opens Cloud services for a refused Cloud copy without offering personal storage repairs", () => {
    const cloud = running({ toCloud: true });
    const refused = front({
      stream: stream({ ...cloud, bucketProblem: { reason: "access_denied", since: BEFORE } }),
    });
    expect(refused.copy?.button).toEqual({ action: "open_cloud", filled: false });
    expect(refused.copy?.line).toBe("Waitron Cloud is refusing this box");
    const other = front({
      stream: stream({ ...cloud, state: "refused", reason: "pointer_changed" }),
    });
    expect(other.copy?.button).toEqual(refused.copy?.button);
    expect(other.continuous?.reason).toContain("Waitron Cloud");
  });

  it.each([false, true])(
    "gives only the Cloud copy the connection action (elsewhere %s)",
    (elsewhere) => {
      const status = scheduled([
        place("cloud", { ...CLOUD_ENDED, ...(elsewhere ? { cloudElsewhere: true } : {}) }),
      ]);
      const live = stream({
        state: "off",
        reason: "start_failed",
        stateSince: BEFORE,
        toCloud: true,
      });
      const found = front({ status, stream: live });
      const summary = boxBackupSummary(status, live.status, [], false);
      expect(summary.fault).toBe("This box is no longer connected to Waitron Cloud");
      expect(summary.details.join(" ")).not.toContain("Connect again");
      expect(line(found)).toEqual(["danger", "Backups are not reaching Waitron Cloud", null]);
      expect(found.copy?.line).toBe("This box is no longer connected to Waitron Cloud");
      expect(found.copy?.button).toEqual(
        elsewhere
          ? { action: "open_cloud", filled: false }
          : { action: "connect_cloud", filled: true },
      );
      const reason = elsewhere
        ? "This venue went live on another box, so this box can't save backups to Waitron Cloud. Configure a different backup location or destination for this box."
        : "New changes and backups from this box aren't being saved to Waitron Cloud, but you can keep selling. Use Connect again to restart them.";
      expect(found.continuous?.reason).toBe(reason);
      const scheduledOnly = front({ status, stream: stream(running()) });
      expect(placeOf(scheduledOnly, "cloud")?.reason).toBe(reason);
      expect(scheduledOnly.button?.action).toBe(elsewhere ? "change_destination" : "connect_cloud");
    },
  );

  it("a Cloud gone live on another box offers Change destination, not Connect again", () => {
    const elsewhere = [place("cloud", { ...CLOUD_ENDED, cloudElsewhere: true })];
    expect(front({ status: scheduled(elsewhere) }).button?.action).toBe("change_destination");
    const inDemo = { status: scheduled([place("cloud", CLOUD_ENDED)]), demo: true };
    expect(front(inDemo).button?.action).toBe("change_destination");
    expect(placeOf(front(inDemo), "cloud")?.reason).toBe(
      "New changes and backups from this box aren't being saved to Waitron Cloud, but you can keep selling. Choose another destination with Change destination.",
    );
  });

  it("backups off are grey beside a live backup, and amber with none", () => {
    for (const status of [switchedOff(), notScheduled()]) {
      const beside = front({ status });
      expect(line(beside)).toEqual(["muted", "Scheduled backups off", "turn_on"]);
      expect(filled(beside)).toEqual([]);
    }
    const NONE: [Given, string][] = [
      [{ stream: noStream() }, "Backups off"],
      [STATES["copy-off"], "Backups off"],
      [{ status: notScheduled(), stream: noStream() }, "No backup yet"],
    ];
    for (const [given, says] of NONE) {
      const alone = front({ status: switchedOff(), ...given });
      expect(line(alone)).toEqual(["warning", says, "turn_on"]);
      expect(filled(alone)).toEqual(["turn_on"]);
    }
  });

  it("says an alert about the copy, or a stopped copy, in the backups' block when there is no copy block", () => {
    for (const state of ["alert-no-row", "old copies kept", "a failed first start"] as const) {
      const said = line(front(STATES[state]).copy!);
      const inDemo = front({ ...STATES[state], demo: true });
      expect(line(inDemo), state).toEqual(said);
      expect(inDemo.copy).toBeUndefined();
      const none = front({ ...STATES[state], stream: noStream() });
      expect(line(none), state).toEqual(said);
      expect(none.copy?.line).toBe("Live backup not configured");
    }
    const inDemo = front({ ...stopped(), demo: true });
    expect(line(inDemo)).toEqual(["danger", "The live backup is stopped", "restart_copy"]);
    expect(filled(inDemo)).toEqual(["restart_copy"]);
  });

  it("is not green for a copy that is not running", () => {
    // A reason no alert tells of.
    const { copy } = front({ stream: stoppedStream("closing") });
    expect(line(copy!)).toEqual(["muted", "Live backup off", null]);
  });

  it("a copy waiting for a restore's first start is amber while backups are off, and says when that start failed", () => {
    const off = STATES["waiting-backups-off"];
    expect(front({ stream: off.stream }).copy?.tone).toBe("muted");
    expect(line(front(off).copy!)).toEqual(["warning", "The live backup is starting", null]);
    const failed = front({ ...off, alerts: STATES["a failed first start"].alerts });
    expect(line(failed.copy!)).toEqual(line(front(STATES["a failed first start"]).copy!));
  });
});

describe("which fault the first line names", () => {
  const status = (...over: [string, Partial<BackupDestinationStatus>][]) => ({
    status: scheduled(over.map(([id, changes]) => place(id, changes))),
  });
  const both = (one: Given, two: Given): Given => ({
    ...two,
    ...one,
    alerts: [...(two.alerts ?? []), ...(one.alerts ?? [])],
  });
  const CLOUD = status(["cloud", CLOUD_ENDED]);
  const NOT_MADE = { alerts: STATES["disk-low"].alerts };

  const said = (found: BackupFront) => (faulty(found.copy) ? found.copy! : found).line;

  // The order inside one block. Faults of two blocks are both said; the next table has those.
  it.each<[string, Given, Given]>([
    ["stopped before its location", stopped(), STATES["location-refused"]],
    ["location before paused", STATES["location-refused"], STATES["continuous-paused"]],
    ["Cloud before a backup not made", CLOUD, NOT_MADE],
    ["unusable settings before a backup not made", { status: unusable() }, NOT_MADE],
    ["not made before overdue", NOT_MADE, bad(LATE)],
    ["paused before behind", STATES["continuous-paused"], STATES["continuous-behind"]],
    [
      "not checked before any other alert",
      bad(UNREAD),
      STATES["an alert this page has no words for"],
    ],
    ["behind before any other alert", STATES["continuous-behind"], STATES["alert-no-row"]],
    ["any red before the first amber", STATES["alert-no-row"], STATES.off],
    ["failed before only on this box", status(["primary", FAILED]), STATES["only-on-box"]],
  ])("%s", (_name, one, two) => {
    expect(said(front(two))).not.toBe(said(front(one)));
    expect(said(front(both(one, two)))).toBe(said(front(one)));
  });

  /** Every fault on the page, by its block. */
  const told = (found: BackupFront) => [
    ...(faulty(found.copy) ? [["copy", ...line(found.copy!)]] : []),
    ...(faulty(found) ? [["backups", ...line(found)]] : []),
    ...(found.packButton ? [["pack", found.packButton.action]] : []),
  ];
  it.each<[string, Given, Given, string]>([
    ["location, then Cloud", STATES["location-refused"], CLOUD, "change_location"],
    [
      "copy stopped, then unusable settings",
      stopped(),
      STATES["settings-unusable"],
      "restart_copy",
    ],
    ["copy stopped, then overdue", stopped(), bad(LATE), "restart_copy"],
    [
      "paused, then unusable settings",
      STATES["continuous-paused"],
      { status: unusable() },
      "turn_on",
    ],
    ["paused, then overdue", STATES["continuous-paused"], bad(LATE), "run_now"],
    ["an alert, then not checked", STATES["alert-no-row"], bad(UNREAD), "check_again"],
    ["kept copies, then the pack", STATES["old copies kept"], STATES["pack-never"], "print_pack"],
    ["failed, then the pack", bad(FAILED), STATES["pack-old"], "run_now"],
    ["overdue, then the pack", bad(LATE), STATES["pack-never"], "run_now"],
    [
      "only on this box, then no master key",
      STATES["only-on-box"],
      STATES["no-master-key"],
      "make_master_key",
    ],
  ])(
    "fills the button for the worst fault: red before amber, then the copy, the backups, the pack (%s)",
    (_name, one, two, action) => {
      const found = front(both(one, two));
      expect(told(found)).toEqual([...told(front(one)), ...told(front(two))]);
      expect(told(found)).toHaveLength(2);
      expect(filled(found)).toEqual([action]);
    },
  );

  it("fills nothing when the only red fault has an outlined button or none", () => {
    const status = notScheduled({ loadErrorCode: "backup.recovery_key_missing" });
    const noMaster = STATES["no-master-key"];
    const cases = [
      [front(STATES["paused-and-pack-old"]), null, null, "print_pack"],
      [front(both(STATES["alert-no-row"], bad(FAILED))), null, "run_now", null],
      [
        front({ ...stopped("reseal_required"), ...noMaster, status }),
        "open_keys",
        null,
        "make_master_key",
      ],
    ] as const;
    for (const [found, ...actions] of cases) {
      const { copy, button, packButton } = found;
      expect([copy?.button, button, packButton].map((each) => each?.action ?? null)).toEqual(
        actions,
      );
      expect(filled(found)).toEqual([]);
    }
  });

  it("no master key before an old pack, and the older key in the backups' block", () => {
    const older = { backupsUseOlderKey: true, copiesChanged: true };
    const found = front({ pack: pack({ ...older, masterKey: null, latest: null }) });
    expect(found.packButton).toEqual({ action: "make_master_key", filled: true });
    expect(line(found)).toEqual(line(front(STATES["new key not loaded"])));
    const old = front({ pack: pack(older) });
    expect(line(old)).toEqual(line(front(STATES["new key not loaded"])));
    expect(old.packButton).toEqual({ action: "print_pack", filled: true });
  });

  it("with no backup key it can use, gives that reason unless a worse fault comes first", () => {
    const none = { pack: pack({ backupKey: null }) };
    const tooShort = scheduled([place("bucket")], { recoveryKeyTooShort: true });
    const short = front({ ...none, status: tooShort });
    expect(line(front(none))).toEqual(["warning", "This box holds no backup key", "open_keys"]);
    expect(short.line).toBe("The backup key this box holds is too short");
    expect(front({ ...none, ...bad(LATE) }).line).toBe(front(bad(LATE)).line);
  });

  it("once the live backup has stopped for want of a backup key, its button is outlined and its row keeps the reason", () => {
    const copy = stopped("reseal_required");
    const found = front({ ...NO_KEY, ...copy });
    expect(found.copy?.button?.filled).toBe(false);
    expect(found.continuous).toEqual(front(copy).continuous);
    expect(front(copy).copy?.line).toBe("The live backup is stopped");
  });

  it("names the missing key in the copy's block only when the copy stopped for it", () => {
    const KEY = "This box holds no backup key";
    const NEW_KEY = "Live backups have stopped because this box's backup key is an old type";
    const lines = (given: Given) => {
      const found = front({ ...NO_KEY, ...given });
      return [found.copy && line(found.copy), line(found)];
    };
    const OFF = ["danger", "Backups off", null];
    const GOOD = ["success", "Backups up to date", null];
    const status = notScheduled({ loadErrorCode: "backup.recovery_key_missing" });
    const resealed = stopped("reseal_required");
    const unnumbered = STATES["copy needs a new backup key"];

    expect(lines(resealed)).toEqual([["danger", KEY, "open_keys"], GOOD]);
    expect(lines({ ...resealed, status })).toEqual([["danger", KEY, "open_keys"], OFF]);
    // That box holds a key, though one with no number.
    expect(lines(unnumbered)).toEqual([["danger", NEW_KEY, "open_keys"], GOOD]);
    expect(lines({ ...unnumbered, status })).toEqual([["danger", NEW_KEY, "open_keys"], OFF]);
    expect(lines({ ...unnumbered, status: switchedOff() })[1]).toEqual([
      "muted",
      "Scheduled backups off",
      "turn_on",
    ]);

    // The bell still gives the reason of an earlier stop.
    const { stream } = unnumbered;
    expect(lines({ ...stopped(), stream, status })).toEqual([
      ["danger", NEW_KEY, "open_keys"],
      OFF,
    ]);

    const other = ["danger", "The live backup is stopped", "restart_copy"];
    expect(lines(stopped())).toEqual([other, ["warning", KEY, "open_keys"]]);
    expect(lines({ ...stopped(), status })).toEqual([other, ["danger", KEY, "open_keys"]]);

    const demo = true;
    expect(lines({ ...resealed, status, demo })).toEqual([undefined, ["danger", KEY, "open_keys"]]);
    expect(lines({ ...unnumbered, status, demo })).toEqual([
      undefined,
      ["danger", NEW_KEY, "open_keys"],
    ]);
  });

  it.each([
    ["backup.recovery_key_missing", false, "This box holds no backup key"],
    ["backup.recovery_key_too_short", true, "The backup key this box holds is too short"],
  ])("once scheduled backups were not loaded for %s, names the key in red", (...given) => {
    const [loadErrorCode, recoveryKeyTooShort, says] = given;
    const status = notScheduled({ loadErrorCode, recoveryKeyTooShort });
    const found = front({ ...NO_KEY, status });
    expect(line(found)).toEqual(["danger", says, "open_keys"]);
    expect(found.scheduled?.word).toBe("off");
  });

  it("of two places, names a late one before one with none yet, that before one that failed, and red before amber", () => {
    const empty = front(status(["bucket", EMPTY], ["primary", LATE]));
    expect(empty.line).toBe("Backups to the folder on this box are overdue");
    const none = front(status(["bucket", FIRST], ["primary", FAILED]));
    expect(placeOf(none, "primary")?.reason).toContain(
      "Timed out saving this backup to the folder on this box.",
    );
    expect(none.line).toBe(`No backup to ${OFF_BOX} yet`);
    const late = front(status(["bucket", FAILED], ["primary", LATE]));
    expect(line(late)).toEqual(["danger", empty.line, "run_now"]);
  });

  it("every faulty row of the backups and the pack keeps its badge, and the copy's has its first line", () => {
    const found = front({
      ...both(stopped(), status(["bucket", FAILED], ["cloud", UNREAD], ["primary", LATE])),
      pack: pack({ copiesChanged: true }),
    });
    expect(line(found.copy!)).toEqual(["danger", "The live backup is stopped", "restart_copy"]);
    expect(line(found)).toEqual([
      "danger",
      "Backups to the folder on this box are overdue",
      "run_now",
    ]);
    expect(found.continuous?.badge).toBeNull();
    expect(found.continuous?.reason).toMatch(
      /^New changes aren't being saved to your backup location\./,
    );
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
    const { tone, copy } = front({ alerts });
    expect([tone, copy?.tone]).toEqual(["success", "success"]);
  });

  it("leaves a handled event out, and an alert about something else", () => {
    const alerts = [
      alert("backup.archives_deleted", { count: 2, date: "2026-12-20" }, { kind: "event" }),
      alert("storage.disk_full", {}, { area: "box" }),
    ];
    const { tone, copy } = front({ alerts });
    expect([tone, copy?.tone]).toEqual(["success", "success"]);
  });

  it("says the fault the status or the copy tells now, whatever the older bell says", () => {
    const run = (runStoppedCode: string) =>
      front({ status: scheduled([place("bucket"), place("primary")], { runStoppedCode }) });
    expect(front({ stream: stoppedStream("start_failed") })).toEqual(front(stopped()));
    expect(run("unknown")).toEqual(front(STATES["a backup stopped for another reason"]));
    const full = run("backup.staging_space_low");
    expect(line(full)).toEqual(line(front(STATES["disk-low"])));
    expect(full.scheduled).toMatchObject({ badge: "failed", reason: null });
    const low = STATES["disk-low"];
    const runStoppedCode = "backup.staging_space_low";
    const both = front({ ...low, status: { ...low.status, runStoppedCode } });
    expect(both).toEqual(front(low));
    const { alerts } = STATES["a backup stopped for another reason"];
    const older = front({ status: scheduled([place("bucket")], { runStoppedCode }), alerts });
    expect(line(older)).toEqual(line(full));
    expect(run("backup.settings_changed")).toEqual(front());
    const copy = (over: Parameters<typeof running>[0]) => front({ stream: stream(running(over)) });
    expect(copy({ state: "paused" }).copy?.tone).toBe("danger");
    expect(copy({ bucketProblem: { reason: "denied", since: NIGHT } }).copy?.tone).toBe("danger");
    const inUse = stream(running({ state: "refused", reason: "folder_in_use" }));
    expect(line(front({ ...stopped(), stream: inUse }).copy!)).toEqual([
      "danger",
      "The live backup has not started",
      "change_location",
    ]);
  });

  it("Demo is not amber for a folder on the box", () => {
    const found = front(STATES.demo);
    expect(found).toMatchObject({ tone: "success", scheduled: { time: NIGHT, places: [] } });
    expect(found.continuous).toBeUndefined();
    expect(found.copy).toBeUndefined();
  });

  it("gives a box that is not the main one its line alone", () => {
    const found = front(STATES["not-main-box"]);
    expect(found.continuous).toBeUndefined();
    expect(found.copy).toBeUndefined();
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
    expect(front({ pack: pack({ backupKey: null }) }).canDownload).toBe(false);
  });
});

describe("the scheduled backup's row", () => {
  const STORAGE_SLOW =
    "Timed out saving this backup to the off-box storage. Ensure that both this box and the off-box storage are online and can talk to each other. Backups will restart automatically at the next scheduled time.";
  it.each<[string, Partial<BackupDestinationStatus>, object]>([
    ["failed", FAILED, { badge: "failed", reason: STORAGE_SLOW, time: BEFORE }],
    [
      "refused",
      REFUSED,
      {
        badge: "failed",
        reason:
          "The off-box storage refused this box's access key, so this backup wasn't saved there. Existing backups aren't affected.",
      },
    ],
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
      {
        badge: "unchecked",
        reason:
          "Timed out reading the list of backups there, so this box can't tell whether they are up to date. Existing backups aren't affected. Ensure that both this box and the off-box storage are online, then check again.",
        time: null,
        word: null,
      },
    ],
    [
      "with old backups not deleted",
      { pruneErrorCode: "backup.destination_timed_out" },
      {
        badge: null,
        oldBackups: `The old backups here couldn't be deleted. Timed out deleting old backups. The new backup was saved. This box will delete the old backups after the next backup.`,
      },
    ],
    [
      "with old backups not deleted for no known cause",
      { pruneErrorCode: "unknown" },
      { oldBackups: "The old backups here couldn't be deleted." },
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
      reason: expect.stringContaining("Use Connect again"),
      time: BEFORE,
    });
  });

  it("splits by saved schedule even on matching days, hiding unavailable next times", () => {
    const dueAt = "2099-12-27T02:50Z";
    const cloud = place("cloud", { dueAt });
    const local = place("primary", { dueAt });
    const status = scheduled([local, cloud], { cloud: true, cloudWeekly: "paused" });
    const rows = (given = status) => front({ status: given }).scheduled!.places;
    expect(rows(scheduled([local], { cloud: false, cloudWeekly: "now" }))).toEqual([]);
    const awaiting = scheduled([cloud, { ...local, ...FIRST }], {
      cloud: true,
      cloudWeekly: "now",
    });
    expect(rows(awaiting)[1]!.dueAt).toBeUndefined();
    expect(rows().map((p) => p.dueAt)).toEqual([dueAt, dueAt]);
    for (const kind of ["manual", "scheduled"] as const)
      expect(
        rows({ ...status, activeRun: { kind, startedAt: NIGHT } }).map((p) => p.dueAt),
      ).toEqual([undefined, undefined]);
    for (const change of [
      FAILED,
      LATE,
      UNREAD,
      FIRST,
      { dueAt: "2001-01-01T00:00Z" },
      { dueAt: undefined },
    ]) {
      const places = rows(
        scheduled([{ ...cloud, ...change }], { cloud: true, cloudWeekly: "now" }),
      );
      expect(places).toHaveLength(1);
      expect(places[0]!.dueAt).toBeUndefined();
    }
    expect(rows({ ...status, cloudWeekly: undefined })).toEqual([]);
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

  it("a backup not made keeps the last good time, under Failed with the sizes", () => {
    expect(front(STATES["disk-low"]).scheduled).toMatchObject({
      time: BEFORE,
      badge: "failed",
      reason:
        "This backup needed 3.4 GB of free disk space, but only 1.2 GB was free. Free up space on this box's disk. Backups will restart automatically at the next scheduled time.",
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
});

describe("the live backup's row", () => {
  it("shows the last confirmed copy, or why there is none", () => {
    const row = (given: Given) => {
      const { time, word } = front(given).continuous!;
      return time ?? word;
    };
    expect(row({})).toBe(LIVE);
    expect(row({ stream: noStream() })).toBe("not_configured");
    expect(row({ stream: stream({ state: "off" }) })).toBe("off");
    expect(row(STATES["continuous-starting"])).toBe("starting");
    expect(row(stopped())).toBe(BEFORE);
  });

  it("a copy waiting for a restore's first start is starting, and with scheduled backups off the backups are off", () => {
    const waiting = { stream: stoppedStream("first_start_pending") };
    expect(front(waiting)).toMatchObject({ tone: "success", continuous: { word: "starting" } });
    for (const status of [switchedOff(), notScheduled()]) {
      const off = front({ ...waiting, status });
      expect(line(off)).toEqual(["warning", "Backups off", "turn_on"]);
      expect(filled(off)).toEqual(["turn_on"]);
    }
  });

  it("a copy to a spare box offers no Change location", () => {
    const off = stoppedStream("start_failed", { toSpare: true });
    const toSpare = (code: string, params: Record<string, unknown> = {}) => {
      const found = front({
        stream: code.endsWith("_stopped") ? off : STATES["spare-paired"].stream,
        alerts: [alert(code, { ...params, toSpare: true })],
      });
      expect(found.continuous?.toSpare).toBe(true);
      return line(found.copy!);
    };
    const says = (words: string, action: string | null = null) => ["danger", words, action];
    expect(toSpare("backup.stream_stopped")).toEqual(
      says("The copy to the spare box is not running", "restart_copy"),
    );
    expect(toSpare("backup.stream_settings_unusable")).toEqual(
      says("The copy to the spare box has not started"),
    );
    expect(toSpare("backup.stream_bucket_unusable")).toEqual(
      says("The spare box isn't receiving this venue's data"),
    );
    expect(toSpare("backup.stream_refused")).toEqual(
      says("This box has stopped copying to the spare box"),
    );
    expect(toSpare("backup.stream_paused")).toEqual(says("The copy to the spare box is paused"));
    expect(toSpare("backup.stream_behind", { seconds: 90, phase: "apply" })).toEqual(
      says("The copy on the spare box is 90 seconds behind"),
    );
  });
});

describe("the recovery pack's row", () => {
  const COPIES =
    "The backup locations have changed since this recovery pack was generated. This recovery pack still opens your backups, but may not list the current locations. Print an updated recovery pack.";
  const CLOUD =
    "This recovery pack doesn't contain the QR code for starting your venue in Waitron Cloud. Print an updated recovery pack.";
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
      {
        badge: null,
        reason:
          "This box couldn't read the saved backup settings, so it can't check that this recovery pack lists the correct backup locations. This recovery pack still opens your backups. Save the backup settings again to fix this.",
      },
    ],
    [
      "with an earlier key to keep",
      { keep: { replacedAt: BEFORE } },
      { madeAt: "2026-12-20T10:00:00.000Z", badge: null, keepBefore: BEFORE },
    ],
  ])("%s", (_name, over, expected) => {
    expect(front({ pack: pack(over) }).pack).toMatchObject(expected);
  });

  it("asks for no print when the box cannot read where the copies are", () => {
    const { tone, packButton } = front({ pack: pack({ copiesChanged: null }) });
    expect(tone).toBe("success");
    expect(packButton).toBeNull();
  });
});

it.each([...LANGUAGES, "eu-ES"])(
  "matches the full backup failure in the bell and on the page in %s",
  (locale) => {
    setLocale(locale);
    for (const params of [
      STATES["disk-low"].alerts[0]!.params,
      { errorCode: "recovery.state_incomplete" },
      { errorCode: "unknown" },
    ]) {
      const found = front({ alerts: [alert("backup.run_stopped", params)] });
      expect(alertMessage("backup.run_stopped", params, locale)).toBe(
        [found.line + ".", found.scheduled?.reason].join(" "),
      );
    }
  },
);

it.each([...LANGUAGES, "eu-ES"])(
  "names Change location for a disputed personal or Cloud copy in %s",
  (locale) => {
    setLocale(locale);
    for (const params of [
      { reason: "pointer_changed" },
      { reason: "pointer_newer_term" },
      { reason: "pointer_changed", toCloud: true },
    ]) {
      const found = front({ alerts: [alert("backup.stream_refused", params)] });
      expect(found.copy?.button?.action).toBe(params.toCloud ? "open_cloud" : "change_location");
      const bell = alertMessage("backup.stream_refused", params, locale);
      expect(bell).toBe(`${found.copy?.line}. ${found.continuous?.reason}`);
      expect(bell).toContain(t("backup.front.change_location", locale));
      expect(bell.split(". ").at(-1)).toContain(t("stream.status.state", locale));
      expect(bell.includes("Waitron Cloud")).toBe(!!params.toCloud);
    }
  },
);

it.each([...LANGUAGES, "eu-ES"])(
  "only suggests restarting for a changed spare file in %s",
  (locale) => {
    setLocale(locale);
    for (const reason of ["pointer_changed", "pointer_newer_term"]) {
      const params = { reason, toSpare: true };
      const found = front({ alerts: [alert("backup.stream_refused", params)] });
      const bell = alertMessage("backup.stream_refused", params, locale);
      expect(bell).toBe(`${found.copy?.line}. ${found.continuous?.reason}`);
      expect(bell.includes(t("nav.box_status", locale))).toBe(reason === "pointer_changed");
    }
  },
);

it.each([...LANGUAGES, "eu-ES"])(
  "explains the old key on Backups and in the alert in %s",
  (locale) => {
    setLocale(locale);
    const found = front(STATES["copy needs a new backup key"]);
    expect(found.continuous?.reason).toContain(t("backup.page.keys", locale));
    expect(alertMessage("backup.stream_stopped", { numberedKeyRequired: true }, locale)).toBe(
      `${found.copy?.line}. ${found.continuous?.reason}`,
    );
  },
);

it.each([...LANGUAGES, "eu-ES"])(
  "distinguishes a refused upload from a stopped Cloud copy in %s",
  (locale) => {
    setLocale(locale);
    const stoppedParams = { toCloud: true, reason: "start_failed" };
    const stopped = front({ alerts: [alert("backup.stream_stopped", stoppedParams)] });
    expect(stopped.continuous?.reason).toContain("Waitron Cloud");
    expect(alertMessage("backup.stream_stopped", stoppedParams, locale)).toBe(
      `${stopped.copy?.line}. ${stopped.continuous?.reason}`,
    );
    for (const params of [{ toCloud: true }, { toSpare: true }]) {
      const code = "backup.stream_bucket_unusable";
      const found = front({ alerts: [alert(code, params)] });
      const bell = alertMessage(code, params, locale);
      expect(bell).toBe(`${found.copy?.line}. ${found.continuous?.reason}`);
      expect(bell.includes("Waitron Cloud")).toBe(!!params.toCloud);
      expect(bell).not.toContain(t("backup.front.change_location", locale));
    }
  },
);

it.each([...LANGUAGES, "eu-ES"])(
  "keeps Cloud and spare settings failures distinct from personal storage in %s",
  (locale) => {
    setLocale(locale);
    for (const [code, params] of [
      ["backup.stream_settings_unusable", { reason: "config_unsafe" }],
      ["backup.stream_settings_unusable", { reason: "folder_in_use" }],
      ["backup.stream_bucket_unusable", {}],
    ] as const) {
      const found = front({ alerts: [alert(code, params)] });
      const bell = alertMessage(code, params, locale);
      expect(bell).toBe(`${found.copy?.line}. ${found.continuous?.reason}`);
      expect(bell).toContain(t("backup.front.change_location", locale));
      expect(bell.split(". ").at(-1)).toContain(t("stream.status.state", locale));
    }
    const code = "backup.stream_settings_unusable";
    for (const params of [{ toCloud: true }, { toSpare: true }]) {
      const found = front({ alerts: [alert(code, params)] });
      const bell = alertMessage(code, params, locale);
      expect(bell).toBe(`${found.copy?.line}. ${found.continuous?.reason}`);
      expect(bell.includes("Waitron Cloud")).toBe(!!params.toCloud);
      expect(bell).not.toContain(t("backup.front.change_location", locale));
    }
  },
);

describe("in all five languages", () => {
  // The languages, if any, whose words are the page's own and not the bell's.
  it.each<[string, Record<string, unknown>, string[]]>([
    ["backup.stream_stopped", { reason: "start_failed" }, []],
    ["backup.stream_stopped", { reason: "supervisor_failed", toSpare: true }, []],
    ["backup.stream_paused", {}, []],
    ["backup.stream_paused", { toSpare: true }, []],
    ["backup.stream_behind", { minutes: 22 }, []],
    ["backup.stream_behind", { seconds: 90, phase: "upload", toSpare: true }, []],
    ["backup.stream_bucket_unusable", {}, []],
    ["backup.stream_bucket_unusable", { toSpare: true }, []],
    ["backup.stream_refused", { reason: "pointer_changed" }, []],
    ["backup.stream_refused", { reason: "pointer_newer_term" }, []],
    ["backup.stream_refused", { reason: "pointer_changed", toSpare: true }, []],
    ["backup.stream_settings_unusable", { reason: "folder_in_use" }, []],
    ["backup.stream_settings_unusable", { reason: "config_unsafe" }, []],

    ["backup.run_stopped", STATES["disk-low"].alerts[0]!.params, []],
    ["backup.run_stopped", { errorCode: "recovery.state_incomplete" }, []],
  ])("says %s %o in the bell's own words", (code, params, own) => {
    const differs = LANGUAGES.filter((language) => {
      setLocale(language);
      const bell = alertMessage(code, params, language).toLowerCase();
      const found = front({ alerts: [alert(code, params)] });
      const ofBackups = code === "backup.run_stopped";
      const { line } = block(found, ofBackups ? "backups" : "copy");
      const reason = (ofBackups ? found.scheduled : found.continuous)?.reason ?? "";
      expect(bell.startsWith(line.toLowerCase()), `${language}: ${line}`).toBe(true);
      expect(line, language).not.toMatch(/[.:]$/);
      expect(reason, language).toMatch(/^\p{Lu}.*\.$/u);
      return !reason.split(/(?<=\.) /).every((said) => bell.includes(said.toLowerCase()));
    });
    expect(differs).toEqual(own);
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

it("explains the shortfall under Failed when both sizes read 2 GB", () => {
  const low = STATES["disk-low"];
  const alerts = [
    alert("backup.run_stopped", {
      ...low.alerts[0]!.params,
      neededBytes: 2_000_000_000,
      availableBytes: 1_960_000_000,
    }),
  ];
  expect(front({ ...low, alerts }).scheduled?.reason).toBe(
    "There is less free space than the backup needs (about 2 GB).",
  );
});
