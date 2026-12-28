import { render } from "lit";
import { emptyZones } from "../screens/till-device-settings.js";
import { afterEach, expect, it, onTestFinished, vi } from "vitest";
import { DeviceZonesDialog } from "./device-zones-dialog.js";
import { commands, page, userEvent } from "vitest/browser";
import type { DeviceZoneSelection, DeviceZoneSelectionInput } from "@waitron/venue-service";
import { composedContains } from "@waitron/ui/src/tabbable.js";
import { drawn } from "../../test/drawn.js";
import { hitAt } from "./menu-cover.test-helpers.js";
import { cleanupWidgets, mountWidget } from "./test-helpers.js";
import { currentLocale, setLocale, t } from "../i18n/t.js";
import { codeMessage } from "../i18n/codes.js";

const locale = currentLocale();
afterEach(() => {
  cleanupWidgets();
  setLocale(locale);
});
const selection: DeviceZoneSelection = {
  profileId: "profile",
  snapshot: "scope",
  adjusted: false,
  saved: true,
  selectedZoneIds: ["bar", "room"],
  startingZoneId: "bar",
  startingZoneFrom: "device",
  zones: [
    {
      id: "bar",
      name: "Bar",
      departmentId: "dept",
      departmentName: "Restaurant",
      serviceMode: "prepay",
    },
    {
      id: "room",
      name: "Room",
      departmentId: "dept",
      departmentName: "Restaurant",
      serviceMode: "table_tab",
    },
  ],
};
async function mount() {
  setLocale("en");
  const { el } = await mountWidget<DeviceZonesDialog>("till-device-zones-dialog", {
    open: true,
    selection,
  });
  const saved: DeviceZoneSelectionInput[] = [];
  el.addEventListener("save-device-zones", (e: Event) =>
    saved.push((e as CustomEvent<DeviceZoneSelectionInput>).detail),
  );
  return { el, saved };
}
it("keeps saved zone choices in place during a refresh", async () => {
  const { el } = await mount();
  el.loading = true;
  await el.updateComplete;
  expect(el.shadowRoot!.querySelector(".choices tbody tr")).not.toBeNull();
  expect(el.shadowRoot!.querySelector('[role="status"]')).toBeNull();
});

it("replaces the zone placeholders with the empty message when no zones arrive", async () => {
  const { el } = await mountWidget<DeviceZonesDialog>("till-device-zones-dialog", {
    open: true,
    loading: true,
  });
  const root = el.shadowRoot!;
  await vi.waitFor(() => expect(root.querySelector("wt-placeholder")).not.toBeNull());
  expect(root.querySelector('[role="status"]')?.getAttribute("aria-label")).toBe(
    t("device_zones.loading"),
  );
  el.loading = false;
  el.selection = { ...selection, zones: [], selectedZoneIds: [], startingZoneId: null };
  await el.updateComplete;
  expect(root.querySelector("wt-placeholder")).toBeNull();
  expect(root.querySelector("[data-zones-retry]")?.textContent?.trim()).toBe("Try again");
  expect(root.querySelector("thead")).toBeNull();
  expect(root.querySelector(".empty-read-message")?.textContent).toBe(
    codeMessage("device_profile.no_service_zone"),
  );
  el.loading = true;
  await el.updateComplete;
  expect(root.querySelector(".empty-read-message")?.textContent).toBe(
    codeMessage("device_profile.no_service_zone"),
  );
});

it("keeps Retry beside the empty zone message on the till", () => {
  const host = document.createElement("div");
  const retry = vi.fn();
  render(emptyZones(false, retry), host);
  expect(host.querySelector(".empty-read-message")?.textContent).toBe(
    codeMessage("device_profile.no_service_zone"),
  );
  host.querySelector<HTMLElement>("[data-reload-empty-zones]")!.click();
  expect(retry).toHaveBeenCalledOnce();
});

it("names the zones when an initial read fails", async () => {
  setLocale("en-GB");
  const { el } = await mountWidget<DeviceZonesDialog>("till-device-zones-dialog", {
    open: true,
    readError: { failed: "device_zones.read_failed" },
  });
  expect(el.shadowRoot!.querySelector('[role="alert"]')?.textContent?.trim()).toBe(
    "The zones could not be loaded.",
  );
});

const input = (el: HTMLElement, name: string, value: string) =>
  el.shadowRoot?.querySelector<HTMLInputElement>(`input[name="${name}"][value="${value}"]`);
const save = (el: HTMLElement) =>
  el.shadowRoot?.querySelector<HTMLElementTagNameMap["wt-button"]>("[data-zones-save]");

