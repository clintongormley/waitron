import { afterEach, expect, it, vi } from "vitest";
import { page } from "vitest/browser";
import { cleanupWidgets, mountWidget } from "./test-helpers.js";
import type { TillShell } from "./till-shell.js";
import type { CounterFloorContext, FloorKitchenRow } from "./floor-bar.js";
import { currentLocale, setLocale } from "../i18n/t.js";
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
    starting?: boolean;
  } = {},
) {
  const { counterZones = [deli], floorKitchenRows = [] } = options;
  const allowedZoneCount = "allowedZoneCount" in options ? options.allowedZoneCount : 1;
  setLocale("es-ES");
  await page.viewport(390, 844);
  const { el } = await mountWidget<TillShell>("till-shell", {
    formFactor: "phone-portrait",
    activeScreen: options.starting ? undefined : "counter",
    starting: options.starting ?? false,
    operatorName: "Ana",
    counterZones,
    selectedCounterZoneId: counterZones[0]!.id,
    allowedZoneCount,
    floorKitchenRows,
    counterFloorContext: options.counterFloorContext,
  });
  await el.updateComplete;
  return el.shadowRoot!.querySelector<HTMLElement>("[data-floor-bar]")!;
}

it("names the device's only zone as plain bar text where the zone button was", async () => {
  const bar = await counterBar();
  expect(bar.querySelector("[data-floor-zone-chooser]")).toBeNull();
  const name = bar.querySelector<HTMLElement>("[data-floor-zone-name]")!;
  expect(name.textContent!.trim()).toBe(deli.name);
  expect(name.querySelector("button, wt-button, wt-icon, [aria-hidden]")).toBeNull();
  expect(name.textContent).not.toContain("⌃");
  const look = getComputedStyle(name);
  expect(look.fontSize).toBe("14px");
  expect(look.fontWeight).toBe(
    getComputedStyle(bar).getPropertyValue("--wt-font-weight-bold").trim(),
  );
  expect(look.color).toBe(getComputedStyle(bar).color);
  expect(look.backgroundColor).toBe("rgba(0, 0, 0, 0)");
  expect(look.borderStyle).toBe("none");
  const words = document.createRange();
  words.selectNodeContents(name);
  expect(words.getBoundingClientRect().left - bar.getBoundingClientRect().left).toBe(16);
  const menu = bar.querySelector<HTMLElement>("[data-test=more-menu]")!;
  expect(menu).not.toBeNull();
  expect(menu.getBoundingClientRect().left - name.getBoundingClientRect().right).toBe(8);
});

it("names the only zone while signing in starts, without the Floor view button", async () => {
  const bar = await counterBar({ starting: true });
  expect(bar.querySelector("[data-floor-zone-name]")?.textContent?.trim()).toBe(deli.name);
  expect(bar.querySelector("[data-floor-zone-chooser]")).toBeNull();
  expect(bar.querySelector("[data-view-toggle]")).toBeNull();
  expect(bar.querySelector("[data-test=more-menu]")).not.toBeNull();
  cleanupWidgets();
  const twoZones = await counterBar({
    starting: true,
    counterZones: [deli, { id: "bar", name: "Bar" }],
    allowedZoneCount: 2,
  });
  expect(twoZones.querySelector("[data-view-toggle]")).not.toBeNull();
});

it("cuts a long only zone's name on one line and keeps the bar's height", async () => {
  const twoZones = await counterBar({ counterZones: [deli, { id: "bar", name: "Bar" }] });
  const buttonBarHeight = twoZones.getBoundingClientRect().height;
  cleanupWidgets();
  const bar = await counterBar({
    counterZones: [
      { id: "deli", name: "Delicatessen counter for the village's own cured hams and cheeses" },
    ],
  });
  expect(bar.getBoundingClientRect().height).toBe(buttonBarHeight);
  const name = bar.querySelector<HTMLElement>("[data-floor-zone-name]")!;
  const look = getComputedStyle(name);
  expect(look.whiteSpace).toBe("nowrap");
  expect(look.textOverflow).toBe("ellipsis");
  expect(name.scrollWidth).toBeGreaterThan(name.clientWidth);
  expect(name.getBoundingClientRect().height).toBeLessThan(24);
});

it.each([
  ["two zones", { counterZones: [deli, { id: "bar", name: "Bar" }], allowedZoneCount: 2 }],
  ["a kitchen screen", { floorKitchenRows: [{ label: "Pase" }] }],
  [
    "a dining room shown too",
    {
      counterFloorContext: {
        zones: [{ id: "room", name: "Comedor", displayOrder: 0, closed: false }],
        tables: [],
        ready: [],
      },
    },
  ],
  ["a second zone the device may choose", { allowedZoneCount: 2 }],
  ["the device's zones not yet read", { allowedZoneCount: undefined }],
] as const)("keeps the zone button with %s", async (_, options) => {
  const bar = await counterBar(options);
  expect(bar.querySelector("[data-floor-zone-chooser]")).not.toBeNull();
  expect(bar.querySelector("[data-floor-zone-name]")).toBeNull();
});

it("updates the alert on the affected Counter's chooser row as its clock advances", async () => {
  vi.useFakeTimers({ toFake: ["Date", "setInterval", "clearInterval"] });
  const now = Date.parse("2026-12-05T10:00:00Z");
  vi.setSystemTime(now);
  try {
    const shop = { id: "shop", name: "Shop" };
    const bar = await counterBar({
      counterZones: [deli, shop],
      allowedZoneCount: 2,
      counterFloorContext: {
        zones: [],
        tables: [],
        ready: [],
        counters: [
          {
            ...shop,
            ready: [],
            preparing: 1,
            parked: 0,
            preparationTimings: [{ overdueAt: now - 1_000, forgottenAt: now + 20_000 }],
          },
        ],
      },
    });
    const dot = (id: string) =>
      bar.querySelector(`[data-floor-counter-zone="${id}"] [data-floor-alert-dot]`);
    expect(dot("shop")?.getAttribute("data-mark")).toBe("overdue");
    expect(dot("deli")).toBeNull();
    await vi.advanceTimersByTimeAsync(20_000);
    expect(dot("shop")?.getAttribute("data-mark")).toBe("forgotten");
  } finally {
    vi.useRealTimers();
  }
});
