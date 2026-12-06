import { actionSheetPart } from "@waitron/ui/src/test-helpers.js";
import { afterEach, expect, it, vi } from "vitest";
import { page, userEvent } from "vitest/browser";
import { SUPPORTED_LOCALES } from "@waitron/shared";
import {
  cleanupWidgets,
  declareTouchScreen,
  mountWidget,
  expectNoA11yViolations,
  loadPhoneFont,
  PHONE_FONT,
} from "./test-helpers.js";
import type { TillClockState } from "../api/attendance-api.js";
import type { ShellAffordance, TillShell } from "./till-shell.js";
import { currentLocale, setLocale, t } from "../i18n/t.js";
import "./till-shell.js";
import "../screens/till-floor-screen.js";

const locale = currentLocale();
afterEach(() => {
  cleanupWidgets();
  setLocale(locale);
});

it("opens the counter's checked zone list in the bottom bar and emits one selection under a real click", async () => {
  setLocale("en-GB");
  const { el } = await mountWidget<TillShell>("till-shell", {
    formFactor: "till",
    operatorName: "Ana",
    activeScreen: "counter",
    ...{
      counterZones: [
        { id: "bar", name: "Bar" },
        { id: "shop", name: "Shop" },
      ],
      selectedCounterZoneId: "bar",
    },
  });
  const bar = el.shadowRoot!.querySelector("[data-floor-bar]");
  expect(bar).not.toBeNull();
  expect(bar!.querySelector("[data-view-toggle]")).toBeNull();
  const menu = bar!.querySelector<HTMLElement>("[data-floor-zone-chooser]");
  expect(menu).not.toBeNull();
  await (menu as TillShell).updateComplete;
  expect(menu!.textContent).toContain("Bar");
  const arrow = menu!.querySelector(".floor-zone-trigger [aria-hidden]")!;
  expect(getComputedStyle(arrow).rotate).toBe("none");
  const changed = vi.fn();
  el.addEventListener("counter-zone-selected", changed);
  await userEvent.click(menu!.shadowRoot!.querySelector("button")!);
  await vi.waitFor(() => expect(getComputedStyle(arrow).rotate).toBe("180deg"));
  expect(menu!.querySelector('[data-floor-counter-zone="bar"]')!.getAttribute("aria-checked")).toBe(
    "true",
  );
  expect(
    menu!.querySelector('[data-floor-counter-zone="shop"]')!.getAttribute("aria-checked"),
  ).toBe("false");
  el.addEventListener("counter-zone-selected", () => {
    Object.assign(el, { selectedCounterZoneId: "shop" });
  });
  await userEvent.click(menu!.querySelector<HTMLElement>('[data-floor-counter-zone="shop"]')!);
  expect(changed).toHaveBeenCalledOnce();
  expect(changed.mock.calls[0]![0].detail).toEqual({ zoneId: "shop", counterFloor: true });
  expect(menu!.shadowRoot!.querySelector("[popover]")!.matches(":popover-open")).toBe(false);
  await el.updateComplete;
  await vi.waitFor(() => expect(getComputedStyle(arrow).rotate).toBe("none"));
  expect(menu!.textContent).toContain("Shop");
  Object.assign(el, { selectedCounterZoneId: "unavailable-counter" });
  await el.updateComplete;
  expect(menu!.textContent).toContain(t("floor.zones"));
  expect(menu!.textContent).not.toContain("unavailable-counter");
});

it.each([
  ["phone-portrait", "Choose zones for this device"],
  ["till", "Choose zones for this device"],
] as const)("keeps Counter's navigation in the bottom bar on a %s", async (formFactor, label) => {
  setLocale("en-GB");
  await page.viewport(799, 844);
  try {
    const { el } = await mountWidget<TillShell>("till-shell", {
      formFactor,
      activeScreen: "counter",
      operatorName: "Ana",
      counterZones: [{ id: "bar", name: "Bar" }],
      selectedCounterZoneId: "bar",
    });
    const root = el.shadowRoot!;
    const chooser = root.querySelector("[data-floor-bar] [data-floor-zone-chooser]")!;
    expect(
      chooser.querySelector("[data-open-device-zones] wt-menu-row")?.getAttribute("label"),
    ).toBe(label);
    expect(root.querySelector("header.head")).toBeNull();
    const bar = root.querySelector("[data-floor-bar]")!;
    const menu = bar.querySelector("wt-row-actions.floor-menu")!;
    const trigger = menu.shadowRoot!.querySelector("button")!;
    expect(bar.querySelector(".operator-label")).toBeNull();
    expect(bar.querySelector(':scope > [data-test="help-switch"]')).toBeNull();
    await userEvent.click(trigger);
    const help = () => root.querySelector('[data-test="help-switch"]');
    await vi.waitFor(() => expect(help()?.closest("wt-row-actions")).toBe(menu));
    const helpRow = page.getByText("Help", { exact: true });
    await expect.element(helpRow).toBeVisible();
    await page.viewport(800, 844);
    await vi.waitFor(() => expect(bar.querySelector(".operator-label")?.textContent).toBe("Ana"));
    await vi.waitFor(() => expect(helpRow.query()).toBeNull());
    await userEvent.keyboard("{Escape}");
    expect(trigger.matches(":focus")).toBe(true);
    expect(help()?.closest("[data-floor-bar]")).toBe(bar);
    expect(help()?.closest("wt-row-actions")).toBeNull();
    const helpButton = help()!.shadowRoot!.querySelector("button")!;
    expect(helpButton.getBoundingClientRect().width).toBe(trigger.getBoundingClientRect().width);
    expect(getComputedStyle(help()!).outlineStyle).toBe("solid");
  } finally {
    await page.viewport(1280, 900);
  }
});

it.each(["en-GB", "es-ES"] as const)(
  "keeps the active Counter top bar on one line at 390 px in %s",
  async (locale) => {
    setLocale(locale);
    const { innerWidth: width, innerHeight: height } = window;
    await page.viewport(390, 844);
    try {
      const { el } = await mountWidget<TillShell>("till-shell", {
        activeScreen: "counter",
        operatorName: "Ana García",
        affordances: ["expo"],
        transferAvailable: true,
        transferCount: 2,
      });
      const root = el.shadowRoot!;
      const tabs = root.querySelector<HTMLElement>(".head .tabs")!;
      expect(tabs.querySelectorAll(".tab")).toHaveLength(2);
      expect(tabs.scrollWidth).toBe(tabs.clientWidth);
      const counter = tabs.querySelector('.tab[aria-selected="true"]')!;
      const pass = root.querySelector(".expo")!;
      const more = root.querySelector('[data-test="more-menu"]')!;
      const middle = (control: Element) => {
        const { top, height } = control.getBoundingClientRect();
        return top + height / 2;
      };
      expect(middle(pass)).toBeCloseTo(middle(counter), 0);
      expect(middle(more)).toBeCloseTo(middle(counter), 0);
    } finally {
      await page.viewport(width, height);
    }
  },
);

it("keeps Pass visible without a scroll hint when Transfers moves to More", async () => {
  const { innerWidth: width, innerHeight: height } = window;
  await page.viewport(320, 844);
  try {
    const { el } = await mountWidget<TillShell>("till-shell", {
      formFactor: "till",
      activeScreen: "counter",
      operatorName: "Alex Morgan Smith Jones",
      transferAvailable: true,
      transferCount: 24,
      affordances: ["expo"],
    });
    el.style.width = "180px";
    const strip = el.shadowRoot!.querySelector<HTMLElement>(".counter-shortcuts")!;
    const pass = strip.querySelector("wt-button.expo")!;
    expect(pass).not.toBeNull();
    expect(pass.getBoundingClientRect().right).toBeLessThanOrEqual(
      strip.getBoundingClientRect().right + 0.5,
    );
    expect(strip.scrollWidth).toBe(strip.clientWidth);
    expect(getComputedStyle(strip).maskImage).toBe("none");
  } finally {
    await page.viewport(width, height);
  }
});

