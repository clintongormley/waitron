import { actionSheetPart } from "@waitron/ui/src/test-helpers.js";
import { afterEach, describe, expect, it } from "vitest";
import { page, userEvent } from "vitest/browser";
import type { WtCountRow, WtDialog, WtTextarea } from "@waitron/ui";
import type { TabLine } from "../api/kitchen-api.js";
import { setLocale, t } from "../i18n/t.js";
import { DraftStore } from "../state/draft-sync.js";
import type { TillSentOrders } from "../widgets/sent-orders.js";
import { cleanupWidgets, expectNoA11yViolations, mountWidget } from "../widgets/test-helpers.js";
import {
  current,
  fired,
  firedGroup3,
  firedGroups,
  groups,
  now,
} from "./till-table-order-screen.current-orders.test-helpers.js";
import { beer, flan, menuOf, resized, showView } from "./till-table-order-screen.test-helpers.js";
import type { TillTableOrderScreen } from "./till-table-order-screen.js";
import {
  expandSentCourse,
  openSentChange,
  openSentDetails,
  openSentRow,
  undoServedCount,
} from "../../test/open-sent-row.js";
import { countButton, enterCount } from "../widgets/count-row.test-helpers.js";

afterEach(async () => {
  cleanupWidgets();
  setLocale("en");
  await page.viewport(1280, 900);
});
describe.each(["en", "es"] as const)("Sent on the table in %s", (locale) => {
  describe.each(["light", "dark"] as const)("%s", (theme) => {
    it.each([360, 1280])("keeps the editable dish window usable at %i", async (width) => {
      await page.viewport(width, 1000);
      setLocale(locale);
      const flanLine: TabLine = {
        customerName: "Customer name",
        changesAfterSending: "held-or-waiting",
        id: "l-flan",
        name: "Flan",
        lineNo: 1,
        groupId: "g3",
        productId: flan.id,
        quantity: "2.000",
        unitPrecision: 0,
        unitPriceGross: "2.00",
        servedAt: null,
        courseId: null,
        sentAt: fired,
        firedAt: fired,
        state: "queued",
        note: "warm",
        listId: null,
        menuItemId: flan.menuItemId!,
        parentProductId: null,
        stationId: "cold",
        movable: true,
      };
      const { el, host } = await mountWidget<TillTableOrderScreen>(
        "till-table-order-screen",
        {
          orderId: "wo-4",
          products: [beer, flan],
          menus: menuOf([beer, flan]),
          lines: [flanLine],
          draftStore: new DraftStore(),
          groups: firedGroups,
          currentOrders: firedGroup3(current()),
          now,
        },
        theme,
      );
      host.style.width = "100%";
      await resized(el);
      await showView(el, "order", { ifShown: true });
      const panel = el.shadowRoot!.querySelector<TillSentOrders>("till-sent-orders")!;
      await panel.updateComplete;
      await openSentChange(panel, "l-flan");
      await el.updateComplete;
      const dialog = el.shadowRoot!.querySelector<WtDialog>("[data-sent-line-dialog]")!;
      await dialog.updateComplete;
      const native = dialog.shadowRoot!.querySelector<HTMLDialogElement>("dialog")!;
      const change = el.shadowRoot!.querySelector<HTMLElement>("[data-sent-change]")!;
      expect(native.open).toBe(true);
      expect(change.getBoundingClientRect().height).toBeGreaterThanOrEqual(44);
      expect(native.getBoundingClientRect().right).toBeLessThanOrEqual(width);
      await expectNoA11yViolations(host);
      const picker = el.shadowRoot!.querySelector("till-modifier-picker")!;
      const field = picker.shadowRoot!.querySelector<WtTextarea>('[data-test="line-note"]')!;
      await field.updateComplete;
      const box = field.shadowRoot!.querySelector("textarea")!;
      box.value = "warm, no cream";
      box.dispatchEvent(new Event("input"));
      await (picker as HTMLElement & { updateComplete: Promise<boolean> }).updateComplete;
      await el.updateComplete;
      expect(change.hasAttribute("disabled")).toBe(false);
      await expectNoA11yViolations(host);
      await page.screenshot({
        element: native,
        path: `__screenshots__/a1426-sent-change-${locale}-${theme}-${width}.png`,
      });
      const count = picker.shadowRoot!.querySelector<WtCountRow>("wt-count-row")!;
      await enterCount(count, "1.5");
      await (picker as HTMLElement & { updateComplete: Promise<boolean> }).updateComplete;
      await el.updateComplete;
      await userEvent.click(change);
      await el.updateComplete;
      const sentence = () =>
        dialog.shadowRoot!.querySelector<HTMLElement>('[data-foot-message] > [role="alert"]');
      await expect.poll(() => count.error).toBe(t("line.quantity_invalid"));
      expect(sentence()?.checkVisibility() ?? false).toBe(false);
      await expectNoA11yViolations(host);
      await page.screenshot({
        element: native,
        path: `__screenshots__/a1426-sent-change-fix-${locale}-${theme}-${width}.png`,
      });
      await enterCount(picker.shadowRoot!.querySelector("wt-count-row")!, "1");
      await (picker as HTMLElement & { updateComplete: Promise<boolean> }).updateComplete;
      await el.updateComplete;
      const voidButton = el.shadowRoot!.querySelector<HTMLElement>("[data-sent-change-void]")!;
      await expect.poll(() => voidButton.checkVisibility()).toBe(true);
      expect(voidButton.getBoundingClientRect().height).toBeGreaterThanOrEqual(44);
      expect(voidButton.getBoundingClientRect().right).toBeLessThanOrEqual(width);
      expect(count.error).toBe(t("table.change_dish_lower"));
      expect(sentence()?.checkVisibility() ?? false).toBe(false);
      expect(change.hasAttribute("disabled")).toBe(true);
      await expectNoA11yViolations(host);
      await page.screenshot({
        element: native,
        path: `__screenshots__/a1426-sent-change-lower-${locale}-${theme}-${width}.png`,
      });
    });
    it.each([360, 390, 1280])(
      "keeps headings, information and native service usable at %i",
      async (width) => {
        await page.viewport(width, 1000);
        setLocale(locale);
        const draft = new DraftStore();
        draft.addProduct(beer, "1");
        const { el, host } = await mountWidget<TillTableOrderScreen>(
          "till-table-order-screen",
          {
            orderId: "wo-4",
            products: [beer],
            menus: menuOf([beer]),
            draftStore: draft,
            groups,
            currentOrders: current(),
            now,
          },
          theme,
        );
        host.style.width = "100%";
        await resized(el);
        await showView(el, "order", { ifShown: true });
        const panel = el.shadowRoot!.querySelector<TillSentOrders>("till-sent-orders")!;
        await panel.updateComplete;
        const pane = el.shadowRoot!.querySelector<HTMLElement>("[data-draft-pane]")!;
        expect(innerWidth).toBe(width);
        expect(panel.checkVisibility()).toBe(true);
        await expectNoA11yViolations(host);
        for (const heading of panel.shadowRoot!.querySelectorAll("wt-course-heading"))
          await expandSentCourse(heading);
        for (const selector of ["[data-serve-all]", "[data-group-fire]", "[data-sent-row]"]) {
          const controls = [...panel.shadowRoot!.querySelectorAll<HTMLElement>(selector)];
          expect(controls.length).toBeGreaterThan(0);
          for (const control of controls) {
            expect(control.checkVisibility()).toBe(true);
            expect(control.getBoundingClientRect().height).toBeGreaterThanOrEqual(44);
          }
        }
        expect(panel.getBoundingClientRect().right).toBeLessThanOrEqual(width);
        expect(document.documentElement.scrollWidth).toBeLessThanOrEqual(width);
        await expectNoA11yViolations(host);
        await page.screenshot({
          element: pane,
          path: `__screenshots__/a773-sent-integrated-${locale}-${theme}-${width}-panel.png`,
        });
        const opened = [
          ...(await openSentRow(panel, "l-croq")).querySelectorAll<HTMLElement>(
            ":is([data-sent-serve], [data-sent-more]):not([data-sent-more] *)",
          ),
        ];
        expect(opened.map((control) => control.localName)).toEqual([
          "wt-button",
          "wt-button",
          "wt-row-actions",
        ]);
        for (const button of opened) {
          expect(button.checkVisibility()).toBe(true);
          expect(button.getBoundingClientRect().height).toBeGreaterThanOrEqual(44);
        }
        const more = await openSentDetails(panel, "l-croq");
        await el.updateComplete;
        const native = actionSheetPart(more.shadowRoot!, "sheet");
        const unserve = panel.shadowRoot!.querySelector<HTMLElement>(
          "li[data-open] [data-sent-line-unserve]",
        )!;
        expect(native.checkVisibility()).toBe(true);
        expect(unserve.getBoundingClientRect().height).toBeGreaterThanOrEqual(44);
        expect(native.getBoundingClientRect().left).toBeGreaterThanOrEqual(0);
        expect(native.getBoundingClientRect().right).toBeLessThanOrEqual(width);
        await expectNoA11yViolations(host);
        await page.screenshot({
          element: native,
          path: `__screenshots__/a773-sent-integrated-${locale}-${theme}-${width}-line.png`,
        });
        await userEvent.click(unserve);
        await el.updateComplete;
        const partial = el.shadowRoot!.querySelector<WtDialog>("[data-serve-dialog]")!;
        await partial.updateComplete;
        expect(partial.open).toBe(true);
        const count = undoServedCount(el);
        await count.updateComplete;
        const label = count.shadowRoot!.querySelector('[part="label"]')!;
        const served = partial.querySelector(".serve-so-far")!;
        expect(label.getBoundingClientRect().left).toBeCloseTo(served.getBoundingClientRect().left);
        const calls: unknown[] = [];
        el.addEventListener("unserve-lines", (event) => calls.push((event as CustomEvent).detail));
        await userEvent.click(countButton(count, -1));
        await el.updateComplete;
        await expectNoA11yViolations(host);
        await page.screenshot({
          element: partial.shadowRoot!.querySelector("dialog")!,
          path: `__screenshots__/a773-sent-integrated-${locale}-${theme}-${width}-partial.png`,
        });
        await userEvent.click(el.shadowRoot!.querySelector<HTMLElement>("[data-serve-confirm]")!);
        await el.updateComplete;
        expect(calls).toEqual([{ items: [{ lineId: "l-croq", quantity: "1" }] }]);
      },
    );
  });
});
