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
  "keeps Tables and More equal in width and in reach on Counter at %i × %i",
  async (width, height, locale) => {
    const before = { width: innerWidth, height: innerHeight, locale: currentLocale() };
    await page.viewport(width, height);
    setLocale(locale);
    try {
      const { el, host } = await mountWidget<TillShell>("till-shell", {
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
        host.style.paddingInline = "24px";
      }
      const more = el.shadowRoot!.querySelector<WtRowActions>('[data-test="more-menu"]')!;
      await more.updateComplete;
      const tables = el.shadowRoot!.querySelector<HTMLButtonElement>("[data-floor-bar] > button")!;
      await vi.waitFor(() => {
        const button = more.shadowRoot!.querySelector("button")!.getBoundingClientRect();
        expect(button.left).toBeGreaterThanOrEqual(0);
        expect(button.right).toBeLessThanOrEqual(innerWidth);
        const first = tables.getBoundingClientRect();
        expect(first.width).toBeCloseTo(button.width, 0);
        expect(first.left).toBeGreaterThanOrEqual(0);
        const bar = el.shadowRoot!.querySelector("[data-floor-bar]")!;
        if (width >= 800) {
          expect(bar.querySelector(".operator")).toBeNull();
          expect(more.querySelector("[data-floor-help] wt-help-switch")).not.toBeNull();
          expect(first.width).toBe(98);
        } else {
          const right =
            bar.getBoundingClientRect().right - parseFloat(getComputedStyle(bar).paddingRight);
          expect(button.right).toBeCloseTo(right, 0);
        }
      });
      await userEvent.click(more.shadowRoot!.querySelector("button")!);
      expect(menuOpen(more)).toBe(true);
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
  await page
    .getByRole("button", { name: "Language English", exact: true, expanded: false })
    .click();
  const language = page.getByRole("menuitemradio");
  await vi.waitFor(() => expect(language.elements()).toHaveLength(2));
  const spanish = page.getByRole("menuitemradio", { name: "Spanish", exact: true }).element();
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
      canCloseDrawer: true,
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
  const transfer = more.querySelector<HTMLElement>("[data-open-transfers]")!;
  transfer.shadowRoot!.querySelector("button")!.focus();
  await userEvent.keyboard("{Enter}");
  expect(calls).toEqual([null]);
  expect(trigger.getAttribute("aria-expanded")).toBe("false");
});

it.each([390, 1280])(
  "A738 shows a long operator name without a clock sub-line at %i",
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
      expect(menu.querySelector(".floor-operator-name")?.textContent).toBe(
        "Alex Morgan Smith Jones",
      );
      expect(menu.querySelector(".floor-operator [data-clock-state]")).toBeNull();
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

it.each([390, 1024])(
  "More closed by its own button stays drawn and inert until it slides away at %i px",
  async (width) => {
    const before = { width: innerWidth, height: innerHeight };
    await page.viewport(width, 844);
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
      const menu = el.shadowRoot!.querySelector<WtRowActions>(".floor-menu")!;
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

it.each([390, 1024])(
  "More slides away and selects Tables once when the bar is tapped at %i px",
  async (width) => {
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
      const menu = el.shadowRoot!.querySelector<WtRowActions>(".floor-menu")!;
      const select = vi.fn();
      el.addEventListener("screen-select", select);
      await menu.updateComplete;
      await userEvent.click(menu.shadowRoot!.querySelector<HTMLElement>('button[part="trigger"]')!);
      await slidIn(actionSheetPart(menu.shadowRoot!));
      menu.style.setProperty("--wt-duration-move", "9s");
      await userEvent.click(
        el.shadowRoot!.querySelector<HTMLButtonElement>("[data-floor-bar] > button")!,
      );
      const popup = menu.shadowRoot!.querySelector<HTMLElement>("[popover]")!;
      expect(menuOpen(menu)).toBe(false);
      expect([popup.matches(":popover-open"), popup.inert]).toEqual([true, true]);
      expect(
        actionSheetPart(popup)
          .getAnimations()
          .map((run) => (run as CSSTransition).transitionProperty),
      ).toContain("translate");
      await endSlideOf(menu);
      expect(popup.matches(":popover-open")).toBe(false);
      expect(select).toHaveBeenCalledExactlyOnceWith(
        expect.objectContaining({ detail: { screen: "floor", bills: false } }),
      );
    } finally {
      await page.viewport(before.width, before.height);
    }
  },
);