it("keeps a single counter a plain tab and hides selling screens outside the device selection", async () => {
  setLocale("en-GB");
  const { el } = await mountWidget<TillShell>("till-shell", {
    ...{ counterZones: [{ id: "bar", name: "Bar" }], showFloor: false },
  });
  const labels = () =>
    [...el.shadowRoot!.querySelectorAll('[role="tab"]')].map((e) => e.textContent!.trim());
  expect(labels()).toEqual(["Counter"]);
  expect(el.shadowRoot!.querySelector("[data-counter-zones]")).toBeNull();
  Object.assign(el, { showCounter: false, showFloor: true, activeScreen: "floor" });
  await el.updateComplete;
  expect(labels()).toEqual(["Floor"]);
  Object.assign(el, { showFloor: false });
  await el.updateComplete;
  expect(labels()).toEqual([]);
  Object.assign(el, { formFactor: "phone-portrait" });
  await el.updateComplete;
  expect(labels()).toEqual(["Floor"]);
});

it.each(["light", "dark"] as const)(
  "exposes the multiple-counter menu accessibly in %s",
  async (theme) => {
    const { el, host } = await mountWidget<TillShell>(
      "till-shell",
      {
        operatorName: "Ana",
        activeScreen: "counter",
        ...{
          counterZones: [
            { id: "bar", name: "Bar" },
            { id: "shop", name: "Shop" },
          ],
          selectedCounterZoneId: "bar",
        },
      },
      theme,
    );
    const menu = el.shadowRoot!.querySelector<HTMLElement>("[data-floor-zone-chooser]");
    expect(menu).not.toBeNull();
    await (menu as TillShell).updateComplete;
    await userEvent.click(page.elementLocator(menu!.shadowRoot!.querySelector("button")!));
    await expectNoA11yViolations(host);
  },
);

it.each(["light", "dark"] as const)("marks the selected till tab in %s", async (theme) => {
  const { el } = await mountWidget<TillShell>(
    "till-shell",
    {
      activeScreen: "floor",
      counterZones: [
        { id: "bar", name: "Bar" },
        { id: "shop", name: "Shop" },
      ],
    },
    theme,
  );
  const palette = getComputedStyle(el);
  const color = (token: string) => {
    const sample = document.createElement("span");
    sample.style.color = palette.getPropertyValue(token);
    return sample.style.color;
  };
  const underline = `${palette.getPropertyValue("--wt-field-line-width-active").trim()} solid ${color("--wt-color-primary")}`;
  const floor = el.shadowRoot!.querySelector<HTMLButtonElement>("button.tab")!;
  expect(floor.getAttribute("aria-pressed")).toBe("true");
  expect(getComputedStyle(floor).borderTopColor).toBe(color("--wt-color-border"));
  expect(getComputedStyle(floor, "::after").borderBlockEnd).toBe(underline);
  const counterTrigger = () =>
    el.shadowRoot!.querySelector("[data-counter-zones]")?.shadowRoot?.querySelector("button");
  expect(getComputedStyle(counterTrigger()!, "::after").borderBlockEndWidth).toBe("0px");

  const drill = document.createElement("div");
  drill.slot = "drill";
  el.append(drill);
  el.activeScreen = "counter";
  await vi.waitFor(() => {
    expect(counterTrigger()).toBeDefined();
    expect(getComputedStyle(counterTrigger()!, "::after").borderBlockEnd).toBe(underline);
  });

  el.counterZones = [];
  await el.updateComplete;
  const selectedTab = el.shadowRoot!.querySelector('.tab[aria-selected="true"]')!;
  expect(getComputedStyle(selectedTab, "::after").borderBlockEnd).toBe(underline);
});

it("a long counter menu follows a phone rotation and keeps its last zone reachable", async () => {
  await page.viewport(390, 844);
  try {
    const { el } = await mountWidget<TillShell>("till-shell", {
      operatorName: "Ana",
      activeScreen: "counter",
      counterZones: Array.from({ length: 20 }, (_, index) => ({
        id: `zone-${index}`,
        name: `Counter ${index}`,
      })),
      selectedCounterZoneId: "zone-0",
    });
    const menu = el.shadowRoot!.querySelector<HTMLElement>("[data-floor-zone-chooser]")!;
    await (menu as TillShell).updateComplete;
    const trigger = menu.shadowRoot!.querySelector("button")!;
    const popup = menu.shadowRoot!.querySelector<HTMLElement>("[popover]")!;
    await userEvent.click(trigger);
    const last = menu.querySelector<HTMLElement>('[data-floor-counter-zone="zone-19"]')!;
    await userEvent.keyboard("{End}{ArrowUp}");
    expect(last.matches(":focus")).toBe(true);
    await page.viewport(844, 390);
    await vi.waitFor(() => {
      const box = popup.getBoundingClientRect();
      expect(box.bottom).toBeLessThanOrEqual(
        el.shadowRoot!.querySelector("[data-floor-bar]")!.getBoundingClientRect().top,
      );
      expect(box.top).toBeGreaterThanOrEqual(0);
      expect(last.getBoundingClientRect().bottom).toBeLessThanOrEqual(box.bottom);
    });
    const selected: string[] = [];
    el.addEventListener("counter-zone-selected", (event) =>
      selected.push((event as CustomEvent<{ zoneId: string }>).detail.zoneId),
    );
    await userEvent.keyboard("{Enter}");
    expect(selected).toEqual(["zone-19"]);
    expect(menu.shadowRoot!.activeElement).toBe(trigger);
  } finally {
    await page.viewport(1280, 900);
  }
});

it("the handheld More menu keeps its host height cap below the bar after rotation", async () => {
  await page.viewport(390, 844);
  try {
    const { el } = await mountWidget<TillShell>("till-shell", {
      formFactor: "phone-portrait",
      operatorName: "Ana",
      activeScreen: "floor",
      affordances: ["find-bill", "schedule", "station"],
      canSwitchProfile: true,
    });
    const menu = el.shadowRoot!.querySelector<HTMLElement>('[data-test="more-menu"]')!;
    await (menu as TillShell).updateComplete;
    const trigger = menu.shadowRoot!.querySelector("button")!;
    const popup = menu.shadowRoot!.querySelector<HTMLElement>("[popover]")!;
    await userEvent.click(trigger);
    const portraitBottom = trigger.getBoundingClientRect().bottom;
    await page.viewport(844, 390);
    await vi.waitFor(() => {
      expect(trigger.getBoundingClientRect().bottom).not.toBe(portraitBottom);
    });
    await vi.waitFor(() => {
      expect(popup.getBoundingClientRect().top).toBeCloseTo(
        trigger.getBoundingClientRect().bottom + 4,
        0,
      );
      expect(popup.getBoundingClientRect().bottom).toBeLessThanOrEqual(innerHeight - 8);
      expect(popup.scrollHeight).toBeGreaterThan(popup.clientHeight);
    });
  } finally {
    await page.viewport(1280, 900);
  }
});

async function openHandheldMore(affordances: ShellAffordance[]) {
  const { el } = await mountWidget<TillShell>("till-shell", {
    formFactor: "phone-portrait",
    operatorName: "Ana",
    activeScreen: "floor",
    affordances,
  });
  const menu = el.shadowRoot!.querySelector<HTMLElement>('[data-test="more-menu"]')!;
  await (menu as TillShell).updateComplete;
  const trigger = menu.shadowRoot!.querySelector("button")!;
  const popup = menu.shadowRoot!.querySelector<HTMLElement>("[popover]")!;
  await userEvent.click(trigger);
  const resizeUntilTriggerMoves = async (width: number, height: number) => {
    const before = trigger.getBoundingClientRect().bottom;
    await page.viewport(width, height);
    await vi.waitFor(() => {
      expect(trigger.getBoundingClientRect().bottom).not.toBe(before);
    });
  };
  const underTrigger = () => {
    expect(popup.matches(":popover-open")).toBe(true);
    expect(popup.getBoundingClientRect().top).toBeCloseTo(
      trigger.getBoundingClientRect().bottom + 4,
      0,
    );
  };
  // A popup shorter than its cap keeps its size when the cap moves, so its own size observer does
  // not place it again.
  const expectPopupUnderTriggerBelowCap = () =>
    vi.waitFor(() => {
      expect(popup.scrollHeight).toBe(popup.clientHeight);
      underTrigger();
    });
  const expectPopupUnderTrigger = () => vi.waitFor(underTrigger);
  return {
    el,
    menu,
    popup,
    trigger,
    resizeUntilTriggerMoves,
    expectPopupUnderTriggerBelowCap,
    expectPopupUnderTrigger,
  };
}

