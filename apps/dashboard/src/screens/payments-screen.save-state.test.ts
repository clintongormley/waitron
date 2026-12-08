import { LitElement, html } from "lit";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { page, userEvent } from "vitest/browser";
import { LeaveController } from "@waitron/ui";
import { LiveData } from "@waitron/dashboard-kit";
import { chooseOption, formMessageOf } from "@waitron/ui/src/test-helpers.js";
import { cleanupWidgets, expectHintUnderLabel, mountWidget } from "../widgets/test-helpers.js";
import { setLocale, t } from "../i18n/t.js";
import type { DashboardApi } from "../api/client.js";
import type {
  AvailableReader,
  BillRecoveryOutcome,
  PaymentProviderRow,
  ReaderRow,
  ReaderStatusView,
} from "../api/payments-api.js";
import "./payments-screen.js";
import type { PaymentsScreen } from "./payments-screen.js";

beforeEach(() => setLocale("en"));
afterEach(cleanupWidgets);
afterEach(() => vi.restoreAllMocks());

const providers: PaymentProviderRow[] = [{ providerId: "acme", state: "connected" }];
const readers: ReaderRow[] = [
  {
    id: "r-1",
    provider: "acme",
    name: "Front counter",
    active: true,
    canEnable: true,
    printsOwnSlipAutomatically: false,
    profiles: [],
    usedBy: [{ name: "Front till", fromProfile: false }],
  },
];
const available: AvailableReader[] = [
  { providerRef: "v-1", name: "My Reader", model: "solo", serial: "123", status: "available" },
  { providerRef: "v-2", name: "Terrace", model: "solo", serial: "456", status: "disabled" },
];
const PAYMENT = {
  billPaymentId: "bp-1",
  workingOrderId: "wo-1",
  orderNumber: 12,
  label: "Terrace 3",
  source: "device",
  deviceId: "device-1",
  deviceName: "Bar till",
  method: "card",
  applied: "12.50",
  tip: "1.00",
  startedAt: "2026-09-26T10:05:00.000Z",
  provider: "acme",
  providerState: "failed",
};

function stubApi(overrides: Partial<DashboardApi> = {}): DashboardApi {
  return {
    listPaymentProviders: vi.fn().mockResolvedValue(providers),
    listReaders: vi.fn().mockResolvedValue(readers),
    listReaderHolders: vi.fn().mockResolvedValue([]),
    readerStatus: vi.fn().mockResolvedValue({ online: true } as ReaderStatusView),
    saveReader: vi.fn().mockResolvedValue(undefined),
    availableReaders: vi.fn().mockResolvedValue(available),
    adoptReader: vi.fn().mockResolvedValue({ id: "r-2", status: "paired" }),
    listStuckBillPayments: vi.fn().mockResolvedValue([PAYMENT]),
    listStuckTenderRefunds: vi.fn().mockResolvedValue([]),
    listStuckBillRefunds: vi.fn().mockResolvedValue([]),
    listAbandonedRefunds: vi.fn().mockResolvedValue([]),
    listHeldPayments: vi.fn().mockResolvedValue([]),
    attestStuckBillPayment: vi.fn().mockResolvedValue({ outcome: "received" }),
    ...overrides,
  } as unknown as DashboardApi;
}

/** Table cells and row menus live in shadow roots below the screen's own. */
function deepQuery<T extends HTMLElement>(root: ShadowRoot, selector: string): T | null {
  const found = root.querySelector<T>(selector);
  if (found) return found;
  for (const node of root.querySelectorAll<HTMLElement>("*")) {
    const nested = node.shadowRoot ? deepQuery<T>(node.shadowRoot, selector) : null;
    if (nested) return nested;
  }
  return null;
}
const q = <T extends HTMLElement = HTMLElement>(el: PaymentsScreen, selector: string) =>
  deepQuery<T>(el.shadowRoot!, selector);
const action = (el: PaymentsScreen, test: string) =>
  q<HTMLElementTagNameMap["wt-button"]>(el, `[data-test=${test}]`)!;

async function state(el: PaymentsScreen, test: string) {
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
const savable = { variant: "secondary", disabled: false, innerDisabled: false };

const frame = () => new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));
const settle = async (el: PaymentsScreen) => {
  await new Promise((resolve) => setTimeout(resolve, 0));
  await el.updateComplete;
};

/** A real pointer press on the inner button, once the opening dialog has stopped moving it; `force`
 * presses a disabled one too. */
