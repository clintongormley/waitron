import { html, render } from "lit";
import { afterEach, describe, expect, it, vi } from "vitest";
import { amountField, amountUpTo, typedAmount, typedMoney } from "../index.js";
import type { AmountFieldOptions } from "./amount-field.js";
import { cleanup, mount } from "../test-helpers.js";

afterEach(cleanup);

async function draw(options: Partial<AmountFieldOptions> = {}) {
  const root = await mount("<section></section>");
  const { field, label } = amountField({
    name: "refund",
    label: "Amount",
    locale: "es-ES",
    value: "",
    change: () => {},
    ...options,
  });
  render(html`${label}${field}`, root);
  const price = root.querySelector("wt-price-input")!;
  await price.updateComplete;
  return { root, price, input: price.shadowRoot!.querySelector("input")! };
}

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

describe("the amount a person typed", () => {
  it.each([
    ["12,50", "12.50"],
    ["12.5", "12.5"],
    ["0", "0"],
    ["0,05", "0.05"],
    ["007", "7"],
    ["00,50", "0.50"],
    ["100.00", "100.00"],
    ["999999999,99", "999999999.99"],
  ])("reads %s as %s", (typed, amount) => {
    expect(typedAmount(typed)).toBe(amount);
  });

  it.each(["", "abc", "-5", "1,234", "1000000000"])("refuses %j", (typed) => {
    expect(typedAmount(typed)).toBeNull();
    expect(typedMoney(typed)).toBeNull();
  });

  it.each([
    ["0,01", "0.01"],
    ["5", "5.00"],
    ["12,50", "12.50"],
    ["0", null],
    ["12.51", null],
    ["", null],
    ["x", null],
  ])("reads %j as %s where the most is 12.50", (typed, amount) => {
    expect(amountUpTo(typed, "12.50")).toBe(amount);
  });

  it("reads two spellings of one amount as the same money", () => {
    expect(["5", "5,0", "05.00"].map(typedMoney)).toEqual(["5.00", "5.00", "5.00"]);
  });
});

describe("typing into an amount already there", () => {
  it("drops the padding while the field has focus, keeping what was selected, and puts it back after", async () => {
    const { price, input } = await draw({ value: "12.5" });
    expect(input.value).toBe("12,50");
    input.focus();
    input.setSelectionRange(1, 3, "backward");
    await vi.waitFor(() => expect(input.value).toBe("12,5"));
    await vi.waitFor(() =>
      expect([input.selectionStart, input.selectionEnd, input.selectionDirection]).toEqual([
        1,
        3,
        "backward",
      ]),
    );
    input.blur();
    await price.updateComplete;
    expect(input.value).toBe("12,50");
  });

  it("keeps the padding when focus only passes through", async () => {
    const { price, input } = await draw({ value: "12.5" });
    input.focus();
    input.blur();
    await new Promise((resolve) => setTimeout(resolve));
    await price.updateComplete;
    expect(input.value).toBe("12,50");
  });
});

describe("a centred amount", () => {
  it("shows its label once above the figure, at the start of the box, and names the field once", async () => {
    const { root, price, input } = await draw({ centered: true, value: "5" });
    const line = root.querySelector("p")!;
    expect(line.textContent).toBe("Amount");
    expect(line.getAttribute("aria-hidden")).toBe("true");
    expect(input.getAttribute("aria-label")).toBe("Amount");
    expect(price.hasAttribute("data-centered-amount")).toBe(true);
    expect(getComputedStyle(input).textAlign).toBe("start");
  });

  it("leaves any other field its own label, with the figure at the end of the box", async () => {
    const { root, price, input } = await draw({ value: "5" });
    expect(root.querySelector("p")).toBeNull();
    expect(price.shadowRoot!.querySelector("label")!.textContent).toContain("Amount");
    expect(price.hasAttribute("data-centered-amount")).toBe(false);
    expect(getComputedStyle(input).textAlign).toBe("end");
  });

  it.each([
    ["the typed amount", "1234,5", "1", 8],
    ["the typed amount over a longer suggestion", "7", "1200", 5],
    ["the suggestion while nothing is typed", "", "120.00", 7],
    ["an empty field", "", undefined, 4],
  ])(
    "gives the screen the whole digits of %s plus four, so the figure can shrink to fit",
    async (_what, value, placeholder, places) => {
      const { price } = await draw({ centered: true, value, placeholder });
      expect(Number(price.style.getPropertyValue("--amount-places"))).toBe(places);
    },
  );
});

it("draws the euro sign for money, and the caller's unit instead when it gives one", async () => {
  const money = await draw({ value: "5" });
  expect(money.price.shadowRoot!.querySelector("[part=currency]")!.textContent).toBe("€");
  expect(money.price.shadowRoot!.querySelector("[part=unit]")).toBeNull();
  const percent = await draw({ value: "5", unit: "%" });
  expect(percent.price.shadowRoot!.querySelector("[part=currency]")).toBeNull();
  expect(percent.price.shadowRoot!.querySelector("[part=unit]")!.textContent!.trim()).toBe("%");
});

it("shows the suggestion, hint and error it is given", async () => {
  const { price, input } = await draw({
    placeholder: "20",
    hint: "Up to €20",
    error: "Too much",
    reserveError: "Longest message",
  });
  expect(input.placeholder).toBe("20,00");
  expect(price.shadowRoot!.querySelector("[data-hint]")!.textContent).toBe("Up to €20");
  expect(price.shadowRoot!.querySelector("[data-error]")!.textContent).toBe("Too much");
  expect(price.hasAttribute("data-amount-error")).toBe(true);
  expect(price.getAttribute("data-reserve-error")).toBe("Longest message");
});

it("shows no suggestion, hint or error when it is given none", async () => {
  const { price, input } = await draw();
  expect(input.placeholder.trim()).toBe("");
  expect(price.shadowRoot!.querySelector("[data-hint]")).toBeNull();
  expect(price.shadowRoot!.querySelector("[data-error]")).toBeNull();
  expect(price.hasAttribute("data-amount-error")).toBe(false);
  expect(price.hasAttribute("data-reserve-error")).toBe(false);
});

it("leaves the device keyboard closed when the till's keypad types into it", async () => {
  expect((await draw({ keypad: true })).input.inputMode).toBe("none");
});

it.each([
  [{ compact: true }, true],
  [{ compact: true, wideField: true }, false],
  [{ wideField: true }, false],
  [{}, false],
])("marks the field for its compact keypad's width given %o: %s", async (options, marked) => {
  expect((await draw(options)).price.hasAttribute("data-compact-amount")).toBe(marked);
});

it("marks only an uncentred field for the typed-amount size", async () => {
  expect((await draw()).price.hasAttribute("data-typed-amount")).toBe(true);
  expect((await draw({ centered: true })).price.hasAttribute("data-typed-amount")).toBe(false);
});

it.each([true, false])("is disabled only when told to be (disabled: %s)", async (disabled) => {
  expect((await draw({ disabled })).input.disabled).toBe(disabled);
});

it.each([true, false])(
  "marks a suggestion only when it is already chosen (chosen: %s)",
  async (chosen) => {
    const { price } = await draw({ placeholder: "20", placeholderChosen: chosen });
    expect(price.hasAttribute("data-placeholder-chosen")).toBe(chosen);
  },
);

it("carries the class a screen finds it by", async () => {
  const { root, price } = await draw({ className: "tendered" });
  expect(root.querySelector(".tendered")).toBe(price);
});
