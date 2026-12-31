import { userEvent } from "vitest/browser";
import { afterEach, beforeEach, expect, it, onTestFinished, vi } from "vitest";
import { LiveData } from "@waitron/dashboard-kit";
import type { WtDialog } from "@waitron/ui/src/components/wt-dialog.js";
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

beforeEach(() => {
  setLocale("en");
  history.replaceState(null, "", "/box-status/view/upgrades");
});
afterEach(() => {
  cleanupWidgets();
  setLocale("en");
});

const text = (node: Element | null | undefined) =>
  node?.textContent?.replace(/\s+/g, " ").trim() ?? "";

interface Options {
  health?: Partial<BoxHealth>;
  api?: Partial<Record<keyof DashboardApi, unknown>>;
  alerts?: AlertView[];
  manager?: boolean;
  theme?: Theme;
}

async function open(
  first: System | undefined,
  { health = {}, api: calls = {}, alerts = [], manager = true, theme }: Options = {},
) {
  let system = first;
  let down = false;
  const api = {
    getBackupStatus: async () => switchedOff(),
    getBoxNetwork: vi.fn().mockRejectedValue({ code: "box_host.unavailable" }),
    getBoxUpgradeSettings: async () => ({ automatic: false, start: null, end: null }),
    getBoxShutdownStaff: async () => [],
    listAlerts: async () => ({ visible: true, alerts }),
    getBoxHealth: async () => {
      if (down) throw { code: "connection.failed" };
      return boxHealthSample({ ...health, system });
    },
    prepareBoxSystem: vi.fn().mockResolvedValue(undefined),
    restartBoxSystem: vi.fn().mockResolvedValue(undefined),
    liveData: new LiveData(),
    ...calls,
  } as unknown as DashboardApi;
  const { el, host } = await mountWidget<BoxStatusScreen>(
    "dashboard-box-status-screen",
    { api, canRestart: manager, canManageUpgrades: manager, canCheckClock: manager },
    theme,
  );
  const settle = async () => {
    for (let i = 0; i < 4; i += 1) {
      await new Promise((resolve) => setTimeout(resolve, 0));
      await el.updateComplete;
    }
  };
  await settle();
  const q = (selector: string) => el.shadowRoot!.querySelector<HTMLElement>(selector);
  const dialog = () => q("[data-test=system-restart-dialog]") as WtDialog | null;
  return {
    el,
    host,
    api,
    q,
    dialog,
    row: () => q("[data-test=row-system]"),
    words: () => [...(q("[data-test=row-system] .words")?.children ?? [])].map(text),
    button: () => q("[data-test=row-system] .actions wt-button"),
    refused: () => text(dialog()!.shadowRoot!.querySelector("[data-error]")),
    upgradesTab: () => el.shadowRoot!.querySelector("wt-tabs")!.items[2]!.accessibleLabel,
    press: async (name: string) => {
      await userEvent.click(q(`[data-test=${name}]`)!);
      await settle();
    },
    answers: async (next: System | undefined | "nothing") => {
      down = next === "nothing";
      if (next !== "nothing") system = next;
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

const RESTARTING = "The box is restarting.";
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
  ["5 restarting", system("restarting"), ["Updating", RESTARTING], null],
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
  const at = await open(state, {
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
  const names = [...at.el.shadowRoot!.querySelectorAll("[slot=upgrades] li .name")].map(text);
  expect(names).toEqual(["Waitron version", "Automatic upgrades", "Box system"]);
  expect(at.words()).toEqual(words);
  expect(at.row()!.querySelector(".words")!.getAttribute("role")).toBe("status");
  expect(at.button() && text(at.button())).toBe(button);
  const bad = state.state === "failed";
  expect(at.row()!.querySelector(".dot")?.className).toBe(bad ? "dot attention" : undefined);
  expect(at.upgradesTab()).toBe(bad ? "Upgrades, Needs attention" : "Upgrades");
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
  const buttons = [...dialog()!.querySelectorAll("wt-button")].map(text);
  expect(buttons).toEqual(["Stop", "Update and restart"]);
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
  expect(other.upgradesTab()).toBe("Upgrades");
});

it.each([
  ["space", false, "There is not enough disk space for the update."],
  ["upgrade_pending", false, "A Waitron upgrade has not finished."],
  [
    "chip",
    false,
    "The update could not be prepared: the disk was opened with the master key when the box last started.",
  ],
  ["not_running", false, "The box could not be restarted."],
  ["busy", false, codeMessage("box_host.busy")],
  ["constructor", false, "The update could not be prepared."],
  [null, false, "The update could not be prepared."],
  ["docker", true, "The update did not work: Waitron did not start."],
  ["waitron", true, "The update did not work: Waitron did not start."],
  ["network", true, "The update did not work: the box had no network."],
  ["clock", true, "The update did not work: the box could not check its time over the internet."],
  ["start", true, "The update did not work: the new system did not start."],
  [null, true, "The update did not work."],
])("says what failed: %s, on trial: %s", async (reason, wentBack, sentence) => {
  expect((await open(failed(reason, wentBack))).words()[wentBack ? 0 : 2]).toBe(sentence);
});

it("shows the button working until the box accepts, then the first step, and moves focus when the button or the row goes", async () => {
  const accepted = deferred<void>();
  const { el, q, api, button, press, words, answers } = await open(system("available"), {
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
  expect(el.shadowRoot!.activeElement).toBe(q("[data-test=row-system] .name"));
  await answers(system("preparing", { step: 3 }));
  expect(words()[0]).toBe("Preparing the update · step 3 of 4");
  await answers(system("available"));
  expect(words()[0]).toBe("Update available");
  button()!.focus();
  await answers(undefined);
  expect(el.shadowRoot!.activeElement).toBe(q("h1"));
});

it("does not repeat an old failure while a new preparation starts, but not for ever", async () => {
  const pass = clock();
  const { press, words, answers, upgradesTab } = await open(failed("fetch"));
  await press("system-action");
  await answers(failed("fetch"));
  expect([words()[0], upgradesTab()]).toEqual(["Preparing the update · step 1 of 4", "Upgrades"]);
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

it("shows Updating before the next read, and the box's own restarting sentence", async () => {
  const pass = clock();
  const { el, press, dialog, words, answers, row, q } = await open(system("ready"));
  await press("system-action");
  await press("system-restart-confirm");
  await expect.poll(() => el.shadowRoot!.activeElement).toBe(row()!.querySelector(".name"));
  expect(dialog()!.open).toBe(false);
  pass(29_999);
  await answers(system("ready"));
  expect(words()).toEqual(["Updating", RESTARTING]);
  expect(text(q("[data-test=box-restart-done]"))).toBe(RESTARTING);
  expect(q("[data-test=box-restart]")).toBeNull();
  await answers(system("restarting"));
  expect(q("[data-test=box-restart-done]")).not.toBeNull();
  await answers("nothing");
  expect(words()).toEqual(["Updating", RESTARTING]);
  expect(text(q("[data-test=load-error]"))).toContain(readStateCopy("en").unreachable);
  expect(getComputedStyle(row()!).opacity).toBe("1");
  await answers(system("checking"));
  expect(words()[0]).toBe("Checking the update");
  expect(q("[data-test=box-restart-done]")).toBeNull();
  await answers("nothing");
  expect(Number(getComputedStyle(row()!).opacity)).toBeLessThan(1);
});

it("ends Updating at a failure, and half a minute on when the box never restarted", async () => {
  const pass = clock();
  const { press, words, answers, q } = await open(system("ready"));
  await press("system-action");
  await press("system-restart-confirm");
  await answers(failed("restart"));
  expect(words()[2]).toBe("The box could not be restarted.");
  expect(q("[data-test=box-restart-done]")).toBeNull();
  await answers(system("ready"));
  await press("system-action");
  await press("system-restart-confirm");
  pass(30_000);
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

it("greys Restart the box and Shut down this box, and closes their questions, only while the box checks itself", async () => {
  const staff = deferred<never[]>();
  const { el, q, answers } = await open(system("restarting"), {
    health: { shutdown: { phase: "idle", available: true } },
    api: { getBoxShutdownStaff: vi.fn().mockResolvedValueOnce([]).mockReturnValue(staff.promise) },
  });
  const buttons = () => ["box-restart", "box-shutdown"].map((name) => q(`[data-test=${name}]`)!);
  const greyed = () => buttons().map((button) => button.hasAttribute("disabled"));
  const asked = () => el.shadowRoot!.querySelectorAll("wt-dialog[open]").length;
  for (const button of buttons()) button.click();
  await answers(system("restarting"));
  expect(asked()).toBe(2);
  await answers(system("checking"));
  expect([asked(), ...greyed()]).toEqual([0, true, true]);
  await answers(system("updated"));
  expect(greyed()).toEqual([false, false]);
  buttons()[1]!.click();
  await answers(system("checking"));
  staff.resolve([]);
  await expect.poll(() => buttons()[1]!.hasAttribute("loading")).toBe(false);
  expect(asked()).toBe(0);
});

it("has no button while the box is stopped", async () => {
  const { row, button } = await open(system("ready"), {
    health: { shutdown: { phase: "checking", available: true } },
  });
  expect(row()).not.toBeNull();
  expect(button()).toBeNull();
});

const updateAlert = (code: string): AlertView => ({
  key: code,
  kind: "ongoing",
  code,
  params: {},
  severity: "warning",
  since: null,
  area: "box",
  screen: "box-status",
});

it.each(["upgrade.system_available", "upgrade.system_waiting"])(
  "leaves %s to the Box system row, without a dot or a Waitron version row",
  async (code) => {
    const alerts = [updateAlert(code)];
    const { upgradesTab, row, q, words } = await open(system("available"), { alerts });
    expect(words()).toEqual(["Update available", FIXES]);
    expect(row()!.querySelector(".dot")).toBeNull();
    expect(q("[data-test=row-upgrade]")).toBeNull();
    expect(q("[data-test=other]")).toBeNull();
    expect(upgradesTab()).toBe("Upgrades");
  },
);

it("puts a spare box's failed upgrade and old system in the Spare box row, not in Box system", async () => {
  const spare = {
    peerNodeId: "spare",
    state: "following" as const,
    generation: "g",
    appliedTXID: "2",
    uploadedTXID: "2",
    lagMs: 0,
    lastAppliedAt: null,
    clockAt: null,
  };
  const alerts = [
    {
      ...updateAlert("spare.upgrade_failed"),
      params: { toVersion: "1.3.0", runningVersion: "1.2.2" },
    },
    updateAlert("spare.system_behind"),
  ];
  const { q, row, words } = await open(system("available"), { alerts, health: { spare } });
  const behind = q("[data-test=row-spare]")!;
  expect(text(behind)).toContain(
    "The spare box could not be upgraded to Waitron 1.3.0. It still runs 1.2.2.",
  );
  expect(text(behind)).toContain("The spare box's own system is missing security fixes.");
  expect(behind.querySelector(".dot")?.className).toBe("dot attention");
  expect(words()).toEqual(["Update available", FIXES]);
  expect(row()!.querySelector(".dot")).toBeNull();
  expect(q("[data-test=row-disk] .dot")?.className).not.toContain("attention");
  expect(q("[data-test=other]")).toBeNull();
});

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
