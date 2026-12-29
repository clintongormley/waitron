import { userEvent } from "vitest/browser";
import { afterEach, beforeEach, expect, it, onTestFinished, vi } from "vitest";
import { LiveData } from "@waitron/dashboard-kit";
import { readStateCopy } from "@waitron/ui/src/i18n/read-state-strings.js";
import type { DashboardApi } from "../api/client.js";
import type { AlertView, BoxHealth } from "../api/servers-api.js";
import { codeMessage } from "../i18n/codes.js";
import { setLocale } from "../i18n/t.js";
import { switchedOff } from "../testing/backup-answers-fixture.js";
import { deferred } from "../testing/backup-settings-evidence-fixture.js";
import {
  cleanupWidgets,
  expectNoA11yViolations,
  mountWidget,
  type Theme,
} from "../widgets/test-helpers.js";
import { boxHealthSample } from "./box-status.test-helpers.js";
import "./box-status-screen.js";
import type { BoxStatusScreen } from "./box-status-screen.js";

type System = NonNullable<BoxHealth["system"]>;
const DAY = "2026-12-25";
const FIXES = "Security fixes up to 25 Dec 2026";

const system = (state: System["state"], rest: Partial<System> = {}): System => ({
  state,
  date: DAY,
  ...rest,
});
const failed = (reason: string | null, wentBack = false) => system("failed", { reason, wentBack });

const openTab = (tab: string) => history.replaceState(null, "", `/box-status/view/${tab}`);
beforeEach(() => {
  setLocale("en");
  openTab("upgrades");
});
afterEach(() => {
  cleanupWidgets();
  setLocale("en");
});

const text = (node: Element | null | undefined) =>
  node?.textContent?.replace(/\s+/g, " ").trim() ?? "";

async function open(
  first: System | undefined,
  options: {
    health?: Partial<BoxHealth>;
    api?: Partial<Record<keyof DashboardApi, unknown>>;
    alerts?: AlertView[];
    manager?: boolean;
    theme?: Theme;
  } = {},
) {
  const { manager = true } = options;
  const answer = { system: first, down: false };
  const api = {
    getBackupStatus: async () => switchedOff(),
    getBoxNetwork: vi.fn().mockRejectedValue({ code: "box_host.unavailable" }),
    getBoxUpgradeSettings: async () => ({ automatic: false, start: null, end: null }),
    getBoxShutdownStaff: async () => [],
    listAlerts: async () => ({ visible: true, alerts: options.alerts ?? [] }),
    getBoxHealth: async () => {
      if (answer.down) throw { code: "connection.failed" };
      return boxHealthSample({ ...options.health, system: answer.system });
    },
    prepareBoxSystem: vi.fn().mockResolvedValue(undefined),
    restartBoxSystem: vi.fn().mockResolvedValue(undefined),
    liveData: new LiveData(),
    ...options.api,
  } as unknown as DashboardApi;
  const { el, host } = await mountWidget<BoxStatusScreen>(
    "dashboard-box-status-screen",
    { api, canRestart: manager, canManageUpgrades: manager, canCheckClock: manager },
    options.theme,
  );
  const settle = async () => {
    for (let i = 0; i < 4; i += 1) {
      await new Promise((resolve) => setTimeout(resolve, 0));
      await el.updateComplete;
    }
  };
  await settle();
  const q = (selector: string) => el.shadowRoot!.querySelector<HTMLElement>(selector);
  return {
    el,
    host,
    api,
    q,
    settle,
    row: () => q("[data-test=row-system]"),
    words: () =>
      [...(q("[data-test=row-system] .words")?.children ?? [])].map((child) => text(child)),
    button: () => q("[data-test=row-system] .actions wt-button"),
    dialog: () =>
      q("[data-test=system-restart-dialog]") as (HTMLElement & { open: boolean }) | null,
    refused: () =>
      text(q("[data-test=system-restart-dialog]")!.shadowRoot!.querySelector("[data-error]")),
    press: async (name: string) => {
      await userEvent.click(q(`[data-test=${name}]`)!);
      await settle();
    },
    answers: async (next: System | undefined | "nothing") => {
      answer.down = next === "nothing";
      if (next !== "nothing") answer.system = next;
      api.liveData.refresh();
      await settle();
    },
  };
}

