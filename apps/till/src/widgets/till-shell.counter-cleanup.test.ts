import { afterEach, expect, it, onTestFinished, vi } from "vitest";
import { page, userEvent } from "vitest/browser";
import { currentLocale, setLocale } from "../i18n/t.js";
import { cleanupWidgets, mountWidget } from "./test-helpers.js";
import { TillShell } from "./till-shell.js";
import type { WtRowActions } from "@waitron/ui";

afterEach(cleanupWidgets);

it.each([
  [390, "en-GB"],
  [1280, "en-GB"],
  [390, "es-ES"],
  [1280, "es-ES"],
] as const)(
  "keeps Pass, Help and More in reach at %i in %s, with Transfers in More",
  async (width, locale) => {
    const before = { width: innerWidth, height: innerHeight, locale: currentLocale() };
    await page.viewport(width, 844);
    setLocale(locale);
    try {
      const { el } = await mountWidget<TillShell>("till-shell", {
        formFactor: "till",
        operatorName: "Alex Morgan Smith Jones",
        transferAvailable: true,
        transferCount: 2,
        affordances: ["find-bill", "station", "expo", "schedule"],
        canSwitchProfile: true,
        loadLocales: async () => [{ code: "en-GB", label: "English" }],
      });
      const root = el.shadowRoot!;
      expect(root.querySelector("[data-counter-orders]")).toBeNull();
      expect(root.querySelector(".till-strip [data-open-transfers]")).toBeNull();
      expect(root.querySelector(".till-strip .expo")).not.toBeNull();
      const operatorLocation = width < 800 ? '[data-test="more-menu"]' : ".operator-menu";
      expect(root.querySelector(`${operatorLocation} .operator-label`)?.textContent).toBe(
        "Alex Morgan Smith Jones",
      );
      const more = root.querySelector<WtRowActions>('[data-test="more-menu"]')!;
      expect(more).not.toBeNull();
      const transfers = more.querySelector("[data-open-transfers]");
      expect(transfers).not.toBeNull();
      expect(transfers!.closest("wt-menu-row")!.previousElementSibling).toBe(
        more.querySelector(".find-bill"),
      );
      expect(more.querySelector(".schedule")).not.toBeNull();
      expect(more.querySelector(".profile")).not.toBeNull();
      expect(more.querySelector("wt-language-chooser")).not.toBeNull();
      expect(more.querySelector(".settings")).not.toBeNull();
      expect(more.querySelector(".logout")).not.toBeNull();
      expect(root.querySelector(".equipment")).toBeNull();
      expect(root.querySelector(".station")).toBeNull();
      expect(root.querySelector(".allergens")).toBeNull();
      await more.updateComplete;
      const moreTrigger = more.shadowRoot!.querySelector("button")!;
      const help = root.querySelector("wt-help-switch")!;
      await help.updateComplete;
      for (const trigger of [moreTrigger, help.shadowRoot!.querySelector("button")!]) {
        const box = trigger.getBoundingClientRect();
        expect(box.width).toBeGreaterThanOrEqual(44);
        expect(box.left).toBeGreaterThanOrEqual(0);
        expect(box.right).toBeLessThanOrEqual(innerWidth);
      }
      expect(document.documentElement.scrollWidth).toBeLessThanOrEqual(innerWidth);
      await userEvent.click(moreTrigger);
      expect(more.shadowRoot!.querySelector("[popover]")!.matches(":popover-open")).toBe(true);
      await userEvent.keyboard("{Escape}");
      await vi.waitFor(() =>
        expect(more.shadowRoot!.querySelector("[popover]")!.matches(":popover-open")).toBe(false),
      );
      el.canSwitchProfile = false;
      el.showCounter = false;
      el.affordances = [];
      await el.updateComplete;
      expect(more.querySelector(".profile")).toBeNull();
      expect(root.querySelector("[data-counter-orders]")).toBeNull();
      expect(root.querySelector(".expo")).toBeNull();
      expect(more.querySelector(".schedule")).toBeNull();
    } finally {
      setLocale(before.locale);
      await page.viewport(before.width, before.height);
    }
  },
);