it("saves a detached subset and its selected starting zone", async () => {
  const { el, saved } = await mount();
  expect(input(el, "shown-zone", "bar")).toBeTruthy();
  await userEvent.click(input(el, "starting-zone", "room")!);
  await userEvent.click(input(el, "shown-zone", "bar")!);
  await userEvent.click(save(el)!);
  expect(saved).toEqual([
    { profileId: "profile", snapshot: "scope", selectedZoneIds: ["room"], startingZoneId: "room" },
  ]);
  expect(selection.selectedZoneIds).toEqual(["bar", "room"]);
  expect(selection.startingZoneId).toBe("bar");
});

it("unchanged Save is quiet and sends nothing, including after reverting set membership", async () => {
  const { el, saved } = await mount();
  expect(save(el)?.disabled).toBe(true);
  expect(save(el)?.variant).toBe("secondary");
  save(el)!.dispatchEvent(new Event("click"));
  await userEvent.click(input(el, "shown-zone", "room")!);
  await userEvent.click(input(el, "shown-zone", "room")!);
  expect(save(el)?.disabled).toBe(true);
  expect(saved).toEqual([]);
});

it("keeps a ring in contrast mode", async () => {
  await commands.emulateForcedColors("active");
  try {
    const { el } = await mount();
    await userEvent.click(input(el, "shown-zone", "bar")!);
    await userEvent.click(save(el)!);
    const circle = input(el, "starting-zone", "bar")!;
    expect(getComputedStyle(circle).boxShadow).toBe("none");
    expect(getComputedStyle(circle).borderStyle).toBe("dashed");
  } finally {
    await commands.emulateForcedColors(null);
  }
});
it("hiding the starting zone requires an explicit visible replacement and focuses the missing choice", async () => {
  const { el, saved } = await mount();
  expect(input(el, "shown-zone", "bar")).toBeTruthy();
  await userEvent.click(input(el, "shown-zone", "bar")!);
  expect(input(el, "starting-zone", "bar")!.disabled).toBe(true);
  expect(input(el, "starting-zone", "room")!.checked).toBe(false);
  await userEvent.click(save(el)!);
  expect(saved).toEqual([]);
  expect(startError(el).hidden).toBe(true);
  expect(el.shadowRoot!.activeElement).toBe(input(el, "starting-zone", "room"));
  const circle = input(el, "starting-zone", "room")!;
  expect(circle.required).toBe(true);
  const danger = getComputedStyle(el.shadowRoot!.querySelector(".required")!).color;
  expect(getComputedStyle(circle).boxShadow).toContain(danger);
  expect(getComputedStyle(input(el, "starting-zone", "bar")!).boxShadow).toContain(danger);
  expect(bottom(el)).toBe("");
  expect(save(el)!.disabled).toBe(true);
  await userEvent.click(input(el, "starting-zone", "room")!);
  expect(save(el)!.disabled).toBe(false);
  expect(el.shadowRoot!.querySelector("wt-form-actions")!.error).toBe("");
});

it("an empty subset marks both groups and stays protected until corrected", async () => {
  const { el, saved } = await mount();
  expect(input(el, "shown-zone", "bar")).toBeTruthy();
  await userEvent.click(input(el, "shown-zone", "bar")!);
  await userEvent.click(input(el, "shown-zone", "room")!);
  await userEvent.click(save(el)!);
  expect(saved).toEqual([]);
  expect(el.shadowRoot!.activeElement).toBe(input(el, "shown-zone", "bar"));
  const shown = el.shadowRoot!.querySelector("#shown-heading")!;
  const start = el.shadowRoot!.querySelector("#start-heading")!;
  const danger = getComputedStyle(shown.querySelector(".required")!).color;
  expect(getComputedStyle(shown).color).toBe(danger);
  expect(getComputedStyle(start).color).toBe(danger);
  expect(zonesError(el).hidden && startError(el).hidden).toBe(true);
  const bar = input(el, "shown-zone", "bar")!;
  expect(bar.getAttribute("aria-invalid")).toBe("true");
  expect(shown.getAttribute("aria-description")).toBe(t("form.required"));
  expect(bar.hasAttribute("aria-description")).toBe(false);
  await userEvent.click(bar);
  expect(getComputedStyle(shown).color).not.toBe(danger);
  expect(getComputedStyle(start).color).toBe(danger);
  expect(save(el)!.disabled).toBe(true);
});

it("a write refusal keeps edits and permits retry without editing", async () => {
  const { el, saved } = await mount();
  expect(input(el, "starting-zone", "room")).toBeTruthy();
  await userEvent.click(input(el, "starting-zone", "room")!);
  await userEvent.click(save(el)!);
  el.refusal = { code: "device_zones.changed", field: "selectedZoneIds" };
  await el.updateComplete;
  expect(input(el, "starting-zone", "room")!.checked).toBe(true);
  expect(zonesError(el).textContent).toBe(codeMessage("device_zones.changed"));
  await vi.waitFor(() => expect(el.shadowRoot!.activeElement).toBe(input(el, "shown-zone", "bar")));
  expect(save(el)!.disabled).toBe(false);
  expect(bottom(el)).toBe("");
  await userEvent.click(save(el)!);
  expect(saved).toHaveLength(2);
  expect(saved[1]).toEqual(saved[0]);
});

