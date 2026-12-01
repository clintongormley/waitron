import { afterEach, describe, expect, it } from "vitest";
import {
  cleanupWidgets,
  expectNoA11yViolations,
  mountWidget,
  pageAt,
  resetPage,
  servedMenus,
} from "../widgets/test-helpers.js";
import { openMenuBox } from "../widgets/menu-switcher.test-helpers.js";
import {
  isShown,
  menuClearOutsideOf,
  menuCoverOf,
  menuSwitcherOf,
} from "../widgets/menu-cover.test-helpers.js";
import "./till-counter-screen.js";
import type { TillCounterScreen } from "./till-counter-screen.js";
import { WorkingOrderStore } from "../state/working-order.js";
import type { ServiceZoneSummary, TillProduct } from "../api/menu-api.js";
import { bill } from "../../test/set-menu-widgets.js";

const products: TillProduct[] = [
  {
    id: "p1",
    name: "Café",
    customerName: { "es-ES": "Café para el cliente" },
    pricingUnit: "each",
    unitPrice: "1.50",
    category: null,
    allergens: null,
  },
  {
    id: "p2",
    name: "Jamón",
    customerName: { "es-ES": "Jamón para el cliente" },
    pricingUnit: "weight",
    unitPrice: "20.00",
    category: null,
    allergens: null,
  },
];

afterEach(cleanupWidgets);
afterEach(resetPage);

describe.each(["light", "dark"] as const)("till-counter-screen a11y (%s theme)", (theme) => {
  it("has no violations composing the four widgets over an empty basket", async () => {
    const { host } = await mountWidget<TillCounterScreen>(
      "till-counter-screen",
      { store: new WorkingOrderStore(), products },
      theme,
    );
    await expectNoA11yViolations(host);
  });

  it("has no violations with the service-area dropdown showing", async () => {
    const serviceZones: ServiceZoneSummary[] = ["Upstairs bar", "Deli counter"].map((name, i) => ({
      id: `zone-${i}`,
      name,
      departmentId: "bar",
      departmentName: "Bar",
      serviceMode: "prepay",
    }));
    const { host } = await mountWidget<TillCounterScreen>(
      "till-counter-screen",
      {
        store: new WorkingOrderStore(),
        products,
        serviceZones,
        selectedServiceZoneId: "zone-1",
      },
      theme,
    );
    await expectNoA11yViolations(host);
  });
  it("has no violations with the menu box open, its cover and clear layers drawn", async () => {
    await pageAt(1280, 800);
    const { el, host } = await mountWidget<TillCounterScreen>(
      "till-counter-screen",
      {
        store: new WorkingOrderStore(),
        products: products.map((product) => ({ ...product, menuId: "cat-default" })),
        menus: servedMenus(
          [{ id: "cat-default", name: "Carta", isDefault: true, versionId: "v1" }],
          [],
        ),
        service: {
          open: true,
          zoneOpen: true,
          periodName: "Lunch",
          periodOccurrenceKey: "lunch",
          keepOpen: null,
          closedZoneName: null,
        },
      },
      theme,
    );
    await openMenuBox(menuSwitcherOf(el));
    await el.updateComplete;
    expect(isShown(menuCoverOf(el))).toBe(true);
    expect(isShown(menuClearOutsideOf(el))).toBe(true);
    await expectNoA11yViolations(host);
  });
  it("a partly paid Counter offering to take the rest has no violations", async () => {
    const { host } = await mountWidget<TillCounterScreen>(
      "till-counter-screen",
      { store: new WorkingOrderStore(), payRest: "70.00" },
      theme,
    );
    await expectNoA11yViolations(host);
  });
  it("a takeaway bill whose set menus may not be the cheapest has no violations", async () => {
    const store = new WorkingOrderStore();
    store.loadFrom("counter-bill", [], undefined, 1, undefined, "takeaway");
    const { host, el } = await mountWidget<TillCounterScreen>(
      "till-counter-screen",
      { store, setMenuBill: { ...bill, exact: false } },
      theme,
    );
    expect(el.shadowRoot!.querySelector("[data-not-cheapest]")).not.toBeNull();
    await expectNoA11yViolations(host);
  });
});