function clock() {
  let now = Date.now();
  const spy = vi.spyOn(Date, "now").mockImplementation(() => now);
  onTestFinished(() => spy.mockRestore());
  return (ms: number) => (now += ms);
}

const RAN_BEFORE = "The box is running the system it had before.";

it.each<[string, System, string[], string | null]>([
  ["1 available", system("available"), ["Update available", FIXES], "Prepare update"],
  [
    "2 preparing",
    system("preparing", { step: 2 }),
    ["Preparing the update · step 2 of 4", "Tills keep selling."],
    null,
  ],
  ["3 ready", system("ready"), ["The update is ready", FIXES], "Update and restart"],
  ["5 restarting", system("restarting"), ["Updating", FIXES], null],
  ["6 checking", system("checking"), ["Checking the update", "The box may restart again."], null],
  ["7 updated", system("updated"), ["Updated", FIXES], null],
  [
    "8 went back",
    failed("container", true),
    ["The update did not work: Waitron did not start.", RAN_BEFORE, "Update available", FIXES],
    "Prepare update",
  ],
  [
    "9 refused",
    failed("fetch"),
    ["Update available", FIXES, "The update could not be downloaded."],
    "Prepare update",
  ],
])("draws %s as the third row of Upgrades", async (_, state, words, button) => {
  const {
    el,
    row,
    words: drawn,
    button: drawnButton,
  } = await open(state, {
    health: {
      lastOfferedUpgrade: {
        attemptId: "a",
        finishedAt: "2026-10-21T03:10:00.000Z",
        fromVersion: "1.3.0",
        toVersion: "1.4.0",
        status: "upgraded",
      },
    },
  });
  expect(
    [...el.shadowRoot!.querySelectorAll("[slot=upgrades] li .name")].map((name) => text(name)),
  ).toEqual(["Waitron version", "Automatic upgrades", "Box system"]);
  expect(drawn()).toEqual(words);
  expect(row()!.querySelector(".words")!.getAttribute("role")).toBe("status");
  expect(drawnButton() && text(drawnButton())).toBe(button);
  const bad = state.state === "failed";
  expect(row()!.querySelector(".dot")?.className).toBe(bad ? "dot attention" : undefined);
  expect(el.shadowRoot!.querySelector("wt-tabs")!.items[2]!.accessibleLabel).toBe(
    bad ? "Upgrades, Needs attention" : "Upgrades",
  );
});

it("asks before it restarts the box, and Stop leaves everything as it is", async () => {
  const { api, dialog, press, words } = await open(system("ready"));
  expect(dialog()!.open).toBe(false);
  await press("system-action");
  expect(dialog()!.open).toBe(true);
  expect(dialog()!.getAttribute("heading")).toBe("Update and restart the box?");
  expect(text(dialog()!.querySelector("p"))).toBe(
    "Every till stops selling until the box has started again. If the update does not work, the box goes back to the system it has now.",
  );
  expect([...dialog()!.querySelectorAll("wt-button")].map((button) => text(button))).toEqual([
    "Stop",
    "Update and restart",
  ]);
  await press("system-restart-stop");
  expect(dialog()!.open).toBe(false);
  expect(api.restartBoxSystem).not.toHaveBeenCalled();
  expect(words()).toEqual(["The update is ready", FIXES]);
});

it("shows no row when the box has nothing to say, nor to a person who may not press", async () => {
  expect((await open(undefined)).row()).toBeNull();
  const other = await open(failed("fetch"), { manager: false });
  expect(other.row()).toBeNull();
  expect(other.dialog()).toBeNull();
  expect(other.el.shadowRoot!.querySelector("wt-tabs")!.items[2]!.accessibleLabel).toBe("Upgrades");
});

it.each([
  ["fetch", "The update could not be downloaded."],
  ["space", "There is not enough disk space for the update."],
  ["upgrade_pending", "A Waitron upgrade has not finished."],
  [
    "chip",
    "The update could not be prepared: the disk was opened with the master key when the box last started.",
  ],
  ["install", "The update could not be prepared."],
  ["restart", "The update could not be prepared."],
  ["constructor", "The update could not be prepared."],
  [null, "The update could not be prepared."],
])("says what failed while preparing: %s", async (reason, sentence) => {
  const { words } = await open(failed(reason));
  expect(words()[2]).toBe(sentence);
});

