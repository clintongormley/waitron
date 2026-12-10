import { LitElement, html } from "lit";
import { LiveData } from "@waitron/dashboard-kit";
import { afterEach, expect, it, vi } from "vitest";
import { LeaveController, type WtButton, type WtCombobox } from "@waitron/ui";
import type { DashboardApi } from "../api/client.js";
import type { VenueDefaults } from "../api/venue-api.js";
import {
  cleanupWidgets,
  mountWidget,
  reattachAfterDetachedUpdate,
} from "../widgets/test-helpers.js";
import { setLocale, t } from "../i18n/t.js";
import { codeMessage } from "../i18n/codes.js";
import "./venue-defaults-panel.js";

type Panel = HTMLElementTagNameMap["dashboard-venue-defaults-panel"];
const TAKEAWAY: VenueDefaults = {
  defaultTakeawayVatRate: "10.00",
  takeawayVat: true,
  vatRates: ["0.00", "4.00", "10.00", "21.00"],
};
const text = (node: Element | null | undefined) =>
  (node?.textContent ?? "").replace(/\s+/g, " ").trim();
const q = (el: Panel, selector: string) => el.shadowRoot!.querySelector(selector);
const rows = (el: Panel) =>
  [...el.shadowRoot!.querySelectorAll("section.settings-card dt")].map(
    (label) => `${text(label)}: ${text(label.nextElementSibling)}`,
  );
const flush = async (el: Panel) => {
  await new Promise((resolve) => setTimeout(resolve, 0));
  await el.updateComplete;
};

function rig(stored: VenueDefaults = TAKEAWAY) {
  const liveData = new LiveData();
  const state = { stored: structuredClone(stored) };
  const api = {
    liveData,
    getVenueDefaults: vi.fn(async () => structuredClone(state.stored)),
    putVenueDefaults: vi.fn(async (changes: Partial<VenueDefaults>) => {
      state.stored = { ...state.stored, ...changes };
      return structuredClone(state.stored);
    }),
  };
  return { api: api as typeof api & DashboardApi, liveData, state };
}
async function mount(api: DashboardApi, readOnly = false) {
  const { el } = await mountWidget<Panel>("dashboard-venue-defaults-panel", { api, readOnly });
  await expect.poll(() => q(el, "section.settings-card dl")).toBeTruthy();
  await flush(el);
  return el;
}
class LeaveHost extends LitElement {
  readonly leave = new LeaveController(this);
  api!: DashboardApi;
  override render() {
    return html`<dashboard-venue-defaults-panel .api=${this.api}></dashboard-venue-defaults-panel>
      ${this.leave.render({ heading: t("unsaved.heading"), message: t("unsaved.message"), keepLabel: t("unsaved.keep"), discardLabel: t("unsaved.discard") })}`;
  }
}
customElements.define("venue-defaults-panel-leave-host", LeaveHost);
async function mountWithLeave(api: DashboardApi) {
  const { el: host } = await mountWidget<LeaveHost>("venue-defaults-panel-leave-host", { api });
  const el = host.shadowRoot!.querySelector("dashboard-venue-defaults-panel")!;
  await expect.poll(() => el.shadowRoot && q(el, "section.settings-card dl")).toBeTruthy();
  await flush(el);
  return el;
}
function unload() {
  const event = new Event("beforeunload", { cancelable: true });
  window.dispatchEvent(event);
  return event.defaultPrevented;
}
afterEach(() => {
  cleanupWidgets();
  vi.restoreAllMocks();
  setLocale("es-ES");
});

it("follows a live change to the stored defaults", async () => {
  setLocale("en-GB");
  const r = rig(TAKEAWAY);
  const el = await mount(r.api);
  r.state.stored = { ...r.state.stored, defaultTakeawayVatRate: "0.00" };
  r.liveData.invalidate([{ type: "settings.menu" }]);
  await expect.poll(() => text(q(el, "[data-test=saved-defaultTakeawayVatRate]"))).toBe("0%");
});

it("a draft open when the card turns read-only shows the stored defaults, with no form to save", async () => {
  setLocale("en-GB");
  const { api } = rig();
  const el = await mount(api);
  await edit(el);
  expect(q(el, "form")).not.toBeNull();
  el.readOnly = true;
  await flush(el);
  expect(q(el, "form")).toBeNull();
  expect(q(el, "wt-combobox")).toBeNull();
  expect(q(el, "[data-test=edit]")).toBeNull();
  expect(q(el, "section.settings-card")!.hasAttribute("data-editing")).toBe(false);
  expect(rows(el)).toEqual(["VAT when taken away: 10%"]);
  expect(api.putVenueDefaults).not.toHaveBeenCalled();
});

