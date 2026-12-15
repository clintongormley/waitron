import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { page, userEvent } from "vitest/browser";
import { setHelpMode } from "@waitron/ui";
import { openStationSettings } from "../../test/station-settings.js";
import type { WtHelpTooltip } from "@waitron/ui";
import type { StationThresholds } from "@waitron/shared";
import type { StationQueueGroup, TillApi } from "../api/client.js";
import type { DeviceStationScreen } from "../api/kitchen-api.js";
import { helpBadgeLabel, helpEn, helpEs } from "../i18n/help-strings.js";
import { currentLocale, setLocale, t } from "../i18n/t.js";
import {
  cleanupWidgets,
  mountWidget,
  resetPage,
  segmentedButton,
} from "../widgets/test-helpers.js";
import "./till-station-screen.js";
import type { TillStationScreen } from "./till-station-screen.js";

const THRESHOLDS: StationThresholds = {
  warmAfterMinutes: 5,
  overdueAfterMinutes: 10,
  forgottenAfterMinutes: 15,
};
const SENT = "2026-08-17T10:00:00.000Z";

function queue(orderId: string, itemId: string, name: string): StationQueueGroup[] {
  return [
    {
      dining: "eat_in",
      kitchenNote: null,
      orderId,
      orderNumber: 5,
      label: null,
      queuedAt: SENT,
      status: "placed",
      thresholds: THRESHOLDS,
      bumpMode: "line",
      items: [
        {
          allergy: null,
          id: itemId,
          workingOrderLineId: `wol-${itemId}`,
          state: "queued",
          name,
          quantity: "1.000",
          course: null,
          firedAt: SENT,
          phase: "waiting",
          requestedAt: SENT,
          readyAt: null,
          passControlled: false,
          queuedAt: SENT,
        },
      ],
    },
  ];
}

const station = (id: string, name: string, groups: StationQueueGroup[]) => ({
  id,
  name,
  available: true as const,
  today: { open: true, isDefault: false, byHand: null, sendsTo: null, why: "open" as const },
  queue: groups,
  notices: [],
  printersDown: [],
});

const twoStations: DeviceStationScreen = {
  canControl: true,
  stations: [
    station("st-1", "Cocina", queue("wo-1", "ti-1", "Paella")),
    station("st-2", "Barra", queue("wo-2", "ti-2", "Vino")),
  ],
};
const oneStation: DeviceStationScreen = { canControl: true, stations: [twoStations.stations[0]!] };

const DEVICE = "dev-help";
const viewKey = `waitron.stationScreenView.${DEVICE}`;

let locale = currentLocale();
beforeEach(async () => {
  locale = currentLocale();
  setLocale("en");
  localStorage.removeItem(viewKey);
  await page.viewport(1280, 900);
});
afterEach(async () => {
  setHelpMode(false);
  cleanupWidgets();
  localStorage.removeItem(viewKey);
  setLocale(locale);
  await resetPage();
});

async function mount(screen: DeviceStationScreen = twoStations) {
  const api = {
    getDeviceStationScreen: vi.fn().mockResolvedValue(screen),
    deviceAdvance: vi.fn().mockResolvedValue(undefined),
  } as unknown as TillApi;
  const { el, host } = await mountWidget<TillStationScreen>("till-station-screen", {
    api,
    deviceMode: true,
    deviceId: DEVICE,
    initialDeviceStation: screen,
    deviceHeader: { loadLocales: async () => [], canChooseDevice: false },
  });
  // The till's shell sets the badge's size; a screen mounted alone takes the dashboard's.
  host.style.setProperty("--wt-help-badge-target", "32px");
  host.style.setProperty("--wt-help-badge-size", "24px");
  await settle(el);
  await openStationSettings(el);
  await settle(el);
  return el;
}

const shadow = (el: TillStationScreen) => el.shadowRoot!;
const layout = (el: TillStationScreen) =>
  shadow(el).querySelector<HTMLElement>("[data-station-layout]");
