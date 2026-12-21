import { afterEach, describe, expect, it } from "vitest";
import { page } from "vitest/browser";
import type { TillTableOrderScreen } from "./till-table-order-screen.js";
import { setLocale } from "../i18n/t.js";
import { cleanupWidgets, expectNoA11yViolations, mountWidget } from "../widgets/test-helpers.js";
import {
  current,
  currentGroup,
  orderGroup,
  row,
} from "./till-table-order-screen.current-orders.test-helpers.js";
import { storedDish } from "./till-table-order-screen.sent-fallback.test-helpers.js";
import { resized } from "./till-table-order-screen.test-helpers.js";
import "../till-app.js";
import {
  closePartyMenu,
  openPartyMenu,
} from "./till-table-order-screen.bill-switcher.test-helpers.js";

afterEach(async () => {
  cleanupWidgets();
  setLocale("en");
  await page.viewport(1280, 900);
});

describe.each(["en", "es"] as const)("Sent course in %s", (locale) => {
  describe.each(["light", "dark"] as const)("%s theme", (theme) => {
    it.each([390, 1280])("keeps a retired course readable at %i", async (width) => {
      await page.viewport(width, 900);
      setLocale(locale);
      const name =
        locale === "en"
          ? "Desserts to share at the table $& $'"
          : "Desserts for everyone at the table $& $'";
      const course = { id: "retired", name, displayOrder: 2, fireNowZoneIds: [] };
      const { el, host } = await mountWidget<TillTableOrderScreen>(
        "till-table-order-screen",
        {
          orderId: "wo-4",
          courses: [],
          draftStore: null,
          lines: [{ ...storedDish, courseId: course.id, course }],
          groups: [orderGroup("group", 1, "held")],
          currentOrders: current({
            retainedCourses: [course],
            reminder: null,
            ungrouped: [],
            groups: [
              currentGroup("group", 1, "held", [
                row(storedDish.id, storedDish.name!, storedDish.quantity, {
                  courseId: course.id,
                  released: false,
                }),
              ]),
            ],
          }),
        },
        theme,
      );
      host.style.width = "100%";
      await resized(el);
      await openPartyMenu(el);
      expect(
        el.shadowRoot!.querySelector("[data-line-course], [data-line-course-static]"),
      ).toBeNull();
      expect(el.shadowRoot!.querySelector("[data-group-up], [data-group-down]")).toBeNull();
      expect(
        el.shadowRoot!.querySelector(
          "[data-party-menu] [data-group-fire], [data-party-menu] [data-serve-group], [data-party-menu] [data-serve-row], [data-party-menu] [data-unserve-row]",
        ),
      ).toBeNull();
      await expectNoA11yViolations(host);
      await page.screenshot({
        element: el,
        path: `__screenshots__/a773-course-drawer-${locale}-${theme}-${width}.png`,
      });
      await closePartyMenu(el);
      el.currentOrders = null;
      await el.updateComplete;
      const fallback = el.shadowRoot!.querySelector<HTMLElement>("[data-sent-fallback]")!;
      const fallbackLabel = fallback.querySelector<HTMLElement>("[data-sent-course]")!;
      expect(fallbackLabel.textContent?.trim()).toBe(name);
      expect(fallbackLabel.checkVisibility()).toBe(true);
      expect(document.documentElement.scrollWidth).toBeLessThanOrEqual(width);
      await expectNoA11yViolations(host);
      await page.screenshot({
        element: fallback,
        path: `__screenshots__/a773-sent-course-fallback-${locale}-${theme}-${width}.png`,
      });
    });
  });
});
