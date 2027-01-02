import { readStateCopy } from "@waitron/ui/src/i18n/read-state-strings.js";
import type { WtButton, WtMenuRow } from "@waitron/ui";
import { afterEach, beforeEach, expect, it, onTestFinished, vi } from "vitest";
import { page, userEvent } from "vitest/browser";
import type { BackupStatusView } from "../api/backup-api.js";
import type { DashboardApi } from "../api/client.js";
import { codeMessage } from "../i18n/codes.js";
import { setLocale, t } from "../i18n/t.js";
import {
  NOW,
  REFUSED,
  bad,
  STATES,
  alert,
  answers,
  frontReads,
  notScheduled,
  pack,
  place,
  running,
  scheduled,
  stopped,
  stoppedStream,
  stream,
  type Given,
  type State,
} from "../testing/backup-answers-fixture.js";
import { deferred } from "../testing/backup-settings-evidence-fixture.js";
import { useLocale } from "../testing/locale-setup.js";
import { cleanupWidgets, mountWidget } from "../widgets/test-helpers.js";
import type { BackupFrontPage } from "./backup-front.js";
import "./backup-front.js";

useLocale("en-GB");
afterEach(cleanupWidgets);
beforeEach(() => {
  vi.setSystemTime(new Date(NOW));
  onTestFinished(() => void vi.useRealTimers());
});

async function mount(
  given: Given = {},
  overrides: Partial<DashboardApi> = {},
  props: Partial<BackupFrontPage> = {},
) {
  const api = { ...frontReads(given), ...overrides } as unknown as DashboardApi;
  const { el, host } = await mountWidget<BackupFrontPage>("dashboard-backup-front", {
    api,
    canManage: true,
    canDownload: true,
    onboardingIntent: given.demo ? "demo" : "live",
    ...props,
  });
  return { el, host, api };
}
async function mountState(state: State, props: Partial<BackupFrontPage> = {}) {
  const mounted = await mount(STATES[state], {}, props);
  await vi.waitFor(() => expect(first(mounted.el)).not.toBe(""));
  return mounted;
}

const q = (el: BackupFrontPage, selector: string) =>
  el.shadowRoot!.querySelector<HTMLElement>(selector);
const words = (node: Element | null | undefined) =>
  node?.textContent?.replace(/\s+/g, " ").trim() ?? "";
/** The words of each part of `node`, a space between them as the page draws them apart. */
const parts = (node: Element | null): string =>
  node?.firstElementChild ? [...node.children].map(parts).join(" ").trim() : words(node);
const first = (el: BackupFrontPage) => words(q(el, "[data-test=backup-first-line]"));
const copyFirst = (el: BackupFrontPage) => words(q(el, "[data-test=copy-first-line]"));
const refusal = (el: BackupFrontPage) => words(q(el, ".form-message"));
/** The buttons in a block, a filled one starred, and "Download" for lane C's. */
const buttonsOf = (card: Element | null) =>
  card
    ? [
        ...[...card.querySelectorAll<WtButton>("wt-button")].map(
          (button) => `${words(button)}${button.variant === "primary" ? "*" : ""}`,
        ),
        ...(card.querySelector("dashboard-backup-download") ? ["Download"] : []),
      ]
    : [];
const buttons = (el: BackupFrontPage) =>
  [...el.shadowRoot!.querySelectorAll(".card")].flatMap(buttonsOf);
/** Something only that block holds. */
const MARKS = {
  copy: "[data-test=copy-first-line]",
  backups: "[data-test=backup-first-line]",
  pack: "[data-test=row-pack]",
} as const;
const block = (el: BackupFrontPage, name: keyof typeof MARKS) =>
  q(el, MARKS[name])?.closest<HTMLElement>(".card") ?? null;
const row = (el: BackupFrontPage, name: string) =>
  q(el, `wt-menu-row[data-test=row-${name}]`) as WtMenuRow | null;
/** A row's name and value, then what stands under it. */
const says = (el: BackupFrontPage, name: string) => {
  const found = row(el, name)!;
  return [
    found.label,
    String(found.value).replaceAll("\u00a0", " "),
    parts(found.querySelector("[slot=below]")),
  ];
};
async function onPhone() {
  const [width, height] = [innerWidth, innerHeight];
  onTestFinished(() => page.viewport(width, height));
  await page.viewport(390, 844);
}
const link = (found: WtMenuRow) => found.shadowRoot!.querySelector("a");

