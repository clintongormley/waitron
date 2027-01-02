import { deferred } from "../testing/backup-settings-evidence-fixture.js";
import { place, scheduled, switchedOff, unusable } from "../testing/backup-answers-fixture.js";
import { boxHealthSample as health } from "./box-status.test-helpers.js";
import { page, userEvent } from "vitest/browser";
import { setHelpMode } from "@waitron/ui";
import {
  filingRefusalAlert,
  filingSummaryAlert,
} from "@waitron/dashboard-modules/src/testing/fiscal-filing.js";
import { afterEach, beforeEach, describe, expect, it, onTestFinished, vi } from "vitest";
import { LiveData, formatBytes } from "@waitron/dashboard-kit";
import type { DashboardApi } from "../api/client.js";
import type { AlertView, AlertsResponse, BoxHealth, FreedSpaceView } from "../api/servers-api.js";
import { formatAbsoluteTime } from "@waitron/shared";
import { formatRecentMinute } from "../date-utils.js";
import { alertMessage } from "../i18n/alerts.js";
import { CODE_MESSAGES, codeMessage } from "../i18n/codes.js";
import { currentLocale, fill, setLocale, t } from "../i18n/t.js";
import { es, regionalDashboardCatalogues } from "../i18n/strings.js";
import { cleanupWidgets, mountWidget, timesAcrossLines } from "../widgets/test-helpers.js";
import { goToLabel } from "../widgets/alert-format.js";
import { readStateCopy } from "@waitron/ui/src/i18n/read-state-strings.js";
import { guideHref } from "../help-guide.js";
import "./box-status-screen.js";
import type { BoxStatusScreen } from "./box-status-screen.js";

function openTab(tab: "box" | "selling" | "upgrades") {
  history.replaceState(null, "", "/box-status/view/" + tab);
}

beforeEach(() => {
  setLocale("en");
  openTab("box");
});
afterEach(() => {
  cleanupWidgets();
  setLocale("en");
});

function alert(code: string, area: string, overrides: Partial<AlertView> = {}): AlertView {
  return {
    key: `${code}:1`,
    kind: "ongoing",
    code,
    params: {},
    severity: "warning",
    since: "2026-10-22T19:00:00.000Z",
    area,
    ...overrides,
  };
}

const PRINTER_ALERT = alert("printer.jobs_waiting", "printing", {
  severity: "error",
  params: { count: 2, printer: "Kitchen" },
  screen: "printers",
});
const AGENT_ALERT = alert("agent.silent", "printing", {
  key: "agent.silent:a1",
  params: { agent: "Back office" },
  screen: "printers",
});
const OTHER_ALERT = alert("payment.refund_unresolved", "payments", { kind: "event" });

const FREED: FreedSpaceView = {
  freedBytes: 45_000_000,
  deleted: 3,
  failed: 0,
  backupRunning: false,
  freeBytes: 1_845_000_000,
};

function stubApi(
  overrides: Partial<Record<keyof DashboardApi, unknown>> = {},
  answer: BoxHealth = health(),
  alerts: AlertView[] = [],
): DashboardApi {
  return {
    getBackupStatus: async () => switchedOff(),
    getBoxNetwork: vi.fn().mockRejectedValue({ code: "box_host.unavailable" }),
    getBoxHealth: vi.fn().mockResolvedValue(answer),
    getBoxShutdownStaff: async () => [],
    listAlerts: vi.fn().mockResolvedValue({ visible: true, alerts } satisfies AlertsResponse),
    freeBoxSpace: vi.fn().mockResolvedValue(FREED),
    liveData: new LiveData(),
    ...overrides,
  } as unknown as DashboardApi;
}

async function flush(el: BoxStatusScreen): Promise<void> {
  for (let i = 0; i < 3; i += 1) {
    await new Promise((resolve) => setTimeout(resolve, 0));
    await el.updateComplete;
  }
}

async function mount(api: DashboardApi, canOpen?: (screen: string) => boolean) {
  const mounted = await mountWidget<BoxStatusScreen>("dashboard-box-status-screen", {
    api,
    ...(canOpen === undefined ? {} : { canOpen }),
  });
  await flush(mounted.el);
  return mounted;
}

const q = (el: BoxStatusScreen, selector: string) => el.shadowRoot!.querySelector(selector);
const qa = (el: BoxStatusScreen, selector: string) => [
  ...el.shadowRoot!.querySelectorAll(selector),
];
const freeButton = (el: BoxStatusScreen) => q(el, "[data-test=free]") as HTMLElement | null;
const text = (node: Element | null) => node?.textContent?.replace(/\s+/g, " ").trim() ?? "";
it("marks empty equipment independently and restores the warning on undo", async () => {
  openTab("selling");
  const notNeeded = { printers: true, readers: false };
  const { el } = await mount(
    stubApi({
      getBoxHealth: async () => health({ printers: [], readers: [], notNeeded: { ...notNeeded } }),
      setEquipmentNotNeeded: async (kind: keyof typeof notNeeded, value: boolean) => {
        notNeeded[kind] = value;
      },
    }),
    (screen) => screen === "printers",
  );
  const printer = "[data-test=row-printers]";
  const reader = "[data-test=row-readers]";
  const mark = (selector: string) => q(el, selector + " [data-test=mark-equipment]") as HTMLElement;
  expect(text(q(el, printer + " .line"))).toBe("Not needed");
  expect(q(el, printer + " .dot")).toBeNull();
  expect(q(el, printer + " [data-test=go-to]")).not.toBeNull();
  expect(text(mark(printer))).toBe("Mark as needed");
  expect(text(mark(reader))).toBe("Mark as not needed");
  expect(q(el, reader + " .dot")).not.toBeNull();
  expect
    .soft(mark(reader).shadowRoot?.querySelector("button")?.ariaLabel)
    .toBe("Mark as not needed: Card readers");
  expect.soft(q(el, reader + " .words")?.getAttribute("role")).toBe("status");
  mark(reader).click();
  await flush(el);
  expect(text(q(el, reader + " .line"))).toBe("Not needed");
  expect
    .soft(mark(printer).shadowRoot?.querySelector("button")?.ariaLabel)
    .toBe("Mark as needed: Printers");
  mark(printer).click();
  await flush(el);
  expect(text(q(el, printer + " .line"))).toBe(t("box_status.printers.none"));
  expect(q(el, printer)?.getAttribute("data-state")).toBe("attention");
  expect(q(el, reader + " .dot")).toBeNull();
});

it("keeps the equipment button busy until the saved choice is shown", async () => {
  openTab("selling");
  const pending = deferred<BoxHealth>();
  const { el } = await mount(
    stubApi({
      getBoxHealth: vi
        .fn()
        .mockResolvedValueOnce(health({ printers: [] }))
        .mockReturnValue(pending.promise),
      setEquipmentNotNeeded: async () => {},
    }),
  );
  const button = () => q(el, "[data-test=row-printers] [data-test=mark-equipment]") as HTMLElement;
  const control = button().shadowRoot!.querySelector("button")!;
  control.focus();
  control.click();
  await flush(el);
  await new Promise(requestAnimationFrame);
  expect.soft(control.disabled).toBe(false);
  expect.soft(button().shadowRoot?.activeElement).toBe(control);
  expect(button().hasAttribute("loading")).toBe(true);
  pending.resolve(health({ printers: [], notNeeded: { printers: true, readers: false } }));
  await flush(el);
  expect(button().hasAttribute("loading")).toBe(false);
  expect(text(button())).toBe("Mark as needed");
  expect(button().shadowRoot?.activeElement).toBe(control);
});

it("shows the equipment that made the choice stale without a second refusal", async () => {
  openTab("selling");
  const pending = deferred<BoxHealth>();
  const { el } = await mount(
    stubApi({
      getBoxHealth: vi
        .fn()
        .mockResolvedValueOnce(health({ printers: [] }))
        .mockReturnValue(pending.promise),
      setEquipmentNotNeeded: vi
        .fn()
        .mockRejectedValue({ code: "management.request_invalid", status: 409 }),
    }),
  );
  (q(el, "[data-test=mark-equipment]") as HTMLElement).click();
  await flush(el);
  el.requestUpdate();
  await el.updateComplete;
  expect.soft(q(el, "[data-test=row-printers] [role=alert]")).toBeNull();
  pending.resolve(health());
  await flush(el);
  expect(text(q(el, "[data-test=row-printers] .words"))).toContain("Bar");
  expect(q(el, "[data-test=row-printers] [data-test=mark-equipment]")).toBeNull();
});

it.each([
  ["a printer", health(), "printers"],
  ["a standalone machine", health({ readers: [], otherCardMachines: ["Counter"] }), "readers"],
  [
    "a saved choice",
    health({ printers: [], notNeeded: { printers: true, readers: false } }),
    "printers",
  ],
] as const)("retires a failed save when the row shows %s", async (_name, next, kind) => {
  openTab("selling");
  const empty = health({ printers: [], readers: [] });
  const getBoxHealth = vi.fn().mockResolvedValue(empty);
  const api = stubApi({
    getBoxHealth,
    setEquipmentNotNeeded: vi.fn().mockRejectedValue({ code: "storage.disk_full" }),
  });
  const { el } = await mount(api);
  const row = `[data-test=row-${kind}]`;
  (q(el, row + " [data-test=mark-equipment]") as HTMLElement).click();
  await flush(el);
  expect(text(q(el, row + " .words"))).toContain(codeMessage("storage.disk_full"));
  getBoxHealth.mockResolvedValue(next);
  api.liveData.refresh();
  await flush(el);
  expect(q(el, row + " [role=alert]")).toBeNull();
  getBoxHealth.mockResolvedValue(empty);
  api.liveData.refresh();
  await flush(el);
  expect(q(el, row + " [role=alert]")).toBeNull();
});

it("keeps a printer fault visible even when printers were marked not needed", async () => {
  openTab("selling");
  const { el } = await mount(
    stubApi(
      {},
      health({
        printers: [],
        notNeeded: { printers: true, readers: false },
      }),
      [PRINTER_ALERT],
    ),
  );
  expect(q(el, "[data-test=row-printers]")?.getAttribute("data-state")).toBe("attention");
  expect(text(q(el, "[data-test=row-printers] .line"))).toContain("Kitchen");
  expect(q(el, "[data-test=row-printers] [data-test=mark-equipment]")).toBeNull();
});

it.each([true, false])("hides both choices during shutdown (Going live %s)", async (goLive) => {
  openTab("selling");
  const { el } = await mount(
    stubApi(
      {},
      health({
        printers: [],
        readers: [],
        notNeeded: { printers: true, readers: false },
        shutdown: { phase: "checking", available: true, ...(goLive ? { goLive: true } : {}) },
      }),
    ),
  );
  expect(text(q(el, "[data-test=row-printers] .line"))).toBe("Not needed");
  expect(q(el, "[data-test=row-readers]")).not.toBeNull();
  expect(q(el, "[data-test=mark-equipment]")).toBeNull();
});

it("names standalone machines without a reader status dot", async () => {
  openTab("selling");
  const { el } = await mount(
    stubApi({}, health({ readers: [], otherCardMachines: ["Counter", "Terrace"] })),
  );
  expect(text(q(el, "[data-test=row-readers] .line"))).toBe("Cards are taken on Counter, Terrace");
  expect(q(el, "[data-test=row-readers] .dot")).toBeNull();
  expect(q(el, "[data-test=mark-equipment]")).toBeNull();
});

it("offers checked shutdown and opens Servers for a paired handover", async () => {
  const idle = health({ shutdown: { phase: "idle", available: true, paired: true } });
  const checking = { phase: "checking", available: true, paired: true } as const;
  const getBoxHealth = vi.fn().mockResolvedValue(idle);
  const startBoxShutdown = vi.fn(async () => {
    getBoxHealth.mockResolvedValue(health({ shutdown: checking }));
    return checking;
  });
  const { el } = await mount(
    stubApi({ getBoxHealth, startBoxShutdown }, idle),
    (screen) => screen === "servers",
  );
  el.canCheckClock = true;
  await el.updateComplete;
  expect(q(el, 'a[data-test="box-shutdown-handover"]')?.getAttribute("href")).toBe("/servers");
  expect(startBoxShutdown).not.toHaveBeenCalled();
  const checked = q(el, '[data-test="box-shutdown"]')!;
  expect(text(checked)).toBe("Check and shut down");
  await userEvent.click(checked);
  const confirm = q(el, '[data-test="box-shutdown-confirm"]')!;
  expect(text(confirm.closest("wt-dialog"))).toContain("Leave the spare box on");
  await userEvent.click(confirm);
  await vi.waitFor(() => expect(startBoxShutdown).toHaveBeenCalledOnce());
  await vi.waitFor(() => expect(q(el, 'a[data-test="box-shutdown-handover"]')).toBeNull());
});

it("shows that the box can be switched off only when the shutdown check is ready", async () => {
  const startBoxShutdown = vi.fn().mockResolvedValue({ phase: "checking" });
  const getBoxHealth = vi
    .fn()
    .mockResolvedValue(health({ shutdown: { phase: "idle", available: true } }));
  const api = stubApi({ getBoxHealth, startBoxShutdown });
  const { el } = await mount(api);
  el.canCheckClock = true;
  await el.updateComplete;
  const open = q(el, '[data-test="box-shutdown"]');
  expect(open).not.toBeNull();
  await userEvent.click(open!);
  const confirm = q(el, '[data-test="box-shutdown-confirm"]')!;
  expect(text(confirm.closest("wt-dialog"))).toContain(
    "If you haven’t set a password, set one in Account settings before you continue.",
  );
  expect(text(confirm.closest("wt-dialog"))).toContain(
    "This page may lose its connection if the box switches off automatically.",
  );
  const ready = t("box_status.shutdown.ready");
  expect(text(el.shadowRoot as unknown as Element)).not.toContain(ready);
  await userEvent.click(confirm);
  await vi.waitFor(() => expect(startBoxShutdown).toHaveBeenCalledOnce());
  getBoxHealth.mockResolvedValue(health({ shutdown: { phase: "ready", available: true } }));
  api.liveData.refresh();
  await vi.waitFor(() => expect(text(q(el, '[data-test="box-shutdown-status"]'))).toBe(ready));
  expect(q(el, '[data-test="box-shutdown-cancel"]')).toBeNull();
  expect(q(el, ".box-restart[data-stopping] .actions .button-row")).toBeNull();
});

it.each([
  [
    "requesting",
    "Waitron is asking the box to switch off. If the box stays on, switch it off manually.",
  ],
  [
    "requested",
    "Waitron asked the box to switch off. If the box stays on, switch it off manually.",
  ],
  [
    "unconfirmed",
    "Waitron could not confirm automatic power-off. If the box stays on, switch it off manually.",
  ],
] as const)(
  "shows the %s power-off status and keeps it after a lost health read",
  async (powerOff, message) => {
    const getBoxHealth = vi
      .fn()
      .mockResolvedValue(health({ shutdown: { phase: "ready", available: true, powerOff } }));
    const api = stubApi({ getBoxHealth });
    const { el } = await mount(api);
    el.canCheckClock = true;
    await el.updateComplete;
    const status = () => text(q(el, '[data-test="box-shutdown-status"]'));
    expect(status()).toBe(message);
    getBoxHealth.mockRejectedValue(new TypeError("Connection lost"));
    api.liveData.refresh();
    await expect
      .poll(() => text(q(el, "[data-test=load-error] [role=alert]")))
      .toBe(t("box_status.read_error"));
    expect(status()).toBe(message);
  },
);

it("requires confirmation before switching off with an unchecked backup", async () => {
  const paused = health({
    shutdown: {
      phase: "paused",
      available: true,
      errorCode: "backup.archive_invalid",
      failedDestination: "/mnt/evening <copies>",
    },
  });
  const unchecked = health({ shutdown: { phase: "ready", available: true, checked: false } });
  const getBoxHealth = vi.fn().mockResolvedValue(paused);
  const resolveBoxShutdown = vi
    .fn(async () => {
      getBoxHealth.mockResolvedValue(unchecked);
      return unchecked.shutdown;
    })
    .mockRejectedValueOnce({ code: "management.request_invalid" });
  const api = stubApi({ getBoxHealth, resolveBoxShutdown });
  const { el } = await mount(api);
  el.canCheckClock = true;
  await el.updateComplete;

  expect(text(q(el, '[data-test="box-shutdown-status"]'))).toBe(
    "Shutdown is paused. Waitron could not verify the saved backup. The affected backup destination is /mnt/evening <copies>.",
  );
  const anyway = q(el, '[data-test="box-shutdown-anyway"]');
  expect(anyway).not.toBeNull();
  await userEvent.click(anyway!);
  const confirm = q(el, '[data-test="box-shutdown-confirm"]')!;
  const dialog = confirm.closest("wt-dialog")!;
  expect(text(dialog)).toContain("you may have to use an older backup");
  expect(resolveBoxShutdown).not.toHaveBeenCalled();
  await userEvent.click(confirm);
  await vi.waitFor(() =>
    expect(dialog.querySelector("wt-form-actions")!.error).toBe(
      codeMessage("management.request_invalid"),
    ),
  );
  expect(dialog.open).toBe(true);
  expect(text(q(el, '[data-test="box-shutdown-status"]'))).toContain(
    "Waitron could not verify the saved backup.",
  );
  await userEvent.click(confirm);
  await vi.waitFor(() =>
    expect(text(q(el, '[data-test="box-shutdown-status"]'))).toBe(
      "You can switch off the box now. A restore may need an older backup.",
    ),
  );
  expect(resolveBoxShutdown.mock.calls).toEqual([["shut-down-anyway"], ["shut-down-anyway"]]);
  getBoxHealth.mockResolvedValue(
    health({
      shutdown: { phase: "ready", available: true, checked: false, powerOff: "requested" },
    }),
  );
  api.liveData.refresh();
  await expect
    .poll(() => text(q(el, '[data-test="box-shutdown-status"]')))
    .toContain(
      "Waitron asked the box to switch off. If the box stays on, switch it off manually. A restore may need an older backup.",
    );
});

it("offers Keep waiting while an upload is stalled", async () => {
  const before = { phase: "stalled", available: true } as const;
  const after = { phase: "checking", available: true } as const;
  const getBoxHealth = vi.fn().mockResolvedValue(health({ shutdown: before }));
  const resolveBoxShutdown = vi.fn(async () => {
    getBoxHealth.mockResolvedValue(health({ shutdown: after }));
    return after;
  });
  const { el } = await mount(stubApi({ getBoxHealth, resolveBoxShutdown }));
  el.canCheckClock = true;
  await el.updateComplete;

  const action = q(el, '[data-test="box-shutdown-keep-waiting"]');
  expect(action).not.toBeNull();
  expect(text(action)).toBe("Keep waiting");
  expect(
    qa(el, ".box-restart[data-stopping] wt-button").map((b) => b.getAttribute("data-test")),
  ).toEqual(["box-shutdown-cancel", "box-shutdown-anyway", "box-shutdown-keep-waiting"]);
  expect(q(el, '[data-test="box-shutdown-retry"]')).toBeNull();
  expect(q(el, '[data-test="box-shutdown-cancel"]')).not.toBeNull();
  expect(q(el, '[data-test="box-shutdown-anyway"]')).not.toBeNull();
  await userEvent.click(action!);
  expect(resolveBoxShutdown).toHaveBeenCalledExactlyOnceWith("keep-waiting");
});

it.each([
  ["en", "You need the backup and the master key to restore."],
  ["es", "Necesitas la copia de seguridad y la clave maestra para restaurarla."],
] as const)(
  "names the master key before pausing work for backups at saved destinations (%s)",
  async (locale, line) => {
    setLocale(locale);
    const { el } = await mount(
      stubApi({}, health({ shutdown: { phase: "idle", available: true } })),
    );
    el.canCheckClock = true;
    await el.updateComplete;
    await userEvent.click(q(el, '[data-test="box-shutdown"]')!);
    const confirm = q(el, '[data-test="box-shutdown-confirm"]')!;
    expect(text(confirm.closest("wt-dialog"))).toContain(line);
  },
);

it.each([
  ["en", "To restore this backup, you need the master key."],
  ["es", "Para restaurar esta copia necesitas la clave maestra."],
] as const)(
  "names the master key before pausing work for a downloadable backup (%s)",
  async (locale, line) => {
    setLocale(locale);
    const { el } = await mount(
      stubApi({}, health({ shutdown: { phase: "idle", available: true, downloadOnly: true } })),
    );
    el.canCheckClock = true;
    await el.updateComplete;
    await userEvent.click(q(el, '[data-test="box-shutdown"]')!);
    const confirm = q(el, '[data-test="box-shutdown-confirm"]')!;
    expect(text(confirm.closest("wt-dialog"))).toContain(line);
  },
);

it.each(["eu-ES", "es"] as const)("fits the download row (%s)", async (locale) => {
  setLocale(locale);
  const name = "waitron-final.backup.enc";
  const download = {
    phase: "download",
    name,
    bytes: 1_234_000_000,
    delivered: true,
    available: true,
  } as const;
  const { el, host } = await mount(stubApi({}, health({ shutdown: download })));
  el.canCheckClock = true;
  await el.updateComplete;
  host.style.width = "1110px";
  await document.fonts.ready;
  const card = q(el, "[data-stopping]")!;
  expect(card.querySelector(".words")!.getBoundingClientRect().width).toBeGreaterThanOrEqual(192);
  expect(card.querySelector(".actions")!.getBoundingClientRect().top).toBeGreaterThanOrEqual(
    card.querySelector(".words")!.getBoundingClientRect().bottom,
  );
  expect(card.scrollWidth).toBe(card.clientWidth);
  if (locale !== "es") return;
  await userEvent.click(q(el, '[data-test="box-shutdown-backup-saved"]')!);
  const confirmation = q(el, '[data-test="box-shutdown-confirm"]')!.closest("wt-dialog")!;
  expect(confirmation.getAttribute("heading")).toBe(
    "¿Has guardado la copia de seguridad y la clave maestra?",
  );
  expect(text(confirmation)).toContain(
    "Comprueba que has guardado waitron-final.backup.enc (1,2 GB) en Descargas.",
  );
  expect(text(confirmation)).toContain("Para restaurar esta copia necesitas la clave maestra.");
});

it("shows the checked download and asks the administrator to confirm the named file and the master key", async () => {
  const name = "waitron-final.backup.enc";
  const bytes = 346_000_000;
  const download = { phase: "download", name, bytes, delivered: false, available: true } as const;
  const getBoxHealth = vi.fn().mockResolvedValue(health({ shutdown: download }));
  const confirmBoxShutdownDownload = vi.fn(async () => {
    getBoxHealth.mockResolvedValue(health({ shutdown: { phase: "ready", available: true } }));
    return { phase: "ready" } as const;
  });
  const api = stubApi({ getBoxHealth, confirmBoxShutdownDownload });
  const { el, host } = await mount(api);
  host.style.width = "1248px";
  el.canCheckClock = true;
  await el.updateComplete;

  const link = q(el, "a[download]");
  expect(link?.getAttribute("href")).toBe(`/api/box/shutdown/download/${name}`);
  expect(link!.previousElementSibling).toBe(q(el, '[data-test="box-shutdown-cancel"]'));
  expect(q(el, '[data-test="box-shutdown-cancel"]')).not.toBeNull();
  const saved = () => q(el, '[data-test="box-shutdown-backup-saved"]')!;
  await document.fonts.ready;
  expect(link!.getBoundingClientRect().top).toBeGreaterThanOrEqual(
    saved().getBoundingClientRect().top,
  );
  expect(link!.getBoundingClientRect().bottom).toBeLessThanOrEqual(
    saved().getBoundingClientRect().bottom,
  );
  expect(saved().hasAttribute("disabled")).toBe(true);
  getBoxHealth.mockResolvedValue(health({ shutdown: { ...download, delivered: true } }));
  api.liveData.refresh();
  await vi.waitFor(() => expect(saved().hasAttribute("disabled")).toBe(false));
  await userEvent.click(saved());
  const confirm = q(el, '[data-test="box-shutdown-confirm"]')!;
  const confirmation = confirm.closest("wt-dialog")!;
  const closed = new Promise<void>((resolve) =>
    confirmation.addEventListener("wt-close", () => resolve(), { once: true }),
  );
  await userEvent.click(confirmation.querySelector('wt-button[slot="cancel"]')!);
  await expect.poll(() => confirmation.open).toBe(false);
  await closed;
  expect(confirmBoxShutdownDownload).not.toHaveBeenCalled();
  expect(q(el, "a[download]")?.getAttribute("href")).toBe(`/api/box/shutdown/download/${name}`);
  await userEvent.click(saved());

  const dialog = text(confirmation);
  expect(confirmation.getAttribute("heading")).toBe(
    "Have you saved the backup and the master key?",
  );
  expect(dialog).toContain(`Check that you saved ${name} (346 MB) in Downloads.`);
  expect(dialog).toContain("To restore this backup, you need the master key.");
  await userEvent.click(confirm);
  await vi.waitFor(() => expect(confirmBoxShutdownDownload).toHaveBeenCalledWith(name));
  await vi.waitFor(() =>
    expect(text(q(el, '[data-test="box-shutdown-status"]'))).toBe("Safe to switch off"),
  );
});