it("a short handheld More menu follows ☰ through a rotation and back", async () => {
  await page.viewport(390, 844);
  // The vibrate switch makes More too tall for 844×480; this case is about a menu that fits.
  Object.defineProperty(navigator, "vibrate", { value: undefined, configurable: true });
  try {
    const more = await openHandheldMore([]);
    await more.resizeUntilTriggerMoves(844, 480);
    await more.expectPopupUnderTriggerBelowCap();
    await more.resizeUntilTriggerMoves(390, 844);
    await more.expectPopupUnderTriggerBelowCap();
  } finally {
    delete (navigator as { vibrate?: unknown }).vibrate;
    await page.viewport(1280, 900);
  }
});

it("a handheld More menu with the vibrate switch follows ☰ through a rotation and still reaches Log out", async () => {
  await page.viewport(390, 844);
  Object.defineProperty(navigator, "vibrate", { value: () => true, configurable: true });
  const forgetTouchScreen = declareTouchScreen();
  try {
    const more = await openHandheldMore([]);
    expect(more.menu.querySelector('[data-test="press-buzz-switch"]')).not.toBeNull();
    const logout = more.menu.querySelector<HTMLElement>("wt-button.logout")!;
    await more.resizeUntilTriggerMoves(844, 440);
    await vi.waitFor(() =>
      expect(more.popup.scrollHeight).toBeGreaterThan(more.popup.clientHeight),
    );
    await more.expectPopupUnderTrigger();
    logout.scrollIntoView({ block: "nearest" });
    await vi.waitFor(() => {
      const top = more.popup.getBoundingClientRect().top + more.popup.clientTop;
      const item = logout.getBoundingClientRect();
      expect(item.top).toBeGreaterThanOrEqual(top);
      expect(item.bottom).toBeLessThanOrEqual(top + more.popup.clientHeight);
      expect(item.bottom).toBeLessThanOrEqual(window.innerHeight);
    });
    await more.resizeUntilTriggerMoves(390, 844);
    await more.expectPopupUnderTrigger();
  } finally {
    delete (navigator as { vibrate?: unknown }).vibrate;
    forgetTouchScreen();
    await page.viewport(1280, 900);
  }
});

it("the handheld More menu follows ☰ when a wider window moves it", async () => {
  await page.viewport(390, 844);
  try {
    const more = await openHandheldMore(["find-bill", "schedule", "station"]);
    const row = more.menu.querySelector("wt-button.logout")!.shadowRoot!.querySelector("button")!;
    const barName = () => more.el.shadowRoot!.querySelector(".session > .operator");
    const moreName = () => more.menu.querySelector(".operator-label")?.textContent;
    row.focus();
    await more.resizeUntilTriggerMoves(1024, 768);
    await more.expectPopupUnderTriggerBelowCap();
    expect(row.matches(":focus")).toBe(true);
    expect(moreName()).toBe("Ana");
    expect(barName()).toBeNull();
    await userEvent.keyboard("{Escape}");
    await vi.waitFor(() => expect(barName()?.textContent?.trim()).toBe("Ana"));
    expect(more.trigger.matches(":focus")).toBe(true);

    await userEvent.click(more.trigger);
    row.focus();
    await more.resizeUntilTriggerMoves(390, 844);
    expect(row.matches(":focus")).toBe(true);
    expect(barName()?.textContent?.trim()).toBe("Ana");
    expect(moreName()).toBeUndefined();
    await userEvent.keyboard("{Escape}");
    await vi.waitFor(() => expect(moreName()).toBe("Ana"));
    expect(more.trigger.matches(":focus")).toBe(true);
  } finally {
    await page.viewport(1280, 900);
  }
});

it("keeps the Floor More sheet open through group changes and restores focus on Back", async () => {
  setLocale("en-GB");
  await page.viewport(390, 844);
  try {
    const { el } = await mountWidget<TillShell>("till-shell", {
      formFactor: "phone-portrait",
      activeScreen: "floor",
      operatorName: "Ana",
      clockAvailable: true,
      affordances: ["find-bill"],
      transferAvailable: true,
      transferCount: 0,
    });
    el.append(document.createElement("till-floor-screen"));
    const menu = await vi.waitFor(() => {
      const menu = el.shadowRoot!.querySelector("[data-floor-bar] wt-row-actions.floor-menu");
      expect(menu).not.toBeNull();
      return menu!;
    });
    const trigger = page.elementLocator(menu.shadowRoot!.querySelector("button")!);
    await trigger.click();
    const dialog = page.getByRole("dialog", { name: "More" });
    await expect.element(dialog, { timeout: 1_000 }).toBeVisible();
    const bills = page.getByRole("button", { name: /^Bills and cash/ });
    await expect.poll(() => bills.query(), { timeout: 1_000 }).not.toBeNull();
    expect(page.getByText("Waiting for you").query()).toBeNull();
    await expect
      .element(page.getByRole("button", { name: "My hours" }), { timeout: 1_000 })
      .toBeVisible();
    expect(page.getByRole("button", { name: "Find a bill", exact: true }).query()).toBeNull();
    await bills.click();
    const back = page.getByRole("button", { name: "Back" });
    await expect.poll(() => back.query()?.matches(":focus")).toBe(true);
    await expect
      .element(page.getByRole("button", { name: "Transfers None" }), { timeout: 1_000 })
      .toBeDisabled();
    await userEvent.keyboard("{Enter}");
    await expect.poll(() => bills.query()?.matches(":focus")).toBe(true);
    await bills.click();
    await userEvent.keyboard("{Escape}");
    expect(trigger.element().matches(":focus")).toBe(true);
    await userEvent.keyboard("{Enter}");
    await expect.element(bills, { timeout: 1_000 }).toBeVisible();
    await bills.click();
    const findBill = vi.fn();
    el.addEventListener("find-bill", findBill);
    await page.getByRole("button", { name: "Find a bill", exact: true }).click();
    expect(findBill).toHaveBeenCalledOnce();
    expect(menu.shadowRoot!.querySelector(":popover-open")).toBeNull();
    el.affordances = [];
    await trigger.click();
    await expect.element(dialog, { timeout: 1_000 }).toBeVisible();
    await expect.element(page.getByRole("button", { name: /^This device/ })).toBeVisible();
    expect(page.getByRole("button", { name: "Transfers None", exact: true }).query()).toBeNull();
  } finally {
    await page.viewport(1280, 900);
  }
});

