import { afterEach, describe, expect, it } from "vitest";
import { page } from "vitest/browser";
import { currentLocale, setLocale, t } from "../i18n/t.js";
import { WorkingOrderStore } from "../state/working-order.js";
import { cleanupWidgets, expectNoA11yViolations, mountWidget } from "../widgets/test-helpers.js";
import { TillCounterScreen } from "./till-counter-screen.js";
import { TillTableOrderScreen } from "./till-table-order-screen.js";
import type { TillProduct } from "../api/menu-api.js";
import { menuBoxName } from "../widgets/menu-switcher.test-helpers.js";

const coffee: TillProduct = {
  id: "coffee",
  productId: "coffee",
  name: "Staff coffee",
  customerName: { en: "Customer coffee", es: "House coffee" },
  kitchenName: "Kitchen coffee",
  unitPrice: "3.00",
  pricingUnit: "each" as const,
  category: null,
  allergens: null,
};
afterEach(cleanupWidgets);
for (const locale of ["en-GB", "es-ES"] as const) {
  for (const theme of ["light", "dark"] as const) {
    for (const width of [390, 1280]) {
      describe(`${locale} ${theme} ${width}px`, () => {
        for (const kind of ["counter", "table"] as const) {
          it(`${kind} keeps the running and closed period lines readable and accessible`, async () => {
            const previous = currentLocale();
            try {
              setLocale(locale);
              await page.viewport(width, 900);
              expect(window.innerWidth).toBe(width);
              for (const state of ["running", "closed"] as const) {
                const name = locale === "en-GB" ? "Lunch" : "Comida";
                const subject = {
                  periodId: "lunch",
                  periodName: name,
                  endsAt: "14:00",
                  running: state !== "closed",
                };
                const store = new WorkingOrderStore();
                store.addProduct(coffee, "2");
                const shared = {
                  service: {
                    open: state !== "closed",
                    zoneOpen: true,
                    periodName: state === "closed" ? null : name,
                    periodOccurrenceKey: '["department","2026-10-12","period","08:00"]',
                    closedZoneName: null,
                    keepOpen: subject,
                  },
                  departmentName: "Restaurant",
                  products: [coffee],
                };
                const { el, host } =
                  kind === "counter"
                    ? await mountWidget<TillCounterScreen>(
                        "till-counter-screen",
                        {
                          ...shared,
                          store,
                          selectedServiceZoneId: "counter",
                        },
                        theme,
                      )
                    : await mountWidget<TillTableOrderScreen>(
                        "till-table-order-screen",
                        { ...shared, zoneId: "dining", draftStore: store },
                        theme,
                      );
                const line = el.shadowRoot!.querySelector<HTMLElement>(
                  state === "closed" ? ".menu-reason p" : "[data-service-period]",
                );
                expect(el.shadowRoot!.querySelector("till-keep-open")).toBeNull();
                if (state === "closed")
                  expect(line?.textContent).toBe(
                    t("menu.closed").replace("{department}", "Restaurant"),
                  );
                if (kind === "counter") {
                  if (state !== "closed") expect(line).toBeNull();
                  if (state === "closed") {
                    const picker = el.shadowRoot!.querySelector("till-menu-switcher")!;
                    await picker.updateComplete;
                    expect(menuBoxName(picker)).toBe(t("menu.none_on"));
                  }
                } else if (width === 390) {
                  expect(el.shadowRoot!.querySelector("[data-menu-sheet]")).not.toBeNull();
                  if (state !== "closed") expect(line).toBeNull();
                  const switchers = el.shadowRoot!.querySelectorAll("till-menu-switcher");
                  expect(switchers).toHaveLength(1);
                  await switchers[0]!.updateComplete;
                  if (state === "closed")
                    expect(menuBoxName(switchers[0]!)).toBe(t("menu.none_on"));
                  const bounds = switchers[0]!.getBoundingClientRect();
                  expect(bounds.left).toBeGreaterThanOrEqual(0);
                  expect(bounds.right).toBeLessThanOrEqual(width);
                } else {
                  const want =
                    state === "closed"
                      ? t("menu.closed").replace("{department}", "Restaurant")
                      : t("service.open_until").replace("{time}", "14:00");
                  expect(line!.textContent!.trim()).toBe(want);
                  const bounds = line!.getBoundingClientRect();
                  expect(bounds.width).toBeGreaterThan(0);
                  expect(bounds.left).toBeGreaterThanOrEqual(0);
                  expect(bounds.right).toBeLessThanOrEqual(width);
                }
                expect(store.lines.map((l) => [l.product.id, l.quantity])).toEqual([
                  ["coffee", "2"],
                ]);
                await expectNoA11yViolations(host);
                await page.screenshot({
                  path: `__screenshots__/a366-keep-open-orders/${kind}-${locale}-${theme}-${width}-${state}.png`,
                });
                cleanupWidgets();
              }
            } finally {
              setLocale(previous);
              await page.viewport(1280, 768);
            }
          });
        }
      });
    }
  }
}
