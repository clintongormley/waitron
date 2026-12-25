import { afterEach, describe, it } from "vitest";
import type { PendingDiscountView } from "@waitron/shared";
import { setLocale } from "../i18n/t.js";
import { cleanupWidgets, expectNoA11yViolations, mountWidget } from "./test-helpers.js";
import "./bill-discount-row.js";
import type { TillBillDiscountRow } from "./bill-discount-row.js";

afterEach(cleanupWidgets);

const tenPercent: PendingDiscountView = {
  id: "d-10",
  lines: [],
  target: { kind: "bill" },
  action: "discount_percent",
  percentBp: 1000,
  amount: null,
  takes: "4.50",
  holds: "yes",
  origin: "given",
  reasonName: "Regular",
};
const onBurger: PendingDiscountView = {
  ...tenPercent,
  id: "d-share",
  target: { kind: "line", lineId: "burger" },
  lines: [{ lineId: "burger", takes: "1.20" }],
  action: "discount_amount",
  percentBp: null,
  amount: "1.20",
  takes: "1.20",
  origin: "bill_share",
};

const states: [string, Partial<TillBillDiscountRow>][] = [
  ["at the foot", { discount: tenPercent, label: "Discount", footName: "10%" }],
  [
    "under a sent dish",
    { discount: onBurger, label: "Discount", form: "dish", quiet: true, dishName: "Burger" },
  ],
  ["under a new dish", { discount: onBurger, label: "Discount", form: "dish", dishName: "Burger" }],
  [
    "more than the bill",
    { discount: { ...tenPercent, holds: "cut_down" }, label: "Discount", footName: "10%" },
  ],
  [
    "more than the dish's price",
    {
      discount: { ...onBurger, holds: "cut_down" },
      label: "Discount",
      form: "dish",
      quiet: true,
      dishName: "Burger",
    },
  ],
  [
    "a dish's own discount under a sent dish",
    {
      discount: { ...onBurger, origin: "given" },
      label: "Discount",
      form: "dish",
      quiet: true,
      dishName: "Burger",
    },
  ],
  [
    "a dish's own discount more than the dish's price, under a new dish",
    {
      discount: { ...onBurger, origin: "given", holds: "cut_down" },
      label: "Discount",
      form: "dish",
      dishName: "Burger",
    },
  ],
  [
    "under a set menu",
    {
      discount: { ...tenPercent, id: "d-menu", target: { kind: "set_menu", lineId: "menu-1" } },
      label: "Discount",
      form: "dish",
      dishName: "Lunch menu",
    },
  ],
  [
    "no longer applies",
    {
      discount: { ...tenPercent, holds: "set_menu_gone", takes: "0.00" },
      label: "Discount · Lunch menu",
      footName: "50% · Lunch menu",
    },
  ],
  [
    "while its Remove is out",
    { discount: tenPercent, label: "Discount", footName: "10%", removing: "d-10" },
  ],
  [
    "while another Remove is out",
    { discount: tenPercent, label: "Discount", footName: "10%", removing: "d-other" },
  ],
];

describe.each(["light", "dark"] as const)("a bill's discount row a11y (%s)", (theme) => {
  it.each(states)("%s", async (_state, props) => {
    setLocale("en");
    const { host } = await mountWidget<TillBillDiscountRow>("till-bill-discount-row", props, theme);
    await expectNoA11yViolations(host);
  });
});
