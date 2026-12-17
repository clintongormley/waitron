import { afterEach, describe, expect, it } from "vitest";
import { page, userEvent } from "vitest/browser";
import { en, es } from "../i18n/strings.js";
import { setLocale } from "../i18n/t.js";
import { DraftStore } from "../state/draft-sync.js";
import { cleanupWidgets, expectNoA11yViolations, mountWidget } from "../widgets/test-helpers.js";
import { beer, menuOf, resized, showView } from "./till-table-order-screen.test-helpers.js";
import type { TillTableOrderScreen } from "./till-table-order-screen.js";

afterEach(async () => {
  cleanupWidgets();
  setLocale("en");
  await page.viewport(1280, 900);
});

describe.each(["en", "es"] as const)("Split quantity %s", (locale) => {
  describe.each(["light", "dark"] as const)("%s", (theme) => {
    it.each([360, 390, 1280])("full-height touch control at %i", async (width) => {
      await page.viewport(width, 1500);
      setLocale(locale);
      const draft = new DraftStore();
      draft.addProduct(beer, "3", { note: "No ice, please" });
      const { el, host } = await mountWidget<TillTableOrderScreen>(
        "till-table-order-screen",
        { draftStore: draft, products: [beer], menus: menuOf([beer]), orderId: "bill" },
        theme,
      );
      host.style.width = "100%";
      await resized(el);
      if (width < 1280) await showView(el, "order");
      const pane = el.shadowRoot!.querySelector<HTMLElement>("[data-draft-pane]")!;
      const control = pane.querySelector<HTMLButtonElement>("[data-split-draft-line]")!;
      const basket = control.closest("till-basket")!;
      await basket.updateComplete;
      expect(window.innerWidth).toBe(width);
      expect(control.checkVisibility()).toBe(true);
      expect(control.assignedSlot?.name).toBe("end-0");
      const box = control.getBoundingClientRect();
      const entry = control.assignedSlot!.parentElement!.getBoundingClientRect();
      const lastAddedBackground = getComputedStyle(
        control.assignedSlot!.parentElement!,
      ).backgroundColor;
      expect(box.width).toBeGreaterThanOrEqual(44);
      expect(box.height).toBeGreaterThan(44);
      expect(box.height).toBeCloseTo(entry.height, 0);
      expect(box.right).toBeCloseTo(entry.right, 0);
      expect(box.right).toBeLessThanOrEqual(width);
      expect(box.left).toBeGreaterThanOrEqual(0);
      expect(document.documentElement.scrollWidth).toBeLessThanOrEqual(width);
      expect(control.getAttribute("aria-label")).toBe(
        `${(locale === "en" ? en : es)["table.split_group_line"]} · Beer`,
      );
      await expectNoA11yViolations(host);
      await page.screenshot({
        element: pane,
        path: `__screenshots__/a773-unit-chevron-${locale}-${theme}-${width}.png`,
      });
      el.busy = true;
      await el.updateComplete;
      expect(control.disabled).toBe(true);
      await expectNoA11yViolations(host);
      await page.screenshot({
        element: pane,
        path: `__screenshots__/a773-unit-chevron-disabled-${locale}-${theme}-${width}.png`,
      });
      el.busy = false;
      await el.updateComplete;
      expect(control.disabled).toBe(false);
      await userEvent.click(control);
      await el.updateComplete;
      expect(draft.lines.map((line) => line.quantity)).toEqual(["1", "1", "1"]);
      expect(draft.lines.map((line) => line.note)).toEqual([
        "No ice, please",
        "No ice, please",
        "No ice, please",
      ]);
      expect(pane.querySelectorAll("[data-split-draft-line]")).toHaveLength(0);
      const header = pane.querySelector<HTMLButtonElement>("[data-fold-draft-family]")!;
      expect(header.checkVisibility()).toBe(true);
      const assigned = header.closest(".draft-family-controls")!.assignedSlot!;
      expect(assigned.name).toBe("before-0");
      expect(header.getAttribute("aria-expanded")).toBe("true");
      const family = pane.querySelector("[data-draft-family]")!;
      expect(family.querySelector(".row-name")?.textContent?.trim()).toBe("Beer\u00a0×\u00a03");
      expect(family.querySelector(".row-price")?.textContent?.trim()).toMatch(/9[.,]00/);
      const headerBox = header.getBoundingClientRect();
      const firstPortion = assigned.nextElementSibling as HTMLElement;
      const firstRow = firstPortion.getBoundingClientRect();
      expect(firstPortion.hasAttribute("data-draft-portion")).toBe(true);
      const priceEnd = (row: Element) => {
        const range = document.createRange();
        range.selectNodeContents(row.querySelector(".row-price")!);
        return range.getBoundingClientRect().right;
      };
      expect(priceEnd(family)).toBeCloseTo(priceEnd(firstPortion), 0);
      expect(getComputedStyle(firstPortion).paddingInlineStart).toBe("24px");
      expect(getComputedStyle(assigned.assignedElements()[0]!).borderBlockEndWidth).toBe("1px");
      expect(assigned.assignedElements()[0]!.getBoundingClientRect().height).toBeGreaterThanOrEqual(
        56,
      );
      expect(headerBox.height).toBeGreaterThanOrEqual(44);
      expect(headerBox.bottom).toBeLessThanOrEqual(firstRow.top);
      expect(headerBox.left).toBeGreaterThanOrEqual(0);
      expect(headerBox.right).toBeLessThanOrEqual(width);
      expect(document.documentElement.scrollWidth).toBeLessThanOrEqual(width);
      await expectNoA11yViolations(host);
      await page.screenshot({
        element: pane,
        path: `__screenshots__/a773-unit-family-${locale}-${theme}-${width}.png`,
      });
      el.busy = true;
      await el.updateComplete;
      expect(header.disabled).toBe(true);
      await expectNoA11yViolations(host);
      await page.screenshot({
        element: pane,
        path: `__screenshots__/a773-unit-family-disabled-${locale}-${theme}-${width}.png`,
      });
      el.busy = false;
      await el.updateComplete;
      expect(header.disabled).toBe(false);
      header.focus();
      await userEvent.keyboard(" ");
      await el.updateComplete;
      await basket.updateComplete;
      const foldedArrow = pane.querySelector<HTMLButtonElement>("[data-fold-draft-family]")!;
      expect(foldedArrow.getAttribute("aria-expanded")).toBe("false");
      expect(foldedArrow.matches(":focus")).toBe(true);
      expect(draft.lines.map((line) => [line.quantity, line.note])).toEqual([
        ["1", "No ice, please"],
        ["1", "No ice, please"],
        ["1", "No ice, please"],
      ]);
      expect(basket.shadowRoot!.querySelector("[data-draft-portion]")).toBeNull();
      await expectNoA11yViolations(host);
      await page.screenshot({
        element: pane,
        path: `__screenshots__/order-7b-folded-${locale}-${theme}-${width}.png`,
      });
      await userEvent.click(foldedArrow);
      draft.addMerging(beer, "1", { note: "No ice, please" });
      await el.updateComplete;
      await basket.updateComplete;
      const newest = basket.shadowRoot!.querySelector("[data-draft-portion][data-last-added]")!;
      expect(getComputedStyle(newest).backgroundColor).toBe(lastAddedBackground);
    });
  });
});
