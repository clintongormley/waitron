import { afterEach, describe, expect, it } from "vitest";
import { page, userEvent } from "vitest/browser";
import type { WtRowActions } from "@waitron/ui";
import { setLocale } from "../i18n/t.js";
import { DraftStore } from "../state/draft-sync.js";
import {
  cleanupWidgets,
  expectNoA11yViolations,
  mountWidget,
  pressTick,
} from "../widgets/test-helpers.js";
import {
  current,
  currentGroup,
  orderGroup,
  row,
} from "./till-table-order-screen.current-orders.test-helpers.js";
import { storedDish } from "./till-table-order-screen.sent-fallback.test-helpers.js";
import { beer, menuOf, resized, showView } from "./till-table-order-screen.test-helpers.js";
import type { TillTableOrderScreen } from "./till-table-order-screen.js";
import type { TillSentOrders } from "../widgets/sent-orders.js";
import { sentAction } from "./till-table-order-screen.sent.test-helpers.js";
import {
  closePartyMenu,
  openPartyMenu,
} from "./till-table-order-screen.bill-switcher.test-helpers.js";
import { openSentDetails } from "../../test/open-sent-row.js";
import { moveSheetPanel, moveSheetShown } from "./draft-move.test-helpers.js";
import { usePressClock } from "../widgets/early-press.test-helpers.js";

usePressClock();

afterEach(async () => {
  cleanupWidgets();
  setLocale("en");
  await page.viewport(1280, 900);
});

describe.each(["en", "es"] as const)("retired held placement %s", (locale) => {
  describe.each(["light", "dark"] as const)("%s", (theme) => {
    it.each([390, 1280])("keeps sent Fire and fresh New order Move usable at %i", async (width) => {
      await page.viewport(width, 1400);
      setLocale(locale);
      const draft = new DraftStore();
      draft.loadFrom("draft", [
        {
          product: { ...beer, name: "Fresh dish" },
          quantity: "2.000",
          place: { kind: "fire" },
        },
      ]);
      const { el, host } = await mountWidget<TillTableOrderScreen>(
        "till-table-order-screen",
        {
          draftStore: draft,
          products: [beer],
          menus: menuOf([beer]),
          orderId: "wo-4",
          lines: [storedDish],
          groups: [{ ...orderGroup("held", 1, "held"), lineIds: [storedDish.id] }],
          currentOrders: current({
            groups: [
              currentGroup("held", 1, "held", [
                row(storedDish.id, "Recorded dish", "2.000", {
                  lineNo: 1,
                  released: false,
                  kitchen: null,
                  netAmount: "6.50",
                }),
              ]),
            ],
            ungrouped: [],
            reminder: null,
          }),
        },
        theme,
      );
      host.style.width = "100%";
      await resized(el);
      const q = (selector: string) => el.shadowRoot!.querySelector<HTMLElement>(selector)!;
      await openPartyMenu(el);
      const menu = q("[data-party-menu]");
      expect(q("[data-move-line], [data-split-group-line]")).toBeNull();
      expect(q("[data-group-line]")).toBeNull();

      expect(q("[data-recall-line], [data-move-station], [data-send-line]")).toBeNull();
      expect(q("[data-move-dialog]")).toBeNull();
      await expectNoA11yViolations(host);
      await page.screenshot({
        element: menu,
        path: `__screenshots__/a773-retired-placement-${locale}-${theme}-${width}.png`,
      });
      await closePartyMenu(el);
      if (width < 1280) await showView(el, "order");
      const panel = q("till-sent-orders") as TillSentOrders;
      await panel.updateComplete;
      expect(
        panel.shadowRoot!.querySelector('[data-held-line="stored-dish"]')!.textContent,
      ).toContain("Recorded dish");
      const more = (await openSentDetails(panel, "stored-dish", "held")) as WtRowActions;
      await el.updateComplete;
      expect(sentAction(el, "recall")).toBeNull();
      expect(sentAction(el, "fire")).toBeNull();
      const fire = panel.renderRoot.querySelector('[data-group-fire="held"]')!;
      expect(fire.checkVisibility()).toBe(true);
      expect(more.querySelector("[data-move-line], [data-split-group-line]")).toBeNull();
      await expectNoA11yViolations(host);
      expect(window.innerWidth).toBe(width);
      await page.screenshot({
        path: `__screenshots__/a773-retired-send-menu-${locale}-${theme}-${width}.png`,
      });
      more.hide();
      await new Promise((resolve) => setTimeout(resolve));
      await el.updateComplete;
      await pressTick(q('[data-draft-select="0"]'));
      await el.updateComplete;
      await userEvent.click(q("[data-draft-move]"));
      await el.updateComplete;
      const move = q("[data-draft-move-sheet]");
      expect(move.hasAttribute("open")).toBe(true);
      await moveSheetShown(el.shadowRoot!);
      expect(q('[data-draft-move-to="join:held"]').checkVisibility()).toBe(true);
      expect(q('[data-draft-move-to="new"]').checkVisibility()).toBe(true);
      expect(document.documentElement.scrollWidth).toBeLessThanOrEqual(width);
      await expectNoA11yViolations(host);
      await page.screenshot({
        element: moveSheetPanel(el.shadowRoot!),
        path: `__screenshots__/a773-recalled-placement-${locale}-${theme}-${width}.png`,
      });
    });
  });
});