it.each(["en", "ca-ES", "ca-ES-valencia"] as const)(
  "lists clocked-in staff before confirmation and offers the recovery pack with permission (%s)",
  async (locale) => {
    setLocale(locale);
    const { el } = await mount(
      stubApi(
        {
          getBoxShutdownStaff: async () => [
            { displayName: "Kitchen lead", state: "working" },
            { displayName: "Shift manager", state: "on_break" },
          ],
        },
        health({ shutdown: { phase: "idle", available: true } }),
      ),
    );
    el.canCheckClock = true;
    await el.updateComplete;
    await userEvent.click(q(el, '[data-test="box-shutdown"]')!);
    const dialog = q(el, '[data-test="box-shutdown-confirm"]')!.closest("wt-dialog")!;
    await vi.waitFor(() => {
      expect(text(dialog)).toContain("Kitchen lead");
      expect(text(dialog)).toContain("Shift manager");
      const onBreak =
        locale === "en" ? "On a break" : regionalDashboardCatalogues["ca-ES"]["clock.on_break"];
      expect(text(dialog)).toContain(`Shift manager (${onBreak})`);
    });
    const pack = () => dialog.querySelector('a[href="/backup?recovery-pack=make"]');
    expect(pack()).toBeNull();
    el.canMakeRecoveryPack = true;
    await el.updateComplete;
    expect(pack()).not.toBeNull();
  },
);

it("lets an administrator retry loading clocked-in staff after a refusal", async () => {
  const getBoxShutdownStaff = vi
    .fn()
    .mockRejectedValueOnce({ code: "management.request_invalid" })
    .mockResolvedValueOnce([{ displayName: "Kitchen lead", state: "working" }]);
  const { el } = await mount(
    stubApi({ getBoxShutdownStaff }, health({ shutdown: { phase: "idle", available: true } })),
  );
  el.canCheckClock = true;
  await el.updateComplete;
  const open = q(el, '[data-test="box-shutdown"]')!;
  const dialog = q(el, '[data-test="box-shutdown-confirm"]')!.closest("wt-dialog")!;
  await userEvent.click(open);
  await expect
    .poll(() => text(q(el, ".box-restart [role=alert]")))
    .toBe(codeMessage("management.request_invalid"));
  expect(dialog.open).toBe(false);
  await userEvent.click(open);
  await expect.poll(() => dialog.open).toBe(true);
  expect(text(dialog)).toContain("Kitchen lead");
  expect(q(el, ".box-restart [role=alert]")).toBeNull();
});

it("offers to retry the direct bucket check while keeping bucket lag visible", async () => {
  const initial = health({
    stream: { ...health().stream, lagMs: 180_000 },
    shutdown: {
      phase: "paused",
      available: true,
      directBucket: true,
      errorCode: "box.shutdown_bucket_unchecked",
    },
  });
  const getBoxHealth = vi
    .fn()
    .mockResolvedValueOnce(initial)
    .mockImplementation(() => new Promise<BoxHealth>(() => {}));
  const resolveBoxShutdown = vi.fn().mockResolvedValue({ phase: "checking" });
  const { el } = await mount(stubApi({ getBoxHealth, resolveBoxShutdown }, initial));
  el.canCheckClock = true;
  await el.updateComplete;
  const retry = q(el, '[data-test="box-shutdown-retry"]')!;
  expect(text(retry)).toBe("Retry check");
  expect(text(q(el, "[data-test=row-bucket]"))).toContain("3 min behind");
  await userEvent.click(retry);
  await expect
    .poll(() => text(q(el, "[data-test=box-shutdown-status]")))
    .toContain("Checking that your backup location has everything. Leave the box on.");
  expect(resolveBoxShutdown).toHaveBeenCalledExactlyOnceWith("retry");
});

it.each(["ca-ES", "ca-ES-valencia"] as const)(
  "explains the paused final backup update and offers a regional Retry check (%s)",
  async (locale) => {
    setLocale(locale);
    const code = "box.shutdown_bucket_unchecked";
    const { el } = await mount(
      stubApi(
        {},
        health({
          shutdown: { phase: "paused", available: true, directBucket: true, errorCode: code },
        }),
      ),
    );
    el.canCheckClock = true;
    await el.updateComplete;
    expect(text(q(el, "[data-test=box-shutdown-status]"))).toContain(
      CODE_MESSAGES[code][locale] ?? "Missing regional wording",
    );
    expect(text(q(el, "[data-test=box-shutdown-retry]"))).toBe(
      regionalDashboardCatalogues["ca-ES"]["box_status.shutdown.retry_check"],
    );
  },
);

it("keeps the paused shutdown actionable after a refused retry", async () => {
  const paused = { phase: "paused", available: true, errorCode: "backup.archive_invalid" } as const;
  const checking = { phase: "checking", available: true } as const;
  const getBoxHealth = vi.fn().mockResolvedValue(health({ shutdown: paused }));
  const resolveBoxShutdown = vi
    .fn()
    .mockRejectedValueOnce({ code: "management.request_invalid" })
    .mockImplementationOnce(async () => {
      getBoxHealth.mockResolvedValue(health({ shutdown: checking }));
      return checking;
    });
  const { el } = await mount(stubApi({ getBoxHealth, resolveBoxShutdown }));
  el.canCheckClock = true;
  await el.updateComplete;
  const retry = q(el, '[data-test="box-shutdown-retry"]')!;
  await userEvent.click(retry);
  await expect
    .poll(() => text(q(el, ".box-restart [role=alert]")))
    .toBe(codeMessage("management.request_invalid"));
  await userEvent.click(retry);
  await expect
    .poll(() => text(q(el, '[data-test="box-shutdown-status"]')))
    .toBe(t("box_status.shutdown.checking"));
  expect(resolveBoxShutdown.mock.calls).toEqual([["retry"], ["retry"]]);
  expect(q(el, ".box-restart [role=alert]")).toBeNull();
});

it.each([
  { phase: "paused", available: true, errorCode: "backup.archive_invalid" },
  { phase: "checking", available: false },
] as const)("cancels a $phase shutdown and offers Shut down again", async (shutdown) => {
  const idle = { phase: "idle", available: true } as const;
  const getBoxHealth = vi.fn().mockResolvedValue(health({ shutdown }));
  const cancelBoxShutdown = vi.fn(async () => {
    getBoxHealth.mockResolvedValue(health({ shutdown: idle }));
    return idle;
  });
  const { el } = await mount(stubApi({ getBoxHealth, cancelBoxShutdown }));
  el.canCheckClock = true;
  await el.updateComplete;
  await userEvent.click(q(el, '[data-test="box-shutdown-cancel"]')!);
  await expect.poll(() => q(el, '[data-test="box-shutdown"]')).not.toBeNull();
  expect(cancelBoxShutdown).toHaveBeenCalledOnce();
});

it("offers no shutdown check without an available backup", async () => {
  const getBoxHealth = vi.fn().mockResolvedValue(
    health({
      shutdown: { phase: "idle", available: false },
    }),
  );
  const { el } = await mount(stubApi({ getBoxHealth }));
  el.canCheckClock = true;
  await el.updateComplete;
  expect(q(el, '[data-test="box-shutdown-status"]')).toBeNull();
  expect(q(el, '[data-test="box-shutdown"]')).toBeNull();
});

it("closes the shutdown confirmation on Escape without starting a check", async () => {
  const startBoxShutdown = vi.fn();
  const { el } = await mount(
    stubApi({ startBoxShutdown }, health({ shutdown: { phase: "idle", available: true } })),
  );
  el.canCheckClock = true;
  await el.updateComplete;
  const open = q(el, '[data-test="box-shutdown"]')!;
  await userEvent.click(open);
  const dialog = q(el, '[data-test="box-shutdown-confirm"]')!.closest("wt-dialog")!;
  await expect.poll(() => dialog.open).toBe(true);
  const closed = new Promise((resolve) =>
    dialog.addEventListener("wt-close", resolve, { once: true }),
  );
  await userEvent.keyboard("{Escape}");
  await closed;
  expect(dialog.open).toBe(false);
  expect(startBoxShutdown).not.toHaveBeenCalled();
  await userEvent.click(open);
  await expect.poll(() => dialog.open).toBe(true);
});

const size = (bytes: number) => formatBytes(bytes, currentLocale());

/** The colour a token paints, read through an element styled with it. */
function tokenColour(host: HTMLElement, token: string): string {
  const probe = document.createElement("span");
  probe.style.backgroundColor = `var(${token})`;
  host.appendChild(probe);
  const colour = getComputedStyle(probe).backgroundColor;
  probe.remove();
  return colour;
}