it("keeps one Floor bar and returns focus to its buttons across resizing", async () => {
  setLocale("en-GB");
  await page.viewport(390, 844);
  try {
    const { el } = await mountWidget<TillShell>("till-shell", {
      formFactor: "phone-portrait",
      operatorName: "Ana",
      clockAvailable: true,
      clockState: {
        personId: "person",
        businessDay: "2026-11-26",
        state: "working",
        firstClockIn: false,
        shiftStart: null,
        breakStart: null,
        lastEntryId: "clock-in",
      },
      activeScreen: "floor",
      canCloseDrawer: true,
      transferAvailable: true,
      transferCount: 2,
    });
    const floor = document.createElement("till-floor-screen");
    floor.canChangeToday = true;
    floor.setAllZones = (all) => (floor.allZones = all);
    floor.zones = [
      {
        id: "room",
        name: "Dining room",
        displayOrder: 0,
        active: true,
        closed: false,
        closesAt: null,
        hasPlan: true,
        layoutSetName: "Dinner",
        layoutDue: null,
        serviceMode: "table_tab",
      },
    ];
    floor.zones = [...floor.zones, { ...floor.zones[0]!, id: "terrace", name: "Terrace" }];
    el.append(floor);
    const root = el.shadowRoot!;
    const bar = () => root.querySelector<HTMLElement>("[data-floor-bar]");
    await vi.waitFor(() => {
      expect(bar()).not.toBeNull();
      expect(root.querySelector(".head")).toBeNull();
    });
    expect(root.querySelectorAll('[data-test="more-menu"]')).toHaveLength(1);
    expect(bar()!.querySelector("[data-floor-zone-chooser]")!.textContent).toContain("Dining room");
    expect(bar()!.querySelector('[slot="badge"]')).toHaveProperty("count", 2);
    const trigger = bar()!
      .querySelector("[data-floor-zone-chooser]")!
      .shadowRoot!.querySelector("button")!;
    expect(trigger.getBoundingClientRect().height).toBeGreaterThanOrEqual(48);
    const more = () => root.querySelector<HTMLElement>('[data-test="more-menu"]')!;
    const openMore = () => userEvent.click(more().shadowRoot!.querySelector("button")!);
    const moreTrigger = more().shadowRoot!.querySelector("button")!;
    const clockAction = vi.fn();
    el.addEventListener("clock-action", clockAction);
    moreTrigger.focus();
    await userEvent.keyboard("{Enter}{Enter}");
    expect(clockAction).not.toHaveBeenCalled();
    for (const action of ["break-start", "out"]) {
      await userEvent.tab();
      const button = more().querySelector(`[data-clock-action="${action}"]`)!.shadowRoot!;
      expect(button.activeElement).toBe(button.querySelector("button"));
    }
    await userEvent.keyboard("{Escape}");
    expect(more().shadowRoot!.activeElement).toBe(moreTrigger);

    await openMore();
    const incoming = page.getByRole("button", { name: /^Incoming transfers.*2/ });
    await expect.poll(() => incoming.query(), { timeout: 1_000 }).not.toBeNull();
    expect(incoming.element().querySelector("wt-count-badge")?.tone).toBe("warning");
    const bills = page.getByRole("button", { name: /^Bills and cash/ });
    expect(bills.element().querySelector("small")?.textContent).toBe("cash, drawer, transfers");
    await bills.click();
    await expect
      .element(page.getByRole("button", { name: "Close the drawer" }), { timeout: 1_000 })
      .toBeVisible();
    await page.getByRole("button", { name: "Back", exact: true }).click();
    expect(more().querySelector("wt-menu-row:not([action], [divider]):empty")).toBeNull();
    const person = more().querySelector(".floor-operator-name")!;
    expect(person.closest("section")?.querySelector('[data-clock-action="out"]')).not.toBeNull();
    expect(more().querySelector('[data-menu-item="spares"]')).toBeNull();
    await userEvent.keyboard("{Escape}");
    await userEvent.click(trigger);
    const layout = page.getByRole("menuitem", { name: /^Dining room layout/ });
    await expect.poll(() => layout.query(), { timeout: 1_000 }).not.toBeNull();
    await userEvent.keyboard("{End}{ArrowUp}");
    expect(layout.element().matches(":focus")).toBe(true);
    await userEvent.keyboard("{Enter}");
    const back = page.getByRole("menuitem", { name: "Back", exact: true });
    await expect.poll(() => back.query()?.matches(":focus")).toBe(true);
    await expect
      .element(page.getByRole("menuitem", { name: "Taken off None" }), { timeout: 1_000 })
      .toBeDisabled();
    await userEvent.keyboard("{Escape}");
    await userEvent.click(trigger);
    await expect.element(layout).toBeVisible();
    expect(back.query()).toBeNull();
    await layout.click();
    await userEvent.keyboard("{Enter}");
    await expect.poll(() => layout.query()?.matches(":focus")).toBe(true);
    await userEvent.keyboard("{Enter}");
    floor.canChangeToday = false;
    const diningRoom = page.getByRole("menuitemradio", { name: "Dining room" });
    await expect.poll(() => diningRoom.query()?.matches(":focus")).toBe(true);
    expect(layout.query()).toBeNull();
    floor.canChangeToday = true;
    await expect.element(layout, { timeout: 1_000 }).toBeVisible();
    await layout.click();
    await userEvent.keyboard("{ArrowDown}{Enter}");
    const zoneMenu = floor.shadowRoot!.querySelector("till-floor-zone-menu")!;
    await vi.waitFor(() =>
      expect(zoneMenu.shadowRoot!.querySelector('[data-dialog="reset"]')).toHaveProperty(
        "open",
        true,
      ),
    );
    const originalBar = bar();
    await page.viewport(820, 844);
    expect(bar()).toBe(originalBar);
    const wideMenu = floor.shadowRoot!.querySelector("till-floor-zone-menu")!;
    expect(wideMenu).toBe(zoneMenu);
    expect(wideMenu.shadowRoot!.querySelector('[data-dialog="reset"]')).toHaveProperty(
      "open",
      true,
    );
    await userEvent.keyboard("{Escape}");
    await vi.waitFor(() =>
      expect(zoneMenu.shadowRoot!.querySelector('[data-dialog="reset"]')).toHaveProperty(
        "open",
        false,
      ),
    );
    await page.viewport(700, 844);
    await vi.waitFor(() => expect(bar()).not.toBeNull());
    expect(floor.shadowRoot!.querySelector(".actions [data-zone]")).toBeNull();
    expect(zoneMenu.shadowRoot!.querySelector("wt-row-actions")).toBeNull();
    expect(floor.shadowRoot!.querySelector(".zone-toolbar")).toBeNull();
    const zoneChooser = bar()!.querySelector<HTMLElement>("[data-floor-zone-chooser]")!;
    await userEvent.click(zoneChooser.shadowRoot!.querySelector("button")!);
    const selected = zoneChooser.querySelector<HTMLButtonElement>('[aria-checked="true"]')!;
    expect(selected.matches(":focus")).toBe(true);
    expect(selected.firstElementChild?.matches("[data-row-check]")).toBe(true);
    expect(getComputedStyle(selected.firstElementChild!).visibility).toBe("visible");
    await userEvent.keyboard("{ArrowDown}{Enter}");
    await expect
      .element(page.elementLocator(zoneChooser.shadowRoot!.querySelector("button")!))
      .toHaveAccessibleName("Terrace");
    await openMore();
    await page.viewport(800, 844);
    await userEvent.keyboard("{Escape}");
    expect(bar()).toBe(originalBar);
    expect(more().shadowRoot!.activeElement).toBe(moreTrigger);
    expect(floor.shadowRoot!.querySelector(".actions [data-zone]")).toBeNull();
    expect(floor.shadowRoot!.querySelector(".zone-toolbar")).toBeNull();
    expect(wideMenu.shadowRoot!.querySelector("wt-row-actions")).toBeNull();
    await page.viewport(700, 844);
    expect(more().shadowRoot!.activeElement).toBe(moreTrigger);
    floor.zones = [
      ...floor.zones,
      { ...floor.zones[0]!, id: "patio", name: "Patio", displayOrder: 1 },
    ];
    await floor.updateComplete;
    const zones = bar()!.querySelector("wt-row-actions[data-floor-zone-chooser]")!;
    await userEvent.click(zones.shadowRoot!.querySelector("button")!);
    await page.getByRole("menuitemradio", { name: "All zones", exact: true }).click();
    await userEvent.click(zones.shadowRoot!.querySelector("button")!);
    expect(page.getByRole("menuitem", { name: /^Terrace layout/ }).query()).toBeNull();
    await page.getByRole("menuitemradio", { name: "Terrace", exact: true }).click();
    await userEvent.click(zones.shadowRoot!.querySelector("button")!);
    await vi.waitFor(() => expect(zones.shadowRoot!.querySelector(":popover-open")).not.toBeNull());
    await page.viewport(800, 844);
    await userEvent.keyboard("{Escape}");
    expect(bar()).toBe(originalBar);
    expect(zones.shadowRoot!.activeElement).toBe(zones.shadowRoot!.querySelector("button"));
  } finally {
    await page.viewport(1280, 900);
  }
});

