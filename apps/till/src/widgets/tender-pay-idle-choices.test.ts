import { afterEach, expect, it, vi } from "vitest";
import { page } from "vitest/browser";
import type { WtDialog } from "@waitron/ui";
import { t } from "../i18n/t.js";
import { WorkingOrderStore } from "../state/working-order.js";
import { cleanupWidgets, mountWidget } from "./test-helpers.js";
import { TillTenderPay } from "./tender-pay.js";
import type { TillProduct } from "../api/menu-api.js";

const coffee: TillProduct = {
  id: "coffee",
  name: "Coffee",
  customerName: { es: "Coffee for the customer" },
  unit: {
    staffName: "Staff unit",
    staffAbbreviation: "su",
    id: "unit-each",
    name: { en: "unit", es: "piece" },
    abbreviation: { en: "ea", es: "pc" },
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

it.each([
  { width: 1280, height: 800, inset: 860 },
  { width: 844, height: 390, inset: 0 },
])("places the Counter demo reader at $inset px on a $width px screen", async (size) => {
  const before = { width: window.innerWidth, height: window.innerHeight };
  await page.viewport(size.width, size.height);
  try {
    const store = new WorkingOrderStore();
    store.addProduct(coffee, "1");
    const { el } = await mountWidget<TillTenderPay>("till-tender-pay", {
      store,
      cardProvider: "simulator",
      readOrderSheetInsets: () => ({ start: 860, end: 0 }),
    });

    click(el, ".pay-card");
    await el.updateComplete;
    const dialog = el.shadowRoot!.querySelector<WtDialog>("wt-dialog[open]")!;
    expect(dialog.querySelector("[data-demo-reader-captured]")).not.toBeNull();
    expect(dialog.panelInset).toBe(size.inset);
    expect(dialog.hasAttribute("data-pay-docked")).toBe(size.inset > 0);
  } finally {
    await page.viewport(before.width, before.height);
  }
});

it("a pay-later order offers Place without a Park name prompt", async () => {
  const store = new WorkingOrderStore();
  store.addProduct(coffee, "1");
  const { el } = await mountWidget<TillTenderPay>("till-tender-pay", {
    store,
    mode: "ticket_then_pay",
    stage: "order",
  });
  const placed = vi.fn();
  el.addEventListener("place-order", placed);
  expect(query(el, ".hold")).toBeNull();
  await el.updateComplete;
  expect(query(el, ".label-input")).toBeNull();
  expect(query(el, ".place")).not.toBeNull();
  expect(placed).not.toHaveBeenCalled();
});
