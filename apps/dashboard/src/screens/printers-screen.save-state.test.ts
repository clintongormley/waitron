import { EMPTY_REQUIRED } from "@waitron/ui";
import { LitElement, html } from "lit";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { page, userEvent } from "vitest/browser";
import { LeaveController } from "@waitron/ui";
import { LiveData } from "@waitron/dashboard-kit";
import { chooseOptions, chooseOption as pickOption } from "@waitron/ui/src/test-helpers.js";
import {
  cleanupWidgets,
  mountWidget,
  openDetailsEdit,
  detailsEditButton,
  detailsEditTest,
} from "../widgets/test-helpers.js";
import { t } from "../i18n/t.js";
import type { DashboardApi } from "../api/client.js";
import type { DiscoveredPrinter, PrintAgentRow, Printer } from "../api/printing-api.js";
import "./printers-screen.js";
import type { PrintersScreen } from "./printers-screen.js";

afterEach(cleanupWidgets);
beforeEach(() => {
  sessionStorage.removeItem("waitron.printers.agents.table");
  sessionStorage.removeItem("waitron.printers.table");
  history.replaceState(null, "", "/printers");
});

const agent: PrintAgentRow = {
  id: "a1",
  name: "Kitchen agent",
  active: true,
  host: "kitchen-pi",
  nodeId: null,
  onThisBox: false,
  spare: null,
  bluetooth: null,
  lastSeenAt: "2026-08-25T14:30:00.000Z",
  answering: true,
  setupUrl: null,
  enrolledAt: "2026-08-20T09:00:00.000Z",
};

// Every field the page's editors show holds something, in the shapes the printer list returns —
// the port as a number — so a field that rewrites its value on first draw would show as a change.
const printer: Printer = {
  id: "p1",
  name: "Kitchen",
  transport: "network_tcp",
  host: "10.0.0.9",
  port: 9100,
  localKey: null,
  pollId: null,
  paperWidth: "80mm",
  resolution: "180dpi",
  hasCashDrawer: false,
  portable: false,
  pickupRoles: ["receipt", "payment_slip"],
  holder: null,
  pendingJobs: 0,
  lastPrintAt: null,
  lastDeliveryFailure: null,
  lastDeliveryFailureAt: null,
  lastPrintAgentId: null,
  active: true,
};

function stubApi(overrides: Partial<DashboardApi> = {}): DashboardApi {
  return {
    listAgents: vi.fn().mockResolvedValue([agent]),
    listPrinters: vi.fn().mockResolvedValue([printer]),
    listRecentJobs: vi.fn().mockResolvedValue([]),
    listPrinterProfiles: vi.fn().mockResolvedValue([]),
    listPrinterStationNames: vi.fn().mockResolvedValue([]),
    listDiscoveredPrinters: vi.fn().mockResolvedValue([]),
    listPagePrinterSummaries: async () => [],
    listPagePrinters: vi.fn().mockResolvedValue([]),
    pairingMode: vi.fn().mockResolvedValue({
      open: false,
      openUntil: null,
      deviceAddress: "https://waitron.local",
    }),
    joinRequests: vi.fn().mockResolvedValue([]),
    updateAgent: vi.fn().mockResolvedValue(undefined),
    updatePrinter: vi.fn().mockResolvedValue(undefined),
    createPrinter: vi.fn().mockResolvedValue({ id: "p5" }),
    startPrinterDiscovery: vi.fn().mockResolvedValue({ discoveryUntil: Date.now() + 60_000 }),
    renewPrinterDiscovery: vi.fn().mockResolvedValue({ discoveryUntil: Date.now() + 180_000 }),
    ...overrides,
  } as unknown as DashboardApi;
}

/** Row menus draw inside the table's shadow root, so a lookup searches every shadow root below. */
function deepQuery<T extends HTMLElement>(root: ShadowRoot, selector: string): T | null {
  const found = root.querySelector<T>(selector);
  if (found) return found;
  for (const node of root.querySelectorAll<HTMLElement>("*")) {
    const nested = node.shadowRoot ? deepQuery<T>(node.shadowRoot, selector) : null;
    if (nested) return nested;
  }
  return null;
}
const q = <T extends HTMLElement = HTMLElement>(el: PrintersScreen, selector: string) =>
  deepQuery<T>(el.shadowRoot!, selector);

const action = (el: PrintersScreen, test: string) =>
  q<HTMLElementTagNameMap["wt-button"]>(el, `[data-test=${test}]`)!;

/** What the action looks like and whether a person can press it: the host's state and its inner button's. */
async function state(el: PrintersScreen, test: string) {
  await el.updateComplete;
  const button = action(el, test);
  await button.updateComplete;
  return {
    variant: button.variant,
    disabled: button.disabled,
    innerDisabled: button.shadowRoot!.querySelector("button")!.disabled,
  };
}
const quiet = { variant: "secondary", disabled: true, innerDisabled: true };
const ready = { variant: "primary", disabled: false, innerDisabled: false };
const blocked = { variant: "primary", disabled: true, innerDisabled: true };

const frame = () => new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));

/** A real pointer press on the inner button; `force` presses a disabled one too. `force` also skips
 * the wait for the button to stop moving, and the connection section grows open with a transition,
 * so the press waits for two frames in which the button stays put. */
async function press(el: PrintersScreen, test: string) {
  const button = action(el, test).shadowRoot!.querySelector("button")!;
  let before = "";
  for (;;) {
    await frame();
    const now = JSON.stringify(button.getBoundingClientRect());
    if (now === before) break;
    before = now;
  }
  await userEvent.click(page.elementLocator(button), { force: true });
  await el.updateComplete;
}

async function typeInto(el: PrintersScreen, selector: string, value: string) {
  const field = q<HTMLElementTagNameMap["wt-input"]>(el, selector)!;
  await field.updateComplete;
  await userEvent.fill(page.elementLocator(field.shadowRoot!.querySelector("input")!), value);
  await el.updateComplete;
}

const settle = () => new Promise((resolve) => setTimeout(resolve, 0));

/** Nothing a press of an untouched Save could have shown: no field error and no alert. */
function noComplaint(el: PrintersScreen) {
  for (const field of el.shadowRoot!.querySelectorAll<HTMLElementTagNameMap["wt-input"]>(
    "wt-input",
  ))
    expect(field.error ?? "").toBe("");
  expect(q(el, "[role=alert]")).toBeNull();
}

async function openAgent(api: DashboardApi = stubApi()) {
  history.replaceState(null, "", "/printers/view/agents");
  const { el } = await mountWidget<PrintersScreen>("dashboard-printers-screen", { api });
  await vi.waitFor(() => expect(q(el, "[data-test=edit-agent-a1]")).not.toBeNull());
  q(el, "[data-test=edit-agent-a1]")!.click();
  await vi.waitFor(() => expect(q(el, "[data-test=save-agent]")).not.toBeNull());
  return { el, api };
}