it("says backups are up to date, with each copy's time, and offers no button to mend anything", async () => {
  const { el } = await mountState("all-good");
  expect(first(el)).toBe("Backups up to date");
  expect(copyFirst(el)).toBe("Live backup up to date");
  const dots = [...el.shadowRoot!.querySelectorAll("dashboard-status-dot")];
  expect(dots.map((dot) => dot.getAttribute("tone"))).toEqual(["success", "success"]);
  expect(buttons(el)).toEqual(["Back up now", "Download"]);
  expect(["continuous", "scheduled", "pack"].map((name) => says(el, name))).toEqual([
    ["Last confirmed copy", "0 min ago", ""],
    ["Last backup", "Today 01:52", ""],
    ["Recovery pack", "Generated 20 Dec 2026", ""],
  ]);
});

it("shows last and next by place and links the confirmed copy's age", async () => {
  const status = scheduled(
    [place("cloud", { dueAt: "2026-12-27T02:50Z", pruneErrorCode: "unknown" })],
    {
      cloud: true,
      cloudWeekly: "now",
    },
  );
  const { el } = await mount({
    status,
    stream: stream(running({ lastConfirmedUploadAt: "2026-12-24T12:29Z" })),
  });
  await vi.waitFor(() => expect(first(el)).not.toBe(""));
  expect(says(el, "scheduled")[2]).toBe(
    "Waitron Cloud · weekly Today 01:52 Next backup Sun 27 Dec 02:50 The old backups here couldn't be deleted.",
  );
  expect(says(el, "continuous")[1]).toBe("2 min ago");
  expect(link(row(el, "continuous")!)?.getAttribute("href")).toBe("/backup/view/continuous");
});

it("names the last confirmed copy while a paired spare starts", async () => {
  const { el } = await mount({
    stream: stream({ ...running({ lastConfirmedUploadAt: null }), toSpare: true }, false),
  });
  await vi.waitFor(() => expect(copyFirst(el)).toBe("The copy to the spare box is starting"));
  expect(says(el, "continuous")).toEqual(["Last confirmed copy", "Starting", ""]);
});

it("a spare box's row opens nothing", async () => {
  const { el } = await mountState("spare-paired");
  const spare = row(el, "continuous")!;
  expect(spare.label).toBe("Last confirmed copy");
  const age = spare.querySelector("wt-relative-time")!;
  expect(age?.shadowRoot?.querySelector("time")?.textContent).toBe("0 min ago");
  expect(age.getAttribute("datetime")).toBe("2026-12-24T12:30:20.000Z");
  expect(copyFirst(el)).toBe("Copy on the spare box up to date");
  expect(link(row(el, "continuous")!)).toBeNull();
  expect(block(el, "copy")!.querySelector("nav")).toBeNull();
  const time = (name: string) =>
    (row(el, name)!.querySelector(".value") ??
      row(el, name)!.shadowRoot!.querySelector(".value"))!.getBoundingClientRect().right;
  expect(time("continuous")).toBeCloseTo(time("scheduled"), 0);
});

const SLOW =
  "Timed out saving this backup to the off-box storage. Ensure that both this box and the off-box storage are online and can talk to each other. Backups will restart automatically at the next scheduled time.";
const STOPPED =
  "New changes aren't being saved to your backup location. The live backup failed to start. Restart live backups with Start the copy again, in Backups.";
it.each<[State, string, string, string]>([
  ["continuous-stopped", "continuous", "1 day ago", STOPPED],
  ["continuous-starting", "continuous", "Starting", ""],
  ["copy-off", "continuous", "Off", ""],
  [
    "failed",
    "scheduled",
    "",
    `Off-box storage Yesterday 01:52 Failed ${SLOW} On this box Today 01:52`,
  ],
  ["only-on-box", "scheduled", "", "Off-box storage Not configured On this box Today 01:52"],
  ["never-set-up", "pack", "", "Not generated yet"],
  ["no-master-key", "pack", "Generated 20 Dec 2026", "No master key"],
  [
    "pack-old",
    "pack",
    "Generated 20 Dec 2026",
    "Out of date The backup locations have changed since this recovery pack was generated. This recovery pack still opens your backups, but may not list the current locations. Print an updated recovery pack.",
  ],
  [
    "pack-keep",
    "pack",
    "Generated 20 Dec 2026",
    "Backups saved before 20 Dec 2026 only open with a recovery pack from before that date.",
  ],
])("%s: the %s row shows the value and explanation", async (state, name, value, below) => {
  const { el } = await mountState(state);
  expect(says(el, name).slice(1)).toEqual([value, below]);
});

