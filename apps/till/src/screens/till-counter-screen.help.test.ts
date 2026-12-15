import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { setHelpMode } from "@waitron/ui";
import { cleanupWidgets, mountWidget, servedMenus } from "../widgets/test-helpers.js";
import "./till-counter-screen.js";
import type { TillCounterScreen } from "./till-counter-screen.js";
import { WorkingOrderStore } from "../state/working-order.js";
import { currentLocale, setLocale } from "../i18n/t.js";
import type { TillProduct } from "../api/menu-api.js";

const coffee: TillProduct = {
  id: "p1",
  menuId: "cat-default",
  name: "Café",
  customerName: { es: "Café para el cliente" },
  pricingUnit: "each",
  unitPrice: "1.50",
  category: null,
  allergens: null,
};

let locale = currentLocale();
beforeEach(() => {
  locale = currentLocale();
  setLocale("en");
});
afterEach(() => {
  setHelpMode(false);
  cleanupWidgets();
  setLocale(locale);
});

const mount = (over: Partial<TillCounterScreen> = {}) => {
  const store = new WorkingOrderStore();
  store.addProduct(coffee, "1");
  return mountWidget<TillCounterScreen>("till-counter-screen", {
    store,
    products: [coffee],
    menus: servedMenus(
      [{ id: "cat-default", name: "Carta", isDefault: true, versionId: "v1" }],
      [],
    ),
    ...over,
  });
};

describe("Counter's help badges", () => {
  it("with no waiting orders there is no Waiting heading and so no badge", async () => {
    setHelpMode(true);
    const { el } = await mount({ counterFloor: true, store: new WorkingOrderStore() });
    const floor = el.shadowRoot!.querySelector("till-counter-floor")!.shadowRoot!;
    expect(floor.querySelector("till-counter-waiting")).toBeNull();
    expect(floor.querySelector("h2")).toBeNull();
    expect(floor.querySelector("wt-help-tooltip")).toBeNull();
  });
});