it("announces the initial read and removes the status when the saved values arrive", async () => {
  setLocale("en-GB");
  const r = rig();
  const pending = deferred<VenueDefaults>();
  r.api.getVenueDefaults.mockReturnValueOnce(pending.promise);
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
  const { el } = await mountWidget<Panel>("dashboard-venue-defaults-panel", { api: r.api });
  try {
    await vi.advanceTimersByTimeAsync(5000);
    expect(text(q(el, '[role="status"]'))).toBe("Still waiting for the box…");
  } finally {
    vi.useRealTimers();
    pending.resolve(TAKEAWAY);
  }
  await expect.poll(() => q(el, "[data-test=saved-defaultTakeawayVatRate]")).not.toBeNull();
  expect(q(el, '[role="status"]')).toBeNull();
});

it("shows a read failure with Retry, and Retry recovers", async () => {
  setLocale("en-GB");
  const r = rig();
  r.api.getVenueDefaults.mockRejectedValueOnce({ code: "server.unavailable" });
  const { el } = await mountWidget<Panel>("dashboard-venue-defaults-panel", { api: r.api });
  await expect.poll(() => q(el, "[data-first-read-failed] [role=alert]")).toBeTruthy();
  expect(q(el, "[data-first-read-failed] [role=alert]")!.getAttribute("role")).toBe("alert");
  expect(q(el, "section.settings-card dl")).toBeNull();
  const retry = q(el, "[data-first-read-retry]") as HTMLElement;
  expect(text(retry)).toBe("Try again");
  retry.click();
  await expect.poll(() => text(q(el, "[data-test=saved-defaultTakeawayVatRate]"))).toBe("10%");
  expect(q(el, "[data-first-read-failed] [role=alert]")).toBeNull();
  expect(q(el, "[data-first-read-retry]")).toBeNull();
});

const combo = (el: Panel, name: string) => q(el, `wt-combobox[name=${name}]`) as WtCombobox | null;
const saveButton = (el: Panel) => q(el, "[data-test=save]") as WtButton;
const bottom = (el: Panel) =>
  (q(el, "wt-form-actions") as (HTMLElement & { error: string }) | null)?.error ?? "";
async function edit(el: Panel) {
  (q(el, "[data-test=edit]") as HTMLElement).click();
  await el.updateComplete;
  await expect.poll(() => combo(el, "defaultTakeawayVatRate")).toBeTruthy();
}
async function pick(el: Panel, name: string, value: string) {
  combo(el, name)!.dispatchEvent(
    new CustomEvent("wt-change", { detail: { value }, bubbles: true, composed: true }),
  );
  await el.updateComplete;
}

it.each([
  ["en-GB", "VAT when taken away: 10%", "New products", "Each new product starts with this rate."],
  ["es", "IVA para llevar: 10 %", "Productos nuevos", "Cada producto nuevo empieza con este tipo."],
  [
    "ca-ES",
    "IVA per emportar: 10 %",
    "Productes nous",
    "Aquest és el tipus inicial de cada producte nou.",
  ],
  [
    "ca-ES-valencia",
    "IVA per a emportar: 10 %",
    "Productes nous",
    "Este és el tipus inicial de cada producte nou.",
  ],
])(
  "shows the takeaway rate new products start at where the region charges takeaway VAT (%s)",
  async (locale, row, heading, note) => {
    setLocale(locale);
    const el = await mount(rig(TAKEAWAY).api);
    expect(rows(el)).toEqual([row]);
    const card = q(el, "section.settings-card")!;
    expect(text(card.querySelector("h2"))).toBe(heading);
    expect(card.textContent).toContain(note);
    expect(card.getAttribute("aria-labelledby")).toBe(card.querySelector("h2")!.id);
    expect(q(el, "[data-test=saved-defaultProductVatClass]")).toBeNull();
    expect(text(q(el, "[data-test=saved-defaultTakeawayVatRate]"))).toBe(row.split(": ")[1]);
  },
);

it("hides Defaults where the region charges no takeaway VAT", async () => {
  const r = rig({ ...TAKEAWAY, takeawayVat: false });
  const { el } = await mountWidget<Panel>("dashboard-venue-defaults-panel", { api: r.api });
  await expect.poll(() => r.api.getVenueDefaults.mock.calls.length).toBe(1);
  await flush(el);
  expect(q(el, "section.settings-card")).toBeNull();
  expect(el.checkVisibility()).toBe(false);
  r.api.getVenueDefaults.mockRejectedValueOnce({ code: "server.unavailable" });
  r.liveData.invalidate([{ type: "settings.menu" }]);
  await expect
    .poll(() => q(el, "[data-first-read-failed] [role=alert]")?.checkVisibility())
    .toBe(true);
  expect(q(el, "[data-first-read-retry]")!.checkVisibility()).toBe(true);
});

it("Edit offers the pickable takeaway rates as percentages, required and without search", async () => {
  setLocale("en-GB");
  const el = await mount(rig({ ...TAKEAWAY, vatRates: ["0.00", "4.00", "7.50", "10.00"] }).api);
  await edit(el);
  const away = combo(el, "defaultTakeawayVatRate")!;
  expect(away.label).toBe("VAT when taken away");
  expect(away.required).toBe(true);
  expect(away.search).toBe("never");
  expect(away.value).toBe("10.00");
  expect(away.options).toEqual([
    { value: "0.00", label: "0%" },
    { value: "4.00", label: "4%" },
    { value: "7.50", label: "7.5%" },
    { value: "10.00", label: "10%" },
  ]);
  expect(saveButton(el).disabled).toBe(true);
});