it.each([
  [320, 844, "es-ES"],
  [390, 844, "en-GB"],
  [700, 390, "es-ES"],
  [1024, 768, "en-GB"],
  [1440, 900, "es-ES"],
] as const)(
  "keeps the zone chooser and More usable on Counter at %i × %i",
  async (width, height, locale) => {
    const before = { width: innerWidth, height: innerHeight, locale: currentLocale() };
    await page.viewport(width, height);
    setLocale(locale);
    try {
      const { el } = await mountWidget<TillShell>("till-shell", {
        formFactor: "till",
        activeScreen: "counter",
        operatorName: "Alex Morgan Smith Jones",
        transferAvailable: true,
        showFloor: true,
        showCounter: true,
        counterZones: [
          { id: "bar", name: "Downstairs cocktail bar" },
          { id: "deli", name: "Deli" },
        ],
        selectedCounterZoneId: "bar",
      });
      if (width > 320) {
        el.style.setProperty("--wt-page-padding", "24px");
        el.style.width = "calc(100% - 48px)";
      }
      const more = el.shadowRoot!.querySelector<WtRowActions>('[data-test="more-menu"]')!;
      await more.updateComplete;
      const zones = el.shadowRoot!.querySelector<WtRowActions>("[data-floor-zone-chooser]")!;
      await zones.updateComplete;
      const zoneTrigger = zones.shadowRoot!.querySelector("button")!;
      await vi.waitFor(() => {
        const button = more.shadowRoot!.querySelector("button")!.getBoundingClientRect();
        expect(button.left).toBeGreaterThanOrEqual(0);
        expect(button.right).toBeLessThanOrEqual(innerWidth);
        const zone = zoneTrigger.getBoundingClientRect();
        expect(zone.width).toBeGreaterThanOrEqual(150);
        expect(zone.right).toBeLessThanOrEqual(innerWidth);
        const bar = el.shadowRoot!.querySelector("[data-floor-bar]")!;
        if (width >= 1024) {
          expect(bar.querySelector(".operator-label")?.textContent).toBe("Alex Morgan Smith Jones");
          expect(bar.querySelector(":scope > wt-help-switch")).not.toBeNull();
          expect(zone.width).toBe(260);
        }
        const right =
          bar.getBoundingClientRect().right - parseFloat(getComputedStyle(bar).paddingRight);
        expect(button.right).toBeCloseTo(right, 0);
      });
      await userEvent.click(zoneTrigger);
      expect(zones.shadowRoot!.querySelector("[popover]")!.matches(":popover-open")).toBe(true);
      if (width >= 1024) {
        el.operatorName = "Alexandria".repeat(16);
        await el.updateComplete;
        expect(
          more.shadowRoot!.querySelector("button")!.getBoundingClientRect().right,
        ).toBeLessThanOrEqual(innerWidth);
      }
    } finally {
      setLocale(before.locale);
      await page.viewport(before.width, before.height);
    }
  },
);

it("shows the count in More and keeps the menu reachable in short landscape", async () => {
  const before = { width: innerWidth, height: innerHeight };
  await page.viewport(844, 390);
  try {
    const { el } = await mountWidget<TillShell>("till-shell", {
      activeScreen: "counter",
      transferAvailable: true,
      transferCount: 2,
      affordances: ["find-bill", "schedule"],
      canSwitchProfile: true,
      loadLocales: async () => [{ code: "en-GB", label: "English" }],
    });
    const more = el.shadowRoot!.querySelector<WtRowActions>('[data-test="more-menu"]')!;
    await more.updateComplete;
    const badge = more.querySelector("wt-count-badge")!;
    await badge.updateComplete;
    const badgeFace = badge.shadowRoot!.querySelector('[part="badge"]')!;
    expect.soft(getComputedStyle(badgeFace).fontSize).toBe("12px");
    const icon = more.shadowRoot!.querySelector("wt-icon")!.getBoundingClientRect();
    const pill = badge.getBoundingClientRect();
    expect.soft(pill.left).toBeGreaterThanOrEqual(icon.right - 4);
    expect.soft(pill.top).toBeLessThan(icon.top);

    await userEvent.click(more.shadowRoot!.querySelector("button")!);
    const transfers = more.querySelector("[data-open-transfers]")!;
    const trailing = transfers.querySelector(".transfer-menu-value");
    expect.soft(trailing?.textContent?.trim()).toBe("2");
    const row = transfers.shadowRoot!.querySelector("button")!.getBoundingClientRect();
    const findBill = more.querySelector(".find-bill")!.shadowRoot!.querySelector("button")!;
    expect.soft(row.height).toBe(findBill.getBoundingClientRect().height);
    expect
      .soft(transfers.shadowRoot!.querySelector("wt-icon")?.getAttribute("name"))
      .toBe("menu-open");
    expect.soft(trailing?.getBoundingClientRect().left).toBeGreaterThan(row.left + row.width / 2);
    const popup = more.shadowRoot!.querySelector<HTMLElement>("[popover]")!;
    expect(popup.getBoundingClientRect().bottom).toBeLessThan(innerHeight);
    await vi.waitFor(() => expect(more.dataset.overflow).toBe("end"));
    const logout = more.querySelector(".logout")!.shadowRoot!.querySelector("button")!;
    popup.scrollTop = popup.scrollHeight;
    await vi.waitFor(() => expect(more.dataset.overflow).toBeUndefined());
    expect(logout.getBoundingClientRect().bottom).toBeLessThan(
      popup.getBoundingClientRect().bottom,
    );
  } finally {
    await page.viewport(before.width, before.height);
  }
});

