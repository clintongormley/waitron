import { LiveData } from "@waitron/dashboard-kit";
import { readStateCopy } from "@waitron/ui/src/i18n/read-state-strings.js";
import type { WtButton, WtMenuRow } from "@waitron/ui";
import { afterEach, beforeEach, expect, it, onTestFinished, vi } from "vitest";
import { page, userEvent } from "vitest/browser";
import type { BackupStatusView } from "../api/backup-api.js";
import type { DashboardApi } from "../api/client.js";
import { codeMessage } from "../i18n/codes.js";
import { setLocale, t } from "../i18n/t.js";
import {
  ACTIVE,
  NOW,
  STATES,
  answers,
  pack,
  place,
  scheduled,
  type Given,
  type State,
} from "../testing/backup-answers-fixture.js";
import { idle } from "../testing/backup-download-fixture.js";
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
  const { status, stream, pack, alerts, demo } = answers(given);
  const api = {
    getBackupStatus: vi.fn().mockResolvedValue(status),
    getStreamSettings: vi.fn().mockResolvedValue(stream),
    getRecoveryPackStatus: vi.fn().mockResolvedValue(pack),
    listAlerts: vi.fn().mockResolvedValue(alerts),
    getBackupDownload: vi.fn().mockResolvedValue(idle),
    liveData: new LiveData(),
    ...overrides,
  } as unknown as DashboardApi;
  const { el, host } = await mountWidget<BackupFrontPage>("dashboard-backup-front", {
    api,
    canManage: true,
    canDownload: true,
    onboardingIntent: demo ? "demo" : "live",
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
const refusal = (el: BackupFrontPage) => words(q(el, ".form-message"));
/** The page's own buttons, a filled one starred, and "Download" for lane C's. */
const buttons = (el: BackupFrontPage) => [
  ...[...el.shadowRoot!.querySelectorAll<WtButton>(".card wt-button")].map(
    (button) => `${words(button)}${button.variant === "primary" ? "*" : ""}`,
  ),
  ...(q(el, "dashboard-backup-download") ? ["Download"] : []),
];
const row = (el: BackupFrontPage, name: string) =>
  q(el, `wt-menu-row[data-test=row-${name}]`) as WtMenuRow | null;
/** A row's name and value, then what stands under it. */
const says = (el: BackupFrontPage, name: string) => {
  const found = row(el, name)!;
  return [found.label, String(found.value), parts(found.querySelector("[slot=below]"))];
};
const link = (found: WtMenuRow) => found.shadowRoot!.querySelector("a");

it("says backups are up to date, with each copy's time, and offers no button to mend anything", async () => {
  const { el } = await mountState("all-good");
  expect(first(el)).toBe("Backups up to date");
  expect(q(el, "dashboard-status-dot")!.getAttribute("tone")).toBe("success");
  expect(buttons(el)).toEqual(["Back up now", "Download"]);
  expect(says(el, "continuous")).toEqual(["Continuous copy", "Today 12:30", ""]);
  expect(says(el, "scheduled")).toEqual(["Scheduled backup", "Today 01:52", ""]);
  expect(says(el, "pack")).toEqual(["Recovery pack", "Made 20 Dec", ""]);
});

it("each row is a link to its page", async () => {
  const { el } = await mountState("all-good");
  const opened = vi.fn();
  el.addEventListener("backup-open", (event) => opened((event as CustomEvent).detail));
  q(el, "wt-disclosure")!.shadowRoot!.querySelector("button")!.click();
  for (const name of ["continuous", "scheduled", "pack", "keys", "export"]) {
    const anchor = link(row(el, name)!)!;
    expect(anchor.getAttribute("href")).toBe(`/backup/view/${name}`);
    anchor.click();
    expect(opened).toHaveBeenLastCalledWith({ page: name, ask: false });
  }
  expect(link(row(el, "guide")!)!.getAttribute("href")).toBe("/help/en/backups");
});

it("a spare box's row opens nothing", async () => {
  const { el } = await mountState("spare-paired");
  expect(says(el, "continuous").slice(0, 2)).toEqual(["Copy on the spare box", "Today 12:30"]);
  expect(link(row(el, "continuous")!)).toBeNull();
  const time = (name: string) =>
    row(el, name)!.shadowRoot!.querySelector(".value")!.getBoundingClientRect().right;
  expect(time("continuous")).toBeCloseTo(time("scheduled"), 0);
});

it("gives each place its own time, badge and reason when one is at fault", async () => {
  const { el } = await mountState("failed");
  expect(says(el, "scheduled")).toEqual([
    "Scheduled backup",
    "",
    "Off-box storage Yesterday 01:52 Failed The storage did not answer in time. On this box Today 01:52",
  ]);
  expect(buttons(el)).toEqual(["Back up now*", "Download"]);
});

it.each<[State, string[]]>([
  [
    "continuous-stopped",
    [
      "Continuous copy",
      "Yesterday 01:52",
      "Stopped New changes are not reaching it. The box could not start the copy.",
    ],
  ],
  ["continuous-starting", ["Continuous copy", "Starting", ""]],
  ["never-set-up", ["Continuous copy", "Not configured", ""]],
])("the continuous copy's row, %s", async (state, expected) => {
  const { el } = await mountState(state);
  expect(says(el, "continuous")).toEqual(expected);
});

it.each<[State | Given, string[]]>([
  ["never-set-up", ["Not made yet", ""]],
  ["pack-old", ["Made 20 Dec", "Out of date It does not say where your copies are now."]],
  ["pack-keep", ["Made 20 Dec", "Older backups open only with the packs from before 20 Dec."]],
])("the recovery pack's row, %s", async (state, expected) => {
  const { el } = await mountState(state as State);
  expect(says(el, "pack").slice(1)).toEqual(expected);
});

it.each<[State, string[], string | null]>([
  ["never-set-up", ["Turn on backups*", "Download"], "/backup/view/scheduled"],
  ["key-refused", ["Change destination*", "Back up now", "Download"], "/backup/view/scheduled"],
  ["location-refused", ["Change location*", "Back up now", "Download"], "/backup/view/continuous"],
  ["pack-old", ["Print*", "Back up now", "Download"], "/backup/view/pack?recovery-pack=make"],
  [
    "no-master-key",
    ["Make a new master key*", "Back up now"],
    "/backup/view/pack?recovery-pack=make",
  ],
  ["new key not loaded", ["Keys and backup check", "Back up now"], "/backup/view/keys"],
  ["disk-low", ["Go to Box status", "Back up now", "Download"], "/box-status"],
  ["alert-no-row", ["Go to Alerts", "Back up now", "Download"], "/alerts"],
  ["continuous-stopped", ["Start the copy again*", "Back up now", "Download"], null],
  ["scheduled-off", ["Download"], null],
  ["not-main-box", [], null],
])("%s offers its buttons", async (state, expected, href) => {
  const { el } = await mountState(state);
  expect(buttons(el)).toEqual(expected);
  expect(
    q(el, "[data-test=mend]")?.shadowRoot!.querySelector("a")?.getAttribute("href") ?? null,
  ).toBe(href);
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

it("opens the pack's window and the copy's form for the buttons that need them", async () => {
  for (const [state, name] of [
    ["pack-old", "pack"],
    ["location-refused", "continuous"],
  ] as const) {
    const { el } = await mountState(state);
    const opened = vi.fn();
    el.addEventListener("backup-open", (event) => opened((event as CustomEvent).detail));
    q(el, "[data-test=mend]")!.shadowRoot!.querySelector("a")!.click();
    expect(opened).toHaveBeenCalledWith({ page: name, ask: true });
  }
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
  await vi.waitFor(() => expect(first(el)).toBe("Backups up to date"));
  expect(refusal(el)).toBe("");
});

it("Back up now turns to Backing up, with when it started, until the backup ends", async () => {
  const request = deferred<void>();
  const runBackupNow = vi.fn(() => request.promise);
  const { el, api } = await mount({}, { runBackupNow });
  const run = () => q(el, "[data-test=run-now]") as WtButton;
  await vi.waitFor(() => expect(run()).not.toBeNull());
  run().click();
  await vi.waitFor(() => expect(run().loading).toBe(true));
  expect(words(run())).toBe("Backing up…");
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

it("a refused Back up now is the red line above the buttons", async () => {
  const runBackupNow = vi.fn().mockRejectedValue({ code: "backup.run_in_progress" });
  const { el } = await mount(STATES["pack-old"], { runBackupNow });
  await page.getByRole("button", { name: "Back up now", exact: true }).click();
  await vi.waitFor(() => expect(refusal(el)).toBe(codeMessage("backup.run_in_progress")));
  const line = q(el, ".form-message")!.getBoundingClientRect();
  expect(line.top).toBeGreaterThan(
    q(el, "[data-test=backup-first-line]")!.getBoundingClientRect().top,
  );
  expect(line.bottom).toBeLessThan(q(el, "[data-test=mend]")!.getBoundingClientRect().top);
});

it.each<[string, Given, Partial<BackupFrontPage>, boolean]>([
  ["an administrator", {}, {}, true],
  ["an administrator where backups are off", STATES.off, {}, true],
  ["no manager", {}, { canDownload: false }, false],
  ["nobody on a spare", STATES["not-main-box"], {}, false],
])("offers Download to %s", async (_who, given, props, offered) => {
  const { el, api } = await mount(given, {}, props);
  await vi.waitFor(() => expect(first(el)).not.toBe(""));
  expect(q(el, "dashboard-backup-download") !== null).toBe(offered);
  expect(vi.mocked(api.getBackupDownload).mock.calls.length > 0).toBe(offered);
});

it("leaves Download out with no master key, and still says when a running backup started", async () => {
  const { el } = await mount({ ...STATES["no-master-key"], ...STATES.running });
  await vi.waitFor(() => expect(first(el)).toBe("No master key"));
  expect(buttons(el)).toEqual(["Make a new master key*", "Backing up…"]);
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
    given.demo !== true && first(el) !== "The main box makes the backups",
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

it("one failed-load panel replaces the card, and Try again repeats only the reads that failed", async () => {
  const down = { code: "connection.failed" };
  const status = deferred<BackupStatusView>();
  const getBackupStatus = vi.fn().mockRejectedValueOnce(down).mockReturnValueOnce(status.promise);
  const listAlerts = vi.fn().mockRejectedValueOnce(down).mockResolvedValue(answers().alerts);
  const { el, api } = await mount({}, { getBackupStatus, listAlerts });
  const panels = () => el.shadowRoot!.querySelectorAll("[data-first-read-failed]");
  await vi.waitFor(() => expect(panels()).toHaveLength(1));
  expect(words(q(el, "[role=alert]"))).toBe(readStateCopy("en-GB").unreachable);
  expect(first(el)).toBe("");
  expect(says(el, "pack")[1]).toBe("Made 20 Dec");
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

it("offers an administrator's sign-in beside a Back up now refused for want of rights", async () => {
  const runBackupNow = vi.fn().mockRejectedValue({ code: "authorization.not_permitted" });
  const { el } = await mount({}, { runBackupNow });
  await page.getByRole("button", { name: "Back up now", exact: true }).click();
  await vi.waitFor(() => expect(q(el, "[data-test=backup-admin-sign-in]")).not.toBeNull());
  expect(first(el)).toBe("Backups up to date");
});

it("fits at 390 in Galician", async () => {
  const [width, height] = [innerWidth, innerHeight];
  onTestFinished(() => page.viewport(width, height));
  await page.viewport(390, 844);
  setLocale("gl-ES");
  for (const state of Object.keys(STATES) as State[]) {
    const { el, host } = await mountState(state);
    expect(host.scrollWidth, state).toBeLessThanOrEqual(host.clientWidth);
    const card = q(el, ".card")!.getBoundingClientRect();
    for (const shown of el.shadowRoot!.querySelectorAll(".card wt-button, .card [slot=below] *"))
      expect(shown.getBoundingClientRect().right, state).toBeLessThanOrEqual(card.right);
    cleanupWidgets();
  }
});

it("on a phone the button that mends takes a whole line above two halves, and shares one with Download alone", async () => {
  const [width, height] = [innerWidth, innerHeight];
  onTestFinished(() => page.viewport(width, height));
  await page.viewport(390, 844);
  const boxes = async (state: State) => {
    const { el } = await mountState(state);
    const download = q(el, "dashboard-backup-download")!.shadowRoot!;
    await vi.waitFor(() => expect(download.querySelector("wt-button")).not.toBeNull());
    return [
      q(el, "[data-test=mend]"),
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

it("lists off-box storage as not configured when every copy is on this box", async () => {
  const { el } = await mountState("only-on-box");
  expect(says(el, "scheduled")[2]).toBe("Off-box storage Not configured On this box Today 01:52");
  expect(buttons(el)).toEqual(["Back up now", "Download"]);
});

it("says under a place that its old backups were not deleted", async () => {
  const status = scheduled(
    [place("bucket", { pruneErrorCode: "unknown" }), place("primary")],
    ACTIVE,
  );
  const { el } = await mount({ status });
  await vi.waitFor(() => expect(first(el)).toBe("Backups up to date"));
  expect(says(el, "scheduled")[2]).toContain("Old backups here could not be removed.");
});