it.each([
  ["docker", ": Waitron did not start."],
  ["waitron", ": Waitron did not start."],
  ["network", ": the box had no network."],
  ["clock", ": the box could not check its time over the internet."],
  ["disk", ": the new system did not start."],
  ["start", ": the new system did not start."],
  [null, "."],
])("says what failed in the trial: %s", async (reason, end) => {
  const { words } = await open(failed(reason, true));
  expect(words()[0]).toBe("The update did not work" + end);
});

it("shows the button working until the box accepts, then the first step", async () => {
  const accepted = deferred<void>();
  const { api, button, press, words, answers } = await open(system("available"), {
    api: { prepareBoxSystem: vi.fn(() => accepted.promise) },
  });
  await press("system-action");
  expect(button()!.hasAttribute("loading")).toBe(true);
  button()!.click();
  expect(api.prepareBoxSystem).toHaveBeenCalledOnce();
  expect(words()).toEqual(["Update available", FIXES]);
  accepted.resolve();
  await answers(system("available"));
  expect(words()).toEqual(["Preparing the update · step 1 of 4", "Tills keep selling."]);
  await answers(system("preparing", { step: 3 }));
  expect(words()[0]).toBe("Preparing the update · step 3 of 4");
  await answers(system("available"));
  expect(words()[0]).toBe("Update available");
});

it("does not repeat an old failure while a new preparation starts, but not for ever", async () => {
  const pass = clock();
  const { press, words, answers } = await open(failed("fetch"));
  await press("system-action");
  await answers(failed("fetch"));
  expect(words()[0]).toBe("Preparing the update · step 1 of 4");
  await answers(failed("space"));
  expect(words()[2]).toBe("There is not enough disk space for the update.");
  await press("system-action");
  pass(30_000);
  await answers(failed("space"));
  expect(words()[2]).toBe("There is not enough disk space for the update.");
});

it("says in the row why the box refused to prepare, until a preparation starts", async () => {
  const prepareBoxSystem = vi
    .fn()
    .mockRejectedValueOnce({ code: "box_host.busy" })
    .mockRejectedValue({ code: "box_host.failed", params: { reason: "failed" } });
  const { el, press, words, answers, row, button } = await open(failed("container", true), {
    api: { prepareBoxSystem },
  });
  await press("system-action");
  expect(words().at(-1)).toBe(codeMessage("box_host.busy"));
  await answers(failed("container", true));
  expect(words()).toHaveLength(5);
  expect(el.shadowRoot!.activeElement).toBe(button());
  await press("system-action");
  expect(words().at(-1)).toBe("The update could not be prepared.");
  // Somebody else's press was accepted.
  await answers(system("preparing", { step: 1 }));
  expect(row()!.querySelector("[role=alert]")).toBeNull();
  await answers(system("available"));
  expect(words()).toEqual(["Update available", FIXES]);
});

it("moves focus to the row's name when Prepare update goes", async () => {
  const { el, press, answers, row } = await open(system("available"));
  await press("system-action");
  await answers(system("preparing", { step: 1 }));
  expect(el.shadowRoot!.activeElement).toBe(row()!.querySelector(".name"));
});

it("moves focus to the page's heading when the row goes with its button", async () => {
  const { el, q, answers } = await open(system("available"));
  q("[data-test=system-action]")!.focus();
  await answers(undefined);
  expect(el.shadowRoot!.activeElement).toBe(q("h1"));
});

it("shows Updating before the next read, and the box's own restarting sentence", async () => {
  const pass = clock();
  const { el, press, dialog, words, answers, row, q } = await open(system("ready"));
  await press("system-action");
  await press("system-restart-confirm");
  await expect.poll(() => el.shadowRoot!.activeElement).toBe(row()!.querySelector(".name"));
  expect(dialog()!.open).toBe(false);
  // The box checks itself for up to a minute before it writes down that it restarts.
  pass(60_000);
  await answers(system("ready"));
  expect(words()).toEqual(["Updating", FIXES]);
  expect(text(q("[data-test=box-restart-done]"))).toBe("The box is restarting.");
  expect(q("[data-test=box-restart]")).toBeNull();
  await answers(system("restarting"));
  expect(q("[data-test=box-restart-done]")).not.toBeNull();
  await answers("nothing");
  expect(words()).toEqual(["Updating", FIXES]);
  expect(text(q("[data-test=load-error]"))).toContain(readStateCopy("en").unreachable);
  expect(Number(getComputedStyle(row()!).opacity)).toBeLessThan(1);
  await answers(system("checking"));
  expect(words()[0]).toBe("Checking the update");
  expect(getComputedStyle(row()!).opacity).toBe("1");
  expect(q("[data-test=box-restart-done]")).toBeNull();
});

