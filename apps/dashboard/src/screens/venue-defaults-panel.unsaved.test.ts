import { LitElement, html } from "lit";
import { afterEach, beforeEach, expect, it } from "vitest";
import { LeaveController, type WtCombobox } from "@waitron/ui";
import { LiveData } from "@waitron/dashboard-kit";
import type { DashboardApi } from "../api/client.js";
import type { VenueDefaults } from "../api/venue-api.js";
import { cleanupWidgets, mountWidget } from "../widgets/test-helpers.js";
import { setLocale, t } from "../i18n/t.js";
import "./venue-defaults-panel.js";

class DefaultsLeaveApp extends LitElement {
  readonly leave = new LeaveController(this);
  api!: DashboardApi;
  override render() {
    return html`<dashboard-venue-defaults-panel .api=${this.api}></dashboard-venue-defaults-panel>
      ${this.leave.render({ heading: t("unsaved.heading"), message: t("unsaved.message"), keepLabel: t("unsaved.keep"), discardLabel: t("unsaved.discard") })}`;
  }
}
customElements.define("venue-defaults-leave-test-app", DefaultsLeaveApp);
type Panel = HTMLElementTagNameMap["dashboard-venue-defaults-panel"];

const MADRID: VenueDefaults = {
  defaultTakeawayVatRate: "10.00",
  takeawayVat: true,
  vatRates: ["0.00", "4.00", "10.00", "21.00"],
};
beforeEach(() => setLocale("en-GB"));
afterEach(() => {
  cleanupWidgets();
  setLocale("en-GB");
});

async function mount(stored: VenueDefaults = MADRID) {
  const state = { current: structuredClone(stored) };
  const writes: Partial<VenueDefaults>[] = [];
  const liveData = new LiveData();
  const api = {
    liveData,
    getVenueDefaults: async () => structuredClone(state.current),
    putVenueDefaults: async (changes: Partial<VenueDefaults>) => {
      writes.push(structuredClone(changes));
      state.current = { ...state.current, ...changes };
      return structuredClone(state.current);
    },
  } as unknown as DashboardApi;
  const { el: app } = await mountWidget<DefaultsLeaveApp>("venue-defaults-leave-test-app", { api });
  const panel = app.shadowRoot!.querySelector("dashboard-venue-defaults-panel")!;
  await expect.poll(() => panel.shadowRoot?.querySelector("[data-test=edit]")).toBeTruthy();
  click(panel, "edit");
  await expect.poll(() => field(panel, "defaultTakeawayVatRate")).toBeTruthy();
  return { app, panel, writes, liveData, state };
}
const field = (panel: Panel, name: string) =>
  panel.shadowRoot!.querySelector<WtCombobox>(`wt-combobox[name=${name}]`);
async function change(panel: Panel, name: string, value: string) {
  field(panel, name)!.dispatchEvent(
    new CustomEvent("wt-change", { detail: { value }, bubbles: true, composed: true }),
  );
  await panel.updateComplete;
}
function click(panel: Panel, action: string) {
  panel.shadowRoot!.querySelector<HTMLElement>(`[data-test=${action}]`)!.click();
}
function unload() {
  const event = new Event("beforeunload", { cancelable: true });
  window.dispatchEvent(event);
  return event.defaultPrevented;
}
function leave(app: DefaultsLeaveApp) {
  return app.leave.coordinator.request({ scopes: "all", reason: "navigation", proceed() {} });
}
async function choose(app: DefaultsLeaveApp, decision: "keep" | "discard") {
  const warning = app.shadowRoot!.querySelector("wt-unsaved-changes")!;
  await expect.poll(() => warning.open).toBe(true);
  await warning.updateComplete;
  warning.shadowRoot!.querySelector<HTMLElement>(`[data-choice=${decision}]`)!.click();
  await expect.poll(() => warning.open).toBe(false);
}
const viewing = (panel: Panel) => panel.shadowRoot!.querySelector("[data-test=edit]") !== null;

