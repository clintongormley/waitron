import { afterEach, describe, expect, it } from "vitest";
import { page } from "vitest/browser";
import { currentLocale, setLocale, t } from "../i18n/t.js";
import { WorkingOrderStore } from "../state/working-order.js";
import {
  cleanupWidgets,
  expectNoA11yViolations,
  mountWidget,
  servedMenus,
} from "../widgets/test-helpers.js";
import { TillCounterScreen } from "./till-counter-screen.js";
import { TillTableOrderScreen } from "./till-table-order-screen.js";
import type { TillProduct } from "../api/menu-api.js";
import { menuBoxName } from "../widgets/menu-switcher.test-helpers.js";

const coffee: TillProduct = {
  id: "coffee",
  menuId: "breakfast",
  menuItemId: "coffee-offer",
  menuVersionId: "v1",
  productId: "coffee",
  name: "Staff coffee",
  customerName: { en: "Customer coffee", es: "Café para el cliente" },
  kitchenName: "Kitchen coffee",
  unitPrice: "3.00",
  pricingUnit: "each",
  category: null,
  allergens: null,
};
const menus = servedMenus(
  [{ id: "breakfast", name: "Breakfast", versionId: "v1", isDefault: true, orderable: false }],
  [{ id: "coffee-offer", menuId: "breakfast", productId: "coffee" }],
);

afterEach(() => {
  cleanupWidgets();
  setLocale("en-GB");
});

