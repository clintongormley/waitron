import { EMPTY_REQUIRED } from "@waitron/ui";
import { billMoneyWords } from "@waitron/ui/src/i18n/bill-money-strings.js";
import { render } from "lit";
import { expect, it } from "vitest";
import { cardFields } from "./order-money.js";
import { setLocale } from "../i18n/t.js";

const first = { method: "card", paymentId: "a", maximum: "8.00", available: true } as const;
const second = { ...first, paymentId: "b", maximum: "1.00" };
const payments = [
  { id: "a", cardLast4: "0012", entry: "reader" },
  { id: "b", cardLast4: "3456", entry: "manual" },
] as const;

it("shows a single covering card as text when only a card is offered", () => {
  setLocale("en");
  const root = document.createElement("div");
  const form = cardFields([first], payments, "5.00", null, false, () => {});
  render(form.body, root);
  expect(root.querySelector("p[data-way]")?.textContent).toBe("Card ending 0012");
  expect(root.querySelector("wt-choice-tile")).toBeNull();
  expect(root.querySelector("wt-price-input")?.value).toBe("5.00");
  expect(
    root
      .querySelector("wt-price-input")!
      .compareDocumentPosition(root.querySelector("[data-way]")!) &
      Node.DOCUMENT_POSITION_FOLLOWING,
  ).toBeTruthy();
  expect(root.textContent).toContain("Reason: Overpaid");
  expect(form.remainder).toBe("");
});

it("limits each part to its own card and shows what remains after a partial refund", () => {
  setLocale("en");
  const root = document.createElement("div");
  let draft: { paymentId: string; amount: string } | null = null;
  const draw = () => {
    const form = cardFields(
      [first, second],
      payments,
      "9.00",
      draft,
      false,
      (value) => {
        draft = value;
      },
      true,
    );
    render(form.body, root);
    return form;
  };
  expect(draw().remainder).toBe("€1.00 left to refund.");
  const tiles = root.querySelectorAll("wt-choice-tile");
  expect(tiles).toHaveLength(2);
  expect(tiles[0]).toMatchObject({ selected: true, hint: "up to €8.00" });
  expect(tiles[1]?.textContent).toContain("On the separate card terminal");
  tiles[1]!.click();
  expect(draw()).toMatchObject({ manual: true, remainder: "€8.00 left to refund." });
  expect(root.querySelector("wt-price-input")?.value).toBe("9.00");
  const error = () => root.querySelector("wt-price-input")!.error;
  for (const amount of ["0.", "0.001", "0", ""]) {
    draft = { paymentId: "b", amount };
    expect(draw().valid).toBe(false);
    expect(error()).toBe(amount ? "The amount must be over 0 and up to €9.00." : EMPTY_REQUIRED);
  }
  draft = { paymentId: "b", amount: "1.01" };
  expect(draw()).toMatchObject({ valid: true, appliedAmount: "1.00" });
  draft = { paymentId: "b", amount: "9.01" };
  expect(draw().valid).toBe(false);
  expect(error()).toBe("The amount must be over 0 and up to €9.00.");
  draft = { paymentId: "b", amount: "0,25" };
  expect(draw()).toMatchObject({
    valid: true,
    appliedAmount: "0.25",
    remainder: "€8.75 left to refund.",
  });
  expect(tiles[0]?.hint).toBe("up to €0.25");
});

it("uses the Galician balance wording in both sales labels", async () => {
  const { galicianSales: gl } = await import("../i18n/strings/sales-gl.js");
  const balance = billMoneyWords("gl-ES")["bill_pay.overpaid"];
  expect(gl["sales.overpaid"]).toBe(balance);
  expect(gl["sales.overpaid_title"]).toBe(balance);
});

it.each([
  { name: "reader", cards: [first], amount: "8.00" },
  { name: "separate terminal", cards: [second], amount: "1.00" },
  { name: "two cards", cards: [first, second], amount: "9.00" },
])("starts on Cash for $name and offers the full amount", ({ cards, amount }) => {
  setLocale("en");
  const root = document.createElement("div");
  const cash = {
    method: "cash" as const,
    maximum: amount,
    available: true,
    ...(cards.length === 1
      ? { paymentId: cards[0]!.paymentId }
      : { shares: cards.map(({ paymentId, maximum }) => ({ paymentId, amount: maximum })) }),
  };
  const form = cardFields([cash, ...cards], payments, amount, null, false, () => {});
  render(form.body, root);
  expect(root.querySelector('wt-combobox[name="drawer"]')).not.toBeNull();
  expect(root.querySelector("wt-choice-tile")).toMatchObject({ selected: true });
  expect(form).toMatchObject({ appliedAmount: amount, manual: false, remainder: "" });
});