const USUAL = ["Back up now", "Download"];
const MAKE = "/backup/view/pack?recovery-pack=make";
it.each<[State, string[], string[], string[], (string | null)[]]>([
  [
    "never-set-up",
    ["Set up"],
    ["Turn on backups*", "Download"],
    ["Print"],
    ["/backup/view/continuous", "/backup/view/scheduled", MAKE],
  ],
  ["failed", [], ["Back up now*", "Download"], [], []],
  ["only-on-box", ["Set up"], USUAL, [], ["/backup/view/continuous"]],
  ["key-refused", [], ["Change destination*", ...USUAL], [], ["/backup/view/scheduled"]],
  ["location-refused", ["Change location*"], USUAL, [], ["/backup/view/continuous"]],
  ["pack-old", [], USUAL, ["Print*"], [MAKE]],
  ["no-master-key", [], ["Back up now"], ["Generate a new master key*"], [MAKE]],
  ["new key not loaded", [], ["Keys and backup check", "Back up now"], [], ["/backup/view/keys"]],
  ["disk-low", [], ["Go to Box status", ...USUAL], [], ["/box-status/view/box/row/disk"]],
  ["alert-no-row", [], USUAL, [], []],
  ["old copies kept", ["Go to Box status"], USUAL, [], ["/box-status/view/box"]],
  ["a failed first start", ["Go to Box status"], USUAL, [], ["/box-status/view/box"]],
  ["not-checked", [], ["Check again*", ...USUAL], [], [null]],
  ["copy refused", ["Change location*"], USUAL, [], ["/backup/view/continuous"]],
  ["continuous-stopped", ["Start the copy again*"], USUAL, [], [null]],
  ["scheduled-off", [], ["Turn on backups", "Download"], [], ["/backup/view/scheduled"]],
  ["not-main-box", [], [], [], []],
])("%s offers its buttons", async (state, copy, backups, inPack, hrefs) => {
  const { el } = await mountState(state);
  expect((["copy", "backups", "pack"] as const).map((name) => buttonsOf(block(el, name)))).toEqual([
    copy,
    backups,
    inPack,
  ]);
  const mends = [...el.shadowRoot!.querySelectorAll("[data-test=mend]")];
  expect(
    mends.map((mend) => mend.shadowRoot!.querySelector("a")?.getAttribute("href") ?? null),
  ).toEqual(hrefs);
});

it("draws the live backup's block first, then the backups', then the recovery pack", async () => {
  const { el } = await mountState("stopped-and-overdue");
  const cards = [...el.shadowRoot!.querySelectorAll(".card")];
  expect(cards.indexOf(block(el, "copy")!)).toBe(0);
  expect(cards.indexOf(block(el, "backups")!)).toBe(1);
  expect(cards.indexOf(block(el, "pack")!)).toBe(2);
  expect(copyFirst(el)).toBe("The live backup is stopped");
  expect(first(el)).toBe("Backups to off-box storage are overdue");
  const dots = [...el.shadowRoot!.querySelectorAll("dashboard-status-dot")];
  expect(dots.map((dot) => dot.getAttribute("tone"))).toEqual(["danger", "danger"]);
  expect(buttons(el)).toEqual(["Start the copy again*", ...USUAL]);
});

it("Set up opens the Live backup page", async () => {
  const { el } = await mountState("never-set-up");
  expect(copyFirst(el)).toBe("Live backup not configured");
  expect(row(el, "continuous")).toBeNull();
  const opened = vi.fn();
  el.addEventListener("backup-open", (event) => opened((event as CustomEvent).detail));
  await page.getByRole("link", { name: "Set up", exact: true }).click();
  expect(opened).toHaveBeenCalledWith({ page: "continuous", ask: false });
});

it.each<[State, string]>([
  ["all-good", "Last backup"],
  ["overdue", "Last backup"],
  ["only-on-box", "Last backup"],
  ["failed", "Scheduled backup"],
  ["disk-low", "Scheduled backup"],
  ["scheduled-off", "Scheduled backup"],
  ["running-first", "Scheduled backup"],
])("says Last backup only with a time and no Failed badge: %s, %s", async (state, label) => {
  const { el } = await mountState(state);
  expect(row(el, "scheduled")!.label).toBe(label);
});

it("calls the copy's row Live backup while it has no time", async () => {
  const { el } = await mountState("continuous-starting");
  expect(copyFirst(el)).toBe("The live backup is starting");
  expect(row(el, "continuous")!.label).toBe("Live backup");
});