describe("dashboard-box-status-screen", () => {
  it("opens upgrade settings for a system manager even before the first offer", async () => {
    openTab("upgrades");
    const getBoxUpgradeSettings = vi.fn().mockResolvedValue({
      version: 1,
      revision: 0,
      automatic: true,
      start: "03:00",
      end: "05:00",
    });
    const refreshed = health({ at: "2026-10-22T19:50:00.000Z" });
    const getBoxHealth = vi.fn().mockResolvedValueOnce(health()).mockResolvedValue(refreshed);
    const api = stubApi({ getBoxUpgradeSettings, getBoxHealth });
    const { el } = await mount(api);
    expect(q(el, "[data-test=automatic-upgrades]")).toBeNull();

    expect(getBoxUpgradeSettings).not.toHaveBeenCalled();
    Object.assign(el, { canManageUpgrades: true });
    const row = () => q(el, "[data-test=row-automatic]");
    await expect.poll(() => text(row())).toContain("On, between 03:00 and 05:00");
    expect(row()?.querySelector(".dot.ok")).toBeTruthy();
    const button = q(el, "[data-test=automatic-upgrades]");
    expect(text(button)).toBe("Change");
    await userEvent.click(button!);
    const dialog = q(el, "dashboard-upgrade-settings-dialog");
    const start = () =>
      dialog?.shadowRoot?.querySelector<HTMLElementTagNameMap["wt-input"]>("wt-input[name=start]");
    await expect.poll(() => start()?.value).toBe("03:00");
    const control = start()!.shadowRoot!.querySelector("input")!;
    control.value = "02:00";
    control.dispatchEvent(new Event("input", { bubbles: true, composed: true }));
    api.liveData.refresh();
    await expect.poll(() => text(q(el, "[data-test=legend]"))).toContain("19:50");
    expect(start()?.value).toBe("02:00");
    expect(getBoxUpgradeSettings).toHaveBeenCalledTimes(2);
  });

  it("recovers the hours when Change can read them after a failed page read", async () => {
    openTab("upgrades");
    const getBoxUpgradeSettings = vi.fn().mockRejectedValueOnce(new Error()).mockResolvedValue({
      version: 1,
      revision: 1,
      automatic: true,
      start: "23:00",
      end: "02:00",
    });
    const { el } = await mount(stubApi({ getBoxUpgradeSettings }));
    el.canManageUpgrades = true;
    const line = () => text(q(el, "[data-test=row-automatic] .words"));
    await expect.poll(line).toBe("The box could not read upgrade settings.");
    await userEvent.click(q(el, "[data-test=automatic-upgrades]")!);
    await expect.poll(line).toBe("On, between 23:00 and 02:00");
  });

  it("shows the night hours with a spare too, and lets them be changed", async () => {
    openTab("upgrades");
    const hours = { version: 1, revision: 1, automatic: true, start: "03:00", end: "05:00" };
    const { el } = await mount(
      stubApi(
        { getBoxUpgradeSettings: vi.fn().mockResolvedValue(hours) },
        health({ shutdown: { phase: "idle", available: true, paired: true } }),
      ),
    );
    el.canManageUpgrades = true;
    const row = () => q(el, "[data-test=row-automatic]");
    await expect.poll(() => text(row())).toContain("On, between 03:00 and 05:00");
    expect(row()?.querySelector(".dot.ok")).toBeTruthy();
    expect(text(q(el, "[data-test=automatic-upgrades]"))).toBe("Change");
  });

  it.each([
    ["en", "upgraded", "Waitron version", "Upgraded from 1.2.2 to 1.2.3"],
    [
      "en",
      "rolled-back",
      "Waitron version",
      "The upgrade to 1.2.3 did not work. The box went back to 1.2.2.",
    ],
    [
      "es",
      "rolled-back",
      "Versión de Waitron",
      "La actualización a 1.2.3 no ha funcionado. El servidor ha vuelto a 1.2.2.",
    ],
  ] as const)("shows the finished upgrade in %s after %s", async (locale, status, label, line) => {
    openTab("upgrades");
    setLocale(locale);
    const finishedAt = "2026-11-21T03:45:00.000Z";
    const { el } = await mount(
      stubApi(
        {},
        health({
          lastOfferedUpgrade: {
            attemptId: "attempt-1",
            finishedAt,
            fromVersion: "1.2.2",
            toVersion: "1.2.3",
            status,
          },
        }),
      ),
    );
    const row = q(el, "[data-test=row-upgrade]");
    expect(text(row?.querySelector(".name") ?? null)).toBe(label);
    expect(text(row?.querySelector(".line") ?? null)).toBe(line);
    expect(text(row?.querySelector(".detail") ?? null)).toBe(formatRecentMinute(finishedAt));
    if (status === "rolled-back") {
      expect(row?.getAttribute("data-state")).toBe("attention");
      expect(row?.querySelector(".dot.attention")).not.toBeNull();
    } else {
      expect(row?.querySelector(".dot")).toBeNull();
      expect(row?.hasAttribute("data-state")).toBe(false);
    }
  });

  it("keeps the offered version in the question until saved and refuses a replacement", async () => {
    openTab("upgrades");
    const offer = {
      version: "1.5.0",
      start: "02:00",
      end: "04:00",
      lastAt: "2026-10-21T03:45:00Z",
    };
    const pending = deferred<{ result: string }>();
    const setBoxUpgradePermission = vi
      .fn()
      .mockRejectedValueOnce({ code: "upgrade.settings_unavailable" })
      .mockRejectedValueOnce({ code: "upgrade.request_not_recorded" })
      .mockReturnValue(pending.promise);
    const api = stubApi({ setBoxUpgradePermission }, health({ upgradeBackup: offer }), [
      alert("upgrade.waiting", "box", { params: { reason: "backup" } }),
    ]);
    const { el } = await mount(api);
    const action = () => q(el, "[data-test=upgrade-allow]");
    expect(action()).toBeNull();
    el.canManageUpgrades = true;
    await el.updateComplete;
    expect(text(action())).toBe("Upgrade without a new backup");
    await userEvent.click(action()!);
    const dialog = q(el, "[data-test=upgrade-question]")!;
    expect(text(dialog)).toContain(
      "The box upgrades to 1.5.0 at the next allowed time, between 02:00 and 04:00.",
    );
    expect(text(dialog)).toContain(
      "outside it (" + formatRecentMinute(offer.lastAt) + ") may be lost.",
    );
    await userEvent.click(dialog.querySelector("[slot=cancel]")!);
    expect(setBoxUpgradePermission).not.toHaveBeenCalled();
    await userEvent.click(action()!);
    const confirm = dialog.querySelector("[variant=danger]")!;
    await userEvent.click(confirm);
    expect(dialog.querySelector("wt-form-actions")!.error).toBe(
      "Request unsuccessful, please try again.",
    );
    await userEvent.click(confirm);
    expect(dialog.querySelector("wt-form-actions")!.error).toBe(
      "Your request could not be recorded, so nothing was changed.",
    );
    await userEvent.click(confirm);
    expect(confirm.hasAttribute("loading")).toBe(true);
    expect(setBoxUpgradePermission).toHaveBeenCalledWith({ version: "1.5.0", allow: true });
    pending.resolve({ result: "replaced" });
    await expect
      .poll(() => dialog.querySelector("wt-form-actions")!.error)
      .toBe("Version 1.5.0 is no longer offered.");
    expect(confirm.hasAttribute("disabled")).toBe(true);
    expect(api.getBoxHealth).toHaveBeenCalledTimes(4);
  });

  it("keeps permission visible on a refused withdrawal and hides the action during installation", async () => {
    const offer = {
      version: "1.5.0",
      start: "02:00",
      end: "04:00",
      permission: { name: "Sam", at: "2026-10-21T03:45:00Z", reason: "busy" },
    };
    const previous = {
      attemptId: "a",
      finishedAt: "2026-10-19T03:45:00Z",
      fromVersion: "1.3.0",
      toVersion: "1.4.0",
      status: "upgraded",
    } as const;
    const pending = deferred<unknown>();
    const api = stubApi(
      {
        setBoxUpgradePermission: async () => {
          await pending.promise;
          throw { code: "upgrade.settings_unavailable" };
        },
      },
      health({ lastOfferedUpgrade: previous, upgradeBackup: offer }),
    );
    openTab("upgrades");
    const { el } = await mount(api);
    el.canManageUpgrades = true;
    await el.updateComplete;
    const wait = () => q(el, "[data-test=upgrade-wait]");
    expect(text(wait())).toBe("Wait for a backup");
    expect(text(q(el, "[data-test=row-upgrade] .alert"))).toContain("Upgrade to 1.5.0 allowed");
    await userEvent.click(wait()!);
    expect(wait()!.hasAttribute("loading")).toBe(true);
    pending.resolve(undefined);
    await expect
      .poll(() => text(q(el, "[data-test=row-upgrade]")))
      .toContain("Request unsuccessful, please try again.");
    expect(api.getBoxHealth).toHaveBeenCalledTimes(2);
    expect(text(q(el, "[data-test=row-upgrade]"))).toContain("Allowed by Sam");
    vi.mocked(api.getBoxHealth).mockResolvedValue(
      health({ upgradeBackup: { ...offer, installing: true } }),
    );
    api.liveData.refresh();
    await expect.poll(wait).toBeNull();
    vi.mocked(api.getBoxHealth).mockResolvedValue(health({ lastOfferedUpgrade: previous }));
    api.liveData.refresh();
    await expect
      .poll(() => text(q(el, "[data-test=row-upgrade]")))
      .not.toContain("Request unsuccessful");
    expect(text(q(el, "[data-test=row-upgrade]"))).toContain("1.4.0");
  });

  it("shows permission and the obstacle above the hours without an alert dot", async () => {
    const { el } = await mount(
      stubApi(
        {},
        health({
          upgradeBackup: {
            version: "1.5.0",
            start: "02:00",
            end: "04:00",
            permission: { name: "Sam", at: "2026-10-21T03:45:00.000Z", reason: "space" },
          },
        }),
      ),
    );
    const offered = q(el, "[data-test=row-upgrade]");
    expect(offered).not.toBeNull();
    expect(offered!.querySelector(".dot")).toBeNull();
    expect([...offered!.querySelectorAll(".line, .detail")].map(text)).toEqual([
      "Upgrade to 1.5.0 allowed without a new backup",
      "There was not enough free space on the disk.",
      expect.stringMatching(/^02:00–04:00 · Allowed by Sam, /),
    ]);
  });

  it.each(["backup", "busy"])("offers Backups only for a backup delay (%s)", async (reason) => {
    const settings = { version: 1, revision: 1, automatic: true, start: "02:00", end: "04:00" };
    const previous = health({ upgradeBackup: { start: "02:00", end: "04:00", version: "1.5.0" } });
    const pending = deferred<BoxHealth>();
    const getBoxHealth = vi.fn().mockResolvedValueOnce(previous).mockReturnValue(pending.promise);
    const api = stubApi(
      {
        getBoxHealth,
        getBoxUpgradeSettings: async () => settings,
        saveBoxUpgradeSettings: async () => ({ ...settings, automatic: false }),
      },
      previous,
      [alert("upgrade.waiting", "box", { params: { reason } })],
    );
    openTab("upgrades");
    const { el } = await mount(api, (screen) => screen === "backup");
    const row = () => q(el, "[data-test=row-upgrade]")!;
    const go = () => row().querySelector("[data-test=go-to]");
    if (reason === "busy") {
      expect(go()).toBeNull();
      expect(text(row())).not.toContain("1.5.0");
      return;
    }
    expect(text(row().querySelector(".detail"))).toBe("Version 1.5.0");
    expect(text(go())).toBe("Go to Backups");
    expect(go()?.getAttribute("size")).toBe("sm");
    Object.assign(el, { canManageUpgrades: true });
    await el.updateComplete;
    await userEvent.click(q(el, "[data-test=automatic-upgrades]")!);
    const dialog = q(el, "dashboard-upgrade-settings-dialog")!.shadowRoot!;
    await userEvent.click(dialog.querySelector("wt-switch")!);
    api.liveData.refresh();
    await expect.poll(() => getBoxHealth.mock.calls.length).toBe(2);
    await userEvent.click(dialog.querySelector("[data-test=save]")!);
    await expect.poll(go).toBeNull();
    expect(text(q(el, "[data-test=row-automatic] .words"))).toBe("Off");
    expect(q(el, "[data-test=row-automatic] .dot")).toBeNull();
    pending.resolve({ ...previous, at: "2026-10-22T19:51:00.000Z" });
    await expect.poll(() => text(q(el, "[data-test=legend]"))).toContain("19:51");
    expect(go()).toBeNull();
    expect(text(row())).not.toContain("1.5.0");
  });

  it("shows the last upgrade and, once, that a version waits", async () => {
    const waiting = alert("upgrade.waiting", "box", { params: { reason: "busy" } });
    const { el } = await mount(
      stubApi(
        {},
        health({
          lastOfferedUpgrade: {
            attemptId: "attempt-1",
            finishedAt: "2026-10-21T03:45:00.000Z",
            fromVersion: "1.2.1",
            toVersion: "1.2.2",
            status: "upgraded",
          },
        }),
        [waiting],
      ),
    );
    const row = q(el, "[data-test=row-upgrade]")!;
    expect([...row.querySelectorAll(".line, .alert")].map(text)).toEqual([
      "Upgraded from 1.2.1 to 1.2.2",
      alertMessage(waiting.code, waiting.params),
    ]);
    expect(row.getAttribute("data-state")).toBe("attention");
    expect(row.querySelector(".dot")?.classList.contains("attention")).toBe(true);
    expect(text(row.querySelector(".dot .state-words"))).toBe(t("box_status.state.attention"));
  });

  it("wraps a long release version inside the upgrade row on a phone", async () => {
    openTab("upgrades");
    const previous = { width: window.innerWidth, height: window.innerHeight };
    await page.viewport(390, 844);
    onTestFinished(() => page.viewport(previous.width, previous.height));
    const toVersion = "9".repeat(46) + ".0.0";
    const { el } = await mount(
      stubApi(
        {},
        health({
          lastOfferedUpgrade: {
            attemptId: "attempt-1",
            finishedAt: "2026-11-21T03:45:00.000Z",
            fromVersion: "1.2.2",
            toVersion,
            status: "upgraded",
          },
        }),
      ),
    );
    const line = q(el, "[data-test=row-upgrade] .line")!;
    expect(text(line)).toContain(toVersion);
    expect(line.scrollWidth).toBeLessThanOrEqual(line.clientWidth);
  });

  it("omits upgrade history when the box has no offered result", async () => {
    const { el } = await mount(stubApi());
    expect(q(el, "[data-test=row-upgrade]")).toBeNull();
  });

  it("does not give an all-clear before the scheduled read answers or after it fails", async () => {
    const read = deferred<never>();
    const api = stubApi({ getBackupStatus: () => read.promise });
    const { el } = await mount(api, () => true);
    const backups = () => q(el, "[data-test=row-bucket]")!;
    expect(backups()).toBeNull();
    expect(q(el, "[slot=leading-box] .station-dot")).toBeNull();
    read.reject(new Error("unavailable"));
    await flush(el);
    expect(backups().querySelector(".dot")).toBeNull();
    expect(q(el, "[data-test=row-clock]")!.closest("[data-test=load-error]")).toBeNull();
    expect(text(backups())).toContain("The backup status couldn't be loaded.");
    expect(el.shadowRoot!.textContent!.match(/The backup status couldn't be loaded/g)).toHaveLength(
      1,
    );
    expect(q(el, "[data-first-read-retry]")).not.toBeNull();
  });

  it("keeps Try again beside a backup alert when the first read fails", async () => {
    const { el } = await mount(
      stubApi(
        {
          getBackupStatus: vi.fn().mockRejectedValue(new Error("offline")),
        },
        health(),
        [alert("backup.stream_stopped", "backup", { params: { reason: "disk_full" } })],
      ),
      () => true,
    );
    expect(text(q(el, "[data-test=row-bucket]"))).toContain("live backup is stopped");
    expect(q(el, "[data-test=row-bucket] [data-first-read-retry]")).not.toBeNull();
  });

  it("makes no claim about existing copies with unreadable backup settings", async () => {
    const { el } = await mount(
      stubApi({ getBackupStatus: async () => unusable() }, health({ stream: { state: "off" } })),
      () => true,
    );
    expect(text(q(el, "[data-test=row-bucket] .line"))).toContain("settings");
    expect(q(el, "[data-test=row-bucket] .detail")).toBeNull();
  });

  it("keeps the last good backup warning and retries a failed refresh", async () => {
    const getBackupStatus = vi
      .fn()
      .mockResolvedValueOnce(scheduled([place("bucket", { stale: true })]))
      .mockResolvedValueOnce(scheduled([place("bucket", { stale: true })]))
      .mockRejectedValueOnce(new Error("offline"))
      .mockRejectedValueOnce(new Error("offline"))
      .mockResolvedValue(switchedOff());
    const getBoxHealth = vi
      .fn()
      .mockRejectedValueOnce({ code: "connection.failed" })
      .mockResolvedValue(health());
    const api = stubApi({ getBackupStatus, getBoxHealth });
    const { el } = await mount(api, () => true);
    api.liveData.refresh();
    await flush(el);
    const line = () => text(q(el, "[data-test=row-bucket]"));
    expect(line()).toContain("overdue");
    api.liveData.refresh();
    await flush(el);
    expect(line()).toContain("overdue");
    expect(q(el, "[data-first-read-retry]")).toBeNull();
    api.liveData.refresh();
    await flush(el);
    expect(q(el, "[data-test=load-error]")).toBeNull();
    expect(line()).toContain("The backup status couldn't be loaded.");
    await userEvent.click(q(el, "[data-first-read-retry]")!);
    await expect.poll(line).toContain("Up to date");
  });

  it("accepts local-only backups in Demo alone", async () => {
    const api = stubApi(
      { getBackupStatus: async () => scheduled([place("primary")]) },
      health({ stream: { state: "off" } }),
    );
    const { el } = await mount(api, () => true);
    const backups = () => q(el, "[data-test=row-bucket]")!;
    expect(backups().getAttribute("data-state")).toBe("attention");
    el.onboardingIntent = "demo";
    await el.updateComplete;
    expect(backups().getAttribute("data-state")).toBe("ok");
  });

  it("refreshes the hours when a second manager turns upgrades off", async () => {
    const getBoxUpgradeSettings = vi
      .fn()
      .mockResolvedValueOnce({ automatic: true, start: "02:00", end: "04:00" })
      .mockRejectedValueOnce(new Error("offline"))
      .mockRejectedValueOnce(new Error("offline"))
      .mockResolvedValue({ automatic: false });
    const api = stubApi({ getBoxUpgradeSettings });
    const { el } = await mount(api);
    el.canManageUpgrades = true;
    const line = () => text(q(el, "[data-test=row-automatic] .words"));
    await flush(el);
    expect(line()).toContain("02:00");
    api.liveData.refresh();
    await flush(el);
    expect(line()).toBe("On, between 02:00 and 04:00");
    api.liveData.refresh();
    await flush(el);
    expect(line()).toContain("02:00");
    expect(line()).toContain(t("box_status.upgrade_settings.read_failed"));
    api.liveData.refresh();
    await flush(el);
    expect(line()).toBe("Off");
  });

  it("keeps the hours during shutdown without Change", async () => {
    openTab("upgrades");
    const { el } = await mount(
      stubApi(
        { getBoxUpgradeSettings: async () => ({ automatic: true, start: "02:00", end: "04:00" }) },
        health({ shutdown: { phase: "checking", available: true } }),
      ),
    );
    el.canManageUpgrades = true;
    await flush(el);
    expect(text(q(el, "[data-test=row-automatic]"))).toContain("On, between 02:00 and 04:00");
    expect(q(el, "[data-test=automatic-upgrades]")).toBeNull();
  });

  it("leaves healthy rows without Go to buttons", async () => {
    const { el } = await mount(stubApi(), () => true);
    expect(qa(el, "[data-test=go-to]")).toHaveLength(0);
  });

  it("keeps two overdue destinations alongside a stopped copy and its cause", async () => {
    const { el } = await mount(
      stubApi(
        {
          getBackupStatus: async () =>
            scheduled([place("bucket", { stale: true }), place("primary", { stale: true })]),
        },
        health(),
        [
          alert("backup.stream_stopped", "backup", { params: { reason: "disk_full" } }),
          ...["bucket", "primary"].map((destination) =>
            alert("backup.destination_overdue", "backup", { params: { destination } }),
          ),
        ],
      ),
      () => true,
    );
    const words = text(q(el, "[data-test=row-bucket]"));
    expect.soft(words.match(/are overdue/g)).toHaveLength(2);
    expect.soft(words.match(/live backup is stopped/g)).toHaveLength(1);
    expect(words).toContain("New changes aren't being saved to your backup location.");
    expect(qa(el, "[data-test=row-bucket] .detail").length).toBeGreaterThanOrEqual(3);
  });

  it("counts hidden printer alerts on a replaced box", async () => {
    const { el } = await mount(
      stubApi({}, health({ role: "replaced", canFree: false }), [PRINTER_ALERT]),
    );
    expect(text(q(el, "[data-test=other]"))).toContain("1 other alert");
  });

  it("does not describe unread machines as absent", async () => {
    const { el } = await mount(
      stubApi({}, health({ readers: [], noticesUnavailable: ["other-card-machines"] })),
    );
    expect(text(q(el, "[data-test=row-readers]"))).toContain(t("box_status.checks_unavailable"));
    expect(q(el, "[data-test=row-readers] .dot")).toBeNull();
  });

  it("omits repeated faults but keeps distinct alerts", async () => {
    const codes = ["storage.disk_full", "clock.unusable"];
    const { el } = await mount(
      stubApi(
        {},
        health({
          notices: codes.map((code) => ({
            key: code,
            code,
            owner: "box",
            params: {},
            severity: "error",
          })),
          stream: { state: "off" },
        }),
        [...codes.map((code) => alert(code, "box")), alert("backup.disabled", "backup")],
      ),
      () => true,
    );
    expect(qa(el, "[data-test=row-alert]").map(text)).toEqual([]);
  });

  it("shows the newest backup, but an overdue destination still takes precedence", async () => {
    vi.setSystemTime(new Date("2026-10-22T20:00:00Z"));
    onTestFinished(() => {
      vi.useRealTimers();
    });
    const older = place("bucket", { lastBackupAt: "2026-10-22T18:00:00Z" });
    const newer = place("primary", { lastBackupAt: "2026-10-22T19:45:00Z" });
    const getBackupStatus = vi
      .fn()
      .mockResolvedValueOnce(scheduled([older]))
      .mockResolvedValue(scheduled([{ ...older, stale: true }, newer]));
    const api = stubApi({ getBackupStatus }, health(), [
      alert("backup.destination_overdue", "backup", { params: { destination: "bucket" } }),
    ]);
    const { el } = await mount(api, () => true);
    const backups = () => q(el, "[data-test=row-bucket]")!;
    expect(text(backups())).toContain("Last backup · Today 19:44");
    api.liveData.refresh();
    await flush(el);
    expect(text(backups())).toContain("Last backup · Today 19:45");
    expect(text(backups()).match(/Backups to off-box storage are overdue/g)).toHaveLength(1);
    expect(backups().getAttribute("data-state")).toBe("attention");
  });

  it("shows the spare copy without instructions and receives freshness through the passive page refresh", async () => {
    const spare = {
      peerNodeId: "spare",
      generation: "gen-1-main-20261114T120000Z",
      state: "rebuilding" as const,
      appliedTXID: null,
      uploadedTXID: null,
      lagMs: null,
      lastAppliedAt: null,
      clockAt: null,
    };
    const api = stubApi({
      getBoxHealth: vi
        .fn()
        .mockResolvedValueOnce(health({ spare, stream: { state: "off", toSpare: true } }))
        .mockResolvedValue(
          health({
            stream: { state: "off", toSpare: true },
            spare: {
              ...spare,
              state: "following",
              appliedTXID: "0000000000000002",
              uploadedTXID: "0000000000000002",
              lagMs: 0,
              lastAppliedAt: "2026-11-14T12:00:00.000Z",
            },
          }),
        ),
    });
    const { el } = await mount(api);
    expect(text(q(el, "[data-test=row-bucket] .name"))).toBe("Backups");
    expect(text(q(el, "[data-test=row-bucket] .line"))).toBe("Backups off");
    expect(text(q(el, "[data-test=row-spare]"))).toContain("Rebuilding the copy");
    expect(text(q(el, "[data-test=row-spare]"))).not.toContain(
      "A switch first brings this spare's copy up to date.",
    );
    api.liveData.refresh();
    await flush(el);
    expect(text(q(el, "[data-test=row-spare]"))).toContain("Up to date");
  });

  it.each(["en", "es"] as const)(
    "explains exhausted cleanup without sending someone else to fix it (%s)",
    async (locale) => {
      setLocale(locale);
      const api = stubApi(
        {},
        health(
          {
            notices: [
              {
                key: "full",
                code: "storage.disk_full",
                severity: "error",
                owner: "box",
                params: {},
              },
            ],
          },
          { freeBytes: 0, reclaimable: { bytes: 0, backupRunning: false } },
        ),
      );
      const { el } = await mount(api, (screen) => screen === "backup");
      expect(freeButton(el)).toBeNull();
      const disk = q(el, "[data-test=row-disk]")!;
      expect(text(disk)).toContain(
        locale === "en"
          ? "The box has nothing it can delete by itself."
          : "El servidor no tiene nada que pueda borrar por sí solo.",
      );
      expect(text(disk.querySelector("[data-test=go-to]"))).toContain(t("nav.backup"));
      expect(q(el, "[data-test=fillers]")).toBeNull();
      cleanupWidgets();
      expect(api.freeBoxSpace).not.toHaveBeenCalled();
    },
  );

  it("draws the title and the seven parts in order, each with its state", async () => {
    const { el } = await mount(stubApi());
    expect(text(q(el, "h1"))).toBe(t("box_status.title"));
    const rows = qa(el, "ul.rows > li");
    expect(rows.map((row) => row.getAttribute("data-test"))).toEqual([
      "row-sales",
      "row-tax",
      "row-printers",
      "row-readers",
      "row-bucket",
      "row-clock",
      "row-disk",
    ]);
    expect(rows.map((row) => row.getAttribute("data-state"))).toEqual(Array(7).fill("ok"));
    expect(text(q(el, "[data-test=row-disk] .name"))).toBe(t("box_status.part.disk"));
    expect(q(el, "[data-test=fillers]")).toBeNull();
  });

  it("never breaks the Last checked line's time across two lines", async () => {
    vi.setSystemTime(new Date("2026-10-22T20:00:00Z"));
    onTestFinished(() => {
      vi.useRealTimers();
    });
    const { el } = await mount(stubApi());
    const legend = q(el, "[data-test=legend]") as HTMLElement;
    expect(legend.textContent).toContain("Last checked · Today\u00a019:45");
    const broken: string[] = [];
    let checked = 0;
    for (let width = 260; width >= 40; width -= 1) {
      legend.style.width = `${width}px`;
      const found = timesAcrossLines([legend]);
      checked += found.checked;
      broken.push(...found.broken.map((time) => `${width}px: ${time}`));
    }
    expect(checked).toBe(221);
    expect(broken).toEqual([]);
  });

  it("refreshes the last sale and Last checked at browser midnight without another health read", async () => {
    vi.useFakeTimers({ toFake: ["Date", "setTimeout", "clearTimeout"] });
    vi.setSystemTime(new Date(2026, 9, 22, 23, 59, 59));
    onTestFinished(() => {
      cleanupWidgets();
      vi.useRealTimers();
    });
    const answer = health({
      at: new Date(2026, 9, 22, 19, 45).toISOString(),
      sales: { lastAt: new Date(2026, 9, 22, 19, 43).toISOString() },
    });
    const api = stubApi({}, answer);
    const { el } = await mountWidget<BoxStatusScreen>("dashboard-box-status-screen", { api });
    await vi.advanceTimersByTimeAsync(0);
    await el.updateComplete;
    const sale = () => text(q(el, "[data-test=row-sales] .detail"));
    const updated = () => text(q(el, "[data-test=legend]"));
    expect(sale()).toBe("Last sale · Today 19:43");
    expect(updated()).toBe("Last checked · Today 19:45");

    await vi.advanceTimersByTimeAsync(1000);
    await el.updateComplete;
    expect(sale()).toBe("Last sale · Yesterday 19:43");
    expect(updated()).toBe("Last checked · Yesterday 19:45");
    expect(api.getBoxHealth).toHaveBeenCalledTimes(1);
  });

  it("paints each state's dot in its own colour and says the state in words", async () => {
    const answer = health({
      notices: [
        {
          key: "storage.disk_full",
          code: "storage.disk_full",
          severity: "error",
          params: {},
          owner: "box",
        },
      ],
    });
    const { el, host } = await mount(stubApi({}, answer, [PRINTER_ALERT]));
    const dot = (id: string) => q(el, `[data-test=row-${id}] .dot`) as HTMLElement;
    const words = (id: string) => text(q(el, `[data-test=row-${id}] .state-words`));
    expect(q(el, "[data-test=row-disk]")!.getAttribute("data-state")).toBe("stopped");
    expect(getComputedStyle(dot("disk")).backgroundColor).toBe(
      tokenColour(host, "--wt-color-danger"),
    );
    expect(words("disk")).toBe(t("box_status.state.stopped"));
    expect(getComputedStyle(dot("printers")).backgroundColor).toBe(
      tokenColour(host, "--wt-color-warning"),
    );
    expect(words("printers")).toBe(t("box_status.state.attention"));
    expect(getComputedStyle(dot("tax")).backgroundColor).toBe(
      tokenColour(host, "--wt-color-success"),
    );
    expect(words("tax")).toBe(t("box_status.state.ok"));
  });

  it("shows the figure on the free-space button, and offers it only from 1 MB", async () => {
    const big = await mount(stubApi());
    expect(text(freeButton(big.el))).toBe(fill("box_status.free", { size: size(45_000_000) }));
    expect(text(freeButton(big.el))).toBe("Free 45 MB");
    expect(freeButton(big.el)!.getAttribute("variant")).toBe("secondary");
    expect(freeButton(big.el)!.hasAttribute("disabled")).toBe(false);
    cleanupWidgets();

    const least = await mount(
      stubApi({}, health({}, { reclaimable: { bytes: 500_000, backupRunning: false } })),
    );
    expect(text(freeButton(least.el))).toBe("Free 1 MB");
    expect(freeButton(least.el)!.getAttribute("variant")).toBe("secondary");
    expect(freeButton(least.el)!.hasAttribute("disabled")).toBe(false);
    cleanupWidgets();

    const below = await mount(
      stubApi({}, health({}, { reclaimable: { bytes: 499_999, backupRunning: false } })),
    );
    expect(freeButton(below.el)).toBeNull();
    expect(text(q(below.el, "[data-test=row-disk]"))).not.toContain("delete");
  });

  it("shows box status loading shapes and offers no free-space button before the first answer", async () => {
    const pending = deferred<BoxHealth>();
    const { el } = await mount(stubApi({ getBoxHealth: vi.fn().mockReturnValue(pending.promise) }));
    await expect.poll(() => q(el, "[data-test=box-health-loading] wt-placeholder")).not.toBeNull();
    expect(qa(el, "ul.rows > li")).toHaveLength(0);
    expect(el.shadowRoot!.querySelector("wt-tabs")?.items).toHaveLength(3);
    expect(q(el, ".station-dot")).toBeNull();
    const tab = el
      .shadowRoot!.querySelector("wt-tabs")!
      .shadowRoot!.querySelector<HTMLElement>('[aria-selected="true"]')!;
    tab.focus();
    expect(tab.matches(":focus")).toBe(true);
    expect(freeButton(el)).toBeNull();
    pending.resolve(health());
    await flush(el);
    expect(freeButton(el)!.getAttribute("variant")).toBe("secondary");
    expect(tab.matches(":focus")).toBe(true);
  });

  it.each(["health", "network"])("one wait as %s answers first", async (first) => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    onTestFinished(() => {
      vi.useRealTimers();
    });
    const healthRead = deferred<BoxHealth>();
    const networkRead = deferred<Awaited<ReturnType<DashboardApi["getBoxNetwork"]>>>();
    const api = stubApi({
      getBoxHealth: () => healthRead.promise,
      getBoxNetwork: () => networkRead.promise,
    });
    const { el } = await mountWidget<BoxStatusScreen>("dashboard-box-status-screen", { api });
    const notice = '[data-stage="waiting"]';
    await vi.advanceTimersByTimeAsync(5000);
    expect(qa(el, notice)).toHaveLength(1);
    if (first === "health") healthRead.resolve(health());
    else
      networkRead.resolve({
        wired: { connected: false, address: null },
        wifi: { connectedSsidHex: null, savedSsidHex: null },
        change: null,
        bootCopy: { state: "absent", reason: "cable-only", failure: null },
      });
    await vi.advanceTimersByTimeAsync(0);
    const pending = first === "health" ? "network" : "health";
    expect(q(el, `[data-test=box-${pending}-loading] ${notice}`)).not.toBeNull();
  });

  it("frees once per press, stays outlined and disabled while sent, then reads the box and the bell again", async () => {
    const sent = deferred<FreedSpaceView>();
    const api = stubApi({ freeBoxSpace: vi.fn().mockReturnValue(sent.promise) });
    const { el } = await mount(api);
    const reads = vi.mocked(api.getBoxHealth).mock.calls.length;
    const alertReads = vi.mocked(api.listAlerts).mock.calls.length;

    await userEvent.click(freeButton(el)!);
    await el.updateComplete;
    expect(freeButton(el)!.getAttribute("variant")).toBe("secondary");
    expect(freeButton(el)!.hasAttribute("disabled")).toBe(true);
    freeButton(el)!.click();
    await el.updateComplete;
    expect(api.freeBoxSpace).toHaveBeenCalledTimes(1);

    sent.resolve(FREED);
    await flush(el);
    expect(text(q(el, "[role=status]"))).toBe(fill("box_status.freed", { size: size(45_000_000) }));
    expect(text(q(el, "[role=status]"))).toBe("Freed 45 MB.");
    expect(api.getBoxHealth).toHaveBeenCalledTimes(reads + 1);
    expect(api.listAlerts).toHaveBeenCalledTimes(alertReads + 1);
  });

  it("says a running backup's working files are not counted, under the Disk row", async () => {
    const answer = health({}, { reclaimable: { bytes: 45_000_000, backupRunning: true } });
    const { el } = await mount(stubApi({}, answer));
    expect(text(q(el, "[data-test=row-disk] [data-test=backup-running]"))).toBe(
      t("box_status.free_backup_running"),
    );
    const quiet = await mount(stubApi());
    expect(q(quiet.el, "[data-test=backup-running]")).toBeNull();
  });

  it("keeps a refused press's message through a later successful read", async () => {
    const api = stubApi({
      freeBoxSpace: vi.fn().mockRejectedValue({ code: "authorization.not_permitted" }),
    });
    const { el } = await mount(api);
    await userEvent.click(freeButton(el)!);
    await flush(el);
    expect(text(q(el, "[role=alert]"))).toBe(codeMessage("authorization.not_permitted"));
    expect(freeButton(el)!.hasAttribute("disabled")).toBe(false);
    expect(q(el, "[role=status]")).toBeNull();

    const reads = vi.mocked(api.getBoxHealth).mock.calls.length;
    api.liveData.refresh();
    await flush(el);
    expect(api.getBoxHealth).toHaveBeenCalledTimes(reads + 1);
    expect(text(q(el, "[role=alert]"))).toBe(codeMessage("authorization.not_permitted"));
  });

  it("says a failed read, and clears it once a read succeeds", async () => {
    const api = stubApi({
      getBoxHealth: vi
        .fn()
        .mockRejectedValueOnce({ code: "server.internal" })
        .mockResolvedValue(health()),
    });
    const { el } = await mount(api);
    expect(text(q(el, "[role=alert]"))).toBe(t("box_status.read_error"));
    api.liveData.refresh();
    await flush(el);
    expect(q(el, "[role=alert]")).toBeNull();
    expect(qa(el, "ul.rows > li")).toHaveLength(7);
  });

  it("draws every row from the box's read when the bell's read fails, and says the alerts are missing", async () => {
    const answer = health({
      notices: [
        {
          key: "storage.disk_full",
          code: "storage.disk_full",
          severity: "error",
          params: {},
          owner: "box",
        },
      ],
    });
    const api = stubApi(
      {
        listAlerts: vi
          .fn()
          .mockRejectedValueOnce({ code: "storage.disk_full" })
          .mockResolvedValue({ visible: true, alerts: [PRINTER_ALERT, OTHER_ALERT] }),
      },
      answer,
    );
    const { el } = await mount(api);
    expect(qa(el, "ul.rows > li")).toHaveLength(7);
    expect(q(el, "[data-test=row-disk]")!.getAttribute("data-state")).toBe("stopped");
    expect(freeButton(el)!.getAttribute("variant")).toBe("primary");
    expect(freeButton(el)!.hasAttribute("disabled")).toBe(false);
    expect(text(q(el, "[data-test=alerts-unavailable] [role=alert]"))).toBe(
      `${t("box_status.alerts_unavailable")} ${codeMessage("storage.disk_full")}`,
    );
    expect(q(el, "[data-test=other]")).toBeNull();
    expect(qa(el, "[role=alert]")).toEqual([q(el, "[data-test=alerts-unavailable] [role=alert]")]);

    api.liveData.refresh();
    await flush(el);
    expect(q(el, "[data-test=alerts-unavailable]")).toBeNull();
    expect(q(el, "[data-test=row-printers]")!.getAttribute("data-state")).toBe("attention");
    expect(q(el, "[data-test=other]")).not.toBeNull();
  });

  it("keeps the bell's last alerts when a later alert read fails, and says they may be stale", async () => {
    const api = stubApi({
      listAlerts: vi
        .fn()
        .mockResolvedValueOnce({ visible: true, alerts: [PRINTER_ALERT] })
        .mockRejectedValue({ code: "server.internal" }),
    });
    const { el } = await mount(api);
    api.liveData.refresh();
    await flush(el);
    expect(text(q(el, "[data-test=alerts-unavailable] [role=alert]"))).toBe(
      t("box_status.alerts_unavailable"),
    );
    expect(qa(el, "[role=alert]")).toEqual([q(el, "[data-test=alerts-unavailable] [role=alert]")]);
    expect(q(el, "[data-test=row-printers]")!.getAttribute("data-state")).toBe("attention");
  });

  it("keeps the button quiet after a press until the box's figure is read again", async () => {
    const refreshed = deferred<BoxHealth>();
    const api = stubApi({
      getBoxHealth: vi.fn().mockResolvedValueOnce(health()).mockReturnValueOnce(refreshed.promise),
    });
    const { el } = await mount(api);
    await userEvent.click(freeButton(el)!);
    await flush(el);
    expect(text(q(el, "[role=status]"))).toBe("Freed 45 MB.");
    expect(freeButton(el)!.getAttribute("variant")).toBe("secondary");
    expect(freeButton(el)!.hasAttribute("disabled")).toBe(true);
    freeButton(el)!.click();
    await el.updateComplete;
    expect(api.freeBoxSpace).toHaveBeenCalledTimes(1);

    refreshed.resolve(health({}, { reclaimable: { bytes: 499_999, backupRunning: false } }));
    await flush(el);
    expect(freeButton(el)).toBeNull();
  });

  it("shows a failed refresh after a press as a failed read, not a failed press", async () => {
    const api = stubApi({
      getBoxHealth: vi
        .fn()
        .mockResolvedValueOnce(health())
        .mockRejectedValueOnce({ code: "server.internal" }),
    });
    const { el } = await mount(api);
    await userEvent.click(freeButton(el)!);
    await flush(el);
    expect(text(q(el, "p[role=status]"))).toBe("Freed 45 MB.");
    expect(text(q(el, "[role=alert]"))).toBe(t("box_status.read_error"));
  });

  it("words a press refused on a read-only copy with the page's own sentence", async () => {
    const api = stubApi({ freeBoxSpace: vi.fn().mockRejectedValue({ code: "node.read_only" }) });
    const { el } = await mount(api);
    await userEvent.click(freeButton(el)!);
    await flush(el);
    expect(text(q(el, "[role=alert]"))).toBe(t("box_status.free_read_only"));
  });

  it("passes the bell's own alerts, unfiltered, so a hidden list leaves every row clear", async () => {
    const api = stubApi({
      listAlerts: vi.fn().mockResolvedValue({ visible: false, alerts: [] }),
    });
    const { el } = await mount(api);
    expect(qa(el, "ul.rows > li")).toHaveLength(7);
    expect(q(el, "[data-test=other]")).toBeNull();
  });

  it.each(["gl-ES", "eu-ES"] as const)(
    "shows the printer alert in %s on Box status",
    async (locale) => {
      setLocale(locale);
      const { el } = await mount(stubApi({}, health(), [PRINTER_ALERT]));
      const printers = q(el, "[data-test=row-printers]")!;
      const sentence = text(printers.querySelector(".line"));
      expect(sentence).toBe(alertMessage(PRINTER_ALERT.code, PRINTER_ALERT.params, locale));
      expect(sentence).not.toBe(alertMessage(PRINTER_ALERT.code, PRINTER_ALERT.params, "en-GB"));
    },
  );

  it("does not repeat the headline's alert sentence among the row's alerts", async () => {
    const { el } = await mount(stubApi({}, health(), [PRINTER_ALERT, AGENT_ALERT]));
    const printers = q(el, "[data-test=row-printers]")!;
    const first = alertMessage(PRINTER_ALERT.code, PRINTER_ALERT.params, currentLocale());
    const second = alertMessage(AGENT_ALERT.code, AGENT_ALERT.params, currentLocale());
    expect(text(printers.querySelector(".line"))).toBe(first);
    expect(
      [...printers.querySelectorAll("[data-test=row-alert]")].map((node) => text(node)),
    ).toEqual([second]);
  });

  it.each([
    ["the main line", [], ".line", "This filing case needs a decision."],
    [
      "the alert below a health notice",
      [
        {
          key: "fiscal.records_unsent",
          code: "fiscal.records_unsent",
          severity: "warning",
          params: { count: 1, held: 1 },
          owner: "box",
        },
      ] satisfies BoxHealth["notices"],
      "[data-test=row-alert]",
      "1 record not yet sent",
    ],
  ] as const)(
    "links one filing case once in %s",
    async (_position, notices, paragraph, headline) => {
      const { el } = await mount(
        stubApi({}, health({ notices: [...notices] }), [filingSummaryAlert("record/open")]),
        (screen) => screen === "fiscal-filing",
      );
      const tax = q(el, "[data-test=row-tax]")!;
      const summary = tax.querySelector(paragraph);
      expect(summary?.querySelector("a")?.getAttribute("href")).toBe(
        "/fiscal-filing/case/record%2Fopen",
      );
      expect(text(summary)).toContain("This filing case needs a decision.");
      expect(text(tax.querySelector(".line"))).toContain(headline);
      expect(tax.querySelectorAll("a")).toHaveLength(1);
      expect(tax.querySelectorAll("[data-test=row-alert]")).toHaveLength(notices.length);
    },
  );

  it.each([false, true])(
    "shows one reason for 30 matching refusals with a health notice: %s",
    async (withNotice) => {
      const notices: BoxHealth["notices"] = withNotice
        ? [
            {
              key: "fiscal.records_unsent",
              code: "fiscal.records_unsent",
              severity: "warning",
              params: { count: 1, held: 1 },
              owner: "box",
            },
          ]
        : [];
      const recordIds = Array.from({ length: 30 }, (_, index) => `record/${index}`);
      const refusals = recordIds.map((id) => ({
        ...filingRefusalAlert(id),
        key: `incident:${id}`,
      }));
      const { el } = await mount(
        stubApi({}, health({ notices }), [
          ...refusals,
          filingSummaryAlert(recordIds[0]!, ...recordIds.slice(1)),
        ]),
        (screen) => screen === "fiscal-filing",
      );
      const tax = q(el, "[data-test=row-tax]")!;
      const reason = alertMessage(refusals[0]!.code, refusals[0]!.params);
      const lines = [...tax.querySelectorAll(".line, [data-test=row-alert]")];
      expect(lines.filter((line) => text(line).includes(reason)).map((line) => text(line))).toEqual(
        [reason],
      );
      expect(text(tax.querySelector(withNotice ? "[data-test=row-alert]" : ".line"))).toBe(reason);
      expect(tax.querySelectorAll("a")).toHaveLength(0);
      expect(text(tax.querySelector("[data-test=go-to]"))).toBe("Go to Fiscal filing");
    },
  );

  it("links distinct refusal reasons to their own cases", async () => {
    const first = filingRefusalAlert("record/one");
    const second = filingRefusalAlert("record/two");
    const { el } = await mount(
      stubApi({}, health(), [
        first,
        {
          ...second,
          key: "incident:second",
          params: { ...second.params, mensaje: "Invalid date" },
        },
        filingSummaryAlert("record/one", "record/two"),
      ]),
      (screen) => screen === "fiscal-filing",
    );
    const tax = q(el, "[data-test=row-tax]")!;
    expect(tax.querySelector(".line a")?.getAttribute("href")).toBe(
      "/fiscal-filing/case/record%2Fone",
    );
    expect(tax.querySelector("[data-test=row-alert] a")?.getAttribute("href")).toBe(
      "/fiscal-filing/case/record%2Ftwo",
    );
  });

  it.each([false, true])(
    "links a repeated refusal only when every incident has the same case (unlisted incident: %s)",
    async (mixed) => {
      const linked = filingRefusalAlert("record/open");
      const unlisted = { ...filingRefusalAlert("record/unlisted"), key: "incident:unlisted" };
      const { el } = await mount(
        stubApi({}, health(), [
          linked,
          ...(mixed ? [unlisted] : []),
          { ...linked, key: "incident:linked-repeat" },
          filingSummaryAlert("record/open"),
        ]),
        (screen) => screen === "fiscal-filing",
      );
      const tax = q(el, "[data-test=row-tax]")!;
      const headline = tax.querySelector(".line");
      const reason = alertMessage(linked.code, linked.params);
      const href = "/fiscal-filing/case/record%2Fopen";
      expect(text(headline)).toBe(mixed ? reason : `${reason} This record has a filing case.`);
      expect(headline?.querySelector("a")?.getAttribute("href")).toBe(mixed ? undefined : href);
      const alerts = [...tax.querySelectorAll("[data-test=row-alert]")];
      expect(alerts).toHaveLength(1);
      expect(alerts[0]?.querySelector("a")?.getAttribute("href")).toBe(href);
    },
  );

  it("keeps the tax row's Go to action for several filing cases", async () => {
    openTab("selling");
    const { el } = await mount(
      stubApi({}, health(), [filingSummaryAlert("record/one", "record/two")]),
      (screen) => screen === "fiscal-filing",
    );
    const tax = q(el, "[data-test=row-tax]")!;
    const goTo = tax.querySelector<HTMLElement>("[data-test=go-to]")!;
    const seen = vi.fn();
    el.addEventListener("wt-alert-go-to", seen);
    await userEvent.click(goTo);
    expect(seen).toHaveBeenCalledWith(
      expect.objectContaining({ detail: { screen: "fiscal-filing" } }),
    );
  });

  it.each([true, false])(
    "keeps the scheduled Cloud alert alongside a local copy failure (Cloud copy %s)",
    async (cloud) => {
      const ended = alert("backup.destination_overdue", "backup", {
        params: { destination: "cloud", cloudEnded: true },
        screen: "cloud",
      });
      const stream = {
        state: "off" as const,
        reason: "start_failed",
        stateSince: health().at,
        ...(cloud && { toCloud: true as const }),
      };
      const { el } = await mount(stubApi({}, health({ stream }), [ended]), () => true);
      const bucket = q(el, "[data-test=row-bucket]")!;
      expect(text(bucket).includes("no longer connected to Waitron Cloud")).toBe(true);
      expect(text(bucket).includes("Go to Diagnostics")).toBe(!cloud);
      expect(text(bucket).includes(goToLabel("cloud"))).toBe(true);
    },
  );

  it("offers Diagnostics for a bucket problem reported by health before the alert arrives", async () => {
    const stream = {
      state: "off" as const,
      reason: "litestream_unavailable",
      stateSince: health().at,
    };
    const { el } = await mount(
      stubApi({}, health({ stream }), []),
      (screen) => screen === "diagnostics",
    );
    const goTo = vi.fn();
    el.addEventListener("wt-alert-go-to", goTo);
    const button = q(el, "[data-test=row-bucket] [data-test=go-to]") as HTMLElement;
    expect(text(button)).toBe("Go to Diagnostics");
    await userEvent.click(button);
    expect(goTo.mock.calls[0]![0].detail).toEqual({ screen: "diagnostics" });
  });

  it("opens a row's screen and the Alerts screen", async () => {
    openTab("selling");
    const api = stubApi({}, health(), [PRINTER_ALERT, OTHER_ALERT]);
    const { el } = await mount(api, (screen) => screen === "printers");
    const seen: string[] = [];
    el.addEventListener("wt-alert-go-to", (event) =>
      seen.push((event as CustomEvent<{ screen: string }>).detail.screen),
    );
    const goTo = q(el, "[data-test=row-printers] [data-test=go-to]") as HTMLElement;
    expect(text(goTo)).toBe(goToLabel("printers"));
    expect(goTo.getAttribute("variant")).toBe("secondary");
    await userEvent.click(goTo);
    expect(text(q(el, "[data-test=other]"))).toContain(t("box_status.other_alerts_one"));
    await userEvent.click(q(el, "[data-test=see-all]") as HTMLElement);
    expect(seen).toEqual(["printers", "alerts"]);

    const closed = await mount(stubApi({}, health(), [PRINTER_ALERT]));
    expect(q(closed.el, "[data-test=row-printers] [data-test=go-to]")).toBeNull();
    expect(q(closed.el, "[data-test=see-all]")).toBeNull();
  });

  it("offers no Go to this page or for an alert without a screen, and counts other alerts", async () => {
    const alerts = [
      alert("storage.space_low", "box", { screen: "box-status" }),
      alert("fiscal.submission_delayed", "fiscal"),
      OTHER_ALERT,
      alert("sync.lagging", "replication"),
    ];
    const { el } = await mount(stubApi({}, health(), alerts), () => true);
    expect(q(el, "[data-test=row-disk] [data-test=go-to]")).toBeNull();
    expect(q(el, "[data-test=row-tax] [data-test=go-to]")).toBeNull();
    expect(q(el, "[data-test=row-tax]")!.getAttribute("data-state")).toBe("attention");
    expect(text(q(el, "[data-test=other]"))).toContain(
      fill("box_status.other_alerts", { count: "2" }),
    );
  });

  it("explains deletion beside Free and what is kept in Help", async () => {
    const { el } = await mount(stubApi());
    const tooltip = q(el, "[data-test=row-disk] wt-help-tooltip")!;
    expect(tooltip.getAttribute("mode")).toBe("help-mode");
    expect(tooltip.getAttribute("aria-label")).toBe("What Free keeps");
    expect(text(tooltip)).toBe("Your sales, settings and backups are kept.");
    expect(text(q(el, "[data-test=row-disk] .words"))).toContain(
      "Deletes old crash reports and logs, and files left by an interrupted backup.",
    );
  });

  it.each([
    ["en", "/help/en/box-status#free-space"],
    ["es", "/help/es/box-status#free-space"],
  ])("the help tooltip links to the guide's free-space section in %s", async (locale, href) => {
    setLocale(locale);
    const { el } = await mount(stubApi());
    const tooltip = q(el, "[data-test=row-disk] wt-help-tooltip")!;
    expect(tooltip.getAttribute("guide-href")).toBe(href);
    expect(tooltip.getAttribute("guide-href")).toBe(guideHref("box-status.free-space"));
    expect(tooltip.getAttribute("guide-label")).toBe(t("box_status.free_help_guide"));
  });

  it("reads again in the background after the first read", async () => {
    const background = {
      getBoxHealth: vi.fn().mockResolvedValue(health()),
      listAlerts: vi.fn().mockResolvedValue({ visible: true, alerts: [] }),
    };
    const api = stubApi({ background });
    const { el } = await mount(api);
    expect(api.getBoxHealth).toHaveBeenCalledTimes(1);
    api.liveData.refresh();
    await flush(el);
    expect(api.getBoxHealth).toHaveBeenCalledTimes(1);
    expect(background.getBoxHealth).toHaveBeenCalledTimes(1);
  });

  it("says when some checks could not be made", async () => {
    const { el } = await mount(stubApi({}, health({ noticesUnavailable: ["fiscal"] })));
    expect(text(q(el, "[data-test=checks-unavailable]"))).toBe(t("box_status.checks_unavailable"));
    const quiet = await mount(stubApi());
    expect(q(quiet.el, "[data-test=checks-unavailable]")).toBeNull();
  });

  it.each([
    ["replaced", "This box has been replaced. It does not sell."],
    ["removed", "Removed"],
  ] as const)("shows only local checks on a %s box", async (role, words) => {
    openTab("selling");
    const api = stubApi(
      {
        getBoxNetwork: async () => ({
          wired: { connected: true, address: "192.0.2.8" },
          wifi: { connectedSsidHex: null, savedSsidHex: "426172" },
          change: null,
          bootCopy: { state: "absent", reason: "cable-only", failure: null },
        }),
      },
      health({
        role,
        canFree: false,
        notices: [
          { key: "full", code: "storage.disk_full", severity: "error", owner: "box", params: {} },
        ],
      }),
    );
    const { el } = await mount(api);
    el.canRestart = true;
    await el.updateComplete;
    expect(q(el, "wt-tabs")).toBeNull();
    expect(text(q(el, "[data-test=box-role]"))).toBe(words);
    expect(getComputedStyle(q(el, "[data-test=box-role]")!).fontSize).toBe(
      getComputedStyle(q(el, "[data-test=row-clock] .line")!).fontSize,
    );
    expect(
      q(el, "[data-test=box-network]")!.getBoundingClientRect().top -
        q(el, "[data-test=row-disk]")!.getBoundingClientRect().bottom,
    ).toBeCloseTo(8);
    expect(qa(el, ".rows li").map((node) => node.getAttribute("data-test"))).toEqual([
      "row-clock",
      "row-disk",
    ]);
    expect(q(el, "[data-test=row-disk]")?.getAttribute("data-state")).toBe("attention");
    expect(text(q(el, "[data-test=box-network]"))).toContain("192.0.2.8");
    expect(
      q(el, "[data-test=wifi-scan], [data-test=wifi-forget], [data-test=automatic-upgrades]"),
    ).toBeNull();
    expect(!!q(el, "[data-test=box-restart]")).toBe(true);
    expect(freeButton(el)).toBeNull();
    expect(api.freeBoxSpace).not.toHaveBeenCalled();
  });
});