for (const locale of ["en-GB", "es-ES"] as const) {
  for (const theme of ["light", "dark"] as const) {
    for (const width of [390, 1280]) {
      describe(`${locale} ${theme} ${width}px`, () => {
        for (const kind of ["counter", "table"] as const) {
          it(`${kind} keeps its basket accessible when the zone closes`, async () => {
            const previousLocale = currentLocale();
            try {
              setLocale(locale);
              await page.viewport(width, 900);
              expect(window.innerWidth).toBe(width);
              const store = new WorkingOrderStore();
              store.addProduct(coffee, "2");
              const shared = {
                service: {
                  open: true,
                  zoneOpen: false,
                  periodName: "Lunch",
                  periodOccurrenceKey: '["department","2026-10-12","Lunch","08:00"]',
                  keepOpen: null,
                  closedZoneName: "Terrace",
                },
                departmentName: "Restaurant",
                products: [coffee],
                menus: menus.map((menu) => ({ ...menu, orderable: true })),
              };
              const { el, host } =
                kind === "counter"
                  ? await mountWidget<TillCounterScreen>(
                      "till-counter-screen",
                      {
                        ...shared,
                        store,
                      },
                      theme,
                    )
                  : await mountWidget<TillTableOrderScreen>(
                      "till-table-order-screen",
                      { ...shared, draftStore: store },
                      theme,
                    );
              const notice = el.shadowRoot!.querySelector<HTMLElement>("[data-zone-closed]");
              if (kind === "counter") expect(notice).toBeNull();
              else {
                expect(notice?.textContent?.trim()).toBe(
                  locale === "en-GB" ? "Terrace is closed." : "Terrace está cerrada.",
                );
                expect(notice!.getAttribute("role")).toBe("status");
                expect(notice!.getBoundingClientRect().right).toBeLessThanOrEqual(width);
              }
              expect(el.shadowRoot!.querySelector("till-menu-browser")).not.toBeNull();
              expect(store.lines.map((line) => [line.product.id, line.quantity])).toEqual([
                ["coffee", "2"],
              ]);
              await expectNoA11yViolations(host);
              await page.screenshot({
                path: `../__screenshots__/a366-zone-closed/${kind}-${locale}-${theme}-${width}.png`,
              });
            } finally {
              setLocale(previousLocale);
              await page.viewport(1280, 768);
            }
          });
          it(`${kind} keeps a readable basket when the department closes`, async () => {
            const previousLocale = currentLocale();
            try {
              setLocale(locale);
              await page.viewport(width, 900);
              const store = new WorkingOrderStore();
              store.addProduct(coffee, "2");
              const shared = {
                service: {
                  open: false,
                  zoneOpen: true,
                  periodName: null,
                  periodOccurrenceKey: null,
                  keepOpen: null,
                  closedZoneName: null,
                },
                departmentName: "Restaurant",
                products: [coffee],
                menus,
              };
              const { el, host } =
                kind === "counter"
                  ? await mountWidget<TillCounterScreen>(
                      "till-counter-screen",
                      {
                        ...shared,
                        store,
                      },
                      theme,
                    )
                  : await mountWidget<TillTableOrderScreen>(
                      "till-table-order-screen",
                      { ...shared, draftStore: store },
                      theme,
                    );
              const notice = el.shadowRoot!.querySelector<HTMLElement>("[data-service-closed]");
              if (
                kind === "counter" ||
                el.shadowRoot!.querySelector(".ordering.side-by-side") === null
              ) {
                expect(notice).toBeNull();
              } else {
                expect(notice!.textContent!.trim()).toBe(
                  locale === "en-GB"
                    ? "Restaurant is closed: no period is running"
                    : "Restaurant está cerrado: no hay ningún periodo en curso",
                );
                expect(notice!.getAttribute("role")).toBe("status");
                expect(notice!.getBoundingClientRect().right).toBeLessThanOrEqual(width);
              }
              const switchers = el.shadowRoot!.querySelectorAll("till-menu-switcher");
              expect(switchers).toHaveLength(1);
              await switchers[0]!.updateComplete;
              expect(menuBoxName(switchers[0]!)).toBe(t("menu.none_on"));
              expect(switchers[0]!.getBoundingClientRect().right).toBeLessThanOrEqual(width);
              expect(store.lines.map((line) => [line.product.id, line.quantity])).toEqual([
                ["coffee", "2"],
              ]);
              await expectNoA11yViolations(host);
              await page.screenshot({
                path: `../__screenshots__/a366-service/${kind}-${locale}-${theme}-${width}.png`,
              });
            } finally {
              setLocale(previousLocale);
              await page.viewport(1280, 768);
            }
          });
          it(`${kind} ended marks a dish whose period ended earlier today`, async () => {
            setLocale(locale);
            await page.viewport(width, 900);
            try {
              const store = new WorkingOrderStore();
              store.addProduct(coffee, "2");
              store.setEndedPeriods([{ menuId: "breakfast", periodName: "Breakfast" }]);
              const shared = {
                service: {
                  open: true,
                  zoneOpen: true,
                  periodName: "Lunch",
                  periodOccurrenceKey: '["department","2026-10-12","Lunch","12:00"]',
                  closedZoneName: null,
                  keepOpen: null,
                },
                departmentName: "Restaurant",
                products: [coffee],
                menus: menus.map((menu) => ({
                  ...menu,
                  orderable: false,
                  endedPeriodName: "Breakfast",
                })),
              };
              const { el, host } =
                kind === "counter"
                  ? await mountWidget<TillCounterScreen>(
                      "till-counter-screen",
                      { ...shared, store },
                      theme,
                    )
                  : await mountWidget<TillTableOrderScreen>(
                      "till-table-order-screen",
                      { ...shared, draftStore: store },
                      theme,
                    );
              const marks = [...el.shadowRoot!.querySelectorAll("till-basket")].flatMap(
                (basket) => [...basket.shadowRoot!.querySelectorAll("[data-period-ended]")],
              );
              expect(marks.map((mark) => mark.textContent?.replace(/\s+/g, " ").trim())).toEqual([
                locale === "en-GB" ? "⚠ Breakfast ended" : "⚠ Ha terminado Breakfast",
              ]);
              await expectNoA11yViolations(host);
              await page.screenshot({
                path: `../__screenshots__/a432-service/${kind}-ended-${locale}-${theme}-${width}.png`,
              });
            } finally {
              await page.viewport(1280, 768);
            }
          });
          for (const state of ["last-orders", "expired"] as const) {
            it(`${kind} ${state} keeps period eligibility and its basket readable`, async () => {
              const previousLocale = currentLocale();
              try {
                setLocale(locale);
                await page.viewport(width, 900);
                const store = new WorkingOrderStore();
                store.addProduct(coffee, "2");
                store.canSelectProduct = () => false;
                if (state === "expired") store.setBlocked(["period_ended"]);
                const shared = {
                  service: {
                    open: state === "last-orders",
                    zoneOpen: true,
                    periodName: state === "last-orders" ? "Breakfast" : null,
                    periodOccurrenceKey: '["department","2026-10-12","period","08:00"]',
                    closedZoneName: null,
                    keepOpen: null,
                  },
                  departmentName: "Restaurant",
                  products: [coffee],
                  menus: menus.map((menu) => ({
                    ...menu,
                    orderable: false,
                    endedPeriodName: null,
                  })),
                };
                const { el, host } =
                  kind === "counter"
                    ? await mountWidget<TillCounterScreen>(
                        "till-counter-screen",
                        {
                          ...shared,
                          store,
                        },
                        theme,
                      )
                    : await mountWidget<TillTableOrderScreen>(
                        "till-table-order-screen",
                        { ...shared, draftStore: store },
                        theme,
                      );
                expect(el.shadowRoot!.querySelector("till-menu-browser")).toBeNull();
                if (state === "last-orders")
                  expect(
                    el.shadowRoot!.querySelector("[data-last-orders-ended]")?.textContent?.trim(),
                  ).toBe(
                    locale === "en-GB"
                      ? "Nothing can be ordered now"
                      : "Ahora no se puede pedir nada",
                  );
                expect(store.lines.map((line) => line.quantity)).toEqual(["2"]);
                await expectNoA11yViolations(host);
                await page.screenshot({
                  path: `../__screenshots__/a432-service/${kind}-${state}-${locale}-${theme}-${width}.png`,
                });
              } finally {
                setLocale(previousLocale);
                await page.viewport(1280, 768);
              }
            });
          }
        }
      });
    }
  }
}