async function press(el: PaymentsScreen, test: string) {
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

async function type(el: PaymentsScreen, test: string, value: string) {
  const field = q<HTMLElementTagNameMap["wt-input"]>(el, `[data-test=${test}]`)!;
  await field.updateComplete;
  await userEvent.fill(page.elementLocator(field.shadowRoot!.querySelector("input")!), value);
  await el.updateComplete;
}

/** The field is locked while a request runs, so an edit then arrives as the field reports one. */
function reported(el: PaymentsScreen, test: string, value: string) {
  q(el, `[data-test=${test}]`)!.dispatchEvent(
    new CustomEvent("wt-change", { detail: { value }, bubbles: true }),
  );
}

/** Nothing a press of an untouched action could have shown: no field error and no bottom message. */
async function noComplaint(el: PaymentsScreen, dialog: string) {
  for (const field of el.shadowRoot!.querySelectorAll<HTMLElement & { error?: string }>(
    `[data-test=${dialog}] wt-input, [data-test=${dialog}] wt-combobox`,
  ))
    expect(field.error ?? "").toBe("");
  const actions = q<HTMLElementTagNameMap["wt-form-actions"]>(
    el,
    `[data-test=${dialog}] wt-form-actions`,
  )!;
  expect((await formMessageOf(actions))?.textContent?.trim() ?? "").toBe("");
}

async function mount(
  api: DashboardApi = stubApi(),
  surface: PaymentsScreen["surface"] = "readers",
  props: Partial<PaymentsScreen> = {},
) {
  const { el } = await mountWidget<PaymentsScreen>("dashboard-payments-screen", {
    api,
    surface,
    request: vi.fn() as unknown as PaymentsScreen["request"],
    panels: [],
    ...props,
  });
  await vi.waitFor(() =>
    expect(
      q(el, surface === "checks" ? "[data-test=bill-recovery]" : "[data-test=edit-r-1]"),
    ).not.toBeNull(),
  );
  return { el, api };
}

async function openReader(el: PaymentsScreen) {
  q(el, "[data-test=edit-r-1]")!.click();
  await vi.waitFor(() => expect(q(el, "[data-test=reader-editor]")).not.toBeNull());
  await settle(el);
}

async function openRename(api: DashboardApi = stubApi(), props: Partial<PaymentsScreen> = {}) {
  const mounted = await mount(api, "readers", props);
  await openReader(mounted.el);
  return mounted;
}

async function openAttest(api: DashboardApi = stubApi(), el?: PaymentsScreen) {
  const screen = el ?? (await mount(api, "checks")).el;
  await vi.waitFor(() => expect(q(screen, "[data-test=attest-bill-payment-bp-1]")).not.toBeNull());
  q(screen, "[data-test=attest-bill-payment-bp-1]")!.click();
  await vi.waitFor(() => expect(q(screen, "[data-test=confirm-bill-attest]")).not.toBeNull());
  await settle(screen);
  return { el: screen, api };
}

const value = (el: PaymentsScreen, test: string) =>
  q<HTMLElement & { value: string }>(el, `[data-test=${test}]`)!.value;

describe("the Edit reader dialog's content", () => {
  const usedReader = (overrides: Partial<ReaderRow>): ReaderRow[] => [
    { ...readers[0]!, ...overrides },
  ];
  const text = (node: Element | null) => node?.textContent?.replace(/\s+/g, " ").trim();

  it("names the reader in its heading and explains the slip switch", async () => {
    const { el } = await openRename();
    const dialog = q<HTMLElementTagNameMap["wt-dialog"]>(el, "[data-test=reader-editor]")!;
    expect(dialog.heading).toBe("Edit Front counter");
    const toggle = q<HTMLElementTagNameMap["wt-switch"]>(el, "[data-test=reader-own-slip]")!;
    expect(toggle.label).toBe("Prints its own slip");
    const hint = "The reader prints the card slip itself, so the till doesn't print one.";
    expect(toggle.description).toBe(hint);
    const shown = q(el, "[data-test=reader-own-slip-hint]")!;
    expect(text(shown)).toBe(hint);
    expect(shown.checkVisibility()).toBe(true);
    const bodySize = parseFloat(getComputedStyle(q(el, "[data-test=reader-used-by]")!).fontSize);
    expect(parseFloat(getComputedStyle(shown).fontSize)).toBeLessThan(bodySize);
  });

  it("draws the slip hint under the switch's label, smaller and muted", async () => {
    const { el } = await openRename();
    expectHintUnderLabel(
      q(el, "[data-test=reader-own-slip-hint]")!.parentElement!,
      "The reader prints the card slip itself, so the till doesn't print one.",
    );
  });

  it("lists the devices that chose it and the device profiles that hold it, the kind muted", async () => {
    const listReaders = vi.fn().mockResolvedValue(
      usedReader({
        usedBy: [
          { name: "Front till", fromProfile: false },
          { name: "Waiter 1", fromProfile: true },
          { name: "Bar till", fromProfile: false },
        ],
        profiles: ["Waiter", "Deli till"],
      }),
    );
    const { el } = await openRename(stubApi({ listReaders }));
    const devices = q(el, "[data-test=reader-used-by-devices]");
    const profiles = q(el, "[data-test=reader-used-by-profiles]");
    expect(text(devices)).toBe("Front till and Bar till · chosen on the device");
    expect(text(profiles)).toBe("Waiter and Deli till · device profiles");
    for (const line of [devices!, profiles!]) {
      const kind = line.querySelector(".muted")!;
      expect(text(kind)).toMatch(/^· /);
      expect(getComputedStyle(kind).color).not.toBe(getComputedStyle(line).color);
    }
    expect(q(el, "[data-test=reader-used-by-none]")).toBeNull();
  });

  it("uses Valencian for the card slip switch in Edit", async () => {
    setLocale("ca-ES-valencia");
    const { el } = await openRename(stubApi());
    const field = q(el, "wt-switch[name=prints-own-slip-automatically]");
    expect(field).toHaveProperty("label", "Imprimix el seu justificant");
    expect(field).toHaveProperty(
      "description",
      "El lector imprimix el justificant de la targeta i el punt de venda no l’imprimix.",
    );
  });

  it("joins the names in the screen's language", async () => {
    setLocale("es");
    const listReaders = vi
      .fn()
      .mockResolvedValue(usedReader({ usedBy: [], profiles: ["Waiter", "Deli till"] }));
    const { el } = await openRename(stubApi({ listReaders }));
    const dialog = q<HTMLElementTagNameMap["wt-dialog"]>(el, "[data-test=reader-editor]")!;
    expect(dialog.heading).toBe("Editar Front counter");
    expect(text(q(el, "[data-test=reader-used-by-profiles]"))).toBe(
      `Waiter y Deli till · ${t("payments.reader_used_by_profiles")}`,
    );
    expect(q(el, "[data-test=reader-used-by-devices]")).toBeNull();
  });

  it("says None, muted, when no device chose it and no device profile holds it", async () => {
    const listReaders = vi
      .fn()
      .mockResolvedValue(
        usedReader({ usedBy: [{ name: "Waiter 1", fromProfile: true }], profiles: [] }),
      );
    const { el } = await openRename(stubApi({ listReaders }));
    const none = q(el, "[data-test=reader-used-by-none]")!;
    expect(text(none)).toBe("None");
    expect(getComputedStyle(none).color).not.toBe(
      getComputedStyle(q(el, "[data-test=reader-used-by]")!).color,
    );
    expect(q(el, "[data-test=reader-used-by-devices]")).toBeNull();
    expect(q(el, "[data-test=reader-used-by-profiles]")).toBeNull();
  });

  it("links to Device profiles at an address a new tab can open", async () => {
    const { el } = await openRename(stubApi(), { canChangeProfiles: true });
    const link = q<HTMLElementTagNameMap["wt-button"]>(el, "[data-test=reader-device-profiles]")!;
    expect(text(link)).toBe("Change in Device profiles");
    expect(link.variant).toBe("link");
    await link.updateComplete;
    expect(link.shadowRoot!.querySelector("a")!.getAttribute("href")).toBe("/device-profiles");
  });

  it("leaves the link out for a person who cannot change device profiles, still listing who uses it", async () => {
    const listReaders = vi.fn().mockResolvedValue(usedReader({ profiles: ["Waiter"] }));
    const { el } = await openRename(stubApi({ listReaders }));
    expect(q(el, "[data-test=reader-device-profiles]")).toBeNull();
    expect(text(q(el, "[data-test=reader-used-by-devices]"))).toBe(
      "Front till · chosen on the device",
    );
    expect(text(q(el, "[data-test=reader-used-by-profiles]"))).toBe("Waiter · device profiles");
  });

  it("shows a device profile change while open, keeping the name typed before it", async () => {
    const listReaders = vi
      .fn()
      .mockResolvedValueOnce(usedReader({ profiles: [] }))
      .mockResolvedValue(usedReader({ profiles: ["Waiter"] }));
    const api = Object.assign(stubApi({ listReaders }), { liveData: new LiveData() });
    const { el } = await openRename(api);
    expect(q(el, "[data-test=reader-used-by-profiles]")).toBeNull();
    await type(el, "edit-reader-name", "Back counter");
    api.liveData.invalidate([{ type: "device_profiles", id: "dp-waiter" }]);
    await vi.waitFor(() =>
      expect(text(q(el, "[data-test=reader-used-by-profiles]"))).toBe("Waiter · device profiles"),
    );
    expect(value(el, "edit-reader-name")).toBe("Back counter");
    expect(await state(el, "save-reader")).toEqual(ready);
  });
});

describe("the Rename reader dialog's Save", () => {
  it("a later slip-setting change remains dirty after the captured save succeeds", async () => {
    let finish!: () => void;
    const saveReader = vi.fn(
      () =>
        new Promise<void>((resolve) => {
          finish = resolve;
        }),
    );
    const { el } = await openRename(stubApi({ saveReader }));
    const toggle = q<HTMLElementTagNameMap["wt-switch"]>(el, "[data-test=reader-own-slip]")!;
    await toggle.updateComplete;
    await userEvent.click(toggle.shadowRoot!.querySelector("label")!);
    await press(el, "save-reader");
    await vi.waitFor(() =>
      expect(saveReader).toHaveBeenCalledExactlyOnceWith("r-1", {
        name: "Front counter",
        printsOwnSlipAutomatically: true,
      }),
    );
    toggle.dispatchEvent(new CustomEvent("wt-change", { detail: { checked: false } }));
    finish();
    await vi.waitFor(async () => expect(await state(el, "save-reader")).toEqual(ready));
    expect(q(el, "[data-test=reader-editor]")).not.toBeNull();
    await el.updateComplete;
    await toggle.updateComplete;
    expect(toggle.shadowRoot!.querySelector("input")!.checked).toBe(false);
    await userEvent.click(toggle.shadowRoot!.querySelector("label")!);
    expect(await state(el, "save-reader")).toEqual(quiet);
  });

  it("a keyboard change to the reader's own-slip setting wakes Save and persists both fields", async () => {
    const saveReader = vi.fn().mockResolvedValue(undefined);
    const { el } = await openRename(stubApi({ saveReader }));
    const control = q<HTMLElementTagNameMap["wt-switch"]>(el, "[data-test=reader-own-slip]");
    expect(control).not.toBeNull();
    await control!.updateComplete;
    const input = control!.shadowRoot!.querySelector("input")!;
    expect(input.checked).toBe(false);
    expect(await state(el, "save-reader")).toEqual(quiet);
    input.focus();
    await userEvent.keyboard(" ");
    expect(input.checked).toBe(true);
    expect(await state(el, "save-reader")).toEqual(ready);
    await userEvent.keyboard(" ");
    expect(input.checked).toBe(false);
    expect(await state(el, "save-reader")).toEqual(quiet);
    await userEvent.keyboard(" ");
    await press(el, "save-reader");
    await vi.waitFor(() => expect(q(el, "[data-test=reader-editor]")).toBeNull());
    expect(saveReader).toHaveBeenCalledExactlyOnceWith("r-1", {
      name: "Front counter",
      printsOwnSlipAutomatically: true,
    });
  });

  it("opens with the stored name and Save quiet, and a press sends nothing and marks nothing", async () => {
    const { el, api } = await openRename();
    expect(value(el, "edit-reader-name")).toBe("Front counter");
    expect(await state(el, "save-reader")).toEqual(quiet);
    await press(el, "save-reader");
    await settle(el);
    expect(api.saveReader).not.toHaveBeenCalled();
    expect(q(el, "[data-test=reader-editor]")).not.toBeNull();
    await noComplaint(el, "reader-editor");
  });

  it("a press that reaches an untouched Save's handler sends nothing and marks nothing", async () => {
    const { el, api } = await openRename();
    // A host `.click()` reaches the listener even while the inner button is disabled.
    action(el, "save-reader").click();
    await settle(el);
    expect(api.saveReader).not.toHaveBeenCalled();
    await noComplaint(el, "reader-editor");
  });

  it("a name edit wakes Save, and typing it back quiets it, spaces and all", async () => {
    const { el } = await openRename();
    await type(el, "edit-reader-name", "Garden");
    expect(await state(el, "save-reader")).toEqual(ready);
    await type(el, "edit-reader-name", "Front counter");
    expect(await state(el, "save-reader")).toEqual(quiet);
    await type(el, "edit-reader-name", " Front counter ");
    expect(await state(el, "save-reader")).toEqual(quiet);
  });

  it("a press after an edit renames the reader and closes the dialog", async () => {
    const { el, api } = await openRename();
    await type(el, "edit-reader-name", "Garden");
    await press(el, "save-reader");
    await vi.waitFor(() => expect(q(el, "[data-test=reader-editor]")).toBeNull());
    expect(api.saveReader).toHaveBeenCalledExactlyOnceWith("r-1", {
      name: "Garden",
      printsOwnSlipAutomatically: false,
    });
  });

  it("a name emptied by an edit keeps Save drawn as a change but unpressable once tried", async () => {
    const { el, api } = await openRename();
    await type(el, "edit-reader-name", "");
    expect(await state(el, "save-reader")).toEqual(ready);
    await press(el, "save-reader");
    expect(await state(el, "save-reader")).toEqual(blocked);
    expect(api.saveReader).not.toHaveBeenCalled();
  });

  it("an edit made while the save is in flight keeps the dialog open, measured from what was sent", async () => {
    let finish!: () => void;
    const api = stubApi({
      saveReader: vi.fn(
        () =>
          new Promise<void>((resolve) => {
            finish = resolve;
          }),
      ),
    });
    const { el } = await openRename(api);
    await type(el, "edit-reader-name", "Garden");
    await press(el, "save-reader");
    await vi.waitFor(() => expect(typeof finish).toBe("function"));
    reported(el, "edit-reader-name", "Garden 2");
    finish();
    await vi.waitFor(async () => expect(await state(el, "save-reader")).toEqual(ready));
    expect(q(el, "[data-test=reader-editor]")).not.toBeNull();
    await type(el, "edit-reader-name", "Garden");
    expect(await state(el, "save-reader")).toEqual(quiet);
  });

  it("a refused rename keeps Save ready, and typing the stored name back quiets it", async () => {
    const { el, api } = await openRename(
      stubApi({ saveReader: vi.fn().mockRejectedValue({ code: "server.internal" }) }),
    );
    await type(el, "edit-reader-name", "Garden");
    await press(el, "save-reader");
    await vi.waitFor(() => expect(api.saveReader).toHaveBeenCalledTimes(1));
    await settle(el);
    expect(await state(el, "save-reader")).toEqual(ready);
    await type(el, "edit-reader-name", "Front counter");
    expect(await state(el, "save-reader")).toEqual(quiet);
  });

  it("Cancel after an edit closes the dialog with no leave coordinator", async () => {
    const { el, api } = await openRename();
    await type(el, "edit-reader-name", "Garden");
    await press(el, "close-reader-editor");
    await vi.waitFor(() => expect(q(el, "[data-test=reader-editor]")).toBeNull());
    expect(api.saveReader).not.toHaveBeenCalled();
  });

  it("Escape after an edit closes the dialog with no leave coordinator", async () => {
    const { el } = await openRename();
    await type(el, "edit-reader-name", "Garden");
    const closed = new Promise((resolve) =>
      q(el, "[data-test=reader-editor]")!.addEventListener("wt-close", resolve, { once: true }),
    );
    await userEvent.keyboard("{Escape}");
    await closed;
    await vi.waitFor(() => expect(q(el, "[data-test=reader-editor]")).toBeNull());
  });
});

describe("the bill attestation's Record", () => {
  it("opens with every field empty and Record quiet, and a press sends nothing and marks nothing", async () => {
    const { el, api } = await openAttest();
    expect(value(el, "bill-attest-outcome")).toBe("");
    expect(value(el, "bill-attest-note")).toBe("");
    expect(value(el, "bill-attest-pin")).toBe("");
    expect(await state(el, "confirm-bill-attest")).toEqual(quiet);
    await press(el, "confirm-bill-attest");
    await settle(el);
    expect(api.attestStuckBillPayment).not.toHaveBeenCalled();
    expect(q(el, "[data-test=bill-attest-dialog]")).not.toBeNull();
    await noComplaint(el, "bill-attest-dialog");
  });

  it("a press that reaches an untouched Record's handler sends nothing and marks nothing", async () => {
    const { el, api } = await openAttest();
    action(el, "confirm-bill-attest").click();
    await settle(el);
    expect(api.attestStuckBillPayment).not.toHaveBeenCalled();
    await noComplaint(el, "bill-attest-dialog");
  });

  it("an outcome wakes Record", async () => {
    const { el } = await openAttest();
    await chooseOption(q(el, "[data-test=bill-attest-outcome]")!, "received");
    expect(await state(el, "confirm-bill-attest")).toEqual(ready);
  });

  it.each([
    ["the note", "bill-attest-note"],
    ["the PIN", "bill-attest-pin"],
  ])("%s wakes Record, and emptying it quiets it", async (_, test) => {
    const { el } = await openAttest();
    await type(el, test, "1234");
    expect(await state(el, "confirm-bill-attest")).toEqual(ready);
    await type(el, test, "");
    expect(await state(el, "confirm-bill-attest")).toEqual(quiet);
  });

  it("a note of spaces alone is no change", async () => {
    const { el } = await openAttest();
    await type(el, "bill-attest-note", "   ");
    expect(await state(el, "confirm-bill-attest")).toEqual(quiet);
  });

  it("one field filled keeps Record drawn as a change but unpressable once tried", async () => {
    const { el, api } = await openAttest();
    await type(el, "bill-attest-note", "Provider confirmed");
    expect(await state(el, "confirm-bill-attest")).toEqual(ready);
    await press(el, "confirm-bill-attest");
    expect(await state(el, "confirm-bill-attest")).toEqual(blocked);
    expect(api.attestStuckBillPayment).not.toHaveBeenCalled();
    expect(q<HTMLElement & { error: string }>(el, "[data-test=bill-attest-pin]")!.error).toBe(
      t("payments.bill.pin_required"),
    );
  });

  it("a press with every field filled records the outcome and closes the dialog", async () => {
    const { el, api } = await openAttest();
    await chooseOption(q(el, "[data-test=bill-attest-outcome]")!, "received");
    await type(el, "bill-attest-note", "Provider confirmed");
    await type(el, "bill-attest-pin", "1234");
    await press(el, "confirm-bill-attest");
    await vi.waitFor(() => expect(q(el, "[data-test=bill-attest-dialog]")).toBeNull());
    expect(api.attestStuckBillPayment).toHaveBeenCalledExactlyOnceWith("bp-1", {
      outcome: "received",
      note: "Provider confirmed",
      pin: "1234",
    });
  });

  it("an edit made while the attestation is in flight keeps the dialog open, measured from what was sent", async () => {
    let finish!: (answer: BillRecoveryOutcome) => void;
    const api = stubApi({
      attestStuckBillPayment: vi.fn(
        () =>
          new Promise<BillRecoveryOutcome>((resolve) => {
            finish = resolve;
          }),
      ),
    });
    const { el } = await openAttest(api);
    await chooseOption(q(el, "[data-test=bill-attest-outcome]")!, "received");
    await type(el, "bill-attest-note", "Provider confirmed");
    await type(el, "bill-attest-pin", "1234");
    await press(el, "confirm-bill-attest");
    await vi.waitFor(() => expect(typeof finish).toBe("function"));
    reported(el, "bill-attest-note", "Provider confirmed twice");
    finish({ outcome: "received" });
    await vi.waitFor(async () => expect(await state(el, "confirm-bill-attest")).toEqual(ready));
    expect(q(el, "[data-test=bill-attest-dialog]")).not.toBeNull();
    await type(el, "bill-attest-note", "Provider confirmed");
    expect(await state(el, "confirm-bill-attest")).toEqual(quiet);
  });

  it("Cancel after an edit closes the dialog with no leave coordinator", async () => {
    const { el, api } = await openAttest();
    await type(el, "bill-attest-note", "Provider confirmed");
    q(el, "[data-test=bill-attest-dialog] wt-button[slot=cancel]")!.click();
    await vi.waitFor(() => expect(q(el, "[data-test=bill-attest-dialog]")).toBeNull());
    expect(api.attestStuckBillPayment).not.toHaveBeenCalled();
  });

  it("Escape after an edit closes the dialog with no leave coordinator", async () => {
    const { el } = await openAttest();
    await type(el, "bill-attest-note", "Provider confirmed");
    const closed = new Promise((resolve) =>
      q(el, "[data-test=bill-attest-dialog]")!.addEventListener("wt-close", resolve, {
        once: true,
      }),
    );
    await userEvent.keyboard("{Escape}");
    await closed;
    await vi.waitFor(() => expect(q(el, "[data-test=bill-attest-dialog]")).toBeNull());
  });

  it("reopens quiet after an attempt", async () => {
    const { el } = await openAttest();
    await type(el, "bill-attest-note", "Provider confirmed");
    await press(el, "confirm-bill-attest");
    q(el, "[data-test=bill-attest-dialog]")!.dispatchEvent(new CustomEvent("wt-close"));
    await vi.waitFor(() => expect(q(el, "[data-test=bill-attest-dialog]")).toBeNull());
    await openAttest(undefined, el);
    expect(await state(el, "confirm-bill-attest")).toEqual(quiet);
    await noComplaint(el, "bill-attest-dialog");
  });
});

const HELD = {
  paymentId: "h-1",
  paymentRef: "pi_57",
  provider: "acme",
  orderNumber: 57,
  settledAt: "2026-07-01T19:40:00.000Z",
  amount: "10.00",
  providerAmount: "12.50",
};

async function openHeld(
  api: DashboardApi = stubApi({
    listHeldPayments: vi.fn().mockResolvedValue([HELD]),
    recordHeldOutcome: vi.fn().mockResolvedValue({ outcome: "put_on_bill" }),
  }),
) {
  const { el } = await mount(api, "checks");
  await vi.waitFor(() => expect(q(el, "[data-test=record-held-h-1]")).not.toBeNull());
  q(el, "[data-test=record-held-h-1]")!.click();
  await vi.waitFor(() => expect(q(el, "[data-test=confirm-held-outcome]")).not.toBeNull());
  await settle(el);
  return { el, api };
}

describe("the held payment's Record", () => {
  it("opens with every field empty and Record quiet, and a press sends nothing and marks nothing", async () => {
    const { el, api } = await openHeld();
    expect(value(el, "held-outcome-outcome")).toBe("");
    expect(value(el, "held-outcome-note")).toBe("");
    expect(value(el, "held-outcome-pin")).toBe("");
    expect(await state(el, "confirm-held-outcome")).toEqual(quiet);
    await press(el, "confirm-held-outcome");
    await settle(el);
    action(el, "confirm-held-outcome").click();
    await settle(el);
    expect(api.recordHeldOutcome).not.toHaveBeenCalled();
    expect(q(el, "[data-test=held-outcome-dialog]")).not.toBeNull();
    await noComplaint(el, "held-outcome-dialog");
  });

  it("an outcome wakes Record", async () => {
    const { el } = await openHeld();
    await chooseOption(q(el, "[data-test=held-outcome-outcome]")!, "put_on_bill");
    expect(await state(el, "confirm-held-outcome")).toEqual(ready);
  });

  it.each([
    ["the note", "held-outcome-note"],
    ["the PIN", "held-outcome-pin"],
  ])("%s wakes Record, and emptying it quiets it", async (_, test) => {
    const { el } = await openHeld();
    await type(el, test, "1234");
    expect(await state(el, "confirm-held-outcome")).toEqual(ready);
    await type(el, test, "");
    expect(await state(el, "confirm-held-outcome")).toEqual(quiet);
  });

  it("a note of spaces alone is no change", async () => {
    const { el } = await openHeld();
    await type(el, "held-outcome-note", "   ");
    expect(await state(el, "confirm-held-outcome")).toEqual(quiet);
  });

  it("a note alone keeps Record drawn as a change but unpressable once tried", async () => {
    const { el, api } = await openHeld();
    await type(el, "held-outcome-note", "Checked Stripe");
    await press(el, "confirm-held-outcome");
    expect(await state(el, "confirm-held-outcome")).toEqual(blocked);
    expect(api.recordHeldOutcome).not.toHaveBeenCalled();
  });

  it("a press with an outcome and a PIN records it and closes the dialog", async () => {
    const { el, api } = await openHeld();
    await chooseOption(q(el, "[data-test=held-outcome-outcome]")!, "put_on_bill");
    await type(el, "held-outcome-pin", "1234");
    await press(el, "confirm-held-outcome");
    await vi.waitFor(() => expect(q(el, "[data-test=held-outcome-dialog]")).toBeNull());
    expect(api.recordHeldOutcome).toHaveBeenCalledExactlyOnceWith("h-1", {
      outcome: "put_on_bill",
      pin: "1234",
    });
  });

  it("reopens quiet after an attempt", async () => {
    const { el } = await openHeld();
    await type(el, "held-outcome-note", "Checked Stripe");
    await press(el, "confirm-held-outcome");
    q(el, "[data-test=held-outcome-dialog]")!.dispatchEvent(new CustomEvent("wt-close"));
    await vi.waitFor(() => expect(q(el, "[data-test=held-outcome-dialog]")).toBeNull());
    q(el, "[data-test=record-held-h-1]")!.click();
    await vi.waitFor(() => expect(q(el, "[data-test=confirm-held-outcome]")).not.toBeNull());
    await settle(el);
    expect(await state(el, "confirm-held-outcome")).toEqual(quiet);
    await noComplaint(el, "held-outcome-dialog");
  });
});

describe("the Add a reader rows", () => {
  it("open savable: each row holds the provider's name, and Add adopts the reader under it", async () => {
    const { el, api } = await mount();
    q(el, "[data-test=add-reader]")!.click();
    await vi.waitFor(() => expect(q(el, "[data-test=adopt-v-1]")).not.toBeNull());
    await settle(el);
    expect(value(el, "name-v-1")).toBe("My Reader");
    expect(await state(el, "adopt-v-1")).toEqual(ready);
    expect(await state(el, "adopt-v-2")).toEqual(savable);
    await press(el, "adopt-v-1");
    await vi.waitFor(() =>
      expect(api.adoptReader).toHaveBeenCalledExactlyOnceWith({
        providerId: "acme",
        providerRef: "v-1",
        name: "My Reader",
      }),
    );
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
customElements.define("payments-save-state-leave-fixture", SharedLeaveFixture);

async function mountUnderCoordinator(
  surface: PaymentsScreen["surface"] = "readers",
  api: DashboardApi = stubApi(),
) {
  const { el: app } = await mountWidget<SharedLeaveFixture>(
    "payments-save-state-leave-fixture",
    {},
  );
  const el = document.createElement("dashboard-payments-screen");
  el.api = api;
  el.surface = surface;
  el.panels = [];
  app.append(el);
  await vi.waitFor(() =>
    expect(
      q(el, surface === "checks" ? "[data-test=bill-recovery]" : "[data-test=edit-r-1]"),
    ).not.toBeNull(),
  );
  return el;
}

describe("under the dashboard's leave coordinator", () => {
  it("the Rename dialog opens quiet, wakes on an edit and quiets when it is typed back", async () => {
    const el = await mountUnderCoordinator();
    await openReader(el);
    expect(await state(el, "save-reader")).toEqual(quiet);
    await type(el, "edit-reader-name", "Garden");
    expect(await state(el, "save-reader")).toEqual(ready);
    await type(el, "edit-reader-name", "Front counter");
    expect(await state(el, "save-reader")).toEqual(quiet);
  });

  it("once the teal Add's reader is added, the next row not in Waitron yet takes the teal Add", async () => {
    const third: AvailableReader = {
      providerRef: "v-3",
      name: "Garden",
      model: "solo",
      status: "available",
    };
    const el = await mountUnderCoordinator(
      "readers",
      stubApi({ availableReaders: vi.fn().mockResolvedValue([...available, third]) }),
    );
    q(el, "[data-test=add-reader]")!.click();
    await vi.waitFor(() => expect(q(el, "[data-test=adopt-v-3]")).not.toBeNull());
    await settle(el);
    expect(await state(el, "adopt-v-1")).toEqual(ready);
    expect(await state(el, "adopt-v-2")).toEqual(savable);
    expect(await state(el, "adopt-v-3")).toEqual(savable);
    await type(el, "name-v-3", "Patio");
    await press(el, "adopt-v-1");
    await vi.waitFor(() => expect(q(el, "[data-test=adopt-v-1]")).toBeNull());
    expect(q(el, "[data-test=discovery-row-v-1]")!.textContent).toContain(
      t("payments.already_added"),
    );
    expect(await state(el, "adopt-v-2")).toEqual(ready);
    expect(await state(el, "adopt-v-3")).toEqual(savable);
  });

  it("the attestation opens quiet, wakes on an edit and quiets when it is emptied", async () => {
    const el = await mountUnderCoordinator("checks");
    await openAttest(undefined, el);
    expect(await state(el, "confirm-bill-attest")).toEqual(quiet);
    await type(el, "bill-attest-note", "Provider confirmed");
    expect(await state(el, "confirm-bill-attest")).toEqual(ready);
    await type(el, "bill-attest-note", "");
    expect(await state(el, "confirm-bill-attest")).toEqual(quiet);
  });
});