describe("dashboard-box-status-screen's layout", () => {
  const box = (el: BoxStatusScreen, selector: string) =>
    (q(el, selector) as HTMLElement).getBoundingClientRect();

  async function mountAt(width: number, api: DashboardApi) {
    const mounted = await mount(api, () => true);
    mounted.host.style.width = `${width}px`;
    await flush(mounted.el);
    return mounted;
  }

  it.each(["low", "replaced", "backup", "unknown"])(
    "puts Disk not locked last for %s",
    async (state) => {
      const low = "storage.space_low";
      const params = { freeBytes: 1_800_000_000 };
      const answer = health(
        {
          role: state === "replaced" ? "replaced" : "main",
          canFree: state !== "replaced",
          notices:
            state === "low"
              ? [{ key: low, code: low, severity: "warning", params, owner: "box" }]
              : [],
        },
        {
          notLocked: true,
          freeBytes: state === "low" ? params.freeBytes : 18_000_000_000,
          otherBytes: state === "low" ? 29_740_000_000 : 13_540_000_000,
          reclaimable: { bytes: 45_000_000, backupRunning: state === "backup" },
          ...(state === "unknown"
            ? {
                freeBytes: null,
                totalBytes: null,
                databaseBytes: null,
                backupsBytes: null,
                logBytes: null,
                otherBytes: null,
              }
            : {}),
        },
      );
      const alerts = state === "low" ? [alert(low, "box", { params })] : [];
      const { el } = await mountAt(358, stubApi({}, answer, alerts));
      const words = q(el, "[data-test=row-disk] .words")!;
      expect(q(el, "[data-test=row-disk]")!.getAttribute("data-state")).toBe(
        state === "low" || state === "unknown" ? "attention" : "ok",
      );
      if (state === "unknown") expect(words.querySelectorAll(".detail")).toHaveLength(1);
      if (state === "low") {
        expect(text(words)).toContain("Nearly full: 1.8 GB free of 32 GB");
        expect(text(words)).not.toContain(alertMessage(low, params, "en"));
      }
      expect(text(words.lastElementChild)).toBe(
        "Disk not locked: anybody who steals it can read everything on it.",
      );
    },
  );

  it("keeps Disk not locked on its own line above Free on a phone", async () => {
    const { el } = await mountAt(
      358,
      stubApi(
        {},
        health({}, { notLocked: true, freeBytes: 18_000_000_000, otherBytes: 13_540_000_000 }),
      ),
    );
    const details = q(el, "[data-test=row-disk]")!.querySelectorAll(".detail");
    expect(details).toHaveLength(2);
    expect(text(details[1]!)).toBe(t("box_status.disk.not_locked"));
    expect(details[1]!.getBoundingClientRect().top).toBeGreaterThanOrEqual(
      details[0]!.getBoundingClientRect().bottom,
    );
    expect(box(el, "[data-test=row-disk] [data-test=free]").top).toBeGreaterThanOrEqual(
      details[1]!.getBoundingClientRect().bottom,
    );
  });

  it("on a wide page puts the name, the words and the actions side by side, as picture 4 does", async () => {
    openTab("selling");
    const { el } = await mountAt(1000, stubApi({}, health(), [PRINTER_ALERT]));
    const name = box(el, "[data-test=row-printers] .name");
    const line = box(el, "[data-test=row-printers] .line");
    const goTo = box(el, "[data-test=row-printers] [data-test=go-to]");
    expect(name.right).toBeLessThanOrEqual(line.left);
    expect(Math.abs(name.top - line.top)).toBeLessThan(name.height);
    expect(goTo.left).toBeGreaterThanOrEqual(line.right);
    expect(box(el, "[data-test=row-sales] .line").left).toBe(line.left);
  });

  it("on a phone puts the name above the words and the actions below them, across the row", async () => {
    openTab("selling");
    const { el } = await mountAt(358, stubApi({}, health(), [PRINTER_ALERT]));
    const name = box(el, "[data-test=row-printers] .name");
    const line = box(el, "[data-test=row-printers] .line");
    const detail = box(el, "[data-test=row-printers] .detail");
    const goTo = box(el, "[data-test=row-printers] [data-test=go-to]");
    expect(name.bottom).toBeLessThanOrEqual(line.top);
    expect(goTo.top).toBeGreaterThanOrEqual(detail.bottom);
    expect(goTo.left).toBeGreaterThanOrEqual(line.left);
    await userEvent.click(
      el.shadowRoot!.querySelector("wt-tabs")!.shadowRoot!.querySelectorAll("[role=tab]")[1]!,
    );
    expect(q(el, "[data-test=row-disk]")!.checkVisibility()).toBe(true);
    expect(box(el, "[data-test=row-disk] [data-test=free]").top).toBeGreaterThanOrEqual(
      box(el, "[data-test=row-disk] .detail").bottom,
    );
  });

  it("draws the part's name in bold", async () => {
    const { el, host } = await mount(stubApi());
    const probe = document.createElement("span");
    probe.style.fontWeight = "var(--wt-font-weight-bold)";
    host.appendChild(probe);
    expect(getComputedStyle(q(el, "[data-test=row-disk] .name")!).fontWeight).toBe(
      getComputedStyle(probe).fontWeight,
    );
  });

  it("keeps the disk figures below the line on a replaced box without a Free explanation", async () => {
    const { el } = await mount(stubApi({}, health({ role: "replaced", canFree: false })));
    const detail = box(el, "[data-test=row-disk] .detail");
    const line = box(el, "[data-test=row-disk] .line");
    expect(detail.top).toBeGreaterThanOrEqual(line.bottom);
    expect(q(el, "[data-test=row-disk] .aside")).toBeNull();
  });
});