it("offers a stored takeaway rate outside the pickable rates, so the field shows what is stored", async () => {
  setLocale("en-GB");
  const el = await mount(
    rig({ ...TAKEAWAY, vatRates: ["0.00", "4.00", "10.00"], defaultTakeawayVatRate: "7.50" }).api,
  );
  await edit(el);
  const away = combo(el, "defaultTakeawayVatRate")!;
  expect(away.options).toEqual([
    { value: "0.00", label: "0%" },
    { value: "4.00", label: "4%" },
    { value: "10.00", label: "10%" },
    { value: "7.50", label: "7.5%" },
  ]);
  expect(away.value).toBe("7.50");
  expect(saveButton(el).disabled).toBe(true);
});

it("sends only the changed takeaway rate, and changing it back quiets Save", async () => {
  setLocale("en-GB");
  const r = rig(TAKEAWAY);
  const el = await mount(r.api);
  await edit(el);
  await pick(el, "defaultTakeawayVatRate", "4.00");
  expect(saveButton(el).disabled).toBe(false);
  expect(saveButton(el).variant).toBe("primary");
  await pick(el, "defaultTakeawayVatRate", "10.00");
  expect(saveButton(el).disabled).toBe(true);
  await pick(el, "defaultTakeawayVatRate", "21.00");
  saveButton(el).click();
  await expect.poll(() => q(el, "[data-test=edit]")).toBeTruthy();
  expect(r.api.putVenueDefaults.mock.calls).toEqual([[{ defaultTakeawayVatRate: "21.00" }]]);
  expect(text(q(el, "[data-test=saved-defaultTakeawayVatRate]"))).toBe("21%");
});

it("puts a refused takeaway rate beside its field, and leaves the footer quiet", async () => {
  setLocale("en-GB");
  const r = rig(TAKEAWAY);
  r.api.putVenueDefaults.mockRejectedValueOnce({
    code: "product.invalid",
    params: { field: "defaultTakeawayVatRate" },
  });
  const el = await mount(r.api);
  await edit(el);
  await pick(el, "defaultTakeawayVatRate", "4.00");
  saveButton(el).click();
  await expect.poll(() => combo(el, "defaultTakeawayVatRate")!.error).not.toBe("");
  expect(combo(el, "defaultTakeawayVatRate")!.error).toBe(
    "Choose the VAT when taken away for new products.",
  );
  expect(bottom(el)).toBe("");
  expect(combo(el, "defaultTakeawayVatRate")!.value).toBe("4.00");
});

it("Save does nothing while the draft is unchanged", async () => {
  setLocale("en-GB");
  const r = rig();
  const el = await mount(r.api);
  await edit(el);
  saveButton(el).disabled = false;
  saveButton(el).click();
  await flush(el);
  expect(r.api.putVenueDefaults).not.toHaveBeenCalled();
});

it("shows any other refusal at the bottom only, and Save stays enabled", async () => {
  setLocale("en-GB");
  const r = rig(TAKEAWAY);
  r.api.putVenueDefaults.mockRejectedValueOnce({ code: "connection.failed" });
  const el = await mount(r.api);
  await edit(el);
  await pick(el, "defaultTakeawayVatRate", "0.00");
  saveButton(el).click();
  await expect.poll(() => bottom(el)).toBe(codeMessage("connection.failed"));
  expect(combo(el, "defaultTakeawayVatRate")!.error).toBe("");
  await el.updateComplete;
  expect(saveButton(el).disabled).toBe(false);
});

it("a clean draft adopts a live change and a dirty one keeps its value", async () => {
  setLocale("en-GB");
  const r = rig(TAKEAWAY);
  const el = await mount(r.api);
  await edit(el);
  r.state.stored = { ...r.state.stored, defaultTakeawayVatRate: "21.00" };
  r.liveData.invalidate([{ type: "settings.menu" }]);
  await expect.poll(() => combo(el, "defaultTakeawayVatRate")!.value).toBe("21.00");
  expect(saveButton(el).disabled).toBe(true);
  await pick(el, "defaultTakeawayVatRate", "4.00");
  r.state.stored = { ...r.state.stored, defaultTakeawayVatRate: "0.00" };
  r.liveData.invalidate([{ type: "settings.business_day" }]);
  await expect.poll(() => r.api.getVenueDefaults.mock.calls.length).toBe(3);
  await flush(el);
  expect(combo(el, "defaultTakeawayVatRate")!.value).toBe("4.00");
  expect(saveButton(el).disabled).toBe(false);
});

function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (reason: unknown) => void;
  const promise = new Promise<T>((yes, no) => {
    resolve = yes;
    reject = no;
  });
  return { promise, resolve, reject };
}
function withBackground() {
  const r = rig();
  const background = {
    getVenueDefaults: vi.fn(async () => structuredClone(r.state.stored)),
  };
  Object.assign(r.api, { background });
  return { ...r, background };
}