async function openDetail(api: DashboardApi = stubApi()) {
  history.replaceState(null, "", "/printers/view/printers/printer/p1");
  const { el } = await mountWidget<PrintersScreen>("dashboard-printers-screen", { api });
  await vi.waitFor(() => expect(detailsEditButton(el, "edit")).not.toBeNull());
  openDetailsEdit(el);
  await vi.waitFor(() => expect(detailsEditButton(el, "save")).not.toBeNull());
  return { el, api };
}

describe("the agent editor's Save", () => {
  it("opens on the agent's name with Save quiet, and a press sends nothing", async () => {
    const { el, api } = await openAgent();
    expect(q<HTMLElementTagNameMap["wt-input"]>(el, "[data-test=edit-agent-name]")!.value).toBe(
      "Kitchen agent",
    );
    expect(await state(el, "save-agent")).toEqual(quiet);
    await press(el, "save-agent");
    await settle();
    expect(api.updateAgent).not.toHaveBeenCalled();
    expect(q(el, "[data-test=edit-agent-modal]")).not.toBeNull();
    noComplaint(el);
  });

  it("one edit wakes Save, and typing the name back quiets it", async () => {
    const { el } = await openAgent();
    await typeInto(el, "[data-test=edit-agent-name]", "Kitchen Pi");
    expect(await state(el, "save-agent")).toEqual(ready);
    await typeInto(el, "[data-test=edit-agent-name]", "Kitchen agent");
    expect(await state(el, "save-agent")).toEqual(quiet);
    await typeInto(el, "[data-test=edit-agent-name]", " Kitchen agent ");
    expect(await state(el, "save-agent")).toEqual(quiet);
  });

  it("a press that reaches an untouched Save's handler sends nothing and marks nothing", async () => {
    const { el, api } = await openAgent();
    // A host `.click()` reaches the listener even while the inner button is disabled.
    action(el, "save-agent").click();
    await el.updateComplete;
    await settle();
    expect(api.updateAgent).not.toHaveBeenCalled();
    noComplaint(el);
  });

  it("a press after one edit sends it", async () => {
    const { el, api } = await openAgent();
    await typeInto(el, "[data-test=edit-agent-name]", "Kitchen Pi");
    await press(el, "save-agent");
    await vi.waitFor(() =>
      expect(api.updateAgent).toHaveBeenCalledExactlyOnceWith("a1", { name: "Kitchen Pi" }),
    );
  });

  it("an edit made while the save is in flight keeps the editor open, measured from what was sent", async () => {
    let finish!: () => void;
    const api = stubApi({
      updateAgent: vi.fn(
        () =>
          new Promise<void>((resolve) => {
            finish = resolve;
          }),
      ),
    });
    const { el } = await openAgent(api);
    await typeInto(el, "[data-test=edit-agent-name]", "Kitchen Pi");
    await press(el, "save-agent");
    await vi.waitFor(() => expect(typeof finish).toBe("function"));
    // The field is locked while the save runs, so the edit arrives as the field reports one.
    q(el, "[data-test=edit-agent-name]")!.dispatchEvent(
      new CustomEvent("wt-change", { detail: { value: "Kitchen Pi 2" }, bubbles: true }),
    );
    finish();
    await vi.waitFor(async () => expect(await state(el, "save-agent")).toEqual(ready));
    expect(q(el, "[data-test=edit-agent-modal]")).not.toBeNull();
    await typeInto(el, "[data-test=edit-agent-name]", "Kitchen Pi");
    expect(await state(el, "save-agent")).toEqual(quiet);
  });

  it("a name emptied by an edit keeps Save drawn as a change but unpressable once tried", async () => {
    const { el } = await openAgent();
    await typeInto(el, "[data-test=edit-agent-name]", "");
    expect(await state(el, "save-agent")).toEqual(ready);
    await press(el, "save-agent");
    expect(await state(el, "save-agent")).toEqual(blocked);
  });
});

describe("the details form's Save, for the name", () => {
  it("opens on the printer's name with Save quiet, and a press sends nothing", async () => {
    const { el, api } = await openDetail();
    expect(q<HTMLElementTagNameMap["wt-input"]>(el, "[name=printer-detail-name]")!.value).toBe(
      "Kitchen",
    );
    expect(await state(el, detailsEditTest("save"))).toEqual(quiet);
    await press(el, detailsEditTest("save"));
    await settle();
    expect(api.updatePrinter).not.toHaveBeenCalled();
    expect(detailsEditButton(el, "save")).not.toBeNull();
    noComplaint(el);
  });

  it("one edit wakes Save, typing the name back quiets it, and an emptied name blocks it", async () => {
    const { el } = await openDetail();
    await typeInto(el, "[name=printer-detail-name]", "Kitchen 2");
    expect(await state(el, detailsEditTest("save"))).toEqual(ready);
    await typeInto(el, "[name=printer-detail-name]", " Kitchen ");
    expect(await state(el, detailsEditTest("save"))).toEqual(quiet);
    await typeInto(el, "[name=printer-detail-name]", "");
    expect(await state(el, detailsEditTest("save"))).toEqual(ready);
    await press(el, detailsEditTest("save"));
    expect(await state(el, detailsEditTest("save"))).toEqual(blocked);
    await press(el, "cancel-printer-details");
    await vi.waitFor(() => expect(detailsEditButton(el, "edit")).not.toBeNull());
    openDetailsEdit(el);
    await vi.waitFor(() => expect(detailsEditButton(el, "save")).not.toBeNull());
    await typeInto(el, "[name=printer-detail-name]", "");
    expect(await state(el, detailsEditTest("save"))).toEqual(ready);
  });

  it("a press that reaches an untouched Save's handler sends nothing", async () => {
    const { el, api } = await openDetail();
    action(el, detailsEditTest("save")).click();
    await el.updateComplete;
    await settle();
    expect(api.updatePrinter).not.toHaveBeenCalled();
    noComplaint(el);
  });

  it("a press after one edit sends it", async () => {
    const { el, api } = await openDetail();
    await typeInto(el, "[name=printer-detail-name]", "Kitchen 2");
    await press(el, detailsEditTest("save"));
    await vi.waitFor(() =>
      expect(api.updatePrinter).toHaveBeenCalledExactlyOnceWith("p1", { name: "Kitchen 2" }),
    );
  });

  it("an edit made while the save is in flight keeps the editor open, measured from what was sent", async () => {
    let finish!: () => void;
    const api = stubApi({
      updatePrinter: vi.fn(
        () =>
          new Promise<void>((resolve) => {
            finish = resolve;
          }),
      ),
    });
    const { el } = await openDetail(api);
    await typeInto(el, "[name=printer-detail-name]", "Kitchen 2");
    await press(el, detailsEditTest("save"));
    await vi.waitFor(() => expect(typeof finish).toBe("function"));
    q(el, "[name=printer-detail-name]")!.dispatchEvent(
      new CustomEvent("wt-change", { detail: { value: "Kitchen 3" }, bubbles: true }),
    );
    finish();
    await vi.waitFor(async () => expect(await state(el, detailsEditTest("save"))).toEqual(ready));
    await typeInto(el, "[name=printer-detail-name]", "Kitchen 2");
    expect(await state(el, detailsEditTest("save"))).toEqual(quiet);
  });
});