it("Keep on leaving with a changed draft keeps it", async () => {
  const { app, panel } = await mount();
  await change(panel, "defaultTakeawayVatRate", "0.00");
  expect(unload()).toBe(true);
  const request = leave(app);
  await choose(app, "keep");
  expect(await request).toBe("kept");
  expect(field(panel, "defaultTakeawayVatRate")!.value).toBe("0.00");
  expect(unload()).toBe(true);
});

it("Discard on leaving with a changed draft restores the saved values without a write", async () => {
  const { app, panel, writes } = await mount();
  await change(panel, "defaultTakeawayVatRate", "4.00");
  const request = leave(app);
  await choose(app, "discard");
  expect(await request).toBe("proceeded");
  await panel.updateComplete;
  await expect.poll(() => viewing(panel)).toBe(true);
  expect(
    panel
      .shadowRoot!.querySelector("[data-test=saved-defaultTakeawayVatRate]")!
      .textContent!.trim(),
  ).toBe("10%");
  expect(writes).toEqual([]);
  expect(unload()).toBe(false);
});

it.each(["10.00", "4.00"])(
  "Cancel closes the editor with %s staged and clears its draft",
  async (rate) => {
    const { app, panel, writes } = await mount();
    await change(panel, "defaultTakeawayVatRate", rate);
    click(panel, "cancel");
    await expect.poll(() => viewing(panel)).toBe(true);
    expect(app.shadowRoot!.querySelector("wt-unsaved-changes")!.open).toBe(false);
    expect(unload()).toBe(false);
    expect(writes).toEqual([]);
  },
);

it("clears the draft if a live update turns off takeaway VAT", async () => {
  const { panel, writes, liveData, state } = await mount();
  await change(panel, "defaultTakeawayVatRate", "4.00");
  state.current = { ...MADRID, takeawayVat: false };
  liveData.invalidate([{ type: "settings.menu" }]);
  await expect.poll(() => panel.hidden).toBe(true);
  expect(field(panel, "defaultTakeawayVatRate")).toBeNull();
  expect(unload()).toBe(false);
  expect(writes).toEqual([]);
});

it("a reverted draft leaves without asking", async () => {
  const { app, panel } = await mount();
  await change(panel, "defaultTakeawayVatRate", "0.00");
  await change(panel, "defaultTakeawayVatRate", "10.00");
  expect(unload()).toBe(false);
  expect(await leave(app)).toBe("proceeded");
});

it("reconnecting keeps the draft and its protection", async () => {
  const { app, panel } = await mount();
  await change(panel, "defaultTakeawayVatRate", "0.00");
  panel.remove();
  expect(unload()).toBe(false);
  app.shadowRoot!.prepend(panel);
  await panel.updateComplete;
  await expect.poll(() => field(panel, "defaultTakeawayVatRate")?.value).toBe("0.00");
  expect(unload()).toBe(true);
});

it("removing the card releases protection", async () => {
  const { panel } = await mount();
  await change(panel, "defaultTakeawayVatRate", "0.00");
  expect(unload()).toBe(true);
  panel.remove();
  expect(unload()).toBe(false);
});

it("being hidden ends an unchanged edit and keeps a changed one", async () => {
  const { panel } = await mount();
  await change(panel, "defaultTakeawayVatRate", "0.00");
  panel.dispatchEvent(new Event("venue-settings-hidden"));
  await panel.updateComplete;
  expect(field(panel, "defaultTakeawayVatRate")!.value).toBe("0.00");
  expect(unload()).toBe(true);
  await change(panel, "defaultTakeawayVatRate", "10.00");
  panel.dispatchEvent(new Event("venue-settings-hidden"));
  await panel.updateComplete;
  expect(field(panel, "defaultTakeawayVatRate")).toBeNull();
  expect(viewing(panel)).toBe(true);
  expect(unload()).toBe(false);
});

it("turning read-only with a changed draft drops the draft and its protection", async () => {
  const { app, panel, writes } = await mount();
  await change(panel, "defaultTakeawayVatRate", "0.00");
  expect(unload()).toBe(true);
  panel.readOnly = true;
  await panel.updateComplete;
  expect(unload()).toBe(false);
  expect(await leave(app)).toBe("proceeded");
  expect(writes).toEqual([]);
});