it("A738 Kitchen is only inside Testing when both testing and capability allow it", async () => {
  const { el } = await mountWidget<TillShell>("till-shell", {
    formFactor: "till",
    affordances: ["station"],
  });
  expect(el.shadowRoot!.querySelector(".station")).toBeNull();
  el.testingKitchen = true;
  await el.updateComplete;
  const more = el.shadowRoot!.querySelector<WtRowActions>('[data-test="more-menu"]')!;
  await more.updateComplete;
  await userEvent.click(more.shadowRoot!.querySelector("button")!);
  const testing = more.querySelector<HTMLElementTagNameMap["wt-disclosure"]>(
    "wt-disclosure[data-testing]",
  )!;
  await testing.updateComplete;
  const header = testing.shadowRoot!.querySelector("button")!;
  await userEvent.click(header);
  expect(testing.shadowRoot!.activeElement).toBe(header);
  await testing.whenSettled();
  const fired: string[] = [];
  el.addEventListener("show-station", () => fired.push("station"));
  await userEvent.click(el.shadowRoot!.querySelector<HTMLElement>("[data-testing] .station")!);
  expect(fired).toEqual(["station"]);
  expect(more.shadowRoot!.querySelector("[popover]")!.matches(":popover-open")).toBe(false);
  el.affordances = [];
  await el.updateComplete;
  expect(el.shadowRoot!.querySelector("[data-testing]")).toBeNull();
});

it("A738 Language choices remain reachable inside More and emit one selection", async () => {
  const { el } = await mountWidget<TillShell>("till-shell", {
    loadLocales: async () => [
      { code: "en-GB", label: "English" },
      { code: "es-ES", label: "Spanish" },
    ],
  });
  const more = el.shadowRoot!.querySelector<WtRowActions>('[data-test="more-menu"]')!;
  await more.updateComplete;
  await userEvent.click(more.shadowRoot!.querySelector("button")!);
  const language = page.getByRole("radiogroup", { name: "Language", exact: true });
  await vi.waitFor(() => expect(language.getByRole("radio").elements()).toHaveLength(2));
  const spanish = language.getByRole("radio", { name: "Spanish", exact: true }).element();
  expect(spanish.checkVisibility()).toBe(true);
  const picked: unknown[] = [];
  el.addEventListener("wt-locale-selected", (event) => picked.push((event as CustomEvent).detail));
  await userEvent.click(spanish);
  expect(picked).toEqual([{ code: "es-ES" }]);
  const trigger = more.shadowRoot!.querySelector("button")!;
  await vi.waitFor(() =>
    expect(more.shadowRoot!.querySelector("[popover]")!.matches(":popover-open")).toBe(false),
  );
  expect(trigger.matches(":focus")).toBe(true);
});

it("a Theme pick in More emits one selection and closes More onto its trigger", async () => {
  const { el } = await mountWidget<TillShell>("till-shell", { formFactor: "phone-portrait" });
  const more = el.shadowRoot!.querySelector<WtRowActions>('[data-test="more-menu"]')!;
  await more.updateComplete;
  const trigger = more.shadowRoot!.querySelector("button")!;
  await userEvent.click(trigger);
  const picked = vi.fn();
  el.addEventListener("wt-theme-selected", picked);
  const theme = page.getByRole("radiogroup", { name: "Theme", exact: true });
  await userEvent.click(theme.getByRole("radio", { name: "Dark", exact: true }));
  expect(picked).toHaveBeenCalledExactlyOnceWith(
    expect.objectContaining({ detail: { choice: "dark" } }),
  );
  await vi.waitFor(() =>
    expect(more.shadowRoot!.querySelector("[popover]")!.matches(":popover-open")).toBe(false),
  );
  expect(trigger.matches(":focus")).toBe(true);
});