describe("the details form's Save, for the address", () => {
  it("opens on the printer's address with Save quiet, and a press sends nothing", async () => {
    const { el, api } = await openDetail();
    expect(q<HTMLElementTagNameMap["wt-input"]>(el, "[name=printer-detail-host]")!.value).toBe(
      "10.0.0.9",
    );
    expect(q<HTMLElementTagNameMap["wt-input"]>(el, "[name=printer-detail-port]")!.value).toBe(
      "9100",
    );
    expect(await state(el, detailsEditTest("save"))).toEqual(quiet);
    await press(el, detailsEditTest("save"));
    await settle();
    expect(api.updatePrinter).not.toHaveBeenCalled();
    noComplaint(el);
  });

  it.each([
    ["the host", "[name=printer-detail-host]", "10.0.0.10", "10.0.0.9"],
    ["the port", "[name=printer-detail-port]", "9101", "9100"],
    ["the port, back in another spelling", "[name=printer-detail-port]", "9101", "09100"],
  ])(
    "one edit to %s wakes Save, and putting the stored value back quiets it",
    async (_, selector, edit, revert) => {
      const { el } = await openDetail();
      await typeInto(el, selector, edit);
      expect(await state(el, detailsEditTest("save"))).toEqual(ready);
      await typeInto(el, selector, revert);
      expect(await state(el, detailsEditTest("save"))).toEqual(quiet);
    },
  );

  it("asks the keyboard for digits without adding steppers to the port", async () => {
    const { el } = await openDetail();
    const port = q<HTMLElementTagNameMap["wt-input"]>(el, "[name=printer-detail-port]")!;
    await port.updateComplete;
    const input = port.shadowRoot!.querySelector("input")!;
    expect(input.type).toBe("text");
    expect(input.inputMode).toBe("numeric");
  });

  it("a port its own check refuses keeps Save drawn as a change but unpressable", async () => {
    const { el } = await openDetail();
    const port = q<HTMLElementTagNameMap["wt-input"]>(el, "[name=printer-detail-port]")!;
    port.focus();
    await typeInto(el, "[name=printer-detail-port]", "70000");
    expect(port.error).toBe("");
    port.shadowRoot!.querySelector("input")!.blur();
    await el.updateComplete;
    expect(port.error).toBe(t("printers.port_invalid"));
    expect(await state(el, detailsEditTest("save"))).toEqual(blocked);
    await press(el, detailsEditTest("save"));
    expect(await state(el, detailsEditTest("save"))).toEqual(blocked);
  });

  it("a press after one edit sends the edit and the field as it was read", async () => {
    const { el, api } = await openDetail();
    await typeInto(el, "[name=printer-detail-host]", "10.0.0.10");
    await press(el, detailsEditTest("save"));
    await vi.waitFor(() =>
      expect(api.updatePrinter).toHaveBeenCalledExactlyOnceWith("p1", {
        host: "10.0.0.10",
        port: 9100,
      }),
    );
  });

  it("an edit made while the save is in flight keeps the editor open, measured from what was sent", async () => {
    let finish!: () => void;
    const api = stubApi({
      updatePrinter: vi.fn(
        () =>
          new Promise<void>((resolve) => {
            finish = resolve;
          }),
      ),
    });
    const { el } = await openDetail(api);
    await typeInto(el, "[name=printer-detail-host]", "10.0.0.10");
    await press(el, detailsEditTest("save"));
    await vi.waitFor(() => expect(typeof finish).toBe("function"));
    q(el, "[name=printer-detail-host]")!.dispatchEvent(
      new CustomEvent("wt-change", { detail: { value: "10.0.0.11" }, bubbles: true }),
    );
    finish();
    await vi.waitFor(async () => expect(await state(el, detailsEditTest("save"))).toEqual(ready));
    await typeInto(el, "[name=printer-detail-host]", "10.0.0.10");
    expect(await state(el, detailsEditTest("save"))).toEqual(quiet);
  });
});

/** Stored settings unlike the defaults a fresh add fills in, so a field that rewrites its value on
 * first draw would show as a change. */
const calibrated: Printer = {
  ...printer,
  paperWidth: "58mm",
  resolution: "203dpi",
  hasCashDrawer: false,
  portable: true,
};

async function openWizard(api: DashboardApi = stubApi()) {
  history.replaceState(null, "", "/printers/view/printers/printer/p1");
  const { el } = await mountWidget<PrintersScreen>("dashboard-printers-screen", { api });
  await vi.waitFor(() => expect(q(el, "[data-test=printer-section-calibration]")).not.toBeNull());
  q(el, "[data-test=calibrate-printer-details]")!.click();
  await vi.waitFor(() => expect(q(el, "[data-test=calibration-step-1]")).not.toBeNull());
  return { el, api };
}

async function go(el: PrintersScreen, test: "calibration-next" | "calibration-back", times = 2) {
  for (let i = 0; i < times; i++) {
    action(el, test).click();
    await el.updateComplete;
  }
}

async function choose(el: PrintersScreen, name: string, value: string) {
  if (name === "printer-ruler-number" || name === "printer-qr-square") {
    const panel = q<HTMLElementTagNameMap["wt-disclosure"]>(
      el,
      "[data-test=calibration-measurement]",
    )!;
    if (!panel.open) {
      panel.shadowRoot!.querySelector<HTMLButtonElement>("button")!.click();
      await panel.updateComplete;
    }
  }
  await pickOption(q(el, `wt-combobox[name="${name}"]`)!, value);
  await el.updateComplete;
}

async function toggle(el: PrintersScreen, name: string, checked: boolean) {
  const field = q(el, `[name="${name}"]`)!;
  await (field as HTMLElementTagNameMap["wt-segmented-control"]).updateComplete;
  if (field.localName === "wt-segmented-control") {
    field
      .shadowRoot!.querySelector<HTMLButtonElement>(`[value="${checked ? "yes" : "no"}"]`)!
      .click();
  } else {
    const input = field.shadowRoot!.querySelector("input")!;
    input.checked = checked;
    input.dispatchEvent(new Event("change", { bubbles: true }));
  }
  await el.updateComplete;
}

