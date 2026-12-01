import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { page } from "vitest/browser";
import { DraftStore } from "../state/draft-sync.js";
import type { TillMenuSwitcher } from "../widgets/menu-switcher.js";
import { openMenuBox } from "../widgets/menu-switcher.test-helpers.js";
import { cleanupWidgets, expectNoA11yViolations, mountWidget } from "../widgets/test-helpers.js";
import "./till-table-order-screen.js";
import type { TillTableOrderScreen } from "./till-table-order-screen.js";
import { isShown, menuClearOutsideOf, menuCoverOf } from "../widgets/menu-cover.test-helpers.js";
import {
  browser,
  leaveMenuSheet,
  menuOf,
  products,
  resized,
} from "./till-table-order-screen.test-helpers.js";

beforeEach(async () => {
  await page.viewport(390, 844);
});
afterEach(async () => {
  cleanupWidgets();
  await page.viewport(414, 896);
});

describe.each(["light", "dark"] as const)(
  "till-table-order-screen: the menu box open over the phone's sheet (%s theme)",
  (theme) => {
    it("has no violations with the cover drawn", async () => {
      const { el, host } = await mountWidget<TillTableOrderScreen>(
        "till-table-order-screen",
        {
          products,
          menus: menuOf(products),
          lines: [],
          orderId: "wo-4",
          draftStore: new DraftStore(),
        },
        theme,
      );
      await resized(el);
      await openMenuBox(browser(el).querySelector<TillMenuSwitcher>("till-menu-switcher")!);
      await el.updateComplete;
      expect(el.shadowRoot!.querySelector("[data-menu-cover]")!.checkVisibility()).toBe(true);
      await expectNoA11yViolations(host);
    });
  },
);

describe.each(["light", "dark"] as const)(
  "till-table-order-screen: the menu box open beside the order on a till (%s theme)",
  (theme) => {
    it("has no violations with the cover and the clear layers drawn", async () => {
      await page.viewport(1280, 800);
      const { el, host } = await mountWidget<TillTableOrderScreen>(
        "till-table-order-screen",
        {
          products,
          menus: menuOf(products),
          lines: [],
          orderId: "wo-4",
          draftStore: new DraftStore(),
        },
        theme,
      );
      await resized(el);
      await leaveMenuSheet(el);
      expect(el.shadowRoot!.querySelector("[data-menu-sheet]")).toBeNull();
      await openMenuBox(browser(el).querySelector<TillMenuSwitcher>("till-menu-switcher")!);
      await el.updateComplete;
      expect(isShown(menuCoverOf(el))).toBe(true);
      expect(isShown(menuClearOutsideOf(el))).toBe(true);
      await expectNoA11yViolations(host);
    });
  },
);
