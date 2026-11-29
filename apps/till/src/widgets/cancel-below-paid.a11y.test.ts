import { afterEach, describe, it } from "vitest";
import { setLocale } from "../i18n/t.js";
import { cancelBelowPaidView, type ListedDiscount } from "../state/cancel-below-paid.js";
import type { PendingDiscountView } from "@waitron/shared";
import { cleanupWidgets, expectNoA11yViolations, mountWidget } from "./test-helpers.js";
import "./cancel-item-dialog.js";
import type { TillCancelItemDialog } from "./cancel-item-dialog.js";

afterEach(() => {
  cleanupWidgets();
  setLocale("en");
});

const fiveOff: ListedDiscount = {
  discountId: "d-5",
  on: { kind: "bill", targetName: null },
  action: "discount_amount",
  percentBp: null,
  amount: "5.00",
};
const tenPercent: ListedDiscount = {
  ...fiveOff,
  discountId: "d-10",
  action: "discount_percent",
  percentBp: 1000,
  amount: null,
};
const held = [{ id: "d-5" }, { id: "d-10" }] as unknown as PendingDiscountView[];

const states: [string, () => ReturnType<typeof cancelBelowPaidView>][] = [
  ["one discount", () => cancelBelowPaidView([fiveOff], held, "5.00", null)],
  [
    "two discounts, without the amount paid",
    () => cancelBelowPaidView([fiveOff, tenPercent], held, null, null),
  ],
  ["a Remove in flight", () => cancelBelowPaidView([fiveOff, tenPercent], held, "5.00", "d-5")],
];

describe.each(["light", "dark"] as const)(
  "the Cancel item window's part-paid statement a11y (%s)",
  (theme) => {
    it.each(states)("%s", async (_state, belowPaid) => {
      setLocale("en");
      const { host } = await mountWidget<TillCancelItemDialog>(
        "till-cancel-item-dialog",
        { name: "Burger", lineId: "dish", belowPaid: belowPaid() },
        theme,
      );
      await expectNoA11yViolations(host);
    });
  },
);