const checkedOf = (el: PrintersScreen, name: string) =>
  (q(el, `[name="${name}"]`) as HTMLElement & { checked: boolean }).checked;
const calibrationValue = (el: PrintersScreen, field: "paper-width" | "resolution") =>
  q<HTMLElementTagNameMap["wt-combobox"]>(
    el,
    `[data-test=calibration-step-1] [name=printer-${field}]`,
  )!.value;

function pending() {
  let finish!: () => void;
  const answer = new Promise<void>((resolve) => {
    finish = resolve;
  });
  return { answer, finish: () => finish() };
}

describe("the Edit printer settings form", () => {
  it.each([true, false])("keeps live changes when roles edited=%s", async (editRoles) => {
    const liveData = new LiveData();
    let current = printer;
    const { el, api } = await openDetail(
      stubApi({
        liveData,
        listPrinters: vi.fn(async () => [current]),
      }),
    );
    expect(q(el, "[data-test=printer-details-modal]")?.getAttribute("heading")).toBe(
      "Edit printer",
    );
    const width = () => q<HTMLElementTagNameMap["wt-combobox"]>(el, "[name=printer-paper-width]");
    const resolution = q<HTMLElementTagNameMap["wt-combobox"]>(el, "[name=printer-resolution]");
    expect(width()?.value).toBe("80mm");
    expect(resolution?.value).toBe("180dpi");
    expect(checkedOf(el, "printer-cash-drawer")).toBe(false);
    expect(checkedOf(el, "printer-portable")).toBe(false);
    expect(await state(el, detailsEditTest("save"))).toEqual(quiet);
    await choose(el, "printer-paper-width", "58mm");
    await choose(el, "printer-resolution", "203dpi");
    await toggle(el, "printer-portable", true);
    if (editRoles) await chooseOptions(q(el, "[name=printer-pickup-roles]")!, ["receipt"]);

    current = {
      ...printer,
      name: "Remote name",
      resolution: "203dpi",
      pickupRoles: ["receipt"],
    };
    liveData.invalidate([{ type: "printers", id: "p1" }]);
    await expect
      .poll(() => q(el, "[data-test=printer-row-p1]")?.textContent?.trim())
      .toBe("Remote name");
    await press(el, detailsEditTest("save"));
    expect(api.updatePrinter).toHaveBeenCalledExactlyOnceWith("p1", {
      paperWidth: "58mm",
      portable: true,
    });
  });

  it.each([true, false])("saves roles with portability initially %s", async (portable) => {
    const { el, api } = await openDetail(
      stubApi({ listPrinters: vi.fn().mockResolvedValue([{ ...printer, portable }]) }),
    );
    if (!portable) await toggle(el, "printer-portable", true);
    await chooseOptions(q(el, "[name=printer-pickup-roles]")!, ["payment_slip"]);
    expect(await state(el, detailsEditTest("save"))).toEqual(ready);
    await press(el, detailsEditTest("save"));
    expect(api.updatePrinter).toHaveBeenCalledExactlyOnceWith("p1", {
      pickupRoles: ["payment_slip"],
      ...(portable ? {} : { portable: true }),
    });
  });

  it("hides staged roles when portability is off and saves a drawer change by itself", async () => {
    const { el, api } = await openDetail(
      stubApi({
        listPrinters: vi.fn().mockResolvedValue([{ ...printer, hasCashDrawer: true }]),
      }),
    );
    const roles = () => q<HTMLElementTagNameMap["wt-combobox"]>(el, "[name=printer-pickup-roles]");
    expect(roles()).toBeNull();
    expect(q(el, "[name=printer-portable]")).not.toBeNull();
    await toggle(el, "printer-portable", true);
    expect(roles()?.values).toEqual(["receipt", "payment_slip"]);
    await chooseOptions(roles()!, ["payment_slip"]);
    await toggle(el, "printer-portable", false);
    expect(roles()).toBeNull();
    expect(checkedOf(el, "printer-cash-drawer")).toBe(true);
    expect(await state(el, detailsEditTest("save"))).toEqual(quiet);
    await toggle(el, "printer-cash-drawer", false);
    await press(el, detailsEditTest("save"));
    expect(api.updatePrinter).toHaveBeenCalledExactlyOnceWith("p1", { hasCashDrawer: false });
  });

  it("saves resolution and turning portability off without sending a staged role change", async () => {
    const { el, api } = await openDetail(
      stubApi({
        listPrinters: vi.fn().mockResolvedValue([{ ...printer, portable: true }]),
      }),
    );
    const roles = q<HTMLElementTagNameMap["wt-combobox"]>(el, "[name=printer-pickup-roles]");
    expect(roles?.values).toEqual(["receipt", "payment_slip"]);
    await chooseOptions(roles!, ["payment_slip", "receipt"]);
    expect(await state(el, detailsEditTest("save"))).toEqual(quiet);
    await chooseOptions(roles!, ["payment_slip"]);
    await choose(el, "printer-resolution", "203dpi");
    await toggle(el, "printer-portable", false);
    await press(el, detailsEditTest("save"));
    expect(api.updatePrinter).toHaveBeenCalledExactlyOnceWith("p1", {
      resolution: "203dpi",
      portable: false,
    });
  });

  it("holds the settings and calibration link until Save answers", async () => {
    const sent = pending();
    const { el, api } = await openDetail(
      stubApi({
        listPrinters: vi.fn().mockResolvedValue([{ ...printer, portable: true }]),
        updatePrinter: vi.fn(() => sent.answer),
      }),
    );
    await typeInto(el, "[name=printer-detail-name]", "Kitchen 2");
    await press(el, detailsEditTest("save"));
    expect(api.updatePrinter).toHaveBeenCalledExactlyOnceWith("p1", { name: "Kitchen 2" });
    expect(q(el, "[name=printer-cash-drawer]")).toBeNull();
    for (const name of ["paper-width", "resolution", "portable", "pickup-roles"]) {
      expect(
        q<HTMLElementTagNameMap["wt-combobox"] | HTMLElementTagNameMap["wt-switch"]>(
          el,
          `[name=printer-${name}]`,
        )?.disabled,
        name,
      ).toBe(true);
    }
    const link = q(el, "[data-test=edit-printer-calibrate]")!;
    expect(link.getAttribute("aria-disabled")).toBe("true");
    const address = location.href;
    await userEvent.click(page.elementLocator(link), { force: true });
    expect(location.href).toBe(address);
    sent.finish();
    await expect.poll(() => detailsEditButton(el, "save")).toBeNull();
  });
});