it.each([
  ["en-GB", "16:02", "Working since 17:02", "Clock out", 390, "since 17:02"],
  ["es-ES", "00:02", "Trabajando desde la 01:02", "Fichar salida", 320, "a la 01:02"],
  ["es-ES", "16:02", "Trabajando desde las 17:02", "Fichar salida", 360, "a las 17:02"],
] as const)(
  "shows the recorded start in narrow Floor More (%s, %s)",
  async (locale, utcTime, label, action, width, timePhrase) => {
    setLocale(locale);
    await page.viewport(width, 844);
    try {
      const clockState: TillClockState = {
        personId: "person",
        businessDay: "2026-11-26",
        state: "working",
        firstClockIn: false,
        lastEntryId: "entry",
        shiftStart: { eventAt: `2026-11-26T${utcTime}:00.000Z`, offsetMinutes: 60 },
        breakStart: null,
      };
      const { el } = await mountWidget<TillShell>("till-shell", {
        formFactor: "phone-portrait",
        operatorName: "Ana",
        activeScreen: "floor",
        clockAvailable: true,
        clockState,
      });
      el.append(document.createElement("till-floor-screen"));
      const more = () => el.shadowRoot!.querySelector<HTMLElement>(".floor-menu")!;
      await vi.waitFor(() => expect(more()).not.toBeNull());
      await userEvent.click(more().shadowRoot!.querySelector("button")!);
      await expect.element(page.getByRole("button", { name: t("hours.mine") })).toBeVisible();
      const start = page.getByText(label, { exact: true });
      expect(start.elements(), `visible clock-in label: ${label}`).toHaveLength(1);
      await expect.element(start).toBeVisible();
      const name = more().querySelector(".floor-operator-name")!;
      expect(start.element().getBoundingClientRect().top).toBeGreaterThanOrEqual(
        name.getBoundingClientRect().bottom,
      );
      expect(getComputedStyle(start.element()).fontSize).toBe("13px");
      const text = [...start.element().childNodes].find(
        (node): node is Text => node instanceof Text,
      )!;
      const time = document.createRange();
      time.setStart(text, text.length - timePhrase.length);
      time.setEnd(text, text.length);
      const lines = time.getClientRects();
      expect(lines, `${timePhrase} at ${width}px`).toHaveLength(1);
      expect(lines[0]!.right).toBeLessThanOrEqual(start.element().getBoundingClientRect().right);
      const clockActions = more().querySelector(".floor-clock-actions")!;
      expect(parseFloat(getComputedStyle(clockActions).paddingInlineStart)).toBeGreaterThan(0);
      const clockOut = page.getByRole("button", { name: action, exact: true });
      expect(clockOut.elements()).toHaveLength(1);

      for (const props of [
        { clockAvailable: false },
        { clockState: null },
        { clockState: { ...clockState, state: "out", shiftStart: null } },
        { clockState: { ...clockState, shiftStart: null } },
      ] as const) {
        Object.assign(el, { clockAvailable: true, clockState }, props);
        await el.updateComplete;
        expect(start.elements()).toHaveLength(0);
      }
      Object.assign(el, { clockState, operatorName: "" });
      await el.updateComplete;
      expect(start.elements()).toHaveLength(0);
      el.operatorName = "Ana";
      await el.updateComplete;
      const onAction = vi.fn();
      el.addEventListener("clock-action", onAction);
      await clockOut.click();
      expect(onAction).toHaveBeenCalledExactlyOnceWith(
        expect.objectContaining({ detail: { action: "out" } }),
      );
    } finally {
      await page.viewport(1280, 900);
    }
  },
);

it("aligns Counter choices with table zones and opens Shop once from the keyboard", async () => {
  setLocale("en-GB");
  const { innerWidth: width, innerHeight: height } = window;
  await page.viewport(390, 844);
  try {
    const { el } = await mountWidget<TillShell>("till-shell", {
      formFactor: "till",
      activeScreen: "floor",
      showCounter: true,
      ...{
        counterZones: [
          { id: "bar", name: "Bar" },
          { id: "shop", name: "Shop" },
        ],
        selectedCounterZoneId: "bar",
      },
    });
    const floor = document.createElement("till-floor-screen");
    floor.zones = [
      {
        id: "room",
        name: "Dining room",
        displayOrder: 0,
        active: true,
        closed: false,
        closesAt: null,
        hasPlan: true,
        layoutSetName: null,
        layoutDue: null,
        serviceMode: "table_tab",
      },
    ];
    el.append(floor);
    const chooser = await vi.waitFor(() => {
      const menu = el.shadowRoot!.querySelector("[data-floor-zone-chooser]");
      expect(menu).not.toBeNull();
      return menu!;
    });
    const selected = vi.fn();
    el.addEventListener("counter-zone-selected", selected);
    await userEvent.click(chooser.shadowRoot!.querySelector("button")!);
    const room = chooser.querySelector<HTMLButtonElement>('[data-floor-zone="room"]')!;
    const counterRows = Array.from(
      chooser.querySelectorAll("[data-floor-counter-zone] wt-menu-row"),
    );
    expect(counterRows.map((row) => row.getAttribute("label"))).toEqual(["Bar", "Shop"]);
    const roomLabel = room.querySelector("wt-menu-row")!.shadowRoot!.querySelector(".label")!;
    for (const row of counterRows) {
      const label = row.shadowRoot!.querySelector(".label")!;
      expect(label.getBoundingClientRect().left).toBe(roomLabel.getBoundingClientRect().left);
      expect(row.parentElement!.getBoundingClientRect().height).toBe(52);
    }
    expect(room.getAttribute("aria-checked")).toBe("true");
    room.focus();
    await userEvent.keyboard("{ArrowDown}{ArrowDown}");
    expect(chooser.querySelector('[role="menuitem"]:focus wt-menu-row')).toBe(counterRows[1]);
    await userEvent.keyboard("{Enter}");
    expect(selected).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({ detail: { zoneId: "shop", counterFloor: true } }),
    );
    expect(chooser.shadowRoot!.querySelector("[popover]")!.matches(":popover-open")).toBe(false);
    expect(el.shadowRoot!.querySelector(".head [data-counter-orders]")).toBeNull();
    expect(el.shadowRoot!.querySelector(".head [data-counter-zones]")).toBeNull();
  } finally {
    await page.viewport(width, height);
  }
});