/** Print stands on the page too, and must not look busy. */
const STOPPED_AND_OLD = { ...stopped(), ...STATES["pack-old"] };
it.each<[string, string, string, Given, "copy" | "backups", "copy" | "backups"]>([
  ["the copy's", "Start the copy again", "restartStream", STOPPED_AND_OLD, "copy", "backups"],
  ["the backups'", "Back up now", "runBackupNow", stopped(), "backups", "copy"],
  [
    "the backups', with no copy block",
    "Start the copy again",
    "restartStream",
    { ...STATES.demo, ...stopped() },
    "backups",
    "copy",
  ],
])(
  "shows a refusal in the block whose button was pressed, and only that button working: %s",
  async (_name, name, method, given, own, other) => {
    const request = deferred<void>();
    const { el } = await mount(given, { [method]: () => request.promise });
    await page.getByRole("button", { name, exact: true }).click();
    const working = () =>
      [...el.shadowRoot!.querySelectorAll<WtButton>("wt-button")].filter(({ loading }) => loading);
    await vi.waitFor(() => expect(working()).toHaveLength(1));
    expect(block(el, own)!.contains(working()[0]!)).toBe(true);
    request.reject({ code: "authorization.not_permitted" });
    await vi.waitFor(() =>
      expect(words(block(el, own)!.querySelector(".form-message"))).toBe(
        codeMessage("authorization.not_permitted"),
      ),
    );
    expect(block(el, own)!.querySelector("[data-test=backup-admin-sign-in]")).not.toBeNull();
    expect(block(el, other)?.querySelector(".form-message") ?? null).toBeNull();
  },
);

it("a change in one block leaves the other's first line alone", async () => {
  const { el, api } = await mountState("all-good");
  const lines = { copy: q(el, MARKS.copy)!, backups: q(el, MARKS.backups)! };
  let changed = "";
  for (const [name, line] of Object.entries(lines)) {
    expect(line.getAttribute("role")).toBe("status");
    const observer = new MutationObserver(() => (changed += name));
    observer.observe(line, { subtree: true, childList: true, characterData: true });
    onTestFinished(() => observer.disconnect());
  }
  vi.mocked(api.getBackupStatus).mockResolvedValue(STATES.overdue.status);
  api.liveData.invalidate([{ type: "backup_status" }]);
  await vi.waitFor(() => expect(first(el)).toBe("Backups to off-box storage are overdue"));
  await vi.waitFor(() => expect(changed).toContain("backups"));
  expect(changed).not.toContain("copy");

  changed = "";
  vi.mocked(api.getStreamSettings).mockResolvedValue(stream(running({ state: "opening" })));
  api.liveData.invalidate([{ type: "backup_status" }]);
  await vi.waitFor(() => expect(copyFirst(el)).toBe("The live backup is starting"));
  await vi.waitFor(() => expect(changed).toContain("copy"));
  expect(changed).not.toContain("backups");
  expect(q(el, MARKS.copy)).toBe(lines.copy);
  expect(q(el, MARKS.backups)).toBe(lines.backups);
});

it("puts Generate a new master key in the recovery pack's block, under both badges", async () => {
  const { el } = await mount({ pack: pack({ latest: null, masterKey: null }) });
  await vi.waitFor(() => expect(says(el, "pack")[2]).toBe("Not generated yet No master key"));
  const badges = [...block(el, "pack")!.querySelectorAll("wt-lozenge")];
  expect(badges.map((badge) => badge.getAttribute("tone"))).toEqual(["warning", "warning"]);
  expect(buttonsOf(block(el, "pack"))).toEqual(["Generate a new master key*"]);
  const opened = vi.fn();
  el.addEventListener("backup-open", (event) => opened((event as CustomEvent).detail));
  await page.getByRole("link", { name: "Generate a new master key", exact: true }).click();
  expect(opened).toHaveBeenCalledWith({ page: "pack", ask: true });
});

it("opens the keys page for a new master key where the box has one: the pack's page would only print", async () => {
  const { el } = await mount({ alerts: [alert("backup.recovery_pack_not_received")] });
  await vi.waitFor(() =>
    expect(buttonsOf(block(el, "backups"))[0]).toBe("Generate a new master key*"),
  );
  const opened = vi.fn();
  el.addEventListener("backup-open", (event) => opened((event as CustomEvent).detail));
  expect(words(row(el, "pack"))).toContain(t("backup.fault.pack_not_received.reason"));
  const mend = page.getByRole("link", { name: "Generate a new master key", exact: true });
  await expect.element(mend).toHaveAttribute("href", "/backup/view/keys");
  await mend.click();
  expect(opened).toHaveBeenCalledWith({ page: "keys", ask: false });
});

