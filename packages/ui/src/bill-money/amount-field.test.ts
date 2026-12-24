import { render } from "lit";
import { expect, it } from "vitest";
import { amountField } from "../index.js";

it("accepts a decimal refund from the device keyboard without a till keypad", async () => {
  const root = document.body.appendChild(document.createElement("div"));
  try {
    let value = "";
    const { field } = amountField({
      name: "refund",
      label: "Amount",
      locale: "es-ES",
      value,
      change: (event) => {
        value = event.detail.value;
      },
    });
    render(field, root);
    const price = root.querySelector("wt-price-input")!;
    await price.updateComplete;
    const input = price.shadowRoot!.querySelector("input")!;
    expect(input.inputMode).toBe("decimal");
    input.value = "2,50";
    input.dispatchEvent(new Event("input", { bubbles: true }));
    expect(value).toBe("2.50");
  } finally {
    root.remove();
  }
});
