import { html } from "lit";
import { afterEach, expect, it } from "vitest";
import { formMessage } from "@waitron/ui/src/components/wt-form-actions.js";
import { WorkingOrderStore } from "../state/working-order.js";
import type { CounterFoot } from "./order-foot.js";
import { cleanupWidgets, mountWidget } from "./test-helpers.js";
import type { TillTenderPay } from "./tender-pay.js";
import "./tender-pay.js";

const coffee = {
  id: "coffee",
  name: "Coffee",
  unitPrice: "1.50",
  category: null,
  allergens: null,
};

const message = html`${formMessage("Refused.", "message")}`;
const said = (el: TillTenderPay) => [
  ...el.shadowRoot!.querySelectorAll<HTMLElement>("p.form-message"),
];

async function mounted(counterFoot: CounterFoot, props: Partial<TillTenderPay> = {}) {
  const store = new WorkingOrderStore();
  store.addProduct(coffee, "1");
  const { el } = await mountWidget<TillTenderPay>("till-tender-pay", {
    store,
    counterFoot,
    ...props,
  });
  return el;
}

afterEach(cleanupWidgets);

it("draws the Counter's lines once, in its foot bar above the buttons", async () => {
  const el = await mounted({ amount: "1.50", sendCount: null, busy: false, message });
  const foot = el.shadowRoot!.querySelector<HTMLElement>("[data-order-foot-bar]")!;
  expect(said(el).map((line) => line.textContent)).toEqual(["Refused."]);
  expect(said(el)[0]!.parentElement).toBe(foot);
  for (const button of foot.querySelectorAll(":scope > wt-button"))
    expect(said(el)[0]!.getBoundingClientRect().bottom).toBeLessThanOrEqual(
      button.getBoundingClientRect().top,
    );
});

it("draws them once, above the payment buttons, when the Counter shows no foot bar", async () => {
  const el = await mounted({ amount: null, sendCount: null, busy: false, message });
  expect(el.shadowRoot!.querySelector("[data-order-foot-bar]")).toBeNull();
  expect(said(el).map((line) => line.textContent)).toEqual(["Refused."]);
  const actions = el.shadowRoot!.querySelector<HTMLElement>(".actions")!;
  expect(said(el)[0]!.checkVisibility()).toBe(true);
  expect(said(el)[0]!.nextElementSibling).toBe(actions);
});

it("draws them once, above the card form's buttons, while the card form is open", async () => {
  const el = await mounted({ amount: null, sendCount: null, busy: false, message });
  el.shadowRoot!.querySelector<HTMLElement>(".pay-card")!.click();
  await el.updateComplete;
  expect(el.shadowRoot!.querySelector(".ref-input")).not.toBeNull();
  expect(said(el).map((line) => line.textContent)).toEqual(["Refused."]);
  expect(said(el)[0]!.nextElementSibling).toBe(el.shadowRoot!.querySelector(".actions"));
});

it("still draws them while it shows nothing else", async () => {
  const el = await mounted(
    { amount: null, sendCount: null, busy: false, message },
    { weighOnly: true },
  );
  expect(said(el).map((line) => line.textContent)).toEqual(["Refused."]);
  expect(said(el)[0]!.checkVisibility()).toBe(true);
});

it("draws them once, above the card form, where the Counter has a foot bar the form does not draw", async () => {
  const el = await mounted({ amount: null, sendCount: null, busy: false, message });
  el.shadowRoot!.querySelector<HTMLElement>(".pay-card")!.click();
  el.counterFoot = { amount: null, sendCount: 1, busy: false, message };
  await el.updateComplete;
  expect(el.shadowRoot!.querySelector(".ref-input")).not.toBeNull();
  expect(said(el).map((line) => line.textContent)).toEqual(["Refused."]);
  expect(said(el)[0]!.nextElementSibling).toBe(el.shadowRoot!.querySelector(".summary"));
});

it("draws them once while the order is empty and the Counter shows no foot bar", async () => {
  const el = await mounted(
    { amount: null, sendCount: null, busy: false, message },
    { store: new WorkingOrderStore() },
  );
  expect(el.shadowRoot!.querySelector(".actions")).toBeNull();
  expect(said(el).map((line) => line.textContent)).toEqual(["Refused."]);
});