it("draws no copy block in Demo or on a box that is not the main one, and no pack button after a failed read", async () => {
  for (const state of ["demo", "not-main-box"] as const) {
    const { el } = await mountState(state);
    expect(block(el, "copy"), state).toBeNull();
    expect(row(el, "continuous"), state).toBeNull();
    cleanupWidgets();
  }
  const { el, api } = await mountState("pack-old");
  expect(buttonsOf(block(el, "pack"))).toEqual(["Print*"]);
  vi.mocked(api.getBackupStatus).mockRejectedValue({ code: "server.internal" });
  api.liveData.invalidate([{ type: "backup_status" }]);
  await vi.waitFor(() => expect(q(el, "[data-first-read-failed]")).not.toBeNull());
  expect(block(el, "copy")).toBeNull();
  expect(buttonsOf(block(el, "pack"))).toEqual([]);
});

it("draws no row of buttons with none in it", async () => {
  const { el } = await mount({
    status: notScheduled({ loadErrorCode: "backup.recovery_key_missing" }),
    stream: stoppedStream("reseal_required"),
    pack: pack({ backupKey: null }),
  });
  await vi.waitFor(() => expect(copyFirst(el)).toBe("This box holds no backup key"));
  expect(first(el)).toBe("Backups off");
  expect(buttonsOf(block(el, "copy"))).toEqual(["Keys and backup check"]);
  expect(block(el, "backups")!.querySelector(".act")).toBeNull();
});

it("a disconnected Cloud offers Connect again, to Cloud services", async () => {
  const { el, host } = await mountState("cloud-disconnected");
  expect(first(el)).toBe("This box is no longer connected to Waitron Cloud");
  expect(says(el, "scheduled")[2]).toContain("Waitron Cloud Yesterday 01:52 Not connected");
  const goTo = vi.fn();
  host.addEventListener("wt-alert-go-to", (event) => goTo((event as CustomEvent).detail));
  const again = page.getByRole("link", { name: "Connect again", exact: true });
  await expect.element(again).toHaveAttribute("href", "/cloud");
  await again.click();
  expect(goTo).toHaveBeenCalledWith({ screen: "cloud" });
});

it("starts the copy again and shows why it was refused", async () => {
  const restartStream = vi.fn().mockRejectedValue({ code: "backup.stream_restart_failed" });
  const { el, api } = await mount(STATES["continuous-stopped"], { restartStream });
  const again = page.getByRole("button", { name: "Start the copy again", exact: true });
  await again.click();
  await vi.waitFor(() => expect(refusal(el)).toBe(codeMessage("backup.stream_restart_failed")));
  expect(restartStream).toHaveBeenCalledOnce();

  restartStream.mockResolvedValue(answers().stream);
  vi.mocked(api.getStreamSettings).mockResolvedValue(answers().stream!);
  vi.mocked(api.listAlerts).mockResolvedValue(answers().alerts!);
  await again.click();
  await vi.waitFor(() => expect(copyFirst(el)).toBe("Live backup up to date"));
  expect(first(el)).toBe("Backups up to date");
  expect(refusal(el)).toBe("");
});

it("names Change destination for a refused key on the overview", async () => {
  const { el } = await mountState("key-refused");
  expect(words(row(el, "scheduled"))).toContain(
    "The off-box storage refused this box's access key, so this backup wasn't saved there. Existing backups aren't affected. Configure a new access key with Change destination.",
  );
});

it("leaves intentionally switched-off backups without a settings warning", async () => {
  const { el } = await mountState("scheduled-off");
  expect(words(row(el, "scheduled"))).toBe("");
});

it("shows how to restart scheduled backups next to Turn on backups", async () => {
  const { el } = await mountState("settings-unusable");
  expect(words(row(el, "scheduled"))).toContain(
    "Existing backups aren't affected. Check the settings and press Turn on backups to restart scheduled backups.",
  );
});

it("Back up now turns to Backing up, with when it started, until the backup ends", async () => {
  const request = deferred<void>();
  const runBackupNow = vi.fn(() => request.promise);
  const { el, api } = await mount(bad({ ...REFUSED, uploadErrorCode: null }), { runBackupNow });
  const run = () => q(el, "[data-test=run-now]") as WtButton;
  await vi.waitFor(() => expect(run()).not.toBeNull());
  const retry = "Press Back up now to try the saved settings.";
  expect(words(row(el, "scheduled"))).toContain(retry);
  run().click();
  await vi.waitFor(() => expect(run().loading).toBe(true));
  expect(words(run())).toBe("Backing up…");
  expect(words(row(el, "scheduled"))).not.toContain(retry);
  run().click();
  expect(runBackupNow).toHaveBeenCalledOnce();

  vi.mocked(api.getBackupStatus).mockResolvedValue(STATES.running.status);
  request.resolve();
  const started = () => q(el, "[data-test=backup-started]");
  await vi.waitFor(() => expect(words(started())).toBe("Started: today 12:29"));
  expect(started()!.closest("dashboard-backup-download")).not.toBeNull();
  expect(run().loading).toBe(true);

  vi.mocked(api.getBackupStatus).mockResolvedValue(answers().status!);
  api.liveData.invalidate([{ type: "backup_status" }]);
  await vi.waitFor(() => expect(started()).toBeNull());
  expect(words(run())).toBe("Back up now");
});