it("walks from the last floor zone to the kitchen action with the arrow key", async () => {
  setLocale("en-GB");
  await page.viewport(390, 844);
  try {
    const { el } = await mountWidget<TillShell>("till-shell", {
      activeScreen: "floor",
      operatorName: "Ana",
      affordances: ["expo"],
      ...{ floorKitchenRows: [{ label: "Pass" }] },
    });
    const floor = document.createElement("till-floor-screen");
    floor.zones = [
      {
        id: "room",
        name: "Dining room",
        displayOrder: 0,
        active: true,
        closed: false,
        closesAt: null,
        hasPlan: true,
        layoutSetName: null,
        layoutDue: null,
        serviceMode: "table_tab",
      },
    ];
    el.append(floor);
    const chooser = await vi.waitFor(() => {
      const menu = el.shadowRoot!.querySelector("[data-floor-zone-chooser]");
      expect(menu).not.toBeNull();
      return menu!;
    });
    const opened = vi.fn();
    el.addEventListener("show-expo", opened);
    await userEvent.click(chooser.shadowRoot!.querySelector("button")!);
    const zone = chooser.querySelector<HTMLButtonElement>('[data-floor-zone="room"]')!;
    const kitchen = chooser.querySelector<HTMLButtonElement>("[data-floor-kitchen-row]")!;
    const nameInset = (row: HTMLButtonElement, name: string) => {
      const label = row.querySelector("wt-menu-row")?.shadowRoot?.querySelector(".label") ?? row;
      const text = Array.from(label.childNodes).find((node) => node.textContent === name)!;
      const range = document.createRange();
      range.selectNodeContents(text);
      return range.getBoundingClientRect().left - row.getBoundingClientRect().left;
    };
    expect(nameInset(zone, "Dining room")).toBe(44);
    expect(nameInset(kitchen, "Pass")).toBe(44);
    expect(getComputedStyle(zone).borderBlockEndWidth).toBe("1px");
    const kitchenHeading = chooser.querySelector("[data-menu-heading]")!;
    expect(getComputedStyle(kitchenHeading).borderBlockEndWidth).toBe("0px");
    expect(getComputedStyle(kitchen).borderBlockEndWidth).toBe("1px");
    zone.focus();
    await userEvent.keyboard("{ArrowDown}");
    expect(
      chooser.querySelector('[role="menuitem"]:focus wt-menu-row')?.getAttribute("label"),
    ).toBe("Pass");
    await userEvent.keyboard("{Enter}");
    expect(opened).toHaveBeenCalledOnce();
    expect(chooser.shadowRoot!.querySelector("[popover]")!.matches(":popover-open")).toBe(false);
  } finally {
    await page.viewport(1280, 900);
  }
});

it("still announces pending transfers with a floor chooser board open", async () => {
  setLocale("en-GB");
  const { el } = await mountWidget<TillShell>("till-shell", {
    formFactor: "phone-portrait",
    floorKitchenOpen: true,
    transferCount: 1,
  });
  const announcement = el.shadowRoot!.querySelector(
    '[role="status"][data-test="department-transfers-status"]',
  );
  expect(announcement?.textContent).toBe("Transfers (1 pending)");
});

it("shows the active language in the joined floor menu choice, draws its words as Theme's, draws no line under the back arrow and gives Log out no arrow", async () => {
  setLocale("en-GB");
  await page.viewport(390, 844);
  try {
    const { el } = await mountWidget<TillShell>("till-shell", {
      formFactor: "phone-portrait",
      operatorName: "Ana",
      activeScreen: "floor",
      loadLocales: async () => [...SUPPORTED_LOCALES],
      canSwitchProfile: true,
      floorProfileName: "Waiter",
    });
    el.append(document.createElement("till-floor-screen"));
    const more = () => el.shadowRoot!.querySelector<HTMLElement>(".floor-menu")!;
    await vi.waitFor(() => expect(more()).not.toBeNull());
    await userEvent.click(more().shadowRoot!.querySelector("button")!);
    const logout = more().querySelector(".logout")!.shadowRoot!.querySelector("button")!;
    expect(logout.querySelector('[part="chevron"]')).toBeNull();
    expect(getComputedStyle(logout).fontWeight).toBe("600");
    await page.getByRole("button", { name: /^This device/ }).click();
    await expect
      .element(page.getByRole("button", { name: "Profile Waiter", exact: true }), {
        timeout: 1_000,
      })
      .toBeVisible();
    const back = more().querySelector("[data-floor-layer-back]")!;
    expect(getComputedStyle(back).borderBlockEndWidth, "no line under the back arrow alone").toBe(
      "0px",
    );
    const theme = page.getByRole("radiogroup", { name: "Theme", exact: true });
    await expect.element(theme, { timeout: 1_000 }).toBeVisible();
    for (const choice of theme.getByRole("radio").elements()) {
      const style = getComputedStyle(choice);
      expect(style.fontWeight).toBe(style.getPropertyValue("--wt-font-weight-bold").trim());
    }
    const chooser = more().querySelector("wt-language-chooser")!;
    const language = page.getByRole("radiogroup", { name: "Language", exact: true });
    await expect.element(language, { timeout: 1_000 }).toBeVisible();
    await vi.waitFor(() => expect(language.getByRole("radio").elements()).toHaveLength(2));
    const [spanish, english] = language.getByRole("radio").elements();
    expect(spanish!.getAttribute("aria-checked")).toBe("false");
    expect(english!.getAttribute("aria-checked")).toBe("true");
    expect(chooser.shadowRoot!.querySelector("[aria-pressed]")).toBeNull();
    expect(spanish!.getBoundingClientRect().right).toBe(english!.getBoundingClientRect().left);
    const words = (radio: Element) => {
      const style = getComputedStyle(radio);
      return [style.fontSize, style.fontWeight];
    };
    const themeWords = words(theme.getByRole("radio").elements()[0]!);
    expect(themeWords[0]).toBe("14px");
    for (const radio of [spanish!, english!]) expect(words(radio)).toEqual(themeWords);
    expect(
      getComputedStyle(chooser.shadowRoot!.querySelector(".choice-group-label")!).fontSize,
    ).toBe("16px");
    const themeSelected = vi.fn();
    el.addEventListener("wt-theme-selected", themeSelected);
    await theme.getByRole("radio", { name: "Dark", exact: true }).click();
    expect(themeSelected).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({ detail: { choice: "dark" } }),
    );
  } finally {
    await page.viewport(1280, 900);
  }
});

it("picks a language in the Floor More sheet from the keyboard once, then closes it onto ☰", async () => {
  setLocale("en-GB");
  await page.viewport(390, 844);
  try {
    const { el } = await mountWidget<TillShell>("till-shell", {
      formFactor: "phone-portrait",
      operatorName: "Ana",
      activeScreen: "floor",
      loadLocales: async () => [...SUPPORTED_LOCALES],
    });
    el.append(document.createElement("till-floor-screen"));
    const more = () => el.shadowRoot!.querySelector<HTMLElement>(".floor-menu")!;
    await vi.waitFor(() => expect(more()).not.toBeNull());
    const trigger = more().shadowRoot!.querySelector("button")!;
    const open = () => more().shadowRoot!.querySelector("[popover]")!.matches(":popover-open");
    await userEvent.click(trigger);
    await page.getByRole("button", { name: /^This device/ }).click();
    const language = page.getByRole("radiogroup", { name: "Language", exact: true });
    await vi.waitFor(() => expect(language.getByRole("radio").elements()).toHaveLength(2));
    const picked = vi.fn();
    el.addEventListener("wt-locale-selected", picked);
    language
      .getByRole("radio", { name: /^English/ })
      .element()
      .focus();
    await userEvent.keyboard("{ArrowLeft}");
    expect(
      language
        .getByRole("radio")
        .elements()
        .find((radio) => radio.matches(":focus"))
        ?.getAttribute("value"),
    ).toBe("es-ES");
    expect(picked).not.toHaveBeenCalled();
    expect(open()).toBe(true);
    await userEvent.keyboard("{Enter}");
    expect(picked).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({ detail: { code: "es-ES" } }),
    );
    await vi.waitFor(() => expect(open()).toBe(false));
    expect(trigger.matches(":focus")).toBe(true);
  } finally {
    await page.viewport(1280, 900);
  }
});

