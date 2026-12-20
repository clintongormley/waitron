import { afterEach, expect, it } from "vitest";
import { page } from "vitest/browser";
import { cleanupWidgets, mountWidget } from "./test-helpers.js";
import { counterReadyZones } from "../state/counter-ready.js";
import type { CounterZoneSummary } from "../state/counter-zone-summaries.js";
import "../screens/till-floor-screen.js";
import type { TillShell } from "./till-shell.js";
import type { CounterFloorContext, FloorKitchenRow } from "./floor-bar.js";
import { currentLocale, setLocale, t } from "../i18n/t.js";
import "./till-shell.js";

const locale = currentLocale();
const { innerWidth: width, innerHeight: height } = window;
afterEach(async () => {
  cleanupWidgets();
  setLocale(locale);
  await page.viewport(width, height);
});

const deli = { id: "deli", name: "Delicatessen counter" };

async function counterBar(
  options: {
    counterZones?: readonly { id: string; name: string }[];
    allowedZoneCount?: number;
    floorKitchenRows?: readonly FloorKitchenRow[];
    counterFloorContext?: CounterFloorContext;
    floorCounters?: readonly CounterZoneSummary[];
    starting?: boolean;
    /** Shows a counter's list, as the Counter screen marks itself. */
    counterList?: boolean;
  } = {},
) {
  const { counterZones = [deli], floorKitchenRows = [] } = options;
  const allowedZoneCount = "allowedZoneCount" in options ? options.allowedZoneCount : 1;
  setLocale("es-ES");
  await page.viewport(390, 844);
  const { el } = await mountWidget<TillShell>("till-shell", {
    formFactor: "phone-portrait",
    activeScreen: options.starting ? undefined : options.floorCounters ? "floor" : "counter",
    starting: options.starting ?? false,
    operatorName: "Ana",
    counterZones,
    selectedCounterZoneId: counterZones[0]!.id,
    allowedZoneCount,
    floorKitchenRows,
    counterFloorContext: options.counterFloorContext,
  });
  if (options.floorCounters) {
    const floor = document.createElement("till-floor-screen");
    floor.counterCards = options.floorCounters;
    floor.counterReady = counterReadyZones(options.floorCounters);
    el.append(floor);
    await floor.updateComplete;
  }
  if (options.counterList) {
    const list = document.createElement("till-counter-screen");
    list.toggleAttribute("data-counter-floor", true);
    el.append(list);
    el.requestUpdate();
  }
  await el.updateComplete;
  return el.shadowRoot!.querySelector<HTMLElement>("[data-floor-bar]")!;
}

it.each(["counter", "floor", "bills"] as const)(
  "shows the shared bar and marks the current destination on %s",
  async (screen) => {
    const bar = await counterBar({
      floorCounters: screen === "floor" ? [] : undefined,
      counterList: screen !== "floor",
      counterFloorContext: { zones: [], tables: [], ready: [], bills: screen === "bills" },
    });
    expect(
      [...bar.querySelectorAll(":scope > button")].map((button) => button.textContent?.trim()),
    ).toEqual([
      t("tab.floor", "es-ES"),
      t("table.view_menu", "es-ES"),
      t("table.bills_title", "es-ES"),
    ]);
    expect(bar.querySelector('[aria-current="page"]')?.textContent?.trim()).toBe(
      screen === "bills" ? t("table.bills_title", "es-ES") : t("tab.floor", "es-ES"),
    );
    expect(bar.querySelector("[data-test=more-menu]")).not.toBeNull();
    expect(bar.querySelector("[data-floor-zone-chooser], [data-view-toggle]")).toBeNull();
  },
);

it("counts only zones in a counter list's paging dots, never the kitchen or To collect rows", async () => {
  const kitchen = [
    { label: "Pase" },
    { label: "Para recoger", stationId: "collect", words: "2 orders" },
  ];
  const bar = await counterBar({
    counterZones: [deli, { id: "bar", name: "Bar" }],
    allowedZoneCount: 3,
    floorKitchenRows: kitchen,
    counterFloorContext: {
      zones: [{ id: "room", name: "Comedor", displayOrder: 0, closed: false }],
      tables: [],
      ready: [],
    },
    counterList: true,
  });
  expect(bar.querySelector("[data-floor-kitchen-row]")).toBeNull();
  const controls = bar.closest(".floor-controls")!;
  expect(controls.querySelectorAll("[data-zone-dot]")).toHaveLength(4);
});

it("pages from a single counter back to All zones in Bills", async () => {
  const bar = await counterBar({
    counterList: true,
    counterFloorContext: { zones: [], tables: [], ready: [], bills: true },
  });
  const controls = bar.closest(".floor-controls")!;
  expect(controls.querySelectorAll("[data-zone-dot]")).toHaveLength(2);
  const selected: unknown[] = [];
  (bar.getRootNode() as ShadowRoot).host.addEventListener("select-floor-zone", (event) =>
    selected.push((event as CustomEvent).detail),
  );
  controls.querySelector<HTMLButtonElement>("[data-page-next]")!.click();
  expect(selected).toEqual([null]);
});