it("a refused Back up now is the red line above the buttons, with an administrator's sign-in for want of rights", async () => {
  const runBackupNow = vi.fn().mockRejectedValue({ code: "authorization.not_permitted" });
  const { el } = await mount(STATES["pack-old"], { runBackupNow });
  await page.getByRole("button", { name: "Back up now", exact: true }).click();
  await vi.waitFor(() => expect(refusal(el)).toBe(codeMessage("authorization.not_permitted")));
  expect(q(el, "[data-test=backup-admin-sign-in]")).not.toBeNull();
  const line = q(el, ".form-message")!.getBoundingClientRect();
  expect(line.top).toBeGreaterThan(
    q(el, "[data-test=backup-first-line]")!.getBoundingClientRect().top,
  );
  expect(line.bottom).toBeLessThan(q(el, "[data-test=run-now]")!.getBoundingClientRect().top);
});

it("offers no Download to a person who may not take one", async () => {
  const { el, api } = await mountState("all-good", { canDownload: false });
  expect(buttons(el)).toEqual(["Back up now"]);
  expect(api.getBackupDownload).not.toHaveBeenCalled();
});

it("leaves Download out with no master key, and still says when a running backup started", async () => {
  const { el } = await mount({ ...STATES["no-master-key"], ...STATES.running });
  await vi.waitFor(() => expect(first(el)).toBe("Backups up to date"));
  expect(buttons(el)).toEqual(["Backing up…", "Generate a new master key*"]);
  expect(words(q(el, "[data-test=backup-started]"))).toBe("Started: today 12:29");
});

it("has at most one filled button in every state", async () => {
  for (const state of Object.keys(STATES) as State[]) {
    const { el } = await mountState(state);
    expect(buttons(el).filter((button) => button.endsWith("*")).length, state).toBeLessThan(2);
    cleanupWidgets();
  }
});

it.each<[string, Given, Partial<BackupFrontPage>, string[]]>([
  ["a live venue", {}, {}, ["keys", "export", "guide"]],
  ["Demo", STATES.demo, {}, ["keys", "guide"]],
  [
    "a venue whose setup choice is not known",
    {},
    { onboardingIntent: undefined },
    ["keys", "guide"],
  ],
  ["a box that is not the main one", STATES["not-main-box"], {}, ["keys", "guide"]],
])("More, in %s", async (_name, given, props, expected) => {
  const { el } = await mount(given, {}, props);
  await vi.waitFor(() => expect(first(el)).not.toBe(""));
  const rows = [...el.shadowRoot!.querySelectorAll<HTMLElement>("wt-disclosure wt-menu-row")];
  expect(rows.map(({ dataset }) => dataset["test"])).toEqual(expected.map((name) => `row-${name}`));
  expect(row(el, "continuous") !== null).toBe(
    given.demo !== true && first(el) !== "Backups run on the main box",
  );
});

it("shows the loading shapes, and no first line, until every read has answered", async () => {
  const slow = deferred<ReturnType<typeof pack>>();
  const { el } = await mount({}, { getRecoveryPackStatus: () => slow.promise });
  await expect.poll(() => q(el, "wt-placeholder")?.checkVisibility()).toBe(true);
  expect(first(el)).toBe("");
  expect(q(el, ".card")).toBeNull();
  slow.resolve(pack());
  await vi.waitFor(() => expect(first(el)).toBe("Backups up to date"));
  expect(q(el, "wt-placeholder")).toBeNull();
});

it("one failed-load panel replaces both blocks, and Try again repeats only the reads that failed", async () => {
  const down = { code: "connection.failed" };
  const status = deferred<BackupStatusView>();
  const getBackupStatus = vi.fn().mockRejectedValueOnce(down).mockReturnValueOnce(status.promise);
  const listAlerts = vi.fn().mockRejectedValueOnce(down).mockResolvedValue(answers().alerts);
  const { el, api } = await mount({}, { getBackupStatus, listAlerts });
  const panels = () => el.shadowRoot!.querySelectorAll("[data-first-read-failed]");
  await vi.waitFor(() => expect(panels()).toHaveLength(1));
  expect(words(q(el, "[role=alert]"))).toBe(readStateCopy("en-GB").unreachable);
  expect(first(el)).toBe("");
  expect(says(el, "pack")[1]).toBe("Generated 20 Dec 2026");
  q(el, "[data-first-read-retry]")!.focus();
  await userEvent.keyboard("{Enter}");
  await vi.waitFor(() => expect(listAlerts).toHaveBeenCalledTimes(2));
  expect(panels()).toHaveLength(1);
  status.resolve(answers().status!);
  await vi.waitFor(() => expect(first(el)).toBe("Backups up to date"));
  expect(panels()).toHaveLength(0);
  expect(getBackupStatus).toHaveBeenCalledTimes(2);
  expect(api.getStreamSettings).toHaveBeenCalledOnce();
  expect(api.getRecoveryPackStatus).toHaveBeenCalledOnce();
  await vi.waitFor(() => expect(el.shadowRoot!.activeElement).toBe(q(el, "h1")));
});

