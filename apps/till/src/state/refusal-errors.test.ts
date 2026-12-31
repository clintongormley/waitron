import { expect, it } from "vitest";
import { counterError, discardError } from "./refusal-errors.js";

const recovery = { code: "sale.charged_not_recorded", recoveryUrl: "/manage/box-status" };

it("keeps what a Counter refusal names, instead of the general words", () => {
  expect(counterError({ code: "bill.unsent_dishes", billId: "wo-2" }, "sale.error")).toEqual({
    unsentBill: { billId: "wo-2" },
  });
  const soldOut = { code: "set_menu.dish_unavailable", dishName: "Soup" };
  expect(counterError({ ...soldOut, status: 409 }, "sale.error")).toEqual(soldOut);
  expect(counterError(recovery, "sale.error")).toEqual(recovery);
  expect(discardError(recovery)).toEqual(recovery);
});