describe("dashboard-box-status-screen's check of the box's clock with this device", () => {
  const BOX_AT = "2026-10-22T18:10:00.000Z";
  const CLOCK_UNUSABLE = {
    key: "clock.unusable",
    code: "clock.unusable",
    severity: "error" as const,
    params: { clockAt: "2023-01-01T00:00:00.000Z", offsetMinutes: 60 },
    owner: "fiscal-verifactu",
  };
  const REFUSED = (reason: string) => ({ code: "clock.set_refused", params: { reason } });
  const atSeconds = (iso: string) =>
    `${formatAbsoluteTime(iso, currentLocale())}:${iso.slice(17, 19)}`;

  function deviceNow(iso: string): void {
    const spy = vi.spyOn(Date, "now").mockReturnValue(Date.parse(iso));
    onTestFinished(() => spy.mockRestore());
  }

  function clockApi(
    answer: Partial<BoxHealth> = { notices: [CLOCK_UNUSABLE] },
    overrides: Partial<Record<keyof DashboardApi, unknown>> = {},
  ): DashboardApi {
    const api = stubApi(
      {
        clockChallenge: vi
          .fn()
          .mockResolvedValueOnce({ challengeId: "ch-1", boxAt: BOX_AT })
          .mockResolvedValue({ challengeId: "ch-2", boxAt: BOX_AT }),
        ...overrides,
      },
      { ...health(), ...answer },
    );
    vi.spyOn(api.liveData, "refresh");
    return api;
  }

  async function mountClock(api: DashboardApi, canCheckClock = true) {
    const mounted = await mountWidget<BoxStatusScreen>("dashboard-box-status-screen", {
      api,
      canCheckClock,
    });
    await flush(mounted.el);
    return mounted.el;
  }

  const openButton = (el: BoxStatusScreen) =>
    q(el, "[data-test=row-clock] [data-test=clock-check]") as HTMLElement | null;
  const dialog = (el: BoxStatusScreen) =>
    q(el, "[data-test=clock-check-dialog]") as HTMLElement & { open: boolean };
  const buttons = (el: BoxStatusScreen) =>
    qa(el, "[data-test=clock-check-dialog] wt-form-actions wt-button").map((button) => [
      button.getAttribute("data-test"),
      button.getAttribute("variant"),
      text(button),
    ]);
  const footerMessage = (el: BoxStatusScreen) =>
    text(dialog(el).shadowRoot!.querySelector(".footer [data-error]"));

  async function open(el: BoxStatusScreen): Promise<void> {
    await userEvent.click(openButton(el)!);
    await flush(el);
  }

  it("offers the check only to an administrator, and only while the clock reads before 28-10-2024", async () => {
    expect(openButton(await mountClock(clockApi(), false))).toBeNull();
    cleanupWidgets();
    expect(openButton(await mountClock(clockApi({ notices: [] })))).toBeNull();
    cleanupWidgets();
    const el = await mountClock(clockApi());
    expect(text(openButton(el))).toBe("Check with this device's time");
    expect(openButton(el)!.getAttribute("variant")).toBe("secondary");
    expect(dialog(el).open).toBe(false);
  });

  it("offers a manager an administrator sign-in in place of the check", async () => {
    const signIn = (el: BoxStatusScreen) =>
      q(el, "[data-test=row-clock] [data-test=clock-admin-sign-in]") as HTMLElement | null;
    expect(signIn(await mountClock(clockApi({ notices: [] }), false))).toBeNull();
    cleanupWidgets();
    const admin = await mountClock(clockApi());
    expect(signIn(admin)).toBeNull();
    expect(q(admin, "[data-test=row-clock] [data-test=clock-admin-hint]")).toBeNull();
    cleanupWidgets();
    openTab("box");
    const el = await mountClock(clockApi(), false);
    expect(openButton(el)).toBeNull();
    expect(text(signIn(el))).toBe(t("staff.sign_in_as_admin"));
    expect(text(q(el, "[data-test=row-clock] [data-test=clock-admin-hint]"))).toBe(
      "Confirming or correcting the box's date and time needs Manage boxes. Signing in again signs you out here first.",
    );
    const asked = vi.fn();
    document.body.addEventListener("admin-sign-in", asked);
    try {
      await userEvent.click(signIn(el)!);
    } finally {
      document.body.removeEventListener("admin-sign-in", asked);
    }
    expect(asked).toHaveBeenCalledOnce();
  });

  it("explains the check in a help-mode tooltip beside its button", async () => {
    const el = await mountClock(clockApi());
    const tooltip = q(el, "[data-test=row-clock] .clock-check-action wt-help-tooltip")!;
    expect(tooltip.getAttribute("mode")).toBe("help-mode");
    expect(tooltip.getAttribute("aria-label")).toBe("What this check does");
    expect(tooltip.getAttribute("aria-label")).toBe(t("box_status.clock_check_help_label"));
    expect(text(tooltip)).toBe(
      "Compares the box's clock with this device's. While payments wait for the box's time, a match within a minute confirms it and payments start again; otherwise, if the box can set its own clock, you can set it from this device. Check that this device shows the right time first. It does not work on the box's own screen.",
    );
    expect(tooltip.getAttribute("guide-label")).toBe(t("box_status.clock_check_help_guide"));
  });

  it.each([
    ["en", "/help/en/box-status#clock-own-device"],
    ["es", "/help/es/box-status#clock-own-device"],
  ])("the check's help tooltip links to the guide's clock section in %s", async (locale, href) => {
    setLocale(locale);
    const el = await mountClock(clockApi());
    const tooltip = q(el, "[data-test=row-clock] .clock-check-action wt-help-tooltip")!;
    expect(tooltip.getAttribute("guide-href")).toBe(href);
    expect(tooltip.getAttribute("guide-href")).toBe(guideHref("box-status.clock-own-device"));
    expect(text(tooltip)).toBe(t("box_status.clock_check_help"));
  });

  it("hangs the check's help badge over its button's top trailing corner while help is on", async () => {
    setHelpMode(true);
    onTestFinished(() => setHelpMode(false));
    const el = await mountClock(clockApi());
    const button = openButton(el)!.getBoundingClientRect();
    const badge = q(el, ".clock-check-action wt-help-tooltip")!.getBoundingClientRect();
    expect(badge.width).toBeGreaterThan(0);
    const [x, y] = [badge.left + badge.width / 2, badge.top + badge.height / 2];
    expect(Math.abs(x - button.right)).toBeLessThanOrEqual(1);
    expect(Math.abs(y - button.top)).toBeLessThanOrEqual(1);
  });

  it("shows the box's time and this device's, and offers only Close when they agree", async () => {
    deviceNow("2026-10-22T18:10:20.000Z");
    const api = clockApi();
    const el = await mountClock(api);
    await open(el);
    expect(api.clockChallenge).toHaveBeenCalledTimes(1);
    expect(dialog(el).open).toBe(true);
    expect(dialog(el).getAttribute("heading")).toBe("Check with this device's time");
    expect(text(q(el, "[data-test=clock-check-times]"))).toBe(
      `The box's clock says ${atSeconds(BOX_AT)}. This device says ${atSeconds("2026-10-22T18:10:20.000Z")}.`,
    );
    expect(q(el, "[data-test=clock-check-verdict]")).toBeNull();
    expect(buttons(el)).toEqual([["clock-check-close", "secondary", "Close"]]);
  });

  it("says when the two cannot be shown to agree within a minute and offers only Close", async () => {
    deviceNow("2026-10-22T18:11:01.000Z");
    const el = await mountClock(clockApi());
    await open(el);
    expect(text(q(el, "[data-test=clock-check-verdict]"))).toBe(
      "The box could not show that its clock is within a minute of your device's.",
    );
    expect(buttons(el)).toEqual([["clock-check-close", "secondary", "Close"]]);
  });

  it("words the dialog in Spanish from the words file", async () => {
    setLocale("es");
    deviceNow("2026-10-22T18:10:20.000Z");
    const el = await mountClock(clockApi());
    expect(text(openButton(el))).toBe(t("box_status.clock.admin.open"));
    await open(el);
    expect(text(q(el, "[data-test=clock-check-times]"))).toBe(
      fill("box_status.clock.admin.times", {
        box: atSeconds(BOX_AT),
        device: atSeconds("2026-10-22T18:10:20.000Z"),
      }),
    );
    expect(q(el, "[data-test=clock-check-verdict]")).toBeNull();
  });

  it.each([
    [20_000, 40_000, true],
    [20_000, 40_001, false],
    [120_000, -60_000, true],
    [120_002, -60_001, false],
  ] as const)(
    "judges a %i ms round trip sent %i ms after the box's time by the difference plus half the trip",
    async (roundTripMs, sentAfterBoxMs, agrees) => {
      let now = Date.parse(BOX_AT) + sentAfterBoxMs;
      const spy = vi.spyOn(Date, "now").mockImplementation(() => now);
      onTestFinished(() => spy.mockRestore());
      const clockChallenge = vi.fn(async () => {
        now += roundTripMs;
        return { challengeId: "ch-1", boxAt: BOX_AT };
      });
      const el = await mountClock(clockApi({ notices: [CLOCK_UNUSABLE] }, { clockChallenge }));
      await open(el);
      const verdict = q(el, "[data-test=clock-check-verdict]");
      if (agrees) expect(verdict).toBeNull();
      else expect(text(verdict)).toBe(t("box_status.clock.admin.differ"));
    },
  );

  it("says at once that the box's own screen cannot check its clock", async () => {
    const api = clockApi(
      { notices: [CLOCK_UNUSABLE] },
      { clockChallenge: vi.fn().mockRejectedValue(REFUSED("same_machine")) },
    );
    const el = await mountClock(api);
    await open(el);
    expect(dialog(el).open).toBe(true);
    expect(footerMessage(el)).toBe("This screen is the box itself, so its clock is the box's own.");
    expect(q(el, "[data-test=clock-check-times]")).toBeNull();
    expect(buttons(el)).toEqual([["clock-check-close", "secondary", "Close"]]);
    expect(api.liveData.refresh).toHaveBeenCalled();
  });

  it("words the box's own screen in Spanish from the words file", async () => {
    setLocale("es");
    const el = await mountClock(
      clockApi(
        { notices: [CLOCK_UNUSABLE] },
        { clockChallenge: vi.fn().mockRejectedValue(REFUSED("same_machine")) },
      ),
    );
    await open(el);
    expect(footerMessage(el)).toBe(t("box_status.clock.admin.set.refused.same_machine"));
  });

  it("closes on Escape", async () => {
    deviceNow("2026-10-22T18:10:20.000Z");
    const el = await mountClock(clockApi());
    await open(el);
    const closed = new Promise((resolve) =>
      dialog(el).addEventListener("wt-close", resolve, { once: true }),
    );
    await userEvent.keyboard("{Escape}");
    await closed;
    await vi.waitFor(() => expect(dialog(el).open).toBe(false));
  });

  describe("when the box can set its own clock", () => {
    const SETTABLE: BoxHealth["clock"] = {
      ...health().clock,
      sync: { synced: false, source: "timedatectl", warn: true },
    };
    const DEVICE_AT = "2026-10-22T19:30:05.000Z";
    const SET_REFUSED = (reason: string) => ({ code: "clock.set_refused", params: { reason } });
    const QUESTION = `The box's clock says ${atSeconds(BOX_AT)}. Your device says ${atSeconds(DEVICE_AT)}. Use your device's time?`;
    const UNUSABLE = {
      key: "clock.unusable",
      code: "clock.unusable",
      severity: "error" as const,
      params: { clockAt: "2023-01-01T00:00:00.000Z", offsetMinutes: 60 },
      owner: "fiscal-verifactu",
    };

    function setApi(
      answer: Partial<BoxHealth> = { notices: [UNUSABLE], clock: SETTABLE },
      overrides: Partial<Record<keyof DashboardApi, unknown>> = {},
    ): DashboardApi {
      return clockApi(answer, {
        clockSet: vi.fn().mockResolvedValue({
          confirmationId: "c-2",
          stepMs: 600_000,
          confirmedAt: DEVICE_AT,
        }),
        ...overrides,
      });
    }

    async function useThisTime(el: BoxStatusScreen): Promise<void> {
      await userEvent.click(q(el, "[data-test=clock-set-confirm]")!);
      await flush(el);
    }

    it("asks to use this device's time when the box can set its clock and the times differ", async () => {
      deviceNow(DEVICE_AT);
      const el = await mountClock(setApi());
      await open(el);
      expect(text(q(el, "[data-test=clock-set-question]"))).toBe(QUESTION);
      expect(q(el, "[data-test=clock-check-verdict]")).toBeNull();
      expect(buttons(el)).toEqual([
        ["clock-check-cancel", "secondary", "Cancel"],
        ["clock-set-confirm", "primary", "Use this time"],
      ]);
    });

    it("offers only Close when the box can set its clock and the times agree", async () => {
      deviceNow("2026-10-22T18:10:20.000Z");
      const el = await mountClock(setApi());
      await open(el);
      expect(q(el, "[data-test=clock-set-question]")).toBeNull();
      expect(q(el, "[data-test=clock-check-verdict]")).toBeNull();
      expect(buttons(el)).toEqual([["clock-check-close", "secondary", "Close"]]);
    });

    it.each([
      [
        "has no time service the box can set",
        { synced: false, source: "unavailable", warn: false },
      ],
      ["is kept in time over the internet", { synced: true, source: "timedatectl", warn: false }],
    ] as const)(
      "shows today's differing sentence and Close only when the box %s",
      async (_, sync) => {
        deviceNow(DEVICE_AT);
        const el = await mountClock(
          setApi({ notices: [UNUSABLE], clock: { ...SETTABLE, sync: { ...sync } } }),
        );
        await open(el);
        expect(q(el, "[data-test=clock-set-question]")).toBeNull();
        expect(text(q(el, "[data-test=clock-check-verdict]"))).toBe(
          t("box_status.clock.admin.differ"),
        );
        expect(buttons(el)).toEqual([["clock-check-close", "secondary", "Close"]]);
      },
    );

    it("offers the check, and this device's time, while the box's clock reads before 28-10-2024", async () => {
      deviceNow(DEVICE_AT);
      const el = await mountClock(setApi({ notices: [UNUSABLE], clock: SETTABLE }));
      expect(text(openButton(el))).toBe(t("box_status.clock.admin.open"));
      await open(el);
      expect(text(q(el, "[data-test=clock-set-question]"))).toBe(QUESTION);
    });

    it("sets the clock with a fresh challenge answered at once with this device's time, says so and reads again", async () => {
      deviceNow(DEVICE_AT);
      const api = setApi();
      const el = await mountClock(api);
      await open(el);
      await useThisTime(el);
      expect(api.clockChallenge).toHaveBeenCalledTimes(2);
      expect(api.clockSet).toHaveBeenCalledExactlyOnceWith({
        challengeId: "ch-2",
        deviceAt: Date.parse(DEVICE_AT),
      });
      expect(dialog(el).open).toBe(true);
      expect(text(q(el, "[data-test=clock-set-done]"))).toBe("The box's clock is set.");
      expect(q(el, "[data-test=clock-set-question]")).toBeNull();
      expect(buttons(el)).toEqual([["clock-check-close", "secondary", "Close"]]);
      expect(api.liveData.refresh).toHaveBeenCalled();
    });

    it.each([
      [30 * 60_000, false],
      [-(30 * 60_000), false],
      [30 * 60_000 + 1, true],
      [-(30 * 60_000 + 1), true],
    ])(
      "after a step of %i ms asks to sign in again only past the 30-minute idle limit",
      async (stepMs, signInAgain) => {
        deviceNow(DEVICE_AT);
        const api = setApi(undefined, {
          clockSet: vi
            .fn()
            .mockResolvedValue({ confirmationId: "c-2", stepMs, confirmedAt: DEVICE_AT }),
        });
        const el = await mountClock(api);
        await open(el);
        await useThisTime(el);
        expect(text(q(el, "[data-test=clock-set-done]"))).toBe(
          signInAgain
            ? "The box's clock is set. Sign in again to go on."
            : "The box's clock is set.",
        );
      },
    );

    it("reads again at once after a step that signs this session out", async () => {
      deviceNow(DEVICE_AT);
      const api = setApi(undefined, {
        clockSet: vi
          .fn()
          .mockResolvedValue({ confirmationId: "c-2", stepMs: 86_400_000, confirmedAt: DEVICE_AT }),
      });
      const el = await mountClock(api);
      await open(el);
      vi.mocked(api.liveData.refresh).mockClear();
      await useThisTime(el);
      expect(api.liveData.refresh).toHaveBeenCalledOnce();
    });

    const REFUSAL_WORDS = [
      [
        "synchronised",
        "box_status.clock.admin.set.refused.synchronised",
        "The box keeps its clock in time over the internet and says it is right, so it does not take a time from a device.",
        false,
      ],
      [
        "stale",
        "box_status.clock.admin.set.refused.stale",
        "The box's clock changed while this was being checked.",
        true,
      ],
      [
        "host_unavailable",
        "box_status.clock.admin.set.refused.host_unavailable",
        "This box cannot set its own clock: the part of the box that does that is not answering. If the box can reach the internet, its time service may still put the clock right by itself.",
        false,
      ],
      [
        "target_invalid",
        "box_status.clock.admin.set.refused.target_invalid",
        "Your device's date is not one the box can take.",
        false,
      ],
      [
        "pending_step",
        "box_status.clock.admin.set.refused.pending_step",
        "The box has not finished saving its last clock change.",
        false,
      ],
      [
        "same_machine",
        "box_status.clock.admin.set.refused.same_machine",
        "This screen is the box itself, so its clock is the box's own.",
        true,
      ],
      [
        "not_stopped",
        "box_status.clock.admin.set.refused.not_stopped",
        "The box's clock no longer needs setting.",
        true,
      ],
    ] as const;

    it.each(REFUSAL_WORDS)(
      "words a set refused as %s above the buttons and reads again",
      async (reason, _key, words, onlyClose) => {
        deviceNow(DEVICE_AT);
        const api = setApi(undefined, { clockSet: vi.fn().mockRejectedValue(SET_REFUSED(reason)) });
        const el = await mountClock(api);
        await open(el);
        await useThisTime(el);
        expect(dialog(el).open).toBe(true);
        expect(footerMessage(el)).toBe(words);
        expect(api.liveData.refresh).toHaveBeenCalled();
        expect(buttons(el)).toEqual(
          onlyClose
            ? [["clock-check-close", "secondary", "Close"]]
            : [
                ["clock-check-cancel", "secondary", "Cancel"],
                ["clock-set-confirm", "primary", "Use this time"],
              ],
        );
      },
    );

    it.each(REFUSAL_WORDS)("words a set refused as %s in Spanish", async (reason, key) => {
      setLocale("es");
      deviceNow(DEVICE_AT);
      const el = await mountClock(
        setApi(undefined, { clockSet: vi.fn().mockRejectedValue(SET_REFUSED(reason)) }),
      );
      await open(el);
      await useThisTime(el);
      expect(footerMessage(el)).toBe(es[key]);
    });

    it.each([
      ["refused", "box_status.clock.admin.set.failed.refused", "The box could not set its clock."],
      [
        "unverified",
        "box_status.clock.admin.set.failed.unverified",
        "The box moved its clock but could not confirm it landed on your device's time.",
      ],
    ] as const)("words a set that failed as %s, in each language", async (reason, key, words) => {
      for (const locale of ["en", "es"]) {
        setLocale(locale);
        deviceNow(DEVICE_AT);
        const api = setApi(undefined, {
          clockSet: vi.fn().mockRejectedValue({ code: "clock.set_failed", params: { reason } }),
        });
        openTab("box");
        const el = await mountClock(api);
        await open(el);
        await useThisTime(el);
        expect(footerMessage(el)).toBe(locale === "en" ? words : es[key]);
        expect(buttons(el)).toEqual([["clock-check-close", "secondary", t("action.close")]]);
        expect(api.liveData.refresh).toHaveBeenCalled();
        cleanupWidgets();
      }
    });

    it.each([["same_machine", "box_status.clock.admin.set.refused.same_machine"]] as const)(
      "words a challenge refused as %s during a set as a refused set, leaving Close",
      async (reason, key) => {
        deviceNow(DEVICE_AT);
        const api = setApi(undefined, {
          clockChallenge: vi
            .fn()
            .mockResolvedValueOnce({ challengeId: "ch-1", boxAt: BOX_AT })
            .mockRejectedValue(REFUSED(reason)),
        });
        const el = await mountClock(api);
        await open(el);
        await useThisTime(el);
        expect(api.clockSet).not.toHaveBeenCalled();
        expect(footerMessage(el)).toBe(t(key));
        expect(buttons(el)).toEqual([["clock-check-close", "secondary", "Close"]]);
      },
    );

    it("names the tax agency Hacienda in every Spanish clock sentence", () => {
      const clockKeys = Object.keys(es).filter((key) => key.startsWith("box_status.clock"));
      expect(clockKeys.length).toBeGreaterThan(0);
      for (const key of clockKeys)
        expect(es[key as keyof typeof es], key).not.toContain("Agencia Tributaria");
    });

    it("words the question and its button in Spanish from the words file", async () => {
      setLocale("es");
      deviceNow(DEVICE_AT);
      const el = await mountClock(
        setApi(undefined, { clockSet: vi.fn().mockRejectedValue(SET_REFUSED("synchronised")) }),
      );
      await open(el);
      expect(text(q(el, "[data-test=clock-set-question]"))).toBe(
        fill("box_status.clock.admin.set.question", {
          box: atSeconds(BOX_AT),
          device: atSeconds(DEVICE_AT),
        }),
      );
      expect(text(q(el, "[data-test=clock-set-confirm]"))).toBe(
        es["box_status.clock.admin.set.confirm"],
      );
    });

    it("shows the times with only Close when the box finds the fresh times agree", async () => {
      deviceNow(DEVICE_AT);
      const api = setApi(undefined, { clockSet: vi.fn().mockRejectedValue(SET_REFUSED("agrees")) });
      const el = await mountClock(api);
      await open(el);
      vi.mocked(api.liveData.refresh).mockClear();
      await useThisTime(el);
      expect(api.liveData.refresh).toHaveBeenCalled();
      expect(footerMessage(el)).toBe("");
      expect(q(el, "[data-test=clock-check-verdict]")).toBeNull();
      expect(buttons(el)).toEqual([["clock-check-close", "secondary", "Close"]]);
    });

    it("stops offering this device's time once the box says nothing is left to set", async () => {
      deviceNow(DEVICE_AT);
      const el = await mountClock(
        setApi(undefined, { clockSet: vi.fn().mockRejectedValue(SET_REFUSED("not_stopped")) }),
      );
      await open(el);
      await useThisTime(el);
      expect(q(el, "[data-test=clock-set-question]")).toBeNull();
      expect(buttons(el)).toEqual([["clock-check-close", "secondary", "Close"]]);
    });

    it("words any other refusal by its code", async () => {
      deviceNow(DEVICE_AT);
      const el = await mountClock(
        setApi(undefined, { clockSet: vi.fn().mockRejectedValue(SET_REFUSED("a_new_reason")) }),
      );
      await open(el);
      await useThisTime(el);
      expect(footerMessage(el)).toBe("The box's clock was not set.");
      expect(footerMessage(el)).toBe(codeMessage("clock.set_refused"));
      expect(q(el, "[data-test=clock-set-confirm]")).not.toBeNull();
    });

    it("sends one set per press and holds both buttons while it is sent", async () => {
      deviceNow(DEVICE_AT);
      const pending = deferred<unknown>();
      const api = setApi(undefined, { clockSet: vi.fn(() => pending.promise) });
      const el = await mountClock(api);
      await open(el);
      await userEvent.click(q(el, "[data-test=clock-set-confirm]")!);
      await flush(el);
      const confirm = q(el, "[data-test=clock-set-confirm]")!;
      expect(confirm.hasAttribute("disabled")).toBe(true);
      expect(confirm.hasAttribute("loading")).toBe(true);
      expect(q(el, "[data-test=clock-check-cancel]")!.hasAttribute("disabled")).toBe(true);
      (confirm as HTMLElement).click();
      await flush(el);
      expect(api.clockSet).toHaveBeenCalledTimes(1);
      pending.resolve({ confirmationId: "c-2", stepMs: 1_000, confirmedAt: DEVICE_AT });
      await flush(el);
      expect(text(q(el, "[data-test=clock-set-done]"))).toBe("The box's clock is set.");
    });

    it("asks afresh, not 'set', when the check is opened again after a set", async () => {
      deviceNow(DEVICE_AT);
      const el = await mountClock(setApi());
      await open(el);
      await useThisTime(el);
      await userEvent.click(q(el, "[data-test=clock-check-close]")!);
      await flush(el);
      await open(el);
      expect(q(el, "[data-test=clock-set-done]")).toBeNull();
      expect(text(q(el, "[data-test=clock-set-question]"))).toBe(QUESTION);
    });
  });

  describe("while the start waits for its time", () => {
    const WAITING_CLOCK: BoxHealth["clock"] = {
      ...health().clock,
      sync: { synced: false, source: "timedatectl", warn: true },
      waiting: { boxAt: BOX_AT, agreed: 1, hostAnswers: true, cause: "start" },
    };
    const SILENT_CLOCK: BoxHealth["clock"] = {
      ...health().clock,
      sync: { synced: false, source: "unavailable", warn: false },
      waiting: { boxAt: BOX_AT, agreed: 0, hostAnswers: false, cause: "start" },
    };
    const CONFIRMED = { confirmationId: null, stepMs: 0, confirmedAt: BOX_AT };
    const confirmButton = (el: BoxStatusScreen) =>
      q(el, "[data-test=row-clock] [data-test=clock-confirm]") as HTMLElement | null;

    function waitingApi(
      clock: BoxHealth["clock"] = WAITING_CLOCK,
      overrides: Partial<Record<keyof DashboardApi, unknown>> = {},
    ): DashboardApi {
      return clockApi(
        { notices: [], clock },
        {
          clockConfirm: vi.fn().mockResolvedValue(CONFIRMED),
          clockSet: vi.fn().mockResolvedValue({
            confirmationId: "c-2",
            stepMs: 172_800_000,
            confirmedAt: BOX_AT,
          }),
          ...overrides,
        },
      );
    }

    it("offers the confirmation, with its help, and the check with this device's time", async () => {
      const el = await mountClock(waitingApi());
      expect(q(el, "[data-test=row-clock]")!.getAttribute("data-state")).toBe("stopped");
      expect(qa(el, "[data-test=row-clock] .actions wt-button")).toEqual([
        openButton(el),
        confirmButton(el),
      ]);
      expect(text(confirmButton(el))).toBe("The date and time are right");
      const help = q(el, "[data-test=clock-confirm] + wt-help-tooltip")!;
      expect(help.getAttribute("mode")).toBe("help-mode");
      expect(help.getAttribute("guide-href")).toBe("/help/en/box-status#clock-waiting");
      expect(text(help)).toBe(
        "Press this only if the date and time above match a clock you trust. If they do not, use “Check with this device's time”.",
      );
      expect(text(openButton(el))).toBe(t("box_status.clock.admin.open"));
    });

    it("offers both choices while a future-date refusal is why it waits", async () => {
      const el = await mountClock(
        waitingApi({
          ...WAITING_CLOCK,
          waiting: { ...WAITING_CLOCK.waiting!, cause: "future_date_refused" },
        }),
      );
      expect(text(confirmButton(el))).toBe("The date and time are right");
      expect(text(openButton(el))).toBe(t("box_status.clock.admin.open"));
    });

    it("offers both choices while it waits to open a new fiscal installation", async () => {
      const el = await mountClock(
        waitingApi({
          ...WAITING_CLOCK,
          waiting: { ...WAITING_CLOCK.waiting!, cause: "identity_change" },
        }),
      );
      expect(text(confirmButton(el))).toBe("The date and time are right");
      expect(text(openButton(el))).toBe(t("box_status.clock.admin.open"));
    });

    it("offers no confirmation of a date and time it does not show while the new fiscal installation is blocked", async () => {
      const el = await mountClock(
        waitingApi(
          {
            ...WAITING_CLOCK,
            waiting: { ...WAITING_CLOCK.waiting!, cause: "identity_change" },
          },
          {
            listAlerts: vi.fn().mockResolvedValue({
              visible: true,
              alerts: [alert("sif.identity_change_blocked", "box", { severity: "error" })],
            }),
          },
        ),
      );
      el.canRestart = true;
      await el.updateComplete;
      const clock = q(el, "[data-test=row-clock]")!;
      expect(text(clock.querySelector(".line"))).toBe(
        "The box could not open its new fiscal installation for the new software producer, so it is not taking payments. It keeps trying.",
      );
      expect(clock.querySelector("[data-test=row-alert]")).toBeNull();
      expect(confirmButton(el)).toBeNull();
      expect(clock.querySelector("[data-test=clock-confirm-help]")).toBeNull();
      expect(text(openButton(el))).toBe(t("box_status.clock.admin.open"));
      expect(text(q(el, "[data-test=box-restart]"))).toBe(t("box_status.restart.title"));
    });

    it("confirms the box's time as shown, and the row goes once the box is read again", async () => {
      const api = waitingApi();
      vi.mocked(api.getBoxHealth)
        .mockResolvedValueOnce({ ...health(), clock: WAITING_CLOCK })
        .mockResolvedValue(health());
      const el = await mountClock(api);
      await userEvent.click(confirmButton(el)!);
      await flush(el);
      expect(api.clockConfirm).toHaveBeenCalledExactlyOnceWith({
        challengeId: "ch-1",
        asShown: true,
      });
      expect(api.liveData.refresh).toHaveBeenCalled();
      await vi.waitFor(() =>
        expect(q(el, "[data-test=row-clock]")!.getAttribute("data-state")).toBe("ok"),
      );
      expect(confirmButton(el)).toBeNull();
      expect(openButton(el)).toBeNull();
    });

    it("shows a confirmation refused because the clock changed beside its button", async () => {
      const el = await mountClock(
        waitingApi(WAITING_CLOCK, { clockConfirm: vi.fn().mockRejectedValue(REFUSED("stale")) }),
      );
      await userEvent.click(confirmButton(el)!);
      await flush(el);
      const refusal = q(
        el,
        "[data-test=row-clock] [data-test=clock-confirm-refused] .form-message",
      );
      expect(refusal!.getAttribute("role")).toBe("alert");
      expect(text(refusal)).toBe("The box's clock changed while this was being sent.");
      expect(confirmButton(el)!.hasAttribute("disabled")).toBe(false);
    });

    it.each(["ca-ES", "ca-ES-valencia"] as const)(
      "shows the clock wait and its confirmation refusal in %s",
      async (locale) => {
        setLocale(locale);
        const words = {
          ...regionalDashboardCatalogues["ca-ES"],
          ...regionalDashboardCatalogues[locale],
        } as Partial<Record<string, string>>;
        const el = await mountClock(
          waitingApi(WAITING_CLOCK, { clockConfirm: vi.fn().mockRejectedValue(REFUSED("stale")) }),
        );
        expect(text(q(el, "h1"))).toBe(words["nav.box_status"]);
        expect(text(q(el, "[data-test=row-clock] .line"))).toBe(
          words["box_status.sales.clock_waiting"],
        );
        const clockText = text(q(el, "[data-test=row-clock]"));
        expect(clockText).toContain(
          words["box_status.clock.says"]!.replace("{boxAt}", formatAbsoluteTime(BOX_AT, locale)),
        );
        expect(clockText).toContain(words["box_status.clock.agreed"]!.replace("{agreed}", "1"));
        await userEvent.click(confirmButton(el)!);
        await flush(el);
        const refusal = q(
          el,
          "[data-test=row-clock] [data-test=clock-confirm-refused] .form-message",
        );
        expect(refusal!.getAttribute("role")).toBe("alert");
        expect(text(refusal)).toBe(words["box_status.clock.confirm_refused_stale"]);
        expect(confirmButton(el)!.hasAttribute("disabled")).toBe(false);
      },
    );

    it.each([
      ["en", "/help/en/box-status#clock-waiting"],
      ["es", "/help/es/box-status#clock-waiting"],
    ])(
      "the check's help tooltip links to the guide's waiting section in %s",
      async (locale, href) => {
        setLocale(locale);
        const el = await mountClock(waitingApi());
        const tooltip = q(el, "[data-test=row-clock] .clock-check-action wt-help-tooltip")!;
        expect(tooltip.getAttribute("guide-href")).toBe(href);
      },
    );

    it("does not confirm, and says the clock changed, when the box's time is two days off the row's", async () => {
      const api = waitingApi(WAITING_CLOCK, {
        clockChallenge: vi.fn().mockResolvedValue({
          challengeId: "ch-1",
          boxAt: new Date(Date.parse(BOX_AT) + 2 * 24 * 60 * 60_000).toISOString(),
        }),
      });
      const el = await mountClock(api);
      vi.mocked(api.liveData.refresh).mockClear();
      await userEvent.click(confirmButton(el)!);
      await flush(el);
      expect(api.clockConfirm).not.toHaveBeenCalled();
      expect(
        text(q(el, "[data-test=row-clock] [data-test=clock-confirm-refused] .form-message")),
      ).toBe("The box's time has changed since this page showed it.");
      expect(api.liveData.refresh).toHaveBeenCalled();
    });

    it("says in Spanish that the box's time changed since the page showed it", async () => {
      setLocale("es");
      const el = await mountClock(
        waitingApi(WAITING_CLOCK, {
          clockChallenge: vi.fn().mockResolvedValue({
            challengeId: "ch-1",
            boxAt: new Date(Date.parse(BOX_AT) + 2 * 24 * 60 * 60_000).toISOString(),
          }),
        }),
      );
      await userEvent.click(confirmButton(el)!);
      await flush(el);
      expect(
        text(q(el, "[data-test=row-clock] [data-test=clock-confirm-refused] .form-message")),
      ).toBe("La hora del servidor ha cambiado desde que esta página la mostró.");
    });

    it.each([
      [30_000, true],
      [61_000, false],
    ])("with the box's time %i ms off the row's, confirms: %s", async (offMs, confirms) => {
      const api = waitingApi(WAITING_CLOCK, {
        clockChallenge: vi.fn().mockResolvedValue({
          challengeId: "ch-1",
          boxAt: new Date(Date.parse(BOX_AT) + offMs).toISOString(),
        }),
      });
      const el = await mountClock(api);
      await userEvent.click(confirmButton(el)!);
      await flush(el);
      expect(vi.mocked(api.clockConfirm).mock.calls.length).toBe(confirms ? 1 : 0);
    });

    describe("pressed ten minutes after the row was read", () => {
      const LATER_MS = 10 * 60_000;
      async function pressLater(freshAt: number) {
        let steady = 5_000;
        const spy = vi.spyOn(performance, "now").mockImplementation(() => steady);
        onTestFinished(() => spy.mockRestore());
        const api = waitingApi(WAITING_CLOCK, {
          clockChallenge: vi
            .fn()
            .mockResolvedValue({ challengeId: "ch-1", boxAt: new Date(freshAt).toISOString() }),
        });
        const el = await mountClock(api);
        steady += LATER_MS;
        await userEvent.click(confirmButton(el)!);
        await flush(el);
        return { api, el };
      }

      it("confirms when the box's clock ran on by those ten minutes", async () => {
        const { api } = await pressLater(Date.parse(BOX_AT) + LATER_MS);
        expect(api.clockConfirm).toHaveBeenCalledExactlyOnceWith({
          challengeId: "ch-1",
          asShown: true,
        });
      });

      it("does not confirm when the box's clock still reads the row's time", async () => {
        const { api, el } = await pressLater(Date.parse(BOX_AT));
        expect(api.clockConfirm).not.toHaveBeenCalled();
        expect(
          q(el, "[data-test=row-clock] [data-test=clock-confirm-refused] .form-message"),
        ).not.toBeNull();
      });
    });

    it("forgets a refused confirmation once a read shows the wait has ended", async () => {
      const api = waitingApi(WAITING_CLOCK, {
        clockConfirm: vi.fn().mockRejectedValue(REFUSED("stale")),
      });
      vi.mocked(api.getBoxHealth)
        .mockResolvedValueOnce({ ...health(), clock: WAITING_CLOCK })
        .mockResolvedValueOnce({ ...health(), clock: WAITING_CLOCK })
        .mockResolvedValueOnce(health())
        .mockResolvedValue({ ...health(), clock: WAITING_CLOCK });
      const el = await mountClock(api);
      await userEvent.click(confirmButton(el)!);
      await flush(el);
      expect(q(el, "[data-test=clock-confirm-refused] .form-message")).not.toBeNull();
      api.liveData.refresh();
      await flush(el);
      expect(confirmButton(el)).toBeNull();
      api.liveData.refresh();
      await flush(el);
      expect(confirmButton(el)).not.toBeNull();
      expect(q(el, "[data-test=clock-confirm-refused] .form-message")).toBeNull();
    });

    it("holds the check with this device's time while the confirmation is sent", async () => {
      let answer: (value: unknown) => void = () => undefined;
      const el = await mountClock(
        waitingApi(WAITING_CLOCK, {
          clockConfirm: vi.fn(() => new Promise((resolve) => (answer = resolve))),
        }),
      );
      await userEvent.click(confirmButton(el)!);
      await flush(el);
      expect(openButton(el)!.hasAttribute("disabled")).toBe(true);
      answer(CONFIRMED);
      await flush(el);
      expect(openButton(el)?.hasAttribute("disabled") ?? false).toBe(false);
    });

    it("sets the clock from this device when it is two days off the box's", async () => {
      deviceNow("2026-10-24T18:10:00.000Z");
      const api = waitingApi();
      const el = await mountClock(api);
      await open(el);
      await userEvent.click(q(el, "[data-test=clock-set-confirm]")!);
      await flush(el);
      expect(api.clockSet).toHaveBeenCalledExactlyOnceWith({
        challengeId: "ch-2",
        deviceAt: Date.parse("2026-10-24T18:10:00.000Z"),
      });
      expect(api.clockConfirm).not.toHaveBeenCalled();
      expect(text(q(el, "[data-test=clock-set-done]"))).toBe(
        "The box's clock is set. Sign in again to go on.",
      );
    });

    it("confirms the box's time when this device agrees within a minute", async () => {
      deviceNow("2026-10-22T18:10:20.000Z");
      const api = waitingApi();
      const el = await mountClock(api);
      await open(el);
      expect(api.clockConfirm).toHaveBeenCalledExactlyOnceWith({
        challengeId: "ch-1",
        asShown: true,
      });
      expect(api.clockSet).not.toHaveBeenCalled();
      expect(text(q(el, "[data-test=clock-confirmed]"))).toBe(
        "This device agrees, so the box's time is confirmed.",
      );
      expect(buttons(el)).toEqual([["clock-check-close", "secondary", "Close"]]);
      expect(api.liveData.refresh).toHaveBeenCalled();
    });

    it("offers the confirmation and the check with this device's time, and says why it waits, when the box's clock service is silent", async () => {
      const el = await mountClock(waitingApi(SILENT_CLOCK));
      expect(text(openButton(el))).toBe("Check with this device's time");
      expect(text(confirmButton(el))).toBe(t("box_status.clock.confirm"));
      expect(text(q(el, "[data-test=row-clock] .line"))).toBe(
        "Payments wait until the box’s time is confirmed",
      );
      expect(text(q(el, "[data-test=row-clock]"))).toContain(
        "The box’s clock says 22 Oct 2026 18:10. Devices that agree: 0 of 2. The box cannot tell if its clock is in sync.",
      );
      expect(text(q(el, "[data-test=clock-confirm] + wt-help-tooltip"))).toBe(
        "Press this only if the date and time above match a clock you trust, or use “Check with this device's time” to compare them. If they do not match, the box cannot correct its clock while the part that reads its internet time is not answering, so payments keep waiting.",
      );
    });

    it("confirms the box's time when this device agrees within a minute, while the box's clock service is silent", async () => {
      deviceNow("2026-10-22T18:10:20.000Z");
      const api = waitingApi(SILENT_CLOCK);
      const el = await mountClock(api);
      await open(el);
      expect(api.clockConfirm).toHaveBeenCalledExactlyOnceWith({
        challengeId: "ch-1",
        asShown: true,
      });
      expect(api.clockSet).not.toHaveBeenCalled();
      expect(text(q(el, "[data-test=clock-confirmed]"))).toBe(
        "This device agrees, so the box's time is confirmed.",
      );
      expect(buttons(el)).toEqual([["clock-check-close", "secondary", "Close"]]);
    });

    it.each([
      ["no time service to read", SILENT_CLOCK],
      [
        "a time service read apart from the start's look",
        { ...SILENT_CLOCK, sync: { synced: false, source: "timedatectl" as const, warn: true } },
      ],
    ])(
      "offers no set, and says the time cannot be corrected, when this device is two days off while the box's clock service is silent (%s)",
      async (_label, clock) => {
        deviceNow("2026-10-24T18:10:00.000Z");
        const api = waitingApi(clock);
        const el = await mountClock(api);
        await open(el);
        expect(q(el, "[data-test=clock-set-question]")).toBeNull();
        expect(text(q(el, "[data-test=clock-check-times]"))).toBe(
          `The box's clock says ${atSeconds(BOX_AT)}. This device says ${atSeconds("2026-10-24T18:10:00.000Z")}.`,
        );
        expect(text(q(el, "[data-test=clock-check-verdict]"))).toBe(
          "The box could not show that its clock is within a minute of your device's, and its time cannot be corrected until the part of the box that reads its internet time answers, so payments keep waiting.",
        );
        expect(buttons(el)).toEqual([["clock-check-close", "secondary", "Close"]]);
        expect(api.clockConfirm).not.toHaveBeenCalled();
        expect(api.clockSet).not.toHaveBeenCalled();
      },
    );

    it("offers the check with this device's time, but not the confirmation, while the clock reads before 28-10-2024", async () => {
      const el = await mountClock(clockApi({ notices: [CLOCK_UNUSABLE], clock: WAITING_CLOCK }));
      expect(openButton(el)).not.toBeNull();
      expect(confirmButton(el)).toBeNull();
      expect(q(el, "[data-test=row-clock] [data-test=clock-confirm-help]")).toBeNull();
    });

    it("offers a manager an administrator sign-in in place of both", async () => {
      const el = await mountClock(waitingApi(), false);
      expect(confirmButton(el)).toBeNull();
      expect(openButton(el)).toBeNull();
      expect(q(el, "[data-test=row-clock] [data-test=clock-admin-sign-in]")).not.toBeNull();
    });

    it("keeps an unsynchronised clock amber without either action once the start is confirmed", async () => {
      const el = await mountClock(waitingApi({ ...WAITING_CLOCK, waiting: undefined }));
      expect(q(el, "[data-test=row-clock]")!.getAttribute("data-state")).toBe("attention");
      expect(text(q(el, "[data-test=row-clock] .line"))).toBe("Not in sync with internet time");
      expect(confirmButton(el)).toBeNull();
      expect(openButton(el)).toBeNull();
    });
  });
});