it("is not green once a later read fails, and says the status could not be loaded when the box answered", async () => {
  const { el, api } = await mountState("all-good");
  vi.mocked(api.getRecoveryPackStatus).mockRejectedValue({ code: "server.internal" });
  api.liveData.invalidate([{ type: "settings.recovery_pack" }]);
  await vi.waitFor(() => expect(first(el)).toBe(""));
  expect(words(q(el, "[role=alert]"))).toBe(t("backup.status_load_error"));
});

it.each<[string, Partial<DashboardApi>]>([
  [
    "a read is refused",
    { getBackupStatus: async () => Promise.reject({ code: "authorization.not_permitted" }) },
  ],
  ["the alerts are withheld", { listAlerts: async () => ({ visible: false, alerts: [] }) }],
])("offers one administrator sign-in when %s for want of rights", async (_why, overrides) => {
  const { el, host } = await mount({}, overrides);
  await vi.waitFor(() => expect(refusal(el)).toBe(codeMessage("authorization.not_permitted")));
  expect(q(el, "[data-first-read-failed]")).toBeNull();
  const heard = vi.fn();
  host.addEventListener("admin-sign-in", heard);
  await page.getByRole("button", { name: t("staff.sign_in_as_admin"), exact: true }).click();
  expect(heard).toHaveBeenCalledOnce();
});

it.each([360, 390])(
  "aligns the Basque pack arrow and keeps its date together at %i",
  async (width) => {
    setLocale("eu-ES");
    const { el, host } = await mountState("all-good");
    host.style.width = `${width - 24}px`;
    await document.fonts.ready;
    const arrow = (name: string) =>
      row(el, name)!.shadowRoot!.querySelector('[part="chevron"]')!.getBoundingClientRect().right;
    expect(arrow("pack")).toBeCloseTo(arrow("scheduled"), 0);
    const value = row(el, "pack")!.shadowRoot!.querySelector(".value")!.lastChild!;
    const date = document.createRange();
    date.setStart(value, value.textContent!.indexOf("2026"));
    date.setEnd(value, value.textContent!.length);
    expect(date.getClientRects()).toHaveLength(1);
  },
);

it.each([
  ["Galician", "gl-ES"],
  ["Basque", "eu-ES"],
])("fits at 390 in %s", async (_name, locale) => {
  await onPhone();
  setLocale(locale);
  for (const state of Object.keys(STATES) as State[]) {
    const { el, host } = await mountState(state);
    expect(host.scrollWidth, state).toBeLessThanOrEqual(host.clientWidth);
    const card = q(el, ".card")!.getBoundingClientRect();
    for (const shown of el.shadowRoot!.querySelectorAll(
      ".card .whole, .card wt-button, .card [slot=below] *",
    ))
      expect(shown.getBoundingClientRect().right, state).toBeLessThanOrEqual(card.right);
    cleanupWidgets();
  }
});

it.each(["disk-low", "not-checked"] as const)(
  "keeps the %s repair first on wide cards and tabs through the actions in order",
  async (state) => {
    const { el, host } = await mountState(state);
    host.style.width = "800px";
    const run = q(el, "[data-test=run-now]")!;
    const repair = q(el, "[data-test=mend]")!;
    const widget = q(el, "dashboard-backup-download")!;
    const download = widget.shadowRoot!.querySelector("[data-test=backup-download]")!;
    await document.fonts.ready;
    expect(repair.getBoundingClientRect().left).toBeCloseTo(widget.getBoundingClientRect().left, 0);
    expect(run.getBoundingClientRect().right).toBeLessThan(download.getBoundingClientRect().left);
    repair.focus();
    await userEvent.keyboard("{Tab}");
    expect(el.shadowRoot!.activeElement).toBe(run);
    await userEvent.keyboard("{Tab}");
    expect(widget.shadowRoot!.activeElement).toBe(download);
  },
);