it("ends Updating at a failure, and two minutes on when the box never restarted", async () => {
  const pass = clock();
  const { press, words, answers, q } = await open(system("ready"));
  await press("system-action");
  await press("system-restart-confirm");
  await answers(failed("restart"));
  expect(words()[2]).toBe("The update could not be prepared.");
  expect(q("[data-test=box-restart-done]")).toBeNull();
  await answers(system("ready"));
  await press("system-action");
  await press("system-restart-confirm");
  pass(120_000);
  await answers(system("ready"));
  expect(words()[0]).toBe("The update is ready");
  expect(q("[data-test=box-restart]")).not.toBeNull();
});

it.each([
  [{ code: "box_system.upgrade_pending" }, "A Waitron upgrade has not finished."],
  [{ code: "box_host.failed", params: { reason: "not_ready" } }, codeMessage("not.known", "en")],
  [{ code: "box_host.unavailable" }, codeMessage("not.known", "en")],
])("keeps a refusal in the window and the copy ready: %o", async (error, sentence) => {
  const { press, dialog, refused, words, q } = await open(system("ready"), {
    api: { restartBoxSystem: vi.fn().mockRejectedValue(error) },
  });
  await press("system-action");
  await press("system-restart-confirm");
  expect(dialog()!.open).toBe(true);
  expect(refused()).toBe(sentence);
  expect(words()).toEqual(["The update is ready", FIXES]);
  expect(q("[data-test=box-restart-done]")).toBeNull();
  await press("system-restart-stop");
  await press("system-action");
  expect(refused()).toBe("");
});

it("greys Restart the box and Shut down this box only while the box checks itself", async () => {
  const { q, answers } = await open(system("checking"), {
    health: { shutdown: { phase: "idle", available: true } },
  });
  const greyed = () =>
    ["box-restart", "box-shutdown"].map((name) =>
      q(`[data-test=${name}]`)!.hasAttribute("disabled"),
    );
  expect(greyed()).toEqual([true, true]);
  await answers(system("updated"));
  expect(greyed()).toEqual([false, false]);
});

it.each([system("available"), system("ready"), failed("fetch")])(
  "has no button while the box is stopped: $state",
  async (state) => {
    const { row, button } = await open(state, {
      health: { shutdown: { phase: "checking", available: true } },
    });
    expect(row()).not.toBeNull();
    expect(button()).toBeNull();
  },
);

const updateAlert = (code: string): AlertView => ({
  key: code,
  kind: "ongoing",
  code,
  params: {},
  severity: "warning",
  since: "2026-10-22T19:00:00.000Z",
  area: "box",
  screen: "box-status",
});

it.each(["upgrade.system_available", "upgrade.system_waiting"])(
  "leaves %s to the Box system row, without a dot or a Waitron version row",
  async (code) => {
    const { el, row, q, words } = await open(system("available"), { alerts: [updateAlert(code)] });
    expect(words()).toEqual(["Update available", FIXES]);
    expect(row()!.querySelector(".dot")).toBeNull();
    expect(q("[data-test=row-upgrade]")).toBeNull();
    expect(q("[data-test=other]")).toBeNull();
    expect(el.shadowRoot!.querySelector("wt-tabs")!.items[2]!.accessibleLabel).toBe("Upgrades");
  },
);

it("counts an update's alert among the others while the row is not there", async () => {
  const { q } = await open(undefined, { alerts: [updateAlert("upgrade.system_available")] });
  expect(q("[data-test=row-upgrade]")).toBeNull();
  expect(q("[data-test=other]")).not.toBeNull();
});

for (const theme of ["light", "dark"] as const)
  it(`has no accessibility violations (${theme})`, async () => {
    const { host, answers, press } = await open(system("available"), { theme });
    for (const state of [
      system("available"),
      system("preparing", { step: 2 }),
      system("checking"),
      failed("container", true),
      failed("fetch"),
      system("ready"),
    ]) {
      await answers(state);
      await expectNoA11yViolations(host);
    }
    await press("system-action");
    await expectNoA11yViolations(host);
  });