describe("the calibration wizard's Save, for a printer already set up", () => {
  const api = () => stubApi({ listPrinters: vi.fn().mockResolvedValue([calibrated]) });

  it("compares pick-up roles as a set even when a saved role is repeated", async () => {
    const { el } = await openWizard(
      stubApi({
        listPrinters: vi
          .fn()
          .mockResolvedValue([{ ...calibrated, pickupRoles: ["receipt", "receipt"] }]),
      }),
    );
    await go(el, "calibration-next");
    const field = q<HTMLElementTagNameMap["wt-combobox"]>(el, '[name="printer-pickup-roles"]')!;
    await chooseOptions(field, ["receipt"]);
    await el.updateComplete;
    expect(await state(el, "save-printer-p1")).toEqual(quiet);
    await chooseOptions(field, ["receipt", "payment_slip"]);
    await el.updateComplete;
    expect(await state(el, "save-printer-p1")).toEqual(ready);
  });

  it("changing pick-up roles stages just those roles, and undoing the set quiets Save", async () => {
    const { el, api: stub } = await openWizard(api());
    await go(el, "calibration-next");
    const field = q<HTMLElementTagNameMap["wt-combobox"]>(el, '[name="printer-pickup-roles"]');
    expect(field).not.toBeNull();
    await field!.updateComplete;
    expect(field!.values).toEqual(["receipt", "payment_slip"]);
    expect(await state(el, "save-printer-p1")).toEqual(quiet);
    await chooseOptions(field!, ["payment_slip"]);
    await el.updateComplete;
    expect(field!.values).toEqual(["payment_slip"]);
    expect(await state(el, "save-printer-p1")).toEqual(ready);
    await chooseOptions(field!, ["payment_slip", "receipt"]);
    await el.updateComplete;
    expect(await state(el, "save-printer-p1")).toEqual(quiet);
    await chooseOptions(field!, ["receipt"]);
    await el.updateComplete;
    await press(el, "save-printer-p1");
    await vi.waitFor(() =>
      expect(stub.updatePrinter).toHaveBeenCalledExactlyOnceWith("p1", {
        pickupRoles: ["receipt"],
      }),
    );
  });

  it("reaches the last step with Save quiet on the stored settings, and a press sends nothing", async () => {
    const { el, api: stub } = await openWizard(api());
    expect(calibrationValue(el, "paper-width")).toBe("58mm");
    expect(calibrationValue(el, "resolution")).toBe("203dpi");
    await go(el, "calibration-next");
    expect(q(el, "[name=printer-cash-drawer]")).toBeNull();
    expect(
      q<HTMLElementTagNameMap["wt-segmented-control"]>(el, "[name=printer-portable]")?.value,
    ).toBe("yes");
    expect(await state(el, "save-printer-p1")).toEqual(quiet);
    await press(el, "save-printer-p1");
    await settle();
    expect(stub.updatePrinter).not.toHaveBeenCalled();
    expect(q(el, "[data-test=edit-printer-modal]")).not.toBeNull();
    noComplaint(el);
  });

  it("a paper width changed on the first step wakes Save on the last, and changing it back quiets it", async () => {
    const { el } = await openWizard(api());
    await choose(el, "printer-ruler-number", "512");
    await go(el, "calibration-next");
    expect(await state(el, "save-printer-p1")).toEqual(ready);
    await go(el, "calibration-back");
    await choose(el, "printer-ruler-number", "360");
    await go(el, "calibration-next");
    expect(await state(el, "save-printer-p1")).toEqual(quiet);
  });

  it("a press that reaches an untouched Save's handler sends nothing", async () => {
    const { el, api: stub } = await openWizard(api());
    await go(el, "calibration-next");
    action(el, "save-printer-p1").click();
    await el.updateComplete;
    await settle();
    expect(stub.updatePrinter).not.toHaveBeenCalled();
    expect(q(el, "[data-test=edit-printer-modal]")).not.toBeNull();
    noComplaint(el);
  });

  it("keeps the fixed drawer when portability is undone and clears it only when saved as portable", async () => {
    const { el, api: stub } = await openWizard(
      stubApi({
        listPrinters: vi
          .fn()
          .mockResolvedValue([{ ...calibrated, portable: false, hasCashDrawer: true }]),
      }),
    );
    await go(el, "calibration-next");
    await toggle(el, "printer-portable", true);
    expect(q(el, "[name=printer-cash-drawer]")).toBeNull();
    await toggle(el, "printer-portable", false);
    expect(await state(el, "save-printer-p1")).toEqual(quiet);
    await toggle(el, "printer-portable", true);
    expect(await state(el, "save-printer-p1")).toEqual(ready);
    await press(el, "save-printer-p1");
    await vi.waitFor(() => expect(q(el, "[data-test=edit-printer-modal]")).toBeNull());
    expect(stub.updatePrinter).toHaveBeenCalledExactlyOnceWith("p1", {
      portable: true,
      hasCashDrawer: false,
    });
  });

  it("a change made while the save is in flight keeps the wizard open, measured from what was sent", async () => {
    const save = pending();
    const stub = api();
    vi.mocked(stub.updatePrinter).mockReturnValueOnce(save.answer);
    const { el } = await openWizard(stub);
    await go(el, "calibration-next");
    await toggle(el, "printer-portable", false);
    await press(el, "save-printer-p1");
    expect(stub.updatePrinter).toHaveBeenCalledExactlyOnceWith("p1", { portable: false });
    await toggle(el, "printer-cash-drawer", true);
    save.finish();
    await vi.waitFor(async () => expect(await state(el, "save-printer-p1")).toEqual(ready));
    expect(q(el, "[data-test=edit-printer-modal]")).not.toBeNull();
    await toggle(el, "printer-cash-drawer", false);
    expect(await state(el, "save-printer-p1")).toEqual(quiet);
  });
});

