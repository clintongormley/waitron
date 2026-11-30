import { afterEach, describe, it } from "vitest";
import { setLocale } from "../i18n/t.js";
import { checkWords, type NoLongerApplies } from "../state/discount-check-words.js";
import { cleanupWidgets, expectNoA11yViolations, mountWidget } from "./test-helpers.js";
import "./discounts-check-dialog.js";
import type { DiscountCheckView, TillDiscountsCheckDialog } from "./discounts-check-dialog.js";

afterEach(cleanupWidgets);

const menuGone: NoLongerApplies = {
  discountId: "d-50",
  why: "set_menu_gone",
  on: { kind: "set_menu", targetName: "Set lunch" },
  action: "discount_percent",
  percentBp: 5000,
  amount: null,
};
const tooBig: NoLongerApplies = {
  discountId: "d-10",
  why: "cut_down",
  on: { kind: "bill", targetName: null },
  action: "discount_amount",
  percentBp: null,
  amount: "10.00",
};
const item = (asked: NoLongerApplies) => ({
  discountId: asked.discountId,
  cutDown: asked.why === "cut_down",
  words: checkWords(asked, "7.80"),
});
const base = { heading: "Check the discount", back: "Back to the bill", removing: null };

const states: [string, () => DiscountCheckView][] = [
  ["one discount", () => ({ ...base, items: [item(menuGone)] })],
  [
    "two discounts",
    () => ({ ...base, heading: "Check 2 discounts", items: [item(menuGone), item(tooBig)] }),
  ],
  [
    "a refused Remove",
    () => ({
      ...base,
      items: [item(menuGone), item(tooBig)],
      refused: { discountId: "d-50", said: "Someone else changed this order." },
    }),
  ],
  [
    "Remove it only, on a placed order",
    () => ({
      ...base,
      items: [item(tooBig)],
      withoutReplace: true,
      removeOnly: "A different discount cannot be given once the order is placed.",
    }),
  ],
  [
    "a Remove in flight",
    () => ({ ...base, items: [item(menuGone), item(tooBig)], removing: "d-50" }),
  ],
];

describe.each(["light", "dark"] as const)("the Check the discount sheet a11y (%s)", (theme) => {
  it.each(states)("%s", async (_state, view) => {
    setLocale("en");
    const { host } = await mountWidget<TillDiscountsCheckDialog>(
      "till-discounts-check-dialog",
      { view: view() },
      theme,
    );
    await expectNoA11yViolations(host);
  });
});
