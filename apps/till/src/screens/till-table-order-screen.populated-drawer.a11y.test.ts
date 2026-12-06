import { afterEach, describe, expect, it } from "vitest";
import { page, userEvent } from "vitest/browser";
import { formatMoney } from "@waitron/shared";
import { current, row } from "./till-table-order-screen.current-orders.test-helpers.js";
import {
  storedDish,
  storedExtra,
  storedServed,
} from "./till-table-order-screen.sent-fallback.test-helpers.js";
import { expectedCancelAmounts, sentAction } from "./till-table-order-screen.sent.test-helpers.js";
import { resized, showView } from "./till-table-order-screen.test-helpers.js";
import { cleanupWidgets, expectNoA11yViolations, mountWidget } from "../widgets/test-helpers.js";
import { currentLocale, setLocale } from "../i18n/t.js";
import type { TillSentOrders } from "../widgets/sent-orders.js";
import { allergenLabel } from "../i18n/allergen-names.js";
import type { TillTableOrderScreen } from "./till-table-order-screen.js";
import "./till-table-order-screen.js";
import {
  closePartyMenu,
  openPartyMenu,
  partyBill,
} from "./till-table-order-screen.bill-switcher.test-helpers.js";
import { openSentDetails, sentDetailsButton, sentFacts } from "../../test/open-sent-row.js";

const dish = {
  ...storedDish,
  groupId: null,
  sentAt: "2026-09-28T19:50:00.000Z",
  firedAt: "2026-09-28T19:50:00.000Z",
};
const extra = { ...storedExtra, groupId: null, sentAt: dish.sentAt };

afterEach(async () => {
  cleanupWidgets();
  setLocale("en");
  await page.viewport(1280, 900);
});

describe.each(["en", "es"] as const)("table menu with sent dishes in %s", (locale) => {
  describe.each(["light", "dark"] as const)("%s", (theme) => {
    it.each([390, 1280])(
      "keeps dish details and Cancel… in Sent, with no duplicate list at %i",
      async (width) => {
        setLocale(locale);
        await page.viewport(width, 1000);
        const { el, host } = await mountWidget<TillTableOrderScreen>(
          "till-table-order-screen",
          {
            products: [],
            draftStore: null,
            lines: [dish, extra, storedServed],
            orderId: "wo-4",
            bills: [partyBill("wo-4", null, "10.00")],
            currentOrders: current({
              groups: [],
              reminder: null,
              ungrouped: [
                row(dish.id, dish.name!, "2.000", {
                  lineNo: 1,
                  nutrition: dish.nutrition,
                  netAmount: "8.00",
                  note: dish.note,
                  extras: [
                    {
                      lineId: extra.id,
                      name: extra.name!,
                      quantity: "2.000",
                      netAmount: "1.50",
                      unitPriceGross: "0.75",
                      priceQuantity: "1.000",
                    },
                  ],
                }),
                row(storedServed.id, storedServed.name!, "1.000", {
                  lineNo: 3,
                  netAmount: "2.00",
                  servedAt: storedServed.servedAt,
                  servedQuantity: "1.000",
                  kitchen: null,
                }),
              ],
            }),
          },
          theme,
        );
        host.style.width = "100%";
        await resized(el);
        expect(window.innerWidth).toBe(width);
        const q = (selector: string) => el.shadowRoot!.querySelector<HTMLElement>(selector)!;
        await openPartyMenu(el);
        const menu = q("[data-party-menu]");
        expect(menu.checkVisibility()).toBe(true);
        expect(q(".pending, .pending-line, .served-line, [data-cancel-line]")).toBeNull();
        expect(q("[data-pay-sheet] .foot-amount").textContent).toContain(
          formatMoney("10.00", currentLocale()),
        );
        const sent = q("till-sent-orders") as TillSentOrders;
        await sent.updateComplete;
        // Two still to serve: the dish's two portions (the Tab badge counted it and its extra).
        expect(
          [...sent.shadowRoot!.querySelectorAll<HTMLElement>("[data-sent-panel] .sent-row")].map(
            (each) => [
              each.dataset.firedLine ?? null,
              each.dataset.servedLine ?? null,
              each.querySelector(".row-qty")!.textContent,
            ],
          ),
        ).toEqual([
          ["stored-dish", null, "2"],
          [null, "stored-served", "1"],
        ]);
        expect(sent.shadowRoot!.querySelector("[data-held-line], .row-ready")).toBeNull();
        await expectNoA11yViolations(host);
        await page.screenshot({
          path: `__screenshots__/a773-populated-drawer-${locale}-${theme}-${width}.png`,
        });
        await closePartyMenu(el);
        if (q("[data-draft-pane]").hidden) await showView(el, "order");
        const panel = q("till-sent-orders") as TillSentOrders;
        await panel.updateComplete;
        const info = await sentDetailsButton(panel, "stored-dish");
        expect(info.checkVisibility()).toBe(true);
        const more = await openSentDetails(panel, "stored-dish");
        await el.updateComplete;
        const facts = sentFacts(panel);
        expect(facts.getAttribute("heading")).toContain("Recorded dish");
        expect(facts.textContent).toContain("Recorded extra");
        expect(facts.textContent).toContain("No salt $& $'");
        expect(facts.getAttribute("price")).toBe(formatMoney("8.00", currentLocale()));
        const pills = [...facts.querySelectorAll("[data-sent-allergen]")].map(
          (pill) => pill.textContent,
        );
        expect(pills).toContain(allergenLabel("gluten", { kinds: ["rye"] }, currentLocale()));
        expect(pills).toContain(allergenLabel("milk", {}, currentLocale()));
        expect(more.querySelector("[data-cancel-line], [data-sent-extra] wt-button")).toBeNull();
        const cancel = sentAction(el, "void")!;
        expect(cancel.checkVisibility()).toBe(true);
        await expectNoA11yViolations(host);
        await page.screenshot({
          path: `__screenshots__/a773-populated-sent-${locale}-${theme}-${width}.png`,
        });
        const seen: CustomEvent[] = [];
        el.addEventListener("cancel-item", (event) => seen.push(event as CustomEvent));
        await userEvent.click(cancel);
        expect(seen.map((event) => [event.detail, event.bubbles, event.composed])).toEqual([
          [
            {
              lineId: "stored-dish",
              amounts: expectedCancelAmounts({ "stored-dish": "8.00" }, "2.000"),
            },
            true,
            true,
          ],
        ]);
      },
    );
  });
});