describe("the calibration wizard's Save, when an add opened it", () => {
  const unregistered: DiscoveredPrinter = {
    agentId: "a1",
    agentName: "Kitchen agent",
    transport: "usb",
    localKey: "SN-1",
    make: "Epson",
    model: "TM-T20",
    name: "EPSON TM-T20",
    seenNow: true,
    alreadyRegistered: false,
    printerId: null,
    lastSeenAt: "2023-11-14T22:13:20.000Z",
  };
  // A switched-off registration whose stored settings differ from a fresh add's defaults.
  const switchedOff: Printer = {
    ...calibrated,
    id: "p3",
    name: "Bar USB",
    transport: "usb",
    host: null,
    port: null,
    localKey: "SN-2",
    portable: false,
    active: false,
  };

  async function addFromDiscovery(device: DiscoveredPrinter) {
    history.replaceState(null, "", "/printers/view/printers");
    const api = stubApi({
      listPrinters: vi.fn().mockResolvedValue([printer, switchedOff]),
      listDiscoveredPrinters: vi.fn().mockResolvedValue([device]),
    });
    const { el } = await mountWidget<PrintersScreen>("dashboard-printers-screen", { api });
    await vi.waitFor(() => expect(q(el, "[data-test=open-add-printer]")).not.toBeNull());
    q(el, "[data-test=open-add-printer]")!.click();
    await vi.waitFor(() =>
      expect(q(el, `[data-test="register-a1:${device.localKey}"]`)).not.toBeNull(),
    );
    q(el, `[data-test="register-a1:${device.localKey}"]`)!.click();
    await vi.waitFor(() => expect(q(el, "[data-test=confirm-add-printer]")).not.toBeNull());
    q(el, "[data-test=confirm-add-printer]")!.click();
    await vi.waitFor(() => expect(q(el, "[data-test=calibration-step-1]")).not.toBeNull());
    await el.updateComplete;
    return { el, api };
  }

  it("a freshly added printer's Save stays ready while its save is in flight, even with the change undone", async () => {
    const { el, api } = await addFromDiscovery(unregistered);
    const save = pending();
    vi.mocked(api.updatePrinter).mockReturnValueOnce(save.answer);
    await go(el, "calibration-next");
    await toggle(el, "printer-portable", true);
    await press(el, "save-printer-p5");
    expect(api.updatePrinter).toHaveBeenLastCalledWith("p5", { portable: true });
    // Back to the stored settings: unchanged from what the wizard opened on, but still an add.
    await toggle(el, "printer-portable", false);
    expect(await state(el, "save-printer-p5")).toMatchObject({
      variant: "primary",
      disabled: false,
    });
    expect(action(el, "save-printer-p5").loading).toBe(true);
    save.finish();
    await vi.waitFor(() => expect(action(el, "save-printer-p5").loading).toBe(false));
    expect(q(el, "[data-test=edit-printer-modal]")).not.toBeNull();
    expect(await state(el, "save-printer-p5")).toEqual(ready);
  });

  it("a freshly added printer's wizard that a newer change keeps open turns quiet when that change is undone", async () => {
    const { el, api } = await addFromDiscovery(unregistered);
    const save = pending();
    vi.mocked(api.updatePrinter).mockReturnValueOnce(save.answer);
    await go(el, "calibration-next");
    await toggle(el, "printer-portable", true);
    await press(el, "save-printer-p5");
    expect(api.updatePrinter).toHaveBeenLastCalledWith("p5", { portable: true });
    await go(el, "calibration-back");
    await choose(el, "printer-resolution", "203dpi");
    await go(el, "calibration-next");
    save.finish();
    await vi.waitFor(async () => expect(await state(el, "save-printer-p5")).toEqual(ready));
    expect(q(el, "[data-test=edit-printer-modal]")).not.toBeNull();
    await go(el, "calibration-back");
    await choose(el, "printer-resolution", "180dpi");
    await go(el, "calibration-next");
    expect(await state(el, "save-printer-p5")).toEqual(quiet);
  });

  it("a freshly added printer's wizard opens with Save ready, and an untouched press closes it sending nothing", async () => {
    const { el, api } = await addFromDiscovery(unregistered);
    expect(api.createPrinter).toHaveBeenCalledOnce();
    expect(calibrationValue(el, "paper-width")).toBe("80mm");
    await go(el, "calibration-next");
    expect(await state(el, "save-printer-p5")).toEqual(ready);
    await press(el, "save-printer-p5");
    await vi.waitFor(() => expect(q(el, "[data-test=edit-printer-modal]")).toBeNull());
    await settle();
    expect(api.updatePrinter).not.toHaveBeenCalled();
  });

  it("a printer's calibration wizard, opened after an added printer's wizard was closed unsaved, opens with Save quiet", async () => {
    const { el } = await addFromDiscovery(unregistered);
    const closed = new Promise((resolve) =>
      q(el, "[data-test=edit-printer-modal]")!.addEventListener("wt-close", resolve, {
        once: true,
      }),
    );
    q(el, "[data-test=cancel-edit-printer]")!.click();
    await closed;
    await vi.waitFor(() => expect(q(el, "[data-test=edit-printer-modal]")).toBeNull());
    q(el, 'tr[data-row-key="receipt:p1"] .row-activate')!.click();
    await vi.waitFor(() => expect(q(el, "[data-test=printer-section-calibration]")).not.toBeNull());
    q(el, "[data-test=calibrate-printer-details]")!.click();
    await vi.waitFor(() => expect(q(el, "[data-test=calibration-step-1]")).not.toBeNull());
    await go(el, "calibration-next");
    expect(await state(el, "save-printer-p1")).toEqual(quiet);
  });
});

const bluetoothDevice: DiscoveredPrinter = {
  agentId: "a1",
  agentName: "Kitchen agent",
  transport: "bluetooth",
  localKey: "00:11:22:33:44:55",
  name: "Bar printer",
  printerLike: true,
  seenNow: true,
  alreadyRegistered: false,
  printerId: null,
  lastSeenAt: "2023-11-14T22:13:20.000Z",
};
const pairCommand = {
  id: "pair-1",
  kind: "pair" as const,
  address: "00:11:22:33:44:55",
  state: "pending" as const,
  expiresInMs: 120_000,
};

async function openAddPrinter(devices: DiscoveredPrinter[], api: DashboardApi) {
  history.replaceState(null, "", "/printers/view/printers");
  vi.mocked(api.listDiscoveredPrinters).mockResolvedValue(devices);
  const { el } = await mountWidget<PrintersScreen>("dashboard-printers-screen", { api });
  await vi.waitFor(() => expect(q(el, "[data-test=open-add-printer]")).not.toBeNull());
  q(el, "[data-test=open-add-printer]")!.click();
  await el.updateComplete;
  return el;
}

