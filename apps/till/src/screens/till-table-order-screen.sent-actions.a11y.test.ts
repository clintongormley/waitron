import { afterEach, describe, expect, it } from "vitest";
import { page, userEvent } from "vitest/browser";
import type { WtRowActions } from "@waitron/ui";
import type { TabLine } from "../api/kitchen-api.js";
import { setLocale } from "../i18n/t.js";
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
import { flan, menuOf, resized, showView } from "./till-table-order-screen.test-helpers.js";
import type { TillTableOrderScreen } from "./till-table-order-screen.js";
import { DraftStore } from "../state/draft-sync.js";
import "../till-app.js";
import { openSentDetails } from "../../test/open-sent-row.js";

afterEach(async () => {
  cleanupWidgets();
  setLocale("en");
  await page.viewport(1280, 900);
});

const line: TabLine = {
  customerName: "Customer name",
  changesAfterSending: "held-or-waiting",
  id: "l-flan",
  name: "Flan",
  lineNo: 1,
  groupId: "g3",
  productId: null,
  quantity: "2.000",
  unitPrecision: 0,
  unitPriceGross: "2.00",
  servedAt: null,
  courseId: null,
  sentAt: null,
  firedAt: null,
  state: "queued",
  note: null,
  listId: null,
  menuItemId: null,
  parentProductId: null,
  stationId: "cold",
  movable: true,
};

describe.each(["en", "es"] as const)("Sent dish actions in %s", (locale) => {
  describe.each(["light", "dark"] as const)("%s", (theme) => {
    it.each([390, 1280])("opens native held and served menus at %i", async (width) => {
      await page.viewport(width, 1000);
      expect(window.innerWidth).toBe(width);
      setLocale(locale);
      const orders = structuredClone(current());
      orders.groups[2]!.rows[0]!.kitchen!.stationId = "cold";
      orders.groups[2]!.rows[0]!.kitchen!.movable = true;
      const { el, host } = await mountWidget<TillTableOrderScreen>(
        "till-table-order-screen",
        {
          orderId: "wo-4",
          groups,
          currentOrders: orders,
          lines: [line],
          now,
        },
        theme,
      );
      host.style.width = "100%";
      await resized(el);
      await showView(el, "order", { ifShown: true });
      const panel = el.shadowRoot!.querySelector<TillSentOrders>("till-sent-orders")!;
      await panel.updateComplete;
      for (const kind of ["held", "served"] as const) {
        await openSentDetails(panel, kind === "held" ? "l-flan" : "l-croq");
        await el.updateComplete;
        await panel.updateComplete;
        const more = panel.shadowRoot!.querySelector<WtRowActions>(
          "li[data-open] [data-sent-more]",
        )!;
        await more.updateComplete;
        const trigger = more.shadowRoot!.querySelector<HTMLButtonElement>("button")!;
        expect(
          more.shadowRoot!.querySelector("wt-icon")!.shadowRoot!.querySelector("svg"),
        ).not.toBeNull();
        const popup = more.shadowRoot!.querySelector<HTMLElement>("[popover]")!;
        expect(popup.matches(":popover-open")).toBe(true);
        expect(trigger.getBoundingClientRect().height).toBeGreaterThanOrEqual(44);
        expect(popup.getBoundingClientRect().left).toBeGreaterThanOrEqual(0);
        expect(popup.getBoundingClientRect().right).toBeLessThanOrEqual(width);
        const actions = [...more.querySelectorAll<HTMLElement>("[data-sent-action]")];
        expect(
          actions.map((action) => action.querySelector("wt-menu-row")!.getAttribute("label")),
        ).toEqual(
          kind === "held"
            ? locale === "es"
              ? ["Marchar ya", "Descuento…", "Cambiar de estación…", "Cancelar…"]
              : ["Fire now", "Discount…", "Move to station…", "Cancel…"]
            : locale === "es"
              ? ["Deshacer servido", "Cancelar…"]
              : ["Undo served", "Cancel…"],
        );
        for (const action of actions) {
          expect(action.checkVisibility()).toBe(true);
          expect(action.getBoundingClientRect().height).toBeGreaterThanOrEqual(44);
        }
        await expectNoA11yViolations(host);
        await page.screenshot({
          path: `__screenshots__/a773-sent-menu-${locale}-${theme}-${width}-${kind}.png`,
        });
        await userEvent.keyboard("{Escape}");
        await expect.poll(() => popup.matches(":popover-open")).toBe(false);
      }
    });

    it("asks in place whether the kitchen started a fired dish, then what it can do once started", async () => {
      await page.viewport(1280, 1000);
      setLocale(locale);
      const { el, host } = await mountWidget<TillTableOrderScreen>(
        "till-table-order-screen",
        {
          orderId: "wo-4",
          products: [flan],
          menus: menuOf([flan]),
          draftStore: new DraftStore(),
          groups: firedGroups,
          currentOrders: firedGroup3(current()),
          lines: [{ ...line, productId: flan.id, menuItemId: flan.menuItemId!, firedAt: fired }],
          now,
        },
        theme,
      );
      host.style.width = "100%";
      await resized(el);
      await showView(el, "order", { ifShown: true });
      const panel = el.shadowRoot!.querySelector<TillSentOrders>("till-sent-orders")!;
      await panel.updateComplete;
      await openSentDetails(panel, "l-flan");
      await userEvent.click(
        panel.shadowRoot!.querySelector("li[data-open] [data-sent-line-change]")!,
      );
      await panel.updateComplete;
      const answers = [
        ...panel.shadowRoot!.querySelectorAll<HTMLElement>(
          "li[data-open] [data-sent-change-answer]",
        ),
      ];
      expect(answers).toHaveLength(2);
      for (const answer of answers) expect(answer.checkVisibility()).toBe(true);
      await expectNoA11yViolations(host);
      await userEvent.click(
        panel.shadowRoot!.querySelector('li[data-open] [data-sent-change-answer="started"]')!,
      );
      await el.updateComplete;
      await panel.updateComplete;
      const rows = [
        ...panel.shadowRoot!.querySelectorAll<HTMLElement>(
          "li[data-open] [data-sent-change-kitchen]",
        ),
      ];
      expect(rows).toHaveLength(2);
      for (const row of rows) expect(row.checkVisibility()).toBe(true);
      await expectNoA11yViolations(host);
    });
  });
});