const frame = () => new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));

it("keeps a refusal at the bottom through a failed read and its recovery", async () => {
  setLocale("en-GB");
  const r = rig();
  r.api.putVenueDefaults.mockRejectedValueOnce({ code: "management.failed" });
  const el = await mount(r.api);
  await edit(el);
  await pick(el, "defaultTakeawayVatRate", "4.00");
  saveButton(el).click();
  const sentence = codeMessage("management.failed");
  await expect.poll(() => bottom(el)).toBe(sentence);
  r.api.getVenueDefaults.mockRejectedValueOnce({ code: "management.failed" });
  r.liveData.invalidate([{ type: "settings.business_day" }]);
  await expect.poll(() => q(el, "[data-first-read-failed] [role=alert]")).toBeTruthy();
  r.liveData.invalidate([{ type: "settings.business_day" }]);
  await expect.poll(() => q(el, "[data-first-read-failed] [role=alert]")).toBeNull();
  expect(bottom(el)).toBe(sentence);
  expect(combo(el, "defaultTakeawayVatRate")!.value).toBe("4.00");
});

it("a staged VAT rate survives a live read and reconnecting, and once reverted adopts the next live change", async () => {
  setLocale("en-GB");
  const r = rig();
  const el = await mountWithLeave(r.api);
  await edit(el);
  await pick(el, "defaultTakeawayVatRate", "4.00");
  r.state.stored = { ...r.state.stored, defaultTakeawayVatRate: "21.00" };
  r.liveData.invalidate([{ type: "settings.business_day" }]);
  await expect.poll(() => r.api.getVenueDefaults.mock.calls.length).toBe(2);
  await flush(el);
  expect(combo(el, "defaultTakeawayVatRate")!.value).toBe("4.00");
  await reattachAfterDetachedUpdate(el);
  await flush(el);
  expect(combo(el, "defaultTakeawayVatRate")!.value).toBe("4.00");
  expect(saveButton(el).disabled).toBe(false);
  expect(unload()).toBe(true);
  await pick(el, "defaultTakeawayVatRate", "10.00");
  expect(saveButton(el).disabled).toBe(true);
  expect(unload()).toBe(false);
  r.liveData.invalidate([{ type: "settings.business_day" }]);
  await expect.poll(() => combo(el, "defaultTakeawayVatRate")!.value).toBe("21.00");
  expect(saveButton(el).disabled).toBe(true);
  expect(unload()).toBe(false);
});

it("while a save is in flight a pick and a second Save are ignored, and a refusal brings Save back", async () => {
  setLocale("en-GB");
  const r = rig();
  const pending = deferred<VenueDefaults>();
  r.api.putVenueDefaults.mockImplementationOnce(() => pending.promise);
  const el = await mountWithLeave(r.api);
  await edit(el);
  await pick(el, "defaultTakeawayVatRate", "4.00");
  saveButton(el).click();
  await el.updateComplete;
  expect(unload()).toBe(true);
  expect(saveButton(el).disabled).toBe(true);
  expect(saveButton(el).loading).toBe(true);
  expect(combo(el, "defaultTakeawayVatRate")!.disabled).toBe(true);
  await pick(el, "defaultTakeawayVatRate", "0.00");
  expect(combo(el, "defaultTakeawayVatRate")!.value).toBe("4.00");
  saveButton(el).click();
  expect(r.api.putVenueDefaults.mock.calls).toEqual([[{ defaultTakeawayVatRate: "4.00" }]]);
  pending.reject({ code: "product.invalid", params: { field: "defaultTakeawayVatRate" } });
  await expect
    .poll(() => combo(el, "defaultTakeawayVatRate")!.error)
    .toBe(t("menu_settings.takeaway_invalid"));
  await el.updateComplete;
  expect(saveButton(el).disabled).toBe(false);
  expect(saveButton(el).loading).toBe(false);
  expect(combo(el, "defaultTakeawayVatRate")!.value).toBe("4.00");
  expect(unload()).toBe(true);
  saveButton(el).click();
  await expect.poll(() => q(el, "[data-test=edit]")).toBeTruthy();
  expect(unload()).toBe(false);
});

it("a read begun before a successful save does not put back the old VAT rate", async () => {
  setLocale("en-GB");
  const r = rig();
  const el = await mountWithLeave(r.api);
  const stale = deferred<VenueDefaults>();
  r.api.getVenueDefaults.mockImplementationOnce(() => stale.promise);
  r.liveData.invalidate([{ type: "settings.business_day" }]);
  await expect.poll(() => r.api.getVenueDefaults.mock.calls.length).toBe(2);
  await edit(el);
  await pick(el, "defaultTakeawayVatRate", "4.00");
  expect(unload()).toBe(true);
  saveButton(el).click();
  await expect.poll(() => q(el, "[data-test=edit]")).toBeTruthy();
  expect(text(q(el, "[data-test=saved-defaultTakeawayVatRate]"))).toBe("4%");
  stale.resolve(structuredClone(TAKEAWAY));
  await stale.promise;
  await frame();
  await flush(el);
  expect(text(q(el, "[data-test=saved-defaultTakeawayVatRate]"))).toBe("4%");
  expect(unload()).toBe(false);
});

