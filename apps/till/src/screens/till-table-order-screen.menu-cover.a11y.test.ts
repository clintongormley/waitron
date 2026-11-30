import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { page } from "vitest/browser";
import { DraftStore } from "../state/draft-sync.js";
import type { TillMenuSwitcher } from "../widgets/menu-switcher.js";
import { openMenuBox } from "../widgets/menu-switcher.test-helpers.js";
import { cleanupWidgets, expectNoA11yViolations, mountWidget } from "../widgets/test-helpers.js";
import "./till-table-order-screen.js";
import type { TillTableOrderScreen } from "./till-table-order-screen.js";
import { browser, menuOf, products, resized } from "./till-table-order-screen.test-helpers.js";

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