const zonesError = (el: HTMLElement) =>
  el.shadowRoot!.querySelector<HTMLElement>("[data-zones-error]")!;
const startError = (el: HTMLElement) =>
  el.shadowRoot!.querySelector<HTMLElement>("[data-start-error]")!;
const bottom = (el: HTMLElement) => el.shadowRoot!.querySelector("wt-form-actions")!.error;
const invalid = codeMessage("device_zones.invalid");

it("a refusal naming the zones goes beside them, the footer stays empty, and choosing a start leaves it", async () => {
  const { el } = await mount();
  el.refusal = { code: "device_zones.invalid", field: "selectedZoneIds" };
  await el.updateComplete;
  expect(zonesError(el).hidden).toBe(false);
  expect(zonesError(el).textContent).toBe(invalid);
  expect(startError(el).hidden).toBe(true);
  expect(bottom(el)).toBe("");
  await userEvent.click(input(el, "starting-zone", "room")!);
  expect(zonesError(el).textContent).toBe(invalid);
  expect(bottom(el)).toBe("");
  await userEvent.click(input(el, "shown-zone", "bar")!);
  expect(zonesError(el).hidden).toBe(true);
  expect(bottom(el)).toBe("");
});

it("a refusal naming the starting zone goes beside it, and changing which zones show leaves it", async () => {
  const { el } = await mount();
  el.refusal = { code: "device_zones.invalid", field: "startingZoneId" };
  await el.updateComplete;
  expect(startError(el).hidden).toBe(false);
  expect(startError(el).textContent).toBe(invalid);
  expect(zonesError(el).hidden).toBe(true);
  expect(bottom(el)).toBe("");
  await userEvent.click(input(el, "shown-zone", "room")!);
  expect(startError(el).textContent).toBe(invalid);
  expect(bottom(el)).toBe("");
  await userEvent.click(input(el, "shown-zone", "room")!);
  await userEvent.click(input(el, "starting-zone", "room")!);
  expect(startError(el).hidden).toBe(true);
  expect(bottom(el)).toBe("");
});

it("hiding the starting zone clears a refusal about the starting zone", async () => {
  const { el } = await mount();
  el.refusal = { code: "device_zones.invalid", field: "startingZoneId" };
  await el.updateComplete;
  await userEvent.click(input(el, "shown-zone", "bar")!);
  expect(startError(el).hidden).toBe(true);
});

it("a refusal naming a field the dialog does not show stays at the bottom through edits until the next save", async () => {
  const { el, saved } = await mount();
  el.refusal = { code: "device_zones.invalid", field: "profileId" };
  await el.updateComplete;
  expect(bottom(el)).toBe(invalid);
  expect(zonesError(el).hidden).toBe(true);
  expect(startError(el).hidden).toBe(true);
  await userEvent.click(input(el, "starting-zone", "room")!);
  await userEvent.click(input(el, "shown-zone", "bar")!);
  expect(bottom(el)).toBe(invalid);
  await userEvent.click(save(el)!);
  expect(saved).toHaveLength(1);
  expect(bottom(el)).toBe("");
});

it("a request refusal stays in the footer when a zone has its own error", async () => {
  const { el } = await mount();
  await userEvent.click(input(el, "shown-zone", "bar")!);
  await userEvent.click(save(el)!);
  el.refusal = { code: "device_zones.changed" };
  await el.updateComplete;
  expect(bottom(el)).toBe(codeMessage("device_zones.changed"));
  expect(input(el, "starting-zone", "room")!.getAttribute("aria-invalid")).toBe("true");
});

it("a refreshed scope preserves dirty choices and refuses a newly forbidden zone", async () => {
  const { el, saved } = await mount();
  expect(input(el, "starting-zone", "room")).toBeTruthy();
  await userEvent.click(input(el, "starting-zone", "room")!);
  el.style.setProperty("--wt-font-size-sm", "13px");
  el.style.setProperty("--wt-space-1", "5px");
  el.selection = { ...selection, snapshot: "narrowed", zones: [selection.zones[0]!] };
  await el.updateComplete;
  save(el)!.dispatchEvent(new Event("click"));
  await el.updateComplete;
  expect(saved).toEqual([]);
  expect(el.shadowRoot!.querySelector("[data-zones-error]")!.textContent).not.toBe("");
  expect(el.shadowRoot!.querySelector("[data-start-error]")!.textContent).not.toBe("");
  for (const [name, message] of [
    ["shown-zone", zonesError(el)],
    ["starting-zone", startError(el)],
  ] as const) {
    expect(input(el, name, "bar")!.getAttribute("aria-describedby")).toBe(message.id);
    expect(message.checkVisibility()).toBe(true);
    const { fontSize, marginTop } = getComputedStyle(message);
    expect({ fontSize, marginTop }, name).toEqual({ fontSize: "13px", marginTop: "5px" });
  }
  expect(input(el, "shown-zone", "room")!.disabled).toBe(false);
  await userEvent.click(input(el, "shown-zone", "room")!);
  await userEvent.click(input(el, "starting-zone", "bar")!);
  await userEvent.click(save(el)!);
  expect(saved).toEqual([
    { profileId: "profile", snapshot: "narrowed", selectedZoneIds: ["bar"], startingZoneId: "bar" },
  ]);
});

