import { afterEach, expect, it, vi } from "vitest";
import { page } from "vitest/browser";
import { t } from "../i18n/t.js";
import { WorkingOrderStore } from "../state/working-order.js";
import { cleanupWidgets, mountWidget } from "./test-helpers.js";
import { TillTenderPay } from "./tender-pay.js";
import type { TillProduct } from "../api/menu-api.js";

const coffee: TillProduct = {
  id: "cafe",
  name: "Café",
  customerName: { es: "Café para el cliente" },
  unit: {
    staffName: "Staff unit",
    staffAbbreviation: "su",
    id: "unit-each",
    name: { en: "unit", es: "unidad" },
    abbreviation: { en: "ea", es: "ud" },
    precision: 0,
    hardwareUnit: null,
  },
  unitPrice: "1.50",
  category: null,
  allergens: null,
};

const query = (el: TillTenderPay, selector: string) => el.shadowRoot!.querySelector(selector);
const click = (el: TillTenderPay, selector: string) =>
  el.shadowRoot!.querySelector<HTMLElement>(selector)!.click();

afterEach(cleanupWidgets);

it("sends Approve from the demo reader on the idle Counter", async () => {
  const store = new WorkingOrderStore();
  store.addProduct(coffee, "1");
  const { el } = await mountWidget<TillTenderPay>("till-tender-pay", {
    store,
    cardProvider: "simulator",
  });
  const collected = vi.fn();
  el.addEventListener("collect-card", (e) => collected((e as CustomEvent).detail));
  click(el, ".pay-card");
  expect(collected).not.toHaveBeenCalled();
  await page
    .elementLocator(el)
    .getByRole("button", { name: t("card.simulation_captured") })
    .click();
  expect(collected).toHaveBeenCalledWith({ simulationOutcome: "captured" });
});

it("Hold at the order stage of a pay-later flow opens the label prompt instead of placing", async () => {
  const store = new WorkingOrderStore();
  store.addProduct(coffee, "1");
  const { el } = await mountWidget<TillTenderPay>("till-tender-pay", {
    store,
    mode: "ticket_then_pay",
    stage: "order",
  });
  const placed = vi.fn();
  el.addEventListener("place-order", placed);
  click(el, ".hold");
  await el.updateComplete;
  expect(query(el, ".label-input")).not.toBeNull();
  expect(query(el, ".place")).toBeNull();
  expect(placed).not.toHaveBeenCalled();
});
