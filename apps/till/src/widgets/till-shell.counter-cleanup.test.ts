import { afterEach, expect, it, vi } from "vitest";
import { page, userEvent } from "vitest/browser";
import { actionSheetPart, endSlideOf, frames, slidIn } from "@waitron/ui/src/test-helpers.js";
import { currentLocale, setLocale } from "../i18n/t.js";
import {
  cleanupWidgets,
  menuOpen,
  mountWidget,
  openTillMore,
  signedInAccount,
} from "./test-helpers.js";
import { TillShell } from "./till-shell.js";
import type { WtRowActions } from "@waitron/ui";

afterEach(cleanupWidgets);

it.each([
  [320, 844, "es-ES"],
  [390, 844, "en-GB"],
  [700, 390, "es-ES"],
  [800, 600, "es-ES"],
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
        if (width >= 800) {
          expect(bar.querySelector(".operator-label")?.textContent).toBe("Alex Morgan Smith Jones");
          expect(bar.querySelector(":scope > wt-help-switch")).not.toBeNull();
          expect(zone.width).toBe(340);
        }
        const right =
          bar.getBoundingClientRect().right - parseFloat(getComputedStyle(bar).paddingRight);
        expect(button.right).toBeCloseTo(right, 0);
      });
      await userEvent.click(zoneTrigger);
      expect(zones.shadowRoot!.querySelector("[popover]")!.matches(":popover-open")).toBe(true);
      if (width >= 800) {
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

it("A738 Language choices remain reachable inside More and emit one selection", async () => {
  const account = signedInAccount();
  const locales = [
    { code: "en-GB", label: "English" },
    { code: "es-ES", label: "Spanish" },
  ];
  account.api.getLocales = async () => ({ locales, venueDefault: "en-GB", loginDefault: "en-GB" });
  const { el } = await mountWidget<TillShell>("till-shell", {
    operatorName: "Ana",
    ownAccount: account,
  });
  await openTillMore(el, "you");
  const row = page.getByRole("button", { name: /^Language/ });
  await row.click();
  const language = page.getByRole("radiogroup", { name: "Language", exact: true });
  await vi.waitFor(() => expect(language.getByRole("radio").elements()).toHaveLength(2));
  const spanish = language.getByRole("radio", { name: "Spanish", exact: true }).element();
  expect(spanish.checkVisibility()).toBe(true);
  const picked: unknown[] = [];
  el.addEventListener("wt-locale-selected", (event) => picked.push((event as CustomEvent).detail));
  await userEvent.click(spanish);
  expect(picked).toEqual([{ code: "es-ES" }]);
  await expect.element(language).not.toBeInTheDocument();
  await expect.poll(() => row.query()?.matches(":focus")).toBe(true);
});

/** What has focus inside `el`, across shadow roots. */
function focusedIn(el: Element): Element | null {
  let active = el.shadowRoot!.activeElement;
  while (active?.shadowRoot?.activeElement) active = active.shadowRoot.activeElement;
  return active;
}

it.each(["bills", "you"])(
  "More keeps its %s page while it slides away, and opens at its first page again",
  async (layer) => {
    const { el } = await mountWidget<TillShell>("till-shell", {
      transferAvailable: true,
      affordances: ["find-bill"],
      operatorName: "Ana",
      ownAccount: signedInAccount(),
    });
    const more = await openTillMore(el);
    const first = focusedIn(el);
    expect(first).not.toBeNull();
    more.querySelector<HTMLElement>(`[data-floor-layer-link="${layer}"]`)!.click();
    await vi.waitFor(() => expect(more.querySelector("[data-floor-layer-back]")).not.toBeNull());
    await frames(2);
    const popup = more.shadowRoot!.querySelector<HTMLElement>("[popover]")!;
    const sheet = actionSheetPart(popup);
    const { height } = sheet.getBoundingClientRect();
    more.style.setProperty("--wt-duration-move", "9s");
    more.hide();
    await frames(2);
    expect(sheet.getBoundingClientRect().height).toBe(height);
    await endSlideOf(more);
    expect(popup.matches(":popover-open")).toBe(false);
    more.show();
    expect(more.querySelector("[data-floor-layer-back]")).toBeNull();
    expect(more.querySelector(`[data-floor-layer-link="${layer}"]`)).not.toBeNull();
    expect(focusedIn(el)).toBe(first);
  },
);

it("opens Transfers from More with the keyboard", async () => {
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
  const bills = more.querySelector<HTMLElement>('[data-floor-layer-link="bills"]')!;
  bills.focus();
  await userEvent.keyboard("{Enter}");
  const transfer = more.querySelector<HTMLElement>("[data-open-transfers]")!;
  transfer.shadowRoot!.querySelector("button")!.focus();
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
      const menu = await openTillMore(el);
      const marker = menu.querySelector<HTMLElement>(".floor-operator .clock-dot")!;
      expect(marker.getBoundingClientRect().width).toBeGreaterThan(0);
      expect(menu.querySelector('[data-clock-action="break-start"]')).not.toBeNull();
      expect(menu.querySelector('[data-clock-action="out"]')).not.toBeNull();
    } finally {
      await page.viewport(before.width, before.height);
    }
  },
);