it("busy settings block a second submission and native field edits", async () => {
  const { el, saved } = await mount();
  expect(input(el, "starting-zone", "room")).toBeTruthy();
  await userEvent.click(input(el, "starting-zone", "room")!);
  el.busy = true;
  await el.updateComplete;
  expect(input(el, "shown-zone", "bar")!.disabled).toBe(true);
  save(el)!.dispatchEvent(new Event("click"));
  expect(saved).toEqual([]);
});

it("queued native changes cannot replace the selection while its save is busy", async () => {
  const { el, saved } = await mount();
  await userEvent.click(input(el, "starting-zone", "room")!);
  el.busy = true;
  const shown = input(el, "shown-zone", "bar")!;
  shown.checked = false;
  shown.dispatchEvent(new Event("change", { bubbles: true }));
  const start = input(el, "starting-zone", "bar")!;
  start.checked = true;
  start.dispatchEvent(new Event("change", { bubbles: true }));
  await el.updateComplete;
  expect(input(el, "shown-zone", "bar")!.checked).toBe(true);
  expect(input(el, "starting-zone", "room")!.checked).toBe(true);
  el.busy = false;
  await el.updateComplete;
  await userEvent.click(save(el)!);
  expect(saved).toEqual([
    {
      profileId: "profile",
      snapshot: "scope",
      selectedZoneIds: ["bar", "room"],
      startingZoneId: "room",
    },
  ]);
});

it("a nested close event cannot discard the zone editor's draft", async () => {
  const { el, saved } = await mount();
  await userEvent.click(input(el, "starting-zone", "room")!);
  input(el, "starting-zone", "room")!.dispatchEvent(
    new CustomEvent("wt-close", { bubbles: true, composed: true }),
  );
  await el.updateComplete;
  expect(el.open).toBe(true);
  expect(input(el, "starting-zone", "room")!.checked).toBe(true);
  await userEvent.click(save(el)!);
  expect(saved).toEqual([
    {
      profileId: "profile",
      snapshot: "scope",
      selectedZoneIds: ["bar", "room"],
      startingZoneId: "room",
    },
  ]);
});

it("an unfinished payment refusal does not promise an absent recovery link", async () => {
  const { el } = await mount();
  el.refusal = { code: "device.payment_in_progress" };
  await el.updateComplete;
  expect(bottom(el)).toBe("A card payment on this device is still in progress.");
});

it("keeps the Spanish Show heading and its required mark on one line", async () => {
  await page.viewport(390, 844);
  onTestFinished(() => page.viewport(414, 896));
  const { el } = await mount();
  setLocale("es");
  await el.updateComplete;
  const heading = el.shadowRoot!.getElementById("shown-heading")!;
  expect(heading.textContent).toContain(t("device_zones.show", "es"));
  const range = document.createRange();
  range.selectNodeContents(heading);
  const lines = new Set([...range.getClientRects()].map((box) => box.top));
  expect(lines.size).toBe(1);
});

it.each([
  [390, 844],
  [1024, 768],
] as const)(
  "at %i×%i keeps the zones field's error visible and pressable, with no red line above the buttons",
  async (width, height) => {
    await page.viewport(width, height);
    onTestFinished(() => page.viewport(414, 896));
    const { el } = await mount();
    el.refusal = { code: "device_zones.invalid", field: "selectedZoneIds" };
    await el.updateComplete;
    await el.shadowRoot!.querySelector("wt-form-actions")!.updateComplete;
    for (let at = 0; at < 4; at += 1) await new Promise(requestAnimationFrame);
    expect(zonesError(el).textContent).toBe(invalid);
    expect(zonesError(el).checkVisibility({ visibilityProperty: true })).toBe(true);
    const hit = hitAt(zonesError(el));
    expect(hit !== null && composedContains(zonesError(el), hit)).toBe(true);
    expect(bottom(el)).toBe("");
    expect(
      drawn(el.shadowRoot!, ".form-message").filter((line) =>
        line.checkVisibility({ visibilityProperty: true }),
      ),
    ).toEqual([]);
  },
);