describe("the name dialog's Add, which opening it already asks for", () => {
  const unregistered: DiscoveredPrinter = {
    agentId: "a1",
    agentName: "Kitchen agent",
    transport: "usb",
    localKey: "SN-1",
    make: "Epson",
    model: "TM-T20",
    name: "EPSON TM-T20",
    seenNow: true,
    alreadyRegistered: false,
    printerId: null,
    lastSeenAt: "2023-11-14T22:13:20.000Z",
  };
  const switchedOff: Printer = {
    ...printer,
    id: "p3",
    name: "Bar USB",
    transport: "usb",
    host: null,
    port: null,
    localKey: "SN-2",
    active: false,
  };

  async function openName(device: DiscoveredPrinter) {
    const api = stubApi({ listPrinters: vi.fn().mockResolvedValue([printer, switchedOff]) });
    const el = await openAddPrinter([device], api);
    await vi.waitFor(() =>
      expect(q(el, `[data-test="register-a1:${device.localKey}"]`)).not.toBeNull(),
    );
    q(el, `[data-test="register-a1:${device.localKey}"]`)!.click();
    await vi.waitFor(() => expect(q(el, "[data-test=confirm-add-printer]")).not.toBeNull());
    return { el, api };
  }

  it("opens on the reported name with Add ready, stays ready with the name typed back, and a press adds the printer", async () => {
    const { el, api } = await openName(unregistered);
    const field = `[data-test=discovered-name-${unregistered.localKey}]`;
    expect(q<HTMLElementTagNameMap["wt-input"]>(el, field)!.value).toBe("EPSON TM-T20");
    expect(await state(el, "confirm-add-printer")).toEqual(ready);
    await typeInto(el, field, "Bar");
    expect(await state(el, "confirm-add-printer")).toEqual(ready);
    await typeInto(el, field, "EPSON TM-T20");
    expect(await state(el, "confirm-add-printer")).toEqual(ready);
    await press(el, "confirm-add-printer");
    await vi.waitFor(() => expect(api.createPrinter).toHaveBeenCalledOnce());
    expect(vi.mocked(api.createPrinter).mock.calls[0]![0]).toMatchObject({ name: "EPSON TM-T20" });
  });

  it("pressing Add with an empty name blocks it and sends nothing", async () => {
    const { el, api } = await openName(unregistered);
    const field = "[data-test=discovered-name-SN-1]";
    await typeInto(el, field, "");
    expect(await state(el, "confirm-add-printer")).toEqual(ready);
    await press(el, "confirm-add-printer");
    expect(await state(el, "confirm-add-printer")).toEqual(blocked);
    expect(q<HTMLElementTagNameMap["wt-input"]>(el, field)!.error).toBe(EMPTY_REQUIRED);
    await press(el, "confirm-add-printer");
    await settle();
    expect(api.createPrinter).not.toHaveBeenCalled();
  });
});

describe("the Bluetooth Pair dialog's Pair", () => {
  async function openPair(api: DashboardApi = stubApi()) {
    vi.mocked(api).pairBluetooth = vi.fn().mockResolvedValue({ command: pairCommand });
    const el = await openAddPrinter([bluetoothDevice], api);
    await vi.waitFor(() => expect(q(el, '[data-test="pair-a1:00:11:22:33:44:55"]')).not.toBeNull());
    q(el, '[data-test="pair-a1:00:11:22:33:44:55"]')!.click();
    await vi.waitFor(() => expect(q(el, "[data-test=confirm-pair]")).not.toBeNull());
    return { el, api };
  }

  it("marks and focuses a missing PIN on the first press and sends nothing", async () => {
    const { el, api } = await openPair();
    const pin = q<HTMLElementTagNameMap["wt-input"]>(el, "[data-test=bluetooth-pin]")!;
    expect(pin.value).toBe("");
    expect(await state(el, "confirm-pair")).toEqual(ready);
    noComplaint(el);
    await press(el, "confirm-pair");
    await settle();
    expect(api.pairBluetooth).not.toHaveBeenCalled();
    expect(q(el, "[data-test=pair-printer-modal]")).not.toBeNull();
    expect(pin.error).toBe(EMPTY_REQUIRED);
    expect(pin.shadowRoot!.activeElement).toBe(pin.shadowRoot!.querySelector("input"));
    expect(await state(el, "confirm-pair")).toEqual(blocked);
    await typeInto(el, "[data-test=bluetooth-pin]", "8472");
    expect(await state(el, "confirm-pair")).toEqual(ready);
    noComplaint(el);
    await typeInto(el, "[data-test=bluetooth-pin]", "");
    expect(await state(el, "confirm-pair")).toEqual(blocked);
  });

  it("a press that reaches an untouched Pair's handler marks the PIN without pairing", async () => {
    const { el, api } = await openPair();
    action(el, "confirm-pair").click();
    await el.updateComplete;
    await settle();
    expect(api.pairBluetooth).not.toHaveBeenCalled();
    expect(q<HTMLElementTagNameMap["wt-input"]>(el, "[data-test=bluetooth-pin]")!.error).toBe(
      EMPTY_REQUIRED,
    );
  });

  it("a PIN its own check refuses keeps Pair drawn as a change but unpressable once tried", async () => {
    const { el, api } = await openPair();
    await typeInto(el, "[data-test=bluetooth-pin]", "12 34");
    expect(await state(el, "confirm-pair")).toEqual(ready);
    await press(el, "confirm-pair");
    expect(await state(el, "confirm-pair")).toEqual(blocked);
    expect(api.pairBluetooth).not.toHaveBeenCalled();
  });

  it("a press after typing a PIN pairs and closes the dialog", async () => {
    const { el, api } = await openPair();
    await typeInto(el, "[data-test=bluetooth-pin]", "8472");
    await press(el, "confirm-pair");
    await vi.waitFor(() => expect(q(el, "[data-test=pair-printer-modal]")).toBeNull());
    expect(api.pairBluetooth).toHaveBeenCalledExactlyOnceWith("a1", "00:11:22:33:44:55", "8472");
  });

  it("an edit made while the pairing is in flight keeps the dialog open, measured from what was sent", async () => {
    let finish!: () => void;
    const api = stubApi();
    const { el } = await openPair(api);
    vi.mocked(api.pairBluetooth).mockReturnValueOnce(
      new Promise((resolve) => {
        finish = () => resolve({ command: pairCommand });
      }),
    );
    await typeInto(el, "[data-test=bluetooth-pin]", "8472");
    await press(el, "confirm-pair");
    await vi.waitFor(() => expect(typeof finish).toBe("function"));
    // The field is locked while the pairing runs, so the edit arrives as the field reports one.
    q(el, "[data-test=bluetooth-pin]")!.dispatchEvent(
      new CustomEvent("wt-change", { detail: { value: "84720" }, bubbles: true }),
    );
    finish();
    await vi.waitFor(async () => expect(await state(el, "confirm-pair")).toEqual(ready));
    expect(q(el, "[data-test=pair-printer-modal]")).not.toBeNull();
    await typeInto(el, "[data-test=bluetooth-pin]", "8472");
    expect(await state(el, "confirm-pair")).toEqual(quiet);
  });
});

class SharedLeaveFixture extends LitElement {
  readonly leave = new LeaveController(this);
  override render() {
    return html`<slot></slot>${this.leave.render({
        heading: t("unsaved.heading"),
        message: t("unsaved.message"),
        keepLabel: t("unsaved.keep"),
        discardLabel: t("unsaved.discard"),
      })}`;
  }
}
customElements.define("printers-save-state-leave-fixture", SharedLeaveFixture);