it("A738 More choices keep their navigation and session events", async () => {
  const { el } = await mountWidget<TillShell>("till-shell", {
    operatorName: "Ana",
    canSwitchProfile: true,
    affordances: ["find-bill", "schedule"],
  });
  const cases = [
    ["find-bill", "find-bill", undefined],
    ["schedule", "show-schedule", "you"],
    ["profile", "open-profile", "phone"],
    ["equipment", "open-equipment", "phone"],
    ["logout", "logout", undefined],
  ] as const;
  const fired: string[] = [];
  for (const [, event] of cases) el.addEventListener(event, () => fired.push(event));
  for (const [cls, , layer] of cases) {
    const more = await openTillMore(el, layer);
    await userEvent.click(
      more.querySelector<HTMLElement>("." + cls)!.shadowRoot!.querySelector("button")!,
    );
    expect(menuOpen(more)).toBe(false);
  }
  expect(fired).toEqual(["find-bill", "show-schedule", "open-profile", "open-equipment", "logout"]);
});

it.each([
  ["More", '[data-test="more-menu"]'],
  ["the zone menu", "[data-floor-zone-chooser]"],
])(
  "%s closed by its own button stays drawn, inert, until it has slid away",
  async (_, selector) => {
    const before = { width: innerWidth, height: innerHeight };
    await page.viewport(390, 844);
    try {
      const { el } = await mountWidget<TillShell>("till-shell", {
        affordances: ["find-bill"],
        operatorName: "Ana",
        ownAccount: signedInAccount(),
        counterZones: [
          { id: "dining", name: "Dining room" },
          { id: "terrace", name: "Terrace" },
        ],
        selectedCounterZoneId: "dining",
      });
      const menu = el.shadowRoot!.querySelector<WtRowActions>(selector)!;
      await menu.updateComplete;
      const trigger = menu.shadowRoot!.querySelector<HTMLElement>('button[part="trigger"]')!;
      await userEvent.click(trigger);
      await slidIn(actionSheetPart(menu.shadowRoot!));
      expect(menuOpen(menu)).toBe(true);
      menu.style.setProperty("--wt-duration-move", "9s");
      await userEvent.click(trigger);
      await frames(2);
      const popup = menu.shadowRoot!.querySelector<HTMLElement>("[popover]")!;
      expect([menuOpen(menu), popup.matches(":popover-open"), popup.inert]).toEqual([
        false,
        true,
        true,
      ]);
      await endSlideOf(menu);
      expect(popup.matches(":popover-open")).toBe(false);
    } finally {
      await page.viewport(before.width, before.height);
    }
  },
);

it.each([
  ["More, 390 wide,", '[data-test="more-menu"]', "[data-floor-zone-chooser]", 390],
  ["the zone menu, 390 wide,", "[data-floor-zone-chooser]", '[data-test="more-menu"]', 390],
  ["More, 1024 wide,", '[data-test="more-menu"]', "[data-floor-zone-chooser]", 1024],
])(
  "%s closed by a tap on the bar below it slides away, and the tap opens the other menu",
  async (_, selector, otherSelector, width) => {
    const before = { width: innerWidth, height: innerHeight };
    await page.viewport(width, 800);
    try {
      const { el } = await mountWidget<TillShell>("till-shell", {
        formFactor: width < 600 ? "phone-portrait" : "till",
        activeScreen: "counter",
        showCounter: true,
        operatorName: "Ana",
        ownAccount: signedInAccount(),
        counterZones: [
          { id: "dining", name: "Dining room" },
          { id: "terrace", name: "Terrace" },
        ],
        selectedCounterZoneId: "dining",
      });
      const menu = el.shadowRoot!.querySelector<WtRowActions>(selector)!;
      const other = el.shadowRoot!.querySelector<WtRowActions>(otherSelector)!;
      await menu.updateComplete;
      await userEvent.click(menu.shadowRoot!.querySelector<HTMLElement>('button[part="trigger"]')!);
      await slidIn(actionSheetPart(menu.shadowRoot!));
      menu.style.setProperty("--wt-duration-move", "9s");
      await userEvent.click(
        other.shadowRoot!.querySelector<HTMLElement>('button[part="trigger"]')!,
      );
      const popup = menu.shadowRoot!.querySelector<HTMLElement>("[popover]")!;
      expect([menuOpen(menu), menuOpen(other)]).toEqual([false, true]);
      expect([popup.matches(":popover-open"), popup.inert]).toEqual([true, true]);
      expect(
        actionSheetPart(popup)
          .getAnimations()
          .map((run) => (run as CSSTransition).transitionProperty),
      ).toContain("translate");
      await endSlideOf(menu);
      expect(popup.matches(":popover-open")).toBe(false);
      expect(menuOpen(other)).toBe(true);
    } finally {
      await page.viewport(before.width, before.height);
    }
  },
);