const savedRate = (el: Panel) => text(q(el, "[data-test=saved-defaultTakeawayVatRate]"));
async function save(el: Panel) {
  saveButton(el).click();
  await flush(el);
}

it("a save answer that arrives after a newer live value ends on the newer value", async () => {
  setLocale("en-GB");
  const r = rig();
  const pending = deferred<VenueDefaults>();
  r.api.putVenueDefaults.mockImplementationOnce(() => pending.promise);
  const el = await mount(r.api);
  await edit(el);
  await pick(el, "defaultTakeawayVatRate", "4.00");
  await save(el);
  const reads = r.api.getVenueDefaults.mock.calls.length;
  r.state.stored = { ...TAKEAWAY, defaultTakeawayVatRate: "21.00" };
  r.liveData.invalidate([{ type: "settings.business_day" }]);
  await expect.poll(() => r.api.getVenueDefaults.mock.calls.length).toBe(reads + 1);
  await frame();
  await flush(el);
  pending.resolve({ ...TAKEAWAY, defaultTakeawayVatRate: "4.00" });
  await expect.poll(() => q(el, "[data-test=edit]")).toBeTruthy();
  await expect.poll(() => savedRate(el)).toBe("21%");
  expect(q(el, "form")).toBeNull();
  expect(q(el, "[data-first-read-failed] [role=alert]")).toBeNull();
});

it("a live read begun during the save that answers after it does not leave the save's answer showing", async () => {
  setLocale("en-GB");
  const r = rig();
  const pending = deferred<VenueDefaults>();
  r.api.putVenueDefaults.mockImplementationOnce(() => pending.promise);
  const el = await mount(r.api);
  await edit(el);
  await pick(el, "defaultTakeawayVatRate", "4.00");
  await save(el);
  const late = deferred<VenueDefaults>();
  r.api.getVenueDefaults.mockImplementationOnce(() => late.promise);
  const reads = r.api.getVenueDefaults.mock.calls.length;
  r.liveData.invalidate([{ type: "settings.business_day" }]);
  await expect.poll(() => r.api.getVenueDefaults.mock.calls.length).toBe(reads + 1);
  r.state.stored = { ...TAKEAWAY, defaultTakeawayVatRate: "21.00" };
  pending.resolve({ ...TAKEAWAY, defaultTakeawayVatRate: "4.00" });
  await expect.poll(() => q(el, "[data-test=edit]")).toBeTruthy();
  late.resolve({ ...TAKEAWAY, defaultTakeawayVatRate: "21.00" });
  await late.promise;
  await frame();
  await flush(el);
  await expect.poll(() => savedRate(el)).toBe("21%");
  expect(q(el, "form")).toBeNull();
});

it("after a successful save the card reads the defaults again through the background client", async () => {
  setLocale("en-GB");
  const r = withBackground();
  const el = await mount(r.api);
  await edit(el);
  await pick(el, "defaultTakeawayVatRate", "4.00");
  await save(el);
  await expect.poll(() => q(el, "[data-test=edit]")).toBeTruthy();
  await expect.poll(() => r.background.getVenueDefaults.mock.calls.length).toBe(1);
  expect(r.api.getVenueDefaults).toHaveBeenCalledTimes(1);
  expect(savedRate(el)).toBe("4%");
});

it("a failed read after a successful save is a read failure, and the editor stays closed", async () => {
  setLocale("en-GB");
  const r = withBackground();
  r.background.getVenueDefaults.mockRejectedValueOnce({ code: "server.unavailable" });
  const el = await mount(r.api);
  await edit(el);
  await pick(el, "defaultTakeawayVatRate", "4.00");
  await save(el);
  await expect.poll(() => q(el, "[data-first-read-failed] [role=alert]")).toBeTruthy();
  expect(text(q(el, "[data-first-read-failed] [role=alert]"))).toBe(
    codeMessage("server.unavailable"),
  );
  expect(q(el, "form")).toBeNull();
  expect(q(el, "[data-test=edit]")).toBeTruthy();
  expect(savedRate(el)).toBe("4%");
  expect(r.api.putVenueDefaults).toHaveBeenCalledTimes(1);
  (q(el, "[data-first-read-retry]") as HTMLElement).click();
  await expect.poll(() => q(el, "[data-first-read-failed] [role=alert]")).toBeNull();
  expect(savedRate(el)).toBe("4%");
});