it("opens Transfers from narrow More with the keyboard", async () => {
  const { innerWidth: width, innerHeight: height } = window;
  await page.viewport(390, 844);
  onTestFinished(() => page.viewport(width, height));
  const { el } = await mountWidget<TillShell>("till-shell", {
    transferAvailable: true,
    affordances: ["find-bill"],
  });
  const calls: unknown[] = [];
  el.addEventListener("open-transfers", (event) => calls.push((event as CustomEvent).detail));
  const more = el.shadowRoot!.querySelector<WtRowActions>('[data-test="more-menu"]')!;
  await more.updateComplete;
  const trigger = more.shadowRoot!.querySelector("button")!;
  trigger.focus();
  await userEvent.keyboard("{Enter}");
  const transfer = more.querySelector("[data-open-transfers]");
  expect(transfer).not.toBeNull();
  await userEvent.tab();
  await userEvent.tab();
  await userEvent.tab();
  expect(transfer!.shadowRoot!.activeElement).toBe(transfer!.shadowRoot!.querySelector("button"));
  await userEvent.keyboard("{Enter}");
  expect(calls).toEqual([null]);
  expect(trigger.getAttribute("aria-expanded")).toBe("false");
});

it.each([390, 1280])(
  "A738 keeps the clock marker visible beside a long operator name at %i",
  async (width) => {
    const before = { width: innerWidth, height: innerHeight };
    await page.viewport(width, 844);
    try {
      const { el } = await mountWidget<TillShell>("till-shell", {
        operatorName: "Alex Morgan Smith Jones",
        clockAvailable: true,
        clockState: {
          personId: "ana",
          businessDay: "2026-10-19",
          state: "working",
          lastEntryId: "entry",
          firstClockIn: false,
          shiftStart: null,
          breakStart: null,
        },
      });
      const menu = el.shadowRoot!.querySelector<WtRowActions>(
        width < 800 ? '[data-test="more-menu"]' : ".operator-menu",
      )!;
      await menu.updateComplete;
      if (width < 800) await userEvent.click(menu.shadowRoot!.querySelector("button")!);
      const operator = menu.querySelector<HTMLElement>(".operator")!;
      const marker = operator.querySelector<HTMLElement>(".clock-dot")!;
      const box = marker.getBoundingClientRect();
      expect(box.width).toBeGreaterThan(0);
      expect(box.right).toBeLessThanOrEqual(operator.getBoundingClientRect().right);
      expect(box.left).toBeGreaterThanOrEqual(operator.getBoundingClientRect().left);
      if (width >= 800) await userEvent.click(menu.shadowRoot!.querySelector("button")!);
      expect(menu.shadowRoot!.querySelector("[popover]")!.matches(":popover-open")).toBe(true);
      expect(menu.querySelector('[data-clock-action="break-start"]')).not.toBeNull();
      expect(menu.querySelector('[data-clock-action="out"]')).not.toBeNull();
    } finally {
      await page.viewport(before.width, before.height);
    }
  },
);

it("A738 More choices keep their navigation and session events", async () => {
  const { el } = await mountWidget<TillShell>("till-shell", {
    canSwitchProfile: true,
    affordances: ["find-bill", "schedule"],
  });
  const more = el.shadowRoot!.querySelector<WtRowActions>('[data-test="more-menu"]')!;
  await more.updateComplete;
  const cases = [
    ["find-bill", "find-bill"],
    ["schedule", "show-schedule"],
    ["profile", "open-profile"],
    ["settings", "open-settings"],
    ["logout", "logout"],
  ] as const;
  const fired: string[] = [];
  for (const [, event] of cases) el.addEventListener(event, () => fired.push(event));
  for (const [cls] of cases) {
    await userEvent.click(more.shadowRoot!.querySelector("button")!);
    await userEvent.click(more.querySelector<HTMLElement>("." + cls)!);
    expect(more.shadowRoot!.querySelector("[popover]")!.matches(":popover-open")).toBe(false);
  }
  expect(fired).toEqual(["find-bill", "show-schedule", "open-profile", "open-settings", "logout"]);
});
