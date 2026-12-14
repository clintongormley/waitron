import { actionSheetPart } from "@waitron/ui/src/test-helpers.js";
import { afterEach, describe, expect, it } from "vitest";
import { page, userEvent } from "vitest/browser";
import { decimal, formatMoney } from "@waitron/shared";
import { cleanupWidgets, expectNoA11yViolations, mountWidget } from "../widgets/test-helpers.js";
import { currentLocale, setLocale } from "../i18n/t.js";
import { resized, showView } from "./till-table-order-screen.test-helpers.js";
import { current } from "./till-table-order-screen.current-orders.test-helpers.js";
import { dish, extra, recorded } from "./till-table-order-screen.sent-prices.test-helpers.js";
import type { TillTableOrderScreen } from "./till-table-order-screen.js";
import type { TillSentOrders } from "../widgets/sent-orders.js";
import { openPartyMenu } from "./till-table-order-screen.bill-switcher.test-helpers.js";
import { openedSentRowPrice, openSentDetails, sentFacts } from "../../test/open-sent-row.js";

afterEach(async () => {
  cleanupWidgets();
  setLocale("en");
  await page.viewport(1280, 900);
});

describe.each(["en", "es"] as const)("Served prices %s", (locale) => {
  describe.each(["light", "dark"] as const)("%s", (theme) => {
    it.each([390, 1280])(
      "keeps a served dish's sheet readable and the table menu free of Served duplicates at %i",
      async (width) => {
        setLocale(locale);
        await page.viewport(width, 1200);
        const { el, host } = await mountWidget<TillTableOrderScreen>(
          "till-table-order-screen",
          {
            orderId: "wo-4",
            products: [],
            lines: [
              { ...dish, servedAt: "2026-09-28T20:05:00Z", optionSnapshots: [], note: null },
              { ...extra, servedAt: "2026-09-28T20:05:00Z", optionSnapshots: [], note: null },
            ],
            currentOrders: current({
              groups: [],
              reminder: null,
              ungrouped: [
                { ...recorded, servedAt: "2026-09-28T20:05:00Z", servedQuantity: "2.000" },
              ],
            }),
          },
          theme,
        );
        host.style.width = "100%";
        await resized(el);
        await showView(el, "order", { ifShown: true });
        const panel = el.shadowRoot!.querySelector<TillSentOrders>("till-sent-orders")!;
        await panel.updateComplete;
        expect(panel.shadowRoot!.querySelector('[data-served-line="dish"]')!.textContent).toContain(
          "Recorded pizza",
        );
        const more = await openSentDetails(panel, "dish");
        await el.updateComplete;
        const sheet = actionSheetPart(more.shadowRoot!, "sheet");
        expect(openedSentRowPrice(sentFacts(panel))).toBe(
          formatMoney(decimal("0.00"), currentLocale()),
        );
        expect(sheet.getBoundingClientRect().width).toBeLessThanOrEqual(width);
        await expectNoA11yViolations(host);
        await page.screenshot({
          path: `__screenshots__/a773-served-prices-${locale}-${theme}-${width}.png`,
        });
        await userEvent.keyboard("{Escape}");
        await expect.poll(() => sheet.checkVisibility()).toBe(false);
        await openPartyMenu(el);
        expect(el.shadowRoot!.querySelector(".served, .served-line")).toBeNull();
        await expectNoA11yViolations(host);
        await page.screenshot({
          path: `__screenshots__/a773-served-drawer-${locale}-${theme}-${width}.png`,
        });
      },
    );
  });
});