describe("dashboard-box-status-screen's restart of the box", () => {
  async function mountRestart(api: DashboardApi, canRestart = true) {
    const mounted = await mountWidget<BoxStatusScreen>("dashboard-box-status-screen", {
      api,
      canRestart,
    });
    await flush(mounted.el);
    return mounted.el;
  }

  const restartApi = (restartBox: unknown = vi.fn().mockResolvedValue(undefined)) =>
    stubApi({ restartBox });
  const dialog = (el: BoxStatusScreen) =>
    q(el, "[data-test=box-restart-dialog]") as HTMLElement & { open: boolean };
  const buttons = (el: BoxStatusScreen) =>
    qa(el, "[data-test=box-restart-dialog] wt-form-actions wt-button").map((button) => [
      button.getAttribute("data-test"),
      button.getAttribute("variant"),
      text(button),
    ]);

  async function openConfirm(el: BoxStatusScreen): Promise<void> {
    await userEvent.click(q(el, "[data-test=box-restart]")!);
    await flush(el);
  }

  it("offers an administrator Restart the box, which asks first, with Stop and Restart", async () => {
    const el = await mountRestart(restartApi());
    expect(text(q(el, "[data-test=box-restart-section] h2"))).toBe(t("box_status.restart.title"));
    expect(text(q(el, "[data-test=box-restart]"))).toBe(t("box_status.restart.title"));
    expect(dialog(el).open).toBe(false);
    await openConfirm(el);
    expect(dialog(el).open).toBe(true);
    expect(dialog(el).getAttribute("heading")).toBe(t("box_status.restart.question"));
    expect(text(q(el, "[data-test=box-restart-what]"))).toBe(t("box_status.restart.what"));
    expect(buttons(el)).toEqual([
      ["box-restart-stop", "secondary", t("box_status.restart.stop")],
      ["box-restart-confirm", "primary", t("box_status.restart.confirm")],
    ]);
  });

  it("asks the box to restart once, closes, and says the box is restarting", async () => {
    const api = restartApi();
    const el = await mountRestart(api);
    await openConfirm(el);
    await userEvent.click(q(el, "[data-test=box-restart-confirm]")!);
    await flush(el);
    expect(api.restartBox).toHaveBeenCalledOnce();
    expect(dialog(el).open).toBe(false);
    const note = q(el, "[data-test=box-restart-done]");
    expect(note?.getAttribute("role")).toBe("status");
    expect(text(note)).toBe(t("box_status.restart.done"));
  });

  async function restartAccepted(getBoxHealth: ReturnType<typeof vi.fn>) {
    const api = stubApi({ restartBox: vi.fn().mockResolvedValue(undefined), getBoxHealth });
    const el = await mountRestart(api);
    await openConfirm(el);
    await userEvent.click(q(el, "[data-test=box-restart-confirm]")!);
    await flush(el);
    expect(q(el, "[data-test=box-restart-done]")).not.toBeNull();
    const read = async () => {
      api.liveData.refresh();
      await flush(el);
    };
    return { el, read };
  }

  it("keeps saying the box is restarting through the outage, and stops once the box answers again", async () => {
    const { el, read } = await restartAccepted(
      vi
        .fn()
        .mockResolvedValueOnce(health())
        // The old process can still answer before it stops.
        .mockResolvedValueOnce(health())
        .mockRejectedValueOnce({ code: "connection.failed" })
        .mockResolvedValue(health()),
    );
    await read();
    expect(q(el, "[data-test=box-restart-done]")).not.toBeNull();
    await read();
    expect(text(q(el, "[role=alert]"))).toBe(readStateCopy(currentLocale()).unreachable);
    expect(q(el, "[data-test=box-restart-done]")).not.toBeNull();
    await read();
    expect(q(el, "[role=alert]")).toBeNull();
    expect(qa(el, "ul.rows > li")).toHaveLength(7);
    expect(q(el, "[data-test=box-restart-done]")).toBeNull();
  });

  it("stops saying the box is restarting at a read 30 seconds on, when no read caught the box away", async () => {
    let now = Date.now();
    const spy = vi.spyOn(Date, "now").mockImplementation(() => now);
    onTestFinished(() => spy.mockRestore());
    const { el, read } = await restartAccepted(vi.fn().mockResolvedValue(health()));
    const at = now;
    now = at + 29_999;
    await read();
    expect(q(el, "[data-test=box-restart-done]")).not.toBeNull();
    now = at + 30_000;
    await read();
    expect(q(el, "[data-test=box-restart-done]")).toBeNull();
  });

  it("replaces the power controls until the box is back, then allows a second restart", async () => {
    const { el, read } = await restartAccepted(
      vi
        .fn()
        .mockResolvedValueOnce(health())
        .mockRejectedValueOnce({ code: "connection.failed" })
        .mockResolvedValue(health()),
    );
    await read();
    expect(q(el, "[data-test=box-restart-done]")).not.toBeNull();
    expect(q(el, "[data-test=box-restart]")).toBeNull();
    await read();
    await openConfirm(el);
    await userEvent.click(q(el, "[data-test=box-restart-confirm]")!);
    await flush(el);
    await read();
    expect(q(el, "[data-test=box-restart-done]")).not.toBeNull();
  });

  it("does not count a read that failed before the restart as the box being away", async () => {
    const { el, read } = await restartAccepted(
      vi.fn().mockRejectedValueOnce({ code: "connection.failed" }).mockResolvedValue(health()),
    );
    await read();
    expect(q(el, "[data-test=box-restart-done]")).not.toBeNull();
  });

  it.each(["en", "es"] as const)(
    "says a mirror cannot be restarted from here when the box refuses it as read-only (%s)",
    async (locale) => {
      setLocale(locale);
      const el = await mountRestart(
        restartApi(vi.fn().mockRejectedValue({ code: "node.read_only", params: {} })),
      );
      await openConfirm(el);
      await userEvent.click(q(el, "[data-test=box-restart-confirm]")!);
      await flush(el);
      expect(dialog(el).open).toBe(true);
      expect(text(dialog(el).shadowRoot!.querySelector(".footer [data-error]"))).toBe(
        locale === "en"
          ? "This box only keeps a read-only copy of another box, so it can't be restarted from here."
          : "Este servidor solo guarda una copia de solo lectura de otro servidor, así que no se puede reiniciar desde aquí.",
      );
      expect(q(el, "[data-test=box-restart-done]")).toBeNull();
    },
  );

  it("closes on Stop without asking the box anything", async () => {
    const api = restartApi();
    const el = await mountRestart(api);
    await openConfirm(el);
    await userEvent.click(q(el, "[data-test=box-restart-stop]")!);
    await flush(el);
    expect(dialog(el).open).toBe(false);
    expect(api.restartBox).not.toHaveBeenCalled();
    expect(q(el, "[data-test=box-restart-done]")).toBeNull();
  });

  it("shows a refused restart's sentence above the buttons and keeps the dialog open", async () => {
    const refused = { code: "authorization.not_permitted", params: { permission: "person.admin" } };
    const el = await mountRestart(restartApi(vi.fn().mockRejectedValue(refused)));
    await openConfirm(el);
    await userEvent.click(q(el, "[data-test=box-restart-confirm]")!);
    await flush(el);
    expect(dialog(el).open).toBe(true);
    expect(text(dialog(el).shadowRoot!.querySelector(".footer [data-error]"))).toBe(
      codeMessage("authorization.not_permitted"),
    );
    expect(q(el, "[data-test=box-restart-done]")).toBeNull();
  });

  it("omits restart controls when the screen is mounted without restart permission", async () => {
    const el = await mountRestart(restartApi(), false);
    expect(q(el, "[data-test=box-restart]")).toBeNull();
    expect(q(el, "[data-test=box-restart-section]")).toBeNull();
    expect(q(el, "[data-test=box-restart-dialog]")).toBeNull();
  });

  it("is offered while the box's own read fails", async () => {
    const el = await mountRestart(
      stubApi({ getBoxHealth: vi.fn().mockRejectedValue({ code: "connection.failed" }) }),
    );
    expect(q(el, "[data-test=box-restart]")).not.toBeNull();
  });

  it("links its help to the guide's restart section", async () => {
    const el = await mountRestart(restartApi());
    const tooltip = q(el, "[data-test=box-restart-section] wt-help-tooltip")!;
    expect(tooltip.getAttribute("mode")).toBe("help-mode");
    expect(tooltip.getAttribute("guide-href")).toBe(guideHref("box-status.restart"));
    expect(guideHref("box-status.restart")).toBe("/help/en/box-status#restart");
  });

  it("words the section and the dialog in Spanish from the words file", async () => {
    setLocale("es");
    const el = await mountRestart(restartApi());
    await openConfirm(el);
    expect(text(q(el, "[data-test=box-restart]"))).toBe(es["box_status.restart.title"]);
    expect(text(q(el, "[data-test=box-restart-what]"))).toBe(es["box_status.restart.what"]);
    expect(text(q(el, "[data-test=box-restart-confirm]"))).toBe(es["box_status.restart.confirm"]);
  });

  it.each([
    ["ca-ES", "Atura"],
    ["ca-ES-valencia", "Para"],
  ] as const)("shows the restart choices in %s", async (locale, stop) => {
    setLocale(locale);
    const el = await mountRestart(restartApi());
    await openConfirm(el);
    expect(dialog(el).getAttribute("heading")).toBe("Vols reiniciar el servidor?");
    expect(buttons(el)).toEqual([
      ["box-restart-stop", "secondary", stop],
      ["box-restart-confirm", "primary", "Reinicia"],
    ]);
  });
});

