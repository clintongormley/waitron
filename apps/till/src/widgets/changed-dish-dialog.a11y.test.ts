import { afterEach, describe, it } from "vitest";
import { setLocale, t } from "../i18n/t.js";
import {
  changedDishWords,
  type ChangedDish,
  type ChangedDishItem,
  type ChangedDishView,
} from "../state/changed-dish-question.js";
import { cleanupWidgets, expectNoA11yViolations, mountWidget } from "./test-helpers.js";
import "./changed-dish-dialog.js";
import type { TillChangedDishDialog } from "./changed-dish-dialog.js";

afterEach(cleanupWidgets);

const burger: ChangedDish = {
  discountId: "d-burger",
  amount: "2.00",
  from: { name: "Burger", variantName: null },
  to: { name: "Burger", variantName: "Large" },
};
const soup: ChangedDish = {
  discountId: "d-soup",
  amount: "3.00",
  from: { name: "Soup", variantName: null },
  to: { name: "Soup", variantName: null },
};
const item = (changed: ChangedDish, over: Partial<ChangedDishItem> = {}): ChangedDishItem => ({
  discountId: changed.discountId,
  ...changedDishWords(changed),
  choice: null,
  value: "",
  error: null,
  ...over,
});
const base = {
  heading: "Not saved: check the discount",
  back: "Back to the bill",
  confirm: false,
  ready: false,
  refusal: null,
  approve: null,
  approval: null,
};

const states: [string, () => ChangedDishView][] = [
  ["one discount", () => ({ ...base, items: [item(burger)] })],
  [
    "Change amount open with a valid amount, Confirm ready",
    () => ({
      ...base,
      items: [item(burger, { choice: "edit", value: "1.50" })],
      confirm: true,
      ready: true,
    }),
  ],
  [
    "Change amount with a refused amount",
    () => ({
      ...base,
      items: [
        item(burger, {
          choice: "edit",
          value: "0",
          error: "Enter an amount above zero and no more than €2.00",
        }),
      ],
      confirm: true,
    }),
  ],
  [
    "two discounts answered, Confirm ready",
    () => ({
      ...base,
      heading: "Not saved: check 2 discounts",
      items: [item(burger, { choice: "keep" }), item(soup, { choice: "remove" })],
      confirm: true,
      ready: true,
    }),
  ],
  [
    "two discounts, one chosen",
    () => ({
      ...base,
      heading: "Not saved: check 2 discounts",
      items: [item(burger, { choice: "keep" }), item(soup)],
      confirm: true,
    }),
  ],
  [
    "not permitted",
    () => ({
      ...base,
      items: [item(burger)],
      refusal: t("discount_check.not_permitted"),
    }),
  ],
  [
    "not permitted, offering an approver's PIN",
    () => ({
      ...base,
      items: [item(burger)],
      refusal: `${t("discount_check.not_permitted")} ${t("discount_check.approve_or_keep")}`,
      approve: t("discount_check.ask_approval"),
    }),
  ],
];

describe.each(["light", "dark"] as const)("the changed dish sheet a11y (%s)", (theme) => {
  it.each(states)("%s", async (_state, view) => {
    setLocale("en");
    const { host } = await mountWidget<TillChangedDishDialog>(
      "till-changed-dish-dialog",
      { view: view() },
      theme,
    );
    await expectNoA11yViolations(host);
  });
});