it.each(["a click", "Enter"] as const)(
  "in the Floor More sheet, %s on the checked Theme asks nothing and keeps it open, and on the active language sends it once and closes it onto ☰",
  async (how) => {
    setLocale("en-GB");
    await page.viewport(390, 844);
    try {
      const { el } = await mountWidget<TillShell>("till-shell", {
        formFactor: "phone-portrait",
        operatorName: "Ana",
        activeScreen: "floor",
        loadLocales: async () => [...SUPPORTED_LOCALES],
      });
      el.append(document.createElement("till-floor-screen"));
      const more = () => el.shadowRoot!.querySelector<HTMLElement>(".floor-menu")!;
      await vi.waitFor(() => expect(more()).not.toBeNull());
      const trigger = more().shadowRoot!.querySelector("button")!;
      const open = () => more().shadowRoot!.querySelector("[popover]")!.matches(":popover-open");
      const pick = async (radio: HTMLElement) => {
        if (how === "a click") return userEvent.click(radio);
        radio.focus();
        await userEvent.keyboard("{Enter}");
      };
      await userEvent.click(trigger);
      await page.getByRole("button", { name: /^This device/ }).click();
      const theme = page.getByRole("radiogroup", { name: "Theme", exact: true });
      const language = page.getByRole("radiogroup", { name: "Language", exact: true });
      await vi.waitFor(() => expect(language.getByRole("radio").elements()).toHaveLength(2));
      const themeSelected = vi.fn();
      const picked = vi.fn();
      el.addEventListener("wt-theme-selected", themeSelected);
      el.addEventListener("wt-locale-selected", picked);
      const device = theme.getByRole("radio", { name: "Follow device", exact: true }).element();
      expect(device.getAttribute("aria-checked")).toBe("true");
      await pick(device as HTMLElement);
      expect(themeSelected).not.toHaveBeenCalled();
      expect(open()).toBe(true);
      const english = language.getByRole("radio", { name: /^English/ }).element();
      expect(english.getAttribute("aria-checked")).toBe("true");
      await pick(english as HTMLElement);
      expect(picked).toHaveBeenCalledExactlyOnceWith(
        expect.objectContaining({ detail: { code: "en-GB" } }),
      );
      await vi.waitFor(() => expect(open()).toBe(false));
      expect(trigger.matches(":focus")).toBe(true);
    } finally {
      await page.viewport(1280, 900);
    }
  },
);

it.each([
  ["light", 390, 844],
  ["dark", 700, 390],
  ["light", 1280, 900],
] as const)("docks sheets in %s at %i × %i", async (theme, width, height) => {
  setLocale("en-GB");
  await page.viewport(width, height);
  try {
    const { el, host } = await mountWidget<TillShell>(
      "till-shell",
      {
        activeScreen: "floor",
        operatorName: "Ana",
      },
      theme,
    );
    el.style.setProperty("--wt-page-padding", "8px");
    el.style.position = "fixed";
    el.style.inset = "8px";
    el.style.height = "auto";
    el.append(document.createElement("till-floor-screen"));
    const footer = await vi.waitFor(() => {
      const footer = el.shadowRoot!.querySelector<HTMLElement>("[data-floor-bar]");
      expect(footer).not.toBeNull();
      return footer!;
    });
    for (const selector of ["[data-floor-zone-chooser]", ".floor-menu"]) {
      const menu = footer.querySelector<HTMLElement>(selector)!;
      const trigger = menu.shadowRoot!.querySelector("button")!;
      await userEvent.click(trigger);
      const popup = menu.shadowRoot!.querySelector<HTMLElement>("[popover]")!;
      const sheet = actionSheetPart(popup, "sheet");
      const docked = (element: Element) =>
        expect(element.getBoundingClientRect().bottom).toBeCloseTo(
          footer.getBoundingClientRect().top,
          0,
        );
      docked(popup);
      await vi.waitFor(() => docked(sheet));
      const paint = getComputedStyle(sheet);
      expect(parseFloat(paint.borderTopLeftRadius)).toBeGreaterThan(0);
      expect(paint.borderTopRightRadius).toBe(paint.borderTopLeftRadius);
      expect([paint.borderBottomLeftRadius, paint.borderBottomRightRadius]).toEqual(["0px", "0px"]);
      expect(paint.borderBlockEndWidth).toBe("0px");
      expect(getComputedStyle(footer).borderBlockStartColor).toBe("rgba(0, 0, 0, 0)");
      expect(getComputedStyle(popup, "::after").content).toBe("none");
      expect(getComputedStyle(actionSheetPart(popup, "rows")).paddingBottom).toBe("0px");
      expect(getComputedStyle(popup).boxShadow).toBe("none");
      if (width === 390) {
        const lastRow = menu.querySelector<HTMLElement>(
          selector === ".floor-menu" ? ".logout" : "[data-open-device-zones]",
        )!;
        if (selector === ".floor-menu")
          expect(menu.querySelector('section[aria-label="Your time"]')).toBeNull();
        expect(lastRow.getBoundingClientRect().width).toBe(sheet.getBoundingClientRect().width);
        expect([
          selector,
          getComputedStyle(lastRow).borderBlockEndWidth,
          getComputedStyle(footer).borderBlockStartWidth,
        ]).toEqual([selector, "1px", "1px"]);
        const gutter = getComputedStyle(footer, "::after");
        expect(footer.getBoundingClientRect().bottom + parseFloat(gutter.height)).toBe(height);
        expect(gutter.backgroundColor).toBe(getComputedStyle(footer).backgroundColor);
        expect(getComputedStyle(footer).boxShadow).not.toBe("none");
      } else {
        const divider = getComputedStyle(footer, "::after");
        expect(divider.boxShadow).not.toBe("none");
        expect([divider.insetInlineStart, divider.insetInlineEnd]).toEqual(["-8px", "-8px"]);
        expect(getComputedStyle(popup).overflow).toBe("hidden");
        expect(paint.boxShadow).not.toBe("none");
        expect(sheet.getBoundingClientRect().top).toBeGreaterThanOrEqual(0);
        if (selector === ".floor-menu") {
          expect(sheet.getBoundingClientRect().right).toBeCloseTo(
            trigger.getBoundingClientRect().right,
            0,
          );
        }
      }
      if (selector === ".floor-menu") {
        const operator = menu.querySelector(".floor-operator")!;
        expect(getComputedStyle(operator.parentElement!).backgroundColor).toBe("rgba(0, 0, 0, 0)");
        expect(parseFloat(getComputedStyle(operator).paddingInlineStart)).toBeGreaterThan(0);
      }
      expect(trigger.getAttribute("aria-haspopup")).toBe("dialog");
      if (selector === "[data-floor-zone-chooser]") {
        await expect.element(page.elementLocator(sheet)).toHaveAccessibleName("Zones");
        if (width === 1280) {
          expect(
            menu.querySelector("[data-open-device-zones] wt-menu-row")!.getAttribute("label"),
          ).toBe("Choose zones for this device");
        }
      }
      await page.viewport(width, height + 24);
      await vi.waitFor(() => {
        docked(popup);
        docked(sheet);
      });
      await expectNoA11yViolations(host);
      await userEvent.click(footer.querySelector<HTMLElement>("[data-view-toggle], .operator")!);
      expect(popup.matches(":popover-open")).toBe(false);
      await vi.waitFor(() =>
        expect(getComputedStyle(footer).borderBlockStartColor).not.toBe("rgba(0, 0, 0, 0)"),
      );
      await page.viewport(width, height);
    }
  } finally {
    await page.viewport(1280, 900);
  }
});

