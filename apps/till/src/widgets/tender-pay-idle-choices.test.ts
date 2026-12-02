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

it("sends the captured simulator outcome once the operator switches back from declined", async () => {
  const store = new WorkingOrderStore();
  store.addProduct(coffee, "1");
  const { el } = await mountWidget<TillTenderPay>("till-tender-pay", {
    store,
    cardProvider: "simulator",
  });
  const collected = vi.fn();
  el.addEventListener("collect-card", (e) => collected((e as CustomEvent).detail));
  const picker = page
    .elementLocator(el)
    .getByRole("radiogroup", { name: t("card.simulation_result") });
  const declined = picker.getByRole("radio", { name: t("card.simulation_declined") });
  const captured = picker.getByRole("radio", { name: t("card.simulation_captured") });
  const group = picker.element().getBoundingClientRect();
  const help = query(el, ".simulation-options p")!.getBoundingClientRect();
  expect([group.left, group.right]).toEqual([help.left, help.right]);
  expect(captured.element().getBoundingClientRect().width).toBeCloseTo(
    declined.element().getBoundingClientRect().width,
    0,
  );
  await declined.click();
  await captured.click();
  await expect.element(captured).toBeChecked();
  await expect.element(declined).not.toBeChecked();
  click(el, ".pay-card");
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