/** The screen's own badges, not the ones inside its boards. */
const screenBadges = (el: TillStationScreen) => [
  ...shadow(el).querySelectorAll<WtHelpTooltip>("wt-help-tooltip"),
];
const mergeBadge = (el: TillStationScreen, label: string) =>
  shadow(el).querySelector<WtHelpTooltip>(`wt-help-tooltip[aria-label="${helpBadgeLabel(label)}"]`);
const isOpen = (badge: WtHelpTooltip) =>
  badge.shadowRoot!.querySelector<HTMLElement>("[popover]")!.matches(":popover-open");
const rect = (box: Element) => {
  const { left, top, width, height } = box.getBoundingClientRect();
  return { left, top, width, height };
};
const tabs = (el: TillStationScreen) => shadow(el).querySelector("wt-tabs.station-tabs");

async function settle(el: TillStationScreen): Promise<void> {
  await new Promise((resolve) => setTimeout(resolve, 0));
  await el.updateComplete;
  for (const badge of screenBadges(el)) await badge.updateComplete;
  await new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));
}

async function helpOn(el: TillStationScreen): Promise<void> {
  setHelpMode(true);
  await settle(el);
}

describe("the station screen's Stations layout badge", () => {
  it.each([
    { lang: "en", text: helpEn },
    { lang: "es", text: helpEs },
  ])(
    "with help on, the layout choice has a badge with two controlled stations, and its box says what it does ($lang)",
    async ({ lang, text }) => {
      setLocale(lang);
      const el = await mount();
      await helpOn(el);
      expect(tabs(el)).not.toBeNull();
      const badge = mergeBadge(el, t("station.settings_layout"))!;
      expect(badge).not.toBeNull();
      expect(badge.mode).toBe("help-mode");
      expect(badge.getAttribute("aria-label")).toBe(
        text["help.badge_label"].replace("{part}", t("station.settings_layout")),
      );
      expect(badge.textContent).toBe(text["help.kitchen.merge"]);
      expect(layout(el)!.contains(badge)).toBe(false);
      expect(badge.getBoundingClientRect().width).toBeGreaterThan(0);
      await userEvent.click(badge.shadowRoot!.querySelector("button")!);
      expect(isOpen(badge)).toBe(true);
    },
  );

  it("none with one station", async () => {
    const el = await mount(oneStation);
    await helpOn(el);
    expect(layout(el)).toBeNull();
    expect(screenBadges(el)).toEqual([]);
  });

  it("a tap on the badge does not switch the view", async () => {
    const el = await mount();
    await helpOn(el);
    const badge = mergeBadge(el, t("station.settings_layout"))!;
    await userEvent.click(badge.shadowRoot!.querySelector("button")!);
    await settle(el);
    expect(isOpen(badge)).toBe(true);
    expect(tabs(el)).not.toBeNull();
    expect(
      segmentedButton(shadow(el), "[data-station-layout]", "tabs")?.getAttribute("aria-checked"),
    ).toBe("true");
  });

  it("switches to Merged with help on and keeps the badge on the choice", async () => {
    const el = await mount();
    await helpOn(el);
    const sheet = shadow(el).querySelector("wt-step-sheet")!;
    const anchor = sheet.anchor;
    await userEvent.click(segmentedButton(shadow(el), "[data-station-layout]", "merged")!);
    await settle(el);
    expect(tabs(el)).toBeNull();
    expect(
      segmentedButton(shadow(el), "[data-station-layout]", "merged")?.getAttribute("aria-checked"),
    ).toBe("true");
    expect(mergeBadge(el, t("station.settings_layout"))).not.toBeNull();
    expect(anchor?.isConnected).toBe(true);
    expect(sheet.anchor).toBe(anchor);
    await userEvent.click(sheet.shadowRoot!.querySelector("[part=back]")!);
    await settle(el);
    expect(shadow(el).querySelector("wt-step-sheet")).toBeNull();
  });

  it("the layout control is the same size and place with help off and on", async () => {
    const el = await mount();
    const off = rect(layout(el)!);
    for (const badge of screenBadges(el)) expect(badge.getBoundingClientRect().width).toBe(0);
    await helpOn(el);
    expect(rect(layout(el)!)).toEqual(off);
  });
});