it("a card removed while its save is in flight reads nothing more once the save succeeds", async () => {
  setLocale("en-GB");
  const r = withBackground();
  const pending = deferred<VenueDefaults>();
  r.api.putVenueDefaults.mockImplementationOnce(() => pending.promise);
  const el = await mount(r.api);
  await edit(el);
  await pick(el, "defaultTakeawayVatRate", "4.00");
  await save(el);
  expect(saveButton(el).loading).toBe(true);
  const parent = el.parentNode!;
  el.remove();
  r.state.stored = { ...TAKEAWAY, defaultTakeawayVatRate: "4.00" };
  pending.resolve({ ...TAKEAWAY, defaultTakeawayVatRate: "4.00" });
  await pending.promise;
  await frame();
  await flush(el);
  expect(r.background.getVenueDefaults).not.toHaveBeenCalled();
  parent.appendChild(el);
  await expect.poll(() => r.background.getVenueDefaults.mock.calls.length).toBe(1);
  await expect.poll(() => q(el, "[data-test=edit]")).toBeTruthy();
  expect(savedRate(el)).toBe("4%");
  await edit(el);
  expect(saveButton(el).loading).toBe(false);
  expect(combo(el, "defaultTakeawayVatRate")!.disabled).toBe(false);
  expect((q(el, "[data-test=cancel]") as WtButton).disabled).toBe(false);
});

it.each(["answer", "failure"] as const)(
  "a re-read begun before the card left and came back is ignored, whatever its %s",
  async (outcome) => {
    setLocale("en-GB");
    const r = withBackground();
    const reread = deferred<VenueDefaults>();
    const reload = deferred<VenueDefaults>();
    r.background.getVenueDefaults
      .mockImplementationOnce(() => reread.promise)
      .mockImplementationOnce(() => reload.promise);
    const el = await mount(r.api);
    await edit(el);
    await pick(el, "defaultTakeawayVatRate", "4.00");
    await save(el);
    await expect.poll(() => q(el, "[data-test=edit]")).toBeTruthy();
    await expect.poll(() => r.background.getVenueDefaults.mock.calls.length).toBe(1);
    const parent = el.parentNode!;
    el.remove();
    parent.appendChild(el);
    await expect.poll(() => r.background.getVenueDefaults.mock.calls.length).toBe(2);
    if (outcome === "answer") reread.resolve({ ...TAKEAWAY, defaultTakeawayVatRate: "0.00" });
    else reread.reject({ code: "server.unavailable" });
    await reread.promise.catch(() => {});
    await frame();
    await flush(el);
    expect(savedRate(el)).toBe("4%");
    expect(q(el, "[data-first-read-failed] [role=alert]")).toBeNull();
    reload.resolve({ ...TAKEAWAY, defaultTakeawayVatRate: "21.00" });
    await expect.poll(() => savedRate(el)).toBe("21%");
    expect(q(el, "[data-first-read-failed] [role=alert]")).toBeNull();
  },
);

it.each(["answer", "failure"] as const)(
  "a re-read overtaken by a later live read leaves the live read showing, whatever its %s",
  async (outcome) => {
    setLocale("en-GB");
    const r = withBackground();
    const reread = deferred<VenueDefaults>();
    r.background.getVenueDefaults.mockImplementationOnce(() => reread.promise);
    const el = await mount(r.api);
    await edit(el);
    await pick(el, "defaultTakeawayVatRate", "4.00");
    await save(el);
    await expect.poll(() => q(el, "[data-test=edit]")).toBeTruthy();
    await expect.poll(() => r.background.getVenueDefaults.mock.calls.length).toBe(1);
    r.state.stored = { ...TAKEAWAY, defaultTakeawayVatRate: "21.00" };
    r.liveData.invalidate([{ type: "settings.business_day" }]);
    await expect.poll(() => savedRate(el)).toBe("21%");
    if (outcome === "answer") reread.resolve({ ...TAKEAWAY, defaultTakeawayVatRate: "4.00" });
    else reread.reject({ code: "server.unavailable" });
    await reread.promise.catch(() => {});
    await frame();
    await flush(el);
    expect(savedRate(el)).toBe("21%");
    expect(q(el, "[data-first-read-failed] [role=alert]")).toBeNull();
  },
);

it("reconnecting while a save is in flight keeps Save disabled, so a second click sends nothing", async () => {
  setLocale("en-GB");
  const r = rig();
  const pending = deferred<VenueDefaults>();
  r.api.putVenueDefaults.mockImplementationOnce(() => pending.promise);
  const el = await mount(r.api);
  await edit(el);
  await pick(el, "defaultTakeawayVatRate", "4.00");
  await save(el);
  await reattachAfterDetachedUpdate(el);
  await flush(el);
  expect(saveButton(el).loading).toBe(true);
  expect(saveButton(el).disabled).toBe(true);
  saveButton(el).click();
  await flush(el);
  expect(r.api.putVenueDefaults).toHaveBeenCalledTimes(1);
  r.state.stored = { ...TAKEAWAY, defaultTakeawayVatRate: "4.00" };
  pending.resolve({ ...TAKEAWAY, defaultTakeawayVatRate: "4.00" });
  await expect.poll(() => q(el, "[data-test=edit]")).toBeTruthy();
  expect(q(el, "form")).toBeNull();
  expect(savedRate(el)).toBe("4%");
  expect(r.api.putVenueDefaults).toHaveBeenCalledTimes(1);
});