it("keeps Download beside Back up now on a healthy wide card", async () => {
  const { el, host } = await mountState("all-good");
  host.style.width = "800px";
  const run = q(el, "[data-test=run-now]")!;
  const widget = q(el, "dashboard-backup-download")!;
  const download = widget.shadowRoot!.querySelector("[data-test=backup-download]")!;
  await document.fonts.ready;
  const gap = getComputedStyle(download.parentElement!).columnGap;
  expect(download.getBoundingClientRect().left - run.getBoundingClientRect().right).toBeCloseTo(
    Number.parseFloat(gap),
    0,
  );
});

it("keeps Download at the left when safe mode leaves it alone", async () => {
  const { el, host } = await mount({ status: scheduled([place("cloud")]) }, {}, { safeMode: true });
  host.style.width = "800px";
  await vi.waitFor(() => expect(first(el)).not.toBe(""));
  const widget = q(el, "dashboard-backup-download")!;
  const download = widget.shadowRoot!.querySelector("[data-test=backup-download]")!;
  expect(download.getBoundingClientRect().left).toBeCloseTo(widget.getBoundingClientRect().left, 0);
});

it("on a phone the button that mends takes a whole line above two halves, and shares one with Download alone", async () => {
  await onPhone();
  const boxes = async (state: State) => {
    const { el } = await mountState(state);
    const download = q(el, "dashboard-backup-download")!.shadowRoot!;
    await vi.waitFor(() => expect(download.querySelector("wt-button")).not.toBeNull());
    return [
      block(el, "backups")!.querySelector("[data-test=mend]"),
      q(el, "[data-test=run-now]"),
      download.querySelector("wt-button"),
    ]
      .filter((button) => button !== null)
      .map((button) => button.getBoundingClientRect());
  };
  const [mend, run, download] = await boxes("disk-low");
  expect(mend!.width).toBeCloseTo(download!.right - run!.left, 0);
  expect(run!.top).toBeGreaterThan(mend!.bottom);
  expect(run!.width).toBeCloseTo(download!.width, 0);
  cleanupWidgets();
  const [turnOn, beside] = await boxes("never-set-up");
  expect(turnOn!.top).toBe(beside!.top);
  expect(turnOn!.width).toBeCloseTo(beside!.width, 0);
});

it("says under a place that its old backups were not deleted", async () => {
  const status = scheduled([place("bucket", { pruneErrorCode: "unknown" }), place("primary")]);
  const { el } = await mount({ status });
  await vi.waitFor(() => expect(first(el)).toBe("Backups up to date"));
  expect(says(el, "scheduled")[2]).toContain("The old backups here couldn't be deleted.");
});

it("opens the location form for a disputed personal copy", async () => {
  const { el } = await mountState("copy refused");
  const opened = vi.fn();
  el.addEventListener("backup-open", (event) => opened((event as CustomEvent).detail));
  await page.getByRole("link", { name: "Change location", exact: true }).click();
  expect(opened).toHaveBeenCalledWith({ page: "continuous", ask: true });
});

it("opens the Box tab for a failed restore setup", async () => {
  const { host } = await mountState("a failed first start");
  const goTo = vi.fn();
  host.addEventListener("wt-alert-go-to", (event) => goTo((event as CustomEvent).detail));
  await page.getByRole("link", { name: "Go to Box status", exact: true }).click();
  expect(goTo).toHaveBeenCalledWith({ screen: "box-status", path: "/box-status/view/box" });
});

it("checks an unreadable list again without starting a backup", async () => {
  const runBackupNow = vi.fn();
  const { el, api } = await mount(STATES["not-checked"], { runBackupNow });
  await vi.waitFor(() => expect(first(el)).toContain("couldn't be checked"));
  const read = deferred<BackupStatusView>();
  vi.mocked(api.getBackupStatus).mockReturnValue(read.promise);
  const check = q(el, "[data-test=mend]") as WtButton;
  check.focus();
  await page.getByRole("button", { name: "Check again", exact: true }).click();
  await vi.waitFor(() => expect(check.loading).toBe(true));
  expect(el.shadowRoot!.activeElement).toBe(check);
  read.resolve(answers(STATES["not-checked"]).status!);
  await vi.waitFor(() => expect(check.loading).toBe(false));
  vi.mocked(api.getBackupStatus).mockResolvedValue(answers().status!);
  await page.getByRole("button", { name: "Check again", exact: true }).click();
  await vi.waitFor(() => expect(first(el)).toBe("Backups up to date"));
  expect(el.shadowRoot!.activeElement).toBe(q(el, "h1"));
  expect(runBackupNow).not.toHaveBeenCalled();
});