it("puts the break actions in You and keeps End break above the floor bar", async () => {
  setLocale("en-GB");
  await page.viewport(390, 844);
  vi.useFakeTimers({ toFake: ["setInterval", "clearInterval"] });
  const now = Date.parse("2026-10-14T10:10:00Z");
  const clock = vi.spyOn(Date, "now").mockReturnValue(now);
  try {
    const state: TillClockState = {
      personId: "ana",
      state: "working",
      businessDay: "2026-10-14",
      lastEntryId: "in",
      firstClockIn: false,
      shiftStart: { eventAt: new Date(now - 70 * 60_000).toISOString(), offsetMinutes: 0 },
      breakStart: null,
    };
    const { el } = await mountWidget<TillShell>("till-shell", {
      activeScreen: "floor",
      formFactor: "phone-portrait",
      operatorName: "Ana",
      transferCount: 2,
      clockAvailable: true,
      clockState: state,
    });
    el.append(document.createElement("till-floor-screen"));
    const menu = await vi.waitFor(() => {
      const menu = el.shadowRoot!.querySelector(".floor-menu");
      expect(menu).toBeTruthy();
      return menu!;
    });
    const you = menu.querySelector('section[aria-label="You"]')!;
    const actions = () =>
      Array.from(you.querySelectorAll("[data-clock-action]"), (button) =>
        button.getAttribute("data-clock-action"),
      );
    expect(actions()).toEqual(["break-start", "out"]);
    const native = (action: string) =>
      you.querySelector(`[data-clock-action="${action}"]`)!.shadowRoot!.querySelector("button")!;
    await userEvent.click(menu.shadowRoot!.querySelector("button")!);
    expect(getComputedStyle(native("break-start")).borderTopWidth).toBe("1px");
    expect(getComputedStyle(native("break-start")).justifyContent).toBe("center");
    expect(native("break-start").getBoundingClientRect().height).toBe(46);
    expect(native("out").getBoundingClientRect().height).toBe(46);
    await userEvent.keyboard("{Escape}");
    expect(you.textContent).toContain("Working since");
    expect(you.textContent).toContain("1 h 10 min");
    clock.mockReturnValue(now + 60_000);
    await vi.advanceTimersByTimeAsync(20_000);
    await el.updateComplete;
    expect(you.textContent).toContain("1 h 11 min");

    const onBreak: TillClockState = {
      ...state,
      state: "on_break",
      lastEntryId: "break",
      breakStart: { eventAt: new Date(now - 11 * 60_000).toISOString(), offsetMinutes: 0 },
    };
    el.clockState = onBreak;
    await el.updateComplete;
    expect(actions()).toEqual(["break-end"]);
    const primary = getComputedStyle(el).getPropertyValue("--wt-color-primary").trim();
    await userEvent.click(menu.shadowRoot!.querySelector("button")!);
    const buttonColour = document.createElement("span");
    buttonColour.style.color = primary;
    el.append(buttonColour);
    expect(getComputedStyle(native("break-end")).backgroundColor).toBe(
      getComputedStyle(buttonColour).color,
    );
    await userEvent.keyboard("{Escape}");
    const strip = el.shadowRoot!.querySelector("[data-floor-break]")!;
    expect(strip.textContent).toContain("On a break · 12 min");
    const footer = el.shadowRoot!.querySelector("[data-floor-bar]")!;
    expect(footer.getBoundingClientRect().top - strip.getBoundingClientRect().bottom).toBe(8);
    const dot = menu.querySelector("[data-break-dot]")!.getBoundingClientRect();
    expect([dot.width, dot.height]).toEqual([10, 10]);
    expect(menu.querySelector("wt-count-badge")?.count).toBe(2);
    const dispatched = vi.fn();
    el.addEventListener("clock-action", dispatched);
    await userEvent.click(strip.querySelector<HTMLElement>("wt-button")!);
    expect(dispatched).toHaveBeenCalledWith(
      expect.objectContaining({ detail: { action: "break-end" } }),
    );

    el.clockState = null;
    await el.updateComplete;
    expect(you.querySelector("[data-clock-state]")?.textContent ?? "").toContain(
      "Clock state unknown",
    );
    expect(you.querySelector("[data-clock-retry]")).not.toBeNull();

    el.clockAvailable = false;
    el.clockState = onBreak;
    await el.updateComplete;
    expect(actions()).toEqual([]);
    expect(you.querySelector("[data-clock-state]")).toBeNull();
    expect(you.querySelector("[data-clock-retry]")).toBeNull();
    expect(el.shadowRoot!.querySelector("[data-floor-break]")).toBeNull();
    expect(menu.querySelector("[data-break-dot]")).toBeNull();
    const render = vi.spyOn(el, "render");
    await vi.advanceTimersByTimeAsync(60_000);
    expect(render).not.toHaveBeenCalled();
  } finally {
    clock.mockRestore();
    vi.useRealTimers();
    await page.viewport(1280, 900);
  }
});

async function mountShortCounterMore() {
  const { el } = await mountWidget<TillShell>("till-shell", {
    activeScreen: "counter",
    operatorName: "Ana Martin",
    formFactor: "phone-portrait",
    counterZones: [
      { id: "bar", name: "Bar" },
      { id: "shop", name: "Shop" },
    ],
    selectedCounterZoneId: "bar",
    clockAvailable: true,
    affordances: ["schedule", "find-bill"],
    transferAvailable: true,
    transferCount: 2,
    hoursApprovalCount: 3,
  });
  Object.assign(el.style, { position: "fixed", inset: "0", height: "auto" });
  const menu = await vi.waitFor(() => {
    const menu = el.shadowRoot!.querySelector("[data-floor-bar] wt-row-actions.floor-menu");
    expect(menu).not.toBeNull();
    return menu!;
  });
  return { el, menu, rows: actionSheetPart(menu.shadowRoot!, "rows") };
}

it("joins the Counter sheets to the bar with Log out in reach at 1024 × 640", async () => {
  const { innerWidth: width, innerHeight: height } = window;
  const font = await loadPhoneFont();
  try {
    await page.viewport(1024, 640);
    const { el, menu, rows } = await mountShortCounterMore();
    el.style.setProperty("--wt-font-family", PHONE_FONT);
    const bar = el.shadowRoot!.querySelector("[data-floor-bar]")!;
    const zones = bar.querySelector("[data-floor-zone-chooser]")!;
    const expectJoin = (control: Element) =>
      expect
        .poll(() => actionSheetPart(control.shadowRoot!).getBoundingClientRect().bottom)
        .toBeCloseTo(bar.getBoundingClientRect().top, 0);
    await userEvent.click(zones.shadowRoot!.querySelector("button")!);
    await expectJoin(zones);
    await userEvent.keyboard("{Escape}");
    await expect
      .poll(() => zones.shadowRoot!.querySelector("[popover]")!.matches(":popover-open"))
      .toBe(false);

    await userEvent.click(menu.shadowRoot!.querySelector("button")!);
    const sheet = actionSheetPart(menu.shadowRoot!, "sheet");
    await expectJoin(menu);
    const logout = menu.querySelector<HTMLElement>(".logout")!;
    expect.soft(sheet.getBoundingClientRect().top).toBeGreaterThanOrEqual(8);
    expect(logout.parentElement!.getBoundingClientRect().bottom).toBeLessThanOrEqual(
      rows.getBoundingClientRect().bottom,
    );
    const loggedOut = vi.fn();
    el.addEventListener("logout", loggedOut);
    await userEvent.click(logout);
    expect(loggedOut).toHaveBeenCalledOnce();
  } finally {
    document.fonts.delete(font);
    await page.viewport(width, height);
  }
});

it("shows which way Counter More can scroll when an open cash float arrives", async () => {
  const { innerWidth: width, innerHeight: height } = window;
  await page.viewport(1024, 588);
  try {
    const { el, menu, rows } = await mountShortCounterMore();
    let answer!: () => void;
    const pending = new Promise<void>((resolve) => {
      answer = resolve;
    });
    el.waiterFloat = {
      api: {
        readWaiterFloat: async () => {
          await pending;
          return {
            float: {
              floatId: "float",
              paymentCount: 0,
              taken: "10.00",
              guestCash: "0.00",
              expected: "10.00",
              canAdd: true,
              additions: [],
            },
          };
        },
      },
      session: 1,
      canMove: true,
    };
    await el.updateComplete;
    await userEvent.click(menu.shadowRoot!.querySelector("button")!);
    const mask = () => getComputedStyle(rows).maskImage;
    expect(mask()).toBe("none");

    answer();
    await expect.poll(() => rows.scrollHeight - rows.clientHeight).toBeGreaterThan(100);
    await expect.poll(mask).toContain("calc(100% - 24px)");
    const logout = menu.querySelector<HTMLElement>(".logout")!;
    await userEvent.wheel(rows, { delta: { y: 1200 } });
    await expect
      .poll(() => logout.getBoundingClientRect().bottom)
      .toBeLessThanOrEqual(rows.getBoundingClientRect().bottom);
    expect(mask()).toContain("24px");
    await expect.poll(mask).not.toContain("calc(100% - 24px)");
    const loggedOut = vi.fn();
    el.addEventListener("logout", loggedOut);
    await userEvent.click(logout);
    expect(loggedOut).toHaveBeenCalledOnce();
  } finally {
    await page.viewport(width, height);
  }
});