it("a refusal that arrives after reconnecting during the save goes under its field in the resumed draft", async () => {
  setLocale("en-GB");
  const r = rig();
  const pending = deferred<VenueDefaults>();
  r.api.putVenueDefaults.mockImplementationOnce(() => pending.promise);
  const el = await mount(r.api);
  await edit(el);
  await pick(el, "defaultTakeawayVatRate", "4.00");
  await save(el);
  await reattachAfterDetachedUpdate(el);
  pending.reject({ code: "product.invalid", params: { field: "defaultTakeawayVatRate" } });
  await pending.promise.catch(() => {});
  await frame();
  await flush(el);
  expect(combo(el, "defaultTakeawayVatRate")!.value).toBe("4.00");
  expect(combo(el, "defaultTakeawayVatRate")!.error).toBe(t("menu_settings.takeaway_invalid"));
  expect(saveButton(el).loading).toBe(false);
  expect(saveButton(el).disabled).toBe(false);
});

it("a save in flight when the card turns read-only shows its answer once it succeeds", async () => {
  setLocale("en-GB");
  const r = rig(TAKEAWAY);
  const pending = deferred<VenueDefaults>();
  r.api.putVenueDefaults.mockImplementationOnce(() => pending.promise);
  const el = await mount(r.api);
  await edit(el);
  await pick(el, "defaultTakeawayVatRate", "0.00");
  saveButton(el).click();
  await el.updateComplete;
  el.readOnly = true;
  await flush(el);
  expect(q(el, "form")).toBeNull();
  const reread = deferred<VenueDefaults>();
  r.api.getVenueDefaults.mockImplementationOnce(() => reread.promise);
  pending.resolve({ ...TAKEAWAY, defaultTakeawayVatRate: "0.00" });
  await pending.promise;
  await frame();
  await flush(el);
  expect(text(q(el, "[data-test=saved-defaultTakeawayVatRate]"))).toBe("0%");
  expect(q(el, "form")).toBeNull();
  reread.resolve({ ...TAKEAWAY, defaultTakeawayVatRate: "0.00" });
});

it("a save that succeeds after the card turned read-only and back leaves the new clean draft open on its answer", async () => {
  setLocale("en-GB");
  const r = rig(TAKEAWAY);
  const pending = deferred<VenueDefaults>();
  r.api.putVenueDefaults.mockImplementationOnce(() => pending.promise);
  const el = await mountWithLeave(r.api);
  await edit(el);
  await pick(el, "defaultTakeawayVatRate", "0.00");
  saveButton(el).click();
  await el.updateComplete;
  el.readOnly = true;
  await flush(el);
  el.readOnly = false;
  await flush(el);
  await edit(el);
  const reread = deferred<VenueDefaults>();
  r.api.getVenueDefaults.mockImplementationOnce(() => reread.promise);
  pending.resolve({ ...TAKEAWAY, defaultTakeawayVatRate: "0.00" });
  await pending.promise;
  await frame();
  await flush(el);
  expect(q(el, "form")).not.toBeNull();
  expect(combo(el, "defaultTakeawayVatRate")!.value).toBe("0.00");
  expect(saveButton(el).disabled).toBe(true);
  expect(saveButton(el).loading).toBe(false);
  expect(unload()).toBe(false);
  reread.resolve({ ...TAKEAWAY, defaultTakeawayVatRate: "0.00" });
});

it("a refusal that arrives after the card turned read-only and back leaves the new draft alone", async () => {
  setLocale("en-GB");
  const r = rig();
  const pending = deferred<VenueDefaults>();
  r.api.putVenueDefaults.mockImplementationOnce(() => pending.promise);
  const el = await mount(r.api);
  await edit(el);
  await pick(el, "defaultTakeawayVatRate", "4.00");
  saveButton(el).click();
  await el.updateComplete;
  el.readOnly = true;
  await flush(el);
  el.readOnly = false;
  await flush(el);
  await edit(el);
  pending.reject({ code: "product.invalid", params: { field: "defaultTakeawayVatRate" } });
  await pending.promise.catch(() => {});
  await frame();
  await flush(el);
  expect(combo(el, "defaultTakeawayVatRate")!.value).toBe("10.00");
  expect(bottom(el)).toBe("");
  expect(saveButton(el).loading).toBe(false);
});

it("reads through the background client once the card has read before, after reconnecting", async () => {
  setLocale("en-GB");
  const r = withBackground();
  const el = await mount(r.api);
  expect(r.api.getVenueDefaults).toHaveBeenCalledTimes(1);
  expect(r.background.getVenueDefaults).not.toHaveBeenCalled();
  const parent = el.parentNode!;
  el.remove();
  parent.appendChild(el);
  await expect.poll(() => r.background.getVenueDefaults.mock.calls.length).toBe(1);
  expect(r.api.getVenueDefaults).toHaveBeenCalledTimes(1);
});

