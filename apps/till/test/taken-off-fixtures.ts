import type { PendingDiscountView } from "@waitron/shared";
import type { TakenOffDiscount, TakenOffDish } from "../src/api/take-offs-api.js";

export const takenWine: TakenOffDish = {
  recordId: "record-wine",
  kind: "dish",
  amount: "20.00",
  reasonName: "Entry error",
  canPutBack: true,
  lineIds: ["wine"],
  lineNo: 2,
  name: "Red wine",
  quantity: "1.000",
  unitPrecision: 0,
  extras: [],
};

export const takenDiscount = (
  target: PendingDiscountView["target"],
  over: Partial<TakenOffDiscount> = {},
): TakenOffDiscount => ({
  recordId: "record-discount",
  kind: "discount",
  amount: "9.00",
  reasonName: "Regular customer",
  canPutBack: true,
  discount: {
    id: "gone",
    lines: [],
    target,
    action: "discount_amount",
    percentBp: null,
    amount: "9.00",
    takes: "9.00",
    holds: "yes",
    origin: "given",
    reasonName: "Regular customer",
  },
  ...over,
});