describe("backup preparation space choices", () => {
  it.each(["en", "es"])(
    "allows leaving without cleanup and an explicit cleanup in %s",
    async (locale) => {
      setLocale(locale);
      const api = stubApi();
      const first = await mount(api);
      expect(freeButton(first.el)!.hasAttribute("disabled")).toBe(false);
      expect(text(freeButton(first.el))).toBe(fill("box_status.free", { size: size(45_000_000) }));
      cleanupWidgets();
      expect(api.freeBoxSpace).not.toHaveBeenCalled();
      openTab("box");
      const second = await mount(api);
      await userEvent.click(freeButton(second.el)!);
      await flush(second.el);
      expect(api.freeBoxSpace).toHaveBeenCalledTimes(1);
      expect(text(q(second.el, "[role=status]"))).toBe(
        fill("box_status.freed", { size: size(45_000_000) }),
      );
    },
  );
});

describe("couldn't-load panel", () => {
  const panel = (el: BoxStatusScreen) => q(el, "[data-test=load-error]");
  const retryOf = (node: Element | null) =>
    node?.querySelector<HTMLElement>("[data-first-read-retry]") ?? null;

  it("shows the panel when the box's read fails, and Try again shows the rows with focus on the heading", async () => {
    const getBoxHealth = vi
      .fn()
      .mockRejectedValueOnce({ code: "server.internal" })
      .mockResolvedValue(health());
    const { el } = await mount(stubApi({ getBoxHealth }));
    await expect.poll(() => retryOf(panel(el))).toBeTruthy();
    expect(text(panel(el)!.querySelector("[role=alert]"))).toBe(t("box_status.read_error"));
    retryOf(panel(el))!.focus();
    await userEvent.keyboard("{Enter}");
    await expect.poll(() => qa(el, "ul.rows > li")).toHaveLength(7);
    expect(panel(el)).toBeNull();
    expect(getBoxHealth).toHaveBeenCalledTimes(2);
    expect(document.activeElement).not.toBe(document.body);
    expect(el.shadowRoot!.activeElement).toBe(q(el, "h1"));
  });

  it("shows one panel when the box cannot be reached, and its Try again reads the network too", async () => {
    const unreachable = { code: "connection.failed" };
    const getBoxHealth = vi.fn().mockRejectedValueOnce(unreachable).mockResolvedValue(health());
    const getBoxNetwork = vi
      .fn()
      .mockRejectedValueOnce(unreachable)
      .mockResolvedValue({
        wired: { connected: true, address: "192.0.2.8" },
        wifi: { connectedSsidHex: null, savedSsidHex: null },
        change: null,
        bootCopy: { state: "absent", reason: "cable-only", failure: null },
      });
    const listAlerts = vi
      .fn()
      .mockRejectedValueOnce(unreachable)
      .mockResolvedValue({ visible: true, alerts: [] });
    const { el } = await mount(stubApi({ getBoxHealth, getBoxNetwork, listAlerts }));
    await expect.poll(() => retryOf(panel(el))).toBeTruthy();
    expect(qa(el, "[data-first-read-retry]")).toHaveLength(1);
    expect(q(el, "[data-test=box-network]")).toBeNull();
    retryOf(panel(el))!.click();
    await expect.poll(() => text(q(el, "[data-test=box-network]"))).toContain("192.0.2.8");
    expect(qa(el, "ul.rows > li")).toHaveLength(7);
    expect(qa(el, "[data-first-read-retry]")).toHaveLength(0);
    expect(q(el, "[data-test=alerts-unavailable]")).toBeNull();
    expect([getBoxHealth, getBoxNetwork, listAlerts].map((read) => read.mock.calls.length)).toEqual(
      [2, 2, 2],
    );
  });
});

describe("couldn't-load panels across the page's reads", () => {
  const unreachable = { code: "connection.failed" };
  const NETWORK = {
    wired: { connected: true, address: "192.0.2.8" },
    wifi: { connectedSsidHex: null, savedSsidHex: null },
    change: null,
    bootCopy: { state: "absent", reason: "cable-only", failure: null },
  };
  const panel = (el: BoxStatusScreen) => q(el, "[data-test=load-error]");
  const alertsPanel = (el: BoxStatusScreen) => q(el, "[data-test=alerts-unavailable]");
  const retryOf = (node: Element | null) =>
    node?.querySelector<HTMLElement>("[data-first-read-retry]") ?? null;
  const unreachableText = () => readStateCopy(currentLocale()).unreachable;
  const notice = (el: BoxStatusScreen) =>
    panel(el)?.querySelector<HTMLElement>(".first-read-notice") ?? null;
  /** As drawn: multiplied through every ancestor up to the shadow root. */
  const opacity = (node: Element): number =>
    Number(getComputedStyle(node).opacity) * (node.parentElement ? opacity(node.parentElement) : 1);
  /** DESIGN.md "Couldn't load": over content already on screen the panel floats, with a shadow,
   * and the content kept under it is greyed. */
  const expectFloatsOverGreyedRows = (el: BoxStatusScreen) => {
    const floating = notice(el)!;
    expect(getComputedStyle(floating).position).toBe("absolute");
    expect(getComputedStyle(floating).boxShadow).not.toBe("none");
    expect(opacity(floating)).toBe(1);
    const rows = q(el, '[slot="box"] ul.rows')!;
    // The shared `keptRead` draws both.
    expect(floating.parentElement!.matches(".read-kept")).toBe(true);
    expect(floating.parentElement!.querySelector(":scope > .read-kept-content > ul.rows")).toBe(
      rows,
    );
    const at = floating.getBoundingClientRect();
    // Over the first rows, leaving the time they were read uncovered.
    expect(at.top).toBeGreaterThanOrEqual(
      q(el, "[data-test=legend]")!.getBoundingClientRect().bottom,
    );
    expect(at.top).toBeLessThanOrEqual(rows.getBoundingClientRect().top);
    expect(at.bottom).toBeGreaterThan(rows.getBoundingClientRect().top);
    for (const kept of [q(el, "[data-test=legend]")!, rows]) expect(opacity(kept)).toBeLessThan(1);
  };

  it("floats the panel over the kept rows, greyed, when a later read of the box fails", async () => {
    const getBoxHealth = vi.fn().mockResolvedValue(health());
    const api = stubApi({ getBoxHealth });
    const { el } = await mount(api);
    expect(opacity(q(el, "ul.rows")!)).toBe(1);
    const firstRow = q(el, "ul.rows > li");
    getBoxHealth.mockRejectedValueOnce({ code: "server.internal" });
    api.liveData.refresh();
    await expect.poll(() => retryOf(panel(el))).toBeTruthy();
    expect(qa(el, "ul.rows > li")).toHaveLength(7);
    expect(q(el, "ul.rows > li")).toBe(firstRow);
    expectFloatsOverGreyedRows(el);
    retryOf(panel(el))!.click();
    await expect.poll(() => panel(el)).toBeNull();
    expect(opacity(q(el, "ul.rows")!)).toBe(1);
  });

  it.each([
    ["en", 390],
    ["es", 390],
    ["en", 1440],
  ] as const)(
    "covers the whole first kept row with the floating panel (%s, %i px wide)",
    async (locale, width) => {
      const previous = { width: window.innerWidth, height: window.innerHeight };
      await page.viewport(width, 844);
      onTestFinished(() => page.viewport(previous.width, previous.height));
      setLocale(locale);
      const getBoxHealth = vi.fn().mockResolvedValue(health());
      const getBoxNetwork = vi.fn().mockResolvedValue(NETWORK);
      const api = stubApi({ getBoxHealth, getBoxNetwork });
      const { el } = await mount(api);
      getBoxHealth.mockRejectedValueOnce(unreachable);
      getBoxNetwork.mockRejectedValueOnce(unreachable);
      api.liveData.refresh();
      await expect.poll(() => retryOf(panel(el))).toBeTruthy();
      await flush(el);
      const first = q(el, '[slot="box"] ul.rows > li')!.getBoundingClientRect();
      const floating = notice(el)!.getBoundingClientRect();
      expect(floating.top).toBeLessThanOrEqual(first.top);
      expect(floating.bottom).toBeGreaterThanOrEqual(first.bottom);
    },
  );

  it("floats the panel from the top of the rows, below the line saying what Free freed", async () => {
    const getBoxHealth = vi.fn().mockResolvedValue(health());
    const api = stubApi({ getBoxHealth });
    const { el } = await mount(api);
    await userEvent.click(freeButton(el)!);
    await flush(el);
    const freed = () => q(el, ".health > p[role=status]");
    expect(text(freed())).toBe(fill("box_status.freed", { size: size(45_000_000) }));
    getBoxHealth.mockRejectedValueOnce({ code: "server.internal" });
    api.liveData.refresh();
    await expect.poll(() => retryOf(panel(el))).toBeTruthy();
    expectFloatsOverGreyedRows(el);
    expect(notice(el)!.getBoundingClientRect().top).toBeGreaterThanOrEqual(
      freed()!.getBoundingClientRect().bottom,
    );
  });

  it("keeps the alerts' own panel in full colour while the page's panel floats over the greyed rows", async () => {
    const getBoxHealth = vi.fn().mockResolvedValue(health());
    const api = stubApi({
      getBoxHealth,
      listAlerts: vi.fn().mockRejectedValue({ code: "server.internal" }),
    });
    const { el } = await mount(api);
    await expect.poll(() => retryOf(alertsPanel(el))).toBeTruthy();
    getBoxHealth.mockRejectedValueOnce({ code: "server.internal" });
    api.liveData.refresh();
    await expect.poll(() => retryOf(panel(el))).toBeTruthy();
    expectFloatsOverGreyedRows(el);
    expect(retryOf(alertsPanel(el))).toBeTruthy();
    expect(opacity(alertsPanel(el)!.querySelector(".first-read-notice")!)).toBe(1);
  });

  it("keeps a refused press's line beside the one panel when the box cannot be reached, and Try again recovers", async () => {
    const getBoxHealth = vi.fn().mockResolvedValue(health());
    const getBoxNetwork = vi.fn().mockResolvedValue(NETWORK);
    const api = stubApi({
      getBoxHealth,
      getBoxNetwork,
      freeBoxSpace: vi.fn().mockRejectedValue({ code: "authorization.not_permitted" }),
    });
    const { el } = await mount(api);
    await userEvent.click(freeButton(el)!);
    await flush(el);
    const refusal = codeMessage("authorization.not_permitted");
    expect(text(q(el, "h1 + .form-message[role=alert]"))).toBe(refusal);

    getBoxHealth.mockRejectedValueOnce(unreachable);
    getBoxNetwork.mockRejectedValueOnce(unreachable);
    api.liveData.refresh();
    await expect.poll(() => qa(el, "[data-first-read-retry]")).toHaveLength(1);
    expect(text(panel(el)?.querySelector("[role=alert]") ?? null)).toBe(unreachableText());
    expect(text(q(el, "h1 + .form-message[role=alert]"))).toBe(refusal);
    expectFloatsOverGreyedRows(el);
    expect(
      q(el, "h1 + .form-message[role=alert]")!.getBoundingClientRect().bottom,
    ).toBeLessThanOrEqual(notice(el)!.getBoundingClientRect().top);

    retryOf(panel(el))!.click();
    await expect.poll(() => panel(el)).toBeNull();
    await expect.poll(() => text(q(el, "[data-test=box-network]"))).toContain("192.0.2.8");
    expect(qa(el, "[data-first-read-retry]")).toHaveLength(0);
    expect(text(q(el, "h1 + .form-message[role=alert]"))).toBe(refusal);
  });

  it("moves focus from the network's Try again to the page's when the box stops answering", async () => {
    let fail!: (error: unknown) => void;
    const getBoxHealth = vi.fn().mockResolvedValue(health());
    const getBoxNetwork = vi
      .fn()
      .mockRejectedValueOnce({ code: "box_host.failed" })
      .mockReturnValueOnce(new Promise((_, reject) => (fail = reject)))
      .mockRejectedValue(unreachable);
    const api = stubApi({ getBoxHealth, getBoxNetwork });
    const { el } = await mount(api);
    const networkRetry = () => retryOf(q(el, "[data-test=network-load-error]"));
    await expect.poll(networkRetry).toBeTruthy();
    networkRetry()!.focus();
    await userEvent.keyboard("{Enter}");
    await expect.poll(() => getBoxNetwork).toHaveBeenCalledTimes(2);

    getBoxHealth.mockRejectedValue(unreachable);
    vi.mocked(api.listAlerts).mockRejectedValue(unreachable);
    api.liveData.refresh();
    await expect.poll(() => retryOf(panel(el))).toBeTruthy();
    fail(unreachable);
    await expect.poll(networkRetry).toBeNull();
    expect(qa(el, "[data-first-read-retry]")).toHaveLength(1);
    expect(document.activeElement).not.toBe(document.body);
    expect(el.shadowRoot!.activeElement).toBe(retryOf(panel(el)));
  });

  it.each([
    ["moves focus from Try again to the heading", null, "h1"],
    ["leaves focus the person moved", "[data-test=free]", "[data-test=free]"],
  ])(
    "shows the alerts' own panel, whose Try again reads only the alerts, and %s",
    async (_case, moveTo, expected) => {
      let answer!: (value: AlertsResponse) => void;
      const listAlerts = vi
        .fn()
        .mockRejectedValueOnce({ code: "server.internal" })
        .mockReturnValueOnce(new Promise<AlertsResponse>((resolve) => (answer = resolve)));
      const api = stubApi({
        listAlerts,
        getBoxNetwork: vi.fn().mockRejectedValue({ code: "box_host.failed" }),
      });
      const { el } = await mount(api);
      await expect.poll(() => retryOf(alertsPanel(el))).toBeTruthy();
      await expect.poll(() => retryOf(q(el, "[data-test=network-load-error]"))).toBeTruthy();
      expect(qa(el, "ul.rows > li")).toHaveLength(7);
      expect(text(alertsPanel(el)!.querySelector("[role=alert]"))).toBe(
        t("box_status.alerts_unavailable"),
      );
      expect(qa(el, "[data-first-read-retry]")).toHaveLength(2);
      const [healthReads, networkReads] = [api.getBoxHealth, api.getBoxNetwork].map(
        (read) => vi.mocked(read).mock.calls.length,
      );
      retryOf(alertsPanel(el))!.focus();
      await userEvent.keyboard("{Enter}");
      await expect.poll(() => listAlerts).toHaveBeenCalledTimes(2);
      el.requestUpdate();
      await el.updateComplete;
      if (moveTo !== null) q(el, moveTo)!.closest<HTMLElement>("wt-button")!.focus();
      answer({ visible: true, alerts: [PRINTER_ALERT] });
      await expect.poll(() => alertsPanel(el)).toBeNull();
      expect(q(el, "[data-test=row-printers]")!.getAttribute("data-state")).toBe("attention");
      expect(api.getBoxHealth).toHaveBeenCalledTimes(healthReads!);
      expect(api.getBoxNetwork).toHaveBeenCalledTimes(networkReads!);
      expect(el.shadowRoot!.activeElement).toBe(q(el, expected));
    },
  );

  it("shows one panel when the alerts and the network cannot reach the box, and its Try again reads both", async () => {
    const listAlerts = vi
      .fn()
      .mockRejectedValueOnce(unreachable)
      .mockResolvedValue({ visible: true, alerts: [] });
    const getBoxNetwork = vi.fn().mockRejectedValueOnce(unreachable).mockResolvedValue(NETWORK);
    const api = stubApi({ listAlerts, getBoxNetwork });
    const { el } = await mount(api);
    await expect.poll(() => qa(el, "[data-first-read-retry]")).toHaveLength(1);
    expect(text(panel(el)?.querySelector("[role=alert]") ?? null)).toBe(unreachableText());
    expect(qa(el, "ul.rows > li")).toHaveLength(7);
    // The rows were read fresh, so nothing on the page is kept from a failed read.
    expect(getComputedStyle(notice(el)!).position).not.toBe("absolute");
    expect(opacity(q(el, "ul.rows")!)).toBe(1);
    retryOf(panel(el))!.click();
    await expect.poll(() => text(q(el, "[data-test=box-network]"))).toContain("192.0.2.8");
    expect(qa(el, "[data-first-read-retry]")).toHaveLength(0);
    expect(alertsPanel(el)).toBeNull();
    expect(
      [api.getBoxHealth, getBoxNetwork, listAlerts].map(
        (read) => vi.mocked(read).mock.calls.length,
      ),
    ).toEqual([1, 2, 2]);
  });

  it("leaves focus the person moved when the box's retried read answers", async () => {
    let answer!: (value: BoxHealth) => void;
    const getBoxHealth = vi
      .fn()
      .mockRejectedValueOnce({ code: "server.internal" })
      .mockReturnValueOnce(new Promise<BoxHealth>((resolve) => (answer = resolve)));
    const { el } = await mount(
      stubApi({ getBoxHealth, getBoxNetwork: vi.fn().mockResolvedValue(NETWORK) }),
    );
    await expect.poll(() => retryOf(panel(el))).toBeTruthy();
    retryOf(panel(el))!.focus();
    await userEvent.keyboard("{Enter}");
    await expect.poll(() => getBoxHealth).toHaveBeenCalledTimes(2);
    el.requestUpdate();
    await el.updateComplete;
    el.shadowRoot!.querySelector<HTMLElement>("[data-test=wifi-scan]")!.focus();
    answer(health());
    await expect.poll(() => qa(el, "ul.rows > li")).toHaveLength(7);
    expect(el.shadowRoot!.activeElement).toBe(q(el, "[data-test=wifi-scan]"));
  });

  it.each(["selling", "box"] as const)(
    "moves focus to the remaining network retry only when visible on %s",
    async (tab) => {
      openTab(tab);
      const listAlerts = vi
        .fn()
        .mockRejectedValueOnce(unreachable)
        .mockResolvedValue({ visible: true, alerts: [] });
      const getBoxNetwork = vi.fn().mockRejectedValue(unreachable);
      const { el } = await mount(stubApi({ listAlerts, getBoxNetwork }));
      await expect.poll(() => retryOf(panel(el))).toBeTruthy();
      retryOf(panel(el))!.focus();
      await userEvent.keyboard("{Enter}");
      const networkRetry = () => retryOf(q(el, "[data-test=network-load-error]"));
      await expect.poll(networkRetry).toBeTruthy();
      await expect.poll(() => getBoxNetwork).toHaveBeenCalledTimes(2);
      await flush(el);
      expect(panel(el)).toBeNull();
      expect(document.activeElement).not.toBe(document.body);
      expect(el.shadowRoot!.activeElement).toBe(tab === "box" ? networkRetry() : q(el, "h1"));
    },
  );

  it("moves focus from the alerts' Try again to the page's when the box stops answering", async () => {
    let fail!: (error: unknown) => void;
    const getBoxHealth = vi.fn().mockResolvedValue(health());
    const listAlerts = vi
      .fn()
      .mockRejectedValueOnce({ code: "server.internal" })
      .mockReturnValueOnce(new Promise((_, reject) => (fail = reject)))
      .mockRejectedValue(unreachable);
    const api = stubApi({ getBoxHealth, listAlerts });
    const { el } = await mount(api);
    await expect.poll(() => retryOf(alertsPanel(el))).toBeTruthy();
    retryOf(alertsPanel(el))!.focus();
    await userEvent.keyboard("{Enter}");
    await expect.poll(() => listAlerts).toHaveBeenCalledTimes(2);

    getBoxHealth.mockRejectedValue(unreachable);
    api.liveData.refresh();
    await expect.poll(() => retryOf(panel(el))).toBeTruthy();
    fail(unreachable);
    await expect.poll(() => alertsPanel(el)).toBeNull();
    expect(qa(el, "[data-first-read-retry]")).toHaveLength(1);
    expect(document.activeElement).not.toBe(document.body);
    expect(el.shadowRoot!.activeElement).toBe(retryOf(panel(el)));
  });

  it.each([
    ["the network's", "network-load-error", "getBoxNetwork"],
    ["the alerts'", "alerts-unavailable", "listAlerts"],
  ])("keeps %s own panel when that read alone cannot reach the box", async (_read, own, read) => {
    const { el } = await mount(stubApi({ [read]: vi.fn().mockRejectedValue(unreachable) }));
    await expect.poll(() => retryOf(q(el, `[data-test=${own}]`))).toBeTruthy();
    expect(panel(el)).toBeNull();
    expect(qa(el, "[data-first-read-retry]")).toHaveLength(1);
    expect(text(q(el, `[data-test=${own}] [role=alert]`))).toBe(unreachableText());
  });

  it("words the one panel as the box being out of reach when the box's own read failed otherwise", async () => {
    const { el } = await mount(
      stubApi({
        getBoxHealth: vi.fn().mockRejectedValue({ code: "server.internal" }),
        listAlerts: vi.fn().mockRejectedValue(unreachable),
        getBoxNetwork: vi.fn().mockRejectedValue(unreachable),
      }),
    );
    await expect.poll(() => retryOf(panel(el))).toBeTruthy();
    await expect.poll(() => qa(el, "[data-first-read-retry]")).toHaveLength(1);
    expect(text(panel(el)!.querySelector("[role=alert]"))).toBe(unreachableText());
  });

  it("keeps focus on the page's Try again when the read fails again", async () => {
    const getBoxHealth = vi.fn().mockRejectedValue({ code: "server.internal" });
    const { el } = await mount(stubApi({ getBoxHealth }));
    await expect.poll(() => retryOf(panel(el))).toBeTruthy();
    const retry = retryOf(panel(el))!;
    retry.focus();
    await userEvent.keyboard("{Enter}");
    await expect.poll(() => getBoxHealth).toHaveBeenCalledTimes(2);
    await expect.poll(() => retry.hasAttribute("loading")).toBe(false);
    await flush(el);
    expect(retryOf(panel(el))).toBe(retry);
    expect(el.shadowRoot!.activeElement).toBe(retry);
  });

  it.each([
    ["floats over the kept rows when a later read of the box fails", true],
    ["returns to the page when its Try again brings the box's read back", false],
  ])(
    "keeps focus on the page's Try again while the alerts and the network cannot reach the box and the panel %s",
    async (_case, floats) => {
      const getBoxHealth = vi.fn().mockResolvedValue(health());
      const api = stubApi({
        getBoxHealth,
        listAlerts: vi.fn().mockRejectedValue(unreachable),
        getBoxNetwork: vi.fn().mockRejectedValue(unreachable),
      });
      const { el } = await mount(api);
      const floating = () =>
        notice(el) ? getComputedStyle(notice(el)!).position === "absolute" : null;
      await expect.poll(() => retryOf(panel(el))).toBeTruthy();
      if (!floats) {
        getBoxHealth.mockRejectedValueOnce(unreachable);
        api.liveData.refresh();
        await expect.poll(floating).toBe(true);
      }
      expect(floating()).toBe(!floats);
      retryOf(panel(el))!.focus();
      if (floats) {
        getBoxHealth.mockRejectedValue(unreachable);
        api.liveData.refresh();
      } else {
        await userEvent.keyboard("{Enter}");
      }
      await expect.poll(floating).toBe(floats);
      await expect.poll(() => retryOf(panel(el))?.hasAttribute("loading")).toBe(false);
      await flush(el);
      expect(qa(el, "[data-first-read-retry]")).toHaveLength(1);
      expect(document.activeElement).not.toBe(document.body);
      expect(el.shadowRoot!.activeElement).toBe(retryOf(panel(el)));
    },
  );
});