describe("under the dashboard's leave coordinator", () => {
  async function mountShared() {
    const { el: app } = await mountWidget<SharedLeaveFixture>(
      "printers-save-state-leave-fixture",
      {},
    );
    const el = document.createElement("dashboard-printers-screen");
    el.api = stubApi();
    app.append(el);
    await el.updateComplete;
    return el;
  }

  it("the agent editor opens quiet and wakes on an edit", async () => {
    history.replaceState(null, "", "/printers/view/agents");
    const el = await mountShared();
    await vi.waitFor(() => expect(q(el, "[data-test=edit-agent-a1]")).not.toBeNull());
    q(el, "[data-test=edit-agent-a1]")!.click();
    await vi.waitFor(() => expect(q(el, "[data-test=save-agent]")).not.toBeNull());
    expect(await state(el, "save-agent")).toEqual(quiet);
    await typeInto(el, "[data-test=edit-agent-name]", "Kitchen Pi");
    expect(await state(el, "save-agent")).toEqual(ready);
  });

  it("the details form opens quiet and wakes on a name or an address edit", async () => {
    history.replaceState(null, "", "/printers/view/printers/printer/p1");
    const el = await mountShared();
    await vi.waitFor(() => expect(detailsEditButton(el, "edit")).not.toBeNull());
    openDetailsEdit(el);
    await vi.waitFor(() => expect(detailsEditButton(el, "save")).not.toBeNull());
    expect(await state(el, detailsEditTest("save"))).toEqual(quiet);
    await typeInto(el, "[name=printer-detail-name]", "Kitchen 2");
    expect(await state(el, detailsEditTest("save"))).toEqual(ready);

    await typeInto(el, "[name=printer-detail-name]", "Kitchen");
    expect(await state(el, detailsEditTest("save"))).toEqual(quiet);
    await typeInto(el, "[name=printer-detail-port]", "9101");
    expect(await state(el, detailsEditTest("save"))).toEqual(ready);
  });

  it("the calibration wizard opens quiet and wakes on a change", async () => {
    history.replaceState(null, "", "/printers/view/printers/printer/p1");
    const el = await mountShared();
    await vi.waitFor(() => expect(q(el, "[data-test=calibrate-printer-details]")).not.toBeNull());
    q(el, "[data-test=calibrate-printer-details]")!.click();
    await vi.waitFor(() => expect(q(el, "[data-test=calibration-step-1]")).not.toBeNull());
    await go(el, "calibration-next");
    expect(await state(el, "save-printer-p1")).toEqual(quiet);
    await toggle(el, "printer-portable", true);
    expect(await state(el, "save-printer-p1")).toEqual(ready);
  });

  it("Pair stays ready before a press even after clearing the PIN, and Add opens ready", async () => {
    history.replaceState(null, "", "/printers/view/printers");
    const { el: app } = await mountWidget<SharedLeaveFixture>(
      "printers-save-state-leave-fixture",
      {},
    );
    const el = document.createElement("dashboard-printers-screen");
    const unregistered: DiscoveredPrinter = {
      ...bluetoothDevice,
      transport: "usb",
      localKey: "SN-1",
      name: "EPSON TM-T20",
      printerLike: undefined,
    };
    el.api = stubApi({
      listDiscoveredPrinters: vi.fn().mockResolvedValue([bluetoothDevice, unregistered]),
      pairBluetooth: vi.fn().mockResolvedValue({ command: pairCommand }),
    });
    app.append(el);
    await vi.waitFor(() => expect(q(el, "[data-test=open-add-printer]")).not.toBeNull());
    q(el, "[data-test=open-add-printer]")!.click();
    await vi.waitFor(() => expect(q(el, '[data-test="pair-a1:00:11:22:33:44:55"]')).not.toBeNull());
    q(el, '[data-test="pair-a1:00:11:22:33:44:55"]')!.click();
    await vi.waitFor(() => expect(q(el, "[data-test=confirm-pair]")).not.toBeNull());
    expect(await state(el, "confirm-pair")).toEqual(ready);
    await typeInto(el, "[data-test=bluetooth-pin]", "8472");
    expect(await state(el, "confirm-pair")).toEqual(ready);
    await typeInto(el, "[data-test=bluetooth-pin]", "");
    expect(await state(el, "confirm-pair")).toEqual(ready);
    const closed = new Promise((resolve) =>
      q(el, "[data-test=pair-printer-modal]")!.addEventListener("wt-close", resolve, {
        once: true,
      }),
    );
    q(el, "[data-test=cancel-pair]")!.click();
    await closed;
    await vi.waitFor(() => expect(q(el, "[data-test=pair-printer-modal]")).toBeNull());

    q(el, "[data-test='register-a1:SN-1']")!.click();
    await vi.waitFor(() => expect(q(el, "[data-test=confirm-add-printer]")).not.toBeNull());
    expect(await state(el, "confirm-add-printer")).toEqual(ready);
  });
});

describe("the printer delete dialog's Delete", () => {
  const impact = {
    target: { id: "p1", name: "Kitchen" },
    refusals: [],
    ends: [{ key: "print_jobs", count: 2, targets: [] }],
    removes: [],
  };

  it("is quiet and unpressable while the impact loads, danger once read, busy while sent, and pressable again after a refusal", async () => {
    let answerRead!: (value: typeof impact) => void;
    let refuse!: (error: unknown) => void;
    const api = stubApi({
      getPrinterDeleteImpact: vi.fn(
        () => new Promise<typeof impact>((resolve) => (answerRead = resolve)),
      ),
      deletePrinter: vi.fn(() => new Promise((_, reject) => (refuse = reject))),
    } as Partial<DashboardApi>);
    const { el } = await mountWidget<PrintersScreen>("dashboard-printers-screen", { api });
    await vi.waitFor(() => expect(q(el, "[data-test=delete-printer-p1]")).not.toBeNull());
    q(el, "[data-test=delete-printer-p1]")!.click();
    await vi.waitFor(() => expect(q(el, "[data-test=delete-confirm]")).not.toBeNull());
    await settle();
    expect(await state(el, "delete-confirm")).toEqual(quiet);

    answerRead(impact);
    await settle();
    expect(await state(el, "delete-confirm")).toEqual({
      variant: "danger",
      disabled: false,
      innerDisabled: false,
    });

    await press(el, "delete-confirm");
    await settle();
    expect(await state(el, "delete-confirm")).toEqual({
      variant: "danger",
      disabled: true,
      innerDisabled: true,
    });
    expect(action(el, "delete-confirm").loading).toBe(true);

    refuse({ code: "connection.failed" });
    await settle();
    expect(await state(el, "delete-confirm")).toEqual({
      variant: "danger",
      disabled: false,
      innerDisabled: false,
    });
    expect(api.deletePrinter).toHaveBeenCalledExactlyOnceWith("p1");
  });
});
