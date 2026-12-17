import { afterEach, describe, expect, it } from "vitest";
import { page } from "vitest/browser";
import { expandSentDone } from "../../test/open-sent-row.js";
import { formatMoney } from "@waitron/shared";
import { currentLocale, setLocale, t } from "../i18n/t.js";
import { cleanupWidgets, expectNoA11yViolations, mountWidget } from "../widgets/test-helpers.js";
import type { TillTableOrderScreen } from "./till-table-order-screen.js";
import { resized } from "./till-table-order-screen.test-helpers.js";
import { storedServed } from "./till-table-order-screen.sent-fallback.test-helpers.js";
import { current, row } from "./till-table-order-screen.current-orders.test-helpers.js";
import type { TillSentOrders } from "../widgets/sent-orders.js";
import "./till-table-order-screen.js";
import {
  closePartyMenu,
  openPartyMenu,
} from "./till-table-order-screen.bill-switcher.test-helpers.js";

afterEach(async () => {
  cleanupWidgets();
  setLocale("en");
  await page.viewport(1280, 900);
});

describe.each(["en", "es"] as const)("table menu with no pending dishes in %s", (locale) => {
  describe.each(["light", "dark"] as const)("%s", (theme) => {
    it.each([390, 1280])(
      "keeps Pay's amount and Sent details without a pending-dishes card at %i",
      async (width) => {
        setLocale(locale);
        await page.viewport(width, 1000);
        const { el, host } = await mountWidget<TillTableOrderScreen>(
          "till-table-order-screen",
          { orderId: "wo-4", products: [], draftStore: null, lines: [] },
          theme,
        );
        host.style.width = "100%";
        await resized(el);
        const q = (selector: string) => el.shadowRoot!.querySelector<HTMLElement>(selector)!;
        await openPartyMenu(el);
        const menu = q("[data-party-menu]");
        expect(menu.checkVisibility()).toBe(true);
        expect(q(".pending")).toBeNull();
        expect(q("[data-pay-sheet] .foot-amount").textContent).toContain(
          formatMoney("0.00", currentLocale()),
        );
        await expectNoA11yViolations(host);

        el.lines = [storedServed];
        el.currentOrdersUnread = true;
        await el.updateComplete;
        expect(menu.querySelector(".pending")).toBeNull();
        const total = q("[data-pay-sheet] .foot-amount");
        expect(total.textContent).toContain(formatMoney("2.00", currentLocale()));
        expect(total.checkVisibility()).toBe(true);
        expect(total.getBoundingClientRect().right).toBeLessThanOrEqual(width);
        await expectNoA11yViolations(host);
        await page.screenshot({
          path: `__screenshots__/a773-empty-drawer-${locale}-${theme}-${width}.png`,
        });

        await closePartyMenu(el);
        const fallback = q('[data-sent-fallback-line="stored-served"]');
        expect(fallback.checkVisibility()).toBe(true);
        expect(fallback.textContent).toContain("Recorded served dish");
        expect(q("[data-sent-unread]").checkVisibility()).toBe(true);

        el.currentOrdersUnread = false;
        el.currentOrders = current({
          groups: [],
          reminder: null,
          ungrouped: [
            row(storedServed.id, storedServed.name!, "1.000", {
              lineNo: storedServed.lineNo,
              servedAt: storedServed.servedAt,
              servedQuantity: "1.000",
              netAmount: "2.00",
            }),
          ],
        });
        await el.updateComplete;
        const panel = q("till-sent-orders") as TillSentOrders;
        await panel.updateComplete;
        expect(
          panel.shadowRoot!.querySelector("[data-sent-panel] h2.visually-hidden")!.textContent,
        ).toBe(t("table.sent_title"));
        const rows = [
          ...panel.shadowRoot!.querySelectorAll<HTMLElement>("[data-sent-panel] .sent-row"),
        ];
        expect(rows.map((each) => each.dataset.servedLine)).toEqual(["stored-served"]);
        expect(rows[0]!.querySelector(".row-name")!.textContent!.trim()).toBe(storedServed.name);
        expect(
          panel.shadowRoot!.querySelector("[data-fired-line], [data-held-line], .row-ready"),
        ).toBeNull();
        const served = panel.shadowRoot!.querySelector<HTMLElement>(
          '[data-served-line="stored-served"]',
        )!;
        expect(served.checkVisibility()).toBe(false);
        await expandSentDone(served);
        expect(served.checkVisibility()).toBe(true);
        expect(served.textContent).toContain("Recorded served dish");
        await openPartyMenu(el);
        expect(q(".pending")).toBeNull();
        expect(el.getBoundingClientRect().width).toBe(width);
        expect(window.innerWidth).toBe(width);
      },
    );
  });
});