it("opens Selling first, then shows Disk space under Box with the worst spoken state", async () => {
  const original = location.href;
  onTestFinished(() => history.replaceState(null, "", original));
  history.replaceState(null, "", "/box-status");
  const { el } = await mount(stubApi({}, health(), [alert("storage.space_low", "box")]));
  const tabs = el.shadowRoot!.querySelector("wt-tabs");
  expect(tabs?.value).toBe("selling");
  expect(tabs?.items.map((item) => item.accessibleLabel ?? item.label)).toEqual([
    "Selling",
    "Box, Needs attention",
    "Upgrades",
  ]);
  expect(q(el, "[data-test=row-sales]")?.checkVisibility()).toBe(true);
  expect(q(el, "[data-test=row-disk]")?.checkVisibility()).toBe(false);
  await userEvent.click(tabs!.shadowRoot!.querySelectorAll("[role=tab]")[1]!);
  expect(location.pathname).toBe("/box-status/view/box");
  expect(q(el, "[data-test=row-disk]")?.checkVisibility()).toBe(true);
  expect(q(el, "[data-test=row-sales]")?.checkVisibility()).toBe(false);
});

it("shows no green dot or action before the first sale", async () => {
  const { el } = await mount(stubApi({}, health({ sales: { lastAt: null } })));
  expect(text(q(el, "[data-test=row-sales] .line"))).toBe("No sales yet");
  expect(q(el, "[data-test=row-sales] :is(.dot, wt-button)")).toBeNull();
});

it.each([
  ["storage.disk_full", "disk", "Disk space"],
  ["clock.unusable", "clock", "Clock"],
  ["waiting", "clock", "Clock"],
] as const)("takes staff from stopped Sales to the cause for %s", async (cause, target, label) => {
  openTab("selling");
  const answer = health({ sales: { lastAt: null } });
  if (cause === "waiting") {
    answer.clock.waiting = { boxAt: answer.at, agreed: 1, hostAnswers: true, cause: "start" };
  } else {
    answer.notices = [{ key: cause, code: cause, severity: "error", owner: "box", params: {} }];
  }
  const { el } = await mount(stubApi({}, answer));
  const button = q(el, "[data-test=row-sales] wt-button");
  expect(text(button)).toBe("Go to " + label);
  await userEvent.click(button!);
  expect(location.pathname).toBe("/box-status/view/box/row/" + target);
  expect(el.shadowRoot!.activeElement).toBe(q(el, "[data-test=row-" + target + "] .name"));
});

it("keeps the last check and failed checks visible on a replaced box", async () => {
  const answer = health(
    { role: "replaced", canFree: false, noticesUnavailable: ["disk"] },
    { reclaimable: { bytes: 0, backupRunning: true } },
  );
  const { el } = await mount(
    stubApi({ listAlerts: vi.fn().mockRejectedValue(new Error("offline")) }, answer),
  );
  expect.soft(text(q(el, "[data-test=legend]"))).toContain("Last checked");
  expect.soft(q(el, "[data-test=checks-unavailable]")).not.toBeNull();
  expect.soft(q(el, "[data-test=alerts-unavailable]")).not.toBeNull();
  expect(q(el, "[data-test=backup-running]")).toBeNull();
});

it("focuses the linked disk row on a replaced box without tabs", async () => {
  history.replaceState(null, "", "/box-status/view/box/row/disk");
  const { el } = await mount(stubApi({}, health({ role: "replaced", canFree: false })));
  expect(el.shadowRoot!.activeElement).toBe(q(el, "[data-test=row-disk] .name"));
});

it("focuses the named row when a link opens Box status before health arrives", async () => {
  const original = location.href;
  onTestFinished(() => history.replaceState(null, "", original));
  history.replaceState(null, "", "/box-status/view/box/row/clock");
  const { el } = await mount(stubApi());
  expect(el.shadowRoot!.querySelector("wt-tabs")?.value).toBe("box");
  expect(el.shadowRoot!.activeElement).toBe(q(el, "[data-test=row-clock] .name"));
});

it.each(["checking", "stalled"] as const)(
  "keeps %s above the tabs without blocked actions",
  async (phase) => {
    const { el } = await mount(stubApi({}, health({ shutdown: { phase, available: true } })));
    el.canRestart = el.canManageUpgrades = el.canCheckClock = true;
    await el.updateComplete;
    expect(q(el, "[data-test=box-shutdown-status]")?.checkVisibility()).toBe(true);
    expect(
      q(
        el,
        "[data-test=row-sales], [data-test=box-restart], [data-test=automatic-upgrades], [data-test=free]",
      ),
    ).toBeNull();
    const dot = q(el, "[slot=leading-selling] .station-dot");
    if (phase === "checking") expect(dot).toBeNull();
    else expect(dot?.classList.contains("age-forgotten")).toBe(true);
  },
);

it("keeps the recovery controls without tabs when health fails on the first read", async () => {
  const { el } = await mount(
    stubApi({
      getBoxHealth: vi.fn().mockRejectedValue({ code: "server.internal" }),
      getBoxNetwork: vi.fn().mockResolvedValue({
        wired: { connected: true, address: null },
        wifi: { connectedSsidHex: null, savedSsidHex: null },
        change: null,
        bootCopy: { state: "absent", reason: "cable-only", failure: null },
      }),
    }),
  );
  el.canRestart = el.canManageUpgrades = true;
  await el.updateComplete;
  expect(q(el, "wt-tabs")).toBeNull();
  for (const id of ["load-error", "wifi-scan", "box-restart", "automatic-upgrades"])
    expect(q(el, `[data-test=${id}]`)?.checkVisibility()).toBe(true);
});

it("shows a Wi-Fi restart warning on the row and its tab when the boot copy failed", async () => {
  const { el } = await mount(
    stubApi({
      getBoxNetwork: async () => ({
        wired: { connected: false, address: null },
        wifi: { connectedSsidHex: "426172", savedSsidHex: "426172" },
        change: null,
        bootCopy: { state: "failed", reason: null, failure: "io-failed" },
      }),
    }),
  );
  const row = q(el, "[data-test=box-network]");
  expect(text(row)).toContain("Connected to Bar by Wi-Fi");
  expect(text(row)).toContain("The box may not connect to this Wi-Fi after a restart.");
  expect(el.shadowRoot!.querySelector("wt-tabs")!.items[1]!.accessibleLabel).toBe(
    "Box, Needs attention",
  );
});

it("shows a hidden upgrade warning at the edge until Upgrades comes into view", async () => {
  openTab("selling");
  const { el, host } = await mount(
    stubApi({}, health(), [alert("upgrade.waiting", "box", { params: { reason: "backup" } })]),
  );
  host.style.width = "160px";
  const tabs = el.shadowRoot!.querySelector("wt-tabs")!;
  const edge = tabs.querySelector(".tab-edge.right .age-overdue")!;
  await expect.poll(() => edge.getBoundingClientRect().width).toBe(12);
  const strip = tabs.shadowRoot!.querySelector("[role=tablist]")!;
  strip.scrollLeft = strip.scrollWidth;
  await expect.poll(() => edge.getBoundingClientRect().width).toBe(0);
  expect(
    tabs.querySelector("[slot=leading-upgrades] .station-dot")!.getBoundingClientRect().width,
  ).toBe(12);
});

it("keeps a shutdown owned by Going live out of the shutdown card", async () => {
  const { el } = await mount(
    stubApi({}, health({ shutdown: { phase: "checking", available: true, goLive: true } })),
  );
  el.canRestart = el.canManageUpgrades = el.canCheckClock = true;
  await el.updateComplete;
  expect(
    q(
      el,
      "[data-test=box-shutdown-status], [data-test=row-sales], [data-test=box-restart], [data-test=box-shutdown], [data-test=automatic-upgrades], [data-test=free]",
    ),
  ).toBeNull();
});

it("marks a paused shutdown in the card and the Selling tab without flashing", async () => {
  const { el } = await mount(
    stubApi(
      {},
      health({ shutdown: { phase: "paused", available: true, errorCode: "backup.failed" } }),
    ),
  );
  el.canCheckClock = true;
  await el.updateComplete;
  expect(q(el, ".box-restart .dot.stopped")?.checkVisibility()).toBe(true);
  const mark = q(el, "[slot=leading-selling] .station-dot")!;
  expect(getComputedStyle(mark).animationName).toBe("none");
  expect(el.shadowRoot!.querySelector("wt-tabs")!.items[0]!.accessibleLabel).toBe(
    "Selling, Something can't be saved or paid",
  );
});

it.each(["en", "es", "ca-ES", "ca-ES-valencia", "gl-ES", "eu-ES"])(
  "fits all three tabs on a 390 px phone in %s",
  async (locale) => {
    setLocale(locale);
    const { el, host } = await mount(stubApi());
    host.style.width = "358px";
    await document.fonts.ready;
    const strip = el
      .shadowRoot!.querySelector("wt-tabs")!
      .shadowRoot!.querySelector("[role=tablist]")!;
    expect(strip.scrollWidth).toBeLessThanOrEqual(strip.clientWidth);
  },
);

it("keeps a phone tab's red ring clear of the selected name", async () => {
  const answer = health({
    notices: [
      {
        key: "storage.disk_full",
        code: "storage.disk_full",
        severity: "error",
        params: {},
        owner: "box",
      },
    ],
  });
  const { el, host } = await mount(stubApi({}, answer));
  host.style.width = "358px";
  await document.fonts.ready;
  const ring = q(el, "[slot=leading-box] .age-forgotten")!;
  const label = q(el, "wt-tabs")!.shadowRoot!.querySelector('[aria-selected="true"] .label')!;
  expect(
    label.getBoundingClientRect().left - ring.getBoundingClientRect().right,
  ).toBeGreaterThanOrEqual(4);
});

it("keeps the shutdown question visible on returning to Selling", async () => {
  const { el } = await mount(stubApi({}, health({ shutdown: { phase: "idle", available: true } })));
  el.canCheckClock = true;
  await el.updateComplete;
  await userEvent.click(q(el, "[data-test=box-shutdown]")!);
  await expect.poll(() => q(el, "[data-test=box-shutdown-confirm]")?.checkVisibility()).toBe(true);
  openTab("selling");
  window.dispatchEvent(new PopStateEvent("popstate"));
  await expect.poll(() => el.shadowRoot!.querySelector("wt-tabs")?.value).toBe("selling");
  expect(q(el, "[data-test=box-shutdown-confirm]")?.checkVisibility()).toBe(true);
});

it("keeps the open hours window through recovery", async () => {
  openTab("selling");
  const getBoxHealth = vi
    .fn()
    .mockRejectedValueOnce({ code: "server.internal" })
    .mockResolvedValue(health());
  const api = stubApi({
    getBoxHealth,
    getBoxUpgradeSettings: async () => ({
      version: 1,
      revision: 0,
      automatic: true,
      start: "03:00",
      end: "05:00",
    }),
  });
  const { el } = await mount(api);
  el.canManageUpgrades = true;
  await el.updateComplete;
  await userEvent.click(q(el, "[data-test=automatic-upgrades]")!);
  const dialog = q(el, "dashboard-upgrade-settings-dialog")!;
  const field = () => dialog.shadowRoot!.querySelector("wt-input[name=start]");
  await expect.poll(() => field()?.checkVisibility()).toBe(true);
  api.liveData.refresh();
  await expect.poll(() => q(el, "wt-tabs")).toBeTruthy();
  expect(q(el, "dashboard-upgrade-settings-dialog")).toBe(dialog);
  expect(field()?.checkVisibility()).toBe(true);
});

it("keeps Automatic upgrades pressable when no offer can be refreshed", async () => {
  openTab("upgrades");
  const getBoxHealth = vi
    .fn()
    .mockResolvedValueOnce(health())
    .mockRejectedValue({ code: "server.internal" });
  const api = stubApi({ getBoxHealth });
  const { el } = await mount(api);
  el.canManageUpgrades = true;
  api.liveData.refresh();
  await expect.poll(() => q(el, "[data-test=load-error]")).toBeTruthy();
  const button = q(el, "[data-test=automatic-upgrades]")!;
  const rect = button.getBoundingClientRect();
  expect(el.shadowRoot!.elementFromPoint(rect.x + rect.width / 2, rect.y + rect.height / 2)).toBe(
    button,
  );
  expect
    .soft(
      q(el, "[data-test=row-automatic]")!.getBoundingClientRect().top -
        q(el, "[data-test=load-error]")!.getBoundingClientRect().bottom,
    )
    .toBeCloseTo(16);
  expect.soft(getComputedStyle(q(el, ".legend")!).opacity).toBe("0.5");
  expect(getComputedStyle(q(el, "[slot=leading-box]")!).opacity).toBe(
    getComputedStyle(el).getPropertyValue("--wt-opacity-disabled").trim(),
  );
});

it("shows a manager why shutdown paused without offering administrator actions", async () => {
  const { el } = await mount(
    stubApi(
      {},
      health({ shutdown: { phase: "paused", available: true, errorCode: "backup.failed" } }),
    ),
  );
  expect(text(q(el, "[data-test=box-shutdown-status]"))).toContain("Shutdown is paused.");
  expect(
    q(
      el,
      "[data-test=box-shutdown-cancel], [data-test=box-shutdown-confirm], [data-test=box-shutdown-retry]",
    ),
  ).toBeNull();
});

it("leaves room for Spanish waiting clock and Network text just above phone layout", async () => {
  setLocale("es");
  const { el, host } = await mount(
    stubApi(
      {
        getBoxNetwork: async () => ({
          wired: { connected: true, address: "192.0.2.1" },
          wifi: { connectedSsidHex: null, savedSsidHex: "426172" },
          change: null,
          bootCopy: { state: "absent", reason: "cable-only", failure: null },
        }),
      },
      health({
        clock: {
          ...health().clock,
          waiting: { boxAt: health().at, agreed: 1, hostAnswers: true, cause: "start" },
        },
      }),
    ),
  );
  el.canCheckClock = true;
  host.style.width = "358px";
  await expect
    .poll(() => q(el, "[data-test=clock-check]")!.getBoundingClientRect().width)
    .toBe(q(el, "[data-test=row-clock] .actions")!.getBoundingClientRect().width);
  host.style.width = "610px";
  await flush(el);
  for (const id of ["row-clock", "box-network"]) {
    const words = q(el, `[data-test=${id}] .words`)!.getBoundingClientRect();
    expect(words.width).toBeGreaterThan(240);
    expect(q(el, `[data-test=${id}] .actions`)!.getBoundingClientRect().top).toBeGreaterThanOrEqual(
      words.bottom,
    );
  }
  expect(
    getComputedStyle(q(el, "[data-test=row-clock]")!).gridTemplateRows.split(" "),
  ).toHaveLength(2);
  host.style.width = "900px";
  for (const id of ["row-disk", "box-network"]) {
    const row = q(el, "[data-test=" + id + "]")!;
    expect
      .soft(row.querySelector(".actions")!.getBoundingClientRect().top)
      .toBe(row.querySelector(".words")!.getBoundingClientRect().top);
  }
  await expect
    .poll(() => q(el, "[data-test=clock-confirm]")!.getBoundingClientRect().right)
    .toBeCloseTo(q(el, "[data-test=row-clock] .actions")!.getBoundingClientRect().right);
  host.style.width = "1280px";
  const words = q(el, "[data-test=row-clock] .words")!.getBoundingClientRect();
  const buttons = q(el, "[data-test=row-clock] .actions")!.getBoundingClientRect();
  expect(buttons.top).toBe(words.top);
  expect(buttons.left).toBeGreaterThan(words.right);
  expect(words.width).toBeGreaterThan(240);
});

it("does not take focus from a field while a linked row loads", async () => {
  history.replaceState(null, "", "/box-status/view/box/row/disk");
  const pending = deferred<BoxHealth>();
  const { el, host } = await mount(stubApi({ getBoxHealth: () => pending.promise }));
  const field = document.createElement("input");
  const parent = document.createElement("div");
  host.append(parent);
  const shadow = parent.attachShadow({ mode: "open" });
  shadow.append(field);
  field.focus();
  pending.resolve(health());
  await flush(el);
  expect(shadow.activeElement).toBe(field);
});

it("keeps keyboard focus on Restart when the first read recovers from Selling", async () => {
  openTab("selling");
  const api = stubApi({
    getBoxHealth: vi
      .fn()
      .mockRejectedValueOnce({ code: "server.internal" })
      .mockResolvedValue(health()),
  });
  const { el } = await mount(api);
  el.canRestart = true;
  await el.updateComplete;
  q(el, "[data-test=box-restart]")!.closest<HTMLElement>("wt-button")!.focus();
  api.liveData.refresh();
  await flush(el);
  expect(el.shadowRoot!.activeElement).toBe(q(el, "[data-test=box-restart]"));
});

it("withdraws blocked actions as shutdown starts", async () => {
  const current = health({
    notices: [
      {
        key: "fiscal.records_unsent",
        code: "fiscal.records_unsent",
        severity: "warning",
        params: { count: 12 },
        owner: "box",
      },
    ],
    outbox: { lastAcceptedAt: null, waiting: 12, awaitingCertificate: false },
    clock: {
      ...health().clock,
      waiting: { boxAt: health().at, agreed: 1, hostAnswers: true, cause: "start" },
    },
    upgradeBackup: { version: "1.5.0", start: "02:00", end: "04:00", lastAt: health().at },
  });
  const api = stubApi(
    {
      getBoxNetwork: async () => ({
        wired: { connected: true, address: null },
        wifi: { connectedSsidHex: null, savedSsidHex: null },
        change: null,
        bootCopy: { state: "absent", reason: "cable-only", failure: null },
      }),
      getBoxHealth: vi
        .fn()
        .mockResolvedValueOnce(current)
        .mockResolvedValue({ ...current, shutdown: { phase: "checking", available: true } }),
    },
    current,
    [alert("upgrade.waiting", "box", { params: { reason: "backup" } })],
  );
  const { el } = await mount(api);
  el.canCheckClock = el.canManageUpgrades = true;
  await el.updateComplete;
  const actions = ["retry", "clock-check", "wifi-scan", "upgrade-allow"].map(
    (key) => "[data-test=" + key + "]",
  );
  for (const selector of actions) expect(q(el, selector), selector).toBeTruthy();
  api.liveData.refresh();
  await expect.poll(() => q(el, "[data-test=box-shutdown-status]")).toBeTruthy();
  expect(q(el, actions.join(","))).toBeNull();
});

it("names Automatic upgrades during shutdown when there is no version to show", async () => {
  openTab("upgrades");
  const { el } = await mount(
    stubApi({}, health({ shutdown: { phase: "checking", available: true } })),
  );
  el.canManageUpgrades = true;
  await el.updateComplete;
  expect(text(q(el, "[slot=upgrades]"))).toContain(t("box_status.upgrade_settings.title"));
  expect(q(el, "[data-test=automatic-upgrades]")).toBeNull();
});

it.each([270, 358, 1248])("keeps the paired link with the power tools at %i px", async (width) => {
  const { el, host } = await mount(
    stubApi({}, health({ shutdown: { phase: "idle", available: true, paired: true } })),
    () => true,
  );
  el.canCheckClock = el.canRestart = true;
  host.style.width = width + "px";
  await flush(el);
  const rect = (key: string) => q(el, "[data-test=box-" + key + "]")!.getBoundingClientRect();
  if (width === 270) await expect.poll(() => rect("restart").width).toBe(width);
  const restart = rect("restart"),
    stop = rect("shutdown"),
    link = rect("shutdown-handover");
  expect(restart.left).toBe(host.getBoundingClientRect().left);
  if (width === 270) {
    expect(stop.left).toBe(restart.left);
    expect(stop.width).toBe(width);
    expect(stop.top).toBeGreaterThan(restart.bottom);
  } else {
    expect(stop.top).toBe(restart.top);
    expect(stop.left - restart.right).toBeCloseTo(8);
  }
  if (width === 1248) {
    expect(link.left - stop.right).toBeCloseTo(8);
    expect(link.top).toBeLessThan(stop.bottom);
  } else {
    expect(link.top - stop.bottom).toBeCloseTo(8);
    expect(link.left).toBe(restart.left);
  }
});

it("places a refused shutdown check above its buttons", async () => {
  const { el } = await mount(
    stubApi(
      { resolveBoxShutdown: vi.fn().mockRejectedValue({ code: "server.internal" }) },
      health({ shutdown: { phase: "paused", available: true, errorCode: "backup.failed" } }),
    ),
  );
  el.canCheckClock = true;
  await el.updateComplete;
  const retry = q(el, "[data-test=box-shutdown-retry]")!;
  await userEvent.click(retry);
  await flush(el);
  const error = q(el, ".box-restart [role=alert]")!;
  const cancel = q(el, "[data-test=box-shutdown-cancel]")!.getBoundingClientRect();
  expect(cancel.top - error.getBoundingClientRect().bottom).toBeCloseTo(12);
  expect(retry.getBoundingClientRect().top).toBeGreaterThanOrEqual(cancel.top);
});

it("reports a checked backup without asking a manager to download it", async () => {
  const { el } = await mount(
    stubApi(
      {},
      health({
        shutdown: {
          phase: "download",
          name: "backup.zip",
          bytes: 100,
          delivered: false,
          available: true,
        },
      }),
    ),
  );
  expect(text(q(el, "[data-test=box-shutdown-status]"))).toBe(
    "Waitron checked the backup on this box.",
  );
  expect(q(el, "a[download]")).toBeNull();
});

it("wraps long shutdown actions before squeezing the Spanish status beside the sidebar", async () => {
  setLocale("es");
  const { el, host } = await mount(
    stubApi(
      {},
      health({
        shutdown: {
          phase: "paused",
          paired: true,
          available: true,
          errorCode: "box.shutdown_spare_unchecked",
        },
      }),
    ),
  );
  host.style.width = "900px";
  el.canCheckClock = true;
  await flush(el);
  expect(q(el, ".box-restart .words")!.getBoundingClientRect().width).toBeGreaterThan(500);
});

it("places the Basque upgrade choices below the warning beside the sidebar", async () => {
  setLocale("eu-ES");
  openTab("upgrades");
  const { el, host } = await mount(
    stubApi(
      {},
      health({
        upgradeBackup: { version: "1.5.0", start: "02:00", end: "04:00", lastAt: health().at },
      }),
      [alert("upgrade.waiting", "box", { params: { reason: "backup" } })],
    ),
    () => true,
  );
  host.style.width = "900px";
  el.canManageUpgrades = true;
  await flush(el);
  const words = q(el, "[data-test=row-upgrade] .words")!.getBoundingClientRect();
  const action = q(el, "[data-test=upgrade-allow]")!.getBoundingClientRect();
  expect(action.top).toBeGreaterThanOrEqual(words.bottom);
  expect(q(el, "[data-test=row-upgrade] .actions")!.getBoundingClientRect().left).toBe(words.left);
});

it("shows the current sync result when the bell still has a previous warning", async () => {
  const { el } = await mount(
    stubApi({}, health(), [alert("clock.sync_off", "box", { params: { reason: "off" } })]),
  );
  const row = q(el, "[data-test=row-clock]")!;
  expect(text(row.querySelector(".line"))).toBe("In sync with internet time");
  expect(row.getAttribute("data-state")).toBe("ok");
  expect(row.querySelector("[data-test=row-alert]")).toBeNull();
});