it("Retry reads through the background client, as every read after the first does", async () => {
  setLocale("en-GB");
  const r = withBackground();
  r.api.getVenueDefaults.mockRejectedValueOnce({ code: "server.unavailable" });
  const { el } = await mountWidget<Panel>("dashboard-venue-defaults-panel", { api: r.api });
  await expect.poll(() => q(el, "[data-first-read-retry]")).toBeTruthy();
  (q(el, "[data-first-read-retry]") as HTMLElement).click();
  await expect.poll(() => text(q(el, "[data-test=saved-defaultTakeawayVatRate]"))).toBe("10%");
  expect(r.api.getVenueDefaults).toHaveBeenCalledTimes(1);
  expect(r.background.getVenueDefaults).toHaveBeenCalledTimes(1);
});

it("a takeaway VAT refusal and its value survive a live read", async () => {
  setLocale("en-GB");
  const r = rig(TAKEAWAY);
  r.api.putVenueDefaults.mockRejectedValueOnce({
    code: "product.invalid",
    params: { field: "defaultTakeawayVatRate" },
  });
  const el = await mount(r.api);
  await edit(el);
  await pick(el, "defaultTakeawayVatRate", "0.00");
  saveButton(el).click();
  await expect
    .poll(() => combo(el, "defaultTakeawayVatRate")!.error)
    .toBe(t("menu_settings.takeaway_invalid"));
  r.liveData.invalidate([{ type: "settings.menu" }]);
  await expect.poll(() => r.api.getVenueDefaults.mock.calls.length).toBe(2);
  await flush(el);
  expect(combo(el, "defaultTakeawayVatRate")!.value).toBe("0.00");
  expect(combo(el, "defaultTakeawayVatRate")!.error).toBe(t("menu_settings.takeaway_invalid"));
  expect(bottom(el)).toBe("");
  expect(saveButton(el).disabled).toBe(false);
});

async function savedOverNewerLiveValueThenFollowUpFails(
  r: ReturnType<typeof withBackground>,
  { putBack = false } = {},
) {
  setLocale("en-GB");
  const pending = deferred<VenueDefaults>();
  r.api.putVenueDefaults.mockImplementationOnce(() => pending.promise);
  const el = await mount(r.api);
  await edit(el);
  await pick(el, "defaultTakeawayVatRate", "4.00");
  await save(el);
  const reads = r.background.getVenueDefaults.mock.calls.length;
  r.state.stored = { ...TAKEAWAY, defaultTakeawayVatRate: "21.00" };
  if (putBack) {
    const parent = el.parentNode!;
    el.remove();
    parent.appendChild(el);
  } else r.liveData.invalidate([{ type: "settings.business_day" }]);
  await expect.poll(() => r.background.getVenueDefaults.mock.calls.length).toBe(reads + 1);
  await expect
    .poll(() => (el as unknown as { model?: VenueDefaults }).model?.defaultTakeawayVatRate)
    .toBe("21.00");
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
  r.background.getVenueDefaults.mockRejectedValueOnce({ code: "server.unavailable" });
  pending.resolve({ ...TAKEAWAY, defaultTakeawayVatRate: "4.00" });
  await expect.poll(() => q(el, "[data-first-read-failed] [role=alert]")).toBeTruthy();
  expect(savedRate(el)).toBe("4%");
  return el;
}

it("a failed read after a save answered over a newer live value is tried again and ends on the newer value", async () => {
  const r = withBackground();
  try {
    const el = await savedOverNewerLiveValueThenFollowUpFails(r);
    await vi.advanceTimersByTimeAsync(2000);
    await expect.poll(() => savedRate(el)).toBe("21%");
    expect(q(el, "[data-first-read-failed] [role=alert]")).toBeNull();
  } finally {
    vi.useRealTimers();
  }
});

it("a card put back during a save still tries a failed follow-up read again", async () => {
  const r = withBackground();
  try {
    const el = await savedOverNewerLiveValueThenFollowUpFails(r, { putBack: true });
    await vi.advanceTimersByTimeAsync(2000);
    await expect.poll(() => savedRate(el)).toBe("21%");
    expect(q(el, "[data-first-read-failed] [role=alert]")).toBeNull();
  } finally {
    vi.useRealTimers();
  }
});

it("a card removed after its failed follow-up read reads nothing more", async () => {
  const r = withBackground();
  try {
    const el = await savedOverNewerLiveValueThenFollowUpFails(r);
    const reads = r.background.getVenueDefaults.mock.calls.length;
    el.remove();
    expect(vi.getTimerCount()).toBe(0);
    await vi.advanceTimersByTimeAsync(60_000);
    expect(r.background.getVenueDefaults.mock.calls.length).toBe(reads);
  } finally {
    vi.useRealTimers();
  }
});

it("a live read shown after a failed follow-up read stops the tries", async () => {
  const r = withBackground();
  try {
    const el = await savedOverNewerLiveValueThenFollowUpFails(r);
    r.liveData.invalidate([{ type: "settings.business_day" }]);
    await expect.poll(() => savedRate(el)).toBe("21%");
    expect(q(el, "[data-first-read-failed] [role=alert]")).toBeNull();
    const reads = r.background.getVenueDefaults.mock.calls.length;
    await vi.advanceTimersByTimeAsync(60_000);
    expect(r.background.getVenueDefaults.mock.calls.length).toBe(reads);
  } finally {
    vi.useRealTimers();
  }
});
