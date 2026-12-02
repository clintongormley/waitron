import { afterEach, expect, it } from "vitest";
import { page } from "vitest/browser";
import { cleanupWidgets, mountWidget, floorRoomControls } from "../widgets/test-helpers.js";
import { currentLocale, setLocale } from "../i18n/t.js";
import type { FloorZone } from "../api/floor-api.js";
import type { TillFloorScreen } from "./till-floor-screen.js";
import "./till-floor-screen.js";

const originalLocale = currentLocale();
const originalWidth = innerWidth,
  originalHeight = innerHeight;
const zone = (id: string, over: Partial<FloorZone> = {}): FloorZone => ({
  id,
  name: id,
  displayOrder: 0,
  active: true,
  closed: false,
  closesAt: null,
  hasPlan: false,
  layoutSetName: null,
  layoutDue: null,
  serviceMode: "table_tab",
  ...over,
});
afterEach(async () => {
  cleanupWidgets();
  setLocale(originalLocale);
  await page.viewport(originalWidth, originalHeight);
});

it("a zone without a plan starts in list view", async () => {
  setLocale("en-GB");
  const { el } = await mountWidget<TillFloorScreen>("till-floor-screen", {
    zones: [zone("Terrace")],
  });
  // At this file's phone width the toggle is the zone menu's first item.
  const menu = el.shadowRoot!.querySelector("till-floor-zone-menu")!;
  await menu.updateComplete;
  expect(menu.shadowRoot!.querySelector('[data-menu-item="view"]')?.textContent?.trim()).toBe(
    "Map",
  );
  expect(el.shadowRoot!.querySelector("wt-floor-map")).toBeNull();
});

it("starts on the selected table zone, rejects a counter URL, and follows an explicit new start", async () => {
  setLocale("en-GB");
  history.replaceState(null, "", "/pos/tabs/floor/zone/Counter");
  const { el } = await mountWidget<TillFloorScreen>("till-floor-screen", {
    zones: [zone("Room"), zone("Terrace", { closed: true })],
    ...{ selectedZoneId: "Terrace" },
  });
  const picked = async () =>
    (await floorRoomControls(el))
      .querySelector('[data-floor-zone][aria-checked="true"]')
      ?.getAttribute("data-floor-zone");
  expect(
    [...(await floorRoomControls(el)).querySelectorAll("[data-floor-zone]")].map((e) =>
      e.getAttribute("data-floor-zone"),
    ),
  ).toEqual(["Room", "Terrace"]);
  expect(await picked()).toBe("Terrace");
  expect(
    (await floorRoomControls(el))
      .querySelector('[data-floor-zone="Terrace"] wt-menu-row')!
      .getAttribute("label"),
  ).toContain("Closed");
  (await floorRoomControls(el)).querySelector<HTMLElement>('[data-floor-zone="Room"]')!.click();
  await el.updateComplete;
  expect(await picked()).toBe("Room");
  Object.assign(el, { selectedZoneId: "Room" });
  await el.updateComplete;
  Object.assign(el, { selectedZoneId: "Terrace" });
  await el.updateComplete;
  expect(await picked()).toBe("Terrace");
  el.zones = [zone("Room")];
  await el.updateComplete;
  expect(el.shadowRoot!.querySelector("wt-floor-map")).toBeNull();
});
